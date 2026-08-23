#!/usr/bin/env python3
"""Critério da Task 19: venda cancelada e suspensa ficam fora da receita **em todo lugar**.

"Em todo lugar" não se garante com disciplina. A garantia tem três camadas:

  1. `sales.counts_as_revenue` é coluna gerada pelo banco — não dá para preencher
     à mão, e gatilho desabilitado não a afeta.
  2. As views `sales_revenue` e `sale_items_revenue` já filtram.
  3. Este script: nenhuma consulta soma dinheiro sobre a tabela crua.

Sem a camada 3, a primeira consulta escrita com pressa soma `from sales` direto —
e a que esquecer o filtro vai ser a do relatório que a clínica usa para decidir
preço.

A checagem é **por consulta**, não por arquivo: o mesmo módulo lista vendas
(inclusive canceladas, de propósito) e soma receita, e as duas coisas são
legítimas lado a lado.

Uso: `python3 tools/ci/check-receita.py`
"""

import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent.parent

# Cada `sql`...`` do repositório. Backtick a backtick — o SQL aqui nunca tem
# backtick dentro, então não precisa de parser.
CONSULTA = re.compile(r"sql<[^>]*>`(.*?)`|sql`(.*?)`", re.DOTALL)

SOMA_DINHEIRO = re.compile(r"sum\s*\(\s*[a-z_.]*_cents", re.IGNORECASE)
TABELA_CRUA = re.compile(r"\b(from|join)\s+(sales|sale_items)\b(?!_revenue)", re.IGNORECASE)

IGNORAR = ("node_modules", ".next", "/migrations/", "check-receita")


def arquivos():
    for base in ("apps", "packages", "tools"):
        for p in (RAIZ / base).rglob("*.ts"):
            caminho = str(p)
            if not any(i in caminho for i in IGNORAR):
                yield p
        for p in (RAIZ / base).rglob("*.tsx"):
            caminho = str(p)
            if not any(i in caminho for i in IGNORAR):
                yield p


def falhas_de_consulta():
    for p in arquivos():
        texto = p.read_text(encoding="utf-8")
        for m in CONSULTA.finditer(texto):
            consulta = m.group(1) or m.group(2) or ""
            if SOMA_DINHEIRO.search(consulta) and TABELA_CRUA.search(consulta):
                linha = texto[: m.start()].count("\n") + 1
                rel = p.relative_to(RAIZ)
                yield f"{rel}:{linha} (soma dinheiro sobre a tabela crua; use sales_revenue)"


def falhas_de_migracao():
    """A estrutura que sustenta as outras duas camadas.

    Um `drop view` bem-intencionado, ou a view recriada sem o `where`, deixaria
    tudo verde enquanto a receita passa a incluir venda cancelada.
    """
    m = RAIZ / "packages/db/migrations/tenant/0009_commerce.ts"
    if not m.exists():
        yield f"{m.name} não existe"
        return
    s = m.read_text(encoding="utf-8")

    if "generated always as (status = 'confirmed') stored" not in s:
        yield "0009_commerce.ts (counts_as_revenue deixou de ser coluna gerada)"

    # Cada view conferida no próprio corpo. Procurar o filtro no arquivo inteiro
    # deixaria uma view perder o `where` enquanto a outra o mantém — e o arquivo
    # continuaria "tendo o filtro".
    for view in ("sales_revenue", "sale_items_revenue"):
        corpo = re.search(
            rf"create view {view} as(.*?)`", s, re.DOTALL | re.IGNORECASE
        )
        if not corpo:
            yield f"0009_commerce.ts (view {view} sumiu)"
        elif not re.search(r"where\s+[a-z]*\.?counts_as_revenue", corpo.group(1), re.IGNORECASE):
            yield f"0009_commerce.ts (a view {view} deixou de filtrar por counts_as_revenue)"


def main() -> int:
    falhas = list(falhas_de_consulta()) + list(falhas_de_migracao())
    if falhas:
        print("Receita somada fora da view:", file=sys.stderr)
        for f in falhas:
            print(f"  {f}", file=sys.stderr)
        print("", file=sys.stderr)
        print("Venda cancelada ou suspensa não é receita. Some de sales_revenue.", file=sys.stderr)
        return 1
    print("receita: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
