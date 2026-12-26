// Mini-serveur pour tester l'app sur ton Mac : node scripts/serve.mjs puis ouvre http://localhost:8080
// Sert uniquement le contenu du dossier site/ (aucune dépendance à installer).

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = fileURLToPath(new URL("../site/", import.meta.url));
const PORT = Number(process.env.PORT) || 8080;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

createServer(async (req, res) => {
  const chemin = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const fichier = normalize(join(RACINE, chemin.endsWith("/") ? `${chemin}index.html` : chemin));
  // Empêche de sortir du dossier site/
  if (!fichier.startsWith(RACINE.endsWith(sep) ? RACINE : RACINE + sep)) {
    res.writeHead(403).end("Interdit");
    return;
  }
  try {
    const contenu = await readFile(fichier);
    res.writeHead(200, { "Content-Type": TYPES[extname(fichier)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(contenu);
  } catch {
    res.writeHead(404).end("Introuvable");
  }
}).listen(PORT, () => {
  console.log(`▶ App disponible sur http://localhost:${PORT}  (Ctrl+C pour arrêter)`);
});
