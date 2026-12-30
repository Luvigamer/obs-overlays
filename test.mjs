// Test complet dans un vrai Chrome, sans dépendance : node test.mjs
// Le chat Twitch, les API et OBS sont simulés. Chrome ailleurs : CHROME=/chemin node test.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash, createHmac, generateKeyPairSync, pbkdf2Sync, sign } from 'node:crypto';
import dgram from 'node:dgram';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const page = readFileSync(new URL('./index.html', import.meta.url));
const site = http.createServer((q, r) => r.setHeader('content-type', 'text/html; charset=utf-8').end(page));
await new Promise(r => site.listen(0, '127.0.0.1', r));
const HOME = `http://127.0.0.1:${site.address().port}/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, ko) => t = setTimeout(() => ko(new Error('Trop long : ' + what)), ms))]).finally(() => clearTimeout(t)); };
// Un fichier lu pendant que le serveur l’écrit est refusé par Windows : on réessaie
const waitFor = async (f, what) => { for (let i = 0; i < 300; i++) { try { if (await f()) return; } catch (e) { if (!/EBUSY|EPERM|ENOENT|JSON/.test(e)) throw e; } await sleep(60); } throw new Error('Jamais arrivé : ' + what); };
const enc = o => Buffer.from(JSON.stringify(o)).toString('base64');
const dec = url => JSON.parse(Buffer.from(url.split('#')[1], 'base64').toString());

/* ---------- Faux OBS : protocole obs-websocket 5 ---------- */
const sha = s => createHash('sha256').update(s).digest('base64');
async function fakeOBS({ pass = 'secret', inputs = {} } = {}) {
  const obs = { inputs, scenes: ['Jeu'], events: [] }, socks = [];
  const srv = http.createServer().on('upgrade', (q, s) => {
    socks.push(s); s.on('error', () => {});
    s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '
      + createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    const frame = (op, body) => {
      const n = body.length, h = n < 126 ? Buffer.from([128 | op, n]) : Buffer.from([128 | op, 126, n >> 8, n & 255]);
      s.write(Buffer.concat([h, body]));
    };
    const send = (op, d) => frame(1, Buffer.from(JSON.stringify({ op, d })));
    let buf = Buffer.alloc(0);
    s.on('data', c => {
      buf = Buffer.concat([buf, c]);
      for (;;) {
        if (buf.length < 6) return;
        let n = buf[1] & 127, o = 2;
        if (n === 126) { n = buf.readUInt16BE(2); o = 4; }
        if (buf.length < o + 4 + n) return;
        const mask = buf.subarray(o, o + 4), body = Buffer.from(buf.subarray(o + 4, o + 4 + n)).map((b, i) => b ^ mask[i % 4]), op = buf[0] & 15;
        buf = buf.subarray(o + 4 + n);
        if (op === 1) onMsg(JSON.parse(body.toString()));
      }
    });
    const onMsg = ({ op, d }) => {
      if (op === 1) {
        if (d.authentication !== sha(sha(pass + 'sel') + 'defi')) { frame(8, Buffer.from([4009 >> 8, 4009 & 255])); return; }
        return send(2, { negotiatedRpcVersion: 1 });
      }
      const { requestType: t, requestId, requestData: a } = d, ok = responseData => send(7, { requestType: t, requestId, requestStatus: { result: true, code: 100 }, responseData });
      const ko = code => send(7, { requestType: t, requestId, requestStatus: { result: false, code, comment: 'erreur ' + code } });
      if (t === 'GetInputList') ok({ inputs: Object.keys(obs.inputs).map(inputName => ({ inputName })) });
      else if (t === 'GetInputSettings') ok({ inputSettings: { url: obs.inputs[a.inputName] } });
      else if (t === 'SetInputSettings') { obs.inputs[a.inputName] = a.inputSettings.url; ok({}); }
      else if (t === 'GetCurrentProgramScene') ok({ sceneName: 'Jeu' });
      else if (t === 'CreateScene') obs.scenes.includes(a.sceneName) ? ko(601) : (obs.scenes.push(a.sceneName), ok({}));
      else if (t === 'CreateInput') obs.inputs[a.inputName] ? ko(601) : (obs.inputs[a.inputName] = a.inputSettings.url, ok({}));
      else if (t === 'CallVendorRequest') { obs.events.push(a.requestData); ok({}); }
      else ko(204);
    };
    send(0, { rpcVersion: 1, authentication: { salt: 'sel', challenge: 'defi' } });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  obs.port = srv.address().port;
  obs.stop = () => { socks.forEach(s => s.destroy()); srv.close(); };
  return obs;
}

/* ---------- Chrome piloté par son protocole de débogage ---------- */
const exe = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
if (!exe) throw new Error('Chrome introuvable : indique son chemin dans la variable CHROME');
const dir = mkdtempSync(join(tmpdir(), 'ovl-'));
const chrome = spawn(exe, ['--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--window-size=1600,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, ko) => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); }); chrome.on('exit', () => ko(new Error('Chrome s’est fermé'))); });
const cdp = new WebSocket(wsUrl), calls = new Map(), errors = [];
let callId = 0;
await new Promise(r => cdp.onopen = r);
cdp.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) { const c = calls.get(m.id); calls.delete(m.id); m.error ? c.ko(new Error(m.error.message)) : c.ok(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
const call = (method, params = {}, sessionId) => new Promise((ok, ko) => { const id = ++callId; calls.set(id, { ok, ko }); cdp.send(JSON.stringify({ id, method, params, sessionId })); });

// Faux Twitch : window.irc(ligne) fait arriver un message ; les API d’emotes renvoient une seule emote
const STUB = `(() => {
  const Real = WebSocket;
  window.WebSocket = function (u) {
    // Faux Kick : window.fauxKick(événement, données, canal). Faux « autre site » : window.site(message)
    if (u.includes('pusher.com')) {
      const s = { readyState: 1, close() {}, send: m => (window.kickDit ||= []).push(JSON.parse(m)) }, recoit = (event, data, channel) => s.onmessage({ data: JSON.stringify({ event, channel, data: JSON.stringify(data) }) });
      window.fauxKick = recoit; window.kickFin = () => s.onclose(); window.kickN = (window.kickN || 0) + 1; setTimeout(() => recoit('pusher:connection_established', {}));
      return s;
    }
    if (u.includes('site.test')) { const s = { close() {} }; window.siteUrl = u; window.site = m => s.onmessage({ data: JSON.stringify(m) }); setTimeout(() => s.onopen()); return s; }
    if (!u.includes('twitch.tv')) return new Real(u);
    const s = { readyState: 1, send() {}, close() {} };
    if (u.includes('irc')) { window.irc = l => s.onmessage({ data: l + '\\r\\n' }); setTimeout(() => s.onopen()); }
    return s;
  };
  const real = fetch;
  window.fetch = async (u, o) => {
    if (/^(http:\\/\\/127|\\/)/.test(u)) return real(u, o);
    if (String(u).includes('kick.com/api')) { window.kickUrl = u; return { ok: true, status: 200, json: async () => ({ id: 5, slug: 'moi', followers_count: 1234, user: { username: 'Moi' }, chatroom: { id: 9 }, livestream: { id: 1, viewer_count: 77, start_time: '2026-12-27 10:00:00', categories: [{ name: 'Minecraft' }] } }) }; }
    if (String(u).includes('oauth2/validate')) return { ok: true, status: 200, json: async () => ({ user_id: '42', login: 'ma_chaine', client_id: 'ID', expires_in: 864000 }) };
    const j = String(u).includes('7tv.io/v3/users') ? { emote_set: { emotes: [{ id: 'abc', name: 'pepeJAM' }] } } : null;
    return { ok: !!j, status: j ? 200 : 404, json: async () => j };
  };
})();`;
async function context() {
  const { browserContextId } = await call('Target.createBrowserContext');
  return async (url, store = {}) => {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const c = (m, p) => call(m, p, sessionId);
    await c('Runtime.enable'); await c('Page.enable'); await c('Network.enable');
    await c('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await c('Network.setBlockedURLs', { urls: ['*fonts.g*', '*jtvnw*', '*7tv.app*'] }); // aucun accès à internet pendant le test
    await c('Page.addScriptToEvaluateOnNewDocument', { source: STUB + `if (!localStorage.posed) { localStorage.posed = 1; Object.entries(${JSON.stringify(store)}).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }` });
    const js = async x => {
      const r = await c('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(x + ' : ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    };
    const until = async (x, what = x) => { for (let i = 0; i < 250; i++) { if (await js(x).catch(() => false)) return; await sleep(80); } throw new Error('Jamais arrivé : ' + what); };
    const go = async u => { await c('Page.navigate', { url: u }); await until('document.readyState === "complete" && !!(window.irc || window.fauxKick || window.site) | !document.querySelector("#channel")?.value & document.querySelector("#deck")?.children.length > 0', 'chargement'); await sleep(150); };
    const click = s => js(`document.querySelector(${JSON.stringify(s)}).click()`);
    const type = (s, v) => js(`{ const e = document.querySelector(${JSON.stringify(s)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }`);
    const text = s => js(`document.querySelector(${JSON.stringify(s)}).textContent`);
    if (url) await go(url);
    return { js, until, go, click, type, text, c };
  };
}
// Des réglages d’avant la 2.9 : ses trois écrans deviennent des dispositions
const TROIS = { screens: { debut: { title: 'On arrive' }, pause: { title: 'Je mange' }, fin: { title: 'Salut' } } }, avecTrois = (f, plus) => writeFileSync(f, JSON.stringify({ ...TROIS, ...plus }));
// Un vrai clic au milieu d’un bloc de l’aperçu
const viser = async (p, sel) => { const [x, y] = await p.js(`(r => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector('${sel}').getBoundingClientRect())`); for (const type of ['mousePressed', 'mouseReleased']) await p.c('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1 }); await sleep(80); };
const oui = async p => { await p.until(`document.querySelector('#question').open`, 'question posée'); await p.click('#questionOui'); };
const CS = process.platform === 'win32' || !!process.env.SERVEUR_CS; // SERVEUR_CS : le serveur C# déjà compilé, pour l’essayer avec Mono
const cfgOf = p => p.js(`JSON.parse(localStorage.getItem('ovl.cfg.v1'))`);
const say = (user, text, tags = '') => `@badges=${tags.includes('mod') ? 'moderator/1' : ''};display-name=${user};id=${user}1;color=#ff0000 :${user.toLowerCase()}!u@u PRIVMSG #ma_chaine :${text}`;
const irc = (p, l) => p.js(`irc(${JSON.stringify(l)})`);

async function lancer(kind, port, file, env = {}) {
  const here = x => fileURLToPath(new URL(x, import.meta.url)), ps = `Add-Type -ReferencedAssemblies System.Core, System.Web.Extensions, System.Security -Path '${here('./app/Serveur.cs')}', '${here('./app/Telephone.cs')}', '${here('./app/Distance.cs')}'; $s = New-Object Serveur ${port}, '${file}', ([IO.File]::ReadAllText('${here('./index.html')}')), 'test'; $s.Demarrer(); $s.Pochette('abc', [byte[]](1, 2, 3)); $s.Musique('[{"app":"Lecteur.exe","titre":"Titre PC","artiste":"Artiste","joue":true,"img":"abc","duree":100000,"pos":50000}]'); 'pret'; [Threading.Thread]::Sleep(-1)`;
  const s = spawn(...(kind === 'cs' && process.env.SERVEUR_CS ? ['mono', [process.env.SERVEUR_CS, port, file, here('./index.html')]] : kind === 'cs' ? ['powershell', ['-NoProfile', '-Command', ps]] : [process.execPath, [here('./serveur.mjs')]]), { env: { ...process.env, OVERLAY_PORT: port, OVERLAY_FICHIER: file, OVERLAY_SANS_PAGE: '1', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { s.stdout.once('data', ok); s.once('exit', () => ko(new Error('serveur arrêté'))); }); return s;
}

/* ---------- Faux téléphone : même protocole que l’appli Android ---------- */
async function joindre(port, plus = 1) {
  const s = tls.connect({ host: '127.0.0.1', port: port + plus, rejectUnauthorized: false }), file = []; let t = '', reveil = () => {}, clos = false;
  s.setEncoding('utf8'); s.on('error', () => {}); s.on('close', () => { clos = true; reveil(); });
  s.on('data', d => { t += d; const l = t.split('\n'); t = l.pop(); file.push(...l.map(x => JSON.parse(x))); reveil(); });
  const lire = async () => { while (!file.length && !clos) await within(new Promise(r => reveil = r), 10000, 'réponse au téléphone'); return file.shift() ?? null; };
  const jusqua = async cle => { for (let m; (m = await lire());) if (cle in m) return m; return null; };
  const { defi } = await lire() || {}, empreinte = defi && createHash('sha256').update(s.getPeerCertificate().raw).digest('hex');
  return { s, defi, empreinte, lire, jusqua, dire: o => s.write(JSON.stringify(o) + '\n'), chiffre: s.getCipher()?.name };
}
const CLES = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
async function associer(port, code, { publicKey }, nom = 'Téléphone de test') {
  const p = await joindre(port), cle = publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), k = pbkdf2Sync(code, p.defi, 200000, 32, 'sha256');
  const hm = qui => createHmac('sha256', k).update([qui, p.defi, p.empreinte, cle, nom].join('|')).digest('base64');
  p.dire({ cle, nom, preuve: hm('tel') }); const r = await p.lire();
  if (r.id) assert.equal(r.preuve, hm('pc'), 'le PC prouve qu’il connaît le code');
  return { ...p, ...r };
}
async function revenir(port, id, { privateKey }, defi) {
  const p = await joindre(port);
  p.dire({ id, sig: sign('sha256', Buffer.from(['overlay-telephone', defi || p.defi, p.empreinte].join('|')), privateKey).toString('base64') });
  return { ...p, r: await p.lire() };
}
const QR = /^function qr\([\s\S]*?^}/m.exec(readFileSync(new URL('./index.html', import.meta.url), 'utf8'))[0];
async function telephone(kind) {
  const port = 27000 + Math.floor(Math.random() * 4000), home = `http://localhost:${port}`, file = join(dir, kind + '-tel', 'reglages.json');
  mkdirSync(join(dir, kind + '-tel')); avecTrois(file); let srv = await lancer(kind, port, file);
  try {
    const open = await context(), e = await open(home + '/');
    // Fermé tant qu’on ne l’a pas demandé
    assert.equal((await joindre(port)).defi, undefined, 'porte fermée par défaut');
    const moi = CLES(), pirate = CLES();
    await e.click('#telOn'); await e.until(`!document.querySelector('#telPlus').hidden`);
    assert.equal((await associer(port, 'AAAAAAAAAA', pirate)).ko, 'code', 'aucun code affiché');
    await e.type('#channel', 'ma_chaine'); await e.type('[data-b=clientId]', 'SECRET-TWITCH'); await waitFor(() => readFileSync(file, 'utf8').includes('SECRET-TWITCH'), 'réglages');
    const o = await open(home + '/?overlay=1');
    const code = async () => { await e.js(`document.querySelector('#telTexte').textContent = ''`); await e.click('#telCode'); await e.until(`document.querySelector('#telTexte').textContent`); return (await e.text('#telTexte')).replace('-', ''); };
    const lireQr = `document.querySelector('#telQr').getAttribute('d')`;
    // Repérage sur le Wi-Fi : une réponse qui ne dit rien du PC
    const u = dgram.createSocket('udp4'), rep = new Promise(r => u.once('message', m => r(m.toString()))); u.send('overlay-twitch?', port + 1, '127.0.0.1');
    assert.equal(await within(rep, 5000, 'repérage'), 'overlay-twitch!'); u.close();
    // Mauvais code, code déjà utilisé, cinq erreurs
    let c = await code(); assert.match(c, /^[2-9A-HJ-NP-Z]{10}$/);
    assert.ok(await e.js(`document.querySelector('#telIp').textContent === 'pas de réseau' || ${lireQr} === (${QR})(['OVERLAY-TWITCH:${c}', ...document.querySelector('#telIp').textContent.split(' ou ').slice(0, 5)].join(':'))`), 'QR code : le code affiché et l’adresse du PC');
    assert.equal(createHash('sha256').update(await e.js(`(${QR})('OVERLAY-TWITCH:ABCDE23456:192.168.1.20')`)).digest('hex').slice(0, 16), 'ea05a07ee5bf7095', 'dessin vérifié avec un vrai lecteur (ZXing)');
    assert.equal((await associer(port, 'AAAAAAAAAA', pirate)).ko, 'code');
    let p = await associer(port, c, moi); assert.match(p.id, /^[a-f0-9]{32}$/); assert.match(p.chiffre, /^(ECDHE|TLS_)/, 'une clé neuve à chaque connexion');
    assert.equal((await associer(port, c, pirate)).ko, 'code', 'code à usage unique');
    c = await code(); for (let i = 0; i < 5; i++) assert.equal((await associer(port, 'AAAAAAAAAA', pirate)).ko, 'code');
    assert.equal((await associer(port, c, pirate)).ko, 'code', 'cinq erreurs annulent le code');
    const { etat } = await p.jusqua('etat'); assert.deepEqual([etat.regles.onAir, etat.regles['chat.on'], etat.regles['goal.on'], etat.sources], ['', true, false, 1]);
    assert.deepEqual(etat.scenes.map(s => s.id + ':' + s.n), [':Principal', 'debut:Début', 'pause:Pause', 'fin:Fin']);
    assert.doesNotMatch(JSON.stringify(etat), /SECRET|ma_chaine/, 'aucun compte envoyé au téléphone');
    await e.until(`document.querySelector('#tels').textContent.includes('Téléphone de test') && document.querySelector('#tels').textContent.includes('relié')`);
    // Commandes : l’overlay suit, et l’éditeur ouvert ne les efface pas
    const faire = async (d, v) => { await sleep(60); /* sous la limite de 20 par seconde */ p.dire({ do: d, v }); for (let m; (m = await p.lire());) if (m.fait || m.ko) return m.fait === d; };
    const ecran = `getComputedStyle(document.querySelector('#screen')).display === 'block'`;
    assert.equal(await faire('onAir', 'pause'), true); await o.until(ecran); await e.until(`document.querySelector('[data-air=pause]').getAttribute('aria-pressed') === 'true'`);
    assert.equal(await faire('chat.on', false), true); await o.until(`getComputedStyle(document.querySelector('#chat')).display === 'none'`);
    await sleep(700); await e.type('[data-b=hold]', '9'); await waitFor(() => JSON.parse(readFileSync(file, 'utf8')).hold === 9, 'réglage du PC');
    const g = JSON.parse(readFileSync(file, 'utf8')); assert.deepEqual([g.onAir, g.chat.on, g.scenes[1].h.chat.on, g.scenes[1].v.chat.on, g.scenes[0].h.chat.on, g.clientId], ['pause', true, false, true, true, 'SECRET-TWITCH'], 'seule la disposition à l’écran change');
    assert.equal(await faire('onAir', ''), true); await o.until('!(' + ecran + ')');
    assert.equal(await faire('test', 'raid'), true); await o.until(`document.querySelector('#island').classList.contains('on')`);
    assert.equal(await faire('poll', 'Pizza ? | Oui | Non'), true); await o.until(`document.querySelector('#poll .q').textContent === 'Pizza ?'`);
    assert.equal(await faire('count', { cmd: 'mort', v: '+1' }), true); await o.until(`Object.values(localStorage).some(x => x.includes('"mort":1'))`);
    for (const [d, v] of [['clientId', 'x'], ['channel', 'pirate'], ['token'], ['alert', { title: 'x' }], ['chat.on', 'oui'], ['onAir', 'x'], ['constructor'], ['__proto__.x', true], ['test', 'toString'], ['cd', -1], ['cd', 1.5], ['poll', 'x'.repeat(301)], ['count', { cmd: 'a b', v: '+1' }], ['count', { cmd: 'mort', v: '=999' }], ['desinstaller'], [{}], [null]])
      assert.equal(await faire(d, v), false, 'refusé : ' + d);
    // Écran du téléphone : des images JPEG, relayées à la source et retirées à la fin
    const film = await revenir(port, (await e.js(`fetch('/telephone', { method: 'POST', body: '{"do":"etat"}' }).then(r => r.json())`)).tels[0].id, moi); film.dire({ do: 'ecran' }); await film.jusqua('fait');
    await e.click('[data-add=tel]');
    const img = Buffer.from(await e.js(`(() => { const c = document.createElement('canvas'); c.width = 90; c.height = 160; c.getContext('2d').fillRect(0, 0, 90, 160); return c.toDataURL('image/jpeg').split(',')[1]; })()`), 'base64'), taille = Buffer.alloc(4); taille.writeUInt32BE(img.length);
    const tourne = setInterval(() => { film.s.write(taille.subarray(0, 3)); film.s.write(Buffer.concat([taille.subarray(3), img])); }, 200); // coupé n’importe où
    try { await o.until(`document.querySelector('.tel img')?.naturalWidth === 90`, 'écran du téléphone dans OBS'); } finally { clearInterval(tourne); }
    const vol = await new Promise(ok => http.get({ host: '127.0.0.1', port, path: '/ecran-telephone', headers: { host: 'localhost:' + port, 'sec-fetch-site': 'cross-site' } }, r => { r.destroy(); ok(r.statusCode); })); assert.equal(vol, 404, 'un autre site ne le voit pas');
    film.s.destroy(); await o.until(`!document.querySelector('.tel img')`, 'retiré quand le téléphone arrête');
    // Retour avec la clé du téléphone ; sans elle, ou avec une ancienne signature, rien
    const vieux = p.defi; p.s.destroy();
    p = await revenir(port, p.id && (await e.js(`fetch('/telephone', { method: 'POST', body: '{"do":"etat"}' }).then(r => r.json())`)).tels[0].id, moi); assert.ok(p.r.etat);
    const id = (await e.js(`fetch('/telephone', { method: 'POST', body: '{"do":"etat"}' }).then(r => r.json())`)).tels[0].id;
    assert.equal((await revenir(port, id, pirate)).r.ko, 'inconnu'); assert.equal((await revenir(port, id, moi, vieux)).r.ko, 'inconnu'); assert.equal((await revenir(port, 'x', moi)).r.ko, 'inconnu');
    const brut = async t => { const q = await joindre(port); q.s.write(t); return q.lire(); };
    assert.notEqual((await brut('{"do":"onAir","v":"fin"}\n'))?.fait, 'onAir', 'aucune commande avant de se présenter');
    assert.equal(await brut('x'.repeat(9000)), null); assert.equal(await brut('pas du json\n'), null); assert.equal(await brut('null\n'), null);
    for (let i = 0; i < 60; i++) p.dire({ do: 'ping' }); let n = 0; while ((await p.lire())) n++; assert.ok(n < 60, 'trop de messages : coupé');
    // Le PC redémarre : toujours associé, même certificat
    srv.kill(); await new Promise(r => srv.once('exit', r)); srv = await lancer(kind, port, file);
    for (let i = 0; i < 50 && !(await joindre(port)).defi; i++) await sleep(100);
    const p2 = await revenir(port, id, moi); assert.ok(p2.r.etat); assert.equal(p2.empreinte, p.empreinte);
    // Retiré : coupé tout de suite, et pour de bon
    await e.until(`document.querySelector('#tels').textContent.includes('relié')`); await e.click('#tels button'); await oui(e); while (await p2.lire()); 
    assert.equal((await revenir(port, id, moi)).r.ko, 'inconnu');
    // Un site ouvert sur le PC ne peut ni l’activer ni lire le code
    const st = await new Promise(ok => http.request({ host: '127.0.0.1', port, path: '/telephone', method: 'POST', headers: { host: 'localhost:' + port, origin: 'https://pirate.fr', 'content-length': 13 } }, r => { r.resume(); ok(r.statusCode); }).end('{"do":"code"}')); assert.equal(st, 403);
    await e.click('#telOn'); await e.until(`document.querySelector('#telPlus').hidden`); assert.equal((await joindre(port)).defi, undefined, 'désactivé : porte fermée');
  } finally { srv.kill(); }
}

/* ---------- Contrôle par internet : « hote » laisse entrer, « invite » pilote ---------- */
async function distance(hote, invite) {
  const a = 31000 + Math.floor(Math.random() * 1500) * 6, b = a + 3, fa = join(dir, hote + invite + '-hote', 'reglages.json'), fb = join(dir, hote + invite + '-invite', 'reglages.json');
  for (const f of [fa, fb]) mkdirSync(join(f, '..')); avecTrois(fa);
  // Fausse box : note les ports qu’on lui demande d’ouvrir et de fermer. Elle refuse une durée, comme certaines vraies
  const box = [], xml = http.createServer((q, r) => {
    let t = ''; q.on('data', d => t += d).on('end', () => {
      if (q.method === 'GET') return r.end('<root><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl</controlURL></service></root>');
      const quoi = /#(\w+)/.exec(q.headers.soapaction)[1], n = +/<NewExternalPort>(\d+)/.exec(t)?.[1], duree = /<NewLeaseDuration>(\d+)/.exec(t)?.[1];
      if (duree > 0) return r.writeHead(500).end();
      box.push([quoi, n, /<NewInternalClient>([\d.]+)/.exec(t)?.[1]]); r.end(quoi === 'GetExternalIPAddress' ? '<NewExternalIPAddress>8.8.4.4</NewExternalIPAddress>' : '');
    });
  });
  await new Promise(r => xml.listen(0, '127.0.0.1', r));
  const env = { OVERLAY_BOX: `http://127.0.0.1:${xml.address().port}/box.xml` };
  let srvA, srvB;
  try {
    [srvA, srvB] = await Promise.all([lancer(hote, a, fa, env), lancer(invite, b, fb, env)]);
    const open = await context(), A = await open(`http://localhost:${a}/`), B = await (await context())(`http://localhost:${b}/`);
    const post = (p, route, m) => p.js(`fetch('/${route}', { method: 'POST', body: ${JSON.stringify(JSON.stringify(m))} }).then(r => r.json())`), loin = async m => (await post(A, 'telephone', m)).loin, phase = async () => (await post(B, 'distance', { do: 'etat' })).phase;
    await A.type('#channel', 'ma_chaine'); await A.type('[data-b=clientId]', 'SECRET-TWITCH'); await waitFor(() => existsSync(fa) && readFileSync(fa, 'utf8').includes('SECRET-TWITCH'), 'réglages');
    const o = await open(`http://localhost:${a}/?overlay=1`);
    assert.equal((await joindre(a, 2)).defi, undefined, 'fermé par défaut');
    assert.equal((await loin({ do: 'inviter' })).invitation ?? null, null, 'pas d’invitation tant que c’est fermé');
    // Même réseau : la box n’est pas touchée
    await A.click('#loinOn'); await A.until(`document.querySelector('#loinBox').textContent.includes('réseau')`); assert.equal((await loin({ do: 'etat' })).local, true); assert.ok((await joindre(a, 2)).defi); assert.equal(box.length, 0);
    await A.click('#loinOn'); await A.until(`document.querySelector('#loinPlus').hidden`); await A.type('#loinOu', 'net');
    await A.click('#loinOn'); await A.until(`document.querySelector('#loinBox').textContent === 'Ta box a ouvert le port.' && document.querySelector('#loinIp').value === '8.8.4.4'`);
    assert.deepEqual(box.map(x => x.slice(0, 2)), [['AddPortMapping', a + 2], ['GetExternalIPAddress', NaN]]); assert.equal(box[0][2], '127.0.0.1');
    await A.click('#loinInviter'); await A.until(`!document.querySelector('#loinCopier').hidden`);
    const l = await loin({ do: 'etat' }); assert.match(l.invitation, /^[2-9A-HJ-NP-Z]{32}$/); assert.match(l.empreinte, /^[a-f0-9]{64}$/);
    const lien = (x = {}) => `overlay~127.0.0.1:${a + 2}~${x.empreinte || l.empreinte}~${x.invitation || l.invitation}`;
    // Mauvais secret : l’invitation reste bonne, mais rien ne passe. Une clé de téléphone n’ouvre pas cette porte
    const pirate = CLES(), sonner = async (secret, cles, nom = 'Pirate') => {
      const p = await joindre(a, 2), cle = cles.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), hm = q => createHmac('sha256', secret).update([q, p.defi, p.empreinte, cle, nom].join('|')).digest('base64');
      p.dire({ cle, nom, preuve: hm('tel') }); const r = await p.lire(); p.s.destroy(); return r;
    };
    assert.equal((await sonner('A'.repeat(32), pirate)).ko, 'code');
    const muet = await joindre(a, 2); muet.dire({ do: 'onAir', v: 'fin' }); assert.notEqual((await muet.lire())?.fait, 'onAir', 'aucune commande avant de se présenter'); muet.s.destroy();
    // Quelqu’un se met au milieu : le certificat n’est pas celui de l’invitation, rien n’est envoyé
    assert.equal((await post(B, 'distance', { do: 'rejoindre', nom: 'Léo', lien: 'n’importe quoi' })).erreur, 'lien');
    await post(B, 'distance', { do: 'rejoindre', nom: 'Léo', lien: lien({ empreinte: '0'.repeat(64) }) }); await waitFor(async () => await phase() === 'coupe', 'mauvais certificat refusé');
    assert.equal((await loin({ do: 'etat' })).gens.length, 0); await post(B, 'distance', { do: 'quitter' });
    // Bonne invitation, depuis la vraie page : il faut encore être accepté
    await B.type('#versNom', 'Léo'); await B.type('#versLien', lien()); await B.click('#versGo');
    await B.until(`document.querySelector('#versEtat').textContent.startsWith('En attente')`); await A.until(`document.querySelector('#loinGens').textContent.includes('Léo') && document.querySelector('#loinGens').textContent.includes('demande à entrer')`);
    assert.equal(await B.js(`document.querySelector('#versLien').value`), '', 'l’invitation ne reste pas à l’écran');
    assert.equal((await sonner(l.invitation, pirate)).ko, 'code', 'invitation à usage unique');
    assert.ok(!(await loin({ do: 'etat' })).invitation);
    await A.js(`[...document.querySelectorAll('#loinGens button')].find(b => b.textContent === 'Accepter').click()`);
    await B.until(`document.querySelector('#versEtat').textContent.startsWith('Relié')`);
    const vu = await post(B, 'distance', { do: 'etat' }); assert.doesNotMatch(JSON.stringify(vu), /SECRET|ma_chaine/, 'aucun compte envoyé');
    assert.doesNotMatch(readFileSync(join(fb, '..', 'distance.json'), 'utf8'), new RegExp(l.invitation));
    // Commandes : l’overlay de l’hôte suit, le reste est refusé
    const bouton = t => B.js(`[...document.querySelectorAll('#versCmd button')].find(b => b.textContent === '${t}').click()`), ecran = `getComputedStyle(document.querySelector('#screen')).display === 'block'`;
    await bouton('Pause'); await o.until(ecran); await B.until(`[...document.querySelectorAll('#versCmd button')].find(b => b.textContent === 'Pause').getAttribute('aria-pressed') === 'true'`);
    await bouton('Principal'); await o.until('!(' + ecran + ')');
    await B.js(`[...document.querySelectorAll('#versCmd label')].find(b => b.textContent.trim() === 'Chat').querySelector('input').click()`); await o.until(`getComputedStyle(document.querySelector('#chat')).display === 'none'`);
    // L’hôte prépare quelque chose en mode studio : une commande à distance passe sans l’envoyer ni l’effacer
    await A.click('#studio'); await A.click('[data-theme=neon].th'); await bouton('Fin'); await o.until(ecran); await sleep(500);
    assert.deepEqual([await A.js(`[document.querySelector('#stage').dataset.theme, document.querySelector('[data-air=fin]').getAttribute('aria-pressed'), document.querySelector('#envoyer').disabled]`), await o.js(`document.querySelector('#stage').dataset.theme`)], [['neon', 'true', false], 'ilot']);
    await bouton('Principal'); await o.until('!(' + ecran + ')'); await A.click('#studio'); await o.until(`document.querySelector('#stage').dataset.theme === 'neon'`); assert.equal(await o.js(ecran), false);
    await sleep(800); const avant = readFileSync(fa, 'utf8'); for (const [quoi, v] of [['clientId', 'x'], ['channel', 'pirate'], ['retirer', 'x'], ['loin', true], ['accepter', 'x'], ['desinstaller'], ['fichier', 'x'], ['__proto__.x', true]]) await post(B, 'distance', { do: 'commande', quoi, v });
    await sleep(500); assert.equal(readFileSync(fa, 'utf8'), avant, 'aucun réglage changé'); assert.equal(await phase(), 'relie');
    // Le même identifiant avec une autre clé, ou sur la porte du téléphone : refusé
    const id = (await loin({ do: 'etat' })).gens[0].id, voleur = await joindre(a, 2);
    voleur.dire({ id, sig: sign('sha256', Buffer.from(['overlay-telephone', voleur.defi, voleur.empreinte].join('|')), pirate.privateKey).toString('base64') }); assert.equal((await voleur.lire()).ko, 'inconnu');
    // Une seule adresse ne prend pas toutes les places
    const foule = await Promise.all(Array.from({ length: 8 }, () => joindre(a, 2))); assert.ok(foule.filter(p => p.defi).length <= 3); foule.forEach(p => p.s.destroy());
    // Celui qui pilote redémarre : il revient seul
    srvB.kill(); await new Promise(r => srvB.once('exit', r)); srvB = await lancer(invite, b, fb, env); await waitFor(async () => await phase().catch(() => '') === 'relie', 'retour après redémarrage');
    // L’hôte ferme : coupé, et la box referme le port. Il rouvre : retour. Il retire la personne : terminé
    const entre = await joindre(a, 2); assert.ok(entre.defi);
    await A.click('#loinOn'); await waitFor(async () => await phase() === 'coupe', 'coupé'); await A.until(`document.querySelector('#loinPlus').hidden`);
    entre.dire({ id: 'x', sig: '' }); assert.equal(await entre.lire(), null, 'connexion ouverte juste avant : coupée aussi');
    assert.deepEqual(box.at(-1).slice(0, 2), ['DeletePortMapping', a + 2]); assert.equal((await joindre(a, 2)).defi, undefined);
    await A.click('#loinOn'); await waitFor(async () => await phase() === 'relie', 'retour');
    await A.js(`[...document.querySelectorAll('#loinGens button')].find(b => b.textContent === 'Retirer').click()`); await oui(A); await waitFor(async () => await phase() === 'inconnu', 'retiré');
    await B.until(`!document.querySelector('#versForm').hidden && document.querySelector('#versErr').textContent.includes('retiré')`); assert.equal(existsSync(join(fb, '..', 'distance.json')), false);
    // L’hôte redémarre : la porte est refermée
    srvA.kill(); await new Promise(r => srvA.once('exit', r)); srvA = await lancer(hote, a, fa, env); assert.equal((await joindre(a, 2)).defi, undefined, 'fermé à chaque démarrage');
    const st = await new Promise(ok => http.request({ host: '127.0.0.1', port: b, path: '/distance', method: 'POST', headers: { host: 'localhost:' + b, origin: 'https://pirate.fr', 'content-length': 2 } }, r => { r.resume(); ok(r.statusCode); }).end('{}')); assert.equal(st, 403);
  } finally { srvA?.kill(); srvB?.kill(); xml.close(); xml.closeAllConnections(); }
}

/* ---------- Mode studio et images glissées ---------- */
async function studio() {
  const port = 41000 + Math.floor(Math.random() * 3000), home = `http://localhost:${port}`, file = join(dir, 'studio', 'reglages.json');
  mkdirSync(join(file, '..')); avecTrois(file); const srv = await lancer('node', port, file), garde = () => JSON.parse(readFileSync(file, 'utf8'));
  try {
    const open = await context(), e = await open(home + '/');
    await e.type('#channel', 'ma_chaine'); await waitFor(() => existsSync(file) && garde().channel === 'ma_chaine', 'réglages');
    const o = await open(home + '/?overlay=1'); await e.c('Page.bringToFront');
    // Image glissée sur l’aperçu, et texte refusé
    const lacher = (nom, type) => e.js(`{ const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt())], '${nom}', { type: '${type}' })); document.querySelector('#main').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }`);
    await lacher('note.txt', 'text/plain'); await lacher('logo.png', 'image/png'); await o.until(`[...document.querySelectorAll('.widget img')].some(i => i.src.includes('/fichier/') && i.naturalWidth === 1)`, 'image à l’écran');
    await waitFor(() => (garde().items || []).filter(i => i.type === 'image').length === 1, 'une seule image');
    // Studio : rien ne part avant « Envoyer »
    const cadre = `document.querySelector('#direct iframe')?.contentDocument`, theme = d => `${d}?.querySelector('#stage')?.dataset.theme`;
    const avant = await o.js(theme('document')), pill = await e.text('#obsPill'); assert.notEqual(avant, 'neon');
    await e.click('#studio'); await e.until(theme(cadre) + ` === '${avant}'`, 'écran réel à côté');
    assert.equal(await e.text('#obsPill'), pill, 'l’écran montré à côté ne compte pas comme une source');
    const [m, d, s] = await e.js(`['#main', '#direct>div', '#stageWrap'].map(x => (r => [r.left, r.right, r.top, r.bottom])(document.querySelector(x).getBoundingClientRect()))`);
    assert.ok(s[1] <= d[0] && s[0] >= m[0] && d[1] <= m[1] && Math.abs(s[2] - d[2]) < 1.5 && Math.abs(s[3] - d[3]) < 1.5, 'deux écrans de même taille, côte à côte : ' + JSON.stringify([m, d, s]));
    await e.click('[data-theme=neon].th'); await e.until(`!document.querySelector('#envoyer').disabled`); await sleep(500);
    assert.deepEqual([await e.js(theme('document')), await o.js(theme('document')), await e.js(theme(cadre)), garde().style?.theme === 'neon'], ['neon', avant, avant, false]);
    // Fermer puis rouvrir garde ce qui est préparé, toujours sans l’envoyer
    await e.go(home + '/'); await e.until(theme('document') + ` === 'neon' && !document.querySelector('#envoyer').disabled`); assert.equal(await o.js(theme('document')), avant);
    // « Pause » passe tout de suite, sans emporter le reste
    const ecran = `getComputedStyle(document.querySelector('#screen')).display === 'block'`;
    await e.click('[data-air=pause]'); await o.until(ecran); assert.equal(await o.js(theme('document')), avant); assert.equal(garde().onAir, 'pause'); assert.equal(await e.js(`document.querySelector('#envoyer').disabled`), false);
    await e.go(home + '/'); await e.until(theme('document') + ` === 'neon' && !document.querySelector('#envoyer').disabled`); await e.click('[data-air=""]'); await o.until('!(' + ecran + ')');
    await e.click('#envoyer'); await o.until(theme('document') + ` === 'neon'`); await e.until(theme(cadre) + ` === 'neon'`); assert.equal(await e.js(`document.querySelector('#envoyer').disabled`), true);
    // Annuler revient à ce qui est à l’écran
    await e.click('[data-theme=ilot].th'); await e.until(`!document.querySelector('#jeter').disabled`); await e.js('window.vieux = 1'); await e.click('#jeter'); await oui(e); await e.until(`!window.vieux && ${theme('document')} === 'neon'`);
    // Quitter le mode envoie ce qui restait
    await e.click('[data-theme=ilot].th'); await e.until(`!document.querySelector('#envoyer').disabled`); await e.click('#studio'); await o.until(theme('document') + ` === 'ilot'`); assert.equal(await e.js(`!!document.querySelector('#direct iframe')`), false);
  } finally { srv.kill(); }
}

/* ---------- Webcam et écran : ouverts par l’éditeur, montrés par la source OBS ---------- */
async function direct() {
  const port = 45000 + Math.floor(Math.random() * 3000), home = `http://localhost:${port}`, file = join(dir, 'direct', 'reglages.json');
  mkdirSync(join(file, '..')); const srv = await lancer('node', port, file);
  try {
    const open = await context(), e = await open(home + '/');
    const image = sel => `(v => !!v && v.videoWidth > 0 && v.currentTime > 0)(document.querySelector('${sel} video'))`;
    await e.type('#channel', 'ma_chaine'); const o = await open(home + '/?overlay=1'); await e.click('[data-add=cam]'); await sleep(300); assert.equal(await o.js(`!!document.querySelector('.cam video')`), false, 'cadre vide par défaut');
    await e.click('[data-i=web]'); await e.until(image('.cam'), 'webcam dans l’éditeur'); await o.until(image('.cam'), 'webcam dans OBS');
    await e.type('[data-i=fx]', 'nb'); await o.until(`document.querySelector('.cam video').style.filter.includes('grayscale')`); assert.ok(await o.js(image('.cam')), 'un effet ne coupe pas l’image');
    // Zone floue : opaque tant que l’écran n’est pas partagé
    await e.click('[data-add=zone]'); await e.click('[data-i=flou]');
    await o.until(`(m => m && getComputedStyle(m).backgroundColor === 'rgb(30, 30, 32)' && getComputedStyle(document.querySelector('.zone video')).visibility === 'hidden')(document.querySelector('.zone .media'))`, 'opaque sans partage');
    await e.js(`navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d'); setInterval(() => { x.fillStyle = 'red'; x.fillRect(0, 0, 1280, 720); }, 50); return c.captureStream(20); }`);
    await e.click('#flouGo'); await o.until(image('.zone'), 'écran flouté dans OBS'); assert.ok(await o.js(`document.querySelector('.zone video').videoHeight <= 180`), 'image trop petite pour être lue');
    assert.ok(await o.js(`document.querySelector('.zone video').style.filter.includes('blur')`));
    // La source se recharge, puis l’éditeur : l’image revient ; décocher coupe tout
    await o.js('location.reload()'); await sleep(500); await o.until(image('.cam'), 'webcam après rechargement de la source');
    await e.go(home + '/'); await o.until(`document.querySelector('.zone video')?.style.visibility === 'hidden'`, 'éditeur fermé : de nouveau opaque'); await o.until(image('.cam'), 'webcam après rechargement de l’éditeur');
    await e.js(`window.piste = document.querySelector('.cam video').srcObject.getVideoTracks()[0]`); await viser(e, '.cam'); await e.click('[data-i=web]'); await o.until(`!document.querySelector('.cam video')`); assert.equal(await e.js('piste.readyState'), 'ended', 'webcam éteinte');
  } finally { srv.kill(); }
}

async function local(kind) {
  const port = 18000 + Math.floor(Math.random() * 9000), home = `http://localhost:${port}`, file = join(dir, kind + '-reglages.json'); avecTrois(file, kind === 'cs' && { music: { source: 'pc' } }); // choisi d’office au tout premier lancement sous Windows
  const run = () => lancer(kind, port, file);
  let srv = await run();
  try {
    const open = await context(), e = await open(home + '/');
    await e.type('#channel', 'ma_chaine'); await waitFor(() => existsSync(file) && readFileSync(file, 'utf8').includes('ma_chaine'), 'réglages enregistrés');
    const link = await e.js(`document.querySelector('#obsLink').value`); assert.equal(link, home + '/?overlay=1');
    const o = await open(link); await e.until(`document.querySelector('#obsPill').textContent.includes('à jour en direct')`);
    await o.js('window.meme = 1');
    // Lien vertical (TikTok Studio) ouvert en même temps : sa propre disposition, réglée en direct sans toucher à l’horizontal
    const linkV = await e.js(`document.querySelector('#obsLinkV').value`); assert.equal(linkV, home + '/?overlay=1&vertical=1');
    assert.equal(await e.js(`['#obsLink', '#obsLinkV'].every(x => document.querySelector(x).closest('#obsLocal'))`), true, 'les deux liens sont visibles');
    const tk = await open(linkV), left = p => p.js(`document.querySelector('#chat').style.left`), avant = await left(o);
    await tk.c('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
    await tk.until(`(r => Math.round(r.width) === 1080 && Math.round(r.height) === 1920)(document.querySelector('#stage').getBoundingClientRect())`, 'remplit un écran vertical');
    assert.equal(await tk.js('getComputedStyle(document.body).backgroundColor'), 'rgba(0, 0, 0, 0)', 'fond transparent');
    await e.js(`fetch('/reglages', { method: 'POST', body: JSON.stringify((c => (c.vert.chat.x = 123, c.rev = Date.now(), c))(JSON.parse(localStorage.getItem('ovl.cfg.v1')))) })`);
    await tk.until(`document.querySelector('#chat').style.left === '123px'`, 'vertical réglé en direct'); assert.equal(await left(o), avant);
    await o.c('Page.bringToFront'); // un onglet caché n’est plus redimensionné par Chrome
    if (kind === 'cs') { // le détecteur de Windows est simulé
      await o.until(`document.querySelector('#music .t').textContent === 'Titre PC'`);
      assert.equal(await o.js(`fetch('/pochette/abc').then(r => r.arrayBuffer()).then(b => b.byteLength)`), 3);
      assert.match(await e.text('#musicApp'), /Lecteur/);
    }
    // Fichier choisi sur le PC
    const put = b => e.js(`fetch('/fichier', { method: 'POST', body: ${JSON.stringify(JSON.stringify(b))} }).then(async r => [r.status, await r.text()])`);
    const [st, f] = await put({ ext: 'gif', data: 'QUJD' }); assert.equal(st, 200); assert.match(f, /^\/fichier\/[a-f0-9]{32}\.gif$/);
    assert.deepEqual(await o.js(`fetch('${f}').then(async r => [r.headers.get('content-type'), await r.text()])`), ['image/gif', 'ABC']);
    for (const ext of ['svg', 'html', '../x', 'toString']) assert.equal((await put({ ext, data: 'QUJD' }))[0], 400, ext);
    await e.click('[data-theme=neon].th'); await o.until(`document.querySelector('#stage').dataset.theme === 'neon'`);
    await e.click('[data-test=raid]'); await o.until(`document.querySelector('#island').classList.contains('on')`);
    assert.equal(await o.js('window.meme'), 1, 'pas de rechargement pour un simple réglage');
    // Les écrans d’attente passent par la même source ; l’aperçu seul ne change rien dans OBS
    const shown = `getComputedStyle(document.querySelector('#screen')).display === 'block'`;
    await e.click('[data-view=fin]'); await sleep(600); assert.equal(await o.js(shown), false);
    await e.click('[data-air=pause]'); await o.until(shown); assert.match(await o.text('#screen time'), /^0[45]:\d\d$/);
    await e.click('[data-air=""]'); await o.until('!(' + shown + ')');
    await o.c('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
    await o.until(`Math.round(document.querySelector('#stage').getBoundingClientRect().width) === 2560`, 'remplit un écran 1440p');
    await e.type('[data-b=clientId]', '</script><b>$&'); await o.until('!window.meme', 'rechargé quand un compte change');
    // Le serveur redémarre : réglages gardés, sources reconnectées toutes seules
    await sleep(500); srv.kill(); await new Promise(r => srv.once('exit', r)); srv = await run();
    await e.until(`document.querySelector('#obsPill').textContent.includes('à jour en direct')`);
    const c = JSON.parse(readFileSync(file, 'utf8')); assert.deepEqual([c.channel, c.style.theme, c.clientId], ['ma_chaine', 'neon', '</script><b>$&']);
    const e2 = await open(home + '/'); assert.equal(await e2.js(`document.querySelector('[data-b=clientId]').value`), '</script><b>$&');
    // Réglage changé juste avant de fermer la page
    await e2.type('[data-b=hold]', '11'); await e2.c('Page.navigate', { url: HOME });
    await waitFor(() => JSON.parse(readFileSync(file, 'utf8')).hold === 11, 'dernier réglage gardé');
    if (process.platform === 'win32') { // un antivirus lit le fichier pile au mauvais moment
      const p = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file}', 'Open', 'Read', 'Read'); 'tenu'; Start-Sleep -Milliseconds 700; $f.Close()`], { stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise(r => p.stdout.once('data', r));
      assert.equal(await e.js(`fetch('/reglages', { method: 'POST', body: '{"channel":"apres"}' }).then(r => r.status)`), 204);
      assert.equal(JSON.parse(readFileSync(file, 'utf8')).channel, 'apres');
    }
    // Sécurité : rien pour les autres sites ni les autres noms d’hôte ; retour de Spotify ramené sur localhost
    const ask = (path, headers, method = 'GET') => new Promise(ok => http.request({ host: '127.0.0.1', port, path, method, headers: { ...headers, ...(method === 'POST' && { 'content-length': 2 }) } }, r => { r.resume(); ok([r.statusCode, r.headers.location]); }).end(method === 'POST' ? '{}' : ''));
    assert.equal((await ask('/', { host: 'pirate.fr' }))[0], 403);
    assert.equal((await ask('/reglages', { host: 'localhost:' + port, origin: 'https://pirate.fr' }, 'POST'))[0], 403);
    assert.equal((await ask('/fichier', { host: 'localhost:' + port, origin: 'https://pirate.fr' }, 'POST'))[0], 403);
    assert.equal((await ask('/fichier/..%2Freglages.json', { host: 'localhost:' + port }))[0], 404);
    assert.equal((await ask('/reglages.json', { host: 'localhost:' + port }))[0], 404);
    assert.deepEqual(await ask('//pirate.fr/?code=1', { host: '127.0.0.1:' + port }), [302, home + '/pirate.fr/?code=1']);
    await assert.rejects(new Promise((ok, ko) => { const w = new WebSocket(`ws://localhost:${port}/direct`); w.onopen = ok; w.onerror = () => ko(new Error('refusé')); }), /refusé/);
  } finally { srv.kill(); }
}

/* ---------- Scénarios ---------- */
const T = {
  // Lien créé avec la toute première version : il doit continuer à marcher
  async 'ancien lien OBS'() {
    const old = { channel: 'ma_chaine', sound: false, hold: 3, alert: { x: 100, y: 50, s: 1 }, chat: { x: 11, y: 22, w: 500, h: 400, s: 1 }, types: { sub: false }, blurs: [{ x: 1, y: 2, w: 100, h: 90 }] };
    const p = await (await context())(HOME + '?overlay=1#' + enc(old));
    assert.deepEqual(await p.js(`['left','top','width'].map(k => document.querySelector('#chat').style[k])`), ['11px', '22px', '500px']);
    assert.deepEqual(await p.js(`(z => { const c = z.querySelector('.c'), s = getComputedStyle(c); return [z.style.left, c.offsetWidth, c.offsetHeight, s.backgroundColor, s.opacity]; })(document.querySelector('.widget.zone'))`), ['1px', 100, 90, 'rgb(30, 30, 32)', '1'], 'ancienne zone floutée : toujours opaque');
    assert.equal(await p.js(`getComputedStyle(document.querySelector('.panel')).display`), 'none');
    await irc(p, '@msg-id=resub;display-name=Zoé;msg-param-sub-plan=1000;msg-param-cumulative-months=4 :tmi.twitch.tv USERNOTICE #ma_chaine');
    await sleep(700);
    assert.equal(await p.js(`document.querySelector('#island').classList.contains('on')`), false, 'subs masqués : réabos aussi');
  },
  async 'chat, modération et filtres'() {
    const p = await (await context())(HOME + '?overlay=1#' + enc({ channel: 'ma_chaine', chatOpt: { words: 'zut', noLinks: true } }));
    const all = () => p.text('.msgs');
    await irc(p, '@room-id=42 :tmi.twitch.tv ROOMSTATE #ma_chaine'); await sleep(200);
    await irc(p, say('Lina', '<img src=x onerror=alert(1)> zut pepeJAM voir https://spam.com/x', 'mod'));
    assert.match(await all(), /Modo.*<img src=x onerror=alert\(1\)> ••• .*\[lien masqué\]/);
    assert.deepEqual(await p.js(`[...document.querySelectorAll('.msgs img')].map(i => i.src)`), ['https://cdn.7tv.app/emote/abc/2x.webp']);
    await irc(p, say('Nightbot', 'pub')); await irc(p, say('Max', '!commande')); await irc(p, say('Troll', 'méchant'));
    assert.doesNotMatch(await all(), /pub|!commande/); assert.match(await all(), /méchant/);
    await irc(p, ':tmi.twitch.tv CLEARCHAT #ma_chaine :troll'); assert.doesNotMatch(await all(), /méchant/);
    await irc(p, '@target-msg-id=Lina1 :tmi.twitch.tv CLEARMSG #ma_chaine :x'); assert.equal(await all(), '');
  },
  async 'sondage et rebours depuis le chat'() {
    const p = await (await context())(HOME + '?overlay=1#' + enc({ channel: 'ma_chaine', items: [{ type: 'text', text: 'Dans {rebours}', x: 0, y: 0 }] }));
    const on = () => p.js(`document.querySelector('#poll .card').classList.contains('on')`);
    await irc(p, say('Max', '!sondage Quoi ? | A | B')); assert.equal(await on(), false, 'un viewer ne lance pas de sondage');
    await irc(p, say('Lina', '!sondage Quoi ? | A | B', 'mod')); assert.equal(await on(), true);
    for (const [u, v] of [['U1', '1'], ['U2', '2'], ['U3', '!vote 2'], ['U1', '2'], ['U4', '9']]) await irc(p, say(u, v));
    assert.deepEqual(await p.js(`[...document.querySelectorAll('#poll .o span:last-child')].map(e => e.textContent)`), ['0 %', '100 %']);
    assert.match(await p.text('#poll .h'), /3 votes/);
    await irc(p, say('Lina', '!finsondage', 'mod')); assert.match(await p.text('#poll .h'), /Terminé/);
    await irc(p, say('Lina', '!rebours 10', 'mod')); assert.match(await p.text('.item .c'), /^Dans (10:00|09:59)$/);
  },
  async 'compteur, tirage, combo, shoutout, subathon'() {
    const it = (type, o) => ({ type, x: 0, y: 0, ...o }), open = await context(), url = HOME + '?overlay=1#' + enc({ channel: 'ma_chaine', hold: 3, sound: false, confetti: true, add: { sub: 5, bits: 0 }, items: [it('count', { text: 'Morts', cmd: 'mort' }), it('events'), it('combo'), it('banner', { text: '<img src=x onerror=alert(1)>' }), it('text', { text: '{rebours}' })] });
    const p = await open(url), t = i => p.js(`document.querySelectorAll('.widget.item .c')[${i}].textContent`);
    await irc(p, say('Max', '!mort')); assert.equal(await t(0), 'Morts0', 'réservé aux modos');
    for (const c of ['!mort', '!mort 5', '!mort -2', '!mort abc']) await irc(p, say('Lina', c, 'mod'));
    assert.equal(await t(0), 'Morts4');
    assert.match(await t(3), /<img src=x/); assert.equal(await p.js(`document.querySelectorAll('.banner img').length`), 0);
    for (const u of ['A', 'B', 'C']) { assert.equal(await t(2), ''); await irc(p, say(u, 'Kappa', '').replace('id=', 'emotes=25:0-4;id=')); }
    assert.equal(await t(2), '×3');
    // Deux sources OBS sortent le même gagnant, quel que soit l’ordre d’arrivée
    const q = await open(url.replace('?overlay=1', '?overlay=1&vertical=1')), seen = [];
    for (const [w, l] of [[p, ['U1', 'U2', 'U3', 'U4', 'U5']], [q, ['U4', 'U2', 'U5', 'U1', 'U3']]]) {
      await irc(w, say('Lina', '!cadeau Un sub', 'mod')); for (const u of l) await irc(w, say(u, '!participer')); await irc(w, say('U1', '!participer'));
      assert.match(await w.text('#poll .h'), /5 participants/); await irc(w, say('U1', '!tirage')); assert.equal(await w.text('#poll .q'), 'Un sub');
      await irc(w, say('Lina', '!tirage', 'mod')); seen.push(await w.text('#poll .q'));
    }
    assert.match(seen[0], /^Gagné par U\d$/); assert.equal(seen[0], seen[1]);
    await irc(p, say('Lina', '!so @PixelFox', 'mod')); await p.until(`document.querySelector('#island .s').textContent === 'À suivre sur twitch.tv/PixelFox'`);
    // Un sub ajoute 5 minutes, et le rebours survit à un rechargement
    await irc(p, say('Lina', '!rebours 10', 'mod')); await irc(p, '@msg-id=sub;display-name=Zoé;msg-param-sub-plan=1000 :tmi.twitch.tv USERNOTICE #ma_chaine');
    assert.match(await t(4), /^1[45]:\d\d$/); assert.match(await t(1), /Zoé/); await p.until(`document.querySelectorAll('.conf').length > 0`);
    await p.js('location.reload()'); await sleep(900); assert.match(await t(4), /^14:\d\d$/); assert.equal(await t(0), 'Morts4');
  },
  async 'profils et modèles'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine' } });
    await p.click('[data-theme=papier].th'); await p.js(`document.querySelector('#profName').value = 'Chill'`); await p.click('#profSave');
    await p.click('[data-theme=discord].th'); await p.click('[data-preset=minimal]'); await sleep(400); let c = await cfgOf(p);
    assert.deepEqual([c.style.theme, c.chat.on, c.music.on], ['discord', false, true]);
    await p.click('#undo'); assert.equal((await cfgOf(p)).chat.on, true);
    await p.click('#profs .nm'); c = await cfgOf(p); assert.equal(c.style.theme, 'papier'); assert.equal(c.channel, 'ma_chaine');
    for (const b of await p.js(`[...document.querySelectorAll('[data-add]:not(#addPlus *)')].map(b => b.dataset.add)`)) { await p.click(`[data-add=${b}]`); assert.equal(await p.js(`document.querySelector('#form-item').hidden`), false); }
    assert.equal((await cfgOf(p)).items.length, 9);
  },
  async 'alertes, seuils et objectif'() {
    const p = await (await context())(HOME + '?overlay=1#' + enc({ channel: 'ma_chaine', hold: 3, sound: false, min: { raid: 10 }, text: { giftN: 'régale {nb} personnes' }, goal: { on: true }, target: { kind: 'subs', title: 'Subs', from: 5, to: 20 } }));
    await irc(p, '@msg-id=raid;msg-param-displayName=Petit;msg-param-viewerCount=3 :tmi.twitch.tv USERNOTICE #ma_chaine');
    await irc(p, '@msg-id=submysterygift;display-name=Zoé;msg-param-mass-gift-count=10;msg-param-origin-id=o1 :tmi.twitch.tv USERNOTICE #ma_chaine');
    await irc(p, '@msg-id=subgift;display-name=Zoé;msg-param-origin-id=o1;msg-param-recipient-display-name=X :tmi.twitch.tv USERNOTICE #ma_chaine');
    await p.until(`document.querySelector('#island .t').textContent === 'Zoé'`);
    assert.equal(await p.text('#island .s'), 'régale 10 personnes');
    assert.match(await p.text('#goal .l'), /15 \/ 20/);
    await p.go(await p.js('location.href') ); await p.js('location.reload()'); await sleep(900);
    assert.match(await p.text('#goal .l'), /15 \/ 20/, 'le compteur survit à un rechargement');
  },
  async 'autre site : alertes, blocs, chat et objectif'() {
    const items = ['likes', 'viewers', 'topgift', 'toplike', 'lastgift', 'serie', 'bilan', 'bocal', 'hearts', 'join'].map(type => ({ type, x: 0, y: 0 }));
    const cfg = { channel: 'ma_chaine', hold: 3, sound: false, site: { url: 'ws://site.test:1' }, min: { like: 100, tgift: 5 }, butLive: { kind: 'coins', title: 'Pièces', from: 0, to: 10, auto: true },
      vert: { compte: 'site', goal: { on: true }, items: [...items, { type: 'wish', gift: 'rose', to: 20 }] } };
    const p = await (await context())(HOME + '?overlay=1&vertical=1#' + enc(cfg));
    assert.equal(await p.js('typeof irc'), 'undefined', 'pas de chat Twitch sur ce format'); assert.equal(await p.js('siteUrl'), 'ws://site.test:1');
    let n = 0; const ev = (event, d) => p.js(`site(${JSON.stringify({ event, data: { msgId: String(++n), uniqueId: 'zoe', nickname: 'Zoé', ...d } })})`), bloc = t => p.text('.item.' + t + ' .c');
    const alerte = async (t, s) => { await p.until(`document.querySelector('#island').classList.contains('on') && document.querySelector('#island .t').textContent === ${JSON.stringify(t)} && document.querySelector('#island .s').textContent.includes(${JSON.stringify(s)})`, 'alerte ' + t + ' ' + s); };
    // Rafale de 12 roses : une seule alerte, avec le total ; un message reçu deux fois compte une fois
    const rose = { giftId: 5655, giftName: 'Rose', diamondCount: 1, giftType: 1, groupId: 'g' };
    await ev('gift', { ...rose, repeatCount: 4, repeatEnd: false }); await p.until(`document.querySelector('.item.serie .c').textContent.includes('×4')`);
    assert.doesNotMatch(await bloc('topgift'), /Zoé/, 'rafale pas encore comptée');
    await ev('gift', { ...rose, repeatCount: 12, repeatEnd: true }); n--; await ev('gift', { ...rose, repeatCount: 12, repeatEnd: true });
    await alerte('Zoé', '12 × Rose');
    assert.match(await bloc('topgift'), /Zoé12 pièces/); assert.match(await bloc('lastgift'), /Rose × 12de Zoé/); assert.match(await bloc('wish'), /rose12 \/ 20/);
    assert.equal(await p.js(`document.querySelectorAll('.item.bocal .ic').length`), 10);
    assert.match(await p.text('#goal .l'), /12 \/ 20/, 'l’objectif atteint repart plus haut');
    await ev('gift', { giftName: 'Coeur', diamondCount: 1, nickname: 'Petit', uniqueId: 'petit' }); // sous le minimum : compté, sans alerte
    await ev('like', { likeCount: 15, totalLikeCount: 90 }); assert.match(await bloc('likes'), /90/);
    assert.ok(await p.js(`document.querySelectorAll('.item.hearts .h').length`) > 0);
    await ev('like', { likeCount: 15, totalLikeCount: 230 }); await alerte('200 j’aime', 'Merci');
    await ev('follow', {}); await ev('follow', {}); await alerte('Zoé', 'suit'); await ev('share', {}); await alerte('Zoé', 'partagé'); await ev('raid', { viewerCount: 42 }); await alerte('Zoé', 'raid');
    await ev('roomUser', { viewerCount: 77, topViewers: [{ user: { uniqueId: 'max', nickname: 'Max' }, coinCount: 500 }] });
    await p.until(`document.querySelector('.item.viewers .c').textContent.includes('77')`); assert.match(await bloc('topgift'), /Max500 pièces.*Zoé12 pièces/);
    assert.match(await bloc('bilan'), /230j’aime13pièces1nouveaux abonnés1partages/);
    await ev('member', { uniqueId: 'lea', nickname: 'Léa' }); assert.match(await bloc('join'), /Léavient d’arriver/);
    await ev('chat', { comment: '<img src=x onerror=alert(1)> salut' }); await p.until(`document.querySelector('.msgs').textContent.includes('salut')`);
    assert.equal(await p.js(`document.querySelectorAll('.msgs img[src=x]').length`), 0);
    // Seuls les modos et le compte du live commandent
    await ev('chat', { comment: '!sondage Quoi ? | A | B' }); assert.doesNotMatch(await p.text('#poll'), /Quoi/);
    await ev('chat', { comment: '!sondage Quoi ? | A | B', isHost: true }); await p.until(`document.querySelector('#poll').textContent.includes('Quoi ?')`);
    // Messages tordus : rien ne casse
    for (const m of [[], null, {}, { event: 'constructor', data: {} }, { event: 'gift' }, { event: 'gift', data: { user: null, giftType: 1 } }, { event: 'like', data: { user: 'x', likeCount: 'abc' } }, { event: 'roomUser', data: { topViewers: [{}] } }]) await p.js(`site(${JSON.stringify(m)})`);
    await sleep(1200); await p.js('location.reload()'); await sleep(900); assert.match(await bloc('likes'), /23\d/, 'gardé après un rechargement');
  },
  async 'Kick : alertes, chat, compteurs, et un compte par format'() {
    const open = await context(), cfg = { channel: 'ma_chaine', hold: 3, sound: false, kick: 'moi', butLive: { kind: 'coins', title: 'Kicks', from: 0, to: 1000, auto: true }, vert: { compte: 'kick', goal: { on: true }, items: [{ type: 'text', text: '{followers} {viewers} {jeu}' }, { type: 'likes' }, { type: 'topgift' }, { type: 'bilan' }] } };
    const v = await open(HOME + '?overlay=1&vertical=1#' + enc(cfg)), h = await open(HOME + '?overlay=1#' + enc(cfg));
    assert.equal(await v.js('kickUrl'), 'https://kick.com/api/v2/channels/moi'); await v.until('kickDit.length === 4');
    assert.deepEqual(await v.js('kickDit.map(m => m.data.channel)'), ['chatrooms.9.v2', 'chatroom_9', 'channel.5', 'channel_5']);
    assert.equal(await h.js('typeof fauxKick'), 'undefined', 'l’horizontal reste sur Twitch'); assert.equal(await h.js('typeof irc'), 'function');
    await v.until(`document.querySelector('.item.text .c').textContent === '1234 77 Minecraft'`); assert.equal(await v.text('.item.likes .c'), '', 'Kick n’a pas de j’aime');
    const ev = (e, d, canal = 'a') => v.js(`fauxKick(${JSON.stringify(e)}, ${JSON.stringify(d)}, '${canal}')`), alerte = (t, s) => v.until(`document.querySelector('#island .t').textContent === ${JSON.stringify(t)} && document.querySelector('#island .s').textContent.includes(${JSON.stringify(s)})`, 'alerte ' + t + ' ' + s);
    const chat = (id, content, badges = []) => ev('App\\Events\\ChatMessageEvent', { id, content, sender: { username: 'Zoé', identity: { color: '#ff0000', badges: badges.map(type => ({ type })) } } });
    await chat('m1', 'salut [emote:37226:KEKW]<b>x</b>'); assert.equal(await v.js(`document.querySelector('.msgs .x img').src`), 'https://files.kick.com/emotes/37226/fullsize'); assert.match(await v.text('.msgs'), /<b>x<\/b>/);
    await chat('m2', '!sondage Quoi ? | A | B'); assert.doesNotMatch(await v.text('#poll'), /Quoi/); await chat('m3', '!sondage Quoi ? | A | B', ['moderator']); await v.until(`document.querySelector('#poll').textContent.includes('Quoi ?')`);
    await ev('App\\Events\\MessageDeletedEvent', { message: { id: 'm1' } }); await v.until(`!document.querySelector('.msgs [data-id=m1]')`);
    await chat('m4', 'spam'); await ev('App\\Events\\UserBannedEvent', { user: { username: 'Zoé' } }); await v.until(`!document.querySelector('.msgs [data-id=m4]')`);
    // Le même sub sur deux canaux ne compte qu’une fois
    await ev('App\\Events\\SubscriptionEvent', { username: 'Max', months: 1 }, 'a'); await ev('App\\Events\\SubscriptionEvent', { username: 'Max', months: 1 }, 'b'); await alerte('Max', '');
    await ev('GiftedSubscriptionsEvent', { gifter_username: 'Léa', gifted_usernames: ['a', 'b', 'c'] }); await alerte('Léa', '3');
    await ev('App\\Events\\StreamHostEvent', { host_username: 'Ami', number_viewers: 42 }); await alerte('Ami', 'raid');
    await ev('RewardRedeemedEvent', { username: 'Max', reward_title: 'Boire' }); await alerte('Max', 'Boire'); assert.doesNotMatch(await v.text('#island'), /undefined/);
    await ev('KicksGifted', { sender: { username: 'Max' }, gift: { name: 'Fusée', amount: 500 } }); await alerte('Max', 'Fusée');
    assert.match(await v.text('.item.topgift .c'), /Max500 Kicks/); assert.match(await v.text('.item.bilan .c'), /^500Kicks4subs$/); assert.match(await v.text('#goal .l'), /500 \/ 1.000/);
    for (const [e, d] of [['constructor', {}], ['KicksGifted', {}], ['App\\Events\\ChatMessageEvent', {}], ['GiftedSubscriptionsEvent', null]]) await ev(e, d); // rien ne casse
    await v.js('kickFin()'); await v.until('kickN === 2', 'reconnexion');
  },
  async 'éditeur : passer un format sur Kick ou un autre site'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine', token: 'JETON' }, 'ovl.ori': 'h' }), vu = s => p.js(`getComputedStyle(document.querySelector('${s}')).display !== 'none'`);
    assert.equal(await vu('[data-test=raid]'), true); assert.equal(await vu('[data-test=tgift]'), false);
    await p.type('[data-b="vert.compte"]', 'kick'); await p.type('#kick', 'https://kick.com/Moi_Meme?x=1'); await sleep(400);
    let c = await cfgOf(p); assert.deepEqual([c.compte, c.vert.compte, c.kick], ['twitch', 'kick', 'moi_meme']); assert.equal(await p.js('typeof fauxKick'), 'undefined');
    await p.click('[data-ori=v]'); await p.until('!!window.fauxKick'); for (const [k, oui] of [['raid', true], ['tgift', true], ['follow', false], ['bits', false], ['like', false]]) assert.equal(await vu(`[data-test=${k}]`), oui, k);
    assert.equal(await vu('#addPlus [data-add=likes]'), false); assert.equal(await vu('#addPlus [data-add=topgift]'), true);
    await p.click('[data-preset=vComplet]'); await sleep(400); c = await cfgOf(p); assert.ok(c.vert.items.length && !c.vert.items.some(i => ['likes', 'toplike', 'hearts', 'join', 'serie'].includes(i.type))); assert.equal(c.items.length, 0, 'l’horizontal ne bouge pas');
    await p.type('[data-b="vert.compte"]', 'site'); await p.type('#siteUrl', 'ws://site.test:1'); await p.until('!!window.site');
    const avant = (await cfgOf(p)).vert.items.length, types = await p.js(`[...document.querySelectorAll('#addPlus [data-add]')].map(b => b.dataset.add)`); assert.equal(types.length, 12);
    for (const b of types) { await p.click(`#addPlus [data-add=${b}]`); assert.ok(b === 'hearts' || b === 'wish' || (await p.js(`document.querySelector('.item.${b} .c').textContent.length + document.querySelectorAll('.item.${b} .c *').length`)) > 0, b); }
    assert.equal((await cfgOf(p)).vert.items.length, avant + 12);
    await p.click('[data-preset=vComplet]'); await sleep(400); await p.click('#faux'); await p.until(`/[1-9]/.test(document.querySelector('.item.likes .c').textContent) && document.querySelector('.item.serie .c').textContent.includes('×')`);
    await p.js(`site({ event: 'like', data: { uniqueId: 'a', likeCount: 1, totalLikeCount: 7 } })`); assert.match(await p.text('.item.likes .c'), /^7j/, 'un vrai live arrête le faux');
    await p.js(`URL.createObjectURL = b => { window.blob = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = () => {}`); await p.click('#export'); assert.doesNotMatch(await p.js('blob.text()'), /moi_meme|site\.test|JETON/);
    await p.click('[data-ori=h]'); await sleep(300); assert.equal(await vu('[data-test=raid]'), true); assert.equal(await vu('.pas-twitch:has(#addPlus)'), false);
  },
  async 'Windows : connexion Twitch dans le navigateur'() {
    if (process.platform !== 'win32') return;
    const port = 17931, d = mkdtempSync(join(tmpdir(), 'ovl-tw-')), s = await lancer('cs', port, join(d, 'r.json'));
    try {
      const url = `http://localhost:${port}/`, logiciel = await (await context())(url), nav = await context(); // deux navigateurs séparés, comme en vrai
      await logiciel.type('#channel', 'ma_chaine'); await logiciel.type('[data-b=clientId]', 'ID'); await logiciel.js(`window.open = u => { window.ouvert = u; }`);
      await logiciel.click('#login'); const u = new URL(await logiciel.js('ouvert')); assert.deepEqual([u.host, u.searchParams.get('redirect_uri'), u.searchParams.get('client_id')], ['id.twitch.tv', url, 'ID']);
      const retour = async (state, jeton) => { const p = await nav(); await p.c('Page.navigate', { url: `${url}#access_token=${jeton}&state=${state}` }); await p.until(`document.body?.textContent.includes('fermer cet onglet')`); assert.equal(await p.js('location.hash'), ''); };
      await retour('faux', 'PIRATE'); await sleep(400); assert.equal(await logiciel.js(`document.querySelector('#login').hidden`), false, 'demande inconnue refusée');
      await retour(u.searchParams.get('state'), 'JETON'); await logiciel.until(`document.querySelector('#login').hidden`); await waitFor(() => JSON.parse(readFileSync(join(d, 'r.json'), 'utf8')).token === 'JETON', 'jeton enregistré');
    } finally { s.kill(); await sleep(300); rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
  },
  async 'Windows : mise à jour depuis GitHub'() {
    if (process.platform !== 'win32') return;
    const d = mkdtempSync(join(tmpdir(), 'ovl-maj-')), exe = join(d, 'Overlay.exe'), neuf = Buffer.from('nouvelle version'), sha256 = createHash('sha256').update(neuf).digest('hex');
    const faux = http.createServer((q, r) => {
      if (q.url === '/fichier') return r.end(neuf);
      const [, tag, digest] = q.url.split('/'), base = `http://127.0.0.1:${faux.address().port}`;
      r.end(JSON.stringify({ tag_name: tag, assets: [{ name: 'autre' }, { name: 'Overlay-Twitch-Windows.exe', digest: digest === 'sans' ? null : 'sha256:' + digest, browser_download_url: base + '/fichier' }] }));
    });
    await new Promise(r => faux.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${faux.address().port}/`;
    copyFileSync(process.env.WINDIR + '\\System32\\PING.EXE', exe); const ouvert = spawn(exe, ['-n', '60', '127.0.0.1'], { stdio: 'ignore' }), avant = readFileSync(exe); // un programme en marche, comme en vrai
    const ps = code => new Promise((ok, ko) => { const s = spawn('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; Add-Type -ReferencedAssemblies System.Core, System.Web.Extensions -Path '${fileURLToPath(new URL('./app/MiseAJour.cs', import.meta.url))}'; ` + code]); let t = ''; s.stdout.on('data', x => t += x); s.stderr.on('data', x => t += x); s.once('exit', () => ok(t.trim().split(/\r?\n/))); s.once('error', ko); });
    try {
      const v = (tag, digest, source = base) => `[MiseAJour]::Chercher('${base}${tag}/${digest}', '${source}', '2.6.0')`, nul = x => `($null -eq ${x});`;
      const r = await ps(nul(v('v2.6.0', sha256)) + nul(v('v2.5.9', sha256)) + nul(v('v2.10.0', 'sans')) + nul(v('v2.10.0', sha256, 'https://github.com/')) + `(${v('v2.10.0', sha256)}).Version;`
        + `try { (${v('v2.10.0', 'ab'.repeat(32))}).Installer('${exe}'); 'installe' } catch { 'refuse' }; (Get-ChildItem '${d}').Count;`);
      assert.deepEqual(r.filter(x => x.length < 20), ['True', 'True', 'True', 'True', '2.10.0', 'refuse', '1'], r.join('\n')); assert.deepEqual(readFileSync(exe), avant, 'mauvais fichier : rien ne change');
      assert.deepEqual(await ps(`(${v('v2.10.0', sha256)}).Installer('${exe}'); 'installe'`), ['installe']);
      assert.deepEqual(readFileSync(exe), neuf); assert.ok(existsSync(exe + '.ancien') && !existsSync(exe + '.nouveau'));
      const fini = new Promise(r => ouvert.once('exit', r)); ouvert.kill(); await fini; await ps(`[MiseAJour]::Nettoyer('${exe}')`); assert.ok(!existsSync(exe + '.ancien'), 'ancienne version effacée');
    } finally { ouvert.kill(); faux.close(); faux.closeAllConnections(); await sleep(300); rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
  },
  async 'éditeur : blocs, annuler, export et import'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine', token: 'JETON', clientId: 'CLIENT', uid: '7', types: { gift: false } } });
    await p.js(`window.confirm = () => true`);
    assert.equal((await p.js(`document.querySelector('[data-b="types.giftN"]').checked`)), false, 'ancien réglage des subs offerts repris');
    await p.click('[data-tab=blocs]'); await p.click('#addText'); await sleep(400);
    await p.type('[data-i=text]', 'Salut {jeu}'); await sleep(400);
    assert.equal(await p.text('.item.text .c'), 'Salut …');
    await p.click('[data-theme=neon].th'); await sleep(400);
    assert.equal(await p.js(`document.querySelector('#stage').dataset.theme`), 'neon');
    await p.click('#undo'); assert.equal(await p.js(`document.querySelector('#stage').dataset.theme`), 'ilot');
    await p.click('#undo'); await p.click('#undo'); assert.equal(await p.js(`document.querySelectorAll('.widget.item').length`), 0);
    await p.click('#redo'); await p.click('#redo'); await p.click('#redo'); assert.equal(await p.js(`document.querySelector('#stage').dataset.theme`), 'neon');
    await p.js(`URL.createObjectURL = b => { window.blob = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = () => {}`);
    await p.click('#export'); const out = await p.js('blob.text()');
    assert.doesNotMatch(out, /JETON|CLIENT|ma_chaine/); assert.match(out, /Salut \{jeu\}/);
    const bad = { ...JSON.parse(out), token: 'VOLE', channel: 'autre', hold: 'abc', blurs: [{ x: 'a' }], items: [{ type: 'constructor' }, null], style: { theme: 'inconnu', accent: 'url(x)' } };
    await p.js(`{ const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(JSON.stringify(bad))}], 's.json')); const i = document.querySelector('#importFile'); i.files = d.files; i.dispatchEvent(new Event('change')); }`);
    await sleep(500); const c = await cfgOf(p);
    assert.deepEqual([c.token, c.channel, c.hold, c.items.length, c.style.theme, c.style.accent], ['JETON', 'ma_chaine', 6, 0, 'ilot', '#9147ff']);
  },
  async 'éditeur : onglets et pages des blocs'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine' } }), page = () => p.js(`document.querySelector('[data-panel]:not([hidden])').dataset.panel`);
    const marque = () => p.until(`(m => { const a = m.getBoundingClientRect(), b = document.querySelector('.tabs [aria-current=true]').getBoundingClientRect(); return Math.abs(a.left - b.left) < 1 && Math.abs(a.right - b.right) < 1; })(document.querySelector('.tabs .mq'))`, 'marque sous l’onglet choisi');
    await p.js(`localStorage.setItem('ovl.tab', 'bloc'); location.reload()`); await sleep(900); assert.equal(await page(), 'blocs', 'aucun bloc choisi : retour à la liste');
    for (const t of ['obs', 'connexion', 'ecrans', 'blocs']) { await p.click(`[data-tab=${t}]`); assert.equal(await page(), t); await marque(); }
    const pages = await p.js(`[...document.querySelectorAll('.nm[data-go]')].map(b => b.dataset.go)`); assert.equal(pages.length, 5);
    for (const g of pages) { await p.click(`[data-go=${g}]`); assert.equal(await page(), g); await marque(); await p.click(`[data-panel=${g}] .ret`); assert.equal(await page(), 'blocs'); }
    await p.click('[data-add=zone]'); await p.type('[data-i=tr]', '40'); assert.equal(await p.js(`getComputedStyle(document.querySelector('.widget.zone .c')).opacity`), '0.6'); assert.equal((await cfgOf(p)).items[0].tr, 40); await p.click('#delItem');
    await p.click('#addText'); assert.equal(await page(), 'bloc'); await p.click('#delItem'); assert.equal(await page(), 'blocs'); assert.equal((await cfgOf(p)).items.length, 0);
    const vu = s => p.js(`!document.querySelector('[data-site=${s}]').hidden`); assert.deepEqual([await vu('twitch'), await vu('kick'), await vu('site')], [true, false, false], 'seulement les sites choisis');
    await p.type('[data-b="vert.compte"]', 'kick'); await p.click('[data-ori=v]'); assert.equal(await p.js(`document.querySelector('#etatSite').parentElement.dataset.site`), 'kick', 'l’état de Kick est dans la partie Kick');
  },
  async 'glisser, aimanter, formats'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine' } });
    const drag = async (sel, dx, dy) => {
      const [x, y] = await p.js(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      const m = (type, x, y) => p.c('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1 });
      await m('mousePressed', x, y); await m('mouseMoved', x + dx / 2, y + dy / 2); await m('mouseMoved', x + dx, y + dy); await m('mouseReleased', x + dx, y + dy); await sleep(80);
    };
    const kk = await p.js(`document.querySelector('#stage').getBoundingClientRect().width / 1920`);
    await drag('#music', -400 * kk, 300 * kk); let c = await cfgOf(p);
    assert.ok(Math.abs(c.music.x - 960) <= 2 && Math.abs(c.music.y - 336) <= 2, JSON.stringify(c.music));
    await drag('#music', (700 - 960 + 6) * kk, 0); c = await cfgOf(p); assert.equal(c.music.x, 700, 'aimanté au centre');
    assert.equal(await p.js(`document.querySelector('[data-panel=musique]').hidden || document.querySelector('[data-tab=blocs]').ariaCurrent`), 'true', 'cliquer un bloc ouvre sa page');
    await p.click('[data-ori=v]'); await p.click('#copyFmt'); await sleep(100); c = await cfgOf(p);
    assert.ok(c.vert.music.x >= 0 && c.vert.music.x <= 560 && !('source' in c.vert.music)); assert.equal(c.music.x, 700, 'l’horizontal ne bouge pas');
  },
  async 'OBS : installer, régler en direct, changer de compte'() {
    const obs = await fakeOBS({ inputs: { Autre: 'https://exemple.fr' } }), open = await context();
    const p = await open(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine', token: 'JETON', uid: '7', hold: 6, ...TROIS }, 'ovl.obs': { port: obs.port, pass: 'faux', auto: false } });
    await p.click('#obsGo'); await p.until(`document.querySelector('#s-obs').textContent === 'Mot de passe refusé par OBS'`);
    await p.type('#obsPass', 'secret'); await p.click('#obsGo');
    await p.until(`document.querySelector('#obsPill').textContent.includes('Installer')`); await p.click('#obsPill');
    await p.until(`document.querySelector('#obsPill').textContent.includes('à jour en direct')`);
    const url = obs.inputs['Overlay Twitch']; assert.equal(dec(url).token, 'JETON');
    await p.type('[data-b=hold]', '9'); await waitFor(() => obs.events.some(e => e.event_data.hold === 9), 'réglage reçu par OBS');
    const ev = obs.events.at(-1); assert.equal(ev.event_name, 'ovl-cfg'); assert.equal(ev.event_data.hold, 9);
    assert.doesNotMatch(JSON.stringify(obs.events), /JETON|secret/, 'aucun secret diffusé aux autres sources'); assert.equal(obs.inputs['Overlay Twitch'], url, 'pas de rechargement');
    await p.click('[data-test=raid]'); await waitFor(() => obs.events.at(-1).event_data.do === 'alert', 'alerte de test dans OBS');
    await p.type('[data-b=clientId]', 'NOUVEAU'); await waitFor(() => dec(obs.inputs['Overlay Twitch']).clientId === 'NOUVEAU', 'lien mis à jour');
    await p.click('#obsScenes'); await p.until(`document.querySelector('#toast').textContent.includes('Scènes ajoutées')`);
    assert.deepEqual(obs.scenes, ['Jeu', 'Overlay Début', 'Overlay Pause', 'Overlay Fin']); assert.match(obs.inputs['Overlay Twitch Pause'], /screen=pause/); assert.equal(obs.inputs.Autre, 'https://exemple.fr');
    // La source reçoit le réglage sans se recharger, et le garde au prochain démarrage d’OBS
    const o = await open(url); await o.js(`dispatchEvent(new CustomEvent('ovl-cfg', { detail: ${JSON.stringify({ ...ev.event_data, rev: Date.now(), style: { theme: 'pixel', accent: '#00ff00' }, token: 'PIRATE' })} }))`);
    assert.equal(await o.js(`document.querySelector('#stage').dataset.theme`), 'pixel');
    await o.js('location.reload()'); await sleep(900); assert.equal(await o.js(`document.querySelector('#stage').dataset.theme`), 'pixel');
    assert.doesNotMatch(await o.js(`localStorage.getItem('ovl.live')`), /PIRATE/);
    obs.stop();
  },
  async 'OBS : une page neuve reprend les réglages au lieu de les écraser'() {
    const full = { rev: 5, channel: 'ma_chaine', token: 'JETON', uid: '7', hold: 12 }, url = HOME + '?overlay=1#' + enc(full);
    const obs = await fakeOBS({ inputs: { Mienne: url } });
    const p = await (await context())(HOME, { 'ovl.obs': { port: obs.port, pass: 'secret', auto: true } });
    await p.until(`document.querySelector('#toast').textContent.includes('repris')`); await sleep(500);
    const c = await cfgOf(p); assert.deepEqual([c.channel, c.token, c.hold], ['ma_chaine', 'JETON', 12]); assert.equal(dec(obs.inputs.Mienne).hold, 12);
    obs.stop();
  },
  'version locale : un lien fixe, réglé en direct': () => local('node'),
  ...(CS && { 'application Windows : même serveur, en C#': () => local('cs') }),
  'téléphone : association, commandes et tricheries': () => telephone('node'),
  ...(CS && { 'téléphone avec l’application Windows': () => telephone('cs') }),
  'à distance : invitation, accord, commandes et tricheries': () => distance('node', CS ? 'cs' : 'node'),
  ...(CS && { 'à distance, chez quelqu’un qui a l’application Windows': () => distance('cs', 'node') }),
  'mode studio et images': studio,
  'webcam, zone floue et écran partagé': direct,
  async 'dispositions : créer, régler, supprimer'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine', screens: { debut: { title: 'Ça commence bientôt', sub: 'Installe-toi, on arrive', min: 10 }, pause: { title: 'Je mange', sub: '', min: 3 } } } });
    const noms = () => p.js(`[...document.querySelectorAll('#vues button')].map(b => b.textContent)`);
    assert.deepEqual(await noms(), ['Principal', 'Pause'], 'seul l’écran personnalisé est gardé');
    await p.click('#sceneAjout'); await p.type('[data-s=n]', 'Discussion'); assert.deepEqual(await noms(), ['Principal', 'Pause', 'Discussion']);
    await p.click('[data-view=""]'); const avant = await p.js(`document.querySelector('#music').style.left`); await p.js(`[...document.querySelectorAll('#vues button')][2].click()`);
    await viser(p, '#music'); await p.js(`for (let i = 0; i < 5; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }))`); await sleep(300); const c = await cfgOf(p);
    assert.equal(c.music.x, parseFloat(avant)); assert.ok(c.scenes[1].h.music.x < c.music.x, 'seul l’onglet ouvert change');
    await p.click('[data-view=""]'); assert.equal(await p.js(`document.querySelector('#music').style.left`), avant);
    await p.click('[data-view=pause]'); assert.equal(await p.text('#screen h2'), 'Je mange'); await p.click('[data-s=plein]'); assert.equal(await p.js(`getComputedStyle(document.querySelector('#screen')).display`), 'none');
    await p.click('#sceneSuppr'); await p.until(`document.querySelector('#question').open`); await p.click('#questionNon'); assert.equal((await noms()).length, 3);
    await p.click('#sceneSuppr'); await oui(p); await sleep(200); assert.deepEqual(await noms(), ['Principal', 'Discussion']);
    await p.click('#undo'); assert.deepEqual(await noms(), ['Principal', 'Pause', 'Discussion']);
  },
  async 'ordre des blocs et groupes'() {
    const p = await (await context())(HOME, { 'ovl.cfg.v1': { channel: 'ma_chaine', goal: { on: true }, items: [{ type: 'zone', x: 0, y: 0 }] } });
    const z = s => p.js(`+document.querySelector('${s}').style.zIndex`), cadre = s => p.js(`(r => [r.left, r.top, r.width, r.bottom].map(Math.round))(document.querySelector('${s}').getBoundingClientRect())`),
      colle = (a, b) => p.until(`Math.abs(document.querySelector('${a}').getBoundingClientRect().bottom - document.querySelector('${b}').getBoundingClientRect().top) <= 2`, b + ' collé sous ' + a); // les blocs glissent : un délai fixe ne suffit pas sur une machine lente
    assert.ok(await z('.zone') < await z('[data-key=alert]')); await viser(p, '.zone'); await p.click('#zPlus'); assert.ok(await z('.zone') > await z('[data-key=alert]')); await p.click('#zMoins'); assert.ok(await z('.zone') < await z('#music'));
    await viser(p, '#music'); await p.type('#grpAvec', 'goal'); await colle('#goal', '#music');
    let m = await cadre('#music'), g = await cadre('#goal'); assert.ok(Math.abs(m[0] - g[0]) <= 1 && Math.abs(m[2] - g[2]) <= 1, 'alignés : ' + JSON.stringify([g, m]));
    await viser(p, '#poll'); await p.type('#grpAvec', 'music'); let c = await cfgOf(p); assert.equal(c.groupes.length, 1); assert.equal(new Set([c.music.g, c.goal.g, c.poll.g]).size, 1);
    await colle('#music', '#poll'); await viser(p, '#goal'); await p.click('#grpBas'); await colle('#music', '#goal');
    // À l’écran : le sondage n’occupe de place que pendant le vote
    const o = await (await context())(HOME + '?overlay=1#' + enc({ ...await cfgOf(p), channel: 'ma_chaine' })), haut = () => o.js(`parseFloat(document.querySelector('.groupe').style.height)`);
    await sleep(700); const avant = await haut(); await irc(o, say('Lina', '!sondage Pizza ? | Oui | Non', 'mod')); await o.until(`parseFloat(document.querySelector('.groupe').style.height) > ${avant + 60}`, 'le groupe s’ouvre');
    await p.click('#grpSortir'); c = await cfgOf(p); assert.equal(c.goal.g || '', ''); assert.equal(c.groupes.length, 1);
    await viser(p, '#music'); await p.click('#grpSortir'); c = await cfgOf(p); assert.deepEqual([c.groupes.length, c.poll.g || ''], [0, '']);
  },
  async 'un seul son avec deux sources ouvertes'() {
    const open = await context(), c = enc({ channel: 'ma_chaine' }), pages = [await open(HOME + '?overlay=1#' + c), await open(HOME + '?overlay=1&vertical=1#' + c)];
    for (const p of pages) await p.js(`window.sons = 0; window.AudioContext = function () { window.sons++; throw 0; }`);
    await Promise.all(pages.map(p => irc(p, '@msg-id=raid;msg-param-displayName=Zoé;msg-param-viewerCount=30 :tmi.twitch.tv USERNOTICE #ma_chaine')));
    for (const p of pages) await p.until(`document.querySelector('#island').classList.contains('on')`);
    await sleep(300);
    assert.equal((await Promise.all(pages.map(p => p.js('sons')))).reduce((a, b) => a + b), 1);
  },
  async 'écran d’attente'() {
    const p = await (await context())(HOME + '?overlay=1&screen=pause#' + enc({ channel: 'ma_chaine', screens: { pause: { title: 'Je mange', sub: 'Deux minutes', min: 3 } } }));
    assert.equal(await p.text('#screen h2'), 'Je mange'); assert.match(await p.text('#screen time'), /^0[23]:\d\d$/);
    assert.equal(await p.js(`getComputedStyle(document.querySelector('#screen')).display`), 'block');
  }
};

let failed = 0;
try {
  const only = process.argv[2];
  if (only === '--serve') { console.log(HOME); await new Promise(() => {}); }
  const todo = Object.entries(T).filter(([n]) => !only || n.includes(only));
  // 3 pages à la fois : plus, et un PC chargé devient trop lent pour un résultat fiable
  await Promise.all([1, 2, 3].map(async () => {
    for (let t; (t = todo.shift());) {
      const [name, fn] = t, t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';
      try { await within(fn(), 180000, name); console.log(`ok     ${name} (${sec()})`); }
      catch (e) { failed++; console.log(`ÉCHEC  ${name} (${sec()})\n       ` + String(process.env.PILE ? e.stack : e.message).split('\n').slice(0, 12).join('\n       ')); if (process.env.GITHUB_ACTIONS) console.log(`::error title=${name}::` + String(e.stack).slice(0, 600).replaceAll('\n', '%0A')); }
    }
  }));
  if (errors.length) { failed++; console.log('Erreurs dans la page :\n' + [...new Set(errors)].join('\n')); }
} finally {
  await within(call('Browser.close'), 3000, 'fermeture').catch(() => chrome.kill()); // tuer seulement le premier processus laisse les autres ouverts
  site.close(); site.closeAllConnections();
  await sleep(400); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch {}
}
console.log(failed ? failed + ' échec(s)' : 'Tout est bon');
process.exit(failed ? 1 : 0);
