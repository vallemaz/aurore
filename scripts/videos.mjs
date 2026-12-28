// Vérifie les vidéos proposées par Claude avant publication.
// Utilisation : node scripts/videos.mjs chemin/vers/edition.json
//
// Seules les vidéos LISIBLES DANS L'APP sont gardées : YouTube, Dailymotion ou Vimeo, dont l'auteur autorise
// la lecture sur d'autres sites, qui existent, et qui durent au plus DUREE_MAX secondes (résumés courts).
// Les autres (pages web, X, Instagram, TikTok…) obligeraient à quitter l'app : elles sont retirées.
// Une vidéo qui ne passe pas est retirée (l'actu reste, sans vidéo). En cas de doute réseau, on la garde.
// Les pages lues sont des données non fiables : on n'y cherche qu'un nombre (la durée).

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { correspondance } from "./images.mjs";

export const DUREE_MAX = 270; // 4 min 30 : durée visée (prioritaire)
export const DUREE_MAX_RESUME = 720; // 12 min : accepté pour un résumé de sport s'il n'existe pas de résumé plus court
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

/** La page YouTube indique-t-elle que la vidéo ne peut pas être lue hors de YouTube ? */
export function bloqueeHorsYoutube(html) {
  if (/"playableInEmbed":false/.test(html)) return "lecture interdite hors de YouTube";
  const statut = html.match(/"playabilityStatus":\{"status":"([A-Z_]+)"/)?.[1];
  if (statut && statut !== "OK") return `illisible (${statut})`;
  // Le robot tourne aux États-Unis : on vérifie explicitement que la vidéo est autorisée en France
  const pays = html.match(/"availableCountries":\[([^\]]*)\]/)?.[1];
  if (pays !== undefined && !pays.includes('"FR"')) return "bloquée en France";
  return null;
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

// ---------- Pertinence (règle du lecteur) ----------
// Sport : un RÉSUMÉ du bon match, récent, avec beaucoup de vues ; sinon pas de vidéo.
export const VUES_MIN_SPORT = 10_000;
export const VUES_MIN_AUTRES = 2_000;
export const AGE_MAX_JOURS = 3;
const MOTS_RESUME = /r[ée]sum[ée]|highlights?|temps forts|meilleurs moments|r[ée]cap|extended|resumen|melhores momentos|all goals|tous les buts|buts du match/i;
const MOTS_EXCLUS = /r[ée]action|watch ?along|\blive\b|en direct|podcast|preview|avant-match|pronostic|prediction|simulation|fifa ?\d|e-?football|\bpes ?20|ea ?fc|conf[ée]rence de presse|press conference|interview|fan ?cam|rumou?rs?|mercato|debate|débat/i;

/** La vidéo est-elle pertinente pour cette actu ? (fonction pure) → null si oui, sinon la raison du refus */
export function refusPertinence(info, actu, maintenant = new Date()) {
  const titre = info.titre || "";
  if (!titre) return "titre de la vidéo inconnu";
  // Le titre de la vidéo doit reprendre le sujet : mots du titre de l'actu, ou au moins 2 mots de son texte (équipes, joueurs…)
  if (correspondance(actu.title, titre, `${actu.summary ?? ""} ${actu.details ?? ""}`, 2) < 0) return `ne parle pas de ce sujet (« ${titre.slice(0, 60)} »)`;
  if (MOTS_EXCLUS.test(titre)) return `pas un résumé (« ${titre.slice(0, 60)} »)`;
  const sport = actu.category === "sport";
  if (sport && !MOTS_RESUME.test(titre)) return `pas un résumé de match (« ${titre.slice(0, 60)} »)`;
  if (typeof info.duree === "number" && info.duree > (sport ? DUREE_MAX_RESUME : DUREE_MAX)) return `trop longue (${Math.round(info.duree / 60)} min)`;
  if (!(info.publiee instanceof Date) || Number.isNaN(info.publiee.getTime())) return "date de publication inconnue";
  if (maintenant - info.publiee > AGE_MAX_JOURS * 86_400_000) return `trop ancienne (${info.publiee.toISOString().slice(0, 10)})`;
  const min = sport ? VUES_MIN_SPORT : VUES_MIN_AUTRES;
  if (typeof info.vues !== "number") return "nombre de vues inconnu";
  if (info.vues < min) return `pas assez vue (${info.vues} vues, minimum ${min})`;
  return null;
}

/** Infos d'une page YouTube : vues et date de publication */
export function infosPageYoutube(html) {
  const vues = html.match(/"viewCount":"(\d+)"/)?.[1];
  const date = html.match(/"publishDate":"([^"]+)"/)?.[1] || html.match(/"uploadDate":"([^"]+)"/)?.[1];
  const chaine = html.match(/"ownerChannelName":"([^"]+)"/)?.[1];
  return { vues: vues ? Number(vues) : null, publiee: date ? new Date(date) : null, chaine: chaine ?? null };
}

/**
 * Contrôle technique d'une vidéo (existe, lisible dans l'app et en France, 4 min 30 max) et lecture de ses infos.
 * Renvoie { garder, raison, info } — info = { titre, chaine, vues, publiee, duree }.
 * En cas de doute (réseau), la vidéo est écartée : mieux vaut pas de vidéo qu'une vidéo non vérifiée.
 */
// Relais (mini-serveur Cloudflare) quand YouTube refuse de répondre aux serveurs de GitHub
export const RELAIS_YOUTUBE = process.env.RELAIS_YOUTUBE || "https://aurore-chat.lemaz-val.workers.dev/youtube";
const refusRobot = (html) => !html || /"playabilityStatus":\{"status":"LOGIN_REQUIRED"/.test(html) || !/"playabilityStatus"/.test(html);

async function pageYoutube(id, lireUrl) {
  const page = await lireUrl(`https://www.youtube.com/watch?v=${id}`).catch(() => null);
  const html = page?.ok ? (await page.text()).slice(0, 3_000_000) : "";
  if (!refusRobot(html) || !RELAIS_YOUTUBE) return html;
  const relais = await lireUrl(`${RELAIS_YOUTUBE}?id=${id}`).catch(() => null);
  const extrait = relais?.ok ? await relais.text() : "";
  return refusRobot(extrait) ? html : extrait;
}

export async function verifierVideo(adresse, { lireUrl = lire } = {}) {
  const v = identifier(adresse);
  if (!v) return { garder: false, raison: "adresse de vidéo invalide" };
  try {
    if (v.plateforme === "youtube") {
      const o = await lireUrl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${v.id}`)}`);
      if (o.status === 404 || o.status === 400) return { garder: false, raison: "vidéo YouTube introuvable" };
      if (o.status === 401 || o.status === 403) return { garder: false, raison: "lecture interdite hors de YouTube" };
      if (!o.ok) return { garder: false, raison: "vidéo YouTube non vérifiable" };
      const oe = await o.json();
      const html = await pageYoutube(v.id, lireUrl);
      if (!html) return { garder: false, raison: "page YouTube illisible" };
      const blocage = bloqueeHorsYoutube(html);
      if (blocage) return { garder: false, raison: blocage };
      const duree = dureeYoutube(html);
      if (duree !== null && duree > DUREE_MAX_RESUME) return { garder: false, raison: `trop longue (${Math.round(duree / 60)} min)` };
      const p = infosPageYoutube(html);
      return { garder: true, raison: `${duree ?? "?"} s`, info: { titre: String(oe.title || ""), chaine: p.chaine || oe.author_name || "", vues: p.vues, publiee: p.publiee, duree } };
    }
    if (v.plateforme === "dailymotion") {
      const r = await lireUrl(`https://api.dailymotion.com/video/${encodeURIComponent(v.id)}?fields=title,duration,allow_embed,status,private,views_total,created_time,owner.screenname`);
      if (r.status === 404 || r.status === 400 || r.status === 403) return { garder: false, raison: "vidéo Dailymotion introuvable" };
      if (!r.ok) return { garder: false, raison: "vidéo Dailymotion non vérifiable" };
      const d = await r.json();
      if (d.allow_embed === false || d.private === true) return { garder: false, raison: "lecture interdite hors de Dailymotion" };
      if (d.status && d.status !== "published") return { garder: false, raison: `illisible (${d.status})` };
      const duree = typeof d.duration === "number" ? d.duration : null;
      if (duree !== null && duree > DUREE_MAX_RESUME) return { garder: false, raison: `trop longue (${Math.round(duree / 60)} min)` };
      return {
        garder: true,
        raison: `${duree ?? "?"} s`,
        info: { titre: String(d.title || ""), chaine: d["owner.screenname"] || "", vues: typeof d.views_total === "number" ? d.views_total : null, publiee: d.created_time ? new Date(d.created_time * 1000) : null, duree },
      };
    }
    if (v.plateforme === "vimeo") {
      const r = await lireUrl(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(adresse)}`);
      if (!r.ok) return { garder: false, raison: "vidéo Vimeo introuvable ou non intégrable" };
      const d = await r.json();
      const duree = typeof d.duration === "number" ? d.duration : null;
      if (duree !== null && duree > DUREE_MAX_RESUME) return { garder: false, raison: `trop longue (${Math.round(duree / 60)} min)` };
      return { garder: true, raison: `${duree ?? "?"} s`, info: { titre: String(d.title || ""), chaine: d.author_name || "", vues: null, publiee: d.upload_date ? new Date(d.upload_date) : null, duree } };
    }
    return { garder: false, raison: "ne se lit pas dans l'app (ni YouTube, ni Dailymotion, ni Vimeo)" };
  } catch {
    return { garder: false, raison: "vérification impossible (réseau)" };
  }
}

export const MAX_CANDIDATES = 5;

/**
 * Pour chaque actu : teste toutes les vidéos candidates proposées par Claude (champ "video" et liste "videos"),
 * garde celles qui sont lisibles ET pertinentes, et choisit la PLUS VUE (en général le résumé officiel).
 * Aucune ne convient → pas de vidéo. La liste "videos" n'est jamais publiée.
 */
export async function verifierVideos(edition, { maintenant = new Date(), ...options } = {}) {
  const actus = [...edition.items, ...(edition.reserve ?? [])];
  const bilan = await Promise.all(
    actus.map(async (actu) => {
      const vues = new Set();
      const candidates = [actu.video, ...(Array.isArray(actu.videos) ? actu.videos : [])]
        .filter((v) => v && typeof v.url === "string" && !vues.has(v.url) && vues.add(v.url))
        .slice(0, MAX_CANDIDATES);
      delete actu.video;
      delete actu.videos;
      if (candidates.length === 0) return null;
      const testees = await Promise.all(
        candidates.map(async (c) => {
          const t = await verifierVideo(c.url, options);
          if (!t.garder) return { ...t, c };
          const refus = refusPertinence(t.info, actu, maintenant);
          return refus ? { garder: false, raison: refus, c } : { ...t, c };
        })
      );
      // Priorité aux résumés courts (4 min 30 max), puis au plus vu
      const court = (t) => (typeof t.info.duree === "number" && t.info.duree <= DUREE_MAX ? 0 : 1);
      const bonnes = testees.filter((t) => t.garder).sort((a, b) => court(a) - court(b) || (b.info.vues ?? 0) - (a.info.vues ?? 0));
      if (bonnes.length === 0) return { id: actu.id, garder: false, raison: testees.map((t) => t.raison).join(" ; ") };
      const choix = bonnes[0];
      // Titre affiché : la description en français de Claude si elle existe, sinon le titre réel de la vidéo
      const titreClaude = typeof choix.c.title === "string" ? choix.c.title.trim() : "";
      actu.video = { url: choix.c.url, title: (titreClaude.length >= 2 ? titreClaude : choix.info.titre || "Vidéo").slice(0, 140) };
      return { id: actu.id, garder: true, raison: `« ${choix.info.titre.slice(0, 60)} » — ${choix.info.chaine}, ${choix.info.vues ?? "?"} vues, ${choix.raison} (${bonnes.length}/${candidates.length} candidates valables)` };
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
  console.log(`${bilan.filter((b) => b.garder).length} actu(s) avec vidéo, sur ${bilan.length} avec des propositions`);
}
