import { test } from "node:test";
import assert from "node:assert/strict";
import { identifier, dureeYoutube, infosPageYoutube, verifierVideo, verifierVideos, refusPertinence, DUREE_MAX } from "../scripts/videos.mjs";

const reponse = (status, corps = "") => ({ status, ok: status < 400, text: async () => corps, json: async () => JSON.parse(corps || "{}"), body: null });
const MAINTENANT = new Date("2026-12-27T08:00:00Z");
const actuSport = { id: "a", category: "sport", title: "Premier League : Manchester City gagne à Newcastle (2-1)", recherche_video: { noms: ["Newcastle", "Manchester City|Man City"] } };

test("reconnaît les adresses YouTube, Dailymotion, Vimeo", () => {
  assert.deepEqual(identifier("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"), { plateforme: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(identifier("https://youtu.be/dQw4w9WgXcQ"), { plateforme: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(identifier("https://youtube.com/shorts/dQw4w9WgXcQ"), { plateforme: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(identifier("https://www.dailymotion.com/video/x8abc12_resume"), { plateforme: "dailymotion", id: "x8abc12" });
  assert.deepEqual(identifier("https://vimeo.com/123456"), { plateforme: "vimeo", id: "123456" });
  assert.deepEqual(identifier("https://www.lequipe.fr/video/resume"), { plateforme: "autre" });
  assert.equal(identifier("https://www.youtube.com/watch?v=court"), null);
});

test("lit durée, vues, date et chaîne d'une page YouTube", () => {
  assert.equal(dureeYoutube('..."lengthSeconds":"187",...'), 187);
  assert.equal(dureeYoutube('<meta itemprop="duration" content="PT3M12S">'), 192);
  const i = infosPageYoutube('"viewCount":"254301","ownerChannelName":"Man City","publishDate":"2026-12-26T10:00:00-08:00"');
  assert.equal(i.vues, 254301);
  assert.equal(i.chaine, "Man City");
  assert.equal(i.publiee.toISOString(), "2026-12-26T18:00:00.000Z");
});

// ---------- Pertinence ----------
const info = (o) => ({ titre: "HIGHLIGHTS | Newcastle 1-2 Man City | Haaland and Doku", chaine: "Man City", vues: 250_000, publiee: new Date("2026-12-26T18:00:00Z"), duree: 137, ...o });

test("sport : un résumé récent et très vu du bon match est accepté", () => {
  assert.equal(refusPertinence(info({}), actuSport, MAINTENANT), null);
  assert.equal(refusPertinence(info({ titre: "Résumé : Newcastle - Manchester City (1-2)" }), actuSport, MAINTENANT), null);
});

test("sport : refusé si pas un résumé, autre match, trop ancien ou pas assez vu", () => {
  assert.match(refusPertinence(info({ titre: "Newcastle vs Man City LIVE watchalong" }), actuSport, MAINTENANT), /pas un résumé/);
  assert.match(refusPertinence(info({ titre: "Hull City 1-1 Liverpool | CONTROVERSY" }), actuSport, MAINTENANT), /ne parle pas/);
  assert.match(refusPertinence(info({ titre: "Newcastle Manchester City : la conférence de presse" }), actuSport, MAINTENANT), /pas un résumé/);
  assert.match(refusPertinence(info({ titre: "Newcastle Manchester City 2-1, les buteurs" }), actuSport, MAINTENANT), /ni résumé ni action/);
  assert.match(refusPertinence(info({ publiee: new Date("2025-12-26T18:00:00Z") }), actuSport, MAINTENANT), /trop ancienne/);
  assert.match(refusPertinence(info({ vues: 100 }), actuSport, MAINTENANT), /pas assez vue/);
  assert.match(refusPertinence(info({ vues: null }), actuSport, MAINTENANT), /vues inconnu/);
});

// ---------- Contrôle technique ----------
const pageYoutube = ({ vues = 250000, date = "2026-12-26T18:00:00Z", duree = 137, extra = "" } = {}) =>
  `"viewCount":"${vues}","publishDate":"${date}","lengthSeconds":"${duree}","ownerChannelName":"Man City"${extra}`;
const lireYoutube = (titre, page) => async (u) => (u.includes("oembed") ? reponse(200, JSON.stringify({ title: titre, author_name: "Chaîne" })) : reponse(200, page));

test("YouTube : introuvable, interdite hors de YouTube, réservée aux membres, bloquée en France, trop longue", async () => {
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async () => reponse(404) })).garder, false);
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async () => reponse(401) })).garder, false);
  for (const extra of [',"playableInEmbed":false', ',"playabilityStatus":{"status":"UNPLAYABLE","reason":"membres"}', ',"availableCountries":["US","GB"]']) {
    assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: lireYoutube("t", pageYoutube({ extra })) })).garder, false, extra);
  }
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: lireYoutube("t", pageYoutube({ duree: 1500 })) })).garder, false);
  const ok = await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: lireYoutube("Titre", pageYoutube({ extra: ',"availableCountries":["BE","FR"]' })) });
  assert.equal(ok.garder, true);
  assert.equal(ok.info.vues, 250000);
  assert.ok(DUREE_MAX >= 180 && DUREE_MAX <= 300);
});

test("seules les vidéos lisibles dans l'app passent ; en cas de doute réseau, pas de vidéo", async () => {
  for (const url of ["https://www.lequipe.fr/video/resume", "https://x.com/NBA/status/1234567890123", "https://www.instagram.com/reel/abc123/"]) {
    assert.equal((await verifierVideo(url, { lireUrl: async () => reponse(200) })).garder, false, url);
  }
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async () => { throw new Error("réseau"); } })).garder, false);
});

test("Dailymotion : vues, date, autorisation et durée lues par l'API", async () => {
  const api = (o) => async () => reponse(200, JSON.stringify({ title: "Résumé Newcastle Manchester City", duration: 200, allow_embed: true, status: "published", views_total: 50000, created_time: 1798300000, ...o }));
  const ok = await verifierVideo("https://dai.ly/x8abc12", { lireUrl: api({}) });
  assert.equal(ok.garder, true);
  assert.equal(ok.info.vues, 50000);
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: api({ allow_embed: false }) })).garder, false);
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: api({ duration: 1500 }) })).garder, false);
});

// ---------- Choix final ----------
test("choisit le résumé le plus vu parmi les candidates valables ; la liste n'est pas publiée", async () => {
  const pages = {
    peuvue00001: ["Newcastle 1-2 Man City highlights", pageYoutube({ vues: 15000 })],
    officiel001: ["HIGHLIGHTS | Newcastle 1-2 Man City", pageYoutube({ vues: 250000 })],
    reaction001: ["Newcastle Man City REACTION", pageYoutube({ vues: 900000 })],
    bloquee0001: ["Newcastle v Man City highlights NBC", pageYoutube({ vues: 2000000, extra: ',"availableCountries":["US"]' })],
  };
  const lireUrl = async (u) => {
    const id = Object.keys(pages).find((k) => u.includes(k));
    return u.includes("oembed") ? reponse(200, JSON.stringify({ title: pages[id][0] })) : reponse(200, pages[id][1]);
  };
  const edition = { items: [{ ...actuSport, videos: Object.keys(pages).map((id) => ({ url: `https://youtu.be/${id}`, title: "Résumé" })) }] };
  const bilan = await verifierVideos(edition, { lireUrl, maintenant: MAINTENANT });
  assert.equal(edition.items[0].video.url, "https://youtu.be/officiel001");
  assert.equal(edition.items[0].videos, undefined);
  assert.match(bilan[0].raison, /250000 vues/);
});

test("aucune candidate pertinente : pas de vidéo", async () => {
  const edition = { items: [{ ...actuSport, videos: [{ url: "https://youtu.be/reaction001", title: "x" }] }] };
  await verifierVideos(edition, { lireUrl: lireYoutube("Newcastle Man City REACTION", pageYoutube()), maintenant: MAINTENANT });
  assert.equal(edition.items[0].video, undefined);
});

test("résumé de sport : jusqu'à 12 min accepté, mais un résumé court passe avant", async () => {
  assert.equal(refusPertinence(info({ duree: 600 }), actuSport, MAINTENANT), null);
  assert.match(refusPertinence(info({ duree: 900 }), actuSport, MAINTENANT), /trop longue/);
  assert.match(refusPertinence(info({ duree: 600, titre: "Newcastle Manchester City : le reportage" }), { ...actuSport, category: "international" }, MAINTENANT), /trop longue/);
  const pages = {
    long0000001: ["Résumé Newcastle - Manchester City", pageYoutube({ vues: 900000, duree: 600 })],
    court000001: ["Highlights Newcastle 1-2 Man City", pageYoutube({ vues: 40000, duree: 150 })],
  };
  const lireUrl = async (u) => {
    const id = Object.keys(pages).find((k) => u.includes(k));
    return u.includes("oembed") ? reponse(200, JSON.stringify({ title: pages[id][0] })) : reponse(200, pages[id][1]);
  };
  const edition = { items: [{ ...actuSport, videos: Object.keys(pages).map((id) => ({ url: `https://youtu.be/${id}`, title: "Résumé" })) }] };
  await verifierVideos(edition, { lireUrl, maintenant: MAINTENANT });
  assert.equal(edition.items[0].video.url, "https://youtu.be/court000001");
});

test("le titre de la vidéo peut reprendre les équipes citées dans le texte de l'actu", () => {
  const actu = { category: "sport", title: "NBA, Noël : Wembanyama (41 points) fait gagner les Spurs", details: "Les Spurs ont battu les Knicks 93-91 au Madison Square Garden." };
  assert.equal(refusPertinence(info({ titre: "Game Recap: Spurs 93, Knicks 91 (Dec. 25)", chaine: "NBA" }), actu, MAINTENANT), null);
});

test("YouTube refuse le robot (connexion requise) : la vérification passe par le relais Cloudflare", async () => {
  const { verifierVideo, RELAIS_YOUTUBE } = await import("../scripts/videos.mjs");
  const vus = [];
  const lireUrl = async (u) => {
    vus.push(u);
    if (u.includes("oembed")) return { ok: true, status: 200, json: async () => ({ title: "Résumé : Spurs - Hawks", author_name: "Chaîne" }) };
    if (u.startsWith(RELAIS_YOUTUBE))
      return { ok: true, text: async () => '"playableInEmbed":true,"playabilityStatus":{"status":"OK","availableCountries":["FR","US"],"lengthSeconds":"190","viewCount":"52000","publishDate":"2026-12-28T05:00:00-08:00","ownerChannelName":"Chaîne"' };
    return { ok: true, text: async () => '{"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"Sign in to confirm"}}' };
  };
  const t = await verifierVideo("https://www.youtube.com/watch?v=abcdefghijk", { lireUrl });
  assert.equal(t.garder, true, t.raison);
  assert.equal(t.info.vues, 52000);
  assert.equal(t.info.duree, 190);
  assert.ok(vus.some((u) => u === `${RELAIS_YOUTUBE}?id=abcdefghijk`));
});

// ---------- Recherche directe sur YouTube ----------
const JOUR = new Date("2026-12-30T07:00:00Z");
const actuMatch = () => ({
  id: "m",
  category: "sport",
  title: "Premier League : Manchester City tenu en échec à Everton (0-0)",
  recherche_video: { noms: ["Everton", "Manchester City|Man City", "Rulli"] },
});
const v = (o) => ({ titre: "Everton 0-0 Man City | Highlights", chaine: "Man City", vues: 5000, publiee: new Date("2026-12-29T23:00:00Z"), duree: 137, ...o });

test("page de résultats YouTube : identifiant, titre, chaîne, durée, vues, date", async () => {
  const { lireResultats, dateRelative, dureeTexte } = await import("../scripts/youtube-recherche.mjs");
  const donnees = { a: [{ videoRenderer: { videoId: "abcdefghijk", title: { runs: [{ text: "Résumé" }] }, ownerText: { runs: [{ text: "Man City" }] }, ownerBadges: [{ metadataBadgeRenderer: { style: "BADGE_STYLE_TYPE_VERIFIED" } }], lengthText: { simpleText: "2:17" }, viewCountText: { simpleText: "258\u202f974 vues" }, publishedTimeText: { simpleText: "il y a 12 h" } } }] };
  const [r] = lireResultats(`<script>var ytInitialData = ${JSON.stringify(donnees)};</script>`, JOUR);
  assert.deepEqual(r, { url: "https://www.youtube.com/watch?v=abcdefghijk", titre: "Résumé", chaine: "Man City", verifiee: true, duree: 137, vues: 258974, publiee: new Date("2026-12-29T19:00:00Z") });
  assert.deepEqual(lireResultats("<html>page inattendue</html>"), []);
  assert.equal(dateRelative("il y a 2 semaines", JOUR), null);
  assert.equal(dateRelative("il y a 3 ans", JOUR), null);
  assert.equal(dateRelative("il y a 2 j", JOUR).toISOString(), "2026-12-28T07:00:00.000Z");
  assert.equal(dureeTexte("1:02:03"), 3723);
});

test("avec les noms : les deux équipes sont exigées, une belle action suffit à défaut de résumé", () => {
  const refus = (o) => refusPertinence(v(o), actuMatch(), JOUR);
  assert.equal(refus({}), null);
  assert.match(refus({ titre: "HIGHLIGHTS | Newcastle 1-2 Man City" }), /ne parle pas/);
  assert.equal(refus({ titre: "Le double arrêt de Rulli avec Manchester City", chaine: "CANAL+ Sport" }), null);
  assert.match(refus({ titre: "Everton vs Man City HIGHLIGHTS eFootball PES 21", vues: 90000 }), /pas un résumé/);
  assert.equal(refus({ titre: "Everton vs Man City Full Game Highlights", chaine: "CANAL+ Sport", vues: 90000 }), null);
  assert.match(refus({ titre: "Everton vs Man City full match", chaine: "CANAL+ Sport", vues: 90000 }), /pas un résumé/);
});

test("chaîne officielle : peu de vues suffisent ; une chaîne de fans n'est pas officielle", async () => {
  const { chaineOfficielle } = await import("../scripts/videos.mjs");
  assert.equal(chaineOfficielle("Everton Football Club", [["Everton"]]), true);
  assert.equal(chaineOfficielle("Everton Fan TV", [["Everton"]]), false);
  assert.equal(chaineOfficielle("Everton", [["Everton"]], false), false, "imitation sans badge vérifié");
  assert.equal(chaineOfficielle("PSG - Paris Saint-Germain", [["PSG", "Paris Saint-Germain"]]), true);
  assert.equal(chaineOfficielle("beIN SPORTS France", []), true);
  for (const chaine of ["fotbal Tefo", "GAMETIME HIGHLIGHTS", "AFTV", "Thiago Productions"]) {
    assert.match(refusPertinence(v({ chaine, vues: 5_000_000 }), actuMatch(), JOUR), /non officielle/, chaine);
  }
});

const pageResultats = (videos) =>
  `<script>var ytInitialData = ${JSON.stringify({ r: videos.map(([id, titre, chaine, vues]) => ({ videoRenderer: { videoId: id, title: { simpleText: titre }, ownerText: { simpleText: chaine }, ownerBadges: chaine === "Inconnue" ? [] : [{ metadataBadgeRenderer: { style: "BADGE_STYLE_TYPE_VERIFIED" } }], lengthText: { simpleText: "2:17" }, viewCountText: { simpleText: `${vues} vues` }, publishedTimeText: { simpleText: "il y a 9 h" } } })) })};</script>`;
const youtube = (videos, page) => async (u) => {
  if (u.includes("/results?")) return reponse(200, pageResultats(videos));
  const trouvee = videos.find(([id]) => u.includes(id));
  if (u.includes("oembed")) return reponse(200, JSON.stringify({ title: trouvee[1], author_name: trouvee[2] }));
  return reponse(200, page);
};

test("trouve seul le résumé officiel, sans candidate de Claude, et ne publie pas les indications", async () => {
  const videos = [
    ["action00001", "Everton Man City : le double arrêt de Rulli", "CANAL+ Sport", 140000],
    ["autre000001", "Everton vs Man City highlights", "Inconnue", 900000],
    ["officiel001", "Everton 0-0 Man City | Highlights", "Man City", 5000],
  ];
  const page = pageYoutube({ date: "2026-12-29T23:00:00Z", extra: ',"playabilityStatus":{"status":"OK"}' });
  const edition = { items: [actuMatch()] };
  await verifierVideos(edition, { lireUrl: youtube(videos, page), maintenant: JOUR });
  assert.deepEqual(edition.items[0].video, { url: "https://www.youtube.com/watch?v=officiel001", title: "Résumé : Everton - Manchester City" });
  assert.equal(edition.items[0].recherche_video, undefined);

  const sansResume = { items: [actuMatch()] };
  await verifierVideos(sansResume, { lireUrl: youtube(videos.slice(0, 1), page), maintenant: JOUR });
  assert.equal(sansResume.items[0].video.url, "https://www.youtube.com/watch?v=action00001");
});

test("YouTube et le relais refusent la page : seules les chaînes sûres sont acceptées", async () => {
  const bloque = '{"playabilityStatus":{"status":"LOGIN_REQUIRED"}}';
  for (const [chaine, attendu] of [["Man City", true], ["Inconnue", false]]) {
    const edition = { items: [actuMatch()] };
    await verifierVideos(edition, { lireUrl: youtube([["video000001", "Everton 0-0 Man City | Highlights", chaine, 50000]], bloque), maintenant: JOUR });
    assert.equal(Boolean(edition.items[0].video), attendu, chaine);
  }
});

// ---------- Accès officiel (clé YOUTUBE_API_KEY) ----------
const fiche = (o = {}) => ({
  id: "video000001",
  snippet: { title: "Everton 0-0 Man City | Highlights", channelTitle: "Everton", publishedAt: "2026-12-29T23:00:00Z", liveBroadcastContent: "none" },
  contentDetails: { duration: "PT3M22S" },
  statistics: { viewCount: "50000" },
  status: { embeddable: true, privacyStatus: "public" },
  ...o,
});

test("accès officiel : durée, et raisons de blocage", async () => {
  const { blocageApi, dureeIso } = await import("../scripts/youtube-api.mjs");
  assert.equal(dureeIso("PT1H2M3S"), 3723);
  assert.equal(dureeIso("n'importe quoi"), null);
  assert.equal(blocageApi(fiche()), null);
  assert.match(blocageApi(fiche({ status: { embeddable: false } })), /interdite/);
  assert.match(blocageApi(fiche({ contentDetails: { regionRestriction: { blocked: ["FR"] } } })), /France/);
  assert.match(blocageApi(fiche({ contentDetails: { regionRestriction: { allowed: ["US"] } } })), /France/);
  assert.equal(blocageApi(fiche({ contentDetails: { regionRestriction: { allowed: ["FR"] } } })), null);
});

test("accès officiel : trouve la vidéo même si YouTube bloque les pages ; la clé n'est jamais dans l'adresse", async () => {
  const appels = [];
  const lireUrl = (erreurApi) => async (u, o) => {
    appels.push(u);
    if (u.includes("googleapis.com")) {
      assert.equal(o.headers["X-Goog-Api-Key"], "cle-test");
      if (erreurApi) return reponse(403);
      return reponse(200, JSON.stringify(u.includes("/search?") ? { items: [{ id: { videoId: "video000001" } }] } : { items: [fiche()] }));
    }
    if (u.includes("oembed")) return reponse(200, JSON.stringify({ title: "Everton 0-0 Man City | Highlights", author_name: "Inconnue" }));
    return reponse(429);
  };
  const edition = { items: [actuMatch()] };
  await verifierVideos(edition, { lireUrl: lireUrl(false), maintenant: JOUR, cle: "cle-test" });
  assert.equal(edition.items[0].video.url, "https://www.youtube.com/watch?v=video000001");
  assert.ok(appels.every((u) => !u.includes("cle-test")));

  const enPanne = { items: [actuMatch()] };
  await verifierVideos(enPanne, { lireUrl: lireUrl(true), maintenant: JOUR, cle: "cle-test" });
  assert.equal(enPanne.items[0].video, undefined);
});

test("le résumé du match passe avant les actions d'un seul joueur", async () => {
  const videos = [
    ["joueur00001", "Rulli Highlights vs Everton", "Man City", 900000],
    ["match000001", "Everton 0-0 Man City | Highlights", "Man City", 1000],
  ];
  const edition = { items: [actuMatch()] };
  await verifierVideos(edition, { lireUrl: youtube(videos, '{"playabilityStatus":{"status":"LOGIN_REQUIRED"}}'), maintenant: JOUR });
  assert.equal(edition.items[0].video.url, "https://www.youtube.com/watch?v=match000001");
});

test("vidéo officielle réservée à YouTube : bouton externe, sauf si elle est bloquée en France", async () => {
  const bloc = (pays) => {
    const base = youtube([["officiel001", "Everton 0-0 Man City | Highlights", "Man City", 5000]], `"playabilityStatus":{"status":"OK"},"playableInEmbed":false,"availableCountries":[${pays}]`);
    return async (u) => (u.includes("oembed") ? reponse(401) : base(u));
  };
  const edition = { items: [actuMatch()] };
  await verifierVideos(edition, { lireUrl: bloc('"FR"'), maintenant: JOUR });
  assert.deepEqual(edition.items[0].video, { url: "https://www.youtube.com/watch?v=officiel001", title: "Résumé : Everton - Manchester City", externe: true });
  const bloquee = { items: [actuMatch()] };
  await verifierVideos(bloquee, { lireUrl: bloc('"US"'), maintenant: JOUR });
  assert.equal(bloquee.items[0].video, undefined);
});
