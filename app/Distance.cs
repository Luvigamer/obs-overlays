// Contrôle d’un PC à l’autre, par internet ou sur le même réseau : mêmes règles que la partie « À distance » de serveur.mjs, où elles sont expliquées. À modifier en même temps.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

public partial class Serveur
{
    /* ---------- Laisser quelqu’un entrer ---------- */
    TcpListener porteLoin; string invitation; DateTime invitationFin; bool loinLocal; string loinErreur = "", loinBox = "", loinIp = "";
    Action fermerBox; readonly Dictionary<string, int> parIp = new Dictionary<string, int>();
    int PortLoin { get { return port + 2; } }

    // 20 places en tout, 4 par adresse : personne ne peut les prendre toutes
    bool Place(TcpClient c, int n)
    {
        string ip; try { ip = ((IPEndPoint)c.Client.RemoteEndPoint).Address.ToString(); lock (parIp) prises[c] = ip; }
        catch (Exception) { lock (parIp) if (!prises.TryGetValue(c, out ip)) ip = "?"; } // déjà raccroché
        lock (parIp)
        {
            int k; parIp.TryGetValue(ip, out k); k += n; if (k > 0) parIp[ip] = k; else parIp.Remove(ip);
            if (n < 0) prises.Remove(c);
            return k <= 4 && parIp.Values.Sum() <= 20;
        }
    }
    readonly Dictionary<TcpClient, string> prises = new Dictionary<TcpClient, string>();

    void OuvrirLoin()
    {
        loinErreur = "";
        try
        {
            PreparerCertificat();
            var l = new TcpListener(IPAddress.Any, PortLoin) { ExclusiveAddressUse = true }; l.Start(); porteLoin = l; loinBox = loinLocal ? "local" : "cherche"; loinIp = "";
            Fond(() => { for (;;) { TcpClient c; try { c = l.AcceptTcpClient(); } catch (Exception) { return; } Fond(() => Accueillir(c, true)); } });
            if (!loinLocal) Fond(() => // même réseau : la box n’est pas touchée
            {
                string ip; var fermer = Upnp(out ip); bool garde;
                lock (verrouTel) { garde = porteLoin == l; if (garde) { fermerBox = fermer; loinBox = fermer == null ? "non" : "ok"; loinIp = ip; } }
                if (!garde && fermer != null) fermer(); else DireTel();
            });
        }
        catch (SocketException) { loinErreur = "Le port " + PortLoin + " est pris par un autre logiciel."; }
        catch (CryptographicException e) { loinErreur = "Windows refuse la clé de sécurité : " + e.Message; }
    }
    void FermerLoin()
    {
        var l = porteLoin; var f = fermerBox; porteLoin = null; fermerBox = null; invitation = null; loinErreur = "";
        if (l != null) l.Stop(); Couper(t => t.loin); if (f != null) f();
    }

    // Demande à la box d’ouvrir le port, et rend de quoi le refermer (UPnP). null : elle refuse, il faut le faire à la main
    Action Upnp(out string ip)
    {
        ip = "";
        try
        {
            string url = Environment.GetEnvironmentVariable("OVERLAY_BOX") ?? TrouverBox(); if (url == null) return null;
            var s = Regex.Match(Web(url, null, null), @"<serviceType>(urn:schemas-upnp-org:service:WAN(?:IP|PPP)Connection:\d)</serviceType>[\s\S]*?<controlURL>\s*([^<\s]+)"); if (!s.Success) return null;
            var but = new Uri(new Uri(url), s.Groups[2].Value); if (but.Authority != new Uri(url).Authority) return null;
            string service = s.Groups[1].Value, moi; using (var u = new UdpClient(AddressFamily.InterNetwork)) { u.Connect(but.Host, 1900); moi = ((IPEndPoint)u.Client.LocalEndPoint).Address.ToString(); }
            Func<string, string, string> dire = (a, corps) => Web(but.ToString(), "\"" + service + "#" + a + "\"", "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:" + a + " xmlns:u=\"" + service + "\">" + corps + "</u:" + a + "></s:Body></s:Envelope>");
            string qui = "<NewRemoteHost></NewRemoteHost><NewExternalPort>" + PortLoin + "</NewExternalPort><NewProtocol>TCP</NewProtocol>";
            Action<int> ouvrir = d => dire("AddPortMapping", qui + "<NewInternalPort>" + PortLoin + "</NewInternalPort><NewInternalClient>" + moi + "</NewInternalClient><NewEnabled>1</NewEnabled><NewPortMappingDescription>Overlay Twitch</NewPortMappingDescription><NewLeaseDuration>" + d + "</NewLeaseDuration>");
            try { ouvrir(43200); } catch (WebException) { ouvrir(0); } // refermé tout seul après 12 h, si la box sait le faire
            ip = Regex.Match(dire("GetExternalIPAddress", ""), @"<NewExternalIPAddress>([\d.]+)<").Groups[1].Value;
            return () => { try { dire("DeletePortMapping", qui); } catch (WebException) { } };
        }
        catch (Exception) { return null; } // pas de box compatible
    }
    static string TrouverBox()
    {
        using (var u = new UdpClient(AddressFamily.InterNetwork))
        {
            u.Client.Bind(new IPEndPoint(IPAddress.Any, 0)); u.Client.ReceiveTimeout = 4000;
            foreach (var n in new[] { "1", "2" }) { var q = Encoding.ASCII.GetBytes("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:" + n + "\r\n\r\n"); u.Send(q, q.Length, "239.255.255.250", 1900); }
            for (int i = 0; i < 20; i++)
            {
                var de = new IPEndPoint(IPAddress.Any, 0); var l = Regex.Match(Encoding.ASCII.GetString(u.Receive(ref de)), @"^location:\s*(http://([\d.]+)\S*)", RegexOptions.IgnoreCase | RegexOptions.Multiline);
                if (l.Success && l.Groups[2].Value == de.Address.ToString() && Maison(de.Address)) return l.Groups[1].Value;
            }
            return null;
        }
    }
    static string Web(string url, string action, string corps)
    {
        var q = (HttpWebRequest)WebRequest.Create(url); q.Timeout = q.ReadWriteTimeout = 5000; q.AllowAutoRedirect = false; q.Proxy = null;
        if (corps != null)
        {
            var b = Encoding.UTF8.GetBytes(corps); q.Method = "POST"; q.ContentType = "text/xml; charset=\"utf-8\""; q.Headers["SOAPAction"] = action; q.ServicePoint.Expect100Continue = false; q.ContentLength = b.Length;
            using (var s = q.GetRequestStream()) s.Write(b, 0, b.Length);
        }
        using (var r = q.GetResponse()) using (var t = new StreamReader(r.GetResponseStream())) return t.ReadToEnd();
    }

    /* ---------- Contrôler l’overlay de quelqu’un d’autre ---------- */
    class Vers { public string hote, empreinte, secret, nom, id, cle; public int port; } // cle : chiffrée par Windows pour cette session
    readonly object verrouVers = new object(); Vers vers; Ligne prise; string phase = ""; object etatLoin;
    string FichierVers { get { return Path.Combine(Path.GetDirectoryName(fichier), "distance.json"); } }

    void ChargerDistance()
    {
        if (!File.Exists(FichierVers)) return;
        try { vers = new JavaScriptSerializer().Deserialize<Vers>(File.ReadAllText(FichierVers, Encoding.UTF8)); } catch (Exception) { return; } // illisible : il faudra une nouvelle invitation
        if (vers != null && vers.id != null) { var v = vers; Fond(() => Suivre(v)); }
    }
    void Montrer(string p, object etat) { phase = p; etatLoin = etat; Envoyer("{\"distance\":1}"); }
    void Quitter(string p) { Ligne l; lock (verrouVers) { l = prise; prise = null; vers = null; File.Delete(FichierVers); } if (l != null) l.Prise.Close(); Montrer(p, null); }

    void Suivre(Vers v)
    {
        while (vers == v)
        {
            try { Relier(v); } catch (Exception) { } // coupé : on réessaie
            if (vers != v) return;
            if (phase != "attente") Montrer("coupe", null);
            Thread.Sleep(3000);
        }
    }
    void Relier(Vers v)
    {
        var brut = ProtectedData.Unprotect(Convert.FromBase64String(v.cle), null, DataProtectionScope.CurrentUser); // X, Y, D
        var p = new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = brut.Take(32).ToArray(), Y = brut.Skip(32).Take(32).ToArray() }, D = brut.Skip(64).ToArray() };
        string pub = Convert.ToBase64String(Enumerable.Range(0, 27).Select(i => Convert.ToByte(EnteteP256.Substring(i * 2, 2), 16)).Concat(brut.Take(64)).ToArray());
        using (var c = new TcpClient(AddressFamily.InterNetwork))
        {
            if (!c.ConnectAsync(v.hote, v.port).Wait(10000)) return;
            c.NoDelay = true; c.SendTimeout = 5000; c.ReceiveTimeout = 40000;
            // Seul le certificat dont l’empreinte est dans l’invitation est accepté
            using (var f = new SslStream(c.GetStream(), false, (a, cert, d, e) => { using (var sha = SHA256.Create()) return cert != null && BitConverter.ToString(sha.ComputeHash(cert.GetRawCertData())).Replace("-", "").Equals(v.empreinte, StringComparison.OrdinalIgnoreCase); }))
            {
                f.AuthenticateAsClient("overlay", null, SslProtocols.Tls12, false);
                var l = new Ligne { Flux = f, Prise = c }; lock (verrouVers) { if (vers != v) return; prise = l; }
                using (var signe = new Timer(x => { try { l.Dire(D("do", "ping")); } catch (Exception) { c.Close(); } }, null, 15000, 15000))
                using (var r = new StreamReader(f, Encoding.UTF8))
                {
                    Func<string, string> hm = null;
                    for (string t; (t = LireLigne(r)) != null && vers == v;)
                    {
                        var m = Objet(t); if (m == null) return; string defi = Val(m, "defi") as string, ko = Val(m, "ko") as string;
                        if (defi != null && v.id != null) using (var ec = ECDsa.Create(p)) l.Dire(D("id", v.id, "sig", Convert.ToBase64String(Der(ec.SignData(Encoding.UTF8.GetBytes("overlay-telephone|" + defi + "|" + v.empreinte), HashAlgorithmName.SHA256)))));
                        else if (defi != null)
                        {
                            hm = qui => { using (var h = new HMACSHA256(Encoding.UTF8.GetBytes(v.secret))) return Convert.ToBase64String(h.ComputeHash(Encoding.UTF8.GetBytes(string.Join("|", qui, defi, v.empreinte, pub, v.nom)))); };
                            l.Dire(D("cle", pub, "nom", v.nom, "preuve", hm("tel")));
                        }
                        else if (Val(m, "id") is string)
                        {
                            if (hm == null || Val(m, "preuve") as string != hm("pc")) { Quitter("code"); return; }
                            lock (verrouVers) { if (vers != v) return; v.id = (string)Val(m, "id"); v.secret = null; Ecrire(FichierVers, Json(v)); }
                        }
                        else if (ko == "attente") Montrer("attente", null);
                        else if (ko != null) { if (phase != "relie") { Quitter(ko); return; } }
                        else if (Val(m, "etat") != null) Montrer("relie", Val(m, "etat"));
                    }
                }
            }
        }
    }
    static string LireLigne(StreamReader r) { var t = new StringBuilder(); for (int c; (c = r.Read()) != '\n'; t.Append((char)c)) if (c < 0 || t.Length > 65536) return null; return t.ToString(); }
    // Windows signe avec deux nombres de 32 octets collés, le protocole attend le format DER : l’inverse de Signature()
    static byte[] Der(byte[] s)
    {
        Func<byte[], byte[]> n = x => { x = x.SkipWhile(b => b == 0).ToArray(); if (x.Length == 0 || x[0] > 127) x = new byte[] { 0 }.Concat(x).ToArray(); return new byte[] { 2, (byte)x.Length }.Concat(x).ToArray(); };
        var c = n(s.Take(32).ToArray()).Concat(n(s.Skip(32).ToArray())).ToArray(); return new byte[] { 48, (byte)c.Length }.Concat(c).ToArray();
    }

    string Distance(Dictionary<string, object> m)
    {
        var quoi = Val(m, "do") as string; string erreur = null;
        if (quoi == "rejoindre")
        {
            var l = Regex.Match((Val(m, "lien") as string ?? "").Trim(), @"^overlay~([A-Za-z0-9_.-]{1,100}):(\d{1,5})~([a-f0-9]{64})~([2-9A-HJ-NP-Z]{32})\z");
            if (!l.Success || !Texte(Val(m, "nom"), 40) || int.Parse(l.Groups[2].Value) > 65535) erreur = "lien";
            else
            {
                Quitter("");
                using (var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256))
                {
                    var p = ec.ExportParameters(true); var cle = Convert.ToBase64String(ProtectedData.Protect(p.Q.X.Concat(p.Q.Y).Concat(p.D).ToArray(), null, DataProtectionScope.CurrentUser));
                    vers = new Vers { hote = l.Groups[1].Value, port = int.Parse(l.Groups[2].Value), empreinte = l.Groups[3].Value, secret = l.Groups[4].Value, nom = ((string)Val(m, "nom")).Trim(), cle = cle };
                }
                Montrer("cherche", null); var v = vers; Fond(() => Suivre(v));
            }
        }
        else if (quoi == "quitter") Quitter("");
        else if (quoi == "commande") { var l = prise; if (l != null && phase == "relie") try { l.Dire(D("do", Val(m, "quoi"), "v", Val(m, "v"))); } catch (Exception) { l.Prise.Close(); } }
        return Json(D("phase", phase, "etat", etatLoin, "erreur", erreur));
    }
}
