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
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, "demo");
      const text = calls === 1 ? "bad JSON" : calls === 2
        ? JSON.stringify({ title: "文章标题", sections: [{ kind: "chapter", heading: "正文", level: 2, startSegmentId: 1 }] })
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
          { title: "测量结果", sections: [{ kind: "intro", startSegmentId: 1 }] },
          { sections: [{ id: "section-1", text: source }] },
          { sections: [{ id: "section-1", text: repaired ? translated : source }] },
        ];
        const requests: string[] = [];
        const fetch = async (_url: string, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body));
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
      const body = JSON.parse(String(init?.body));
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
