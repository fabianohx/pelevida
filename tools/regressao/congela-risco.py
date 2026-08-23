"""Congela o modelo de risco do protótipo, entrada e saída, cliente a cliente.

`scripts/risco_queda.py` é a régua atual. Esta ferramenta grava, para cada
cliente do export real do Belle:

  * a **entrada crua** que o porte precisa — dias de visita, compras e as
    contagens por situação de agendamento;
  * a **saída do Python** — perfil, sinais e veredicto.

O teste em TypeScript recalcula tudo a partir da entrada e compara com a saída.
Só o `pandas` fica de fora do porte; a régua inteira é reimplementada.

**Sem nome de cliente**: a chave é um índice.

`scripts/` é do projeto anterior e é só leitura — por isso este gerador mora
aqui, e não lá.

Uso: `python3 tools/regressao/congela-risco.py`
"""
import json, math, pathlib, sys
sys.path.insert(0, 'scripts')
import pandas as pd
import risco_queda as r

CUT = r.CUT
a = r.atendimentos()
v = r.vendas()
d = r.modelo_risco()

at = a[a["status"] == "Atendido"]
ok = v[v["vale"]]
STATUS = ["Atendido", "Desmarcado", "Confirmado", "Cancelado", "Falhou", "Marcado"]

visitas = at.groupby("k")["dt"].apply(lambda s: sorted({x.date().isoformat() for x in s}))
compras = ok.groupby("k").apply(
    lambda g: sorted(
        [{"dia": x.date().isoformat(), "cents": int(round(val * 100))}
         for x, val in zip(g["dt"], g["val"])],
        key=lambda c: c["dia"],
    ),
    include_groups=False,
)
situacoes = a.groupby("k")["status"].value_counts().unstack(fill_value=0)
for s in STATUS:
    if s not in situacoes.columns:
        situacoes[s] = 0


def num(x):
    if x is None:
        return None
    if isinstance(x, float) and math.isnan(x):
        return None
    return float(x)


casos = []
for i, k in enumerate(d.index):
    linha = d.loc[k]
    casos.append({
        "id": f"c{i:04d}",
        "entrada": {
            "visitas": list(visitas.get(k, [])),
            "compras": list(compras.get(k, [])),
            "situacoes": {s: int(situacoes.loc[k, s]) for s in STATUS
                          if k in situacoes.index and int(situacoes.loc[k, s]) > 0},
        },
        "esperado": {
            "rec90": int(linha["rec90"]),
            "ant90": int(linha["ant90"]),
            "semVir": None if pd.isna(linha["sem_vir"]) else int(linha["sem_vir"]),
            "semComprar": None if pd.isna(linha["sem_comprar"]) else int(linha["sem_comprar"]),
            "valor12mCents": int(round(float(linha["valor12m"]) * 100)),
            "taxaFuro": num(linha["taxa_furo"]),
            "cicloCompraDias": num(linha["ciclo_compra"]),
            "queda": num(linha["queda"]),
            # `valor_em_risco` é NaN quando não há trimestre anterior para comparar —
            # não é zero, é "não dá para dizer".
            "valorEmRiscoCents": None if pd.isna(linha["valor_em_risco"])
                                 else int(round(float(linha["valor_em_risco"]) * 100)),
            "risco": bool(linha["risco"]),
            "sinal": str(linha["sinal"]),
        },
    })

saida = pathlib.Path("packages/core/src/engine/__fixtures__/risco.json")
saida.parent.mkdir(parents=True, exist_ok=True)
saida.write_text(json.dumps({
    "origem": "scripts/risco_queda.py · modelo_risco() sobre tmp/spreadsheets/",
    "gerado_por": "tools/regressao/congela-risco.py",
    "corte": CUT.date().isoformat(),
    "casos": casos,
}, ensure_ascii=False) + "\n")

em_risco = [c for c in casos if c["esperado"]["risco"]]
print(f"{len(casos)} clientes | {len(em_risco)} em risco")
from collections import Counter
print(Counter(c["esperado"]["sinal"] for c in casos).most_common())
print("tamanho:", saida.stat().st_size // 1024, "KB")
