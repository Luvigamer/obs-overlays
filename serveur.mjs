// Version locale : la page et les réglages restent sur ce PC. Seule la télécommande écoute le Wi-Fi, si on l’active.
// Lancer : double-clic sur le lanceur, ou node serveur.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash, createHmac, createPublicKey, generateKeyPairSync, pbkdf2Sync, randomBytes, randomInt, randomUUID, sign, timingSafeEqual, verify } from 'node:crypto';
import dgram from 'node:dgram';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { BlockList } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { getAsset, isSea } from 'node:sea';
import tls from 'node:tls';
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
const sources = () => [...socks.values()].filter(Boolean).length;
const count = () => { send({ sources: sources() }); direEtat(); };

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

// Jamais de fichier à moitié écrit, et lisible par cette seule session (Mac, Linux).
// Windows refuse de remplacer un fichier qu’un autre programme lit (antivirus, sauvegarde) : on réessaie pendant 5 s
function ecrire(fichier, o) {
  mkdirSync(dirname(fichier), { recursive: true });
  writeFileSync(fichier + '.tmp', JSON.stringify(o, null, 2), { mode: 0o600 });
  for (let i = 0; ; i++) {
    try { return renameSync(fichier + '.tmp', fichier); }
    catch (e) { if (i >= 100 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); }
  }
}
function enregistrer(o, tel) { ecrire(FILE, o); cfg = o; send({ cfg, tel }); direEtat(); }

/* ---------- Téléphone : télécommande sur le même Wi-Fi. Même chose dans app/Telephone.cs ----------
   Une ligne JSON par message, dans une connexion TLS. Trois protections :
   - le téléphone n’accepte que le certificat de ce PC, vérifié grâce au code tapé pendant l’association ;
   - ce PC n’accepte que les téléphones associés, qui signent un défi avec une clé enfermée dans leur puce ;
   - un téléphone associé ne peut envoyer que les commandes listées ici, jamais lire les comptes ni les fichiers. */
const TEL_PORT = PORT + 1, TEL_FILE = join(dirname(FILE), 'telephone.json');
let tel = { actif: false, tels: [] }, code = null, telErreur = '';
if (existsSync(TEL_FILE)) try { tel = JSON.parse(readFileSync(TEL_FILE, 'utf8')); } catch { console.log('Liste des téléphones illisible : il faudra les associer à nouveau.'); }
const enLigne = new Map(); // connexion → téléphone
const maison = new BlockList(); // seulement les adresses d’un réseau local, jamais internet
[['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['127.0.0.0', 8]].forEach(x => maison.addSubnet(...x));
const empreinte = () => createHash('sha256').update(Buffer.from(tel.cert, 'base64')).digest('hex');
const direTel = () => send({ telephone: 1 }); // l’éditeur redemande la liste

const BLOCS = ['', 'vert.'].flatMap(f => ['alert', 'chat', 'music', 'goal', 'poll'].map(b => f + b + '.on'));
const rien = v => v == null, texte = max => v => typeof v === 'string' && !!v.trim() && v.length <= max;
const COMMANDES = {
  test: v => ['follow', 'sub', 'prime', 'resub', 'gift', 'giftN', 'raid', 'bits', 'reward', 'so'].includes(v),
  clear: rien, pollEnd: rien, giveStop: rien, draw: rien, poll: texte(300), give: texte(100),
  cd: v => Number.isInteger(v) && v >= 0 && v <= 600,
  count: v => /^\w{1,30}$/.test(v?.cmd) && ['+1', '-1', '=0'].includes(v.v)
};
function commande(d, v) {
  if (d === 'onAir' ? ['', 'debut', 'pause', 'fin'].includes(v) : (d === 'sound' || BLOCS.includes(d)) && typeof v === 'boolean') {
    if (!cfg) return false;
    const o = structuredClone(cfg), ks = d.split('.'), nom = ks.pop();
    ks.reduce((x, k) => x[k] ??= {}, o)[nom] = v; o.rev = Date.now();
    enregistrer(o, { [d]: v }); return true;
  }
  if (!Object.hasOwn(COMMANDES, d) || !COMMANDES[d](v)) return false;
  send({ action: { do: d, v: d === 'draw' ? randomUUID() : d === 'count' ? { cmd: v.cmd, v: v.v } : v }, tel: {} }); return true;
}
function etat() {
  const regles = { onAir: cfg?.onAir || '', sound: cfg?.sound !== false };
  for (const b of BLOCS) regles[b] = b.split('.').reduce((x, k) => x?.[k], cfg) ?? !b.includes('goal');
  const compteurs = [cfg?.items, cfg?.vert?.items].flat().filter(i => i?.type === 'count').map(i => ({ cmd: String(i.cmd), nom: String(i.text || i.cmd) }));
  return { regles, sources: sources(), compteurs: compteurs.filter((c, i) => compteurs.findIndex(x => x.cmd === c.cmd) === i) };
}
const direEtat = () => enLigne.forEach((_, s) => s.write(JSON.stringify({ etat: etat() }) + '\n'));

function telephone(s) {
  const defi = randomBytes(32).toString('base64'), trop = setTimeout(() => s.destroy(), 15000);
  let moi = null, tampon = '', n = 0, seconde = 0;
  const dire = o => s.write(JSON.stringify(o) + '\n'), fin = ko => s.end(JSON.stringify({ ko }) + '\n');
  const entrer = t => {
    moi = t; clearTimeout(trop); s.setTimeout(60000, () => s.destroy()); // l’appli donne signe de vie toutes les 15 s
    t.vu = Date.now(); ecrire(TEL_FILE, tel); enLigne.set(s, t); dire({ etat: etat() }); direTel();
  };
  const associer = ({ cle, nom, preuve }) => {
    if (!code || Date.now() > code.fin) return fin('code');
    const k = pbkdf2Sync(code.texte, defi, 200000, 32, 'sha256'), hm = qui => createHmac('sha256', k).update([qui, defi, empreinte(), cle, nom].join('|')).digest();
    const attendu = hm('tel'), recu = Buffer.from(String(preuve), 'base64');
    if (recu.length !== 32 || !timingSafeEqual(attendu, recu)) { if (++code.essais >= 5) code = null; direTel(); return fin('code'); }
    // Clé publique P-256, seul format accepté
    const spki = Buffer.from(String(cle), 'base64');
    if (spki.length !== 91 || !spki.toString('hex').startsWith('3059301306072a8648ce3d020106082a8648ce3d03010703420004') || !texte(40)(nom)) return fin('refuse');
    code = null; const t = { id: randomBytes(16).toString('hex'), nom, cle };
    tel.tels.push(t); dire({ id: t.id, preuve: hm('pc').toString('base64') }); entrer(t);
  };
  const ligne = m => {
    if (moi) {
      const t = Math.floor(Date.now() / 1000); if (t !== seconde) { seconde = t; n = 0; }
      if (++n > 20) return s.destroy();
      return dire(m.do === 'ping' || commande(m.do, m.v) ? { fait: m.do } : { ko: 'refuse' });
    }
    if (m.cle) return associer(m);
    const t = tel.tels.find(x => x.id === m.id);
    if (!t || !verify('sha256', Buffer.from(['overlay-telephone', defi, empreinte()].join('|')), createPublicKey({ key: Buffer.from(t.cle, 'base64'), format: 'der', type: 'spki' }), Buffer.from(String(m.sig), 'base64'))) return fin('inconnu');
    entrer(t);
  };
  s.setEncoding('utf8'); s.on('error', () => {});
  s.on('close', () => { clearTimeout(trop); if (enLigne.delete(s)) direTel(); });
  s.on('data', d => {
    tampon += d;
    for (let i; !s.writableEnded && !s.destroyed && (i = tampon.indexOf('\n')) >= 0;) {
      const l = tampon.slice(0, i); tampon = tampon.slice(i + 1);
      try { ligne(JSON.parse(l)); } catch { s.destroy(); }
    }
    if (tampon.length > 4096) s.destroy();
  });
  dire({ defi });
}

// Certificat signé par lui-même : Node ne sait pas en fabriquer, on l’écrit donc octet par octet (X.509, format DER)
function certificat() {
  const der = (type, ...c) => { const b = Buffer.concat(c.map(x => Buffer.from(x))), n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [type, n] : n < 256 ? [type, 129, n] : [type, 130, n >> 8, n & 255]), b]); };
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), serie = randomBytes(16); serie[0] = serie[0] & 63 | 64;
  const algo = der(48, der(6, [0x2a, 0x86, 0x48, 0xce, 0x3d, 4, 3, 2])), nom = der(48, der(49, der(48, der(6, [0x55, 4, 3]), der(12, 'Overlay Twitch'))));
  const corps = der(48, der(160, der(2, [2])), der(2, serie), algo, nom, der(48, der(23, '200101000000Z'), der(23, '491231235959Z')), nom, publicKey.export({ type: 'spki', format: 'der' }));
  tel.cle = privateKey.export({ type: 'pkcs8', format: 'pem' });
  tel.cert = der(48, corps, algo, der(3, [0], sign('sha256', corps, privateKey))).toString('base64');
}
let porte = null, reperage = null;
function fermerTel() { porte?.close(); reperage?.close(); porte = reperage = code = null; enLigne.forEach((_, s) => s.destroy()); }
function ouvrirTel() {
  if (!tel.cert) { certificat(); ecrire(TEL_FILE, tel); }
  porte = tls.createServer({ key: tel.cle, cert: `-----BEGIN CERTIFICATE-----\n${tel.cert}\n-----END CERTIFICATE-----`, minVersion: 'TLSv1.2', handshakeTimeout: 10000 }, telephone);
  porte.maxConnections = 20;
  porte.prependListener('connection', s => { if (!maison.check(s.remoteAddress || '0.0.0.0')) s.destroy(); });
  // L’appli demande « qui est là ? » sur le Wi-Fi. La réponse ne dit rien de plus que « moi »
  reperage = dgram.createSocket('udp4').on('error', () => {});
  reperage.on('message', (m, de) => { if (m.toString() === 'overlay-twitch?' && maison.check(de.address)) reperage?.send('overlay-twitch!', de.port, de.address); });
  reperage.bind(TEL_PORT);
  return new Promise(ok => {
    porte.once('error', e => { telErreur = e.code === 'EADDRINUSE' ? `Le port ${TEL_PORT} est pris par un autre logiciel.` : e.message; fermerTel(); ok(); });
    porte.listen(TEL_PORT, '0.0.0.0', () => { telErreur = ''; ok(); });
  });
}
// Appelé par l’éditeur, donc seulement depuis ce PC
async function reglerTel(m) {
  if (m.do === 'activer' && typeof m.on === 'boolean') { if (porte) fermerTel(); tel.actif = m.on; ecrire(TEL_FILE, tel); if (m.on) await ouvrirTel(); }
  else if (m.do === 'code' && porte && tel.tels.length < 10) {
    const lettres = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans 0, 1, I ni O, qui se confondent
    code = { texte: Array.from({ length: 10 }, () => lettres[randomInt(32)]).join(''), fin: Date.now() + 120000, essais: 0 };
  }
  else if (m.do === 'retirer') { tel.tels = tel.tels.filter(t => t.id !== m.id); ecrire(TEL_FILE, tel); enLigne.forEach((t, s) => { if (t.id === m.id) s.destroy(); }); }
  if (code && Date.now() > code.fin) code = null;
  return {
    actif: !!porte, erreur: telErreur, code: code?.texte, reste: code && Math.ceil((code.fin - Date.now()) / 1000),
    adresses: Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal && maison.check(a.address)).map(a => a.address),
    tels: tel.tels.map(({ id, nom, vu }) => ({ id, nom, vu, la: [...enLigne.values()].some(t => t.id === id) }))
  };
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
  if (q.method !== 'POST' || !['/reglages', '/action', '/fichier', '/telephone'].includes(path)) return end(404);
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
    if (path === '/telephone') return end(200, JSON.stringify(await reglerTel(body)));
    if (path === '/action') send({ action: body }); else enregistrer(body);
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
  openPage(); ecouterMusique(); if (tel.actif) ouvrirTel();
});
