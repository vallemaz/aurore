// Envoie une notification à ton iPhone.
//   node scripts/notify.mjs edition        → « Daily News » + le titre de l'actu n°1 (variable TITRES, liste JSON)
//   node scripts/notify.mjs actualisation  → fin d'une réactualisation : nombre de nouveaux sujets (TITRES = leurs titres)
//   node scripts/notify.mjs echec-actualisation → la réactualisation a échoué
//   node scripts/notify.mjs echec     → alerte : l'édition du matin n'a pas pu être préparée
//   node scripts/notify.mjs test      → notification de test
// Secrets lus dans les variables d'environnement : VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTION (ton téléphone)
// et PUSH_SUBSCRIPTION_2 (facultatif : un 2e téléphone, prévenu seulement pour l'édition du matin).
// Rien de secret n'est jamais affiché dans les journaux.

import webpush from "web-push";
import { fileURLToPath } from "node:url";
import { VAPID_PUBLIC_KEY } from "../site/config.js";

const CONTACT = "https://vallemaz.github.io/aurore"; // identifie l'expéditeur auprès d'Apple (pas d'e-mail)
const MAX_TITRE = 110;

const raccourcir = (t) => (t.length > MAX_TITRE ? `${t.slice(0, MAX_TITRE - 1).trimEnd()}…` : t);

/** Contenu de la notification selon le type */
export function contenu(type, titres = []) {
  if (type === "edition") {
    const premiere = titres.find((t) => typeof t === "string" && t.trim());
    return {
      title: "Daily News",
      body: premiere ? raccourcir(premiere.trim()) : "Ton édition du jour est prête.",
    };
  }
  if (type === "actualisation") {
    const nouveaux = titres.filter((t) => typeof t === "string" && t.trim()).map((t) => raccourcir(t.trim()));
    const n = nouveaux.length;
    return {
      title: "Daily News",
      body: n === 0 ? "Recherche terminée : aucun nouveau sujet pour le moment." : n === 1 ? `1 nouveau sujet : ${nouveaux[0]}` : `${n} nouveaux sujets, dont : ${nouveaux[0]}`,
    };
  }
  if (type === "echec-actualisation") {
    return { title: "Daily News", body: "⚠️ La recherche n'a pas abouti. L'édition actuelle est conservée." };
  }
  if (type === "echec") {
    return {
      title: "Daily News",
      body: "⚠️ L'édition de ce matin n'a pas pu être préparée. L'édition précédente reste affichée.",
    };
  }
  if (type === "test") {
    return { title: "Daily News", body: "✅ Test réussi : les notifications d'Aurore fonctionnent." };
  }
  throw new Error(`type de notification inconnu : ${type}`);
}

/** Vérifie l'abonnement collé dans les secrets, sans jamais l'afficher */
export function lireAbonnement(texte, nom = "PUSH_SUBSCRIPTION") {
  let a;
  try {
    a = JSON.parse(texte);
  } catch {
    throw new Error(`${nom} n'est pas un JSON valide (recopie-le depuis ⚙️ Paramètres)`);
  }
  let url;
  try {
    url = new URL(a.endpoint);
  } catch {
    throw new Error(`${nom} : adresse « endpoint » manquante ou invalide`);
  }
  if (url.protocol !== "https:") throw new Error(`${nom} : l'adresse doit être en https`);
  if (!a.keys?.p256dh || !a.keys?.auth) throw new Error(`${nom} : clés « p256dh » ou « auth » manquantes`);
  return { endpoint: a.endpoint, keys: { p256dh: a.keys.p256dh, auth: a.keys.auth } };
}

async function principal() {
  const type = process.argv[2];
  const { VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTION, TITRES } = process.env;

  if (!VAPID_PRIVATE_KEY || !PUSH_SUBSCRIPTION) {
    console.log("ℹ️  Notifications pas encore configurées (secret VAPID_PRIVATE_KEY ou PUSH_SUBSCRIPTION absent) : rien n'est envoyé.");
    return;
  }

  let titres = [];
  if (TITRES) {
    try {
      titres = JSON.parse(TITRES);
    } catch {
      titres = [];
    }
  }

  webpush.setVapidDetails(CONTACT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const envoyer = (abonnement, message) =>
    webpush.sendNotification(abonnement, message, {
      TTL: 6 * 3600, // si le téléphone est éteint, la notification attend jusqu'à 6 h
      urgency: "high",
      topic: "aurore",
    });
  await notifier(type, contenu(type, titres), { principal: PUSH_SUBSCRIPTION, invite: process.env.PUSH_SUBSCRIPTION_2 }, envoyer);
}

// Le 2e téléphone ne reçoit que l'édition du matin (et le test) : ni les réactualisations, ni les alertes de panne
const TYPES_INVITE = ["edition", "test"];

/**
 * Envoie le message aux téléphones concernés. Un problème sur le 2e téléphone est signalé dans le journal,
 * mais ne bloque jamais le tien ; un problème sur le tien fait échouer l'étape, comme avant.
 */
export async function notifier(type, message, { principal, invite }, envoyer) {
  const texte = JSON.stringify(message);
  const un = async (secret, nom) => {
    const abonnement = lireAbonnement(secret, nom);
    try {
      await envoyer(abonnement, texte);
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        throw new Error(`Abonnement expiré : réactive les notifications dans ⚙️ Paramètres et recopie le nouveau texte dans le secret ${nom}.`);
      }
      throw new Error(`Envoi refusé par le service de notification (code ${e.statusCode ?? "inconnu"})`);
    }
    console.log(`✅ Notification (${type}) envoyée (${nom}, service : ${new URL(abonnement.endpoint).hostname})`);
  };
  const envois = [un(principal, "PUSH_SUBSCRIPTION")];
  if (invite && TYPES_INVITE.includes(type)) {
    envois.push(un(invite, "PUSH_SUBSCRIPTION_2").catch((e) => console.warn(`::warning::2e téléphone non prévenu. ${e.message}`)));
  }
  const [resultat] = await Promise.allSettled(envois);
  if (resultat.status === "rejected") throw resultat.reason;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal().catch((e) => {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  });
}
