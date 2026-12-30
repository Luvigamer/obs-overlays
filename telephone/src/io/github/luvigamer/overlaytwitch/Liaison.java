package io.github.luvigamer.overlaytwitch;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.security.keystore.UserNotAuthenticatedException;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** Connexion chiffrée avec le PC : une ligne JSON par message. Le protocole est expliqué dans serveur.mjs, partie « Téléphone ». */
final class Liaison {
    interface Ecoute {
        void phrase(String texte);
        void etat(JSONObject etat);
        void coupe();
        void refuse();
        void deverrouiller();
        void associe();
        void oublie(String pourquoi);
    }

    static final class Refus extends IOException { Refus(String m) { super(m); } }

    static final int PORT = 17172;
    private static final String CLE = "overlay", MAGASIN = "AndroidKeyStore";

    private final Context ctx;
    private final SharedPreferences prefs;
    private final Ecoute ecoute;
    private final ScheduledExecutorService envoi = Executors.newSingleThreadScheduledExecutor();
    private volatile Thread fil;
    private volatile SSLSocket prise;
    private volatile boolean prete; // le PC nous a reconnus : avant, aucune commande ne doit partir

    Liaison(Context ctx, SharedPreferences prefs, Ecoute ecoute) {
        this.ctx = ctx; this.prefs = prefs; this.ecoute = ecoute;
        envoi.scheduleWithFixedDelay(() -> commander("{\"do\":\"ping\"}"), 15, 15, TimeUnit.SECONDS);
    }

    boolean associee() { return prefs.contains("id"); }

    /* ---------- Vie de la connexion ---------- */
    void demarrer() { if (fil == null && associee()) lancer(this::rester); }
    void associer(String code, List<String> adresses) { arreter(); lancer(() -> premiereFois(code, adresses)); }
    void arreter() { fil = null; fermer(); }
    void fin() { arreter(); envoi.shutdownNow(); }
    private void lancer(Runnable r) { Thread t = new Thread(r); fil = t; t.start(); }
    private boolean actif() { return fil == Thread.currentThread(); }
    private void fermer() { SSLSocket s = prise; prise = null; if (s != null) envoi.execute(() -> { try { s.close(); } catch (IOException ignore) { } }); }

    void envoyer(String quoi, Object valeur) {
        try { String l = new JSONObject().put("do", quoi).put("v", valeur).toString(); envoi.execute(() -> commander(l)); }
        catch (JSONException e) { throw new IllegalArgumentException(e); }
    }
    private void commander(String ligne) {
        SSLSocket s = prise; if (s == null || !prete) return;
        try { ecrire(s, ligne); } catch (IOException e) { try { s.close(); } catch (IOException ignore) { } } // la lecture s’arrête et la connexion repart
    }
    private static void ecrire(SSLSocket s, String ligne) throws IOException { s.getOutputStream().write((ligne + "\n").getBytes(StandardCharsets.UTF_8)); }

    private void rester() {
        while (actif()) {
            try {
                signature(); // la clé demande peut-être l’empreinte ou le code du téléphone
                List<String> essais = new ArrayList<>(); essais.add(prefs.getString("ip", ""));
                ecoute.phrase("Connexion au PC…");
                for (int i = 0; i < essais.size() && actif(); i++) {
                    try { revenir(essais.get(i)); break; }
                    catch (Refus e) { throw e; }
                    catch (IOException e) { if (i == 0) for (String ip : chercher()) if (!essais.contains(ip)) essais.add(ip); } // la box a pu lui donner une autre adresse
                }
                if (!actif()) return;
                ecoute.phrase("PC introuvable. Lance Overlay Twitch et vérifie que le téléphone est sur le même Wi-Fi.");
            } catch (UserNotAuthenticatedException e) {
                if (actif()) { fil = null; ecoute.deverrouiller(); } return;
            } catch (Refus | KeyPermanentlyInvalidatedException e) {
                if (actif()) { fil = null; oublier(); ecoute.oublie(e instanceof Refus ? "Ce PC ne reconnaît plus ce téléphone. Associe-le à nouveau." : "Le verrouillage du téléphone a changé : par sécurité, associe-le à nouveau."); } return;
            } catch (GeneralSecurityException | JSONException e) {
                if (actif()) ecoute.phrase("Erreur de sécurité : " + e.getMessage());
            }
            try { Thread.sleep(2000); } catch (InterruptedException e) { return; }
        }
    }

    private void revenir(String ip) throws IOException, GeneralSecurityException, JSONException {
        if (ip.isEmpty()) throw new IOException();
        String cert = prefs.getString("cert", "");
        SSLSocket s = ouvrir(ip, new Epingle(cert)); prete = false; prise = s;
        try {
            InputStream in = new BufferedInputStream(s.getInputStream()); JSONObject r = prouver(s, in, cert);
            prefs.edit().putString("ip", ip).apply();
            suivre(in, r);
        } finally { couper(s); }
    }

    private JSONObject prouver(SSLSocket s, InputStream in, String cert) throws IOException, GeneralSecurityException, JSONException {
        Signature sig = signature(); sig.update(("overlay-telephone|" + lire(in).getString("defi") + "|" + cert).getBytes(StandardCharsets.UTF_8));
        ecrire(s, new JSONObject().put("id", prefs.getString("id", "")).put("sig", b64(sig.sign())).toString());
        JSONObject r = lire(in); if (r.has("ko")) throw new Refus(r.getString("ko")); return r;
    }
    /** Une deuxième connexion, réservée à l’écran : après l’accord du PC, elle ne porte plus que des images (voir Partage). */
    SSLSocket ecran() throws IOException, GeneralSecurityException, JSONException {
        String cert = prefs.getString("cert", ""); SSLSocket s = ouvrir(prefs.getString("ip", ""), new Epingle(cert));
        try {
            InputStream in = new BufferedInputStream(s.getInputStream()); prouver(s, in, cert); ecrire(s, "{\"do\":\"ecran\"}");
            for (JSONObject r = lire(in); !"ecran".equals(r.optString("fait")); r = lire(in)) if (r.has("ko")) throw new Refus(r.getString("ko"));
            return s;
        } catch (IOException | GeneralSecurityException | JSONException | RuntimeException e) { s.close(); throw e; }
    }

    private void suivre(InputStream in, JSONObject r) throws IOException, JSONException {
        for (; actif(); r = lire(in)) {
            if (r.has("etat")) { prete = true; ecoute.etat(r.getJSONObject("etat")); }
            else if (r.has("ko")) ecoute.refuse();
        }
    }
    private void couper(SSLSocket s) { if (prise == s) { prete = false; prise = null; } try { s.close(); } catch (IOException ignore) { } if (actif()) ecoute.coupe(); }

    /* ---------- Association : le code tapé prouve que c’est le bon PC, et au PC que c’est le bon téléphone ---------- */
    private void premiereFois(String code, List<String> adresses) {
        String erreur = "PC introuvable. Vérifie que le téléphone est sur le même Wi-Fi, ou écris l’adresse affichée sur le PC.";
        ecoute.phrase("Recherche du PC…");
        Set<String> ips = new LinkedHashSet<>(chercher()); ips.addAll(adresses);
        for (String ip : ips) {
            if (!actif()) return;
            Epingle vu = new Epingle(null);
            try {
                SSLSocket s = ouvrir(ip, vu); prete = false; prise = s;
                try {
                    InputStream in = new BufferedInputStream(s.getInputStream());
                    String defi = lire(in).getString("defi"), cle = b64(nouvelleCle()), nom = nomDuTelephone(), suite = "|" + defi + "|" + vu.vue + "|" + cle + "|" + nom;
                    Mac mac = Mac.getInstance("HmacSHA256");
                    mac.init(new SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(code.toCharArray(), defi.getBytes(StandardCharsets.UTF_8), 200000, 256)).getEncoded(), "HmacSHA256"));
                    ecrire(s, new JSONObject().put("cle", cle).put("nom", nom).put("preuve", b64(mac.doFinal(("tel" + suite).getBytes(StandardCharsets.UTF_8)))).toString());
                    JSONObject r = lire(in);
                    if (r.has("ko")) { erreur = "Code refusé. Vérifie-le, ou demande-en un nouveau sur le PC : il dure 2 minutes."; continue; }
                    if (!MessageDigest.isEqual(mac.doFinal(("pc" + suite).getBytes(StandardCharsets.UTF_8)), Base64.decode(r.getString("preuve"), Base64.DEFAULT))) { erreur = "Cet ordinateur n’a pas prouvé que c’est le tien. Rien n’a été associé."; continue; }
                    prefs.edit().putString("id", r.getString("id")).putString("cert", vu.vue).putString("ip", ip).apply();
                    ecoute.associe();
                    suivre(in, lire(in));
                } finally { couper(s); }
            } catch (IOException | JSONException | GeneralSecurityException e) {
                if (!associee() && !(e instanceof IOException)) erreur = "Erreur de sécurité : " + e.getMessage();
            }
            if (associee()) { if (actif()) rester(); return; }
        }
        if (actif()) { fil = null; ecoute.oublie(erreur); }
    }

    void oublier() {
        arreter();
        prefs.edit().remove("id").remove("cert").remove("ip").apply();
        try { magasin().deleteEntry(CLE); } catch (GeneralSecurityException | IOException ignore) { } // absente : rien à effacer
    }

    private static String nomDuTelephone() {
        String m = Build.MODEL.toLowerCase(Locale.ROOT).startsWith(Build.MANUFACTURER.toLowerCase(Locale.ROOT)) ? Build.MODEL : Build.MANUFACTURER + " " + Build.MODEL;
        m = m.trim(); return m.isEmpty() ? "Android" : m.substring(0, Math.min(40, m.length()));
    }

    /* ---------- Clé enfermée dans la puce du téléphone : personne ne peut la copier, pas même l’appli ---------- */
    private static KeyStore magasin() throws GeneralSecurityException, IOException { KeyStore k = KeyStore.getInstance(MAGASIN); k.load(null); return k; }
    private byte[] nouvelleCle() throws GeneralSecurityException {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(CLE, KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256);
        // Utilisable seulement si le téléphone a été déverrouillé dans l’heure. Sans verrouillage d’écran, Android ne le permet pas
        if (ctx.getSystemService(KeyguardManager.class).isDeviceSecure()) b.setUserAuthenticationRequired(true).setUserAuthenticationValidityDurationSeconds(3600);
        KeyPairGenerator g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, MAGASIN); g.initialize(b.build());
        return g.generateKeyPair().getPublic().getEncoded();
    }
    private static Signature signature() throws GeneralSecurityException {
        try {
            PrivateKey k = (PrivateKey) magasin().getKey(CLE, null);
            if (k == null) throw new KeyPermanentlyInvalidatedException();
            Signature s = Signature.getInstance("SHA256withECDSA"); s.initSign(k); return s;
        } catch (IOException e) { throw new GeneralSecurityException(e); }
    }

    /* ---------- Réseau ---------- */
    /** N’accepte que le certificat vu à l’association. Pendant l’association, il est seulement noté : c’est le code qui le vérifie. */
    private static final class Epingle implements X509TrustManager {
        final String attendu; String vue = "";
        Epingle(String attendu) { this.attendu = attendu; }
        @Override public void checkServerTrusted(X509Certificate[] c, String type) throws CertificateException {
            try { vue = hexa(MessageDigest.getInstance("SHA-256").digest(c[0].getEncoded())); } catch (GeneralSecurityException e) { throw new CertificateException(e); }
            if (attendu != null && !attendu.equals(vue)) throw new CertificateException("Ce n’est pas le PC associé");
        }
        @Override public void checkClientTrusted(X509Certificate[] c, String type) throws CertificateException { throw new CertificateException(); }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }

    private SSLSocket ouvrir(String ip, Epingle e) throws IOException, GeneralSecurityException {
        passerParLeWifi();
        SSLContext c = SSLContext.getInstance("TLS"); c.init(null, new TrustManager[]{e}, null); // neuf à chaque fois : jamais de reprise de session sans vérifier le PC
        SSLSocket s = (SSLSocket) c.getSocketFactory().createSocket();
        try {
            Set<String> v = new LinkedHashSet<>(Arrays.asList(s.getSupportedProtocols())); v.retainAll(Arrays.asList("TLSv1.2", "TLSv1.3"));
            s.setEnabledProtocols(v.toArray(new String[0]));
            s.setTcpNoDelay(true); s.connect(new InetSocketAddress(ip, PORT), 4000);
            s.setSoTimeout(40000); s.startHandshake(); return s;
        } catch (IOException | RuntimeException x) { s.close(); throw x instanceof IOException ? (IOException) x : new IOException(x); }
    }

    // Si le Wi-Fi n’a pas internet, Android enverrait tout par la 4G et le PC serait introuvable
    private void passerParLeWifi() {
        ConnectivityManager cm = ctx.getSystemService(ConnectivityManager.class); Network w = null;
        for (Network n : cm.getAllNetworks()) {
            NetworkCapabilities c = cm.getNetworkCapabilities(n);
            if (c != null && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) && (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) w = n;
        }
        cm.bindProcessToNetwork(w);
    }

    private Set<String> chercher() {
        Set<String> trouves = new LinkedHashSet<>(); passerParLeWifi();
        try (DatagramSocket u = new DatagramSocket()) {
            u.setBroadcast(true); u.setSoTimeout(500);
            Set<InetAddress> vers = new LinkedHashSet<>(); vers.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
                for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) vers.add(a.getBroadcast()); // le téléphone partage peut-être lui-même sa connexion
            byte[] q = "overlay-twitch?".getBytes(StandardCharsets.US_ASCII), t = new byte[64];
            for (int i = 0; i < 4 && trouves.isEmpty() && actif(); i++) {
                for (InetAddress a : vers) try { u.send(new DatagramPacket(q, q.length, a, PORT)); } catch (IOException ignore) { } // cette sortie ne marche pas, une autre suffit
                try {
                    for (long fin = System.nanoTime() + 1_000_000_000L; System.nanoTime() < fin; ) {
                        DatagramPacket p = new DatagramPacket(t, t.length); u.receive(p);
                        if ("overlay-twitch!".equals(new String(t, 0, p.getLength(), StandardCharsets.US_ASCII))) trouves.add(p.getAddress().getHostAddress());
                    }
                } catch (SocketTimeoutException ignore) { } // plus personne ne répond
            }
        } catch (IOException ignore) { } // pas de réseau : personne de trouvé
        return trouves;
    }

    private static JSONObject lire(InputStream in) throws IOException, JSONException {
        ByteArrayOutputStream l = new ByteArrayOutputStream();
        for (int b; (b = in.read()) != '\n'; l.write(b)) if (b < 0 || l.size() > 65536) throw new IOException("coupé");
        return new JSONObject(new String(l.toByteArray(), StandardCharsets.UTF_8));
    }
    private static String b64(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }
    private static String hexa(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }
}
