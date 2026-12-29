using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace StormAdvisor
{
    /// <summary>Mise à jour depuis les Releases GitHub. Le téléchargement est fait par Plugin, ici tout est testable.</summary>
    public static class Updater
    {
        public const string Repo = "gatooz-cld/storm-advisor";
        /// <summary>Fichier d'une ligne : « 0.2.0 empreinte-sha256 ».</summary>
        public const string InfoUrl = "https://github.com/" + Repo + "/releases/latest/download/version.txt";
        public static string DllUrl(string version) { return "https://github.com/" + Repo + "/releases/download/v" + version + "/StormAdvisor.dll"; }

        /// <summary>Vrai si version.txt annonce une version plus récente que celle installée.</summary>
        public static bool IsNewer(string info, string current, out string version, out string sha)
        {
            version = sha = null;
            var m = Regex.Match(info ?? "", @"^\s*(\d+\.\d+\.\d+)\s+([0-9a-fA-F]{64})\s*$");
            if (!m.Success || new Version(m.Groups[1].Value) <= new Version(current)) return false;
            version = m.Groups[1].Value; sha = m.Groups[2].Value.ToLowerInvariant();
            return true;
        }

        public static string Sha(byte[] data)
        {
            using (var h = SHA256.Create()) return string.Concat(h.ComputeHash(data).Select(b => b.ToString("x2")).ToArray());
        }

        /// <summary>
        /// Remplace la DLL. Windows interdit d'écraser une DLL chargée mais permet de la renommer :
        /// l'ancienne devient .old, effacée au lancement suivant. En cas d'échec, l'ancienne est remise en place.
        /// </summary>
        public static void Install(string dll, byte[] data, string sha)
        {
            if (Sha(data) != sha) throw new InvalidDataException("empreinte du fichier incorrecte");
            string tmp = dll + ".new", old = dll + ".old";
            File.WriteAllBytes(tmp, data);
            if (File.Exists(old)) File.Delete(old);
            File.Move(dll, old);
            try { File.Move(tmp, dll); }
            catch { File.Move(old, dll); throw; }
        }

        public static void Clean(string dll)
        {
            foreach (var f in new[] { dll + ".old", dll + ".new" }) try { if (File.Exists(f)) File.Delete(f); } catch { }
        }
    }
}
