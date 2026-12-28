"""Pruebas de «qué se cumple más», las bajas recientes de titulares y el ajuste de las sugeridas (sin red).
Ejecutar: python3 -m unittest discover -s tests -v"""
import importlib.util, os, sys, unittest

AQUI = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(AQUI, "..", "scripts"))
import cumple                                                        # noqa: E402


def _cargar(nombre):
    spec = importlib.util.spec_from_file_location(nombre, os.path.join(AQUI, "..", "scripts", nombre + ".py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


res = _cargar("resultados")
act = _cargar("actualizar")


def dia(fecha, juegan, extra=None):
    """Resultados de un día: BOS (local) contra NYK. juegan = {id: (min, pts)}."""
    jug = {str(k): {"min": m, "pts": p, "reb": 5, "ast": 5} for k, (m, p) in juegan.items()}
    jug.update(extra or {})
    return {"fecha": fecha, "completo": True, "partidos": {"g" + fecha: {"estado": 3, "local": "BOS", "visita": "NYK"}}, "jugadores": jug}


LINEAS = [{"id": 1, "eq": "BOS", "j": "Astro Uno"}, {"id": 2, "eq": "BOS", "j": "Titular Dos"}, {"id": 3, "eq": "BOS", "j": "Suplente Tres"},
          {"id": 9, "eq": "NYK", "j": "Rival Nueve"}]
FECHAS = ["2026-11-%02d" % d for d in range(1, 11)]


def plantel(n=6):
    pl = cumple.Plantel()
    pl.ubicar(LINEAS)
    for f in FECHAS[:n]:
        pl.sumar_dia(f, dia(f, {1: (35, 28), 2: (30, 11), 3: (14, 5), 9: (33, 20)}))
    return pl


class PlantelBajas(unittest.TestCase):
    def test_titular_y_figura(self):
        pl = plantel()
        self.assertEqual(sorted(p for p, _ in pl.titulares("BOS")), [1, 2])          # el suplente (14 min) no es titular
        bs = pl.bajas_recientes("BOS", {1, 2, 3})
        self.assertEqual([b["id"] for b in bs], [1, 2])                              # primero la figura
        self.assertEqual([(b["fig"], b["perdidos"], b["j"]) for b in bs], [(True, 0, "Astro Uno"), (False, 0, "Titular Dos")])
        self.assertEqual(cumple.marca_br(bs), 2)
        self.assertEqual(cumple.marca_br(bs[1:]), 1)
        self.assertIsNone(cumple.marca_br([]))

    def test_sin_perfil_con_pocos_partidos(self):
        pl = plantel(n=cumple.MIN_PARTIDOS - 1)
        self.assertEqual(pl.titulares("BOS"), [])
        self.assertEqual(pl.bajas_recientes("BOS", {1}), [])

    def test_baja_larga_deja_de_ser_reciente(self):
        pl = plantel()
        for i, f in enumerate(FECHAS[6:9]):                                          # el equipo sigue jugando sin el 1
            pl.sumar_dia(f, dia(f, {2: (30, 11), 3: (14, 5), 9: (33, 20)}))
            perdidos = i + 1
            esperado = [1] if perdidos <= cumple.MAX_PERDIDOS else []
            self.assertEqual([b["id"] for b in pl.bajas_recientes("BOS", {1})], esperado, f"tras {perdidos} partido(s) sin él")

    def test_solo_cuenta_quien_esta_ausente_y_es_de_ese_equipo(self):
        pl = plantel()
        self.assertEqual(pl.bajas_recientes("BOS", set()), [])
        self.assertEqual(pl.bajas_recientes("BOS", {9}), [])
        self.assertEqual([b["id"] for b in pl.bajas_recientes("NYK", {9})], [9])


class MarcarEnDatosDeHoy(unittest.TestCase):
    def test_marca_a_los_companeros_y_no_al_ausente(self):
        grupos = [{"id": 2, "eq": "BOS", "m": "pts"}, {"id": 3, "eq": "BOS", "m": "reb"}, {"id": 1, "eq": "BOS", "m": "pts"}, {"id": 9, "eq": "NYK", "m": "pts"}]
        tab = {"filas": [{"id": x["id"], "equipo": x["eq"], "nombre": x["j"]} for x in LINEAS]}
        bajas = act.marcar_bajas_recientes(grupos, tab, {"BOS": {1}}, None, "2026-11-20", plantel=plantel())
        self.assertEqual(list(bajas), ["BOS"])
        self.assertEqual(bajas["BOS"][0]["j"], "Astro Uno")
        self.assertEqual([("br" in g) for g in grupos], [True, True, False, False])
        self.assertEqual(grupos[0]["br"]["q"][0]["id"], 1)
        self.assertTrue(grupos[0]["br"]["q"][0]["fig"])

    def test_titular_sin_linea_se_encuentra_por_nombre(self):
        # el caso real: el titular que es baja NO figura en el tablero (no tiene línea); se lo reconoce por nombre (ESPN / LudoProps)
        grupos = [{"id": 2, "eq": "BOS", "m": "pts"}, {"id": 9, "eq": "NYK", "m": "pts"}]
        tab = {"filas": [{"id": x["id"], "equipo": x["eq"], "nombre": x["j"]} for x in LINEAS if x["id"] != 1]}
        bajas = act.marcar_bajas_recientes(grupos, tab, {}, None, "2026-11-20", plantel=plantel(), nombres={"BOS": {"astro uno"}})
        self.assertEqual([b["id"] for b in bajas["BOS"]], [1])
        self.assertEqual([("br" in g) for g in grupos], [True, False])

    def test_quien_tiene_linea_y_no_figura_de_baja_no_cuenta_como_ausente(self):
        grupos = [{"id": 2, "eq": "BOS", "m": "pts"}]
        tab = {"filas": [{"id": x["id"], "equipo": x["eq"], "nombre": x["j"], "estado": None} for x in LINEAS]}
        self.assertEqual(act.marcar_bajas_recientes(grupos, tab, {}, None, "2026-11-20", plantel=plantel(), nombres={"BOS": {"astro uno"}}), {})
        self.assertNotIn("br", grupos[0])

    def test_nombres_de_baja_junta_espn_y_el_ajuste_de_ludoprops(self):
        esp = {("BOS", "astro uno"): {"estado": "Out", "fecha": "x"}, (None, "astro uno"): {"estado": "Out", "fecha": "x"},
               ("BOS", "titular dos"): {"estado": "Day-To-Day", "fecha": "x"}}
        filas = [{"equipo": "NYK", "ajuste_texto": "Sin Rival Nueve, Otro Más Jr. se proyecta +0,4 en puntos (estimado)."}, {"equipo": "NYK"}]
        self.assertEqual(act.nombres_de_baja(filas, esp), {"BOS": {"astro uno"}, "NYK": {"rival nueve", "otro mas"}})
        # un ajuste que no es texto (o una fila rara) no tira la corrida
        self.assertEqual(act.nombres_de_baja([{"equipo": "NYK", "ajuste_texto": 5}, None, "x"], {}), {})

    def test_el_plantel_se_arma_con_la_foto_completa_antes_que_con_la_liviana(self):
        # la liviana solo trae líneas verdes: un titular que nunca tuvo una quedaba sin equipo ni nombre y no se lo reconocía de baja
        import json, os, tempfile
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "resultados")); os.makedirs(os.path.join(d, "historial"))
            for i in range(1, 7):
                f = "2026-11-%02d" % i
                res = {"partidos": {"g%d" % i: {"local": "BOS", "visita": "NYK"}}, "jugadores": {"1": {"min": 34, "pts": 25}, "2": {"min": 30, "pts": 12}}}
                json.dump(res, open(os.path.join(d, "resultados", f + ".json"), "w"))
                json.dump({"lineas": [{"id": 1, "eq": "BOS", "j": "Astro Uno"}, {"id": 2, "eq": "BOS", "j": "Titular Dos"}]}, open(os.path.join(d, "historial", f + ".json"), "w"))
                json.dump({"lineas": [{"id": 2, "eq": "BOS", "j": "Titular Dos"}]}, open(os.path.join(d, "historial", f + ".lite.json"), "w"))
            leer = lambda r: json.load(open(r)) if os.path.exists(r) else None
            pl = cumple.cargar_plantel(d, "2026-11-20", leer)
            self.assertEqual((pl.eq.get(1), pl.nombre.get(1)), ("BOS", "Astro Uno"))
            grupos = [{"id": 2, "eq": "BOS", "m": "pts"}]
            bajas = act.marcar_bajas_recientes(grupos, {"filas": []}, {}, d, "2026-11-20", nombres={"BOS": {"astro uno"}})
            self.assertEqual([b["id"] for b in bajas["BOS"]], [1])
            self.assertEqual(grupos[0]["br"]["q"][0]["j"], "Astro Uno")
            # sin la completa se usa la liviana (no se rompe)
            for i in range(1, 7):
                os.remove(os.path.join(d, "historial", "2026-11-%02d.json" % i))
            self.assertEqual(cumple.cargar_plantel(d, "2026-11-20", leer).eq, {2: "BOS"})

    def test_sin_resultados_guardados_no_marca_nada(self):
        grupos = [{"id": 2, "eq": "BOS", "m": "pts"}]
        self.assertEqual(act.marcar_bajas_recientes(grupos, {"filas": []}, {"BOS": {1}}, None, "2026-11-20", plantel=cumple.Plantel()), {})
        self.assertNotIn("br", grupos[0])

    def test_la_foto_del_historial_guarda_el_aviso(self):
        paso = {"L": 10.5, "cu": 1.8, "p": 0.5, "pi": 0.5, "pe": 0.5, "pp": 0.5, "c": "rojo"}
        base = {"gid": "g1", "m": "pts", "per": None, "L": 10.5, "mu": 11, "sd": 4, "cu_mas": 1.8, "cu_menos": 1.9, "pasos": [paso], "eq": "BOS"}
        g1 = dict(base, id=2, j="Titular Dos", br={"q": [{"id": 1, "j": "Astro Uno", "fig": True}]})
        g2 = dict(base, id=3, j="Suplente Tres")
        foto = act.foto_del_dia("2026-11-20", "2026-11-20T20:00:00Z", [{"gid": "g1", "estado": 1}], [g1, g2])
        self.assertEqual({x["id"]: x["br"] for x in foto["lineas"]}, {2: 2, 3: 0})


def foto_y_res(fecha, juegan, linea_de=(2, 3, 9), br=None):
    """Foto con una línea principal de puntos (10,5) por jugador y su escalera de tres líneas."""
    eq = {x["id"]: x["eq"] for x in LINEAS}
    lineas, escalera = [], []
    for pid in linea_de:
        x = {"id": pid, "j": "J%d" % pid, "eq": eq[pid], "gid": "g" + fecha, "m": "pts", "per": None, "L": 10.5, "mu": 11, "sd": 4,
             "cu_mas": 1.80, "cu_menos": 1.90, "p": 0.5, "pk": 0.51, "c": "rojo"}
        if br is not None:
            x["br"] = br.get(pid, 0)
        lineas.append(x)
        for L, cu, p in ((8.5, 1.45, 0.66), (10.5, 1.80, 0.5), (14.5, 3.2, 0.25)):
            escalera.append({"id": pid, "gid": "g" + fecha, "m": "pts", "per": None, "L": L, "cu": cu, "p": p, "pi": round(0.95 / cu, 3), "pe": p, "pp": p, "c": "rojo"})
    return {"fecha": fecha, "lineas": lineas, "escalera": escalera}, dia(fecha, juegan)


class BloqueCumple(unittest.TestCase):
    def setUp(self):
        # 8 días con todos (arman los promedios) y 2 días sin el astro (id 1): sus compañeros 2 y 3 quedan «con baja reciente»
        self.dias = []
        for f in FECHAS[:8]:
            foto, r = foto_y_res(f, {1: (35, 28), 2: (30, 9), 3: (14, 5), 9: (33, 20)}, linea_de=(1, 2, 3, 9))
            self.dias.append((f, foto, r))
        for f in FECHAS[8:]:
            foto, r = foto_y_res(f, {2: (34, 16), 3: (20, 12), 9: (33, 9)}, br={2: 2, 3: 2})
            self.dias.append((f, foto, r))
        self.b = cumple.bloque(self.dias, res.calificar_entrada, res.GANADA, res.PERDIDA)
        self.t = {t["id"]: {f["k"]: f for f in t["filas"]} for t in self.b["tablas"]}

    def test_resumen(self):
        self.assertEqual((self.b["dias"], self.b["desde"], self.b["hasta"], self.b["lineas"]), (10, FECHAS[0], FECHAS[-1], 38))

    def test_mas_y_menos_son_complementarios(self):
        mas, menos = self.t["lado"]["Más de"], self.t["lado"]["Menos de"]
        self.assertEqual(mas["n"], 38)
        self.assertEqual(menos["n"], 38)
        self.assertAlmostEqual(mas["tasa"] + menos["tasa"], 1.0, places=3)
        # días 1 a 8: ganan el astro (28) y el rival (20) → 16; días 9 y 10: ganan 2 y 3, pierde el rival → 4
        self.assertAlmostEqual(mas["tasa"], 20 / 38, places=3)
        self.assertAlmostEqual(mas["roi"], (20 * 0.80 - 18) / 38, places=3)
        self.assertAlmostEqual(menos["roi"], (18 * 0.90 - 20) / 38, places=3)
        self.assertTrue(mas["chica"])                                                # menos de 100 líneas

    def test_bajas_segun_el_box_score(self):
        t = self.t["bajas"]
        con, fig, sin = t["Falta un titular (baja reciente)"], t["Falta una figura (baja reciente, ≥ 18 pts)"], t["Equipo completo (ninguna baja reciente)"]
        self.assertEqual((con["n"], con["tasa"]), (4, 1.0))                          # 2 compañeros × 2 días, todos superaron la línea
        self.assertEqual((fig["n"], fig["tasa"]), (4, 1.0))
        self.assertEqual((sin["n"], sin["tasa"]), (2, 0.0))                          # el rival, con su equipo completo
        self.assertAlmostEqual(con["roi_menos"], -1.0)

    def test_bajas_avisadas_antes_del_partido(self):
        t = self.t["avisadas"]
        self.assertEqual(t["Aviso: falta un titular"]["n"], 4)
        self.assertEqual(t["Aviso: falta una figura"]["n"], 4)
        self.assertEqual(t["Sin aviso de baja reciente"]["n"], 2)

    def test_cuota_y_altura_de_la_linea(self):
        self.assertEqual(sorted(self.t["cuota"]), ["1,40 a 1,54", "1,75 a 1,99", "2,50 a 3,99"])
        self.assertEqual(sorted(self.t["posicion"]), ["1 por debajo de la principal", "1 por encima de la principal", "Línea principal"])
        self.assertEqual(self.t["posicion"]["Línea principal"]["n"], 38)
        self.assertEqual(list(self.t["mercado"]), ["Puntos"])
        self.assertEqual(list(self.t["modelo"]), ["Menos de 45 %", "45 a 55 %", "65 % o más"])

    def test_dia_sin_resultados_no_cuenta(self):
        b = cumple.bloque(self.dias + [("2026-11-11", {"lineas": [], "escalera": []}, None)], res.calificar_entrada, res.GANADA, res.PERDIDA)
        self.assertEqual(b["dias"], 10)

    def test_entra_en_calibracion_json(self):
        cal = res.calibracion(self.dias)
        self.assertEqual(cal["cumple"]["lineas"], 38)
        self.assertIn("ajuste", cal["sugeridas"])
        self.assertIn("calibradas", cal["sugeridas"]["segura"])
        self.assertEqual(cal["sugeridas"]["segura"]["calibradas"]["desde"], res.CALIBRADAS_DESDE)


class AjusteSugeridas(unittest.TestCase):
    def test_sin_filas(self):
        a = cumple.ajuste_sugeridas([])
        self.assertEqual((a["n"], a["delta"], a["aplicado"]), (0, 0.0, False))

    def test_pocas_lineas_no_se_aplica(self):
        a = cumple.ajuste_sugeridas([(0.7, 0.0)] * 50)
        self.assertEqual((a["delta"], a["aplicado"]), (0.0, False))
        self.assertEqual((a["prometido"], a["real"]), (0.7, 0.0))

    def test_promete_de_mas_baja(self):
        filas = [(0.70, 1.0)] * 600 + [(0.70, 0.0)] * 400                            # prometía 70 %, se cumplió 60 %
        a = cumple.ajuste_sugeridas(filas)
        self.assertTrue(a["aplicado"])
        self.assertAlmostEqual(a["delta"], cumple._logit(0.6) - cumple._logit(0.7), places=3)

    def test_nunca_sube(self):
        a = cumple.ajuste_sugeridas([(0.60, 1.0)] * 800 + [(0.60, 0.0)] * 200)
        self.assertEqual((a["delta"], a["aplicado"]), (0.0, False))


if __name__ == "__main__":
    unittest.main()
