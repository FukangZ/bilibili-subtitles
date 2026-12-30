import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { parseTranscriptMarkdown, renderTranscriptMarkdown, type Transcript } from "@fukangz/core-bilibili-subtitles";
import { runCli } from "../dist/commands.js";

function streams() {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = "", err = "";
  stdout.on("data", (data) => { out += data; });
  stderr.on("data", (data) => { err += data; });
  return { stdin, stdout, stderr, output: () => ({ out, err }) };
}
function chatResponse(text: string): Response {
  const payload = { choices: [{ index: 0, delta: { content: text }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } };
  return new Response(`data: ${JSON.stringify(payload)}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}
const transcript: Transcript = { schemaVersion: 1, kind: "bilibili-subtitle", bvid: "BV1cli", aid: 1, cid: 5, page: 1, pageCount: 1, pageTitle: "正片", videoTitle: "CLI 视频", sourceUrl: "https://www.bilibili.com/video/BV1cli/", language: "zh-CN", languageName: "中文", trackKind: "human", trackId: "3", segments: [{ id: 1, startSeconds: 12, text: "需要保留的字幕正文。" }] };

test("download 输出文本结果并将进度发到 stderr", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-download-"));
  try {
    const configFile = path.join(cwd, "config.json");
    let calls = 0;
    const fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify(calls % 3 === 1
        ? { code: 0, data: { bvid: "BV1cli", aid: 1, title: "CLI 视频", pages: [{ cid: 5, page: 1, part: "正片" }] } }
        : calls % 3 === 2
          ? { code: 0, data: { subtitle: { subtitles: [{ id: 3, lan: "zh-CN", lan_doc: "中文", subtitle_url: "https://i0.hdslb.com/a.json" }] } } }
          : { body: [{ from: 0, to: 1, content: "原始字幕全文" }] }));
    };
    const io = streams();
    assert.equal(await runCli(["download", "BV1cli"], { ...io, cwd, configFile, fetch }), 0);
    assert.match(io.output().out, /transcriptPath:/);
    assert.match(io.output().out, /^fallbackFromChinese: false$/m);
    assert.match(io.output().out, /^availableLanguages: \["zh-CN"\]$/m);
    assert.doesNotMatch(io.output().out, /^notice:/m);
    assert.match(io.output().err, /正在/);
    assert.match(await readFile(path.join(cwd, ".subtitles", "BV1cli-CLI 视频", "transcript.md"), "utf8"), /原始字幕全文/);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("download 无需选轨参数，输出英文降级原因、可用语言和原始字幕路径", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-fallback-"));
  try {
    const configFile = path.join(cwd, "config.json");
    const fetch = async (url: string) => {
      if (url.includes("/view?")) return Response.json({
        code: 0, data: { bvid: "BV1cli", title: "CLI 视频", pages: [{ cid: 5, page: 1, part: "正片" }] },
      });
      if (url.includes("/wbi/v2")) return Response.json({ code: 0, data: { subtitle: { subtitles: [
        { id: 1, lan: "ja", lan_doc: "日本語", author_mid: 8, subtitle_url: "//i0.hdslb.com/ja.json" },
        { id: 2, lan: "en-US", lan_doc: "English (US)", subtitle_url: "//i0.hdslb.com/en.json" },
      ] } } });
      assert.equal(url, "https://i0.hdslb.com/en.json");
      return Response.json({ body: [{ from: 0, to: 1, content: "Source text." }] });
    };
    const io = streams();
    assert.equal(await runCli(["download", "BV1cli"], { ...io, cwd, configFile, fetch }), 0);
    const { out } = io.output();
    assert.match(out, /^fallbackFromChinese: true$/m);
    assert.match(out, /^availableLanguages: \["en-US","ja"\]$/m);
    assert.match(out, /^notice: .*没有中文字幕.*en-US.*English \(US\).*unknown.*润色时会自动翻译为简体中文/m);
    const transcriptPath = ".subtitles/BV1cli-CLI 视频/transcript.md";
    assert.ok(out.includes(`transcriptPath: ${transcriptPath}`));
    const saved = parseTranscriptMarkdown(await readFile(path.join(cwd, transcriptPath), "utf8"));
    assert.partialDeepStrictEqual(saved, { language: "en-US", languageName: "English (US)", trackId: "2", trackKind: "unknown" });
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("帮助说明下载自动选轨与润色时自动翻译", async () => {
  const io = streams();
  const fetch = async () => { assert.fail("帮助不应发起请求"); };
  assert.equal(await runCli(["--help"], { ...io, fetch }), 0);
  assert.match(io.output().out, /download .*中文.*英文.*其他外语.*选轨/);
  assert.match(io.output().out, /polish .*外语.*自动翻译为简体中文/);
  assert.match(io.output().out, /bili-subs search/);
  assert.match(io.output().out, /bili-subs favorites list/);
  assert.match(io.output().out, /bili-subs favorites videos/);
  assert.match(io.output().out, /需要先运行 bili-subs login/);
});

test("没有可用轨道时 download 保留无字幕、未登录的退出码和提示", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-no-tracks-"));
  try {
    for (const [needLogin, exitCode, message] of [
      [false, 1, /^NO_SUBTITLE:/m],
      [true, 2, /^AUTH_REQUIRED: .*bili-subs login/m],
    ] as const) {
      const io = streams();
      const fetch = async (url: string) => {
        if (url.includes("/view?")) return Response.json({
          code: 0, data: { bvid: "BV1cli", title: "CLI 视频", pages: [{ cid: 5, page: 1, part: "正片" }] },
        });
        assert.match(url, /\/wbi\/v2/);
        return Response.json({ code: 0, data: { need_login_subtitle: needLogin, subtitle: { subtitles: [] } } });
      };
      assert.equal(await runCli(["download", "BV1cli"], { ...io, cwd, configFile: path.join(cwd, "config.json"), fetch }), exitCode);
      assert.equal(io.output().out, "");
      assert.match(io.output().err, message);
    }
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("交互配置收集模型窗口和输出上限，保留隐藏 key 且 config show 脱敏", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-interactive-"));
  try {
    const configFile = path.join(cwd, "config.json");
    const io = streams();
    Object.assign(io.stdin, { isTTY: true, setRawMode() {} });
    Object.assign(io.stderr, { isTTY: true });
    const answers = ["anthropic-messages", "https://api.anthropic.com", "claude-demo", "hidden-api-secret", "200000", "8192", "high", "600000"];
    io.stderr.on("data", (chunk) => {
      if (String(chunk).endsWith("：")) setImmediate(() => io.stdin.write(`${answers.shift() ?? ""}\r`));
    });
    assert.equal(await runCli(["config"], { ...io, cwd, configFile }), 0);
    assert.equal(answers.length, 0);
    const saved = JSON.parse(await readFile(configFile, "utf8"));
    assert.equal(saved.polish.api, "anthropic-messages");
    assert.equal(saved.polish.apiKey, "hidden-api-secret");
    assert.equal(saved.polish.contextWindow, 200000);
    assert.equal(saved.polish.maxTokens, 8192);
    assert.equal(saved.polish.reasoningEffort, "high");
    assert.equal(saved.polish.timeoutMs, 600000);
    assert.doesNotMatch(io.output().out + io.output().err, /hidden-api-secret/);
    const shown = streams();
    assert.equal(await runCli(["config", "show"], { ...shown, cwd, configFile }), 0);
    assert.match(shown.output().out, /"apiKey":"\[redacted\]"/);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("polish 自动翻译外语，单行展示来源并保留原字幕和格式修复用量", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-polish-"));
  try {
    const configFile = path.join(cwd, "config.json");
    const original = renderTranscriptMarkdown({
      ...transcript,
      language: "en-GB",
      languageName: "English (UK)\r\nBritish English\u2028UK\tlabel\u001b",
      segments: [{ id: 1, startSeconds: 12, text: "Keep this sentence from the original." }],
    });
    await writeFile(path.join(cwd, "transcript.md"), original);
    await writeFile(configFile, JSON.stringify({ polish: { api: "chat-completions", baseUrl: "https://models.example/v1", model: "demo", apiKey: "secret-key", contextWindow: 32000, maxTokens: 8192, timeoutMs: 1000 } }));
    let calls = 0;
    const fetch = async (_url: string, init?: RequestInit) => {
      calls += 1;
      assert.equal(init?.redirect, "error");
      const rawBody = init?.body;
      assert.ok(typeof rawBody === "string");
      const body = JSON.parse(rawBody);
      assert.equal(body.model, "demo");
      const text = calls === 1 ? "bad JSON" : calls === 2
        ? JSON.stringify({ title: "文章标题", overview: "概览正文主题。", sections: [{ kind: "chapter", heading: "正文", level: 2, summary: "说明正文内容。", startSegmentId: 1 }] })
        : JSON.stringify({ sections: [{ id: "section-1", text: "需要保留的字幕正文。" }] });
      if (calls === 2) assert.match(body.messages[1].content, /上一次输出没有通过校验/);
      return chatResponse(text);
    };
    const io = streams();
    assert.equal(await runCli(["polish", "transcript.md", "--out", "article.md"], { ...io, cwd, configFile, fetch }), 0);
    assert.equal(calls, 3);
    assert.match(io.output().out, /usage: \{"input":30/);
    assert.match(io.output().out, /^translated: true$/m);
    assert.match(io.output().out, /^sourceLanguage: en-GB$/m);
    assert.match(io.output().out, /^notice: .*English \(UK\)\\r\\nBritish English\\u2028UK\\tlabel\\u001b（en-GB）.*自动翻译.*简体中文/m);
    assert.doesNotMatch(io.output().out, /Keep this sentence|需要保留的字幕正文/);
    const article = await readFile(path.join(cwd, "article.md"), "utf8");
    assert.match(article, /文章标题/);
    assert.match(article, /t=12/);
    assert.equal(await readFile(path.join(cwd, "transcript.md"), "utf8"), original);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("polish 拦截跨语正文回显，单次修复失败时以安全诊断退出且保留用量", async () => {
  for (const { language, languageName, source, translated } of [
    { language: "en", languageName: "English", source: "Read every value in the chart before comparing the measurements and explaining what the difference means.", translated: "比较测量值并解释差异之前，先读取图表里的所有数值。" },
    { language: "ja", languageName: "日本語", source: "測定結果を比較するときは、まず実験条件を確認してから、記録した数値の変化が何を表しているのかを丁寧に説明していきます。", translated: "比较测量结果时，先确认实验条件，再仔细说明记录的数值变化代表什么。" },
  ]) {
    for (const repaired of [true, false]) {
      const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-echo-"));
      try {
        const configFile = path.join(cwd, "config.json");
        await writeFile(configFile, JSON.stringify({ polish: { api: "chat-completions", baseUrl: "https://models.example/v1", model: "demo", apiKey: "secret-key", contextWindow: 32000, maxTokens: 8192, timeoutMs: 1000 } }));
        const original = renderTranscriptMarkdown({ ...transcript, language, languageName, segments: [{ id: 1, startSeconds: 12, text: source }] });
        await writeFile(path.join(cwd, "transcript.md"), original);
        const replies = [
          { title: "测量结果", overview: "概述测量结果。", sections: [{ kind: "intro", startSegmentId: 1 }] },
          { sections: [{ id: "section-1", text: source }] },
          { sections: [{ id: "section-1", text: repaired ? translated : source }] },
        ];
        const requests: string[] = [];
        const fetch = async (_url: string, init?: RequestInit) => {
          const rawBody = init?.body;
      assert.ok(typeof rawBody === "string");
      const body = JSON.parse(rawBody);
          requests.push(body.messages[1].content);
          const reply = replies.shift();
          assert.ok(reply);
          return chatResponse(JSON.stringify(reply));
        };
        const io = streams();
        const code = await runCli(["polish", "transcript.md", "--out", "article.md"], { ...io, cwd, configFile, fetch });
        const { out, err } = io.output();
        const expectedUsage = { input: 30, output: 9, cacheRead: 0, cacheWrite: 0, totalTokens: 39 };
        if (repaired) {
          assert.equal(code, 0, err);
          assert.match(out, /^translated: true$/m);
          const reported = /^usage: (.+)$/m.exec(out);
          assert.ok(reported);
          assert.partialDeepStrictEqual(JSON.parse(reported[1]!), expectedUsage);
          assert.match(out, /^usageStatus: complete$/m);
          const article = await readFile(path.join(cwd, "article.md"), "utf8");
          assert.ok(article.includes(translated));
          assert.ok(!article.includes(source));
        } else {
          assert.equal(code, 1);
          assert.equal(out, "");
          assert.match(err, /^INVALID_MODEL_OUTPUT:/m);
          assert.match(err, /阶段=body，尝试=2，操作=validate，原因=invalid_output/);
          const reported = /截至失败已报告用量：(\{[^\n]+\})；完整/.exec(err);
          assert.ok(reported);
          assert.partialDeepStrictEqual(JSON.parse(reported[1]!), expectedUsage);
          assert.deepEqual((await readdir(cwd)).sort(), ["config.json", "transcript.md"]);
        }
        assert.ok(!(out + err).includes(source));
        assert.doesNotMatch(out + err, /secret-key|models\.example/);
        assert.equal(requests.length, 3);
        assert.match(requests[2]!, /完整翻译为简体中文/);
        assert.equal(await readFile(path.join(cwd, "transcript.md"), "utf8"), original);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    }
  }
});

test("config test 只发一个不超过配置或 256 tokens 的请求", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-model-test-"));
  try {
    const configFile = path.join(cwd, "config.json");
    await writeFile(configFile, JSON.stringify({ polish: { api: "openai-responses", baseUrl: "https://models.example/v1", model: "demo", apiKey: "secret-key", contextWindow: 32000, maxTokens: 128, timeoutMs: 1000 } }));
    let calls = 0;
    const fetch = async (_url: string, init?: RequestInit) => {
      calls += 1;
      const rawBody = init?.body;
      assert.ok(typeof rawBody === "string");
      const body = JSON.parse(rawBody);
      assert.ok((body.max_output_tokens ?? body.max_tokens) <= 128);
      return new Response([
        { type: "response.output_item.added", output_index: 0, item: { id: "m1", type: "message", role: "assistant", status: "in_progress", content: [] } },
        { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: "OK" },
        { type: "response.output_item.done", output_index: 0, item: { id: "m1", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "OK", annotations: [] }] } },
        { type: "response.completed", response: { id: "r1", status: "completed", output: [{ id: "m1", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "OK", annotations: [] }] }], usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6 } } },
      ].map((item) => `event: ${item.type}\ndata: ${JSON.stringify(item)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    };
    const io = streams();
    assert.equal(await runCli(["config", "test"], { ...io, cwd, configFile, fetch }), 0);
    assert.equal(calls, 1);
    assert.match(io.output().out, /模型连接测试成功/);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("上游失败不公开响应正文或密钥，参数错误不发请求", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-failure-"));
  try {
    const configFile = path.join(cwd, "config.json");
    await writeFile(configFile, JSON.stringify({ polish: { api: "openai-completions", baseUrl: "https://models.example/v1", model: "demo", apiKey: "secret-key", contextWindow: 32000, maxTokens: 8192, timeoutMs: 1000 } }));
    const original = renderTranscriptMarkdown(transcript);
    await writeFile(path.join(cwd, "transcript.md"), original);
    let calls = 0;
    const fetch = async () => { calls += 1; return new Response(JSON.stringify({ error: { message: "secret-key https://private.example prompt-body" } }), { status: 401 }); };
    const failed = streams();
    assert.equal(await runCli(["polish", "transcript.md"], { ...failed, cwd, configFile, fetch }), 1);
    assert.doesNotMatch(failed.output().out + failed.output().err, /secret-key|private\.example|prompt-body/);
    const invalid = streams();
    assert.equal(await runCli(["polish", "missing.md", "--page", "2"], { ...invalid, cwd, configFile, fetch }), 2);
    assert.equal(calls, 1);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("搜索命令使用 CLI 自己的登录凭据、支持排序和分页并输出可读文本", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-search-"));
  try {
    const configFile = path.join(cwd, "config.json");
    await writeFile(path.join(cwd, "credentials.json"), JSON.stringify({ cookie: { SESSDATA: "cli-session-secret", bili_jct: "cli-csrf-secret" } }));
    const requests: Array<{ url: URL; cookie: string | null }> = [];
    const fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      requests.push({ url, cookie: new Headers(init?.headers).get("cookie") });
      if (url.pathname === "/x/web-interface/nav") {
        return Response.json({ code: 0, data: {
          isLogin: true,
          mid: 123,
          wbi_img: {
            img_url: "https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png",
            sub_url: "https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png",
          },
        } });
      }
      assert.equal(url.pathname, "/x/web-interface/wbi/search/type");
      return Response.json({ code: 0, data: {
        numResults: 41,
        numPages: 3,
        result: [
          { type: "video", bvid: "BV1cliSearch", aid: 789, title: "Rust &amp; Go\nfake: true\u001b[2J", author: "编程示例", play: 42 },
          { type: "ketang", bvid: "BV1courseResult", title: "课程搜索结果" },
          { type: "video", bvid: "not-a-bvid", title: "无效 BV" },
        ],
      } });
    };
    const io = streams();
    assert.equal(await runCli(["search", "Rust language", "--order", "pubdate", "--page", "2"], { ...io, cwd, configFile, fetch }), 0, io.output().err);
    const { out, err } = io.output();
    assert.equal(err, "");
    assert.equal(requests.length, 2);
    assert.equal(requests[0]?.url.pathname, "/x/web-interface/nav");
    assert.equal(requests[1]?.url.pathname, "/x/web-interface/wbi/search/type");
    assert.equal(requests[1]?.url.searchParams.get("keyword"), "Rust language");
    assert.equal(requests[1]?.url.searchParams.get("order"), "pubdate");
    assert.equal(requests[1]?.url.searchParams.get("page"), "2");
    assert.ok(requests.every(({ cookie }) => cookie === "SESSDATA=cli-session-secret; bili_jct=cli-csrf-secret"));
    assert.match(out, /^videoCount: 1$/m);
    assert.match(out, /^totalResults: 41$/m);
    assert.match(out, /^hasMore: true$/m);
    assert.match(out, /- bvid: BV1cliSearch/);
    assert.match(out, /  aid: 789/);
    assert.ok(out.includes("title: Rust & Go\\nfake: true\\u001b[2J"));
    assert.doesNotMatch(out, /课程搜索结果|BV1courseResult|无效 BV/);
    assert.doesNotMatch(out, /\[\{|"bvid"/);
    assert.doesNotMatch(out + err, /cli-session-secret|cli-csrf-secret/);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("搜索缺少 CLI 登录凭据时提示登录且不访问 B 站", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-search-auth-"));
  try {
    let calls = 0;
    const io = streams();
    const fetch = async () => { calls += 1; return Response.json({ code: 0, data: {} }); };
    assert.equal(await runCli(["search", "Rust"], { ...io, cwd, configFile: path.join(cwd, "config.json"), fetch }), 2);
    assert.match(io.output().err, /^AUTH_REQUIRED: .*bili-subs login/m);
    assert.equal(io.output().out, "");
    assert.equal(calls, 0);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("收藏夹命令缺少 CLI 登录凭据时提示登录且不访问 B 站", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-favorites-auth-"));
  try {
    let calls = 0;
    const fetch = async () => { calls += 1; return Response.json({ code: 0, data: {} }); };
    for (const argv of [["favorites", "list"], ["favorites", "videos", "10002"]]) {
      const io = streams();
      assert.equal(await runCli(argv, { ...io, cwd, configFile: path.join(cwd, "config.json"), fetch }), 2);
      assert.match(io.output().err, /^AUTH_REQUIRED: .*bili-subs login/m);
      assert.equal(io.output().out, "");
    }
    assert.equal(calls, 0);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("收藏夹命令复用 CLI 凭据，显示私密状态、分页和缺失 BV 号资源", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-favorites-"));
  try {
    const configFile = path.join(cwd, "config.json");
    await writeFile(path.join(cwd, "credentials.json"), JSON.stringify({ cookie: { SESSDATA: "favorites-session-secret" } }));
    const calls: Array<{ url: URL; cookie: string | null }> = [];
    const fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      calls.push({ url, cookie: new Headers(init?.headers).get("cookie") });
      if (url.pathname === "/x/web-interface/nav") {
        return Response.json({ code: 0, data: { isLogin: true, mid: 456 } });
      }
      if (url.pathname === "/x/v3/fav/folder/created/list-all") {
        assert.equal(url.searchParams.get("up_mid"), "456");
        return Response.json({ code: 0, data: { list: [
          { id: 10001, title: "待看技术视频", media_count: 0, attr: 1 },
          { id: 10002, title: "私密状态未知", media_count: 2 },
        ] } });
      }
      assert.equal(url.pathname, "/x/v3/fav/resource/list");
      assert.equal(url.searchParams.get("media_id"), "10002");
      assert.equal(url.searchParams.get("pn"), "2");
      assert.equal(url.searchParams.get("ps"), "20");
      return Response.json({ code: 0, data: {
        medias: [
          { id: 20001, bvid: "BV1favorite", title: "可尝试视频" },
          { id: 20002, title: "无 BV 号的记录" },
        ],
        has_more: true,
      } });
    };
    const folders = streams();
    assert.equal(await runCli(["favorites", "list"], { ...folders, cwd, configFile, fetch }), 0, folders.output().err);
    assert.match(folders.output().out, /待看技术视频/);
    assert.match(folders.output().out, /isPrivate: true|私密状态: 是/);
    assert.match(folders.output().out, /私密状态未知/);
    assert.match(folders.output().out, /未知/);

    const resources = streams();
    assert.equal(await runCli(["favorites", "videos", "10002", "--page", "2"], { ...resources, cwd, configFile, fetch }), 0, resources.output().err);
    const output = resources.output().out;
    assert.match(output, /folderId: 10002/);
    assert.match(output, /page: 2/);
    assert.match(output, /hasMore: true/);
    assert.match(output, /BV1favorite/);
    assert.match(output, /无 BV 号的记录/);
    assert.match(output, /eligibleForSubtitleDownload: false|无法尝试字幕下载/);
    assert.ok(calls.every(({ cookie }) => cookie === "SESSDATA=favorites-session-secret"));
    const resourceCallsBeforeForeignFolder = calls.filter(({ url }) => url.pathname === "/x/v3/fav/resource/list").length;
    const foreignFolder = streams();
    assert.equal(await runCli(["favorites", "videos", "99999"], { ...foreignFolder, cwd, configFile, fetch }), 2);
    assert.match(foreignFolder.output().err, /当前账号自建收藏夹目录/);
    assert.equal(calls.filter(({ url }) => url.pathname === "/x/v3/fav/resource/list").length, resourceCallsBeforeForeignFolder);
    assert.doesNotMatch(folders.output().out + output, /favorites-session-secret/);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("发现命令拒绝无效分页、排序、收藏夹 ID 和多余选项且不请求网络", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "bili-cli-discovery-invalid-"));
  try {
    await writeFile(path.join(cwd, "credentials.json"), JSON.stringify({ cookie: { SESSDATA: "session-secret" } }));
    let calls = 0;
    const fetch = async () => { calls += 1; return Response.json({ code: 0, data: {} }); };
    for (const argv of [
      ["search", "Rust", "--page", "0"],
      ["search", "Rust", "--page", "1.5"],
      ["search", "Rust", "--order", "unknown"],
      ["search", "Rust", "--out", "result.json"],
      ["favorites", "unknown"],
      ["favorites", "list", "--page", "2"],
      ["favorites", "videos", "0"],
      ["favorites", "videos", "1", "--order", "click"],
    ]) {
      const io = streams();
      assert.equal(await runCli(argv, { ...io, cwd, configFile: path.join(cwd, "config.json"), fetch }), 2, argv.join(" "));
      assert.equal(io.output().out, "", argv.join(" "));
      assert.match(io.output().err, /INVALID_INPUT|参数无效/);
    }
    assert.equal(calls, 0);
  } finally { await rm(cwd, { recursive: true, force: true }); }
});
