// Version locale : la page et les réglages restent sur ce PC, rien n’est accessible de l’extérieur.
// Lancer : double-clic sur le lanceur, ou node serveur.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { getAsset, isSea } from 'node:sea';
import { fileURLToPath } from 'node:url';

const PORT = +process.env.OVERLAY_PORT || 17171; // fixe : il est dans le lien collé dans OBS
// Programme en un seul fichier (Mac, Linux) : réglages dans le dossier prévu par le système. Sinon, à côté de serveur.mjs
const DOSSIER = !isSea() ? fileURLToPath(new URL('.', import.meta.url))
  : process.platform === 'darwin' ? join(homedir(), 'Library/Application Support/Overlay Twitch') : join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'overlay-twitch');
const FILE = process.env.OVERLAY_FICHIER || join(DOSSIER, 'reglages.json');
const page = () => isSea() ? getAsset('index.html', 'utf8') : readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const FICHIERS = join(dirname(FILE), 'fichiers'); // images et sons choisis sur le PC
const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg' }; // pas de SVG : il peut contenir du code
const HOME = `http://localhost:${PORT}`;

let cfg = null;
if (existsSync(FILE)) {
  try { cfg = JSON.parse(readFileSync(FILE, 'utf8')); }
  catch { renameSync(FILE, FILE + '.abime'); console.log('Réglages illisibles, mis de côté dans ' + FILE + '.abime'); }
}

/* ---------- Direct vers OBS : WebSocket, le serveur ne fait qu’envoyer ---------- */
const socks = new Map(); // connexion → est-ce une source OBS ?
function frame(o) {
  const body = Buffer.from(JSON.stringify(o)), n = body.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  head[0] = 129;
  if (n < 126) head[1] = n;
  else if (n < 65536) { head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, body]);
}
const send = o => { const f = frame(o); socks.forEach((_, s) => s.write(f)); };
const count = () => send({ sources: [...socks.values()].filter(Boolean).length });

/* ---------- Musique jouée sur ce PC (Windows seulement) ---------- */
let musique = null; const pochettes = new Map();
function ecouterMusique() {
  if (process.platform !== 'win32') return;
  const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./app/musique.ps1', import.meta.url))], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  p.on('error', () => {});
  process.on('exit', () => p.kill());
  createInterface({ input: p.stdout }).on('line', l => {
    let m; try { m = JSON.parse(l); } catch { return; }
    if (m.id) { if (pochettes.size > 50) pochettes.clear(); pochettes.set(m.id, Buffer.from(m.img, 'base64')); }
    else if (m.musique) { musique = m.musique; send({ musique }); }
  });
}

// Windows refuse de remplacer un fichier qu’un autre programme lit (antivirus, sauvegarde) : on réessaie pendant 5 s
function remplacer() {
  for (let i = 0; ; i++) {
    try { return renameSync(FILE + '.tmp', FILE); }
    catch (e) { if (i >= 100 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); }
  }
}
const read = (q, max) => new Promise((ok, ko) => {
  let n = 0; const parts = [];
  q.on('data', c => { if ((n += c.length) > max) { ko(new Error('trop gros')); q.destroy(); } else parts.push(c); });
  q.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString())); } catch (e) { ko(e); } });
  q.on('error', ko);
});

const server = http.createServer(async (q, r) => {
  const end = (code, text = '') => r.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
  // Spotify n’accepte que 127.0.0.1 en retour de connexion, Twitch que localhost : on ramène tout sur localhost
  if (q.headers.host === `127.0.0.1:${PORT}` && q.method === 'GET') return r.writeHead(302, { location: HOME + '/' + q.url.replace(/^\/+/, '') }).end();
  if (q.headers.host !== `localhost:${PORT}`) return end(403); // un site ne peut pas se faire passer pour ce PC
  const path = q.url.split('?')[0];
  if (q.method === 'GET' && path === '/') {
    const data = JSON.stringify({ cfg }).replace(/</g, '\\u003c');
    const html = page().replace('<script>', () => `<script type="application/json" id="local">${data}</script>\n<script>`);
    return r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' }).end(html);
  }
  const img = q.method === 'GET' && path.startsWith('/pochette/') && pochettes.get(path.slice(10));
  if (img) return r.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }).end(img);
  const nom = q.method === 'GET' && /^\/fichier\/([a-f0-9]{32}\.(\w+))$/.exec(path);
  if (nom && TYPES[nom[2]] && existsSync(join(FICHIERS, nom[1]))) return r.writeHead(200, { 'content-type': TYPES[nom[2]], 'x-content-type-options': 'nosniff', 'cache-control': 'max-age=31536000' }).end(readFileSync(join(FICHIERS, nom[1])));
  if (q.method !== 'POST' || !['/reglages', '/action', '/fichier'].includes(path)) return end(404);
  if (q.headers.origin !== HOME) return end(403);
  try {
    const body = await read(q, path === '/fichier' ? 16e6 : 2e6);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return end(400);
    if (path === '/fichier') {
      if (!Object.hasOwn(TYPES, body.ext) || typeof body.data !== 'string') return end(400);
      const b = Buffer.from(body.data, 'base64'), n = createHash('md5').update(b).digest('hex') + '.' + body.ext;
      mkdirSync(FICHIERS, { recursive: true }); writeFileSync(join(FICHIERS, n), b);
      return end(200, '/fichier/' + n);
    }
    if (path === '/action') send({ action: body });
    else {
      mkdirSync(dirname(FILE), { recursive: true });
      writeFileSync(FILE + '.tmp', JSON.stringify(body, null, 2)); remplacer(); // jamais de fichier à moitié écrit
      cfg = body; send({ cfg });
    }
    end(204);
  } catch (e) { if (!r.destroyed) end(500, e.message); }
});
server.on('upgrade', (q, s) => {
  s.on('error', () => {});
  const key = q.headers['sec-websocket-key'];
  if (q.headers.host !== `localhost:${PORT}` || q.headers.origin !== HOME || !key) return s.destroy();
  s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '
    + createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  socks.set(s, q.url === '/direct?overlay');
  s.on('data', d => { if ((d[0] & 15) === 8) s.destroy(); });
  s.on('close', () => { socks.delete(s); count(); });
  if (cfg) s.write(frame({ cfg })); // rattrape ce qui a changé pendant une coupure
  if (musique) s.write(frame({ musique }));
  count();
});

function openPage() {
  if (process.env.OVERLAY_SANS_PAGE) return;
  const [cmd, ...args] = { win32: ['rundll32', 'url.dll,FileProtocolHandler', HOME], darwin: ['open', HOME] }[process.platform] || ['xdg-open', HOME];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE') throw e;
  const mine = await fetch(HOME).then(r => r.text()).then(t => t.includes('id="local"')).catch(() => false);
  if (mine) { openPage(); console.log('Déjà lancé : la page s’ouvre.'); process.exit(0); }
  console.log(`Le port ${PORT} est pris par un autre logiciel. Ferme-le, puis relance.`); process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  // « localhost » peut aussi désigner ::1 ; absent sur certains PC, sans gravité
  http.createServer().on('request', (q, r) => server.emit('request', q, r)).on('upgrade', (q, s, h) => server.emit('upgrade', q, s, h)).on('error', () => {}).listen(PORT, '::1');
  console.log(`\n  Overlay Twitch tourne sur ce PC.\n\n  Régler l’overlay :  ${HOME}\n  Lien horizontal :   ${HOME}/?overlay=1\n  Lien vertical :     ${HOME}/?overlay=1&vertical=1\n\n  Laisse cette fenêtre ouverte pendant le live. La fermer arrête l’overlay.\n`);
  openPage(); ecouterMusique();
});
