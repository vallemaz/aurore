import { test } from "node:test";
import assert from "node:assert/strict";
import { extraireImage, ajouterImages } from "../scripts/images.mjs";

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
        sources: [
          { name: "Sans image", url: "https://a.fr/1" },
          { name: "Le Monde", url: "https://lemonde.fr/2" },
        ],
        image: { url: "https://invente.example/faux.jpg", credit: "Claude" }, // doit être remplacée
      },
      { sources: [{ name: "Rien", url: "https://b.fr/3" }] },
    ],
  };
  const pages = {
    "https://a.fr/1": "<p>pas de meta</p>",
    "https://lemonde.fr/2": `<meta property="og:image" content="https://img.lemonde.fr/vraie.jpg">`,
    "https://b.fr/3": "<p>rien</p>",
  };
  await ajouterImages(edition, {
    lire: async (u) => ({ html: pages[u], adresseFinale: u }),
    verifier: async () => true,
  });
  assert.deepEqual(edition.items[0].image, { url: "https://img.lemonde.fr/vraie.jpg", credit: "Le Monde" });
  assert.equal(edition.items[1].image, undefined);
});
