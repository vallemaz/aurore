// Écran ⚙️ Paramètres : choix des centres d'intérêt, envoyés via un ticket GitHub.
// Aucun secret ici : l'app ouvre seulement une page GitHub pré-remplie, c'est toi qui valides.

import { CATALOGUE, MAX_PERSO, LONGUEUR_PERSO, MOTIF_PERSO, erreursPreferences } from "./themes.js";
import { corpsTicket } from "./ticket.js";
import { DEPOT, TITRE_TICKET } from "./config.js";
import { lireCode, enregistrerCode } from "./chat.js";

const $ = (id) => document.getElementById(id);

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

let perso = []; // thèmes écrits librement, en cours d'édition

function message(texte, erreur = false) {
  const m = $("param-message");
  m.textContent = texte;
  m.classList.toggle("erreur", erreur);
  m.hidden = !texte;
}

// Erreur affichée juste sous le champ de saisie, pour qu'elle se voie
function erreurAjout(texte) {
  const m = $("param-erreur-ajout");
  m.textContent = texte;
  m.hidden = !texte;
}

function afficherPerso() {
  const liste = $("param-perso");
  liste.replaceChildren();
  for (const [i, theme] of perso.entries()) {
    const puce = el("li", "puce");
    puce.append(el("span", "", theme));
    const retirer = el("button", "puce-retirer", "×");
    retirer.type = "button";
    retirer.setAttribute("aria-label", `Retirer ${theme}`);
    retirer.addEventListener("click", () => {
      perso.splice(i, 1);
      afficherPerso();
    });
    puce.append(retirer);
    liste.append(puce);
  }
  $("param-ajout").disabled = perso.length >= MAX_PERSO;
}

function ajouterPerso() {
  const champ = $("param-saisie");
  const texte = champ.value.trim().replace(/\s+/g, " ");
  if (!texte) return;
  if (texte.length < LONGUEUR_PERSO[0] || texte.length > LONGUEUR_PERSO[1]) {
    erreurAjout(`Un thème doit faire entre ${LONGUEUR_PERSO[0]} et ${LONGUEUR_PERSO[1]} caractères.`);
    return;
  }
  if (!MOTIF_PERSO.test(texte)) {
    const interdits = [...new Set([...texte].filter((c) => !MOTIF_PERSO.test(c)))].join(" ");
    erreurAjout(`Caractère non autorisé : ${interdits}. Utilise des lettres, des chiffres et une ponctuation simple.`);
    return;
  }
  if (perso.some((t) => t.toLowerCase() === texte.toLowerCase())) {
    erreurAjout("Ce thème est déjà dans ta liste.");
    return;
  }
  if (perso.length >= MAX_PERSO) {
    erreurAjout(`Maximum ${MAX_PERSO} thèmes libres.`);
    return;
  }
  perso.push(texte);
  champ.value = "";
  erreurAjout("");
  afficherPerso();
}

function choixActuels() {
  const themes = CATALOGUE.map((t) => t.id).filter((id) => $(`theme-${id}`).checked);
  return { themes, custom: [...perso] };
}

function enregistrer() {
  const choix = choixActuels();
  const erreurs = erreursPreferences({ version: 1, ...choix });
  if (erreurs.length > 0) {
    message(erreurs[0].charAt(0).toUpperCase() + erreurs[0].slice(1) + ".", true);
    return;
  }
  const adresse = new URL(`https://github.com/${DEPOT}/issues/new`);
  adresse.searchParams.set("title", TITRE_TICKET);
  adresse.searchParams.set("body", corpsTicket(choix));
  window.open(adresse.href, "_blank", "noopener,noreferrer");
  message("GitHub s'ouvre : appuie sur « Submit new issue » (ou « Create ») pour valider. Tes goûts seront pris en compte dès la prochaine édition.");
}

function ouvrir() {
  $("parametres").hidden = false;
  $("contenu").hidden = true;
  window.scrollTo(0, 0);
}

function fermer() {
  $("parametres").hidden = true;
  $("contenu").hidden = false;
  message("");
}

export async function initParametres() {
  // Cases à cocher du catalogue
  const grille = $("param-themes");
  for (const t of CATALOGUE) {
    const etiquette = el("label", "case");
    const caseACocher = document.createElement("input");
    caseACocher.type = "checkbox";
    caseACocher.id = `theme-${t.id}`;
    etiquette.append(caseACocher, el("span", "", t.libelle));
    grille.append(etiquette);
  }

  // Préférences actuelles (publiées avec le site)
  try {
    const r = await fetch("preferences.json", { cache: "no-cache" });
    const p = await r.json();
    for (const id of p.themes ?? []) {
      const c = document.getElementById(`theme-${id}`);
      if (c) c.checked = true;
    }
    perso = Array.isArray(p.custom) ? p.custom.filter((c) => typeof c === "string") : [];
    if (p.updatedAt) {
      const d = new Date(p.updatedAt);
      $("param-maj").textContent = `Dernière modification : ${d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" })}`;
    }
  } catch (e) {
    console.error(e);
  }
  afficherPerso();

  $("bouton-parametres").addEventListener("click", ouvrir);
  $("param-fermer").addEventListener("click", fermer);
  $("param-ajout").addEventListener("click", ajouterPerso);
  $("param-saisie").addEventListener("input", () => erreurAjout(""));
  $("param-saisie").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      ajouterPerso();
    }
  });
  $("param-enregistrer").addEventListener("click", enregistrer);

  // Code d'accès au chat (stocké sur l'appareil, jamais envoyé ailleurs qu'au mini-serveur du chat)
  const etatCode = () => {
    $("param-code-etat").textContent = lireCode() ? "✓ Code enregistré sur cet appareil." : "Aucun code enregistré.";
  };
  etatCode();
  $("param-code-ok").addEventListener("click", () => {
    const code = $("param-code").value.trim();
    if (!code && !lireCode()) return;
    enregistrerCode(code);
    $("param-code").value = "";
    etatCode();
  });
}
