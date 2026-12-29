/**
 * Collects .sublime-syntax files from two sources and generates:
 *   syntaxes/01_Packages/<path>  -- from sublimehq/Packages (foundational)
 *   syntaxes/02_Extra/<path>     -- from sharkdp/bat (additional)
 *   syntaxes/manifest.json       -- token (lowercase) -> relative path mapping
 *
 * Processing order: 02_Extra first (higher priority), then 01_Packages fills gaps.
 *
 * Usage:
 *   node scripts/collect-syntaxes.ts
 *   GITHUB_TOKEN=ghp_xxx node scripts/collect-syntaxes.ts
 */

import { mkdir, rm, writeFile } from "node:fs/promises";

const OUT_DIR = "syntaxes";

const headers: Record<string, string> = { "User-Agent": "daifuku-build" };
const token = process.env.GITHUB_TOKEN;
if (token) {
  headers["Authorization"] = `Bearer ${token}`;
}

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

// ---------- GitHub helpers ----------

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.json() as Promise<T>;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.text();
}

// ---------- YAML header parser ----------

/** Extract name and file_extensions from a .sublime-syntax header. */
function parseSyntaxHeader(
  content: string,
): { name: string; extensions: string[] } {
  const nameMatch = content.match(/^name:\s*(.+)$/m);
  const name = nameMatch?.[1].trim() ?? "";

  // Inline: file_extensions: [ts, tsx, mts]
  const inlineMatch = content.match(/^file_extensions:\s*\[([^\]]*)\]/m);
  if (inlineMatch) {
    const extensions = inlineMatch[1]
      .split(",")
      .map((e) => e.trim().replace(/^['"]|['"]$/g, ""))
      .filter(Boolean);
    return { name, extensions };
  }

  // Block:
  // file_extensions:
  //   - ts
  //   - tsx
  const blockMatch = content.match(
    /^file_extensions:\s*\n((?:[ \t]+-[ \t]+\S+\n?)*)/m,
  );
  if (blockMatch) {
    const extensions = [...blockMatch[1].matchAll(/^[ \t]+-[ \t]+(\S+)/gm)].map(
      (m) => m[1].replace(/^['"]|['"]$/g, ""),
    );
    return { name, extensions };
  }

  return { name, extensions: [] };
}

// ---------- Patches ----------

/**
 * Fixes applied to upstream syntaxes, keyed by output path. `from` must occur exactly
 * once, so that a change of the upstream ref cannot silently drop a fix.
 */
const PATCHES: Record<string, { from: string; to: string }> = {
  // `line_ending_ahead` skips a block comment, while `line_continuation_lookahead` reads
  // the "/" of the same comment as a division operator. For `a /* b */` at the end of a
  // line, the two contexts `set` each other without consuming anything, and syntect only
  // detects such loops for push/pop. Exclude comments from the continuation operators.
  "01_Packages/JavaScript/JavaScript.sublime-syntax": {
    from: "(?! \\+\\+ | -- )",
    to: "(?! \\+\\+ | -- | /[/*] )",
  },
};

function applyPatch(relPath: string, content: string): string {
  const patch = PATCHES[relPath];
  if (!patch) return content;
  const parts = content.split(patch.from);
  if (parts.length !== 2) {
    throw new Error(
      `Patch target found ${parts.length - 1} times (expected 1): ${relPath}`,
    );
  }
  return parts.join(patch.to);
}

// ---------- Collection helper ----------

interface TreeEntry {
  path: string;
  type: string;
  url: string;
}

async function collectSyntaxes(
  owner: string,
  repo: string,
  ref: string,
  prefix: string,
  outSubDir: string,
  manifest: Record<string, string>,
): Promise<number> {
  const treeUrl =
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`;
  const { tree }: { tree: TreeEntry[] } = await fetchJson(treeUrl);

  const syntaxFiles = tree.filter(
    (e) =>
      e.type === "blob" &&
      (prefix === "" || e.path.startsWith(prefix)) &&
      e.path.endsWith(".sublime-syntax"),
  );

  console.log(`  Found ${syntaxFiles.length} .sublime-syntax files.`);

  await mkdir(`${OUT_DIR}/${outSubDir}`, { recursive: true });

  let count = 0;
  for (const entry of syntaxFiles) {
    const stripped = prefix ? entry.path.slice(prefix.length) : entry.path;
    // Replace whitespace and "#" so paths are URL-safe ("#" would start a fragment)
    const sanitized = stripped.replace(/\s+/g, "_").replace(/#/g, "sharp");
    // outSubDir is prepended only when non-empty (sublimehq/Packages needs it;
    // bat entries already include the subdir in their path after prefix-stripping)
    const relPath = outSubDir ? `${outSubDir}/${sanitized}` : sanitized;
    const outPath = `${OUT_DIR}/${relPath}`;

    const encodedPath = entry.path.split("/").map(encodeURIComponent).join("/");
    const rawUrl =
      `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encodedPath}`;
    let content: string;
    try {
      content = await fetchText(rawUrl);
    } catch (e) {
      console.warn(`  SKIP (fetch error): ${relPath} — ${e}`);
      continue;
    }

    // Skip syntaxes that use inheritance (extends:) — syntect does not support it.
    if (/^extends:/m.test(content)) {
      console.log(`  SKIP (extends): ${relPath}`);
      continue;
    }

    const { name, extensions } = parseSyntaxHeader(content);

    // Ensure parent directory exists
    const lastSlash = outPath.lastIndexOf("/");
    if (lastSlash > 0) {
      await mkdir(outPath.slice(0, lastSlash), { recursive: true });
    }
    await writeFile(outPath, applyPatch(relPath, content));

    const tokens = new Set<string>();
    if (name) tokens.add(name.toLowerCase());
    for (const ext of extensions) tokens.add(ext.toLowerCase());

    for (const tok of tokens) {
      if (!(tok in manifest)) {
        manifest[tok] = relPath;
      }
    }

    count++;
    if (count % 20 === 0) console.log(`  ${count}/${syntaxFiles.length}`);
  }

  return count;
}

// ---------- Main ----------

const manifest: Record<string, string> = {};

// 1. sublimehq/Packages — pinned to the same commit bat uses, where HTML.sublime-syntax
//    and other files do not yet use `extends:` (syntect does not support inheritance).
//    To update: check the commit bat pins at assets/syntaxes/01_Packages and update here.
const SUBLIMEHQ_REF = "759d6eed9b4beed87e602a23303a121c3a6c2fb3";
console.log(`Fetching 01_Packages from sublimehq/Packages @ ${SUBLIMEHQ_REF}…`);
const pkgCount = await collectSyntaxes(
  "sublimehq",
  "Packages",
  SUBLIMEHQ_REF,
  "",
  "01_Packages",
  manifest,
);
console.log(`  ${pkgCount} files saved to ${OUT_DIR}/01_Packages/`);

// 2. bat's 02_Extra (fills gaps — TypeScript, Dart, Nim, etc. not in sublimehq/Packages)
// bat paths after stripping "assets/syntaxes/" already include "02_Extra/", so outSubDir = ""
// Pinned so that the output does not depend on when this script runs.
const BAT_REF = "8e3bc87e67a7b4f84b3e23a3a1e7de32dd0ab274";
console.log(`\nFetching 02_Extra from sharkdp/bat @ ${BAT_REF}…`);
const batCount = await collectSyntaxes(
  "sharkdp",
  "bat",
  BAT_REF,
  "assets/syntaxes/",
  "",
  manifest,
);
console.log(`  ${batCount} files saved to ${OUT_DIR}/02_Extra/`);

// Write manifest (sorted keys)
await writeFile(
  `${OUT_DIR}/manifest.json`,
  JSON.stringify(manifest, Object.keys(manifest).sort(), 2) + "\n",
);

console.log(`\nDone. ${batCount + pkgCount} files total.`);
console.log(
  `Manifest: ${
    Object.keys(manifest).length
  } tokens -> ${OUT_DIR}/manifest.json`,
);
