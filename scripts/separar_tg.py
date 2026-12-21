#!/usr/bin/env python3
"""Parte un hoy.json en el formato anterior (con «tg» y «temp» adentro de cada grupo) en hoy.json + tg.json (+ version.json),
con la misma lógica que usa scripts/actualizar.py al publicar. Sirve para trabajar y probar sin red con datos de otro día
(p. ej. el hoy.json publicado antes de tg.json) y para regenerar los archivos de ejemplo.

Uso:
  python3 scripts/separar_tg.py ENTRADA.json CARPETA_SALIDA               # CARPETA/hoy.json, CARPETA/tg.json y CARPETA/version.json
  python3 scripts/separar_tg.py ENTRADA.json docs/data --ejemplo          # docs/data/hoy.ejemplo.json y docs/data/tg.ejemplo.json

Si ENTRADA ya está en el formato nuevo (sin «tg» adentro), el resultado es el mismo archivo con su tg.json vacío: no inventa registros.
Solo usa la librería estándar de Python."""
import argparse, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import actualizar as act                                           # noqa: E402


def separar(entrada, salida, ejemplo=False):
    with open(entrada, encoding="utf-8") as fh:
        hoy = json.load(fh)
    grupos, registros = act.separar_tg(hoy["grupos"])
    completo_en = hoy.get("completo_en") or hoy["generado_en"]       # un hoy.json anterior a las dos velocidades no lo trae: siempre era completo
    tg_txt = act.a_texto_json(act.tg_a_documento(registros, hoy["fecha"], completo_en))
    nuevo = {k: v for k, v in hoy.items() if k != "grupos"}
    nuevo.setdefault("modo", "completo")
    nuevo["completo_en"] = completo_en
    nuevo["grupos"] = grupos
    nuevo["tg_hash"] = act.hash_de(tg_txt)
    txt = act.a_texto_json(nuevo)
    os.makedirs(salida, exist_ok=True)
    nombres = ("hoy.ejemplo.json", "tg.ejemplo.json") if ejemplo else ("hoy.json", act.TG_ARCHIVO)
    act.escribir_atomico(os.path.join(salida, nombres[1]), tg_txt)
    act.escribir_atomico(os.path.join(salida, nombres[0]), txt)
    if not ejemplo:
        act.escribir_atomico(os.path.join(salida, "version.json"), act.a_texto_json(act.version_de(nuevo, txt, tg_txt)))
    return len(txt.encode("utf-8")), len(tg_txt.encode("utf-8")), len(registros)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("entrada")
    ap.add_argument("salida")
    ap.add_argument("--ejemplo", action="store_true", help="escribe hoy.ejemplo.json y tg.ejemplo.json (sin version.json)")
    a = ap.parse_args()
    b_hoy, b_tg, n = separar(a.entrada, a.salida, a.ejemplo)
    print(f"hoy.json {b_hoy:,} B + tg.json {b_tg:,} B ({n} registros) en {a.salida}")


if __name__ == "__main__":
    main()
