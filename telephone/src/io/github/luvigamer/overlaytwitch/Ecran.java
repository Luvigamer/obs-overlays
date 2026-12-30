package io.github.luvigamer.overlaytwitch;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.graphics.drawable.RippleDrawable;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.view.DragEvent;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Le seul écran : association avec le PC, puis grille de raccourcis. */
public final class Ecran extends Activity implements Liaison.Ecoute {
    private static final int TEXTE = 0xffececee, DOUX = 0xffa9a9b0, TUILE = 0xff202022, ACTIF = 0xff3a3a3e, PLEIN = 0xffececee, CLAIR = 0xff6aa9ee;

    /** Un raccourci : ce qu’il envoie au PC, et son apparence. « v » vide pour un texte : demandé à chaque appui. */
    private static final class Raccourci {
        String id = UUID.randomUUID().toString(), nom, quoi, icone; Object v; int couleur;
        Raccourci(String nom, String quoi, Object v, String icone, int couleur) { this.nom = nom; this.quoi = quoi; this.v = v; this.icone = icone; this.couleur = couleur; }
        boolean bascule() { return quoi.equals("sound") || quoi.endsWith(".on"); }
        boolean aRemplir() { return quoi.equals("poll") || quoi.equals("give") || quoi.equals("cd") && !Integer.valueOf(0).equals(v); }
        JSONObject json() throws JSONException { return new JSONObject().put("id", id).put("nom", nom).put("quoi", quoi).put("v", v).put("icone", icone).put("couleur", couleur); }
        static Raccourci de(JSONObject o) throws JSONException {
            Raccourci r = new Raccourci(o.getString("nom"), o.getString("quoi"), o.opt("v"), o.getString("icone"), o.getInt("couleur")); r.id = o.getString("id"); return r;
        }
    }

    private static final int ECRAN = 4; // réponse d’Android au partage d’écran ; 1 : déverrouillage, 2 : caméra, 3 : Maj.REGLAGE
    private SharedPreferences prefs;
    private Liaison liaison;
    private final List<Raccourci> liste = new ArrayList<>();
    private JSONObject etat; // null : pas relié
    private String phrase = "", aLancer;
    private boolean modifie, verrouille, premiere;
    private FrameLayout racine; private Dialog scan;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("overlay", MODE_PRIVATE);
        liaison = new Liaison(getApplicationContext(), prefs, this);
        try { JSONArray a = new JSONArray(prefs.getString("raccourcis", "[]")); for (int i = 0; i < a.length(); i++) liste.add(Raccourci.de(a.getJSONObject(i))); }
        catch (JSONException e) { liste.clear(); }
        racine = new FrameLayout(this); racine.setFitsSystemWindows(true); racine.setFilterTouchesWhenObscured(true); // aucune autre appli ne peut se glisser par-dessus
        setContentView(racine); lire(getIntent()); dessiner(); Maj.chercher(this, false);
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); lire(i); if (etat != null) lancerDepuisAccueil(); }
    @Override protected void onResume() { super.onResume(); if (!verrouille) liaison.demarrer(); }
    @Override protected void onStop() { super.onStop(); if (scan != null) scan.dismiss(); liaison.arreter(); etat = null; dessiner(); }
    @Override protected void onDestroy() { liaison.fin(); super.onDestroy(); }
    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); if (liaison.associee()) dessiner(); }

    // Une autre appli peut ouvrir cet écran, mais pas deviner l’identifiant au hasard d’un raccourci
    private void lire(Intent i) { aLancer = i.getStringExtra("raccourci"); i.removeExtra("raccourci"); }
    private void lancerDepuisAccueil() {
        if (aLancer == null) return;
        String id = aLancer; aLancer = null;
        for (Raccourci r : liste) if (r.id.equals(id)) { lancer(r); if (!r.aRemplir() || r.v != null) { dire(r.nom); moveTaskToBack(true); } return; }
        dire("Ce raccourci n’existe plus dans l’appli");
    }

    /* ---------- Nouvelles de la connexion (reçues hors du fil d’affichage) ---------- */
    @Override public void phrase(String t) { runOnUiThread(() -> { phrase = t; dessinerEtat(); }); }
    @Override public void etat(JSONObject e) { runOnUiThread(() -> { boolean avant = etat != null; etat = e; if (!avant) phrase = ""; if (premiere) { premiere = false; liste.addAll(depart(e)); garder(); } dessiner(); lancerDepuisAccueil(); }); }
    @Override public void coupe() { runOnUiThread(() -> { if (etat == null) return; etat = null; dessiner(); }); }
    @Override public void refuse() { runOnUiThread(() -> dire("Le PC a refusé cette commande")); }
    @Override public void associe() { runOnUiThread(() -> { premiere = liste.isEmpty(); dessiner(); }); }
    @Override public void oublie(String pourquoi) { runOnUiThread(() -> { etat = null; phrase = pourquoi; dessiner(); }); }
    @Override public void deverrouiller() { runOnUiThread(this::demanderVerrou); }

    @SuppressWarnings("deprecation") // la seule façon commune à tous les Android depuis le 8 : empreinte, visage, code ou schéma
    private void demanderVerrou() {
        verrouille = true; phrase = "Déverrouille pour piloter l’overlay."; dessinerEtat();
        Intent i = getSystemService(KeyguardManager.class).createConfirmDeviceCredentialIntent("Overlay Twitch", "Confirme que c’est toi pour te relier au PC");
        if (i != null) startActivityForResult(i, 1);
    }
    @Override protected void onActivityResult(int code, int resultat, Intent i) {
        if (code == 1) { verrouille = resultat != RESULT_OK; dessinerEtat(); }
        if (code == ECRAN && resultat == RESULT_OK && i != null) { Partage.lancer(this, resultat, i); racine.postDelayed(this::dessiner, 600); }
        if (code == Maj.REGLAGE && getPackageManager().canRequestPackageInstalls()) Maj.installer(this);
    }

    /* ---------- Raccourcis ---------- */
    private static List<Raccourci> depart(JSONObject etat) {
        List<Raccourci> l = new ArrayList<>(); Map<String, List<Raccourci>> c = catalogue(etat);
        l.addAll(c.get("Dispositions")); l.addAll(c.get("Afficher ou masquer").subList(0, 4)); l.add(c.get("Actions").get(0)); return l;
    }
    private static Map<String, List<Raccourci>> catalogue(JSONObject etat) {
        Map<String, List<Raccourci>> m = new LinkedHashMap<>(); List<Raccourci> l = new ArrayList<>(); m.put("Dispositions", l);
        String[][] e = {{"Live", "", "obs"}, {"Début", "debut", "tout"}, {"Pause", "pause", "pause"}, {"Fin", "fin", "fin"}};
        JSONArray d = etat == null ? null : etat.optJSONArray("scenes"); // un PC d’avant la 2.9 n’en envoie pas : ses quatre écrans fixes
        if (d == null) for (String[] x : e) l.add(new Raccourci(x[0], "onAir", x[1], x[2], CLAIR));
        else for (int i = 0; i < d.length(); i++) { JSONObject x = d.optJSONObject(i); if (x != null) l.add(new Raccourci(x.optString("n"), "onAir", x.optString("id"), "ecrans", CLAIR)); }
        m.put("Afficher ou masquer", l = new ArrayList<>());
        String[][] b = {{"Chat", "chat", "chat"}, {"Musique", "music", "musique"}, {"Alertes", "alert", "alertes"}, {"Objectif", "goal", "follow"}, {"Sondage", "poll", "blocs"}};
        for (String[] x : b) { l.add(new Raccourci(x[0], x[1] + ".on", null, x[2], 0xff58b987)); if (x[1].equals("alert")) l.add(new Raccourci("Son des alertes", "sound", null, "so", 0xff58b987)); }
        for (String[] x : b) l.add(new Raccourci(x[0] + " (vertical)", "vert." + x[1] + ".on", null, x[2], 0xff58b987));
        m.put("Actions", l = new ArrayList<>()); int o = 0xffe2955a;
        l.add(new Raccourci("Vider le chat", "clear", null, "vider", o));
        l.add(new Raccourci("Lancer un sondage", "poll", null, "blocs", o)); l.add(new Raccourci("Finir le sondage", "pollEnd", null, "blocs", o));
        l.add(new Raccourci("Ouvrir un tirage", "give", null, "gift", o)); l.add(new Raccourci("Tirer un gagnant", "draw", null, "prime", o)); l.add(new Raccourci("Fermer le tirage", "giveStop", null, "gift", o));
        l.add(new Raccourci("Compte à rebours", "cd", null, "temps", o)); l.add(new Raccourci("Arrêter le rebours", "cd", 0, "temps", o));
        JSONArray c = etat == null ? null : etat.optJSONArray("compteurs");
        if (c != null && c.length() > 0) {
            m.put("Compteurs", l = new ArrayList<>());
            for (int i = 0; i < c.length(); i++) {
                JSONObject x = c.optJSONObject(i);
                for (String[] s : new String[][]{{" +1", "+1"}, {" −1", "-1"}, {" à zéro", "=0"}})
                    try { l.add(new Raccourci(x.getString("nom") + s[0], "count", new JSONObject().put("cmd", x.getString("cmd")).put("v", s[1]), "application", 0xffe5b84a)); } catch (JSONException ignore) { } // compteur sans nom
            }
        }
        m.put("Tester une alerte", l = new ArrayList<>());
        Object[][] t = {{"Follow", "follow", 0xffef7d95}, {"Sub", "sub", 0xffe5b84a}, {"Prime", "prime", 0xff6aa9ee}, {"Réabo", "resub", 0xff58b987}, {"Sub offert", "gift", 0xffe2955a}, {"Subs offerts", "giftN", 0xffe37a72},
            {"Raid", "raid", 0xffa991e0}, {"Bits", "bits", 0xff5cc3d0}, {"Points", "reward", 0xff9dc46a}, {"Shoutout", "so", 0xff7fa6d8}};
        for (Object[] x : t) l.add(new Raccourci((String) x[0], "test", x[1], (String) x[1], (Integer) x[2]));
        return m;
    }
    private void garder() {
        JSONArray a = new JSONArray();
        try { for (Raccourci r : liste) a.put(r.json()); } catch (JSONException e) { throw new IllegalStateException(e); }
        prefs.edit().putString("raccourcis", a.toString()).apply();
    }
    private JSONObject regles() { return etat == null ? new JSONObject() : etat.optJSONObject("regles"); }
    private boolean estActif(Raccourci r) { return r.bascule() ? regles().optBoolean(r.quoi) : r.quoi.equals("onAir") && r.v.equals(regles().opt("onAir")); }

    private void lancer(Raccourci r) {
        if (etat == null) { dire("Pas relié au PC"); return; }
        if (r.aRemplir() && r.v == null) remplir(r, "Envoyer", v -> { if (v != null) liaison.envoyer(r.quoi, v); });
        else liaison.envoyer(r.quoi, r.bascule() ? (Object) !regles().optBoolean(r.quoi) : r.v);
    }

    /** Demande le texte d’un sondage, d’un tirage ou d’un rebours. Rend null si c’est laissé vide. */
    private void remplir(Raccourci r, String bouton, Consumer<Object> suite) {
        boolean sondage = r.quoi.equals("poll"), minutes = r.quoi.equals("cd");
        EditText t = champ(sondage ? "Quel jeu ce soir ?\nMinecraft\nRocket League" : minutes ? "Minutes (600 au maximum)" : "Lot à gagner", sondage ? 300 : minutes ? 3 : 100);
        t.setInputType(minutes ? InputType.TYPE_CLASS_NUMBER : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | (sondage ? InputType.TYPE_TEXT_FLAG_MULTI_LINE : 0));
        t.setGravity(Gravity.TOP | Gravity.START);
        String aide = (sondage ? "La question, puis un choix par ligne. " : "") + (bouton.equals("Envoyer") ? "" : "Laisse vide pour l’écrire à chaque appui.");
        if (r.v != null) t.setText(sondage ? ((String) r.v).replace(" | ", "\n") : String.valueOf(r.v));
        AlertDialog d = boite(r.nom).setMessage(aide.isEmpty() ? null : aide.trim()).setView(marge(t)).setNegativeButton("Annuler", null).setPositiveButton(bouton, null).show();
        // Bouton branché après coup : une saisie incomplète ne ferme pas la fenêtre
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(x -> {
            String s = t.getText().toString().trim();
            if (s.isEmpty()) { if (bouton.equals("Envoyer")) { t.setError("À remplir"); return; } suite.accept(null); d.dismiss(); return; }
            if (sondage) { String[] p = s.split("\\s*\\n\\s*"); if (p.length < 3 || p.length > 6) { t.setError("Une question et 2 à 5 choix"); return; } s = TextUtils.join(" | ", p); }
            if (minutes && Integer.parseInt(s) > 600) { t.setError("600 au maximum"); return; }
            suite.accept(minutes ? (Object) Integer.valueOf(s) : s); d.dismiss();
        });
    }

    private void ajouter() {
        Map<String, List<Raccourci>> c = catalogue(etat); String[] noms = c.keySet().toArray(new String[0]);
        boite("Ajouter un raccourci").setItems(noms, (d, i) -> {
            List<Raccourci> l = c.get(noms[i]); String[] n = new String[l.size()]; for (int k = 0; k < n.length; k++) n[k] = l.get(k).nom;
            boite(noms[i]).setItems(n, (d2, k) -> {
                Raccourci r = l.get(k); Runnable fini = () -> { liste.add(r); garder(); dessiner(); };
                if (r.aRemplir()) remplir(r, "Ajouter", v -> { r.v = v; fini.run(); }); else fini.run();
            }).show();
        }).show();
    }
    private void modifier(Raccourci r) {
        List<String> n = new ArrayList<>(); List<Runnable> a = new ArrayList<>();
        n.add("Renommer"); a.add(() -> {
            EditText t = champ("Nom", 30); t.setText(r.nom);
            boite("Renommer").setView(marge(t)).setNegativeButton("Annuler", null).setPositiveButton("Renommer", (d, x) -> { String s = t.getText().toString().trim(); if (!s.isEmpty()) { r.nom = s; garder(); dessiner(); } }).show();
        });
        if (r.aRemplir()) { n.add("Changer le contenu"); a.add(() -> remplir(r, "Enregistrer", v -> { r.v = v; garder(); })); }
        n.add("Placer en premier"); a.add(() -> { liste.remove(r); liste.add(0, r); garder(); dessiner(); });
        ShortcutManager sm = getSystemService(ShortcutManager.class);
        if (sm != null && sm.isRequestPinShortcutSupported()) { n.add("Mettre sur l’écran d’accueil"); a.add(() -> sm.requestPinShortcut(new ShortcutInfo.Builder(this, r.id).setShortLabel(r.nom).setIcon(Icon.createWithResource(this, R.mipmap.ic))
            .setIntent(new Intent(this, Ecran.class).setAction(Intent.ACTION_VIEW).putExtra("raccourci", r.id)).build(), null)); }
        n.add("Supprimer"); a.add(() -> { liste.remove(r); garder(); dessiner(); });
        boite(r.nom).setItems(n.toArray(new String[0]), (d, i) -> a.get(i).run()).show();
    }

    /* ---------- Affichage ---------- */
    private TextView ligne;
    private void dessiner() {
        racine.removeAllViews(); boolean relie = etat != null;
        if (relie) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // il reste posé à côté du clavier pendant le live
        if (liaison.associee()) racine.addView(grille()); else { modifie = false; racine.addView(association()); }
        dessinerEtat();
    }
    private void dessinerEtat() {
        if (ligne == null) return;
        boolean relie = etat != null;
        ligne.setText(!relie ? phrase : etat.optInt("sources") > 0 ? "Relié au PC" : "Relié au PC. L’overlay n’est pas ouvert dans OBS.");
        ligne.setTextColor(relie || !liaison.associee() ? TEXTE : DOUX);
        ligne.setOnClickListener(verrouille ? v -> demanderVerrou() : null); ligne.setClickable(verrouille);
    }

    private View association() {
        LinearLayout c = colonne(); c.setPadding(dp(24), dp(32), dp(24), dp(24));
        c.addView(texte("Relier ton PC", 22, TEXTE)); c.addView(espace(16));
        c.addView(texte("1. Sur le PC, ouvre Overlay Twitch, onglet Contrôle.\n2. Coche «\u00a0Autoriser mes téléphones\u00a0», puis «\u00a0Associer un téléphone\u00a0».\n3. Scanne le QR code affiché, ou tape le code.", 15, DOUX)); c.addView(espace(20));
        if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            Button q = bouton("Scanner le QR code", PLEIN); q.setOnClickListener(v -> { if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) scanner(); else requestPermissions(new String[]{Manifest.permission.CAMERA}, 2); });
            c.addView(q, new LinearLayout.LayoutParams(-1, dp(52))); c.addView(espace(24));
        }
        EditText code = champ("Code", 13), ip = champ("Adresse du PC (facultatif)", 15);
        code.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD); code.setTextSize(22); code.setLetterSpacing(.1f); // ni suggestions ni historique du clavier
        ip.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        c.addView(code); c.addView(espace(8)); c.addView(ip); c.addView(espace(16));
        Button b = bouton("Associer", TUILE);
        b.setOnClickListener(v -> {
            String t = code.getText().toString().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", ""), a = ip.getText().toString().trim();
            if (t.length() != 10) { code.setError("10 lettres et chiffres"); return; }
            if (!a.isEmpty() && !a.matches("\\d{1,3}(\\.\\d{1,3}){3}")) { ip.setError("Comme 192.168.1.20"); return; }
            liaison.associer(t, a.isEmpty() ? Collections.emptyList() : Collections.singletonList(a));
        });
        c.addView(b, new LinearLayout.LayoutParams(-1, dp(48))); c.addView(espace(16));
        ligne = texte("", 14, TEXTE); ligne.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE); c.addView(ligne);
        if (!getSystemService(KeyguardManager.class).isDeviceSecure()) { c.addView(espace(16)); c.addView(texte("Ton téléphone n’a pas de code ni d’empreinte : toute personne qui le prend pourra piloter ton overlay.", 14, 0xffe5b84a)); }
        ScrollView s = new ScrollView(this); s.addView(c); return s;
    }

    @Override public void onRequestPermissionsResult(int n, String[] p, int[] r) {
        if (n == 2 && r.length > 0) { if (r[0] == PackageManager.PERMISSION_GRANTED) scanner(); else dire("Sans la caméra, tape le code affiché sur le PC"); }
    }
    private static final Pattern QR = Pattern.compile("OVERLAY-TWITCH:([2-9A-HJ-NP-Z]{10})((?::\\d{1,3}(?:\\.\\d{1,3}){3}){0,5})");
    private void scanner() {
        Dialog d = scan = new Dialog(this, R.style.Theme); LinearLayout c = colonne(); c.setGravity(Gravity.CENTER); c.setFitsSystemWindows(true);
        TextView aide = texte("Vise le QR code affiché sur le PC", 16, TEXTE); aide.setGravity(Gravity.CENTER); aide.setPadding(dp(24), dp(20), dp(24), dp(20)); aide.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE); c.addView(aide);
        FrameLayout f = new FrameLayout(this); c.addView(f, new LinearLayout.LayoutParams(-1, 0, 1));
        f.addView(new Lecteur(this, t -> {
            Matcher m = QR.matcher(t); if (!m.matches()) { aide.setText("Ce n’est pas le QR code d’Overlay Twitch"); return; }
            racine.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); d.dismiss();
            liaison.associer(m.group(1), m.group(2).isEmpty() ? Collections.emptyList() : Arrays.asList(m.group(2).substring(1).split(":")));
        }, () -> { d.dismiss(); dire("La caméra ne répond pas. Tape le code affiché sur le PC."); }), new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        Button b = bouton("Annuler", TUILE); b.setOnClickListener(v -> d.dismiss()); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(52)); p.setMargins(dp(24), dp(20), dp(24), dp(20)); c.addView(b, p);
        d.setContentView(c); d.show();
    }

    /** Android demande ensuite son propre accord, à chaque fois. */
    @SuppressWarnings("deprecation")
    private void montrer() {
        if (Partage.actif) { Partage.arreter(this); racine.postDelayed(this::dessiner, 300); return; }
        boite("Montrer ton écran ?").setMessage("Tes viewers verront tout ce qui s’affiche : messages, notifications, mots de passe. Active « Ne pas déranger » avant.\n\nSur le PC, ajoute le bloc « Écran du téléphone ».").setNegativeButton("Annuler", null)
            .setPositiveButton("Continuer", (d, x) -> startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(), ECRAN)).show();
    }

    private View grille() {
        LinearLayout c = colonne();
        LinearLayout haut = new LinearLayout(this); haut.setGravity(Gravity.CENTER_VERTICAL); haut.setPadding(dp(16), dp(8), dp(8), dp(8));
        ligne = texte("", 14, TEXTE); ligne.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE); haut.addView(ligne, new LinearLayout.LayoutParams(0, -2, 1));
        Button m = bouton(modifie ? "Terminé" : "Modifier", modifie ? PLEIN : TUILE); m.setOnClickListener(v -> { modifie = !modifie; dessiner(); });
        haut.addView(m, new LinearLayout.LayoutParams(-2, dp(48))); c.addView(haut);
        int large = getResources().getConfiguration().screenWidthDp, n = Math.max(2, large / 116);
        GridLayout g = new GridLayout(this); g.setColumnCount(n); g.setPadding(dp(8), 0, dp(8), dp(16));
        for (int i = 0; i < liste.size(); i++) g.addView(tuile(liste.get(i), i), place());
        if (modifie || liste.isEmpty()) { View p = carreau("Ajouter", R.drawable.i_plus, DOUX, false); p.setOnClickListener(v -> ajouter()); g.addView(p, place()); }
        for (int i = g.getChildCount(); i < n; i++) g.addView(new View(this), place()); // garde la largeur des colonnes
        ScrollView s = new ScrollView(this); LinearLayout dedans = colonne(); s.addView(dedans); dedans.addView(g);
        if (!modifie && etat != null) { Button e = bouton(Partage.actif ? "Arrêter de montrer mon écran" : "Montrer mon écran", Partage.actif ? PLEIN : TUILE); e.setOnClickListener(v -> montrer()); LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(-1, dp(48)); q.setMargins(dp(12), 0, dp(12), dp(16)); dedans.addView(e, q); }
        if (modifie) {
            TextView aide = texte("Touche un raccourci pour le changer. Appuie longtemps pour le déplacer.", 13, DOUX); aide.setPadding(dp(16), 0, dp(16), dp(16)); dedans.addView(aide);
            Button u = bouton("Chercher une mise à jour", TUILE); u.setOnClickListener(v -> Maj.chercher(this, true)); LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(-2, dp(48)); q.setMargins(dp(12), 0, 0, dp(12)); dedans.addView(u, q);
            Button o = bouton("Oublier ce PC", TUILE); o.setTextColor(0xfff09b99); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, dp(48)); p.setMargins(dp(12), 0, 0, dp(24)); dedans.addView(o, p);
            o.setOnClickListener(v -> boite("Oublier ce PC ?").setMessage("Tes raccourcis restent. Il faudra un nouveau code pour te relier.").setNegativeButton("Annuler", null).setPositiveButton("Oublier", (d, x) -> { liaison.oublier(); oublie(""); }).show());
        }
        c.addView(s, new LinearLayout.LayoutParams(-1, 0, 1)); return c;
    }
    private View tuile(Raccourci r, int i) {
        boolean on = estActif(r); int icone = getResources().getIdentifier("i_" + r.icone.toLowerCase(Locale.ROOT), "drawable", getPackageName());
        View v = carreau(r.nom, icone, r.couleur, on); v.setAlpha(etat != null || modifie ? 1 : .45f);
        if (r.bascule() || r.quoi.equals("onAir")) v.setContentDescription(r.nom + (on ? ", activé" : ", désactivé"));
        if (!modifie) { v.setOnClickListener(x -> { x.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); lancer(r); }); return v; }
        v.setOnClickListener(x -> modifier(r));
        v.setOnLongClickListener(x -> x.startDragAndDrop(ClipData.newPlainText("", ""), new View.DragShadowBuilder(x), r, 0));
        v.setOnDragListener((x, e) -> {
            if (!(e.getLocalState() instanceof Raccourci)) return false;
            if (e.getAction() == DragEvent.ACTION_DROP) { Raccourci q = (Raccourci) e.getLocalState(); liste.remove(q); liste.add(Math.min(i, liste.size()), q); garder(); x.post(this::dessiner); }
            else if (e.getAction() == DragEvent.ACTION_DRAG_ENTERED) x.setAlpha(.5f); else if (e.getAction() == DragEvent.ACTION_DRAG_EXITED) x.setAlpha(1);
            return true;
        });
        return v;
    }
    private View carreau(String nom, int icone, int couleur, boolean on) {
        LinearLayout t = colonne(); t.setGravity(Gravity.CENTER); t.setPadding(dp(6), dp(10), dp(6), dp(10)); t.setFocusable(true); t.setContentDescription(nom);
        t.setBackground(fond(on ? ACTIF : TUILE, on ? DOUX : 0)); t.setMinimumHeight(dp(92));
        ImageView i = new ImageView(this); i.setImageResource(icone); i.setImageTintList(ColorStateList.valueOf(couleur)); t.addView(i, new LinearLayout.LayoutParams(dp(28), dp(28)));
        TextView n = texte(nom, 13, TEXTE); n.setGravity(Gravity.CENTER); n.setMaxLines(2); n.setEllipsize(TextUtils.TruncateAt.END); n.setPadding(0, dp(8), 0, 0); t.addView(n);
        return t;
    }
    private GridLayout.LayoutParams place() {
        GridLayout.LayoutParams p = new GridLayout.LayoutParams(GridLayout.spec(GridLayout.UNDEFINED, GridLayout.FILL), GridLayout.spec(GridLayout.UNDEFINED, GridLayout.FILL, 1f));
        p.width = 0; p.setMargins(dp(4), dp(4), dp(4), dp(4)); return p;
    }

    /* ---------- Petites pièces ---------- */
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private void dire(String t) { Toast.makeText(this, t, Toast.LENGTH_SHORT).show(); }
    private AlertDialog.Builder boite(String titre) { return new AlertDialog.Builder(this).setTitle(titre); }
    private LinearLayout colonne() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); return l; }
    private View espace(int h) { View v = new View(this); v.setLayoutParams(new LinearLayout.LayoutParams(1, dp(h))); return v; }
    private View marge(View v) { FrameLayout f = new FrameLayout(this); f.setPadding(dp(20), dp(8), dp(20), 0); f.addView(v); return f; }
    private TextView texte(String s, int taille, int couleur) { TextView t = new TextView(this); t.setText(s); t.setTextSize(taille); t.setTextColor(couleur); t.setLineSpacing(0, 1.2f); return t; }
    private RippleDrawable fond(int couleur, int bord) {
        GradientDrawable d = new GradientDrawable(); d.setColor(couleur); d.setCornerRadius(dp(14)); if (bord != 0) d.setStroke(dp(1), bord);
        return new RippleDrawable(ColorStateList.valueOf(0x33ffffff), d, null);
    }
    private Button bouton(String s, int couleur) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextSize(15); b.setTextColor(couleur == PLEIN ? 0xff161617 : Color.WHITE); b.setBackground(fond(couleur, 0)); b.setStateListAnimator(null); b.setMinWidth(0); b.setPadding(dp(16), 0, dp(16), 0); return b;
    }
    private EditText champ(String indice, int max) { EditText t = new EditText(this); t.setHint(indice); t.setContentDescription(null); t.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)}); return t; }
}
