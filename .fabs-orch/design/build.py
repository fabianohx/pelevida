#!/usr/bin/env python3
"""Monta as duas páginas de design a partir de core.css + Inter.

    python3 .fabs-orch/design/build.py

Gera .fabs-orch/design/out/{design-system,mockup}.html, prontos para publicar
como artifact. core.css é a fonte única — mexer nele muda as duas páginas.
"""
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / "out"
OUT.mkdir(exist_ok=True)

fonts = (ROOT / "assets/fonts/inter.css").read_text()
core = (HERE / "core.css").read_text()

for src, dst in [("design-system.src.html", "design-system.html"),
                 ("mockup.src.html", "mockup.html")]:
    s = (HERE / src).read_text()
    for marker, content in [("/* @@FONTS@@ */", fonts), ("/* @@CORE@@ */", core)]:
        assert marker in s, f"{src}: falta {marker}"
        s = s.replace(marker, content, 1)
    (OUT / dst).write_text(s)
    print(f"{dst}  {len(s)/1024/1024:.2f} MB")
