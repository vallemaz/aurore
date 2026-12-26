// Attend l'heure de la notification : 9 h en semaine, 11 h le week-end (heure de Paris).
// Si l'heure est déjà passée, on n'attend pas. Utilisation : node scripts/attendre.mjs

import { fileURLToPath } from "node:url";

const MAX_ATTENTE_MS = 3 * 3600 * 1000; // garde-fou : jamais plus de 3 heures

// Heure et jour de la semaine à Paris pour un instant donné
function parisMaintenant(date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(date).map((x) => [x.type, x.value])
  );
  return { jour: p.weekday, minutes: Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60 };
}

/** Millisecondes à attendre avant l'heure de notification (0 si elle est passée) */
export function attenteMs(date = new Date()) {
  const { jour, minutes } = parisMaintenant(date);
  const weekend = jour === "Sat" || jour === "Sun";
  const cible = (weekend ? 11 : 9) * 60;
  const restant = Math.max(0, (cible - minutes) * 60 * 1000);
  return Math.min(Math.round(restant), MAX_ATTENTE_MS);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ms = attenteMs();
  if (ms === 0) {
    console.log("⏰ Heure de notification atteinte : envoi immédiat.");
  } else {
    console.log(`⏳ Attente de ${Math.round(ms / 60000)} min avant la notification…`);
    await new Promise((r) => setTimeout(r, ms));
    console.log("⏰ C'est l'heure !");
  }
}
