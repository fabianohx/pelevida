"""Congela `taxa_furo` do protótipo como corpo de regressão para a porta em TypeScript.

Roda de `scripts/risco_queda.py` sobre os exports reais do Belle e grava, por
cliente, as contagens por status e a taxa que o Python calculou. O teste em
TypeScript alimenta as mesmas contagens na função nova e compara.

**Sem nome de cliente**: a chave é um índice. O cálculo não precisa saber de
quem é, e planilha de clínica real não entra no repositório com nome de pessoa.

`scripts/` é do projeto anterior e é só leitura — por isso este gerador mora
aqui, e não lá.

Uso: `python3 tools/regressao/congela-taxa-furo.py`
"""
import json, pathlib, sys
sys.path.insert(0, 'scripts')
import risco_queda as r

a = r.atendimentos()
v = r.vendas()
d = r.perfil()

# A população do protótipo: quem já foi atendida alguma vez, mais quem comprou.
# Quem só aparece com horário desmarcado fica de fora do índice — não é uma
# taxa diferente, é a ausência de linha. O teste em TypeScript trata os dois
# casos separadamente, e é por isso que a distinção vem gravada aqui.
NO_INDICE = set(d.index)

STATUS = ["Atendido", "Desmarcado", "Confirmado", "Cancelado", "Falhou", "Marcado"]
por_cliente = a.groupby("k")["status"].value_counts().unstack(fill_value=0)
for s in STATUS:
    if s not in por_cliente.columns:
        por_cliente[s] = 0

casos = []
for i, (k, linha) in enumerate(por_cliente.iterrows()):
    esperado = d["taxa_furo"].get(k)
    casos.append({
        "id": f"c{i:04d}",
        "status": {s: int(linha[s]) for s in STATUS if int(linha[s]) > 0},
        "noIndice": k in NO_INDICE,
        "jaFoiAtendida": bool(int(linha["Atendido"]) > 0),
        "taxaFuro": None if esperado is None or esperado != esperado else round(float(esperado), 12),
    })

saida = pathlib.Path("packages/core/src/agenda/__fixtures__/taxa-furo.json")
saida.write_text(json.dumps({
    "origem": "scripts/risco_queda.py · perfil()['taxa_furo'] sobre tmp/spreadsheets/atendimentos_24m.xlsx",
    "gerado_por": "tools/regressao/congela-taxa-furo.py",
    "casos": casos,
}, ensure_ascii=False, indent="\t") + "\n")
print(f"{len(casos)} clientes")
print("no índice do protótipo:", sum(1 for c in casos if c["noIndice"]))
print("fora do índice:", sum(1 for c in casos if not c["noIndice"]))
print("dentro, com taxa nula:", sum(1 for c in casos if c["noIndice"] and c["taxaFuro"] is None))
print("taxa 0:", sum(1 for c in casos if c["taxaFuro"] == 0))
print("taxa 1:", sum(1 for c in casos if c["taxaFuro"] == 1))
