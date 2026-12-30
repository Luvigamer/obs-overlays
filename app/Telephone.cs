// Télécommande sur le même Wi-Fi : mêmes règles que la partie « Téléphone » de serveur.mjs, où elles sont expliquées. À modifier en même temps.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Security;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

public partial class Serveur
{
    class Appareil { public string id, nom, cle; public long vu; public bool loin, ok; } // loin : un autre PC, par internet (Distance.cs)
    class Registre { public bool actif; public string certificat; public List<Appareil> tels = new List<Appareil>(); }
    class Ligne
    {
        public Appareil Qui; public SslStream Flux; public TcpClient Prise;
        public void Dire(object o) { var b = Encoding.UTF8.GetBytes(Json(o) + "\n"); lock (this) { Flux.Write(b, 0, b.Length); Flux.Flush(); } }
    }

    readonly object verrouTel = new object();
    readonly List<Ligne> enLigne = new List<Ligne>();
    Registre tel = new Registre(); X509Certificate2 certificat; string empreinte, telErreur = "";
    TcpListener porte; UdpClient reperage; int ouvertes;
    string code; DateTime codeFin; int codeEssais;
    int PortTel { get { return port + 1; } }
    string FichierTel { get { return Path.Combine(Path.GetDirectoryName(fichier), "telephone.json"); } }

    static readonly string[] Blocs = new[] { "", "vert." }.SelectMany(f => new[] { "alert", "chat", "music", "goal", "poll" }.Select(b => f + b + ".on")).ToArray();
    static readonly string[] Tests = { "follow", "sub", "prime", "resub", "gift", "giftN", "raid", "bits", "reward", "so" };

    /* ---------- Dispositions : un bloc affiché ou masqué l’est dans celle qui est à l’écran ---------- */
    static IEnumerable<object> LesScenes(object c) { return (Val(c, "scenes") as object[] ?? new object[0]).Where(s => Val(s, "id") is string); }
    static object SurAir(object c) { var a = Val(c, "onAir") as string; return string.IsNullOrEmpty(a) ? null : LesScenes(c).FirstOrDefault(s => (string)Val(s, "id") == a); }
    // Où commence le chemin, et ce qu’il en reste : « vert.chat.on » devient « v.chat.on » dans une disposition
    static Dictionary<string, object> Depart(Dictionary<string, object> c, ref string d)
    {
        var s = d.EndsWith(".on") ? SurAir(c) as Dictionary<string, object> : null; if (s == null) return c;
        d = d.StartsWith("vert.") ? "v." + d.Substring(5) : "h." + d; return s;
    }
    static object[] Scenes(object c)
    {
        return new object[] { D("id", "", "n", string.IsNullOrEmpty(Val(c, "nomLive") as string) ? "Principal" : Val(c, "nomLive")) }
            .Concat(LesScenes(c).Select(s => (object)D("id", Val(s, "id"), "n", string.IsNullOrEmpty(Val(s, "n") as string) ? Val(s, "id") : Val(s, "n")))).ToArray();
    }

    /* ---------- Écran du téléphone : même format que « filmer » dans serveur.mjs ---------- */
    readonly object verrouFilm = new object(); Ligne film; volatile byte[] imageTel; int numeroImage;
    void Filmer(Ligne l)
    {
        Ligne avant; lock (verrouFilm) { avant = film; film = l; imageTel = null; Monitor.PulseAll(verrouFilm); }
        if (avant != null) avant.Prise.Close();
        lock (verrouTel) enLigne.Remove(l);
        l.Prise.ReceiveTimeout = 15000; // l’appli renvoie une image au moins chaque seconde
        try
        {
            l.Dire(D("fait", "ecran")); DireTel(); var t = new byte[4];
            while (Remplir(l.Flux, t))
            {
                int n = t[0] << 24 | t[1] << 16 | t[2] << 8 | t[3]; if (n < 4 || n > 3000000) return;
                var b = new byte[n]; if (!Remplir(l.Flux, b) || b[0] != 0xff || b[1] != 0xd8) return;
                bool premiere; lock (verrouFilm) { if (film != l) return; premiere = imageTel == null; imageTel = b; numeroImage++; Monitor.PulseAll(verrouFilm); }
                if (premiere) Envoyer("{\"ecranTel\":true}");
            }
        }
        finally
        {
            bool fini; lock (verrouFilm) { fini = film == l; if (fini) { film = null; imageTel = null; Monitor.PulseAll(verrouFilm); } }
            if (fini) Envoyer("{\"ecranTel\":false}");
        }
    }
    bool Projeter(Stream f)
    {
        byte[] b; int vu; Ligne l; lock (verrouFilm) { b = imageTel; vu = numeroImage; l = film; }
        if (b == null) return false;
        var h = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=image\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n--image\r\n"); f.Write(h, 0, h.Length);
        for (;;)
        {
            var e = Encoding.ASCII.GetBytes("Content-Type: image/jpeg\r\nContent-Length: " + b.Length + "\r\n\r\n"); var fin = Encoding.ASCII.GetBytes("\r\n--image\r\n");
            f.Write(e, 0, e.Length); f.Write(b, 0, b.Length); f.Write(fin, 0, fin.Length);
            lock (verrouFilm) { while (film == l && numeroImage == vu) Monitor.Wait(verrouFilm); if (film != l || imageTel == null) return true; b = imageTel; vu = numeroImage; } // trop lent : il saute des images
        }
    }
    void CouperFilm(Func<Appareil, bool> qui) { Ligne l; lock (verrouFilm) l = film; if (l != null && qui(l.Qui)) l.Prise.Close(); }

    static string Json(object o) { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(o); }
    static Dictionary<string, object> D(params object[] kv) { var d = new Dictionary<string, object>(); for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1]; return d; }
    static object Val(object o, string cle) { var d = o as Dictionary<string, object>; object v; return d != null && d.TryGetValue(cle, out v) ? v : null; }
    static object Chemin(object o, string chemin) { foreach (var k in chemin.Split('.')) o = Val(o, k); return o; }
    static long Maintenant() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds; }
    static bool Texte(object v, int max) { var s = v as string; return s != null && s.Trim() != "" && s.Length <= max; }
    // Seulement les adresses d’un réseau local, jamais internet
    static bool Maison(IPAddress ip)
    {
        var b = ip.GetAddressBytes();
        return b.Length == 4 && (b[0] == 10 || b[0] == 127 || (b[0] == 172 && b[1] >= 16 && b[1] < 32) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254));
    }

    void ChargerTel()
    {
        if (!File.Exists(FichierTel)) return;
        try { tel = new JavaScriptSerializer().Deserialize<Registre>(File.ReadAllText(FichierTel, Encoding.UTF8)) ?? new Registre(); } catch (Exception) { tel = new Registre(); } // illisible : il faudra associer à nouveau
        if (tel.actif) OuvrirTel();
    }
    void GarderTel() { lock (verrouTel) Ecrire(FichierTel, Json(tel)); }
    void DireTel() { Envoyer("{\"telephone\":1}"); }

    /* ---------- Ouvrir et fermer la porte ---------- */
    // La clé privée est chiffrée par Windows pour cette session : copiée ailleurs, elle ne sert à rien
    void PreparerCertificat()
    {
        if (certificat != null) return;
        if (tel.certificat == null)
        {
            using (var cle = ECDsa.Create(ECCurve.NamedCurves.nistP256))
            using (var c = new CertificateRequest("CN=Overlay Twitch", cle, HashAlgorithmName.SHA256).CreateSelfSigned(new DateTimeOffset(2020, 1, 1, 0, 0, 0, TimeSpan.Zero), new DateTimeOffset(2049, 12, 31, 0, 0, 0, TimeSpan.Zero)))
                tel.certificat = Convert.ToBase64String(ProtectedData.Protect(c.Export(X509ContentType.Pfx, ""), null, DataProtectionScope.CurrentUser));
            GarderTel();
        }
        certificat = new X509Certificate2(ProtectedData.Unprotect(Convert.FromBase64String(tel.certificat), null, DataProtectionScope.CurrentUser), "", X509KeyStorageFlags.UserKeySet);
        using (var sha = SHA256.Create()) empreinte = BitConverter.ToString(sha.ComputeHash(certificat.RawData)).Replace("-", "").ToLowerInvariant();
    }
    void OuvrirTel()
    {
        telErreur = "";
        try
        {
            PreparerCertificat();
            var l = new TcpListener(IPAddress.Any, PortTel) { ExclusiveAddressUse = true }; l.Start(); porte = l;
            Fond(() => { for (;;) { TcpClient c; try { c = l.AcceptTcpClient(); } catch (Exception) { return; } Fond(() => Accueillir(c, false)); } });
            // L’appli demande « qui est là ? » sur le Wi-Fi. La réponse ne dit rien de plus que « moi »
            var u = new UdpClient(PortTel); reperage = u;
            u.Client.IOControl(-1744830452, new byte[4], null); // Windows ferme sinon la prise quand un téléphone est déjà reparti
            Fond(() =>
            {
                var moi = Encoding.ASCII.GetBytes("overlay-twitch!");
                for (;;)
                {
                    var de = new IPEndPoint(IPAddress.Any, 0);
                    try { if (Encoding.ASCII.GetString(u.Receive(ref de)) == "overlay-twitch?" && Maison(de.Address)) u.Send(moi, moi.Length, de); }
                    catch (ObjectDisposedException) { return; } catch (SocketException) { if (reperage != u) return; }
                }
            });
        }
        catch (SocketException) { telErreur = "Le port " + PortTel + " est pris par un autre logiciel."; FermerTel(); }
        catch (CryptographicException e) { telErreur = "Windows refuse la clé de sécurité : " + e.Message; FermerTel(); }
    }
    void FermerTel()
    {
        if (porte != null) porte.Stop(); var u = reperage; porte = null; reperage = null; code = null; if (u != null) u.Close();
        Couper(t => !t.loin);
    }
    void Couper(Func<Appareil, bool> qui) { CouperFilm(qui); Ligne[] l; lock (verrouTel) l = enLigne.Where(x => qui(x.Qui)).ToArray(); foreach (var x in l) x.Prise.Close(); }
    static void Fond(ThreadStart f) { new Thread(f) { IsBackground = true }.Start(); }

    /* ---------- Un téléphone se présente ---------- */
    void Accueillir(TcpClient c, bool loin)
    {
        Ligne moi = null;
        if (loin ? Place(c, 1) : Interlocked.Increment(ref ouvertes) <= 20) try
        {
            if ((!loin || loinLocal) && !Maison(((IPEndPoint)c.Client.RemoteEndPoint).Address)) return;
            c.NoDelay = true; c.SendTimeout = 4000; c.ReceiveTimeout = 60000; // l’appli donne signe de vie toutes les 15 s
            using (var trop = new Timer(x => { if (moi == null) c.Close(); }, null, 15000, Timeout.Infinite))
            using (var f = new SslStream(c.GetStream()))
            {
                f.AuthenticateAsServer(certificat, false, SslProtocols.Tls12, false);
                var ligne = new Ligne { Flux = f, Prise = c }; var lu = new StringBuilder(); var tampon = new byte[4096];
                string defi = Hasard(32); ligne.Dire(D("defi", defi));
                int n = 0; long seconde = 0; var utf8 = Encoding.UTF8.GetDecoder(); var car = new char[4097];
                for (int k; (k = f.Read(tampon, 0, tampon.Length)) > 0;)
                {
                    lu.Append(car, 0, utf8.GetChars(tampon, 0, k, car, 0));
                    for (int i; (i = lu.ToString().IndexOf('\n')) >= 0;)
                    {
                        var m = Objet(lu.ToString(0, i)); lu.Remove(0, i + 1);
                        if (m == null) return;
                        if (moi == null)
                        {
                            if ((loin ? porteLoin : porte) == null) return; // la porte s’est refermée avant qu’il se présente
                            string refus = Val(m, "cle") != null ? Associer(ligne, m, defi, loin) : Reconnaitre(ligne, m, defi, loin);
                            if (refus != null) { ligne.Dire(D("ko", refus)); return; }
                            ligne.Qui.vu = Maintenant(); moi = ligne; lock (verrouTel) { if (!tel.tels.Contains(ligne.Qui) || (loin ? porteLoin : porte) == null) return; enLigne.Add(ligne); } GarderTel();
                            ligne.Dire(D("etat", Etat())); DireTel(); continue;
                        }
                        long s = Maintenant() / 1000; if (s != seconde) { seconde = s; n = 0; }
                        if (++n > 20) return;
                        var d = Val(m, "do") as string;
                        if (d == "ecran" && !loin) { Filmer(ligne); return; }
                        ligne.Dire(d == "ping" || (d != null && Commande(d, Val(m, "v"))) ? D("fait", d) : D("ko", "refuse"));
                    }
                    if (lu.Length > 4096) return;
                }
            }
        }
        catch (Exception) { } // connexion coupée ou message abîmé : on raccroche
        finally { if (loin) Place(c, -1); else Interlocked.Decrement(ref ouvertes); if (moi != null) { lock (verrouTel) enLigne.Remove(moi); DireTel(); } c.Close(); }
        else { if (loin) Place(c, -1); else Interlocked.Decrement(ref ouvertes); c.Close(); }
    }
    static string Hexa(string b64) { return BitConverter.ToString(Convert.FromBase64String(b64)).Replace("-", "").ToLowerInvariant(); }
    // 32 signes, sans 0, 1, I ni O, qui se confondent
    static string Lettres(int n) { return string.Concat(Convert.FromBase64String(Hasard(n)).Select(b => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[b & 31])); }
    static string Hasard(int n) { var b = new byte[n]; using (var r = RandomNumberGenerator.Create()) r.GetBytes(b); return Convert.ToBase64String(b); }

    const string EnteteP256 = "3059301306072A8648CE3D020106082A8648CE3D03010703420004";
    string Reconnaitre(Ligne l, Dictionary<string, object> m, string defi, bool loin)
    {
        Appareil t; lock (verrouTel) t = tel.tels.FirstOrDefault(x => x.id == Val(m, "id") as string && x.loin == loin);
        if (t == null || !(Val(m, "sig") is string)) return "inconnu";
        var cle = Convert.FromBase64String(t.cle); var p = new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = cle.Skip(27).Take(32).ToArray(), Y = cle.Skip(59).ToArray() } };
        using (var ec = ECDsa.Create(p))
            if (!ec.VerifyData(Encoding.UTF8.GetBytes("overlay-telephone|" + defi + "|" + empreinte), Signature(Convert.FromBase64String((string)Val(m, "sig"))), HashAlgorithmName.SHA256)) return "inconnu";
        if (loin && !t.ok) return "attente";
        l.Qui = t; return null;
    }
    // Android signe au format DER (deux nombres précédés de leur taille), Windows attend les deux nombres de 32 octets collés
    static byte[] Signature(byte[] der)
    {
        var r = new byte[64]; int i = 2;
        for (int k = 0; k < 2; k++)
        {
            int n = der[i + 1]; var x = der.Skip(i + 2).Take(n).SkipWhile(b => b == 0).ToArray();
            if (der[i] != 2 || x.Length > 32) throw new CryptographicException();
            x.CopyTo(r, k * 32 + 32 - x.Length); i += 2 + n;
        }
        return r;
    }
    // Rfc2898DeriveBytes donne le même résultat, mais met plus d’une seconde au lieu d’un dixième, et bien plus pendant un jeu
    [DllImport("bcrypt.dll", CharSet = CharSet.Unicode)] static extern int BCryptOpenAlgorithmProvider(out IntPtr h, string nom, string source, int options);
    [DllImport("bcrypt.dll")] static extern int BCryptDeriveKeyPBKDF2(IntPtr h, byte[] code, int tailleCode, byte[] sel, int tailleSel, long tours, byte[] cle, int tailleCle, int options);
    [DllImport("bcrypt.dll")] static extern int BCryptCloseAlgorithmProvider(IntPtr h, int options);
    static byte[] Pbkdf2(byte[] code, byte[] sel)
    {
        IntPtr h; var cle = new byte[32]; int e = BCryptOpenAlgorithmProvider(out h, "SHA256", null, 8); // 8 : HMAC
        if (e == 0) { e = BCryptDeriveKeyPBKDF2(h, code, code.Length, sel, sel.Length, 200000, cle, 32, 0); BCryptCloseAlgorithmProvider(h, 0); }
        if (e != 0) throw new CryptographicException(e); return cle;
    }
    string Associer(Ligne l, Dictionary<string, object> m, string defi, bool loin)
    {
        string cle = Val(m, "cle") as string, nom = Val(m, "nom") as string, c; byte[] recu;
        lock (verrouTel) c = loin ? (invitation != null && DateTime.UtcNow < invitationFin ? invitation : null) : code != null && DateTime.UtcNow < codeFin ? code : null;
        if (c == null) return "code";
        // Un code court est ralenti exprès ; une invitation a 160 bits de hasard, impossible à deviner
        var k = loin ? Encoding.UTF8.GetBytes(c) : Pbkdf2(Encoding.UTF8.GetBytes(c), Encoding.UTF8.GetBytes(defi));
        Func<string, byte[]> hm = qui => { using (var h = new HMACSHA256(k)) return h.ComputeHash(Encoding.UTF8.GetBytes(string.Join("|", qui, defi, empreinte, cle, nom))); };
        try { recu = Convert.FromBase64String(Val(m, "preuve") as string ?? ""); } catch (FormatException) { recu = new byte[0]; }
        var attendu = hm("tel"); int ecart = recu.Length ^ 32; for (int i = 0; i < 32 && i < recu.Length; i++) ecart |= recu[i] ^ attendu[i]; // durée constante
        lock (verrouTel)
        {
            if ((loin ? invitation : code) != c) return "code"; // déjà utilisé par un autre
            if (ecart != 0) { if (!loin && ++codeEssais >= 5) code = null; DireTel(); return "code"; }
            var spki = Convert.FromBase64String(cle);
            if (spki.Length != 91 || !BitConverter.ToString(spki, 0, 27).Replace("-", "").Equals(EnteteP256) || !Texte(nom, 40)) return "refuse";
            if (loin) invitation = null; else code = null;
            l.Qui = new Appareil { id = Hexa(Hasard(16)), nom = nom, cle = cle, loin = loin }; tel.tels.Add(l.Qui);
        }
        l.Dire(D("id", l.Qui.id, "preuve", Convert.ToBase64String(hm("pc")))); if (!loin) return null;
        GarderTel(); DireTel(); return "attente"; // la personne devant ce PC doit encore accepter
    }

    /* ---------- Ce qu’un téléphone associé peut faire, et rien d’autre ---------- */
    bool Commande(string d, object v)
    {
        if (d == "onAir" ? v is string && Scenes(Objet(cfg)).Any(s => (string)Val(s, "id") == (string)v) : (d == "sound" || Blocs.Contains(d)) && v is bool)
        {
            lock (verrouFichier)
            {
                var racine = Objet(cfg); if (racine == null) return false;
                var ou = d; var o = Depart(racine, ref ou); var ks = ou.Split('.');
                foreach (var k in ks.Take(ks.Length - 1)) { var x = Val(o, k) as Dictionary<string, object>; if (x == null) o[k] = x = D(); o = x; }
                o[ks.Last()] = v; racine["rev"] = Maintenant();
                Enregistrer(Json(racine), Json(D(d, v)));
            }
            return true;
        }
        bool ok;
        switch (d)
        {
            case "test": ok = Tests.Contains(v as string); break;
            case "clear": case "pollEnd": case "giveStop": ok = v == null; break;
            case "draw": ok = v == null; v = Guid.NewGuid().ToString(); break;
            case "poll": ok = Texte(v, 300); break;
            case "give": ok = Texte(v, 100); break;
            case "cd": ok = v is int && (int)v >= 0 && (int)v <= 600; break;
            case "count":
                string c = Val(v, "cmd") as string, x = Val(v, "v") as string;
                ok = c != null && Regex.IsMatch(c, @"^[A-Za-z0-9_]{1,30}\z") && (x == "+1" || x == "-1" || x == "=0"); v = D("cmd", c, "v", x); break;
            default: return false;
        }
        if (ok) Envoyer("{\"action\":" + Json(D("do", d, "v", v)) + ",\"tel\":{}}");
        return ok;
    }
    object Etat()
    {
        var c = Objet(cfg); var regles = D("onAir", Val(c, "onAir") as string ?? "", "sound", !false.Equals(Val(c, "sound")));
        foreach (var b in Blocs) { var ou = b; var o = c == null ? null : Depart(c, ref ou); regles[b] = Chemin(o, ou) ?? !b.Contains("goal"); }
        var compteurs = new[] { Val(c, "items"), Chemin(c, "vert.items") }.Concat(LesScenes(c).SelectMany(s => new[] { Chemin(s, "h.items"), Chemin(s, "v.items") })).OfType<object[]>().SelectMany(x => x).Where(i => Val(i, "type") as string == "count")
            .GroupBy(i => Val(i, "cmd") as string ?? "").Select(g => D("cmd", g.Key, "nom", string.IsNullOrEmpty(Val(g.First(), "text") as string) ? g.Key : Val(g.First(), "text"))).ToArray();
        return D("regles", regles, "scenes", Scenes(c), "sources", Sources, "compteurs", compteurs);
    }
    void DireEtat()
    {
        Ligne[] l; lock (verrouTel) l = enLigne.ToArray();
        foreach (var x in l) { var y = x; ThreadPool.QueueUserWorkItem(z => { try { lock (y) y.Dire(D("etat", Etat())); } catch (Exception) { y.Prise.Close(); } }); }
    }

    object[] Liste(bool loin) { return tel.tels.Where(t => t.loin == loin).Select(t => (object)D("id", t.id, "nom", t.nom, "vu", t.vu, "ok", t.ok, "la", enLigne.Any(l => l.Qui.id == t.id))).ToArray(); }

    /* ---------- Appelé par l’éditeur, donc seulement depuis ce PC ---------- */
    string ReglerTel(Dictionary<string, object> m)
    {
        var quoi = Val(m, "do") as string; var id = Val(m, "id") as string;
        lock (verrouTel)
        {
            if (quoi == "activer" && Val(m, "on") is bool) { FermerTel(); tel.actif = (bool)Val(m, "on"); GarderTel(); if (tel.actif) OuvrirTel(); }
            else if (quoi == "code" && porte != null && tel.tels.Count(t => !t.loin) < 10)
            {
                code = Lettres(10); codeFin = DateTime.UtcNow.AddMinutes(2); codeEssais = 0;
            }
            else if (quoi == "retirer") { tel.tels.RemoveAll(t => t.id == id); GarderTel(); Couper(t => t.id == id); }
            else if (quoi == "loin" && Val(m, "on") is bool) { FermerLoin(); loinLocal = true.Equals(Val(m, "local")); if ((bool)Val(m, "on")) OuvrirLoin(); }
            else if (quoi == "inviter" && porteLoin != null && tel.tels.Count(t => t.loin) < 5) { invitation = Lettres(32); invitationFin = DateTime.UtcNow.AddMinutes(10); }
            else if (quoi == "accepter") { foreach (var t in tel.tels.Where(t => t.id == id && t.loin)) t.ok = true; GarderTel(); }
            if (code != null && DateTime.UtcNow > codeFin) code = null;
            if (invitation != null && DateTime.UtcNow > invitationFin) invitation = null;
            return Json(D("actif", porte != null, "erreur", telErreur, "code", code, "reste", code == null ? null : (object)(int)Math.Ceiling((codeFin - DateTime.UtcNow).TotalSeconds),
                "adresses", NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback).SelectMany(n => n.GetIPProperties().UnicastAddresses).Select(a => a.Address).Where(Maison).Select(a => a.ToString()).ToArray(),
                "tels", Liste(false), "loin", D("actif", porteLoin != null, "local", loinLocal, "erreur", loinErreur, "box", loinBox, "ip", loinIp, "port", PortLoin, "empreinte", porteLoin == null ? "" : empreinte,
                    "invitation", invitation, "reste", invitation == null ? null : (object)(int)Math.Ceiling((invitationFin - DateTime.UtcNow).TotalSeconds), "gens", Liste(true))));
        }
    }
}
