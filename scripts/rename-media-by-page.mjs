#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve('.');
const PAGES_DIR = path.join(ROOT, 'src', 'pages');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MEDIA_OUT_DIR = path.join(PUBLIC_DIR, 'media');

const MEDIA_URL_RE = /\/_mirror\/[^\s"'<>]+\.(?:png|jpe?g|webp|gif|svg|mp4|webm|mov|m4v)/gi;

const PAGE_SLUG_MAP = new Map([
  ['index', 'home'],
  ['work', 'work'],
  ['contact', 'contact'],
  ['stella-water-cooker', 'stella'],
  ['velma-milk-frother', 'velma'],
  ['woodwave-shelf', 'woodwave'],
  ['additive-manufacturing', 'additive'],
  ['drop-tray', 'droptray']
]);

function pageKeyFromFile(filePath) {
  const rel = path.relative(PAGES_DIR, filePath).split(path.sep).join('/');
  if (rel === 'index.html') return 'index';
  const [first] = rel.split('/');
  return first || 'index';
}

function pageSlugFromFile(filePath) {
  const key = pageKeyFromFile(filePath);
  return PAGE_SLUG_MAP.get(key) ?? key.replace(/[^a-z0-9]+/gi, '').toLowerCase();
}

function toPublicFsPath(mediaUrl) {
  const clean = mediaUrl.replace(/^\//, '');
  return path.join(PUBLIC_DIR, ...clean.split('/'));
}

async function listPageFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listPageFiles(full)));
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase() === 'index.html') files.push(full);
  }
  return files;
}

function uniqueInOrder(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

function extFromUrl(mediaUrl) {
  const parsed = path.posix.parse(mediaUrl);
  return parsed.ext.toLowerCase();
}

function replaceAllLiteral(source, needle, replacement) {
  return source.split(needle).join(replacement);
}

async function main() {
  const pageFiles = await listPageFiles(PAGES_DIR);
  await fs.rm(MEDIA_OUT_DIR, { recursive: true, force: true });
  await ensureDir(MEDIA_OUT_DIR);

  let totalCopied = 0;
  let totalRewrittenPages = 0;

  for (const pageFile of pageFiles) {
    const slug = pageSlugFromFile(pageFile);
    const html = await fs.readFile(pageFile, 'utf8');
    const matches = [...html.matchAll(MEDIA_URL_RE)].map((m) => m[0]);
    const mediaUrls = uniqueInOrder(matches);
    if (mediaUrls.length === 0) continue;

    const pageMediaDir = path.join(MEDIA_OUT_DIR, slug);
    await ensureDir(pageMediaDir);

    let rewritten = html;
    let counter = 1;

    for (const mediaUrl of mediaUrls) {
      const sourcePath = toPublicFsPath(mediaUrl);
      try {
        await fs.access(sourcePath);
      } catch {
        continue;
      }

      const ext = extFromUrl(mediaUrl);
      const targetName = `${slug}${counter}${ext}`;
      const targetPath = path.join(pageMediaDir, targetName);
      const targetUrl = `/media/${slug}/${targetName}`;

      await fs.copyFile(sourcePath, targetPath);
      rewritten = replaceAllLiteral(rewritten, mediaUrl, targetUrl);
      counter += 1;
      totalCopied += 1;
    }

    if (rewritten !== html) {
      await fs.writeFile(pageFile, rewritten, 'utf8');
      totalRewrittenPages += 1;
      console.log(`Rewrote ${pageFile}`);
    }
  }

  console.log(
    `Media rename complete. Rewritten pages: ${totalRewrittenPages}, copied media files: ${totalCopied}.`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
