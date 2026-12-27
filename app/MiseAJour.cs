// Mise à jour du programme Windows : lit la dernière version publiée sur GitHub, la télécharge, la vérifie, puis remplace l’exe.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Threading;
using System.Web.Script.Serialization;

public class MiseAJour
{
    public const string Api = "https://api.github.com/repos/Luvigamer/obs-overlays/releases/latest";
    public const string Source = "https://github.com/Luvigamer/obs-overlays/releases/";
    public string Version;
    string url, empreinte;

    static HttpWebResponse Lire(string adresse)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var q = (HttpWebRequest)WebRequest.Create(adresse);
        q.UserAgent = "Overlay-Twitch"; q.Timeout = q.ReadWriteTimeout = 20000;
        return (HttpWebResponse)q.GetResponse();
    }

    // null : déjà à jour, ou rien d’utilisable. Le fichier doit venir de « source » et GitHub doit donner son empreinte
    public static MiseAJour Chercher(string api, string source, string actuelle)
    {
        Dictionary<string, object> d;
        using (var r = Lire(api)) using (var t = new StreamReader(r.GetResponseStream()))
            d = (Dictionary<string, object>)new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(t.ReadToEnd());
        Version la, ici; var nom = ((string)d["tag_name"]).TrimStart('v');
        if (!System.Version.TryParse(nom, out la) || !System.Version.TryParse(actuelle, out ici) || la <= ici) return null;
        var f = ((object[])d["assets"]).Cast<Dictionary<string, object>>().FirstOrDefault(x => (string)x["name"] == "Overlay-Twitch-Windows.exe");
        if (f == null) return null;
        object e; f.TryGetValue("digest", out e);
        string url = (string)f["browser_download_url"], empreinte = e as string;
        if (empreinte == null || !empreinte.StartsWith("sha256:") || !url.StartsWith(source, StringComparison.Ordinal)) return null;
        return new MiseAJour { Version = nom, url = url, empreinte = empreinte.Substring(7) };
    }

    // Un programme ouvert ne peut pas être effacé, mais il peut être renommé : l’ancien part au prochain démarrage
    public void Installer(string exe)
    {
        string neuf = exe + ".nouveau", vieux = exe + ".ancien";
        try
        {
            using (var r = Lire(url)) using (var s = r.GetResponseStream()) using (var f = File.Create(neuf)) s.CopyTo(f);
            using (var sha = SHA256.Create()) using (var f = File.OpenRead(neuf))
                if (!BitConverter.ToString(sha.ComputeHash(f)).Replace("-", "").Equals(empreinte, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Le fichier reçu n’est pas celui publié sur GitHub.");
            File.Delete(vieux); File.Move(exe, vieux);
            try { File.Move(neuf, exe); } catch { File.Move(vieux, exe); throw; }
        }
        catch { try { File.Delete(neuf); } catch (IOException) { } catch (UnauthorizedAccessException) { } throw; }
    }

    public static void Nettoyer(string exe)
    {
        for (int i = 0; i < 20 && File.Exists(exe + ".ancien"); i++) // l’ancien programme met un instant à se fermer
            try { File.Delete(exe + ".ancien"); } catch (IOException) { Thread.Sleep(500); } catch (UnauthorizedAccessException) { Thread.Sleep(500); }
    }
}
