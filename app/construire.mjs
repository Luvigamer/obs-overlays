// Fabrique le programme en un seul fichier pour Mac et Linux, à lancer sur la machine visée : node app/construire.mjs
import { execFileSync as run, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mac = process.platform === 'darwin', racine = fileURLToPath(new URL('..', import.meta.url)), v = process.version;
if (!mac && process.platform !== 'linux') throw new Error('Sur Windows : app\\construire.ps1');
process.chdir(racine); mkdirSync('sortie', { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'overlay-')), nom = 'Overlay Twitch';

for (const cpu of mac ? ['arm64', 'x64'] : [process.arch]) {
  let node = process.execPath;
  if (cpu !== process.arch) { // l’autre famille de Mac : même version de Node, vérifiée avant usage
    const d = `node-${v}-darwin-${cpu}`, web = `https://nodejs.org/dist/${v}/`;
    run('curl', ['-fsSLO', web + d + '.tar.gz'], { cwd: tmp }); run('curl', ['-fsSLO', web + 'SHASUMS256.txt'], { cwd: tmp });
    run('sh', ['-c', `grep ' ${d}.tar.gz$' SHASUMS256.txt | shasum -a 256 -c - && tar xzf ${d}.tar.gz`], { cwd: tmp, stdio: 'inherit' });
    node = join(tmp, d, 'bin/node');
  }
  const dir = join(tmp, cpu), exe = join(dir, nom); mkdirSync(dir);
  writeFileSync(join(tmp, 'sea.json'), JSON.stringify({ main: join(racine, 'serveur.mjs'), mainFormat: 'module', executable: node, output: exe, disableExperimentalSEAWarning: true, assets: { 'index.html': join(racine, 'index.html') } }));
  run(process.execPath, ['--build-sea', join(tmp, 'sea.json')], { stdio: 'inherit' });
  if (mac) run('codesign', ['--force', '--sign', '-', exe], { stdio: 'inherit' }); // un Mac refuse tout programme non signé
  copyFileSync('LICENSE', join(dir, 'LICENSE'));
  if (cpu === process.arch) await essai(exe);
  if (mac) run('ditto', ['-c', '-k', dir, `sortie/Overlay-Twitch-Mac-${cpu === 'arm64' ? 'Apple' : 'Intel'}.zip`]);
  else run('tar', ['czf', 'sortie/Overlay-Twitch-Linux.tar.gz', '-C', dir, nom, 'LICENSE']);
}
rmSync(tmp, { recursive: true, force: true });

// Le programme fabriqué démarre vraiment et sert la page
async function essai(exe) {
  const p = spawn(exe, { env: { ...process.env, OVERLAY_PORT: '17995', OVERLAY_FICHIER: join(tmp, 'reglages.json'), OVERLAY_SANS_PAGE: '1' }, stdio: 'inherit' });
  try {
    for (let i = 0; ; i++) {
      const t = await fetch('http://localhost:17995/').then(r => r.text()).catch(() => '');
      if (t.includes('id="local"')) break;
      if (i > 40) throw new Error('Le programme fabriqué ne répond pas');
      await new Promise(r => setTimeout(r, 250));
    }
  } finally { p.kill(); }
}
