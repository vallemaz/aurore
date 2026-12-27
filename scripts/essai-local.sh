#!/usr/bin/env bash
# Essai de génération sur ton Mac, dans les mêmes conditions que sur GitHub :
# Claude n'a QUE la recherche web, la lecture de pages et l'écriture d'un seul fichier.
# Utilisation : bash scripts/essai-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

SORTIE="sortie/edition.json"
mkdir -p sortie
rm -f "$SORTIE"

echo "1/4 Préparation des consignes…"
node scripts/prompt.mjs "$SORTIE" > sortie/consignes.txt

echo "2/4 Claude prépare l'édition (10 à 20 minutes)…"
# --tools          : seuls ces outils existent pour Claude (pas de shell, pas de lecture de fichiers)
# --allowedTools   : écriture autorisée uniquement dans sortie/edition.json
#                    (une règle Edit(...) couvre tous les outils d'écriture, Write compris)
# dontAsk          : tout ce qui n'est pas autorisé est refusé automatiquement
claude -p "$(cat sortie/consignes.txt)" \
  --tools "WebSearch,WebFetch,Write,Edit" \
  --allowedTools "WebSearch,WebFetch,Edit(./$SORTIE)" \
  --permission-mode dontAsk \
  --max-turns 80 \
  --output-format text

echo "3/4 Ajout des images des sources…"
node scripts/images.mjs "$SORTIE"

echo "4/4 Vérification et publication locale…"
node scripts/validate.mjs "$SORTIE"
node scripts/publish.mjs "$SORTIE" site
echo "✅ Terminé : recharge http://localhost:8080"
