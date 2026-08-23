"""Gera a planilha de trabalho da reativação (item 5 do plano, Lote 2).

Além dos dados da cliente, monta a mensagem sugerida já com o nome e o tratamento
dela, e deixa colunas em branco para a recepção registrar o resultado do contato.

Regra de privacidade: tratamento ligado a medicamento, gordura, emagrecimento ou
região íntima não é citado na mensagem. Vira "como você está". Mensagem de WhatsApp
aparece na tela de bloqueio e pode ser lida por outra pessoa.
"""
import re

import openpyxl
import pandas as pd
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from risco_queda import CUT, ROOT, atendimentos, lote_risco, norm, perfil

DST = ROOT / "output/acao/reativacao_40_clientes.xlsx"
PRIOR = ROOT / "output/spreadsheet/relatorio_executivo_belle_2025-08_2026-08.xlsx"
POR_ONDA = 20

# não citar na mensagem: prescrição, gordura/peso e região íntima
SENSIVEL = ("TIRZEPATIDA", "KEST", "GLP", "SEMAGLUTIDA", "EMAGRE", "GORDURA", "ENZIMA",
            "CELULITE", "INTIMO", "ÍNTIMO", "BUMBUM", "GLUTEO", "GLÚTEO", "LIPO",
            "CRIOMODELAGEM", "CRIOFREQUENCIA", "BIOIMPE", "BIOIMPÊ", "DETOX", "INJETAVEI",
            "METABOL", "ACELARADOR", "ACELERADOR", "MAGIC TOUCH", "OBESIDADE", "PESO")
MINUSCULAS = {"de", "da", "do", "das", "dos", "e", "com", "em", "na", "no", "a", "o"}
# o Belle guarda os nomes sem acento e em jargão. A mensagem vai para a cliente.
ACENTOS = {
    "radiofrequencia": "radiofrequência", "criofrequencia": "criofrequência",
    "revitalizacao": "revitalização", "botulinica": "botulínica",
    "linfatica": "linfática", "lipocavitacao": "lipocavitação",
    "hidratacao": "hidratação", "depilacao": "depilação",
    "clareamento": "clareamento", "mpt": "MPT",
}
APELIDOS = {"Toxina Botulínica - Botox": "Botox", "Microvasos": "Microvasos"}
# rótulos de plano não servem de assunto ("lembrei do seu plano anual" não diz nada)
GENERICO = ("PLANO", "SESSAO", "SESSÃO", "AVALIA", "RETOQUE", "DOSE", "POS ", "GRATIS")


def titulo(s):
    """Nome apresentável: acentos de volta, sem jargão entre parênteses, sem caixa estranha."""
    s = re.sub(r"\s*\([^)]*\)", "", s).strip()
    saida = []
    for i, p in enumerate(s.split()):
        baixo = p.lower()
        if baixo in ACENTOS:
            p = ACENTOS[baixo]
            saida.append(p if p.isupper() else p.capitalize())
        elif i and baixo in MINUSCULAS:
            saida.append(baixo)
        else:
            saida.append(p.capitalize())
    nome = " ".join(saida)
    return APELIDOS.get(nome, nome)


def referencia(servicos):
    """Escolhe o tratamento que pode ser citado. Devolve (texto, precisa_cuidado)."""
    itens = [s.strip() for s in str(servicos).split(",") if s.strip()]
    tem_sensivel = any(any(t in s.upper() for t in SENSIVEL) for s in itens)
    for s in itens:
        alto = s.upper()
        if any(t in alto for t in SENSIVEL) or any(g in alto for g in GENERICO):
            continue
        return titulo(s), tem_sensivel
    return "", tem_sensivel


def mensagem(nome, ref):
    """'tratamento de X' evita erro de concordância: serve para qualquer procedimento."""
    primeiro = str(nome).split()[0].title()
    lembrei = f"lembrei do seu tratamento de {ref}" if ref else "lembrei de você"
    return (f"Oi {primeiro}, aqui é a [seu nome] da Ludmilla Rabelo. Faz um tempo que você "
            f"não aparece por aqui e {lembrei}. Quer que eu reserve um horário de "
            f"reavaliação para ver como você está? Sem compromisso.")


def clientes():
    wb = openpyxl.load_workbook(PRIOR, read_only=True, data_only=True)
    rows = list(wb["Clientes Prioritários"].iter_rows(values_only=True))
    df = pd.DataFrame(rows[4:], columns=rows[3])
    df = df[df["Cliente"].notna()].copy()
    df["k"] = df["Cliente"].map(norm)

    d = perfil()
    a = atendimentos()
    at = a[(a["status"] == "Atendido") & (a["dt"] > CUT - pd.Timedelta(days=730))]
    serv = {}
    for k, g in at.sort_values("dt", ascending=False).groupby("k"):
        vistos = []
        for linha in g["servico"].dropna():
            for item in str(linha).split(","):
                nome = item.split("-", 1)[-1].strip().title()
                if nome and nome not in vistos:
                    vistos.append(nome)
            if len(vistos) >= 4:
                break
        serv[k] = ", ".join(vistos[:4])

    df = df.join(d[["sem_comprar", "ultima_compra"]], on="k")
    df["servicos"] = df["k"].map(serv).fillna("")
    df["Valor 12m"] = pd.to_numeric(df["Valor vendido 12m"], errors="coerce").fillna(0)

    # quem já está no Lote 1 (em risco agora) não entra aqui: é ligação, não WhatsApp
    df = df[~df["k"].isin(set(lote_risco().index))]
    return df[(df["Segmento"] == "Reativação") & (df["Valor 12m"] > 0)].nlargest(40, "Valor 12m")


def data_br(v):
    return v.strftime("%d/%m/%Y") if hasattr(v, "strftime") and pd.notna(v) else ""


COLS = [
    ("Onda", 7), ("#", 5), ("Cliente", 30), ("Celular", 17),
    ("Última visita", 14), ("Sem vir", 10), ("Sem comprar", 13), ("Valor 12m", 13),
    ("O que ela já fez", 38), ("Mensagem sugerida", 68), ("Cuidado", 10),
    ("Data do contato", 15), ("Respondeu?", 12), ("Agendou?", 11), ("Observação", 34),
]
PREENCHER = {"Data do contato", "Respondeu?", "Agendou?", "Observação"}

df = clientes()
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Reativação 40"

ws["A1"] = "Reativação de alto valor — 40 clientes"
ws["A1"].font = Font(bold=True, size=13, color="FFFFFF")
ws["A1"].fill = PatternFill("solid", fgColor="1F3B57")
total = df["Valor 12m"].sum()
ws["A2"] = (f"WhatsApp individual, nunca lista de transmissão. Onda 1 na semana 1, onda 2 na semana 2.  |  "
            f"R$ {total:,.0f} vendidos nos últimos 12 meses".replace(",", "."))
ws["A2"].font = Font(italic=True, size=10)
ws["A3"] = ('Coluna "Cuidado" = Sim quando o tratamento dela envolve medicamento, gordura ou região íntima. '
            'Nesses casos a mensagem não cita o procedimento de propósito. Não mude isso.')
ws["A3"].font = Font(italic=True, size=9, color="A03030")

CINZA = PatternFill("solid", fgColor="EFEFEF")
borda = Border(*[Side(style="thin", color="C8C8C8")] * 4)
for c, (h, w) in enumerate(COLS, 1):
    cell = ws.cell(row=5, column=c, value=h)
    cell.font = Font(bold=True, color="FFFFFF")
    cell.fill = PatternFill("solid", fgColor="4A7395")
    cell.alignment = Alignment(vertical="center", wrap_text=True)
    ws.column_dimensions[get_column_letter(c)].width = w

for i, (_, r) in enumerate(df.iterrows(), 1):
    ref, cuidado = referencia(r["servicos"])
    vals = {
        "Onda": 1 if i <= POR_ONDA else 2, "#": i,
        "Cliente": r["Cliente"], "Celular": r["Celular"],
        "Última visita": data_br(r["Última visita"]),
        "Sem vir": r["Dias sem visita"], "Sem comprar": r["sem_comprar"],
        "Valor 12m": r["Valor 12m"], "O que ela já fez": r["servicos"],
        "Mensagem sugerida": mensagem(r["Cliente"], ref),
        "Cuidado": "Sim" if cuidado else "",
    }
    for c, (h, _) in enumerate(COLS, 1):
        v = vals.get(h, "")
        if isinstance(v, float) and pd.isna(v):
            v = ""
        cell = ws.cell(row=5 + i, column=c, value=v)
        cell.alignment = Alignment(vertical="top", wrap_text=(h in ("Mensagem sugerida", "O que ela já fez")))
        cell.border = borda
        if h in PREENCHER:
            cell.fill = CINZA
        if h == "Valor 12m":
            cell.number_format = "#,##0"
        if h == "Cuidado" and v:
            cell.font = Font(bold=True, color="A03030")

ws.freeze_panes = "C6"
ws.auto_filter.ref = f"A5:{get_column_letter(len(COLS))}{5 + len(df)}"
wb.save(DST)

n1 = (df.reset_index().index < POR_ONDA).sum()
print(f"gerado: {DST}")
print(f"  {len(df)} clientes | R$ {total:,.0f}".replace(",", "."))
print(f"  onda 1: {n1} | onda 2: {len(df) - n1}")
