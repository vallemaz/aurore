// Mise en forme des dates en français, à l'heure de Paris.

const FUSEAU = "Europe/Paris";

const jourLong = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, weekday: "long", day: "numeric", month: "long" });
const jourCourt = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, weekday: "short", day: "numeric", month: "short" });
const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit" });
const jourIso = new Intl.DateTimeFormat("fr-CA", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit" });

const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// "AAAA-MM-JJ" du jour à Paris
export const aujourdhuiParis = (maintenant = new Date()) => jourIso.format(maintenant);

// Une date "AAAA-MM-JJ" lue à midi pour éviter les décalages de fuseau
const midi = (jour) => new Date(`${jour}T12:00:00Z`);

// "Jeudi 25 décembre"
export const titreJour = (jour) => majuscule(jourLong.format(midi(jour)));

// "jeu. 25 déc."
export const libelleCourt = (jour) => jourCourt.format(midi(jour));

// "jeudi 25 décembre à 08:05"
export function dateHeure(iso) {
  const d = new Date(iso);
  return `${jourLong.format(d)} à ${heure.format(d)}`;
}

const jourMois = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, day: "numeric", month: "short" });

// Format court façon réseau social : "25 min", "2 h", "hier", "23 déc."
export function horodatageCourt(iso, maintenant = new Date()) {
  const d = new Date(iso);
  const minutes = Math.round((maintenant - d) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `${minutes} min`;
  if (jourIso.format(d) === jourIso.format(maintenant)) return `${Math.floor(minutes / 60)} h`;
  const hier = new Date(maintenant.getTime() - 24 * 3600 * 1000);
  if (jourIso.format(d) === jourIso.format(hier)) return "hier";
  return jourMois.format(d);
}

// "08:05"
export const heureSeule = (iso) => heure.format(new Date(iso));

// "il y a 2 h", "il y a 25 min", sinon "hier à 18:30" / date complète
export function ilYa(iso, maintenant = new Date()) {
  const d = new Date(iso);
  const minutes = Math.round((maintenant - d) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 24 * 60 && jourIso.format(d) === jourIso.format(maintenant)) return `il y a ${Math.floor(minutes / 60)} h`;
  const hier = new Date(maintenant.getTime() - 24 * 3600 * 1000);
  if (jourIso.format(d) === jourIso.format(hier)) return `hier à ${heure.format(d)}`;
  return dateHeure(iso);
}
