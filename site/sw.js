// Service worker d'Aurore : un petit programme qui tourne en arrière-plan sur l'iPhone.
// 1. Il garde l'app en mémoire : Aurore s'ouvre même sans réseau (dernière édition consultée).
// 2. Il reçoit les notifications « Actualités du jour » (étape 7).
//
// Stratégie « réseau d'abord » : on essaie toujours d'avoir la version la plus fraîche,
// et on se rabat sur la copie en mémoire seulement si le réseau ne répond pas.

const VERSION = "aurore-v10"; // à changer pour forcer le renouvellement complet de la mémoire
const DELAI_RESEAU_MS = 4000;

// Fichiers de l'app gardés en mémoire dès l'installation
const COQUILLE = [
  "./",
  "index.html",
  "app.js",
  "parametres.js",
  "claude-lien.js",
  "chat.js",
  "notifications.js",
  "actualiser.js",
  "themes.js",
  "ticket.js",
  "config.js",
  "video.js",
  "format.js",
  "style.css",
  "colors.css",
  "fonts/figtree.woff2",
  "fonts/fraunces.woff2",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(COQUILLE.map((f) => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cles) => Promise.all(cles.filter((c) => c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

// Réseau avec délai maximum, sinon copie en mémoire
async function reseauDabord(requete) {
  const cache = await caches.open(VERSION);
  try {
    const reponse = await Promise.race([
      fetch(requete),
      new Promise((_, rejeter) => setTimeout(() => rejeter(new Error("délai dépassé")), DELAI_RESEAU_MS)),
    ]);
    if (reponse.ok) cache.put(requete, reponse.clone());
    return reponse;
  } catch (e) {
    const copie = await cache.match(requete, { ignoreSearch: true });
    if (copie) return copie;
    // Page demandée hors connexion et jamais vue : on renvoie l'accueil
    if (requete.mode === "navigate") {
      const accueil = await cache.match("./");
      if (accueil) return accueil;
    }
    throw e;
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // On ne s'occupe que des fichiers d'Aurore (pas des images des journaux ni des vidéos)
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(reseauDabord(event.request));
});

// Notifications (étape 7). Sur iPhone, chaque notification reçue DOIT être affichée.
self.addEventListener("push", (event) => {
  let donnees = {};
  try {
    donnees = event.data ? event.data.json() : {};
  } catch {
    donnees = { body: event.data ? event.data.text() : "" };
  }
  const titre = typeof donnees.title === "string" ? donnees.title : "Daily News";
  event.waitUntil(
    self.registration.showNotification(titre, {
      body: typeof donnees.body === "string" ? donnees.body : "",
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: "aurore-edition", // une nouvelle notification remplace la précédente
      data: { url: "./" },
    })
  );
});

// Appui sur la notification : ouvre Aurore (ou la ramène au premier plan)
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
      for (const f of fenetres) {
        if ("focus" in f) {
          f.navigate?.(self.registration.scope).catch(() => {});
          return f.focus();
        }
      }
      return self.clients.openWindow(self.registration.scope);
    })
  );
});
