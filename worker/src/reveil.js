// Réveil du matin : Cloudflare lance le robot GitHub « Génération » à l'heure pile.
// (Le planificateur de GitHub n'est pas fiable : il retarde ou saute parfois des lancements.)
// Cloudflare ne connaît que l'heure UTC : la tâche passe à 5 h 50, 6 h 50 et 7 h 50 UTC,
// et ce module ne garde que celle qui tombe à 7 h 50 (semaine) ou 8 h 50 (week-end) à Paris,
// heure d'été comme d'hiver.

export const CRON = "50 5-7 * * *";

/** Faut-il lancer la génération à cet instant ? (fonction pure, testée) */
export function doitLancer(date = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  const weekend = p.weekday === "Sat" || p.weekday === "Sun";
  return Number(p.hour) === (weekend ? 8 : 7);
}

/** Lance la génération du matin (avec attente de 9 h / 10 h pour la notification). Réessaie jusqu'à 3 fois. */
export async function reveil(env, maintenant = new Date(), lire = fetch, pause = (ms) => new Promise((r) => setTimeout(r, ms))) {
  if (!doitLancer(maintenant)) return "pas l'heure";
  if (!env.GITHUB_TOKEN || !env.DEPOT) throw new Error("Réveil non configuré (GITHUB_TOKEN ou DEPOT manquant)");
  for (let essai = 1; essai <= 3; essai++) {
    const r = await lire(`https://api.github.com/repos/${env.DEPOT}/actions/workflows/generation.yml/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "aurore-chat",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "main", inputs: { attendre: "true" } }),
    });
    if (r.status === 204) return "lancé";
    if (essai < 3) await pause(20_000);
  }
  throw new Error("GitHub a refusé le lancement du matin");
}
