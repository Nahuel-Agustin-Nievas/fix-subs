from pathlib import Path

SUBS_DIR = Path(__file__).resolve().parent / "subs"

# "bom"    -> UTF-8 con BOM (la mayoria de los players lo detectan solo)
# "cp1252" -> Windows-1252, para players viejos/TV que ignoran el BOM
SALIDA = "bom"

for srt in SUBS_DIR.glob("*.srt"):
    if srt.name.endswith((".utf8.srt", ".cp1252.srt")):
        continue

    raw = srt.read_bytes()
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue

    # texto ya roto guardado como UTF-8 valido (ñ -> Ã±): lo revierte
    if "Ã" in text or "Â" in text:
        try:
            text = text.encode("cp1252").decode("utf-8")
            print(f"  mojibake corregido en {srt.name}")
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass

    if SALIDA == "cp1252":
        out = srt.with_suffix(".cp1252.srt")
        out.write_text(text, encoding="cp1252", errors="replace")
    else:
        out = srt.with_suffix(".utf8.srt")
        out.write_text(text, encoding="utf-8-sig")

    print(f"{srt.name} -> {out.name} (leido como {enc})")
