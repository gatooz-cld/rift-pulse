using System;
using System.Collections.Generic;

namespace StormAdvisor
{
    /// <summary>Rectangle écran, origine en haut à gauche.</summary>
    public struct Box
    {
        public float X, Y, W, H;
        public Box(float x, float y, float w, float h) { X = x; Y = y; W = w; H = h; }
        public bool Hits(Box o) { return X < o.X + o.W && o.X < X + W && Y < o.Y + o.H && o.Y < Y + H; }
    }

    public static class Layout
    {
        /// <summary>
        /// Place la lettre près de la carte sans couvrir de texte : dessous, puis dessus, puis à gauche/droite.
        /// Renvoie null si aucune place n'est libre (la note va alors dans le panneau en haut à gauche).
        /// </summary>
        public static Box? Place(Box card, float size, float screenW, float screenH, IList<Box> texts, IList<Box> cards)
        {
            float gap = size * 0.12f, cx = card.X + card.W / 2 - size / 2, cy = card.Y + card.H / 2 - size / 2;
            var tries = new List<Box>();
            for (int i = 0; i < 3; i++) tries.Add(new Box(cx, card.Y + card.H + gap + i * size * 0.6f, size, size));
            tries.Add(new Box(cx, card.Y - size - gap, size, size));
            tries.Add(new Box(card.X - size - gap, cy, size, size));
            tries.Add(new Box(card.X + card.W + gap, cy, size, size));
            // Carte plein écran ou serrée : bord inférieur interne, s'il n'y a pas de texte dessous.
            tries.Add(new Box(cx, card.Y + card.H - size - gap, size, size));
            tries.Add(new Box(card.X + gap, card.Y + gap, size, size));
            foreach (var b in tries)
            {
                if (b.X < 0 || b.Y < 0 || b.X + b.W > screenW || b.Y + b.H > screenH) continue;
                bool ok = true;
                foreach (var t in texts) if (b.Hits(t)) { ok = false; break; }
                bool inside = b.X >= card.X && b.X + b.W <= card.X + card.W && b.Y >= card.Y && b.Y + b.H <= card.Y + card.H;
                if (ok && !inside) foreach (var o in cards) if (b.Hits(o)) { ok = false; break; }
                if (ok) return b;
            }
            return null;
        }
    }
}
