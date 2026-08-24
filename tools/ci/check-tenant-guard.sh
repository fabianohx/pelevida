#!/usr/bin/env bash
# Critério da Task 10: todo handler de rota resolve a clínica e embrulha o
# trabalho em `withTenant`.
#
# O lint de fronteira (check-db-boundary.sh) garante que ninguém importa `pg`
# ou `kysely` fora da tenancy. Ele não pega o caso oposto: um handler que
# chama uma função da tenancy sem passar pelo portão, e acaba operando na
# clínica errada — ou em nenhuma.
#
# A regra: todo `route.ts` sob apps/*/app e toda Server Action tem que usar
# `comClinica`, `exigirClinica`, `exigirSessao` — ou um dos dois portões
# derivados, cada um conferido logo abaixo para garantir que ele próprio faz o
# que promete:
#
#   comoProfissional  o app da profissional; passa por `exigirClinica`
#   comConvite        a página pública de consentimento; não há sessão a exigir,
#                     então o que ele tem que fazer é recusar id de clínica
#                     inválido ou inativo antes de abrir transação
#
# A exceção é o próprio fluxo de autenticação, que por definição roda antes de
# haver clínica.
set -euo pipefail

cd "$(dirname "$0")/../.."

falhas=()

PORTOES='comClinica|exigirClinica|exigirSessao|comoProfissional|comConvite'

# 0) Um portão derivado só vale se ele próprio passar pelo portão de base.
#
# Sem esta checagem, aceitar `comoProfissional` na lista acima seria só alargar
# o grep — e um dia alguém escreveria um `comoProfissional` que lê o cookie na
# mão. A regra é: o portão derivado existe e chama `exigirClinica`.
derivado="apps/pro/lib/pro.ts"
# A chamada, não a menção: `exigirClinica` aparece no comentário e num nome
# parecido, e grep frouxo aqui é grep que não protege nada.
if [ -f "$derivado" ] && ! grep -qE 'exigirClinica\(' "$derivado"; then
  falhas+=("$derivado (portão derivado que não passa por exigirClinica)")
fi

# `comConvite` é o portão de quem não tem sessão. Ele não pode exigir login —
# não há — então o que o faz um portão é recusar clínica inexistente ou
# inativa antes de abrir a transação. Sem esta linha, aceitá-lo na lista acima
# seria só alargar o grep até ele não proteger nada.
convite="packages/app-kit/src/guard.ts"
if grep -qE 'export async function comConvite' "$convite" \
   && ! grep -qE 'nomeDaClinicaAtiva\(' "$convite"; then
  falhas+=("$convite (comConvite abre transação sem conferir se a clínica existe e está ativa)")
fi

# 1) Route handlers
while IFS= read -r arquivo; do
  [ -z "$arquivo" ] && continue
  case "$arquivo" in
    */api/webhooks/*) continue ;;  # webhook resolve o tenant por external_refs
    */\(auth\)/*)     continue ;;  # roda antes de existir clínica
  esac
  if ! grep -qE "$PORTOES" "$arquivo"; then
    falhas+=("$arquivo (route handler sem portão)")
  fi
done < <(find apps -path '*/app/*' -name 'route.ts' \
           -not -path '*/node_modules/*' -not -path '*/.next/*' 2>/dev/null || true)

# 2) Server Actions
while IFS= read -r arquivo; do
  [ -z "$arquivo" ] && continue
  case "$arquivo" in
    */\(auth\)/*) continue ;;
  esac
  if ! grep -qE "$PORTOES" "$arquivo"; then
    falhas+=("$arquivo (server action sem portão)")
  fi
done < <(grep -rl '^"use server"' apps --include='*.ts' --include='*.tsx' \
           --exclude-dir=node_modules --exclude-dir=.next 2>/dev/null || true)

# 3) `sqlTag` é para ferramenta, não para página.
#
# O lint já proíbe `kysely` em `apps/`. `sqlTag` é a mesma coisa com outro nome,
# reexportada por `@pelevia/tenancy` para seed e CLI. Numa página ela seria o
# primeiro passo para uma consulta fora do `withTenant`.
while IFS= read -r arquivo; do
  [ -z "$arquivo" ] && continue
  falhas+=("$arquivo (usa sqlTag; página e action usam função de repositório)")
done < <(grep -rl 'sqlTag' apps --include='*.ts' --include='*.tsx' \
           --exclude-dir=node_modules --exclude-dir=.next 2>/dev/null || true)

if [ ${#falhas[@]} -gt 0 ]; then
  echo "Handlers sem resolver a clínica:" >&2
  printf '  %s\n' "${falhas[@]}" >&2
  echo "" >&2
  echo "Use comClinica() de @pelevia/app-kit — ou comoProfissional() no app da" >&2
  echo "profissional. Um handler que fala com o banco sem passar pelo portão" >&2
  echo "é como o isolamento por schema vaza." >&2
  exit 1
fi

echo "portão de clínica: ok"
