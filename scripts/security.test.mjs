import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function extractRuleRegex(toml, id) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const block = new RegExp(`\\[\\[rules\\]\\][\\s\\S]*?id\\s*=\\s*"${escapedId}"[\\s\\S]*?regex\\s*=\\s*'''([\\s\\S]*?)'''`).exec(toml);
  assert.ok(block?.[1], `缺少 gitleaks 规则: ${id}`);
  const raw = block[1];
  const caseInsensitive = raw.startsWith("(?i)");
  return new RegExp(caseInsensitive ? raw.slice(4) : raw, caseInsensitive ? "i" : "");
}

test(".gitleaks.toml 保留默认规则并准确匹配真实形态的 B 站凭据", async () => {
  const toml = await readFile(new URL("../.gitleaks.toml", import.meta.url), "utf8");
  assert.match(toml, /\[extend\]\s+useDefault\s*=\s*true/);
  const sessdata = extractRuleRegex(toml, "bilibili-sessdata");
  const biliJct = extractRuleRegex(toml, "bilibili-jct");

  // 用拼接构造正向样本，避免规则扫描误报测试文件自身。
  const syntheticSessdataEncoded = ["SESS", "DATA=", "abcdef12", "%2C", "1700000000", "%2C", "12345*11"].join("");
  const syntheticSessdataRaw = ["SESS", "DATA=", "abcdef12", ",", "1700000000", ",", "12345*11"].join("");
  const syntheticSessdataJson = ['"', "SESS", "DATA", '": "', "abcdef12", "%2C", "1700000000", "%2C", "12345*11", '"'].join("");
  const syntheticJct = ["bili_", "jct=", "a".repeat(32)].join("");
  const syntheticJctJson = ['"', "bili_", "jct", '": "', "0123456789abcdef".repeat(2), '"'].join("");

  assert.match(syntheticSessdataEncoded, sessdata);
  assert.match(syntheticSessdataRaw, sessdata);
  assert.match(syntheticSessdataJson, sessdata);
  assert.match(syntheticJct, biliJct);
  assert.match(syntheticJctJson, biliJct);

  for (const sample of [
    ["SESS", "DATA=session-secret"].join(""),
    ["SESS", "DATA=session%2Cencoded"].join(""),
    ["bili_", "jct=csrf-secret"].join(""),
  ]) {
    assert.doesNotMatch(sample, sessdata);
    assert.doesNotMatch(sample, biliJct);
  }
});

test("仓库未追踪本地输出、工单、环境文件或凭据文件", () => {
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  const forbidden = tracked.filter((file) =>
    file.startsWith(".subtitles/")
    || file.startsWith(".scratch/")
    || /(^|\/)\.env(\..+)?$/.test(file)
    || /(^|\/)[^/]*credentials[^/]*\.json$/i.test(file),
  );
  assert.deepEqual(forbidden, [], `检测到禁入仓库的已追踪文件: ${forbidden.join(", ")}`);
});
