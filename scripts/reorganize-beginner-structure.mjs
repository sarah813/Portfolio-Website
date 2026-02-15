#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve('.');
const SRC_DIR = path.join(ROOT, 'src');
const PAGES_DIR = path.join(SRC_DIR, 'pages');
const CONTENT_HTML_DIR = path.join(SRC_DIR, 'html', 'pages');
const COMPONENTS_DIR = path.join(SRC_DIR, 'components');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PUBLIC_MEDIA_OLD_DIR = path.join(PUBLIC_DIR, 'media');
const PUBLIC_ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');
const PUBLIC_MEDIA_NEW_DIR = path.join(PUBLIC_ASSETS_DIR, 'media');
const PUBLIC_CSS_SHARED_DIR = path.join(PUBLIC_ASSETS_DIR, 'css', 'shared');
const PUBLIC_CSS_PAGES_DIR = path.join(PUBLIC_ASSETS_DIR, 'css', 'pages');

const MAIN_CSS_OLD = '/_mirror/sarahingeklug.myportfolio.com/dist/css/main.css';
const MAIN_CSS_NEW = '/assets/css/shared/site-main.css';

const PAGE_CONFIG = [
  { routeDir: '', sourceHtml: 'index.html', key: 'home', contentName: 'home-index.html' },
  { routeDir: 'work', sourceHtml: path.join('work', 'index.html'), key: 'work', contentName: 'work-index.html' },
  { routeDir: 'contact', sourceHtml: path.join('contact', 'index.html'), key: 'contact', contentName: 'contact-index.html' },
  { routeDir: 'stella-water-cooker', sourceHtml: path.join('stella-water-cooker', 'index.html'), key: 'stella', contentName: 'stella-index.html' },
  { routeDir: 'velma-milk-frother', sourceHtml: path.join('velma-milk-frother', 'index.html'), key: 'velma', contentName: 'velma-index.html' },
  { routeDir: 'woodwave-shelf', sourceHtml: path.join('woodwave-shelf', 'index.html'), key: 'woodwave', contentName: 'woodwave-index.html' },
  { routeDir: 'additive-manufacturing', sourceHtml: path.join('additive-manufacturing', 'index.html'), key: 'additive', contentName: 'additive-index.html' },
  { routeDir: 'drop-tray', sourceHtml: path.join('drop-tray', 'index.html'), key: 'droptray', contentName: 'droptray-index.html' }
];

function toPublicFsPath(webPath) {
  const clean = webPath.replace(/^\//, '');
  return path.join(PUBLIC_DIR, ...clean.split('/'));
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function readIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

function getStylesheetHrefs(html) {
  const re = /<link\s+[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gi;
  const hrefs = [];
  let match;
  while ((match = re.exec(html)) !== null) hrefs.push(match[1]);
  return hrefs;
}

function replaceAllLiteral(source, from, to) {
  if (!from || from === to) return source;
  return source.split(from).join(to);
}

async function moveMediaIntoAssets() {
  await ensureDir(PUBLIC_MEDIA_NEW_DIR);
  try {
    const entries = await fs.readdir(PUBLIC_MEDIA_OLD_DIR, { withFileTypes: true });
    for (const entry of entries) {
      const source = path.join(PUBLIC_MEDIA_OLD_DIR, entry.name);
      const target = path.join(PUBLIC_MEDIA_NEW_DIR, entry.name);
      await fs.rm(target, { recursive: true, force: true });
      await fs.rename(source, target);
    }
    await fs.rm(PUBLIC_MEDIA_OLD_DIR, { recursive: true, force: true });
  } catch {
    // No existing media directory to move.
  }
}

async function writeRawHtmlComponent() {
  await ensureDir(COMPONENTS_DIR);
  const componentPath = path.join(COMPONENTS_DIR, 'RawHtmlPage.astro');
  const source = `---
interface Props {
  file: string;
}

const { file } = Astro.props as Props;
const htmlFiles = import.meta.glob('../html/pages/**/*.html', { as: 'raw', eager: true });
const htmlKey = \`../html/pages/\${file}\`;
const html = htmlFiles[htmlKey];

if (!html) {
  throw new Error(\`Missing HTML source file: \${file}\`);
}
---

<Fragment set:html={html} />
`;
  await fs.writeFile(componentPath, source, 'utf8');
}

function wrapperSource(isRoot, filePath) {
  const importPath = isRoot ? '../components/RawHtmlPage.astro' : '../../components/RawHtmlPage.astro';
  return `---
import RawHtmlPage from '${importPath}';
---

<RawHtmlPage file="${filePath}" />
`;
}

async function main() {
  await ensureDir(CONTENT_HTML_DIR);
  await ensureDir(PUBLIC_CSS_SHARED_DIR);
  await ensureDir(PUBLIC_CSS_PAGES_DIR);

  const pageCssSourceByKey = new Map();

  for (const page of PAGE_CONFIG) {
    const sourcePath = path.join(PAGES_DIR, page.sourceHtml);
    const html = await readIfExists(sourcePath);
    if (!html) continue;

    const stylesheetHrefs = getStylesheetHrefs(html);
    const pageCssOld = stylesheetHrefs.find((href) => href !== MAIN_CSS_OLD && href.endsWith('.css')) || null;
    if (pageCssOld) pageCssSourceByKey.set(page.key, pageCssOld);

    let rewritten = html;
    rewritten = replaceAllLiteral(rewritten, '/media/', '/assets/media/');
    rewritten = replaceAllLiteral(rewritten, MAIN_CSS_OLD, MAIN_CSS_NEW);
    if (pageCssOld) {
      rewritten = replaceAllLiteral(rewritten, pageCssOld, `/assets/css/pages/${page.key}.css`);
    }

    const contentDir = path.join(CONTENT_HTML_DIR, page.key);
    await ensureDir(contentDir);
    const contentPath = path.join(contentDir, page.contentName);
    await fs.writeFile(contentPath, rewritten, 'utf8');

    const routeDir = page.routeDir ? path.join(PAGES_DIR, page.routeDir) : PAGES_DIR;
    await ensureDir(routeDir);
    const wrapperPath = path.join(routeDir, 'index.astro');
    await fs.writeFile(wrapperPath, wrapperSource(!page.routeDir, `${page.key}/${page.contentName}`), 'utf8');

    await fs.rm(sourcePath, { force: true });
    console.log(`Organized HTML: ${sourcePath} -> ${contentPath}`);
  }

  await writeRawHtmlComponent();
  await moveMediaIntoAssets();

  const mainCssSource = toPublicFsPath(MAIN_CSS_OLD);
  const mainCssTarget = path.join(PUBLIC_CSS_SHARED_DIR, 'site-main.css');
  await fs.copyFile(mainCssSource, mainCssTarget);

  for (const [key, cssOldPath] of pageCssSourceByKey.entries()) {
    const cssSource = toPublicFsPath(cssOldPath);
    const cssTarget = path.join(PUBLIC_CSS_PAGES_DIR, `${key}.css`);
    await fs.copyFile(cssSource, cssTarget);
  }

  console.log('Folder reorganization complete.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
