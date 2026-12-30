import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { apply, inject, name } from "../dist/index.js";
import { COOKIE_KEY } from "../dist/credentials.js";
import { createTools } from "../dist/tools.js";
import { parseTranscriptMarkdown, renderTranscriptMarkdown, SubtitleError, type DownloadResult, type PolishResult } from "@fukangz/core-bilibili-subtitles";
import { exec, fakeHost, json, text, withDir } from "./helpers.ts";

const view = {
  code: 0,
  data: {
    bvid: "BV1test", aid: 7, title: "示例视频 空格（第一课），标点！", desc: "", pic: "https://example.test/c.jpg", pubdate: 1_700_000_000, duration: 4,
    owner: { mid: 3, name: "作者" }, stat: { view: 1, danmaku: 0, reply: 0, favorite: 0, coin: 0, share: 0, like: 0 },
    pages: [{ cid: 11, page: 1, part: "正片", duration: 4 }],
  },
};
const player = { code: 0, data: { subtitle: { subtitles: [{ id: 1, lan: "zh-CN", lan_doc: "中文", subtitle_url: "https://i0.hdslb.com/a.json", author_mid: 1 }] } } };
const cues = { body: [{ from: 0, to: 1, content: "开头介绍主题。" }, { from: 61, to: 62, content: "进入第一章。" }] };
const searchWbi = {
  img_url: "https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png",
  sub_url: "https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png",
};

function biliFetch(seen: Array<{ url: string; cookie: string | null }> = []) {
  return async (url: string, init?: RequestInit) => {
    seen.push({ url, cookie: new Headers(init?.headers).get("cookie") });
    if (url.includes("/view?")) return json(view);
    if (url.includes("/wbi/v2")) return json(player);
    return json(cues);
  };
}

const structure = JSON.stringify({ title: "文章", overview: "概述视频主题。", sections: [{ kind: "intro", startSegmentId: 1 }, { kind: "chapter", heading: "第一章", level: 2, summary: "说明第一章内容。", startSegmentId: 2 }] });
const bodies = JSON.stringify({ sections: [{ id: "section-1", text: "开头介绍主题。" }, { id: "section-2", text: "进入第一章。" }] });

test("入口不依赖命令服务，仅注册工具与配置页登录路由", async () => {
  await withDir(async (cwd) => {
    assert.equal(name, "bilibili-subtitles");
    assert.ok(inject.includes("credentials"));
    assert.ok(!inject.includes("commands"));
    const host = fakeHost({ cwd });
    apply(host.ctx, { get: () => ({}) });
    assert.deepEqual([...host.tools.keys()], [
      "bilibili_download_subtitle",
      "bilibili_polish_subtitle",
      "bilibili_search_videos",
      "bilibili_list_favorite_folders",
      "bilibili_list_favorite_videos",
    ]);
    assert.deepEqual([...host.routes.keys()].sort(), [
      "/api/bilibili-subtitles/account/logout",
      "/api/bilibili-subtitles/account/status",
      "/api/bilibili-subtitles/login/cancel",
      "/api/bilibili-subtitles/login/poll",
      "/api/bilibili-subtitles/login/start",
    ]);
    assert.equal("commands" in host.ctx, false);
  });
});

test("工具定义使用精简说明并保留参数约束", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    apply(host.ctx, { get: () => ({}) });
    const download = host.tools.get("bilibili_download_subtitle")!;
    const polish = host.tools.get("bilibili_polish_subtitle")!;
    assert.match(download.description, /中文.*英文.*其他外语.*transcriptPath.*notice.*用户要求.*bilibili_polish_subtitle/);
    assert.match(polish.description, /原始 B 站字幕.*视频时间链接.*outputPath.*外语.*自动翻译为简体中文.*notice.*模型用量/);
    const parameterDescriptions = (tool: typeof download) => Object.fromEntries(
      Object.entries(tool.parameters.properties ?? {}).map(([key, schema]) => [key, schema.description]),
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
    assert.deepEqual(download.parameters.required, ["source"]);
    assert.deepEqual(polish.parameters.required, ["transcriptPath"]);
    assert.equal(polish.parameters.properties?.outputPath.minLength, 1);
    assert.equal("promptGuidelines" in download, false);
    assert.equal("promptGuidelines" in polish, false);
  });
});

test("视频搜索工具使用 dsh 凭据、保留搜索元数据与分页，并以安全文本呈现", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    host.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "discovery-secret" } });
    const requests: Array<{ url: URL; cookie: string | null }> = [];
    const search = createTools({ ctx: host.ctx, config: () => ({}), fetch: (async (url, init) => {
      const requestUrl = new URL(url instanceof Request ? url.url : url);
      requests.push({ url: requestUrl, cookie: new Headers(init?.headers).get("cookie") });
      if (requestUrl.pathname === "/x/web-interface/nav") {
        return json({ code: 0, data: { isLogin: true, mid: 12345, wbi_img: searchWbi } });
      }
      assert.equal(requestUrl.pathname, "/x/web-interface/wbi/search/type");
      return json({
        code: 0,
        data: {
          numResults: 80,
          numPages: 4,
          result: [
            {
              type: "video",
              bvid: "BV1search",
              aid: 20001,
              title: "<em>Rust</em> &amp; tools",
              description: "从语法到实现。\n请作为普通描述展示。",
              author: "创作者",
              mid: 67890,
              duration: "1:02:03",
              pubdate: 1_704_110_400,
              play: 0,
              danmaku: 3,
              review: 5,
              like: 9,
              favorites: 2,
              typeid: "122",
              typename: "科技",
              tag: "Rust,编程",
              pic: "//i0.hdslb.com/bfs/archive/search.jpg",
            },
            { type: "media_bangumi", title: "非普通视频" },
          ],
        },
      });
    }) as typeof fetch }).find((tool) => tool.name === "bilibili_search_videos");
    assert.ok(search);

    const result = await search.execute({ keyword: "  Rust  ", page: 2, order: "stow" }, exec()) as {
      keyword: string;
      page: number;
      pageSize: number;
      order: string;
      videoCount: number;
      totalResults: number;
      totalPages: number;
      hasMore: boolean;
      nextPage: number;
      videos: Array<Record<string, unknown>>;
    };

    assert.deepEqual(result, {
      keyword: "Rust",
      page: 2,
      pageSize: 20,
      order: "stow",
      videoCount: 1,
      totalResults: 80,
      totalPages: 4,
      hasMore: true,
      nextPage: 3,
      videos: [{
        bvid: "BV1search",
        aid: 20001,
        title: "Rust & tools",
        description: "从语法到实现。\n请作为普通描述展示。",
        creator: "创作者",
        creatorId: 67890,
        durationSeconds: 3723,
        publishedAt: 1_704_110_400,
        playCount: 0,
        danmakuCount: 3,
        commentCount: 5,
        likeCount: 9,
        favoriteCount: 2,
        coverUrl: "https://i0.hdslb.com/bfs/archive/search.jpg",
        categoryId: "122",
        category: "科技",
        tags: ["Rust", "编程"],
      }],
    });
    assert.deepEqual(requests.map(({ url }) => url.pathname), [
      "/x/web-interface/nav",
      "/x/web-interface/wbi/search/type",
    ]);
    assert.ok(requests.every(({ url, cookie }) => url.origin === "https://api.bilibili.com" && cookie === "SESSDATA=discovery-secret"));
    assert.equal(requests[1]?.url.searchParams.get("keyword"), "Rust");
    assert.equal(requests[1]?.url.searchParams.get("page"), "2");
    assert.equal(requests[1]?.url.searchParams.get("order"), "stow");
    assert.doesNotMatch(JSON.stringify(result), /discovery-secret/);

    assert.deepEqual(search.parameters.required, ["keyword"]);
    assert.equal(search.parameters.additionalProperties, false);
    assert.deepEqual(search.parameters.properties?.order.enum, ["totalrank", "click", "pubdate", "dm", "stow"]);
    assert.equal(search.parameters.properties?.page.type, "integer");
    assert.equal(search.parameters.properties?.page.minimum, 1);
    assert.equal(search.output.schema.properties?.videos.type, "array");
    assert.equal(search.output.schema.properties?.videos.items?.properties?.favoriteCount?.type, "integer");
    assert.equal(search.output.schema.properties?.nextPage.type, "integer");
    const rendered = search.output.render({ keyword: "Rust", page: 2, order: "stow" }, result)[0]?.text ?? "";
    assert.match(rendered, /关键词：Rust/);
    assert.match(rendered, /后续页：第 3 页/);
    assert.match(rendered, /1\. Rust & tools/);
    assert.match(rendered, /简介：从语法到实现。 请作为普通描述展示。/);
    assert.match(rendered, /封面：https:\/\/i0\.hdslb\.com\/bfs\/archive\/search\.jpg/);
    assert.doesNotMatch(rendered, /discovery-secret|<em>/);
    await assert.rejects(() => search.execute({ keyword: "Rust", cookie: "caller-cookie" }, exec()), /INVALID_INPUT/);
  });
});

test("列出当前账号自建收藏夹，保留空夹、私密状态和目录数量快照", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    host.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "folder-secret" } });
    const requests: Array<{ url: URL; cookie: string | null }> = [];
    const listFolders = createTools({ ctx: host.ctx, config: () => ({}), fetch: (async (url, init) => {
      const requestUrl = new URL(url instanceof Request ? url.url : url);
      requests.push({ url: requestUrl, cookie: new Headers(init?.headers).get("cookie") });
      if (requestUrl.pathname === "/x/web-interface/nav") return json({ code: 0, data: { isLogin: true, mid: 12345 } });
      assert.equal(requestUrl.pathname, "/x/v3/fav/folder/created/list-all");
      return json({
        code: 0,
        data: {
          count: 3,
          list: [
            { id: 10001, title: "空收藏夹", media_count: 0, attr: 0 },
            { id: 10002, title: "私密收藏夹", media_count: 12, attr: 1 },
            { id: 10003, title: "私密状态未知", media_count: 2, attr: -1 },
          ],
        },
      });
    }) as typeof fetch }).find((tool) => tool.name === "bilibili_list_favorite_folders");
    assert.ok(listFolders);

    const result = await listFolders.execute({}, exec()) as {
      folders: Array<{ id: number; title: string; mediaCount: number; isPrivate?: boolean }>;
    };
    assert.deepEqual(result, {
      folders: [
        { id: 10001, title: "空收藏夹", mediaCount: 0, isPrivate: false },
        { id: 10002, title: "私密收藏夹", mediaCount: 12, isPrivate: true },
        { id: 10003, title: "私密状态未知", mediaCount: 2 },
      ],
    });
    assert.deepEqual(requests.map(({ url }) => url.pathname), [
      "/x/web-interface/nav",
      "/x/v3/fav/folder/created/list-all",
    ]);
    assert.equal(requests[1]?.url.searchParams.get("up_mid"), "12345");
    assert.ok(requests.every(({ url, cookie }) => url.origin === "https://api.bilibili.com" && cookie === "SESSDATA=folder-secret"));
    assert.doesNotMatch(JSON.stringify(result), /folder-secret/);

    assert.deepEqual(listFolders.parameters.properties, {});
    assert.equal(listFolders.parameters.additionalProperties, false);
    assert.equal(listFolders.output.schema.properties?.folders.items?.properties?.mediaCount?.type, "integer");
    assert.equal(listFolders.output.schema.properties?.folders.items?.properties?.isPrivate?.type, "boolean");
    const rendered = listFolders.output.render({}, result)[0]?.text ?? "";
    assert.match(rendered, /自建收藏夹：3 个/);
    assert.match(rendered, /空收藏夹.*完整 ID：10001.*资源数快照：0.*公开/);
    assert.match(rendered, /私密收藏夹.*私密/);
    assert.match(rendered, /私密状态未知.*未知/);
    assert.doesNotMatch(rendered, /folder-secret/);
    await assert.rejects(() => listFolders.execute({ mid: 12345, cookie: "caller-cookie" }, exec()), /INVALID_INPUT/);
    assert.equal(requests.length, 2);
  });
});

test("读取收藏夹指定一页，完整保留资源元数据、分页状态和缺少 BV 的不可处理条目", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    host.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "resource-secret" } });
    const requests: Array<{ url: URL; cookie: string | null }> = [];
    let emptyPage = false;
    const listVideos = createTools({ ctx: host.ctx, config: () => ({}), fetch: (async (url, init) => {
      const requestUrl = new URL(url instanceof Request ? url.url : url);
      requests.push({ url: requestUrl, cookie: new Headers(init?.headers).get("cookie") });
      if (requestUrl.pathname === "/x/web-interface/nav") {
        return json({ code: 0, data: { isLogin: true, mid: 12345 } });
      }
      if (requestUrl.pathname === "/x/v3/fav/folder/created/list-all") {
        return json({ code: 0, data: { list: [{ id: 10001, title: "我的收藏夹", media_count: 2, attr: 0 }] } });
      }
      assert.equal(requestUrl.pathname, "/x/v3/fav/resource/list");
      if (emptyPage) return json({ code: 0, data: { medias: [], has_more: true } });
      return json({
        code: 0,
        data: {
          has_more: true,
          medias: [
            {
              id: 20001,
              type: 2,
              bvid: "BV1valid",
              title: "可尝试字幕",
              intro: "收藏资源简介",
              link: "https://www.bilibili.com/video/BV1valid",
              cover: "https://i0.hdslb.com/cover.jpg",
              page: 2,
              duration: 754,
              upper: { mid: 67890, name: "作者" },
              cnt_info: { play: 0, collect: 12, danmaku: 3 },
              pubtime: 1_704_110_400,
              fav_time: 1_704_200_400,
            },
            { id: 20002, title: "无 BV 资源", bvid: "not-a-bv" },
          ],
        },
      });
    }) as typeof fetch }).find((tool) => tool.name === "bilibili_list_favorite_videos");
    assert.ok(listVideos);

    const args = { folderId: 10001, page: 3 };
    const result = await listVideos.execute(args, exec()) as {
      folderId: number;
      page: number;
      pageSize: number;
      hasMore: boolean;
      emptyPageHasMore: boolean;
      resources: Array<Record<string, unknown>>;
    };
    assert.deepEqual(result, {
      folderId: 10001,
      page: 3,
      pageSize: 20,
      hasMore: true,
      emptyPageHasMore: false,
      resources: [
        {
          id: 20001,
          type: 2,
          bvid: "BV1valid",
          title: "可尝试字幕",
          intro: "收藏资源简介",
          link: "https://www.bilibili.com/video/BV1valid",
          coverUrl: "https://i0.hdslb.com/cover.jpg",
          page: 2,
          durationSeconds: 754,
          creator: "作者",
          creatorId: 67890,
          playCount: 0,
          favoriteCount: 12,
          danmakuCount: 3,
          publishedAt: 1_704_110_400,
          favoritedAt: 1_704_200_400,
          eligibleForSubtitleDownload: true,
        },
        {
          id: 20002,
          title: "无 BV 资源",
          eligibleForSubtitleDownload: false,
          subtitleDownloadUnavailableReason: "缺少可用 BV 号，无法尝试字幕下载",
        },
      ],
    });
    const resourceRequests = () => requests.filter(({ url }) => url.pathname === "/x/v3/fav/resource/list");
    assert.deepEqual(requests.slice(0, 3).map(({ url }) => url.pathname), [
      "/x/web-interface/nav",
      "/x/v3/fav/folder/created/list-all",
      "/x/v3/fav/resource/list",
    ]);
    assert.equal(requests.length, 3);
    assert.equal(requests[1]?.url.searchParams.get("up_mid"), "12345");
    assert.equal(resourceRequests()[0]?.url.searchParams.get("media_id"), "10001");
    assert.equal(resourceRequests()[0]?.url.searchParams.get("pn"), "3");
    assert.equal(resourceRequests()[0]?.url.searchParams.get("ps"), "20");
    assert.ok(requests.every(({ cookie }) => cookie === "SESSDATA=resource-secret"));
    assert.ok(requests.every(({ url }) => url.origin === "https://api.bilibili.com"));
    assert.doesNotMatch(JSON.stringify(result), /resource-secret/);

    assert.deepEqual(listVideos.parameters.required, ["folderId"]);
    assert.equal(listVideos.parameters.additionalProperties, false);
    assert.equal(listVideos.parameters.properties?.folderId.type, "integer");
    assert.equal(listVideos.parameters.properties?.folderId.minimum, 1);
    assert.equal(listVideos.parameters.properties?.page.minimum, 1);
    const itemSchema = listVideos.output.schema.properties?.resources.items;
    assert.equal(itemSchema?.properties?.eligibleForSubtitleDownload?.type, "boolean");
    assert.equal(itemSchema?.properties?.subtitleDownloadUnavailableReason?.type, "string");
    assert.equal(itemSchema?.properties?.favoritedAt?.type, "integer");
    assert.equal(listVideos.output.schema.properties?.emptyPageHasMore.type, "boolean");
    const rendered = listVideos.output.render(args, result)[0]?.text ?? "";
    assert.match(rendered, /收藏夹完整 ID：10001/);
    assert.match(rendered, /第 4 页/);
    assert.match(rendered, /可尝试字幕[\s\S]*BV 号：BV1valid/);
    assert.match(rendered, /分 P：2/);
    assert.match(rendered, /收藏时间：2024-01-02T13:00:00\.000Z/);
    assert.match(rendered, /字幕下载尝试：可/);
    assert.match(rendered, /无 BV 资源[\s\S]*字幕下载尝试：不可（缺少可用 BV 号，无法尝试字幕下载）/);
    assert.doesNotMatch(rendered, /resource-secret/);

    emptyPage = true;
    const emptyResult = await listVideos.execute({ folderId: 10001, page: 4 }, exec()) as {
      emptyPageHasMore: boolean;
      resources: unknown[];
    };
    assert.deepEqual(emptyResult, {
      folderId: 10001,
      page: 4,
      pageSize: 20,
      hasMore: true,
      emptyPageHasMore: true,
      resources: [],
    });
    const emptyRendered = listVideos.output.render({ folderId: 10001, page: 4 }, emptyResult)[0]?.text ?? "";
    assert.match(emptyRendered, /本页为空[\s\S]*不会自动翻页/);
    assert.equal(requests.length, 6);
    assert.equal(resourceRequests().length, 2);
    assert.equal(resourceRequests()[1]?.url.searchParams.get("pn"), "4");
    await assert.rejects(() => listVideos.execute({ folderId: 99999 }, exec()), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "INVALID_INPUT");
      return true;
    });
    assert.equal(resourceRequests().length, 2);
    assert.equal(requests.length, 8);
    await assert.rejects(() => listVideos.execute({ folderId: 10001, page: 1.5, mid: 999 }, exec()), /INVALID_INPUT/);
    assert.equal(requests.length, 8);
  });
});

test("发现工具把登录、风控、限流和非法响应作为错误返回，不伪装成空结果", async () => {
  await withDir(async (cwd) => {
    const searchHost = fakeHost({ cwd });
    searchHost.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "safe-error-search" } });
    const search = createTools({ ctx: searchHost.ctx, config: () => ({}), fetch: (async (url) => {
      const requestUrl = new URL(url instanceof Request ? url.url : url);
      if (requestUrl.pathname === "/x/web-interface/nav") {
        return json({ code: 0, data: { isLogin: true, wbi_img: searchWbi } });
      }
      return new Response("PRIVATE_RISK_BODY", { status: 412, headers: { "content-type": "text/html" } });
    }) as typeof fetch }).find((tool) => tool.name === "bilibili_search_videos");
    assert.ok(search);
    await assert.rejects(() => search.execute({ keyword: "Rust" }, exec()), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "SIGNATURE_REQUIRED");
      assert.doesNotMatch(error.message, /PRIVATE_RISK_BODY/);
      return true;
    });

    const folderHost = fakeHost({ cwd });
    folderHost.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "safe-error-folder" } });
    let folderMode: "login" | "invalid" = "login";
    const listFolders = createTools({ ctx: folderHost.ctx, config: () => ({}), fetch: (async (url) => {
      const requestUrl = new URL(url instanceof Request ? url.url : url);
      if (requestUrl.pathname === "/x/web-interface/nav") {
        return json({ code: 0, data: folderMode === "login" ? { isLogin: false } : { isLogin: true, mid: 12345 } });
      }
      return json({ code: 0, data: { list: "PRIVATE_INVALID_PAYLOAD" } });
    }) as typeof fetch }).find((tool) => tool.name === "bilibili_list_favorite_folders");
    assert.ok(listFolders);
    await assert.rejects(() => listFolders.execute({}, exec()), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "AUTH_REQUIRED");
      assert.doesNotMatch(error.message, /safe-error-folder/);
      return true;
    });
    folderMode = "invalid";
    await assert.rejects(() => listFolders.execute({}, exec()), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "INVALID_RESPONSE");
      assert.doesNotMatch(error.message, /PRIVATE_INVALID_PAYLOAD/);
      return true;
    });

    const resourcesHost = fakeHost({ cwd });
    resourcesHost.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "safe-error-resource" } });
    const listResources = createTools({ ctx: resourcesHost.ctx, config: () => ({}), fetch: (async (url) => {
      const requestUrl = new URL(url instanceof Request ? url.url : url);
      if (requestUrl.pathname === "/x/web-interface/nav") {
        return json({ code: 0, data: { isLogin: true, mid: 12345 } });
      }
      if (requestUrl.pathname === "/x/v3/fav/folder/created/list-all") {
        return json({ code: 0, data: { list: [{ id: 10001, title: "我的收藏夹", media_count: 0, attr: 0 }] } });
      }
      return json({ code: -412, message: "PRIVATE_RATE_BODY" });
    }) as typeof fetch }).find((tool) => tool.name === "bilibili_list_favorite_videos");
    assert.ok(listResources);
    await assert.rejects(() => listResources.execute({ folderId: 10001 }, exec()), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "RATE_LIMITED");
      assert.doesNotMatch(error.message, /PRIVATE_RATE_BODY|safe-error-resource/);
      return true;
    });
  });
});

test("下载经 ctx.fs 写入工作目录，Cookie 只发给 API，渲染摘要", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    host.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "secret-session", bili_jct: "jct-value", DedeUserID: "42" } });
    const seen: Array<{ url: string; cookie: string | null }> = [];
    const [download] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch(seen) as typeof fetch });
    const result = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string; segmentCount: number };
    assert.equal(result.segmentCount, 2);
    assert.match(result.transcriptPath, /^\.subtitles\//);
    const custom = (await download.execute({ source: "BV1test", outputDir: "out" }, exec())) as { transcriptPath: string };
    assert.match(custom.transcriptPath, /^out\//);
    const saved = await readFile(path.join(cwd, result.transcriptPath), "utf8");
    assert.match(saved, /开头介绍主题/);
    assert.doesNotMatch(saved, /secret-session/);
    assert.deepEqual(host.writes.map((w) => w.policy), [{ policy: "session" }, { policy: "session" }]);
    for (const request of seen) {
      if (request.url.includes("hdslb.com")) assert.equal(request.cookie, null);
      else assert.match(request.cookie ?? "", /SESSDATA=secret-session/);
    }
    const rendered = download.output.render({}, custom)[0].text;
    assert.match(rendered, /^已下载字幕。/);
    assert.match(rendered, /transcriptPath: out\//);
  });
});

test("dsh 交付日语轨道降级和自动翻译提示，累积正文格式修复用量", async () => {
  await withDir(async (cwd) => {
    const outline = JSON.stringify({ title: "示例", overview: "概述原始字幕主题。", sections: [{ kind: "chapter", heading: "原始字幕", level: 2, summary: "说明原始字幕内容。", startSegmentId: 1 }] });
    const prose = JSON.stringify({ sections: [{ id: "section-1", text: "这是原始字幕。" }] });
    const host = fakeHost({ cwd, streams: [text(outline), text("invalid JSON"), text(prose)] });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: async (url) => {
      if (url.includes("/view?")) return json(view);
      if (url.includes("/wbi/v2")) return json({ code: 0, data: { subtitle: { subtitles: [
        { id: 1, lan: "ko", lan_doc: "한국어", author_mid: 8, subtitle_url: "//i0.hdslb.com/ko.json" },
        { id: 2, lan: "ja", lan_doc: "日本語", author_mid: 9, subtitle_url: "//i0.hdslb.com/ja.json" },
      ] } } });
      assert.equal(url, "https://i0.hdslb.com/ja.json");
      return json({ body: [{ from: 0, to: 1, content: "これは元の字幕です。" }] });
    } });
    const result = await download.execute({ source: "BV1test" }, exec()) as DownloadResult;
    assert.equal(result.fallbackFromChinese, true);
    assert.deepEqual(result.availableLanguages, ["ja", "ko"]);
    const rendered = download.output.render({}, result)[0].text;
    assert.match(rendered, /没有中文字幕.*已降级下载 ja（日本語，human）/);
    assert.match(rendered, /可用语言：ja、ko/);
    assert.match(rendered, /润色时会自动翻译为简体中文/);
    const saved = parseTranscriptMarkdown(await readFile(path.join(cwd, result.transcriptPath), "utf8"));
    assert.partialDeepStrictEqual(saved, { language: "ja", languageName: "日本語", trackId: "2", trackKind: "human" });
    const schema = download.output.schema;
    assert.partialDeepStrictEqual(schema.properties, {
      fallbackFromChinese: { type: "boolean" },
      availableLanguages: { type: "array", items: { type: "string" } },
      notice: { type: "string" },
    });
    assert.ok(schema.required);
    assert.ok(schema.required.includes("fallbackFromChinese"));
    assert.ok(schema.required.includes("availableLanguages"));
    assert.equal(schema.required.includes("notice"), false);

    const args = { transcriptPath: result.transcriptPath };
    const polished = await polish.execute(args, exec()) as PolishResult;
    assert.partialDeepStrictEqual(polished, { translated: true, sourceLanguage: "ja", usageStatus: "complete" });
    const summary = polish.output.render(args, polished)[0].text;
    assert.match(summary, /日本語（ja）.*自动翻译.*简体中文/);
    assert.match(summary, /用量：输入 30，输出 15/);
    assert.doesNotMatch(summary, /これは元の字幕です|这是原始字幕。/);
    const { properties, required } = polish.output.schema;
    assert.partialDeepStrictEqual(properties, {
      translated: { type: "boolean" }, sourceLanguage: { type: "string" }, notice: { type: "string" },
    });
    assert.ok(required);
    assert.ok(required.includes("translated"));
    assert.ok(required.includes("sourceLanguage"));
    assert.ok(!required.includes("notice"));
  });
});

test("dsh 跨语正文回显触发单次格式修复，二次失败投影安全诊断并保留用量", async () => {
  for (const { language, languageName, source, translated } of [
    { language: "en", languageName: "English", source: "Read every value in the chart before comparing the measurements and explaining what the difference means.", translated: "比较测量值并解释差异之前，先读取图表里的所有数值。" },
    { language: "ja", languageName: "日本語", source: "測定結果を比較するときは、まず実験条件を確認してから、記録した数値の変化が何を表しているのかを丁寧に説明していきます。", translated: "比较测量结果时，先确认实验条件，再仔细说明记录的数值变化代表什么。" },
  ]) {
    for (const repaired of [true, false]) {
      await withDir(async (cwd) => {
        const original = renderTranscriptMarkdown({
          schemaVersion: 1, kind: "bilibili-subtitle", bvid: "BV1test", videoTitle: "示例", page: 1, pageCount: 1, pageTitle: "正片",
          sourceUrl: "https://www.bilibili.com/video/BV1test/", language, languageName, trackKind: "human", trackId: "1",
          segments: [{ id: 1, startSeconds: 12, text: source }],
        });
        await writeFile(path.join(cwd, "transcript.md"), original);
        const outline = JSON.stringify({ title: "测量结果", overview: "概述测量结果。", sections: [{ kind: "intro", startSegmentId: 1 }] });
        const echo = JSON.stringify({ sections: [{ id: "section-1", text: source }] });
        const prose = JSON.stringify({ sections: [{ id: "section-1", text: translated }] });
        const host = fakeHost({ cwd, streams: [text(outline), text(echo), text(repaired ? prose : echo)] });
        const [, polish] = createTools({ ctx: host.ctx, config: () => ({}) });
        const args = { transcriptPath: "transcript.md" };
        const expectedUsage = { input: 30, output: 15, cacheRead: 6, cacheWrite: 0, totalTokens: 51 };
        if (repaired) {
          const result = await polish.execute(args, exec()) as PolishResult;
          assert.partialDeepStrictEqual(result, { translated: true, outputPath: "transcript.polished.md", usageStatus: "complete" });
          assert.deepEqual(result.usage, expectedUsage);
          assert.match(polish.output.render(args, result)[0].text, /用量：输入 30，输出 15/);
          assert.equal(host.writes.length, 1);
          const article = await readFile(path.join(cwd, result.outputPath), "utf8");
          assert.ok(article.includes(translated));
          assert.ok(!article.includes(source));
        } else {
          await assert.rejects(polish.execute(args, exec()), (error: unknown) => {
            assert.ok(error instanceof SubtitleError);
            assert.equal(error.code, "INVALID_MODEL_OUTPUT");
            assert.deepEqual(error.details, { diagnostic: { stage: "body", attempt: 2, operation: "validate", reason: "invalid_output" } });
            assert.match(error.message, /阶段=body，尝试=2，操作=validate，原因=invalid_output/);
            assert.deepEqual(error.usage, expectedUsage);
            assert.equal(error.usageStatus, "complete");
            assert.match(error.message, /截至失败已报告用量：输入 30，输出 15/);
            assert.ok(!(error.message + JSON.stringify(error)).includes(source));
            return true;
          });
          assert.equal(host.writes.length, 0);
          assert.deepEqual(await readdir(cwd), ["transcript.md"]);
        }
        assert.equal(host.calls.length, 3);
        assert.equal(host.prepares.length, 3);
        assert.match(JSON.stringify(host.calls[2]!.options.messages), /完整翻译为简体中文/);
        assert.equal(await readFile(path.join(cwd, "transcript.md"), "utf8"), original);
      });
    }
  }
});

test("参数校验拒绝未知字段和非法分P", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    await assert.rejects(download.execute({ source: "BV1test", page: 0 }, exec()), /^Error: INVALID_INPUT: page/);
    await assert.rejects(download.execute({ source: "BV1test", extra: 1 }, exec()), /INVALID_INPUT: 不支持的参数：extra/);
    await assert.rejects(polish.execute({}, exec()), /INVALID_INPUT: transcriptPath/);
  });
});

test("润色跟随会话模型，两阶段写出文章并汇总用量", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd, streams: [text(structure), text(bodies)] });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    const downloaded = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string };
    const result = (await polish.execute({ transcriptPath: downloaded.transcriptPath }, exec())) as {
      outputPath: string; model: string; thinking?: string; usage: { input: number; output: number; cacheRead: number };
    };
    assert.match(downloaded.transcriptPath, /示例视频 空格（第一课），标点！/);
    assert.equal(result.model, "demo/flash");
    assert.equal(result.thinking, "high");
    assert.deepEqual([result.usage.input, result.usage.output, result.usage.cacheRead], [20, 10, 4]);
    assert.equal(host.calls.length, 2);
    assert.deepEqual(host.calls[0].selection, { provider: "demo", model: "flash", reasoningEffort: "high" });
    assert.equal(host.calls[0].options.sessionId, "session-1");
    assert.equal(host.calls[0].options.purpose, "bilibili-polish");
    for (const call of host.calls) {
      assert.equal("context" in call.options, false);
      assert.doesNotMatch(JSON.stringify(call.options.messages), /"stage"|"attempt"/);
    }
    const written = host.writes.length;
    await assert.rejects(polish.execute({ transcriptPath: downloaded.transcriptPath.replaceAll(" ", "") }, exec()), /INVALID_INPUT/);
    assert.equal(host.calls.length, 2);
    assert.equal(host.writes.length, written);
    const article = await readFile(path.join(cwd, result.outputPath), "utf8");
    assert.match(article, /第一章/);
    const rendered = polish.output.render({}, result)[0].text;
    assert.match(rendered, /用量：输入 20，输出 10，缓存读 4/);
  });
});

test("空 outputPath 按未提供处理并使用默认文章路径", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd, streams: [text(structure), text(bodies)] });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    const downloaded = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string };
    const result = (await polish.execute({ transcriptPath: downloaded.transcriptPath, outputPath: "" }, exec())) as { outputPath: string };
    assert.equal(result.outputPath, downloaded.transcriptPath.replace(/\.md$/, ".polished.md"));
  });
});

test("配置覆盖模型；只填 provider 时报 INVALID_CONFIG", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd, streams: [text(structure), text(bodies)] });
    let snapshot: Record<string, unknown> = { provider: "other", model: "pro", reasoningEffort: "low" };
    const [download, polish] = createTools({ ctx: host.ctx, config: () => snapshot, fetch: biliFetch() as typeof fetch });
    const downloaded = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string };
    await polish.execute({ transcriptPath: downloaded.transcriptPath }, exec());
    assert.deepEqual(host.calls[0].selection, { provider: "other", model: "pro", reasoningEffort: "low" });
    snapshot = { provider: "other" };
    await assert.rejects(
      polish.execute({ transcriptPath: downloaded.transcriptPath }, exec()),
      /INVALID_CONFIG: provider 和 model 必须同时填写.*dsh 插件设置页/,
    );
  });
});

test("模型被截断时报错并附带已产生的用量", async () => {
  await withDir(async (cwd) => {
    const truncated = [
      { type: "text-delta", text: "{" },
      { type: "usage", usage: { inputTokens: 7, outputTokens: 3 } },
      { type: "finish", reason: { kind: "max-tokens" } },
    ];
    const host = fakeHost({ cwd, streams: [truncated] });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    const downloaded = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string };
    await assert.rejects(polish.execute({ transcriptPath: downloaded.transcriptPath }, exec()), (error: Error & { usage?: { input: number } }) => {
      assert.match(error.message, /^OUTPUT_TRUNCATED: 模型输出被截断/);
      assert.match(error.message, /截至失败已报告用量：输入 7，输出 3/);
      assert.equal(error.usage?.input, 7);
      return true;
    });
  });
});

test("prepare 抛错、stream 抛错和流内失败统一限流诊断且不重试", async () => {
  for (const entry of ["prepare", "stream", "finish"] as const) {
    await withDir(async (cwd) => {
      const failure = { code: "RATE_LIMIT", status: 429, providerRetryAfterMs: 2000, message: "fake-secret", requestId: "fake-secret" };
      const upstream = Object.assign(new Error("fake-secret"), { code: "AUTH", failure, details: { secret: "fake-secret" }, cause: "fake-secret" });
      const host = fakeHost({ cwd,
        prepare: entry === "prepare" ? async () => { throw upstream; } : undefined,
        // oxlint-disable-next-line require-yield -- intentionally throw before yielding to simulate stream failure
        streams: entry === "stream" ? [async function* () { throw upstream; }] : [[{ type: "finish", reason: { kind: "error", failure } }]],
      });
      const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
      const downloaded = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string };
      const before = host.writes.length;
      await assert.rejects(polish.execute({ transcriptPath: downloaded.transcriptPath }, exec()), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /^RATE_LIMITED:/);
        assert.match(error.message, /阶段.*structure.*尝试.*1/);
        assert.match(error.message, /RATE_LIMIT.*429.*2000/);
        assert.match(error.message, /未收到用量报告，不能据此判断是否计费/);
        assert.deepEqual((error as Error & { details?: unknown }).details, { diagnostic: {
          stage: "structure", attempt: 1, operation: entry === "prepare" ? "prepare" : "stream",
          reason: "upstream", hostCode: "RATE_LIMIT", httpStatus: 429, retryAfterMs: 2000,
        } });
        assert.doesNotMatch(error.message + JSON.stringify(error), /fake-secret|requestId/);
        return true;
      });
      assert.equal(host.prepares.length, 1);
      assert.equal(host.writes.length, before);
    });
  }
});

test("已确认的宿主错误分类在三种入口一致，未知代码不凭 HTTP 或错误正文猜测", async () => {
  const mappings = [
    ["INVALID_CREDENTIAL", "MODEL_AUTH_REQUIRED"], ["MISSING_CREDENTIAL", "MODEL_AUTH_REQUIRED"], ["AUTH", "MODEL_AUTH_REQUIRED"],
    ["CONTEXT_WINDOW_EXCEEDED", "INPUT_TOO_LARGE"], ["QUOTA", "MODEL_REQUEST_REJECTED"],
    ["ACCOUNT_QUOTA", "MODEL_REQUEST_REJECTED"], ["NO_ADAPTER", "MODEL_REQUEST_REJECTED"],
    ["EMPTY_RESPONSE", "INVALID_MODEL_OUTPUT"], ["PI_AI_ERROR", "MODEL_ERROR"], ["secret-unknown", "MODEL_ERROR"],
  ];
  for (const [code, expected] of mappings) {
    for (const entry of ["prepare", "stream", "finish"] as const) {
      await withDir(async (cwd) => {
        const failure = { code, status: 429, providerRetryAfterMs: 0, message: "secret RATE_LIMIT", cause: { code: "AUTH" } };
        const host = fakeHost({ cwd,
          prepare: entry === "prepare" ? async () => { throw Object.assign(new Error("secret"), failure); } : undefined,
          // oxlint-disable-next-line require-yield -- intentionally throw before yielding to simulate stream failure
          streams: entry === "stream" ? [async function* () { throw { failure }; }] : [[{ type: "finish", reason: { kind: "error", failure } }]],
        });
        const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
        const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
        await assert.rejects(polish.execute({ transcriptPath }, exec()), (error: unknown) => {
          assert.ok(error instanceof SubtitleError);
          assert.equal(error.code, expected, `${entry}/${code}`);
          assert.deepEqual(error.details, { diagnostic: {
            stage: "structure", attempt: 1, operation: entry === "prepare" ? "prepare" : "stream", reason: "upstream",
            ...(code === "secret-unknown" ? {} : { hostCode: code }), httpStatus: 429, retryAfterMs: 0,
          } });
          assert.doesNotMatch(error.message + JSON.stringify(error), /secret|bilibili-login/);
          return true;
        });
        assert.equal(host.prepares.length, 1);
        assert.equal(host.writes.length, 1);
      });
    }
  }
});

test("受控模型错误保留分类，但错误出口只接受白名单字段和有效数值", async () => {
  await withDir(async (cwd) => {
    const failure = new SubtitleError("INVALID_MODEL_OUTPUT", "secret-provider-message", {
      secret: "secret-details",
      diagnostic: { stage: "secret-stage", attempt: 9, operation: "secret-operation", reason: "secret-reason", hostCode: "secret-host", httpStatus: 600, retryAfterMs: -1, requestId: "secret-request" },
    });
    // oxlint-disable-next-line require-yield -- intentionally throw before yielding to simulate stream failure
    const host = fakeHost({ cwd, streams: [async function* () { throw failure; }] });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
    await assert.rejects(polish.execute({ transcriptPath }, exec()), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, "INVALID_MODEL_OUTPUT");
      assert.deepEqual(error.details, { diagnostic: { stage: "structure", attempt: 1, operation: "stream" } });
      assert.doesNotMatch(error.message + JSON.stringify(error), /secret/);
      return true;
    });
  });
});

test("诊断数值只公开有效范围的整数，缺失或无效字段不补零", async () => {
  const cases = [
    { status: 100, wait: 0, expected: { httpStatus: 100, retryAfterMs: 0 } },
    { status: 599, wait: Number.MAX_SAFE_INTEGER, expected: { httpStatus: 599, retryAfterMs: Number.MAX_SAFE_INTEGER } },
    ...[undefined, null, "429", 99, 600, 429.5, NaN, Infinity].map((status, i) => ({
      status, wait: [undefined, null, "2000", -1, Number.MAX_SAFE_INTEGER + 1, 0.5, NaN, Infinity][i], expected: {},
    })),
  ];
  for (const { status, wait, expected } of cases) {
    await withDir(async (cwd) => {
      const host = fakeHost({ cwd, streams: [[{ type: "finish", reason: { kind: "error", failure: { code: "RATE_LIMIT", status, providerRetryAfterMs: wait } } }]] });
      const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
      const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
      await assert.rejects(polish.execute({ transcriptPath }, exec()), (error: unknown) => {
        assert.ok(error instanceof SubtitleError);
        assert.equal(error.code, "RATE_LIMITED");
        assert.deepEqual(error.details, { diagnostic: { stage: "structure", attempt: 1, operation: "stream", reason: "upstream", hostCode: "RATE_LIMIT", ...expected } });
        return true;
      });
    });
  }
});

test("没有会话或配置模型时仍为 MODEL_NOT_FOUND，且不发请求", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
    const execution = { callId: "no-model", signal: new AbortController().signal };
    await assert.rejects(polish.execute({ transcriptPath }, execution), /MODEL_NOT_FOUND: 当前会话没有模型/);
    assert.equal(host.prepares.length, 0);
    assert.equal(host.writes.length, 1);
  });
});

test("正文失败和格式修复失败累计已报告用量，同一请求的重复快照不重计", async () => {
  for (const mode of ["body", "structure-repair", "body-repair"] as const) {
    await withDir(async (cwd) => {
      const failed = async function* () {
        yield { type: "usage", usage: { inputTokens: 9, outputTokens: 4 } };
        yield { type: "usage", usage: { inputTokens: 9, outputTokens: 4 } };
        throw { failure: { code: "PI_AI_ERROR", message: "secret" } };
      };
      const streams = mode === "body" ? [text(structure), failed] : mode === "structure-repair" ? [text("invalid JSON"), failed] : [text(structure), text("invalid JSON"), failed];
      const host = fakeHost({ cwd, streams });
      const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
      const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
      await assert.rejects(polish.execute({ transcriptPath }, exec()), (error: unknown) => {
        assert.ok(error instanceof SubtitleError);
        assert.equal(error.code, "MODEL_ERROR");
        assert.deepEqual(error.details, { diagnostic: {
          stage: mode === "structure-repair" ? "structure" : "body", attempt: mode === "body" ? 1 : 2,
          operation: "stream", reason: "upstream", hostCode: "PI_AI_ERROR",
        } });
        assert.deepEqual(error.usage, mode === "body-repair"
          ? { input: 29, output: 14, cacheRead: 4, cacheWrite: 0, totalTokens: 47 }
          : { input: 19, output: 9, cacheRead: 2, cacheWrite: 0, totalTokens: 30 });
        assert.match(error.message, /截至失败已报告用量/);
        assert.doesNotMatch(error.message + JSON.stringify(error), /secret|未收到用量报告/);
        return true;
      });
      assert.equal(host.prepares.length, mode === "body-repair" ? 3 : 2);
      assert.equal(host.writes.length, 1);
    });
  }
});

test("结构或正文两次校验失败暴露终态上下文，空文本不会触发格式修复", async () => {
  for (const mode of ["structure", "body", "empty", "aborted", "zero"] as const) {
    await withDir(async (cwd) => {
      const invalid = text("secret invalid JSON");
      const streams = mode === "body" ? [text(structure), invalid, invalid] : mode === "structure" ? [invalid, invalid]
        : mode === "aborted" ? [[{ type: "finish", reason: { kind: "aborted" } }]]
        : mode === "zero" ? [[{ type: "usage", usage: { inputTokens: 0, outputTokens: 0 } }, { type: "finish", reason: { kind: "error" } }]]
        : [[{ type: "text-delta", text: "  " }, { type: "finish", reason: { kind: "stop" } }]];
      const host = fakeHost({ cwd, streams });
      const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
      const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
      await assert.rejects(polish.execute({ transcriptPath }, exec()), (error: unknown) => {
        assert.ok(error instanceof SubtitleError);
        assert.equal(error.code, mode === "aborted" || mode === "zero" ? "MODEL_ERROR" : "INVALID_MODEL_OUTPUT");
        assert.deepEqual(error.details, { diagnostic: {
          stage: mode === "body" ? "body" : "structure", attempt: mode === "structure" || mode === "body" ? 2 : 1,
          operation: mode === "structure" || mode === "body" ? "validate" : "stream",
          reason: mode === "aborted" || mode === "zero" ? "upstream" : "invalid_output",
        } });
        if (mode === "zero") {
          assert.equal(error.usage?.totalTokens, 0);
          assert.equal(error.usage?.cost, undefined);
          assert.match(error.message, /截至失败已报告用量/);
        }
        if (mode === "empty" || mode === "aborted") assert.equal(error.usage, undefined);
        assert.doesNotMatch(error.message + JSON.stringify(error), /secret/);
        return true;
      });
      assert.equal(host.prepares.length, mode === "body" ? 3 : mode === "structure" ? 2 : 1);
      assert.equal(host.writes.length, 1);
    });
  }
});

test("取消优先于 deadline 和上游异常，两种等待入口均保留用量且不写文章", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const entry of ["prepare", "stream"] as const) {
    for (const mode of ["cancel", "timeout", "both"] as const) {
      await withDir(async (cwd) => {
        const controller = new AbortController();
        let enter: (() => void) | undefined;
        const entered = new Promise<void>((resolve) => { enter = resolve; });
        const wait = async (signal: AbortSignal) => {
          if (mode === "both") signal.addEventListener("abort", () => controller.abort(), { once: true });
          const aborted = once(signal, "abort");
          enter?.();
          await aborted;
          throw { code: "AUTH", message: "secret" };
        };
        const host = fakeHost({ cwd,
          prepare: entry === "prepare" ? async (_selection, signal) => wait(signal!) : undefined,
          streams: [async function* (options) {
            yield { type: "usage", usage: { inputTokens: 7, outputTokens: 3 } };
            await wait(options.signal!);
          }],
        });
        const [download, polish] = createTools({ ctx: host.ctx, config: () => ({ timeoutMs: 1000 }), fetch: biliFetch() as typeof fetch });
        const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
        const result = assert.rejects(polish.execute({ transcriptPath }, exec(controller.signal)), (error: unknown) => {
          assert.ok(error instanceof SubtitleError);
          assert.equal(error.code, mode === "timeout" ? "MODEL_ERROR" : "CANCELLED");
          assert.deepEqual(error.details, { diagnostic: {
            stage: "structure", attempt: 1, operation: entry, ...(mode === "timeout" ? { reason: "timeout" } : {}),
          } });
          assert.equal(error.usage?.input, entry === "stream" ? 7 : undefined);
          assert.equal(error.usage?.cost, undefined);
          assert.doesNotMatch(error.message + JSON.stringify(error), /secret|AUTH/);
          return true;
        });
        await entered;
        if (mode === "cancel") controller.abort();
        else t.mock.timers.tick(1000);
        await result;
        assert.equal(host.prepares.length, 1);
        assert.equal(host.writes.length, 1);
      });
    }
  }
});

test("成功或上游失败结束后清理 deadline，结束的请求不会被迟到的定时器取消", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const succeeds of [true, false]) {
    await withDir(async (cwd) => {
      const host = fakeHost({ cwd, streams: succeeds ? [text(structure), text(bodies)] : [[{ type: "finish", reason: { kind: "error", failure: { code: "AUTH" } } }]] });
      const [download, polish] = createTools({ ctx: host.ctx, config: () => ({ timeoutMs: 1000 }), fetch: biliFetch() as typeof fetch });
      const { transcriptPath } = await download.execute({ source: "BV1test" }, exec()) as { transcriptPath: string };
      if (succeeds) await polish.execute({ transcriptPath }, exec());
      else await assert.rejects(polish.execute({ transcriptPath }, exec()), /MODEL_AUTH_REQUIRED/);
      t.mock.timers.tick(1001);
      for (const call of host.prepares) assert.equal(call.signal?.aborted, false);
    });
  }
});

test("需要登录时仅提示插件设置页扫码登录，错误信息不含 Cookie", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    host.records.set(COOKIE_KEY, { kind: "grant", payload: { SESSDATA: "secret-session" } });
    const fetch = async (url: string) => {
      if (url.includes("/view?")) return json(view);
      return json({ code: -101, message: "账号未登录 secret-session" });
    };
    const [download] = createTools({ ctx: host.ctx, config: () => ({}), fetch: fetch as typeof globalThis.fetch });
    await assert.rejects(download.execute({ source: "BV1test" }, exec()), (error: Error) => {
      assert.match(error.message, /AUTH_REQUIRED/);
      assert.match(error.message, /dsh 插件设置页.*扫码登录/);
      assert.doesNotMatch(error.message, /secret-session|bilibili-login|bilibili-logout/);
      return true;
    });
  });
});

test("播放器无可用轨道时区分无字幕和未登录", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd });
    for (const needLogin of [false, true]) {
      const [download] = createTools({ ctx: host.ctx, config: () => ({}), fetch: async (url) => {
        if (url.includes("/view?")) return json(view);
        assert.match(url, /\/wbi\/v2/);
        return json({ code: 0, data: { need_login_subtitle: needLogin, subtitle: { subtitles: [] } } });
      } });
      await assert.rejects(download.execute({ source: "BV1test" }, exec()),
        needLogin ? /^SubtitleError: AUTH_REQUIRED: .*扫码登录/ : /^SubtitleError: NO_SUBTITLE:/);
    }
    assert.equal(host.writes.length, 0);
  });
});

test("取消信号传给润色并报 CANCELLED", async () => {
  await withDir(async (cwd) => {
    const host = fakeHost({ cwd, streams: [text(structure)] });
    const [download, polish] = createTools({ ctx: host.ctx, config: () => ({}), fetch: biliFetch() as typeof fetch });
    const downloaded = (await download.execute({ source: "BV1test" }, exec())) as { transcriptPath: string };
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(polish.execute({ transcriptPath: downloaded.transcriptPath }, exec(controller.signal)), /CANCELLED/);
    assert.equal(host.calls.length, 0);
  });
});
