// Version locale : la page et les réglages restent sur ce PC. Seule la télécommande écoute le Wi-Fi, si on l’active.
// Lancer : double-clic sur le lanceur, ou node serveur.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, pbkdf2Sync, randomBytes, randomInt, randomUUID, sign, timingSafeEqual, verify } from 'node:crypto';
import dgram from 'node:dgram';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { BlockList } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { StringDecoder } from 'node:string_decoder';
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
const enLigne = new Map(); // connexion → téléphone, ou PC à distance (« loin »)
const loin = { actif: false, local: false, erreur: '', box: '', ip: '' }; let invitation = null;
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
// La disposition à l’écran : un bloc affiché ou masqué l’est dans celle-là. Rien : la première, rangée à la racine
const surAir = o => o?.onAir && Array.isArray(o.scenes) ? o.scenes.find(s => s?.id === o.onAir) : null;
const chemin = (o, d) => { const ks = d.split('.'), i = d.endsWith('.on') && Array.isArray(o?.scenes) ? o.scenes.indexOf(surAir(o)) : -1; return i < 0 ? ks : ['scenes', i, ks[0] === 'vert' ? (ks.shift(), 'v') : 'h', ...ks]; };
const scenes = () => [{ id: '', n: String(cfg?.nomLive || 'Principal') }, ...(Array.isArray(cfg?.scenes) ? cfg.scenes : []).filter(s => typeof s?.id === 'string').map(s => ({ id: s.id, n: String(s.n || s.id) }))];
function commande(d, v) {
  if (d === 'onAir' ? scenes().some(s => s.id === v) : (d === 'sound' || BLOCS.includes(d)) && typeof v === 'boolean') {
    if (!cfg) return false;
    const o = structuredClone(cfg), ks = chemin(o, d), nom = ks.pop();
    ks.reduce((x, k) => x[k] ??= {}, o)[nom] = v; o.rev = Date.now();
    enregistrer(o, { [d]: v }); return true;
  }
  if (!Object.hasOwn(COMMANDES, d) || !COMMANDES[d](v)) return false;
  send({ action: { do: d, v: d === 'draw' ? randomUUID() : d === 'count' ? { cmd: v.cmd, v: v.v } : v }, tel: {} }); return true;
}
function etat() {
  const regles = { onAir: cfg?.onAir || '', sound: cfg?.sound !== false };
  for (const b of BLOCS) regles[b] = chemin(cfg, b).reduce((x, k) => x?.[k], cfg) ?? !b.includes('goal');
  const compteurs = [cfg, cfg?.vert, ...(Array.isArray(cfg?.scenes) ? cfg.scenes : []).flatMap(s => [s?.h, s?.v])].flatMap(L => Array.isArray(L?.items) ? L.items : []).filter(i => i?.type === 'count').map(i => ({ cmd: String(i.cmd), nom: String(i.text || i.cmd) }));
  return { regles, scenes: scenes(), sources: sources(), compteurs: compteurs.filter((c, i) => compteurs.findIndex(x => x.cmd === c.cmd) === i) };
}
const direEtat = () => enLigne.forEach((_, s) => s.write(JSON.stringify({ etat: etat() }) + '\n'));

function telephone(s, distant) {
  const defi = randomBytes(32).toString('base64'), trop = setTimeout(() => s.destroy(), 15000);
  let moi = null, tampon = '', n = 0, seconde = 0;
  const dire = o => s.write(JSON.stringify(o) + '\n'), fin = ko => s.end(JSON.stringify({ ko }) + '\n');
  const entrer = t => {
    moi = t; clearTimeout(trop); s.setTimeout(60000, () => s.destroy()); // l’appli donne signe de vie toutes les 15 s
    t.vu = Date.now(); ecrire(TEL_FILE, tel); enLigne.set(s, t); dire({ etat: etat() }); direTel();
  };
  const associer = ({ cle, nom, preuve }) => {
    const c = distant ? invitation : code;
    if (!c || Date.now() > c.fin) return fin('code');
    // Un code court est ralenti exprès ; une invitation a 160 bits de hasard, impossible à deviner
    const k = distant ? c.texte : pbkdf2Sync(c.texte, defi, 200000, 32, 'sha256'), hm = qui => createHmac('sha256', k).update([qui, defi, empreinte(), cle, nom].join('|')).digest();
    const attendu = hm('tel'), recu = Buffer.from(String(preuve), 'base64');
    if (recu.length !== 32 || !timingSafeEqual(attendu, recu)) { if (!distant && ++code.essais >= 5) code = null; direTel(); return fin('code'); }
    // Clé publique P-256, seul format accepté
    const spki = Buffer.from(String(cle), 'base64');
    if (spki.length !== 91 || !spki.toString('hex').startsWith('3059301306072a8648ce3d020106082a8648ce3d03010703420004') || !texte(40)(nom)) return fin('refuse');
    if (distant) invitation = null; else code = null;
    const t = { id: randomBytes(16).toString('hex'), nom, cle, ...(distant && { loin: true, ok: false }) };
    tel.tels.push(t); dire({ id: t.id, preuve: hm('pc').toString('base64') });
    if (!distant) return entrer(t);
    ecrire(TEL_FILE, tel); direTel(); fin('attente'); // la personne devant ce PC doit encore accepter
  };
  const ligne = m => {
    if (!(distant ? porteLoin : porte)) return s.destroy(); // la porte s’est refermée avant qu’il se présente
    if (moi) {
      const t = Math.floor(Date.now() / 1000); if (t !== seconde) { seconde = t; n = 0; }
      if (++n > 20) return s.destroy();
      if (m.do === 'ecran' && !distant) return filmer(s, moi, dire);
      return dire(m.do === 'ping' || commande(m.do, m.v) ? { fait: m.do } : { ko: 'refuse' });
    }
    if (m.cle) return associer(m);
    const t = tel.tels.find(x => x.id === m.id && !!x.loin === !!distant);
    if (!t || !verify('sha256', Buffer.from(['overlay-telephone', defi, empreinte()].join('|')), createPublicKey({ key: Buffer.from(t.cle, 'base64'), format: 'der', type: 'spki' }), Buffer.from(String(m.sig), 'base64'))) return fin('inconnu');
    if (distant && !t.ok) return fin('attente');
    entrer(t);
  };
  const utf8 = new StringDecoder('utf8'); s.on('error', () => {});
  s.on('close', () => { clearTimeout(trop); if (enLigne.delete(s)) direTel(); });
  s.on('data', d => {
    tampon += utf8.write(d);
    for (let i; !s.writableEnded && !s.destroyed && (i = tampon.indexOf('\n')) >= 0;) {
      const l = tampon.slice(0, i); tampon = tampon.slice(i + 1);
      try { ligne(JSON.parse(l)); } catch { s.destroy(); }
    }
    if (tampon.length > 4096) s.destroy();
  });
  dire({ defi });
}

/* ---------- Écran du téléphone : après « ecran », la connexion ne porte plus que des images JPEG, chacune précédée de sa taille sur 4 octets ---------- */
let film = null; const spectateurs = new Set(), MORCEAU = b => Buffer.concat([Buffer.from(`Content-Type: image/jpeg\r\nContent-Length: ${b.length}\r\n\r\n`), b, Buffer.from('\r\n--image\r\n')]);
function filmer(s, t, dire) {
  s.removeAllListeners('data'); enLigne.delete(s); film?.s.destroy();
  const moi = film = { s, t, image: null }; let recu = Buffer.alloc(0);
  s.setTimeout(15000); // l’appli renvoie une image au moins chaque seconde
  s.on('data', d => {
    recu = recu.length ? Buffer.concat([recu, d]) : d;
    for (let n; recu.length >= 4 && film === moi; recu = recu.subarray(4 + n)) {
      n = recu.readUInt32BE(0); if (n < 4 || n > 3e6) return s.destroy(); if (recu.length < 4 + n) return;
      const b = Buffer.from(recu.subarray(4, 4 + n)); if (b.readUInt16BE(0) !== 0xffd8) return s.destroy();
      const premiere = !moi.image; moi.image = b; if (premiere) send({ ecranTel: true });
      const m = MORCEAU(b); spectateurs.forEach(r => { if (!r.writableNeedDrain) r.write(m); }); // un lecteur trop lent saute des images
    }
  });
  s.on('close', () => { if (film !== moi) return; film = null; send({ ecranTel: false }); spectateurs.forEach(r => r.end()); });
  dire({ fait: 'ecran' }); direTel();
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
function fermerTel() { porte?.close(); reperage?.close(); porte = reperage = code = null; film?.s.destroy(); enLigne.forEach((t, s) => { if (!t.loin) s.destroy(); }); }
function ouvrirTel() {
  if (!tel.cert) { certificat(); ecrire(TEL_FILE, tel); }
  porte = tls.createServer({ key: tel.cle, cert: `-----BEGIN CERTIFICATE-----\n${tel.cert}\n-----END CERTIFICATE-----`, minVersion: 'TLSv1.2', handshakeTimeout: 10000 }, s => telephone(s, false));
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
const LETTRES = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans 0, 1, I ni O, qui se confondent
// Appelé par l’éditeur, donc seulement depuis ce PC
async function reglerTel(m) {
  if (m.do === 'activer' && typeof m.on === 'boolean') { if (porte) fermerTel(); tel.actif = m.on; ecrire(TEL_FILE, tel); if (m.on) await ouvrirTel(); }
  else if (m.do === 'code' && porte && tel.tels.filter(t => !t.loin).length < 10) {
    code = { texte: Array.from({ length: 10 }, () => LETTRES[randomInt(32)]).join(''), fin: Date.now() + 120000, essais: 0 };
  }
  else if (m.do === 'retirer') { tel.tels = tel.tels.filter(t => t.id !== m.id); ecrire(TEL_FILE, tel); if (film?.t.id === m.id) film.s.destroy(); enLigne.forEach((t, s) => { if (t.id === m.id) s.destroy(); }); }
  else if (m.do === 'loin' && typeof m.on === 'boolean') { await fermerLoin(); loin.local = m.local === true; if (m.on) await ouvrirLoin(); }
  else if (m.do === 'inviter' && loin.actif && tel.tels.filter(t => t.loin).length < 5) invitation = { texte: Array.from({ length: 32 }, () => LETTRES[randomInt(32)]).join(''), fin: Date.now() + 600000 };
  else if (m.do === 'accepter') { const t = tel.tels.find(x => x.id === m.id && x.loin); if (t) { t.ok = true; ecrire(TEL_FILE, tel); } }
  if (code && Date.now() > code.fin) code = null;
  if (invitation && Date.now() > invitation.fin) invitation = null;
  return {
    actif: !!porte, erreur: telErreur, code: code?.texte, reste: code && Math.ceil((code.fin - Date.now()) / 1000),
    adresses: Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal && maison.check(a.address)).map(a => a.address),
    tels: liste(false),
    loin: { ...loin, port: LOIN_PORT, empreinte: loin.actif ? empreinte() : '', invitation: invitation?.texte, reste: invitation && Math.ceil((invitation.fin - Date.now()) / 1000), gens: liste(true) }
  };
}
const liste = distant => tel.tels.filter(t => !!t.loin === distant).map(({ id, nom, vu, ok }) => ({ id, nom, vu, ok, la: [...enLigne.values()].some(t => t.id === id) }));

/* ---------- À distance : un autre PC, par internet ou sur le même réseau. Même chose dans app/Distance.cs ----------
   Même protocole que le téléphone, sur un autre port, fermé à chaque arrêt du logiciel. En plus :
   - l’invitation contient l’empreinte du certificat : personne ne peut se mettre au milieu ;
   - son secret a 160 bits, sert une fois et dure 10 minutes ;
   - la personne devant ce PC accepte chaque nouvel arrivant.
   Sur le même réseau (« local »), la box n’est pas touchée et toute adresse venue d’internet est refusée. */
const LOIN_PORT = PORT + 2;
let porteLoin = null, boite = null;
async function ouvrirLoin() {
  if (!tel.cert) { certificat(); ecrire(TEL_FILE, tel); }
  const s = tls.createServer({ key: tel.cle, cert: `-----BEGIN CERTIFICATE-----\n${tel.cert}\n-----END CERTIFICATE-----`, minVersion: 'TLSv1.2', handshakeTimeout: 10000 }, x => telephone(x, true)), parIp = new Map();
  s.maxConnections = 20;
  s.prependListener('connection', x => { // une seule adresse ne peut pas prendre toutes les places
    if (loin.local && !maison.check(x.remoteAddress || '0.0.0.0')) return x.destroy();
    const ip = x.remoteAddress, n = (parIp.get(ip) || 0) + 1; parIp.set(ip, n); if (n > 4) x.destroy();
    x.on('close', () => { const r = parIp.get(ip) - 1; if (r) parIp.set(ip, r); else parIp.delete(ip); });
  });
  await new Promise(ok => {
    s.once('error', e => { loin.erreur = e.code === 'EADDRINUSE' ? `Le port ${LOIN_PORT} est pris par un autre logiciel.` : e.message; ok(); });
    s.listen(LOIN_PORT, '0.0.0.0', () => { porteLoin = s; Object.assign(loin, { actif: true, erreur: '', box: loin.local ? 'local' : 'cherche', ip: '' }); ok(); });
  });
  if (porteLoin && !loin.local) upnp().then(b => { if (porteLoin !== s) return b?.fermer(); boite = b; loin.box = b ? 'ok' : 'non'; loin.ip = b?.ip || ''; direTel(); });
}
async function fermerLoin() {
  porteLoin?.close(); porteLoin = invitation = null; loin.actif = false; loin.erreur = '';
  enLigne.forEach((t, s) => { if (t.loin) s.destroy(); });
  const b = boite; boite = null; await b?.fermer();
}
// Demande à la box d’ouvrir le port, puis de le refermer (UPnP). null : elle refuse, il faut le faire à la main
async function upnp() {
  try {
    const url = process.env.OVERLAY_BOX || await new Promise((ok, ko) => {
      const u = dgram.createSocket('udp4').on('error', ko), fin = setTimeout(() => { u.close(); ko(new Error('pas de réponse')); }, 4000);
      u.on('message', (m, de) => { const l = /^location:\s*(http:\/\/([\d.]+)\S*)/im.exec(m); if (l && l[2] === de.address && maison.check(l[2])) { clearTimeout(fin); u.close(); ok(l[1]); } });
      for (const st of ['InternetGatewayDevice:1', 'InternetGatewayDevice:2']) u.send(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:${st}\r\n\r\n`, 1900, '239.255.255.250');
    });
    const lire = async (u, o) => { const r = await fetch(u, { ...o, redirect: 'error', signal: AbortSignal.timeout(5000) }), t = await r.text(); if (!r.ok) throw new Error(t); return t; };
    const s = /<serviceType>(urn:schemas-upnp-org:service:WAN(?:IP|PPP)Connection:\d)<\/serviceType>[\s\S]*?<controlURL>\s*([^<\s]+)/.exec(await lire(url)), but = new URL(s[2], url);
    if (but.host !== new URL(url).host) return null;
    const dire = (a, corps = '') => lire(but, { method: 'POST', headers: { 'content-type': 'text/xml; charset="utf-8"', soapaction: `"${s[1]}#${a}"` }, body: `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${a} xmlns:u="${s[1]}">${corps}</u:${a}></s:Body></s:Envelope>` });
    const moi = await new Promise((ok, ko) => { const u = dgram.createSocket('udp4').on('error', ko); u.connect(1900, but.hostname, () => { ok(u.address().address); u.close(); }); });
    const qui = `<NewRemoteHost></NewRemoteHost><NewExternalPort>${LOIN_PORT}</NewExternalPort><NewProtocol>TCP</NewProtocol>`;
    const ouvrir = d => dire('AddPortMapping', `${qui}<NewInternalPort>${LOIN_PORT}</NewInternalPort><NewInternalClient>${moi}</NewInternalClient><NewEnabled>1</NewEnabled><NewPortMappingDescription>Overlay Twitch</NewPortMappingDescription><NewLeaseDuration>${d}</NewLeaseDuration>`);
    await ouvrir(43200).catch(() => ouvrir(0)); // refermé tout seul après 12 h, si la box sait le faire
    const ip = /<NewExternalIPAddress>([\d.]+)</.exec(await dire('GetExternalIPAddress'))?.[1] || '';
    return { ip, fermer: () => dire('DeletePortMapping', qui).catch(() => {}) };
  } catch { return null; }
}
for (const x of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(x, async () => { await fermerLoin(); process.exit(0); });

/* ---------- Contrôler l’overlay de quelqu’un d’autre ---------- */
const VERS_FILE = join(dirname(FILE), 'distance.json');
let vers = null, prise = null, relance = 0, vue = { phase: '', etat: null };
if (existsSync(VERS_FILE)) try { vers = JSON.parse(readFileSync(VERS_FILE, 'utf8')); } catch {} // illisible : il faudra une nouvelle invitation
const montrer = (phase, etat = null) => { vue = { phase, etat }; send({ distance: 1 }); };
function quitter(phase = '') { clearTimeout(relance); const p = prise; prise = vers = null; p?.destroy(); if (existsSync(VERS_FILE)) rmSync(VERS_FILE); montrer(phase); }
function relier() {
  clearTimeout(relance); let t = '', signe;
  const v = vers, s = prise = tls.connect({ host: v.hote, port: v.port, rejectUnauthorized: false, minVersion: 'TLSv1.2', timeout: 40000 }); // certificat vérifié juste après, par son empreinte
  const dire = o => s.write(JSON.stringify(o) + '\n'), cle = createPrivateKey({ key: Buffer.from(v.cle, 'base64'), format: 'der', type: 'pkcs8' }), pub = createPublicKey(cle).export({ type: 'spki', format: 'der' }).toString('base64');
  let hm;
  s.on('error', () => {}); s.on('timeout', () => s.destroy());
  s.on('secureConnect', () => {
    if (createHash('sha256').update(s.getPeerCertificate().raw).digest('hex') !== v.empreinte) return s.destroy();
    signe = setInterval(() => dire({ do: 'ping' }), 15000); s.setEncoding('utf8');
    s.on('data', d => { t += d; if (t.length > 65536) return s.destroy(); const l = t.split('\n'); t = l.pop(); try { l.forEach(x => { if (prise === s) recu(JSON.parse(x)); }); } catch { s.destroy(); } });
  });
  s.on('close', () => { clearInterval(signe); if (prise !== s) return; if (vue.phase !== 'attente') montrer('coupe'); relance = setTimeout(relier, 3000); });
  const recu = m => {
    if (m.defi && v.id) return dire({ id: v.id, sig: sign('sha256', Buffer.from(['overlay-telephone', m.defi, v.empreinte].join('|')), cle).toString('base64') });
    if (m.defi) { hm = qui => createHmac('sha256', v.secret).update([qui, m.defi, v.empreinte, pub, v.nom].join('|')).digest('base64'); return dire({ cle: pub, nom: v.nom, preuve: hm('tel') }); }
    if (m.id) { if (!hm || m.preuve !== hm('pc')) return quitter('code'); v.id = m.id; delete v.secret; return ecrire(VERS_FILE, v); }
    if (m.ko === 'attente') return montrer('attente');
    if (m.ko && vue.phase !== 'relie') return quitter(m.ko);
    if (m.etat) montrer('relie', m.etat);
  };
}
function distance(m) {
  const l = m.do === 'rejoindre' && /^overlay~([\w.-]{1,100}):(\d{1,5})~([a-f0-9]{64})~([2-9A-HJ-NP-Z]{32})$/.exec(String(m.lien).trim());
  if (l && texte(40)(m.nom) && +l[2] < 65536) {
    quitter(); vers = { hote: l[1], port: +l[2], empreinte: l[3], secret: l[4], nom: m.nom.trim(), cle: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') };
    montrer('cherche'); relier();
  } else if (m.do === 'rejoindre') return { ...vue, erreur: 'lien' };
  else if (m.do === 'quitter') quitter();
  else if (m.do === 'commande' && vue.phase === 'relie') prise.write(JSON.stringify({ do: m.quoi, v: m.v }) + '\n');
  return vue;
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
    return r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' }).end(html);
  }
  const img = q.method === 'GET' && path.startsWith('/pochette/') && pochettes.get(path.slice(10));
  if (img) return r.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }).end(img);
  if (q.method === 'GET' && path === '/ecran-telephone') {
    if (!film?.image || (q.headers['sec-fetch-site'] || 'same-origin') !== 'same-origin') return end(404); // un autre site n’a rien à voir ici
    r.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=image', 'cache-control': 'no-store' }); r.write('--image\r\n'); r.write(MORCEAU(film.image)); spectateurs.add(r); r.on('close', () => spectateurs.delete(r)); return;
  }
  const nom = q.method === 'GET' && /^\/fichier\/([a-f0-9]{32}\.(\w+))$/.exec(path);
  if (nom && TYPES[nom[2]] && existsSync(join(FICHIERS, nom[1]))) return r.writeHead(200, { 'content-type': TYPES[nom[2]], 'x-content-type-options': 'nosniff', 'cache-control': 'max-age=31536000' }).end(readFileSync(join(FICHIERS, nom[1])));
  if (q.method !== 'POST' || !['/reglages', '/action', '/fichier', '/telephone', '/distance'].includes(path)) return end(404);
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
    if (path === '/distance') return end(200, JSON.stringify(distance(body)));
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
  if (film?.image) s.write(frame({ ecranTel: true }));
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
  openPage(); ecouterMusique(); if (tel.actif) ouvrirTel(); if (vers?.id) relier();
});
