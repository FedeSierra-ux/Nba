"""Pruebas de los datos nuevos de actualizar.py: partidos de la temporada (tg) y foto del historial (sin red)."""
import contextlib, copy, gzip, hashlib, http.server, importlib.util, io, json, os, shutil, subprocess, sys, tempfile, threading, unittest
from unittest import mock

RUTA = os.path.join(os.path.dirname(__file__), "..", "scripts", "actualizar.py")
spec = importlib.util.spec_from_file_location("actualizar_datos", RUTA)
act = importlib.util.module_from_spec(spec)
spec.loader.exec_module(act)


class SerieTemporada(unittest.TestCase):
    GRAF = [   # formato de la ficha de LudoProps (rango=50): marcador = [propio, rival]
        {"fecha": "2026-04-10", "rival": "BOS", "local": 1, "tipo": "Regular Season", "marcador": [110, 100], "min": 30.0,
         "valor": 9, "pts": 9, "reb": 4, "ast": 2},
        {"fecha": "2026-04-25", "rival": "BOS", "local": 1, "tipo": "Playoffs", "marcador": [99, 101], "min": 33.0,
         "valor": 30, "pts": 30, "reb": 5, "ast": 5},
        {"fecha": "2026-11-06", "rival": "NYK", "local": 0, "tipo": "Regular Season", "marcador": [118, 124], "min": 31.0,
         "valor": 12, "pts": 12, "reb": 7, "ast": 3},
        {"fecha": "2026-11-07", "rival": "MIA", "local": 1, "tipo": "Regular Season", "marcador": [103, 125], "min": 20.5,
         "valor": 11, "pts": 11, "reb": 2, "ast": 1},
        {"fecha": "2026-11-10", "rival": "ORL", "local": 1, "tipo": "Regular Season", "marcador": [123, 103], "min": 25.0,
         "valor": 11, "pts": 11, "reb": 3, "ast": 4},
        {"fecha": "2026-11-11", "rival": "ATL", "local": 1, "tipo": "Regular Season", "marcador": None, "min": 0,
         "valor": 0, "pts": 0, "reb": 0, "ast": 0},
    ]

    def test_formato(self):
        temp, tg = act.serie_temporada(self.GRAF, 2026, "pts")
        self.assertEqual(temp, [12, 11, 11])
        # [valor, minutos, local, margen, b2b, fecha, rival, temporada]; sin playoffs ni partidos de 0 minutos
        self.assertEqual(tg, [[9, 30, 1, 10, 0, "2026-04-10", "BOS", 0],
                              [12, 31, 0, -6, 0, "2026-11-06", "NYK", 1],
                              [11, 20.5, 1, -22, 1, "2026-11-07", "MIA", 1],
                              [11, 25, 1, 20, 0, "2026-11-10", "ORL", 1]])

    def test_combo_desde_la_misma_ficha(self):
        _, tg = act.serie_temporada(self.GRAF, 2026, "pra")
        self.assertEqual([r[0] for r in tg], [15, 22, 14, 18])

    def test_vacio(self):
        self.assertEqual(act.serie_temporada(None, 2026, "pts"), ([], []))


class AjusteBajas(unittest.TestCase):
    """«bj»: cuánto sube la proyección de un jugador por los compañeros ausentes (versión estructurada de «aj»)."""
    def test_un_ausente(self):
        r = act.ajuste_bajas({"ajuste": 1.4841, "ajuste_min": 3.365,
                              "ajuste_texto": "Sin Coby White se proyecta +1,5 en puntos (mezcla)."})
        self.assertEqual(r, {"v": 1.48, "min": 3.4, "sin": ["Coby White"], "t": "mezcla"})

    def test_varios_ausentes_con_sufijo(self):
        r = act.ajuste_bajas({"ajuste": 1.0079, "ajuste_min": 1.3,
                              "ajuste_texto": "Sin Jaime Jaquez Jr., Cormac Ryan, Nate Ament se proyecta +1,0 en puntos (estimado, 60% porque ya faltó en los últimos)."})
        self.assertEqual(r["sin"], ["Jaime Jaquez Jr.", "Cormac Ryan", "Nate Ament"])
        self.assertEqual(r["t"], "estimado")

    def test_sin_ajuste_o_ruido(self):
        self.assertIsNone(act.ajuste_bajas({}))
        self.assertIsNone(act.ajuste_bajas({"ajuste": 0.0, "ajuste_texto": "Sin X se proyecta +0,0 en puntos (real)."}))
        self.assertIsNone(act.ajuste_bajas({"ajuste": 0.8, "ajuste_texto": None}))          # sin texto no se sabe quién falta
        self.assertIsNone(act.ajuste_bajas({"ajuste": True, "ajuste_texto": "Sin X se proyecta +1,0 en puntos"}))

    def test_baja_de_proyeccion(self):
        r = act.ajuste_bajas({"ajuste": -0.9, "ajuste_min": -1.2, "ajuste_texto": "Sin Y se proyecta -0,9 en puntos (real)."})
        self.assertEqual(r["v"], -0.9)


class EstadoConEspn(unittest.TestCase):
    """Cruce del estado de LudoProps con las lesiones de ESPN (/injuries)."""
    AHORA = act.dt.datetime(2026, 12, 21, 19, 0, tzinfo=act.dt.timezone.utc)

    def resp(self, *items):
        """items: (equipo, nombre, estado ESPN, fecha)."""
        return {"injuries": [{"displayName": "X", "injuries": [
            {"status": est, "date": fecha, "athlete": {"displayName": nom, "team": {"abbreviation": eq}}}
            for eq, nom, est, fecha in items]}]}

    def test_clave_nombre(self):
        self.assertEqual(act.clave_nombre("Egor Dëmin"), act.clave_nombre("Egor Demin"))
        self.assertEqual(act.clave_nombre("Trey Murphy III"), act.clave_nombre("Trey Murphy"))
        self.assertEqual(act.clave_nombre("Jabari Smith Jr."), "jabari smith")
        self.assertEqual(act.clave_nombre("Day'Ron Sharpe"), act.clave_nombre("Day Ron Sharpe"))
        self.assertEqual(act.clave_nombre(None), "")

    def test_baja_de_espn_pisa_cualquier_estado_menos_otra_baja(self):
        out = {"estado": "Out", "fecha": "x"}
        for previo in (None, "Probable", "Questionable", "Doubtful", "Day-To-Day"):
            self.assertEqual(act.estado_con_espn(previo, out), ("Out", "ESPN"), previo)
        self.assertEqual(act.estado_con_espn("Out", out), ("Out", None))
        self.assertEqual(act.estado_con_espn("Suspension", out), ("Suspension", None))

    def test_dia_a_dia_solo_completa_y_nunca_baja_la_gravedad(self):
        dd = {"estado": "Day-To-Day", "fecha": "x"}
        self.assertEqual(act.estado_con_espn(None, dd), ("Day-To-Day", "ESPN"))
        for previo in ("Probable", "Questionable", "Doubtful", "Out", "Day-To-Day"):
            self.assertEqual(act.estado_con_espn(previo, dd), (previo, None), previo)
        self.assertEqual(act.estado_con_espn("Questionable", None), ("Questionable", None))

    def test_lectura_de_la_respuesta(self):
        r = self.resp(("OKC", "Alex Caruso", "Out", "2026-12-21T15:26Z"), ("NY", "Josh Hart", "Day-To-Day", "2026-12-21T17:00Z"),
                      ("BOS", "Viejo Lesionado", "Out", "2026-12-01T10:00Z"),           # de hace 20 días: se descarta
                      ("BOS", "Raro Estado", "Healthy", "2026-12-21T10:00Z"),          # estado que no se entiende: se descarta
                      ("LAL", "Sin Fecha", "Out", None))
        l = act.lesiones_espn(r, self.AHORA)
        self.assertEqual(l[("OKC", "alex caruso")]["estado"], "Out")
        self.assertEqual(l[("NYK", "josh hart")]["estado"], "Day-To-Day")          # NY → NYK
        self.assertIn((None, "alex caruso"), l)
        for nom in ("viejo lesionado", "raro estado", "sin fecha"):
            self.assertNotIn((None, nom), l)
        self.assertEqual(act.buscar_lesion(l, {"nombre": "Alex Caruso", "equipo": "OKC"})["estado"], "Out")
        self.assertEqual(act.buscar_lesion(l, {"nombre": "Alex Caruso", "equipo": "CHI"})["estado"], "Out")     # cambio de equipo: por nombre
        self.assertIsNone(act.buscar_lesion(l, {"nombre": "Nadie", "equipo": "OKC"}))

    def test_nombres_repetidos_no_se_adivinan(self):
        r = self.resp(("AAA", "Mismo Nombre", "Out", "2026-12-21T15:00Z"), ("BBB", "Mismo Nombre", "Day-To-Day", "2026-12-21T16:00Z"))
        l = act.lesiones_espn(r, self.AHORA)
        self.assertEqual(act.buscar_lesion(l, {"nombre": "Mismo Nombre", "equipo": "AAA"})["estado"], "Out")
        self.assertEqual(act.buscar_lesion(l, {"nombre": "Mismo Nombre", "equipo": "BBB"})["estado"], "Day-To-Day")
        self.assertIsNone(act.buscar_lesion(l, {"nombre": "Mismo Nombre", "equipo": "CCC"}), "equipo distinto y nombre ambiguo: no se adivina")

    def test_respuesta_rota_no_rompe(self):
        for r in (None, {}, {"injuries": None}, {"injuries": [None, {"injuries": [None, {"status": "Out"}]}]}):
            self.assertEqual(act.lesiones_espn(r, self.AHORA), {})


class Mercados(unittest.TestCase):
    def test_sin_rebotes_ofensivos_ni_defensivos(self):
        for m in ("oreb", "dreb"):
            self.assertNotIn(m, act.CV)
            self.assertNotIn(m, act.NOMBRE)


class Foto(unittest.TestCase):
    def grupo(self, id_, gid, L=10.5):
        return {"id": id_, "gid": gid, "m": "pts", "per": None, "L": L, "mu": 12.0, "sd": 4.0, "cu_mas": 1.8,
                "cu_menos": 1.9, "pasos": [{"L": L - 2, "cu": 1.3, "p": 0.8, "pi": 0.7, "pe": 0.82, "pp": 0.77, "c": "verde"},
                                           {"L": L, "cu": 1.8, "p": 0.6, "pi": 0.52, "pe": 0.61, "pp": 0.59, "c": "amarillo"}]}

    def test_solo_no_empezados_con_pk_y_escalera(self):
        partidos = [{"gid": "g1", "estado": 1}, {"gid": "g2", "estado": 2}]
        f = act.foto_del_dia("2026-11-12", "t", partidos, [self.grupo(1, "g1"), self.grupo(2, "g2")])
        self.assertEqual([x["id"] for x in f["lineas"]], [1])
        self.assertEqual(f["lineas"][0]["pk"], 0.52)
        self.assertEqual(f["escalera"], [
            {"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 8.5, "cu": 1.3, "p": 0.8, "pi": 0.7, "pe": 0.82, "pp": 0.77, "c": "verde"},
            {"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 10.5, "cu": 1.8, "p": 0.6, "pi": 0.52, "pe": 0.61, "pp": 0.59,
             "c": "amarillo"}])
        self.assertNotIn("sugeridas", f)

    def test_combina_con_la_foto_previa_y_conserva_sugeridas(self):
        partidos = [{"gid": "g1", "estado": 1}, {"gid": "g2", "estado": 2}]
        previa = act.foto_del_dia("2026-11-12", "t0", [{"gid": "g1", "estado": 1}, {"gid": "g2", "estado": 1}],
                                  [self.grupo(1, "g1", 9.5), self.grupo(2, "g2")])
        previa["sugeridas"] = [{"id": "segura"}]
        f = act.foto_del_dia("2026-11-12", "t1", partidos, [self.grupo(1, "g1"), self.grupo(2, "g2", 30.5)], previa)
        # el jugador 1 se actualiza; el 2 (partido ya empezado) conserva su foto pre-partido
        self.assertEqual(sorted((x["id"], x["L"]) for x in f["lineas"]), [(1, 10.5), (2, 10.5)])
        self.assertEqual(sorted((x["id"], x["L"]) for x in f["escalera"]), [(1, 8.5), (1, 10.5), (2, 8.5), (2, 10.5)])
        self.assertEqual(f["sugeridas"], [{"id": "segura"}])

    def test_conserva_el_top_guarda_la_apertura_y_el_spread(self):
        antes = [{"gid": "g1", "estado": 1, "spread": 6.5, "fav": "AAA", "total": 228.5}, {"gid": "g2", "estado": 1, "spread": 2.0, "fav": "DDD", "total": 220}]
        previa = act.foto_del_dia("2026-11-12", "t0", antes, [self.grupo(1, "g1", 9.5), self.grupo(2, "g2")])
        # primera foto: la apertura es la propia línea
        self.assertEqual({x["id"]: x["ap"][0] for x in previa["lineas"]}, {1: 9.5, 2: 10.5})
        self.assertEqual(previa["partidos"], {"g1": {"sp": 6.5, "fav": "AAA", "tot": 228.5}, "g2": {"sp": 2.0, "fav": "DDD", "tot": 220}})
        self.assertNotIn("top", previa)
        previa["top"] = {"l10": [{"id": 1}], "l15": [], "l20": []}
        ahora = [{"gid": "g1", "estado": 1, "spread": 8.5, "fav": "AAA", "total": 230}, {"gid": "g2", "estado": 2, "spread": 9.0, "fav": "DDD", "total": 221}]
        f = act.foto_del_dia("2026-11-12", "t1", ahora, [self.grupo(1, "g1"), self.grupo(2, "g2", 30.5)], previa)
        self.assertEqual(f["top"], {"l10": [{"id": 1}], "l15": [], "l20": []})          # la primera foto del top no se pisa
        l1 = next(x for x in f["lineas"] if x["id"] == 1)
        self.assertEqual((l1["L"], l1["ap"][0]), (10.5, 9.5))                           # línea de ahora y línea de apertura
        self.assertEqual(len(l1["ap"]), 4)                                              # [L, cuota más, cuota menos, p]
        # el partido que sigue sin empezar actualiza su spread; el que ya empezó conserva el de antes
        self.assertEqual(f["partidos"], {"g1": {"sp": 8.5, "fav": "AAA", "tot": 230}, "g2": {"sp": 2.0, "fav": "DDD", "tot": 220}})

    def test_conserva_las_apuestas_del_seguimiento_entre_corridas(self):
        """Las apuestas ficticias quedan fijas antes del primer partido: la corrida completa siguiente (que rearma la foto con los
        partidos que faltan) tiene que dejarlas exactamente como estaban, también cuando ya empezaron todos."""
        self.assertEqual(set(act.FOTO_CONSERVA), {"sugeridas", "top", "seg"})
        previa = act.foto_del_dia("2026-12-29", "t0", [{"gid": "g1", "estado": 1}, {"gid": "g2", "estado": 1}], [self.grupo(1, "g1"), self.grupo(2, "g2")])
        seg = {"v": 1, "regla": 1, "simples": [{"id": 1, "gid": "g1", "m": "pts", "L": 10.5, "lado": "menos", "cu": 1.45, "p": 0.7, "stake": 2}],
               "combinadas": [], "sugeridas": []}
        previa["seg"] = json.loads(json.dumps(seg))
        en_juego = act.foto_del_dia("2026-12-29", "t1", [{"gid": "g1", "estado": 2}, {"gid": "g2", "estado": 1}], [self.grupo(2, "g2", 30.5)], previa)
        self.assertEqual(en_juego["seg"], seg)
        todos = act.foto_del_dia("2026-12-29", "t2", [{"gid": "g1", "estado": 3}, {"gid": "g2", "estado": 3}], [], en_juego)
        self.assertEqual(todos["seg"], seg)
        # y de punta a punta con la foto de verdad: scripts/foto_sugeridas.js no las vuelve a elegir con un partido empezado
        ruta = os.path.join(os.path.dirname(__file__), "..", "scripts", "foto_sugeridas.js")
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "historial"))
            with open(os.path.join(d, "historial", "2026-12-29.json"), "w", encoding="utf-8") as f:
                json.dump(en_juego, f)
            hoy = {"fecha": "2026-12-29", "partidos": [{"gid": "g1", "estado": 2}, {"gid": "g2", "estado": 1}],
                   "grupos": [{"id": 2, "j": "Otro", "eq": "BBB", "gid": "g2", "m": "stl", "per": None, "est": None, "pasos": [],
                               "menos": {"L": 1.5, "cu": 1.42, "p": 0.72}}]}
            with open(os.path.join(d, "hoy.json"), "w", encoding="utf-8") as f:
                json.dump(hoy, f)
            r = subprocess.run(["node", ruta, "--datos", d], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            with open(os.path.join(d, "historial", "2026-12-29.json"), encoding="utf-8") as f:
                self.assertEqual(json.load(f)["seg"], seg)

    def test_apertura_de_una_foto_vieja_sin_ap(self):
        previa = act.foto_del_dia("2026-11-12", "t0", [{"gid": "g1", "estado": 1}], [self.grupo(1, "g1", 9.5)])
        for x in previa["lineas"]:
            del x["ap"]                                                                  # foto de una versión anterior
        f = act.foto_del_dia("2026-11-12", "t1", [{"gid": "g1", "estado": 1}], [self.grupo(1, "g1")], previa)
        self.assertEqual(f["lineas"][0]["ap"][0], 9.5)
        self.assertNotIn("partidos", f)                                                 # sin spread no se escribe nada


class CrudoSintetico:
    """Copia local mínima de las respuestas (formato de --repetir) de un día con un partido y tres jugador-mercado:
    una ficha rango=50 de puntos con escalera y registro de 16 partidos, y opcionalmente un partido de ESPN con
    spread, moneyline y lesiones. Se usa en las corridas completas y livianas de abajo."""
    FECHA = "2026-12-02"
    GENERADO = "2026-12-02T23:18:45Z"

    def guardar(self, d, url, datos):
        with open(os.path.join(d, hashlib.sha1(url.encode("utf-8")).hexdigest() + ".json"), "w", encoding="utf-8") as fh:
            json.dump(datos, fh)

    def fila(self, mercado, linea, mas, menos, ult, id_=7, nombre="Jugador Siete"):
        return {"id": id_, "nombre": nombre, "equipo": "AAA", "posicion": "G", "rival": "BBB", "local": True,
                "game_id": "0022600999", "mercado": mercado, "prop": mercado, "periodo": None, "linea": linea,
                "prom": sum(ult) / len(ult), "prom_temp": sum(ult) / len(ult), "ult": ult, "ult20": ult * 2,
                "pct_ult": 0.7, "pct_temp": 0.7, "pct_h2h": None, "n_h2h": 0, "n_temp": 14, "cruce": "C", "dvp": 15,
                "min_prom": 34.0, "min_ult": [34.0] * 10, "min_proy": 34.0, "rol": "titular probable", "estado": None,
                "no_sugerir": False, "media": sum(ult) / len(ult) + 0.5, "prob": 0.6,
                "casa": {"nombre": "Betano", "mas": mas, "menos": menos, "prob": 0.5}}

    def tablero(self):
        eq = lambda t, i: {"nombre": t, "id": i}
        return {
            "temporada_defensa": ["2026-27"],
            "partidos": [{"game_id": "0022600999", "local": "AAA", "visita": "BBB", "local_eq": eq("A", 1), "visita_eq": eq("B", 2),
                          "fecha_utc": "2026-12-03T00:30:00Z", "estado": 1, "estado_texto": "7:30 pm ET"}],
            "filas": [self.fila("pts", 20.5, 1.85, 1.85, [24, 18, 22, 25, 21, 19, 26, 23, 20, 24]),
                      self.fila("pra", 32.5, 1.85, 1.85, [36, 30, 33, 37, 31, 29, 38, 35, 31, 36]),
                      self.fila("fg3m", 2.5, 1.9, 1.8, [3, 2, 4, 3, 1, 3, 2, 4, 3, 3])],
        }

    def ficha(self):
        # ficha rango=50: 2 de la temporada pasada, 1 de playoffs, 1 de 0 minutos y 14 de esta temporada
        graf = [{"fecha": "2026-03-01", "rival": "CCC", "local": 1, "tipo": "Regular Season", "game_id": "0022500900",
                 "marcador": [110, 100], "min": 33.0, "valor": 21, "pts": 21, "reb": 5, "ast": 6},
                {"fecha": "2026-03-02", "rival": "DDD", "local": 0, "tipo": "Regular Season", "game_id": "0022500910",
                 "marcador": [100, 110], "min": 30.0, "valor": 17, "pts": 17, "reb": 4, "ast": 7},
                {"fecha": "2026-04-25", "rival": "EEE", "local": 1, "tipo": "Playoffs", "game_id": "0042500101",
                 "marcador": [99, 101], "min": 38.0, "valor": 30, "pts": 30, "reb": 5, "ast": 5},
                {"fecha": "2026-10-23", "rival": "FFF", "local": 1, "tipo": "Regular Season", "game_id": "0022600010",
                 "marcador": [95, 99], "min": 0, "valor": 0, "pts": 0, "reb": 0, "ast": 0}]
        graf += [{"fecha": f"2026-11-{i + 1:02d}", "rival": "GGG", "local": i % 2, "tipo": "Regular Season",
                  "game_id": f"00226001{i:02d}", "marcador": [100 + i, 100], "min": 34.0, "valor": 20 + i % 6,
                  "pts": 20 + i % 6, "reb": 5, "ast": 6} for i in range(14)]
        return {"betano_esc": [{"linea": 17.5, "cuota": 1.35}, {"linea": 18.5, "cuota": 1.45}, {"linea": 20.5, "cuota": 1.85},
                               {"linea": 22.5, "cuota": 2.5}, {"linea": 15.5, "cuota": 1.15}], "grafico": graf}

    def espn(self, spread=-4.5, lesion="Out"):
        """(scoreboard del día, resumen del partido) de ESPN para AAA (local, favorito) vs BBB."""
        def eq(lugar, tri, rec):
            return {"homeAway": lugar, "team": {"abbreviation": tri}, "records": [{"type": "total", "summary": rec}]}
        ev = {"id": "4010", "status": {"type": {"name": "STATUS_SCHEDULED"}},
              "competitions": [{"competitors": [eq("home", "AAA", "10-5"), eq("away", "BBB", "8-7")],
                                "odds": [{"provider": {"name": "DraftKings"}, "spread": spread, "overUnder": 220.5,
                                          "homeTeamOdds": {"favorite": True}, "awayTeamOdds": {"favorite": False}}]}]}
        resumen = {"pickcenter": [{"awayTeamOdds": {"moneyLine": 170}, "homeTeamOdds": {"moneyLine": -200}}],
                   "injuries": [{"team": {"abbreviation": "AAA"},
                                 "injuries": [{"athlete": {"displayName": "Jugador Cinco"}, "status": lesion,
                                               "details": {"type": "Rodilla"}}]}],
                   "lastFiveGames": [{"team": {"abbreviation": "AAA"},
                                      "events": [{"opponent": {"abbreviation": "CCC"}, "gameResult": "W", "score": "110-100",
                                                  "gameDate": "2026-11-30"}]}]}
        return {"events": [ev]}, resumen

    def crudo(self, cru, tablero=None, ficha=True, espn=None, generado_en=None, injuries=None):
        """Escribe en `cru` las respuestas de una corrida: sin `ficha`, una corrida liviana no puede pedirla
        (con --repetir, pedir una respuesta que falta es un error); sin `espn`, ESPN no tiene partidos."""
        os.makedirs(cru, exist_ok=True)
        with open(os.path.join(cru, "_meta.json"), "w", encoding="utf-8") as fh:
            json.dump({"fecha": self.FECHA, "generado_en": generado_en or self.GENERADO}, fh)
        ludo, espn_url = act.LUDO, act.ESPN
        self.guardar(cru, ludo + "version", {"v": "x", "reporte": None})
        self.guardar(cru, ludo + "tablero?fecha=" + self.FECHA, tablero or self.tablero())
        if ficha:
            self.guardar(cru, f"{ludo}ficha?id=7&prop=pts&rango=50", self.ficha() if ficha is True else ficha)
        for d in ("20261202", "20261201", "20261130", "20261129"):
            self.guardar(cru, espn_url + "scoreboard?dates=" + d, espn[0] if (espn and d == "20261202") else {"events": []})
        if espn:
            self.guardar(cru, espn_url + "summary?event=4010", espn[1])
        if injuries is not False:                          # False: ESPN /injuries no está en la copia (simula que falló)
            self.guardar(cru, espn_url + "injuries", injuries or {"injuries": []})

    def contrato(self, hoy, sin_tg=(), tg=None):
        """Lo que la página lee de hoy.json (CLAVES_UI_*): lo cumplen las corridas completas y las livianas.
        sin_tg: ids de jugador que no tienen registro (jugadores nuevos en una corrida liviana).
        tg: el «tg» de tg.json de esa corrida (si se pasa, se verifica que tenga el registro de cada grupo htg)."""
        for g in hoy["grupos"]:
            for k in act.CLAVES_UI_GRUPO + ("mejor",):
                self.assertIn(k, g, (g["m"], k))
            for s in g["pasos"]:
                for k in act.CLAVES_UI_PASO + ("pi", "pe", "pp", "edge", "ev", "h", "n"):
                    self.assertIn(k, s, (g["m"], k))
                self.assertGreaterEqual(s["cu"], act.CUOTA_MIN)
            ls, ps = [s["L"] for s in g["pasos"]], [s["p"] for s in g["pasos"]]
            self.assertEqual(ls, sorted(ls))
            self.assertEqual(ps, sorted(ps, reverse=True), (g["m"], "p monótona"))      # nunca sube al subir la línea
            self.assertLessEqual(max(ps), act.P_MAX)
            self.assertIn(g["rec"], ls)
            self.assertEqual(g["mejor"]["rec"], g["rec"])
            for k in act.SIN_PUBLICAR + ("logs", "hn"):
                self.assertNotIn(k, g)
            self.assertNotIn("tg", g)                            # el registro va aparte, en tg.json
            self.assertNotIn("temp", g)
            if g["m"] in act.COMBOS and g["id"] not in sin_tg:   # la página lee el registro (Contexto, gráfico): hoy.json lo marca con htg
                self.assertIs(g.get("htg"), True, g["m"])
                if tg is not None:
                    self.assertTrue(tg.get(act.clave_tg(g)), g["m"])
            else:
                self.assertNotIn("htg", g, g["m"])
        self.assertNotIn("logs", hoy)


class CorridaCompletaSinRed(CrudoSintetico, unittest.TestCase):
    """Regresión de la corrida del 2/12/2026 (23:18Z): hoy.json salió sin «tg» ni «temp» en los grupos porque la
    publicación los sacaba (iban a un «logs» por jugador que la página no lee), y el panel «Contexto» y la lista de
    la temporada desaparecieron. Esta prueba corre scripts/actualizar.py completo contra una copia local mínima
    (--repetir, sin red) con una ficha rango=50 y verifica el contrato de hoy.json que lee la página."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        cru, self.salida = os.path.join(self.tmp.name, "crudo"), os.path.join(self.tmp.name, "salida")
        self.crudo(cru)
        r = subprocess.run([sys.executable, "-I", act.__file__, "--repetir", cru, "--salida", self.salida],
                           capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        with open(os.path.join(self.salida, "hoy.json"), encoding="utf-8") as fh:
            self.hoy = json.load(fh)
        with open(os.path.join(self.salida, "tg.json"), encoding="utf-8") as fh:
            self.tg_doc = json.load(fh)
        self.tg = self.tg_doc["tg"]
        self.por_m = {g["m"]: g for g in self.hoy["grupos"]}

    def tearDown(self):
        self.tmp.cleanup()

    def test_grupos_con_tg_temp_mejor_y_claves_de_la_pagina(self):
        self.assertEqual(set(self.por_m), {"pts", "pra", "fg3m"})
        self.contrato(self.hoy, tg=self.tg)

    def test_modo_completo_y_completo_en(self):
        self.assertEqual(self.hoy["modo"], "completo")
        self.assertEqual(self.hoy["completo_en"], self.hoy["generado_en"])

    def test_registro_de_la_ficha_rango_50(self):
        pts, pra = self.por_m["pts"], self.por_m["pra"]
        pts_tg, pra_tg = self.tg[act.clave_tg(pts)], self.tg[act.clave_tg(pra)]
        # 2 de la temporada pasada + 14 de esta; sin playoffs ni el partido de 0 minutos
        self.assertEqual(len(pts_tg), 16)
        self.assertEqual([r[7] for r in pts_tg], [0, 0] + [1] * 14)
        self.assertEqual(pts_tg[0], [21, 33, 1, 10, 0, "2026-03-01", "CCC", 0])
        # PRA sale de la misma ficha de puntos (sin consulta extra): pts + reb + ast
        self.assertEqual([r[0] for r in pra_tg], [21 + 5 + 6, 17 + 4 + 7] + [r[0] + 5 + 6 for r in pts_tg[2:]])
        self.assertEqual([r[1:] for r in pra_tg], [r[1:] for r in pts_tg])
        self.assertNotIn("htg", self.por_m["fg3m"])          # sin ficha: tasas desde el tablero, sin registro
        self.assertNotIn(act.clave_tg(self.por_m["fg3m"]), self.tg)
        self.assertEqual(self.por_m["fg3m"]["pasos"][0]["n"]["l20"], 20)

    def test_escalera_y_mejores(self):
        pts = self.por_m["pts"]
        self.assertEqual([s["L"] for s in pts["pasos"]], [17.5, 18.5, 20.5, 22.5])     # 15.5 paga < 1,30
        ps = [s["p"] for s in pts["pasos"]]
        self.assertEqual(ps, sorted(ps, reverse=True))
        self.assertLessEqual(max(ps), act.P_MAX)
        self.assertEqual(pts["mejor"]["rec"], pts["rec"])
        self.assertEqual(pts["mejor"]["segura"], 18.5)          # 0.14: la más segura entre las que pagan ≥ 1,40
        self.assertGreaterEqual(next(s for s in pts["pasos"] if s["L"] == 18.5)["cu"], act.CUOTA_PREF)
        self.assertEqual(pts["pasos"][0]["n"], {"l5": 5, "l10": 10, "l15": 15, "l20": 16, "t": 14, "u50": 16})

    def test_foto_del_historial(self):
        with open(os.path.join(self.salida, "historial", self.FECHA + ".json"), encoding="utf-8") as fh:
            foto = json.load(fh)
        self.assertEqual(len(foto["escalera"]), sum(len(g["pasos"]) for g in self.hoy["grupos"]))
        self.assertTrue(all(k in foto["escalera"][0] for k in ("pi", "pe", "pp", "p", "c", "cu")))
        self.assertEqual({x["m"] for x in foto["lineas"]}, {"pts", "pra", "fg3m"})


class CorridaLivianaSinRed(CrudoSintetico, unittest.TestCase):
    """--liviano: tablero y ESPN frescos, escaleras y registros de partidos de la base (hoy.json de una corrida completa).
    Todo sin red (--repetir) y con una espía que anota cada consulta: una corrida liviana no puede pedir ninguna «ficha»."""
    LIVIANO = "2026-12-03T00:05:00Z"          # 46 min después de la completa (sigue siendo el 2/12 en Nueva York)

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.tmp.name
        self.cru_completo = os.path.join(t, "crudo_completo")
        self.crudo(self.cru_completo, espn=self.espn())
        self.salida = os.path.join(t, "salida")                 # docs/data de la prueba: ahí vive el historial
        r = subprocess.run([sys.executable, "-I", act.__file__, "--repetir", self.cru_completo, "--salida", self.salida],
                           capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.ruta_base = os.path.join(self.salida, "hoy.json")
        self.ruta_foto = os.path.join(self.salida, "historial", self.FECHA + ".json")
        self.base = self.leer(self.ruta_base)
        self.base_tg = self.leer(os.path.join(self.salida, "tg.json"))     # la liviana lo reescribe en la misma carpeta
        self.bytes_tg_base = self.bytes(os.path.join(self.salida, "tg.json"))

    def tearDown(self):
        self.tmp.cleanup()

    def leer(self, ruta):
        with open(ruta, encoding="utf-8") as fh:
            return json.load(fh)

    def bytes(self, ruta):
        with open(ruta, "rb") as fh:
            return fh.read()

    def escribir_base(self, base, nombre="base.json", tg=True):
        """Escribe una base en la carpeta temporal. tg=True: su tg.json (el de la completa, con el completo_en de la base) va al lado;
        un dict lo reemplaza; False: no hay tg.json."""
        ruta = os.path.join(self.tmp.name, nombre)
        with open(ruta, "w", encoding="utf-8") as fh:
            fh.write(base if isinstance(base, str) else json.dumps(base))
        if tg is not False:
            doc = dict(self.base_tg)
            if tg is True and isinstance(base, dict) and (base.get("completo_en") or base.get("generado_en")):
                doc["completo_en"] = base.get("completo_en") or base.get("generado_en")
            with open(os.path.join(self.tmp.name, "tg.json"), "w", encoding="utf-8") as fh:
                json.dump(tg if isinstance(tg, dict) else doc, fh)
        return ruta

    def tablero_nuevo(self):
        """El mismo día, media hora después: otra cuota en la línea principal de puntos, un jugador en duda,
        un jugador nuevo (sin escalera en la base) y el partido ya empezado."""
        tab = self.tablero()
        tab["filas"][0]["casa"]["mas"] = 1.95
        tab["filas"][1]["estado"] = "Questionable"
        tab["filas"].append(self.fila("pts", 14.5, 1.85, 1.85, [15, 13, 16, 14, 12, 17, 15, 14, 13, 16], id_=8, nombre="Jugador Ocho"))
        tab["partidos"][0].update(estado=2, estado_texto="Q1 5:00")
        return tab

    def correr(self, cru, base, salida=None, liviano=True, generado_en=None):
        """Corre main() en el proceso con --repetir. Devuelve (hoy, URLs consultadas, stdout)."""
        visitadas, original = [], act.pedir

        def espia(url, *a, **k):
            visitadas.append(url)
            return original(url, *a, **k)

        salida = salida or os.path.join(self.tmp.name, "salida_" + str(len(os.listdir(self.tmp.name))))
        argv = ["actualizar.py", "--repetir", cru, "--salida", salida] + (["--liviano", "--base", base] if liviano else [])
        previo, out = dict(act.CRUDO), io.StringIO()
        try:
            act.pedir = espia
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()), mock.patch.object(sys, "argv", argv):
                act.main()
        finally:
            act.pedir = original
            act.CRUDO.clear(); act.CRUDO.update(previo)
        self.salida_ultima = salida
        return self.leer(os.path.join(salida, "hoy.json")), visitadas, out.getvalue()

    def crudo_liviano(self, nombre="crudo_liviano", **kw):
        cru = os.path.join(self.tmp.name, nombre)
        kw.setdefault("generado_en", self.LIVIANO)
        self.crudo(cru, ficha=False, **kw)
        return cru

    # ------------------------------------------------------------------ estado cruzado con ESPN
    def test_espn_baja_pisa_el_estado_y_la_fila_queda_roja(self):
        inj = {"timestamp": "2026-12-02T23:00:00Z", "injuries": [{"displayName": "A", "injuries": [
            {"status": "Out", "date": "2026-12-02T22:00Z", "athlete": {"displayName": "Jugador Siete", "team": {"abbreviation": "AAA"}}}]}]}
        cru = self.crudo_liviano("crudo_espn", tablero=self.tablero_nuevo(), espn=self.espn(), injuries=inj)
        hoy, urls, _ = self.correr(cru, self.ruta_base, salida=self.salida)
        self.assertIn(act.ESPN + "injuries", urls)
        self.assertTrue(hoy["grupos"])
        for g in hoy["grupos"]:
            if g["id"] == 7:
                self.assertEqual(g["est"], "Out", g["m"])
                self.assertEqual(g["est_f"], "ESPN")
                self.assertTrue(any("lesión: Out" in x for x in g["fl"]), g["fl"])
                self.assertEqual(g["pasos"][0]["c"], "rojo")
        self.assertEqual(hoy["lesiones_espn"], {"hora": "2026-12-02T23:00:00Z", "filas_cambiadas": sum(1 for g in hoy["grupos"] if g["id"] == 7)})

    def test_sin_cambio_de_espn_no_se_publica_est_f(self):
        cru = self.crudo_liviano("crudo_sin_espn", tablero=self.tablero_nuevo(), espn=self.espn())
        hoy, _, _ = self.correr(cru, self.ruta_base, salida=self.salida)
        self.assertTrue(all("est_f" not in g for g in hoy["grupos"]))
        self.assertEqual(hoy["lesiones_espn"]["filas_cambiadas"], 0)

    def test_si_espn_falla_se_sigue_con_ludoprops_y_se_avisa(self):
        cru = self.crudo_liviano("crudo_espn_caido", tablero=self.tablero_nuevo(), espn=self.espn(), injuries=False)
        hoy, _, _ = self.correr(cru, self.ruta_base, salida=self.salida)
        self.assertTrue(hoy["grupos"])
        self.assertTrue([a for a in hoy["avisos"] if "ESPN lesiones" in a], hoy["avisos"])
        self.assertEqual(hoy["lesiones_espn"], {"hora": None, "filas_cambiadas": 0})

    # ------------------------------------------------------------------ la corrida liviana
    def test_sin_ficha_con_datos_frescos_y_escaleras_de_la_base(self):
        foto_antes = self.bytes(self.ruta_foto)
        cru = self.crudo_liviano(tablero=self.tablero_nuevo(), espn=self.espn(spread=-6.5, lesion="Questionable"))
        hoy, urls, _ = self.correr(cru, self.ruta_base, salida=self.salida)
        # solo version, tablero, 4 scoreboards, 1 resumen y las lesiones de ESPN: 8 consultas y ninguna «ficha»
        self.assertEqual(len(urls), 8, urls)
        self.assertFalse([u for u in urls if "ficha" in u])
        self.assertFalse([a for a in hoy["avisos"] if "ficha" in a], hoy["avisos"])
        # modo y horas
        self.assertEqual(hoy["modo"], "liviano")
        self.assertEqual(hoy["generado_en"], self.LIVIANO)
        self.assertEqual(hoy["completo_en"], self.base["generado_en"])
        self.assertEqual(self.base["completo_en"], self.GENERADO)
        # datos frescos: estado y spread del partido, lesiones de ESPN, estado del jugador, cuota de la línea principal
        p = hoy["partidos"][0]
        self.assertEqual((p["estado"], p["estado_texto"], p["spread"], p["fav"]), (2, "Q1 5:00", 6.5, "AAA"))
        self.assertEqual(p["lesiones"]["AAA"][0]["estado"], "Questionable")
        self.assertEqual(self.base["partidos"][0]["lesiones"]["AAA"][0]["estado"], "Out")
        por = {(g["id"], g["m"]): g for g in hoy["grupos"]}
        base = {(g["id"], g["m"]): g for g in self.base["grupos"]}
        self.assertEqual(por[(7, "pra")]["est"], "Questionable")
        self.assertEqual(next(s for s in por[(7, "pra")]["pasos"] if s["L"] == 32.5)["c"], "rojo")
        # escalera y registro de la base intactos, salvo la cuota de la línea principal (la de hoy gana)
        pts, pts0 = por[(7, "pts")], base[(7, "pts")]
        tg_hoy = self.leer(os.path.join(self.salida_ultima, "tg.json"))
        self.assertEqual([s["L"] for s in pts["pasos"]], [17.5, 18.5, 20.5, 22.5])
        self.assertEqual({s["L"]: s["cu"] for s in pts["pasos"]}, {17.5: 1.35, 18.5: 1.45, 20.5: 1.95, 22.5: 2.5})
        self.assertTrue(pts["htg"] and pts0["htg"])
        self.assertEqual(tg_hoy["tg"][act.clave_tg(pts)], self.base_tg["tg"][act.clave_tg(pts0)])
        self.assertEqual(tg_hoy["tg"][act.clave_tg(por[(7, "pra")])], self.base_tg["tg"][act.clave_tg(base[(7, "pra")])])   # los combos también
        self.assertEqual(tg_hoy["tg"], self.base_tg["tg"])
        self.assertEqual((tg_hoy["fecha"], tg_hoy["completo_en"]), (self.base_tg["fecha"], self.base_tg["completo_en"]))
        # jugador nuevo: solo su línea principal, sin registro
        nuevo = por[(8, "pts")]
        self.assertEqual([s["L"] for s in nuevo["pasos"]], [14.5])
        self.assertNotIn("htg", nuevo)
        self.assertNotIn(act.clave_tg(nuevo), tg_hoy["tg"])
        self.contrato(hoy, sin_tg={8}, tg=tg_hoy["tg"])
        # tg.json va con los mismos bytes que el de la completa (el navegador conserva su copia) y hoy.json y version.json lo describen
        self.assertEqual(self.bytes(os.path.join(self.salida_ultima, "tg.json")), self.bytes_tg_base)
        ver = self.leer(os.path.join(self.salida_ultima, "version.json"))
        self.assertEqual(hoy["tg_hash"], ver["tg_hash"])
        self.assertEqual(ver["tg_hash"], hashlib.sha256(self.bytes_tg_base).hexdigest()[:16])
        self.assertEqual(ver["tg_bytes"], len(self.bytes_tg_base))
        # el historial no se toca
        self.assertEqual(self.bytes(self.ruta_foto), foto_antes)

    def test_sin_cambios_el_resultado_es_el_de_la_corrida_completa(self):
        """Con el tablero y ESPN iguales, los grupos de una liviana salen idénticos a los de la completa: la escalera
        reconstruida desde `pasos` entra a construir_grupo igual que la que baja la ficha."""
        cru = self.crudo_liviano(espn=self.espn())
        hoy, _, _ = self.correr(cru, self.ruta_base)
        self.assertEqual(hoy["grupos"], self.base["grupos"])
        self.assertEqual(hoy["partidos"], self.base["partidos"])
        self.assertEqual(hoy["modo"], "liviano")

    def test_no_escribe_historial(self):
        cru = self.crudo_liviano(espn=self.espn())
        hoy, _, _ = self.correr(cru, self.ruta_base)       # carpeta de salida nueva
        self.assertEqual(sorted(os.listdir(self.salida_ultima)), ["hoy.json", "tg.json", "version.json"])

    def test_base_sin_campos_nuevos_cuenta_su_generado_en_como_completa(self):
        base = {k: v for k, v in self.base.items() if k not in ("modo", "completo_en")}
        hoy, _, _ = self.correr(self.crudo_liviano(espn=self.espn()), self.escribir_base(base))
        self.assertEqual((hoy["modo"], hoy["completo_en"]), ("liviano", self.GENERADO))

    def test_liviana_sobre_liviana_conserva_la_hora_de_la_completa(self):
        hoy1, _, _ = self.correr(self.crudo_liviano(espn=self.espn()), self.ruta_base)
        otra = self.escribir_base(hoy1, "liviana1.json")
        cru = self.crudo_liviano("crudo_liviano_2", espn=self.espn(), generado_en="2026-12-03T00:35:00Z")
        hoy2, urls, _ = self.correr(cru, otra)
        self.assertEqual((hoy2["modo"], hoy2["completo_en"], hoy2["generado_en"]), ("liviano", self.GENERADO, "2026-12-03T00:35:00Z"))
        self.assertEqual(hoy2["grupos"], self.base["grupos"])
        self.assertFalse([u for u in urls if "ficha" in u])

    # ------------------------------------------------------------------ si la base no sirve: corrida completa
    def verificar_completa(self, base, motivo, **kw):
        """Corre --liviano con una base inservible: hace la corrida completa (con ficha), lo dice en avisos y en
        stdout, y escribe el historial."""
        cru = os.path.join(self.tmp.name, "crudo_respaldo")
        self.crudo(cru, espn=self.espn(), generado_en=kw.pop("generado_en", self.LIVIANO))
        hoy, urls, out = self.correr(cru, base, **kw)
        self.assertTrue([u for u in urls if "ficha" in u], "tenía que pedir la ficha")
        self.assertEqual(hoy["modo"], "completo")
        self.assertEqual(hoy["completo_en"], hoy["generado_en"])
        aviso = [a for a in hoy["avisos"] if "liviana" in a]
        self.assertEqual(len(aviso), 1, hoy["avisos"])
        self.assertIn(motivo, aviso[0])
        self.assertIn("corrida completa", out)
        self.assertTrue(os.path.exists(os.path.join(self.salida_ultima, "historial", self.FECHA + ".json")))
        self.assertEqual(hoy["grupos"], self.base["grupos"])      # y el resultado es el de una completa
        self.contrato(hoy)
        return hoy

    def test_base_que_no_existe(self):
        self.verificar_completa(os.path.join(self.tmp.name, "no_existe.json"), "no se pudo leer")

    def test_base_malformada(self):
        self.verificar_completa(self.escribir_base("{esto no es json"), "no se pudo leer")
        self.verificar_completa(self.escribir_base({"fecha": self.FECHA}), "formato inválido")
        self.verificar_completa(self.escribir_base([1, 2, 3]), "formato inválido")

    def test_base_de_otra_fecha(self):
        base = dict(self.base, fecha="2026-12-01")
        self.verificar_completa(self.escribir_base(base), "es del 2026-12-01, no del " + self.FECHA)

    def test_base_vieja(self):
        # la edad que cuenta es la de la última corrida COMPLETA (completo_en = 2/12 23:18), no la de generado_en
        # la liviana corre 6 h 42 min después de la completa
        self.verificar_completa(self.ruta_base, "más de 6 h", generado_en="2026-12-03T06:00:00Z")
        # 5 h 42 min sí sirve
        hoy, urls, _ = self.correr(self.crudo_liviano(espn=self.espn(), generado_en="2026-12-03T05:00:00Z"), self.ruta_base)
        self.assertEqual(hoy["modo"], "liviano")

    def test_la_edad_de_la_base_se_mide_por_completo_en_y_no_por_generado_en(self):
        """Una base «fresca» (generado_en de hace 30 min, de una liviana) cuyas escaleras vienen de una completa de hace 7 h
        no sirve: sin este límite las escaleras podrían envejecer indefinidamente mientras las livianas las renuevan."""
        base = dict(self.base, modo="liviano", completo_en="2026-12-02T23:18:45Z", generado_en="2026-12-03T05:50:00Z")
        ruta = self.escribir_base(base, "liviana_sobre_vieja.json")
        self.verificar_completa(ruta, "la última corrida completa fue a las 2026-12-02T23:18:45Z", generado_en="2026-12-03T06:20:00Z")
        # con una completa de hace 5 h sí sirve, aunque generado_en sea de hace 10 min
        base2 = dict(base, completo_en="2026-12-03T01:20:00Z", generado_en="2026-12-03T06:10:00Z")
        hoy, _, _ = self.correr(self.crudo_liviano("crudo_l2", espn=self.espn(), generado_en="2026-12-03T06:20:00Z"),
                                self.escribir_base(base2, "liviana_sobre_reciente.json"))
        self.assertEqual((hoy["modo"], hoy["completo_en"]), ("liviano", "2026-12-03T01:20:00Z"))

    def test_motivo_base_inservible_unitario(self):
        ahora = act._a_utc("2026-12-03T06:00:00Z")
        base = {"fecha": "2026-12-03", "grupos": [], "partidos": [], "generado_en": "2026-12-03T05:50:00Z",
                "completo_en": "2026-12-02T23:50:00Z"}
        self.assertIn("6.2 h", act.motivo_base_inservible(base, "2026-12-03", ahora))
        self.assertIsNone(act.motivo_base_inservible(dict(base, completo_en="2026-12-03T00:10:00Z"), "2026-12-03", ahora))
        # sin completo_en (hoy.json anterior a las dos velocidades) se usa generado_en
        sin = {k: v for k, v in base.items() if k != "completo_en"}
        self.assertIsNone(act.motivo_base_inservible(sin, "2026-12-03", ahora))

    def test_base_sin_generado_en(self):
        base = {k: v for k, v in self.base.items() if k != "generado_en"}
        self.verificar_completa(self.escribir_base(base), "generado_en")

    # ------------------------------------------------------------------ tg.json de la base
    def test_base_sin_tg_json_hace_corrida_completa(self):
        self.verificar_completa(self.escribir_base(self.base, tg=False), "no se pudo leer tg.json")

    def test_tg_json_de_otra_corrida_hace_corrida_completa(self):
        viejo = dict(self.base_tg, completo_en="2026-12-02T20:15:00Z")
        self.verificar_completa(self.escribir_base(self.base, tg=viejo), "tg.json es de otra corrida completa")

    def test_tg_json_malformado_hace_corrida_completa(self):
        self.verificar_completa(self.escribir_base(self.base, tg={"fecha": self.FECHA}), "tg.json no tiene el formato esperado")
        ruta = self.escribir_base(self.base, "base_tg_roto.json", tg=False)
        with open(os.path.join(self.tmp.name, "tg.json"), "w", encoding="utf-8") as fh:
            fh.write("{no es json")
        self.verificar_completa(ruta, "no se pudo leer tg.json")

    def test_base_anterior_a_tg_json_usa_el_registro_embebido(self):
        """El primer hoy.json publicado antes de tg.json trae «tg» (y «temp») adentro de cada grupo: la liviana lo reutiliza igual."""
        vieja = copy.deepcopy(self.base)
        vieja.pop("tg_hash", None)
        for g in vieja["grupos"]:
            if g.pop("htg", None):
                tg = self.base_tg["tg"][act.clave_tg(g)]
                g["tg"], g["temp"] = tg, [r[0] for r in tg if r[7] == 1]
        ruta = self.escribir_base(vieja, "base_vieja.json", tg=False)
        hoy, urls, _ = self.correr(self.crudo_liviano(espn=self.espn()), ruta)
        self.assertEqual(hoy["modo"], "liviano")
        self.assertFalse([u for u in urls if "ficha" in u])
        self.assertEqual(hoy["grupos"], self.base["grupos"])
        self.assertEqual(self.leer(os.path.join(self.salida_ultima, "tg.json"))["tg"], self.base_tg["tg"])

    def test_registro_que_falta_en_tg_json_sale_con_historial_corto_y_avisa(self):
        incompleto = dict(self.base_tg, tg={k: v for k, v in self.base_tg["tg"].items() if not k.startswith("7|pra")})
        hoy, _, _ = self.correr(self.crudo_liviano(espn=self.espn()), self.escribir_base(self.base, tg=incompleto))
        por = {(g["id"], g["m"]): g for g in hoy["grupos"]}
        self.assertTrue(por[(7, "pts")]["htg"])
        self.assertNotIn("htg", por[(7, "pra")])
        self.assertTrue([a for a in hoy["avisos"] if "registro de partidos" in a], hoy["avisos"])
        self.assertNotIn("7|pra|", self.leer(os.path.join(self.salida_ultima, "tg.json"))["tg"])

    def test_base_sin_jugadores_con_lineas_hoy(self):
        base = dict(self.base, grupos=[])
        self.verificar_completa(self.escribir_base(base), "no tiene jugadores")

    def test_sin_el_flag_liviano_la_base_se_ignora(self):
        cru = os.path.join(self.tmp.name, "crudo_normal")
        self.crudo(cru, espn=self.espn(), generado_en=self.LIVIANO)
        hoy, urls, _ = self.correr(cru, None, liviano=False)
        self.assertEqual(hoy["modo"], "completo")
        self.assertEqual([a for a in hoy["avisos"] if "liviana" in a], [])


class RegistroAparte(unittest.TestCase):
    """separar_tg, origen_hermano y el chequeo de sanidad del registro (sin red)."""

    FILA = [20, 30, 1, 5, 0, "2026-11-20", "AAA", 1]

    def test_separar_tg_saca_tg_y_temp_y_marca_htg(self):
        pub = [{"id": 1, "m": "pts", "per": None, "tg": [self.FILA], "temp": [20], "pasos": []},
               {"id": 1, "m": "fg3m", "per": None, "pasos": []},
               {"id": 2, "m": "pts", "tg": [], "temp": [], "pasos": []},
               {"id": 3, "m": "reb", "tg": [[None, 30, 1, 5, 0, "2026-11-20", "AAA", 1]], "pasos": []}]
        grupos, reg = act.separar_tg(pub)
        self.assertEqual(reg, {"1|pts|": [self.FILA]})
        self.assertEqual([("tg" in g, "temp" in g, g.get("htg")) for g in grupos], [(False, False, True), (False, False, None),
                                                                                    (False, False, None), (False, False, None)])
        self.assertIn("tg", pub[0])                         # los originales no se tocan
        self.assertEqual(act.clave_tg({"id": 5, "m": "pts", "per": "1H"}), "5|pts|1H")

    def test_documento_sin_generado_en_para_que_los_bytes_no_cambien_entre_livianas(self):
        doc = act.tg_a_documento({"1|pts|": [self.FILA]}, "2026-12-02", "2026-12-02T23:18:45Z")
        self.assertEqual(set(doc), {"fecha", "completo_en", "n", "tg"})
        self.assertEqual(doc["n"], 1)

    def test_origen_hermano(self):
        self.assertEqual(act.origen_hermano("https://x.github.io/Nba/data/hoy.json", "tg.json"), "https://x.github.io/Nba/data/tg.json")
        self.assertEqual(act.origen_hermano("https://x.github.io/Nba/data/hoy.json?a=1", "tg.json"), "https://x.github.io/Nba/data/tg.json")
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(act.origen_hermano(d, "tg.json"), os.path.join(d, "tg.json"))
            self.assertEqual(act.origen_hermano(os.path.join(d, "base.json"), "tg.json"), os.path.join(d, "tg.json"))

    def test_sanidad_exige_registro_en_la_mayoria_de_los_principales(self):
        grupos = [{"gid": "g", "id": i, "m": "pts"} for i in range(30)] + [{"gid": "g", "id": 99, "m": "fg3m"}]
        self.assertEqual(act.verificar_sanidad("2026-12-02", grupos, [], None, 0, 0, True, n_tg=30), [])
        self.assertEqual(act.verificar_sanidad("2026-12-02", grupos, [], None, 0, 0, True), [])        # sin n_tg no se mira
        p = act.verificar_sanidad("2026-12-02", grupos, [], None, 0, 0, True, n_tg=14)
        self.assertEqual(len(p), 1)
        self.assertIn("registro de partidos", p[0])
        self.assertEqual(act.verificar_sanidad("2026-12-02", grupos[:10], [], None, 0, 0, True, n_tg=0), [])   # pocos grupos: ruido

    def test_script_separar_tg_parte_un_hoy_json_anterior(self):
        """scripts/separar_tg.py: hoy.json con «tg» y «temp» adentro → hoy.json + tg.json + version.json, que valida el chequeo del workflow."""
        spec_s = importlib.util.spec_from_file_location("separar_tg", os.path.join(os.path.dirname(RUTA), "separar_tg.py"))
        sep = importlib.util.module_from_spec(spec_s)
        spec_s.loader.exec_module(sep)
        viejo = {"fecha": "2026-12-02", "generado_en": "2026-12-02T23:18:45Z", "modo": "completo", "partidos": [{"gid": "g"}],
                 "grupos": [{"id": 1, "m": "pts", "per": None, "tg": [self.FILA], "temp": [20], "pasos": [{"L": 9.5, "cu": 1.5, "p": 0.6}]},
                            {"id": 1, "m": "fg3m", "per": None, "pasos": [{"L": 1.5, "cu": 1.5, "p": 0.6}]}]}
        with tempfile.TemporaryDirectory() as d:
            ruta = os.path.join(d, "viejo.json")
            with open(ruta, "w", encoding="utf-8") as fh:
                json.dump(viejo, fh)
            salida = os.path.join(d, "datos")
            sep.separar(ruta, salida)
            with open(os.path.join(salida, "hoy.json"), encoding="utf-8") as fh:
                hoy = json.load(fh)
            with open(os.path.join(salida, "tg.json"), encoding="utf-8") as fh:
                tg = json.load(fh)
            self.assertEqual(tg["tg"], {"1|pts|": [self.FILA]})
            self.assertEqual([("tg" in g, "temp" in g, g.get("htg")) for g in hoy["grupos"]], [(False, False, True), (False, False, None)])
            self.assertEqual((hoy["completo_en"], hoy["modo"]), (tg["completo_en"], "completo"))
            sep.separar(ruta, d, ejemplo=True)
            self.assertTrue(os.path.exists(os.path.join(d, "hoy.ejemplo.json")) and os.path.exists(os.path.join(d, "tg.ejemplo.json")))
            if shutil.which("node"):
                r = subprocess.run(["node", os.path.join(os.path.dirname(RUTA), "validar_datos.js"), salida], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stderr)

    def test_version_describe_tg_json(self):
        v = act.version_de({"fecha": "f", "generado_en": "g", "completo_en": "c", "modo": "completo"}, "{}", "{\"tg\":{}}")
        self.assertEqual((v["tg_bytes"], v["tg_hash"]), (9, act.hash_de("{\"tg\":{}}")))
        self.assertNotIn("tg_hash", act.version_de({"fecha": "f", "generado_en": "g", "completo_en": "c", "modo": "completo"}, "{}"))


class BaseRemota(unittest.TestCase):
    """leer_base con una URL (servidor local): JSON plano, gzip, 404 y la marca contra la caché del CDN."""

    @classmethod
    def setUpClass(cls):
        cls.pedidos = []
        cls.cuerpo = json.dumps({"fecha": "2026-12-02", "grupos": [], "partidos": []}).encode("utf-8")
        outer = cls

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                outer.pedidos.append((self.path, dict(self.headers)))
                if self.path.startswith("/falta"):
                    self.send_response(404); self.end_headers(); return
                cuerpo, enc = outer.cuerpo, None
                if self.path.startswith("/gzip") and "gzip" in (self.headers.get("Accept-Encoding") or ""):
                    cuerpo, enc = gzip.compress(cuerpo), "gzip"
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                if enc:
                    self.send_header("Content-Encoding", enc)
                self.send_header("Content-Length", str(len(cuerpo)))
                self.end_headers()
                self.wfile.write(cuerpo)

            def log_message(self, *a):
                pass

        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        cls.url = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown(); cls.srv.server_close()

    def test_plano_y_gzip(self):
        for ruta in ("/hoy.json", "/gzip/hoy.json"):
            self.assertEqual(act.leer_base(self.url + ruta)["fecha"], "2026-12-02")
        path, cab = self.pedidos[-1]
        self.assertRegex(path, r"^/gzip/hoy\.json\?_=\d+$")                 # marca contra la caché del CDN
        self.assertIn("NbaSemaforo", cab["User-Agent"])

    def test_404_lanza(self):
        with mock.patch.object(act.time, "sleep"):
            with self.assertRaises(RuntimeError):
                act.leer_base(self.url + "/falta.json")

    def test_carpeta_con_hoy_json(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "hoy.json"), "w", encoding="utf-8") as fh:
                fh.write("{\"fecha\": \"x\"}")
            self.assertEqual(act.leer_base(d), {"fecha": "x"})


class CopiaLocal(unittest.TestCase):
    """--cache DIR: la primera vez consulta y guarda; después lee de la copia sin consultar."""

    def test_lee_de_la_copia_y_cuenta_consultas(self):
        llamadas = []

        class Resp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def falso_urlopen(req, timeout=None):
            llamadas.append(req.full_url)
            return Resp(json.dumps({"ok": len(llamadas)}).encode("utf-8"))

        viejo, previo = act.urllib.request.urlopen, dict(act.CRUDO)
        with tempfile.TemporaryDirectory() as d:
            try:
                act.urllib.request.urlopen = falso_urlopen
                act.CRUDO.update(modo="cache", dir=d)
                red0 = act.CONSULTAS["red"]
                self.assertEqual(act.pedir("https://ejemplo.invalid/a"), {"ok": 1})
                self.assertTrue(act.en_copia("https://ejemplo.invalid/a"))
                self.assertEqual(act.pedir("https://ejemplo.invalid/a"), {"ok": 1})      # de la copia
                self.assertEqual(act.pedir("https://ejemplo.invalid/b"), {"ok": 2})
                self.assertEqual(len(llamadas), 2)
                self.assertEqual(act.CONSULTAS["red"] - red0, 2)
                self.assertFalse([x for x in os.listdir(d) if x.endswith(".tmp")])
            finally:
                act.urllib.request.urlopen = viejo
                act.CRUDO.clear(); act.CRUDO.update(previo)

    def test_apagada_por_defecto(self):
        self.assertIsNone(act.CRUDO["modo"])


if __name__ == "__main__":
    unittest.main()
