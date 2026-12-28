import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';

const release = JSON.parse(readFileSync('dist/sift-release.json', 'utf8'));
if (release.release_status !== 'active' || typeof release.release_id !== 'string') {
  throw new Error('Invalid SIFT release manifest');
}
for (const asset of release.assets) {
  const relative = asset.startsWith('/') ? asset.slice(1) : asset;
  if (!existsSync(`dist/${relative}`)) throw new Error(`Missing precache asset: ${asset}`);
}

const assetsDir = 'dist/assets';
const jsFiles = readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
const totalKb = Math.round(jsFiles.reduce((total, file) => total + statSync(`${assetsDir}/${file}`).size, 0) / 1024);
console.log(`Release: ${release.release_id}`);
console.log(`Assets: ${release.assets.length} | JS: ${totalKb} KB (${jsFiles.length} files)`);
if (totalKb > 300) throw new Error(`JS bundle exceeds 300 KB budget (${totalKb} KB)`);
console.log('Validation passed.');
