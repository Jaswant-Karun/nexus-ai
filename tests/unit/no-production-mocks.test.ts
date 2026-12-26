import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function walkFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "generated") continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test.describe("NEXUS AI Production Mock-Data Regression Guard", () => {
  test("production web pages do not import MOCK_FILES or contain simulated fallback responses", () => {
    const webAppDir = path.resolve(__dirname, "../../apps/web/app");
    const pages = walkFiles(webAppDir, ["page.tsx"]);
    assert.ok(pages.length > 0, "Expected Next.js pages in apps/web/app");

    const forbiddenPatterns = [
      /\bMOCK_FILES\b/,
      /\bMOCK_FOLDERS\b/,
      /\[SIMULATED\b/,
      /\bconst\s+mock(Memories|Activities|Events|Keys|Folders|Integrations)\b/,
    ];

    const violations: string[] = [];
    for (const file of pages) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        if (pattern.test(content)) {
          violations.push(`${path.relative(webAppDir, file)} matched ${pattern}`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });
});
