import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const site = (f) => new URL(`../site/${f}`, import.meta.url);
const lire = (f) => readFileSync(site(f), "utf8");

// Largeur et hauteur d'une image PNG (lues dans son en-tête)
function taillePng(f) {
  const b = readFileSync(site(f));
  assert.equal(b.toString("ascii", 1, 4), "PNG", `${f} n'est pas un PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

const manifest = JSON.parse(lire("manifest.webmanifest"));

test("manifest : app autonome nommée Aurore, fond noir", () => {
  assert.equal(manifest.name, "Aurore");
  assert.equal(manifest.short_name, "Aurore");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.background_color, "#000000");
  assert.equal(manifest.theme_color, "#000000");
});

test("manifest : les icônes existent et ont la bonne taille", () => {
  for (const icone of manifest.icons) {
    assert.ok(existsSync(site(icone.src)), `${icone.src} manquant`);
    if (icone.type === "image/png") {
      const [l, h] = taillePng(icone.src);
      assert.equal(`${l}x${h}`, icone.sizes, `${icone.src} : taille réelle ${l}x${h}`);
    }
  }
  assert.ok(manifest.icons.some((i) => i.sizes === "192x192"));
  assert.ok(manifest.icons.some((i) => i.sizes === "512x512"));
});

test("icône écran d'accueil iPhone : 180 x 180", () => {
  assert.deepEqual(taillePng("icons/apple-touch-icon.png"), [180, 180]);
});

test("index.html déclare le manifest, l'icône iPhone et le titre", () => {
  const html = lire("index.html");
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon.png">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="Aurore">/);
});

test("le service worker est enregistré par l'app", () => {
  assert.match(lire("app.js"), /navigator\.serviceWorker\.register\("sw\.js"\)/);
});

test("service worker : tous les fichiers mis en mémoire existent", () => {
  const sw = lire("sw.js");
  const liste = sw.match(/const COQUILLE = \[([\s\S]*?)\];/)[1];
  const fichiers = [...liste.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((f) => f !== "./");
  assert.ok(fichiers.length > 5);
  for (const f of fichiers) assert.ok(existsSync(site(f)), `${f} est listé dans sw.js mais n'existe pas`);
});

test("service worker : chaque module JavaScript de l'app est mis en mémoire (sinon pas de hors connexion)", () => {
  const sw = lire("sw.js");
  const modules = new Set(["app.js"]);
  // Suit les import des modules pour trouver tous les fichiers nécessaires
  const aVisiter = ["app.js"];
  while (aVisiter.length) {
    const f = aVisiter.pop();
    for (const m of lire(f).matchAll(/from "\.\/([^"]+)"/g)) {
      if (!modules.has(m[1])) {
        modules.add(m[1]);
        aVisiter.push(m[1]);
      }
    }
  }
  for (const m of modules) assert.match(sw, new RegExp(`"${m.replace(".", "\\.")}"`), `${m} absent de la liste du service worker`);
});
