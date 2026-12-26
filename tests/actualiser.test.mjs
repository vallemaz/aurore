import { test } from "node:test";
import assert from "node:assert/strict";
import { angleFleche, nouveauxSujets, SEUIL_PX } from "../site/actualiser.js";
import { decision, resumePassage, MAX_PAR_JOUR } from "../worker/src/actualiser.js";
import { sectionActualisation, construireConsignes } from "../scripts/prompt.mjs";
import worker from "../worker/src/index.js";

// ---------- Geste ----------
test("la flèche tourne proportionnellement au geste, 180° au seuil de 90 px", () => {
  assert.equal(SEUIL_PX, 90);
  assert.equal(angleFleche(0), 0);
  assert.equal(angleFleche(45), 90);
  assert.equal(angleFleche(90), 180);
  assert.equal(angleFleche(300), 180);
  assert.equal(angleFleche(-20), 0);
});

test("nouveaux sujets : ceux dont l'identifiant n'était pas affiché", () => {
  const edition = { items: [{ id: "a" }, { id: "nouveau-1" }, { id: "b" }, { id: "nouveau-2" }] };
  assert.deepEqual(nouveauxSujets(["a", "b", "c"], edition).map((a) => a.id), ["nouveau-1", "nouveau-2"]);
  assert.equal(nouveauxSujets(["a", "nouveau-1", "b", "nouveau-2"], edition).length, 0);
});

// ---------- Mini-serveur ----------
const passage = (o) => ({ status: "completed", conclusion: "success", event: "schedule", created_at: "2026-12-26T08:50:00Z", ...o });

test("une seule recherche à la fois", () => {
  const d = decision([passage({ status: "in_progress" })]);
  assert.equal(d.lancer, false);
  assert.equal(d.raison, "en_cours");
});

test(`maximum ${MAX_PAR_JOUR} actualisations manuelles par jour (heure de Paris)`, () => {
  const maintenant = new Date("2026-12-26T20:00:00Z");
  const manuels = (n, jour = "2026-12-26") => Array.from({ length: n }, () => passage({ event: "workflow_dispatch", created_at: `${jour}T12:00:00Z` }));
  assert.equal(decision(manuels(MAX_PAR_JOUR - 1), maintenant).lancer, true);
  assert.equal(decision(manuels(MAX_PAR_JOUR), maintenant).raison, "limite");
  assert.equal(decision(manuels(MAX_PAR_JOUR, "2026-12-25"), maintenant).lancer, true); // ceux d'hier ne comptent pas
  assert.equal(decision([passage({}), passage({})], maintenant).lancer, true); // les passages automatiques ne comptent pas
});

test("résumé du dernier passage pour l'app", () => {
  assert.deepEqual(resumePassage(undefined), { etat: "aucun" });
  assert.equal(resumePassage(passage({ status: "queued" })).etat, "en_attente");
  assert.equal(resumePassage(passage({ conclusion: "failure" })).reussi, false);
});

const env = { ACCES: "code-secret", GITHUB_TOKEN: "jeton", DEPOT: "vallemaz/aurore", ORIGINES: "https://vallemaz.github.io" };
const demande = (methode, code = "code-secret") =>
  new Request("https://aurore-chat.example/actualiser", { method: methode, headers: { Authorization: `Bearer ${code}`, Origin: "https://vallemaz.github.io" } });

test("/actualiser : code obligatoire, lance le robot avec le mode actualisation", async (t) => {
  const appels = [];
  t.mock.method(globalThis, "fetch", async (url, o = {}) => {
    appels.push({ url: String(url), o });
    if (String(url).endsWith("/runs?per_page=20")) return Response.json({ workflow_runs: [passage({})] });
    if (String(url).endsWith("/dispatches")) return new Response(null, { status: 204 });
    return new Response("?", { status: 404 });
  });
  assert.equal((await worker.fetch(demande("POST", "faux"), env)).status, 401);
  assert.equal(appels.length, 0);

  const r = await worker.fetch(demande("POST"), env);
  assert.equal(r.status, 202);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://vallemaz.github.io");
  const envoi = appels.find((a) => a.url.endsWith("/dispatches"));
  assert.match(envoi.url, /repos\/vallemaz\/aurore\/actions\/workflows\/generation\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(envoi.o.body), { ref: "main", inputs: { actualisation: "true" } });
  assert.equal(envoi.o.headers.Authorization, "Bearer jeton");
});

test("/actualiser : rejoint la recherche en cours sans en relancer une", async (t) => {
  let lance = false;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).endsWith("/dispatches")) lance = true;
    return Response.json({ workflow_runs: [passage({ status: "in_progress" })] });
  });
  const r = await worker.fetch(demande("POST"), env);
  assert.deepEqual(await r.json(), { lance: false, etat: "en_cours", reussi: null, depuis: "2026-12-26T08:50:00Z" });
  assert.equal(lance, false);
});

test("/actualiser : sans clé GitHub, réponse claire", async () => {
  const r = await worker.fetch(demande("GET"), { ...env, GITHUB_TOKEN: "" });
  assert.equal(r.status, 503);
});

// ---------- Consignes ----------
test("réactualisation : Claude reçoit les sujets publiés avec leur identifiant", () => {
  const duJour = { generatedAt: "2026-12-26T08:52:00Z", items: [{ id: "ukraine-frappes", title: "Ukraine : frappes sur Kiev" }] };
  const s = sectionActualisation(duJour);
  assert.match(s, /publiée à 09 h 52/);
  assert.match(s, /ukraine-frappes : Ukraine : frappes sur Kiev/);
  assert.match(s, /même `id`/);
  assert.equal(sectionActualisation(null), "");
  const prefs = { version: 1, themes: ["psg"], custom: [] };
  assert.doesNotMatch(construireConsignes({ sortie: "s.json", prefs }), /Réactualisation/);
  assert.match(construireConsignes({ sortie: "s.json", prefs, editionDuJour: duJour }), /Réactualisation demandée/);
});
