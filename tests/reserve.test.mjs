import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { manque, fusionnerReserve, consignesReserve } from "../scripts/reserve.mjs";
import { validateEdition } from "../scripts/validate.mjs";

const base = () => {
  const e = JSON.parse(readFileSync(new URL("../site/editions/2026-12-28.json", import.meta.url), "utf8"));
  e.reserve = e.reserve.slice(0, 1);
  return e;
};
const actu = (id, autre = {}) => ({ ...structuredClone(base().items[0]), id, title: `Sujet ${id} pour la réserve`, ...autre });

test("calcule le nombre d'actus manquantes dans la réserve", () => {
  assert.equal(manque(base()), 2);
  assert.equal(manque({ items: [], reserve: [] }), 3);
  assert.equal(manque({ items: [] }), 3);
});

test("ajoute les actus valides, ignore les doublons et les invalides, s'arrête à 3", () => {
  const e = base();
  const n = fusionnerReserve(e, [
    actu(e.items[0].id), // doublon d'identifiant
    { id: "incomplete", title: "x" }, // invalide
    actu("nouvelle-1", { videos: [{ url: "https://www.youtube.com/watch?v=abcdefghijk", title: "Résumé" }], illustration: { wikipedia: "Paris" } }),
    actu("nouvelle-2"),
    actu("nouvelle-3"), // en trop
  ]);
  assert.equal(n, 2);
  assert.deepEqual(e.reserve.map((a) => a.id).slice(1), ["nouvelle-1", "nouvelle-2"]);
  assert.equal(e.reserve[1].rank, e.items.length + 2);
  assert.ok(e.reserve[1].videos, "les pistes vidéo sont gardées pour videos.mjs");
  for (const a of e.reserve) { delete a.videos; delete a.illustration; }
  assert.deepEqual(validateEdition(e), []);
});

test("une réponse illisible ne change rien", () => {
  const e = base();
  assert.equal(fusionnerReserve(e, null), 0);
  assert.equal(fusionnerReserve(e, { pas: "une liste" }), 0);
  assert.equal(e.reserve.length, 1);
});

test("les consignes listent les sujets du jour et de la veille et le nombre à trouver", () => {
  const e = base();
  const t = consignesReserve(e, "sortie/reserve.json", readFileSync(new URL("../prompts/reserve.md", import.meta.url), "utf8"), {
    precedente: { items: [{ title: "Sujet d'hier" }], reserve: [] },
  });
  assert.match(t, /Trouve \*\*2 nouveaux sujets\*\*/);
  assert.match(t, /- Sujet d'hier/);
  assert.ok(t.includes(`- ${e.items[0].title}`));
  assert.doesNotMatch(t, /\{\{[A-Z]+\}\}/);
});
