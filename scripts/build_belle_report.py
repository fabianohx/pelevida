#!/usr/bin/env python3
"""Build an executive Belle Software workbook from exported reports.

The workbook intentionally omits CPF/CNPJ. Customer phone numbers only appear in
the restricted operational tab used for campaign execution.
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd
from openpyxl import Workbook, load_workbook
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import ColorScaleRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.table import Table, TableStyleInfo


ROOT = Path(__file__).resolve().parents[1]
INPUT_DIR = ROOT / "tmp" / "spreadsheets"
OUTPUT_DIR = ROOT / "output" / "spreadsheet"
OUTPUT_PATH = OUTPUT_DIR / "relatorio_executivo_belle_2025-08_2026-08.xlsx"

SALES_PATH = INPUT_DIR / "vendas_detalhado_12m_a.xlsx"
ATTENDANCE_PATH = INPUT_DIR / "atendimentos_24m.xlsx"
MOVEMENT_PATH = INPUT_DIR / "movimentacao_resumida_12m.xlsx"

REPORT_DATE = pd.Timestamp("2026-08-19")
SOURCE_COMMENT = (
    "Fonte: Belle Software, relatórios padrão exportados em 19/08/2026. "
    "Filtros e limitações estão descritos na aba Metodologia."
)

NAVY = "17324D"
BLUE = "2E75B6"
TEAL = "00A6A6"
LIGHT_TEAL = "DDEBF7"
GOLD = "F4B183"
GREEN = "70AD47"
LIGHT_GREEN = "E2F0D9"
RED = "C00000"
LIGHT_RED = "FCE4D6"
GRAY = "667085"
LIGHT_GRAY = "F2F4F7"
WHITE = "FFFFFF"
BLACK = "1F2937"
THIN_GRAY = Side(style="thin", color="D0D5DD")


FAMILY_LABELS = {
    "facial_pele": "Facial e qualidade da pele",
    "harmonizacao": "Harmonização e injetáveis",
    "corporal": "Corporal e modelagem",
    "metabolico": "Emagrecimento/metabólico",
    "laser_depilacao": "Laser e depilação",
    "capilar": "Capilar",
    "bem_estar": "Bem-estar e recuperação",
    "avaliacao": "Avaliação",
    "outros": "Outros/não classificado",
}


def strip_accents(value: object) -> str:
    text = "" if value is None or pd.isna(value) else str(value)
    text = unicodedata.normalize("NFKD", text)
    return "".join(c for c in text if not unicodedata.combining(c))


def normalize_text(value: object) -> str:
    text = strip_accents(value).upper().strip()
    text = re.sub(r"\s+", " ", text)
    return text


def normalize_client(value: object) -> str:
    text = normalize_text(value)
    text = re.sub(r"^\d+\s*[-–:]\s*", "", text)
    return text.strip()


def display_client(value: object) -> str:
    text = "" if value is None or pd.isna(value) else str(value).strip()
    text = re.sub(r"^\d+\s*[-–:]\s*", "", text)
    return re.sub(r"\s+", " ", text).strip().title()


def br_number(series: pd.Series) -> pd.Series:
    return pd.to_numeric(
        series.astype("string")
        .str.replace(".", "", regex=False)
        .str.replace(",", ".", regex=False),
        errors="coerce",
    ).fillna(0.0)


def classify_families(value: object) -> set[str]:
    text = normalize_text(value)
    if not text:
        return set()
    families: set[str] = set()

    if re.search(r"AVALIAC|CONSULTA|ANAMNESE", text):
        families.add("avaliacao")
    if re.search(
        r"TIRZEPAT|SEMAGLUT|OZEMPIC|MOUNJARO|EMAGREC|METABOL|COENZIMA|COMPLEXO B",
        text,
    ):
        families.add("metabolico")
    if re.search(
        r"TOXINA|BOTOX|PREENCH|BIOESTIMUL|ELLEVA|RADIESSE|SCULPTRA|FIOS? |HARMONIZ|FULL FACE|ACIDO HIALUR",
        text,
    ):
        families.add("harmonizacao")
    if re.search(
        r"FACIAL|LIMPEZA DE PELE|DERMAPLAN|PEELING|MICROAGULH|LAVIEEN|LASER CO2|CO2|SKIN ?BOOST|MELASMA|PDRN|REJUVEN|HYDRAFAC",
        text,
    ):
        families.add("facial_pele")
    if re.search(
        r"CORPORAL|DRENAGEM|GORDURA LOCAL|CELULITE|ESTRIA|STRIORT|GLUTEO|CRIOLIP|HECCUS|MODELADORA|MASSAGEM|ENZIMAS? GORDURA|LIPO",
        text,
    ):
        families.add("corporal")
    if re.search(r"CAPILAR|ALOPECIA|CABELO|COURO CABELUDO", text):
        families.add("capilar")
    if re.search(r"DEPILAC|LASER DIODO|LASER SOPRANO", text):
        families.add("laser_depilacao")
    if re.search(r"RELAXANTE|BEM ESTAR|POS[- ]?OP|RECUPERACAO", text):
        families.add("bem_estar")

    if not families and re.search(r"LASER", text):
        families.add("laser_depilacao")
    return families


def safe_ratio(numerator: float, denominator: float) -> float:
    return float(numerator / denominator) if denominator else 0.0


def load_sales() -> pd.DataFrame:
    df = pd.read_excel(SALES_PATH, header=1, dtype=str)
    df["date"] = pd.to_datetime(df["Lançamento"], format="%d/%m/%Y", errors="coerce")
    # The Belle export inserts payment/detail and subtotal rows without a sale date.
    df = df[df["date"].notna()].copy()
    for col in ("Valor Bruto", "Valor Desconto", "Valor Líquido"):
        df[col + "_num"] = br_number(df[col])
    df["client_key"] = df["Cliente"].map(normalize_client)
    df["client_name"] = df["Cliente"].map(display_client)
    df["source"] = df["Origem Cliente"].fillna("").str.strip().replace("", "Não informado")
    df["seller"] = df["Responsável"].fillna("Não informado").str.strip()
    df["sale_status"] = df["Origem"].fillna("Não informado").str.strip()
    df["item"] = df["Itens da Venda"].fillna("").str.strip()
    df["families"] = df["item"].map(classify_families)
    df["installments"] = pd.to_numeric(df["Parcelas"], errors="coerce").fillna(0).astype(int)
    return df


def load_attendance() -> pd.DataFrame:
    df = pd.read_excel(ATTENDANCE_PATH, header=1, dtype=str)
    df = df[pd.to_numeric(df["ID"], errors="coerce").notna()].copy()
    df["date"] = pd.to_datetime(df["Data"], format="%d/%m/%Y", errors="coerce")
    df = df[df["date"].notna()].copy()
    df["client_key"] = df["Cliente"].map(normalize_client)
    df["client_name"] = df["Cliente"].map(display_client)
    df["phone"] = df["Celular"].fillna("").str.strip()
    df["service"] = df["Serviço"].fillna("").str.strip()
    df["status"] = df["Status"].fillna("Não informado").str.strip()
    df["professional"] = df["Profissional"].fillna("Não informado").str.strip()
    df["minutes"] = pd.to_numeric(df["Tempo"], errors="coerce").fillna(0)
    df["families"] = df["service"].map(classify_families)
    df["weekday"] = df["date"].dt.day_name().map(
        {
            "Monday": "Segunda",
            "Tuesday": "Terça",
            "Wednesday": "Quarta",
            "Thursday": "Quinta",
            "Friday": "Sexta",
            "Saturday": "Sábado",
            "Sunday": "Domingo",
        }
    )
    return df


def load_movement() -> pd.DataFrame:
    df = pd.read_excel(MOVEMENT_PATH, header=1, dtype=str)
    df = df[pd.to_numeric(df["Cód."], errors="coerce").notna()].copy()
    for col in ("Vlr. Bruto", "Taxas", "Juros/Multa", "Vlr. Líquido"):
        df[col + "_num"] = br_number(df[col])
    for col in ("Lançamento", "Vencimento", "Confirmação"):
        df[col + "_date"] = pd.to_datetime(df[col], format="%d/%m/%Y", errors="coerce")
    df["confirmed"] = df["Conf."].eq("S")
    df["movement_type"] = df["Tipo"].map({"E": "Entrada", "S": "Saída"}).fillna(df["Tipo"])
    df["payment_method"] = df["Forma Pgto."].fillna("Não informado").str.strip()
    return df


def build_client_profiles(sales: pd.DataFrame, attendance: pd.DataFrame):
    successful = attendance[attendance["status"].eq("Atendido")].copy()
    resolved_statuses = {"Atendido", "Desmarcado", "Cancelado", "Falhou"}
    resolved = attendance[attendance["status"].isin(resolved_statuses)].copy()

    display_name: dict[str, str] = {}
    phone: dict[str, str] = {}
    all_family_sets: defaultdict[str, set[str]] = defaultdict(set)

    for row in attendance.itertuples(index=False):
        if row.client_key:
            display_name[row.client_key] = row.client_name
            if row.phone:
                phone[row.client_key] = row.phone
    for row in sales.itertuples(index=False):
        if row.client_key:
            display_name.setdefault(row.client_key, row.client_name)

    for row in successful.itertuples(index=False):
        all_family_sets[row.client_key].update(f for f in row.families if f != "avaliacao")
    for row in sales.itertuples(index=False):
        all_family_sets[row.client_key].update(f for f in row.families if f != "avaliacao")

    family_counts = Counter()
    pair_counts = Counter()
    eligible_sets = []
    for key, fams in all_family_sets.items():
        fams = {f for f in fams if f not in {"avaliacao", "outros"}}
        if not fams:
            continue
        eligible_sets.append(fams)
        family_counts.update(fams)
        pair_counts.update(combinations(sorted(fams), 2))
    population = len(eligible_sets)

    rules = []
    for (a, b), pair_count in pair_counts.items():
        for antecedent, consequent in ((a, b), (b, a)):
            confidence = safe_ratio(pair_count, family_counts[antecedent])
            support = safe_ratio(pair_count, population)
            base_rate = safe_ratio(family_counts[consequent], population)
            lift = safe_ratio(confidence, base_rate)
            rules.append(
                {
                    "antecedent": antecedent,
                    "consequent": consequent,
                    "pair_count": pair_count,
                    "support": support,
                    "confidence": confidence,
                    "lift": lift,
                }
            )
    rules_df = pd.DataFrame(rules)

    def recommendation(families: set[str]) -> tuple[str, float, str]:
        existing = {f for f in families if f in FAMILY_LABELS and f not in {"avaliacao", "outros"}}
        if not existing or rules_df.empty:
            return "Avaliação de interesses e objetivos", 0.0, "Dados insuficientes para sugerir categoria."
        candidates = rules_df[
            rules_df["antecedent"].isin(existing)
            & ~rules_df["consequent"].isin(existing)
            & (rules_df["pair_count"] >= 8)
            & (rules_df["lift"] >= 0.90)
        ].copy()
        if candidates.empty:
            return "Avaliação de interesses e objetivos", 0.0, "Sem associação robusta com outras categorias."
        candidates["rule_score"] = (
            candidates["confidence"] * candidates["lift"].clip(lower=0.5, upper=2.0) * np.log1p(candidates["pair_count"])
        )
        grouped = candidates.groupby("consequent").agg(
            rule_score=("rule_score", "sum"),
            confidence=("confidence", "max"),
            pair_count=("pair_count", "max"),
        )
        best = grouped.sort_values(["rule_score", "pair_count"], ascending=False).iloc[0]
        key = grouped.sort_values(["rule_score", "pair_count"], ascending=False).index[0]
        rationale = (
            f"Afinidade comportamental: até {best['confidence']:.0%} dos clientes da(s) categoria(s) já usada(s) "
            f"também utilizam {FAMILY_LABELS[key].lower()} (base pareada: {int(best['pair_count'])})."
        )
        return FAMILY_LABELS[key], float(best["rule_score"]), rationale

    # Aggregate appointments at the person level. Unique visit days prevent several
    # procedures on the same day from overstating return frequency.
    profiles = []
    all_keys = sorted(set(attendance["client_key"]) | set(sales["client_key"]))
    spend_by_client = sales.groupby("client_key")["Valor Líquido_num"].sum()
    sale_count_by_client = sales.groupby("client_key")["ID Venda"].nunique()
    spend_values = spend_by_client[spend_by_client > 0]
    spend_p80 = float(spend_values.quantile(0.80)) if len(spend_values) else 0.0
    spend_max = float(spend_values.quantile(0.95)) if len(spend_values) else 1.0

    for key in all_keys:
        if not key:
            continue
        person_att = attendance[attendance["client_key"].eq(key)]
        person_resolved = resolved[resolved["client_key"].eq(key)]
        person_done = successful[successful["client_key"].eq(key)]
        visit_days = sorted(person_done["date"].dt.normalize().drop_duplicates().tolist())
        gaps = [(b - a).days for a, b in zip(visit_days, visit_days[1:]) if (b - a).days >= 0]
        median_gap = float(np.median(gaps)) if gaps else np.nan
        last_visit = max(visit_days) if visit_days else pd.NaT
        first_visit = min(visit_days) if visit_days else pd.NaT
        recency = int((REPORT_DATE - last_visit).days) if pd.notna(last_visit) else 9999
        attended_count = int(len(person_done))
        visit_day_count = int(len(visit_days))
        total_scheduled = int(len(person_att))
        non_attendance = int(person_att["status"].isin(["Desmarcado", "Cancelado", "Falhou"]).sum())
        resolved_count = int(len(person_resolved))
        attendance_rate = safe_ratio(attended_count, resolved_count)
        non_attendance_rate = safe_ratio(non_attendance, resolved_count)
        spend = float(spend_by_client.get(key, 0.0))
        sale_count = int(sale_count_by_client.get(key, 0))
        families = all_family_sets.get(key, set())
        known_families = {f for f in families if f not in {"avaliacao", "outros"}}
        opportunity, affinity_score, affinity_reason = recommendation(known_families)

        recency_points = 20 if recency <= 30 else 16 if recency <= 60 else 12 if recency <= 90 else 6 if recency <= 180 else 2 if recency <= 365 else 0
        frequency_points = min(20.0, visit_day_count * 2.5)
        regularity_points = (
            20 if median_gap <= 45 else 16 if median_gap <= 90 else 11 if median_gap <= 120 else 6 if median_gap <= 180 else 2
        ) if not np.isnan(median_gap) else 0
        reliability_points = attendance_rate * 15
        spend_points = min(20.0, safe_ratio(spend, spend_max) * 20) if spend_max else 0
        cross_points = 10 if len(known_families) == 1 else 7 if len(known_families) == 2 else 3 if len(known_families) >= 3 else 0
        score = round(recency_points + frequency_points + regularity_points + reliability_points + spend_points + cross_points, 1)

        if spend >= spend_p80 and recency <= 90 and visit_day_count >= 3:
            segment = "VIP — retenção e cross-sell"
        elif 91 <= recency <= 365 and visit_day_count >= 3 and (np.isnan(median_gap) or median_gap <= 150):
            segment = "Reativação"
        elif recency <= 90 and visit_day_count >= 3 and len(known_families) <= 2:
            segment = "Cross-sell"
        elif recency <= 120 and visit_day_count >= 3:
            segment = "Retenção"
        elif non_attendance_rate >= 0.35 and attended_count >= 1:
            segment = "Recuperação de agenda"
        else:
            segment = "Nutrição/baixa prioridade"

        if opportunity == "Emagrecimento/metabólico":
            approach = "Somente conteúdo educativo e convite para avaliação médica; não anunciar medicamento sujeito a prescrição ao público."
        elif segment == "Recuperação de agenda":
            approach = "Contato de acolhimento e facilidade para reagendar; não iniciar com oferta."
        elif segment == "Reativação":
            approach = "Mensagem personalizada lembrando o histórico e convite para reavaliação."
        elif segment.startswith("VIP"):
            approach = "Contato consultivo individual, benefício de continuidade e avaliação da categoria complementar."
        else:
            approach = "Convite para avaliação da categoria complementar, sem prometer resultado clínico."

        profiles.append(
            {
                "client_key": key,
                "Cliente": display_name.get(key, key.title()),
                "Celular": phone.get(key, ""),
                "Segmento": segment,
                "Prioridade": score,
                "Última visita": last_visit.date() if pd.notna(last_visit) else None,
                "Dias sem visita": recency if recency < 9999 else None,
                "Dias comparecidos": visit_day_count,
                "Sessões realizadas": attended_count,
                "Taxa de comparecimento": attendance_rate,
                "Intervalo mediano (dias)": median_gap if not np.isnan(median_gap) else None,
                "Vendas 12m": sale_count,
                "Valor vendido 12m": spend,
                "Categorias já usadas": ", ".join(sorted(FAMILY_LABELS[f] for f in known_families)) or "Não classificado",
                "Oportunidade para avaliação": opportunity,
                "Por que entrou na lista": affinity_reason,
                "Abordagem sugerida": approach,
                "Taxa de não comparecimento": non_attendance_rate,
                "Primeira visita": first_visit.date() if pd.notna(first_visit) else None,
                "Afinidade": affinity_score,
            }
        )

    profiles_df = pd.DataFrame(profiles)
    # Treatment-opportunity list: recovery cases stay in aggregate marketing
    # segments because the first contact should focus on agenda friction, not an
    # offer. All qualified treatment candidates remain available for filtering.
    candidate_segments = {
        "VIP — retenção e cross-sell",
        "Reativação",
        "Cross-sell",
        "Retenção",
    }
    candidates = profiles_df[
        profiles_df["Segmento"].isin(candidate_segments)
        & profiles_df["Dias sem visita"].notna()
        & (profiles_df["Dias sem visita"] <= 365)
    ].copy()
    candidates = candidates.sort_values(["Prioridade", "Valor vendido 12m"], ascending=False)
    return profiles_df, candidates, rules_df, family_counts, pair_counts


def aggregate_metrics(sales: pd.DataFrame, attendance: pd.DataFrame, movement: pd.DataFrame, profiles: pd.DataFrame):
    sales_gross = float(sales["Valor Bruto_num"].sum())
    sales_discount = float(sales["Valor Desconto_num"].sum())
    sales_net = float(sales["Valor Líquido_num"].sum())
    sales_clients = int(sales["client_key"].nunique())
    source_missing = sales["source"].eq("Não informado")

    confirmed = movement[movement["confirmed"]]
    pending = movement[~movement["confirmed"]]
    confirmed_entries = float(confirmed.loc[confirmed["Tipo"].eq("E"), "Vlr. Líquido_num"].sum())
    confirmed_outflows = float(confirmed.loc[confirmed["Tipo"].eq("S"), "Vlr. Líquido_num"].sum())
    pending_entries = float(pending.loc[pending["Tipo"].eq("E"), "Vlr. Líquido_num"].sum())
    pending_outflows = float(pending.loc[pending["Tipo"].eq("S"), "Vlr. Líquido_num"].sum())

    resolved = attendance[attendance["status"].isin(["Atendido", "Desmarcado", "Cancelado", "Falhou"])]
    attended = attendance[attendance["status"].eq("Atendido")]
    non_attended = attendance[attendance["status"].isin(["Desmarcado", "Cancelado", "Falhou"])]
    completed_rate = safe_ratio(len(attended), len(resolved))
    lost_minutes = float(non_attended["minutes"].sum())

    # Return/funnel types are exceptionally rare; this is a tracking-quality KPI.
    special_type_count = int(attendance["Tipo"].isin(["Avaliação", "Retorno", "Consulta"]).sum())

    spend_by_client = sales.groupby("client_key")["Valor Líquido_num"].sum().sort_values(ascending=False)
    top10_share = safe_ratio(float(spend_by_client.head(10).sum()), sales_net)
    repeat_sales_clients = int((sales.groupby("client_key")["ID Venda"].nunique() >= 2).sum())

    # Window comparison excludes no days: both windows contain 90 calendar days.
    current_start = REPORT_DATE - pd.Timedelta(days=89)
    prior_end = current_start - pd.Timedelta(days=1)
    prior_start = prior_end - pd.Timedelta(days=89)
    sales_90 = float(sales.loc[sales["date"].between(current_start, REPORT_DATE), "Valor Líquido_num"].sum())
    sales_prev_90 = float(sales.loc[sales["date"].between(prior_start, prior_end), "Valor Líquido_num"].sum())

    regular = profiles[
        (profiles["Dias comparecidos"] >= 3)
        & profiles["Intervalo mediano (dias)"].notna()
        & (profiles["Intervalo mediano (dias)"] <= 90)
    ]
    reactivation = profiles[
        (profiles["Dias comparecidos"] >= 3)
        & profiles["Dias sem visita"].between(91, 365, inclusive="both")
        & profiles["Intervalo mediano (dias)"].fillna(9999).le(150)
    ]

    metrics = {
        "period_sales": [sales["date"].min().date().isoformat(), sales["date"].max().date().isoformat()],
        "period_attendance": [attendance["date"].min().date().isoformat(), attendance["date"].max().date().isoformat()],
        "period_movement_due": [movement["Vencimento_date"].min().date().isoformat(), movement["Vencimento_date"].max().date().isoformat()],
        "sales_count": int(sales["ID Venda"].nunique()),
        "sales_clients": sales_clients,
        "sales_gross": sales_gross,
        "sales_discount": sales_discount,
        "sales_net": sales_net,
        "discount_rate": safe_ratio(sales_discount, sales_gross),
        "average_ticket": safe_ratio(sales_net, len(sales)),
        "median_ticket": float(sales["Valor Líquido_num"].median()),
        "repeat_sales_clients": repeat_sales_clients,
        "repeat_sales_client_rate": safe_ratio(repeat_sales_clients, sales_clients),
        "top10_client_revenue_share": top10_share,
        "sales_90": sales_90,
        "sales_prev_90": sales_prev_90,
        "sales_90_change": safe_ratio(sales_90 - sales_prev_90, sales_prev_90),
        "source_missing_sales_rate": float(source_missing.mean()),
        "source_missing_revenue_rate": safe_ratio(float(sales.loc[source_missing, "Valor Líquido_num"].sum()), sales_net),
        "confirmed_entries": confirmed_entries,
        "confirmed_outflows": confirmed_outflows,
        "movement_net": confirmed_entries - confirmed_outflows,
        "pending_entries": pending_entries,
        "pending_outflows": pending_outflows,
        "pending_net": pending_entries - pending_outflows,
        "fees": float(confirmed["Taxas_num"].sum()),
        "fees_rate_entries": safe_ratio(float(confirmed["Taxas_num"].sum()), confirmed_entries),
        "sales_to_receipts_gap": sales_net - confirmed_entries,
        "receipts_coverage_sales": safe_ratio(confirmed_entries, sales_net),
        "appointments": int(len(attendance)),
        "attended": int(len(attended)),
        "attendance_clients": int(attendance["client_key"].nunique()),
        "attended_clients": int(attended["client_key"].nunique()),
        "completed_rate": completed_rate,
        "descheduled_rate": safe_ratio(int((attendance["status"] == "Desmarcado").sum()), len(resolved)),
        "cancelled_rate": safe_ratio(int((attendance["status"] == "Cancelado").sum()), len(resolved)),
        "failed_rate": safe_ratio(int((attendance["status"] == "Falhou").sum()), len(resolved)),
        "lost_hours": lost_minutes / 60.0,
        "special_type_count": special_type_count,
        "special_type_rate": safe_ratio(special_type_count, len(attendance)),
        "regular_clients": int(len(regular)),
        "reactivation_pool": int(len(reactivation)),
    }
    return metrics


def add_title(ws, title: str, subtitle: str | None = None):
    ws.merge_cells("A1:H1")
    ws["A1"] = title
    ws["A1"].font = Font(size=20, bold=True, color=WHITE)
    ws["A1"].fill = PatternFill("solid", fgColor=NAVY)
    ws["A1"].alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 34
    if subtitle:
        ws.merge_cells("A2:H2")
        ws["A2"] = subtitle
        ws["A2"].font = Font(size=10, color=GRAY, italic=True)
        ws["A2"].alignment = Alignment(wrap_text=True, vertical="center")
        ws.row_dimensions[2].height = 28


def style_header(row):
    for cell in row:
        cell.font = Font(bold=True, color=WHITE)
        cell.fill = PatternFill("solid", fgColor=BLUE)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(bottom=THIN_GRAY)


def add_table(ws, min_row: int, max_row: int, min_col: int, max_col: int, name: str):
    if max_row <= min_row:
        return
    from openpyxl.utils import get_column_letter

    ref = f"{get_column_letter(min_col)}{min_row}:{get_column_letter(max_col)}{max_row}"
    table = Table(displayName=name, ref=ref)
    table.tableStyleInfo = TableStyleInfo(
        name="TableStyleMedium2", showFirstColumn=False, showLastColumn=False, showRowStripes=True, showColumnStripes=False
    )
    ws.add_table(table)


def autosize(ws, max_width: int = 42):
    from openpyxl.utils import get_column_letter

    for idx in range(1, ws.max_column + 1):
        values = []
        for row in range(1, min(ws.max_row, 400) + 1):
            value = ws.cell(row, idx).value
            if value is not None:
                values.append(len(str(value)))
        width = min(max(values or [8]) + 2, max_width)
        ws.column_dimensions[get_column_letter(idx)].width = max(10, width)


def source_comment(cell):
    cell.comment = Comment(SOURCE_COMMENT, "Codex")


def write_dataframe(ws, df: pd.DataFrame, start_row: int, table_name: str | None = None):
    for col_idx, col in enumerate(df.columns, 1):
        ws.cell(start_row, col_idx, col)
    style_header(ws[start_row])
    for row_idx, row in enumerate(df.itertuples(index=False, name=None), start_row + 1):
        for col_idx, value in enumerate(row, 1):
            if isinstance(value, pd.Timestamp):
                value = value.date()
            if pd.isna(value) if not isinstance(value, (set, list, tuple, dict)) else False:
                value = None
            if isinstance(value, str) and value.startswith("="):
                value = "'" + value
            ws.cell(row_idx, col_idx, value)
    if table_name:
        add_table(ws, start_row, start_row + len(df), 1, len(df.columns), table_name)


def build_workbook(
    sales: pd.DataFrame,
    attendance: pd.DataFrame,
    movement: pd.DataFrame,
    profiles: pd.DataFrame,
    candidates: pd.DataFrame,
    rules_df: pd.DataFrame,
    metrics: dict,
):
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    wb.calculation.fullCalcOnLoad = True
    wb.calculation.forceFullCalc = True

    # --- Summary
    ws = wb.active
    ws.title = "Resumo Executivo"
    ws.sheet_view.showGridLines = False
    add_title(ws, "Relatório Executivo — Belle Software", "LUDMILLA RABELO ESTÉTICA AVANÇADA | corte em 19/08/2026")

    kpis = [
        ("Vendas líquidas (12m)", metrics["sales_net"], 'R$ #,##0.00'),
        ("Entradas confirmadas", metrics["confirmed_entries"], 'R$ #,##0.00'),
        ("Saldo do recorte*", metrics["movement_net"], 'R$ #,##0.00'),
        ("Ticket médio", metrics["average_ticket"], 'R$ #,##0.00'),
        ("Taxa de comparecimento", metrics["completed_rate"], '0.0%'),
        ("Vendas sem origem", metrics["source_missing_sales_rate"], '0.0%'),
        ("Clientes regulares", metrics["regular_clients"], '0'),
        ("Base de reativação", metrics["reactivation_pool"], '0'),
    ]
    positions = [(4, 1), (4, 3), (4, 5), (4, 7), (7, 1), (7, 3), (7, 5), (7, 7)]
    for (label, value, fmt), (row, col) in zip(kpis, positions):
        ws.merge_cells(start_row=row, start_column=col, end_row=row, end_column=col + 1)
        ws.merge_cells(start_row=row + 1, start_column=col, end_row=row + 2, end_column=col + 1)
        ws.cell(row, col, label)
        ws.cell(row, col).font = Font(bold=True, color=GRAY, size=10)
        ws.cell(row, col).fill = PatternFill("solid", fgColor=LIGHT_GRAY)
        ws.cell(row, col).alignment = Alignment(horizontal="center")
        ws.cell(row + 1, col, value)
        ws.cell(row + 1, col).font = Font(bold=True, color=NAVY, size=18)
        ws.cell(row + 1, col).fill = PatternFill("solid", fgColor=LIGHT_GRAY)
        ws.cell(row + 1, col).alignment = Alignment(horizontal="center", vertical="center")
        ws.cell(row + 1, col).number_format = fmt
        source_comment(ws.cell(row + 1, col))

    ws["A11"] = "Leitura executiva"
    ws["A11"].font = Font(size=14, bold=True, color=NAVY)
    insights = [
        f"Receita de vendas: R$ {metrics['sales_net']:,.2f}; entradas confirmadas cobrem {metrics['receipts_coverage_sales']:.1%} desse valor. Não equivale a conciliação.",
        f"Há R$ {metrics['pending_entries']:,.2f} a receber e R$ {metrics['pending_outflows']:,.2f} a pagar no recorte, exposição líquida pendente de R$ {metrics['pending_net']:,.2f}.",
        f"{metrics['source_missing_sales_rate']:.1%} das vendas não têm origem de cliente; o principal bloqueio para medir CAC/ROI é de captura de dados.",
        f"A taxa de comparecimento resolvido é {metrics['completed_rate']:.1%}; desmarcações, cancelamentos e faltas consumiram aproximadamente {metrics['lost_hours']:,.0f} horas agendadas em 24 meses.",
        f"O sistema tem só {metrics['special_type_count']} registros classificados como avaliação/consulta/retorno em {metrics['appointments']:,} agendamentos; o funil clínico-comercial está subregistrado.",
        f"A base comportamental identificou {metrics['reactivation_pool']} clientes regulares sem visita há 91–365 dias para reativação personalizada.",
    ]
    for i, text in enumerate(insights, 12):
        ws.merge_cells(start_row=i, start_column=1, end_row=i, end_column=8)
        ws.cell(i, 1, "• " + text.replace(",", ".", 0))
        ws.cell(i, 1).alignment = Alignment(wrap_text=True, vertical="top")
        ws.cell(i, 1).font = Font(size=10, color=BLACK)
        ws.row_dimensions[i].height = 32

    ws["A19"] = "Prioridades para os próximos 90 dias"
    ws["A19"].font = Font(size=14, bold=True, color=NAVY)
    priorities = [
        "1. Tornar obrigatórios origem do cliente e tipo de atendimento; revisar 20 cadastros por semana.",
        "2. Rodar ondas semanais de reativação e cross-sell com grupos de controle e consentimento registrado.",
        "3. Implantar lembretes 48h/4h e confirmação ativa para reduzir a perda de agenda em 20% relativo.",
        "4. Conciliar mensalmente vendas, recebimentos, taxas e despesas; o saldo deste arquivo não é lucro.",
        "5. Revisar mix de pagamento e taxas, priorizando PIX quando adequado sem eliminar conveniência de parcelamento.",
    ]
    for i, text in enumerate(priorities, 20):
        ws.merge_cells(start_row=i, start_column=1, end_row=i, end_column=8)
        ws.cell(i, 1, text)
        ws.cell(i, 1).alignment = Alignment(wrap_text=True)
        ws.row_dimensions[i].height = 24
    ws["A26"] = "* Saldo do recorte = entradas confirmadas − saídas confirmadas no relatório de movimentação. Não representa lucro, pois a captura de despesas parece incompleta."
    ws.merge_cells("A26:H26")
    ws["A26"].font = Font(italic=True, size=9, color=GRAY)
    ws["A26"].alignment = Alignment(wrap_text=True)
    for col in range(1, 9):
        ws.column_dimensions[chr(64 + col)].width = 17

    # --- Finance monthly
    ws_fin = wb.create_sheet("Financeiro Mensal")
    ws_fin.sheet_view.showGridLines = False
    add_title(ws_fin, "Financeiro mensal", "Vendas por lançamento; movimentação por vencimento. Valores de saída não permitem inferir lucro.")
    sale_monthly = sales.groupby(sales["date"].dt.to_period("M")).agg(
        Vendas=("ID Venda", "nunique"),
        Clientes=("client_key", "nunique"),
        Bruto=("Valor Bruto_num", "sum"),
        Descontos=("Valor Desconto_num", "sum"),
        Líquido=("Valor Líquido_num", "sum"),
    )
    sale_monthly.index = sale_monthly.index.astype(str)

    move = movement.copy()
    move["Mês"] = move["Vencimento_date"].dt.to_period("M").astype(str)
    buckets = {}
    for month, group in move.groupby("Mês"):
        buckets[month] = {
            "Entradas confirmadas": group.loc[group["confirmed"] & group["Tipo"].eq("E"), "Vlr. Líquido_num"].sum(),
            "Saídas confirmadas": group.loc[group["confirmed"] & group["Tipo"].eq("S"), "Vlr. Líquido_num"].sum(),
            "A receber": group.loc[~group["confirmed"] & group["Tipo"].eq("E"), "Vlr. Líquido_num"].sum(),
            "A pagar": group.loc[~group["confirmed"] & group["Tipo"].eq("S"), "Vlr. Líquido_num"].sum(),
            "Taxas": group.loc[group["confirmed"], "Taxas_num"].sum(),
        }
    move_monthly = pd.DataFrame.from_dict(buckets, orient="index")
    all_months = sorted(set(sale_monthly.index) | set(move_monthly.index))
    rows = []
    for month in all_months:
        rows.append(
            {
                "Mês": month,
                "Vendas": float(sale_monthly.loc[month, "Líquido"]) if month in sale_monthly.index else 0,
                "Entradas confirmadas": float(move_monthly.loc[month, "Entradas confirmadas"]) if month in move_monthly.index else 0,
                "Saídas confirmadas": float(move_monthly.loc[month, "Saídas confirmadas"]) if month in move_monthly.index else 0,
                "Saldo do recorte": None,
                "A receber": float(move_monthly.loc[month, "A receber"]) if month in move_monthly.index else 0,
                "A pagar": float(move_monthly.loc[month, "A pagar"]) if month in move_monthly.index else 0,
                "Taxas": float(move_monthly.loc[month, "Taxas"]) if month in move_monthly.index else 0,
                "Variação vendas": None,
            }
        )
    fin_df = pd.DataFrame(rows)
    write_dataframe(ws_fin, fin_df, 4, "tblFinanceiroMensal")
    for r in range(5, 5 + len(fin_df)):
        ws_fin.cell(r, 5, f"=C{r}-D{r}")
        ws_fin.cell(r, 9, None if r == 5 else f'=IFERROR(B{r}/B{r-1}-1,0)')
        for c in range(2, 9):
            ws_fin.cell(r, c).number_format = 'R$ #,##0.00;[Red]-R$ #,##0.00' if c != 9 else '0.0%'
    ws_fin.freeze_panes = "A5"
    source_comment(ws_fin["B5"])
    chart = BarChart()
    chart.type = "col"
    chart.style = 10
    chart.title = "Vendas e entradas confirmadas por mês"
    chart.y_axis.title = "R$"
    chart.x_axis.title = "Mês"
    chart.add_data(Reference(ws_fin, min_col=2, max_col=3, min_row=4, max_row=4 + len(fin_df)), titles_from_data=True)
    chart.set_categories(Reference(ws_fin, min_col=1, min_row=5, max_row=4 + len(fin_df)))
    chart.height = 8
    chart.width = 18
    ws_fin.add_chart(chart, "K4")
    autosize(ws_fin)

    # --- Payment methods
    ws_pay = wb.create_sheet("Meios de Pagamento")
    ws_pay.sheet_view.showGridLines = False
    add_title(ws_pay, "Meios de pagamento", "Entradas confirmadas no relatório de movimentação")
    paid_entries = movement[movement["confirmed"] & movement["Tipo"].eq("E")]
    pay = paid_entries.groupby("payment_method").agg(
        Transações=("Cód.", "count"), Valor=("Vlr. Líquido_num", "sum"), Taxas=("Taxas_num", "sum")
    ).sort_values("Valor", ascending=False).reset_index().rename(columns={"payment_method": "Meio de pagamento"})
    pay["Participação"] = pay["Valor"] / pay["Valor"].sum()
    pay["Taxa efetiva"] = pay["Taxas"] / pay["Valor"].replace(0, np.nan)
    write_dataframe(ws_pay, pay, 4, "tblMeiosPagamento")
    for r in range(5, 5 + len(pay)):
        ws_pay.cell(r, 3).number_format = 'R$ #,##0.00'
        ws_pay.cell(r, 4).number_format = 'R$ #,##0.00'
        ws_pay.cell(r, 5).number_format = '0.0%'
        ws_pay.cell(r, 6).number_format = '0.0%'
    ws_pay.freeze_panes = "A5"
    source_comment(ws_pay["C5"])
    autosize(ws_pay)

    # --- Marketing sources
    ws_mkt = wb.create_sheet("Marketing e Origem")
    ws_mkt.sheet_view.showGridLines = False
    add_title(ws_mkt, "Marketing e origem", "Oportunidade principal: governança de dados para atribuição de receita e ROI")
    source_df = sales.groupby("source").agg(
        Vendas=("ID Venda", "nunique"), Clientes=("client_key", "nunique"), Receita=("Valor Líquido_num", "sum")
    ).sort_values("Receita", ascending=False).reset_index().rename(columns={"source": "Origem"})
    source_df["Ticket médio"] = source_df["Receita"] / source_df["Vendas"]
    source_df["% da receita"] = source_df["Receita"] / source_df["Receita"].sum()
    write_dataframe(ws_mkt, source_df, 4, "tblOrigens")
    for r in range(5, 5 + len(source_df)):
        ws_mkt.cell(r, 4).number_format = 'R$ #,##0.00'
        ws_mkt.cell(r, 5).number_format = 'R$ #,##0.00'
        ws_mkt.cell(r, 6).number_format = '0.0%'
    source_comment(ws_mkt["D5"])

    segment_start = 8 + len(source_df)
    ws_mkt.cell(segment_start, 1, "Segmentos acionáveis")
    ws_mkt.cell(segment_start, 1).font = Font(size=14, bold=True, color=NAVY)
    segment_df = profiles.groupby("Segmento").agg(
        Clientes=("client_key", "count"),
        Receita_12m=("Valor vendido 12m", "sum"),
        Visitas_realizadas=("Sessões realizadas", "sum"),
    ).sort_values("Clientes", ascending=False).reset_index()
    segment_df["Receita média/cliente"] = segment_df["Receita_12m"] / segment_df["Clientes"]
    write_dataframe(ws_mkt, segment_df, segment_start + 1, "tblSegmentos")
    for r in range(segment_start + 2, segment_start + 2 + len(segment_df)):
        ws_mkt.cell(r, 3).number_format = 'R$ #,##0.00'
        ws_mkt.cell(r, 5).number_format = 'R$ #,##0.00'
    ws_mkt.freeze_panes = "A5"
    autosize(ws_mkt)

    # --- Treatment/family performance
    ws_tr = wb.create_sheet("Tratamentos e Categorias")
    ws_tr.sheet_view.showGridLines = False
    add_title(ws_tr, "Tratamentos e categorias", "Receita é rateada igualmente quando uma venda contém mais de uma categoria; uso apenas direcional")
    family_rows = []
    for fam_set, client_key, sale_id, net_value in sales[
        ["families", "client_key", "ID Venda", "Valor Líquido_num"]
    ].itertuples(index=False, name=None):
        fams = {f for f in fam_set if f != "avaliacao"} or {"outros"}
        allocated = net_value / len(fams)
        for fam in fams:
            family_rows.append(
                {"family": fam, "client": client_key, "sale": sale_id, "allocated": allocated}
            )
    fam_df = pd.DataFrame(family_rows)
    family_summary = fam_df.groupby("family").agg(
        Vendas=("sale", "nunique"), Clientes=("client", "nunique"), Receita_rateada=("allocated", "sum")
    ).sort_values("Receita_rateada", ascending=False).reset_index()
    family_summary["Categoria"] = family_summary["family"].map(FAMILY_LABELS)
    family_summary["Ticket rateado"] = family_summary["Receita_rateada"] / family_summary["Vendas"]
    family_summary["% receita"] = family_summary["Receita_rateada"] / family_summary["Receita_rateada"].sum()
    family_summary = family_summary[["Categoria", "Vendas", "Clientes", "Receita_rateada", "Ticket rateado", "% receita"]]
    write_dataframe(ws_tr, family_summary, 4, "tblCategorias")
    for r in range(5, 5 + len(family_summary)):
        ws_tr.cell(r, 4).number_format = 'R$ #,##0.00'
        ws_tr.cell(r, 5).number_format = 'R$ #,##0.00'
        ws_tr.cell(r, 6).number_format = '0.0%'
    top_start = 8 + len(family_summary)
    ws_tr.cell(top_start, 1, "Itens mais vendidos")
    ws_tr.cell(top_start, 1).font = Font(size=14, bold=True, color=NAVY)
    item_df = sales.groupby("item").agg(
        Vendas=("ID Venda", "nunique"), Clientes=("client_key", "nunique"), Receita=("Valor Líquido_num", "sum")
    ).sort_values("Receita", ascending=False).head(30).reset_index().rename(columns={"item": "Item/Plano"})
    item_df["Ticket médio"] = item_df["Receita"] / item_df["Vendas"]
    write_dataframe(ws_tr, item_df, top_start + 1, "tblTopItens")
    for r in range(top_start + 2, top_start + 2 + len(item_df)):
        ws_tr.cell(r, 4).number_format = 'R$ #,##0.00'
        ws_tr.cell(r, 5).number_format = 'R$ #,##0.00'
    ws_tr.freeze_panes = "A5"
    autosize(ws_tr, 54)

    # --- Attendance monthly/status
    ws_att = wb.create_sheet("Atendimentos")
    ws_att.sheet_view.showGridLines = False
    add_title(ws_att, "Atendimentos e retorno", "Taxa de comparecimento = atendidos ÷ (atendidos + desmarcados + cancelados + faltas)")
    att = attendance.copy()
    att["Mês"] = att["date"].dt.to_period("M").astype(str)
    status_month = att.pivot_table(index="Mês", columns="status", values="ID", aggfunc="count", fill_value=0)
    for col in ["Atendido", "Desmarcado", "Cancelado", "Falhou", "Confirmado", "Marcado"]:
        if col not in status_month.columns:
            status_month[col] = 0
    status_month = status_month.reset_index()
    status_month["Resolvidos"] = status_month[["Atendido", "Desmarcado", "Cancelado", "Falhou"]].sum(axis=1)
    status_month["Taxa comparecimento"] = status_month["Atendido"] / status_month["Resolvidos"].replace(0, np.nan)
    status_month["Total"] = status_month[["Atendido", "Desmarcado", "Cancelado", "Falhou", "Confirmado", "Marcado"]].sum(axis=1)
    status_month = status_month[["Mês", "Total", "Atendido", "Desmarcado", "Cancelado", "Falhou", "Confirmado", "Marcado", "Taxa comparecimento"]]
    write_dataframe(ws_att, status_month, 4, "tblAtendimentosMensais")
    for r in range(5, 5 + len(status_month)):
        ws_att.cell(r, 9).number_format = '0.0%'
    ws_att.freeze_panes = "A5"
    source_comment(ws_att["B5"])
    line = LineChart()
    line.title = "Atendidos e desmarcados por mês"
    line.add_data(Reference(ws_att, min_col=3, max_col=4, min_row=4, max_row=4 + len(status_month)), titles_from_data=True)
    line.set_categories(Reference(ws_att, min_col=1, min_row=5, max_row=4 + len(status_month)))
    line.height = 8
    line.width = 18
    ws_att.add_chart(line, "K4")

    status_counts = attendance["status"].value_counts().rename_axis("Status").reset_index(name="Quantidade")
    status_start = 8 + len(status_month)
    write_dataframe(ws_att, status_counts, status_start, "tblStatusAtendimento")
    pie = PieChart()
    pie.title = "Distribuição de status"
    pie.add_data(Reference(ws_att, min_col=2, min_row=status_start, max_row=status_start + len(status_counts)), titles_from_data=True)
    pie.set_categories(Reference(ws_att, min_col=1, min_row=status_start + 1, max_row=status_start + len(status_counts)))
    pie.height = 7
    pie.width = 10
    ws_att.add_chart(pie, f"K{status_start}")
    autosize(ws_att)

    # --- Candidate list (restricted PII)
    ws_cand = wb.create_sheet("Clientes Prioritários")
    ws_cand.sheet_view.showGridLines = False
    add_title(
        ws_cand,
        "Clientes prioritários — uso interno restrito",
        "Contém dados pessoais. Usar apenas com base legal/consentimento aplicável e respeitar opt-out. Oportunidade não é prescrição clínica.",
    )
    out_cols = [
        "Cliente",
        "Celular",
        "Segmento",
        "Prioridade",
        "Última visita",
        "Dias sem visita",
        "Dias comparecidos",
        "Sessões realizadas",
        "Taxa de comparecimento",
        "Intervalo mediano (dias)",
        "Vendas 12m",
        "Valor vendido 12m",
        "Categorias já usadas",
        "Oportunidade para avaliação",
        "Por que entrou na lista",
        "Abordagem sugerida",
    ]
    cand_out = candidates[out_cols].copy()
    write_dataframe(ws_cand, cand_out, 4, "tblClientesPrioritarios")
    for r in range(5, 5 + len(cand_out)):
        ws_cand.cell(r, 4).number_format = '0.0'
        ws_cand.cell(r, 5).number_format = 'dd/mm/yyyy'
        ws_cand.cell(r, 9).number_format = '0.0%'
        ws_cand.cell(r, 12).number_format = 'R$ #,##0.00'
        for c in (13, 14, 15, 16):
            ws_cand.cell(r, c).alignment = Alignment(wrap_text=True, vertical="top")
    if len(cand_out):
        ws_cand.conditional_formatting.add(
            f"D5:D{4 + len(cand_out)}",
            ColorScaleRule(start_type="min", start_color="F8696B", mid_type="percentile", mid_value=50, mid_color="FFEB84", end_type="max", end_color="63BE7B"),
        )
        ws_cand.conditional_formatting.add(
            f"C5:C{4 + len(cand_out)}",
            FormulaRule(formula=['ISNUMBER(SEARCH("Reativação",C5))'], fill=PatternFill("solid", fgColor=GOLD)),
        )
    ws_cand.freeze_panes = "A5"
    source_comment(ws_cand["A5"])
    autosize(ws_cand, 52)

    # --- Association rules
    ws_assoc = wb.create_sheet("Afinidades de Categorias")
    ws_assoc.sheet_view.showGridLines = False
    add_title(ws_assoc, "Afinidades entre categorias", "Associações observadas, não causalidade nem indicação clínica")
    if rules_df.empty:
        assoc = pd.DataFrame(columns=["Categoria de origem", "Categoria complementar", "Clientes em comum", "Suporte", "Confiança", "Lift"])
    else:
        assoc = rules_df.sort_values(["pair_count", "confidence"], ascending=False).copy()
        assoc["Categoria de origem"] = assoc["antecedent"].map(FAMILY_LABELS)
        assoc["Categoria complementar"] = assoc["consequent"].map(FAMILY_LABELS)
        assoc = assoc.rename(columns={"pair_count": "Clientes em comum", "support": "Suporte", "confidence": "Confiança", "lift": "Lift"})
        assoc = assoc[["Categoria de origem", "Categoria complementar", "Clientes em comum", "Suporte", "Confiança", "Lift"]]
    write_dataframe(ws_assoc, assoc, 4, "tblAfinidades")
    for r in range(5, 5 + len(assoc)):
        ws_assoc.cell(r, 4).number_format = '0.0%'
        ws_assoc.cell(r, 5).number_format = '0.0%'
        ws_assoc.cell(r, 6).number_format = '0.00'
    ws_assoc.freeze_panes = "A5"
    autosize(ws_assoc)

    # --- 90-day plan
    ws_plan = wb.create_sheet("Plano 90 Dias")
    ws_plan.sheet_view.showGridLines = False
    add_title(ws_plan, "Plano de ação — 90 dias", "Proposta de execução para dona, recepção, marketing e financeiro")
    plan_rows = [
        ["Semana 1", "Dados", "Padronizar origem do cliente e tipo de atendimento", "Recepção", "≥95% das novas vendas com origem", "Auditar 20 cadastros/semana"],
        ["Semanas 1–2", "Financeiro", "Conciliar vendas, recebimentos, taxas e saídas", "Financeiro/dona", "Diferença explicada por competência e parcelamento", "Não tratar saldo do recorte como lucro"],
        ["Semanas 1–4", "Agenda", "Lembretes 48h e 4h + confirmação ativa", "Recepção", "Reduzir não comparecimento em 20% relativo", "Separar falta de desmarcação com antecedência"],
        ["Semanas 2–6", "Reativação", "Contatar 25–30 clientes prioritários por semana", "Marketing/recepção", "≥15% de agendamento e ≥10% de comparecimento", "Usar grupo de controle de 10%"],
        ["Semanas 3–8", "Cross-sell", "Pilotar convite para avaliação de categoria complementar", "Especialista + marketing", "≥12% de agendamento", "Sem promessas clínicas; validar indicação"],
        ["Mês 2", "Pagamentos", "Revisar taxas e conveniência por meio de pagamento", "Dona/financeiro", "Reduzir taxa efetiva sem perder conversão", "Acompanhar PIX, cartão e boleto separadamente"],
        ["Mês 2", "Conteúdo", "Criar campanhas por intenção: facial, corporal e avaliação profissional", "Marketing", "CTR, leads, agenda e receita por origem", "Não anunciar medicamento sujeito a prescrição ao público"],
        ["Mês 3", "Retenção", "Cadência 30/60/90 dias pós-visita", "CRM/recepção", "Aumentar clientes com 2+ compras", "Respeitar opt-out e consentimento"],
        ["Mês 3", "Gestão", "Reunião mensal de indicadores", "Dona + líderes", "Decisões e responsáveis registrados", "Revisar painel e lista prioritária"],
    ]
    plan_df = pd.DataFrame(plan_rows, columns=["Prazo", "Frente", "Ação", "Responsável", "Meta", "Observação"])
    write_dataframe(ws_plan, plan_df, 4, "tblPlano90Dias")
    for row in ws_plan.iter_rows(min_row=5, max_row=4 + len(plan_df)):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws_plan.row_dimensions[row[0].row].height = 44
    ws_plan.freeze_panes = "A5"
    autosize(ws_plan, 48)

    # --- Methodology
    ws_met = wb.create_sheet("Metodologia")
    ws_met.sheet_view.showGridLines = False
    add_title(ws_met, "Metodologia, fontes e limites", "Leia antes de tomar decisões financeiras, clínicas ou de contato")
    methodology = [
        ("Empresa", "LUDMILLA RABELO ESTÉTICA AVANÇADA"),
        ("Corte", "19/08/2026 — America/Sao_Paulo"),
        ("Vendas", "Demonstrativo de Vendas - Detalhado, lançamento de 19/08/2025 a 19/08/2026; 897 vendas."),
        ("Atendimentos", "Relatório de Atendimentos, 19/08/2024 a 19/08/2026; 12.598 registros."),
        ("Movimentação", "Relatório de Movimentação - Resumido, vencimentos de 19/08/2025 a 19/08/2026; entradas/saídas confirmadas e pendentes."),
        ("Privacidade", "CPF/CNPJ foi excluído. Telefones aparecem apenas em Clientes Prioritários, para uso interno restrito e respeitando consentimento/opt-out."),
        ("Receita por categoria", "Vendas com várias categorias tiveram valor líquido rateado igualmente. É uma aproximação gerencial, não contabilidade por procedimento."),
        ("Comparecimento", "Atendido ÷ (Atendido + Desmarcado + Cancelado + Falhou). Confirmados/marcados não entram no denominador."),
        ("Regularidade", "Cliente com ≥3 dias comparecidos e intervalo mediano entre visitas ≤90 dias."),
        ("Reativação", "≥3 dias comparecidos, última visita entre 91 e 365 dias e intervalo mediano histórico ≤150 dias."),
        ("Afinidade", "Regras de coocorrência entre categorias usadas por clientes. Mínimo de 8 clientes pareados. Associação não prova causalidade."),
        ("Recomendação", "A lista sugere convite para avaliação profissional; não prescreve tratamento, medicamento ou procedimento."),
        ("Marketing de medicamentos", "Medicamentos sujeitos a prescrição não devem ser anunciados ao público geral. Oportunidades metabólicas devem usar conteúdo educativo e convite para avaliação médica, sem oferta de fármaco."),
        ("Limite financeiro", "O saldo do recorte não é lucro. O volume de saídas registradas é baixo frente às entradas e deve ser reconciliado com custos, folha, impostos e extratos."),
        ("Limite de atribuição", f"{metrics['source_missing_sales_rate']:.1%} das vendas não têm origem; CAC, ROAS e ROI por canal não podem ser calculados com confiabilidade."),
        ("Limite de funil", f"Somente {metrics['special_type_count']} atendimentos foram classificados como avaliação/consulta/retorno; taxas de conversão do funil são inconclusivas."),
        ("Anomalia", "Existe ao menos um lançamento com confirmação em 2021 e vencimento em 2026; revisar consistência de datas no financeiro."),
    ]
    for i, (label, text) in enumerate(methodology, 4):
        ws_met.cell(i, 1, label)
        ws_met.cell(i, 1).font = Font(bold=True, color=NAVY)
        ws_met.cell(i, 2, text)
        ws_met.cell(i, 2).alignment = Alignment(wrap_text=True, vertical="top")
        ws_met.row_dimensions[i].height = 38
    ws_met.column_dimensions["A"].width = 24
    ws_met.column_dimensions["B"].width = 110
    ws_met.freeze_panes = "A4"

    # Consistent tab colors and print setup.
    for sheet in wb.worksheets:
        sheet.sheet_properties.tabColor = BLUE
        sheet.page_setup.orientation = "landscape"
        sheet.page_setup.fitToWidth = 1
        sheet.sheet_properties.pageSetUpPr.fitToPage = True
        sheet.sheet_view.zoomScale = 90
        sheet.auto_filter.ref = sheet.auto_filter.ref

    wb.save(OUTPUT_PATH)
    return OUTPUT_PATH


def main():
    for path in (SALES_PATH, ATTENDANCE_PATH, MOVEMENT_PATH):
        if not path.exists():
            raise FileNotFoundError(path)
    sales = load_sales()
    attendance = load_attendance()
    movement = load_movement()
    profiles, candidates, rules_df, _, _ = build_client_profiles(sales, attendance)
    metrics = aggregate_metrics(sales, attendance, movement, profiles)
    path = build_workbook(sales, attendance, movement, profiles, candidates, rules_df, metrics)
    print(json.dumps({"output": str(path), "metrics": metrics, "candidates": int(len(candidates))}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
