// Relais de vérification vidéo : les serveurs de GitHub sont souvent bloqués par YouTube (« connexion requise »).
// Le robot demande alors au mini-serveur de lire la page de la vidéo et ne reçoit que les quelques
// informations publiques utiles (lisibilité, pays autorisés, durée, vues, date, chaîne). Rien d'autre.

const MORCEAUX = [
  /"playableInEmbed":(?:true|false)/,
  /"playabilityStatus":\{"status":"[A-Z_]+"/,
  /"availableCountries":\[[^\]]*\]/,
  /"lengthSeconds":"\d+"/,
  /"viewCount":"\d+"/,
  /"publishDate":"[^"]{4,40}"/,
  /"uploadDate":"[^"]{4,40}"/,
  /"ownerChannelName":"[^"]{1,120}"/,
];

/** Garde uniquement les fragments utiles de la page YouTube (fonction pure, testée) */
export function extraitYoutube(html) {
  return MORCEAUX.map((r) => html.match(r)?.[0]).filter(Boolean).join(",");
}

/** GET /youtube?id=XXXXXXXXXXX */
export async function relaisYoutube(url) {
  const id = url.searchParams.get("id") || "";
  if (!/^[\w-]{11}$/.test(id)) return new Response("identifiant invalide", { status: 400 });
  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${id}&hl=fr&gl=FR`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
        "Accept-Language": "fr-FR,fr;q=0.9",
        Cookie: "CONSENT=YES+1",
      },
      cf: { cacheTtl: 1800 },
    });
    if (!r.ok) return new Response("page YouTube illisible", { status: 502 });
    const extrait = extraitYoutube((await r.text()).slice(0, 3_000_000));
    return new Response(extrait, { status: extrait ? 200 : 502, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "max-age=1800" } });
  } catch {
    return new Response("YouTube ne répond pas", { status: 504 });
  }
}
