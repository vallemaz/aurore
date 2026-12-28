import { test } from "node:test";
import assert from "node:assert/strict";
import { identifier, dureeYoutube, infosPageYoutube, verifierVideo, verifierVideos, refusPertinence, DUREE_MAX, VUES_MIN_SPORT } from "../scripts/videos.mjs";

const reponse = (status, corps = "") => ({ status, ok: status < 400, text: async () => corps, json: async () => JSON.parse(corps || "{}"), body: null });
const MAINTENANT = new Date("2026-12-27T08:00:00Z");
const actuSport = { id: "a", category: "sport", title: "Premier League : Manchester City gagne à Newcastle (2-1)" };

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
  assert.match(refusPertinence(info({ titre: "Newcastle Manchester City 2-1, les buteurs" }), actuSport, MAINTENANT), /pas un résumé de match/);
  assert.match(refusPertinence(info({ publiee: new Date("2025-12-26T18:00:00Z") }), actuSport, MAINTENANT), /trop ancienne/);
  assert.match(refusPertinence(info({ vues: VUES_MIN_SPORT - 1 }), actuSport, MAINTENANT), /pas assez vue/);
  assert.match(refusPertinence(info({ vues: null }), actuSport, MAINTENANT), /vues inconnu/);
});

// ---------- Contrôle technique ----------
const pageYoutube = ({ vues = 250000, date = "2026-12-26T18:00:00Z", duree = 137, extra = "" } = {}) =>
  `"viewCount":"${vues}","publishDate":"${date}","lengthSeconds":"${duree}","ownerChannelName":"Chaîne"${extra}`;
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
  assert.equal(refusPertinence(info({ titre: "Game Recap: Spurs 93, Knicks 91 (Dec. 25)" }), actu, MAINTENANT), null);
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
