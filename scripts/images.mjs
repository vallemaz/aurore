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

/** Ajoute item.image quand une source en fournit une. `lire` et `verifier` sont remplaçables pour les tests. */
export async function ajouterImages(edition, { lire = lirePage, verifier = estUneImage } = {}) {
  await Promise.all(
    edition.items.map(async (actu) => {
      delete actu.image; // l'image ne vient jamais de Claude
      for (const source of actu.sources) {
        const page = await lire(source.url);
        if (!page) continue;
        const image = extraireImage(page.html, page.adresseFinale);
        if (image && (await verifier(image))) {
          actu.image = { url: image, credit: source.name };
          return;
        }
      }
    })
  );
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
  const n = edition.items.filter((a) => a.image).length;
  console.log(`🖼️  ${n} image(s) trouvée(s) sur ${edition.items.length} actu(s)`);
}
