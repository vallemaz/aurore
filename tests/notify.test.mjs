import { test } from "node:test";
import assert from "node:assert/strict";
import { contenu, lireAbonnement } from "../scripts/notify.mjs";
import { attenteMs } from "../scripts/attendre.mjs";
import { VAPID_PUBLIC_KEY } from "../site/config.js";

test("notification du matin : « Actualités du jour » + 3 titres maximum", () => {
  const c = contenu("edition", ["Titre 1", "Titre 2", "Titre 3", "Titre 4"]);
  assert.equal(c.title, "Actualités du jour");
  assert.equal(c.body, "• Titre 1\n• Titre 2\n• Titre 3");
});

test("notification du matin : titres longs raccourcis, édition sans titre gérée", () => {
  assert.ok(contenu("edition", ["x".repeat(300)]).body.length <= 115);
  assert.equal(contenu("edition", []).body, "Ton édition du jour est prête.");
});

test("la notification reste largement sous la limite de 4 Ko d'Apple", () => {
  const c = contenu("edition", ["é".repeat(500), "é".repeat(500), "é".repeat(500)]);
  assert.ok(Buffer.byteLength(JSON.stringify(c)) < 1000);
});

test("alerte d'échec et test", () => {
  assert.match(contenu("echec").body, /l'édition précédente reste affichée/i);
  assert.match(contenu("test").body, /Test réussi/);
  assert.throws(() => contenu("pirate"), /inconnu/);
});

test("abonnement : accepte un abonnement Apple valide, refuse le reste", () => {
  const ok = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "cle", auth: "auth" }, expirationTime: null };
  assert.deepEqual(lireAbonnement(JSON.stringify(ok)), { endpoint: ok.endpoint, keys: ok.keys });
  assert.throws(() => lireAbonnement("pas du json"), /JSON valide/);
  assert.throws(() => lireAbonnement(JSON.stringify({ ...ok, endpoint: "http://x.fr" })), /https/);
  assert.throws(() => lireAbonnement(JSON.stringify({ ...ok, keys: {} })), /clés/);
});

test("attente : 9 h en semaine, 11 h le week-end, heure d'hiver et d'été", () => {
  // Lundi 28 décembre 2026, 8 h 15 à Paris (UTC+1) → 45 min
  assert.equal(attenteMs(new Date("2026-12-28T07:15:00Z")), 45 * 60000);
  // Dimanche 27 décembre 2026, 10 h 05 à Paris → 55 min
  assert.equal(attenteMs(new Date("2026-12-27T09:05:00Z")), 55 * 60000);
  // Mardi 14 juillet 2026, 8 h 30 à Paris (UTC+2) → 30 min
  assert.equal(attenteMs(new Date("2026-07-14T06:30:00Z")), 30 * 60000);
  // Déjà passé → pas d'attente
  assert.equal(attenteMs(new Date("2026-12-28T09:30:00Z")), 0);
});

test("la clé publique VAPID est au bon format (65 octets)", () => {
  assert.equal(Buffer.from(VAPID_PUBLIC_KEY, "base64url").length, 65);
});
