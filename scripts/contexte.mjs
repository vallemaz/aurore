// Deuxième passe : base de contexte (cachée) pour l'IA du chat.
//   node scripts/contexte.mjs consignes sortie/edition.json sortie/contexte.json > consignes-contexte.txt
//   node scripts/contexte.mjs fusion    sortie/edition.json sortie/contexte.json
// La fusion n'échoue jamais : un contexte absent ou invalide est simplement ignoré (l'édition reste publiable).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MIN = 200;
const MAX = 6000;

const actusDe = (edition) => [...edition.items, ...(edition.reserve ?? [])];

/** Consignes de la 2e passe : la liste des actus est présentée comme des données */
export function consignesContexte(edition, sortie, modele, maintenant = new Date()) {
  const actus = actusDe(edition)
    .map((a) =>
      [
        `<actu id="${a.id}">`,
        `Titre : ${a.title}`,
        `Résumé : ${a.summary}`,
        `Développement : ${a.details}`,
        `Sources : ${a.sources.map((s) => s.url).join(" ; ")}`,
        "</actu>",
      ].join("\n")
    )
    .join("\n\n");
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(maintenant);
  return modele.replaceAll("{{JOUR}}", jour).replaceAll("{{SORTIE}}", sortie).replaceAll("{{ACTUS}}", actus);
}

/** Ajoute à chaque actu son contexte s'il est valide. Renvoie le nombre d'actus enrichies. */
export function fusionner(edition, contextes) {
  if (!contextes || typeof contextes !== "object" || Array.isArray(contextes)) return 0;
  let n = 0;
  for (const actu of actusDe(edition)) {
    delete actu.context;
    const texte = contextes[actu.id];
    if (typeof texte !== "string") continue;
    const propre = texte.replace(/\r/g, "").trim();
    if (propre.length < MIN) continue;
    actu.context = propre.length > MAX ? `${propre.slice(0, MAX - 1).trimEnd()}…` : propre;
    n++;
  }
  return n;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, cheminEdition, cheminContexte] = process.argv.slice(2);
  const edition = JSON.parse(readFileSync(cheminEdition, "utf8"));
  if (mode === "consignes") {
    const modele = readFileSync(new URL("../prompts/contexte.md", import.meta.url), "utf8");
    process.stdout.write(consignesContexte(edition, cheminContexte, modele));
  } else if (mode === "fusion") {
    let contextes = null;
    try {
      contextes = existsSync(cheminContexte) ? JSON.parse(readFileSync(cheminContexte, "utf8")) : null;
    } catch {
      console.log("⚠️  contexte.json illisible : édition publiée sans contexte");
    }
    const n = fusionner(edition, contextes);
    writeFileSync(cheminEdition, JSON.stringify(edition, null, 2) + "\n");
    console.log(`📚 Contexte ajouté à ${n} actu(s) sur ${actusDe(edition).length}`);
  } else {
    console.error("Utilisation : node scripts/contexte.mjs consignes|fusion edition.json contexte.json");
    process.exit(1);
  }
}
