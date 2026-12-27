// Transforme l'adresse d'une vidéo en adresse de lecteur intégrable.
// Seuls des sites connus sont intégrés, et l'adresse du lecteur est TOUJOURS
// reconstruite par nous à partir d'un identifiant vérifié : jamais recopiée telle quelle.
// Pour tout autre site, on renvoie null et l'app affiche juste un lien "Voir la vidéo".

const hote = (u) => u.hostname.replace(/^(www\.|m\.|mobile\.)/, "").toLowerCase();

function youtube(u) {
  const h = hote(u);
  let id = null;
  let vertical = false;
  if (h === "youtu.be") id = u.pathname.slice(1);
  else if (h === "youtube.com" || h === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = u.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/);
      if (m) {
        id = m[2];
        vertical = m[1] === "shorts";
      }
    }
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  return { src: `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&autoplay=1&rel=0`, vertical };
}

function dailymotion(u) {
  const h = hote(u);
  let id = null;
  if (h === "dai.ly") id = u.pathname.slice(1);
  else if (h === "dailymotion.com") id = u.pathname.match(/^\/video\/([^/_]+)/)?.[1];
  if (!id || !/^[A-Za-z0-9]{5,12}$/.test(id)) return null;
  return { src: `https://www.dailymotion.com/embed/video/${id}?autoplay=1`, vertical: false };
}

function vimeo(u) {
  if (hote(u) !== "vimeo.com") return null;
  const id = u.pathname.match(/^\/(\d{6,12})\/?$/)?.[1];
  return id ? { src: `https://player.vimeo.com/video/${id}?autoplay=1&playsinline=1`, vertical: false } : null;
}

function x(u) {
  const h = hote(u);
  if (h !== "x.com" && h !== "twitter.com") return null;
  const id = u.pathname.match(/^\/[A-Za-z0-9_]{1,15}\/status\/(\d{5,25})\/?/)?.[1];
  return id ? { src: `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true`, vertical: true } : null;
}

function instagram(u) {
  if (hote(u) !== "instagram.com") return null;
  const m = u.pathname.match(/^\/(?:[A-Za-z0-9_.]+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,40})\/?/);
  if (!m) return null;
  const type = m[1] === "reels" ? "reel" : m[1];
  return { src: `https://www.instagram.com/${type}/${m[2]}/embed/`, vertical: true };
}

function tiktok(u) {
  if (hote(u) !== "tiktok.com") return null;
  const id = u.pathname.match(/^\/@[A-Za-z0-9_.]{1,30}\/video\/(\d{10,25})\/?/)?.[1];
  return id ? { src: `https://www.tiktok.com/embed/v2/${id}`, vertical: true } : null;
}

const SITES = [youtube, dailymotion, vimeo, x, instagram, tiktok];

// Hôtes autorisés dans les cadres vidéo (à garder en phase avec la règle CSP de index.html)
export const HOTES_LECTEURS = [
  "https://www.youtube-nocookie.com",
  "https://www.dailymotion.com",
  "https://player.vimeo.com",
  "https://platform.twitter.com",
  "https://www.instagram.com",
  "https://www.tiktok.com",
];

/** @returns {{src: string, vertical: boolean} | null} */
export function lecteurVideo(adresse) {
  let u;
  try {
    u = new URL(adresse);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  for (const site of SITES) {
    const r = site(u);
    if (r) return r;
  }
  return null;
}
