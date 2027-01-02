"""Pruebas del modelo de tasas de acierto (tipo props.cash) y del registro de partidos (sin red).
Ejecutar: python3 -m unittest discover -s tests -v"""
import importlib.util, os, unittest

RUTA = os.path.join(os.path.dirname(__file__), "..", "scripts", "actualizar.py")
spec = importlib.util.spec_from_file_location("actualizar_acierto", RUTA)
act = importlib.util.module_from_spec(spec)
spec.loader.exec_module(act)

CTX = {"g1": {"p_blowout": 0.25, "spread": 3.0, "descanso": {"AAA": {"b2b": False, "tres_en_cuatro": False}}}}


def fila(**kw):
    base = {
        "id": 1, "nombre": "Jugador Uno", "equipo": "AAA", "posicion": "G", "rival": "BBB", "local": True,
        "game_id": "g1", "mercado": "pts", "prop": "pts", "periodo": None, "linea": 20.5,
        "prom": 25.0, "prom_temp": 25.0, "ult": [24, 26, 25, 27, 23, 25, 26, 24, 28, 22],
        "pct_ult": 0.9, "pct_temp": 0.85, "pct_h2h": 0.8, "n_h2h": 6, "n_temp": 12, "cruce": "C", "dvp": 15,
        "min_prom": 34.0, "min_ult": [34, 35, 33, 34, 36, 33, 34, 35, 34, 33], "min_proy": 34.0, "rol": "titular probable",
        "estado": None, "no_sugerir": False, "media": 25.5, "prob": 0.80,
        "casa": {"nombre": "Betano", "mas": 1.5, "menos": 2.6, "prob": 0.62},
    }
    base.update(kw)
    return base


def tg_de_valores(valores, temporada=1, minutos=34):
    """Registro sintético: [valor, min, local, margen, b2b, fecha, rival, temporada] del más viejo al más nuevo."""
    return [[v, minutos, i % 2, 5, 0, f"2026-11-{i + 1:02d}", "BBB", temporada] for i, v in enumerate(valores)]


class Pesos(unittest.TestCase):
    def test_recencia_vida_media_15(self):
        filas = [(10, 30, 1)] * 16
        w = act.pesos(filas)
        self.assertAlmostEqual(w[-1], 1.0)            # el más reciente pesa 1
        self.assertAlmostEqual(w[0], 0.5)             # 15 partidos atrás pesa la mitad
        self.assertEqual(w, sorted(w))                # más viejo, menos peso

    def test_temporada_pasada_pesa_0_6(self):
        w = act.pesos([(10, 30, 0), (10, 30, 1)])
        self.assertAlmostEqual(w[0], 0.6 * 0.5 ** (1 / 15))
        self.assertAlmostEqual(w[1], 1.0)

    def test_acierto_ponderado(self):
        filas = [(5, 30, 1), (15, 30, 1)]             # el viejo no supera 10.5, el nuevo sí
        sh, sw = act.acierto_ponderado(filas, 10.5)
        self.assertAlmostEqual(sh, 1.0)
        self.assertAlmostEqual(sw, 1.0 + 0.5 ** (1 / 15))


class Posterior(unittest.TestCase):
    def test_sin_partidos_es_la_cuota(self):
        self.assertAlmostEqual(act.posterior(0, 0, 0.55), 0.55)

    def test_k6_tira_hacia_la_cuota(self):
        # 6 partidos (peso 1 c/u) todos por encima: (6 + 6·0,5) / 12 = 0,75
        self.assertAlmostEqual(act.posterior(6, 6, 0.5), 0.75)
        self.assertEqual(act.K_PRIOR, 6)

    def test_mas_partidos_se_acerca_a_la_tasa_empirica(self):
        tasa, pi = 0.9, 0.5
        dist = [abs(act.posterior(tasa * n, n, pi) - tasa) for n in (2, 6, 20, 100)]
        self.assertEqual(dist, sorted(dist, reverse=True))
        self.assertLess(dist[-1], 0.03)


class Tasas(unittest.TestCase):
    def test_ventanas_y_cantidades(self):
        filas = [(v, 30, 0) for v in (1, 1, 1, 1, 1)] + [(v, 30, 1) for v in (20, 20, 1, 20, 20, 1, 20, 20)]
        h, n = act.tasas(filas, 10.5)
        self.assertEqual(n, {"l5": 5, "l10": 10, "l15": 13, "l20": 13, "t": 8, "u50": 13})
        self.assertEqual(h["l5"], 0.8)
        self.assertEqual(h["l10"], 0.6)
        self.assertEqual(h["t"], 0.75)
        self.assertEqual(h["u50"], round(6 / 13, 3))

    def test_sin_partidos_es_null(self):
        h, n = act.tasas([], 10.5)
        self.assertTrue(all(v is None for v in h.values()))
        self.assertTrue(all(v == 0 for v in n.values()))


class Registro(unittest.TestCase):
    GRAF = [
        {"fecha": "2025-03-01", "rival": "AAA", "local": 1, "tipo": "Regular Season", "marcador": [100, 90], "min": 30, "valor": 50, "pts": 50, "reb": 1, "ast": 1},
        {"fecha": "2025-10-25", "rival": "BBB", "local": 1, "tipo": "Regular Season", "marcador": [100, 90], "min": 30, "valor": 10, "pts": 10, "reb": 5, "ast": 2},
        {"fecha": "2026-04-20", "rival": "CCC", "local": 0, "tipo": "Playoffs", "marcador": [90, 100], "min": 35, "valor": 40, "pts": 40, "reb": 9, "ast": 9},
        {"fecha": "2026-10-05", "rival": "DDD", "local": 1, "tipo": "Preseason", "marcador": [90, 100], "min": 15, "valor": 3, "pts": 3, "reb": 1, "ast": 0},
        {"fecha": "2026-10-22", "rival": "EEE", "local": 0, "tipo": "Regular Season", "marcador": [111, 100], "min": 33.5, "valor": 20, "pts": 20, "reb": 8, "ast": 4},
        {"fecha": "2026-10-23", "rival": "FFF", "local": 1, "tipo": "Regular Season", "marcador": [95, 99], "min": 0, "valor": 0, "pts": 0, "reb": 0, "ast": 0},
        {"fecha": "2026-10-24", "rival": "GGG", "local": 1, "tipo": "Regular Season", "marcador": [95, 99], "min": None, "valor": 0, "pts": 0, "reb": 0, "ast": 0},
        {"fecha": "2026-10-26", "rival": "HHH", "local": 1, "tipo": "Regular Season", "marcador": [120, 99], "min": 36, "valor": 25, "pts": 25, "reb": 10, "ast": 6},
    ]

    def test_division_por_temporada_y_exclusiones(self):
        log = act.log_jugador(self.GRAF, 2026)
        # fuera: 2024-25 (dos temporadas atrás), playoffs, pretemporada y los partidos de 0 o sin minutos
        self.assertEqual([r["fecha"] for r in log], ["2025-10-25", "2026-10-22", "2026-10-26"])
        self.assertEqual([r["temporada"] for r in log], [0, 1, 1])
        self.assertEqual([r["margen"] for r in log], [10, 11, 21])

    def test_combos_suman_los_campos(self):
        log = act.log_jugador(self.GRAF, 2026)
        pts, reb, ast = (act.tg_de(log, m) for m in ("pts", "reb", "ast"))
        for combo, partes in (("pra", (pts, reb, ast)), ("pr", (pts, reb)), ("pa", (pts, ast)), ("ra", (reb, ast))):
            tg = act.tg_de(log, combo)
            self.assertEqual([r[0] for r in tg], [sum(p[i][0] for p in partes) for i in range(len(tg))], combo)
            self.assertEqual([r[1:] for r in tg], [r[1:] for r in pts], combo)   # mismo contexto por partido
        self.assertEqual([r[0] for r in act.tg_de(log, "pra")], [17, 32, 41])
        self.assertIsNone(act.tg_de(log, "fg3m"))

    def test_maximo_50_partidos(self):
        graf = [{"fecha": f"2026-{10 + i // 28:02d}-{i % 28 + 1:02d}", "rival": "X", "local": 1, "tipo": "Regular Season",
                 "marcador": [1, 0], "min": 30, "valor": i, "pts": i, "reb": 0, "ast": 0} for i in range(60)]
        log = act.log_jugador(graf, 2026)
        self.assertEqual(len(log), 50)
        self.assertEqual(log[-1]["pts"], 59)

    def test_anio_de_temporada(self):
        self.assertEqual(act.anio_temporada({"temporada_defensa": ["2026-27"]}, "2027-01-10"), 2026)
        self.assertEqual(act.anio_temporada({}, "2027-01-10"), 2026)
        self.assertEqual(act.anio_temporada({}, "2026-10-21"), 2026)

    def test_filas_sin_partidos_de_cero_minutos(self):
        tg = tg_de_valores([30, 30, 30]) + [[0, 0, 1, 0, 0, "2026-11-20", "BBB", 1]]
        self.assertEqual(len(act.filas_de_tg(tg)), 3)
        filas, completa = act.filas_desde_tablero({"ult": [10, 0, 12], "min_ult": [30, 0, 31], "n_temp": 3})
        self.assertEqual([f[0] for f in filas], [10, 12])
        self.assertTrue(completa)


class Escalera(unittest.TestCase):
    LADDER = {"betano": {17.5: 1.12, 18.5: 1.32, 20.5: 1.50, 22.5: 1.95, 25.5: 3.00, 28.5: 5.0}}

    def grupo(self, valores=None, temporada=1, **kw):
        f = fila(**kw)
        e = act.evaluar(f, CTX)
        tg = tg_de_valores(valores if valores is not None else [24, 26, 25, 27, 23, 25, 26, 24, 28, 22, 25, 26], temporada)
        return act.construir_grupo(f, e, self.LADDER, tg)

    def test_p_monotona_en_la_linea(self):
        for valores in ([24, 26, 25, 27, 23, 25, 26, 24, 28, 22, 25, 26], [10, 40, 18, 30, 21, 19, 26, 23], [5] * 30):
            g = self.grupo(valores)
            for clave in ("p", "pe", "pp", "pi"):
                xs = [s[clave] for s in g["pasos"]]
                self.assertEqual(xs, sorted(xs, reverse=True), (clave, valores))

    def test_formula_de_la_mezcla(self):
        g = self.grupo()
        for s in g["pasos"]:
            self.assertAlmostEqual(s["p"], min(act.P_MAX, 0.30 * s["pe"] + 0.70 * s["pp"]), delta=0.002)
            self.assertAlmostEqual(s["edge"], s["p"] - s["pi"], delta=0.002)
            self.assertAlmostEqual(s["ev"], s["p"] * s["cu"] - 1, delta=0.003)

    def test_prior_de_la_cuota_sin_menos_usa_1_05(self):
        f = fila(casa={"nombre": "Betano", "mas": 1.5, "menos": None, "prob": 0.62})
        g = act.construir_grupo(f, act.evaluar(f, CTX), {"betano": {20.5: 1.5}}, tg_de_valores([25] * 10))
        self.assertAlmostEqual(g["pasos"][0]["pi"], (1 / 1.5) / 1.05, delta=0.001)

    def test_tasas_y_cantidades_por_ventana_en_cada_paso(self):
        g = self.grupo()
        s = next(x for x in g["pasos"] if x["L"] == 25.5)
        self.assertEqual(set(s["h"]), {"l5", "l10", "l15", "l20", "t", "u50"})
        for x in g["pasos"]:
            self.assertEqual(x["n"], {"l5": 5, "l10": 10, "l15": 12, "l20": 12, "t": 12, "u50": 12})
        self.assertEqual(s["h"]["u50"], round(sum(1 for v in [24, 26, 25, 27, 23, 25, 26, 24, 28, 22, 25, 26] if v > 25.5) / 12, 3))
        self.assertEqual(s["r10"], s["h"]["l10"])
        self.assertEqual(s["rt"], s["h"]["t"])

    def test_temporada_pasada_no_cuenta_como_temporada(self):
        g = self.grupo(temporada=0)
        self.assertTrue(all(s["n"]["t"] == 0 for s in g["pasos"]))
        self.assertTrue(all(s["h"]["t"] is None and s["rt"] is None for s in g["pasos"]))

    def test_el_color_depende_de_la_probabilidad_calibrada_y_no_de_las_rachas(self):
        # el backtest mostró que las reglas de racha/promedios no agregaban acierto a igual probabilidad: el color sale de p
        valores = [30] * 12 + [18, 19, 18, 30, 19, 30, 18, 30, 19, 30]
        g = self.grupo(valores)
        s = next(x for x in g["pasos"] if x["L"] == 20.5)
        self.assertLess(s["h"]["l10"], 0.6)                 # los últimos 10 son flojos ...
        self.assertEqual(s["c"], "verde" if s["p"] >= 0.60 else "amarillo" if s["p"] >= 0.55 else "rojo")   # ... y aun así manda p
        for x in g["pasos"]:
            self.assertFalse(x["c"] == "verde" and x["p"] < 0.60)
            self.assertFalse(x["c"] == "amarillo" and x["p"] < 0.55)

    def test_mas_historial_a_favor_sube_la_probabilidad(self):
        alto = next(s for s in self.grupo([30] * 20)["pasos"] if s["L"] == 22.5)
        bajo = next(s for s in self.grupo([15] * 20)["pasos"] if s["L"] == 22.5)
        self.assertGreater(alto["pe"], bajo["pe"])
        self.assertGreater(alto["p"], bajo["p"])
        self.assertEqual(alto["pp"], bajo["pp"])      # la proyección no depende del registro

    def test_sin_registro_usa_los_ultimos_del_tablero(self):
        f = fila()
        g = act.construir_grupo(f, act.evaluar(f, CTX), self.LADDER)
        principal = next(s for s in g["pasos"] if s["L"] == 20.5)
        self.assertEqual(principal["n"]["l10"], 10)
        self.assertEqual(principal["n"]["l20"], 10)       # el tablero de la prueba no trae ult20: solo hay 10
        self.assertEqual(principal["rt"], 0.85)           # la tasa de temporada del tablero, solo en la principal
        self.assertNotIn("tg", g)

    def test_escalera_desordenada_no_sube_la_probabilidad(self):
        # Betano a veces publica una línea más alta que paga menos (17.5 a 1.60 y 18.5 a 1.55): pi no puede subir
        ladder = {"betano": {17.5: 1.60, 18.5: 1.55, 20.5: 1.50, 22.5: 1.95}}
        f = fila()
        g = act.construir_grupo(f, act.evaluar(f, CTX), ladder, tg_de_valores([19, 21, 18, 23, 17, 20, 19, 18, 22, 16] * 2))
        for clave in ("pi", "pe", "p"):
            xs = [s[clave] for s in g["pasos"]]
            self.assertEqual(xs, sorted(xs, reverse=True), clave)
        self.assertNotIn("_pi", g["pasos"][0])

    def test_cero_minutos_no_cuentan_en_tasas_ni_pesos(self):
        con_cero = tg_de_valores([25] * 10) + [[0, 0, 1, None, 0, "2026-11-30", "BBB", 1]]
        f = fila()
        g = act.construir_grupo(f, act.evaluar(f, CTX), self.LADDER, con_cero)
        s = next(x for x in g["pasos"] if x["L"] == 20.5)
        self.assertEqual(s["n"]["u50"], 10)
        self.assertEqual(s["h"]["l5"], 1.0)                # el partido de 0 minutos no es un «no llegó»

    def test_menos_complementa_la_principal(self):
        g = self.grupo()
        principal = next(s for s in g["pasos"] if s["L"] == 20.5)
        self.assertAlmostEqual(g["menos"]["p"] + principal["p"], 1.0, delta=0.002)


class Mejores(unittest.TestCase):
    def test_segura_valor_y_rec(self):
        pasos = [{"L": 14.5, "cu": 1.35, "p": 0.80, "ev": 0.08},
                 {"L": 16.5, "cu": 1.80, "p": 0.62, "ev": 0.116},
                 {"L": 18.5, "cu": 2.40, "p": 0.50, "ev": 0.20},       # mejor ev pero p < 55 %
                 {"L": 20.5, "cu": 3.00, "p": 0.30, "ev": -0.10}]
        # 0.14: se priorizan las cuotas ≥ 1,40: la de 1,35 (14.5) ya no es la «más segura»
        self.assertEqual(act.mejores(pasos, 16.5), {"segura": 16.5, "valor": 16.5, "rec": 16.5})

    def test_sin_valor_positivo_es_null(self):
        pasos = [{"L": 14.5, "cu": 1.35, "p": 0.70, "ev": -0.055}, {"L": 16.5, "cu": 1.8, "p": 0.5, "ev": -0.1}]
        self.assertEqual(act.mejores(pasos, 14.5), {"segura": 16.5, "valor": None, "rec": 14.5})

    def test_segura_ignora_cuotas_bajas(self):
        pasos = [{"L": 12.5, "cu": 1.2, "p": 0.9, "ev": 0.08}, {"L": 14.5, "cu": 1.4, "p": 0.75, "ev": 0.05}]
        self.assertEqual(act.mejores(pasos, 14.5)["segura"], 14.5)

    def test_sin_cuota_de_1_40_se_usa_la_de_1_30(self):
        # ninguna línea llega a 1,40: se elige entre las de 1,30 a 1,39 (el grupo no se queda sin «más segura»)
        pasos = [{"L": 14.5, "cu": 1.32, "p": 0.80, "ev": 0.056}, {"L": 16.5, "cu": 1.38, "p": 0.70, "ev": -0.03}]
        self.assertEqual(act.mejores(pasos, 14.5), {"segura": 14.5, "valor": 14.5, "rec": 14.5})

    def test_la_cuota_alta_gana_aunque_tenga_menos_probabilidad(self):
        pasos = [{"L": 14.5, "cu": 1.32, "p": 0.85, "ev": 0.12}, {"L": 16.5, "cu": 1.45, "p": 0.66, "ev": -0.04}]
        m = act.mejores(pasos, 16.5)
        self.assertEqual(m["segura"], 16.5)
        self.assertEqual(m["valor"], None)           # la única ≥ 1,40 tiene valor negativo: no cae a la de 1,32

    def test_en_el_grupo(self):
        f = fila()
        g = act.construir_grupo(f, act.evaluar(f, CTX), {"betano": {18.5: 1.32, 20.5: 1.5, 22.5: 1.95}},
                                tg_de_valores([24, 26, 25, 27, 23, 25, 26, 24, 28, 22, 25, 26]))
        self.assertEqual(g["mejor"]["segura"], 20.5)          # 18.5 paga 1,32 (< 1,40): se prioriza la de 1,50
        self.assertEqual(g["mejor"]["rec"], g["rec"])
        if g["mejor"]["valor"] is not None:
            v = next(s for s in g["pasos"] if s["L"] == g["mejor"]["valor"])
            self.assertTrue(v["p"] >= 0.55 and v["ev"] > 0)


class Publicacion(unittest.TestCase):
    def test_tg_y_temp_viajan_en_el_grupo_y_las_internas_no(self):
        f = fila()
        tg = tg_de_valores([25, 22, 30]) + [[18, 30, 0, -4, 1, "2025-12-01", "CCC", 0]]
        g = act.construir_grupo(f, act.evaluar(f, CTX), None, tg)
        pub = act.para_publicar([g])[0]
        self.assertEqual(pub["tg"], tg)
        self.assertEqual(pub["temp"], [25, 22, 30])          # solo esta temporada
        for k in act.SIN_PUBLICAR:
            self.assertNotIn(k, pub)
        self.assertIn("cu_mas", g)                           # el grupo original queda intacto (lo usa la foto)


    def test_las_barras_son_los_ultimos_10_del_registro(self):
        valores = [24, 26, 25, 27, 23, 25, 26, 24, 28, 22, 25, 26]
        f = fila(ult=[26, 25, 27, 23, 25, 26, 24, 28, 22, 99])      # el tablero sumó un partido que el registro no tiene
        g = act.construir_grupo(f, act.evaluar(f, CTX), None, tg_de_valores(valores))
        self.assertEqual(g["ult"], valores[-10:])
        for s in g["pasos"]:
            self.assertAlmostEqual(s["h"]["l10"], sum(v > s["L"] for v in g["ult"]) / 10, delta=0.001)     # barras y % cuentan lo mismo
        g = act.construir_grupo(f, act.evaluar(f, CTX), None)
        self.assertEqual(g["ult"], f["ult"])                        # sin registro quedan los del tablero

    def test_defensa_del_rival_de_1_a_30(self):
        for x, esperado in ((1, 1), (30, 30), (17.0, 17), ("8", None), (0, None), (31, None), (8.5, None), (None, None), ("x", None), (float("nan"), None)):
            self.assertEqual(act.puesto_defensa({"dvp": x}), esperado, x)
        f = fila(dvp=8)
        g = act.construir_grupo(f, act.evaluar(f, CTX), None, tg_de_valores([25] * 12))
        self.assertEqual(act.para_publicar([g])[0]["dvp"], 8)


class FechasDeTriples(unittest.TestCase):
    def grupos(self, **kw):
        return [{"id": 7, "m": "pts", "per": None, "tg": tg_de_valores([20, 21, 22, 23])}, dict({"id": 7, "m": "fg3m", "per": None, "ult": [1, 4, 2]}, **kw)]

    def test_salen_del_registro_de_puntos(self):
        gs = self.grupos()
        act.poner_fechas(gs, {7: [21, 22, 23]})
        self.assertEqual(gs[1]["fch"], [["2026-11-02", "BBB", 1], ["2026-11-03", "BBB", 0], ["2026-11-04", "BBB", 1]])
        self.assertNotIn("fch", gs[0])

    def test_si_no_coinciden_no_se_adivina(self):
        for ult_pts in ({7: [22, 23, 30]}, {7: [22, 23]}, {}, {7: None}):
            gs = self.grupos()
            act.poner_fechas(gs, ult_pts)
            self.assertNotIn("fch", gs[1], ult_pts)
        for cambio in ({"m": "stl"}, {"per": "1Q"}, {"ult": None}, {"id": 8}):
            gs = self.grupos(**cambio)
            act.poner_fechas(gs, {7: [21, 22, 23], 8: [21, 22, 23]})
            self.assertNotIn("fch", gs[1], cambio)


if __name__ == "__main__":
    unittest.main()
