import assert from "node:assert/strict";
import { test } from "node:test";
import { searchVideos, SubtitleError, type FetchLike } from "@fukangz/core-bilibili-subtitles";

const SEARCH_COOKIE = { SESSDATA: "search-test-session" };
const SEARCH_WBI_IMG = {
  img_url: "https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png",
  sub_url: "https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png",
};

function withSearchSession(searchFetch: FetchLike, isLogin = true): FetchLike {
  return async (url, init) => {
    if (new URL(url).pathname === "/x/web-interface/nav") {
      return Response.json({
        code: 0,
        data: { isLogin, mid: 123, wbi_img: SEARCH_WBI_IMG },
      });
    }
    return searchFetch(url, init);
  };
}

function searchWithSession(input: Omit<Parameters<typeof searchVideos>[0], "cookie" | "fetch"> & { fetch: FetchLike }) {
  return searchVideos({ ...input, cookie: SEARCH_COOKIE, fetch: withSearchSession(input.fetch) });
}

test("视频搜索使用有效登录 Cookie 获取 WBI key 并按规范签名请求第 1 页", async (t) => {
  t.mock.method(Date, "now", () => 1_704_110_400_000);
  const requests: Array<{ url: URL; headers: Headers }> = [];
  const result = await searchVideos({
    keyword: "Rust (入门)!",
    order: "totalrank",
    cookie: { SESSDATA: "search-test-session" },
    fetch: async (url, init) => {
      const requestUrl = new URL(url);
      const headers = new Headers(init?.headers);
      requests.push({ url: requestUrl, headers });
      if (requestUrl.pathname === "/x/web-interface/nav") {
        return Response.json({
          code: 0,
          data: {
            isLogin: true,
            mid: 123,
            wbi_img: SEARCH_WBI_IMG,
          },
        });
      }
      return Response.json({
        code: 0,
        data: { page: 1, pagesize: 20, numResults: 0, numPages: 0, result: [] },
      });
    },
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.url.origin, "https://api.bilibili.com");
  assert.equal(requests[0]?.url.pathname, "/x/web-interface/nav");
  assert.equal(requests[1]?.url.origin, "https://api.bilibili.com");
  assert.equal(requests[1]?.url.pathname, "/x/web-interface/wbi/search/type");
  assert.equal(requests[1]?.url.search,
    "?keyword=Rust%20%E5%85%A5%E9%97%A8&order=totalrank&page=1&search_type=video&wts=1704110400&w_rid=9faf06dad190bd65cebd17cd3b732c6d");
  assert.ok(requests.every(({ headers }) => headers.get("cookie") === "SESSDATA=search-test-session"));
  assert.equal(result.page, 1);
  assert.equal(result.pageSize, 20);
  assert.equal(result.order, "totalrank");
  assert.equal(result.videoCount, 0);
  assert.deepEqual(result.videos, []);
});

test("支持 B 站视频搜索的五种排序方式", async () => {
  for (const order of ["totalrank", "click", "pubdate", "dm", "stow"] as const) {
    const result = await searchWithSession({
      keyword: "排序",
      order,
      fetch: async (url) => {
        assert.equal(new URL(url).searchParams.get("order"), order);
        return Response.json({ code: 0, data: { numPages: 1, result: [] } });
      },
    });
    assert.equal(result.order, order);
  }
});

test("搜索结果只保留可用 BV 号的普通视频并归一化可用元数据", async () => {
  const result = await searchWithSession({
    keyword: "Rust",
    fetch: async () => Response.json({
      code: 0,
      data: {
        numResults: 4,
        numPages: 1,
        result: [
          { type: "ketang", bvid: "BV1course", title: "课程" },
          { type: "video", bvid: "", title: "缺少 BV 号" },
          { type: "video", bvid: "not-a-bvid", title: "无效 BV 号" },
          {
            type: "video",
            bvid: "BV1search",
            aid: 10001,
            title: "用 <em class=\"keyword\">Rust</em> &amp; &lt;Go&gt; &#39;工具&#39; &eacute; &Eacute; &alpha; &Alpha; &unknown; &constructor; &toString;",
            description: "从语法到实现。",
            author: "创作者",
            mid: 123,
            duration: "1:02:03",
            pubdate: 1_704_110_400,
            play: 0,
            review: "5",
            like: 9,
            favorites: 2,
            typeid: "122",
            typename: "野生技术协会",
            tag: "Rust,编程",
            pic: "//i0.hdslb.com/bfs/archive/example.jpg",
          },
        ],
      },
    }),
  });

  assert.equal(result.videoCount, 1);
  assert.equal(result.totalResults, 4);
  assert.deepEqual(result.videos, [{
    bvid: "BV1search",
    aid: 10001,
    title: "用 Rust & <Go> '工具' é É α Α &unknown; &constructor; &toString;",
    description: "从语法到实现。",
    creator: "创作者",
    creatorId: 123,
    durationSeconds: 3723,
    publishedAt: 1_704_110_400,
    playCount: 0,
    commentCount: 5,
    likeCount: 9,
    favoriteCount: 2,
    coverUrl: "https://i0.hdslb.com/bfs/archive/example.jpg",
    categoryId: "122",
    category: "野生技术协会",
    tags: ["Rust", "编程"],
  }]);
});

test("无法解析的视频时长与缺失统计保持未知", async () => {
  const result = await searchWithSession({
    keyword: "缺失字段",
    fetch: async () => Response.json({
      code: 0,
      data: {
        result: [{ type: "video", bvid: "BV1duration", duration: "not-a-duration", play: "--", danmaku: null }],
      },
    }),
  });
  assert.equal(result.videoCount, 1);
  assert.deepEqual(result.videos, [{ bvid: "BV1duration" }]);
});

test("过滤掉当前页非视频后仍保留服务端分页状态", async () => {
  const result = await searchWithSession({
    keyword: "主题",
    page: 3,
    fetch: async (url) => {
      assert.equal(new URL(url).searchParams.get("page"), "3");
      return Response.json({
        code: 0,
        data: { numResults: 101, numPages: 6, result: [{ type: "ketang", title: "课程" }] },
      });
    },
  });

  assert.equal(result.videoCount, 0);
  assert.equal(result.totalResults, 101);
  assert.equal(result.totalPages, 6);
  assert.equal(result.hasMore, true);
  assert.equal(result.nextPage, 4);
});

test("服务端没有有效总页数时后续页状态保持未知", async () => {
  const result = await searchWithSession({
    keyword: "空结果",
    fetch: async () => Response.json({
      code: 0,
      data: { numResults: 0, numPages: "unknown", result: [] },
    }),
  });

  assert.equal(result.totalPages, undefined);
  assert.equal(result.hasMore, undefined);
  assert.equal(result.nextPage, undefined);
});

test("空关键词和无效页码在请求前以输入错误拒绝", async () => {
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    return Response.json({ code: 0, data: { result: [] } });
  };
  for (const input of [
    { keyword: "   " },
    { keyword: "猫", page: 0 },
    { keyword: "猫", page: 1.5 },
  ]) {
    await assert.rejects(() => searchVideos({ ...input, cookie: SEARCH_COOKIE, fetch }), { code: "INVALID_INPUT" });
  }
  assert.equal(calls, 0);
});

test("搜索缺少凭据或登录态无效时不请求签名搜索端点", async () => {
  let calls = 0;
  const fetch: FetchLike = async () => {
    calls += 1;
    return Response.json({ code: 0, data: { result: [] } });
  };
  await assert.rejects(() => searchVideos({ keyword: "Rust", cookie: undefined, fetch }), { code: "AUTH_REQUIRED" });
  assert.equal(calls, 0);

  await assert.rejects(() => searchVideos({
    keyword: "Rust",
    cookie: SEARCH_COOKIE,
    fetch: withSearchSession(fetch, false),
  }), { code: "AUTH_REQUIRED" });
  assert.equal(calls, 0);
});

test("B 站搜索失败或响应结构异常不会伪装为空结果", async () => {
  const cases: Array<{
    name: string;
    response: () => Response;
    code: string;
    messagePattern?: RegExp;
  }> = [
    { name: "HTTP 限流", response: () => new Response("RISK_CONTROL_BODY", { status: 429 }), code: "RATE_LIMITED", messagePattern: /稍后重试/ },
    {
      name: "HTTP 安全拦截",
      response: () => new Response("<!doctype html><html>RISK_CONTROL_BODY</html>", {
        status: 412,
        headers: { "content-type": "text/html" },
      }),
      code: "SIGNATURE_REQUIRED",
    },
    { name: "业务风控", response: () => Response.json({ code: -352, message: "PRIVATE_UPSTREAM_MESSAGE" }), code: "SIGNATURE_REQUIRED" },
    { name: "未知业务错误", response: () => Response.json({ code: 987654, message: "PRIVATE_UNKNOWN_ERROR" }), code: "NETWORK_ERROR" },
    { name: "错误的结果列表", response: () => Response.json({ code: 0, data: { result: null } }), code: "INVALID_RESPONSE" },
    {
      name: "未知 HTML 响应",
      response: () => new Response("<html>PRIVATE_RISK_PAGE</html>"),
      code: "INVALID_RESPONSE",
      messagePattern: /非 JSON 的 HTML 响应/,
    },
  ];
  for (const scenario of cases) {
    await assert.rejects(() => searchWithSession({
      keyword: "安全",
      fetch: async () => scenario.response(),
      sleep: async () => undefined,
    }), (error: unknown) => {
      assert.ok(error instanceof SubtitleError, scenario.name);
      assert.equal(error.code, scenario.code, scenario.name);
      assert.doesNotMatch(error.message, /PRIVATE_UPSTREAM_MESSAGE|PRIVATE_UNKNOWN_ERROR|987654|PRIVATE_RISK_PAGE|RISK_CONTROL_BODY/);
      if (scenario.messagePattern) assert.match(error.message, scenario.messagePattern);
      return true;
    });
  }
});

test("登录态搜索重定向仅允许留在 B 站 API 主机", async () => {
  let calls = 0;
  await assert.rejects(() => searchWithSession({
    keyword: "redirect",
    fetch: async (_url, init) => {
      calls += 1;
      assert.equal(new URL(_url).pathname, "/x/web-interface/wbi/search/type");
      assert.equal(new Headers(init?.headers).get("cookie"), "SESSDATA=search-test-session");
      return new Response(null, { status: 302, headers: { location: "https://attacker.example/search" } });
    },
  }), { code: "INVALID_RESPONSE" });
  assert.equal(calls, 1);
});
