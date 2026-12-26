// Chat sous chaque actu : tu poses une question, l'IA répond mot à mot, sans quitter Aurore.
// Les réponses sont affichées comme du texte (textContent), jamais comme du HTML.

import { CHAT_URL } from "./config.js";
import { lienApprofondir } from "./claude-lien.js";

const CLE_CODE = "aurore-code-chat";
const MAX_MESSAGES = 12; // doit correspondre au mini-serveur (worker/src/logique.js)
const MAX_QUESTION = 1000;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

export function lireCode() {
  try {
    return localStorage.getItem(CLE_CODE) || "";
  } catch {
    return "";
  }
}

export function enregistrerCode(code) {
  try {
    if (code) localStorage.setItem(CLE_CODE, code);
    else localStorage.removeItem(CLE_CODE);
    return true;
  } catch {
    return false;
  }
}

// Affiche un texte en paragraphes (en retirant le gras Markdown éventuel)
function remplirTexte(conteneur, texte) {
  conteneur.replaceChildren();
  for (const p of texte.replace(/\*\*/g, "").split(/\n\s*\n/)) {
    if (p.trim()) conteneur.append(el("p", "", p.trim()));
  }
}

/** Lit le flux du mini-serveur : data: {"t":"…"} … data: {"fin":true} */
export async function lireFlux(reponse, surMorceau) {
  const lecteur = reponse.body.getReader();
  const decodeur = new TextDecoder();
  let reste = "";
  let complet = "";
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    reste += decodeur.decode(value, { stream: true });
    const evenements = reste.split("\n\n");
    reste = evenements.pop();
    for (const ev of evenements) {
      const ligne = ev.split("\n").find((l) => l.startsWith("data:"));
      if (!ligne) continue;
      try {
        const d = JSON.parse(ligne.slice(5).trim());
        if (typeof d.t === "string") {
          complet += d.t;
          surMorceau(complet);
        }
      } catch {
        /* événement illisible : ignoré */
      }
    }
  }
  return complet;
}

/** Bloc de chat pour une actu */
export function blocChat(actu, date) {
  const bloc = el("section", "chat");
  bloc.setAttribute("aria-label", "Poser une question sur cette actu");
  const bandeau = el("div", "chat-soleil");
  bandeau.setAttribute("aria-hidden", "true");
  bloc.append(bandeau, el("h3", "chat-titre", "Des questions"));

  const fil = el("div", "chat-fil");
  fil.setAttribute("aria-live", "polite");
  const etat = el("p", "chat-etat");
  etat.hidden = true;

  const formulaire = el("form", "chat-saisie");
  const champ = document.createElement("textarea");
  champ.rows = 1;
  champ.maxLength = MAX_QUESTION;
  champ.placeholder = "Pose ta question…";
  champ.setAttribute("aria-label", "Ta question");
  champ.enterKeyHint = "send";
  const envoyer = el("button", "chat-envoyer", "↑");
  envoyer.type = "submit";
  envoyer.setAttribute("aria-label", "Envoyer");
  formulaire.append(champ, envoyer);

  // Secours : la même actu dans Claude
  const secours = el("a", "chat-secours", "ou approfondir dans l'app Claude ↗");
  secours.href = lienApprofondir(actu);
  secours.target = "_blank";
  secours.rel = "noopener noreferrer";

  bloc.append(fil, etat, formulaire, secours);

  const historique = [];
  let enCours = false;

  const afficherEtat = (texte) => {
    etat.textContent = texte;
    etat.hidden = !texte;
  };

  // La zone de saisie s'agrandit avec le texte
  champ.addEventListener("input", () => {
    champ.style.height = "auto";
    champ.style.height = `${Math.min(champ.scrollHeight, 160)}px`;
  });
  champ.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      formulaire.requestSubmit();
    }
  });

  formulaire.addEventListener("submit", async (e) => {
    e.preventDefault();
    const question = champ.value.trim();
    if (!question || enCours) return;

    if (!CHAT_URL) return afficherEtat("Le chat n'est pas encore branché (étape de mise en ligne).");
    const code = lireCode();
    if (!code) return afficherEtat("Ajoute ton code d'accès au chat dans ⚙️ Paramètres.");
    if (historique.length >= MAX_MESSAGES - 1) return afficherEtat("Conversation pleine : recharge la page pour en commencer une nouvelle.");

    afficherEtat("");
    enCours = true;
    envoyer.disabled = true;
    champ.value = "";
    champ.style.height = "auto";

    fil.append(el("div", "bulle bulle-moi", question));
    const reponse = el("div", "bulle bulle-ia");
    reponse.append(el("p", "chat-reflexion", "Réflexion…"));
    fil.append(reponse);
    historique.push({ role: "user", content: question });

    try {
      const r = await fetch(`${CHAT_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${code}` },
        body: JSON.stringify({ date, id: actu.id, messages: historique }),
      });
      if (!r.ok) {
        let message = "Le chat ne répond pas pour le moment.";
        try {
          message = (await r.json()).erreur || message;
        } catch {
          /* réponse non lisible */
        }
        throw new Error(message);
      }
      const texte = await lireFlux(r, (partiel) => remplirTexte(reponse, partiel));
      if (!texte.trim()) throw new Error("Réponse vide, réessaie.");
      historique.push({ role: "assistant", content: texte.slice(0, 4000) });
    } catch (err) {
      historique.pop(); // la question sans réponse est retirée : tu peux la reposer
      reponse.classList.add("bulle-erreur");
      reponse.replaceChildren(el("p", "", err instanceof TypeError ? "Pas de connexion au chat. Vérifie ton réseau." : err.message));
    } finally {
      enCours = false;
      envoyer.disabled = false;
    }
  });

  return bloc;
}
