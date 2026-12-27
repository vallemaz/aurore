// Vérifie les vidéos proposées par Claude avant publication.
// Utilisation : node scripts/videos.mjs chemin/vers/edition.json
//
// - YouTube, Dailymotion, Vimeo : la vidéo doit exister, et durer au plus DUREE_MAX secondes (résumés courts).
// - Autres sites : l'adresse ne doit pas renvoyer « introuvable ».
// Une vidéo qui ne passe pas est retirée (l'actu reste, sans vidéo). En cas de doute réseau, on la garde.
// Les pages lues sont des données non fiables : on n'y cherche qu'un nombre (la durée).

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { correspondance } from "./images.mjs";

export const DUREE_MAX = 270; // 4 min 30
const DELAI_MS = 8000;
const AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** Plateforme et identifiant de la vidéo, ou null */
export function identifier(adresse) {
  let u;
  try {
    u = new URL(adresse);
  } catch {
    return null;
  }
  const hote = u.hostname.replace(/^(www\.|m\.)/, "");
  const morceaux = u.pathname.split("/").filter(Boolean);
  if (hote === "youtube.com" || hote === "youtube-nocookie.com") {
    const id = u.searchParams.get("v") || (["shorts", "embed", "live"].includes(morceaux[0]) ? morceaux[1] : null);
    return id && /^[\w-]{11}$/.test(id) ? { plateforme: "youtube", id } : null;
  }
  if (hote === "youtu.be") return /^[\w-]{11}$/.test(morceaux[0] || "") ? { plateforme: "youtube", id: morceaux[0] } : null;
  if (hote === "dailymotion.com" && morceaux[0] === "video" && morceaux[1]) return { plateforme: "dailymotion", id: morceaux[1].split("_")[0] };
  if (hote === "dai.ly" && morceaux[0]) return { plateforme: "dailymotion", id: morceaux[0] };
  if (hote === "vimeo.com" && /^\d+$/.test(morceaux[0] || "")) return { plateforme: "vimeo", id: morceaux[0] };
  return { plateforme: "autre" };
}

/** Durée en secondes lue dans une page YouTube ("lengthSeconds":"123" ou itemprop duration PT3M12S) */
export function dureeYoutube(html) {
  const a = html.match(/"lengthSeconds":"(\d+)"/);
  if (a) return Number(a[1]);
  const b = html.match(/itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/);
  if (b) return Number(b[1] || 0) * 3600 + Number(b[2] || 0) * 60 + Number(b[3] || 0);
  return null;
}

async function lire(adresse, options = {}) {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
  try {
    return await fetch(adresse, { ...options, signal: controle.signal, headers: { "User-Agent": AGENT, "Accept-Language": "fr-FR,fr;q=0.9", ...options.headers } });
  } finally {
    clearTimeout(minuteur);
  }
}

/** Verdict pour une vidéo : { garder: bool, raison }. `sujet` : titre de l'actu, comparé au titre de la vidéo quand il est connu. */
export async function verifierVideo(adresse, { lireUrl = lire, sujet = "" } = {}) {
  const v = identifier(adresse);
  if (!v) return { garder: false, raison: "adresse de vidéo invalide" };
  try {
    if (v.plateforme === "youtube") {
      const o = await lireUrl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${v.id}`)}`);
      if (o.status === 404 || o.status === 400) return { garder: false, raison: "vidéo YouTube introuvable" };
      if (o.ok && sujet) {
        const titreVideo = String((await o.json()).title || "");
        if (titreVideo && correspondance(sujet, titreVideo) < 0) return { garder: false, raison: `ne correspond pas au sujet (« ${titreVideo.slice(0, 60)} »)` };
      }
      const page = await lireUrl(`https://www.youtube.com/watch?v=${v.id}`);
      const duree = page.ok ? dureeYoutube((await page.text()).slice(0, 3_000_000)) : null;
      if (duree !== null && duree > DUREE_MAX) return { garder: false, raison: `trop longue (${Math.round(duree / 60)} min)` };
      return { garder: true, raison: duree !== null ? `${duree} s` : "durée inconnue" };
    }
    if (v.plateforme === "dailymotion") {
      const r = await lireUrl(`https://api.dailymotion.com/video/${encodeURIComponent(v.id)}?fields=duration`);
      if (r.status === 404 || r.status === 400) return { garder: false, raison: "vidéo Dailymotion introuvable" };
      const duree = r.ok ? (await r.json()).duration : null;
      if (typeof duree === "number" && duree > DUREE_MAX) return { garder: false, raison: `trop longue (${Math.round(duree / 60)} min)` };
      return { garder: true, raison: typeof duree === "number" ? `${duree} s` : "durée inconnue" };
    }
    if (v.plateforme === "vimeo") {
      const r = await lireUrl(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(adresse)}`);
      if (r.status === 404) return { garder: false, raison: "vidéo Vimeo introuvable" };
      const duree = r.ok ? (await r.json()).duration : null;
      if (typeof duree === "number" && duree > DUREE_MAX) return { garder: false, raison: `trop longue (${Math.round(duree / 60)} min)` };
      return { garder: true, raison: typeof duree === "number" ? `${duree} s` : "durée inconnue" };
    }
    const r = await lireUrl(adresse, { redirect: "follow" });
    r.body?.cancel?.().catch(() => {});
    if (r.status === 404 || r.status === 410) return { garder: false, raison: "page introuvable" };
    return { garder: true, raison: "non vérifiable" };
  } catch {
    return { garder: true, raison: "réseau indisponible" };
  }
}

export async function verifierVideos(edition, options) {
  const actus = [...edition.items, ...(edition.reserve ?? [])];
  const bilan = await Promise.all(
    actus.map(async (actu) => {
      if (!actu.video) return null;
      const verdict = await verifierVideo(actu.video.url, { ...options, sujet: `${actu.title} ${actu.video.title}` });
      if (!verdict.garder) delete actu.video;
      return { id: actu.id, ...verdict };
    })
  );
  return bilan.filter(Boolean);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chemin = process.argv[2];
  if (!chemin) {
    console.error("Utilisation : node scripts/videos.mjs chemin/vers/edition.json");
    process.exit(1);
  }
  const edition = JSON.parse(readFileSync(chemin, "utf8"));
  const bilan = await verifierVideos(edition);
  writeFileSync(chemin, JSON.stringify(edition, null, 2) + "\n");
  for (const b of bilan) console.log(`${b.garder ? "🎬 gardée " : "✂️  retirée"} : ${b.id} (${b.raison})`);
  console.log(`${bilan.filter((b) => b.garder).length} vidéo(s) publiée(s) sur ${bilan.length} proposée(s)`);
}
