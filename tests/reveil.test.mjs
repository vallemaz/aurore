import { test } from "node:test";
import assert from "node:assert/strict";
import { doitLancer, reveil } from "../worker/src/reveil.js";

test("un seul lancement par jour : 7 h 50 en semaine, 8 h 50 le week-end (Paris), hiver comme été", () => {
  const lances = (jour) => ["05:50", "06:50", "07:50"].filter((h) => doitLancer(new Date(`${jour}T${h}:00Z`)));
  assert.deepEqual(lances("2026-12-28"), ["06:50"]); // lundi, hiver (UTC+1) → 7 h 50
  assert.deepEqual(lances("2026-12-27"), ["07:50"]); // dimanche, hiver → 8 h 50
  assert.deepEqual(lances("2027-07-05"), ["05:50"]); // lundi, été (UTC+2) → 7 h 50
  assert.deepEqual(lances("2027-07-03"), ["06:50"]); // samedi, été → 8 h 50
});

test("le réveil lance le robot avec attente de la notification, et réessaie si GitHub refuse", async () => {
  const appels = [];
  const statuts = [500, 204];
  const lire = async (url, o) => (appels.push({ url, corps: JSON.parse(o.body) }), { status: statuts.shift() });
  const env = { GITHUB_TOKEN: "x", DEPOT: "vallemaz/aurore" };
  assert.equal(await reveil(env, new Date("2026-12-28T06:50:00Z"), lire, async () => {}), "lancé");
  assert.equal(appels.length, 2);
  assert.match(appels[0].url, /vallemaz\/aurore\/actions\/workflows\/generation\.yml\/dispatches$/);
  assert.deepEqual(appels[0].corps, { ref: "main", inputs: { attendre: "true" } });
  assert.equal(await reveil(env, new Date("2026-12-28T05:50:00Z"), lire), "pas l'heure");
});
