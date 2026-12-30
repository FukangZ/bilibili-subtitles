import path from "node:path";
import { stringify } from "yaml";
import { isSubtitleError, SubtitleError } from "./errors.js";
import { isRecord, throwIfCancelled } from "./guards.js";
import type { ModelInfo, StageClient, StageRequest } from "./model.js";
import { loadCrossLingualPrompts, type Prompts } from "./prompts.js";
import {
  nodeFileStore, passthroughQueue, resolveInsideCwd, toPosixRelative, writeNewFile, type FileStore, type MutationQueue,
} from "./store.js";
import { isChineseLanguage, parseTranscriptMarkdown, type Segment, type Transcript } from "./transcript.js";
import { bilibiliVideoUrl } from "./video-url.js";
import { addUsage, usageStatus, type Usage, type UsageStatus } from "./usage.js";

interface SectionRange {
  id: string;
  startSegmentId: number;
  endSegmentId: number;
  startSeconds: number;
}

export type OutlineSection = SectionRange & (
  | { kind: "intro" }
  | { kind: "chapter"; heading: string; level: 2; summary: string; ad?: boolean }
  | { kind: "chapter"; heading: string; level: 3; ad?: boolean }
);

export interface Outline {
  title: string;
  overview: string;
  sections: OutlineSection[];
}

interface Translation {
  sourceLanguage: string;
  sourceLanguageName: string;
  targetLanguage: "zh-CN";
}

export interface PolishResult {
  outputPath: string;
  transcriptPath: string;
  sectionCount: number;
  inputCount: number;
  model: string;
  thinking?: string;
  translated: boolean;
  sourceLanguage: string;
  notice?: string;
  warnings: string[];
  usage?: Usage;
  usageStatus: UsageStatus;
}

export async function polishTranscript(input: {
  transcriptPath: string;
  outputPath?: string;
  cwd: string;
  model: ModelInfo;
  client: StageClient;
  prompts: Prompts;
  signal?: AbortSignal;
  queue?: MutationQueue;
  files?: FileStore;
  onProgress?: (message: string) => void;
}): Promise<PolishResult> {
  const files = input.files ?? nodeFileStore;
  const absolute = resolveInsideCwd(input.cwd, input.transcriptPath, "transcriptPath");
  const original = await readOriginal(files, absolute, input.signal);
  const transcript = parseTranscriptMarkdown(original.toString("utf8"));
  const translation: Translation | undefined = isChineseLanguage(transcript.language) ? undefined : {
    sourceLanguage: transcript.language,
    sourceLanguageName: transcript.languageName,
    targetLanguage: "zh-CN",
  };
  const desired = input.outputPath
    ? resolveInsideCwd(input.cwd, input.outputPath, "outputPath")
    : defaultPolishedPath(absolute);
  let spent: Usage | undefined;
  let attemptedCalls = 0;
  let reportedCalls = 0;
  const complete: StageClient["complete"] = async (request, signal) => {
    attemptedCalls += 1;
    try {
      const result = await input.client.complete(request, signal);
      if (result.usage) reportedCalls += 1;
      spent = addUsage(spent, result.usage);
      return result;
    } catch (error) {
      if (isSubtitleError(error) && error.usage) {
        reportedCalls += 1;
        spent = addUsage(spent, error.usage);
      }
      throw error;
    }
  };
  try {
    throwIfCancelled(input.signal);
    const crossLingualPrompts = translation ? loadCrossLingualPrompts(input.prompts) : undefined;
    input.onProgress?.("正在分析全文结构");
    const structure = await runJsonStage(
      complete,
      "structure",
      crossLingualPrompts?.crossLingualStructure ?? input.prompts.structure,
      structureUser(transcript, translation),
      (value) => validateStructure(value, transcript.segments, translation?.sourceLanguage),
      input.signal,
    );
    throwIfCancelled(input.signal);
    input.onProgress?.(translation ? "正在翻译并润色全文" : "正在润色全文");
    const prose = await runJsonStage(
      complete,
      "body",
      crossLingualPrompts?.crossLingualPolish ?? input.prompts.polish,
      polishUser(transcript, structure, translation),
      (value) => validateBodies(value, structure, translation),
      input.signal,
    );
    const article = renderArticle(
      transcript,
      structure,
      prose,
      input.model,
      path.relative(path.dirname(desired), absolute).split(path.sep).join("/"),
      translation,
    );
    const queue = input.queue ?? passthroughQueue;
    const articlePath = await queue(path.dirname(desired), async () => {
      throwIfCancelled(input.signal);
      const current = await readOriginal(files, absolute, input.signal);
      if (!current.equals(original)) throw new SubtitleError("INVALID_INPUT", "原始字幕在润色期间发生变化");
      return writeNewFile(desired, article, files, input.signal);
    });
    return {
      outputPath: toPosixRelative(input.cwd, articlePath),
      transcriptPath: toPosixRelative(input.cwd, absolute),
      sectionCount: structure.sections.length,
      inputCount: transcript.segments.length,
      model: input.model.label,
      thinking: input.model.thinking,
      translated: translation !== undefined,
      sourceLanguage: transcript.language,
      ...(translation ? {
        notice: `已将 ${translation.sourceLanguageName}（${translation.sourceLanguage}）字幕自动翻译并整理为简体中文文章。`,
      } : {}),
      warnings: [...input.model.warnings],
      usage: spent,
      usageStatus: usageStatus(reportedCalls, attemptedCalls),
    };
  } catch (error) {
    const failure = isSubtitleError(error) ? error : new SubtitleError("MODEL_ERROR", "润色失败");
    failure.usage = spent;
    failure.usageStatus = usageStatus(reportedCalls, attemptedCalls);
    throw failure;
  }
}

async function runJsonStage<T>(
  complete: StageClient["complete"],
  stage: NonNullable<StageRequest["context"]>["stage"],
  system: string,
  user: string,
  validate: (value: unknown) => { value?: T; errors: string[] },
  signal?: AbortSignal,
): Promise<T> {
  let requestUser = user;
  let errors: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await complete({ system, user: requestUser, context: { stage, attempt: attempt === 0 ? 1 : 2 } }, signal);
    const parsed = parseModelJson(result.text);
    const checked = parsed.ok ? validate(parsed.value) : { errors: ["响应不是合法 JSON"] };
    if (checked.errors.length === 0 && checked.value !== undefined) return checked.value;
    errors = checked.errors;
    if (attempt === 0) {
      throwIfCancelled(signal);
      requestUser = `${user}\n\n上一次输出没有通过校验：\n${errors.map((error) => `- ${error}`).join("\n")}\n\n请只重新输出 JSON。上一次输出：\n${truncate(result.text, 4000)}`;
    }
  }
  throw new SubtitleError("INVALID_MODEL_OUTPUT", `模型输出两次都未通过校验：${errors.join("；")}`, {
    diagnostic: { stage, attempt: 2, operation: "validate", reason: "invalid_output" },
  });
}

export function validateStructure(
  value: unknown,
  segments: readonly Segment[],
  sourceLanguage?: string,
): { value?: Outline; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(value)) return { errors: ["顶层必须是对象"] };
  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!title) errors.push("title 必须是非空字符串");
  const overview = typeof value.overview === "string" ? value.overview.trim() : "";
  if (!overview) errors.push("overview 必须是非空字符串");
  const crossLingual = typeof sourceLanguage === "string" && !isChineseLanguage(sourceLanguage);
  const japanese = crossLingual && isJapaneseLanguage(sourceLanguage);
  const untranslatedInstruction = "疑似存在大段未翻译外语，请将其完整输出为简体中文";
  if (crossLingual && overview && hasUntranslatedProse(countLetters(overview), japanese)) {
    errors.push(`overview ${untranslatedInstruction}`);
  }
  if (!Array.isArray(value.sections) || value.sections.length === 0) {
    return { errors: [...errors, "sections 必须是非空数组"] };
  }
  const starts: number[] = [];
  const outlineSections: OutlineSection[] = [];
  const summaryEntries: Array<{ label: string; text: string }> = [];
  let hasMainChapter = false;
  value.sections.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`第 ${index + 1} 节不是对象`);
      starts.push(Number.NaN);
      return;
    }
    const start = item.startSegmentId;
    const validStart = typeof start === "number" && Number.isInteger(start) && start >= 1 && start <= segments.length;
    if (!validStart) errors.push(`第 ${index + 1} 节的 startSegmentId 不存在`);
    if (item.ad !== undefined && typeof item.ad !== "boolean") errors.push(`第 ${index + 1} 节的 ad 必须是布尔值`);
    starts.push(validStart ? start : Number.NaN);
    const startSegment = validStart ? segments[start - 1] : undefined;
    const base = validStart && startSegment ? {
      id: `section-${index + 1}`,
      startSegmentId: start,
      endSegmentId: segments.length,
      startSeconds: startSegment.startSeconds,
    } : undefined;
    if (item.kind === "intro") {
      if (index !== 0) errors.push("intro 只能是第一节");
      if (base) outlineSections.push({ ...base, kind: "intro" });
      return;
    }
    if (item.kind !== "chapter") {
      errors.push(`第 ${index + 1} 节的 kind 无效`);
      return;
    }
    const heading = typeof item.heading === "string" ? item.heading.trim() : "";
    if (!heading) errors.push(`第 ${index + 1} 节缺少 heading`);
    const ad = typeof item.ad === "boolean" ? { ad: item.ad } : {};
    if (item.level === 2) {
      hasMainChapter = true;
      const summary = typeof item.summary === "string" ? item.summary.trim() : "";
      if (!summary) {
        errors.push(`第 ${index + 1} 节（二级主章节）缺少 summary`);
      } else {
        if (crossLingual) summaryEntries.push({ label: `第 ${index + 1} 节（二级主章节）summary`, text: summary });
        if (base && heading) outlineSections.push({ ...base, kind: "chapter", heading, level: 2, summary, ...ad });
      }
    } else if (item.level === 3) {
      if (!hasMainChapter) errors.push("三级子章节必须位于首个二级主章节之后");
      if (base && heading) outlineSections.push({ ...base, kind: "chapter", heading, level: 3, ...ad });
    } else {
      errors.push(`第 ${index + 1} 节的 level 只能是 2 或 3`);
    }
  });
  if (crossLingual) {
    errors.push(...collectUntranslatedErrors(summaryEntries, "二级主章节 summary 汇总", untranslatedInstruction, japanese));
  }
  if (starts[0] !== 1) errors.push("第一节必须从字幕 1 开始");
  for (let index = 1; index < starts.length; index += 1) {
    const current = starts[index];
    const previous = starts[index - 1];
    if (current === undefined || previous === undefined || !(current > previous)) {
      errors.push("startSegmentId 必须严格递增");
    }
  }
  if (errors.length > 0) return { errors };
  for (let index = 1; index < outlineSections.length; index += 1) {
    const previous = outlineSections[index - 1];
    const current = outlineSections[index];
    if (previous && current) previous.endSegmentId = current.startSegmentId - 1;
  }
  return { value: { title, overview, sections: outlineSections }, errors: [] };
}

export function validateBodies(
  value: unknown,
  outline: Outline,
  translation?: Translation,
): { value?: Array<{ id: string; text: string }>; errors: string[] } {
  if (!isRecord(value) || !Array.isArray(value.sections)) return { errors: ["sections 必须是数组"] };
  const expected = outline.sections.map((section) => section.id);
  const actual = value.sections.map((item) => (isRecord(item) && typeof item.id === "string" ? item.id : ""));
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    return { errors: [`sections 必须按顺序等于 ${expected.join("、")}`] };
  }
  const bodies: Array<{ id: string; text: string }> = [];
  const errors: string[] = [];
  const rawSections = value.sections;
  expected.forEach((expectedId, index) => {
    const item = rawSections[index];
    const text = isRecord(item) && typeof item.text === "string" ? item.text.trim() : "";
    if (!text) errors.push(`${expectedId} 的 text 不能为空`);
    bodies.push({ id: expectedId, text });
  });
  if (errors.length === 0 && translation) {
    errors.push(...collectUntranslatedErrors(
      bodies.map((body) => ({ label: body.id, text: body.text })),
      "全篇正文",
      "疑似存在大段未翻译外语，请将所有章节正文完整翻译为简体中文",
      isJapaneseLanguage(translation.sourceLanguage),
    ));
  }
  return errors.length > 0 ? { errors } : { value: bodies, errors: [] };
}

function collectUntranslatedErrors(
  entries: readonly { label: string; text: string }[],
  aggregateLabel: string,
  instruction: string,
  japanese: boolean,
): string[] {
  const errors: string[] = [];
  const total: LetterCounts = { letters: 0, han: 0, kana: 0 };
  for (const entry of entries) {
    const counts = countLetters(entry.text);
    total.letters += counts.letters;
    total.han += counts.han;
    total.kana += counts.kana;
    if (hasUntranslatedProse(counts, japanese)) errors.push(`${entry.label} ${instruction}`);
  }
  if (errors.length === 0 && hasUntranslatedProse(total, japanese)) {
    errors.push(`${aggregateLabel}${instruction}`);
  }
  return errors;
}

function isJapaneseLanguage(language: string): boolean {
  return /^(?:ai-)?ja(?:-|$)/i.test(language.trim());
}

interface LetterCounts {
  letters: number;
  han: number;
  kana: number;
}

function countLetters(text: string): LetterCounts {
  const counts: LetterCounts = { letters: 0, han: 0, kana: 0 };
  // 常见 Markdown 代码块和行内代码可以保留原文，不参与正文语言比例。
  const prose = text
    .replace(/^ {0,3}(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, "")
    .replace(/`[^`\r\n]+`/g, "")
    // Math is content rather than untranslated prose; exclude display math before inline math.
    .replace(/\$\$[\s\S]*?\$\$/g, "")
    .replace(/(?<!\\)(?<!\$)\$(?!\$|\s)(?:\\.|[^$\r\n])*?(?<![\s([{（【「『“—–])\$(?![A-Za-z0-9\\$])/g, "");
  for (const char of prose) {
    if (!/\p{L}/u.test(char)) continue;
    counts.letters += 1;
    if (/\p{Script=Han}/u.test(char)) counts.han += 1;
    if (/[\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}]/u.test(char)) counts.kana += 1;
  }
  return counts;
}

function hasUntranslatedProse(counts: LetterCounts, japanese: boolean): boolean {
  // 仅检查足够长的正文；日语原文可能包含大量汉字，需要额外判断假名比例。
  return counts.letters >= 40 && (
    counts.han / counts.letters < 0.2 ||
    (japanese && counts.kana / counts.letters >= 0.25)
  );
}

export function renderArticle(
  transcript: Transcript,
  outline: Outline,
  bodies: readonly { id: string; text: string }[],
  model: ModelInfo,
  sourceTranscript: string,
  translation?: Translation,
): string {
  const metadata = {
    schemaVersion: 1,
    kind: "bilibili-polished-article",
    title: outline.title,
    videoTitle: transcript.videoTitle,
    authorName: transcript.authorName,
    authorMid: transcript.authorMid,
    publishedAt: transcript.publishedAt,
    statsFetchedAt: transcript.statsFetchedAt,
    viewCount: transcript.viewCount,
    danmakuCount: transcript.danmakuCount,
    replyCount: transcript.replyCount,
    favoriteCount: transcript.favoriteCount,
    coinCount: transcript.coinCount,
    shareCount: transcript.shareCount,
    likeCount: transcript.likeCount,
    bvid: transcript.bvid,
    page: transcript.page,
    pageTitle: transcript.pageTitle,
    source: transcript.sourceUrl,
    language: translation?.targetLanguage ?? transcript.language,
    ...(translation ? {
      sourceLanguage: translation.sourceLanguage,
      sourceLanguageName: translation.sourceLanguageName,
      translated: true,
    } : {}),
    trackKind: transcript.trackKind,
    model: model.label,
    ...(model.thinking !== undefined ? { thinking: model.thinking } : {}),
    generatedAt: new Date().toISOString(),
    sourceTranscript,
  };
  const duration = approxDuration(transcript.segments.at(-1)?.startSeconds ?? 0);
  const overviewMeta = [
    ...(transcript.authorName ? [`UP主：${transcript.authorName}`] : []),
    ...(duration ? [`视频参考约 ${duration}`] : []),
    `正文约 ${estimateWords(bodies.map((body) => body.text).join("\n"))} 字`,
    `[原片${transcript.pageCount > 1 ? `（分P ${transcript.page}）` : ""}](${transcript.sourceUrl})`,
    ...(translation ? [`源语言：${translation.sourceLanguageName}`] : []),
  ].join(" · ");
  const lines = [
    "---",
    stringify(metadata, { schema: "core", lineWidth: 0, resolveKnownTags: false }).trimEnd(),
    "---",
    "",
    `# ${outline.title}`,
    "",
    overviewMeta,
    "",
    "## 概览",
    "",
    outline.overview,
    "",
  ];
  const mainChapters = outline.sections.filter((section): section is Extract<OutlineSection, { kind: "chapter"; level: 2 }> =>
    section.kind === "chapter" && section.level === 2);
  if (mainChapters.length > 0) {
    lines.push("## 章节导览", "");
    mainChapters.forEach((chapter, index) => {
      const next = mainChapters[index + 1];
      const end = next?.startSeconds ?? transcript.segments.at(-1)?.startSeconds ?? chapter.startSeconds;
      const duration = approxDuration(end - chapter.startSeconds);
      lines.push(`- **${formatHeading(chapter.heading, chapter.ad)}** · ${jumpLink(transcript, chapter.startSeconds)}${duration ? ` · 约 ${duration}` : ""} — ${chapter.summary}`);
    });
    lines.push("");
  }
  lines.push("---", "");
  outline.sections.forEach((section, index) => {
    if (section.kind === "chapter") {
      lines.push(`${"#".repeat(section.level)} ${formatHeading(section.heading, section.ad)} ${jumpLink(transcript, section.startSeconds)}`, "");
    }
    const body = bodies[index];
    if (!body) throw new SubtitleError("MODEL_ERROR", "润色正文缺失");
    lines.push(body.text, "");
  });
  return `${lines.join("\n").trim()}\n`;
}

function formatHeading(heading: string, ad?: boolean): string {
  let cleaned = heading.trim();
  if (!ad) return cleaned;
  const prefix = /^(?:广告\s*[:：-]\s*|\[广告\]\s*|【广告】\s*)/i;
  const suffix = /\s*(?:[（(]广告[）)]|\[广告\]|【广告】)$/i;
  let previous: string;
  do {
    previous = cleaned;
    cleaned = cleaned.replace(prefix, "").trim().replace(suffix, "").trim();
  } while (cleaned !== previous);
  return cleaned ? `[广告] ${cleaned}` : "[广告]";
}

function approxDuration(seconds: number): string {
  const positive = Math.max(0, seconds);
  if (positive === 0) return "";
  if (positive < 60) return `${Math.ceil(positive)} 秒`;
  return `${Math.ceil(positive / 60)} 分钟`;
}

function estimateWords(markdown: string): number {
  const plain = markdown.replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_>#~|]/g, " ").replace(/https?:\/\/\S+/g, " ");
  return (
    plain.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}])+/gu,
    ) ?? []
  ).length;
}

function jumpLink(transcript: Transcript, startSeconds: number): string {
  const url = bilibiliVideoUrl(transcript.bvid, transcript.page, startSeconds);
  return `[▶ ${formatClock(startSeconds)}](${url})`;
}

function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const remain = whole % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${String(remain).padStart(2, "0")}`;
  return `${minutes}:${String(remain).padStart(2, "0")}`;
}

function structureUser(transcript: Transcript, translation?: Translation): string {
  const header = [
    `视频标题：${transcript.videoTitle}`,
    `分P标题：${transcript.pageTitle}`,
    `分P：${transcript.page}`,
    `来源：${transcript.sourceUrl}`,
    `语言：${transcript.language}`,
    ...(translation ? [`语言名称：${translation.sourceLanguageName}`] : []),
  ].join("\n");
  const lines = transcript.segments.map((segment) => `${segment.id}\t${segment.startSeconds}\t${segment.text}`).join("\n");
  return `${header}\n\n字幕：\n${lines}`;
}

function polishUser(transcript: Transcript, outline: Outline, translation?: Translation): string {
  return JSON.stringify(
    {
      ...translation,
      title: outline.title,
      overview: outline.overview,
      sections: outline.sections.map((section) => {
        const payload: { id: string; heading?: string; text: string } = {
          id: section.id,
          text: transcript.segments
            .slice(section.startSegmentId - 1, section.endSegmentId)
            .map((segment) => segment.text)
            .join("\n"),
        };
        if (section.kind === "chapter") payload.heading = section.heading;
        return payload;
      }),
    },
    null,
    2,
  );
}

function parseModelJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    return { ok: true, value: JSON.parse(fenced?.[1] ?? trimmed) as unknown };
  } catch {
    return { ok: false };
  }
}

async function readOriginal(files: FileStore, filePath: string, signal?: AbortSignal): Promise<Buffer> {
  let bytes: Uint8Array;
  try {
    bytes = await files.readFile(filePath, signal);
  } catch (error) {
    if (isSubtitleError(error)) throw error;
    throwIfCancelled(signal);
    throw new SubtitleError("INVALID_INPUT", "无法读取 transcriptPath");
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function defaultPolishedPath(transcriptPath: string): string {
  const extension = path.extname(transcriptPath);
  const stem = extension ? transcriptPath.slice(0, -extension.length) : transcriptPath;
  return `${stem}.polished.md`;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…`;
}
