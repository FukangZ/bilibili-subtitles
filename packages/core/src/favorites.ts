import { buildCookieHeader, type CookieConfig } from "./config.js";
import { createBilibiliClient, parseVideoSource, type FetchLike } from "./bilibili.js";
import { SubtitleError } from "./errors.js";
import { isRecord } from "./guards.js";

export const FAVORITE_PAGE_SIZE = 20;

export interface FavoriteFolder {
  id: number;
  title: string;
  mediaCount: number;
  isPrivate?: boolean;
}

export interface FavoriteFolderListResult {
  folders: FavoriteFolder[];
}

export interface FavoriteResource {
  id: number;
  type?: number;
  bvid?: string;
  title?: string;
  intro?: string;
  link?: string;
  coverUrl?: string;
  page?: number;
  durationSeconds?: number;
  creator?: string;
  creatorId?: number;
  playCount?: number;
  favoriteCount?: number;
  danmakuCount?: number;
  publishedAt?: number;
  favoritedAt?: number;
  eligibleForSubtitleDownload: boolean;
  subtitleDownloadUnavailableReason?: string;
}

export interface FavoriteFolderResourcesResult {
  folderId: number;
  page: number;
  pageSize: typeof FAVORITE_PAGE_SIZE;
  hasMore: boolean;
  emptyPageHasMore: boolean;
  resources: FavoriteResource[];
}

export async function listFavoriteFolders(input: {
  cookie: CookieConfig | undefined;
  fetch: FetchLike;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<FavoriteFolderListResult> {
  const cookieHeader = buildCookieHeader(input.cookie);
  if (!cookieHeader) throw new SubtitleError("AUTH_REQUIRED", "需要登录哔哩哔哩后才能读取自建收藏夹");

  const client = createBilibiliClient({
    fetch: input.fetch,
    cookieHeader,
    signal: input.signal,
    sleep: input.sleep,
  });
  const account = await client.getCurrentAccount();
  if (!isRecord(account)) {
    throw new SubtitleError("INVALID_RESPONSE", "哔哩哔哩账户状态响应格式无效");
  }
  if (account.isLogin !== true) {
    throw new SubtitleError("AUTH_REQUIRED", "哔哩哔哩登录状态无效，请重新登录后重试");
  }
  if (!isPositiveSafeInteger(account.mid)) {
    throw new SubtitleError("INVALID_RESPONSE", "哔哩哔哩账户状态缺少有效账号 ID");
  }

  const payload = await client.getCreatedFavoriteFolders(account.mid);
  if (!isRecord(payload)) {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹目录响应格式无效");
  }
  const list = payload.list;
  if (list !== null && !Array.isArray(list)) {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹目录列表格式无效");
  }
  const entries = list ?? [];
  return { folders: entries.map(parseFavoriteFolder) };
}

export async function listFavoriteFolderResources(input: {
  folderId: number;
  page?: number;
  cookie: CookieConfig | undefined;
  fetch: FetchLike;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<FavoriteFolderResourcesResult> {
  const folderId = input.folderId;
  const page = input.page ?? 1;
  if (!isPositiveSafeInteger(folderId)) {
    throw new SubtitleError("INVALID_INPUT", "收藏夹完整 ID 必须是正整数");
  }
  if (!isPositiveSafeInteger(page)) {
    throw new SubtitleError("INVALID_INPUT", "page 必须是从 1 开始的正整数");
  }
  const cookieHeader = buildCookieHeader(input.cookie);
  if (!cookieHeader) throw new SubtitleError("AUTH_REQUIRED", "需要登录哔哩哔哩后才能读取收藏夹视频");

  const client = createBilibiliClient({
    fetch: input.fetch,
    cookieHeader,
    signal: input.signal,
    sleep: input.sleep,
  });
  const payload = await client.getFavoriteFolderResources(folderId, page);
  if (!isRecord(payload)) {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹视频响应格式无效");
  }
  const { medias, has_more: hasMore } = payload;
  if ((medias !== null && !Array.isArray(medias)) || typeof hasMore !== "boolean") {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹视频列表或分页状态格式无效");
  }
  const records = medias ?? [];
  return {
    folderId,
    page,
    pageSize: FAVORITE_PAGE_SIZE,
    hasMore,
    emptyPageHasMore: records.length === 0 && hasMore,
    resources: records.map(parseFavoriteResource),
  };
}

function parseFavoriteFolder(value: unknown): FavoriteFolder {
  if (!isRecord(value) || !isPositiveSafeInteger(value.id) || typeof value.title !== "string" || !value.title.trim()) {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹目录条目缺少有效 ID 或标题");
  }
  if (!isNonNegativeSafeInteger(value.media_count)) {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹目录条目缺少有效资源数量");
  }
  const isPrivate = isNonNegativeSafeInteger(value.attr)
    ? (value.attr & 1) === 1
    : undefined;
  return {
    id: value.id,
    title: value.title.trim(),
    mediaCount: value.media_count,
    ...(isPrivate === undefined ? {} : { isPrivate }),
  };
}

function parseFavoriteResource(value: unknown): FavoriteResource {
  if (!isRecord(value) || !isPositiveSafeInteger(value.id)) {
    throw new SubtitleError("INVALID_RESPONSE", "收藏夹视频条目缺少有效资源 ID");
  }
  const rawBvid = optionalString(value.bvid);
  let bvid: string | undefined;
  if (rawBvid) {
    try {
      bvid = parseVideoSource(rawBvid).bvid;
    } catch {
      bvid = undefined;
    }
  }
  const upper = isRecord(value.upper) ? value.upper : undefined;
  const counts = isRecord(value.cnt_info) ? value.cnt_info : undefined;
  const type = optionalPositiveInteger(value.type);
  const title = optionalString(value.title);
  const intro = optionalString(value.intro);
  const link = optionalString(value.link);
  const coverUrl = normalizeCover(value.cover);
  const page = optionalPositiveInteger(value.page);
  const durationSeconds = optionalNonNegativeInteger(value.duration);
  const creator = upper ? optionalString(upper.name) : undefined;
  const creatorId = upper ? optionalPositiveInteger(upper.mid) : undefined;
  const playCount = counts ? optionalNonNegativeInteger(counts.play) : undefined;
  const favoriteCount = counts ? optionalNonNegativeInteger(counts.collect) : undefined;
  const danmakuCount = counts ? optionalNonNegativeInteger(counts.danmaku) : undefined;
  const publishedAt = optionalPositiveInteger(value.pubtime);
  const favoritedAt = optionalPositiveInteger(value.fav_time);
  return {
    id: value.id,
    ...(type === undefined ? {} : { type }),
    ...(bvid === undefined ? {} : { bvid }),
    ...(title === undefined ? {} : { title }),
    ...(intro === undefined ? {} : { intro }),
    ...(link === undefined ? {} : { link }),
    ...(coverUrl === undefined ? {} : { coverUrl }),
    ...(page === undefined ? {} : { page }),
    ...(durationSeconds === undefined ? {} : { durationSeconds }),
    ...(creator === undefined ? {} : { creator }),
    ...(creatorId === undefined ? {} : { creatorId }),
    ...(playCount === undefined ? {} : { playCount }),
    ...(favoriteCount === undefined ? {} : { favoriteCount }),
    ...(danmakuCount === undefined ? {} : { danmakuCount }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(favoritedAt === undefined ? {} : { favoritedAt }),
    eligibleForSubtitleDownload: bvid !== undefined,
    ...(bvid === undefined ? { subtitleDownloadUnavailableReason: "缺少可用 BV 号，无法尝试字幕下载" } : {}),
  };
}

function normalizeCover(value: unknown): string | undefined {
  const cover = optionalString(value);
  if (cover === undefined) return undefined;
  return cover.startsWith("//") ? `https:${cover}` : cover;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalPositiveInteger(value: unknown): number | undefined {
  const number = numericValue(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

function optionalNonNegativeInteger(value: unknown): number | undefined {
  const number = numericValue(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function numericValue(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return NaN;
}
