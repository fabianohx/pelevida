#!/usr/bin/env python3
"""Congela a leitura do export do Belle, e faz isso sem levar nome de cliente junto.

O importador em TypeScript tem que chegar no **mesmo** lugar que o protótipo em
Python. As manhas do export — data `%d/%m/%Y`, dinheiro `1.234,56`,
`código-NOME`, chave sem acento, situação com várias etiquetas — foram todas
descobertas ali, uma a uma, e a paridade é a única forma de saber que nenhuma se
perdeu na tradução.

**Nome real de cliente não entra em fixture do repositório.** Por isso o arquivo
tem duas partes:

  1. `real`: só contagens agregadas dos exports de verdade. Números, nunca
     pessoas. Servem de registro do que o Python lê hoje.
  2. `linhas`: linhas **sintéticas**, escritas à mão para carregar exatamente as
     mesmas manhas, passadas pelas funções do protótipo. É a parte que o teste
     em TypeScript reexecuta — e é a que roda no CI, onde `tmp/` não existe.

Uso: `python3 tools/regressao/congela-belle.py`
"""

import json
import pathlib
import re
import sys
import unicodedata

RAIZ = pathlib.Path(__file__).resolve().parent.parent.parent
SAIDA = RAIZ / "packages/core/src/importacao/__fixtures__/belle.json"

NAO_VENDA = ("Cancelado", "Suspenso", "Desmarcado", "Marcado", "Em Aberto")


def norm(s):
    """A chave do protótipo, copiada linha a linha de `scripts/risco_queda.py`."""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().upper()
    return re.sub(r"\s+", " ", s).strip()


def val(s):
    """O dinheiro do protótipo, em centavos para não perder o meio centavo."""
    return int(round(float(str(s).replace(".", "").replace(",", ".")) * 100))


# As linhas sintéticas. Cada uma carrega uma manha, e o comentário diz qual.
ATENDIMENTOS = [
    # nome com acento e espaço duplo: a chave tem que dobrar os dois
    ["1", "26/08/2024", "09:00", "JOSÉ  DA SILVA", None, None, "51536-PLANO CORPORAL",
     "120", "Ludmilla", None, None, "Serviço", "Atendido", "(61)99166-9923"],
    # desmarcado: entra na planilha, não vira visita
    ["2", "02/09/2024", "10:00", "MARIA CONCEIÇÃO", None, None, "9-LIMPEZA",
     "60", "Ana", None, None, "Serviço", "Desmarcado", None],
    # dia 2 de setembro, não 9 de fevereiro
    ["3", "02/09/2024", "11:00", "ana-clara souza", None, None, "LIMPEZA",
     "60", "Ana", None, None, "Serviço", "Atendido", None],
]

VENDAS = [
    # código grudado no nome, e dinheiro com ponto de milhar
    ["1", "05/07/2026", "14648261-JOSÉ  DA SILVA", "123", None, "Ludmilla", "Plano",
     "PLANO CORPORAL , DRENAGEM ", "Plano - Aprovado", "1", "1.234,56", "34,56", "1.200,00"],
    # duas etiquetas, uma delas ruim: a linha inteira sai da receita
    ["2", "06/07/2026", "2-MARIA CONCEIÇÃO", None, None, None, "Serviço",
     "LIMPEZA ", "Plano - Aprovado, Serviço - Cancelado", "1", "500,00", "0,00", "500,00"],
    # linha de forma de pagamento na coluna de cliente: não é pessoa
    ["CRÉDITO ITAÚ 9X - Visa", "3.483,00", None, None, None, None, None, None, None,
     None, None, None, None],
]


def main() -> int:
    fixture = {
        "linhas": {
            "atendimentos": ATENDIMENTOS,
            "vendas": VENDAS,
        },
        "esperado": {
            "atendimentos": [
                {"dia": f"{l[1][6:]}-{l[1][3:5]}-{l[1][0:2]}", "chave": norm(l[3]),
                 "status": l[12]}
                for l in ATENDIMENTOS
            ],
            "vendas": [
                {
                    "dia": f"{l[1][6:]}-{l[1][3:5]}-{l[1][0:2]}",
                    "chave": norm(str(l[2]).split("-", 1)[1]),
                    "liquidoCents": val(l[12]),
                    "vale": not any(n in str(l[8]) for n in NAO_VENDA),
                }
                for l in VENDAS
                if l[2] is not None
            ],
        },
    }

    real = RAIZ / "tmp/spreadsheets/atendimentos_24m.xlsx"
    if real.exists():
        sys.path.insert(0, str(RAIZ / "scripts"))
        from risco_queda import atendimentos, vendas  # noqa: PLC0415

        a, v = atendimentos(), vendas()
        ok = v[v["vale"]]
        fixture["real"] = {
            "atendimentos": int(len(a)),
            "clientesNosAtendimentos": int(a["k"].nunique()),
            "atendidos": int((a["status"] == "Atendido").sum()),
            "vendas": int(len(v)),
            "clientesNasVendas": int(v["k"].dropna().nunique()),
            "contamComoReceita": int(len(ok)),
            "receitaCents": int(round(ok["val"].sum() * 100)),
        }
    else:
        print("tmp/spreadsheets ausente: só a parte sintética foi congelada.")

    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(fixture, ensure_ascii=False, indent="\t") + "\n")
    print(f"{SAIDA.relative_to(RAIZ)}: {len(ATENDIMENTOS)} atendimentos e {len(VENDAS)} vendas "
          "sintéticos" + (f", mais o agregado real" if "real" in fixture else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
