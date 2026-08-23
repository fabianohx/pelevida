"""Baixa as fontes do Google Fonts e gera assets/fonts/fonts.css com woff2 embutido em base64."""
import base64, re, urllib.request

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0 Safari/537.36")
SPECS = {
    "Archivo": "Archivo:wght@400;500;600;700",
    "Archivo Expanded": "Archivo:wdth,wght@112,600;112,700",
    "Literata": "Literata:opsz,wght@7..72,400;7..72,600;7..72,700",
}
KEEP = ("U+0000-00FF", "U+0100-02BA")  # latin + latin-ext


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    return urllib.request.urlopen(req).read()


out = []
for family, spec in SPECS.items():
    css = get(f"https://fonts.googleapis.com/css2?family={spec}&display=block").decode()
    for block in re.findall(r"@font-face\s*\{[^}]*\}", css):
        if not any(k in block for k in KEEP):
            continue
        url = re.search(r"url\((https://[^)]+\.woff2)\)", block).group(1)
        b64 = base64.b64encode(get(url)).decode()
        block = block.replace(url, f"data:font/woff2;base64,{b64}")
        block = re.sub(r"font-family:\s*'[^']+'", f"font-family:'{family}'", block)
        out.append(block)

with open("assets/fonts/fonts.css", "w") as f:
    f.write("\n".join(out))
print(f"{len(out)} faces, {len(open('assets/fonts/fonts.css').read())/1024:.0f} KB")
