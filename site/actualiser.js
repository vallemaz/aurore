// Réactualisation : en bas du fil, tirer vers le haut (au-delà de 90 px) puis relâcher lance une nouvelle recherche.
// La flèche tourne avec le geste ; pendant la recherche, le soleil s'anime ; à la fin, le nombre de nouveaux sujets s'affiche.
// Le rebond natif d'iOS est conservé : on ne bloque jamais le défilement, on mesure seulement le déplacement du doigt.

import { CHAT_URL } from "./config.js";
import { lireCode } from "./chat.js";

export const SEUIL_PX = 90;
const CLE = "aurore-actualisation";
const INTERVALLE_MS = 10_000;
const DUREE_MAX_MS = 20 * 60_000;
const DUREE_RESERVE_MS = 1200; // affichage de la réserve : le temps de voir le soleil, bien sous les 5 s

const $ = (id) => document.getElementById(id);

// « hidden » ne marche pas en JavaScript sur les dessins SVG : on passe par l'attribut (masqué par le CSS)
const montrer = (element, visible) => element.toggleAttribute("hidden", !visible);

/** Angle de la flèche (0 à 180°), proportionnel au geste */
export const angleFleche = (tirage) => Math.round(Math.min(Math.max(tirage, 0) / SEUIL_PX, 1) * 180);

/** Sujets de la nouvelle édition absents de l'ancienne (même identifiant = même sujet) */
export function nouveauxSujets(ancienIds, edition) {
  const anciens = new Set(ancienIds);
  return edition.items.filter((a) => !anciens.has(a.id));
}

const enBas = () => Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 2;

function lireEtat() {
  try {
    const e = JSON.parse(localStorage.getItem(CLE) || "null");
    return e && Date.now() - e.debut < DUREE_MAX_MS ? e : null;
  } catch {
    return null;
  }
}

function ecrireEtat(e) {
  try {
    if (e) localStorage.setItem(CLE, JSON.stringify(e));
    else localStorage.removeItem(CLE);
  } catch {
    /* stockage indisponible : la recherche continue tant que l'app reste ouverte */
  }
}

async function appelServeur(methode) {
  const r = await fetch(`${CHAT_URL}/actualiser`, { method: methode, headers: { Authorization: `Bearer ${lireCode()}` } });
  let donnees = {};
  try {
    donnees = await r.json();
  } catch {
    /* réponse illisible */
  }
  if (!r.ok) throw new Error(donnees.erreur || "Le serveur ne répond pas pour le moment.");
  return donnees;
}

/**
 * @param {object} o
 * @param {() => Promise<object|null>} o.lireIndex   renvoie editions/index.json (sans cache)
 * @param {() => Promise<object>} o.recharger         affiche la dernière édition et la renvoie
 * @param {() => string[]} o.idsAffiches              identifiants des actus affichées
 * @param {() => object[]|null} o.reserveDisponible   actus en réserve pas encore vues (ou null)
 * @param {() => object[]} o.revelerReserve           affiche la réserve et la renvoie
 */
export function initActualiser({ lireIndex, recharger, idsAffiches, reserveDisponible = () => null, revelerReserve = () => [] }) {
  const zone = $("actualiser");
  const fleche = $("actu-fleche");
  const soleil = $("actu-soleil");
  const texte = $("actu-texte");
  const lien = $("actu-lien");

  let depart = null; // position du doigt quand le bas du fil est atteint
  let tirage = 0;
  let enCours = false;

  const repos = (message = "Tire vers le haut pour actualiser") => {
    zone.classList.remove("pret", "recherche");
    montrer(fleche, true);
    montrer(soleil, false);
    fleche.style.transform = "rotate(0deg)";
    texte.textContent = message;
  };

  const afficherRecherche = () => {
    zone.classList.add("recherche");
    zone.classList.remove("pret");
    montrer(fleche, false);
    montrer(soleil, true);
    lien.hidden = true;
    texte.textContent = "Recherche en cours";
  };

  const terminer = (message, cible = null) => {
    enCours = false;
    ecrireEtat(null);
    repos(message);
    if (cible) {
      lien.hidden = false;
      lien.href = `#${cible}`;
      lien.textContent = "Voir";
    }
  };

  // ---------- Suivi de la recherche ----------
  async function suivre(etat) {
    enCours = true;
    afficherRecherche();
    while (Date.now() - etat.debut < DUREE_MAX_MS) {
      await new Promise((r) => setTimeout(r, INTERVALLE_MS));
      const index = await lireIndex().catch(() => null);
      const derniere = index?.editions?.[0];
      if (derniere && derniere.generatedAt !== etat.ancienne) {
        const edition = await recharger();
        const nouveaux = nouveauxSujets(etat.ids, edition);
        const n = nouveaux.length;
        return terminer(messageNouveaux(n), nouveaux[0]?.id ?? null);
      }
      // Le robot a-t-il échoué ?
      const passage = await appelServeur("GET").catch(() => null);
      if (passage?.etat === "termine" && passage.reussi === false && new Date(passage.depuis).getTime() > etat.debut - 120_000) {
        return terminer("La recherche a échoué. L'édition actuelle est conservée.");
      }
    }
    terminer("La recherche prend trop de temps. Réessaie plus tard.");
  }

  const messageNouveaux = (n) => (n === 0 ? "Aucun nouveau sujet pour le moment." : n === 1 ? "1 nouveau sujet" : `${n} nouveaux sujets`);

  async function lancer() {
    // 1re réactualisation : la réserve est déjà prête, il suffit de l'afficher (quelques instants)
    if (reserveDisponible()) {
      enCours = true;
      afficherRecherche();
      await new Promise((r) => setTimeout(r, DUREE_RESERVE_MS));
      const ajout = revelerReserve();
      return terminer(messageNouveaux(ajout.length), ajout[0]?.id ?? null);
    }
    // Sinon : vraie recherche par le robot (quelques minutes)
    if (!CHAT_URL) return repos("La réactualisation n'est pas encore branchée.");
    if (!lireCode()) return repos("Ajoute ton code d'accès dans ⚙️ Paramètres pour actualiser.");
    enCours = true;
    afficherRecherche();
    try {
      const index = await lireIndex();
      const etat = { debut: Date.now(), ancienne: index?.editions?.[0]?.generatedAt ?? null, ids: idsAffiches() };
      await appelServeur("POST");
      ecrireEtat(etat);
      await suivre(etat);
    } catch (e) {
      enCours = false;
      repos(e instanceof TypeError ? "Pas de connexion. Réessaie plus tard." : e.message);
    }
  }

  // ---------- Geste ----------
  window.addEventListener(
    "touchstart",
    (e) => {
      if (enCours || zone.offsetParent === null || e.touches.length !== 1) return;
      depart = enBas() ? e.touches[0].clientY : null;
      tirage = 0;
    },
    { passive: true }
  );

  window.addEventListener(
    "touchmove",
    (e) => {
      if (enCours || zone.offsetParent === null || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      if (depart === null) {
        if (enBas()) depart = y; // le bas est atteint pendant le geste
        return;
      }
      tirage = depart - y;
      if (tirage < 0) {
        // retour vers le bas : on repart de zéro
        if (!enBas()) depart = null;
        tirage = 0;
      }
      lien.hidden = true;
      fleche.style.transform = `rotate(${angleFleche(tirage)}deg)`;
      const pret = tirage >= SEUIL_PX;
      zone.classList.toggle("pret", pret);
      texte.textContent = pret ? "Relâche pour actualiser" : "Tire vers le haut pour actualiser";
    },
    { passive: true }
  );

  const fin = () => {
    if (enCours || depart === null) return;
    const declenche = tirage >= SEUIL_PX;
    depart = null;
    tirage = 0;
    if (declenche) lancer();
    else repos(); // en deçà de 90 px : rien ne se passe
  };
  window.addEventListener("touchend", fin, { passive: true });
  window.addEventListener("touchcancel", () => {
    depart = null;
    tirage = 0;
    if (!enCours) repos();
  });

  // Le lien « Voir » remonte jusqu'au premier nouveau sujet
  lien.addEventListener("click", (e) => {
    const cible = document.getElementById(lien.hash.slice(1));
    if (!cible) return;
    e.preventDefault();
    cible.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  });

  // Recherche déjà lancée avant la fermeture de l'app : on reprend le suivi
  const etat = lireEtat();
  if (etat) suivre(etat);
  else repos();
}
