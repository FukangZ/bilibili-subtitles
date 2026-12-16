import { createBilibiliClient, parseVideoSource, type FetchLike } from "./bilibili.js";
import { SubtitleError } from "./errors.js";
import { isRecord } from "./guards.js";

export const VIDEO_SEARCH_PAGE_SIZE = 20;
export const VIDEO_SEARCH_ORDERS = ["totalrank", "click", "pubdate", "dm", "stow"] as const;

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
  return {
    keyword,
    page,
    pageSize: VIDEO_SEARCH_PAGE_SIZE,
    order,
    videoCount: videos.length,
    ...(totalResults === undefined ? {} : { totalResults }),
    ...(totalPages === undefined ? {} : { totalPages }),
    ...(hasMore === undefined ? {} : { hasMore, ...(hasMore ? { nextPage: page + 1 } : {}) }),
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
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
    copy: "©", reg: "®", trade: "™", cent: "¢", pound: "£", yen: "¥", euro: "€",
    deg: "°", plusmn: "±", sect: "§", para: "¶", middot: "·", bull: "•",
    ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
    times: "×", divide: "÷",
  };
  return value.replace(/&(#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);/gi, (entity, name: string) => {
    if (name[0] === "#") {
      const hexadecimal = name[1]?.toLowerCase() === "x";
      const codePoint = Number.parseInt(name.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (!Number.isInteger(codePoint)) return entity;
      if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return "\ufffd";
      return String.fromCodePoint(codePoint);
    }
    return named[name.toLowerCase()] ?? entity;
  });
}

function parseDuration(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d+(?::\d{1,2}){1,2}$/.test(value)) return undefined;
  const parts = value.split(":").map(Number);
  if (parts.some((part) => !Number.isSafeInteger(part))) return undefined;
  const seconds = parts.at(-1)!;
  const minutes = parts.at(-2)!;
  if (seconds > 59 || (parts.length === 3 && minutes > 59)) return undefined;
  if (parts.length === 2) {
    const total = minutes * 60 + seconds;
    return Number.isSafeInteger(total) ? total : undefined;
  }
  const hours = parts[0]!;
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
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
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
  return new SubtitleError("NETWORK_ERROR", `B 站视频搜索失败（接口错误码 ${code}），请稍后重试`);
}

function optionalCount(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}
