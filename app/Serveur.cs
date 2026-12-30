// Même rôle que serveur.mjs, pour l’application Windows : la page et les réglages restent sur ce PC. La télécommande est dans Telephone.cs, le contrôle par internet dans Distance.cs.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

public partial class Serveur
{
    class Client { public NetworkStream Flux; public bool Source; }
    class Demande { public string Methode, Url; public Dictionary<string, string> Tetes; public byte[] Corps; }

    readonly int port; readonly string fichier, page, version, home;
    readonly List<Client> clients = new List<Client>();
    readonly List<TcpListener> ecoutes = new List<TcpListener>();
    readonly object verrou = new object(), verrouFichier = new object();
    volatile string cfg = "null";
    public Action Desinstaller;
    public Func<bool?, bool> AvecWindows; // null : lire ; sinon changer
    static readonly Dictionary<string, string> Types = new Dictionary<string, string> { { "png", "image/png" }, { "jpg", "image/jpeg" }, { "gif", "image/gif" }, { "webp", "image/webp" }, { "mp3", "audio/mpeg" }, { "wav", "audio/wav" }, { "ogg", "audio/ogg" } }; // pas de SVG : il peut contenir du code
    string Fichiers { get { return Path.Combine(Path.GetDirectoryName(fichier), "fichiers"); } }
    volatile string musique; readonly Dictionary<string, byte[]> pochettes = new Dictionary<string, byte[]>();
    public void Musique(string json) { musique = json; Envoyer("{\"musique\":" + json + "}"); }
    public void Pochette(string id, byte[] img) { lock (pochettes) { if (pochettes.Count > 50) pochettes.Clear(); pochettes[id] = img; } }

    public Serveur(int port, string fichier, string page, string version)
    {
        this.port = port; this.fichier = fichier; this.page = page; this.version = version;
        home = "http://localhost:" + port;
        if (!File.Exists(fichier)) return;
        string t = File.ReadAllText(fichier, Encoding.UTF8);
        if (EstObjet(t)) cfg = t;
        else { File.Delete(fichier + ".abime"); File.Move(fichier, fichier + ".abime"); }
    }
    public int Sources { get { lock (verrou) return clients.Count(c => c.Source); } }

    // Uniquement les adresses de ce PC : injoignable depuis le réseau
    public void Demarrer()
    {
        foreach (var ip in new[] { IPAddress.Loopback, IPAddress.IPv6Loopback })
        {
            var l = new TcpListener(ip, port) { ExclusiveAddressUse = true };
            try { l.Start(); } catch (SocketException) { if (ip == IPAddress.Loopback) throw; continue; } // ::1 absent sur certains PC
            ecoutes.Add(l);
            new Thread(() =>
            {
                for (;;)
                {
                    TcpClient c;
                    try { c = l.AcceptTcpClient(); } catch { return; }
                    new Thread(() => { using (c) { try { Servir(c); } catch { } } }) { IsBackground = true }.Start();
                }
            }) { IsBackground = true }.Start();
        }
        ChargerTel(); ChargerDistance();
    }
    public void Arreter() { foreach (var l in ecoutes) l.Stop(); FermerTel(); FermerLoin(); }

    static Dictionary<string, object> Objet(string t)
    {
        try { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(t) as Dictionary<string, object>; }
        catch { return null; }
    }
    static bool EstObjet(string t) { return Objet(t) != null; }

    void Servir(TcpClient c)
    {
        c.ReceiveTimeout = 15000; c.SendTimeout = 4000; c.NoDelay = true;
        var f = c.GetStream(); var q = Lire(f);
        if (q == null) return;
        string hote = Tete(q, "host"), chemin = q.Url.Split('?')[0];
        // Spotify n’accepte que 127.0.0.1 en retour de connexion, Twitch que localhost : on ramène tout sur localhost
        if (hote == "127.0.0.1:" + port && q.Methode == "GET") { Repondre(f, "302 Found", "", "Location: " + home + "/" + q.Url.TrimStart('/') + "\r\n"); return; }
        if (hote != "localhost:" + port) { Repondre(f, "403 Forbidden"); return; } // un site ne peut pas se faire passer pour ce PC
        bool ici = Tete(q, "origin") == home;
        if (Tete(q, "upgrade").ToLowerInvariant() == "websocket") { if (ici && Tete(q, "sec-websocket-key") != "") Direct(c, f, q); return; }
        if (q.Methode == "GET" && chemin == "/")
        {
            string data = "{\"cfg\":" + cfg + ",\"app\":\"" + version + "\",\"auto\":" + (AvecWindows != null && AvecWindows(null) ? "true" : "false") + "}";
            int i = page.IndexOf("<script>", StringComparison.Ordinal);
            string html = page.Substring(0, i) + "<script type=\"application/json\" id=\"local\">" + data.Replace("<", "\\u003c") + "</script>\n" + page.Substring(i);
            Repondre(f, "200 OK", html, "Content-Type: text/html; charset=utf-8\r\nX-Frame-Options: SAMEORIGIN\r\n"); return;
        }
        if (q.Methode == "GET" && chemin == "/ecran-telephone") { string de = Tete(q, "sec-fetch-site"); if (de != "" && de != "same-origin" || !Projeter(f)) Repondre(f, "404 Not Found"); return; } // un autre site n’a rien à voir ici
        byte[] img = null;
        if (q.Methode == "GET" && chemin.StartsWith("/pochette/")) lock (pochettes) pochettes.TryGetValue(chemin.Substring(10), out img);
        if (img != null) { Repondre(f, "200 OK", img, "Content-Type: image/jpeg\r\n"); return; }
        var nom = Regex.Match(chemin, @"^/fichier/([a-f0-9]{32}\.([a-z0-9]+))\z");
        if (q.Methode == "GET" && nom.Success && Types.ContainsKey(nom.Groups[2].Value) && File.Exists(Path.Combine(Fichiers, nom.Groups[1].Value)))
        {
            Repondre(f, "200 OK", File.ReadAllBytes(Path.Combine(Fichiers, nom.Groups[1].Value)), "Content-Type: " + Types[nom.Groups[2].Value] + "\r\nX-Content-Type-Options: nosniff\r\n"); return;
        }
        if (q.Methode != "POST" || (chemin != "/fichier" && chemin != "/demarrage" && chemin != "/reglages" && chemin != "/action" && chemin != "/telephone" && chemin != "/distance" && chemin != "/desinstaller")) { Repondre(f, "404 Not Found"); return; }
        if (!ici) { Repondre(f, "403 Forbidden"); return; }
        string corps = Encoding.UTF8.GetString(q.Corps);
        if (!EstObjet(corps)) { Repondre(f, "400 Bad Request"); return; }
        if (chemin == "/distance") { Repondre(f, "200 OK", Distance(Objet(corps)), "Content-Type: application/json; charset=utf-8\r\n"); return; }
        if (chemin == "/telephone") { Repondre(f, "200 OK", ReglerTel(Objet(corps)), "Content-Type: application/json; charset=utf-8\r\n"); return; }
        if (chemin == "/action") Envoyer("{\"action\":" + corps + "}");
        else if (chemin == "/fichier")
        {
            var o = Objet(corps); object ext, data; byte[] b;
            if (!o.TryGetValue("ext", out ext) || !o.TryGetValue("data", out data) || !(ext is string) || !(data is string) || !Types.ContainsKey((string)ext)) { Repondre(f, "400 Bad Request"); return; }
            try { b = Convert.FromBase64String((string)data); } catch (FormatException) { Repondre(f, "400 Bad Request"); return; }
            string n; using (var md5 = MD5.Create()) n = BitConverter.ToString(md5.ComputeHash(b)).Replace("-", "").ToLowerInvariant() + "." + ext;
            Directory.CreateDirectory(Fichiers); File.WriteAllBytes(Path.Combine(Fichiers, n), b);
            Repondre(f, "200 OK", "/fichier/" + n, "Content-Type: text/plain\r\n"); return;
        }
        else if (chemin == "/demarrage") { object v; if (AvecWindows != null && Objet(corps).TryGetValue("on", out v) && v is bool) AvecWindows((bool)v); }
        else if (chemin == "/desinstaller") { if (Desinstaller != null) Desinstaller(); }
        else Enregistrer(corps, null);
        Repondre(f, "204 No Content");
    }
    void Enregistrer(string corps, string tel)
    {
        lock (verrouFichier) { Ecrire(fichier, corps); cfg = corps; }
        Envoyer("{\"cfg\":" + corps + (tel == null ? "" : ",\"tel\":" + tel) + "}"); DireEtat();
    }
    static void Ecrire(string fichier, string texte)
    {
        File.WriteAllText(fichier + ".tmp", texte, new UTF8Encoding(false)); // jamais de fichier à moitié écrit
        // Windows refuse de remplacer un fichier qu’un autre programme lit (antivirus, sauvegarde) : on réessaie pendant 5 s
        for (int i = 0; ; i++)
        {
            try { if (File.Exists(fichier)) File.Replace(fichier + ".tmp", fichier, null); else File.Move(fichier + ".tmp", fichier); break; }
            catch (IOException) { if (i >= 100) throw; } catch (UnauthorizedAccessException) { if (i >= 100) throw; }
            Thread.Sleep(50);
        }
    }

    static string Tete(Demande q, string nom) { string v; return q.Tetes.TryGetValue(nom, out v) ? v : ""; }

    static Demande Lire(Stream f)
    {
        var tete = new MemoryStream(); int b, fin = 0;
        while (fin < 4)
        {
            if ((b = f.ReadByte()) < 0 || tete.Length > 65536) return null;
            tete.WriteByte((byte)b);
            fin = b == (fin % 2 == 0 ? '\r' : '\n') ? fin + 1 : b == '\r' ? 1 : 0;
        }
        var lignes = Encoding.ASCII.GetString(tete.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
        var p = lignes[0].Split(' ');
        if (p.Length != 3) return null;
        var q = new Demande { Methode = p[0], Url = p[1], Tetes = new Dictionary<string, string>() };
        foreach (var l in lignes.Skip(1)) { int i = l.IndexOf(':'); if (i > 0) q.Tetes[l.Substring(0, i).ToLowerInvariant()] = l.Substring(i + 1).Trim(); }
        int n; int.TryParse(Tete(q, "content-length"), out n);
        if (n < 0 || n > (q.Url == "/fichier" ? 16000000 : 2000000)) return null;
        q.Corps = new byte[n];
        return Remplir(f, q.Corps) ? q : null;
    }
    static bool Remplir(Stream f, byte[] t) { for (int i = 0, k; i < t.Length; i += k) if ((k = f.Read(t, i, t.Length - i)) <= 0) return false; return true; }

    static void Repondre(Stream f, string code, string corps = "", string tetes = "") { Repondre(f, code, Encoding.UTF8.GetBytes(corps), tetes); }
    static void Repondre(Stream f, string code, byte[] b, string tetes)
    {
        var h = Encoding.ASCII.GetBytes("HTTP/1.1 " + code + "\r\n" + tetes + "Cache-Control: no-store\r\nConnection: close\r\n" + (code.StartsWith("204") ? "" : "Content-Length: " + b.Length + "\r\n") + "\r\n");
        f.Write(h, 0, h.Length); f.Write(b, 0, b.Length);
    }

    /* ---------- Direct vers OBS : WebSocket, on ne fait qu’envoyer ---------- */
    void Direct(TcpClient c, NetworkStream f, Demande q)
    {
        string cle; using (var sha = SHA1.Create()) cle = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(Tete(q, "sec-websocket-key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
        var h = Encoding.ASCII.GetBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + cle + "\r\n\r\n");
        f.Write(h, 0, h.Length); c.ReceiveTimeout = 0;
        var moi = new Client { Flux = f, Source = q.Url == "/direct?overlay" };
        lock (verrou) { if (cfg != "null") Ecrire(f, Trame("{\"cfg\":" + cfg + "}")); if (musique != null) Ecrire(f, Trame("{\"musique\":" + musique + "}")); if (imageTel != null) Ecrire(f, Trame("{\"ecranTel\":true}")); clients.Add(moi); } // rattrape ce qui a changé pendant une coupure
        Compter();
        try { var t = new byte[512]; int n; while ((n = f.Read(t, 0, t.Length)) > 0 && (t[0] & 15) != 8) { } }
        catch (IOException) { }
        finally { lock (verrou) clients.Remove(moi); Compter(); }
    }
    void Compter() { Envoyer("{\"sources\":" + Sources + "}"); DireEtat(); }
    void Envoyer(string json)
    {
        var t = Trame(json);
        lock (verrou) foreach (var c in clients.ToArray()) try { Ecrire(c.Flux, t); } catch { clients.Remove(c); c.Flux.Close(); }
    }
    static void Ecrire(Stream f, byte[] t) { f.Write(t, 0, t.Length); }
    static byte[] Trame(string s)
    {
        var b = Encoding.UTF8.GetBytes(s); var m = new MemoryStream(); m.WriteByte(129);
        int octets = b.Length < 126 ? 0 : b.Length < 65536 ? 2 : 8;
        m.WriteByte((byte)(octets == 0 ? b.Length : octets == 2 ? 126 : 127));
        for (int i = octets - 1; i >= 0; i--) m.WriteByte((byte)((long)b.Length >> (8 * i)));
        m.Write(b, 0, b.Length); return m.ToArray();
    }
}
