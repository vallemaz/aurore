// Ajoute à chaque actu l'image de partage officielle (balise og:image) de l'une de ses sources.
// Utilisation : node scripts/images.mjs chemin/vers/edition.json
//
// Pourquoi un programme et pas Claude : l'adresse de l'image est lue mécaniquement dans la page
// de la source, elle ne peut donc pas être inventée. L'image reste hébergée par le journal
// (aucun téléchargement, aucun réhébergement) et elle est créditée.
// Les pages lues sont des données non fiables : on n'y cherche qu'une balise <meta>, rien n'est exécuté.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DELAI_MS = 8000;
const TAILLE_MAX = 1_500_000; // on ne lit que le début de la page (la balise est dans <head>)
const AGENT = "Mozilla/5.0 (compatible; AuroreBot/1.0; aperçu de lien)";

// Décode les quelques entités HTML qu'on trouve dans les attributs
function decoderEntites(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x2F;/gi, "/");
}

// Lit les attributs d'une balise : <meta property="og:image" content="...">
function attributs(balise) {
  const attrs = {};
  for (const m of balise.matchAll(/([a-zA-Z:_-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    attrs[m[1].toLowerCase()] = decoderEntites(m[3] ?? m[4] ?? "");
  }
  return attrs;
}

// Logos et images par défaut des sites : pas une illustration de l'article
const IMAGE_GENERIQUE = /placeholder|default[._-]|\/default\b|logo|favicon|apple-touch-icon/i;

/** Cherche l'image de partage dans le HTML. Renvoie une adresse https absolue ou null. */
export function extraireImage(html, adressePage) {
  const tete = html.slice(0, TAILLE_MAX);
  const candidates = { "og:image:secure_url": null, "og:image": null, "og:image:url": null, "twitter:image": null, "twitter:image:src": null };
  for (const m of tete.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributs(m[0]);
    const nom = (a.property || a.name || "").toLowerCase();
    if (nom in candidates && candidates[nom] === null && a.content) candidates[nom] = a.content.trim();
  }
  for (const valeur of Object.values(candidates)) {
    if (!valeur || IMAGE_GENERIQUE.test(valeur)) continue;
    try {
      const u = new URL(valeur, adressePage);
      if (u.protocol === "https:" && u.hostname.includes(".")) return u.href;
    } catch {
      /* adresse invalide : on essaie la suivante */
    }
  }
  return null;
}

/** Titre de la page (og:title, twitter:title ou <title>) */
export function extraireTitre(html) {
  const tete = html.slice(0, TAILLE_MAX);
  for (const m of tete.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributs(m[0]);
    const nom = (a.property || a.name || "").toLowerCase();
    if ((nom === "og:title" || nom === "twitter:title") && a.content) return a.content.trim();
  }
  const t = tete.match(/<title[^>]*>([^<]{3,300})<\/title>/i);
  return t ? decoderEntites(t[1]).trim() : "";
}

// Mots qui ne disent rien du sujet
const MOTS_VIDES = new Set(
  "les des une est aux par sur qui que son ses ces mes nos vos pas peu ont ete fin mis met dit and for its was are but not you all new big top avec dans pour sans sous vers chez entre apres avant depuis pendant contre plus moins tres tout tous toute toutes cette celui celle ceux elles leur leurs nous vous sont etait sera fait faire etre avoir deux trois selon alors aussi encore comme mais donc quand dont direct video videos photo photos info infos actualite actualites france monde sport sports news live the and with from that this have will after over into".split(" ")
);

/** Mots significatifs d'un texte : minuscules, sans accents, 3 lettres ou plus (pour garder les sigles : BHV, PSG, NBA) */
export function motsCles(texte) {
  return new Set(
    texte
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((m) => m.length >= 3 && !MOTS_VIDES.has(m))
  );
}

/**
 * La page parle-t-elle bien de cette actu ? Compare les mots du titre de l'actu à ceux du titre de la page.
 * Renvoie le nombre de mots communs, ou -1 si la correspondance est insuffisante (image d'un autre sujet).
 */
export function correspondance(titreActu, titrePage) {
  const actu = motsCles(titreActu);
  const page = motsCles(titrePage);
  let communs = 0;
  for (const m of actu) if (page.has(m)) communs++;
  const requis = actu.size <= 3 ? 1 : 2;
  return communs >= requis ? communs : -1;
}

async function lirePage(adresse) {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
  try {
    const r = await fetch(adresse, {
      signal: controle.signal,
      redirect: "follow",
      headers: { "User-Agent": AGENT, Accept: "text/html" },
    });
    if (!r.ok || !(r.headers.get("content-type") || "").includes("html")) return null;
    // Lecture limitée en taille
    const lecteur = r.body.getReader();
    const morceaux = [];
    let total = 0;
    while (total < TAILLE_MAX) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value);
      total += value.length;
    }
    lecteur.cancel().catch(() => {});
    return { html: Buffer.concat(morceaux).toString("utf8"), adresseFinale: r.url || adresse };
  } catch {
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}

// Vérifie que l'adresse renvoie bien une image (et pas une page d'erreur)
async function estUneImage(adresse) {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
  try {
    const r = await fetch(adresse, { method: "GET", signal: controle.signal, headers: { "User-Agent": AGENT } });
    r.body?.cancel().catch(() => {});
    return r.ok && (r.headers.get("content-type") || "").startsWith("image/");
  } catch {
    return false;
  } finally {
    clearTimeout(minuteur);
  }
}

/**
 * Ajoute item.image quand une source en fournit une QUI CORRESPOND au sujet :
 * - toutes les sources sont lues, et on garde celle dont le titre ressemble le plus à celui de l'actu ;
 * - une page qui parle d'autre chose (page multi-sujets, direct, accueil) est écartée ;
 * - une même image ne sert jamais pour deux actus.
 * `lire` et `verifier` sont remplaçables pour les tests.
 */
export async function ajouterImages(edition, { lire = lirePage, verifier = estUneImage } = {}) {
  const actus = [...edition.items, ...(edition.reserve ?? [])];
  // 1) Candidats de chaque actu, en parallèle
  const candidats = await Promise.all(
    actus.map(async (actu) => {
      delete actu.image; // l'image ne vient jamais de Claude
      const trouves = await Promise.all(
        actu.sources.map(async (source, ordre) => {
          const page = await lire(source.url);
          if (!page) return null;
          const image = extraireImage(page.html, page.adresseFinale);
          const score = correspondance(actu.title, extraireTitre(page.html));
          return image && score >= 0 ? { image, score, ordre, credit: source.name } : null;
        })
      );
      // Meilleure correspondance d'abord ; à égalité, l'ordre des sources choisi par Claude
      return trouves.filter(Boolean).sort((a, b) => b.score - a.score || a.ordre - b.ordre);
    })
  );
  // 2) Attribution dans l'ordre d'importance, sans réutiliser une image
  const utilisees = new Set();
  for (const [i, actu] of actus.entries()) {
    for (const c of candidats[i]) {
      if (utilisees.has(c.image) || !(await verifier(c.image))) continue;
      actu.image = { url: c.image, credit: c.credit };
      utilisees.add(c.image);
      break;
    }
  }
  return edition;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chemin = process.argv[2];
  if (!chemin) {
    console.error("Utilisation : node scripts/images.mjs chemin/vers/edition.json");
    process.exit(1);
  }
  const edition = JSON.parse(readFileSync(chemin, "utf8"));
  await ajouterImages(edition);
  writeFileSync(chemin, JSON.stringify(edition, null, 2) + "\n");
  const actus = [...edition.items, ...(edition.reserve ?? [])];
  const n = actus.filter((a) => a.image).length;
  console.log(`🖼️  ${n} image(s) qui correspondent au sujet, sur ${actus.length} actu(s)`);
}
