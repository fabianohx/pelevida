#!/usr/bin/env python3
"""Componente cliente não importa o barril de `@pelevia/core`.

O barril puxa `node:crypto` — hash de senha, cofre de credencial, hash de
prontuário. Um arquivo com `"use client"` que importe dele quebra o build do
Next, e essa é a versão boa do problema. A versão ruim é o dia em que um
bundler mais tolerante empacota o código de servidor e ele vai parar no
navegador de quem abre a tela.

Existe `@pelevia/core/browser` para isso: o subconjunto puro, escolhido a mão.
Importar de lá é o que faz a tela usar a **mesma** função do servidor, em vez
de uma segunda conta de dinheiro escrita só para a interface.

Import só de tipo é liberado: `import type` desaparece na compilação e não
chega no pacote.

Uso: `python3 tools/ci/check-cliente.py`
"""

import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent.parent

USE_CLIENT = re.compile(r'^\s*["\']use client["\']', re.MULTILINE)

# `import ... from "@pelevia/core"` — o barril, exatamente, sem subcaminho.
# `import type ...` fica de fora: some na compilação.
IMPORT_DO_BARRIL = re.compile(
    r'^\s*import\s+(?!type\s)(.+?)\s+from\s+["\']@pelevia/core["\']',
    re.MULTILINE | re.DOTALL,
)

# Servidor puxado direto pelo cliente, mesmo sem passar pelo barril.
SERVIDOR = re.compile(
    r'from\s+["\'](node:[a-z_/]+|@pelevia/tenancy|@pelevia/db|@pelevia/adapters|pg|kysely)["\']'
)

IGNORAR = ("node_modules", ".next")


def arquivos():
    for base in ("apps", "packages"):
        raiz = RAIZ / base
        if not raiz.exists():
            continue
        for ext in ("*.ts", "*.tsx"):
            for p in raiz.rglob(ext):
                if not any(i in str(p) for i in IGNORAR):
                    yield p


def falhas():
    for p in arquivos():
        texto = p.read_text(encoding="utf-8")
        if not USE_CLIENT.search(texto[:400]):
            continue

        rel = p.relative_to(RAIZ)
        for m in IMPORT_DO_BARRIL.finditer(texto):
            linha = texto[: m.start()].count("\n") + 1
            yield f'{rel}:{linha} (componente cliente importa o barril; use "@pelevia/core/browser")'
        for m in SERVIDOR.finditer(texto):
            linha = texto[: m.start()].count("\n") + 1
            yield f"{rel}:{linha} (componente cliente importa código de servidor: {m.group(1)})"


SERVIDOR_EM_MODULO = re.compile(r'^\s*import\s+(?!type\s)[^;]*?from\s+["\']node:', re.MULTILINE)

# `export { valor } from "./x"` — re-export de valor. `export type {...}` some na
# compilação e por isso não conta.
REEXPORT_DE_VALOR = re.compile(
    r'^\s*export\s+\{([^}]*)\}\s+from\s+["\']\.\/([^"\']+)["\']',
    re.MULTILINE | re.DOTALL,
)


def falhas_da_entrada_de_navegador():
    """`@pelevia/core/browser` não pode arrastar `node:` por transitividade.

    A entrada existe para o componente cliente ter de onde importar sem puxar
    hash de senha e cofre de credencial para o navegador. Ela mesma
    re-exportando um valor de um módulo que importa `node:` reintroduz o
    problema — e o build só reclama quando alguma tela usa, o que pode demorar
    semanas.
    """
    entrada = RAIZ / "packages/core/src/browser.ts"
    if not entrada.exists():
        return
    texto = entrada.read_text(encoding="utf-8")

    for m in REEXPORT_DE_VALOR.finditer(texto):
        nomes = [n.strip() for n in m.group(1).split(",") if n.strip()]
        # Um bloco só de `type X` é inofensivo mesmo sem `export type {`.
        if all(n.startswith("type ") for n in nomes):
            continue

        alvo = RAIZ / "packages/core/src" / f"{m.group(2)}.ts"
        if not alvo.exists():
            continue
        if SERVIDOR_EM_MODULO.search(alvo.read_text(encoding="utf-8")):
            linha = texto[: m.start()].count("\n") + 1
            yield (
                f"packages/core/src/browser.ts:{linha} "
                f"(re-exporta valor de ./{m.group(2)}, que importa node:; use export type)"
            )


def main() -> int:
    encontradas = list(falhas()) + list(falhas_da_entrada_de_navegador())
    if encontradas:
        print("Componente cliente com import de servidor:", file=sys.stderr)
        for f in encontradas:
            print(f"  {f}", file=sys.stderr)
        print("", file=sys.stderr)
        print('Use "@pelevia/core/browser" — o subconjunto puro, escolhido a mão.', file=sys.stderr)
        return 1
    print("cliente: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
