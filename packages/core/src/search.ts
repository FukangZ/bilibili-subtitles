import { createBilibiliClient, parseVideoSource, type FetchLike } from "./bilibili.js";
import { SubtitleError } from "./errors.js";
import { isRecord } from "./guards.js";

export const VIDEO_SEARCH_PAGE_SIZE = 20;
export const VIDEO_SEARCH_ORDERS = ["totalrank", "click", "pubdate", "dm", "stow"] as const;

// Bilibili search titles may contain semicolon-terminated HTML character references.
const HTML4_NAMED_ENTITY_CODE_POINTS: Record<string, number> = {
  AElig: 0xC6, Aacute: 0xC1, Acirc: 0xC2, Agrave: 0xC0,
  Alpha: 0x391, Aring: 0xC5, Atilde: 0xC3, Auml: 0xC4,
  Beta: 0x392, Ccedil: 0xC7, Chi: 0x3A7, Dagger: 0x2021,
  Delta: 0x394, ETH: 0xD0, Eacute: 0xC9, Ecirc: 0xCA,
  Egrave: 0xC8, Epsilon: 0x395, Eta: 0x397, Euml: 0xCB,
  Gamma: 0x393, Iacute: 0xCD, Icirc: 0xCE, Igrave: 0xCC,
  Iota: 0x399, Iuml: 0xCF, Kappa: 0x39A, Lambda: 0x39B,
  Mu: 0x39C, Ntilde: 0xD1, Nu: 0x39D, OElig: 0x152,
  Oacute: 0xD3, Ocirc: 0xD4, Ograve: 0xD2, Omega: 0x3A9,
  Omicron: 0x39F, Oslash: 0xD8, Otilde: 0xD5, Ouml: 0xD6,
  Phi: 0x3A6, Pi: 0x3A0, Prime: 0x2033, Psi: 0x3A8,
  Rho: 0x3A1, Scaron: 0x160, Sigma: 0x3A3, THORN: 0xDE,
  Tau: 0x3A4, Theta: 0x398, Uacute: 0xDA, Ucirc: 0xDB,
  Ugrave: 0xD9, Upsilon: 0x3A5, Uuml: 0xDC, Xi: 0x39E,
  Yacute: 0xDD, Yuml: 0x178, Zeta: 0x396, aacute: 0xE1,
  acirc: 0xE2, acute: 0xB4, aelig: 0xE6, agrave: 0xE0,
  alefsym: 0x2135, alpha: 0x3B1, amp: 0x26, and: 0x2227,
  ang: 0x2220, aring: 0xE5, asymp: 0x2248, atilde: 0xE3,
  auml: 0xE4, bdquo: 0x201E, beta: 0x3B2, brvbar: 0xA6,
  bull: 0x2022, cap: 0x2229, ccedil: 0xE7, cedil: 0xB8,
  cent: 0xA2, chi: 0x3C7, circ: 0x2C6, clubs: 0x2663,
  cong: 0x2245, copy: 0xA9, crarr: 0x21B5, cup: 0x222A,
  curren: 0xA4, dArr: 0x21D3, dagger: 0x2020, darr: 0x2193,
  deg: 0xB0, delta: 0x3B4, diams: 0x2666, divide: 0xF7,
  eacute: 0xE9, ecirc: 0xEA, egrave: 0xE8, empty: 0x2205,
  emsp: 0x2003, ensp: 0x2002, epsilon: 0x3B5, equiv: 0x2261,
  eta: 0x3B7, eth: 0xF0, euml: 0xEB, euro: 0x20AC,
  exist: 0x2203, fnof: 0x192, forall: 0x2200, frac12: 0xBD,
  frac14: 0xBC, frac34: 0xBE, frasl: 0x2044, gamma: 0x3B3,
  ge: 0x2265, gt: 0x3E, hArr: 0x21D4, harr: 0x2194,
  hearts: 0x2665, hellip: 0x2026, iacute: 0xED, icirc: 0xEE,
  iexcl: 0xA1, igrave: 0xEC, image: 0x2111, infin: 0x221E,
  int: 0x222B, iota: 0x3B9, iquest: 0xBF, isin: 0x2208,
  iuml: 0xEF, kappa: 0x3BA, lArr: 0x21D0, lambda: 0x3BB,
  lang: 0x2329, laquo: 0xAB, larr: 0x2190, lceil: 0x2308,
  ldquo: 0x201C, le: 0x2264, lfloor: 0x230A, lowast: 0x2217,
  loz: 0x25CA, lrm: 0x200E, lsaquo: 0x2039, lsquo: 0x2018,
  lt: 0x3C, macr: 0xAF, mdash: 0x2014, micro: 0xB5,
  middot: 0xB7, minus: 0x2212, mu: 0x3BC, nabla: 0x2207,
  nbsp: 0xA0, ndash: 0x2013, ne: 0x2260, ni: 0x220B,
  not: 0xAC, notin: 0x2209, nsub: 0x2284, ntilde: 0xF1,
  nu: 0x3BD, oacute: 0xF3, ocirc: 0xF4, oelig: 0x153,
  ograve: 0xF2, oline: 0x203E, omega: 0x3C9, omicron: 0x3BF,
  oplus: 0x2295, or: 0x2228, ordf: 0xAA, ordm: 0xBA,
  oslash: 0xF8, otilde: 0xF5, otimes: 0x2297, ouml: 0xF6,
  para: 0xB6, part: 0x2202, permil: 0x2030, perp: 0x22A5,
  phi: 0x3C6, pi: 0x3C0, piv: 0x3D6, plusmn: 0xB1,
  pound: 0xA3, prime: 0x2032, prod: 0x220F, prop: 0x221D,
  psi: 0x3C8, quot: 0x22, rArr: 0x21D2, radic: 0x221A,
  rang: 0x232A, raquo: 0xBB, rarr: 0x2192, rceil: 0x2309,
  rdquo: 0x201D, real: 0x211C, reg: 0xAE, rfloor: 0x230B,
  rho: 0x3C1, rlm: 0x200F, rsaquo: 0x203A, rsquo: 0x2019,
  sbquo: 0x201A, scaron: 0x161, sdot: 0x22C5, sect: 0xA7,
  shy: 0xAD, sigma: 0x3C3, sigmaf: 0x3C2, sim: 0x223C,
  spades: 0x2660, sub: 0x2282, sube: 0x2286, sum: 0x2211,
  sup: 0x2283, sup1: 0xB9, sup2: 0xB2, sup3: 0xB3,
  supe: 0x2287, szlig: 0xDF, tau: 0x3C4, there4: 0x2234,
  theta: 0x3B8, thetasym: 0x3D1, thinsp: 0x2009, thorn: 0xFE,
  tilde: 0x2DC, times: 0xD7, trade: 0x2122, uArr: 0x21D1,
  uacute: 0xFA, uarr: 0x2191, ucirc: 0xFB, ugrave: 0xF9,
  uml: 0xA8, upsih: 0x3D2, upsilon: 0x3C5, uuml: 0xFC,
  weierp: 0x2118, xi: 0x3BE, yacute: 0xFD, yen: 0xA5,
  yuml: 0xFF, zeta: 0x3B6, zwj: 0x200D, zwnj: 0x200C,
  apos: 0x27,
};

export type VideoSearchOrder = (typeof VIDEO_SEARCH_ORDERS)[number];

export interface VideoSearchItem {
  bvid: string;
  aid?: number;
  title?: string;
  description?: string;
  creator?: string;
  creatorId?: number;
  durationSeconds?: number;
  publishedAt?: number;
  playCount?: number;
  danmakuCount?: number;
  commentCount?: number;
  likeCount?: number;
  favoriteCount?: number;
  coverUrl?: string;
  categoryId?: string;
  category?: string;
  tags?: string[];
}

export interface SearchVideosResult {
  keyword: string;
  page: number;
  pageSize: typeof VIDEO_SEARCH_PAGE_SIZE;
  order: VideoSearchOrder;
  videoCount: number;
  totalResults?: number;
  totalPages?: number;
  hasMore?: boolean;
  nextPage?: number;
  videos: VideoSearchItem[];
}

export async function searchVideos(input: {
  keyword: string;
  page?: number;
  order?: VideoSearchOrder;
  fetch: FetchLike;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<SearchVideosResult> {
  const keyword = input.keyword.trim();
  if (!keyword) throw new SubtitleError("INVALID_INPUT", "搜索关键词不能为空");
  const page = input.page ?? 1;
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new SubtitleError("INVALID_INPUT", "page 必须是从 1 开始的整数");
  }
  const order = input.order ?? "click";
  if (!(VIDEO_SEARCH_ORDERS as readonly string[]).includes(order)) {
    throw new SubtitleError("INVALID_INPUT", "不支持的视频搜索排序方式");
  }

  const client = createBilibiliClient({ fetch: input.fetch, signal: input.signal, sleep: input.sleep });
  const payload = await client.getSearchPage(keyword, page, order);
  if (!isRecord(payload) || typeof payload.code !== "number") {
    throw new SubtitleError("INVALID_RESPONSE", "搜索接口响应格式无效，请稍后重试");
  }
  if (payload.code !== 0) throw searchApiError(payload.code);
  if (!isRecord(payload.data) || !Array.isArray(payload.data.result)) {
    throw new SubtitleError("INVALID_RESPONSE", "搜索接口结果列表格式无效，请稍后重试");
  }

  const videos = payload.data.result.map(parseVideoResult).filter((video): video is VideoSearchItem => video !== undefined);
  const totalResults = optionalCount(payload.data.numResults);
  const totalPages = optionalCount(payload.data.numPages);
  const hasMore = totalPages === undefined ? undefined : page < totalPages;
  const pagination: Pick<SearchVideosResult, "totalPages" | "hasMore" | "nextPage"> = {};
  if (totalPages !== undefined && hasMore !== undefined) {
    pagination.totalPages = totalPages;
    pagination.hasMore = hasMore;
    if (hasMore) pagination.nextPage = page + 1;
  }
  return {
    keyword,
    page,
    pageSize: VIDEO_SEARCH_PAGE_SIZE,
    order,
    videoCount: videos.length,
    ...(totalResults === undefined ? {} : { totalResults }),
    ...pagination,
    videos,
  };
}

function parseVideoResult(value: unknown): VideoSearchItem | undefined {
  if (!isRecord(value)) throw new SubtitleError("INVALID_RESPONSE", "搜索结果条目格式无效，请稍后重试");
  if (typeof value.type !== "string") throw new SubtitleError("INVALID_RESPONSE", "搜索结果类型缺失，请稍后重试");
  if (value.type !== "video" || typeof value.bvid !== "string") return undefined;
  const normalizedBvid = value.bvid.trim();
  let parsedBvid: string;
  try {
    parsedBvid = parseVideoSource(normalizedBvid).bvid;
  } catch {
    return undefined;
  }
  if (parsedBvid !== normalizedBvid) return undefined;

  const title = cleanTitle(value.title);
  const description = optionalString(value.description);
  const creator = optionalString(value.author);
  const creatorId = optionalPositiveInteger(value.mid);
  const durationSeconds = parseDuration(value.duration);
  const publishedAt = optionalPositiveInteger(value.pubdate);
  const playCount = optionalCount(value.play);
  const danmakuCount = optionalCount(value.danmaku);
  const commentCount = optionalCount(value.review);
  const likeCount = optionalCount(value.like);
  const favoriteCount = optionalCount(value.favorites);
  const coverUrl = normalizeCover(value.pic);
  const categoryId = optionalId(value.typeid);
  const category = optionalString(value.typename);
  const tags = parseTags(value.tag);
  const aid = optionalPositiveInteger(value.aid);
  return {
    bvid: parsedBvid,
    ...(aid === undefined ? {} : { aid }),
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(creator === undefined ? {} : { creator }),
    ...(creatorId === undefined ? {} : { creatorId }),
    ...(durationSeconds === undefined ? {} : { durationSeconds }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(playCount === undefined ? {} : { playCount }),
    ...(danmakuCount === undefined ? {} : { danmakuCount }),
    ...(commentCount === undefined ? {} : { commentCount }),
    ...(likeCount === undefined ? {} : { likeCount }),
    ...(favoriteCount === undefined ? {} : { favoriteCount }),
    ...(coverUrl === undefined ? {} : { coverUrl }),
    ...(categoryId === undefined ? {} : { categoryId }),
    ...(category === undefined ? {} : { category }),
    ...(tags === undefined ? {} : { tags }),
  };
}

function cleanTitle(value: unknown): string | undefined {
  const title = optionalString(value);
  if (title === undefined) return undefined;
  return decodeHtmlEntities(title.replace(/<\/?em\b[^>]*>/gi, ""));
}

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);/gi, (entity, name: string) => {
    if (name[0] === "#") {
      const hexadecimal = name[1]?.toLowerCase() === "x";
      const codePoint = Number.parseInt(name.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (!Number.isInteger(codePoint)) return entity;
      if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return "\ufffd";
      return String.fromCodePoint(codePoint);
    }
    const codePoint = Object.hasOwn(HTML4_NAMED_ENTITY_CODE_POINTS, name)
      ? HTML4_NAMED_ENTITY_CODE_POINTS[name]
      : undefined;
    return typeof codePoint === "number" ? String.fromCodePoint(codePoint) : entity;
  });
}

function parseDuration(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d+(?::\d{1,2}){1,2}$/.test(value)) return undefined;
  const parts = value.split(":").map(Number);
  if (parts.some((part) => !Number.isSafeInteger(part))) return undefined;
  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    if (minutes === undefined || seconds === undefined || seconds > 59) return undefined;
    const total = minutes * 60 + seconds;
    return Number.isSafeInteger(total) ? total : undefined;
  }
  if (parts.length !== 3) return undefined;
  const [hours, minutes, seconds] = parts;
  if (hours === undefined || minutes === undefined || seconds === undefined || minutes > 59 || seconds > 59) return undefined;
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isSafeInteger(total) ? total : undefined;
}

function normalizeCover(value: unknown): string | undefined {
  const cover = optionalString(value);
  if (cover === undefined) return undefined;
  return cover.startsWith("//") ? `https:${cover}` : cover;
}

function parseTags(value: unknown): string[] | undefined {
  const tags = optionalString(value)?.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
  return tags?.length ? tags : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalId(value: unknown): string | undefined {
  if (typeof value === "string") return optionalString(value);
  const number = optionalPositiveInteger(value);
  return number === undefined ? undefined : String(number);
}

function optionalPositiveInteger(value: unknown): number | undefined {
  const number = parseNumericValue(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

function searchApiError(code: number): SubtitleError {
  if (code === -412 || code === -509) {
    return new SubtitleError("RATE_LIMITED", "B 站搜索触发限流，请稍后重试");
  }
  if (code === -352) {
    return new SubtitleError("SIGNATURE_REQUIRED", "B 站搜索接口要求风险校验或签名，当前版本不能完成此请求");
  }
  if (code === -101 || code === -403) {
    return new SubtitleError("NETWORK_ERROR", "B 站拒绝了匿名搜索请求；该搜索不会发送登录凭据，请稍后重试");
  }
  if (code === -400) {
    return new SubtitleError("INVALID_INPUT", "B 站拒绝了搜索请求参数");
  }
  return new SubtitleError("NETWORK_ERROR", "B 站视频搜索失败，请稍后重试");
}

function optionalCount(value: unknown): number | undefined {
  const number = parseNumericValue(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function parseNumericValue(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return NaN;
}
