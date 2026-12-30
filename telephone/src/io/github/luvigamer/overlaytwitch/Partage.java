package io.github.luvigamer.overlaytwitch;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.drawable.Icon;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;

import javax.net.ssl.SSLSocket;

import org.json.JSONException;

/** Envoie l’écran du téléphone au PC associé, en images JPEG, tant que la personne ne l’arrête pas. Rien n’est enregistré. */
@SuppressWarnings("deprecation") // la taille réelle de l’écran, demandée de la même façon sur tous les Android depuis le 8
public final class Partage extends Service {
    private static final String CANAL = "ecran", ARRETER = "arreter";
    private static final int COTE = 1280, PAUSE = 50; // plus grand côté de l’image ; 20 images par seconde au plus
    static volatile boolean actif;

    private final Handler principal = new Handler(Looper.getMainLooper());
    private MediaProjection projection; private VirtualDisplay ecran;
    private volatile ImageReader lecteur; private volatile boolean fini; private Thread fil;

    static void lancer(Context c, int resultat, Intent accord) { c.startForegroundService(new Intent(c, Partage.class).putExtra("resultat", resultat).putExtra("accord", accord)); }
    static void arreter(Context c) { c.stopService(new Intent(c, Partage.class)); }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int f, int id) {
        if (i == null || ARRETER.equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CANAL, "Écran montré sur le PC", NotificationManager.IMPORTANCE_LOW));
        PendingIntent stop = PendingIntent.getService(this, 0, new Intent(this, Partage.class).setAction(ARRETER), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CANAL).setSmallIcon(R.drawable.i_telephone).setContentTitle("Ton écran est montré dans l’overlay").setOngoing(true)
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.i_fin), "Arrêter", stop).build()).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION); else startForeground(1, n);
        if (projection != null) return START_NOT_STICKY; // déjà en route
        Intent accord = i.getParcelableExtra("accord");
        projection = accord == null ? null : getSystemService(MediaProjectionManager.class).getMediaProjection(i.getIntExtra("resultat", Activity.RESULT_CANCELED), accord);
        if (projection == null) { stopSelf(); return START_NOT_STICKY; }
        projection.registerCallback(new MediaProjection.Callback() { @Override public void onStop() { stopSelf(); } }, principal); // arrêté depuis Android
        int[] t = taille(); lecteur = ImageReader.newInstance(t[0], t[1], PixelFormat.RGBA_8888, 2);
        ecran = projection.createVirtualDisplay("Overlay Twitch", t[0], t[1], t[2], DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, lecteur.getSurface(), null, principal);
        actif = true; fil = new Thread(this::envoyer); fil.start(); return START_NOT_STICKY;
    }
    // Le téléphone tourne : l’image tourne avec lui
    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c); if (ecran == null) return;
        int[] t = taille(); ImageReader avant = lecteur; if (avant.getWidth() == t[0] && avant.getHeight() == t[1]) return;
        ImageReader neuf = ImageReader.newInstance(t[0], t[1], PixelFormat.RGBA_8888, 2);
        ecran.resize(t[0], t[1], t[2]); ecran.setSurface(neuf.getSurface());
        synchronized (this) { lecteur = neuf; avant.close(); }
    }
    @Override public void onDestroy() {
        fini = true; actif = false; if (fil != null) fil.interrupt();
        if (ecran != null) ecran.release(); if (projection != null) projection.stop();
        synchronized (this) { if (lecteur != null) lecteur.close(); }
        super.onDestroy();
    }

    private int[] taille() {
        DisplayMetrics m = new DisplayMetrics(); getSystemService(WindowManager.class).getDefaultDisplay().getRealMetrics(m);
        float k = Math.min(1, (float) COTE / Math.max(m.widthPixels, m.heightPixels));
        return new int[]{Math.round(m.widthPixels * k) & ~1, Math.round(m.heightPixels * k) & ~1, Math.max(1, Math.round(m.densityDpi * k))};
    }

    private void envoyer() {
        String erreur = "Le PC ne répond plus : écran arrêté.";
        Liaison l = new Liaison(getApplicationContext(), getSharedPreferences("overlay", MODE_PRIVATE), null);
        try (SSLSocket s = l.ecran()) {
            DataOutputStream vers = new DataOutputStream(s.getOutputStream()); byte[] derniere = null; long envoyee = 0;
            while (!fini) {
                byte[] b = capturer(); long t = System.currentTimeMillis();
                if (b != null) derniere = b; else if (derniere == null || t - envoyee < 1000) { Thread.sleep(PAUSE); continue; } // écran immobile : une image par seconde suffit
                byte[] tout = new byte[4 + derniere.length]; int n = derniere.length;
                tout[0] = (byte) (n >> 24); tout[1] = (byte) (n >> 16); tout[2] = (byte) (n >> 8); tout[3] = (byte) n; System.arraycopy(derniere, 0, tout, 4, n);
                vers.write(tout); vers.flush(); envoyee = t;
                Thread.sleep(Math.max(1, PAUSE - (System.currentTimeMillis() - t)));
            }
        } catch (InterruptedException e) { return; }
        catch (Liaison.Refus e) { erreur = "Le PC a refusé l’écran. Mets Overlay Twitch à jour sur le PC (2.9 ou plus récent)."; }
        catch (GeneralSecurityException e) { erreur = "Rouvre l’appli, déverrouille, puis recommence."; }
        catch (IOException | JSONException e) { /* message par défaut */ }
        finally { l.fin(); }
        if (fini) return;
        String dit = erreur; principal.post(() -> { Toast.makeText(this, dit, Toast.LENGTH_LONG).show(); stopSelf(); });
    }

    private synchronized byte[] capturer() {
        if (fini) return null;
        try (Image i = lecteur.acquireLatestImage()) {
            if (i == null) return null;
            Image.Plane p = i.getPlanes()[0]; int large = p.getRowStride() / p.getPixelStride();
            Bitmap b = Bitmap.createBitmap(large, i.getHeight(), Bitmap.Config.ARGB_8888); b.copyPixelsFromBuffer(p.getBuffer());
            Bitmap c = large == i.getWidth() ? b : Bitmap.createBitmap(b, 0, 0, i.getWidth(), i.getHeight());
            ByteArrayOutputStream o = new ByteArrayOutputStream(200000); c.compress(Bitmap.CompressFormat.JPEG, 72, o);
            if (c != b) c.recycle(); b.recycle(); return o.toByteArray();
        }
    }
}
