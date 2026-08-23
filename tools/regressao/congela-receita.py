"""Congela a regra de receita do protótipo como corpo de regressão.

`scripts/risco_queda.py` decide o que vale via `NAO_VENDA` sobre o texto de
situação do Belle — que não é um status, é uma lista de pares `Tipo - Situação`.
Este gerador grava cada situação distinta que aparece no export real, quantas
vendas têm aquela situação, e o veredicto do Python.

Também grava o total líquido do período, que é o número que a clínica confere.

**Sem nome de cliente**: só situação e valor.

`scripts/` é do projeto anterior e é só leitura — por isso este gerador mora
aqui, e não lá.

Uso: `python3 tools/regressao/congela-receita.py`
"""
import json, pathlib, sys
sys.path.insert(0, 'scripts')
import risco_queda as r

v = r.vendas()

situacoes = []
for texto, grupo in v.groupby("situacao"):
    situacoes.append({
        "texto": str(texto),
        "vendas": int(len(grupo)),
        "vale": bool(grupo["vale"].iloc[0]),
        "liquidoCents": int(round(float(grupo["val"].sum()) * 100)),
    })
situacoes.sort(key=lambda s: -s["vendas"])

saida = pathlib.Path("packages/core/src/commerce/__fixtures__/receita.json")
saida.write_text(json.dumps({
    "origem": "scripts/risco_queda.py · vendas()['vale'] sobre tmp/spreadsheets/vendas_detalhado_12m_a.xlsx",
    "gerado_por": "tools/regressao/congela-receita.py",
    "totalCents": int(round(float(v["val"].sum()) * 100)),
    "receitaCents": int(round(float(v[v["vale"]]["val"].sum()) * 100)),
    "vendas": int(len(v)),
    "vendasQueValem": int(v["vale"].sum()),
    "situacoes": situacoes,
}, ensure_ascii=False, indent="\t") + "\n")

print(f'{len(situacoes)} situações distintas | {len(v)} vendas | {int(v["vale"].sum())} valem')
print('receita: R$ %.2f de R$ %.2f' % (v[v["vale"]]["val"].sum(), v["val"].sum()))
