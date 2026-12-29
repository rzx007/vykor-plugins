import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import JSZip from 'jszip';
import {digest,packageName,validateInventory,safePath} from './lib.mjs';
import {readProvenance} from './provenance.mjs';
const output = process.argv.includes('--official-only') ? 'dist/official' : 'dist';
const provenance=await readProvenance(output);
const index=JSON.parse(await readFile(`${output}/marketplace.json`));validateInventory(index,{allowLocal:false});
for (const p of index.plugins) {
  const filename = basename(new URL(p.artifact.url).pathname);
  const bytes = await readFile(`${output}/${filename}`);
  if (digest(bytes) !== p.artifact.sha256 || bytes.length !== p.artifact.size || bytes.length > 100 * 1024 * 1024)
    throw Error('Artifact mismatch');
  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.values(zip.files);
  if (entries.length > 5000) throw Error('Entry limit');
  let total = 0;
  const names = new Set();
  for (const file of entries) {
    safePath(file.name);
    if ((file.unixPermissions & 0o170000) === 0o120000) throw Error('Link');
    if (file.dir) continue;
    total += (await file.async('nodebuffer')).length;
    names.add(file.name);
  }
  if (total > 250 * 1024 * 1024) throw Error('Extracted limit');
  const manifest = JSON.parse(await zip.file(`${p.name}/.vykor-plugin/plugin.json`).async('string'));
  if (manifest.id !== p.id || packageName(manifest) !== p.name ||
      (manifest.schemaVersion === 3 && manifest.name !== p.displayName) ||
      manifest.version !== p.version || !names.has(`${p.name}/LICENSE`))
    throw Error('Manifest/license mismatch');
}
console.log(`Verified ${index.plugins.length} archives${provenance.preview?' (PREVIEW; publication blocked)':''}`);
