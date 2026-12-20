// Mon Planning final lot: static, read-only production check (no network).
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('dist');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const sw = await readFile(path.join(root, 'sw.js'), 'utf8');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
if (!sw.includes(`const APP_VERSION = '${version}'`)) throw new Error('Production SW version differs from package');
const css = (await readdir(path.join(root, 'assets'))).filter(x => x.endsWith('.css'));
const js = (await readdir(path.join(root, 'assets'))).filter(x => x.endsWith('.js'));
if (css.length < 1 || js.length < 1) throw new Error('No JavaScript or CSS in production bundle');
for (const name of [...css, ...js]) {
  const file = `assets/${name}`;
  if (!html.includes(file) || !sw.includes(`./${file}`)) throw new Error(`Not referenced/precached: ${file}`);
  if ((await stat(path.join(root, file))).size === 0) throw new Error(`Empty: ${file}`);
}
const headers = await readFile(path.join(root, '_headers'), 'utf8');
if (!headers.includes('/sw.js') || !headers.includes('no-cache')) throw new Error('Missing update cache headers');
console.log(`SUCCES: production ${version}, CSS/JS precaches, Cache-Control verifices`);
