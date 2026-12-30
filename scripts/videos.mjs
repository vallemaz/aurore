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
import { chercherYoutube } from "./youtube-recherche.mjs";
import { chercherApi, fichesApi } from "./youtube-api.mjs";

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
// Sport : un résumé (sinon une belle action) du bon match, récent, sur une chaîne officielle ; sinon pas de vidéo.
export const VUES_MIN_AUTRES = 2_000;
export const VUES_MIN_OFFICIELLE = 300; // chaîne d'un club ou d'un diffuseur reconnu : la source suffit, même mise en ligne il y a une heure
export const AGE_MAX_JOURS = 3;
const MOTS_RESUME = /r[ée]sum[ée]|highlights?|temps forts|meilleurs moments|r[ée]cap|extended|resumen|melhores momentos|all goals|tous les buts|buts du match/i;
// À défaut de résumé : un but, un arrêt, une belle action
const MOTS_ACTION = /\bbuts?\b|\bgoals?\b|\bgola[çz]o\b|\barr[êe]ts?\b|\bsaves?\b|\bdunks?\b|\bblocks?\b|\bcontres?\b|\bassists?\b|\bpasses? d[ée]|\bpoints?\b|\bpts\b|\bactions?\b|\bplays\b|\bessais?\b|\btr(?:y|ies)\b|\bk\.?o\b|\bvictoires?\b|\bwins?\b|\bwinning\b|\bbuzzer|\bdoubl[ée]|\btripl[ée]|hat[- ]?trick/i;
const MOTS_EXCLUS = /r[ée]action|supporters?|\bfans?\b|tirages? au sort|d[ée]brief|full game|full match|match complet|\bpes ?\d|watch ?along|\blive\b|en direct|podcast|preview|avant-match|pronostic|prediction|simulation|fifa ?\d|e-?football|\bpes ?20|ea ?fc|conf[ée]rence de presse|press conference|interview|fan ?cam|rumou?rs?|mercato|debate|débat/i;

// Sport : UNIQUEMENT des chaînes officielles (règle du lecteur) : le club, la ligue ou la fédération, une grande chaîne de télé.
// Noms exacts des chaînes. Les chaînes de fans, rediffusions et compilations n'ont rien à faire ici.
// 1) Lisibles en France
const CHAINES_SURES = new Set(
  [
    // Diffuseurs et médias sportifs français
    "CANAL+ Sport", "CANAL+ Foot", "CANAL+", "beIN SPORTS France", "NBA Extra - beIN SPORTS France", "L'Équipe", "RMC Sport", "RMCSport", "DAZN France", "DAZN FR", "Eurosport France", "France TV Sport", "francetv sport", "TF1 Sport", "M6 Sport",
    // Ligues, fédérations, compétitions
    "Premier League", "Ligue 1 McDonald's", "Ligue 2 BKT", "LALIGA EA SPORTS", "Serie A", "Bundesliga", "UEFA", "FIFA", "FFF", "Équipe de France de Football", "TOP 14 - Officiel", "PRO D2 - Officiel", "FFR", "France Rugby", "Six Nations Rugby", "World Rugby", "EPCR", "LNH", "EuroLeague Basketball", "NBA", "UFC", "FORMULA 1", "MotoGP", "Roland-Garros", "ATP Tour", "WTA", "Tour de France", "FIS Alpine", "Ski & Snowboard World Cup", "Biathlon World", "Olympics",
    // Médias d'information
    "franceinfo", "FRANCE 24", "Le Monde", "AFP", "BFMTV", "TF1 INFO", "LCI", "euronews (en français)", "Le Parisien", "Brut", "HugoDécrypte - Actus du jour", "ARTE", "Public Sénat", "LCP - Assemblée nationale",
  ].map(normaliser)
);
// 2) Grandes chaînes de télé étrangères : officielles, mais souvent bloquées en France → jamais sans avoir vérifié la page
const CHAINES_ETRANGERES = new Set(
  ["Sky Sports Premier League", "Sky Sports Football", "Sky Sports", "TNT Sports", "TNT Sports Football", "BBC Sport", "ITV Sport", "NBC Sports", "ESPN", "ESPN FC", "ESPN UK", "CBS Sports Golazo", "beIN SPORTS", "beIN SPORTS USA", "DAZN", "DAZN Football", "Eurosport", "Eurosport Deutschland", "NBA Brasil"].map(normaliser)
);

/** Texte sans accents, ponctuation ni majuscules, entouré d'espaces pour comparer des mots entiers */
function normaliser(texte) {
  return ` ${String(texte ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
}

/** Noms à chercher, donnés par Claude : [["manchester city", "man city"], ["everton"], …] ([] si absents ou mal formés) */
export function nomsRecherches(actu) {
  const noms = actu.recherche_video?.noms;
  if (!Array.isArray(noms)) return [];
  return noms
    .filter((n) => typeof n === "string")
    .slice(0, 5)
    .map((n) => n.slice(0, 120).split("|").map((x) => x.trim()).filter((x) => normaliser(x).trim()))
    .filter((n) => n.length > 0);
}

const cite = (texte, variantes) => variantes.some((v) => texte.includes(normaliser(v)));

/**
 * Chaîne du club lui-même (« Arsenal », « Everton Football Club », « PSG - Paris Saint-Germain »), mais pas « Arsenal Fan TV ».
 * verifiee === false : YouTube ne lui donne pas de badge « vérifié », c'est donc sans doute une imitation.
 */
function chaineDuClub(chaine, noms, verifiee) {
  if (verifiee === false) return false;
  let reste = normaliser(chaine);
  const variantes = noms.slice(0, 2).flat().map(normaliser).sort((a, b) => b.length - a.length);
  if (!variantes.some((v) => reste.includes(v))) return false;
  for (const v of variantes) reste = reste.replace(v, " ");
  return reste.replace(/\b(fc|afc|cf|football|club|officiel|official)\b/g, "").trim() === "";
}

/** Chaîne officielle et lisible en France a priori : club, ligue, diffuseur ou média français */
export const chaineSure = (chaine, noms, verifiee) => CHAINES_SURES.has(normaliser(chaine)) || chaineDuClub(chaine, noms, verifiee);

/** Chaîne officielle, y compris les grandes télés étrangères */
export const chaineOfficielle = (chaine, noms, verifiee) => chaineSure(chaine, noms, verifiee) || CHAINES_ETRANGERES.has(normaliser(chaine));

/** 0 = résumé, 1 = but, belle action ou sujet d'un diffuseur reconnu, 2 = ni l'un ni l'autre */
export const rangVideo = (titre, chaine = "") => (MOTS_RESUME.test(titre) ? 0 : MOTS_ACTION.test(titre) || CHAINES_SURES.has(normaliser(chaine)) ? 1 : 2);

// Commentaires dans une langue que le lecteur ne suit pas : en dernier recours seulement (français et anglais d'abord)
const AUTRE_LANGUE = /deutsch|\bbrasil\b|melhores momentos|espa[ñn]ol|resumen|[\u0400-\u04ff\u0600-\u06ff\u3040-\u9fff]/i;

/** La vidéo est-elle pertinente pour cette actu ? (fonction pure) → null si oui, sinon la raison du refus */
export function refusPertinence(info, actu, maintenant = new Date()) {
  const titre = info.titre || "";
  if (!titre) return "titre de la vidéo inconnu";
  const sport = actu.category === "sport";
  const noms = nomsRecherches(actu);
  const rang = rangVideo(titre, info.chaine);
  const extrait = `« ${titre.slice(0, 60)} »`;
  if (noms.length >= 2) {
    // Les deux noms principaux (les deux équipes) doivent être cités par le titre ou la chaîne ;
    // pour un but ou une action, une équipe + un joueur suffisent.
    const texte = normaliser(`${titre} ${info.chaine ?? ""}`).replace(/ +/g, " ");
    const affiche = cite(texte, noms[0]) && cite(texte, noms[1]);
    const action = sport && rang === 1 && noms.filter((n) => cite(texte, n)).length >= 2;
    if (!affiche && !action) return `ne parle pas de ce sujet (${extrait})`;
  } else if (correspondance(actu.title, titre, `${actu.summary ?? ""} ${actu.details ?? ""}`, 2) < 0) {
    // Sans noms précis : mots du titre de l'actu, ou au moins 2 mots de son texte (équipes, joueurs…)
    return `ne parle pas de ce sujet (${extrait})`;
  }
  const officielle = chaineOfficielle(info.chaine, noms, info.verifiee);
  if (sport && !officielle) return `chaîne non officielle (${info.chaine || "inconnue"})`;
  // « Full Game Highlights » est un vrai résumé : ce sont les matchs entiers qu'on refuse
  if (MOTS_EXCLUS.test(titre.replace(/full (?:game|match) highlights|temps forts du match complet/gi, ""))) return `pas un résumé (${extrait})`;
  if (sport && rang === 2) return `ni résumé ni action de match (${extrait})`;
  if (typeof info.duree === "number" && info.duree > (sport ? DUREE_MAX_RESUME : DUREE_MAX)) return `trop longue (${Math.round(info.duree / 60)} min)`;
  if (!(info.publiee instanceof Date) || Number.isNaN(info.publiee.getTime())) return "date de publication inconnue";
  if (maintenant - info.publiee > AGE_MAX_JOURS * 86_400_000) return `trop ancienne (${info.publiee.toISOString().slice(0, 10)})`;
  const min = officielle ? VUES_MIN_OFFICIELLE : VUES_MIN_AUTRES;
  if (typeof info.vues !== "number") return "nombre de vues inconnu";
  if (info.vues < min) return `pas assez vue (${info.vues} vues, minimum ${min})`;
  return null;
}

/** Infos d'une page YouTube : vues et date de publication */
export function infosPageYoutube(html) {
  const vues = html.match(/"viewCount":"(\d+)"/)?.[1];
  const date = html.match(/"publishDate":"([^"]+)"/)?.[1] || html.match(/"uploadDate":"([^"]+)"/)?.[1];
  const chaine = html.match(/"ownerChannelName":"([^"]+)"/)?.[1];
  return { vues: vues ? Number(vues) : null, publiee: date ? new Date(date) : null, chaine: chaine?.replace(/\\u0026/g, "&") ?? null };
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

const INTERDITE_AILLEURS = "lecture interdite hors de YouTube";

/**
 * connue : ce que la recherche YouTube a déjà appris de la vidéo (durée, vues, date) et si la chaîne est sûre.
 * Si YouTube refuse sa page au robot, une chaîne sûre est acceptée sur ces informations ; les autres sont écartées,
 * car on ne pourrait pas savoir si elles sont bloquées en France.
 */
export async function verifierVideo(adresse, { lireUrl = lire, connue = null, cle = process.env.YOUTUBE_API_KEY } = {}) {
  const v = identifier(adresse);
  if (!v) return { garder: false, raison: "adresse de vidéo invalide" };
  try {
    if (v.plateforme === "youtube") {
      const o = await lireUrl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${v.id}`)}`);
      if (o.status === 404 || o.status === 400) return { garder: false, raison: "vidéo YouTube introuvable" };
      if (o.status === 401 || o.status === 403) return { garder: false, raison: "lecture interdite hors de YouTube" };
      if (!o.ok) return { garder: false, raison: "vidéo YouTube non vérifiable" };
      const oe = await o.json();
      if (cle) {
        // Accès officiel : réponse complète et fiable. En cas d'erreur (quota, clé), on continue avec la page YouTube.
        const fiches = await fichesApi([v.id], { cle, lireUrl }).catch((e) => void console.warn(`⚠️  ${e.message}`));
        if (fiches) {
          const f = fiches[0];
          if (!f) return { garder: false, raison: "vidéo YouTube introuvable" };
          if (f.blocage) return { garder: false, raison: f.blocage };
          if (f.info.duree > DUREE_MAX_RESUME) return { garder: false, raison: `trop longue (${Math.round(f.info.duree / 60)} min)` };
          return { garder: true, raison: `${f.info.duree ?? "?"} s`, info: f.info };
        }
      }
      const html = await pageYoutube(v.id, lireUrl);
      if (refusRobot(html) && connue?.sure) {
        return { garder: true, raison: `${connue.duree ?? "?"} s, page non lue`, info: { titre: String(oe.title || ""), chaine: oe.author_name || connue.chaine, vues: connue.vues, publiee: connue.publiee, duree: connue.duree } };
      }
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

export const MAX_CANDIDATES = 5; // proposées par Claude
export const MAX_TROUVEES = 8; // trouvées par la recherche YouTube, par actu

/** Recherches YouTube à lancer pour une actu (fonction pure) */
export function requetes(actu) {
  const noms = nomsRecherches(actu).map((n) => n[0]);
  if (actu.category !== "sport") return noms.length >= 2 ? [noms.slice(0, 3).join(" ")] : [];
  if (noms.length < 2) {
    const sujet = actu.title.replace(/^[^:]{0,40}:\s*/, "").replace(/\([^)]*\)/g, "");
    return [`${sujet} résumé`, `${sujet} highlights`];
  }
  const affiche = `${noms[0]} ${noms[1]}`;
  return [affiche, `${affiche} highlights`, `${affiche} résumé`, ...noms.slice(2, 4).map((joueur) => `${joueur} ${affiche}`)];
}

/** Le titre cite-t-il les deux équipes ? (sinon : actions d'un seul joueur, par exemple) */
const citeAffiche = (titre, noms) => noms.length < 2 || noms.slice(0, 2).every((n) => cite(normaliser(titre), n));

/** Ordre de préférence : français ou anglais, résumé avant action, les deux équipes dans le titre (pas les actions d'un seul joueur), chaîne sûre, vidéo courte, puis la plus vue */
function comparer(noms) {
  const cle = (i) => [AUTRE_LANGUE.test(`${i.titre} ${i.chaine ?? ""}`) ? 1 : 0, rangVideo(i.titre, i.chaine), citeAffiche(i.titre, noms) ? 0 : 1, chaineSure(i.chaine, noms, i.verifiee) ? 0 : 1, typeof i.duree === "number" && i.duree <= DUREE_MAX ? 0 : 1, -(i.vues ?? 0)];
  return (a, b) => {
    const [x, y] = [cle(a), cle(b)];
    const n = x.findIndex((v, i) => v !== y[i]);
    return n < 0 ? 0 : x[n] - y[n];
  };
}

/** Titre affiché sous la vidéo. Pour un résumé trouvé par nous : « Résumé : Everton - Manchester City » */
function titreAffiche(choix, actu) {
  const claude = typeof choix.c.title === "string" ? choix.c.title.trim() : "";
  const noms = nomsRecherches(actu);
  let auto = choix.info.titre;
  if (actu.category === "sport" && noms.length >= 2 && rangVideo(auto) === 0) {
    const affiche = `${noms[0][0]} - ${noms[1][0]}`;
    auto = citeAffiche(auto, noms) ? `Résumé : ${affiche}` : `Temps forts : ${affiche} (chaîne ${choix.info.chaine})`;
  }
  return ((claude.length >= 2 ? claude : auto) || "Vidéo").slice(0, 140);
}

/**
 * Secours, sport seulement : aucune vidéo lisible dans l'app, mais une vidéo officielle que son propriétaire réserve à YouTube.
 * Elle est publiée avec "externe": true, et l'app affiche un bouton qui ouvre YouTube.
 */
async function choisirExterne(testees, actu, { maintenant, lireUrl }) {
  if (actu.category !== "sport") return null;
  const ordre = comparer(nomsRecherches(actu));
  const possibles = testees
    .filter((t) => t.raison === INTERDITE_AILLEURS && t.c.connue?.sure && refusPertinence(t.c.connue, actu, maintenant) === null)
    .sort((a, b) => ordre(a.c.connue, b.c.connue));
  for (const { c } of possibles) {
    const pays = (await pageYoutube(identifier(c.url).id, lireUrl)).match(/"availableCountries":\[([^\]]*)\]/)?.[1];
    if (pays !== undefined && !pays.includes('"FR"')) continue; // bloquée en France : le bouton ne servirait à rien
    return {
      id: actu.id,
      garder: true,
      video: { url: c.url, title: titreAffiche({ c, info: c.connue }, actu), externe: true },
      raison: `bouton vers YouTube : « ${c.connue.titre.slice(0, 60)} » — ${c.connue.chaine}, ${c.connue.vues} vues`,
    };
  }
  return null;
}

async function choisirVideo(actu, { maintenant, lireUrl, cle }) {
  const noms = nomsRecherches(actu);
  const proposees = [actu.video, ...(Array.isArray(actu.videos) ? actu.videos : [])].filter((v) => v && typeof v.url === "string").slice(0, MAX_CANDIDATES);

  // Recherche directe sur YouTube, puis premier tri sur les informations déjà connues
  const questions = requetes(actu);
  let resultats = (await Promise.all(questions.map((q) => chercherYoutube(q, { lireUrl, maintenant })))).flat();
  if (resultats.length === 0 && questions.length > 0 && cle) {
    resultats = await chercherApi(questions[0], { cle, lireUrl, maintenant }).catch((e) => (console.warn(`⚠️  ${e.message}`), []));
  }
  const trouvees = resultats
    .filter((t) => refusPertinence(t, actu, maintenant) === null)
    // Hors sport, seulement les médias reconnus : on ne met pas une chaîne inconnue sur un sujet d'actualité
    .filter((t) => actu.category === "sport" || chaineOfficielle(t.chaine, noms, t.verifiee))
    .sort(comparer(noms));

  const vues = new Set();
  const identite = (url) => identifier(url)?.id ?? url;
  const uniques = (liste) => liste.filter((c) => !vues.has(identite(c.url)) && vues.add(identite(c.url)));
  const connue = (t) => (t ? { ...t, sure: chaineSure(t.chaine, noms, t.verifiee) } : null);
  const candidates = [
    ...uniques(proposees).map((c) => ({ ...c, connue: connue(resultats.find((t) => identite(t.url) === identite(c.url))) })),
    ...uniques(trouvees).slice(0, MAX_TROUVEES).map((t) => ({ url: t.url, connue: connue(t) })),
  ];
  if (candidates.length === 0) return resultats.length || questions.length ? { id: actu.id, garder: false, raison: `rien de pertinent parmi ${resultats.length} résultats YouTube` } : null;

  const testees = await Promise.all(
    candidates.map(async (c) => {
      const t = await verifierVideo(c.url, { lireUrl, connue: c.connue, cle });
      if (!t.garder) return { ...t, c };
      if (c.connue) t.info.verifiee = c.connue.verifiee;
      const refus = refusPertinence(t.info, actu, maintenant);
      return refus ? { garder: false, raison: refus, c } : { ...t, c };
    })
  );
  const ordre = comparer(noms);
  const bonnes = testees.filter((t) => t.garder).sort((a, b) => ordre(a.info, b.info));
  if (bonnes.length === 0) {
    const externe = await choisirExterne(testees, actu, { maintenant, lireUrl });
    return externe ?? { id: actu.id, garder: false, raison: testees.map((t) => t.raison).join(" ; ") };
  }
  const choix = bonnes[0];
  return {
    id: actu.id,
    garder: true,
    video: { url: choix.c.url, title: titreAffiche(choix, actu) },
    raison: `« ${choix.info.titre.slice(0, 60)} » — ${choix.info.chaine}, ${choix.info.vues ?? "?"} vues, ${choix.raison} (${bonnes.length}/${candidates.length} candidates valables)`,
  };
}

/**
 * Pour chaque actu : réunit les vidéos proposées par Claude et celles trouvées sur YouTube, garde celles qui sont
 * lisibles ET pertinentes, et choisit la meilleure (voir comparer). Aucune ne convient → pas de vidéo.
 * Les indications "videos" et "recherche_video" ne sont jamais publiées.
 */
export async function verifierVideos(edition, { maintenant = new Date(), lireUrl = lire, cle = process.env.YOUTUBE_API_KEY } = {}) {
  const actus = [...edition.items, ...(edition.reserve ?? [])];
  const bilan = await Promise.all(
    actus.map(async (actu) => {
      const choix = await choisirVideo(actu, { maintenant, lireUrl, cle });
      delete actu.video;
      delete actu.videos;
      delete actu.recherche_video;
      if (choix?.video) actu.video = choix.video;
      return choix;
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
