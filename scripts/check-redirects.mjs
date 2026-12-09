/* global process, console, URL */
/**
 * Checks the blog move redirect map against the posts collection.
 *
 * Published post URLs follow src/utils/getPostPaths.ts: directory segments
 * (underscore directories dropped), plus the Astro glob id. That id is the
 * frontmatter slug when present, otherwise the slugified path.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_ORIGIN } from "../src/site.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SOURCE_ORIGIN = "https://www.kheai.com";
const SOURCE_HOST = "www.kheai.com";
const STATIC_PATHS = [
  "/",
  "/about/",
  "/archives/",
  "/og.png",
  "/posts/",
  "/robots.txt",
  "/rss.xml",
  "/search/",
  "/tags/",
];

const MAP_FILE = "docs/blog-move/redirect-map.json";
const YAML_FILE = "docs/blog-move/cloudflare-redirects.yaml";
const CSV_FILE = "docs/blog-move/cloudflare-bulk-redirects.csv";
const VERCEL_FILE = "docs/blog-move/vercel.json";

function fail(message) {
  throw new Error(message);
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function segmentSlug(segment) {
  return segment
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function readFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return { slug: undefined, draft: false };
  const body = match[1];
  const slugLine = body.match(/^slug:\s*(.*)$/m);
  const draftLine = body.match(/^draft:\s*(.*)$/m);
  const slug = slugLine ? unquote(slugLine[1]) : "";
  return {
    slug: slug === "" ? undefined : slug,
    draft: draftLine ? unquote(draftLine[1]) === "true" : false,
  };
}

function postPublicPath(relPosix, slug) {
  const noExt = relPosix.replace(/\.(md|mdx)$/i, "");
  const parts = noExt.split("/");
  const dirs = parts
    .slice(0, -1)
    .filter(segment => segment !== "" && !segment.startsWith("_"))
    .map(segmentSlug);
  const id = slug ?? parts.map(segmentSlug).join("/");
  const last = id.split("/").filter(Boolean).at(-1);
  if (!last) fail(`No slug for ${relPosix}`);
  return `/posts/${[...dirs, last].join("/")}/`;
}

async function walkPosts(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkPosts(full)));
    } else if (
      /\.(md|mdx)$/.test(entry.name) &&
      !entry.name.startsWith("_")
    ) {
      files.push(full);
    }
  }
  return files;
}

async function publishedPostPaths() {
  const base = path.join(root, "src/content/posts");
  const files = await walkPosts(base);
  const paths = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    const { slug, draft } = readFrontmatter(text);
    if (draft) continue;
    const rel = path.relative(base, file).split(path.sep).join("/");
    paths.push(postPublicPath(rel, slug));
  }
  return paths;
}

function sortedUnique(paths) {
  return [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function sameSet(expected, actual) {
  const missing = expected.filter(item => !actual.includes(item));
  const extra = actual.filter(item => !expected.includes(item));
  if (missing.length === 0 && extra.length === 0) return;
  const lines = [];
  if (missing.length > 0) lines.push(`missing:\n${missing.join("\n")}`);
  if (extra.length > 0) lines.push(`extra:\n${extra.join("\n")}`);
  fail(lines.join("\n"));
}

function assertOrigin(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${label} is not an absolute URL: ${value}`);
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    fail(`${label} must be an origin with no path: ${value}`);
  }
  return url;
}

function loadMap(raw) {
  const map = JSON.parse(raw);
  const source = assertOrigin(map.sourceOrigin, "sourceOrigin");
  const target = assertOrigin(map.targetOrigin, "targetOrigin");
  if (map.sourceOrigin !== SOURCE_ORIGIN) {
    fail(`sourceOrigin must be ${SOURCE_ORIGIN}`);
  }
  if (map.targetOrigin !== SITE_ORIGIN) {
    fail(`targetOrigin must be ${SITE_ORIGIN}`);
  }
  if (source.origin === target.origin) {
    fail("source and target origins are the same");
  }
  if (map.status !== 301) fail("status must be 301");
  if (map.preserveQueryString !== true) {
    fail("preserveQueryString must be true");
  }
  if (!Array.isArray(map.paths) || map.paths.length === 0) {
    fail("paths must be a non-empty array");
  }
  for (const item of map.paths) {
    if (typeof item !== "string" || !item.startsWith("/")) {
      fail(`path must start with /: ${item}`);
    }
    if (item.includes("//") || item.includes("?") || item.includes("#")) {
      fail(`path must be a plain path: ${item}`);
    }
    if (item !== "/" && item.endsWith("//")) fail(`bad path: ${item}`);
  }
  if (new Set(map.paths).size !== map.paths.length) {
    fail("paths contain duplicates");
  }
  return map;
}

function assertNoLoops(map) {
  const sources = new Set();
  const targets = new Set();
  for (const item of map.paths) {
    const source = new URL(item, map.sourceOrigin);
    const target = new URL(item, map.targetOrigin);
    if (source.origin !== SOURCE_ORIGIN) fail(`bad source for ${item}`);
    if (target.origin !== SITE_ORIGIN) fail(`bad target for ${item}`);
    if (source.pathname !== target.pathname) {
      fail(`path changed for ${item}`);
    }
    if (source.href === target.href) fail(`loop at ${item}`);
    sources.add(source.href);
    targets.add(target.href);
  }
  for (const target of targets) {
    if (sources.has(target)) fail(`redirect chain or loop at ${target}`);
  }
}

function assertYaml(yaml, map) {
  const host = new URL(map.sourceOrigin).hostname;
  const expression = `concat("${map.targetOrigin}", http.request.uri.path)`;
  if (!yaml.includes(`value: ${host}`)) {
    fail("yaml dynamic rule must match the source hostname only");
  }
  if (!yaml.includes(`expression: ${expression}`)) {
    fail("yaml dynamic target must be the site origin plus the request path");
  }
  if (!yaml.includes("status: 301")) fail("yaml must use status 301");
  if (!yaml.includes("preserve_query_string: true")) {
    fail("yaml must preserve the query string");
  }
  if (yaml.includes(`value: ${new URL(SITE_ORIGIN).hostname}`)) {
    fail("yaml must not match the target hostname");
  }
  if (yaml.includes(`from: "${new URL(SITE_ORIGIN).hostname}`)) {
    fail("yaml must not redirect from the target host");
  }
  if (yaml.includes(`to: "${SOURCE_ORIGIN}`)) {
    fail("yaml must not redirect back to the source origin");
  }
  const fromLines = new Set(
    yaml
      .split("\n")
      .map(line => line.trim().replace(/^- /, ""))
      .filter(line => line.startsWith("from: ") || line.startsWith("to: "))
  );
  for (const item of map.paths) {
    const from = `from: "${host}${item}"`;
    const to = `to: "${map.targetOrigin}${item}"`;
    if (!fromLines.has(from) || !fromLines.has(to)) {
      fail(`yaml missing explicit redirect for ${item}`);
    }
  }
}

function assertCsv(csv, map) {
  const lines = csv.trimEnd().split("\n");
  const header = lines[0];
  if (
    header !==
    "source_url,target_url,status_code,preserve_query_string,include_subdomains,subpath_matching,preserve_path_suffix"
  ) {
    fail("csv header is not the Cloudflare bulk redirect header");
  }
  const body = new Set(lines.slice(1));
  if (body.size !== map.paths.length) {
    fail(
      `csv row count ${body.size} does not match path count ${map.paths.length}`
    );
  }
  for (const item of map.paths) {
    const row = `${map.sourceOrigin}${item},${map.targetOrigin}${item},301,true,false,false,false`;
    if (!body.has(row)) fail(`csv missing ${item}`);
  }
}

function assertHostLocked(rule, map) {
  const has = rule.has;
  if (
    !Array.isArray(has) ||
    has.length !== 1 ||
    has[0].type !== "host" ||
    has[0].value !== SOURCE_HOST
  ) {
    fail(`vercel rule missing source host lock: ${rule.source}`);
  }
  if (rule.permanent !== true) {
    fail(`vercel rule must be permanent: ${rule.source}`);
  }
  let destination;
  try {
    destination = new URL(rule.destination);
  } catch {
    fail(`vercel destination is not a URL: ${rule.destination}`);
  }
  if (destination.origin !== map.targetOrigin) {
    fail(`vercel destination left the target origin: ${rule.destination}`);
  }
}

function assertVercel(raw, map) {
  const file = JSON.parse(raw);
  if (!Array.isArray(file.redirects)) fail("vercel.json needs redirects");
  if (file.redirects.length !== map.paths.length + 1) {
    fail("vercel.json must list every path, then one catch-all");
  }
  const catchAll = file.redirects.at(-1);
  if (catchAll.source !== "/:path*") fail("vercel catch-all must be last");
  assertHostLocked(catchAll, map);
  if (catchAll.destination !== `${map.targetOrigin}/:path*`) {
    fail("vercel catch-all must keep the path on the target origin");
  }
  const bySource = new Map();
  for (const rule of file.redirects.slice(0, -1)) {
    assertHostLocked(rule, map);
    if (bySource.has(rule.source)) {
      fail(`duplicate vercel source ${rule.source}`);
    }
    bySource.set(rule.source, rule);
    if (rule.destination !== `${map.targetOrigin}${rule.source}`) {
      fail(`vercel destination path changed for ${rule.source}`);
    }
  }
  for (const item of map.paths) {
    if (!bySource.has(item)) fail(`vercel missing ${item}`);
  }
}

async function walkSource(dir, files) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "content" && dir.endsWith(`${path.sep}src`)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkSource(full, files);
    } else if (/\.(astro|ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
}

async function assertNoHardcodedHost() {
  const files = [
    path.join(root, "astro.config.ts"),
    path.join(root, "astro-paper.config.ts"),
  ];
  await walkSource(path.join(root, "src"), files);
  const allowed = path.join(root, "src/site.mjs");
  const hits = [];
  for (const file of files) {
    if (file === allowed) continue;
    const text = await readFile(file, "utf8");
    if (text.includes("kheai.com")) {
      const rel = path.relative(root, file);
      hits.push(rel.split(path.sep).join("/"));
    }
  }
  if (hits.length > 0) {
    fail(
      `hard-coded kheai.com host outside src/site.mjs:\n${hits.join("\n")}`
    );
  }
  const siteFile = await readFile(allowed, "utf8");
  if (!siteFile.includes(`export const SITE_ORIGIN = "${SITE_ORIGIN}";`)) {
    fail("src/site.mjs must export SITE_ORIGIN");
  }
  if (siteFile.includes(SOURCE_HOST)) {
    fail("src/site.mjs must not contain the old host");
  }
}

async function main() {
  const map = loadMap(await readFile(path.join(root, MAP_FILE), "utf8"));
  const postPaths = await publishedPostPaths();
  const expected = sortedUnique([...STATIC_PATHS, ...postPaths]);
  const actual = sortedUnique(map.paths);
  if (expected.length !== new Set(expected).size) {
    fail("two posts resolved to the same path");
  }
  sameSet(expected, actual);
  assertNoLoops(map);
  assertYaml(await readFile(path.join(root, YAML_FILE), "utf8"), map);
  assertCsv(await readFile(path.join(root, CSV_FILE), "utf8"), map);
  assertVercel(await readFile(path.join(root, VERCEL_FILE), "utf8"), map);
  await assertNoHardcodedHost();
  process.stdout.write(
    `redirect map ok: ${postPaths.length} posts, ${map.paths.length} paths\n`
  );
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
  process.exitCode = 1;
});
