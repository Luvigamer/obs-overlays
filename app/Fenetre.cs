// Fenêtre de l’application Windows : la page s’affiche dans WebView2, le moteur Edge déjà présent dans Windows.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Windows.ApplicationModel;

[assembly: AssemblyTitle("Overlay Twitch")]
[assembly: AssemblyProduct("Overlay Twitch")]
[assembly: AssemblyDescription("Overlay de stream pour OBS et TikTok Studio")]
[assembly: AssemblyCompany("Luvigamer")]
[assembly: AssemblyCopyright("Licence MIT, github.com/Luvigamer/obs-overlays")]
[assembly: AssemblyVersion("2.9.1.0")]
[assembly: AssemblyFileVersion("2.9.1.0")]

public static class Programme
{
    public const int Port = 17171; // fixe : il est dans le lien collé dans OBS
    public const string Version = "2.9.1";
    public static readonly string Nom = Boutique.Nom ?? "Overlay Twitch";
    public static readonly string Dossier = Boutique.Dossier ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Nom);

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);

    public static byte[] Ressource(string nom)
    {
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(nom))
        {
            if (s == null) return null;
            var m = new MemoryStream(); s.CopyTo(m); return m.ToArray();
        }
    }

    // Posés sur le disque plutôt que chargés en mémoire : un antivirus peut y vérifier la signature de Microsoft
    static string Composant(string nom)
    {
        var f = Path.Combine(Dossier, "Composants", nom); var b = Ressource(nom);
        if (b == null) return null;
        if (!File.Exists(f) || !File.ReadAllBytes(f).SequenceEqual(b)) { Directory.CreateDirectory(Path.GetDirectoryName(f)); File.WriteAllBytes(f, b); }
        return f;
    }

    [STAThread]
    static void Main()
    {
        // Les composants de Microsoft sont rangés dans l’exe
        AppDomain.CurrentDomain.AssemblyResolve += (o, e) => { var f = Composant(new AssemblyName(e.Name).Name + ".dll"); return f == null ? null : Assembly.LoadFrom(f); };
        bool premier, relancer = false;
        using (new Mutex(true, "OverlayTwitch-" + Port, out premier))
        {
            if (!premier) { Ramener(); return; }
            Application.EnableVisualStyles();
            relancer = Lancer();
        }
        if (relancer) Process.Start(Application.ExecutablePath); // après avoir rendu le mutex et le port
    }
    static void Ramener()
    {
        foreach (var p in Process.GetProcessesByName(Process.GetCurrentProcess().ProcessName))
            if (p.MainWindowHandle != IntPtr.Zero) { if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
    }

    [MethodImpl(MethodImplOptions.NoInlining)] // WebView2 ne doit être cherché qu’après AssemblyResolve
    static bool Lancer()
    {
        Directory.CreateDirectory(Dossier);
        var page = System.Text.Encoding.UTF8.GetString(Ressource("index.html")).Replace("Overlay Twitch", Nom);
        var serveur = new Serveur(Port, Path.Combine(Dossier, "reglages.json"), page, Version);
        serveur.AvecWindows = AvecWindows;
        try { serveur.Demarrer(); }
        catch (SocketException) { MessageBox.Show("Un autre logiciel utilise déjà le port " + Port + ". Ferme-le, puis relance " + Nom + ".", Nom, MessageBoxButtons.OK, MessageBoxIcon.Warning); return false; }
        new Thread(() => { try { Musique.Suivre(serveur.Musique, serveur.Pochette); } catch (Exception) { } }) { IsBackground = true }.Start(); // sans elle, le reste marche
        CoreWebView2Environment.SetLoaderDllFolderPath(Path.GetDirectoryName(Composant("WebView2Loader.dll")));
        var f = new Fenetre(serveur, "http://localhost:" + Port + "/", Path.Combine(Dossier, "Navigateur"));
        Application.Run(f);
        serveur.Arreter();
        if (f.ADesinstaller) Effacer();
        return f.MisAJour;
    }

    const string Demarrage = @"Software\Microsoft\Windows\CurrentVersion\Run";
    static bool AvecWindows(bool? on)
    {
        if (Boutique.Nom != null) return Boutique.AvecWindows(on);
        using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(Demarrage))
        {
            if (on == true) k.SetValue(Nom, "\"" + Application.ExecutablePath + "\""); else if (on == false) k.DeleteValue(Nom, false);
            return k.GetValue(Nom) != null;
        }
    }

    static void Effacer()
    {
        AvecWindows(false);
        // Un programme ouvert ne peut pas s’effacer : on le montre, la personne le met à la corbeille
        if (!Vider(Dossier)) MessageBox.Show("Certains fichiers n’ont pas pu être supprimés. Efface ce dossier :\n" + Dossier, Nom, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        Process.Start("explorer.exe", "/select,\"" + Application.ExecutablePath + "\"");
    }
    // Efface tout sauf Composants, encore utilisé par ce programme et sans rien de personnel
    public static bool Vider(string dossier)
    {
        for (int i = 0; ; i++)
        {
            try
            {
                foreach (var d in Directory.GetDirectories(dossier)) if (Path.GetFileName(d) != "Composants") Directory.Delete(d, true);
                foreach (var f in Directory.GetFiles(dossier)) File.Delete(f);
                return true;
            }
            catch (IOException) { } catch (UnauthorizedAccessException) { }
            if (i >= 50) return false; // WebView2 met parfois quelques secondes à lâcher ses fichiers
            Thread.Sleep(200);
        }
    }
}

// Version du Microsoft Store : son nom, son dossier et son démarrage sont gérés par Windows. Nom reste null pour l’exe seul.
static class Boutique
{
    public static readonly string Nom, Dossier;
    static Boutique()
    {
        try { Nom = Package.Current.DisplayName; } catch (InvalidOperationException) { return; }
        Dossier = Windows.Storage.ApplicationData.Current.LocalFolder.Path;
    }
    public static bool AvecWindows(bool? on)
    {
        var t = Musique.Fin(StartupTask.GetAsync("demarrage"));
        if (on == false) t.Disable();
        // Coupé dans les réglages de Windows : seule la personne peut le remettre
        else if (on == true && Musique.Fin(t.RequestEnableAsync()) == StartupTaskState.DisabledByUser) Process.Start("ms-settings:startupapps");
        return t.State == StartupTaskState.Enabled;
    }
}

public class Fenetre : Form
{
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int t);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr apres, int x, int y, int l, int t, int options);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    MiseAJour maj; bool cadre, page = true, prete; // page : WebView2 est là ; prete : la page écoute
    bool sansBarre; // la page dessine elle-même les boutons réduire, agrandir et fermer
    readonly Serveur serveur; readonly string home, profil;
    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(14, 14, 15) };
    readonly Button retour = new Button { Dock = DockStyle.Top, Text = "← Retour à " + Programme.Nom, Visible = false, FlatStyle = FlatStyle.Flat, ForeColor = Color.White, BackColor = Color.FromArgb(22, 22, 23), TextAlign = ContentAlignment.MiddleLeft };
    public bool ADesinstaller, MisAJour;

    public Fenetre(Serveur serveur, string home, string profil)
    {
        this.serveur = serveur; this.home = home; this.profil = profil;
        Text = Programme.Nom; BackColor = Color.FromArgb(14, 14, 15); StartPosition = FormStartPosition.Manual;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        float z; using (var g = CreateGraphics()) z = g.DpiX / 96;
        // CreateGraphics crée déjà la fenêtre : « CenterScreen » la centrait à sa taille de départ, minuscule, et elle débordait ensuite en bas à droite
        bool plein; var p = Retrouver(z, out plein); Bounds = place = p;
        MinimumSize = new Size((int)(1000 * z), (int)(560 * z));
        if (plein) WindowState = FormWindowState.Maximized;
        retour.Height = (int)(36 * z); retour.FlatAppearance.BorderSize = 0;
        retour.Click += (o, e) => web.CoreWebView2.Navigate(home);
        Controls.Add(web); Controls.Add(retour);
        serveur.Desinstaller = () => BeginInvoke((Action)Desinstaller);
        Load += async (o, e) =>
        {
            if (Boutique.Nom == null) new Thread(() => { MiseAJour.Nettoyer(Application.ExecutablePath); ChercherMaj(false); }) { IsBackground = true }.Start(); // le Store met à jour la sienne
            try
            {
                // Juste après une mise à jour, l’ancien moteur peut encore se fermer : s’il a d’autres options, Windows refuse le nouveau (0x8007139F). On réessaie pendant 20 secondes
                for (int i = 0; web.CoreWebView2 == null; i++)
                {
                    if (i > 0) await System.Threading.Tasks.Task.Delay(500);
                    try { await web.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, profil, new CoreWebView2EnvironmentOptions("--disable-features=WebRtcHideLocalIpsWithMdns"))); }
                    catch (COMException x) { if (x.HResult != unchecked((int)0x8007139F) || i >= 40) throw; }
                }
                var s = web.CoreWebView2.Settings; s.AreDevToolsEnabled = false; s.IsStatusBarEnabled = false; s.IsZoomControlEnabled = false;
                web.CoreWebView2.WebMessageReceived += Bouton;
                // La webcam, seulement pour notre page, et seulement quand un bloc la demande
                web.CoreWebView2.PermissionRequested += (a, b) => { if (b.PermissionKind == CoreWebView2PermissionKind.Camera && b.Uri.StartsWith(home, StringComparison.Ordinal)) b.State = CoreWebView2PermissionState.Allow; };
                try { s.IsNonClientRegionSupportEnabled = cadre = true; } catch (Exception) { cadre = false; } // WebView2 trop ancien : la barre de titre reste
                web.CoreWebView2.ProcessFailed += (a, b) => { prete = false; Barre(true); };
                web.CoreWebView2.NavigationCompleted += (a, b) => { if (!b.IsSuccess) Barre(true); };
                // Connexion Twitch : dans le navigateur de la personne, où elle a déjà son compte
                web.CoreWebView2.NewWindowRequested += (a, b) => { b.Handled = true; if (b.Uri.StartsWith("https://", StringComparison.Ordinal)) Process.Start(b.Uri); };
                // Page de connexion Spotify : un bouton pour revenir
                web.CoreWebView2.SourceChanged += (a, b) => { retour.Visible = !web.CoreWebView2.Source.StartsWith(home) && !web.CoreWebView2.Source.StartsWith("about:"); if (retour.Visible) { prete = false; Barre(true); } };
                web.CoreWebView2.Navigate(home);
            }
            catch (Exception x)
            {
                page = false; if (maj != null) Proposer();
                MessageBox.Show((x is WebView2RuntimeNotFoundException ? "Il manque un composant de Microsoft (WebView2) pour afficher la fenêtre." : "La fenêtre n’a pas pu s’afficher :\n" + x.Message) + "\n\nLes réglages s’ouvrent dans ton navigateur. Garde cette fenêtre ouverte pendant le live.", Programme.Nom);
                Process.Start(home);
            }
        };
        FormClosing += (o, e) =>
        {
            if (ADesinstaller || MisAJour || accord || e.CloseReason != CloseReason.UserClosing || serveur.Sources == 0) return;
            // La page pose la question. Si elle ne répond pas, un deuxième clic passe par Windows
            if (prete && !demande) { e.Cancel = demande = true; if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Page("quitter"); return; }
            demande = false; e.Cancel = MessageBox.Show(this, "OBS affiche l’overlay en ce moment. Si tu fermes, il ne suivra plus tes réglages.\n\nFermer quand même ?", Programme.Nom, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes;
        };
        FormClosed += (o, e) => { if (!ADesinstaller) Retenir(); };
    }

    /* ---------- La fenêtre se rouvre là où on l’a laissée, toujours en entier sur un écran ---------- */
    Rectangle place; bool demande, accord; // accord : la personne a confirmé la fermeture
    static string FichierPlace { get { return Path.Combine(Programme.Dossier, "fenetre.txt"); } }
    static Rectangle Retrouver(float z, out bool plein)
    {
        plein = false; var e = Screen.PrimaryScreen.WorkingArea; int l = (int)(1360 * z), h = (int)(840 * z), x = 0, y = 0; bool connue = false;
        try
        {
            var n = File.ReadAllText(FichierPlace).Split(',').Select(int.Parse).ToArray(); var r = new Rectangle(n[0], n[1], n[2], n[3]);
            foreach (var s in Screen.AllScreens) if (r.Width > 200 && r.Height > 200 && s.WorkingArea.Contains(r.X + r.Width / 2, r.Y + r.Height / 2)) { connue = true; e = s.WorkingArea; x = r.X; y = r.Y; l = r.Width; h = r.Height; plein = n[4] == 1; }
        }
        catch (Exception) { } // première ouverture, ou fichier abîmé : au milieu de l’écran principal
        l = Math.Min(l, e.Width); h = Math.Min(h, e.Height);
        if (!connue) return new Rectangle(e.X + (e.Width - l) / 2, e.Y + (e.Height - h) / 2, l, h);
        return new Rectangle(Math.Max(e.X, Math.Min(x, e.Right - l)), Math.Max(e.Y, Math.Min(y, e.Bottom - h)), l, h);
    }
    void Noter() { if (Visible && WindowState == FormWindowState.Normal && !IsZoomed(Handle)) place = Bounds; }
    void Retenir() { try { File.WriteAllText(FichierPlace, string.Join(",", place.X, place.Y, place.Width, place.Height, WindowState == FormWindowState.Maximized ? 1 : 0)); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
    protected override void OnMove(EventArgs e) { base.OnMove(e); Noter(); }
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int oui = 1, fond = 0x0F0E0E, bord = 0x282626; // barre de titre et bordure aux couleurs de la page ; sans effet sur les vieux Windows 10
        DwmSetWindowAttribute(Handle, 20, ref oui, 4); DwmSetWindowAttribute(Handle, 35, ref fond, 4); DwmSetWindowAttribute(Handle, 34, ref bord, 4);
    }

    /* ---------- Fenêtre sans barre de titre : Windows garde l’ombre, les coins ronds et le placement au bord de l’écran ---------- */
    void Barre(bool visible)
    {
        if (sansBarre == visible) { sansBarre = !visible; SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x37); } // 0x37 : seul le cadre est recalculé
        Bord();
    }
    void Bord() { var p = new Padding(0, sansBarre && !IsZoomed(Handle) ? 4 : 0, 0, 0); if (Padding != p) Padding = p; } // de quoi attraper le bord du haut
    void Bouton(object o, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(home, StringComparison.Ordinal)) return;
        switch (e.TryGetWebMessageAsString())
        {
            case "pret":
                prete = true; demande = false; if (cadre) { Barre(false); Dire(); }
                if (Boutique.Nom == null) Page("exe"); if (maj != null) Proposer(); break;
            case "chercher": new Thread(() => ChercherMaj(true)) { IsBackground = true }.Start(); break;
            case "installer": if (maj != null) Installer(); break;
            case "reduire": WindowState = FormWindowState.Minimized; break;
            case "agrandir": WindowState = IsZoomed(Handle) ? FormWindowState.Normal : FormWindowState.Maximized; break;
            case "fermer": Close(); break;
            case "fermer-oui": accord = true; Close(); break;
            case "fermer-non": demande = false; break;
        }
    }
    // Windows Forms rajoute sinon la hauteur de la barre disparue chaque fois que la fenêtre est rétablie
    protected override void SetBoundsCore(int x, int y, int l, int h, BoundsSpecified quoi) { if (!sansBarre) base.SetBoundsCore(x, y, l, h, quoi); }
    void Page(string t) { web.CoreWebView2.PostWebMessageAsString(t); }
    void Dire() { if (sansBarre) Page(IsZoomed(Handle) ? "max" : "normal"); }
    protected override void OnResize(EventArgs e) { base.OnResize(e); Noter(); if (sansBarre && WindowState != FormWindowState.Minimized) { Bord(); Dire(); } }
    protected override void WndProc(ref Message m)
    {
        if (sansBarre && m.Msg == 0x83 && m.WParam != IntPtr.Zero) // WM_NCCALCSIZE : la page prend aussi la place de la barre
        {
            int gauche = Marshal.ReadInt32(m.LParam), haut = Marshal.ReadInt32(m.LParam, 4);
            base.WndProc(ref m);
            Marshal.WriteInt32(m.LParam, 4, haut + (IsZoomed(Handle) ? Marshal.ReadInt32(m.LParam) - gauche : 0)); // agrandie, une fenêtre dépasse de l’écran de l’épaisseur du cadre
            return;
        }
        base.WndProc(ref m);
        if (sansBarre && m.Msg == 0x84 && (int)m.Result == 1) // WM_NCHITTEST : le bord du haut redimensionne
        {
            var p = PointToClient(new Point(unchecked((short)(long)m.LParam), unchecked((short)((long)m.LParam >> 16))));
            if (p.Y < Padding.Top) m.Result = (IntPtr)(p.X < 12 ? 13 : p.X >= ClientSize.Width - 12 ? 14 : 12);
        }
    }
    // « demande » : la personne a cliqué sur le bouton, elle veut une réponse même s’il n’y a rien
    void ChercherMaj(bool demande)
    {
        string dit = "ajour";
        try
        {
            var m = MiseAJour.Chercher(MiseAJour.Api, MiseAJour.Source, Programme.Version);
            if (m != null) { BeginInvoke((Action)(() => { maj = m; if (prete || !page) Proposer(); })); return; }
        }
        catch (Exception) { dit = "horsligne"; } // au démarrage, on ne dit rien : on verra la prochaine fois
        if (demande) BeginInvoke((Action)(() => Page(dit)));
    }
    void Proposer()
    {
        if (page) Page("maj|" + maj.Version + "|" + (serveur.Sources > 0 ? 1 : 0));
        else if (MessageBox.Show(this, "La version " + maj.Version + " est disponible (tu as la " + Programme.Version + ").\n\nL’installer maintenant ? Le logiciel se relance tout seul et tes réglages sont gardés.", "Mise à jour", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) Installer();
    }
    async void Installer()
    {
        try { await System.Threading.Tasks.Task.Run(() => maj.Installer(Application.ExecutablePath)); }
        catch (Exception x)
        {
            if (page) Page("rate|" + x.Message.Replace("|", " ").Replace("\r", "").Replace("\n", " "));
            else MessageBox.Show(this, "La mise à jour n’a pas pu s’installer :\n" + x.Message + "\n\nLa page de téléchargement va s’ouvrir.", "Mise à jour", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Process.Start(MiseAJour.Source + "latest"); return;
        }
        MisAJour = true; Close();
    }
    void Desinstaller()
    {
        if (Boutique.Nom != null) { Process.Start("ms-settings:appsfeatures"); return; } // Windows s’en charge, réglages compris
        if (ADesinstaller) return; // la page a déjà demandé confirmation
        ADesinstaller = true; Close();
    }
}
