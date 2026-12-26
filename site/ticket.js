// Fabrique et relit le texte du ticket GitHub qui transporte tes préférences.
// Le ticket contient une phrase lisible + un bloc ```json que le robot relit.

import { CATALOGUE } from "./themes.js";

const libelle = (id) => CATALOGUE.find((t) => t.id === id)?.libelle ?? id;

/** Texte du ticket à partir des choix faits dans ⚙️ Paramètres */
export function corpsTicket({ themes, custom }) {
  const lisible = [...themes.map(libelle), ...custom].map((t) => `- ${t}`).join("\n");
  const donnees = JSON.stringify({ version: 1, themes, custom }, null, 2);
  return [
    "Nouveaux centres d'intérêt envoyés depuis l'app Aurore :",
    "",
    lisible,
    "",
    "Ne modifie pas le bloc ci-dessous : le robot le lit pour mettre à jour tes préférences.",
    "",
    "```json",
    donnees,
    "```",
  ].join("\n");
}

/** Relit le bloc JSON d'un ticket. Renvoie l'objet, ou lève une erreur lisible. */
export function lireTicket(corps) {
  if (typeof corps !== "string") throw new Error("ticket vide");
  const m = corps.match(/```json\s*\n([\s\S]*?)\n\s*```/);
  if (!m) throw new Error("bloc ```json introuvable dans le ticket");
  let p;
  try {
    p = JSON.parse(m[1]);
  } catch {
    throw new Error("le bloc json du ticket est illisible");
  }
  // Nettoyage : espaces superflus et doublons des thèmes libres
  if (Array.isArray(p.custom)) {
    const vus = new Set();
    p.custom = p.custom
      .map((c) => (typeof c === "string" ? c.trim().replace(/\s+/g, " ") : c))
      .filter((c) => {
        const cle = typeof c === "string" ? c.toLowerCase() : c;
        if (vus.has(cle)) return false;
        vus.add(cle);
        return true;
      });
  }
  return p;
}
