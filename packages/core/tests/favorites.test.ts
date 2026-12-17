import assert from "node:assert/strict";
import { test } from "node:test";
import { listFavoriteFolders, listFavoriteFolderResources, SubtitleError } from "@fukangz/core-bilibili-subtitles";

test("自建收藏夹目录使用当前登录 UID 并包含空夹、私密夹与未知私密状态", async () => {
  const requestedUrls: string[] = [];
  const requestedCookies: Array<string | null> = [];
  const result = await listFavoriteFolders({
    cookie: { SESSDATA: "session-value" },
    fetch: async (url, init) => {
      requestedUrls.push(url);
      requestedCookies.push(new Headers(init?.headers).get("cookie"));
      if (new URL(url).pathname === "/x/web-interface/nav") {
        return Response.json({ code: 0, data: { isLogin: true, mid: 12345 } });
      }
      return Response.json({
        code: 0,
        data: {
          count: 3,
          list: [
            { id: 10001, fid: 100, mid: 12345, attr: 0, title: "空夹", media_count: 0 },
            { id: 10002, fid: 101, mid: 12345, attr: 1, title: "私密夹", media_count: 12 },
            { id: 10003, fid: 102, mid: 12345, attr: -1, title: "状态未知", media_count: 2 },
          ],
        },
      });
    },
  });

  assert.equal(requestedUrls.length, 2);
  assert.equal(new URL(requestedUrls[0]!).pathname, "/x/web-interface/nav");
  const foldersUrl = new URL(requestedUrls[1]!);
  assert.equal(foldersUrl.pathname, "/x/v3/fav/folder/created/list-all");
  assert.equal(foldersUrl.searchParams.get("up_mid"), "12345");
  assert.deepEqual(requestedCookies, ["SESSDATA=session-value", "SESSDATA=session-value"]);
  assert.deepEqual(result.folders, [
    { id: 10001, title: "空夹", mediaCount: 0, isPrivate: false },
    { id: 10002, title: "私密夹", mediaCount: 12, isPrivate: true },
    { id: 10003, title: "状态未知", mediaCount: 2 },
  ]);
});

test("空目录成功返回空集合，账户状态异常则区分认证与响应错误", async () => {
  const empty = await listFavoriteFolders({
    cookie: { SESSDATA: "session-value" },
    fetch: async (url) => new URL(url).pathname === "/x/web-interface/nav"
      ? Response.json({ code: 0, data: { isLogin: true, mid: 12345 } })
      : Response.json({ code: 0, data: { list: null } }),
  });
  assert.deepEqual(empty, { folders: [] });

  for (const scenario of [
    { data: { isLogin: false, mid: 12345 }, expectedCode: "AUTH_REQUIRED" },
    { data: { isLogin: true }, expectedCode: "INVALID_RESPONSE" },
  ]) {
    await assert.rejects(() => listFavoriteFolders({
      cookie: { SESSDATA: "session-value" },
      fetch: async () => Response.json({ code: 0, data: scenario.data }),
    }), (error: unknown) => {
      assert.ok(error instanceof SubtitleError);
      assert.equal(error.code, scenario.expectedCode);
      return true;
    });
  }
});

test("读取指定完整 ID 的单页资源，保留缺少 BV 号的记录并标记不能尝试字幕下载", async () => {
  let requestedUrl = "";
  let requestedCookie: string | null = null;
  const result = await listFavoriteFolderResources({
    folderId: 10001,
    page: 3,
    cookie: { SESSDATA: "session-value" },
    fetch: async (url, init) => {
      requestedUrl = url;
      requestedCookie = new Headers(init?.headers).get("cookie");
      return Response.json({
        code: 0,
        data: {
          info: { id: 10001, title: "收藏夹" },
          has_more: true,
          medias: [
            {
              id: 20001,
              type: 2,
              bvid: "BV1valid",
              title: "有 BV 号",
              intro: "简介",
              link: "https://www.bilibili.com/video/BV1valid",
              cover: "https://i0.hdslb.com/cover.jpg",
              page: 2,
              duration: 754,
              upper: { mid: 67890, name: "作者" },
              cnt_info: { play: 0, collect: 12, danmaku: 3 },
              pubtime: 1_704_110_400,
              fav_time: 1_704_200_400,
              attr: 0,
            },
            { id: 20002, title: "缺少 BV 号", bvid: "not-a-bvid" },
          ],
        },
      });
    },
  });

  const url = new URL(requestedUrl);
  assert.equal(url.pathname, "/x/v3/fav/resource/list");
  assert.equal(url.searchParams.get("media_id"), "10001");
  assert.equal(url.searchParams.get("pn"), "3");
  assert.equal(url.searchParams.get("ps"), "20");
  assert.equal(url.searchParams.get("platform"), "web");
  assert.equal(requestedCookie, "SESSDATA=session-value");
  assert.equal(result.hasMore, true);
  assert.equal(result.page, 3);
  assert.equal(result.pageSize, 20);
  assert.equal(result.emptyPageHasMore, false);
  assert.deepEqual(result.resources, [
    {
      id: 20001,
      type: 2,
      bvid: "BV1valid",
      title: "有 BV 号",
      intro: "简介",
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
      title: "缺少 BV 号",
      eligibleForSubtitleDownload: false,
      subtitleDownloadUnavailableReason: "缺少可用 BV 号，无法尝试字幕下载",
    },
  ]);
});

test("空资源页保留服务端 has_more 并指出不一致，不自动请求下一页", async () => {
  let calls = 0;
  const result = await listFavoriteFolderResources({
    folderId: 10001,
    cookie: { SESSDATA: "session-value" },
    fetch: async () => {
      calls += 1;
      return Response.json({ code: 0, data: { info: {}, medias: null, has_more: true } });
    },
  });

  assert.equal(calls, 1);
  assert.deepEqual(result, {
    folderId: 10001,
    page: 1,
    pageSize: 20,
    hasMore: true,
    emptyPageHasMore: true,
    resources: [],
  });

  const emptyFinalPage = await listFavoriteFolderResources({
    folderId: 10001,
    cookie: { SESSDATA: "session-value" },
    fetch: async () => Response.json({ code: 0, data: { medias: [], has_more: false } }),
  });
  assert.equal(emptyFinalPage.hasMore, false);
  assert.equal(emptyFinalPage.emptyPageHasMore, false);
  assert.deepEqual(emptyFinalPage.resources, []);
});

test("未登录与收藏夹 API 异常安全失败，不伪装为空目录或空页", async () => {
  const cases: Array<{
    name: string;
    response: () => Response;
    code: string;
    messagePattern?: RegExp;
    details?: Record<string, unknown>;
  }> = [
    { name: "登录失效", response: () => Response.json({ code: -101, message: "PRIVATE" }), code: "AUTH_REQUIRED" },
    { name: "HTTP 限流", response: () => new Response("PRIVATE_RATE_BODY", { status: 429 }), code: "RATE_LIMITED" },
    {
      name: "HTTP 风控 HTML",
      response: () => new Response("<!doctype html><html>PRIVATE_RISK_BODY</html>", {
        status: 412,
        headers: { "content-type": "text/html" },
      }),
      code: "SIGNATURE_REQUIRED",
    },
    { name: "业务风控", response: () => Response.json({ code: -352, message: "PRIVATE" }), code: "SIGNATURE_REQUIRED" },
    {
      name: "未知 HTML 响应",
      response: () => new Response("<!doctype html><html><title>PRIVATE_RISK_BODY</title></html>", { headers: { "content-type": "text/html" } }),
      code: "INVALID_RESPONSE",
      messagePattern: /HTML 页面.*可能是风险控制或网关拦截/,
      details: { responseKind: "html" },
    },
    { name: "坏 JSON", response: () => new Response("PRIVATE_NOT_JSON"), code: "INVALID_RESPONSE" },
    { name: "畸形载荷", response: () => Response.json({ code: 0, data: { medias: [], has_more: "yes" } }), code: "INVALID_RESPONSE" },
  ];
  for (const scenario of cases) {
    await assert.rejects(() => listFavoriteFolderResources({
      folderId: 10001,
      cookie: { SESSDATA: "session-value" },
      fetch: async () => scenario.response(),
      sleep: async () => undefined,
    }), (error: unknown) => {
      assert.ok(error instanceof SubtitleError, scenario.name);
      assert.equal(error.code, scenario.code, scenario.name);
      assert.doesNotMatch(error.message, /PRIVATE/);
      if (scenario.messagePattern) assert.match(error.message, scenario.messagePattern);
      if (scenario.details) assert.deepEqual(error.details, scenario.details);
      return true;
    });
  }
});

test("无效收藏夹 ID 或页码在网络请求前拒绝", async () => {
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    return Response.json({ code: 0, data: { medias: [], has_more: false } });
  };
  for (const input of [
    { folderId: 0 },
    { folderId: 10001, page: 0 },
    { folderId: 10001, page: 1.5 },
  ]) {
    await assert.rejects(() => listFavoriteFolderResources({
      ...input,
      cookie: { SESSDATA: "session-value" },
      fetch,
    }), { code: "INVALID_INPUT" });
  }
  assert.equal(calls, 0);
});
