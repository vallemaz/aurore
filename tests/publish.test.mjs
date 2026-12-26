import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publier } from "../scripts/publish.mjs";

const exemple = JSON.parse(readFileSync(new URL("../data/exemple.json", import.meta.url), "utf8"));

// Fabrique l'édition d'un autre jour en décalant toutes les dates
function editionDuJour(decalageJours) {
  const e = structuredClone(exemple);
  const decale = (iso) => new Date(Date.parse(iso) + decalageJours * 86400000).toISOString();
  e.generatedAt = decale(e.generatedAt);
  e.date = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(e.generatedAt));
  for (const a of e.items) a.publishedAt = decale(a.publishedAt);
  return e;
}

function avecDossier(fn) {
  const dossier = mkdtempSync(join(tmpdir(), "actu-test-"));
  try {
    fn(dossier);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

test("publie une édition et crée l'index", () => {
  avecDossier((d) => {
    const index = publier(exemple, d);
    assert.equal(index.editions.length, 1);
    assert.equal(index.editions[0].date, "2026-12-25");
    assert.equal(index.editions[0].count, 10);
    assert.ok(readdirSync(join(d, "editions")).includes("2026-12-25.json"));
  });
});

test("garde seulement les 14 derniers jours, le plus récent en premier", () => {
  avecDossier((d) => {
    for (let i = -20; i <= 0; i++) publier(editionDuJour(i), d);
    const index = JSON.parse(readFileSync(join(d, "editions", "index.json"), "utf8"));
    assert.equal(index.editions.length, 14);
    assert.equal(index.editions[0].date, "2026-12-25");
    assert.equal(index.editions[13].date, "2026-12-12");
    const fichiers = readdirSync(join(d, "editions")).filter((f) => f !== "index.json");
    assert.equal(fichiers.length, 14);
  });
});

test("refuse une édition invalide et ne touche pas à la précédente", () => {
  avecDossier((d) => {
    publier(exemple, d);
    const avant = readFileSync(join(d, "editions", "index.json"), "utf8");
    const mauvaise = editionDuJour(1);
    mauvaise.items = [];
    assert.throws(() => publier(mauvaise, d), /publication annulée/);
    assert.equal(readFileSync(join(d, "editions", "index.json"), "utf8"), avant);
  });
});
