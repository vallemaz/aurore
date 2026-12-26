// Met à jour site/preferences.json à partir d'un ticket GitHub "Préférences Aurore".
// Utilisé par le robot (.github/workflows/preferences.yml) :
//   TICKET="<texte du ticket>" node scripts/preferences.mjs [chemin/preferences.json]
// Le texte du ticket arrive par une variable d'environnement, jamais collé dans une commande,
// pour qu'aucun contenu du ticket ne puisse être exécuté.

import { writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lireTicket } from "../site/ticket.js";
import { erreursPreferences, CATALOGUE } from "../site/themes.js";

export function preferencesDepuisTicket(corps, maintenant = new Date()) {
  const p = lireTicket(corps);
  const erreurs = erreursPreferences(p);
  if (erreurs.length > 0) throw new Error(erreurs.join(" ; "));
  // On reconstruit l'objet nous-mêmes : seuls les champs attendus sont gardés, thèmes dans l'ordre du catalogue
  const ordre = CATALOGUE.map((t) => t.id);
  return {
    version: 1,
    updatedAt: maintenant.toISOString(),
    themes: [...p.themes].sort((a, b) => ordre.indexOf(a) - ordre.indexOf(b)),
    custom: p.custom,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chemin = process.argv[2] || "site/preferences.json";
  try {
    const p = preferencesDepuisTicket(process.env.TICKET);
    writeFileSync(`${chemin}.tmp`, JSON.stringify(p, null, 2) + "\n");
    renameSync(`${chemin}.tmp`, chemin);
    console.log(`✅ Préférences mises à jour : ${p.themes.length} thème(s) coché(s), ${p.custom.length} thème(s) libre(s)`);
  } catch (e) {
    console.log(`❌ Préférences refusées : ${e.message}`);
    process.exit(1);
  }
}
