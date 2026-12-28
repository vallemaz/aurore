// Bilan d'un passage de Claude dans GitHub Actions : nombre d'étapes, fin normale ou limite,
// et son court message final. Le détail du travail n'est JAMAIS affiché (dépôt public).
import { readFileSync, existsSync } from "node:fs";

const f = `${process.env.RUNNER_TEMP}/claude-execution-output.json`;
if (!existsSync(f)) {
  console.log("Pas de journal Claude");
  process.exit(0);
}
const j = JSON.parse(readFileSync(f, "utf8"));
const liste = Array.isArray(j) ? j : [j];
const r = liste.filter((m) => m.type === "result").pop() || {};
const dernier = liste.filter((m) => m.type === "assistant").pop();
const texte = r.result || r.error || (r.errors || []).join(" ; ") || (dernier?.message?.content || []).map((c) => c.text || "").join(" ");
console.log("Fin :", r.subtype || "?", "| étapes :", r.num_turns ?? "?", "| durée :", Math.round((r.duration_ms || 0) / 60000), "min");
// Consommation (chiffres seulement) : tokens lus et écrits, et coût équivalent API (non facturé : abonnement)
const u = r.usage || {};
const n = (x) => (typeof x === "number" ? x.toLocaleString("fr-FR") : "?");
console.log(
  "Tokens : entrée", n(u.input_tokens), "| relus du cache", n(u.cache_read_input_tokens), "| mis en cache", n(u.cache_creation_input_tokens),
  "| sortie", n(u.output_tokens), "| recherches web", n(u.server_tool_use?.web_search_requests),
  "| équivalent API :", typeof r.total_cost_usd === "number" ? `${r.total_cost_usd.toFixed(2)} $` : "?"
);
console.log("Message de Claude :", String(texte || "(aucun)").slice(0, 600));
