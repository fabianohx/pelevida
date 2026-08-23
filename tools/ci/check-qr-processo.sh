#!/usr/bin/env bash
# O adaptador de QR não entra no app.
#
# A biblioteca que fala o protocolo do WhatsApp é não oficial e derruba o
# processo dela mais cedo ou mais tarde. Dentro do Next, derrubaria a agenda, o
# caixa e o prontuário junto — por uma biblioteca que existe para economizar a
# conta de mensagem. Ela roda em `tools/qr-worker`, e esta regra é o que impede
# alguém de "simplificar" isso numa tarde.
#
# Tipo é permitido; valor não. Importar `type SocketDoQr` não carrega código.
set -euo pipefail

falhou=0

# Qualquer import de whatsapp-qr dentro de apps/, exceto import de tipo.
while IFS= read -r linha; do
	arquivo="${linha%%:*}"
	echo "app importa o canal de QR: $arquivo"
	falhou=1
done < <(grep -rn --include='*.ts' --include='*.tsx' \
	-E "from ['\"].*whatsapp-qr|whatsappQr" apps/ 2>/dev/null | grep -v "^[^:]*:[0-9]*:import type" || true)

# A biblioteca em si não pode ser dependência de nenhum app.
for pkg in apps/*/package.json; do
	if grep -qE '"(baileys|@whiskeysockets/baileys)"' "$pkg"; then
		echo "app depende da biblioteca não oficial: $pkg"
		falhou=1
	fi
done

if [ "$falhou" -ne 0 ]; then
	echo
	echo "O canal por QR roda em tools/qr-worker, em processo separado."
	exit 1
fi

echo "processo do QR: ok"
