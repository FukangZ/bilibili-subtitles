import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as ts from "typescript/ast";
import { API } from "typescript/sync";
import { loadConfig } from "../src/config.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const allowedPeers = [
  "@earendil-works/pi-ai",
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-tui",
  "typebox",
];
const allowedPackages = new Set(["@fukangz/core-bilibili-subtitles", ...allowedPeers]);

test("Pi 包只依赖 core 与声明的宿主 peer，源码仅使用相对 .ts 导入", async (t) => {
  const api = new API();
  t.after(() => api[Symbol.dispose]());
  const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), ["@fukangz/core-bilibili-subtitles"]);
  assert.deepEqual(Object.keys(manifest.peerDependencies).sort(), [...allowedPeers].sort());
  for (const file of ["src/", "README.md", "bilibili-subtitles.example.json"]) {
    assert.ok(manifest.files.includes(file), `files 缺少 ${file}`);
  }
  assert.deepEqual(manifest.pi?.extensions, ["./src/index.ts"]);

  const sourceRoot = path.join(root, "src");
  for (const entry of await readdir(sourceRoot, { withFileTypes: true })) {
    assert.equal(entry.isFile(), true, `新源码目录需要加入边界扫描: ${entry.name}`);
    const file = path.join(sourceRoot, entry.name);
    const text = await readFile(file, "utf8");
    const { sourceFile: source } = api.createSourceFile(file, text);
    const check = (specifier: string) => {
      assert.ok(
        specifier.startsWith("node:") || allowedPackages.has(specifier) || /^\.\/[\w-]+\.ts$/.test(specifier),
        `${entry.name}: 非允许依赖 ${specifier}`,
      );
    };
    const visit = (node: ts.Node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        assert.ok(ts.isStringLiteral(node.moduleSpecifier));
        check(node.moduleSpecifier.text);
      }
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === "require")) {
        assert.fail(`${entry.name}: 不允许动态导入`);
      }
      node.forEachChild(visit);
    };
    visit(source);
    assert.doesNotMatch(text, /@fukangz\/(cli|dsh)-bilibili-subtitles/);
  }
});

test("示例配置不含 Cookie 字段且可被 loadConfig 正常解析", async () => {
  const raw = await readFile(path.join(root, "bilibili-subtitles.example.json"), "utf8");
  const parsed = JSON.parse(raw) as unknown;
  assert.equal(typeof parsed, "object");
  assert.ok(parsed !== null && !Array.isArray(parsed));
  assert.doesNotMatch(raw, /"(cookie|SESSDATA|bili_jct|DedeUserID)"\s*:/);

  const agentDir = await mkdtemp(path.join(tmpdir(), "bili-pi-example-"));
  try {
    await writeFile(path.join(agentDir, "bilibili-subtitles.json"), raw, "utf8");
    const config = await loadConfig({ agentDir });
    assert.ok(config);
  } finally {
    await rm(agentDir, { recursive: true, force: true });
  }
});
