import { test } from "node:test";
import assert from "node:assert/strict";
import { extraireImage, ajouterImages, correspondance } from "../scripts/images.mjs";

test("lit la balise og:image", () => {
  const html = `<html><head><meta property="og:image" content="https://img.lemonde.fr/photo.jpg"></head></html>`;
  assert.equal(extraireImage(html, "https://www.lemonde.fr/article"), "https://img.lemonde.fr/photo.jpg");
});

test("accepte l'ordre inverse des attributs, les apostrophes et les entités", () => {
  const html = `<meta content='https://cdn.site.fr/a.jpg?w=1200&amp;h=630' property='og:image' />`;
  assert.equal(extraireImage(html, "https://site.fr/x"), "https://cdn.site.fr/a.jpg?w=1200&h=630");
});

test("se rabat sur twitter:image et résout les adresses relatives", () => {
  const html = `<meta name="twitter:image" content="/images/une.jpg">`;
  assert.equal(extraireImage(html, "https://www.lequipe.fr/Football/article"), "https://www.lequipe.fr/images/une.jpg");
});

test("ignore les logos et images par défaut", () => {
  assert.equal(extraireImage(`<meta property="og:image" content="https://asset.lemde.fr/medias/img/social-network/default.png">`, "https://lemonde.fr/"), null);
  assert.equal(extraireImage(`<meta property="og:image" content="https://site.fr/images/placeholder_ogimage.png">`, "https://site.fr/"), null);
  assert.equal(extraireImage(`<meta property="og:image" content="https://site.fr/logos/site.png">`, "https://site.fr/"), null);
});

test("refuse les adresses non https ou piégées", () => {
  assert.equal(extraireImage(`<meta property="og:image" content="http://site.fr/a.jpg">`, "http://site.fr/"), null);
  assert.equal(extraireImage(`<meta property="og:image" content="javascript:alert(1)">`, "https://site.fr/"), null);
  assert.equal(extraireImage(`<p>aucune image</p>`, "https://site.fr/"), null);
});

test("ajoute l'image de la première source qui en a une, avec crédit", async () => {
  const edition = {
    items: [
      {
        title: "Le Parlement adopte le budget 2027",
        sources: [
          { name: "Sans image", url: "https://a.fr/1" },
          { name: "Le Monde", url: "https://lemonde.fr/2" },
        ],
        image: { url: "https://invente.example/faux.jpg", credit: "Claude" }, // doit être remplacée
      },
      { title: "Autre sujet sans image", sources: [{ name: "Rien", url: "https://b.fr/3" }] },
    ],
  };
  const pages = {
    "https://a.fr/1": "<p>pas de meta</p>",
    "https://lemonde.fr/2": `<meta property="og:title" content="Le Parlement adopte définitivement le budget 2027"><meta property="og:image" content="https://img.lemonde.fr/vraie.jpg">`,
    "https://b.fr/3": "<p>rien</p>",
  };
  await ajouterImages(edition, {
    lire: async (u) => ({ html: pages[u], adresseFinale: u }),
    verifier: async () => true,
    lireWiki: async () => null,
  });
  assert.deepEqual(edition.items[0].image, { url: "https://img.lemonde.fr/vraie.jpg", credit: "Le Monde" });
  assert.equal(edition.items[1].image, undefined);
});

test("écarte l'image d'une page qui parle d'un autre sujet (page multi-sujets)", async () => {
  const edition = {
    items: [
      { title: "Boxe : le Français Cédric Doumbé met KO Jake Paul à Dubaï", sources: [
        { name: "France 24", url: "https://f24.fr/emission" },
        { name: "Hypebeast", url: "https://hb.com/doumbe" },
      ] },
    ],
  };
  const pages = {
    "https://f24.fr/emission": `<meta property="og:title" content="NBA : la revanche de Victor Wembanyama face aux Knicks"><meta property="og:image" content="https://f24.fr/wemby.jpg">`,
    "https://hb.com/doumbe": `<title>Cédric Doumbè met KO Jake Paul au sixième round</title><meta property="og:image" content="https://hb.com/doumbe.jpg">`,
  };
  await ajouterImages(edition, { lire: async (u) => ({ html: pages[u], adresseFinale: u }), verifier: async () => true, lireWiki: async () => null });
  assert.deepEqual(edition.items[0].image, { url: "https://hb.com/doumbe.jpg", credit: "Hypebeast" });
});

test("une même image ne sert jamais pour deux actus, et la réserve a aussi ses images", async () => {
  const page = `<meta property="og:title" content="Spurs : Wembanyama blessé à la cheville après la victoire contre les Knicks"><meta property="og:image" content="https://x.fr/meme.jpg">`;
  const edition = {
    items: [{ title: "Wembanyama blessé à la cheville", sources: [{ name: "A", url: "https://x.fr/1" }] }],
    reserve: [{ title: "Les Spurs battent les Knicks, Wembanyama brille", sources: [{ name: "A", url: "https://x.fr/1" }] }],
  };
  await ajouterImages(edition, { lire: async () => ({ html: page, adresseFinale: "https://x.fr/1" }), verifier: async () => true, lireWiki: async () => null });
  assert.equal(edition.items[0].image.url, "https://x.fr/meme.jpg");
  assert.equal(edition.reserve[0].image, undefined);
});

test("correspondance : accents et mots vides ignorés", () => {
  assert.ok(correspondance("Cédric Doumbé bat Jake Paul", "Doumbè contre Paul : le KO") >= 2);
  assert.equal(correspondance("Cédric Doumbé bat Jake Paul", "Wembanyama blessé"), -1);
});

test("source en anglais : acceptée grâce aux noms propres du texte de l'actu", () => {
  const texte = "La NASA prévoit une deuxième sortie dans l'espace pour réparer le système de refroidissement de l'ISS après l'échec du 24 décembre.";
  assert.ok(correspondance("ISS : une deuxième sortie spatiale prévue dimanche", "NASA plans second spacewalk after Christmas Eve repairs fall short", texte + " Spacewalk, repairs.") >= 0);
});

test("pages fourre-tout écartées : résultats du jour, journal du matin", () => {
  const texte = "Liverpool a été tenu en échec 1-1 sur la pelouse de Hull ce samedi 26 décembre 2026, un match marqué par la polémique.";
  assert.equal(correspondance("Premier League : Liverpool tenu en échec à Hull", "Résultat / score Match du 26 décembre 2026 - Foot Mercato", texte), -1);
  assert.equal(correspondance("Premier League : Liverpool tenu en échec à Hull", "Vidéo. L’info du jour | 27 décembre 2026 - Matin", texte), -1);
});

test("titres avec entités HTML décodées", async () => {
  const { extraireTitre } = await import("../scripts/images.mjs");
  assert.equal(extraireTitre('<meta property="og:title" content="Frappes isra&eacute;liennes&nbsp;: l&#x27;arm&#233;e">'), "Frappes israéliennes : l'armée");
});

test("toujours une image : autre article indiqué par Claude, puis Wikipédia", async () => {
  const edition = {
    items: [
      { title: "ISS : deuxième sortie spatiale pour réparer le refroidissement", summary: "", details: "",
        sources: [{ name: "Source", url: "https://s.fr/1" }],
        illustration: { pages: ["https://autre.fr/iss"], wikipedia: "Station spatiale internationale" } },
      { title: "Serbie : élection présidentielle ce dimanche", summary: "", details: "",
        sources: [{ name: "Bloquée", url: "https://b.fr/1" }],
        illustration: { wikipedia: "Élection présidentielle serbe" } },
    ],
  };
  const pages = {
    "https://s.fr/1": `<meta property="og:title" content="Résultats du jour"><meta property="og:image" content="https://s.fr/hors-sujet.jpg">`,
    "https://autre.fr/iss": `<meta property="og:title" content="ISS : la NASA prépare une deuxième sortie spatiale"><meta property="og:image" content="https://autre.fr/iss.jpg">`,
  };
  const wiki = async (u) => (u.includes("summary/%C3%89lection") ? { originalimage: { source: "https://upload.wikimedia.org/serbie.jpg" } } : null);
  await ajouterImages(edition, { lire: async (u) => (pages[u] ? { html: pages[u], adresseFinale: u } : null), verifier: async () => true, lireWiki: wiki });
  assert.deepEqual(edition.items[0].image, { url: "https://autre.fr/iss.jpg", credit: "autre.fr" });
  assert.deepEqual(edition.items[1].image, { url: "https://upload.wikimedia.org/serbie.jpg", credit: "Wikipédia" });
  assert.equal(edition.items[0].illustration, undefined); // jamais publié
});

test("secours Wikipédia par recherche quand rien d'autre n'est disponible", async () => {
  const edition = { items: [{ title: "Équateur : inondations meurtrières", summary: "", details: "", sources: [{ name: "X", url: "https://x.fr" }] }] };
  const wiki = async (u) => (u.includes("generator=search") ? { query: { pages: { 1: { index: 2, thumbnail: { source: "https://upload.wikimedia.org/b.jpg" } }, 2: { index: 1, thumbnail: { source: "https://upload.wikimedia.org/a.jpg" } } } } } : null);
  await ajouterImages(edition, { lire: async () => null, verifier: async () => true, lireWiki: wiki });
  assert.equal(edition.items[0].image.url, "https://upload.wikimedia.org/a.jpg");
});
