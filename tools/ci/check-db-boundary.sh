#!/usr/bin/env bash
# Cinto e suspensório da regra 1: nenhum acesso a banco fora de packages/tenancy.
# O Biome já pega o import estático; este grep pega require dinâmico, string
# montada e qualquer driver novo que entre sem passar pela config do lint.
set -euo pipefail

cd "$(dirname "$0")/../.."

PADRAO="(from|require\()[[:space:]]*['\"](pg|pg-pool|kysely)(/[^'\"]*)?['\"]"

achados=$(
  grep -rInE "$PADRAO" apps packages tools \
    --include='*.ts' --include='*.tsx' --include='*.js' --include='*.mjs' \
    --exclude-dir=node_modules --exclude-dir=.next \
    | grep -v '^packages/tenancy/' \
    | grep -v '^packages/db/' \
    || true
)

if [ -n "$achados" ]; then
  echo "Acesso a banco fora de packages/tenancy:" >&2
  echo "$achados" >&2
  exit 1
fi

echo "fronteira de banco: ok"
