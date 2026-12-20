// electron-builder v26 may skip update metadata with --publish never.
// Keep a builder-written channel file when present; otherwise create the
// standard Linux YAML from the actual AppImage bytes (never a guessed hash).
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const folder = path.resolve('release-ubuntu');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const images = (await readdir(folder)).filter(f => f.endsWith('.AppImage'));
if (images.length !== 1 || !images[0].includes(version)) throw Error('AppImage missing or version mismatch');
const channel = version.includes('-') ? version.split('-')[1].split('.')[0] : 'latest';
if (!/^[a-z][a-z0-9-]*$/.test(channel)) throw Error('Invalid release channel');
const manifest = path.join(folder, `${channel}-linux.yml`);
const alreadyPresent = (await readdir(folder)).includes(`${channel}-linux.yml`);
if (alreadyPresent) {
  console.log(`Metadata created by electron-builder: ${path.basename(manifest)}`);
} else {
  const data = await readFile(path.join(folder, images[0]));
  const sha512 = createHash('sha512').update(data).digest('base64');
  const content = [
    `version: ${version}`,
    'files:',
    `  - url: ${images[0]}`,
    `    sha512: ${sha512}`,
    `    size: ${data.length}`,
    `path: ${images[0]}`,
    `sha512: ${sha512}`,
    `releaseDate: '${new Date().toISOString()}'`,
    '',
  ].join('\n');
  await writeFile(manifest, content, { flag: 'wx' });
  console.log(`Metadata generated from binary: ${path.basename(manifest)}`);
}
