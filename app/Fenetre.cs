// Fenêtre de l’application Windows : la page s’affiche dans WebView2, le moteur Edge déjà présent dans Windows.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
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
[assembly: AssemblyVersion("2.4.0.0")]
[assembly: AssemblyFileVersion("2.4.0.0")]

public static class Programme
{
    public const int Port = 17171; // fixe : il est dans le lien collé dans OBS
    public const string Version = "2.4";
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

    [STAThread]
    static void Main()
    {
        // Les composants de Microsoft sont rangés dans l’exe
        AppDomain.CurrentDomain.AssemblyResolve += (o, e) => { var b = Ressource(new AssemblyName(e.Name).Name + ".dll"); return b == null ? null : Assembly.Load(b); };
        bool premier;
        using (new Mutex(true, "OverlayTwitch-" + Port, out premier))
        {
            if (!premier) { Ramener(); return; }
            Application.EnableVisualStyles();
            Lancer();
        }
    }
    static void Ramener()
    {
        foreach (var p in Process.GetProcessesByName(Process.GetCurrentProcess().ProcessName))
            if (p.MainWindowHandle != IntPtr.Zero) { if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
    }

    [MethodImpl(MethodImplOptions.NoInlining)] // WebView2 ne doit être cherché qu’après AssemblyResolve
    static void Lancer()
    {
        Directory.CreateDirectory(Dossier);
        var page = System.Text.Encoding.UTF8.GetString(Ressource("index.html")).Replace("Overlay Twitch", Nom);
        var serveur = new Serveur(Port, Path.Combine(Dossier, "reglages.json"), page, Version);
        serveur.AvecWindows = AvecWindows;
        try { serveur.Demarrer(); }
        catch (SocketException) { MessageBox.Show("Un autre logiciel utilise déjà le port " + Port + ". Ferme-le, puis relance " + Nom + ".", Nom, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
        new Thread(() => { try { Musique.Suivre(serveur.Musique, serveur.Pochette); } catch (Exception) { } }) { IsBackground = true }.Start(); // sans elle, le reste marche
        var loader = Path.Combine(Dossier, "WebView2Loader.dll"); var b = Ressource("WebView2Loader.dll");
        if (!File.Exists(loader) || new FileInfo(loader).Length != b.Length) File.WriteAllBytes(loader, b);
        CoreWebView2Environment.SetLoaderDllFolderPath(Dossier);
        var f = new Fenetre(serveur, "http://localhost:" + Port + "/", Path.Combine(Dossier, "Navigateur"));
        Application.Run(f);
        serveur.Arreter();
        if (f.ADesinstaller) Effacer();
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

    // L’exe ne peut pas s’effacer pendant qu’il tourne : une commande Windows le fait juste après
    static void Effacer()
    {
        AvecWindows(false);
        string cmd = "/d /c ping -n 4 127.0.0.1 >nul & rmdir /s /q \"" + Dossier + "\" & del /f /q \"" + Application.ExecutablePath + "\"";
        Process.Start(new ProcessStartInfo("cmd.exe", cmd) { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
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
    readonly Serveur serveur; readonly string home, profil;
    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(27, 27, 28) };
    readonly Button retour = new Button { Dock = DockStyle.Top, Text = "← Retour à " + Programme.Nom, Visible = false, FlatStyle = FlatStyle.Flat, ForeColor = Color.White, BackColor = Color.FromArgb(42, 42, 44), TextAlign = ContentAlignment.MiddleLeft };
    public bool ADesinstaller;

    public Fenetre(Serveur serveur, string home, string profil)
    {
        this.serveur = serveur; this.home = home; this.profil = profil;
        Text = Programme.Nom; BackColor = Color.FromArgb(27, 27, 28); StartPosition = FormStartPosition.CenterScreen;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        float z; using (var g = CreateGraphics()) z = g.DpiX / 96;
        var ecran = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min((int)(1360 * z), ecran.Width), Math.Min((int)(840 * z), ecran.Height));
        MinimumSize = new Size((int)(1000 * z), (int)(560 * z));
        retour.Height = (int)(36 * z); retour.FlatAppearance.BorderSize = 0;
        retour.Click += (o, e) => web.CoreWebView2.Navigate(home);
        Controls.Add(web); Controls.Add(retour);
        serveur.Desinstaller = () => BeginInvoke((Action)Desinstaller);
        Load += async (o, e) =>
        {
            try
            {
                await web.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, profil));
                var s = web.CoreWebView2.Settings; s.AreDevToolsEnabled = false; s.IsStatusBarEnabled = false; s.IsZoomControlEnabled = false;
                // Pages de connexion Twitch et Spotify : un bouton pour revenir
                web.CoreWebView2.SourceChanged += (a, b) => retour.Visible = !web.CoreWebView2.Source.StartsWith(home) && !web.CoreWebView2.Source.StartsWith("about:");
                web.CoreWebView2.Navigate(home);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                MessageBox.Show("Il manque un composant de Microsoft (WebView2) pour afficher la fenêtre.\n\nLes réglages s’ouvrent dans ton navigateur. Garde cette fenêtre ouverte pendant le live.", Programme.Nom);
                Process.Start(home);
            }
        };
        FormClosing += (o, e) =>
        {
            if (ADesinstaller || e.CloseReason != CloseReason.UserClosing || serveur.Sources == 0) return;
            e.Cancel = MessageBox.Show(this, "OBS affiche l’overlay en ce moment. Si tu fermes, il ne suivra plus tes réglages.\n\nFermer quand même ?", Programme.Nom, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes;
        };
    }
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int oui = 1, barre = 0x2C2A2A; // barre de titre sombre ; sans effet sur les vieux Windows 10
        DwmSetWindowAttribute(Handle, 20, ref oui, 4); DwmSetWindowAttribute(Handle, 35, ref barre, 4);
    }
    void Desinstaller()
    {
        if (Boutique.Nom != null) { Process.Start("ms-settings:appsfeatures"); return; } // Windows s’en charge, réglages compris
        if (ADesinstaller || MessageBox.Show(this, "Désinstaller Overlay Twitch ?\n\nLe programme, tes réglages et tes connexions seront supprimés de ce PC.", Programme.Nom, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        ADesinstaller = true; Close();
    }
}
