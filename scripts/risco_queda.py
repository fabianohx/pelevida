"""Detecta clientes em queda de frequência: compara os dias em que a cliente esteve
na clínica nos últimos 90 dias contra os 90 dias anteriores.

Substitui a régua antiga ("intervalo mediano entre visitas"), que não funciona para
cliente de pacote intensivo: quem faz sessões em dias seguidos tem mediana de 1 a 2
dias, e qualquer pausa normal vira falso alarme.
"""
import pathlib
import re
import unicodedata

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
CUT = pd.Timestamp("2026-08-19")
ATEND = ROOT / "tmp/spreadsheets/atendimentos_24m.xlsx"
VENDAS = ROOT / "tmp/spreadsheets/vendas_detalhado_12m_a.xlsx"
NAO_VENDA = ("Cancelado", "Suspenso", "Desmarcado", "Marcado", "Em Aberto")

MIN_VALOR_QUEDA = 2000
MIN_VALOR_PARADA = 5000
CORTE_QUEDA = -0.40
MIN_DIAS_ANTES = 3
PRESENTE_ATE = 90


def modelo_risco():
    """Marca quem está em risco agora e por qual sinal."""
    d = perfil()
    v = vendas()
    v = v[v["vale"]]

    ciclos = {}
    for k, g in v.groupby("k"):
        ds = sorted(g["dt"].dt.normalize().unique())
        if len(ds) >= 3:
            ciclos[k] = float(np.median([(pd.Timestamp(b) - pd.Timestamp(a)).days
                                         for a, b in zip(ds, ds[1:])]))
    d["ciclo_compra"] = pd.Series(ciclos).reindex(d.index)

    # parou de comprar: continua vindo (queimando pacote) mas a receita parou
    parou = (
        (d["valor12m"] >= MIN_VALOR_PARADA)
        & d["ciclo_compra"].notna()
        & (d["sem_comprar"] >= 2 * d["ciclo_compra"])
        & (d["sem_comprar"] >= 45)
    )
    # em queda: metade da presença que tinha no trimestre anterior
    queda = (d["ant90"] >= MIN_DIAS_ANTES) & (d["queda"] <= CORTE_QUEDA) & (d["valor12m"] >= MIN_VALOR_QUEDA)
    # quem sumiu há mais de 90 dias é reativação, não risco
    presente = d["sem_vir"] <= PRESENTE_ATE

    d["risco"] = (parou | queda) & presente
    d["sinal"] = np.where(parou & queda, "Os dois",
                          np.where(parou, "Não compra", np.where(queda, "Sumindo", "")))
    return d



def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().upper()
    return re.sub(r"\s+", " ", s).strip()


def atendimentos():
    a = pd.read_excel(ATEND)
    a.columns = ["id", "data", "hora", "cliente", "c4", "c5", "servico", "dur",
                 "prof", "cod", "c11", "tipo", "status", "fone"]
    a["dt"] = pd.to_datetime(a["data"], format="%d/%m/%Y", errors="coerce")
    a = a[a["dt"].notna() & a["cliente"].notna()].copy()
    a["k"] = a["cliente"].map(norm)
    return a


def vendas():
    v = pd.read_excel(VENDAS)
    v.columns = ["id", "data", "cliente", "cpf", "origem_cliente", "resp", "servico",
                 "itens", "situacao", "parcelas", "bruto", "desconto", "liquido"]
    v["dt"] = pd.to_datetime(v["data"], format="%d/%m/%Y", errors="coerce")
    v = v[v["dt"].notna() & v["cliente"].notna()].copy()
    v["k"] = v["cliente"].astype(str).str.split("-", n=1).str[1].map(norm)
    v["val"] = (v["liquido"].astype(str).str.replace(".", "", regex=False)
                .str.replace(",", ".", regex=False).astype(float))
    v["vale"] = ~v["situacao"].astype(str).str.contains("|".join(NAO_VENDA), na=False)
    return v


def perfil():
    a, v = atendimentos(), vendas()
    at = a[a["status"] == "Atendido"]

    def dias_janela(lo, hi):
        m = at[(at["dt"] > CUT - pd.Timedelta(days=hi)) & (at["dt"] <= CUT - pd.Timedelta(days=lo))]
        return m.groupby("k")["dt"].apply(lambda s: s.dt.normalize().nunique())

    idx = pd.Index(sorted(set(at["k"]) | set(v["k"].dropna())), name="k")
    d = pd.DataFrame(index=idx)
    d["rec90"] = dias_janela(0, 90).reindex(idx).fillna(0).astype(int)
    d["ant90"] = dias_janela(90, 180).reindex(idx).fillna(0).astype(int)
    d["ultima_visita"] = at.groupby("k")["dt"].max().reindex(idx)
    d["sem_vir"] = (CUT - d["ultima_visita"]).dt.days

    res = a[a["status"].isin(["Atendido", "Desmarcado", "Cancelado", "Falhou"])]
    d["agendou"] = res.groupby("k").size().reindex(idx).fillna(0).astype(int)
    d["furou"] = (res[res["status"] != "Atendido"].groupby("k").size()
                  .reindex(idx).fillna(0).astype(int))
    d["taxa_furo"] = d["furou"] / d["agendou"].where(d["agendou"] > 0)

    ok = v[v["vale"]]
    d["valor12m"] = ok.groupby("k")["val"].sum().reindex(idx).fillna(0.0)
    d["ultima_compra"] = ok.groupby("k")["dt"].max().reindex(idx)
    d["sem_comprar"] = (CUT - d["ultima_compra"]).dt.days

    d["fone"] = a.sort_values("dt").groupby("k")["fone"].last().reindex(idx)
    d["nome"] = a.sort_values("dt").groupby("k")["cliente"].last().reindex(idx)
    d["queda"] = (d["rec90"] - d["ant90"]) / d["ant90"].where(d["ant90"] > 0)
    d["valor_em_risco"] = d["valor12m"] * d["queda"].clip(upper=0).abs()
    return d


def lote_risco():
    """Clientes em risco agora, do maior para o menor valor."""
    return modelo_risco().query("risco").sort_values("valor12m", ascending=False)


if __name__ == "__main__":
    l = lote_risco()
    print(f"em risco: {len(l)} clientes | R$ {l['valor12m'].sum():,.0f}")
    print(l["sinal"].value_counts().to_string())
