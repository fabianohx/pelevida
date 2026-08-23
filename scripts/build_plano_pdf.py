"""Monta o PDF do plano de ataque: injeta as fontes e a lista do Lote 1 no template
e renderiza em A4 com o Chromium do Playwright."""
import asyncio
import html
import sys
import pathlib
import re

from playwright.async_api import async_playwright

from risco_queda import lote_risco

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
TPL = ROOT / "assets/plano.template.html"
FONTS = ROOT / "assets/fonts/fonts.css"
BUILD = ROOT / "tmp/plano_build.html"
PDF = ROOT / "output/acao/plano_de_ataque_belle.pdf"
SHOTS = ROOT / "tmp/plano_preview"


def brl(v):
    """Milhar com ponto, como se escreve em portugues."""
    return f"{v:,.0f}".replace(",", ".")


def lote1_rows():
    """Linhas da tabela do Lote 1, direto do modelo de risco."""
    lote = lote_risco()
    out = []
    for _, r in lote.iterrows():
        alerta = "risk" if r["sem_comprar"] >= 90 else ""
        fone = re.sub(r"^\((\d{2})\)\s*", r"(\1) ", str(r["fone"] or ""))
        out.append(
            "<tr>"
            + '<td class="tight"><span class="box"></span></td>'
            + f'<td class="tight">{html.escape(str(r["nome"]).title())}</td>'
            + f'<td class="tight nowrap">{html.escape(fone)}</td>'
            + f'<td class="tight num {alerta}">{r["sem_comprar"]:.0f} d</td>'
            + f'<td class="tight num dim">{r["sem_vir"]:.0f} d</td>'
            + f'<td class="tight nowrap">{r["sinal"]}</td>'
            + f'<td class="tight num">R$ {brl(r["valor12m"])}</td>'
            + "</tr>"
        )
    total = lote["valor12m"].sum()
    out.append(
        f'<tr class="tot"><td></td><td colspan="5">{len(lote)} clientes</td>'
        f'<td class="num">R$ {brl(total)}</td></tr>'
    )
    return "\n".join(out), len(lote), total


async def render():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        page = await browser.new_page()
        await page.goto(BUILD.as_uri())
        await page.emulate_media(media="print")
        await page.wait_for_timeout(600)
        await page.pdf(
            path=str(PDF),
            format="A4",
            print_background=True,
            display_header_footer=True,
            header_template="<div></div>",
            footer_template=(
                '<div style="width:100%;padding:0 15mm;font-family:Helvetica,sans-serif;'
                'font-size:7pt;color:#a49b8c;text-align:right;">'
                '<span class="pageNumber"></span></div>'
            ),
            margin={"top": "17mm", "bottom": "15mm", "left": "0", "right": "0"},
            prefer_css_page_size=True,
        )
        SHOTS.mkdir(parents=True, exist_ok=True)
        await page.set_viewport_size({"width": 794, "height": 1123})
        await page.screenshot(path=str(SHOTS / "full.png"), full_page=True)
        await browser.close()


rows, n, total = lote1_rows()
tpl = TPL.read_text()
tpl = tpl.replace("/*FONTS*/", FONTS.read_text())
tpl = tpl.replace("<!--LOTE1-->", rows)
BUILD.parent.mkdir(parents=True, exist_ok=True)
BUILD.write_text(tpl)
PDF.parent.mkdir(parents=True, exist_ok=True)
asyncio.run(render())
print(f"{PDF} | Lote 1: {n} clientes, R$ {brl(total)}")
