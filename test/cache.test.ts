import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";

/** The function each useCachedPromise call of a file caches, as written there. */
function cachedFunctions(path: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText() === "useCachedPromise") {
      found.push(node.arguments[0].getText());
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
}

test("a cached read gets the API key as an argument, so another project's data never shows", () => {
  // The hook keeps its cache by the arguments: a key read inside the function would not count.
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));
  const cached = files.flatMap((file) => cachedFunctions(join("src", file)).map((text) => ({ file, text })));
  assert.ok(cached.length >= 9, `only ${cached.length} cached reads found`);
  for (const { file, text } of cached) assert.doesNotMatch(text, /\bcredentials\(/, file);
});
