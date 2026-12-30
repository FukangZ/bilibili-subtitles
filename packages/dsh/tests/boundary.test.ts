import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as ts from "typescript/ast";
import { API } from "typescript/sync";

const root = fileURLToPath(new URL("../", import.meta.url));
const allowed = new Set(["@fukangz/core-bilibili-subtitles", "@deepseek-ai/schemastery"]);

test("dsh 包只依赖 core 和 schemastery，运行时不导入 dsh 宿主或 Pi", async (t) => {
  const api = new API();
  t.after(() => api[Symbol.dispose]());
  const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), ["@fukangz/core-bilibili-subtitles"]);
  assert.deepEqual(manifest.peerDependencies, { "@deepseek-ai/schemastery": "~3.19.0 || ~3.20.1 || ~3.21.0" });
  assert.equal(manifest.exports["./client"], "./client.js");
  assert.equal(manifest.engines.dsh, "^0.2.2-rc.1 || ^0.3.0-rc.4 || ^0.4.0-rc.2");
  for (const file of ["dist/", "client.js", "cordis.patch.yml", "locale/", "icon.svg", "README.md"]) {
    assert.ok(manifest.files.includes(file), `files 缺少 ${file}`);
  }
  const patch = await readFile(path.join(root, manifest.dsh.bundle.patch), "utf8");
  assert.match(patch, /id: bilibili-subtitles/);
  assert.match(patch, new RegExp(`name: ['"]?${manifest.name}`));

  for (const entry of await readdir(path.join(root, "src"), { withFileTypes: true })) {
    assert.ok(entry.isFile(), `新增目录需要加入扫描: ${entry.name}`);
    const text = await readFile(path.join(root, "src", entry.name), "utf8");
    const { sourceFile: source } = api.createSourceFile(path.join(root, "src", entry.name), text);
    const check = (specifier: string, typeOnly: boolean) => {
      // 类型导入会留在 .d.ts 中，同样不能引用未声明的宿主包
      assert.doesNotMatch(specifier, /^@earendil-works\/|^@deepseek-ai\/dsh-/, `${entry.name}: 引用宿主包 ${specifier}`);
      if (typeOnly) return;
      assert.ok(specifier.startsWith("node:") || allowed.has(specifier) || /^\.\/[\w-]+\.js$/.test(specifier), `${entry.name}: 非允许依赖 ${specifier}`);
    };
    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        check(node.moduleSpecifier.text, node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword);
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        check(node.moduleSpecifier.text, node.isTypeOnly);
      }
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === "require")) {
        assert.fail(`${entry.name}: 不允许动态导入`);
      }
      node.forEachChild(visit);
    };
    visit(source);
  }
});

test("client.js 是无构建的 ModuleLoader 脚本，不含 import 或 Cookie 字段", async () => {
  const client = await readFile(path.join(root, "client.js"), "utf8");
  assert.match(client, /__ModuleLoader__/);
  assert.doesNotMatch(client, /^\s*import\s/m);
  assert.doesNotMatch(client, /SESSDATA|bili_jct/);
});

function collectLocaleLeaves(value: unknown, prefix = ""): Map<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), `${prefix || "<root>"} 必须是普通对象`);
  const result = new Map<string, unknown>();
  for (const [key, entry] of Object.entries(value)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
      for (const [nestedKey, nestedValue] of collectLocaleLeaves(entry, fullKey)) {
        result.set(nestedKey, nestedValue);
      }
    } else {
      result.set(fullKey, entry);
    }
  }
  return result;
}

test("locale/en.json 与 locale/zh.json 的键结构一致且叶子均为非空字符串", async () => {
  const en = collectLocaleLeaves(JSON.parse(await readFile(path.join(root, "locale/en.json"), "utf8")));
  const zh = collectLocaleLeaves(JSON.parse(await readFile(path.join(root, "locale/zh.json"), "utf8")));
  assert.deepEqual([...en.keys()].sort(), [...zh.keys()].sort());
  for (const [label, map] of [["en", en], ["zh", zh]] as const) {
    for (const [key, value] of map) {
      assert.equal(typeof value, "string", `locale/${label}.json ${key} 必须是字符串`);
      assert.ok((value as string).trim().length > 0, `locale/${label}.json ${key} 不能为空`);
    }
  }
});

test("插件市场素材 screenshots.json、icon.svg 和 icon-180.png 均存在且非空", async () => {
  const screenshots = JSON.parse(await readFile(path.join(root, "screenshots.json"), "utf8")) as unknown;
  assert.ok(Array.isArray(screenshots) && screenshots.length > 0);
  for (const entry of screenshots) {
    assert.equal(typeof entry, "string");
    assert.ok(!path.isAbsolute(entry) && !entry.split("/").includes(".."), `screenshots.json 路径必须是安全相对路径: ${entry}`);
    const content = await readFile(path.join(root, entry));
    assert.ok(content.length > 0, `截图文件为空: ${entry}`);
  }
  for (const icon of ["icon.svg", "icon-180.png"]) {
    const content = await readFile(path.join(root, icon));
    assert.ok(content.length > 0, `图标文件为空: ${icon}`);
  }
});
