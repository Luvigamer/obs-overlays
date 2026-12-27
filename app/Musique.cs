// Ce qui joue sur le PC (Spotify, Deezer, YouTube, VLC…), lu dans les commandes multimédias de Windows 10 et 11.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

public static class Musique
{
    // Bloque : à lancer dans un fil à part. « change » reçoit la liste en JSON, « pochette » chaque nouvelle image.
    public static void Suivre(Action<string> change, Action<string, byte[]> pochette)
    {
        var js = new JavaScriptSerializer(); var images = new Dictionary<string, string>(); // clé du titre → image
        string avant = ""; DateTime envoye = DateTime.MinValue; var positions = new Dictionary<string, double>(); var essais = new Dictionary<string, int>();
        GlobalSystemMediaTransportControlsSessionManager g = null;
        for (;; Thread.Sleep(1000))
        {
            try
            {
                if (g == null) g = Fin(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
                var liste = new List<Dictionary<string, object>>(); bool saut = false;
                foreach (var s in g.GetSessions())
                {
                    var p = Fin(s.TryGetMediaPropertiesAsync());
                    if (p == null || string.IsNullOrEmpty(p.Title)) continue;
                    var t = s.GetTimelineProperties(); var etat = s.GetPlaybackInfo();
                    bool joue = etat != null && etat.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                    double duree = (t.EndTime - t.StartTime).TotalMilliseconds, pos = (t.Position - t.StartTime).TotalMilliseconds;
                    if (joue && duree > 0) pos += Math.Max(0, (DateTimeOffset.Now - t.LastUpdatedTime).TotalMilliseconds);
                    pos = Math.Max(0, Math.Min(duree, pos));
                    string cle = s.SourceAppUserModelId + "|" + p.Title + "|" + p.Artist, img;
                    int fois; essais.TryGetValue(cle, out fois);
                    if ((!images.TryGetValue(cle, out img) || img == "") && fois < 3)
                    {
                        img = ""; essais[cle] = fois + 1;
                        var o = Image(p); // arrive parfois une seconde après le titre
                        if (o != null) { using (var md5 = MD5.Create()) img = BitConverter.ToString(md5.ComputeHash(o)).Replace("-", "").ToLowerInvariant(); pochette(img, o); }
                        if (images.Count > 50) { images.Clear(); essais.Clear(); }
                        images[cle] = img;
                    }
                    double prevu; if (joue && (!positions.TryGetValue(cle, out prevu) || Math.Abs(prevu + 1000 - pos) > 3000)) saut = true;
                    positions[cle] = pos;
                    liste.Add(new Dictionary<string, object> { { "app", s.SourceAppUserModelId }, { "titre", p.Title }, { "artiste", p.Artist ?? "" }, { "joue", joue }, { "img", img ?? "" }, { "duree", (long)duree }, { "pos", (long)pos } });
                }
                if (positions.Count > 50) positions.Clear();
                string signe = string.Join("\n", liste.Select(x => x["app"] + "|" + x["titre"] + "|" + x["artiste"] + "|" + x["joue"] + "|" + x["img"]));
                if (signe == avant && !saut && (DateTime.UtcNow - envoye).TotalSeconds < 20) continue;
                avant = signe; envoye = DateTime.UtcNow; change(js.Serialize(liste));
            }
            catch (TypeLoadException) { return; } // Windows trop ancien
            catch (Exception) { g = null; Thread.Sleep(3000); }
        }
    }
    // « await » demanderait le kit de développement de Windows, absent de la plupart des PC
    public static T Fin<T>(IAsyncOperation<T> o)
    {
        for (int i = 0; o.Status == AsyncStatus.Started; i++) { if (i > 200) { o.Cancel(); throw new TimeoutException(); } Thread.Sleep(10); }
        return o.GetResults();
    }
    static byte[] Image(GlobalSystemMediaTransportControlsSessionMediaProperties p)
    {
        if (p.Thumbnail == null) return null;
        try
        {
            using (var r = Fin(p.Thumbnail.OpenReadAsync()))
            {
                if (r.Size == 0 || r.Size > 5000000) return null;
                using (var d = new DataReader(r.GetInputStreamAt(0))) { var o = new byte[Fin(d.LoadAsync((uint)r.Size))]; d.ReadBytes(o); return o; }
            }
        }
        catch (Exception) { return null; }
    }
    // Pour serveur.mjs : une ligne JSON par nouvelle
    public static void Console()
    {
        var sortie = new StreamWriter(System.Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        Action<string> dire = l => { try { sortie.WriteLine(l); } catch (IOException) { Environment.Exit(0); } }; // serveur.mjs est fermé
        var fil = new Thread(() => Suivre(j => dire("{\"musique\":" + j + "}"), (id, b) => dire("{\"id\":\"" + id + "\",\"img\":\"" + Convert.ToBase64String(b) + "\"}"))); fil.Start(); fil.Join(); // le fil principal de PowerShell bloquerait la lecture des pochettes
    }
}
