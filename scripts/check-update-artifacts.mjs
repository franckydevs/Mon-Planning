// Offline integrity gate for Linux release assets. Run after electron-builder.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
const releaseDir = path.resolve('release-ubuntu');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const files = await readdir(releaseDir);
const images = files.filter(name => name.endsWith('.AppImage'));
const manifests = files.filter(name => /^(?:latest|[0-9A-Za-z.-]+)-linux\.yml$/.test(name));
if (images.length !== 1) throw Error(`Exactly one AppImage required, found ${images.length}`);
if (!images[0].includes(version)) throw Error('AppImage filename does not match package version');
if (manifests.length === 0) throw Error('Missing Linux update metadata (*-linux.yml)');
const image = images[0];
const imageBytes = await readFile(path.join(releaseDir, image));
const digest = createHash('sha512').update(imageBytes).digest('base64');
const size = (await stat(path.join(releaseDir, image))).size;
let matched = false;
for (const name of manifests) {
  const content = await readFile(path.join(releaseDir, name), 'utf8');
  const encoded = content.match(/^\s*sha512:\s*['"]?([^\s'"]+)/m)?.[1];
  const versionTag = content.match(/^version:\s*['"]?([^\s'"]+)/m)?.[1];
  if (versionTag !== version || !content.includes(image)) continue;
  if (encoded !== digest) throw Error(`SHA512 differs from ${name}`);
  if (!content.includes(String(size))) throw Error(`Size not listed in ${name}`);
  matched = true;
}
if (!matched) throw Error(`No update manifest links to ${image} version ${version}`);
console.log(`SUCCES: AppImage ${version}, metadata Linux, SHA512 et taille verifies`);
