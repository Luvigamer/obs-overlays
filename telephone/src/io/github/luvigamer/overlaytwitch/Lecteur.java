package io.github.luvigamer.overlaytwitch;

import android.content.Context;
import android.hardware.Camera;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.SurfaceView;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;

import java.io.IOException;
import java.util.Collections;
import java.util.function.Consumer;

/** L’image de la caméra, où un QR code est cherché en continu. Rien n’est enregistré ni envoyé. */
@SuppressWarnings("deprecation") // l’ancienne interface de la caméra marche sur tous les Android depuis le 8, avec dix fois moins de code
final class Lecteur extends SurfaceView implements SurfaceHolder.Callback, Camera.PreviewCallback {
    private final Consumer<String> lu; private final Runnable panne;
    private Camera cam; private int angle; private Camera.Size taille;

    Lecteur(Context c, Consumer<String> lu, Runnable panne) { super(c); this.lu = lu; this.panne = panne; getHolder().addCallback(this); }

    @Override public void surfaceCreated(SurfaceHolder h) {
        try {
            int n = Camera.getNumberOfCameras(), id = 0; Camera.CameraInfo info = new Camera.CameraInfo();
            for (int i = n - 1; i >= 0; i--) { Camera.getCameraInfo(i, info); if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) id = i; }
            Camera.getCameraInfo(id, info); angle = info.orientation;
            cam = Camera.open(id);
            Camera.Parameters p = cam.getParameters();
            for (Camera.Size s : p.getSupportedPreviewSizes()) if (taille == null || ecart(s) < ecart(taille)) taille = s;
            p.setPreviewSize(taille.width, taille.height);
            if (p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            cam.setParameters(p); cam.setPreviewDisplay(h); tourner(); cam.startPreview(); cam.setOneShotPreviewCallback(this);
        } catch (IOException | RuntimeException e) { surfaceDestroyed(h); panne.run(); } // prise par une autre appli, ou coupée dans les réglages
    }
    private static int ecart(Camera.Size s) { return Math.abs(s.width - 1280) + Math.abs(s.height - 720); }
    @Override public void surfaceChanged(SurfaceHolder h, int f, int l, int t) { if (cam != null) tourner(); }
    @Override public void surfaceDestroyed(SurfaceHolder h) { if (cam != null) { cam.setOneShotPreviewCallback(null); cam.release(); cam = null; } }

    private int sens() { int r = getDisplay() == null ? Surface.ROTATION_0 : getDisplay().getRotation(); return (angle - r * 90 + 360) % 360; }
    private void tourner() { cam.setDisplayOrientation(sens()); requestLayout(); }
    @Override protected void onMeasure(int l, int h) { // garde les proportions de l’image
        int w = MeasureSpec.getSize(l), t = MeasureSpec.getSize(h);
        if (taille != null) { boolean debout = sens() % 180 != 0; float r = debout ? (float) taille.width / taille.height : (float) taille.height / taille.width; if (w * r > t) w = Math.round(t / r); else t = Math.round(w * r); }
        setMeasuredDimension(w, t);
    }

    @Override public void onPreviewFrame(byte[] image, Camera c) {
        int l = taille.width, h = taille.height;
        new Thread(() -> {
            String t = lire(image, l, h);
            post(() -> { if (cam == null) return; cam.setOneShotPreviewCallback(this); if (t != null) lu.accept(t); });
        }).start(); // une image à la fois : la suivante n’est demandée qu’ici
    }
    static String lire(byte[] image, int l, int h) {
        try { return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new PlanarYUVLuminanceSource(image, l, h, 0, 0, l, h, false))), Collections.singletonMap(DecodeHintType.TRY_HARDER, true)).getText(); }
        catch (ReaderException e) { return null; } // pas de QR code sur cette image
    }
}
