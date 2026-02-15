#!/usr/bin/env node
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const SITE_ORIGIN = process.env.PORTFOLIO_ORIGIN || 'https://sarahingeklug.myportfolio.com';
const SITE_HOST = new URL(SITE_ORIGIN).hostname.toLowerCase();
const OUTPUT_PAGES_DIR = path.resolve('src/pages');
const OUTPUT_ASSETS_ROOT = path.resolve('public/_mirror');
const REPORT_PATH = path.resolve('mirror-report.json');

const PAGE_SEEDS = [
  '/',
  '/work',
  '/contact',
  '/stella-water-cooker',
  '/velma-milk-frother',
  '/woodwave-shelf',
  '/additive-manufacturing',
  '/drop-tray'
];

const HREF_ATTR_RE = /\bhref=["']([^"']+)["']/gi;
const URL_ATTR_RE = /\b(?:href|src|data-src|poster)=["']([^"']+)["']/gi;
const SRCSET_ATTR_RE = /\b(?:srcset|data-srcset)=["']([^"']+)["']/gi;
const META_IMAGE_RE = /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>/gi;
const META_IMAGE_REWRITE = /(<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["'])([^"']+)(["'][^>]*>)/gi;
const CSS_URL_RE = /url\((['"]?)([^'")]+)\1\)/gi;

const ASSET_EXTENSIONS = new Set([
  '.css',
  '.js',
  '.mjs',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp4',
  '.webm',
  '.pdf',
  '.txt',
  '.xml',
  '.json',
  '.map'
]);

function normalizeRoutePath(routePath) {
  if (!routePath) return '/';
  let clean = routePath.split('#')[0].split('?')[0].trim();
  if (!clean.startsWith('/')) clean = `/${clean}`;
  clean = clean.replace(/\/{2,}/g, '/');
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
  return clean || '/';
}

function toAbsoluteUrl(rawUrl, baseUrl) {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  if (/^(mailto:|tel:|javascript:|data:)/i.test(trimmed)) return null;
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const url = new URL(normalized, baseUrl);
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

function isLikelyPage(url) {
  if (url.origin !== SITE_ORIGIN) return false;
  if (url.search) return false;
  const pathname = normalizeRoutePath(url.pathname);
  if (pathname.startsWith('/dist/') || pathname.startsWith('/site/')) return false;
  const ext = path.posix.extname(pathname);
  if (ext && ext !== '.html') return false;
  return true;
}

function isMirrorAsset(url) {
  const host = url.hostname.toLowerCase();
  if (host === SITE_HOST) {
    if (isLikelyPage(url)) return false;
    const ext = path.posix.extname(url.pathname).toLowerCase();
    if (url.pathname.startsWith('/dist/') || url.pathname.startsWith('/site/')) return true;
    if (url.pathname === '/favicon.ico') return true;
    if (ext && ASSET_EXTENSIONS.has(ext)) return true;
    return false;
  }

  if (host.endsWith('cdn.myportfolio.com')) return true;
  if (host.endsWith('typekit.net')) return true;
  if (host.endsWith('adobe.com') && path.posix.extname(url.pathname)) return true;
  return false;
}

function extractPageUrlsFromHtml(text, baseUrl) {
  const urls = [];
  HREF_ATTR_RE.lastIndex = 0;
  let match;
  while ((match = HREF_ATTR_RE.exec(text)) !== null) {
    const parsed = toAbsoluteUrl(match[1], baseUrl);
    if (parsed) urls.push(parsed);
  }
  return urls;
}

function extractAssetUrlsFromHtml(text, baseUrl) {
  const urls = [];
  for (const re of [URL_ATTR_RE, SRCSET_ATTR_RE]) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      const raw = match[1];
      if (re === SRCSET_ATTR_RE) {
        for (const part of raw.split(',')) {
          const token = part.trim().split(/\s+/)[0];
          const parsed = toAbsoluteUrl(token, baseUrl);
          if (parsed) urls.push(parsed);
        }
      } else {
        const parsed = toAbsoluteUrl(raw, baseUrl);
        if (parsed) urls.push(parsed);
      }
    }
  }

  META_IMAGE_RE.lastIndex = 0;
  let metaMatch;
  while ((metaMatch = META_IMAGE_RE.exec(text)) !== null) {
    const parsed = toAbsoluteUrl(metaMatch[1], baseUrl);
    if (parsed) urls.push(parsed);
  }

  return urls;
}

function contentTypeToExt(contentType) {
  if (!contentType) return '';
  const ct = contentType.toLowerCase();
  if (ct.includes('text/css')) return '.css';
  if (ct.includes('javascript')) return '.js';
  if (ct.includes('json')) return '.json';
  if (ct.includes('svg')) return '.svg';
  if (ct.includes('png')) return '.png';
  if (ct.includes('jpeg')) return '.jpg';
  if (ct.includes('webp')) return '.webp';
  if (ct.includes('gif')) return '.gif';
  if (ct.includes('woff2')) return '.woff2';
  if (ct.includes('woff')) return '.woff';
  if (ct.includes('font/ttf')) return '.ttf';
  if (ct.includes('font/otf')) return '.otf';
  if (ct.includes('text/html')) return '.html';
  return '';
}

function buildLocalAssetWebPath(url, contentType = '') {
  const host = url.host.replace(/:/g, '_');
  let pathname = decodeURIComponent(url.pathname);
  if (!pathname || pathname === '/') pathname = '/index';
  if (pathname.endsWith('/')) pathname = `${pathname}index`;
  if (pathname === '/site/translations') pathname = '/site/translations.js';

  if (!path.posix.extname(pathname)) {
    const inferredExt = contentTypeToExt(contentType);
    pathname = `${pathname}${inferredExt || '.bin'}`;
  }

  const safePath = path.posix.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
  const safeParsed = path.posix.parse(safePath);
  let safeName = safeParsed.name;
  if (safeName.length > 80) {
    const nameHash = createHash('sha1').update(safeName).digest('hex').slice(0, 12);
    safeName = `${safeName.slice(0, 24)}__${nameHash}`;
  }

  const normalizedSafePath = path.posix.join(safeParsed.dir, `${safeName}${safeParsed.ext}`);
  let finalPath = normalizedSafePath;
  if (url.search) {
    const parsed = path.posix.parse(normalizedSafePath);
    const qHash = createHash('sha1').update(url.search).digest('hex').slice(0, 10);
    finalPath = path.posix.join(parsed.dir, `${parsed.name}__q_${qHash}${parsed.ext}`);
  }
  return `/_mirror/${host}${finalPath}`;
}

function localAssetFsPath(localWebPath) {
  const stripped = localWebPath.replace(/^\/_mirror\//, '');
  return path.join(OUTPUT_ASSETS_ROOT, ...stripped.split('/'));
}

function routeToPageFile(routePath) {
  if (routePath === '/') return path.join(OUTPUT_PAGES_DIR, 'index.html');
  return path.join(OUTPUT_PAGES_DIR, routePath.replace(/^\//, ''), 'index.html');
}

function routeToHref(routePath) {
  if (routePath === '/') return '/';
  return `${routePath}/`;
}

async function ensureEmptyDirectory(dirPath) {
  await fs.rm(dirPath, { recursive: true, force: true });
  await fs.mkdir(dirPath, { recursive: true });
}

function rewriteUrl(rawUrl, baseUrl, assetMap) {
  const parsed = toAbsoluteUrl(rawUrl, baseUrl);
  if (!parsed) return rawUrl;

  if (isLikelyPage(parsed)) {
    return routeToHref(normalizeRoutePath(parsed.pathname));
  }

  const absolute = parsed.toString();
  if (assetMap.has(absolute)) return assetMap.get(absolute);
  return rawUrl;
}

function rewriteHtml(html, pageUrl, assetMap) {
  const rewriteSrcsetValue = (value) => {
    return value
      .split(',')
      .map((chunk) => {
        const parts = chunk.trim().split(/\s+/);
        if (!parts[0]) return chunk;
        const rewritten = rewriteUrl(parts[0], pageUrl, assetMap);
        return [rewritten, ...parts.slice(1)].join(' ').trim();
      })
      .join(', ');
  };

  let output = html;
  output = output.replace(/(\b(?:srcset|data-srcset)=["'])([^"']*)(["'])/gi, (full, start, value, end) => {
    return `${start}${rewriteSrcsetValue(value)}${end}`;
  });

  output = output.replace(/(\b(?:href|src|data-src|poster)=["'])([^"']+)(["'])/gi, (full, start, value, end) => {
    return `${start}${rewriteUrl(value, pageUrl, assetMap)}${end}`;
  });

  output = output.replace(META_IMAGE_REWRITE, (full, start, value, end) => {
    return `${start}${rewriteUrl(value, pageUrl, assetMap)}${end}`;
  });

  output = output.replace(CSS_URL_RE, (full, quote, value) => {
    const rewritten = rewriteUrl(value, pageUrl, assetMap);
    return `url(${quote}${rewritten}${quote})`;
  });

  return output;
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'portfolio-mirror-bot/1.0' }
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function main() {
  console.log(`Mirroring ${SITE_ORIGIN}`);

  await ensureEmptyDirectory(OUTPUT_ASSETS_ROOT);
  await fs.rm(path.join(OUTPUT_PAGES_DIR, 'index.astro'), { force: true });
  for (const staleDir of ['assets', 'components', 'layouts']) {
    await fs.rm(path.resolve('src', staleDir), { recursive: true, force: true });
  }

  const pageQueue = [...new Set(PAGE_SEEDS.map(normalizeRoutePath))];
  const visitedPages = new Set();
  const pageHtml = new Map();

  while (pageQueue.length > 0) {
    const routePath = pageQueue.shift();
    if (visitedPages.has(routePath)) continue;
    visitedPages.add(routePath);

    const pageUrl = new URL(routePath, SITE_ORIGIN).toString();
    try {
      const html = await fetchText(pageUrl);
      pageHtml.set(routePath, html);
      console.log(`Fetched page: ${routePath}`);

      const discoveredUrls = extractPageUrlsFromHtml(html, pageUrl);
      for (const candidate of discoveredUrls) {
        if (!isLikelyPage(candidate)) continue;
        const discoveredRoute = normalizeRoutePath(candidate.pathname);
        if (!visitedPages.has(discoveredRoute)) pageQueue.push(discoveredRoute);
      }
    } catch (error) {
      console.warn(`Failed page ${routePath}: ${error.message}`);
    }
  }

  const assetQueue = [];
  const queuedAssets = new Set();

  for (const [routePath, html] of pageHtml.entries()) {
    const pageUrl = new URL(routePath, SITE_ORIGIN).toString();
    for (const candidate of extractAssetUrlsFromHtml(html, pageUrl)) {
      if (!isMirrorAsset(candidate)) continue;
      const absolute = candidate.toString();
      if (!queuedAssets.has(absolute)) {
        queuedAssets.add(absolute);
        assetQueue.push(absolute);
      }
    }
  }

  const assetMap = new Map();
  const failedAssets = [];

  while (assetQueue.length > 0) {
    const assetUrl = assetQueue.shift();
    if (assetMap.has(assetUrl)) continue;

    try {
      const response = await fetch(assetUrl, {
        headers: { 'user-agent': 'portfolio-mirror-bot/1.0' }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const contentType = response.headers.get('content-type') || '';
      const bytes = new Uint8Array(await response.arrayBuffer());
      const localWebPath = buildLocalAssetWebPath(new URL(assetUrl), contentType);
      const fsPath = localAssetFsPath(localWebPath);

      await fs.mkdir(path.dirname(fsPath), { recursive: true });
      await fs.writeFile(fsPath, bytes);
      assetMap.set(assetUrl, localWebPath);
      console.log(`Fetched asset: ${assetUrl}`);

      if (contentType.toLowerCase().includes('text/css')) {
        const cssText = Buffer.from(bytes).toString('utf8');
        CSS_URL_RE.lastIndex = 0;
        let match;
        while ((match = CSS_URL_RE.exec(cssText)) !== null) {
          const nested = toAbsoluteUrl(match[2], assetUrl);
          if (!nested || !isMirrorAsset(nested)) continue;
          const nestedAbsolute = nested.toString();
          if (!queuedAssets.has(nestedAbsolute)) {
            queuedAssets.add(nestedAbsolute);
            assetQueue.push(nestedAbsolute);
          }
        }
      }
    } catch (error) {
      failedAssets.push({ url: assetUrl, error: error.message });
      console.warn(`Failed asset ${assetUrl}: ${error.message}`);
    }
  }

  await ensureEmptyDirectory(OUTPUT_PAGES_DIR);
  for (const [routePath, html] of pageHtml.entries()) {
    const pageUrl = new URL(routePath, SITE_ORIGIN).toString();
    const rewrittenHtml = rewriteHtml(html, pageUrl, assetMap);
    const outputPath = routeToPageFile(routePath);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, rewrittenHtml, 'utf8');
    console.log(`Wrote page: ${outputPath}`);
  }

  const report = {
    origin: SITE_ORIGIN,
    generatedAt: new Date().toISOString(),
    pageCount: pageHtml.size,
    pages: [...pageHtml.keys()].sort(),
    assetCount: assetMap.size,
    failedAssets
  };
  await fs.writeFile(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log(`Mirror complete. Pages: ${pageHtml.size}, assets: ${assetMap.size}.`);
  if (failedAssets.length > 0) console.warn(`Asset failures: ${failedAssets.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
