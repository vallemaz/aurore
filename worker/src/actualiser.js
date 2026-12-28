// Réactualisation demandée depuis l'app : le mini-serveur lance le robot GitHub « Génération ».
// La clé GitHub (secret GITHUB_TOKEN, droits « Actions » sur le seul dépôt d'Aurore) reste ici,
// jamais dans l'app. Garde-fous : une seule recherche à la fois, et un maximum par jour.

export const MAX_PAR_JOUR = 7; // 6 réactualisations + le lancement du matin (aussi compté par GitHub comme manuel)
const FLUX = "generation.yml";

const jourParis = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(date);

function appelGithub(env, chemin, options = {}) {
  return fetch(`https://api.github.com/repos/${env.DEPOT}/actions/workflows/${FLUX}${chemin}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "aurore-chat",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
}

async function derniersPassages(env) {
  const r = await appelGithub(env, "/runs?per_page=20");
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  return (await r.json()).workflow_runs ?? [];
}

/** Résumé du dernier passage du robot, pour l'app */
export function resumePassage(p) {
  if (!p) return { etat: "aucun" };
  const etat = p.status === "completed" ? "termine" : p.status === "in_progress" ? "en_cours" : "en_attente";
  return { etat, reussi: p.status === "completed" ? p.conclusion === "success" : null, depuis: p.created_at };
}

/** Décide s'il faut lancer une recherche (fonction pure, testée) */
export function decision(passages, maintenant = new Date()) {
  const enCours = passages.find((p) => p.status !== "completed");
  if (enCours) return { lancer: false, raison: "en_cours", passage: enCours };
  const aujourdhui = jourParis(maintenant);
  const manuelsDuJour = passages.filter((p) => p.event === "workflow_dispatch" && jourParis(new Date(p.created_at)) === aujourdhui);
  if (manuelsDuJour.length >= MAX_PAR_JOUR) return { lancer: false, raison: "limite" };
  return { lancer: true };
}

/** POST /actualiser : lance une recherche (ou rejoint celle en cours). GET /actualiser : état du dernier passage. */
export async function actualiser(requete, env, json) {
  if (!env.GITHUB_TOKEN || !env.DEPOT) return json({ erreur: "La réactualisation n'est pas encore configurée." }, 503);

  let passages;
  try {
    passages = await derniersPassages(env);
  } catch {
    return json({ erreur: "GitHub ne répond pas pour le moment, réessaie dans un instant." }, 502);
  }

  if (requete.method === "GET") return json(resumePassage(passages[0]), 200);

  const d = decision(passages);
  if (d.raison === "en_cours") return json({ lance: false, ...resumePassage(d.passage) }, 200);
  if (d.raison === "limite") {
    return json({ erreur: `Limite de ${MAX_PAR_JOUR} actualisations par jour atteinte, pour préserver ton quota Claude.` }, 429);
  }

  const r = await appelGithub(env, "/dispatches", {
    method: "POST",
    body: JSON.stringify({ ref: "main", inputs: { actualisation: "true" } }),
  });
  if (r.status !== 204) return json({ erreur: "Impossible de lancer la recherche (GitHub a refusé)." }, 502);
  return json({ lance: true, etat: "en_attente", depuis: new Date().toISOString() }, 202);
}
