package io.github.luvigamer.overlaytwitch;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Mise à jour de l’appli depuis GitHub. Android refuse de lui-même un fichier qui n’a pas la même signature. */
final class Maj {
    static final int REGLAGE = 3;
    private static final String API = "https://api.github.com/repos/Luvigamer/obs-overlays/releases/latest", SOURCE = "https://github.com/Luvigamer/obs-overlays/releases/";

    private static File fichier(Context c) { return new File(c.getCacheDir(), "maj.apk"); }

    /** « demande » : la personne a touché le bouton, elle veut une réponse même s’il n’y a rien. */
    static void chercher(Activity a, boolean demande) {
        new Thread(() -> {
            String dit;
            try {
                PackageInfo p = nouvelle(a);
                if (p != null) { a.runOnUiThread(() -> proposer(a, p.versionName)); return; }
                Files.deleteIfExists(fichier(a).toPath()); dit = "Tu as la dernière version";
            } catch (IOException | JSONException | NoSuchAlgorithmException | PackageManager.NameNotFoundException e) { dit = "Impossible de joindre GitHub"; } // on verra à la prochaine ouverture
            String t = dit; if (demande) a.runOnUiThread(() -> dire(a, t));
        }).start();
    }

    // L’appli publiée fait quelques centaines de Ko : la télécharger est la façon la plus sûre de connaître sa version
    private static PackageInfo nouvelle(Context c) throws IOException, JSONException, NoSuchAlgorithmException, PackageManager.NameNotFoundException {
        JSONObject x = null; JSONArray l;
        try (InputStream in = ouvrir(API)) { l = new JSONObject(new String(toutLire(in), StandardCharsets.UTF_8)).getJSONArray("assets"); }
        for (int i = 0; i < l.length(); i++) if (l.getJSONObject(i).getString("name").equals("Overlay-Twitch-Android.apk")) x = l.getJSONObject(i);
        if (x == null) return null;
        String url = x.getString("browser_download_url"), empreinte = x.getString("digest"); File f = fichier(c);
        if (!url.startsWith(SOURCE) || empreinte.equals(empreinte(new File(c.getPackageCodePath())))) return null;
        if (!f.exists() || !empreinte.equals(empreinte(f))) {
            try (InputStream in = ouvrir(url)) { Files.copy(in, f.toPath(), StandardCopyOption.REPLACE_EXISTING); }
            if (!empreinte.equals(empreinte(f))) throw new IOException("fichier abîmé");
        }
        PackageManager pm = c.getPackageManager(); PackageInfo p = pm.getPackageArchiveInfo(f.getPath(), 0);
        return p != null && p.packageName.equals(c.getPackageName()) && p.versionCode > pm.getPackageInfo(c.getPackageName(), 0).versionCode ? p : null;
    }
    private static InputStream ouvrir(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection(); h.setConnectTimeout(15000); h.setReadTimeout(20000); h.setRequestProperty("User-Agent", "Overlay-Twitch"); return h.getInputStream();
    }
    private static byte[] toutLire(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] b = new byte[8192];
        for (int n; (n = in.read(b)) > 0; ) { o.write(b, 0, n); if (o.size() > 2_000_000) throw new IOException("trop long"); }
        return o.toByteArray();
    }
    private static String empreinte(File f) throws IOException, NoSuchAlgorithmException {
        StringBuilder s = new StringBuilder("sha256:"); for (byte x : MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(f.toPath()))) s.append(String.format("%02x", x)); return s.toString();
    }

    private static void proposer(Activity a, String version) {
        if (a.isFinishing() || a.isDestroyed()) return;
        new AlertDialog.Builder(a).setTitle("Mise à jour disponible").setMessage("La version " + version + " de l’appli est prête.\n\nÀ la fin, rouvre l’appli : tes raccourcis et ton PC sont gardés.")
            .setNegativeButton("Plus tard", null).setPositiveButton("Installer", (d, i) -> installer(a)).show();
    }

    static void installer(Activity a) {
        if (!a.getPackageManager().canRequestPackageInstalls()) {
            dire(a, "Autorise Overlay Twitch, puis reviens en arrière");
            a.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())), REGLAGE); return;
        }
        Context c = a.getApplicationContext(); PackageInstaller pi = c.getPackageManager().getPackageInstaller(); String action = c.getPackageName() + ".MAJ";
        BroadcastReceiver suite = new BroadcastReceiver() {
            @Override public void onReceive(Context x, Intent i) {
                int etat = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (etat == PackageInstaller.STATUS_PENDING_USER_ACTION) { a.startActivity(i.<Intent>getParcelableExtra(Intent.EXTRA_INTENT)); return; } // Android demande lui-même confirmation
                c.unregisterReceiver(this); if (etat != PackageInstaller.STATUS_SUCCESS && etat != PackageInstaller.STATUS_FAILURE_ABORTED) dire(c, "La mise à jour n’a pas pu s’installer");
            }
        };
        if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(suite, new IntentFilter(action), Context.RECEIVER_NOT_EXPORTED); else c.registerReceiver(suite, new IntentFilter(action), null, null);
        try {
            int id = pi.createSession(new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL));
            try (PackageInstaller.Session s = pi.openSession(id)) {
                try (OutputStream o = s.openWrite("appli", 0, fichier(c).length())) { Files.copy(fichier(c).toPath(), o); s.fsync(o); }
                s.commit(PendingIntent.getBroadcast(c, id, new Intent(action).setPackage(c.getPackageName()), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
            }
        } catch (IOException e) { c.unregisterReceiver(suite); dire(c, "La mise à jour n’a pas pu s’installer"); }
    }
    private static void dire(Context c, String t) { Toast.makeText(c, t, Toast.LENGTH_LONG).show(); }
}
