#!/usr/bin/env python3
"""Tela que existe tem que estar no menu.

Caixa, Estoque e Piloto foram construídos, testados e publicados **fora do
trilho**: as rotas respondiam 200 e nenhum link levava até elas. Ninguém
percebeu porque nada quebra — o app simplesmente tem telas que só quem digita a
URL alcança.

O catálogo `apps/web/lib/trilho.ts` é a lista de quem aparece num menu — o
trilho da clínica e o da Secretaria Virtual, que tem casco próprio. Este script
compara essa lista com os diretórios reais de rota dos dois grupos e recusa os
dois desencontros: rota sem entrada no catálogo, e entrada no catálogo
apontando para rota que não existe.

Uso: `python3 tools/ci/check-trilho.py`
"""

import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from grupos import grupos_autenticados  # noqa: E402

RAIZ = pathlib.Path(__file__).resolve().parent.parent.parent

# Os grupos de rota autenticados do `apps/web` — hoje `(app)` e `(agentes)`,
# que tem casco próprio. **Descobertos**, não escritos aqui: enquanto eram uma
# lista à mão, um módulo novo exigia editar este script e o de rota pública sem
# nada ligando os dois, que é a classe de esquecimento que este script existe
# para pegar.
GRUPOS = grupos_autenticados(RAIZ / "apps/web/app")
MODELO = RAIZ / "apps/web/lib/trilho.ts"

HREF = re.compile(r'href:\s*"(/[^"]*)"')

# Diretórios que não são rota de menu.
#
# `_components` é convenção do Next para pasta privada. As demais são telas de
# detalhe, alcançadas de dentro de outra tela — item de menu para "a ficha de
# uma cliente" não faz sentido sem a cliente.
FORA_DO_MENU = {
    "_components",
    "clientes/[id]",
    "cadastros/clientes",
    "cadastros/servicos",
    "cadastros/campos",
    "inicio/importar",
    "agenda/sincronizacao",
    "caixa/painel",
}


def rotas_no_disco() -> set[str]:
    """Todo diretório com `page.tsx`, como href. A raiz não conta: é redirect."""
    achadas = set()
    for grupo in GRUPOS:
        for pagina in grupo.rglob("page.tsx"):
            rel = pagina.parent.relative_to(grupo).as_posix()
            if rel == ".":
                continue
            if rel in FORA_DO_MENU or any(rel.startswith(f"{f}/") for f in FORA_DO_MENU):
                continue
            achadas.add(f"/{rel}")
    return achadas


def rotas_no_trilho() -> set[str]:
    return set(HREF.findall(MODELO.read_text()))


def main() -> int:
    disco = rotas_no_disco()
    trilho = rotas_no_trilho()

    orfas = sorted(disco - trilho)
    fantasmas = sorted(trilho - disco)

    if not orfas and not fantasmas:
        print(f"trilho: ok ({len(trilho)} telas no menu)")
        return 0

    if orfas:
        print("Tela construída e fora do menu — ninguém chega nela clicando:\n")
        for r in orfas:
            print(f"  {r}")
        print(f"\nAdicione ao TRILHO em {MODELO.relative_to(RAIZ)},")
        print("ou a FORA_DO_MENU deste script se for tela de detalhe.\n")

    if fantasmas:
        print("Item de menu apontando para rota que não existe:\n")
        for r in fantasmas:
            print(f"  {r}")
        print()

    return 1


if __name__ == "__main__":
    sys.exit(main())
