"""Quais grupos de rota do `apps/web` estão atrás de uma sessão.

Existe porque dois scripts precisavam da mesma resposta e cada um respondia do
seu jeito: `check-rota-publica.py` descobria os grupos varrendo `apps/*/app`, e
`check-trilho.py` tinha os dois caminhos escritos à mão. Um terceiro módulo com
casco próprio exigiria editar os dois, sem nada ligando um ao outro — que é a
classe de esquecimento que o `check-trilho.py` existe para pegar, e que ele não
pegava em si mesmo.

O critério é o portão, não o nome da pasta: o layout do grupo chama
`exigirClinica` ou `comClinica`, direto ou por um helper vizinho que ele
importa. Um nível de indireção é aceito de propósito — o casco da Secretaria
Virtual lê o estado do módulo por um `estado.ts` que embrulha `comClinica`, e o
portão continua sendo esse, só não escrito na mesma linha.
"""

import pathlib
import re

PORTAO = ("exigirClinica", "comClinica")


def portao_no_layout(grupo: pathlib.Path) -> bool:
    """O layout deste grupo alcança o portão?"""
    layout = grupo / "layout.tsx"
    if not layout.exists():
        return False

    texto = layout.read_text()
    if any(f"{p}(" in texto for p in PORTAO):
        return True

    for relativo in re.findall(r'from\s+"(\.[^"]+)"', texto):
        vizinho = (grupo / relativo).resolve()
        for ext in (".ts", ".tsx"):
            arquivo = vizinho.with_suffix(ext)
            if arquivo.exists() and any(f"{p}(" in arquivo.read_text() for p in PORTAO):
                return True

    return False


def grupos_autenticados(app: pathlib.Path) -> list[pathlib.Path]:
    """Os grupos de rota de um `apps/*/app` que exigem sessão, em ordem."""
    return sorted(
        d for d in app.iterdir() if d.is_dir() and d.name.startswith("(") and portao_no_layout(d)
    )
