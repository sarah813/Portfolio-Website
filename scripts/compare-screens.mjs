import fs from 'node:fs';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const routes = JSON.parse(fs.readFileSync(path.resolve('scripts/routes.json'), 'utf8'));
const comparisonDir = path.resolve('comparison');

function routeToName(route) {
  if (route === '/') return 'home';
  return route.replace(/^\/|\/$/g, '').replace(/\//g, '__');
}

function cropPng(png, width, height) {
  const cropped = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    const srcStart = y * png.width * 4;
    const srcEnd = srcStart + width * 4;
    const dstStart = y * width * 4;
    png.data.copy(cropped.data, dstStart, srcStart, srcEnd);
  }
  return cropped;
}

const routeResults = [];

for (const route of routes) {
  const name = routeToName(route);
  const localPath = path.join(comparisonDir, `local-${name}.png`);
  const remotePath = path.join(comparisonDir, `remote-${name}.png`);
  const diffPath = path.join(comparisonDir, `diff-${name}.png`);

  if (!fs.existsSync(localPath) || !fs.existsSync(remotePath)) {
    routeResults.push({
      route,
      error: 'missing screenshot'
    });
    continue;
  }

  const localPng = PNG.sync.read(fs.readFileSync(localPath));
  const remotePng = PNG.sync.read(fs.readFileSync(remotePath));
  const width = Math.min(localPng.width, remotePng.width);
  const height = Math.min(localPng.height, remotePng.height);
  const localCropped = cropPng(localPng, width, height);
  const remoteCropped = cropPng(remotePng, width, height);
  const diffPng = new PNG({ width, height });

  const diffPixels = pixelmatch(
    localCropped.data,
    remoteCropped.data,
    diffPng.data,
    width,
    height,
    { threshold: 0.12 }
  );

  const mismatchPercent = (diffPixels / (width * height)) * 100;
  fs.writeFileSync(diffPath, PNG.sync.write(diffPng));

  routeResults.push({
    route,
    width,
    height,
    diffPixels,
    mismatchPercent: Number(mismatchPercent.toFixed(2))
  });
}

const matchedRoutes = routeResults.filter((item) => !item.error);
const avgMismatchPercent =
  matchedRoutes.length === 0
    ? null
    : Number(
        (
          matchedRoutes.reduce((sum, item) => sum + item.mismatchPercent, 0) /
          matchedRoutes.length
        ).toFixed(2)
      );

const report = {
  generatedAt: new Date().toISOString(),
  avgMismatchPercent,
  routes: routeResults
};

fs.writeFileSync(path.join(comparisonDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));
