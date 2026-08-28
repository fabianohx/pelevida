#!/usr/bin/env python3
"""Rota pública é decisão, não descuido.

Não existe middleware neste projeto. A autenticação do `apps/web` mora no
layout de cada **grupo de rota** — `app/(app)/` e `app/(agentes)/` —, e tudo
que fica fora de um grupo autenticado é servido sem sessão. Criar um diretório
no lugar errado publica a tela na internet, e o sintoma é silêncio: a página
funciona.

Por isso a lista abaixo é fixa. Acrescentar uma entrada é uma decisão que
alguém escreve aqui e defende na revisão; esquecer de acrescentar é um erro
que o CI pega.

Duas formas de estar protegido aparecem na lista: o layout do grupo (o caso
do `apps/web`) e a checagem à mão em cada arquivo (o caso do `apps/pro`, que
não tem layout de grupo). A segunda é mais frágil por natureza — depende de
alguém lembrar — e é por isso que ela precisa estar escrita aqui.

E a primeira **é conferida**: quando o motivo promete "layout do grupo", este
script abre o layout e exige o portão. Enquanto a promessa era só texto, apagar
o `exigirClinica` de um layout passava no CI inteiro, e o sintoma era nenhum —
as páginas continuavam respondendo 200, agora para quem não entrou.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from grupos import PORTAO, portao_no_layout  # noqa: E402

RAIZ = Path(__file__).resolve().parents[2]

# Grupo -> motivo. O motivo não é decoração: quando ele promete "layout do
# grupo", este script vai conferir que o portão está mesmo lá.
PERMITIDAS = {
    # apps/web
    "(app)": "o app, atrás de exigirClinica no layout do grupo",
    "(agentes)": "a oficina de agentes, atrás de exigirClinica no layout do grupo",
    "(auth)": "login e escolha de clínica — precisa ser alcançável sem sessão",
    "api": "handlers que conferem a sessão à mão, um por um",
    "design": "a página de tokens; não toca em dado de clínica",
    "c": "consentimento de contato; protegido pelo token de 32 bytes da URL",
    # apps/pro — sem layout de grupo, cada arquivo chama comoProfissional
    "(pro)": "todas as páginas chamam comoProfissional; não há layout que faça por elas",
    "arquivo": "serve foto clínica e confere a clínica da sessão contra o prefixo da chave",
}

erros = []
sem_portao = []
for app in sorted(RAIZ.glob("apps/*/app")):
    for filho in sorted(app.iterdir()):
        if not filho.is_dir():
            continue
        motivo = PERMITIDAS.get(filho.name)
        if motivo is None:
            erros.append(f"{filho.relative_to(RAIZ)}")
        elif "layout do grupo" in motivo and not portao_no_layout(filho):
            sem_portao.append(f"{filho.relative_to(RAIZ)}")

if erros:
    print("rota pública não declarada: fora de um grupo autenticado não há sessão\n")
    for e in erros:
        print(f"  {e}")
    print("\nMova para dentro de um grupo autenticado, ou acrescente à lista em")
    print("tools/ci/check-rota-publica.py dizendo por que ela pode ser pública.")

if sem_portao:
    print("grupo declarado como protegido pelo layout, e o layout não chama o portão\n")
    for e in sem_portao:
        print(f"  {e}/layout.tsx")
    print(f"\nEsperado uma chamada a {' ou '.join(PORTAO)} — nele, ou num helper que ele importe.")

if erros or sem_portao:
    sys.exit(1)

print(f"rota pública: ok ({len(PERMITIDAS)} declaradas)")
