"""Pruebas de los datos nuevos de actualizar.py: partidos de la temporada (tg) y foto del historial (sin red)."""
import hashlib, importlib.util, io, json, os, subprocess, sys, tempfile, unittest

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


class CorridaCompletaSinRed(unittest.TestCase):
    """Regresión de la corrida del 2/12/2026 (23:18Z): hoy.json salió sin «tg» ni «temp» en los grupos porque la
    publicación los sacaba (iban a un «logs» por jugador que la página no lee), y el panel «Contexto» y la lista de
    la temporada desaparecieron. Esta prueba corre scripts/actualizar.py completo contra una copia local mínima
    (--repetir, sin red) con una ficha rango=50 y verifica el contrato de hoy.json que lee la página."""
    FECHA = "2026-12-02"

    def guardar(self, d, url, datos):
        with open(os.path.join(d, hashlib.sha1(url.encode("utf-8")).hexdigest() + ".json"), "w", encoding="utf-8") as fh:
            json.dump(datos, fh)

    def fila(self, mercado, linea, mas, menos, ult):
        return {"id": 7, "nombre": "Jugador Siete", "equipo": "AAA", "posicion": "G", "rival": "BBB", "local": True,
                "game_id": "0022600999", "mercado": mercado, "prop": mercado, "periodo": None, "linea": linea,
                "prom": sum(ult) / len(ult), "prom_temp": sum(ult) / len(ult), "ult": ult, "ult20": ult * 2,
                "pct_ult": 0.7, "pct_temp": 0.7, "pct_h2h": None, "n_h2h": 0, "n_temp": 14, "cruce": "C", "dvp": 15,
                "min_prom": 34.0, "min_ult": [34.0] * 10, "min_proy": 34.0, "rol": "titular probable", "estado": None,
                "no_sugerir": False, "media": sum(ult) / len(ult) + 0.5, "prob": 0.6,
                "casa": {"nombre": "Betano", "mas": mas, "menos": menos, "prob": 0.5}}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        cru, self.salida = os.path.join(self.tmp.name, "crudo"), os.path.join(self.tmp.name, "salida")
        os.makedirs(cru)
        with open(os.path.join(cru, "_meta.json"), "w", encoding="utf-8") as fh:
            json.dump({"fecha": self.FECHA, "generado_en": "2026-12-02T23:18:45Z"}, fh)
        eq = lambda t, i: {"nombre": t, "id": i}
        tablero = {
            "temporada_defensa": ["2026-27"],
            "partidos": [{"game_id": "0022600999", "local": "AAA", "visita": "BBB", "local_eq": eq("A", 1), "visita_eq": eq("B", 2),
                          "fecha_utc": "2026-12-03T00:30:00Z", "estado": 1, "estado_texto": "7:30 pm ET"}],
            "filas": [self.fila("pts", 20.5, 1.85, 1.85, [24, 18, 22, 25, 21, 19, 26, 23, 20, 24]),
                      self.fila("pra", 32.5, 1.85, 1.85, [36, 30, 33, 37, 31, 29, 38, 35, 31, 36]),
                      self.fila("fg3m", 2.5, 1.9, 1.8, [3, 2, 4, 3, 1, 3, 2, 4, 3, 3])],
        }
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
        ficha = {"betano_esc": [{"linea": 17.5, "cuota": 1.35}, {"linea": 18.5, "cuota": 1.45}, {"linea": 20.5, "cuota": 1.85},
                                {"linea": 22.5, "cuota": 2.5}, {"linea": 15.5, "cuota": 1.15}], "grafico": graf}
        ludo, espn = act.LUDO, act.ESPN
        self.guardar(cru, ludo + "version", {"v": "x", "reporte": None})
        self.guardar(cru, ludo + "tablero?fecha=" + self.FECHA, tablero)
        self.guardar(cru, f"{ludo}ficha?id=7&prop=pts&rango=50", ficha)
        for d in ("20261202", "20261201", "20261130", "20261129"):
            self.guardar(cru, espn + "scoreboard?dates=" + d, {"events": []})
        r = subprocess.run([sys.executable, "-I", act.__file__, "--repetir", cru, "--salida", self.salida],
                           capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        with open(os.path.join(self.salida, "hoy.json"), encoding="utf-8") as fh:
            self.hoy = json.load(fh)
        self.por_m = {g["m"]: g for g in self.hoy["grupos"]}

    def tearDown(self):
        self.tmp.cleanup()

    def test_grupos_con_tg_temp_mejor_y_claves_de_la_pagina(self):
        self.assertEqual(set(self.por_m), {"pts", "pra", "fg3m"})
        for g in self.hoy["grupos"]:
            for k in act.CLAVES_UI_GRUPO + ("mejor",):
                self.assertIn(k, g, (g["m"], k))
            for s in g["pasos"]:
                for k in act.CLAVES_UI_PASO + ("pi", "pe", "pp", "edge", "ev", "h", "n"):
                    self.assertIn(k, s, (g["m"], k))
                self.assertGreaterEqual(s["cu"], act.CUOTA_MIN)
            for k in act.SIN_PUBLICAR + ("logs", "hn"):
                self.assertNotIn(k, g)
            if g["m"] in act.COMBOS:                          # la página lee g.tg (Contexto) y g.temp
                self.assertTrue(g.get("tg") and g.get("temp"), g["m"])
        self.assertNotIn("logs", self.hoy)

    def test_registro_de_la_ficha_rango_50(self):
        pts, pra = self.por_m["pts"], self.por_m["pra"]
        # 2 de la temporada pasada + 14 de esta; sin playoffs ni el partido de 0 minutos
        self.assertEqual(len(pts["tg"]), 16)
        self.assertEqual([r[7] for r in pts["tg"]], [0, 0] + [1] * 14)
        self.assertEqual(pts["tg"][0], [21, 33, 1, 10, 0, "2026-03-01", "CCC", 0])
        self.assertEqual(pts["temp"], [r[0] for r in pts["tg"] if r[7] == 1])
        # PRA sale de la misma ficha de puntos (sin consulta extra): pts + reb + ast
        self.assertEqual([r[0] for r in pra["tg"]], [21 + 5 + 6, 17 + 4 + 7] + [r[0] + 5 + 6 for r in pts["tg"][2:]])
        self.assertEqual([r[1:] for r in pra["tg"]], [r[1:] for r in pts["tg"]])
        self.assertNotIn("tg", self.por_m["fg3m"])          # sin ficha: tasas desde el tablero, sin registro
        self.assertEqual(self.por_m["fg3m"]["pasos"][0]["n"]["l20"], 20)

    def test_escalera_y_mejores(self):
        pts = self.por_m["pts"]
        self.assertEqual([s["L"] for s in pts["pasos"]], [17.5, 18.5, 20.5, 22.5])     # 15.5 paga < 1,30
        ps = [s["p"] for s in pts["pasos"]]
        self.assertEqual(ps, sorted(ps, reverse=True))
        self.assertLessEqual(max(ps), act.P_MAX)
        self.assertEqual(pts["mejor"]["rec"], pts["rec"])
        self.assertEqual(pts["mejor"]["segura"], 17.5)
        self.assertEqual(pts["pasos"][0]["n"], {"l5": 5, "l10": 10, "l20": 16, "t": 14, "u50": 16})

    def test_foto_del_historial(self):
        with open(os.path.join(self.salida, "historial", self.FECHA + ".json"), encoding="utf-8") as fh:
            foto = json.load(fh)
        self.assertEqual(len(foto["escalera"]), sum(len(g["pasos"]) for g in self.hoy["grupos"]))
        self.assertTrue(all(k in foto["escalera"][0] for k in ("pi", "pe", "pp", "p", "c", "cu")))
        self.assertEqual({x["m"] for x in foto["lineas"]}, {"pts", "pra", "fg3m"})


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
