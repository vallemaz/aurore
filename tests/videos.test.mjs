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

test("Dailymotion : durée lue par l'API ; autres sites : retirée seulement si introuvable", async () => {
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: async () => reponse(200, '{"duration":200}') })).garder, true);
  assert.equal((await verifierVideo("https://dai.ly/x8abc12", { lireUrl: async () => reponse(200, '{"duration":900}') })).garder, false);
  assert.equal((await verifierVideo("https://www.lequipe.fr/v", { lireUrl: async () => reponse(200) })).garder, true);
  assert.equal((await verifierVideo("https://www.lequipe.fr/v", { lireUrl: async () => reponse(404) })).garder, false);
  assert.equal((await verifierVideo("https://www.lequipe.fr/v", { lireUrl: async () => { throw new Error("réseau"); } })).garder, true);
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
