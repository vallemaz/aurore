import { test } from "node:test";
import assert from "node:assert/strict";
import { identifier, dureeYoutube, verifierVideo, verifierVideos, DUREE_MAX } from "../scripts/videos.mjs";

test("reconnaît les adresses YouTube, Dailymotion, Vimeo", () => {
  assert.deepEqual(identifier("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"), { plateforme: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(identifier("https://youtu.be/dQw4w9WgXcQ"), { plateforme: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(identifier("https://youtube.com/shorts/dQw4w9WgXcQ"), { plateforme: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(identifier("https://www.dailymotion.com/video/x8abc12_resume"), { plateforme: "dailymotion", id: "x8abc12" });
  assert.deepEqual(identifier("https://vimeo.com/123456"), { plateforme: "vimeo", id: "123456" });
  assert.deepEqual(identifier("https://www.lequipe.fr/video/resume"), { plateforme: "autre" });
  assert.equal(identifier("https://www.youtube.com/watch?v=court"), null);
});

test("lit la durée d'une page YouTube", () => {
  assert.equal(dureeYoutube('..."lengthSeconds":"187",...'), 187);
  assert.equal(dureeYoutube('<meta itemprop="duration" content="PT3M12S">'), 192);
  assert.equal(dureeYoutube("rien"), null);
});

const reponse = (status, corps = "") => ({ status, ok: status < 400, text: async () => corps, json: async () => JSON.parse(corps || "{}"), body: null });

test("garde un résumé YouTube de 3 min, retire une vidéo de 10 min ou introuvable", async () => {
  const court = await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async (u) => (u.includes("oembed") ? reponse(200, "{}") : reponse(200, '"lengthSeconds":"180"')) });
  assert.equal(court.garder, true);
  const long = await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async (u) => (u.includes("oembed") ? reponse(200, "{}") : reponse(200, '"lengthSeconds":"600"')) });
  assert.equal(long.garder, false);
  const invente = await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async () => reponse(404) });
  assert.equal(invente.garder, false);
  assert.ok(DUREE_MAX >= 180 && DUREE_MAX <= 300);
});

test("Dailymotion : durée et autorisation de lecture lues par l'API", async () => {
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: async () => reponse(200, '{"duration":200,"allow_embed":true,"status":"published"}') })).garder, true);
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: async () => reponse(200, '{"duration":900}') })).garder, false);
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: async () => reponse(200, '{"duration":100,"allow_embed":false}') })).garder, false);
});

test("seules les vidéos lisibles dans l'app sont gardées", async () => {
  for (const url of ["https://www.lequipe.fr/video/resume", "https://x.com/NBA/status/1234567890123", "https://www.instagram.com/reel/abc123/", "https://www.tiktok.com/@ufc/video/7312345678901234567"]) {
    assert.equal((await verifierVideo(url, { lireUrl: async () => reponse(200) })).garder, false, url);
  }
});

test("YouTube : retire une vidéo dont la lecture est interdite hors de YouTube", async () => {
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: async () => reponse(401) })).garder, false);
  const bloquee = async (u) => (u.includes("oembed") ? reponse(200, "{}") : reponse(200, '"playableInEmbed":false,"lengthSeconds":"100"'));
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: bloquee })).garder, false);
  const age = async (u) => (u.includes("oembed") ? reponse(200, "{}") : reponse(200, '"playabilityStatus":{"status":"LOGIN_REQUIRED"}'));
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: age })).garder, false);
});

test("retire la vidéo refusée de l'édition, y compris dans la réserve", async () => {
  const edition = { items: [{ id: "a", video: { url: "https://youtu.be/aaaaaaaaaaa", title: "x" } }], reserve: [{ id: "b", video: { url: "https://dai.ly/x1", title: "y" } }] };
  await verifierVideos(edition, { lireUrl: async (u) => (u.includes("dailymotion") ? reponse(404) : u.includes("oembed") ? reponse(200, "{}") : reponse(200, '"lengthSeconds":"120"')) });
  assert.ok(edition.items[0].video);
  assert.equal(edition.reserve[0].video, undefined);
});

test("YouTube : retire une vidéo dont le titre ne correspond pas au sujet", async () => {
  const lireUrl = (titre) => async (u) => (u.includes("oembed") ? reponse(200, JSON.stringify({ title: titre })) : reponse(200, '"lengthSeconds":"150"'));
  const bon = await verifierVideo("https://youtu.be/aaaaaaaaaaa", { sujet: "Liverpool tenu en échec à Hull", lireUrl: lireUrl("Hull City 1-1 Liverpool | Highlights") });
  assert.equal(bon.garder, true);
  const hors = await verifierVideo("https://youtu.be/aaaaaaaaaaa", { sujet: "Liverpool tenu en échec à Hull", lireUrl: lireUrl("Recette du gâteau au chocolat") });
  assert.equal(hors.garder, false);
});

test("YouTube : retire une vidéo réservée aux membres ou bloquée en France", async () => {
  const page = (html) => async (u) => (u.includes("oembed") ? reponse(200, "{}") : reponse(200, html));
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: page('"playabilityStatus":{"status":"UNPLAYABLE","reason":"membres"}') })).garder, false);
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: page('"availableCountries":["US","GB"],"lengthSeconds":"100"') })).garder, false);
  assert.equal((await verifierVideo("https://youtu.be/aaaaaaaaaaa", { lireUrl: page('"playabilityStatus":{"status":"OK"},"availableCountries":["BE","FR"],"lengthSeconds":"100"') })).garder, true);
});

test("plusieurs candidates : garde la première lisible, la liste n'est pas publiée", async () => {
  const edition = { items: [{ id: "a", title: "Newcastle Manchester City", videos: [
    { url: "https://youtu.be/bloqueeFR01", title: "Newcastle v Man City NBC" },
    { url: "https://www.lequipe.fr/video", title: "Newcastle City" },
    { url: "https://youtu.be/officielle1", title: "Newcastle 1-2 Man City highlights" },
  ] }] };
  const lireUrl = async (u) => {
    if (u.includes("oembed")) return reponse(200, JSON.stringify({ title: "Newcastle 1-2 Man City highlights" }));
    return reponse(200, u.includes("bloqueeFR01") ? '"availableCountries":["US"]' : '"lengthSeconds":"137"');
  };
  const bilan = await verifierVideos(edition, { lireUrl });
  assert.deepEqual(edition.items[0].video, { url: "https://youtu.be/officielle1", title: "Newcastle 1-2 Man City highlights" });
  assert.equal(edition.items[0].videos, undefined);
  assert.match(bilan[0].raison, /candidate 3\/3/);
});
