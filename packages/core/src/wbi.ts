import { createHash } from "node:crypto";
import { SubtitleError } from "./errors.js";
import { isRecord } from "./guards.js";

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
] as const;

export interface WbiKeys {
  imgKey: string;
  subKey: string;
}

export function parseWbiKeys(data: unknown): WbiKeys {
  if (!isRecord(data) || !isRecord(data.wbi_img)) {
    throw new SubtitleError("INVALID_RESPONSE", "B 站账户状态未返回 WBI 搜索签名材料");
  }
  return {
    imgKey: keyFromUrl(data.wbi_img.img_url),
    subKey: keyFromUrl(data.wbi_img.sub_url),
  };
}

export function signWbiQuery(
  params: Readonly<Record<string, string>>,
  keys: WbiKeys,
  timestampSeconds = Math.floor(Date.now() / 1_000),
): string {
  if (!Number.isSafeInteger(timestampSeconds) || timestampSeconds < 0) {
    throw new SubtitleError("INVALID_INPUT", "WBI 签名时间无效");
  }
  const rawKey = keys.imgKey + keys.subKey;
  const mixinKey = MIXIN_KEY_ENC_TAB.slice(0, 32).map((index) => rawKey[index] ?? "").join("");
  const values = Object.entries(params).filter(([key]) => key !== "wts" && key !== "w_rid");
  values.push(["wts", String(timestampSeconds)]);
  values.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const query = values.map(([key, value]) => `${encodeWbiComponent(key)}=${encodeWbiComponent(value)}`).join("&");
  const wRid = createHash("md5").update(query + mixinKey).digest("hex");
  return `${query}&w_rid=${wRid}`;
}

function keyFromUrl(value: unknown): string {
  if (typeof value !== "string") {
    throw new SubtitleError("INVALID_RESPONSE", "B 站账户状态中的 WBI 签名材料无效");
  }
  let filename: string | undefined;
  try {
    filename = new URL(value).pathname.split("/").pop();
  } catch {
    throw new SubtitleError("INVALID_RESPONSE", "B 站账户状态中的 WBI 签名材料无效");
  }
  const key = filename?.replace(/\.[^.]*$/, "");
  if (!key || !/^[0-9a-f]{32}$/i.test(key)) {
    throw new SubtitleError("INVALID_RESPONSE", "B 站账户状态中的 WBI 签名材料无效");
  }
  return key;
}

function encodeWbiComponent(value: string): string {
  return encodeURIComponent(value.replace(/[!'()*]/g, "")).replace(/%[0-9a-f]{2}/gi, (byte) => byte.toUpperCase());
}
