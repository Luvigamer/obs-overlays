// Fabrique l’appli Android avec les seuls outils de Google et de Java, sans Gradle. Une bibliothèque, ZXing, pour lire le QR code : node telephone/construire.mjs
// Il faut ANDROID_HOME (build-tools et platforms) et JAVA_HOME (17 ou plus).
// Signature : OVERLAY_CLE (fichier .p12) et OVERLAY_CLE_MDP. Sans elles, une clé d’essai est créée : l’APK s’installe, mais ne pourra pas remplacer la version officielle.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1.1', NUMERO = 2; // le numéro doit augmenter à chaque version publiée
const { ANDROID_HOME: sdk, JAVA_HOME: java } = process.env;
if (!sdk || !java) throw new Error('Indique les dossiers ANDROID_HOME et JAVA_HOME');
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const dernier = d => join(sdk, d, readdirSync(join(sdk, d)).filter(x => /^(android-)?\d+(\.\d+)*$/.test(x)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop());
const outils = dernier('build-tools'), android = join(dernier('platforms'), 'android.jar'), exe = process.platform === 'win32' ? '.exe' : '';
const run = (f, ...a) => execFileSync(f, a, { stdio: 'inherit' });
const jv = (nom, ...a) => run(join(java, 'bin', nom + exe), ...a);
const lister = d => readdirSync(d, { recursive: true, withFileTypes: true }).filter(x => x.isFile()).map(x => join(x.parentPath, x.name));

rmSync('obj', { recursive: true, force: true });
for (const d of ['obj/res/drawable', 'obj/gen', 'obj/classes', 'obj/dex', '../sortie']) mkdirSync(d, { recursive: true });
// Mêmes icônes que l’éditeur, plus celles qui n’existent que sur le téléphone
const icones = { plus: 'M12 5v14M5 12h14', pause: 'M8.500 5v14M15.500 5v14', fin: 'M6 6h12v12H6z', vider: 'M4.500 7h15M9 7V4.500h6V7M6.500 7l1 13h9l1-13', temps: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.500V12l3 2' };
for (const [, nom, trace] of readFileSync('../index.html', 'utf8').split('const PATHS = {')[1].split('\n};')[0].matchAll(/(\w+): '([^']+)'/g)) icones[nom.toLowerCase()] = trace;
for (const [nom, trace] of Object.entries(icones)) writeFileSync(`obj/res/drawable/i_${nom}.xml`, `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:pathData="${trace}" android:strokeColor="#ffffff" android:strokeWidth="1.6" android:strokeLineCap="round" android:strokeLineJoin="round"/></vector>`);

const zxing = 'zxing-core-3.5.3.jar', sha = '8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82'; // licence Apache 2.0
if (!existsSync(zxing)) writeFileSync(zxing, Buffer.from(await (await fetch('https://repo1.maven.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar')).arrayBuffer()));
if (createHash('sha256').update(readFileSync(zxing)).digest('hex') !== sha) { rmSync(zxing); throw new Error('ZXing : fichier inattendu'); }

const aapt = join(outils, 'aapt2' + exe);
run(aapt, 'compile', '--dir', 'res', '-o', 'obj/res1.zip'); run(aapt, 'compile', '--dir', 'obj/res', '-o', 'obj/res2.zip');
run(aapt, 'link', '-I', android, '--manifest', 'AndroidManifest.xml', '--java', 'obj/gen', '--min-sdk-version', '26', '--target-sdk-version', '36', '--version-code', String(NUMERO), '--version-name', VERSION, '-o', 'obj/base.apk', 'obj/res1.zip', 'obj/res2.zip');
jv('javac', '-encoding', 'UTF-8', '-Xlint:all,-options,-deprecation,-serial,-this-escape', '-Werror', '--release', '11', '-cp', android + delimiter + zxing, '-d', 'obj/classes', ...lister('src'), ...lister('obj/gen'));
jv('java', '-cp', join(outils, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', android, '--output', 'obj/dex', ...lister('obj/classes'), zxing);
jv('jar', '--update', '--file', 'obj/base.apk', '-C', 'obj/dex', 'classes.dex');
run(join(outils, 'zipalign' + exe), '-f', '4', 'obj/base.apk', 'obj/aligne.apk');

let cle = process.env.OVERLAY_CLE; const env = { ...process.env };
if (!cle) {
  cle = 'essai.p12'; env.OVERLAY_CLE_MDP = 'essai-sans-valeur';
  if (!existsSync(cle)) jv('keytool', '-genkeypair', '-keystore', cle, '-storetype', 'PKCS12', '-storepass', env.OVERLAY_CLE_MDP, '-alias', 'overlay', '-keyalg', 'EC', '-groupname', 'secp256r1', '-validity', '10000', '-dname', 'CN=Essai');
}
const apk = '../sortie/Overlay-Twitch-Android.apk', signer = (...a) => execFileSync(join(java, 'bin/java' + exe), ['-jar', join(outils, 'lib/apksigner.jar'), ...a], { stdio: 'inherit', env });
signer('sign', '--ks', cle, '--ks-pass', 'env:OVERLAY_CLE_MDP', '--ks-key-alias', 'overlay', '--out', apk, 'obj/aligne.apk');
signer('verify', '--print-certs', '--min-sdk-version', '26', apk);
rmSync(apk + '.idsig', { force: true });
console.log('Prêt : sortie/Overlay-Twitch-Android.apk');
