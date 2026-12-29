"""Pruebas de scripts/lesiones.py (reporte oficial de lesiones de la NBA y quintetos) y de cómo lo usa actualizar.py. Sin red."""
import datetime as dt, importlib.util, io, json, os, sys, tempfile, unittest, urllib.error, zlib
from unittest import mock
from contextlib import redirect_stdout

AQUI = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(AQUI, "..", "scripts"))
import cumple                                     # noqa: E402
import lesiones as les                            # noqa: E402

spec = importlib.util.spec_from_file_location("actualizar_lesiones", os.path.join(AQUI, "..", "scripts", "actualizar.py"))
act = importlib.util.module_from_spec(spec)
spec.loader.exec_module(act)

X = {"fecha": 19.1488, "hora": 115.5871, "partido": 195.9523, "equipo": 260.2445, "jugador": 420.975, "estado": 581.7055, "motivo": 662.0708}
ANCHO = {"fecha": 96.4, "hora": 80.4, "partido": 64.3, "equipo": 160.7, "jugador": 160.7, "estado": 80.4, "motivo": 160.7}
TITULOS = {"fecha": "Game Date", "hora": "Game Time", "partido": "Matchup", "equipo": "Team", "jugador": "Player Name",
           "estado": "Current Status", "motivo": "Reason"}


def _celda(col, y, texto, alto=22.0, dy=0.0):
    """Una celda como las dibuja el reporte: recorte (re + W* n) y un bloque de texto con una palabra por «Tj».
    `texto` puede ser una lista de renglones (motivo en dos o tres líneas)."""
    x = X[col]
    ops = [f"q\n{x} {y + dy} {ANCHO[col]} {alto} re\nW* n\nBT\n0 g"]
    renglones = texto if isinstance(texto, list) else [texto]
    for i, r in enumerate(renglones):
        px = x + 5
        for j, w in enumerate(r.split()):
            w = w.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            if i == 0 and j == 0:
                ops.append(f"{px} {y + 14 + dy} Td ({w}) Tj")
            elif j == 0:
                ops.append(f"{-(len(renglones[i - 1].split()) - 1) * 25} 7 Td ({w}) Tj")
            else:
                ops.append(f"25 0 Td ({w}) Tj")
    ops.append("ET\nQ")
    return "\n".join(ops)


def _pagina(filas, titulo="12/28/26 05:45 PM", encabezado=True, n=1, de=2):
    """filas: [{columna: texto}] de arriba hacia abajo. Devuelve el contenido de una página."""
    t = titulo.split()
    ops = ["q\n1 0 0 -1 0 595.35 cm -100 Tz", "q\n84.195 35.4 757.755 40 re\nW* n\nBT\n1 g\n/F0 -22 Tf",
           f"289.1 62.0 Td (Injury) Tj\n66.5 0 Td (Report:) Tj\n82.7 0 Td ({t[0]}) Tj\n101.5 0 Td ({t[1]}) Tj\n62.6 0 Td ({t[2]}) Tj\nET\nQ",
           f"BT\n0.267 g\n/F1 -10 Tf\n398.5 545.4 Td (Page) Tj\n21.9 0 Td ({n}) Tj\n7.3 0 Td (of) Tj\n10.6 0 Td ({de}) Tj\nET"]
    y = 100.4381
    if encabezado:
        ops += [_celda(c, y, TITULOS[c], 21.3) for c in les.COLUMNAS]
        y += 21.3
    for f in filas:
        for c in les.COLUMNAS:
            if f.get(c):
                ops.append(_celda(c, y, f[c], dy=1.0 if c == "partido" else 0.0))      # (el reporte real corre 1 punto algunas celdas)
        y += 22.04
    return "\n".join(ops) + "\n"


def pdf(*paginas):
    out = b"%PDF-1.4\n"
    for i, p in enumerate(paginas):
        out += b"%d 0 obj\n<< /Filter /FlateDecode >>\nstream\n" % (i + 1) + zlib.compress(p.encode("latin-1")) + b"\nendstream\nendobj\n"
    return out + b"%%EOF\n"


FILAS_1 = [
    {"fecha": "12/28/2026", "hora": "07:30 (ET)", "partido": "NOP@TOR", "equipo": "New Orleans Pelicans", "jugador": "Pierre Jr., Jaron",
     "estado": "Out", "motivo": "G League - Two- Way"},
    {"equipo": "Toronto Raptors", "jugador": "Barnes, Scottie", "estado": "Out", "motivo": "Injury/Illness - Right Knee Strain"},
    {"jugador": "Bittle, Nate", "estado": "Probable", "motivo": ["Injury/Illness - Right Shin / Tibia", "Inflammation"]},
    {"jugador": "Jackson- Davis, Trayce", "estado": "Questionable", "motivo": "Injury/Illness - Left Ankle Sprain"},
    {"hora": "09:00 (ET)", "partido": "GSW@PHX", "equipo": "Golden State Warriors", "jugador": "Butler III, Jimmy", "estado": "Out",
     "motivo": "Injury/Illness - Right ACL Repair /"},
]
FILAS_2 = [
    {"motivo": "Surgery"},                                                # el motivo de la última fila siguió en la página siguiente
    {"jugador": "Curry, Stephen", "estado": "Doubtful", "motivo": "Injury/Illness - Right Knee Soreness"},
    {"equipo": "Phoenix Suns", "motivo": "NOT YET SUBMITTED"},
    {"fecha": "12/29/2026", "hora": "08:00 (ET)", "partido": "MIA@DAL", "equipo": "Dallas Mavericks", "jugador": "Irving, Kyrie",
     "estado": "Out", "motivo": "Injury/Illness - Left Knee Injury Management"},
    {"partido": "HOU@LAL", "equipo": "Houston Rockets", "motivo": "NOT YET SUBMITTED"},
    {"equipo": "Los Angeles Lakers", "jugador": "Doncic, Luka", "estado": "Available", "motivo": "Injury/Illness - Face Mask"},
]
PDF = pdf(_pagina(FILAS_1), _pagina(FILAS_2, encabezado=False, n=2))


class LeerPdf(unittest.TestCase):
    def test_lee_el_titulo_las_filas_y_los_equipos_sin_enviar(self):
        r = les.leer_pdf(PDF)
        self.assertEqual((r["fecha"], r["hora"]), ("2026-12-28", "17:45"))
        self.assertEqual([(x["dia"], x["hora"], x["partido"], x["eq"], x["j"], x["est"]) for x in r["filas"]], [
            ("2026-12-28", "19:30", "NOP@TOR", "NOP", "Jaron Pierre Jr.", "Out"),
            ("2026-12-28", "19:30", "NOP@TOR", "TOR", "Scottie Barnes", "Out"),
            ("2026-12-28", "19:30", "NOP@TOR", "TOR", "Nate Bittle", "Probable"),
            ("2026-12-28", "19:30", "NOP@TOR", "TOR", "Trayce Jackson-Davis", "Questionable"),
            ("2026-12-28", "21:00", "GSW@PHX", "GSW", "Jimmy Butler III", "Out"),
            ("2026-12-28", "21:00", "GSW@PHX", "GSW", "Stephen Curry", "Doubtful"),
            ("2026-12-29", "20:00", "MIA@DAL", "DAL", "Kyrie Irving", "Out"),
            ("2026-12-29", "20:00", "HOU@LAL", "LAL", "Luka Doncic", "Available"),
        ])
        self.assertEqual(r["sin_enviar"], [{"dia": "2026-12-28", "eq": "PHX"}, {"dia": "2026-12-29", "eq": "HOU"}])

    def test_motivos_en_varios_renglones_con_guion_y_que_siguen_en_otra_pagina(self):
        m = {x["j"]: x["motivo"] for x in les.leer_pdf(PDF)["filas"]}
        self.assertEqual(m["Jaron Pierre Jr."], "G League - Two-Way")               # «Two-» «Way» se pega; el guion suelto no
        self.assertEqual(m["Nate Bittle"], "Injury/Illness - Right Shin / Tibia Inflammation")
        self.assertEqual(m["Jimmy Butler III"], "Injury/Illness - Right ACL Repair / Surgery")

    def test_un_archivo_que_no_es_el_reporte_no_se_acepta(self):
        for basura in (b"", b"<html>Access Denied</html>", pdf("q\nBT\n10 10 Td (Hola) Tj\nET\nQ\n"),
                       pdf(_pagina([], titulo="12/28/26 05:45 PM", de=1))):
            with self.assertRaises(ValueError):
                les.leer_pdf(basura)

    def test_un_pdf_incompleto_no_se_acepta(self):
        """Si falta una página (archivo cortado o una página que no descomprime), las filas siguientes heredarían el equipo de la
        página anterior y saldrían novedades falsas: se rechaza entero y queda lo anterior."""
        p1, p2 = _pagina(FILAS_1), _pagina(FILAS_2, encabezado=False, n=2)
        for incompleto in (pdf(p1), pdf(p2), pdf(p2, p1), pdf(p1, p1), PDF[:len(PDF) // 2]):
            with self.assertRaises(ValueError):
                les.leer_pdf(incompleto)
        roto = bytearray(PDF)                                       # un byte cambiado dentro de la segunda página comprimida
        i = PDF.index(b"stream\n", PDF.index(b"2 0 obj")) + 30
        roto[i] ^= 0xFF
        with self.assertRaises(ValueError):
            les.leer_pdf(bytes(roto))
        self.assertEqual(len(les.leer_pdf(PDF + b"\n%% basura al final")["filas"]), 8)

    def test_archivos_enormes_o_hostiles_se_cortan_rapido(self):
        import time as _t
        bomba = b"%PDF-1.4\n1 0 obj\nstream\n" + zlib.compress(b"BT\n(x) Tj\n" * 4_000_000) + b"\nendstream\n"
        t0 = _t.monotonic()
        with self.assertRaises(ValueError):
            les.leer_pdf(bomba)
        for hostil in (b"stream\n" * 60_000, pdf("BT\n" * 150_000 + "(x) Tj\n"), pdf("1 " * 150_000 + "(x) Tj BT\n")):
            with self.assertRaises(ValueError):
                les.leer_pdf(hostil)
        self.assertLess(_t.monotonic() - t0, 5)

    def test_fila_con_estado_o_equipo_que_no_se_entiende_se_saltea(self):
        filas = [{"fecha": "12/28/2026", "hora": "07:30 (ET)", "partido": "AAA@BBB", "equipo": "Equipo Inventado", "jugador": "Uno, Jugador",
                  "estado": "Out", "motivo": "x"},
                 {"partido": "NOP@TOR", "equipo": "Toronto Raptors", "jugador": "Dos, Jugador", "estado": "Raro", "motivo": "x"},
                 {"jugador": "Tres, Jugador", "estado": "OUT", "motivo": "x"}]
        self.assertEqual([x["j"] for x in les.leer_pdf(pdf(_pagina(filas, de=1)))["filas"]], ["Jugador Tres"])

    def test_auxiliares(self):
        self.assertEqual(les.nombre_natural("Shannon Jr, Terrence"), "Terrence Shannon Jr")
        self.assertEqual(les.nombre_natural("Nene"), "Nene")
        self.assertEqual([les.equipo_tri(n) for n in ("LA Clippers", "Los Angeles Lakers", "Philadelphia 76ers", "Portland Trail Blazers")],
                         ["LAC", "LAL", "PHI", "POR"])
        self.assertEqual(les.equipo_tri("Seattle Supersonics", "SEA@POR"), "SEA")      # nombre nuevo: lo resuelve el partido
        self.assertIsNone(les.equipo_tri("Equipo Inventado", "AAA@BBB"))
        self.assertEqual([les._hora_24(t) for t in ("05:45 PM", "12:15 AM", "12:30 PM", "07:30 (ET)", "12:00 (ET)", "x")],
                         ["17:45", "00:15", "12:30", "19:30", "12:00", None])
        self.assertEqual([les._fecha_iso(t) for t in ("12/28/26", "1/2/2027", "13/40/2026", None)], ["2026-12-28", "2027-01-02", None, None])

    def test_franjas_de_15_minutos_en_hora_del_este(self):
        ahora = dt.datetime(2026, 12, 29, 3, 28, 29, tzinfo=dt.timezone.utc)             # 22:28 ET del 28
        self.assertEqual(les.franjas(ahora, 2), [("2026-12-28", "10_15PM"), ("2026-12-28", "10_00PM"), ("2026-12-28", "09_45PM")])
        self.assertEqual(les.franjas(dt.datetime(2026, 12, 29, 5, 7, tzinfo=dt.timezone.utc), 1), [("2026-12-29", "12_00AM"), ("2026-12-28", "11_45PM")])
        self.assertEqual(les.URL_PDF.format(fecha="2026-12-28", hora="05_45PM"),
                         "https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-28_05_45PM.pdf")


QUINTETOS = {"games": [{"gameId": "0022600458", "homeTeam": {"teamAbbreviation": "TOR", "players": [
    {"personId": 10 + i, "playerName": f"Titular {i}", "lineupStatus": "Expected", "position": p, "rosterStatus": "Active", "timestamp": "2026-12-28T17:49:44"}
    for i, p in enumerate(("PG", "SG", "SF", "PF", "C"))]},
    "awayTeam": {"teamAbbreviation": "NOP", "players": [
        {"personId": 20 + i, "playerName": f"Visita {i}", "lineupStatus": "Confirmed", "position": p, "rosterStatus": "Active", "timestamp": "2026-12-28T18:55:00"}
        for i, p in enumerate(("PG", "SG", "SF", "PF", "C"))] + [
        {"personId": 30, "playerName": "Suplente", "lineupStatus": "", "position": "", "rosterStatus": "Active", "timestamp": "2026-12-28T18:55:00"},
        {"personId": 31, "playerName": "Inactivo Uno", "lineupStatus": "", "position": "", "rosterStatus": "Inactive", "timestamp": "2026-12-28T18:55:00"}]}},
    "raro", {"homeTeam": {"teamAbbreviation": "BOS", "players": []}}]}


class Quintetos(unittest.TestCase):
    def test_titulares_estado_e_inactivos(self):
        q = les.leer_quintetos(QUINTETOS)
        self.assertEqual(sorted(q), ["NOP", "TOR"])
        self.assertEqual((q["TOR"]["est"], q["TOR"]["gid"], [p["j"] for p in q["TOR"]["tit"]], q["TOR"]["inact"]),
                         ("Expected", "0022600458", [f"Titular {i}" for i in range(5)], []))
        self.assertEqual((q["NOP"]["est"], len(q["NOP"]["tit"]), q["NOP"]["inact"]), ("Confirmed", 5, [{"id": 31, "j": "Inactivo Uno"}]))
        self.assertEqual(q["NOP"]["tit"][0], {"id": 20, "j": "Visita 0", "pos": "PG"})
        self.assertEqual([les.leer_quintetos(x) for x in (None, {}, {"games": None})], [{}, {}, {}])


def _json(ruta):
    with open(ruta, encoding="utf-8") as fh:
        return json.load(fh)


def plantel():
    """Scottie Barnes (id 1) y Stephen Curry (id 2), figuras; Kyrie Irving (id 3), titular que ya faltó a 5 partidos de su equipo."""
    dias = []
    for i in range(1, 13):
        f = "2026-12-%02d" % i
        jug = {"1": {"min": 35, "pts": 22}, "2": {"min": 31, "pts": 27}}
        if i <= 7:
            jug["3"] = {"min": 30, "pts": 16}
        dias.append((f, [{"id": 1, "eq": "TOR", "j": "Scottie Barnes"}, {"id": 2, "eq": "GSW", "j": "Stephen Curry"}, {"id": 3, "eq": "DAL", "j": "Kyrie Irving"}],
                     {"partidos": {"a%d" % i: {"local": "TOR", "visita": "GSW"}, "b%d" % i: {"local": "DAL", "visita": "MIA"}}, "jugadores": jug}))
    return cumple.plantel_de(dias)


T1 = dt.datetime(2026, 12, 28, 22, 47, tzinfo=dt.timezone.utc)
T2 = T1 + dt.timedelta(minutes=15)


def fila_rep(j, est, eq="TOR", dia="2026-12-28", motivo="Injury/Illness - Left Ankle Sprain", partido="NOP@TOR"):
    return {"dia": dia, "hora": "19:30", "partido": partido, "eq": eq, "equipo": eq, "j": j, "est": est, "motivo": motivo}


def rep(filas, hora="17:45", sin_enviar=()):
    return {"fecha": "2026-12-28", "hora": hora, "filas": filas, "sin_enviar": list(sin_enviar)}


class Armar(unittest.TestCase):
    def setUp(self):
        self.ident = les.Identidad(plantel(), [{"id": 9, "j": "Luka Dončić", "eq": "LAL"}])

    def test_primera_lectura_identifica_y_no_anota_novedades(self):
        d = les.armar(None, les.leer_pdf(PDF), les.leer_quintetos(QUINTETOS), self.ident, T1, publicado="2026-12-28T22:45:04Z",
                      url="https://x/rep.pdf", fuentes={"reporte": "ok", "quintetos": "ok"})
        self.assertEqual((d["v"], d["generado_en"], d["cambios"]), (1, "2026-12-28T22:47:00Z", []))
        self.assertEqual(d["reporte"], {"fecha": "2026-12-28", "hora": "17:45", "url": "https://x/rep.pdf", "publicado": "2026-12-28T22:45:04Z"})
        por = {x["j"]: x for x in d["jugadores"]}
        self.assertEqual(len(por), 8)
        b = por["Scottie Barnes"]
        self.assertEqual((b["id"], b["k"], b["eq"], b["est"], b["tit"], b["fig"], b["perdidos"], b["min"], b["pts"], b["desde"], b["antes"]),
                         (1, "scottie barnes", "TOR", "Out", 1, 1, 0, 35.0, 22.0, "2026-12-28T22:45:04Z", None))
        self.assertEqual((por["Kyrie Irving"]["tit"], por["Kyrie Irving"]["fig"], por["Kyrie Irving"]["perdidos"]), (1, 0, 5))
        self.assertEqual(por["Luka Doncic"]["id"], 9)                             # por nombre, sin tildes, desde hoy.json
        self.assertEqual((por["Jaron Pierre Jr."]["id"], por["Jaron Pierre Jr."]["gl"]), (None, 1))
        self.assertNotIn("gl", b)
        self.assertEqual(d["sin_enviar"], [{"dia": "2026-12-28", "eq": "PHX"}, {"dia": "2026-12-29", "eq": "HOU"}])
        self.assertEqual(sorted(d["quintetos"]), ["NOP", "TOR"])
        json.dumps(d, allow_nan=False)

    def test_cambio_de_estado_nuevo_en_el_reporte_y_el_que_sale(self):
        f1 = [fila_rep("Scottie Barnes", "Questionable"), fila_rep("Nate Bittle", "Probable"), fila_rep("Jaron Pierre Jr.", "Out", motivo="G League - Two-Way")]
        d1 = les.armar(None, rep(f1, sin_enviar=[{"dia": "2026-12-29", "eq": "DAL"}]), {}, self.ident, T1, publicado="2026-12-28T22:45:04Z")
        f2 = [fila_rep("Scottie Barnes", "Out"), fila_rep("Stephen Curry", "Doubtful", eq="GSW", partido="GSW@PHX"),
              fila_rep("Trayce Jackson-Davis", "Questionable"), fila_rep("Kyrie Irving", "Out", eq="DAL", dia="2026-12-29", partido="MIA@DAL"),
              fila_rep("Otro Dos", "Out", motivo="G League - On Assignment")]
        d2 = les.armar(d1, rep(f2, "18:00"), None, self.ident, T2, publicado="2026-12-28T23:00:03Z")
        c = {x["j"]: x for x in d2["cambios"]}
        self.assertEqual(sorted(c), ["Kyrie Irving", "Nate Bittle", "Scottie Barnes", "Stephen Curry", "Trayce Jackson-Davis"])   # los de G League no
        self.assertEqual((c["Scottie Barnes"]["de"], c["Scottie Barnes"]["a"], c["Scottie Barnes"]["t"], c["Scottie Barnes"]["rep"],
                          c["Scottie Barnes"]["fig"], c["Scottie Barnes"]["primera"], c["Scottie Barnes"]["tipo"]),
                         ("Questionable", "Out", "2026-12-28T23:00:03Z", "18:00", 1, 0, "estado"))
        # cada novedad lleva cuándo se detectó (la página lleva lo «ya avisado» por esa hora, no por la del reporte)
        self.assertEqual({x["visto"] for x in d2["cambios"]}, {"2026-12-28T23:02:00Z"})
        self.assertEqual(c["Scottie Barnes"]["t"], "2026-12-28T23:00:03Z")
        # mismo día y su equipo no figuraba «sin enviar»: es una novedad de verdad (primera = 0)
        self.assertEqual((c["Stephen Curry"]["de"], c["Stephen Curry"]["a"], c["Stephen Curry"]["primera"]), (None, "Doubtful", 0))
        self.assertEqual(c["Trayce Jackson-Davis"]["primera"], 0)
        # su equipo mandó recién ahora el reporte de mañana: primera = 1, con los partidos que ya lleva afuera
        self.assertEqual((c["Kyrie Irving"]["primera"], c["Kyrie Irving"]["perdidos"], c["Kyrie Irving"]["tit"]), (1, 5, 1))
        # el que ya no figura y su equipo sigue en el reporte: disponible
        self.assertEqual((c["Nate Bittle"]["de"], c["Nate Bittle"]["a"]), ("Probable", les.FUERA))
        por = {x["j"]: x for x in d2["jugadores"]}
        self.assertEqual((por["Scottie Barnes"]["antes"], por["Scottie Barnes"]["desde"]), ("Questionable", "2026-12-28T23:00:03Z"))
        # las figuras primero, después los titulares y al final el resto
        self.assertEqual([x["j"] for x in d2["cambios"]], ["Stephen Curry", "Scottie Barnes", "Kyrie Irving", "Nate Bittle", "Trayce Jackson-Davis"])
        self.assertEqual(d2["quintetos"], {})                                        # quintetos sin leer: se conservan los anteriores
        # tercera lectura sin cambios: nada nuevo y «desde» no se mueve
        d3 = les.armar(d2, rep(f2, "18:15"), None, self.ident, T2 + dt.timedelta(minutes=15), publicado="2026-12-28T23:15:03Z")
        self.assertEqual(d3["cambios"], d2["cambios"])
        self.assertEqual({x["j"]: x["desde"] for x in d3["jugadores"]}["Scottie Barnes"], "2026-12-28T23:00:03Z")

    def test_si_el_equipo_entero_sale_del_reporte_no_se_inventa_que_estan_disponibles(self):
        d1 = les.armar(None, rep([fila_rep("Scottie Barnes", "Out"), fila_rep("Stephen Curry", "Out", eq="GSW")]), {}, self.ident, T1)
        d2 = les.armar(d1, rep([fila_rep("Stephen Curry", "Out", eq="GSW")], "18:00"), {}, self.ident, T2)      # el partido de TOR ya no está
        self.assertEqual(d2["cambios"], [])

    def test_sin_reporte_se_conserva_lo_anterior(self):
        d1 = les.armar(None, rep([fila_rep("Scottie Barnes", "Out")]), {}, self.ident, T1, url="u1")
        d2 = les.armar(d1, None, None, self.ident, T2, fuentes={"reporte": "no se pudo leer: 403"})
        self.assertEqual((d2["reporte"], d2["jugadores"], d2["cambios"]), (d1["reporte"], d1["jugadores"], []))
        self.assertEqual((d2["generado_en"], d2["fuentes"]), ("2026-12-28T23:02:00Z", {"reporte": "no se pudo leer: 403"}))
        self.assertEqual(les.armar("basura", None, None, self.ident, T1)["jugadores"], [])

    def test_quinteto_confirmado_es_novedad_una_sola_vez(self):
        esperado = les.leer_quintetos(QUINTETOS)
        d1 = les.armar(None, rep([fila_rep("Scottie Barnes", "Out")]), esperado, self.ident, T1)
        self.assertEqual(d1["cambios"], [])                                          # primera lectura: nada
        confirmado = json.loads(json.dumps(esperado))
        confirmado["TOR"]["est"] = "Confirmed"
        d2 = les.armar(d1, None, confirmado, self.ident, T2)
        self.assertEqual(d2["cambios"], [{"t": "2026-12-28T23:02:00Z", "tipo": "quinteto", "eq": "TOR", "gid": "0022600458",
                                          "quinteto": [f"Titular {i}" for i in range(5)], "visto": "2026-12-28T23:02:00Z"}])      # NOP ya estaba confirmado
        self.assertEqual(les.armar(d2, None, confirmado, self.ident, T2 + dt.timedelta(minutes=15))["cambios"], d2["cambios"])

    def test_si_no_se_leen_los_quintetos_quedan_los_de_hoy_y_se_van_los_de_ayer(self):
        q = les.leer_quintetos(QUINTETOS)                                            # t = 2026-12-28T17:49 (hora del este)
        d1 = les.armar(None, None, q, self.ident, T1)
        self.assertEqual(sorted(les.armar(d1, None, None, self.ident, T2)["quintetos"]), ["NOP", "TOR"])
        self.assertEqual(les.armar(d1, None, None, self.ident, T1 + dt.timedelta(hours=30))["quintetos"], {})
        self.assertEqual(les.armar(dict(d1, quintetos={"TOR": "raro", "NOP": {}}), None, None, self.ident, T2)["quintetos"], {})

    def test_las_novedades_viejas_se_van_y_hay_tope(self):
        viejo = {"t": "2026-12-27T08:00:00Z", "tipo": "estado", "j": "Viejo"}
        nuevo = {"t": "2026-12-28T20:00:00Z", "tipo": "estado", "j": "Reciente"}
        d1 = dict(les.armar(None, rep([fila_rep("Scottie Barnes", "Out")]), {}, self.ident, T1), cambios=[nuevo, viejo, "raro"])
        self.assertEqual([c["j"] for c in les.armar(d1, None, None, self.ident, T2)["cambios"]], ["Reciente"])
        muchos = dict(d1, cambios=[dict(nuevo, j=str(i)) for i in range(les.MAX_CAMBIOS + 40)])
        self.assertEqual(len(les.armar(muchos, None, None, self.ident, T2)["cambios"]), les.MAX_CAMBIOS)

    def test_identidad_por_equipo_y_por_nombre_unico(self):
        pl = plantel()
        ident = les.Identidad(pl, [{"id": 50, "j": "Scottie Barnes", "eq": "ORL"}, {"id": None, "j": "Sin Id", "eq": "ORL"}])
        self.assertEqual(ident.datos("TOR", "Barnes Scottie")["id"], None)
        self.assertEqual(ident.datos("ORL", "Scottie Barnes")["id"], 50)             # homónimo en otro equipo: manda el equipo
        self.assertEqual(ident.datos("LAL", "Scottie Barnes")["id"], None)           # dos con ese nombre y ninguno en LAL: no se adivina
        self.assertEqual(ident.datos("LAL", "Stephen Curry")["id"], 2)               # cambió de equipo y el nombre es único
        self.assertEqual(ident.datos("GSW", "Nadie")["id"], None)


def _http(codigo):
    return urllib.error.HTTPError("u", codigo, "x", {}, None)


class BajarReporte(unittest.TestCase):
    AHORA = dt.datetime(2026, 12, 28, 22, 47, tzinfo=dt.timezone.utc)                 # 17:47 ET → franja 05_45PM
    U = "https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-28_%s.pdf"

    def correr(self, respuestas, previa=None):
        """respuestas: {franja: bytes | excepción}. Devuelve (resultado o excepción, [franjas pedidas])."""
        pedidas = []

        def bajar(url, **kw):
            franja = url.rsplit("_", 2)[-2] + "_" + url.rsplit("_", 1)[-1][:-4]
            pedidas.append(franja)
            r = respuestas.get(franja, _http(404))
            if isinstance(r, Exception):
                raise r
            return r, {"Last-Modified": "Mon, 28 Dec 2026 22:45:04 GMT"}
        with mock.patch.object(les, "bajar", bajar):
            try:
                return les.bajar_reporte(self.AHORA, previa), pedidas
            except Exception as e:  # noqa: BLE001
                return e, pedidas

    def test_baja_la_franja_mas_nueva_que_este_publicada(self):
        (rep_, url, publicado), pedidas = self.correr({"05_30PM": PDF})
        self.assertEqual((pedidas, url, publicado, len(rep_["filas"])), (["05_45PM", "05_30PM"], self.U % "05_30PM", "2026-12-28T22:45:04Z", 8))

    def test_si_la_mas_nueva_es_la_que_ya_se_leyo_no_baja_nada_mas(self):
        r, pedidas = self.correr({"05_15PM": PDF}, previa=self.U % "05_30PM")
        self.assertEqual((r, pedidas), ((None, self.U % "05_30PM", None), ["05_45PM"]))             # nunca lee una más vieja que la previa
        r, pedidas = self.correr({}, previa=self.U % "05_45PM")
        self.assertEqual((r, pedidas), ((None, self.U % "05_45PM", None), []))

    def test_si_el_servidor_no_responde_corta_sin_probar_las_franjas_viejas(self):
        r, pedidas = self.correr({"05_45PM": TimeoutError("timed out"), "05_30PM": PDF})
        self.assertIsInstance(r, TimeoutError)
        self.assertEqual(pedidas, ["05_45PM"])
        r, pedidas = self.correr({"05_45PM": _http(500), "05_30PM": PDF})
        self.assertEqual((getattr(r, "code", None), pedidas), (500, ["05_45PM"]))

    def test_un_pdf_que_no_sirve_no_hace_caer_a_uno_mas_viejo(self):
        r, pedidas = self.correr({"05_45PM": b"<html>Access Denied</html>", "05_30PM": PDF})
        self.assertIsInstance(r, ValueError)
        self.assertEqual(pedidas, ["05_45PM"])

    def test_ninguna_franja_publicada_y_presupuesto_de_tiempo(self):
        r, pedidas = self.correr({})
        self.assertIsInstance(r, RuntimeError)
        self.assertEqual(len(pedidas), les.FRANJAS_ATRAS + 1)
        with mock.patch.object(les.time, "monotonic", side_effect=[0, 1, 1000, 1000, 1000]):
            r, pedidas = self.correr({})
        self.assertIsInstance(r, RuntimeError)
        self.assertEqual(len(pedidas), 1)                                               # la segunda franja ya no entra en el presupuesto
        self.assertLessEqual(les.SEGUNDOS_REPORTE + 12 + 2 * 20 + 2 + 12, 4 * 60 - 60)  # reporte + hoy.json por URL + quintetos < paso del workflow

    def test_franjas_en_el_cambio_de_horario(self):
        # primer domingo de noviembre: la 1 de la mañana del este pasa dos veces; los nombres de archivo se repiten
        antes = les.franjas(dt.datetime(2026, 11, 1, 5, 50, tzinfo=dt.timezone.utc), 0)    # 01:50 EDT
        despues = les.franjas(dt.datetime(2026, 11, 1, 6, 10, tzinfo=dt.timezone.utc), 0)  # 01:10 EST
        self.assertEqual((antes, despues), ([("2026-11-01", "01_45AM")], [("2026-11-01", "01_00AM")]))


class Principal(unittest.TestCase):
    def test_corre_sin_red_con_archivos_y_escribe_json_valido(self):
        with tempfile.TemporaryDirectory() as d:
            rp, rq = os.path.join(d, "r.pdf"), os.path.join(d, "q.json")
            with open(rp, "wb") as fh:
                fh.write(PDF)
            with open(rq, "w") as fh:
                json.dump(QUINTETOS, fh)
            with open(os.path.join(d, "hoy.json"), "w") as fh:
                json.dump({"grupos": [{"id": 77, "j": "Scottie Barnes", "eq": "TOR"}]}, fh)
            salida = io.StringIO()
            with redirect_stdout(salida):
                self.assertEqual(les.main(["--salida", d, "--pdf", rp, "--quintetos", rq, "--ahora", "2026-12-28T22:47:00Z"]), 0)
            self.assertIn("reporte 2026-12-28 17:45 ET", salida.getvalue())
            datos = _json(os.path.join(d, "lesiones.json"))
            self.assertEqual((datos["generado_en"], len(datos["jugadores"]), datos["fuentes"]),
                             ("2026-12-28T22:47:00Z", 8, {"reporte": "ok", "quintetos": "ok"}))
            self.assertEqual({x["j"]: x["id"] for x in datos["jugadores"]}["Scottie Barnes"], 77)
            # --hoy: los ids pueden salir de otro hoy.json (en el workflow, el publicado)
            otro = os.path.join(d, "otro.json")
            with open(otro, "w") as fh:
                json.dump({"grupos": [{"id": 88, "j": "Scottie Barnes", "eq": "TOR"}, "raro"]}, fh)
            with redirect_stdout(io.StringIO()):
                les.main(["--salida", d, "--hoy", otro, "--pdf", rp, "--quintetos", rq, "--ahora", "2026-12-28T22:47:00Z"])
            self.assertEqual({x["j"]: x["id"] for x in _json(os.path.join(d, "lesiones.json"))["jugadores"]}["Scottie Barnes"], 88)
            # segunda corrida con un PDF que no se puede leer: queda lo anterior y se avisa en «fuentes»
            with open(rp, "wb") as fh:
                fh.write(b"no soy un pdf")
            with redirect_stdout(io.StringIO()):
                les.main(["--salida", d, "--pdf", rp, "--quintetos", rq, "--ahora", "2026-12-28T23:02:00Z"])
            d2 = _json(os.path.join(d, "lesiones.json"))
            self.assertEqual((len(d2["jugadores"]), d2["reporte"]["hora"], d2["generado_en"]), (8, "17:45", "2026-12-28T23:02:00Z"))
            self.assertTrue(d2["fuentes"]["reporte"].startswith("no se pudo leer"))
            self.assertFalse(os.path.exists(os.path.join(d, "lesiones.json.tmp")))

    def correr(self, d, previo, hoy=None, quintetos=None):
        rp, rq, rv = os.path.join(d, "r.pdf"), os.path.join(d, "q.json"), os.path.join(d, "previo.json")
        with open(rp, "wb") as fh:
            fh.write(PDF)
        for ruta, dato in ((rq, QUINTETOS if quintetos is None else quintetos), (rv, previo), (os.path.join(d, "hoy.json"), hoy or {})):
            with open(ruta, "w") as fh:
                fh.write(dato if isinstance(dato, str) else json.dumps(dato))
        with redirect_stdout(io.StringIO()):
            self.assertEqual(les.main(["--salida", d, "--previo", rv, "--pdf", rp, "--quintetos", rq, "--ahora", "2026-12-28T22:47:00Z"]), 0)
        return _json(os.path.join(d, "lesiones.json"))

    def test_un_lesiones_json_anterior_con_cualquier_forma_no_traba_la_lectura(self):
        """El anterior se baja del sitio publicado en cada corrida: si quedara trabado por un dato raro, no se arreglaría solo."""
        bueno = {"j": "Scottie Barnes", "k": "scottie barnes", "eq": "TOR", "dia": "2026-12-28", "est": "Questionable", "tit": "si", "fig": [1]}
        raros = [5, "x", [], {"jugadores": 7, "sin_enviar": 7, "cambios": 7, "quintetos": 7, "reporte": 7},
                 {"reporte": {"url": ["x"], "publicado": 9}, "jugadores": [bueno, {"k": ["x"], "eq": {}, "dia": 1}, 7, None],
                  "sin_enviar": [{"dia": [], "eq": {}}, 3], "cambios": [{"t": 5, "fig": "x", "eq": 3}, {"t": "2026-12-28T20:00:00Z", "tipo": "estado", "fig": "x", "eq": 3}],
                  "quintetos": {"TOR": [], "NOP": {"gid": [], "est": {}}}},
                 "{" * 50, "[" * 20000]
        for previo in raros:
            with tempfile.TemporaryDirectory() as d:
                datos = self.correr(d, previo)
                self.assertEqual((len(datos["jugadores"]), datos["fuentes"]["reporte"]), (8, "ok"), str(previo)[:60])
                json.dumps(datos, allow_nan=False)
        with tempfile.TemporaryDirectory() as d:                    # el anterior «bueno» sí cuenta: Barnes pasa de «en duda» a «baja»
            datos = self.correr(d, raros[4])
            c = [x for x in datos["cambios"] if x.get("j") == "Scottie Barnes"]
            self.assertEqual([(x["de"], x["a"]) for x in c], [("Questionable", "Out")])

    def test_quintetos_y_hoy_json_con_tipos_raros_no_bloquean_el_reporte(self):
        q_raro = {"games": [{"gameId": ["x"], "homeTeam": {"teamAbbreviation": ["TOR"], "players": [{"personId": 1}]},
                             "awayTeam": {"teamAbbreviation": "NOP", "players": [
                                 {"personId": {"a": 1}, "playerName": ["x"], "lineupStatus": "Confirmed", "position": "PG", "rosterStatus": "Inactive"}]}}]}
        hoy_raro = {"grupos": [{"id": [1], "j": "Scottie Barnes", "eq": "TOR"}, {"id": 5, "j": {"x": 1}, "eq": ["TOR"]}, {"id": 6, "j": "Nate Bittle", "eq": "TOR"}]}
        for q, hoy in ((q_raro, hoy_raro), ({"games": 5}, {"grupos": 5}), ([], [])):
            with tempfile.TemporaryDirectory() as d:
                datos = self.correr(d, {}, hoy=hoy, quintetos=q)
                self.assertEqual(len(datos["jugadores"]), 8)
                ids = {x["j"]: x["id"] for x in datos["jugadores"]}
                self.assertEqual((ids["Scottie Barnes"], ids["Nate Bittle"]), (None, 6 if hoy is hoy_raro else None))

    def test_no_se_lee_para_atras(self):
        """En la hora repetida del cambio de horario el archivo «más nuevo» por nombre puede ser el más viejo: se descarta."""
        with tempfile.TemporaryDirectory() as d:
            previo = {"reporte": {"fecha": "2026-11-01", "hora": "01:45", "url": "u-vieja", "publicado": "2026-11-01T05:45:04Z"},
                      "jugadores": [{"j": "Uno", "k": "uno", "eq": "TOR", "dia": "2026-11-01", "est": "Out"}], "cambios": []}
            with open(os.path.join(d, "lesiones.json"), "w") as fh:
                json.dump(previo, fh)
            viejo = (les.leer_pdf(PDF), "u-nueva", "2026-11-01T05:00:04Z")
            with mock.patch.object(les, "bajar_reporte", return_value=viejo), redirect_stdout(io.StringIO()):
                les.main(["--salida", d, "--quintetos", os.path.join(d, "no-hay.json"), "--ahora", "2026-11-01T06:10:00Z"])
            datos = _json(os.path.join(d, "lesiones.json"))
            self.assertEqual((datos["reporte"]["url"], [x["j"] for x in datos["jugadores"]], datos["cambios"]), ("u-vieja", ["Uno"], []))


class EnActualizar(unittest.TestCase):
    AHORA = dt.datetime(2026, 12, 28, 23, 0, tzinfo=dt.timezone.utc)

    def datos(self, **kw):
        base = {"generado_en": "2026-12-28T22:47:00Z", "reporte": {"hora": "17:45"}, "jugadores": [
            {"j": "Scottie Barnes", "eq": "TOR", "dia": "2026-12-28", "est": "Out"},
            {"j": "Luka Dončić", "eq": "LAL", "dia": "2026-12-28", "est": "Questionable"},
            {"j": "Juega Igual", "eq": "LAL", "dia": "2026-12-28", "est": "Available"},
            {"j": "De Mañana", "eq": "DAL", "dia": "2026-12-29", "est": "Out"}, "raro", {"j": "Sin Equipo", "dia": "2026-12-28", "est": "Out"}]}
        base.update(kw)
        return base

    def test_lesiones_nba_solo_el_dia_pedido_y_solo_si_es_reciente(self):
        r = act.lesiones_nba(self.datos(), "2026-12-28", self.AHORA)
        self.assertEqual(r, {("TOR", "scottie barnes"): {"estado": "Out", "hora": "17:45"}, ("LAL", "luka doncic"): {"estado": "Questionable", "hora": "17:45"}})
        self.assertEqual(act.lesiones_nba(self.datos(), "2026-12-28", self.AHORA + dt.timedelta(hours=4)), {})      # archivo viejo
        # manda la hora del reporte, no la de la lectura: un script que sigue corriendo con la NBA caída no «refresca» un reporte viejo
        viejo = self.datos(generado_en="2026-12-28T22:59:00Z", reporte={"hora": "12:00", "publicado": "2026-12-28T17:00:04Z"})
        self.assertEqual(act.lesiones_nba(viejo, "2026-12-28", self.AHORA), {})
        nuevo = self.datos(generado_en="2026-12-28T10:00:00Z", reporte={"hora": "17:45", "publicado": "2026-12-28T22:45:04Z"})
        self.assertEqual(len(act.lesiones_nba(nuevo, "2026-12-28", self.AHORA)), 2)
        raro = self.datos(jugadores=[{"j": "A", "eq": ["TOR"], "dia": "2026-12-28", "est": "Out"}, {"j": "B", "eq": "TOR", "dia": "2026-12-28", "est": ["Out"]},
                                     {"j": {"x": 1}, "eq": "TOR", "dia": "2026-12-28", "est": "Out"}, {"j": "Scottie Barnes", "eq": "TOR", "dia": "2026-12-28", "est": "Out"}])
        self.assertEqual(list(act.lesiones_nba(raro, "2026-12-28", self.AHORA)), [("TOR", "scottie barnes")])      # las raras se saltean, sin excepción
        for malo in (None, {}, [], self.datos(reporte=None), self.datos(jugadores=None), self.datos(generado_en="ayer")):
            self.assertEqual(act.lesiones_nba(malo, "2026-12-28", self.AHORA), {})

    def test_el_reporte_oficial_solo_sube_la_gravedad(self):
        out, q = {"estado": "Out"}, {"estado": "Questionable"}
        self.assertEqual(act.estado_con_nba(None, out), ("Out", "NBA"))
        self.assertEqual(act.estado_con_nba("Questionable", out), ("Out", "NBA"))
        self.assertEqual(act.estado_con_nba("Probable", q), ("Questionable", "NBA"))
        self.assertEqual(act.estado_con_nba("Day-To-Day", q), ("Questionable", "NBA"))
        self.assertEqual(act.estado_con_nba("Out", q), ("Out", None))                 # una baja ya conocida no se levanta sola
        self.assertEqual(act.estado_con_nba("Suspension", out), ("Suspension", None))
        self.assertEqual(act.estado_con_nba("Questionable", q), ("Questionable", None))
        self.assertEqual(act.estado_con_nba("Doubtful", None), ("Doubtful", None))
        self.assertEqual(act.estado_con_nba(None, {"estado": "Available"}), (None, None))

    def test_los_descartados_del_reporte_oficial_cuentan_para_la_baja_reciente(self):
        nba = act.lesiones_nba(self.datos(), "2026-12-28", self.AHORA)
        self.assertEqual(act.nombres_de_baja([], {("BOS", "astro uno"): {"estado": "Out"}}, nba), {"BOS": {"astro uno"}, "TOR": {"scottie barnes"}})
        self.assertEqual(act.nombres_de_baja([], {}, None), {})


class Bet365(unittest.TestCase):
    CTX = {"g1": {"p_blowout": 0.25, "spread": 3.0, "descanso": {"AAA": {"b2b": False, "tres_en_cuatro": False}}}}

    def fila(self, **kw):
        base = {"id": 1, "nombre": "Jugador Uno", "equipo": "AAA", "posicion": "G", "rival": "BBB", "local": True, "game_id": "g1",
                "mercado": "pts", "prop": "pts", "periodo": None, "linea": 20.5, "prom": 25.0, "prom_temp": 25.0,
                "ult": [24, 26, 25, 27, 23, 25, 26, 24, 28, 22], "pct_ult": 0.9, "pct_temp": 0.85, "pct_h2h": 0.8, "n_h2h": 6, "n_temp": 12,
                "cruce": "C", "dvp": 15, "min_prom": 34.0, "min_ult": [34] * 10, "min_proy": 34.0, "rol": "titular probable", "estado": None,
                "no_sugerir": False, "media": 25.5, "prob": 0.80, "casa": {"nombre": "Betano", "mas": 1.5, "menos": 2.6, "prob": 0.62}}
        base.update(kw)
        return base

    def test_cuotas_de_las_tres_fuentes_y_el_tablero_pisa_a_la_escalera(self):
        f = self.fila(b365=1.952, alt={"linea": 18.5, "betano": 1.3, "b365": 1.4})
        esc = {"b365": {20.5: 1.9, 24.5: 3.25, 30.5: "x", 31.5: 1.0, 32.5: float("nan")}}
        self.assertEqual(act.cuotas_b365(f, esc), {20.5: 1.952, 24.5: 3.25, 18.5: 1.4})
        self.assertEqual(act.cuotas_b365(self.fila(), None), {})
        self.assertEqual(act.cuotas_b365(self.fila(b365="1,9", alt="raro"), {}), {})

    def test_el_paso_lleva_b3_solo_donde_bet365_tiene_esa_linea(self):
        f = self.fila(b365=1.952)
        esc = {"betano": {18.5: 1.32, 20.5: 1.5, 22.5: 1.95, 25.5: 3.0}, "b365": {22.5: 2.1, 19.5: 1.4},
               "b365_url": "https://www.bet365.bet.ar/#/AC/B18/C1/D19/E2/F19/I0/"}
        g = act.construir_grupo(f, act.evaluar(f, self.CTX), esc)
        self.assertEqual({s["L"]: s.get("b3") for s in g["pasos"]}, {18.5: None, 20.5: 1.952, 22.5: 2.1, 25.5: None})
        self.assertEqual(g["b3u"], "https://www.bet365.bet.ar/#/AC/B18/C1/D19/E2/F19/I0/")
        # la cuota de bet365 no entra al modelo: mismas probabilidades con y sin ella
        f0 = self.fila()
        g0 = act.construir_grupo(f0, act.evaluar(f0, self.CTX), {"betano": esc["betano"]})
        self.assertEqual([(s["L"], s["p"], s["c"]) for s in g["pasos"]], [(s["L"], s["p"], s["c"]) for s in g0["pasos"]])
        self.assertNotIn("b3u", g0)
        self.assertTrue(all("b3" not in s for s in g0["pasos"]))

    def test_solo_los_dominios_de_bet365(self):
        for u in ("https://www.bet365.bet.ar/#/AC/B18/C1/D19/E2/F19/I0/", "https://www.bet365.com/#/AC/B18/"):
            self.assertTrue(act._url_b365(u), u)
        for u in ("https://www.bet365.evil.example/x", "https://www.bet365.com@evil.example/x", "https://www.bet365.com.evil.example/",
                  "https://www.bet365.com:8443/x", "https://bet365.com/x", "https://www.bet365.com/x\ny", "https://www.bet365.com/\u202ex",
                  "https://www.bet365.com/" + "x" * 200, "//www.bet365.com/x", "https://[::1/x", "", None, 5, ["https://www.bet365.com/"]):
            self.assertFalse(act._url_b365(u), u)

    def test_una_escalera_de_bet365_rara_no_descarta_la_ficha(self):
        fila = self.fila()
        for raro in (5, "x", {"escalera": 5}, {"escalera": {"a": 1}}, {"escalera": [5, None, {"linea": "x", "cuota": 2}, {"linea": 22.5, "cuota": 2.1}], "url": 7}):
            ficha = {"betano_esc": [{"linea": 20.5, "cuota": 1.5}], "grafico": [], "b365": raro}
            with mock.patch.object(act, "pedir", return_value=ficha), mock.patch.object(act, "en_copia", return_value=True):
                esc = act.bajar_escaleras([fila], {"pts"}, [], hilos=1)
            self.assertEqual(len(esc), 1, raro)
            (e,) = esc.values()
            self.assertEqual((e["betano"], e["b365"]), ({20.5: 1.5}, {22.5: 2.1} if isinstance(raro, dict) and isinstance(raro.get("escalera"), list) else {}))

    def test_un_enlace_que_no_es_de_bet365_no_se_publica(self):
        for u in ("javascript:alert(1)", "https://www.bet365.evil.example/x", "http://www.bet365.com/x", None, 5):
            f = self.fila(b365=1.9)
            g = act.construir_grupo(f, act.evaluar(f, self.CTX), {"betano": {}, "b365": {}, "b365_url": u})
            self.assertNotIn("b3u", g, u)

    def test_la_corrida_liviana_conserva_la_escalera_de_bet365(self):
        f = self.fila(b365=1.952)
        esc = {"betano": {18.5: 1.32, 20.5: 1.5, 22.5: 1.95}, "b365": {22.5: 2.1}, "b365_url": "https://www.bet365.bet.ar/#/x"}
        g = act.construir_grupo(f, act.evaluar(f, self.CTX), esc)
        base = act.escalera_de_base(g)
        self.assertEqual((base["b365"], base["b365_url"]), ({20.5: 1.952, 22.5: 2.1}, "https://www.bet365.bet.ar/#/x"))
        f2 = self.fila(b365=2.0)                                                   # el tablero de la liviana trae la principal más nueva
        g2 = act.construir_grupo(f2, act.evaluar(f2, self.CTX), base)
        self.assertEqual({s["L"]: s.get("b3") for s in g2["pasos"]}, {18.5: None, 20.5: 2.0, 22.5: 2.1})

    def test_la_foto_del_historial_guarda_b3(self):
        f = self.fila(b365=1.952)
        g = act.construir_grupo(f, act.evaluar(f, self.CTX), {"betano": {22.5: 1.95}})
        foto = act.foto_del_dia("2026-12-28", "x", [{"gid": "g1", "estado": 1}], [g])
        self.assertEqual({x["L"]: x.get("b3") for x in foto["escalera"]}, {20.5: 1.952, 22.5: None})


if __name__ == "__main__":
    unittest.main()
