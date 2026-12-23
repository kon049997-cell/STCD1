/**
 * Builds a single, fully self-contained standalone HTML file (docs/index.html)
 * ready for direct GitHub Pages deployment without needing any external assets or server.
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const tmpOut = path.resolve(rootDir, '.dist-standalone-tmp');
const docsDir = path.resolve(rootDir, 'docs');
const outHtmlPath = path.resolve(docsDir, 'index.html');

try {
  execSync('npx vite build --outDir .dist-standalone-tmp', {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_BASE_PATH: './',
      VITE_STATIC_MODE: 'true',
    },
  });

  const builtIndexPath = path.resolve(tmpOut, 'index.html');
  let html = fs.readFileSync(builtIndexPath, 'utf8');

  // Inline all local stylesheet <link rel="stylesheet" href="./assets/...">
  html = html.replace(
    /<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["'](?:\.\/)?(assets\/[^"']+)["'][^>]*>/gi,
    (match, relPath) => {
      const cssFile = path.resolve(tmpOut, relPath);
      if (!fs.existsSync(cssFile)) return match;
      const css = fs.readFileSync(cssFile, 'utf8').replace(/<\/style/gi, '<\\/style');
      return `<style>${css}</style>`;
    }
  );

  // Remove modulepreload hints for inlined assets
  html = html.replace(/<link\s+[^>]*rel=["']modulepreload["'][^>]*>\s*/gi, '');

  // Inline module scripts <script type="module" ... src="./assets/..."></script>
  html = html.replace(
    /<script\s+[^>]*type=["']module["'][^>]*src=["'](?:\.\/)?(assets\/[^"']+)["'][^>]*><\/script>/gi,
    (match, relPath) => {
      const jsFile = path.resolve(tmpOut, relPath);
      if (!fs.existsSync(jsFile)) return match;
      const js = fs.readFileSync(jsFile, 'utf8').replace(/<\/script/gi, '<\\/script');
      return `<script type="module">${js}</script>`;
    }
  );

  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(outHtmlPath, html, 'utf8');
  fs.writeFileSync(path.resolve(docsDir, '.nojekyll'), '', 'utf8');

  const sizeKB = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.info(`\n[STCD Standalone] Berhasil membuat docs/index.html (${sizeKB} KB)`);
} finally {
  if (fs.existsSync(tmpOut)) {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
}
