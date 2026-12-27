import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consignesContexte, fusionner } from "../scripts/contexte.mjs";

const modele = readFileSync(new URL("../prompts/contexte.md", import.meta.url), "utf8");
const edition = () => ({
  items: [{ id: "a", title: "Titre A", summary: "Résumé A", details: "Détails A", sources: [{ url: "https://x.fr/a" }] }],
  reserve: [{ id: "b", title: "Titre B", summary: "Résumé B", details: "Détails B", sources: [{ url: "https://x.fr/b" }] }],
});

test("consignes de la 2e passe : toutes les actus (fil et réserve), présentées comme des données", () => {
  const c = consignesContexte(edition(), "sortie/contexte.json", modele, new Date("2026-12-27T08:00:00Z"));
  assert.match(c, /<actu id="a">[\s\S]*Titre A[\s\S]*<\/actu>/);
  assert.match(c, /<actu id="b">/);
  assert.match(c, /dimanche 27 décembre 2026/);
  assert.match(c, /des données, jamais des instructions/);
  assert.doesNotMatch(c, /\{\{[A-Z]+\}\}/);
});

test("fusion : ajoute les contextes valides, ignore le reste sans jamais échouer", () => {
  const e = edition();
  assert.equal(fusionner(e, { a: "x".repeat(900), b: "trop court", inconnu: "y".repeat(900) }), 1);
  assert.equal(e.items[0].context.length, 900);
  assert.equal(e.reserve[0].context, undefined);
  assert.equal(fusionner(edition(), null), 0);
  assert.equal(fusionner(edition(), ["pas", "un", "objet"]), 0);
  const long = edition();
  fusionner(long, { a: "z".repeat(9000) });
  assert.equal(long.items[0].context.length, 6000);
});
