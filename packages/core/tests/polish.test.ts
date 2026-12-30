import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import type { FileStore, ModelInfo, OutlineSection, StageRequest, Usage } from "@fukangz/core-bilibili-subtitles";
import { SubtitleError } from "@fukangz/core-bilibili-subtitles";
import { loadPrompts, polishTranscript, validateStructure } from "@fukangz/core-bilibili-subtitles";
import { passthroughQueue } from "@fukangz/core-bilibili-subtitles";
import { renderTranscriptMarkdown, type Transcript } from "@fukangz/core-bilibili-subtitles";

const prompts = { structure: "structure-prompt", polish: "polish-prompt" };

function model(): ModelInfo {
  return { label: "openai/demo", thinking: "low", warnings: [] };
}

function transcript(): Transcript {
  return {
    schemaVersion: 1,
    kind: "bilibili-subtitle",
    bvid: "BV1test",
    aid: 1,
    cid: 22,
    page: 2,
    pageCount: 3,
    pageTitle: "下集",
    videoTitle: "视频标题",
    sourceUrl: "https://www.bilibili.com/video/BV1test/?p=2",
    language: "zh-CN",
    languageName: "中文",
    trackKind: "human",
    trackId: "8",
    segments: [
      { id: 1, startSeconds: 0, text: "开头介绍这个主题。" },
      { id: 2, startSeconds: 61, text: "这里进入第一个章节，数字是 12，不是 13。" },
      { id: 3, startSeconds: 80, text: "请在 08:30 继续说明。" },
    ],
  };
}

function structure() {
  return {
    title: "标题: 文章",
    overview: "视频先解释问题背景，再给出解决方法及其适用边界。",
    sections: [
      { kind: "intro", startSegmentId: 1 },
      { kind: "chapter", heading: "第一个主题", level: 2, summary: "说明主题的关键论据与结论。", startSegmentId: 2 },
    ],
  };
}

function bodies() {
  return {
    sections: [
      { id: "section-1", text: "这是导语。" },
      { id: "section-2", text: "这里进入第一个章节，数字是 12，不是 13。请在 08:30 继续说明。" },
    ],
  };
}

function usage(input: number, output: number): Usage {
  return {
    input,
    output,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: input + output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

async function withTranscript(value: Transcript, run: (cwd: string, file: string) => Promise<void>) {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-polish-"));
  const file = "transcript.md";
  await writeFile(path.join(cwd, file), renderTranscriptMarkdown(value));
  try {
    await run(cwd, file);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test("两次成功调用生成跳转链接，第二阶段只有章节正文，且不改原始字幕", async () => {
  const calls: Array<{ system: string; user: string; context?: { stage: string; attempt: number } }> = [];
  await withTranscript(transcript(), async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    const result = await polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete: async (request) => {
        calls.push(request);
        return {
          text: calls.length === 1 ? JSON.stringify(structure()) : JSON.stringify(bodies()),
          usage: usage(calls.length, 1),
        };
      } },
    });
    assert.deepEqual(calls.map((call) => call.system), ["structure-prompt", "polish-prompt"]);
    assert.deepEqual(calls.map((call) => call.context), [{ stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 }]);
    const structureLine = calls[0]?.user.split("\n").find((line) => line.startsWith("2\t"));
    assert.equal(structureLine?.split("\t").length, 3);
    assert.equal(calls[0]?.user.includes("endSeconds"), false);
    const polishPayload = JSON.parse(calls[1]?.user ?? "{}") as {
      title: string;
      overview: string;
      sections: Array<{ id: string; heading?: string; text: string; startSeconds?: number }>;
    };
    assert.equal(polishPayload.title, "标题: 文章");
    assert.equal(polishPayload.overview, "视频先解释问题背景，再给出解决方法及其适用边界。");
    assert.equal(polishPayload.sections[1]?.text.includes("08:30"), true);
    assert.equal(JSON.stringify(polishPayload).includes("startSeconds"), false);
    assert.equal(JSON.stringify(polishPayload).includes("startSegmentId"), false);
    assert.equal(result.sectionCount, 2);
    assert.equal(result.inputCount, 3);
    assert.equal(result.model, "openai/demo");
    assert.equal(result.thinking, "low");
    assert.equal(result.usage?.input, 3);
    assert.equal(result.usage?.output, 2);
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /视频参考约 2 分钟/);
    assert.match(article, /## 概览\n\n视频先解释问题背景/);
    assert.match(article, /## 章节导览/);
    assert.match(article, /\*\*第一个主题\*\*.*说明主题的关键论据与结论。/);
    assert.match(article, /---\n\n这是导语。/);
    assert.match(article, /分P 2/);
    assert.equal("cached" in result, false);
    assert.match(article, /kind: bilibili-polished-article/);
    assert.match(article, /title: "标题: 文章"/);
    assert.match(article, /sourceTranscript: transcript\.md/);
    assert.match(article, /# 标题: 文章/);
    assert.match(article, /## 第一个主题 \[▶ 1:01\]\(https:\/\/www\.bilibili\.com\/video\/BV1test\/\?p=2&t=61\)/);
    assert.equal(article.includes("12"), true);
    assert.equal((await readFile(path.join(cwd, file))).equals(before), true);
  });
});

test("外语字幕用两阶段全文请求直接生成中文文章，保留来源和原片锚点", async () => {
  const foreign: Transcript = {
    ...transcript(),
    language: "ai-en",
    languageName: "English (AI)",
    trackKind: "ai",
    segments: [
      { id: 1, startSeconds: 0, text: "Today we will look at inference." },
      { id: 2, startSeconds: 61, text: "Look at the graph on the right:" },
      { id: 3, startSeconds: 61, text: "PyTorch handled two billion tokens." },
      { id: 4, startSeconds: 80, text: "This video is sponsored by Example." },
    ],
  };
  const outline = {
    title: "用 PyTorch 做推理",
    overview: "视频说明推理吞吐量的测量方式，并以 PyTorch 为例展示结果。",
    sections: [
      { kind: "intro", startSegmentId: 1 },
      { kind: "chapter", heading: "PyTorch 吞吐量", level: 2, summary: "展示图表中的吞吐量数据及其解读。", startSegmentId: 2 },
      { kind: "chapter", heading: "广告：Example 赞助（广告）", level: 2, summary: "介绍 Example 的赞助内容。", ad: true, startSegmentId: 4 },
    ],
  };
  const prose = { sections: [
    { id: "section-1", text: "今天我们来看看推理。" },
    { id: "section-2", text: "看右边这张图，PyTorch 处理了 20 亿个 Token。" },
    { id: "section-3", text: "本视频由 Example 赞助。" },
  ] };
  await withTranscript(foreign, async (cwd, file) => {
    const existingPath = path.join(cwd, "transcript.polished.md");
    await writeFile(existingPath, "已有文章\n");
    const before = await readFile(path.join(cwd, file));
    const requests: StageRequest[] = [];
    const result = await polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts: { ...prompts, crossLingualStructure: "translation-outline", crossLingualPolish: "translation-body" },
      client: { async complete(request) {
        requests.push(request);
        return { text: JSON.stringify(request.context?.stage === "structure" ? outline : prose), usage: usage(5, 2) };
      } },
    });

    assert.deepEqual(requests.map((request) => [request.system, request.context]), [
      ["translation-outline", { stage: "structure", attempt: 1 }],
      ["translation-body", { stage: "body", attempt: 1 }],
    ]);
    assert.match(requests[0]!.user, /语言：ai-en\n语言名称：English \(AI\)/);
    assert.match(requests[0]!.user, /1\t0\tToday we will look at inference\.\n2\t61\tLook at the graph on the right:\n3\t61\tPyTorch handled two billion tokens\.\n4\t80\tThis video is sponsored by Example\.$/);
    assert.deepEqual(JSON.parse(requests[1]!.user), {
      sourceLanguage: "ai-en",
      sourceLanguageName: "English (AI)",
      targetLanguage: "zh-CN",
      title: "用 PyTorch 做推理",
      overview: "视频说明推理吞吐量的测量方式，并以 PyTorch 为例展示结果。",
      sections: [
        { id: "section-1", text: "Today we will look at inference." },
        { id: "section-2", heading: "PyTorch 吞吐量", text: "Look at the graph on the right:\nPyTorch handled two billion tokens." },
        { id: "section-3", heading: "广告：Example 赞助（广告）", text: "This video is sponsored by Example." },
      ],
    });
    assert.equal(result.translated, true);
    assert.equal(result.sourceLanguage, "ai-en");
    assert.match(result.notice ?? "", /English \(AI\).*ai-en.*自动翻译.*简体中文/);
    assert.equal(result.usageStatus, "complete");
    assert.deepEqual(result.usage, usage(10, 4));

    assert.equal(result.outputPath, "transcript.polished-2.md");
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    const metadata = parse(article.split("---")[1] ?? "");
    assert.equal(metadata.language, "zh-CN");
    assert.equal(metadata.sourceLanguage, "ai-en");
    assert.equal(metadata.sourceLanguageName, "English (AI)");
    assert.equal(metadata.translated, true);
    assert.match(article, /源语言：English \(AI\)/);
    assert.match(article, /## PyTorch 吞吐量 \[▶ 1:01\]\(https:\/\/www\.bilibili\.com\/video\/BV1test\/\?p=2&t=61\)/);
    assert.match(article, /## \[广告\] Example 赞助 \[▶ 1:20\].*\n\n本视频由 Example 赞助。/);
    assert.match(article, /- \*\*\[广告\] Example 赞助\*\*/);
    assert.equal(await readFile(existingPath, "utf8"), "已有文章\n");
    assert.deepEqual(await readFile(path.join(cwd, file)), before);
  });
});

test("跨语润色拦截单节英文回显，即使其他章节已经翻译，修复后非覆盖保存并累计用量", async () => {
  const echo = "Read the numbers from the chart before comparing the results. Keep the original measurements so that we can verify the comparison later.";
  const foreign: Transcript = {
    ...transcript(),
    language: "ai-en",
    languageName: "English (AI)",
    segments: [
      { id: 1, startSeconds: 0, text: "Today we will explain how to read and compare measurements from different experiments." },
      { id: 2, startSeconds: 61, text: echo },
    ],
  };
  const intro = "今天我们来讲讲如何读懂不同实验的测量结果，并把它们放在一起比较。我们首先要了解图表上的数字分别代表什么，再讨论如何验证比较的结论。";
  const translated = "比较结果之前，先读取图表中的数字。保存原始测量数据，以便之后验证比较的结果。";
  await withTranscript(foreign, async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    const existing = path.join(cwd, "transcript.polished.md");
    await writeFile(existing, "已有文章\n");
    const requests: StageRequest[] = [];
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        requests.push(request);
        const response = request.context?.stage === "structure" ? structure() : { sections: [
          { id: "section-1", text: intro },
          { id: "section-2", text: request.context?.attempt === 1 ? echo : translated },
        ] };
        return { text: JSON.stringify(response), usage: usage(requests.length, 2) };
      } },
    });
    assert.deepEqual(requests.map((request) => request.context), [
      { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 }, { stage: "body", attempt: 2 },
    ]);
    assert.match(requests[2]!.user, /完整翻译为简体中文/);
    assert.match(requests[2]!.user, /- section-2.*未翻译/);
    assert.deepEqual(result.usage, usage(6, 6));
    assert.equal(result.usageStatus, "complete");
    assert.equal(result.outputPath, "transcript.polished-2.md");
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.ok(article.includes(translated));
    assert.ok(article.includes(intro));
    assert.ok(!article.includes(echo));
    assert.equal(await readFile(existing, "utf8"), "已有文章\n");
    assert.deepEqual(await readFile(path.join(cwd, file)), before);
  });
});

test("跨语润色拦截分散在多个短节中的英文回显，两次失败后不落盘并保留用量状态", async () => {
  const foreign: Transcript = {
    ...transcript(),
    language: "en-US",
    languageName: "English",
    segments: [
      { id: 1, startSeconds: 0, text: "The chart shows the change." },
      { id: 2, startSeconds: 61, text: "We compare both measurements." },
      { id: 3, startSeconds: 80, text: "The result stays the same." },
    ],
  };
  const outline = {
    title: "比较测量结果",
    overview: "讲者对比两次测量并说明结果保持一致。",
    sections: [
      { kind: "intro", startSegmentId: 1 },
      { kind: "chapter", heading: "测量值", level: 2, summary: "比较记录的两组测量值。", startSegmentId: 2 },
      { kind: "chapter", heading: "结果", level: 2, summary: "说明比较后得到的结果。", startSegmentId: 3 },
    ],
  };
  const echo = { sections: foreign.segments.map((segment) => ({ id: `section-${segment.id}`, text: segment.text })) };
  for (const { status, reports, expectedUsage } of [
    { status: "complete", reports: [usage(1, 2), usage(3, 4), usage(5, 6)], expectedUsage: usage(9, 12) },
    { status: "partial", reports: [usage(1, 2), undefined, usage(5, 6)], expectedUsage: usage(6, 8) },
    { status: "unknown", reports: [undefined, undefined, undefined], expectedUsage: undefined },
  ]) {
    await withTranscript(foreign, async (cwd, file) => {
      const before = await readFile(path.join(cwd, file));
      const requests: StageRequest[] = [];
      await assert.rejects(polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          requests.push(request);
          return {
            text: JSON.stringify(request.context?.stage === "structure" ? outline : echo),
            usage: reports[requests.length - 1],
          };
        } },
      }), (error: unknown) => {
        assert.ok(error instanceof SubtitleError);
        assert.equal(error.code, "INVALID_MODEL_OUTPUT");
        assert.deepEqual(error.details, { diagnostic: { stage: "body", attempt: 2, operation: "validate", reason: "invalid_output" } });
        assert.deepEqual(error.usage, expectedUsage);
        assert.equal(error.usageStatus, status);
        assert.doesNotMatch(error.message + JSON.stringify(error), /The chart shows the change/);
        return true;
      });
      assert.deepEqual(requests.map((request) => request.context), [
        { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 }, { stage: "body", attempt: 2 },
      ]);
      assert.match(requests[2]!.user, /- 全篇正文.*未翻译.*完整翻译为简体中文/);
      assert.deepEqual(await readdir(cwd), [file]);
      assert.deepEqual(await readFile(path.join(cwd, file)), before);
    });
  }
});

test("跨语润色对日语原文检查平假名和片假名，即使汉字占比很高也进入正文修复", async () => {
  for (const { language, original, translated, location } of [
    {
      language: "ja",
      original: ["測定結果を比較するときは、まず実験条件を確認してから、記録した数値の変化が何を表しているのかを丁寧に説明していきます。", "以上です。"],
      translated: ["比较测量结果时，先确认实验条件，再仔细说明记录的数值变化代表什么。", "以上就是全部内容。"],
      location: "section-1",
    },
    {
      language: " AI-JA-JP ",
      original: ["新型コンピューターモデル、メモリーモジュール、グラフィックプロセッサー。", "実験条件、性能測定結果、比較対象、評価方法。"],
      translated: ["新型计算机型号、内存模块和图形处理器。", "实验条件、性能测量结果、比较对象及评价方法。"],
      location: "全篇正文",
    },
  ]) {
    const foreign: Transcript = {
      ...transcript(), language, languageName: "日本語",
      segments: original.map((text, index) => ({ id: index + 1, startSeconds: index * 61, text })),
    };
    await withTranscript(foreign, async (cwd, file) => {
      const requests: StageRequest[] = [];
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          requests.push(request);
          const response = request.context?.stage === "structure" ? structure() : {
            sections: (request.context?.attempt === 1 ? original : translated)
              .map((text, index) => ({ id: `section-${index + 1}`, text })),
          };
          return { text: JSON.stringify(response), usage: usage(2, 1) };
        } },
      });
      assert.deepEqual(requests.map((request) => request.context), [
        { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 }, { stage: "body", attempt: 2 },
      ], language);
      assert.match(requests[2]!.user, new RegExp(`- ${location}.*未翻译.*完整翻译为简体中文`));
      assert.deepEqual(result.usage, usage(6, 3));
      assert.equal(result.usageStatus, "complete");
      const article = await readFile(path.join(cwd, result.outputPath), "utf8");
      for (const text of translated) assert.ok(article.includes(text));
      for (const text of original) assert.ok(!article.includes(text));
    });
  }
});

test("跨语润色直接接受保留英文技术专名和代码片段的简体中文正文", async () => {
  const outline = {
    title: "推理示例",
    overview: "说明推理示例中的函数和调用流程。",
    sections: [
      { kind: "intro", startSegmentId: 1 },
      { kind: "chapter", heading: "函数", level: 2, summary: "解释所用函数及其用途。", startSegmentId: 2 },
      { kind: "chapter", heading: "调用", level: 2, summary: "演示调用方式和输出。", startSegmentId: 3 },
    ],
  };
  const prose = { sections: [
    { id: "section-1", text: "在 PyTorch 和 vLLM 中，GPU 显存用于缓存 Key 和 Value。每生成一个 Token，都要更新缓存。" },
    { id: "section-2", text: "调用 `torch.nn.functional.scaled_dot_product_attention` 即可。" },
    { id: "section-3", text: "示例代码如下：\n\n```python\nresult = model.generate(input_ids, attention_mask=attention_mask, max_new_tokens=128)\nprint(tokenizer.batch_decode(result, skip_special_tokens=True))\n```" },
  ] };
  for (const language of ["en", "ja"]) {
    await withTranscript({ ...transcript(), language, languageName: language === "ja" ? "日本語" : "English" }, async (cwd, file) => {
      const requests: StageRequest[] = [];
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          requests.push(request);
          return { text: JSON.stringify(request.context?.stage === "structure" ? outline : prose) };
        } },
      });
      assert.deepEqual(requests.map((request) => request.context), [
        { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 },
      ], language);
      const article = await readFile(path.join(cwd, result.outputPath), "utf8");
      for (const section of prose.sections) assert.ok(article.includes(section.text));
    });
  }
});

test("跨语润色排除行内与块级 LaTeX 公式的未翻译占比，仍保留公式正文", async () => {
  const foreign: Transcript = {
    ...transcript(),
    language: "en",
    languageName: "English",
    segments: [{ id: 1, startSeconds: 0, text: "Explain the equation and its variables." }],
  };
  const formulaText = "由此可见，公式描述了变量之间的关系。当$x=1$时，导数为$f'$，行内形式为 $\\alpha + \\beta = \\gamma$。\n\n进一步可写为：\n\n$$\\frac{d}{dx} f(x) = \\lim_{h \\to 0} \\frac{f(x+h)-f(x)}{h}$$";
  const outline = { title: "变量关系", overview: "说明变量之间的关系。", sections: [{ kind: "intro", startSegmentId: 1 }] };
  await withTranscript(foreign, async (cwd, file) => {
    const requests: StageRequest[] = [];
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        requests.push(request);
        return { text: JSON.stringify(request.context?.stage === "structure"
          ? outline
          : { sections: [{ id: "section-1", text: formulaText }] }) };
      } },
    });
    assert.deepEqual(requests.map((request) => request.context), [
      { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 },
    ]);
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.ok(article.includes(formulaText));
  });
});

test("跨语正文同行美元金额与行内公式不吞掉未翻译英文正文", async () => {
  const foreign: Transcript = {
    ...transcript(),
    language: "en",
    languageName: "English",
    segments: [{ id: 1, startSeconds: 0, text: "Explain the pricing and scaling formula." }],
  };
  const outline = { title: "价格与规模", overview: "说明价格与公式。", sections: [{ kind: "intro", startSegmentId: 1 }] };
  for (const untranslated of [
    "This service costs $10 per month for every team member with scale ($n$).",
    "This service costs $10 per month—$(a+b)$ applies to every paid team.",
  ]) {
    await withTranscript(foreign, async (cwd, file) => {
      const requests: StageRequest[] = [];
      const fixed = "该服务每位团队成员每月费用为十美元，随规模线性增长。";
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          requests.push(request);
          if (request.context?.stage === "structure") return { text: JSON.stringify(outline) };
          return { text: JSON.stringify({ sections: [{ id: "section-1", text: request.context?.attempt === 1 ? untranslated : fixed }] }) };
        } },
      });
      assert.deepEqual(requests.map((request) => request.context), [
        { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 }, { stage: "body", attempt: 2 },
      ]);
      assert.match(requests[2]!.user, /- section-1.*未翻译/);
      const article = await readFile(path.join(cwd, result.outputPath), "utf8");
      assert.ok(article.includes(fixed));
    });
  }
});

test("中文忠实润色保留长外语引文，跨语润色允许简短专名", async () => {
  for (const { language, text } of [
    { language: "zh-CN", text: "Read the numbers from the chart before comparing the results. Keep the original measurements for future reference." },
    { language: "ai-zh", text: "測定結果を比較するときは、まず実験条件を確認してから、記録した数値の変化が何を表しているのかを丁寧に説明していきます。" },
    { language: "en", text: "PyTorch" },
  ]) {
    await withTranscript({ ...transcript(), language, segments: [{ id: 1, startSeconds: 0, text }] }, async (cwd, file) => {
      const requests: StageRequest[] = [];
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          requests.push(request);
          return { text: JSON.stringify(request.context?.stage === "structure"
            ? { title: "示例", overview: "示例概览。", sections: [{ kind: "intro", startSegmentId: 1 }] }
            : { sections: [{ id: "section-1", text }] }) };
        } },
      });
      assert.deepEqual(requests.map((request) => request.context), [
        { stage: "structure", attempt: 1 }, { stage: "body", attempt: 1 },
      ], language);
      assert.ok((await readFile(path.join(cwd, result.outputPath), "utf8")).includes(text));
    });
  }
});

test("中文轨道变体使用中文提示词并沿用源语言元数据", async () => {
  const builtIn = loadPrompts();
  for (const language of ["zh", "zh-CN", "zh-TW", "ai-zh", "ai-zh-Hans"]) {
    await withTranscript({ ...transcript(), language }, async (cwd, file) => {
      const requests: StageRequest[] = [];
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts: { ...builtIn, ...prompts },
        client: { async complete(request) {
          requests.push(request);
          return { text: JSON.stringify(request.context?.stage === "structure" ? structure() : bodies()) };
        } },
      });
      assert.deepEqual(requests.map((request) => request.system), [prompts.structure, prompts.polish], language);
      assert.doesNotMatch(requests[1]!.user, /"sourceLanguage"|"targetLanguage"/);
      assert.equal(result.translated, false);
      assert.equal(result.sourceLanguage, language);
      assert.equal(Object.hasOwn(result, "notice"), false);
      const article = await readFile(path.join(cwd, result.outputPath), "utf8");
      assert.match(article, new RegExp(`^language: ${language}$`, "m"));
      assert.doesNotMatch(article, /^(sourceLanguage|sourceLanguageName|translated):/m);
    });
  }
});

test("既有两字段提示词调用方对外语字幕使用内置跨语提示词", async () => {
  const foreign: Transcript = {
    ...transcript(),
    language: "ja",
    languageName: "日本語",
    segments: [{ id: 1, startSeconds: 12, text: "図をご覧ください。" }],
  };
  const builtIn = loadPrompts();
  await withTranscript(foreign, async (cwd, file) => {
    const systems: string[] = [];
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        systems.push(request.system);
        return { text: JSON.stringify(request.context?.stage === "structure"
          ? { title: "图示", overview: "讲者指向图表并说明如何阅读。", sections: [{ kind: "chapter", heading: "看图", summary: "说明图表中的数据和解读方式。", startSegmentId: 1, level: 2 }] }
          : { sections: [{ id: "section-1", text: "请看这张图。" }] }) };
      } },
    });
    assert.deepEqual(systems, [builtIn.crossLingualStructure, builtIn.crossLingualPolish]);
    assert.equal(result.translated, true);
    assert.equal(result.sourceLanguage, "ja");
  });
});

test("文章继承作者和完整统计快照，保留零值并独立记录生成时间", async (t) => {
  const generatedAt = "2026-11-13T09:00:00.000Z";
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(generatedAt) });
  const snapshots = [
    { viewCount: 123456, danmakuCount: 1234, replyCount: 56, favoriteCount: 789, coinCount: 321, shareCount: 45, likeCount: 6789 },
    { viewCount: 0, danmakuCount: 0, replyCount: 0, favoriteCount: 0, coinCount: 0, shareCount: 0, likeCount: 0 },
  ];
  for (const snapshot of snapshots) {
    const value: Transcript = {
      ...transcript(),
      authorName: '作者: "示例"',
      authorMid: 12345,
      publishedAt: "2024-01-01T12:00:00.000Z",
      statsFetchedAt: "2026-11-01T08:00:00.000Z",
      ...snapshot,
    };
    await withTranscript(value, async (cwd, file) => {
      const before = await readFile(path.join(cwd, file));
      let calls = 0;
      const result = await polishTranscript({
        transcriptPath: file,
        cwd,
        model: model(),
        prompts,
        client: { complete: async () => ({ text: JSON.stringify(++calls === 1 ? structure() : bodies()) }) },
      });
      const article = await readFile(path.join(cwd, result.outputPath), "utf8");
      assert.deepEqual(parse(article.split("---")[1] ?? ""), {
        schemaVersion: 1,
        kind: "bilibili-polished-article",
        title: "标题: 文章",
        videoTitle: value.videoTitle,
        authorName: value.authorName,
        authorMid: value.authorMid,
        publishedAt: value.publishedAt,
        statsFetchedAt: value.statsFetchedAt,
        ...snapshot,
        bvid: value.bvid,
        page: value.page,
        pageTitle: value.pageTitle,
        source: value.sourceUrl,
        language: value.language,
        trackKind: value.trackKind,
        model: "openai/demo",
        thinking: "low",
        generatedAt,
        sourceTranscript: file,
      });
      assert.equal(calls, 2);
      assert.equal((await readFile(path.join(cwd, file))).equals(before), true);
    });
  }
});

test("旧字幕缺少作者与统计时省略字段，不补零或伪造采集时间", async (t) => {
  const generatedAt = "2026-11-13T09:00:00.000Z";
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(generatedAt) });
  await withTranscript(transcript(), async (cwd, file) => {
    let calls = 0;
    const result = await polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts,
      client: { complete: async () => ({ text: JSON.stringify(++calls === 1 ? structure() : bodies()) }) },
    });
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.deepEqual(parse(article.split("---")[1] ?? ""), {
      schemaVersion: 1,
      kind: "bilibili-polished-article",
      title: "标题: 文章",
      videoTitle: "视频标题",
      bvid: "BV1test",
      page: 2,
      pageTitle: "下集",
      source: "https://www.bilibili.com/video/BV1test/?p=2",
      language: "zh-CN",
      trackKind: "human",
      model: "openai/demo",
      thinking: "low",
      generatedAt,
      sourceTranscript: file,
    });
  });
});

test("同一秒的多条字幕仍按 id 切分", () => {
  const segments = [
    { id: 1, startSeconds: 10, text: "甲" },
    { id: 2, startSeconds: 10, text: "乙" },
  ];
  const outline = validateStructure(
    {
      title: "文",
      overview: "概览。",
      sections: [
        { kind: "chapter", heading: "前", summary: "前节内容。", level: 2, startSegmentId: 1 },
        { kind: "chapter", heading: "后", summary: "后节内容。", level: 2, startSegmentId: 2 },
      ],
    },
    segments,
  );
  assert.equal(outline.errors.length, 0);
  assert.equal(outline.value?.sections[0]?.endSegmentId, 1);
  assert.equal(outline.value?.sections[1]?.startSegmentId, 2);
  assert.equal(outline.value?.sections[1]?.startSeconds, 10);
});

test("文章时长估算为不足一分钟时显示秒数，零时长省略，分钟继续向上取整", async () => {
  const short: Transcript = {
    ...transcript(),
    segments: [
      { id: 1, startSeconds: 0, text: "开头。" },
      { id: 2, startSeconds: 5, text: "章节正文。" },
      { id: 3, startSeconds: 50, text: "结束。" },
    ],
  };
  await withTranscript(short, async (cwd, file) => {
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        return { text: JSON.stringify(request.context?.stage === "structure" ? {
          title: "短视频", overview: "概览。", sections: [
            { kind: "intro", startSegmentId: 1 },
            { kind: "chapter", heading: "短章节", level: 2, summary: "说明章节内容。", startSegmentId: 2 },
          ],
        } : bodies()) };
      } },
    });
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /视频参考约 50 秒/);
    assert.match(article, /\[▶ 0:05\].*约 45 秒/);
  });

  const zero: Transcript = {
    ...short,
    segments: [{ id: 1, startSeconds: 0, text: "唯一字幕。" }],
  };
  await withTranscript(zero, async (cwd, file) => {
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        return { text: JSON.stringify(request.context?.stage === "structure" ? {
          title: "零时长", overview: "概览。", sections: [
            { kind: "chapter", heading: "章节", level: 2, summary: "内容。", startSegmentId: 1 },
          ],
        } : { sections: [{ id: "section-1", text: "正文。" }] }) };
      } },
    });
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.doesNotMatch(article, /视频参考约|约 \d+ 秒|约 \d+ 分钟/);
  });
});

test("公开章节类型要求二级主章节摘要但允许三级章节省略摘要", () => {
  // @ts-expect-error 二级主章节的 summary 是公开类型契约的一部分。
  const missingMainSummary: OutlineSection = {
    kind: "chapter", heading: "缺少摘要", level: 2,
    id: "invalid", startSegmentId: 1, endSegmentId: 1, startSeconds: 0,
  };
  const main: OutlineSection = {
    kind: "chapter", heading: "主章节", level: 2, summary: "主章节摘要。",
    id: "main", startSegmentId: 1, endSegmentId: 2, startSeconds: 0,
  };
  const subsection: OutlineSection = {
    kind: "chapter", heading: "子章节", level: 3,
    id: "sub", startSegmentId: 2, endSegmentId: 2, startSeconds: 10,
  };
  assert.ok(missingMainSummary);
  assert.equal(main.level, 2);
  assert.equal(subsection.level, 3);
});

test("结构校验要求概览、主章节摘要和布尔广告标记，并禁止游离三级章节", () => {
  const segments = transcript().segments;
  const result = validateStructure({
    title: "文章",
    overview: "概览。",
    sections: [
      { kind: "chapter", heading: "子节", level: 3, startSegmentId: 1 },
      { kind: "chapter", heading: "广告：赞助商（广告）", level: 2, summary: "介绍赞助内容。", ad: "yes", startSegmentId: 2 },
    ],
  }, segments);
  assert.equal(result.value, undefined);
  assert.match(result.errors.join("\n"), /三级子章节必须位于首个二级主章节之后/);
  assert.match(result.errors.join("\n"), /ad 必须是布尔值/);
  assert.equal(validateStructure({ title: "文章", sections: [{ kind: "intro", startSegmentId: 1 }] }, segments).value, undefined);
  const blankOverview = validateStructure({
    title: "文章",
    overview: "   ",
    sections: [{ kind: "chapter", heading: "章", level: 2, summary: "摘要。", startSegmentId: 1 }],
  }, segments);
  assert.equal(blankOverview.value, undefined);
  assert.match(blankOverview.errors.join("\n"), /overview 必须是非空字符串/);
  for (const section of [
    { kind: "chapter", heading: "章", level: 2, startSegmentId: 1 },
    { kind: "chapter", heading: "章", level: 2, summary: "   ", startSegmentId: 1 },
  ]) {
    const missingSummary = validateStructure({ title: "文章", overview: "概览。", sections: [section] }, segments);
    assert.equal(missingSummary.value, undefined);
    assert.match(missingSummary.errors.join("\n"), /第 1 节（二级主章节）缺少 summary/);
  }
});

test("跨语结构校验拦截概览和主章节摘要的未翻译回显，并豁免代码、公式与技术专名", () => {
  const segments = transcript().segments;
  const foreign = {
    title: "文章",
    overview: "Read the numbers from the chart before comparing the results and keep the original measurements for later verification.",
    sections: [
      { kind: "chapter", heading: "结果", level: 2, summary: "先比较图表中的数字，再验证测量结果是否支持这个结论。", startSegmentId: 1 },
    ],
  };
  const overviewResult = validateStructure(foreign, segments, "en");
  assert.equal(overviewResult.value, undefined);
  assert.match(overviewResult.errors.join("\n"), /overview.*未翻译/);

  const summaryResult = validateStructure({
    ...foreign,
    overview: "先比较图表中的数字，再验证测量结果是否支持这个结论。",
    sections: [{ ...foreign.sections[0], summary: "Read the numbers from the chart before comparing the results and keep the original measurements for later verification." }],
  }, segments, "en");
  assert.equal(summaryResult.value, undefined);
  assert.match(summaryResult.errors.join("\n"), /summary.*未翻译/);
  assert.doesNotMatch(summaryResult.errors.join("\n"), /summary 汇总/);

  const accepted = validateStructure({
    ...foreign,
    overview: "使用 PyTorch、LDI 和 Spring Boot 完成部署，并解释它们在整个工作流程中的作用。公式 $\\alpha + \\beta = \\gamma$ 只保留原始记号。",
    sections: [{ ...foreign.sections[0], summary: "先用 `torch.compile` 优化 PyTorch，再比较 LDI 与 Spring Boot 的部署路径。$$x = y + z$$" }],
  }, segments, "en");
  assert.equal(accepted.errors.length, 0);
  assert.ok(accepted.value);

  const japanese = validateStructure({
    ...foreign,
    overview: "グラフの数値を比較し、測定結果を確認してから結論を検証する方法を詳しく説明します。実験条件と記録内容を順番に確認します。",
    sections: [{ ...foreign.sections[0], summary: "グラフの数値を読み取り、測定結果を比較して結論を検証する手順を詳しく説明します。実験条件と記録内容を確認します。" }],
  }, segments, "ja");
  assert.equal(japanese.value, undefined);
  assert.match(japanese.errors.join("\n"), /overview.*未翻译/);

  const chinese = validateStructure(foreign, segments, "zh-CN");
  assert.ok(chinese.value);
  assert.equal(chinese.errors.length, 0);
});

test("跨语结构校验聚合短摘要，并且美元金额不吞掉同一行英文正文", () => {
  const segments = transcript().segments;
  const shortSummaries = validateStructure({
    title: "文章",
    overview: "中文概览。",
    sections: [
      { kind: "chapter", heading: "一", level: 2, summary: "Read the chart numbers now.", startSegmentId: 1 },
      { kind: "chapter", heading: "二", level: 2, summary: "Compare all chart results now.", startSegmentId: 2 },
    ],
  }, segments, "en");
  assert.equal(shortSummaries.value, undefined);
  assert.equal(shortSummaries.errors.length, 1);
  assert.match(shortSummaries.errors[0]!, /二级主章节 summary 汇总.*未翻译/);

  for (const overview of [
    "We charge $10 per month for access, while the annual plan costs $20 per year for teams.",
    "This service costs $10 per month for every team member with scale ($n$).",
    "This service costs $10 per month—$(a+b)$ applies to every paid team.",
  ]) {
    const money = validateStructure({
      title: "文章",
      overview,
      sections: [{ kind: "chapter", heading: "价格", level: 2, summary: "费用方案说明。", startSegmentId: 1 }],
    }, segments, "en");
    assert.equal(money.value, undefined);
    assert.match(money.errors.join("\n"), /overview.*未翻译/);
  }

  const validMath = validateStructure({
    title: "文章",
    overview: "当$x=1$时，导数为$f'$，说明曲线在该处的变化率，同时保留公式本身。",
    sections: [{ kind: "chapter", heading: "导数", level: 2, summary: "说明当$x=1$时$f'$的含义。", startSegmentId: 1 }],
  }, segments, "en");
  assert.ok(validMath.value);
  assert.equal(validMath.errors.length, 0);
});

test("广告标题只在 ad 为 true 时规范化，缺省作者与纯 Markdown 导览正常渲染", async () => {
  const outline = {
    title: "文章",
    overview: "概览内容。",
    sections: [
      { kind: "chapter", heading: "广告：赞助商【广告】", level: 2, summary: "介绍赞助内容。", ad: true, startSegmentId: 1 },
      { kind: "chapter", heading: "未列入导览的子节", level: 3, startSegmentId: 2 },
      { kind: "chapter", heading: "广告：普通标题（广告）", level: 2, summary: "说明普通标题。", ad: false, startSegmentId: 3 },
    ],
  };
  const input = { ...transcript(), authorName: undefined };
  await withTranscript(input, async (cwd, file) => {
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        return { text: JSON.stringify(request.context?.stage === "structure" ? outline : {
          sections: [
            { id: "section-1", text: "赞助正文。" },
            { id: "section-2", text: "子节正文。" },
            { id: "section-3", text: "主节正文。" },
          ],
        }) };
      } },
    });
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /\*\*\[广告\] 赞助商\*\*/);
    assert.match(article, /\*\*广告：普通标题（广告）\*\*/);
    assert.doesNotMatch(article, /UP主：|作者：|<a id=/);
    assert.equal((article.match(/## 章节导览/g) ?? []).length, 1);
    assert.doesNotMatch(article.slice(article.indexOf("## 章节导览"), article.indexOf("---", article.indexOf("## 章节导览"))), /未列入导览/);
    assert.match(article, /\[▶ 0:00\].*约 2 分钟/);
  });
});

test("文章字数保留可见 Markdown 链接文字，纯导语文章省略章节导览", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        return { text: JSON.stringify(request.context?.stage === "structure"
          ? { title: "文章", overview: "概览。", sections: [{ kind: "intro", startSegmentId: 1 }] }
          : { sections: [{ id: "section-1", text: "点开[帮助文档](https://example.com)了解详情。" }] }) };
      } },
    });
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /正文约 10 字/);
    assert.doesNotMatch(article, /## 章节导览/);
  });
});

test("文章字数在无空格中英数混排时按 CJK 单字与 ASCII 连续词分别计数", async () => {
  for (const [text, expected] of [
    ["B站视频字幕润色", 8],
    ["第1步建立问题地图", 9],
    ["B站第1步读AI文档", 9],
  ] as const) {
    await withTranscript(transcript(), async (cwd, file) => {
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          return { text: JSON.stringify(request.context?.stage === "structure"
            ? { title: "文章", overview: "概览。", sections: [{ kind: "intro", startSegmentId: 1 }] }
            : { sections: [{ id: "section-1", text }] }) };
        } },
      });
      const article = await readFile(path.join(cwd, result.outputPath), "utf8");
      assert.match(article, new RegExp(`正文约 ${expected} 字`));
    });
  }
});

test("结构新字段校验失败触发单次格式修复，两次均失败时拒绝落盘并累计用量", async () => {
  const invalidStructure = {
    title: "文章",
    overview: "   ",
    sections: [
      { kind: "chapter", heading: "游离小节", level: 3, startSegmentId: 1 },
      { kind: "chapter", heading: "主节", level: 2, ad: "yes", startSegmentId: 2 },
    ],
  };
  await withTranscript(transcript(), async (cwd, file) => {
    const requests: StageRequest[] = [];
    const result = await polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        requests.push(request);
        if (request.context?.stage === "structure") {
          return {
            text: JSON.stringify(request.context.attempt === 1 ? invalidStructure : structure()),
            usage: usage(requests.length, 1),
          };
        }
        return { text: JSON.stringify(bodies()), usage: usage(requests.length, 1) };
      } },
    });
    assert.deepEqual(requests.map((request) => request.context), [
      { stage: "structure", attempt: 1 }, { stage: "structure", attempt: 2 }, { stage: "body", attempt: 1 },
    ]);
    assert.match(requests[1]!.user, /overview 必须是非空字符串/);
    assert.match(requests[1]!.user, /三级子章节必须位于首个二级主章节之后/);
    assert.match(requests[1]!.user, /第 2 节的 ad 必须是布尔值/);
    assert.match(requests[1]!.user, /第 2 节（二级主章节）缺少 summary/);
    assert.deepEqual(result.usage, usage(6, 3));
    assert.equal(result.usageStatus, "complete");
    assert.match(await readFile(path.join(cwd, result.outputPath), "utf8"), /## 概览/);
  });

  await withTranscript(transcript(), async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    const requests: StageRequest[] = [];
    await assert.rejects(polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        requests.push(request);
        return {
          text: JSON.stringify({
            title: "文章",
            overview: "   ",
            sections: [{ kind: "chapter", heading: "主节", level: 2, startSegmentId: 1 }],
          }),
          usage: usage(requests.length, 2),
        };
      } },
    }), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "INVALID_MODEL_OUTPUT");
      assert.deepEqual(error.details, { diagnostic: { stage: "structure", attempt: 2, operation: "validate", reason: "invalid_output" } });
      assert.deepEqual(error.usage, usage(3, 4));
      assert.equal(error.usageStatus, "complete");
      return true;
    });
    assert.deepEqual(requests.map((request) => request.context), [
      { stage: "structure", attempt: 1 }, { stage: "structure", attempt: 2 },
    ]);
    assert.deepEqual(await readdir(cwd), [file]);
    assert.deepEqual(await readFile(path.join(cwd, file)), before);
  });
});

test("跨语结构概览和主章节摘要首次回显时只修复一次，并累计用量后继续正文阶段", async () => {
  for (const { language, languageName, untranslated } of [
    {
      language: "en",
      languageName: "English",
      untranslated: "Read the numbers from the chart before comparing the results and keep the original measurements for later verification.",
    },
    {
      language: "ja",
      languageName: "日本語",
      untranslated: "グラフの数値を比較し、測定結果を確認してから結論を検証する方法を詳しく説明します。実験条件と記録内容を順番に確認します。",
    },
  ]) {
    const foreign: Transcript = {
      ...transcript(),
      language,
      languageName,
      segments: [
        { id: 1, startSeconds: 0, text: "The source transcript starts here." },
        { id: 2, startSeconds: 61, text: "The main chapter follows." },
      ],
    };
    await withTranscript(foreign, async (cwd, file) => {
      const requests: StageRequest[] = [];
      const good = {
        title: "比较测量结果",
        overview: "先比较图表中的数字，再验证测量结果是否支持结论。",
        sections: [{ kind: "chapter", heading: "测量结果", level: 2, summary: "比较图表中的测量值并验证结论。", startSegmentId: 1 }],
      };
      const result = await polishTranscript({
        cwd, transcriptPath: file, model: model(), prompts,
        client: { async complete(request) {
          requests.push(request);
          if (request.context?.stage === "structure") {
            return {
              text: JSON.stringify(request.context.attempt === 1 ? {
                ...good,
                overview: untranslated,
                sections: [{ ...good.sections[0], summary: untranslated }],
              } : good),
              usage: usage(requests.length, 1),
            };
          }
          return { text: JSON.stringify({ sections: [{ id: "section-1", text: "这是完整的中文正文。" }] }), usage: usage(requests.length, 1) };
        } },
      });
      assert.deepEqual(requests.map((request) => request.context), [
        { stage: "structure", attempt: 1 }, { stage: "structure", attempt: 2 }, { stage: "body", attempt: 1 },
      ], language);
      assert.match(requests[1]!.user, /完整.*简体中文/);
      assert.match(requests[1]!.user, /overview|summary/);
      assert.deepEqual(result.usage, usage(6, 3), language);
      assert.equal(result.usageStatus, "complete");
      assert.match(await readFile(path.join(cwd, result.outputPath), "utf8"), /这是完整的中文正文。/);
    });
  }
});

test("跨语结构概览或主章节摘要两次回显时拒绝正文阶段、不落盘并保留诊断与用量", async () => {
  const foreign: Transcript = { ...transcript(), language: "en-US", languageName: "English" };
  const untranslated = "Read the numbers from the chart before comparing the results and keep the original measurements for later verification.";
  await withTranscript(foreign, async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    const requests: StageRequest[] = [];
    await assert.rejects(polishTranscript({
      cwd, transcriptPath: file, model: model(), prompts,
      client: { async complete(request) {
        requests.push(request);
        return {
          text: JSON.stringify({
            title: "文章",
            overview: untranslated,
            sections: [{ kind: "chapter", heading: "结果", level: 2, summary: untranslated, startSegmentId: 1 }],
          }),
          usage: usage(requests.length, 2),
        };
      } },
    }), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "INVALID_MODEL_OUTPUT");
      assert.deepEqual(error.details, { diagnostic: { stage: "structure", attempt: 2, operation: "validate", reason: "invalid_output" } });
      assert.deepEqual(error.usage, usage(3, 4));
      assert.equal(error.usageStatus, "complete");
      return true;
    });
    assert.deepEqual(requests.map((request) => request.context), [
      { stage: "structure", attempt: 1 }, { stage: "structure", attempt: 2 },
    ]);
    assert.match(requests[1]!.user, /完整.*简体中文/);
    assert.deepEqual(await readdir(cwd), [file]);
    assert.deepEqual(await readFile(path.join(cwd, file)), before);
  });
});

test("错误的字幕编号不会被改成最近时间，修复一次后仍失败就不保存文章", async () => {
  const explained = validateStructure(
    { title: "文", overview: "概览。", sections: [{ kind: "chapter", heading: "章", summary: "内容。", level: 2, startSegmentId: 99 }] },
    transcript().segments,
  );
  assert.equal(explained.value, undefined);
  assert.match(explained.errors.join("\n"), /不存在/);
  await withTranscript(transcript(), async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    await assert.rejects(
      () => polishTranscript({
        transcriptPath: file,
        cwd,
        model: model(),
        prompts,
        queue: passthroughQueue,
      client: { complete: async () => ({ text: JSON.stringify({ title: "文", overview: "概览。", sections: [{ kind: "chapter", heading: "章", summary: "内容。", level: 2, startSegmentId: 99 }] }), usage: usage(1, 1) }) },
      }),
      /INVALID_MODEL_OUTPUT/,
    );
    assert.deepEqual(await readdir(cwd), ["transcript.md"]);
    assert.equal((await readFile(path.join(cwd, file))).equals(before), true);
  });
});

test("第一次结构无效时只修复一次；再次润色会重新调用模型", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    let calls = 0;
    const result = await polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete: async () => {
        calls += 1;
        if (calls === 1) return { text: "不是 JSON", usage: usage(1, 1) };
        if (calls === 2) return { text: JSON.stringify(structure()), usage: usage(4, 1) };
        return { text: JSON.stringify(bodies()), usage: usage(1, 1) };
      } },
    });
    assert.equal(calls, 3);
    assert.equal(result.usage?.input, 6);
    const again = await polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete: async () => {
        calls += 1;
        return { text: calls === 4 ? JSON.stringify(structure()) : JSON.stringify(bodies()), usage: usage(1, 1) };
      } },
    });
    assert.equal(calls, 5);
    assert.equal(again.outputPath, "transcript.polished-2.md");
    assert.notEqual(again.outputPath, result.outputPath);
  });
});

test("最终用量区分未知、部分阶段报告和真实零值", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    let calls = 0;
    const unknown = await polishTranscript({
      transcriptPath: file, cwd, model: model(), prompts, client: { complete: async () => ({ text: JSON.stringify(++calls === 1 ? structure() : bodies()) }) },
    });
    assert.equal(unknown.usage, undefined);
    assert.equal(unknown.usageStatus, "unknown");
  });
  await withTranscript(transcript(), async (cwd, file) => {
    let calls = 0;
    const partial = await polishTranscript({
      transcriptPath: file, cwd, model: model(), prompts, client: { complete: async () => ++calls === 1
        ? { text: JSON.stringify(structure()), usage: usage(3, 2) }
        : { text: JSON.stringify(bodies()) } },
    });
    assert.deepEqual(partial.usage, usage(3, 2));
    assert.equal(partial.usageStatus, "partial");
  });
  await withTranscript(transcript(), async (cwd, file) => {
    let calls = 0;
    const zero = await polishTranscript({
      transcriptPath: file, cwd, model: model(), prompts, client: { complete: async () => ({ text: JSON.stringify(++calls === 1 ? structure() : bodies()), usage: usage(0, 0) }) },
    });
    assert.equal(zero.usage?.totalTokens, 0);
    assert.equal(zero.usageStatus, "complete");
  });
});

test("截断和取消不留下文章，润色文件在模型调用前失败", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    await assert.rejects(
      () => polishTranscript({
        transcriptPath: file,
        cwd,
        model: model(),
        prompts,
        queue: passthroughQueue,
        client: { complete: async () => {
          throw new SubtitleError("OUTPUT_TRUNCATED", "模型输出被截断，未保存为完整文章");
        } },
      }),
      /OUTPUT_TRUNCATED/,
    );
    assert.deepEqual(await readdir(cwd), ["transcript.md"]);
  });

  await withTranscript(transcript(), async (cwd, file) => {
    const controller = new AbortController();
    let calls = 0;
    await assert.rejects(
      () => polishTranscript({
        transcriptPath: file,
        cwd,
        model: model(),
        prompts,
        queue: passthroughQueue,
        signal: controller.signal,
        client: { complete: async () => {
          calls += 1;
          controller.abort();
          return { text: JSON.stringify(structure()), usage: usage(2, 2) };
        } },
      }),
      /CANCELLED/,
    );
    assert.equal(calls, 1);
    assert.deepEqual(await readdir(cwd), ["transcript.md"]);
  });

  await withTranscript(transcript(), async (cwd, file) => {
    const article = [
      "---",
      "schemaVersion: 1",
      "kind: bilibili-polished-article",
      "title: 文章",
      "---",
      "",
      "# 文章",
      "",
    ].join("\n");
    await writeFile(path.join(cwd, "article.md"), article);
    await assert.rejects(
      () => polishTranscript({
        transcriptPath: "article.md",
        cwd,
        model: model(),
        prompts,
        queue: passthroughQueue,
        client: { complete: async () => {
          throw new Error("不应调用");
        } },
      }),
      /润色文章/,
    );
    assert.equal(await readFile(path.join(cwd, file), "utf8"), renderTranscriptMarkdown(transcript()));
  });
});

test("手动修改正文后，下一次润色使用修改后的内容", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    const absolute = path.join(cwd, file);
    const edited = (await readFile(absolute, "utf8")).replace("开头介绍这个主题。", "用户改过的开头。");
    await writeFile(absolute, edited);
    let polishText = "";
    await polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete: async (request) => {
        if (request.system === "polish-prompt") polishText = request.user;
        return {
          text: request.system === "structure-prompt" ? JSON.stringify(structure()) : JSON.stringify(bodies()),
          usage: usage(1, 1),
        };
      } },
    });
    assert.match(polishText, /用户改过的开头。/);
    assert.equal(await readFile(absolute, "utf8"), edited);
  });
});

test("原始字幕在模型生成或排队期间变更时拒绝保存文章并保留用量", async () => {
  for (const changeDuring of ["model", "queue"] as const) {
    await withTranscript(transcript(), async (cwd, file) => {
      const absolute = path.join(cwd, file);
      const edited = renderTranscriptMarkdown(transcript()).replace("开头介绍这个主题。", "用户改过的开头。");
      await assert.rejects(() => polishTranscript({
        transcriptPath: file,
        cwd,
        model: model(),
        prompts,
        queue: async (_directory, write) => {
          if (changeDuring === "queue") await writeFile(absolute, edited);
          return write();
        },
        client: { complete: async (request) => {
          if (changeDuring === "model" && request.system === "polish-prompt") await writeFile(absolute, edited);
          return {
            text: request.system === "structure-prompt" ? JSON.stringify(structure()) : JSON.stringify(bodies()),
            usage: usage(1, 1),
          };
        } },
      }), (error: unknown) => {
        assert.ok(error instanceof SubtitleError);
        assert.equal(error.code, "INVALID_INPUT");
        assert.match(error.message, /原始字幕在润色期间发生变化/);
        assert.equal(error.usage?.input, 2);
        assert.equal(error.usage?.output, 2);
        return true;
      });
      assert.deepEqual(await readdir(cwd), ["transcript.md"], changeDuring);
      assert.equal(await readFile(absolute, "utf8"), edited);
    });
  }
});

test("指定当前目录、重复目标和输入路径本身都不会覆盖已有文件", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    await writeFile(path.join(cwd, "文章.md"), "已有文章\n");
    const complete = async (request: { system: string }) => ({
      text: request.system === "structure-prompt" ? JSON.stringify(structure()) : JSON.stringify(bodies()),
      usage: usage(1, 1),
    });
    const placed = await polishTranscript({
      transcriptPath: file,
      outputPath: "./文章.md",
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete },
    });
    assert.equal(placed.outputPath, "文章-2.md");
    assert.equal(await readFile(path.join(cwd, "文章.md"), "utf8"), "已有文章\n");
    assert.match(await readFile(path.join(cwd, placed.outputPath), "utf8"), /这是导语。/);

    const same = await polishTranscript({
      transcriptPath: file,
      outputPath: file,
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete },
    });
    assert.notEqual(same.outputPath, file);
    assert.equal((await readFile(path.join(cwd, file))).equals(before), true);
    assert.match(await readFile(path.join(cwd, same.outputPath), "utf8"), /kind: bilibili-polished-article/);
  });
});

test("宿主文件接口接管读取与写入：读两次原文、已存在目标顺延，读取失败报告输入错误", async () => {
  const cwd = path.join(tmpdir(), "bili-virtual-polish");
  const source = path.join(cwd, "sub", "transcript.md");
  const original = new TextEncoder().encode(renderTranscriptMarkdown(transcript()));
  const reads: string[] = [];
  const created = new Map<string, string>();
  const controller = new AbortController();
  const files: FileStore = {
    readFile: async (file, signal) => {
      assert.equal(signal, controller.signal);
      reads.push(file);
      if (file !== source) throw new Error("not found");
      return original;
    },
    createIfAbsent: async (file, content, signal) => {
      assert.equal(signal, controller.signal);
      if (file.endsWith("transcript.polished.md")) return false;
      created.set(file, content);
      return true;
    },
  };
  const complete = async (request: { system: string }) => ({
    text: request.system === "structure-prompt" ? JSON.stringify(structure()) : JSON.stringify(bodies()),
  });
  const result = await polishTranscript({
    transcriptPath: "sub/transcript.md", cwd, model: model(), prompts, files, signal: controller.signal, client: { complete },
  });
  assert.equal(result.outputPath, "sub/transcript.polished-2.md");
  assert.deepEqual(reads, [source, source]);
  assert.match(created.get(path.join(cwd, "sub", "transcript.polished-2.md")) ?? "", /sourceTranscript: transcript\.md/);
  await assert.rejects(
    polishTranscript({ transcriptPath: "missing.md", cwd, model: model(), prompts, files, signal: controller.signal, client: { complete } }),
    /INVALID_INPUT: 无法读取 transcriptPath/,
  );
});

test("并发润色同一目标得到不同完整文件", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    const before = await readFile(path.join(cwd, file));
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = 0;
    const pending = Promise.all([0, 1].map(() => polishTranscript({
      transcriptPath: file,
      cwd,
      model: model(),
      prompts,
      queue: passthroughQueue,
      client: { complete: async (request) => {
        if (request.system === "structure-prompt") {
          entered += 1;
          if (entered === 2) release?.();
          await gate;
        }
        return {
          text: request.system === "structure-prompt" ? JSON.stringify(structure()) : JSON.stringify(bodies()),
          usage: usage(1, 1),
        };
      } },
    })));
    const [left, right] = await pending;
    assert.ok(left && right);
    assert.notEqual(left.outputPath, right.outputPath);
    assert.match(await readFile(path.join(cwd, left.outputPath), "utf8"), /这是导语。/);
    assert.match(await readFile(path.join(cwd, right.outputPath), "utf8"), /这是导语。/);
    assert.equal((await readFile(path.join(cwd, file))).equals(before), true);
  });
});

test("信号贯穿结构生成、正文生成及各自格式修复，阶段上下文不混入提示词", async () => {
  await withTranscript(transcript(), async (cwd, file) => {
    const controller = new AbortController();
    let calls = 0;
    const result = await polishTranscript({
      cwd, transcriptPath: file, prompts, signal: controller.signal,
      model: { label: "generic/model", warnings: ["adapter-warning"] },
      client: { async complete(request, signal) {
        assert.equal(signal, controller.signal);
        calls += 1;
        assert.deepEqual(request.context, [
          { stage: "structure", attempt: 1 }, { stage: "structure", attempt: 2 },
          { stage: "body", attempt: 1 }, { stage: "body", attempt: 2 },
        ][calls - 1]);
        assert.doesNotMatch(request.system + request.user, /"stage"|"attempt"/);
        return { text: calls % 2 === 1 ? "invalid JSON" : JSON.stringify(calls === 2 ? structure() : bodies()) };
      } },
    });
    assert.equal(calls, 4);
    assert.equal(result.thinking, undefined);
    assert.equal(result.usage?.cost, undefined);
    assert.deepEqual(result.warnings, ["adapter-warning"]);
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /model: generic\/model/);
    assert.doesNotMatch(article, /thinking:/);
  });
});

test("失败和取消保留已完成阶段与修复的用量，且不重复累计", async () => {
  for (const mode of ["repair-error", "repair-cancel", "prose-repair-error", "invalid-twice", "unexpected-error"] as const) {
    await withTranscript(transcript(), async (cwd, file) => {
      const controller = new AbortController();
      let calls = 0;
      const expectedInput = mode === "prose-repair-error" ? 6 : mode === "repair-cancel" || mode === "unexpected-error" ? 1 : 3;
      await assert.rejects(() => polishTranscript({
        cwd, transcriptPath: file, prompts, model: model(), signal: controller.signal,
        client: { async complete(_request, signal) {
          assert.equal(signal, controller.signal);
          calls += 1;
          if (mode === "prose-repair-error" && calls === 1) return { text: JSON.stringify(structure()), usage: usage(1, 1) };
          const invalidCall = mode === "prose-repair-error" ? 2 : 1;
          if (calls === invalidCall || mode === "invalid-twice") {
            if (mode === "repair-cancel") controller.abort();
            return { text: "invalid JSON", usage: usage(calls, 1) };
          }
          if (mode === "unexpected-error") throw new Error("unexpected adapter failure");
          const failure = new SubtitleError("OUTPUT_TRUNCATED", "truncated");
          failure.usage = usage(calls, 1);
          throw failure;
        } },
      }), (error: unknown) => {
        assert.ok(error instanceof SubtitleError);
        assert.equal(error.usage?.input, expectedInput, mode);
        assert.equal(error.code, mode === "repair-cancel" ? "CANCELLED" : mode === "unexpected-error" ? "MODEL_ERROR" : mode === "invalid-twice" ? "INVALID_MODEL_OUTPUT" : "OUTPUT_TRUNCATED");
        if (mode === "invalid-twice") assert.deepEqual(error.details?.diagnostic, { stage: "structure", attempt: 2, operation: "validate", reason: "invalid_output" });
        return true;
      });
      assert.deepEqual(await readdir(cwd), ["transcript.md"]);
    });
  }
});

test("短正文仅保留模型适配器报告的告警", async () => {
  const long = transcript();
  long.segments = long.segments.map((segment) => ({ ...segment, text: "内容".repeat(80) }));
  await withTranscript(long, async (cwd, file) => {
    const result = await polishTranscript({
      transcriptPath: file,
      cwd,
      model: { ...model(), warnings: ["adapter-warning"] },
      prompts,
      queue: passthroughQueue,
      client: { complete: async (request) => ({
        text: request.system === "structure-prompt" ? JSON.stringify(structure()) : JSON.stringify({
          sections: [
            { id: "section-1", text: "太短" },
            { id: "section-2", text: "也短" },
          ],
        }),
        usage: usage(1, 1),
      }) },
    });
    assert.deepEqual(result.warnings, ["adapter-warning"]);
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /太短/);
  });
});
