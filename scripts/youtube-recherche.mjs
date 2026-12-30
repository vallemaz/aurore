// Cherche directement sur YouTube les vidéos toutes fraîches d'une actu.
// Pourquoi : le moteur de recherche web de Claude ne connaît pas encore les vidéos mises en ligne dans la nuit.
// Les pages lues sont des données non fiables : on n'en garde que des champs simples (identifiant, titre, chaîne, chiffres).

/** « il y a 8 h » → date approximative, ou null (fonction pure) */
export function dateRelative(texte, maintenant = new Date()) {
  const m = String(texte ?? "").match(/il y a\s+(\d+)\s*(secondes?|s|minutes?|min|heures?|h|jours?|j)(?![a-zé])/i);
  if (!m) return null;
  const unite = m[2].toLowerCase();
  const ms = unite.startsWith("s") ? 1000 : unite.startsWith("m") ? 60_000 : unite.startsWith("h") ? 3_600_000 : 86_400_000;
  return new Date(maintenant - Number(m[1]) * ms);
}

/** « 9:56 » ou « 1:02:03 » → secondes, ou null */
export function dureeTexte(texte) {
  if (!/^\d+(:\d{2}){1,2}$/.test(texte ?? "")) return null;
  return texte.split(":").reduce((total, n) => total * 60 + Number(n), 0);
}

const texteDe = (o) => o?.simpleText ?? o?.runs?.map((r) => r.text).join("") ?? "";

/** Vidéos d'une page de résultats YouTube (fonction pure) ; [] si la page est illisible */
export function lireResultats(html, maintenant = new Date()) {
  const brut = html.match(/ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s)?.[1];
  if (!brut) return [];
  let donnees;
  try {
    donnees = JSON.parse(brut);
  } catch {
    return [];
  }
  const trouvees = [];
  const parcourir = (o) => {
    if (!o || typeof o !== "object") return;
    const v = o.videoRenderer;
    if (v && /^[\w-]{11}$/.test(v.videoId ?? "")) {
      const vues = texteDe(v.viewCountText).replace(/\D/g, "");
      trouvees.push({
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        titre: texteDe(v.title),
        chaine: texteDe(v.ownerText),
        verifiee: (v.ownerBadges ?? []).some((b) => /VERIFIED/.test(b.metadataBadgeRenderer?.style ?? "")),
        duree: dureeTexte(texteDe(v.lengthText)),
        vues: vues ? Number(vues) : null,
        publiee: dateRelative(texteDe(v.publishedTimeText), maintenant),
      });
    }
    for (const x of Object.values(o)) parcourir(x);
  };
  parcourir(donnees);
  return trouvees;
}

/** Recherche YouTube limitée aux vidéos de la semaine ; [] si YouTube ne répond pas */
export async function chercherYoutube(requete, { lireUrl, maintenant = new Date() }) {
  try {
    const r = await lireUrl(`https://www.youtube.com/results?hl=fr&gl=FR&sp=EgQIAxAB&search_query=${encodeURIComponent(requete)}`, {
      headers: { Cookie: "CONSENT=YES+1; SOCS=CAI" },
    });
    return r.ok ? lireResultats(await r.text(), maintenant) : [];
  } catch {
    return [];
  }
}
