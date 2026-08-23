#!/usr/bin/env python3
"""Regra 3 do CLAUDE.md, com dente: classe utilitária tem que existir.

`packages/ui/theme.css` apaga a escala padrão do Tailwind (`--color-*: initial`
e companhia) para que a identidade do kit seja a única disponível. O efeito
colateral é que uma classe fora do vocabulário **não falha** — ela simplesmente
não gera CSS, e o elemento fica sem cor, sem raio ou sem margem. Sem barulho.

Foi assim que `bg-brand`, `text-white`, `rounded-pill` e `mt-3xl` sobreviveram
até a primeira vez que alguém abriu o app no navegador: o Rausch, que é a única
voltagem do sistema, nunca foi pintado em lugar nenhum.

Este script lê os tokens de `theme.css` e recusa qualquer utilitária que aponte
para um nome que não está lá.

Uso: `python3 tools/ci/check-tokens.py`
"""

import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent.parent
TEMA = RAIZ / "packages/ui/theme.css"

IGNORAR = ("node_modules", "/.next/", "theme.test.ts")
FONTES = ("apps/web/app", "apps/pro/app", "packages/ui/src")


def tokens(prefixo: str) -> set[str]:
    return set(re.findall(rf"--{prefixo}-([a-z0-9-]+):", TEMA.read_text()))


COR = tokens("color")
TEXTO = tokens("text")
RAIO = tokens("radius")
ESPACO = tokens("spacing")
SOMBRA = tokens("shadow")
FONTE = tokens("font")

# Palavras que o Tailwind resolve sozinho e que não passam por token nenhum.
LIVRES = {
    "text": {"left", "right", "center", "justify", "start", "end", "wrap",
             "nowrap", "balance", "pretty", "ellipsis", "clip"},
    "border": {"collapse", "separate", "spacing", "solid", "dashed", "dotted",
               "double", "hidden", "none"},
    "font": {"sans", "serif", "mono", "thin", "extralight", "light", "normal",
             "medium", "semibold", "bold", "extrabold", "black"},
    "espaco": {"auto", "full", "screen", "px", "fit", "min", "max", "none",
               "dvh", "svh", "lvh", "dvw", "svw", "lvw", "prose"},
}

# prefixo -> conjunto de nomes aceitos
COMPRIMENTO = {p: ESPACO | LIVRES["espaco"] for p in (
    "m", "mt", "mr", "mb", "ml", "mx", "my",
    "p", "pt", "pr", "pb", "pl", "px", "py",
    "gap", "w", "h", "min-w", "min-h", "max-w", "max-h", "size",
    "top", "right", "bottom", "left", "inset", "basis",
)}
ACEITOS: dict[str, set[str]] = {
    "bg": COR,
    "fill": COR,
    "stroke": COR,
    "ring": COR,
    "accent": COR,
    "caret": COR,
    "decoration": COR,
    "placeholder": COR,
    "text": COR | TEXTO | LIVRES["text"],
    "border": COR | RAIO | LIVRES["border"],
    "rounded": RAIO,
    "shadow": SOMBRA,
    "font": FONTE | LIVRES["font"],
    **COMPRIMENTO,
}

LADOS = ("x", "y", "t", "r", "b", "l", "s", "e", "tl", "tr", "br", "bl", "ss", "se", "es", "ee")

# Texto entre aspas, e só ele.
#
# Varrer o arquivo inteiro pegava a prosa da página de design system, que cita
# `shadow-lg` justamente para dizer que ele não existe — e um linter que acusa a
# documentação da própria regra é um linter que alguém desliga. Comentário e
# texto de JSX ficam de fora porque não são literal.
#
# Não basta olhar `className=`: metade das classes do app mora em constante no
# fim do arquivo (`const PRIMARIO = "rounded-md bg-primary …"`), que foi
# exatamente onde `bg-brand` sobreviveu.
# `[^"]*` e não `[^"\n]*`: quase todo `className` deste app quebra linha, e a
# versão de uma linha só pulava exatamente os maiores — incluindo aquele em que
# uma segunda sombra foi escrita à mão. A alternância nunca atravessa uma aspa,
# então casar por cima da quebra não gruda duas strings.
LITERAL = re.compile(r"\"([^\"]*)\"|`([^`]*)`", re.DOTALL)

# Como se reconhece uma lista de classe: só minúscula e pontuação de utilitária,
# duas palavras ou mais. "Dinheiro é sempre de uma pessoa." não passa — tem
# maiúscula e acento.
PALAVRA_DE_CLASSE = re.compile(r"^[a-z0-9:\[\]\-./%_(),#*+~<>=&'\"]+$")


def parece_lista_de_classe(texto: str) -> bool:
    palavras = texto.split()
    if len(palavras) < 2:
        return False
    if not all(PALAVRA_DE_CLASSE.match(p) for p in palavras):
        return False
    return any(prefixo_de(p) in ACEITOS for p in palavras)


def prefixo_de(palavra: str) -> str:
    corpo = palavra.rsplit(":", 1)[-1].lstrip("-")
    return corpo.rsplit("-", 1)[0] if "-" in corpo else corpo

# `bg-primary`, mas também `hover:bg-primary`, `md:p-lg` e `disabled:text-muted`.
CLASSE = re.compile(r"(?<![\w-])([a-z][a-z0-9-]*)-(\[[^\]\s]+\]|[a-z0-9][a-z0-9-]*)(?![\w-])")

# `border-b` sozinho é 1px naquele lado, sem token de cor nem de raio.
SEM_VALOR = {f"border-{lado}" for lado in ("x", "y", "t", "r", "b", "l", "s", "e")}


# Onde o valor arbitrário não vale nem como escolha explícita.
#
# `shadow-[...]` e `rounded-[...]` são justamente as duas escalas que o design
# system fecha em uma sombra e cinco raios — deixar a porta do `[...]` aberta
# aqui é deixar a regra inteira aberta, e foi por ela que uma segunda sombra
# entrou escrita à mão no hover da pílula de busca. Cor e espaço continuam
# aceitando arbitrário: `w-[280px]` é layout, não identidade.
FECHADOS = {"shadow", "rounded"}


def nome_valido(prefixo: str, valor: str) -> bool:
    if valor.startswith("["):  # valor arbitrário: escolha explícita, não deriva
        return prefixo not in FECHADOS
    if re.fullmatch(r"\d+(\.\d+)?", valor):  # p-4, gap-2: a base de 4px continua
        return True
    return valor in ACEITOS[prefixo]


def falhas():
    for base in FONTES:
        for padrao in ("*.tsx", "*.ts"):
            for arq in (RAIZ / base).rglob(padrao):
                caminho = str(arq)
                if any(i in caminho for i in IGNORAR):
                    continue
                texto = arq.read_text()
                for m in LITERAL.finditer(texto):
                    conteudo = next(g for g in m.groups() if g is not None)
                    if not parece_lista_de_classe(conteudo):
                        continue
                    linha = texto.count("\n", 0, m.start()) + 1
                    for bruto, valor in CLASSE.findall(conteudo):
                        # tira variante (`hover:`, `md:`, `group-hover:`)
                        prefixo = bruto.rsplit(":", 1)[-1].lstrip("-")
                        if f"{prefixo}-{valor}" in SEM_VALOR:
                            continue
                        if prefixo in ACEITOS:
                            achado = prefixo
                        else:
                            # `border-b-2`, `rounded-tl-md`: lado no meio
                            partes = prefixo.rsplit("-", 1)
                            if len(partes) == 2 and partes[1] in LADOS and partes[0] in ACEITOS:
                                achado = partes[0]
                            else:
                                continue
                        if not nome_valido(achado, valor):
                            yield caminho.replace(f"{RAIZ}/", ""), linha, f"{prefixo}-{valor}"


def main() -> int:
    achadas = list(falhas())
    if not achadas:
        print("tokens: ok")
        return 0

    print("Classe utilitária sem token correspondente em theme.css.\n")
    print("Ela não gera CSS nenhum: o elemento fica sem cor, sem raio ou sem")
    print("margem, e a tela parece pronta. Use um nome do vocabulário do kit.\n")
    for arquivo, linha, classe in achadas:
        print(f"  {arquivo}:{linha}  {classe}")
    print(f"\n{len(achadas)} ocorrência(s).")
    return 1


if __name__ == "__main__":
    sys.exit(main())
