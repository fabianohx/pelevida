"""Gera a lista de ataque priorizada (lotes de contato).

Lote 1 sai do modelo de risco em scripts/risco_queda.py (queda de frequência e parada
de compra). Lotes 2 a 4 saem da aba 'Clientes Prioritários' do relatório executivo,
sem repetir quem já está no Lote 1.
"""
import numpy as np
import openpyxl
import pandas as pd
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from risco_queda import modelo_risco, CUT, ROOT, atendimentos, lote_risco, norm

DST = ROOT / "output/acao/lista_ataque_belle.xlsx"
PRIOR = ROOT / "output/spreadsheet/relatorio_executivo_belle_2025-08_2026-08.xlsx"

def servicos_recentes(n=3):
    """Últimos serviços distintos de cada cliente, para dar assunto à ligação."""
    a = atendimentos()
    at = a[(a["status"] == "Atendido") & (a["dt"] > CUT - pd.Timedelta(days=365))]
    out = {}
    for k, g in at.sort_values("dt", ascending=False).groupby("k"):
        vistos = []
        for linha in g["servico"].dropna():
            for item in str(linha).split(","):
                nome = item.split("-", 1)[-1].strip().title()
                if nome and nome not in vistos:
                    vistos.append(nome)
            if len(vistos) >= n:
                break
        out[k] = ", ".join(vistos[:n])
    return pd.Series(out)


def prioritarios():
    wb = openpyxl.load_workbook(PRIOR, read_only=True, data_only=True)
    rows = list(wb["Clientes Prioritários"].iter_rows(values_only=True))
    df = pd.DataFrame(rows[4:], columns=rows[3])
    df = df[df["Cliente"].notna()].copy()
    df["k"] = df["Cliente"].map(norm)
    return df


def data_br(v):
    return v.strftime("%d/%m/%Y") if hasattr(v, "strftime") and pd.notna(v) else ""


d = modelo_risco()
d["servicos"] = servicos_recentes().reindex(d.index).fillna("")
pri = prioritarios()

# ---------- Lote 1: risco agora, do modelo ----------
l1 = d[d["risco"]].sort_values("valor12m", ascending=False)
lote1 = [
    {
        "Cliente": r["nome"], "Celular": r["fone"],
        "Sem comprar": r["sem_comprar"], "Sem vir": r["sem_vir"],
        "Sinal": r["sinal"], "Valor 12m": r["valor12m"],
        "Última visita": data_br(r["ultima_visita"]), "Última compra": data_br(r["ultima_compra"]),
        "Dias na clínica 90d": r["rec90"], "90d anteriores": r["ant90"],
        "Furou (%)": round((r["taxa_furo"] or 0) * 100),
        "O que ela faz": r["servicos"],
    }
    for _, r in l1.iterrows()
]
usados = set(l1.index)

# ---------- Lotes 2 a 4: do relatório executivo, sem repetir o Lote 1 ----------
extra = d[["sem_comprar", "ultima_compra", "servicos"]]
pri = pri.join(extra, on="k")
pri = pri[~pri["k"].isin(usados)]
pri["Valor 12m"] = pd.to_numeric(pri["Valor vendido 12m"], errors="coerce").fillna(0)


def linhas(df):
    return [
        {
            "Cliente": r["Cliente"], "Celular": r["Celular"],
            "Sem comprar": r["sem_comprar"], "Sem vir": r["Dias sem visita"],
            "Valor 12m": r["Valor 12m"], "Última visita": data_br(r["Última visita"]),
            "Compareceu (%)": round((r["Taxa de comparecimento"] or 0) * 100),
            "O que ela faz": r["Categorias já usadas"],
            "Convite para avaliação": r["Oportunidade para avaliação"],
            "Por que entrou na lista": r["Por que entrou na lista"],
        }
        for _, r in df.iterrows()
    ]


reat = pri[(pri["Segmento"] == "Reativação") & (pri["Valor 12m"] > 0)].nlargest(40, "Valor 12m")
usados |= set(reat["k"])
vip = pri[~pri["k"].isin(usados) & pri["Segmento"].str.startswith(("VIP", "Retenção"))]
vip = vip.sort_values("Valor 12m", ascending=False)
usados |= set(vip["k"])
cauda = pri[~pri["k"].isin(usados)].sort_values("Prioridade", ascending=False)

LOTES = [
    ("Lote 1 · Em risco agora",
     "Ligar esta semana. 'Não compra' = continua vindo mas parou de comprar. 'Sumindo' = caiu pela metade a presença.",
     lote1),
    ("Lote 2 · Reativação alto valor",
     "WhatsApp individual, ligação se não responder em 48h.", linhas(reat)),
    ("Lote 3 · VIP ativo e retenção",
     "Abordagem no próprio atendimento: continuidade e categoria complementar.", linhas(vip)),
    ("Lote 4 · Cross-sell e cauda",
     "Onda semanal de 25 a 30 contatos por WhatsApp.", linhas(cauda)),
]

# ---------- planilha ----------
TITLE = Font(bold=True, size=13, color="FFFFFF")
HEADF = Font(bold=True, color="FFFFFF")
FILL = PatternFill("solid", fgColor="1F3B57")
HFILL = PatternFill("solid", fgColor="4A7395")
LARGAS = {"O que ela faz": 40, "Por que entrou na lista": 60, "Convite para avaliação": 28,
          "Cliente": 32, "Celular": 17}

out = openpyxl.Workbook()
out.remove(out.active)
for nome, instrucao, lote in LOTES:
    ws = out.create_sheet(nome[:31])
    ws["A1"] = nome
    ws["A1"].font = TITLE
    ws["A1"].fill = FILL
    total = sum(r["Valor 12m"] for r in lote)
    ws["A2"] = f"{instrucao}  |  {len(lote)} clientes  |  R$ {total:,.0f} vendidos nos últimos 12m".replace(",", ".")
    ws["A2"].font = Font(italic=True, size=10)

    cols = ["#"] + list(lote[0].keys())
    for c, h in enumerate(cols, 1):
        cell = ws.cell(row=4, column=c, value=h)
        cell.font = HEADF
        cell.fill = HFILL
        ws.column_dimensions[get_column_letter(c)].width = LARGAS.get(h, 15)
    for i, r in enumerate(lote, 1):
        for c, h in enumerate(cols, 1):
            v = i if h == "#" else r[h]
            if isinstance(v, float) and pd.isna(v):
                v = ""
            cell = ws.cell(row=4 + i, column=c, value=v)
            cell.alignment = Alignment(vertical="top", wrap_text=(h == "Por que entrou na lista"))
            if h == "Valor 12m":
                cell.number_format = '#,##0'
    ws.freeze_panes = "A5"

out.save(DST)
print(f"gerado: {DST}")
for nome, _, lote in LOTES:
    print(f"  {nome}: {len(lote)} clientes | R$ {sum(r['Valor 12m'] for r in lote):,.0f}")
