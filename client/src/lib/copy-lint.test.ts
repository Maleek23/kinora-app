/**
 * Claims lint: user-facing text must not make claims the app can't back,
 * name competitors or trademarks, or use retired plan names. Scans the
 * client, shared code, the web manifest and index.html. Internal look and
 * stock ids (kodak..., fuji...) are not scanned for brand names: renaming
 * them is a founder decision with a data migration.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SCAN = ["client/src", "shared", "client/public/manifest.json", "client/index.html"];

const BANNED: [RegExp, string][] = [
  [/\bReal film (looks|emulation|colou?r)\b/i, "say 'modelled on real stocks'"],
  [/Technicolor/i, "trademark"],
  [/Filmbox/i, "competitor name"],
  [/UGC Ad Cut|Podcast Cleanup|\bWhisper\b/, "off-topic editor recipe"],
  [/Creator\+/, "old plan name; it is Plus"],
  [/Production Ready|Professional Toolkit|8\/10\/12-bit precision|Extract authentic colou?r grading/i, "template phrase"],
  [/every log camera/i, "list the cameras instead"],
];

function files(): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) { for (const e of fs.readdirSync(p)) walk(path.join(p, e)); return; }
    if (/\.(tsx?|json|html)$/.test(p) && !/\.test\.ts$/.test(p)) out.push(p);
  };
  for (const s of SCAN) walk(path.join(ROOT, s));
  return out;
}

test("no banned claims or names in user-facing text", () => {
  const hits: string[] = [];
  for (const f of files()) {
    const lines = fs.readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const [re, why] of BANNED) if (re.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1} (${why})`);
    });
  }
  assert.deepEqual(hits, []);
});

test("every \"Up to N looks side by side\" matches the Compare page limit", () => {
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  const compare = fs.readFileSync(path.join(ROOT, "client/src/lib/lab/compare.ts"), "utf8");
  const max = Number(/export const MAX_LOOKS = (\d+)/.exec(compare)?.[1]);
  assert.ok(max, "MAX_LOOKS not found");
  const pages = path.join(ROOT, "client/src/pages");
  const files = (fs.readdirSync(pages, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx"));
  const wrong: string[] = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(pages, f), "utf8");
    for (const m of text.matchAll(/Up to (\w+) looks side by side/g)) if (words[m[1].toLowerCase()] !== max) wrong.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(wrong, []);
});

test("Convert only promises what it writes (.cube)", () => {
  const convert = fs.readFileSync(path.join(ROOT, "client/src/pages/tools/Convert.tsx"), "utf8");
  const learn = fs.readFileSync(path.join(ROOT, "client/src/pages/info/LearnMore.tsx"), "utf8");
  assert.match(convert, /const outputFormat = "cube"/);
  assert.doesNotMatch(learn, /converts? (between|to) [^.]*\.(3dl|look|dctl)/i);
});

test("pages restore the default title, not a saved one", () => {
  const hits = files().filter(f => /document\.title = prev\b/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(hits.map(f => path.relative(ROOT, f)), []);
});
