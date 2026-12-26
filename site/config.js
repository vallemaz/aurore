// Réglages publics de l'app (aucun secret ici : ce fichier est visible par tous).

// Dépôt GitHub qui héberge Aurore : sert à ouvrir le ticket de préférences.
export const DEPOT = "vallemaz/aurore";

// Titre exact des tickets de préférences (le robot ne traite que ceux-là)
export const TITRE_TICKET = "Préférences Aurore";

// Adresse du mini-serveur Cloudflare du chat (renseignée lors de la mise en ligne).
// Vide = chat pas encore branché.
export const CHAT_URL = "https://aurore-chat.lemaz-val.workers.dev";

// Clé PUBLIQUE des notifications (VAPID). Elle n'est pas secrète : la clé privée est dans les secrets GitHub.
export const VAPID_PUBLIC_KEY = "BCswsf9tRy4KS9YsooQb1zjKZkidS7pK3A5x_V5ooULI_iEysl1yWDkMZ-4FyDpl0Q-AtFYy4aq0CpEfI8Y0duM";
