// Vérifie qu'une édition (fichier JSON écrit par Claude) respecte le format attendu.
// Utilisation : node scripts/validate.mjs chemin/vers/edition.json
// Code de sortie 0 si tout va bien, 1 sinon (avec la liste des erreurs).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Au plus 10 actus : les jours calmes, Claude s'arrête dès qu'il n'y a plus rien de pertinent.
export const NB_MAX_ACTUS = 10;
// Actus gardées en réserve : affichées instantanément à la première réactualisation
export const NB_MAX_RESERVE = 3;
const HEURE = 60 * 60 * 1000;
const AGE_MAX_SOURCE = 48 * HEURE; // une actu doit dater de moins de 48 h
const AVANCE_TOLEREE = 1 * HEURE; // petite marge pour les horloges décalées

const LIMITES = {
  title: [10, 140],
  summary: [60, 500],
  details: [200, 5000],
  sourceName: [2, 80],
  videoTitle: [2, 140],
  context: [200, 6000],
};

const CLES_EDITION = ["version", "date", "generatedAt", "items", "reserve"];
// Thème affiché en petite étiquette (ce n'est pas une rubrique : le fil reste unique et trié par importance)
export const CATEGORIES = ["sport", "politique", "economie", "international", "societe", "sciences", "tech", "culture", "autre"];

// "context" : base de contexte pour l'IA du chat (jamais affichée dans l'app)
const CLES_ACTU = ["id", "rank", "category", "title", "summary", "details", "context", "publishedAt", "sensitive", "sources", "video", "image"];
const CLES_IMAGE = ["url", "credit"];
const CLES_SOURCE = ["name", "url"];
const CLES_VIDEO = ["url", "title", "externe"]; // externe : à ouvrir sur YouTube (lecture interdite dans l'app)

const estObjet = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Renvoie la date "AAAA-MM-JJ" à Paris pour un instant donné.
export function dateAParis(date) {
  return new Intl.DateTimeFormat("fr-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

// Une date ISO complète avec fuseau, ex. 2026-12-25T08:05:00+01:00 ou ...Z
const ISO_AVEC_FUSEAU = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function lireDate(valeur) {
  if (typeof valeur !== "string" || !ISO_AVEC_FUSEAU.test(valeur)) return null;
  const d = new Date(valeur);
  return Number.isNaN(d.getTime()) ? null : d;
}

function lireUrlHttps(valeur) {
  if (typeof valeur !== "string") return null;
  try {
    const u = new URL(valeur);
    return u.protocol === "https:" && u.hostname.includes(".") ? u : null;
  } catch {
    return null;
  }
}

// "www.lemonde.fr" et "lemonde.fr" comptent comme le même site.
const site = (u) => u.hostname.replace(/^www\./, "").toLowerCase();

function verifierCles(obj, autorisees, ou, erreurs) {
  for (const cle of Object.keys(obj)) {
    if (!autorisees.includes(cle)) erreurs.push(`${ou} : champ inconnu "${cle}"`);
  }
}

function verifierTexte(valeur, [min, max], ou, erreurs) {
  if (typeof valeur !== "string" || valeur.trim() === "") {
    erreurs.push(`${ou} : texte manquant`);
    return;
  }
  const n = valeur.trim().length;
  if (n < min || n > max) erreurs.push(`${ou} : ${n} caractères (attendu entre ${min} et ${max})`);
}

export function validateEdition(edition) {
  const erreurs = [];

  if (!estObjet(edition)) return ["Le fichier doit contenir un objet JSON"];
  verifierCles(edition, CLES_EDITION, "édition", erreurs);

  if (edition.version !== 1) erreurs.push('édition : "version" doit valoir 1');

  const genere = lireDate(edition.generatedAt);
  if (!genere) erreurs.push('édition : "generatedAt" doit être une date ISO avec fuseau');

  if (typeof edition.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(edition.date)) {
    erreurs.push('édition : "date" doit être au format AAAA-MM-JJ');
  } else if (genere && dateAParis(genere) !== edition.date) {
    erreurs.push(`édition : "date" (${edition.date}) ne correspond pas au jour de génération à Paris (${dateAParis(genere)})`);
  }

  if (!Array.isArray(edition.items)) {
    erreurs.push('édition : "items" doit être une liste');
    return erreurs;
  }
  if (edition.items.length === 0) {
    erreurs.push("édition : aucune actu");
  } else if (edition.items.length > NB_MAX_ACTUS) {
    erreurs.push(`édition : ${edition.items.length} actus (maximum ${NB_MAX_ACTUS})`);
  }

  if (edition.reserve !== undefined) {
    if (!Array.isArray(edition.reserve)) erreurs.push('édition : "reserve" doit être une liste');
    else if (edition.reserve.length > NB_MAX_RESERVE) erreurs.push(`édition : ${edition.reserve.length} actus en réserve (maximum ${NB_MAX_RESERVE})`);
  }
  const reserve = Array.isArray(edition.reserve) ? edition.reserve : [];

  const ids = new Set();
  const toutes = [...edition.items.map((a, i) => [a, i, `actu n°${i + 1}`]), ...reserve.map((a, j) => [a, edition.items.length + j, `actu en réserve n°${j + 1}`])];
  toutes.forEach(([actu, i, ou]) => {
    if (!estObjet(actu)) {
      erreurs.push(`${ou} : doit être un objet`);
      return;
    }
    verifierCles(actu, CLES_ACTU, ou, erreurs);

    if (typeof actu.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(actu.id) || actu.id.length > 80) {
      erreurs.push(`${ou} : "id" doit être en minuscules, chiffres et tirets (ex. "psg-victoire-ligue-des-champions")`);
    } else if (ids.has(actu.id)) {
      erreurs.push(`${ou} : "id" en double (${actu.id})`);
    } else {
      ids.add(actu.id);
    }

    if (actu.rank !== i + 1) erreurs.push(`${ou} : "rank" doit valoir ${i + 1} (actus triées par importance, la réserve à la suite)`);

    if (!CATEGORIES.includes(actu.category)) {
      erreurs.push(`${ou} : "category" doit être l'une de : ${CATEGORIES.join(", ")}`);
    }

    verifierTexte(actu.title, LIMITES.title, `${ou}, titre`, erreurs);
    verifierTexte(actu.summary, LIMITES.summary, `${ou}, résumé`, erreurs);
    verifierTexte(actu.details, LIMITES.details, `${ou}, développement`, erreurs);
    if (actu.context !== undefined) verifierTexte(actu.context, LIMITES.context, `${ou}, contexte`, erreurs);

    const publie = lireDate(actu.publishedAt);
    if (!publie) {
      erreurs.push(`${ou} : "publishedAt" doit être une date ISO avec fuseau`);
    } else if (genere) {
      if (publie - genere > AVANCE_TOLEREE) erreurs.push(`${ou} : date de publication dans le futur`);
      if (genere - publie > AGE_MAX_SOURCE) erreurs.push(`${ou} : actu publiée il y a plus de 48 h`);
    }

    if (typeof actu.sensitive !== "boolean") erreurs.push(`${ou} : "sensitive" doit valoir true ou false`);

    if (!Array.isArray(actu.sources) || actu.sources.length === 0) {
      erreurs.push(`${ou} : au moins une source est obligatoire`);
    } else {
      const sites = new Set();
      actu.sources.forEach((src, j) => {
        const ouSrc = `${ou}, source n°${j + 1}`;
        if (!estObjet(src)) {
          erreurs.push(`${ouSrc} : doit être un objet`);
          return;
        }
        verifierCles(src, CLES_SOURCE, ouSrc, erreurs);
        verifierTexte(src.name, LIMITES.sourceName, `${ouSrc}, nom`, erreurs);
        const u = lireUrlHttps(src.url);
        if (!u) erreurs.push(`${ouSrc} : "url" doit être une adresse https valide`);
        else sites.add(site(u));
      });
      if (actu.sensitive === true && sites.size < 2) {
        erreurs.push(`${ou} : sujet sensible, il faut au moins deux sources de sites différents`);
      }
    }

    if (actu.video !== undefined) {
      const ouVid = `${ou}, vidéo`;
      if (!estObjet(actu.video)) {
        erreurs.push(`${ouVid} : doit être un objet`);
      } else {
        verifierCles(actu.video, CLES_VIDEO, ouVid, erreurs);
        if (!lireUrlHttps(actu.video.url)) erreurs.push(`${ouVid} : "url" doit être une adresse https valide`);
        if (actu.video.externe !== undefined && actu.video.externe !== true) erreurs.push(`${ouVid} : "externe" ne peut valoir que true`);
        verifierTexte(actu.video.title, LIMITES.videoTitle, `${ouVid}, titre`, erreurs);
      }
    }

    // L'image est ajoutée par scripts/images.mjs (jamais par Claude) : image de partage d'une source
    if (actu.image !== undefined) {
      const ouImg = `${ou}, image`;
      if (!estObjet(actu.image)) {
        erreurs.push(`${ouImg} : doit être un objet`);
      } else {
        verifierCles(actu.image, CLES_IMAGE, ouImg, erreurs);
        if (!lireUrlHttps(actu.image.url)) erreurs.push(`${ouImg} : "url" doit être une adresse https valide`);
        verifierTexte(actu.image.credit, LIMITES.sourceName, `${ouImg}, crédit`, erreurs);
      }
    }
  });

  return erreurs;
}

// Exécution en ligne de commande
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chemin = process.argv[2];
  if (!chemin) {
    console.error("Utilisation : node scripts/validate.mjs chemin/vers/edition.json");
    process.exit(1);
  }
  let edition;
  try {
    edition = JSON.parse(readFileSync(chemin, "utf8"));
  } catch (e) {
    console.error(`❌ Impossible de lire ${chemin} : ${e.message}`);
    process.exit(1);
  }
  const erreurs = validateEdition(edition);
  if (erreurs.length > 0) {
    console.error(`❌ ${erreurs.length} erreur(s) dans ${chemin} :`);
    for (const e of erreurs) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`✅ ${chemin} est valide (${edition.items.length} actus, édition du ${edition.date})`);
}
