// Mini-serveur Cloudflare du chat d'Aurore.
// - Vérifie le code d'accès (secret ACCES, jamais dans le code).
// - Relit l'actu depuis le site publié (l'app n'envoie que la date et l'identifiant de l'actu).
// - Lit les articles sources, interroge l'IA gratuite de Cloudflare et renvoie la réponse mot à mot.

import { actualiser } from "./actualiser.js";
import { reveil } from "./reveil.js";
import { relaisYoutube } from "./youtube.js";
import { MODELE, MAX_SOURCES_LUES, validerRequete, texteDepuisHtml, construireMessages, texteEvenement, memeCode } from "./logique.js";

const DELAI_MS = 6000;
const AGENT = "Mozilla/5.0 (compatible; AuroreBot/1.0; lecture d'article)";

function entetesCors(origine, env) {
  const autorisees = (env.ORIGINES || "").split(",").map((o) => o.trim());
  if (!autorisees.includes(origine)) return {};
  return {
    "Access-Control-Allow-Origin": origine,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const json = (donnees, statut, cors) =>
  new Response(JSON.stringify(donnees), { status: statut, headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });

async function lireAvecDelai(url, options = {}) {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
  try {
    return await fetch(url, { ...options, signal: controle.signal });
  } finally {
    clearTimeout(minuteur);
  }
}

async function lireActu(env, date, id) {
  const r = await lireAvecDelai(`${env.SITE}/editions/${date}.json`, { cf: { cacheTtl: 300 } });
  if (!r.ok) return null;
  const edition = await r.json();
  return [...(edition.items ?? []), ...(edition.reserve ?? [])].find((a) => a.id === id) ?? null;
}

async function lireSource(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    const r = await lireAvecDelai(u.href, {
      headers: { "User-Agent": AGENT, Accept: "text/html" },
      cf: { cacheTtl: 86400, cacheEverything: true },
    });
    if (!r.ok || !(r.headers.get("content-type") || "").includes("html")) return null;
    return texteDepuisHtml((await r.text()).slice(0, 1_500_000)) || null;
  } catch {
    return null;
  }
}

// Convertit le flux de Workers AI en un flux simple pour l'app : data: {"t":"morceau"} … puis data: {"fin":true}
function fluxPourApp(fluxIA) {
  const decodeur = new TextDecoder();
  const encodeur = new TextEncoder();
  let reste = "";
  return fluxIA.pipeThrough(
    new TransformStream({
      transform(morceau, sortie) {
        reste += decodeur.decode(morceau, { stream: true });
        const lignes = reste.split("\n");
        reste = lignes.pop();
        for (const ligne of lignes) {
          if (!ligne.startsWith("data:")) continue;
          const t = texteEvenement(ligne.slice(5).trim());
          if (t) sortie.enqueue(encodeur.encode(`data: ${JSON.stringify({ t })}\n\n`));
        }
      },
      flush(sortie) {
        sortie.enqueue(encodeur.encode(`data: ${JSON.stringify({ fin: true })}\n\n`));
      },
    })
  );
}

export default {
  // Réveil du matin (tâche planifiée Cloudflare, voir wrangler.jsonc)
  async scheduled(evenement, env, ctx) {
    ctx.waitUntil(reveil(env, new Date(evenement.scheduledTime)).then((r) => console.log(`Réveil : ${r}`)));
  },

  async fetch(requete, env) {
    const cors = entetesCors(requete.headers.get("Origin") || "", env);
    const url = new URL(requete.url);

    if (requete.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    // Relais de vérification vidéo pour le robot (informations publiques uniquement, sans code d'accès)
    if (url.pathname === "/youtube" && requete.method === "GET") return relaisYoutube(url);
    const routeChat = url.pathname === "/chat" && requete.method === "POST";
    const routeActualiser = url.pathname === "/actualiser" && (requete.method === "POST" || requete.method === "GET");
    if (!routeChat && !routeActualiser) return json({ erreur: "introuvable" }, 404, cors);

    // Code d'accès : seul ton iPhone le connaît
    const code = (requete.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!memeCode(code, env.ACCES)) return json({ erreur: "Code d'accès incorrect. Vérifie-le dans ⚙️ Paramètres." }, 401, cors);

    if (routeActualiser) return actualiser(requete, env, (d, s) => json(d, s, cors));

    let demande;
    try {
      demande = validerRequete(await requete.json());
    } catch (e) {
      return json({ erreur: e.message }, 400, cors);
    }

    const actu = await lireActu(env, demande.date, demande.id);
    if (!actu) return json({ erreur: "Actu introuvable (elle a peut-être quitté les archives)." }, 404, cors);

    const textes = await Promise.all(actu.sources.slice(0, MAX_SOURCES_LUES).map((s) => lireSource(s.url)));

    let fluxIA;
    try {
      fluxIA = await env.AI.run(MODELE, {
        messages: construireMessages(actu, textes, demande.messages),
        stream: true,
        max_tokens: 900,
        temperature: 0.3,
      });
    } catch (e) {
      const quota = /limit|quota|neuron|capacity|429/i.test(String(e?.message));
      return json(
        { erreur: quota ? "Quota gratuit du jour épuisé : le chat revient demain (remise à zéro à 1 h du matin, heure de Paris)." : "L'IA ne répond pas pour le moment, réessaie dans un instant." },
        quota ? 429 : 503,
        cors
      );
    }

    return new Response(fluxPourApp(fluxIA), {
      headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", ...cors },
    });
  },
};
