"""Pruebas del backtest (scripts/backtest.py): carga con la misma calificación que resultados.py, bootstrap por día,
ajuste logístico, walk-forward sin mirar el futuro y la corrida entera sobre datos sintéticos (sin red).
Ejecutar: python3 -m unittest discover -s tests -v"""
import importlib.util, json, math, os, random, tempfile, unittest

AQUI = os.path.dirname(__file__)


def cargar(nombre, archivo):
    spec = importlib.util.spec_from_file_location(nombre, os.path.join(AQUI, "..", "scripts", archivo))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


bt = cargar("backtest_t", "backtest.py")
cal = bt.calibrador


def sintetico(dias=9, por_dia=300, semilla=3):
    """Filas de escalera sintéticas: la verdad está algo por debajo de la casa y el modelo agrega poca información."""
    rnd = random.Random(semilla)
    filas = []
    for d in range(dias):
        for _ in range(por_dia):
            pi = min(0.95, max(0.05, rnd.gauss(0.45, 0.2)))
            ver = bt.sig(bt.logit(pi) - 0.05)
            y = 1 if rnd.random() < ver else 0
            pe = min(0.95, max(0.05, ver + rnd.gauss(0, 0.1)))
            pp = min(0.95, max(0.05, ver + rnd.gauss(0, 0.1)))
            filas.append({"fecha": f"2026-12-{d + 1:02d}", "id": len(filas), "m": rnd.choice(["pts", "reb", "ast"]), "L": 10.5,
                          "cu": round(1 / pi, 2), "pi": pi, "pe": pe, "pp": pp, "p": pi, "c": "rojo", "y": y,
                          "pos": rnd.choice([0, 1, 2]), "local": rnd.choice([0, 1]), "b2b": rnd.choice([0, 1]), "eq": "AAA"})
    return filas


class Utilidades(unittest.TestCase):
    def test_bootstrap_por_dia_constante_no_tiene_ancho(self):
        est, lo, hi = bt.bootstrap_dias([(5.0, 10)] * 6, nb=200)
        self.assertAlmostEqual(est, 0.5)
        self.assertAlmostEqual(lo, 0.5)
        self.assertAlmostEqual(hi, 0.5)

    def test_bootstrap_remuestrea_dias_y_contiene_la_estimacion(self):
        datos = [(3, 10), (7, 10), (5, 10), (2, 10), (8, 10), (5, 10)]
        est, lo, hi = bt.bootstrap_dias(datos, nb=500)
        self.assertLessEqual(lo, est)
        self.assertGreaterEqual(hi, est)
        self.assertGreater(hi - lo, 0.05)
        self.assertEqual(bt.bootstrap_dias([]), (None, None, None))
        self.assertEqual(bt.bootstrap_dias(datos, nb=300), bt.bootstrap_dias(datos, nb=300))        # determinista

    def test_ic_por_dia_es_mas_ancho_que_por_linea_con_dias_correlacionados(self):
        # cada día es todo 1 o todo 0: por línea parecería muy preciso (n grande), por día es incierto
        datos = [(100.0, 100) if i % 2 else (0.0, 100) for i in range(8)]
        est, lo, hi = bt.bootstrap_dias(datos, nb=500)
        self.assertGreater(hi - lo, 0.2)

    def test_ajustar_logit_coincide_con_el_calibrador(self):
        filas = sintetico(dias=6, por_dia=400)
        w = bt.ajustar_logit([bt._f_abc(cal.MEZCLA_EMP)(r) for r in filas], [r["y"] for r in filas], bt._prior_def(), cal.RIDGE)
        ref = cal.ajustar([(r["pi"], bt.mezcla(r, cal.MEZCLA_EMP), r["y"]) for r in filas], min_filas=100)
        for a, b in zip(w, (ref["a"], ref["b"], ref["c"])):
            self.assertAlmostEqual(a, b, places=4)

    def test_calibrador_min_filas(self):
        pocas = [(0.5, 0.5, 1)] * 10
        self.assertIsNone(cal.ajustar(pocas))
        self.assertIsNotNone(cal.ajustar(pocas * 20, min_filas=100))

    def test_mezcla_respeta_el_techo(self):
        self.assertEqual(bt.mezcla({"pe": 0.99, "pp": 0.99}, 0.55), cal.P_MAX)
        self.assertAlmostEqual(bt.mezcla({"pe": 0.5, "pp": 0.7}, 0.25), 0.25 * 0.5 + 0.75 * 0.7)


class WalkForward(unittest.TestCase):
    def test_no_mira_el_futuro(self):
        filas = sintetico(dias=8)
        f, prior, ridge = bt.VARIANTES["prod_a_b_c"]
        a = bt.walk_forward(filas, f, prior, ridge, burn=3)
        # damos vuelta los resultados de los últimos 2 días: las predicciones de los días anteriores no pueden cambiar
        otras = [dict(r, y=1 - r["y"]) if r["fecha"] >= "2026-12-07" else dict(r) for r in filas]
        b = bt.walk_forward(otras, f, prior, ridge, burn=3)
        for r, o in zip(filas, otras):
            if r["fecha"] < "2026-12-07" and id(r) in a:
                self.assertAlmostEqual(a[id(r)], b[id(o)], places=12)
        self.assertTrue(all(id(r) not in a for r in filas if r["fecha"] < "2026-12-04"))        # los días de entrenamiento no se predicen
        self.assertTrue(all(cal.P_MIN <= p <= cal.P_MAX for p in a.values()))

    def test_comparar_contra_la_casa_y_contra_otra_prediccion(self):
        filas = sintetico(dias=8)
        casa = {id(r): r["pi"] for r in filas}
        c = bt.comparar(filas, casa)
        self.assertEqual(c["d_brier"], 0.0)
        self.assertEqual(c["dias_mejor"] + c["dias_peor"], 0)
        # una predicción que acierta siempre es mejor en todos los días
        perfecta = {id(r): 0.99 if r["y"] else 0.01 for r in filas}
        c = bt.comparar(filas, perfecta)
        self.assertLess(c["d_brier"], -0.1)
        self.assertEqual(c["dias_mejor"], c["dias"])
        self.assertLess(c["d_brier_ic"][1], 0)
        self.assertEqual(bt.comparar(filas, perfecta, ref=casa)["d_brier"], c["d_brier"])

    def test_confiabilidad_y_acierto_roi(self):
        filas = sintetico(dias=5)
        pred = {id(r): r["pi"] for r in filas}
        self.assertEqual(sum(b["n"] for b in bt.confiabilidad(filas, pred)), len(filas))
        c = bt.acierto_roi(filas, lambda r: r["pi"] > 0.5)
        self.assertEqual(c["n"], sum(1 for r in filas if r["pi"] > 0.5))
        self.assertLess(c["acierto_ic"][0], c["acierto"])
        self.assertEqual(bt.acierto_roi(filas, lambda r: False), {"n": 0})


def escribir(ruta, datos):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    with open(ruta, "w", encoding="utf-8") as fh:
        json.dump(datos, fh)


class Carga(unittest.TestCase):
    def armar(self, tmp):
        """Dos días: el 02/12 (con jugador que no jugó y una línea entera empatada) y el 03/12 (partido sin terminar)."""
        st = lambda **kw: dict({"min": 30, "pts": 20, "reb": 5, "ast": 5, "fg3m": 1, "stl": 1, "blk": 0, "tov": 1, "fgm": 7, "fga": 15,
                                "fta": 4, "ftm": 3, "pf": 2}, **kw)
        esc = lambda i, L, cu, pi: {"id": i, "gid": "g1", "m": "pts", "per": None, "L": L, "cu": cu, "p": pi, "pi": pi, "pe": pi, "pp": pi, "c": "rojo"}
        linea = lambda i: {"id": i, "j": "J", "eq": "AAA", "gid": "g1", "m": "pts", "per": None, "L": 19.5, "mu": 20.0, "sd": 6.0,
                           "cu_mas": 1.9, "cu_menos": 1.9, "p": 0.5, "pk": 0.5, "c": "rojo"}
        for fecha, estado in (("2026-12-02", 3), ("2026-12-03", 1)):
            escribir(os.path.join(tmp, "historial", fecha + ".json"),
                     {"fecha": fecha, "lineas": [linea(1), linea(2)],
                      "escalera": [esc(1, 15.5, 1.3, 0.7), esc(1, 19.5, 1.9, 0.5), esc(1, 20, 2.0, 0.48), esc(1, 24.5, 3.0, 0.3), esc(2, 15.5, 1.3, 0.7)]})
            escribir(os.path.join(tmp, "resultados", fecha + ".json"),
                     {"fecha": fecha, "completo": True,
                      "partidos": {"g1": {"estado": estado, "local": "AAA", "visita": "BBB", "pts_local": 100, "pts_visita": 90, "box": True}},
                      "jugadores": {"1": st(), "2": st(min=0, pts=0)}})

    def test_carga_califica_como_resultados(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.armar(tmp)
            esc, prin = bt.cargar(tmp)
            self.assertEqual({r["fecha"] for r in esc}, {"2026-12-02"})                 # el día sin partido terminado no califica
            self.assertEqual([(r["L"], r["y"]) for r in esc], [(15.5, 1), (19.5, 1), (24.5, 0)])    # 20 (entera, empate) se anula; jugador 2 no jugó
            self.assertEqual([r["pos"] for r in esc], [-1, 0, 2])
            self.assertTrue(all(r["local"] == 1 for r in esc))
            self.assertEqual(len(prin), 1)
            self.assertEqual(prin[0]["v"], 20)

    def test_correr_con_pocos_dias_no_falla_y_es_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.armar(tmp)
            rep = bt.correr(tmp)
            json.dumps(rep)
            self.assertEqual(rep["datos"]["dias_escalera"], 1)
            self.assertIn("Datos:", bt.texto(rep))

    def test_corrida_completa_sintetica(self):
        with tempfile.TemporaryDirectory() as tmp:
            rnd = random.Random(5)
            for d in range(8):
                fecha = f"2026-12-{d + 1:02d}"
                esc, jug = [], {}
                for i in range(1, 121):
                    jug[str(i)] = {"min": 30, "pts": rnd.randint(8, 30), "reb": 5, "ast": 5, "fg3m": 1, "stl": 1, "blk": 0, "tov": 1,
                                   "fgm": 7, "fga": 15, "fta": 4, "ftm": 3, "pf": 2}
                    for L in (9.5, 14.5, 19.5, 24.5):
                        pi = max(0.05, min(0.95, 1 - (L - 9.5) / 18))
                        esc.append({"id": i, "gid": "g1", "m": "pts", "per": None, "L": L, "cu": round(1 / pi, 2), "p": pi, "pi": pi,
                                    "pe": pi + 0.02, "pp": pi - 0.02, "c": "verde" if pi > 0.7 else "rojo"})
                lin = [{"id": i, "j": "J", "eq": "AAA", "gid": "g1", "m": "pts", "per": None, "L": 14.5, "mu": 19.0, "sd": 6.0,
                        "cu_mas": 1.9, "cu_menos": 1.9, "p": 0.5, "pk": 0.5, "c": "rojo"} for i in range(1, 121)]
                escribir(os.path.join(tmp, "historial", fecha + ".json"), {"fecha": fecha, "lineas": lin, "escalera": esc})
                escribir(os.path.join(tmp, "resultados", fecha + ".json"),
                         {"fecha": fecha, "completo": True, "partidos": {"g1": {"estado": 3, "local": "AAA", "visita": "BBB", "box": True}},
                          "jugadores": jug})
            rep = bt.correr(tmp)
            self.assertIn("simples_del_dia", rep)
            self.assertIn("Simples del día", bt.texto(rep))
            self.assertEqual(rep["datos"]["dias_escalera"], 8)
            self.assertEqual(set(rep["variantes"]), set(bt.VARIANTES))
            for v in rep["variantes"].values():
                self.assertEqual(v["dias"], 8 - bt.BURN)
            self.assertIn("pts", rep["dispersion_por_mercado"])
            self.assertTrue(bt.texto(rep))


class SimplesDelDia(unittest.TestCase):
    def c(self, i, gid, q, cuota=1.45, lado="menos", g=1, fecha="2026-12-10", qi=None):
        return {"fecha": fecha, "id": i, "gid": gid, "m": "stl", "L": 1.5, "lado": lado, "cuota": cuota, "q": q, "qi": q if qi is None else qi, "g": g}

    def test_elige_como_la_pagina_una_por_jugador_y_por_partido(self):
        cs = [self.c(1, "g1", 0.72), self.c(1, "g1", 0.71, lado="mas"), self.c(2, "g1", 0.70), self.c(3, "g2", 0.69), self.c(4, "g3", 0.68),
              self.c(5, "g4", 0.67), self.c(6, "g5", 0.66), self.c(7, "g6", 0.65)]
        self.assertEqual([x["id"] for x in bt.elegir_simples(cs)], [1, 3, 4, 5, 6])
        pocos = [self.c(1, "g1", 0.72), self.c(2, "g1", 0.71), self.c(3, "g1", 0.70), self.c(4, "g1", 0.69), self.c(5, "g2", 0.60), self.c(6, "g2", 0.59)]
        self.assertEqual([x["id"] for x in bt.elegir_simples(pocos)], [1, 5, 2, 6, 3])
        self.assertEqual([x["id"] for x in bt.elegir_simples(pocos, 2)], [1, 5])
        empate = [self.c(1, "g1", 0.70, 1.40), self.c(2, "g2", 0.70, 1.48)]
        self.assertEqual([x["id"] for x in bt.elegir_simples(empate)], [2, 1], "a igual probabilidad, la que paga más")
        self.assertEqual(bt.elegir_simples([]), [])

    def test_candidatas_el_mas_de_la_escalera_y_el_menos_de_la_principal(self):
        base = {"fecha": "2026-12-10", "id": 1, "gid": "g1", "m": "pts", "L": 10.5, "pi": 0.50, "y": 1}
        filas = [dict(base, cu=1.90, cu_menos=1.85), dict(base, L=8.5, cu=1.45, cu_menos=None, pi=0.66), dict(base, L=6.5, cu=1.30, cu_menos=None, pi=0.74),
                 dict(base, id=2, cu=2.50, cu_menos=1.39, y=0)]
        pred = {id(filas[0]): 0.48, id(filas[1]): 0.65, id(filas[2]): 0.75}
        cs = bt.candidatas_simples(filas, pred)
        self.assertEqual([(x["lado"], x["L"], x["cuota"], round(x["q"], 2), x["g"]) for x in cs],
                         [("mas", 10.5, 1.90, 0.48, 1), ("menos", 10.5, 1.85, 0.52, 0), ("mas", 8.5, 1.45, 0.65, 1)])
        self.assertEqual(round(cs[1]["qi"], 2), 0.50)

    def test_constantes_iguales_a_las_de_la_pagina(self):
        with open(os.path.join(AQUI, "..", "docs", "seguimiento.js"), encoding="utf-8") as f:
            js = f.read()
        self.assertIn(f"var N = {bt.SIMPLES_N};", js)
        self.assertIn(f"var CUOTA_MIN = {bt.SIMPLES_CUOTA_MIN:.2f};", js)

    def test_resumen_por_regla(self):
        rnd = random.Random(2)
        filas, pred = [], {}
        for d in range(6):
            for i in range(40):
                pi = rnd.uniform(0.35, 0.70)
                r = {"fecha": f"2026-12-{d + 1:02d}", "id": i, "gid": f"g{i % 8}", "m": "pts", "L": 10.5, "cu": round(1 / (pi * 1.05), 2), "pi": pi,
                     "cu_menos": round(1 / ((1 - pi) * 1.05), 2), "y": 1 if rnd.random() < pi else 0}
                filas.append(r)
                pred[id(r)] = pi
        rep = bt.simples_del_dia(filas, pred)
        self.assertEqual(set(rep), {"dos_lados_por_probabilidad", "solo_mas_por_probabilidad", "solo_menos_por_probabilidad",
                                    "dos_lados_por_probabilidad_de_la_casa", "dos_lados_por_valor_esperado"})
        r1 = rep["dos_lados_por_probabilidad"]
        self.assertEqual([r1["n"], r1["dias"]], [30, 6])
        self.assertEqual(rep["solo_mas_por_probabilidad"]["menos"], 0)
        self.assertEqual(rep["solo_menos_por_probabilidad"]["menos"], 30)
        self.assertAlmostEqual(r1["equilibrio"], 1 / r1["cuota_media"], places=3)
        self.assertLessEqual(r1["roi_ic"][0], r1["roi"])
        self.assertGreaterEqual(r1["roi_ic"][1], r1["roi"])
        self.assertGreaterEqual(r1["cuota_media"], bt.SIMPLES_CUOTA_MIN)
        json.dumps(rep)
        self.assertEqual(bt.simples_del_dia([], {})["dos_lados_por_probabilidad"], {"n": 0})


if __name__ == "__main__":
    unittest.main()
