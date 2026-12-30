// Aurore : affichage du fil d'actualité, façon réseau social.
// Règle de sécurité : tous les textes sont insérés avec textContent, jamais avec innerHTML,
// pour qu'aucun texte venant d'une édition ne soit interprété comme du HTML.

import { lecteurVideo } from "./video.js";
import { initParametres } from "./parametres.js";
import { blocChat } from "./chat.js";
import { initNotifications } from "./notifications.js";
import { initActualiser } from "./actualiser.js";
import { aujourdhuiParis, titreJour, libelleCourt, horodatageCourt, dateHeure } from "./format.js";

// Nom affiché et couleur du petit trait (une des quatre couleurs du soleil, voir colors.css)
const THEMES = {
  international: ["International", "jaune"],
  sport: ["Sport", "orange"],
  politique: ["Politique", "rouge"],
  economie: ["Économie", "creme"],
  societe: ["Société", "rouge"],
  sciences: ["Sciences", "creme"],
  tech: ["Tech", "jaune"],
  culture: ["Culture", "orange"],
  autre: ["À la une", "jaune"],
};

const $ = (id) => document.getElementById(id);

// Crée un élément avec une classe et un texte (jamais de HTML)
function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

// Adresse https sûre, ou null
function urlSure(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

// Lien externe sûr : https uniquement, ouvert dans un nouvel onglet
function lienExterne(url, classe) {
  const u = urlSure(url);
  const a = el(u ? "a" : "span", classe);
  if (u) {
    a.href = u.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  return a;
}

async function lireJson(chemin) {
  const r = await fetch(chemin, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${chemin} : ${r.status}`);
  return r.json();
}

function afficherBandeau(texte) {
  const b = $("bandeau");
  b.textContent = texte;
  b.hidden = false;
}

function blocImage(image, titre) {
  const u = urlSure(image.url);
  if (!u) return null;
  const figure = el("figure", "media");
  const img = document.createElement("img");
  img.src = u.href;
  img.alt = titre;
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer"; // évite le blocage par certains sites et ne révèle pas d'où tu viens
  img.addEventListener("error", () => figure.remove()); // image indisponible : on la retire
  figure.append(img, el("figcaption", "", `Image : ${image.credit}`));
  return figure;
}

function blocVideo(video) {
  const bloc = el("div", "media");
  // externe : le propriétaire de la vidéo interdit sa lecture hors de YouTube → bouton qui ouvre YouTube
  const lecteur = video.externe ? null : lecteurVideo(video.url);

  const contenuVignette = (vignette, texteAction) => {
    vignette.append(el("span", "lecture", "▶"), el("span", "", video.title), el("span", "video-lien", texteAction));
  };

  if (lecteur) {
    // Le lecteur n'est chargé qu'après un appui : économise batterie et données,
    // et les sites vidéo ne te pistent pas tant que tu ne lances rien.
    const vignette = el("button", "video-vignette");
    vignette.type = "button";
    contenuVignette(vignette, "Appuie pour lire");
    vignette.addEventListener("click", () => {
      const cadre = el("div", lecteur.vertical ? "video-cadre vertical" : "video-cadre");
      const iframe = document.createElement("iframe");
      iframe.src = lecteur.src;
      iframe.title = video.title;
      iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups");
      cadre.append(iframe);
      vignette.replaceWith(cadre);
    });
    bloc.append(vignette);
    // Lien direct en secours, toujours proposé
    const secours = lienExterne(video.url, "video-lien");
    secours.textContent = "Ouvrir la vidéo sur le site d'origine ↗";
    bloc.append(secours);
  } else {
    // Site non intégrable : la vignette ouvre la vidéo sur son site
    const vignette = lienExterne(video.url, "video-vignette");
    const resume = /^(résumé|temps forts)/i.test(video.title);
    contenuVignette(vignette, video.externe ? `Voir ${resume ? "le résumé" : "la vidéo"} sur YouTube ↗` : "Ouvrir sur le site d'origine ↗");
    bloc.append(vignette);
  }
  return bloc;
}

// Bouton d'action qui déplie / replie un bloc
function boutonDepliant(icone, texteFerme, texteOuvert, cible, classe = "action") {
  const b = el("button", classe);
  b.type = "button";
  const libelle = el("span", "", texteFerme);
  if (icone) b.append(el("span", "icone", icone));
  b.append(libelle);
  b.setAttribute("aria-expanded", "false");
  b.setAttribute("aria-controls", cible.id);
  b.addEventListener("click", () => {
    cible.hidden = !cible.hidden;
    libelle.textContent = cible.hidden ? texteFerme : texteOuvert;
    b.setAttribute("aria-expanded", String(!cible.hidden));
  });
  return b;
}

function carteActu(actu, date) {
  const [nomTheme, couleur] = THEMES[actu.category] ?? THEMES.autre;
  const li = el("li", "post");
  li.id = actu.id;

  const corps = el("div", "corps");
  const meta = el("div", "meta");
  const quand = el("time", "", horodatageCourt(actu.publishedAt));
  quand.dateTime = actu.publishedAt;
  quand.title = dateHeure(actu.publishedAt);
  meta.append(el("span", `theme theme-${couleur}`, nomTheme), el("span", "", "·"), quand);
  corps.append(meta);

  corps.append(el("h2", "post-titre", actu.title));
  corps.append(el("p", "post-resume", actu.summary));

  if (actu.video) corps.append(blocVideo(actu.video));
  else if (actu.image) {
    const image = blocImage(actu.image, actu.title);
    if (image) corps.append(image);
  }

  // Développement, préparé à l'avance
  const dev = el("div", "developpement");
  dev.id = `dev-${actu.id}`;
  dev.hidden = true;
  for (const paragraphe of actu.details.split(/\n\s*\n/)) {
    if (paragraphe.trim()) dev.append(el("p", "", paragraphe.trim()));
  }
  // Pour aller plus loin : chat avec l'IA sur cette actu, sans quitter l'app
  dev.append(blocChat(actu, date));

  // Liste des sources
  const sources = el("ul", "liste-sources");
  sources.id = `src-${actu.id}`;
  sources.hidden = true;
  for (const s of actu.sources) {
    const li2 = el("li");
    const a = lienExterne(s.url);
    a.append(el("strong", "", s.name));
    const u = urlSure(s.url);
    if (u) a.append(" ", el("span", "domaine", `${u.hostname.replace(/^www\./, "")} ↗`));
    li2.append(a);
    sources.append(li2);
  }

  const n = actu.sources.length;
  const actions = el("div", "actions");
  actions.append(
    boutonDepliant(null, "Développer", "Réduire", dev, "action developper"),
    boutonDepliant(null, n > 1 ? `${n} sources` : "1 source", "Masquer", sources)
  );

  corps.append(actions, dev, sources);
  li.append(corps);
  return li;
}

// ---------- Réserve : 3 actus gardées de côté, révélées à la première réactualisation ----------
const CLE_RESERVE = "aurore-reserve-vue"; // generatedAt des éditions dont la réserve a été révélée
let editionAffichee = null;
let estLaDerniere = false;

function reservesVues() {
  try {
    return JSON.parse(localStorage.getItem(CLE_RESERVE) || "[]");
  } catch {
    return [];
  }
}

function marquerReserveVue(edition) {
  try {
    localStorage.setItem(CLE_RESERVE, JSON.stringify([edition.generatedAt, ...reservesVues()].slice(0, 20)));
  } catch {
    /* stockage indisponible : la réserve restera affichée jusqu'à la fermeture */
  }
}

const RESERVE_MIN = 3;

/** Actus de la réserve encore à découvrir pour l'édition affichée (la plus récente), sinon null */
function reserveDisponible() {
  const r = editionAffichee?.reserve;
  // Moins de 3 actus en réserve : pas d'intérêt, on lance directement une vraie recherche
  if (!estLaDerniere || !(r?.length >= RESERVE_MIN) || reservesVues().includes(editionAffichee.generatedAt)) return null;
  return r;
}

/** Affiche la réserve à la suite du fil et renvoie ses actus */
function revelerReserve() {
  const r = reserveDisponible();
  if (!r) return [];
  marquerReserveVue(editionAffichee);
  for (const actu of r) $("fil").append(carteActu(actu, editionAffichee.date));
  return r;
}

async function afficherEdition(jour, index) {
  const fil = $("fil");
  fil.replaceChildren();
  $("bandeau").hidden = true;
  $("chargement").hidden = false;

  try {
    const edition = await lireJson(`editions/${jour}.json`);
    const duJour = edition.date === aujourdhuiParis();
    const plusRecente = index.editions[0]?.date === edition.date;

    if (plusRecente && !duJour) {
      afficherBandeau("L'édition d'aujourd'hui n'est pas encore disponible. Voici la plus récente.");
    } else if (!plusRecente) {
      afficherBandeau(`Archive : édition du ${titreJour(edition.date).toLowerCase()}.`);
    }

    editionAffichee = edition;
    estLaDerniere = plusRecente;
    const reserveVue = edition.reserve?.length && reservesVues().includes(edition.generatedAt);
    for (const actu of [...edition.items, ...(reserveVue ? edition.reserve : [])]) fil.append(carteActu(actu, edition.date));
    document.title = `Aurore · ${titreJour(edition.date)}`;
    $("actualiser").hidden = false;
    return edition;
  } catch (e) {
    console.error(e);
    afficherBandeau("Impossible de charger cette édition. Vérifie ta connexion puis réessaie.");
  } finally {
    $("chargement").hidden = true;
  }
}

let indexCourant = null;

// Menu des archives (14 derniers jours)
function remplirChoix(index) {
  const choix = $("choix-edition");
  choix.replaceChildren();
  for (const e of index.editions) {
    const option = el("option", "", libelleCourt(e.date));
    option.value = e.date;
    choix.append(option);
  }
}

// Après une réactualisation : recharge la liste et affiche la dernière édition
async function rechargerDerniere() {
  const index = await lireJson("editions/index.json");
  indexCourant.editions = index.editions;
  remplirChoix(index);
  const jour = index.editions[0].date;
  $("choix-edition").value = jour;
  history.replaceState(null, "", location.pathname);
  return afficherEdition(jour, indexCourant);
}

async function demarrer() {
  let index;
  try {
    index = await lireJson("editions/index.json");
  } catch (e) {
    console.error(e);
  }
  if (!index?.editions?.length) {
    $("chargement").hidden = true;
    afficherBandeau("Aucune édition disponible pour le moment.");
    return;
  }
  indexCourant = index;
  const choix = $("choix-edition");
  remplirChoix(index);

  // L'adresse peut viser une archive : …/#2026-12-24
  const demande = location.hash.slice(1);
  const jour = index.editions.some((e) => e.date === demande) ? demande : index.editions[0].date;
  choix.value = jour;

  choix.addEventListener("change", () => {
    const j = choix.value;
    history.replaceState(null, "", j === index.editions[0].date ? location.pathname : `#${j}`);
    window.scrollTo(0, 0);
    afficherEdition(j, index);
  });

  await afficherEdition(jour, index);
}

// Service worker : app disponible hors connexion, et réception des notifications
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch((e) => console.error("Service worker :", e));
}

// Animation d'ouverture : retirée dès qu'elle est finie, ou au premier appui
const ouverture = $("ouverture");
if (ouverture) {
  const retirer = () => ouverture.remove();
  ouverture.addEventListener("animationend", (e) => e.target === ouverture && retirer());
  ouverture.addEventListener("click", retirer);
  setTimeout(retirer, 2100); // garde-fou : jamais plus de 2 s
}

initParametres();
initNotifications();
initActualiser({
  lireIndex: () => lireJson("editions/index.json"),
  recharger: rechargerDerniere,
  reserveDisponible,
  revelerReserve,
  idsAffiches: () => [...document.querySelectorAll("#fil > .post")].map((li) => li.id),
});
demarrer();
