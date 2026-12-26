// Liste des centres d'intérêt proposés dans ⚙️ Paramètres.
// Partagée par l'app (cases à cocher), le contrôleur de préférences et les consignes données à Claude.
// Pour proposer un nouveau thème à cocher, ajoute simplement une ligne ici.

export const CATALOGUE = [
  { id: "psg", libelle: "PSG", consigne: "Paris Saint-Germain (priorité absolue en sport)" },
  { id: "foot-europeen", libelle: "Football européen", consigne: "football européen : grands championnats et coupes d'Europe" },
  { id: "politique-fr", libelle: "Politique française", consigne: "politique française" },
  { id: "economie", libelle: "Économie (sujets majeurs)", consigne: "économie, uniquement les sujets importants" },
  { id: "international", libelle: "International", consigne: "grands sujets internationaux" },
  { id: "faits-divers-monde", libelle: "Faits divers mondiaux", consigne: "faits divers marquants dans le monde" },
  { id: "tennis", libelle: "Tennis", consigne: "tennis" },
  { id: "rugby", libelle: "Rugby", consigne: "rugby" },
  { id: "f1", libelle: "Formule 1", consigne: "Formule 1" },
  { id: "basket", libelle: "Basket / NBA", consigne: "basket et NBA" },
  { id: "tech", libelle: "Tech et numérique", consigne: "technologie et numérique" },
  { id: "sciences", libelle: "Sciences et espace", consigne: "sciences et espace" },
  { id: "sante", libelle: "Santé", consigne: "santé" },
  { id: "environnement", libelle: "Environnement et climat", consigne: "environnement et climat" },
  { id: "culture", libelle: "Culture", consigne: "culture : cinéma, musique, séries" },
  { id: "societe", libelle: "Société", consigne: "société" },
];

export const IDS_CATALOGUE = CATALOGUE.map((t) => t.id);

// Limites des thèmes écrits librement
export const MAX_PERSO = 10;
export const LONGUEUR_PERSO = [2, 60];
// Lettres (accents compris), chiffres, espaces et ponctuation simple : pas de quoi glisser des instructions
export const MOTIF_PERSO = /^[\p{L}\p{N} '’\-&,.()/+!?]+$/u;

/** Vérifie un objet de préférences. Renvoie la liste des erreurs (vide si tout va bien). */
export function erreursPreferences(p) {
  const erreurs = [];
  if (p === null || typeof p !== "object" || Array.isArray(p)) return ["Les préférences doivent être un objet"];
  for (const cle of Object.keys(p)) {
    if (!["version", "updatedAt", "themes", "custom"].includes(cle)) erreurs.push(`champ inconnu "${cle}"`);
  }
  if (p.version !== 1) erreurs.push('"version" doit valoir 1');
  if (p.updatedAt !== undefined && (typeof p.updatedAt !== "string" || Number.isNaN(Date.parse(p.updatedAt)))) {
    erreurs.push('"updatedAt" doit être une date');
  }

  if (!Array.isArray(p.themes)) erreurs.push('"themes" doit être une liste');
  else {
    for (const t of p.themes) if (!IDS_CATALOGUE.includes(t)) erreurs.push(`thème inconnu "${String(t).slice(0, 40)}"`);
    if (new Set(p.themes).size !== p.themes.length) erreurs.push("thème coché en double");
  }

  if (!Array.isArray(p.custom)) erreurs.push('"custom" doit être une liste');
  else {
    if (p.custom.length > MAX_PERSO) erreurs.push(`${p.custom.length} thèmes libres (maximum ${MAX_PERSO})`);
    for (const c of p.custom) {
      if (typeof c !== "string") {
        erreurs.push("thème libre : doit être un texte");
        continue;
      }
      const n = c.trim().length;
      if (n < LONGUEUR_PERSO[0] || n > LONGUEUR_PERSO[1]) erreurs.push(`thème libre "${c.slice(0, 40)}" : ${n} caractères (entre 2 et 60)`);
      else if (!MOTIF_PERSO.test(c.trim())) erreurs.push(`thème libre "${c.slice(0, 40)}" : caractères non autorisés`);
    }
  }

  if (Array.isArray(p.themes) && Array.isArray(p.custom) && p.themes.length + p.custom.length === 0) {
    erreurs.push("choisis au moins un centre d'intérêt");
  }
  return erreurs;
}
