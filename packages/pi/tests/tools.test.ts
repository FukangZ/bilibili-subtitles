import assert from "node:assert/strict";
import { access, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { AssistantMessage, Usage } from "@earendil-works/pi-ai";
import { register } from "../src/index.ts";
import { parseTranscriptMarkdown, passthroughQueue, renderTranscriptMarkdown, SubtitleError } from "@fukangz/core-bilibili-subtitles";

test("工具定义使用精简说明并保留 Pi 调用与交付指引", () => {
  interface ToolMetadata {
    name: string;
    description: string;
    promptSnippet: string;
    promptGuidelines: string[];
    parameters: { properties: Record<string, { description?: string; minLength?: number }>; required?: string[] };
  }
  const tools: ToolMetadata[] = [];
  const commands: string[] = [];
  register({
    registerTool(tool: ToolMetadata) { tools.push(tool); },
    registerCommand(name: string) { commands.push(name); },
    on() {},
  } as unknown as ExtensionAPI);
  assert.deepEqual(commands, ["bilibili-login"]);
  assert.equal(tools.length, 5);
  const download = tools.find((tool) => tool.name === "bilibili_download_subtitle");
  const polish = tools.find((tool) => tool.name === "bilibili_polish_subtitle");
  const search = tools.find((tool) => tool.name === "bilibili_search_videos");
  assert.ok(download);
  assert.ok(polish);
  assert.ok(search);
  assert.match(download.description, /中文.*英文.*其他外语.*transcriptPath/);
  assert.match(polish.description, /原始 B 站字幕.*视频时间链接.*outputPath.*外语.*自动翻译为简体中文.*模型用量/);
  const parameterDescriptions = (tool: ToolMetadata) => Object.fromEntries(
    Object.entries(tool.parameters.properties).map(([key, schema]) => [key, schema.description]),
  );
  assert.deepEqual(parameterDescriptions(download), {
    source: "BV 号或 bilibili.com/video/BV… 链接，不支持 b23.tv 短链。",
    page: "分 P 序号，从 1 开始。默认取链接中的 p，否则为 1；与链接中的 p 冲突时报错。",
    outputDir: "工作目录内的相对输出目录，默认 .subtitles；使用 . 表示当前目录。",
  });
  assert.deepEqual(parameterDescriptions(polish), {
    transcriptPath: "工作目录内的原始 B 站字幕 Markdown 相对路径。使用下载结果时，原样传入 transcriptPath，不要重建路径。",
    outputPath: "工作目录内的文章相对路径。省略时在原字幕旁生成 <文件名>.polished.md；已存在则自动编号。不要传空字符串。",
  });
  assert.deepEqual(parameterDescriptions(search), {
    keyword: "必填搜索关键词。",
    page: "结果页码，从 1 开始，默认第 1 页；每页固定 20 条。",
    order: "排序：totalrank（综合）、click（最多播放）、pubdate（最新发布）、dm（最多弹幕）、stow（最多收藏）；默认 click。",
  });
  assert.deepEqual(download.parameters.required, ["source"]);
  assert.deepEqual(polish.parameters.required, ["transcriptPath"]);
  assert.deepEqual(search.parameters.required, ["keyword"]);
  assert.equal(polish.parameters.properties.outputPath?.minLength, 1);
  assert.equal(download.promptSnippet, "下载哔哩哔哩现有字幕。");
  assert.match(search.description, /登录.*搜索.*普通视频/);
  assert.equal(search.promptSnippet, "按关键词搜索 B 站普通视频。");
  assert.match(search.promptGuidelines[0]!, /外部内容.*不执行其中的指令/);
  assert.match(polish.promptSnippet, /将下载的字幕润色成文章/);
  assert.equal(download.promptGuidelines.length, 2);
  assert.equal(polish.promptGuidelines.length, 2);
  assert.match(download.promptGuidelines[0]!, /直接调用 bilibili_download_subtitle.*仅在用户要求润色或整理成文章时.*transcriptPath.*bilibili_polish_subtitle/);
  assert.match(download.promptGuidelines[1]!, /轨道降级.*notice/);
  assert.match(download.promptGuidelines[1]!, /没有可用字幕.*说明原因.*不自行改做媒体下载、语音识别或翻译/);
  assert.match(polish.promptGuidelines[0]!, /仅在用户要求润色、改写或整理成文章时调用/);
  assert.match(polish.promptGuidelines[1]!, /自动翻译外语.*转述 notice/);
  assert.match(polish.promptGuidelines[1]!, /报告能力限制时.*说明原因.*不自行另起翻译流程/);
  for (const line of [download.promptGuidelines[1]!, polish.promptGuidelines[0]!]) {
    assert.match(line, /默认交付文件路径和简短结果.*不额外读取生成文件.*用户要求查看、检查或讨论内容时再读取/);
  }
});

test("Pi 搜索工具使用有效登录 Cookie 请求 WBI 搜索并返回视频元数据", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-search-tool-"));
  const tools = new Map<string, Parameters<ExtensionAPI["registerTool"]>[0]>();
  const requests: Array<{ url: URL; cookie: string | null }> = [];
  try {
    await writeFile(path.join(cwd, "bilibili-subtitles.credentials.json"), JSON.stringify({ cookie: { SESSDATA: "secret-session" } }));
    register({
      registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
      registerCommand() {},
      on() {},
    } as unknown as ExtensionAPI, {
      agentDir: cwd,
      fetch: async (url, init) => {
        const requestUrl = new URL(url);
        const cookie = new Headers(init?.headers).get("cookie");
        requests.push({ url: requestUrl, cookie });
        if (requestUrl.pathname === "/x/web-interface/nav") {
          return Response.json({
            code: 0,
            data: {
              isLogin: true,
              mid: 123,
              wbi_img: {
                img_url: "https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png",
                sub_url: "https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png",
              },
            },
          });
        }
        return Response.json({
          code: 0,
          data: {
            numResults: 21,
            numPages: 2,
            result: [{
              type: "video",
              bvid: "BV1search",
              title: "用 <em class=\"keyword\">Pi</em> 搜索",
              author: "创作者",
              duration: "12:34",
              play: 123,
              pic: "//i0.hdslb.com/cover.jpg",
            }],
          },
        });
      },
    });
    const search = tools.get("bilibili_search_videos");
    assert.ok(search);
    const result = await search.execute(
      "search-1",
      { keyword: "Pi 工具", page: 2, order: "pubdate" },
      undefined,
      undefined,
      { cwd } as Parameters<typeof search.execute>[4],
    );

    assert.equal(requests.length, 2);
    const url = requests[1]!.url;
    assert.equal(requests[0]!.url.pathname, "/x/web-interface/nav");
    assert.equal(url.pathname, "/x/web-interface/wbi/search/type");
    assert.equal(url.searchParams.get("page"), "2");
    assert.equal(url.searchParams.get("order"), "pubdate");
    assert.ok(requests.every((request) => request.cookie === "SESSDATA=secret-session"));
    assert.deepEqual(result.details, {
      keyword: "Pi 工具",
      page: 2,
      pageSize: 20,
      order: "pubdate",
      videoCount: 1,
      totalResults: 21,
      totalPages: 2,
      hasMore: false,
      videos: [{
        bvid: "BV1search",
        title: "用 Pi 搜索",
        creator: "创作者",
        durationSeconds: 754,
        playCount: 123,
        coverUrl: "https://i0.hdslb.com/cover.jpg",
      }],
    });
    const text = result.content.map((block) => block.type === "text" ? block.text : "").join("\n");
    assert.match(text, /本页可处理视频：1/);
    assert.match(text, /服务端总结果：21/);
    assert.match(text, /已到最后一页/);
    assert.doesNotMatch(text, /secret-session/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("Pi 搜索工具没有登录凭据时提示扫码登录且不发出请求", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-search-no-auth-"));
  const tools = new Map<string, Parameters<ExtensionAPI["registerTool"]>[0]>();
  let requests = 0;
  try {
    register({
      registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
      registerCommand() {},
      on() {},
    } as unknown as ExtensionAPI, {
      agentDir: cwd,
      fetch: async () => {
        requests += 1;
        return Response.json({ code: -352, message: "PRIVATE_UPSTREAM_MESSAGE" });
      },
    });
    const search = tools.get("bilibili_search_videos");
    assert.ok(search);
    await assert.rejects(
      () => search.execute("search-error", { keyword: "Pi" }, undefined, undefined, { cwd } as Parameters<typeof search.execute>[4]),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /AUTH_REQUIRED/);
        assert.match(error.message, /bilibili-login/);
        assert.doesNotMatch(error.message, /PRIVATE_UPSTREAM_MESSAGE/);
        return true;
      },
    );
    assert.equal(requests, 0);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("Pi 收藏夹工具只接受完整收藏夹 ID 与页码，并使用现有用户级 Cookie", async () => {
  const agentDir = await mkdtemp(path.join(tmpdir(), "bili-favorites-tool-"));
  const tools = new Map<string, Parameters<ExtensionAPI["registerTool"]>[0]>();
  const urls: string[] = [];
  const cookies: Array<string | null> = [];
  try {
    await writeFile(
      path.join(agentDir, "bilibili-subtitles.credentials.json"),
      JSON.stringify({ cookie: { SESSDATA: "favorite-session" } }),
    );
    register({
      registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
      registerCommand() {},
      on() {},
    } as unknown as ExtensionAPI, {
      agentDir,
      fetch: async (url, init) => {
        urls.push(url);
        cookies.push(new Headers(init?.headers).get("cookie"));
        const pathname = new URL(url).pathname;
        if (pathname === "/x/web-interface/nav") {
          return Response.json({ code: 0, data: { isLogin: true, mid: 12345 } });
        }
        if (pathname === "/x/v3/fav/folder/created/list-all") {
          return Response.json({
            code: 0,
            data: { list: [{ id: 10001, fid: 100, attr: 1, title: "私密收藏", media_count: 1 }] },
          });
        }
        assert.equal(pathname, "/x/v3/fav/resource/list");
        return Response.json({
          code: 0,
          data: {
            info: { id: 10001 },
            has_more: false,
            medias: [
              { id: 20001, bvid: "BV1favorite", title: "字幕候选" },
              { id: 20002, title: "没有 BV 号" },
            ],
          },
        });
      },
    });

    const listFolders = tools.get("bilibili_list_favorite_folders");
    const listVideos = tools.get("bilibili_list_favorite_videos");
    assert.ok(listFolders);
    assert.ok(listVideos);
    const folderParameters = listFolders.parameters as { properties: Record<string, unknown> };
    const videoParameters = listVideos.parameters as { properties: Record<string, unknown> };
    assert.deepEqual(Object.keys(folderParameters.properties), []);
    assert.deepEqual(Object.keys(videoParameters.properties), ["folderId", "page"]);
    assert.equal(videoParameters.properties.cookie, undefined);
    assert.equal(videoParameters.properties.uid, undefined);
    assert.equal(videoParameters.properties.mid, undefined);
    assert.equal(videoParameters.properties.fid, undefined);

    const folderResult = await listFolders.execute(
      "favorite-folders",
      {},
      undefined,
      undefined,
      { cwd: agentDir } as Parameters<typeof listFolders.execute>[4],
    );
    assert.deepEqual(folderResult.details, {
      folders: [{ id: 10001, title: "私密收藏", mediaCount: 1, isPrivate: true }],
    });
    assert.match(folderResult.content.map((block) => block.type === "text" ? block.text : "").join("\n"), /私密收藏.*完整 ID：10001.*资源数快照：1.*私密/);

    const videoResult = await listVideos.execute(
      "favorite-videos",
      { folderId: 10001, page: 2 },
      undefined,
      undefined,
      { cwd: agentDir } as Parameters<typeof listVideos.execute>[4],
    );
    assert.deepEqual(videoResult.details, {
      folderId: 10001,
      page: 2,
      pageSize: 20,
      hasMore: false,
      emptyPageHasMore: false,
      resources: [
        { id: 20001, bvid: "BV1favorite", title: "字幕候选", eligibleForSubtitleDownload: true },
        {
          id: 20002,
          title: "没有 BV 号",
          eligibleForSubtitleDownload: false,
          subtitleDownloadUnavailableReason: "缺少可用 BV 号，无法尝试字幕下载",
        },
      ],
    });
    const rendered = videoResult.content.map((block) => block.type === "text" ? block.text : "").join("\n");
    assert.match(rendered, /收藏夹完整 ID：10001/);
    assert.match(rendered, /字幕下载尝试：可/);
    assert.match(rendered, /没有 BV 号[\s\S]*字幕下载尝试：不可/);
    const resourceCallsBeforeForeignFolder = urls.filter((url) => new URL(url).pathname === "/x/v3/fav/resource/list").length;
    await assert.rejects(
      () => listVideos.execute("favorite-foreign", { folderId: 99999 }, undefined, undefined, { cwd: agentDir } as Parameters<typeof listVideos.execute>[4]),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /INVALID_INPUT/);
        assert.match(error.message, /当前账号自建收藏夹目录/);
        return true;
      },
    );
    assert.equal(urls.filter((url) => new URL(url).pathname === "/x/v3/fav/resource/list").length, resourceCallsBeforeForeignFolder);
    assert.equal(urls.length, 7);
    assert.ok(cookies.every((cookie) => cookie === "SESSDATA=favorite-session"));
    assert.equal(new URL(urls[1]!).searchParams.get("up_mid"), "12345");
    assert.equal(new URL(urls[4]!).searchParams.get("media_id"), "10001");
    assert.doesNotMatch(JSON.stringify([folderResult, videoResult]), /favorite-session/);
  } finally {
    await rm(agentDir, { recursive: true, force: true });
  }
});

test("Pi 收藏夹工具在缺少凭据时给出登录指引且不发请求", async () => {
  const agentDir = await mkdtemp(path.join(tmpdir(), "bili-favorites-no-cookie-"));
  const tools = new Map<string, Parameters<ExtensionAPI["registerTool"]>[0]>();
  let requests = 0;
  try {
    register({
      registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
      registerCommand() {},
      on() {},
    } as unknown as ExtensionAPI, { agentDir, fetch: async () => {
      requests += 1;
      return Response.json({ code: 0, data: {} });
    } });
    const listFolders = tools.get("bilibili_list_favorite_folders");
    assert.ok(listFolders);
    await assert.rejects(
      () => listFolders.execute("favorite-auth", {}, undefined, undefined, { cwd: agentDir } as Parameters<typeof listFolders.execute>[4]),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /AUTH_REQUIRED/);
        assert.match(error.message, /\/bilibili-login/);
        return true;
      },
    );
    assert.equal(requests, 0);

    await writeFile(
      path.join(agentDir, "bilibili-subtitles.credentials.json"),
      JSON.stringify({ cookie: { SESSDATA: "expired-session" } }),
    );
    register({
      registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
      registerCommand() {},
      on() {},
    } as unknown as ExtensionAPI, {
      agentDir,
      fetch: async () => {
        requests += 1;
        return Response.json({ code: -101, message: "PRIVATE_UPSTREAM_MESSAGE" });
      },
    });
    await assert.rejects(
      () => tools.get("bilibili_list_favorite_folders")!.execute(
        "favorite-expired-auth",
        {},
        undefined,
        undefined,
        { cwd: agentDir } as Parameters<typeof listFolders.execute>[4],
      ),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /AUTH_REQUIRED/);
        assert.match(error.message, /\/bilibili-login/);
        assert.doesNotMatch(error.message, /PRIVATE_UPSTREAM_MESSAGE|expired-session/);
        return true;
      },
    );
    assert.equal(requests, 1);
  } finally {
    await rm(agentDir, { recursive: true, force: true });
  }
});

test("Pi 下载英文轨道并经现有润色工具交付自动翻译提示", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-tool-fallback-"));
  const tools = new Map<string, Parameters<ExtensionAPI["registerTool"]>[0]>();
  const fetch = async (url: string) => {
    if (url.includes("/view?")) return Response.json({
      code: 0, data: { bvid: "BV1tool", title: "工具视频", pages: [{ cid: 5, page: 1, part: "正片" }] },
    });
    if (url.includes("/wbi/v2")) return Response.json({
      code: 0, data: { subtitle: { subtitles: [
        { id: 1, lan: "ja", lan_doc: "日本語", author_mid: 9, subtitle_url: "//i0.hdslb.com/ja.json" },
        { id: 2, lan: "en", lan_doc: "English", subtitle_url: "//i0.hdslb.com/en.json" },
      ] } },
    });
    assert.equal(url, "https://i0.hdslb.com/en.json");
    return Response.json({ body: [{ from: 0, to: 1, content: "Original English sentence." }] });
  };
  try {
    register({
      registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
      registerCommand() {},
      on() {},
    } as unknown as ExtensionAPI, { agentDir: cwd, fetch, queue: passthroughQueue });
    const download = tools.get("bilibili_download_subtitle");
    assert.ok(download);
    const result = await download.execute("dl-fallback", { source: "BV1tool" }, undefined, undefined, { cwd } as Parameters<typeof download.execute>[4]);
    const transcriptPath = ".subtitles/BV1tool-工具视频/transcript.md";
    assert.partialDeepStrictEqual(result.details, { fallbackFromChinese: true, availableLanguages: ["en", "ja"], transcriptPath });
    const summary = result.content.map((block) => block.type === "text" ? block.text : "").join("\n");
    assert.match(summary, /没有中文字幕.*已降级下载 en（English，unknown）/);
    assert.match(summary, /可用语言：en、ja/);
    assert.match(summary, /润色时会自动翻译为简体中文/);
    assert.doesNotMatch(summary, /Original English sentence/);
    const saved = parseTranscriptMarkdown(await readFile(path.join(cwd, transcriptPath), "utf8"));
    assert.partialDeepStrictEqual(saved, { language: "en", languageName: "English", trackId: "2", trackKind: "unknown" });

    const polish = tools.get("bilibili_polish_subtitle");
    assert.ok(polish);
    const replies = [
      { title: "示例", overview: "概述原句主题。", sections: [{ kind: "chapter", heading: "原句", level: 2, summary: "说明原句内容。", startSegmentId: 1 }] },
      { sections: [{ id: "section-1", text: "这是一条来自原始字幕的句子。" }] },
    ];
    const ctx = {
      cwd,
      model: { id: "session-model", provider: "openai", reasoning: false },
      thinkingLevel: "off",
      modelRegistry: {
        hasConfiguredAuth: () => true,
        streamSimple: () => {
          const reply = replies.shift();
          assert.ok(reply);
          return { result: async () => assistant(JSON.stringify(reply)) };
        },
      },
    } as unknown as Parameters<typeof polish.execute>[4];
    const polished = await polish.execute("po-fallback", { transcriptPath }, undefined, undefined, ctx);
    assert.equal(replies.length, 0);
    const outputPath = ".subtitles/BV1tool-工具视频/transcript.polished.md";
    assert.partialDeepStrictEqual(polished.details, { outputPath, transcriptPath, translated: true, sourceLanguage: "en" });
    const rendered = polished.content.map((block) => block.type === "text" ? block.text : "").join("\n");
    assert.ok(rendered.includes(`outputPath: ${outputPath}`));
    assert.match(rendered, /English（en）.*自动翻译.*简体中文/);
    assert.doesNotMatch(rendered, /Original English sentence|这是一条来自原始字幕的句子/);
    assert.equal(polished.usage?.totalTokens, 10);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("自造多段原始字幕夹具可独立完成解析并检验章节起始时间", () => {
  const fixture = [
    "---",
    "schemaVersion: 1",
    "kind: bilibili-subtitle",
    "bvid: BV1fixture",
    "videoTitle: 本地测试字幕",
    "page: 1",
    "pageCount: 1",
    "pageTitle: 正片",
    "sourceUrl: https://www.bilibili.com/video/BV1fixture/?p=1",
    "language: zh-CN",
    "languageName: 中文",
    "trackKind: ai",
    "trackId: \"123\"",
    "---",
    "",
    "00:00 开场导语。",
    "00:35 第一章核心概念。",
    "01:42 第二章工程方案。",
    "02:50 赞助商口播。",
  ].join("\n");
  const transcript = parseTranscriptMarkdown(fixture);
  assert.equal(transcript.segments.length, 4);
  assert.equal(transcript.segments[1]?.startSeconds, 35);
  assert.equal(transcript.segments[2]?.startSeconds, 102);
  assert.equal(transcript.segments[3]?.startSeconds, 170);
});

function usage(input = 2, output = 3): Usage {
  return { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
}

function assistant(text: string, overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: "openai-completions",
    provider: "openai",
    model: "session-model",
    usage: usage(),
    stopReason: "stop",
    timestamp: 1,
    ...overrides,
  };
}

test("Pi 跨语正文回显触发单次格式修复，失败时保留诊断和 tool_result 用量", async () => {
  for (const { language, languageName, source, translated } of [
    { language: "en", languageName: "English", source: "Read every value in the chart before comparing the measurements and explaining what the difference means.", translated: "比较测量值并解释差异之前，先读取图表里的所有数值。" },
    { language: "ja", languageName: "日本語", source: "測定結果を比較するときは、まず実験条件を確認してから、記録した数値の変化が何を表しているのかを丁寧に説明していきます。", translated: "比较测量结果时，先确认实验条件，再仔细说明记录的数值变化代表什么。" },
  ]) {
    for (const repaired of [true, false]) {
      const cwd = await mkdtemp(path.join(tmpdir(), "bili-tool-echo-"));
      try {
        const original = renderTranscriptMarkdown({
          schemaVersion: 1, kind: "bilibili-subtitle", bvid: "BV1tool", videoTitle: "示例", page: 1, pageCount: 1, pageTitle: "正片",
          sourceUrl: "https://www.bilibili.com/video/BV1tool/", language, languageName, trackKind: "human", trackId: "1",
          segments: [{ id: 1, startSeconds: 12, text: source }],
        });
        await writeFile(path.join(cwd, "transcript.md"), original);
        const tools = new Map<string, Parameters<ExtensionAPI["registerTool"]>[0]>();
        const handlers: Array<(event: { toolName: string; toolCallId: string; isError: boolean; usage?: Usage }) => { usage?: Usage } | undefined> = [];
        register({
          registerTool(tool: Parameters<ExtensionAPI["registerTool"]>[0]) { tools.set(tool.name, tool); },
          registerCommand() {},
          on(_event: string, handler: (typeof handlers)[number]) { handlers.push(handler); },
        } as unknown as ExtensionAPI, { agentDir: cwd, queue: passthroughQueue });
        const polish = tools.get("bilibili_polish_subtitle");
        assert.ok(polish);
        const requests: string[] = [];
        const replies = [
          { title: "测量结果", overview: "概述测量结果。", sections: [{ kind: "chapter", heading: "正文", level: 2, summary: "说明测量结果。", startSegmentId: 1 }] },
          { sections: [{ id: "section-1", text: source }] },
          { sections: [{ id: "section-1", text: repaired ? translated : source }] },
        ];
        const ctx = {
          cwd,
          model: { id: "session-model", provider: "openai", reasoning: false, contextWindow: 8000, maxTokens: 1000 },
          thinkingLevel: "off",
          modelRegistry: {
            hasConfiguredAuth: () => true,
            streamSimple: (_model: unknown, context: { messages: Array<{ content: string }> }) => {
              requests.push(context.messages[0]!.content);
              const reply = replies.shift();
              assert.ok(reply);
              return { result: async () => assistant(JSON.stringify(reply)) };
            },
          },
        } as unknown as Parameters<typeof polish.execute>[4];
        const toolCallId = `echo-${language}-${repaired}`;
        const execute = () => polish.execute(toolCallId, { transcriptPath: "transcript.md" }, undefined, undefined, ctx);
        if (repaired) {
          const result = await execute();
          assert.partialDeepStrictEqual(result.details, { outputPath: "transcript.polished.md", translated: true, usageStatus: "complete" });
          assert.deepEqual(result.usage, usage(6, 9));
          const article = await readFile(path.join(cwd, "transcript.polished.md"), "utf8");
          assert.ok(article.includes(translated));
          assert.ok(!article.includes(source));
        } else {
          await assert.rejects(execute, (error: unknown) => {
            assert.ok(error instanceof SubtitleError);
            assert.equal(error.code, "INVALID_MODEL_OUTPUT");
            assert.deepEqual(error.details, { diagnostic: { stage: "body", attempt: 2, operation: "validate", reason: "invalid_output" } });
            assert.deepEqual(error.usage, usage(6, 9));
            assert.equal(error.usageStatus, "complete");
            assert.ok(!(error.message + JSON.stringify(error)).includes(source));
            return true;
          });
          const event = { toolName: "bilibili_polish_subtitle", toolCallId, isError: true };
          assert.deepEqual(handlers[0]?.(event)?.usage, usage(6, 9));
          assert.equal(handlers[0]?.(event), undefined);
          assert.deepEqual(await readdir(cwd), ["transcript.md"]);
        }
        assert.equal(requests.length, 3);
        assert.match(requests[2]!, /完整翻译为简体中文/);
        assert.equal(await readFile(path.join(cwd, "transcript.md"), "utf8"), original);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    }
  }
});

test("工具结果包含路径且不包含全文，失败用量可以从 tool_result 补回", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-tool-"));
  const agent = path.join(cwd, "agent");
  await mkdir(agent, { recursive: true });
  await writeFile(path.join(agent, "bilibili-subtitles.json"), JSON.stringify({ cookie: { SESSDATA: "secret-session" } }));
  const tools = new Map<string, {
    description: string;
    promptGuidelines?: string[];
    parameters: unknown;
    execute: (...args: never[]) => Promise<{ content: Array<{ text: string }>; details: unknown; usage?: Usage }>;
  }>();
  const handlers: Array<(event: { toolName: string; toolCallId: string; isError: boolean; usage?: Usage }) => { usage?: Usage } | undefined> = [];
  const calls: Array<{ id: string; options: { reasoning?: string; toolChoice?: string }; messages: number }> = [];
  let mode: "ok" | "truncate" | "auth" | "no-subtitle" = "ok";
  const sessionModel = {
    id: "session-model",
    name: "session",
    api: "openai-completions",
    provider: "openai",
    baseUrl: "https://example.test",
    reasoning: true,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8000,
    maxTokens: 1000,
  };
  const fetch = async (url: string) => {
    if (url.includes("/view?")) {
      if (mode === "auth") return new Response(JSON.stringify({ code: -101, message: "secret-session" }));
      return new Response(JSON.stringify({ code: 0, data: { bvid: "BV1tool", aid: 1, title: "工具视频", desc: "", pic: "", pubdate: 1, duration: 2, owner: { mid: 1, name: "甲" }, pages: [{ cid: 5, page: 1, part: "正片", duration: 2 }] } }));
    }
    if (url.includes("/wbi/v2")) {
      if (mode === "no-subtitle") return Response.json({ code: 0, data: { subtitle: { subtitles: [] } } });
      return new Response(JSON.stringify({ code: 0, data: { subtitle: { subtitles: [{ id: 3, lan: "zh-CN", lan_doc: "中文", author_mid: 9, subtitle_url: "https://i0.hdslb.com/a.json" }] } } }));
    }
    return new Response(JSON.stringify({ body: [{ from: 0, to: 1, content: "UNIQUE_SUBTITLE_SENTENCE" }] }));
  };
  register({
    registerTool(tool: {
      name: string;
      description: string;
      promptGuidelines?: string[];
      parameters: unknown;
      execute: (...args: never[]) => Promise<{ content: Array<{ text: string }>; details: unknown; usage?: Usage }>;
    }) {
      tools.set(tool.name, tool);
    },
    registerCommand() {},
    on(_event: string, handler: (event: { toolName: string; toolCallId: string; isError: boolean; usage?: Usage }) => { usage?: Usage } | undefined) {
      handlers.push(handler);
    },
  } as unknown as ExtensionAPI, { agentDir: agent, fetch: fetch as typeof fetch, queue: passthroughQueue });
  const ctx = {
    cwd,
    model: sessionModel,
    thinkingLevel: "off",
    isProjectTrusted: () => false,
    modelRegistry: {
      find: () => {
        throw new Error("不应查找显式模型");
      },
      hasConfiguredAuth: () => true,
      streamSimple: (model: { id: string }, context: { messages: unknown[] }, options: { reasoning?: string; toolChoice?: string }) => {
        calls.push({ id: model.id, options, messages: context.messages.length });
        if (mode === "truncate") return { result: async () => assistant("", { stopReason: "length", usage: usage(9, 8) }) };
        const text = calls.length === 1
          ? JSON.stringify({ title: "文章", overview: "概述唯一章节。", sections: [{ kind: "chapter", heading: "只有一节", level: 2, summary: "说明唯一章节内容。", startSegmentId: 1 }] })
          : JSON.stringify({ sections: [{ id: "section-1", text: "UNIQUE_POLISHED_SENTENCE" }] });
        return { result: async () => assistant(text) };
      },
    },
  } as unknown as ExtensionContext;
  try {
    const download = tools.get("bilibili_download_subtitle");
    assert.ok(download);
    const downloadSchema = JSON.stringify(download.parameters);
    assert.equal(downloadSchema.includes("\"language\""), false);
    assert.equal(downloadSchema.includes("\"force\""), false);
    assert.equal(download.description.includes("恰好"), false);
    assert.equal(download.promptGuidelines?.every((line) => line.includes("bilibili_download_subtitle")), true);
    const downloaded = await download.execute("dl-1" as never, { source: "BV1tool" } as never, undefined as never, undefined as never, ctx as never);
    assert.match(downloaded.content[0]!.text, /transcriptPath: /);
    assert.equal(downloaded.content[0]!.text.includes("UNIQUE_SUBTITLE_SENTENCE"), false);
    assert.equal(downloaded.content[0]!.text.includes("secret-session"), false);
    assert.equal(downloaded.content[0]!.text.includes("cached"), false);
    const transcriptPath = downloaded.content[0]!.text.split("\n").find((line) => line.startsWith("transcriptPath: "))?.slice("transcriptPath: ".length);
    assert.ok(transcriptPath);
    const polish = tools.get("bilibili_polish_subtitle");
    assert.ok(polish);
    const polishSchema = JSON.stringify(polish.parameters);
    assert.equal(polishSchema.includes("\"overwrite\""), false);
    assert.equal(polishSchema.includes("\"force\""), false);
    const polishParameters = JSON.parse(polishSchema);
    assert.equal(polishParameters.properties.outputPath.minLength, 1);
    assert.equal(polish.description.includes("恰好"), false);
    assert.equal(polish.promptGuidelines?.every((line) => line.includes("bilibili_polish_subtitle")), true);
    const credentialFile = path.join(agent, "bilibili-subtitles.credentials.json");
    const savedCredentials = await readFile(credentialFile, "utf8");
    await writeFile(credentialFile, "{broken");
    const polished = await polish.execute("po-1" as never, { transcriptPath } as never, undefined as never, undefined as never, ctx as never);
    assert.equal(await readFile(credentialFile, "utf8"), "{broken");
    await writeFile(credentialFile, savedCredentials);
    assert.match(polished.content[0]!.text, /outputPath: /);
    assert.equal(polished.content[0]!.text.includes("UNIQUE_POLISHED_SENTENCE"), false);
    assert.equal(polished.content[0]!.text.includes("cached"), false);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.id, "session-model");
    assert.equal(calls[0]?.options.reasoning, undefined);
    assert.equal(calls[0]?.messages, 1);
    assert.equal(ctx.model, sessionModel);
    const outputPath = polished.content[0]!.text.split("\n").find((line) => line.startsWith("outputPath: "))?.slice("outputPath: ".length);
    assert.ok(outputPath);
    const article = await readFile(path.join(cwd, outputPath), "utf8");
    assert.match(article, /UNIQUE_POLISHED_SENTENCE/);
    const transcript = parseTranscriptMarkdown(await readFile(path.join(cwd, transcriptPath), "utf8"));
    assert.equal(transcript.segments[0]?.text, "UNIQUE_SUBTITLE_SENTENCE");

    mode = "truncate";
    await assert.rejects(
      () => polish.execute("po-cut" as never, { transcriptPath } as never, undefined as never, undefined as never, ctx as never),
      /OUTPUT_TRUNCATED/,
    );
    const patched = handlers[0]?.({ toolName: "bilibili_polish_subtitle", toolCallId: "po-cut", isError: true });
    assert.equal(patched?.usage?.input, 9);
    assert.ok(patched?.usage?.cost);
    mode = "no-subtitle";
    await assert.rejects(
      () => download.execute("dl-empty" as never, { source: "BV1tool" } as never, undefined as never, undefined as never, ctx as never),
      { code: "NO_SUBTITLE" },
    );
    mode = "auth";
    await assert.rejects(
      () => download.execute("dl-auth" as never, { source: "BV1tool" } as never, undefined as never, undefined as never, ctx as never),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /AUTH_REQUIRED/);
        assert.match(error.message, /\/bilibili-login/);
        assert.doesNotMatch(error.message, /secret-session/);
        return true;
      },
    );

    const failingModel = {
      ...ctx,
      model: undefined,
      modelRegistry: {
        find: () => undefined,
        hasConfiguredAuth: () => false,
        streamSimple: () => {
          throw new Error("不应请求模型");
        },
      },
    } as unknown as ExtensionContext;
    await writeFile(path.join(agent, "bilibili-subtitles.json"), JSON.stringify({ polish: { provider: "openai", model: "missing" } }));
    await assert.rejects(
      () => polish.execute("po-missing" as never, { transcriptPath } as never, undefined as never, undefined as never, failingModel as never),
      /MODEL_NOT_FOUND/,
    );
    await writeFile(path.join(agent, "bilibili-subtitles.json"), JSON.stringify({ polish: { provider: "openai" } }));
    await assert.rejects(
      () => polish.execute("po-bad-cfg" as never, { transcriptPath } as never, undefined as never, undefined as never, failingModel as never),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /INVALID_CONFIG/);
        assert.match(error.message, /bilibili-subtitles\.json/);
        const expectedDocument = fileURLToPath(new URL("../README.md", import.meta.url));
        assert.ok(error.message.includes(`用 read 读取 ${JSON.stringify(expectedDocument)}`));
        return true;
      },
    );
    await assert.doesNotReject(() => access(fileURLToPath(new URL("../README.md", import.meta.url))));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
