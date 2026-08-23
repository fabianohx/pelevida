#!/usr/bin/env python3
"""Duas regras de gráfico que só sobrevivem se o build as impuser.

**Eixo duplo.** Dois eixos no mesmo gráfico deixam quem desenha escolher onde
as linhas se cruzam — e quem lê acredita no cruzamento. `DESIGN.md` proíbe, e
proibição em documento é uma sugestão. Aqui é um `exit 1`.

**Paleta ciclada.** `PALETA[i % PALETA.length]` põe duas séries vermelhas no
mesmo gráfico: duas coisas que parecem uma. A paleta tem cinco cores e uma
ordem fixa; o excedente vira "Outros", nunca a primeira cor de novo.

Uso: `python3 tools/ci/check-grafico.py`
"""

import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent.parent

EIXO_DUPLO = re.compile(
    r"eixoDireito|eixo_direito|segundoEixo|yAxisRight|rightAxis|dualAxis|"
    r"secondaryAxis|axis2|yRight",
    re.IGNORECASE,
)

# Qualquer aritmética modular sobre a paleta. É sempre ciclagem.
CICLAGEM = re.compile(
    r"(PALETA|CORES|PALETTE)\s*\[\s*[^\]]*%[^\]]*\]|%\s*(PALETA|CORES|PALETTE)\.length"
)

IGNORAR = ("node_modules", ".next", "check-grafico", "dist")

# Comentário é prosa, e prosa fala sobre a regra o tempo todo — inclusive aqui
# ao lado. Um grep que lê comentário acusa a explicação da regra como violação
# dela, e a primeira coisa que alguém faz é apagar a explicação.
BLOCO = re.compile(r"/\*.*?\*/", re.DOTALL)
LINHA = re.compile(r"//[^\n]*")


def sem_comentarios(texto: str) -> str:
    """Apaga comentário preservando o número da linha."""
    texto = BLOCO.sub(lambda m: "\n" * m.group(0).count("\n"), texto)
    return LINHA.sub("", texto)


def arquivos():
    for base in ("apps", "packages", "tools"):
        for padrao in ("*.ts", "*.tsx"):
            for p in (RAIZ / base).rglob(padrao):
                if not any(x in str(p) for x in IGNORAR):
                    yield p


def main() -> int:
    achados = []
    for p in arquivos():
        texto = sem_comentarios(p.read_text(encoding="utf8"))
        rel = p.relative_to(RAIZ)
        for n, linha in enumerate(texto.splitlines(), 1):
            if EIXO_DUPLO.search(linha):
                achados.append(f"  {rel}:{n} — eixo duplo")
            if CICLAGEM.search(linha):
                achados.append(f"  {rel}:{n} — paleta ciclada")

    if achados:
        print("Gráfico fora das regras:")
        print("\n".join(achados))
        print()
        print("Duas medidas de escala diferente são dois gráficos.")
        print("A sexta série vira 'Outros', nunca a primeira cor de novo.")
        return 1

    print("gráfico: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
