// Passe de secours : si Claude a préparé moins de 3 actus en réserve, une passe dédiée la complète.
//   node scripts/reserve.mjs manque    sortie/edition.json                      → affiche le nombre d'actus manquantes
//   node scripts/reserve.mjs consignes sortie/edition.json sortie/reserve.json  → consignes pour Claude
//   node scripts/reserve.mjs fusion    sortie/edition.json sortie/reserve.json  → ajoute les actus valides
// La fusion n'échoue jamais : une actu invalide ou en double est simplement ignorée.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateEdition, NB_MAX_RESERVE } from "./validate.mjs";
import { isoParis } from "./prompt.mjs";

const actusDe = (edition) => [...edition.items, ...(edition.reserve ?? [])];
const PISTES = ["videos", "recherche_video", "illustration"]; // indications retirées plus tard par images.mjs et videos.mjs

/** Nombre d'actus à ajouter pour avoir une réserve complète */
export const manque = (edition) => Math.max(0, NB_MAX_RESERVE - (edition.reserve?.length ?? 0));

export function consignesReserve(edition, sortie, modele, { maintenant = new Date(), precedente = null } = {}) {
  const sujets = [...actusDe(edition), ...(precedente ? actusDe(precedente) : [])].map((a) => `- ${a.title}`).join("\n");
  const iso = isoParis(maintenant);
  const valeurs = {
    JOUR: new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(maintenant),
    DATE: iso.slice(0, 10),
    HEURE: iso.slice(11, 16).replace(":", " h "),
    MAINTENANT: iso,
    NOMBRE: String(manque(edition)),
    SORTIE: sortie,
    SUJETS: sujets,
  };
  return modele.replace(/\{\{([A-Z]+)\}\}/g, (tout, cle) => valeurs[cle] ?? tout);
}

/** Ajoute à la réserve les actus valides proposées (jusqu'à 3 au total). Renvoie le nombre ajouté. */
export function fusionnerReserve(edition, proposees) {
  if (!Array.isArray(proposees)) return 0;
  edition.reserve = Array.isArray(edition.reserve) ? edition.reserve : [];
  let n = 0;
  for (const p of proposees) {
    if (manque(edition) === 0) break;
    if (!p || typeof p !== "object" || Array.isArray(p)) continue;
    if (actusDe(edition).some((a) => a.id === p.id)) continue;
    const actu = { ...p, rank: edition.items.length + edition.reserve.length + 1 };
    // Vérification avec le contrôleur officiel, sans les champs d'indication
    const essai = structuredClone({ ...edition, reserve: [...edition.reserve, actu] });
    for (const a of actusDe(essai)) for (const c of PISTES) delete a[c];
    if (validateEdition(essai).length > 0) continue;
    edition.reserve.push(actu);
    n++;
  }
  return n;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, cheminEdition, cheminReserve] = process.argv.slice(2);
  const edition = JSON.parse(readFileSync(cheminEdition, "utf8"));
  if (mode === "manque") {
    process.stdout.write(String(manque(edition)));
  } else if (mode === "consignes") {
    const modele = readFileSync(new URL("../prompts/reserve.md", import.meta.url), "utf8");
    // Édition de la veille (sujets à ne pas reprendre)
    let precedente = null;
    try {
      const index = JSON.parse(readFileSync(new URL("../site/editions/index.json", import.meta.url), "utf8"));
      const e = index.editions.find((x) => x.date < edition.date);
      if (e) precedente = JSON.parse(readFileSync(new URL(`../site/editions/${e.date}.json`, import.meta.url), "utf8"));
    } catch {}
    process.stdout.write(consignesReserve(edition, cheminReserve, modele, { precedente }));
  } else if (mode === "fusion") {
    let proposees = null;
    try {
      proposees = existsSync(cheminReserve) ? JSON.parse(readFileSync(cheminReserve, "utf8")) : null;
    } catch {
      console.log("⚠️  reserve.json illisible : réserve laissée telle quelle");
    }
    const n = fusionnerReserve(edition, proposees);
    writeFileSync(cheminEdition, JSON.stringify(edition, null, 2) + "\n");
    console.log(`➕ ${n} actu(s) ajoutée(s) à la réserve (${edition.reserve.length} au total)`);
  } else {
    console.error("Utilisation : node scripts/reserve.mjs manque|consignes|fusion edition.json [reserve.json]");
    process.exit(1);
  }
}
