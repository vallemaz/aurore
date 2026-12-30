import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateEdition, dateAParis } from "../scripts/validate.mjs";

const exemple = JSON.parse(readFileSync(new URL("../data/exemple.json", import.meta.url), "utf8"));

// Copie modifiable de l'exemple pour chaque test
const copie = () => structuredClone(exemple);

// Vérifie qu'au moins une erreur contient le texte attendu
function refuse(edition, texte) {
  const erreurs = validateEdition(edition);
  assert.ok(
    erreurs.some((e) => e.includes(texte)),
    `Erreur attendue contenant "${texte}", reçu : ${JSON.stringify(erreurs)}`
  );
}

test("l'édition d'exemple est valide", () => {
  assert.deepEqual(validateEdition(exemple), []);
});

test("refuse autre chose qu'un objet", () => {
  refuse(null, "objet JSON");
  refuse([], "objet JSON");
});

test("accepte moins de 10 actus les jours calmes", () => {
  const e = copie();
  e.items = e.items.slice(0, 3);
  assert.deepEqual(validateEdition(e), []);
});

test("refuse une édition vide ou de plus de 10 actus", () => {
  const e = copie();
  e.items = [];
  refuse(e, "aucune actu");
  const f = copie();
  f.items.push({ ...structuredClone(f.items[9]), id: "exemple-11", rank: 11 });
  refuse(f, "11 actus (maximum 10)");
});

test("refuse un classement dans le désordre", () => {
  const e = copie();
  [e.items[0], e.items[1]] = [e.items[1], e.items[0]];
  refuse(e, '"rank" doit valoir 1');
});

test("refuse un titre vide ou trop long", () => {
  const e = copie();
  e.items[2].title = "";
  refuse(e, "titre : texte manquant");
  e.items[2].title = "x".repeat(200);
  refuse(e, "titre : 200 caractères");
});

test("refuse une actu sans source", () => {
  const e = copie();
  e.items[1].sources = [];
  refuse(e, "au moins une source");
});

test("refuse une adresse non https (dont javascript:)", () => {
  const e = copie();
  e.items[1].sources[0].url = "javascript:alert(1)";
  refuse(e, "adresse https valide");
  e.items[1].sources[0].url = "http://exemple.fr/article";
  refuse(e, "adresse https valide");
});

test("sujet sensible : exige deux sources de sites différents", () => {
  const e = copie();
  e.items[0].sources = [
    { name: "Le Site", url: "https://www.lesite.fr/a" },
    { name: "Le Site (bis)", url: "https://lesite.fr/b" },
  ];
  refuse(e, "deux sources de sites différents");
});

test("refuse une actu trop ancienne ou dans le futur", () => {
  const e = copie();
  e.items[3].publishedAt = "2026-12-20T10:00:00+01:00";
  refuse(e, "plus de 48 h");
  e.items[3].publishedAt = "2026-12-26T10:00:00+01:00";
  refuse(e, "dans le futur");
});

test("refuse une date sans fuseau horaire", () => {
  const e = copie();
  e.items[3].publishedAt = "2026-12-25T07:00:00";
  refuse(e, "date ISO avec fuseau");
});

test("refuse une date d'édition qui ne correspond pas à Paris", () => {
  const e = copie();
  e.date = "2026-12-24";
  refuse(e, "ne correspond pas au jour de génération");
});

test("refuse les champs inconnus", () => {
  const e = copie();
  e.items[0].html = "<b>piège</b>";
  refuse(e, 'champ inconnu "html"');
});

test("refuse un thème inconnu ou manquant", () => {
  const e = copie();
  e.items[0].category = "people";
  refuse(e, '"category" doit être');
  delete e.items[0].category;
  refuse(e, '"category" doit être');
});

test("refuse les id en double", () => {
  const e = copie();
  e.items[1].id = e.items[0].id;
  refuse(e, "en double");
});

test("vidéo : accepte n'importe quel site https, refuse le reste", () => {
  const e = copie();
  e.items[4].video = { url: "https://www.dailymotion.com/video/x123", title: "Résumé du match" };
  assert.deepEqual(validateEdition(e), []);
  e.items[4].video.externe = true;
  assert.deepEqual(validateEdition(e), []);
  e.items[4].video.externe = "oui";
  assert.equal(validateEdition(e).length, 1);
  delete e.items[4].video.externe;
  e.items[4].video.url = "ftp://exemple.fr/video";
  refuse(e, "vidéo : \"url\" doit être une adresse https valide");
});

test("dateAParis gère l'heure d'hiver et d'été", () => {
  // 23 h 30 UTC = 0 h 30 le lendemain à Paris en hiver (UTC+1)
  assert.equal(dateAParis(new Date("2026-12-31T23:30:00Z")), "2027-01-01");
  // 22 h 30 UTC = 0 h 30 le lendemain à Paris en été (UTC+2)
  assert.equal(dateAParis(new Date("2026-07-14T22:30:00Z")), "2026-07-15");
});
