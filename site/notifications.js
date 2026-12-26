// Bouton « Activer les notifications » (⚙️ Paramètres).
// Sur iPhone, les notifications web ne marchent que si Aurore est ouverte depuis l'écran d'accueil,
// et la demande d'autorisation doit suivre un appui sur un bouton.

import { VAPID_PUBLIC_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);

// Clé publique (texte base64url) → octets attendus par le navigateur
export function cleEnOctets(base64url) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

const estInstallee = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

const estPrise = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function etat(texte) {
  $("notif-etat").textContent = texte;
}

function afficherAbonnement(abonnement) {
  const texte = JSON.stringify(abonnement);
  $("notif-texte").value = texte;
  $("notif-resultat").hidden = false;
}

async function activer() {
  if (!estPrise()) {
    etat("Ce navigateur ne gère pas les notifications web.");
    return;
  }
  if (!estInstallee()) {
    etat("Sur iPhone : ajoute d'abord Aurore à l'écran d'accueil (Partager → « Sur l'écran d'accueil »), puis ouvre-la depuis son icône et réessaie.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    etat("Notifications refusées. Pour les autoriser : Réglages de l'iPhone → Notifications → Aurore.");
    return;
  }
  try {
    const sw = await navigator.serviceWorker.ready;
    let abonnement = await sw.pushManager.getSubscription();
    if (!abonnement) {
      abonnement = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(VAPID_PUBLIC_KEY) });
    }
    afficherAbonnement(abonnement);
    etat("✓ Notifications autorisées. Dernière étape : copie le texte ci-dessous et enregistre-le dans GitHub.");
  } catch (e) {
    console.error(e);
    etat("L'abonnement a échoué. Ferme complètement Aurore, rouvre-la et réessaie.");
  }
}

async function copier() {
  const texte = $("notif-texte").value;
  try {
    await navigator.clipboard.writeText(texte);
    $("notif-copier").textContent = "Copié ✓";
  } catch {
    // Secours : sélectionner le texte pour une copie manuelle
    $("notif-texte").select();
    $("notif-copier").textContent = "Sélectionné : fais Copier";
  }
  setTimeout(() => ($("notif-copier").textContent = "Copier"), 3000);
}

export async function initNotifications() {
  $("notif-activer").addEventListener("click", activer);
  $("notif-copier").addEventListener("click", copier);

  // État actuel, sans rien demander
  if (!estPrise()) return etat("Notifications non disponibles sur ce navigateur.");
  if (Notification.permission === "granted") {
    try {
      const sw = await navigator.serviceWorker.ready;
      const abonnement = await sw.pushManager.getSubscription();
      if (abonnement) {
        afficherAbonnement(abonnement);
        return etat("✓ Notifications activées sur cet appareil.");
      }
    } catch {
      /* on laisse le bouton disponible */
    }
  }
  etat(estInstallee() ? "Notifications pas encore activées." : "Ouvre Aurore depuis l'écran d'accueil pour activer les notifications.");
}
