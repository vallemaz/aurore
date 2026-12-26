// Range une édition validée dans site/editions/ et met à jour l'index des archives.
// Utilisation : node scripts/publish.mjs chemin/vers/edition.json [dossier-du-site]
// Refuse de publier une édition invalide : l'édition précédente reste alors en place.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateEdition } from "./validate.mjs";

export const JOURS_ARCHIVES = 14;

// Écriture "atomique" : on écrit à côté puis on renomme, pour ne jamais laisser un fichier à moitié écrit.
function ecrireJson(chemin, donnees) {
  const tmp = `${chemin}.tmp`;
  writeFileSync(tmp, JSON.stringify(donnees, null, 2) + "\n");
  renameSync(tmp, chemin);
}

export function publier(edition, dossierSite) {
  const erreurs = validateEdition(edition);
  if (erreurs.length > 0) {
    throw new Error(`Édition invalide, publication annulée :\n  - ${erreurs.join("\n  - ")}`);
  }

  const dossier = join(dossierSite, "editions");
  mkdirSync(dossier, { recursive: true });

  // Une relance manuelle le même jour remplace l'édition du jour
  ecrireJson(join(dossier, `${edition.date}.json`), edition);

  // Liste des éditions présentes, la plus récente d'abord, limitée à 14 jours
  const dates = readdirSync(dossier)
    .map((f) => f.match(/^(\d{4}-\d{2}-\d{2})\.json$/)?.[1])
    .filter(Boolean)
    .sort()
    .reverse();
  const gardees = dates.slice(0, JOURS_ARCHIVES);
  for (const ancienne of dates.slice(JOURS_ARCHIVES)) unlinkSync(join(dossier, `${ancienne}.json`));

  const index = {
    updatedAt: edition.generatedAt,
    editions: gardees.map((date) => {
      const e = date === edition.date ? edition : JSON.parse(readFileSync(join(dossier, `${date}.json`), "utf8"));
      return { date, generatedAt: e.generatedAt, count: e.items.length };
    }),
  };
  ecrireJson(join(dossier, "index.json"), index);
  return index;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [chemin, dossierSite = "site"] = process.argv.slice(2);
  if (!chemin || !existsSync(chemin)) {
    console.error("Utilisation : node scripts/publish.mjs chemin/vers/edition.json [dossier-du-site]");
    process.exit(1);
  }
  try {
    const index = publier(JSON.parse(readFileSync(chemin, "utf8")), dossierSite);
    console.log(`✅ Édition du ${index.editions[0].date} publiée (${index.editions.length} jour(s) en archive)`);
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
}
