// Accès officiel à YouTube (YouTube Data API v3), utilisé si le secret YOUTUBE_API_KEY existe.
// Contrairement aux pages YouTube, il ne bloque pas les serveurs de GitHub.
// La clé part dans un en-tête, jamais dans l'adresse, pour ne pas apparaître dans les journaux.

const API = "https://www.googleapis.com/youtube/v3";

async function appeler(chemin, parametres, { cle, lireUrl }) {
  const r = await lireUrl(`${API}/${chemin}?${new URLSearchParams(parametres)}`, { headers: { "X-Goog-Api-Key": cle } });
  if (!r.ok) throw new Error(`API YouTube : erreur ${r.status}`);
  return r.json();
}

/** « PT1H2M3S » → secondes, ou null */
export function dureeIso(texte) {
  const m = String(texte ?? "").match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  return m ? Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0) : null;
}

/** Raison qui empêche la lecture dans l'app en France, ou null (fonction pure) */
export function blocageApi(video) {
  const pays = video.contentDetails?.regionRestriction;
  if (video.status?.embeddable === false) return "lecture interdite hors de YouTube";
  if (video.status?.privacyStatus && video.status.privacyStatus !== "public") return "vidéo non publique";
  if (pays?.blocked?.includes("FR") || (pays?.allowed && !pays.allowed.includes("FR"))) return "bloquée en France";
  if (video.contentDetails?.contentRating?.ytRating === "ytAgeRestricted") return "réservée aux adultes";
  if (["live", "upcoming"].includes(video.snippet?.liveBroadcastContent)) return "direct en cours ou à venir";
  return null;
}

const infos = (v) => ({
  titre: v.snippet?.title ?? "",
  chaine: v.snippet?.channelTitle ?? "",
  duree: dureeIso(v.contentDetails?.duration),
  vues: v.statistics?.viewCount === undefined ? null : Number(v.statistics.viewCount),
  publiee: v.snippet?.publishedAt ? new Date(v.snippet.publishedAt) : null,
});

/** Fiches de vidéos (50 au plus) : [{ id, blocage, info }] ; une vidéo supprimée est absente. Lève une erreur si l'API refuse. */
export async function fichesApi(ids, options) {
  const d = await appeler("videos", { part: "snippet,contentDetails,statistics,status", id: ids.slice(0, 50).join(","), maxResults: 50 }, options);
  return (d.items ?? []).map((v) => ({ id: v.id, blocage: blocageApi(v), info: infos(v) }));
}

/** Recherche officielle. Coûteuse en quota : seulement si la recherche ordinaire ne donne rien. */
export async function chercherApi(requete, { maintenant = new Date(), ...options }) {
  const d = await appeler("search", { part: "id", type: "video", q: requete, maxResults: 25, regionCode: "FR", videoEmbeddable: "true", publishedAfter: new Date(maintenant - 3 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z") }, options);
  const ids = (d.items ?? []).map((i) => i.id?.videoId).filter((id) => /^[\w-]{11}$/.test(id ?? ""));
  if (ids.length === 0) return [];
  return (await fichesApi(ids, options)).filter((f) => !f.blocage).map((f) => ({ url: `https://www.youtube.com/watch?v=${f.id}`, ...f.info }));
}
