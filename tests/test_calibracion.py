"""Pruebas de la calibración con resultados propios, del lado «menos», de la validación de hoy.json (NaN, sanidad,
version.json) y del historial liviano (sin red). Ejecutar: python3 -m unittest discover -s tests -v"""
import contextlib, hashlib, importlib.util, io, json, math, os, random, subprocess, sys, tempfile, unittest
from unittest import mock

AQUI = os.path.dirname(__file__)


def cargar(nombre, archivo):
    spec = importlib.util.spec_from_file_location(nombre, os.path.join(AQUI, "..", "scripts", archivo))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


act = cargar("actualizar_cal", "actualizar.py")
res = cargar("resultados_cal", "resultados.py")
cal = act.calibrador
def leer(ruta, **kw):
    with open(ruta, encoding="utf-8") as fh:
        return json.load(fh, **kw)


def leer_bytes(ruta):
    with open(ruta, "rb") as fh:
        return fh.read()


from test_modelo import fila                       # noqa: E402  (la misma fila de ejemplo que las pruebas del modelo)
from test_datos import CrudoSintetico              # noqa: E402


class Calibrador(unittest.TestCase):
    def test_constantes_iguales_a_las_del_pipeline(self):
        # p_crudo se reconstruye en resultados.py con estas constantes: si cambian en actualizar.py, tienen que cambiar acá
        self.assertEqual(cal.MEZCLA_EMP, act.MEZCLA_EMP)
        self.assertEqual(cal.P_MAX, act.P_MAX)

    def test_apagada_o_sin_pi_deja_p_como_esta(self):
        self.assertEqual(cal.calibrar(0.7, 0.55, None), 0.7)
        self.assertEqual(cal.calibrar(0.7, None, cal.DEFECTO), 0.7)

    def test_contrae_hacia_la_casa(self):
        # el modelo ve 75 % donde la casa ve 55 %: la calibrada queda mucho más cerca de la casa que del modelo
        p = cal.calibrar(0.75, 0.55, cal.DEFECTO)
        self.assertLess(p, 0.62)
        self.assertGreater(p, 0.54)
        # si coinciden, solo se corrige el margen de la casa (un poco hacia abajo)
        self.assertAlmostEqual(cal.calibrar(0.5, 0.5, cal.DEFECTO), 0.49, delta=0.02)
        # una línea improbable (pi 12 %) baja: el margen de la casa crece en las líneas altas
        self.assertLess(cal.calibrar(0.12, 0.12, cal.DEFECTO), 0.11)

    def test_es_monotona_en_pi_y_en_p(self):
        for pi in (0.1, 0.3, 0.5, 0.7, 0.9):
            ps = [cal.calibrar(p / 100, pi, cal.DEFECTO) for p in range(2, 97, 5)]
            self.assertEqual(ps, sorted(ps), pi)
        for p in (0.1, 0.4, 0.8):
            ps = [cal.calibrar(p, pi / 100, cal.DEFECTO) for pi in range(2, 97, 5)]
            self.assertEqual(ps, sorted(ps), p)

    def test_respeta_techo_y_piso(self):
        self.assertLessEqual(cal.calibrar(0.96, 0.99, cal.DEFECTO), act.P_MAX)
        self.assertGreaterEqual(cal.calibrar(0.001, 0.001, cal.DEFECTO), cal.P_MIN)

    def test_limpiar_parametros(self):
        self.assertEqual(cal.limpiar(cal.DEFECTO), cal.DEFECTO)
        for malo in (None, [], {}, {"a": 0, "b": 1}, {"a": float("nan"), "b": 1, "c": 0.2}, {"a": "x", "b": 1, "c": 0.2},
                     {"a": True, "b": 1, "c": 0.2}, {"a": 0, "b": float("inf"), "c": 0.2}):
            self.assertIsNone(cal.limpiar(malo), malo)
        # fuera de rango se recorta y c nunca supera a b (para que siga siendo monótona)
        r = cal.limpiar({"a": 9, "b": 0.7, "c": 0.95})
        self.assertEqual((r["a"], r["b"]), (0.5, 0.7))
        self.assertLessEqual(r["c"], r["b"])

    def sintetico(self, n, verdadero, semilla=7):
        """n líneas con pi y p_crudo ruidosos; y se sortea con la probabilidad `verdadero`(pi, pc)."""
        rnd = random.Random(semilla)
        filas = []
        for _ in range(n):
            pi = min(0.95, max(0.05, rnd.gauss(0.45, 0.2)))
            pc = min(0.96, max(0.02, pi + rnd.gauss(0.02, 0.1)))
            filas.append((pi, pc, 1.0 if rnd.random() < verdadero(pi, pc) else 0.0))
        return filas

    def test_ajustar_recupera_los_parametros(self):
        real = {"a": -0.1, "b": 1.15, "c": 0.3}
        filas = self.sintetico(30000, lambda pi, pc: cal.calibrar(pc, pi, real, 0.999, 0.001))
        aj = cal.ajustar(filas)
        self.assertAlmostEqual(aj["a"], real["a"], delta=0.06)
        self.assertAlmostEqual(aj["b"], real["b"], delta=0.06)
        self.assertAlmostEqual(aj["c"], real["c"], delta=0.06)
        m = cal.metricas(filas, aj)
        self.assertLess(m["brier"]["calibrado"], m["brier"]["crudo"])

    def test_con_pocas_lineas_no_se_ajusta(self):
        self.assertIsNone(cal.ajustar(self.sintetico(cal.MIN_FILAS - 1, lambda pi, pc: pi)))
        self.assertIsNone(cal.ajustar([]))

    def test_ajustar_ignora_filas_incompletas_y_siempre_es_valida_y_monotona(self):
        filas = self.sintetico(6000, lambda pi, pc: 0.5)               # el modelo no sabe nada
        filas += [(None, 0.5, 1.0), (0.5, None, 0.0)]
        aj = cal.ajustar(filas)
        self.assertEqual(cal.limpiar(aj), aj)
        self.assertLessEqual(aj["c"], aj["b"])

    def test_vigente_lee_el_archivo_y_si_no_sirve_usa_el_defecto(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(cal.vigente(d), (cal.DEFECTO, "defecto"))
            with open(os.path.join(d, "calibrador.json"), "w") as fh:
                json.dump({"a": -0.2, "b": 1.1, "c": 0.4, "n": 9000}, fh)
            self.assertEqual(cal.vigente(d), ({"a": -0.2, "b": 1.1, "c": 0.4}, "resultados"))
            with open(os.path.join(d, "calibrador.json"), "w") as fh:
                fh.write("{roto")
            self.assertEqual(cal.vigente(d), (cal.DEFECTO, "defecto"))

    def test_p_crudo_se_reconstruye_desde_pe_y_pp(self):
        self.assertAlmostEqual(cal.p_crudo(0.6, 0.7), 0.30 * 0.6 + 0.70 * 0.7)
        self.assertEqual(cal.p_crudo(0.99, 0.99), act.P_MAX)
        self.assertIsNone(cal.p_crudo(None, 0.5))


class PasoCalibrado(unittest.TestCase):
    CTX = {"g1": {"p_blowout": 0.25, "spread": 3.0, "descanso": {"AAA": {"b2b": False, "tres_en_cuatro": False}}}}
    LADDER = {"betano": {18.5: 1.32, 20.5: 1.50, 22.5: 1.95, 25.5: 3.00}, "temp": [24, 26, 25, 27, 23, 25, 26, 24, 28, 22, 25, 26]}

    def grupo(self, cal_=None, **kw):
        f = fila(**kw)
        return act.construir_grupo(f, act.evaluar(f, self.CTX), self.LADDER, None, cal_)

    def test_edge_ev_y_cuota_justa_salen_de_la_p_calibrada(self):
        for s in self.grupo(cal.DEFECTO)["pasos"]:
            self.assertAlmostEqual(s["edge"], s["p"] - s["pi"], delta=0.0011)
            self.assertAlmostEqual(s["ev"], s["p"] * s["cu"] - 1, delta=0.0031)
            self.assertAlmostEqual(s["ju"], 1 / s["p"], delta=0.02)

    def test_p_calibrada_es_la_funcion_de_p_crudo_y_pi(self):
        for s in self.grupo(cal.DEFECTO)["pasos"]:
            crudo = cal.p_crudo(s["pe"], s["pp"])
            self.assertAlmostEqual(s["p"], cal.calibrar(crudo, s["pi"], cal.DEFECTO), delta=0.003)

    def test_la_calibracion_acerca_p_a_la_casa_y_baja_la_ventaja(self):
        sin, con = self.grupo(None)["pasos"], self.grupo(cal.DEFECTO)["pasos"]
        for a, b in zip(sin, con):
            self.assertLess(abs(b["p"] - b["pi"]), abs(a["p"] - a["pi"]) + 0.011)
        self.assertLess(max(abs(s["edge"]) for s in con), max(abs(s["edge"]) for s in sin))

    def test_sigue_monotona_y_con_techo(self):
        ps = [s["p"] for s in self.grupo(cal.DEFECTO)["pasos"]]
        self.assertEqual(ps, sorted(ps, reverse=True))
        self.assertLessEqual(max(ps), act.P_MAX)

    def test_el_semaforo_usa_la_p_calibrada(self):
        # verde exige p >= 0,60: con la p sin calibrar el jugador sólido es verde; con una calibración que tire hacia una
        # casa pesimista deja de serlo
        sin = self.grupo(None)
        self.assertEqual(next(s for s in sin["pasos"] if s["L"] == sin["rec"])["c"], "verde")
        pesimista = {"a": -0.6, "b": 1.0, "c": 0.0}
        con = self.grupo(cal.limpiar(dict(pesimista, a=-0.5)))
        self.assertTrue(all(s["c"] != "verde" or s["p"] >= 0.60 for s in con["pasos"]))
        self.assertTrue(all(s["c"] == "rojo" or s["p"] >= 0.55 for s in con["pasos"]))
        self.assertNotEqual([s["c"] for s in sin["pasos"]], [s["c"] for s in con["pasos"]])


class ColorSemaforo(unittest.TestCase):
    def test_reglas(self):
        c = act.color_semaforo
        self.assertEqual(c(0.62, [], 30, None, False), "verde")
        self.assertEqual(c(0.62, [], 30, None, True), "amarillo")             # tope (blowout alto, modelo básico, sin cuota)
        self.assertEqual(c(0.62, [], 23, None, False), "amarillo")            # menos de 24 minutos
        self.assertEqual(c(0.62, [], 30, "Probable", False), "amarillo")      # con estado de lesión (Probable) no es verde
        self.assertEqual(c(0.57, [], 30, None, False), "amarillo")
        self.assertEqual(c(0.549, [], 30, None, False), "rojo")
        self.assertEqual(c(0.90, ["lesión: Out"], 30, "Out", False), "rojo")  # una alerta dura gana siempre
        self.assertEqual(c(0.60, [], 24, None, False), "verde")


class LadoMenos(unittest.TestCase):
    CTX = PasoCalibrado.CTX

    def test_color_menos_unitario(self):
        e = lambda **kw: dict({"rojo_duro": False, "min": 32, "est": None, "mod": "completo"}, **kw)
        self.assertEqual(act.color_menos(e(), 0.64), "verde")
        self.assertEqual(act.color_menos(e(), 0.58), "amarillo")                      # p del paso opuesto no alcanza para verde
        self.assertEqual(act.color_menos(e(), 0.52), "rojo")
        self.assertEqual(act.color_menos(e(rojo_duro=True), 0.70), "rojo")   # alerta dura
        self.assertEqual(act.color_menos(e(est="Probable"), 0.70), "amarillo")        # con estado de lesión no es verde
        self.assertEqual(act.color_menos(e(min=22), 0.70), "amarillo")                # pocos minutos: no es verde
        self.assertEqual(act.color_menos(e(mod="basico"), 0.70), "amarillo")          # sin proyección del sitio: tope
        self.assertEqual(act.color_menos(e(), 0.60), "verde")
        self.assertEqual(act.color_menos(e(), 0.55), "amarillo")

    def test_menos_es_coherente_con_el_paso_del_mas(self):
        f = fila(linea=26.5, media=21.0, prob=0.25, pct_ult=0.1, pct_temp=0.2, pct_h2h=0.2,
                 casa={"nombre": "Betano", "mas": 2.6, "menos": 1.5, "prob": 0.38})
        e = act.evaluar(f, self.CTX)
        g = act.construir_grupo(f, e, None, None, cal.DEFECTO)
        pm = next(s for s in g["pasos"] if s["L"] == g["L"])
        self.assertAlmostEqual(g["menos"]["p"], 1 - pm["p"], delta=0.001)
        if g["menos"]["c"] == "verde":
            self.assertGreaterEqual(g["menos"]["p"], 0.60)
        if g["menos"]["c"] == "amarillo":
            self.assertGreaterEqual(g["menos"]["p"], 0.55)
        self.assertAlmostEqual(g["menos"]["ju"], 1 / g["menos"]["p"], delta=0.02)


class SinNaN(unittest.TestCase):
    CTX = PasoCalibrado.CTX
    NAN = float("nan")

    def test_finito(self):
        self.assertTrue(act._finito({"a": [1, 2.5, {"b": (3, None, "x")}]}))
        for malo in (self.NAN, float("inf"), [1, self.NAN], {"a": {"b": [float("-inf")]}}, (1, (2, self.NAN))):
            self.assertFalse(act._finito(malo), malo)

    def test_fila_con_nan_en_ult_se_ignora_ese_valor(self):
        e = act.evaluar(fila(ult=[25, self.NAN, 24, 26, 23, 25]), self.CTX)
        self.assertIsNotNone(e)
        self.assertTrue(act._finito(e))

    def test_fila_con_linea_o_media_no_finita_se_descarta(self):
        antes = act.DESCARTES["no_finito"]
        self.assertIsNone(act.evaluar(fila(linea=self.NAN), self.CTX))
        self.assertIsNone(act.evaluar(fila(media=self.NAN), self.CTX))
        self.assertIsNone(act.evaluar(fila(pct_ult=float("inf")), self.CTX))
        self.assertEqual(act.DESCARTES["no_finito"], antes + 2)        # la línea NaN se descarta sin contarla; las otras dos, contadas

    def test_linea_de_la_escalera_con_cuota_nan_se_descarta_y_el_resto_sale_finito(self):
        f = fila()
        e = act.evaluar(f, self.CTX)
        g = act.construir_grupo(f, e, {"betano": {18.5: 1.32, 22.5: self.NAN, 25.5: 3.0}}, None, cal.DEFECTO)
        self.assertIsNotNone(g)
        self.assertNotIn(22.5, [s["L"] for s in g["pasos"]])
        self.assertTrue(act._finito(g))
        json.dumps(g, allow_nan=False)

    def test_principal_con_nan_no_publica_el_grupo(self):
        f = fila(casa={"nombre": "Betano", "mas": self.NAN, "menos": 1.8, "prob": 0.4})
        self.assertIsNone(act.evaluar(f, self.CTX))                    # la cuota NaN ya descarta la fila entera
        # y si la cuota principal se rompe después de evaluar, el grupo tampoco se publica
        f = fila()
        e = act.evaluar(f, self.CTX)
        f["casa"] = {"nombre": "Betano", "mas": self.NAN, "menos": 1.8, "prob": 0.4}
        self.assertIsNone(act.construir_grupo(f, e, None, None, cal.DEFECTO))

    def test_a_texto_json_rechaza_nan(self):
        self.assertEqual(act.a_texto_json({"a": [1, 2.5], "b": "ñ"}), '{"a":[1,2.5],"b":"ñ"}')
        for malo in ({"x": self.NAN}, {"x": [float("inf")]}):
            with self.assertRaises(ValueError):
                act.a_texto_json(malo)


class Sanidad(unittest.TestCase):
    FECHA = "2026-12-03"

    def partidos(self, estados):
        return [{"gid": f"g{i}", "estado": e} for i, e in enumerate(estados)]

    def grupos(self, por_partido):
        return [{"gid": f"g{i}"} for i, n in enumerate(por_partido) for _ in range(n)]

    def base(self, estados, por_partido):
        return {"fecha": self.FECHA, "partidos": self.partidos(estados), "grupos": self.grupos(por_partido)}

    def test_todo_bien(self):
        b = self.base([1, 1, 1], [20, 20, 20])
        self.assertEqual(act.verificar_sanidad(self.FECHA, self.grupos([20, 19, 21]), self.partidos([1, 1, 1]), b, 100, 95, True), [])

    def test_grupos_menos_de_la_mitad_de_la_base(self):
        b = self.base([1, 1, 1], [20, 20, 20])
        pr = act.verificar_sanidad(self.FECHA, self.grupos([20, 4, 5]), self.partidos([1, 1, 1]), b, 0, 0, True)
        self.assertEqual(len(pr), 1)
        self.assertIn("29 jugador-mercado", pr[0])
        # justo la mitad todavía pasa
        self.assertEqual(act.verificar_sanidad(self.FECHA, self.grupos([10, 10, 10]), self.partidos([1, 1, 1]), b, 0, 0, True), [])

    def test_los_partidos_ya_empezados_no_cuentan(self):
        # el 2.º y el 3.º empezaron entre las dos corridas: que pierdan sus líneas es normal
        b = self.base([1, 1, 1], [20, 20, 20])
        self.assertEqual(act.verificar_sanidad(self.FECHA, self.grupos([20, 0, 0]), self.partidos([1, 2, 3]), b, 0, 0, True), [])
        # y si solo queda uno sin empezar, se compara solo ese
        pr = act.verificar_sanidad(self.FECHA, self.grupos([3, 0, 0]), self.partidos([1, 2, 3]), b, 0, 0, True)
        self.assertEqual(len(pr), 1)

    def test_base_chica_de_otro_dia_o_rota_no_compara(self):
        for b in (self.base([1], [10]), dict(self.base([1], [40]), fecha="2026-12-02"), {"fecha": self.FECHA}, None, [1]):
            self.assertEqual(act.verificar_sanidad(self.FECHA, self.grupos([1]), self.partidos([1]), b, 0, 0, True), [], b)

    def test_fichas_fallidas(self):
        args = (self.FECHA, self.grupos([5]), self.partidos([1]), None)
        self.assertEqual(act.verificar_sanidad(*args, 100, 70, True), [])                  # 30 % justo: todavía pasa
        pr = act.verificar_sanidad(*args, 100, 69, True)
        self.assertEqual(len(pr), 1)
        self.assertIn("31 de 100", pr[0])
        self.assertEqual(act.verificar_sanidad(*args, 5, 0, True), [])                     # muy pocas fichas: no hay estadística

    def test_hay_lineas_y_ningun_grupo(self):
        self.assertEqual(len(act.verificar_sanidad(self.FECHA, [], self.partidos([1]), None, 0, 0, True)), 1)
        self.assertEqual(act.verificar_sanidad(self.FECHA, [], [], None, 0, 0, False), [])  # día sin partidos: normal


class CorridaConValidacion(CrudoSintetico, unittest.TestCase):
    """main() completo sin red: hoy.json válido, version.json y los chequeos de sanidad que cortan la corrida."""

    def correr(self, cru, extra=(), salida=None):
        salida = salida or os.path.join(self.tmp.name, "salida")
        r = subprocess.run([sys.executable, "-I", act.__file__, "--repetir", cru, "--salida", salida, *extra],
                           capture_output=True, text=True, timeout=60)
        return r, salida

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cru = os.path.join(self.tmp.name, "crudo")

    def tearDown(self):
        self.tmp.cleanup()

    def test_hoy_json_es_json_estricto_y_version_json_lo_describe(self):
        self.crudo(self.cru)
        r, salida = self.correr(self.cru)
        self.assertEqual(r.returncode, 0, r.stderr)
        with open(os.path.join(salida, "hoy.json"), "rb") as fh:
            crudo = fh.read()
        for mal in (b"NaN", b"Infinity"):
            self.assertNotIn(mal, crudo)
        hoy = json.loads(crudo, parse_constant=lambda c: self.fail("constante no JSON: " + c))
        with open(os.path.join(salida, "version.json"), encoding="utf-8") as fh:
            ver = json.load(fh)
        self.assertEqual(set(ver), {"fecha", "generado_en", "completo_en", "modo", "bytes", "hash", "tg_bytes", "tg_hash"})
        self.assertEqual((ver["fecha"], ver["generado_en"], ver["completo_en"], ver["modo"]),
                         (hoy["fecha"], hoy["generado_en"], hoy["completo_en"], hoy["modo"]))
        self.assertEqual(ver["bytes"], len(crudo))
        self.assertEqual(ver["hash"], hashlib.sha256(crudo).hexdigest()[:16])
        with open(os.path.join(salida, "tg.json"), "rb") as fh:
            tg_crudo = fh.read()
        json.loads(tg_crudo, parse_constant=lambda c: self.fail("constante no JSON: " + c))
        self.assertEqual((ver["tg_bytes"], ver["tg_hash"]), (len(tg_crudo), hashlib.sha256(tg_crudo).hexdigest()[:16]))
        self.assertEqual(hoy["tg_hash"], ver["tg_hash"])
        self.assertLess(len(json.dumps(ver)), 300)
        self.assertEqual(sorted(os.listdir(salida)), ["historial", "hoy.json", "tg.json", "version.json"])
        self.assertEqual(hoy["modelo"]["calibracion"]["origen"], "defecto")
        self.assertEqual({k: hoy["modelo"]["calibracion"][k] for k in "abc"}, cal.DEFECTO)

    def test_usa_calibrador_json_si_esta_en_la_carpeta_de_salida(self):
        self.crudo(self.cru)
        r0, s0 = self.correr(self.cru, salida=os.path.join(self.tmp.name, "s0"))
        s1 = os.path.join(self.tmp.name, "s1")
        os.makedirs(s1)
        with open(os.path.join(s1, "calibrador.json"), "w") as fh:
            json.dump({"a": 0.0, "b": 1.0, "c": 1.0}, fh)          # identidad: p publicada = p crudo
        r1, _ = self.correr(self.cru, salida=s1)
        self.assertEqual((r0.returncode, r1.returncode), (0, 0), r0.stderr + r1.stderr)
        h0 = leer(os.path.join(s0, "hoy.json"))
        h1 = leer(os.path.join(s1, "hoy.json"))
        self.assertEqual(h1["modelo"]["calibracion"]["origen"], "resultados")
        for g in h1["grupos"]:
            for s in g["pasos"]:                                    # identidad: p = p crudo (se reconstruye de pe y pp)
                self.assertAlmostEqual(s["p"], cal.p_crudo(s["pe"], s["pp"]), delta=0.004)
        p0 = [s["p"] for g in h0["grupos"] for s in g["pasos"]]
        p1 = [s["p"] for g in h1["grupos"] for s in g["pasos"]]
        self.assertNotEqual(p0, p1)

    def test_nan_en_el_tablero_no_rompe_el_json(self):
        tab = self.tablero()
        tab["filas"][0]["ult"] = [24, float("nan"), 22, 25, 21, 19, 26, 23, 20, 24]    # un valor: se ignora
        tab["filas"][1]["media"] = float("nan")                                           # fila entera: se descarta
        self.crudo(self.cru, tablero=tab)
        r, salida = self.correr(self.cru)
        self.assertEqual(r.returncode, 0, r.stderr)
        hoy = leer(os.path.join(salida, "hoy.json"), parse_constant=lambda c: self.fail("constante no JSON: " + c))
        self.assertEqual({g["m"] for g in hoy["grupos"]}, {"pts", "fg3m"})
        self.assertTrue(any("descartados por traer NaN" in a for a in hoy["avisos"]), hoy["avisos"])

    def test_spread_nan_de_espn_queda_como_dato_faltante(self):
        self.crudo(self.cru, espn=self.espn(spread=float("nan")))
        r, salida = self.correr(self.cru)
        self.assertEqual(r.returncode, 0, r.stderr)
        hoy = leer(os.path.join(salida, "hoy.json"), parse_constant=lambda c: self.fail("constante no JSON: " + c))
        self.assertEqual(len(hoy["grupos"]), 3)
        self.assertIsNone(hoy["partidos"][0]["spread"])

    def test_nan_que_llega_hasta_el_final_corta_la_corrida_sin_escribir_nada(self):
        self.crudo(self.cru)
        original = act.a_texto_json
        r_msg = io.StringIO()
        with mock.patch.object(act, "a_texto_json", side_effect=lambda d: original(dict(d, raro=float("nan")))), \
                contextlib.redirect_stderr(r_msg), contextlib.redirect_stdout(io.StringIO()), \
                mock.patch.object(sys, "argv", ["actualizar.py", "--repetir", self.cru, "--salida", os.path.join(self.tmp.name, "s")]):
            previo = dict(act.CRUDO)
            try:
                with self.assertRaises(SystemExit) as cm:
                    act.main()
            finally:
                act.CRUDO.clear(); act.CRUDO.update(previo)
        self.assertEqual(cm.exception.code, act.EXIT_SANIDAD)
        self.assertIn("no es un JSON válido", r_msg.getvalue())
        self.assertFalse(os.path.exists(os.path.join(self.tmp.name, "s", "hoy.json")))
        self.assertFalse(os.path.exists(os.path.join(self.tmp.name, "s", "historial")))

    def test_sin_cuotas_de_betano_se_publica_sin_grupos(self):
        """Antes de que Betano publique sus líneas no hay grupos: es normal y no tiene que cortar la corrida."""
        tab = self.tablero()
        for f in tab["filas"]:
            f["casa"] = None
        self.crudo(self.cru, tablero=tab, ficha=False)
        r, salida = self.correr(self.cru)
        self.assertEqual(r.returncode, 0, r.stderr)
        hoy = leer(os.path.join(salida, "hoy.json"))
        self.assertEqual((hoy["grupos"], len(hoy["partidos"])), ([], 1))

    def test_fichas_fallidas_no_publican(self):
        # 3 jugador-mercado con ficha (pts, pra, fg3m del mismo jugador son 3 objetivos); sin copia de la ficha, las 3 fallan
        tab = self.tablero()
        base = tab["filas"][0]
        for i in range(10):                                      # 10 fichas más, ninguna en la copia
            tab["filas"].append(dict(base, id=100 + i, nombre=f"J{i}"))
        self.crudo(self.cru, tablero=tab, ficha=True)
        r, salida = self.correr(self.cru)
        self.assertEqual(r.returncode, act.EXIT_SANIDAD, r.stderr)
        self.assertIn("fichas", r.stderr)
        self.assertEqual(os.listdir(salida) if os.path.exists(salida) else [], [])

    def test_base_de_referencia_con_muchos_mas_grupos_no_publica(self):
        self.crudo(self.cru)
        r0, s0 = self.correr(self.cru, salida=os.path.join(self.tmp.name, "s0"))
        self.assertEqual(r0.returncode, 0, r0.stderr)
        base = leer(os.path.join(s0, "hoy.json"))
        base["grupos"] = [dict(base["grupos"][0], id=1000 + i) for i in range(60)]    # la base tenía 60 grupos del mismo partido
        ruta = os.path.join(self.tmp.name, "base_grande.json")
        with open(ruta, "w", encoding="utf-8") as fh:
            json.dump(base, fh)
        r, salida = self.correr(self.cru, ("--base", ruta), salida=os.path.join(self.tmp.name, "s1"))
        self.assertEqual(r.returncode, act.EXIT_SANIDAD, r.stderr)
        self.assertIn("base previa", r.stderr)
        self.assertFalse(os.path.exists(os.path.join(salida, "hoy.json")))
        # con una base ilegible, el chequeo se omite y la corrida sigue
        r2, s2 = self.correr(self.cru, ("--base", os.path.join(self.tmp.name, "no_existe.json")), salida=os.path.join(self.tmp.name, "s2"))
        self.assertEqual(r2.returncode, 0, r2.stderr)

    def test_no_pisa_un_hoy_json_anterior_si_la_corrida_falla(self):
        self.crudo(self.cru)
        r0, salida = self.correr(self.cru)
        antes = leer_bytes(os.path.join(salida, "hoy.json"))
        base = json.loads(antes)
        base["grupos"] = [dict(base["grupos"][0], id=2000 + i) for i in range(60)]
        ruta = os.path.join(self.tmp.name, "base_grande.json")
        with open(ruta, "w", encoding="utf-8") as fh:
            json.dump(base, fh)
        r, _ = self.correr(self.cru, ("--base", ruta), salida=salida)
        self.assertEqual(r.returncode, act.EXIT_SANIDAD)
        self.assertEqual(leer_bytes(os.path.join(salida, "hoy.json")), antes)


class HistorialLiviano(unittest.TestCase):
    FOTO = {"fecha": "2026-12-01", "generado_en": "x",
            "lineas": [{"id": 1, "j": "A", "eq": "AAA", "gid": "g1", "m": "pts", "per": None, "L": 20.5, "mu": 22, "sd": 4,
                        "cu_mas": 1.8, "cu_menos": 1.9, "p": 0.7, "pk": 0.5, "c": "verde"},
                       {"id": 2, "j": "B", "eq": "BBB", "gid": "g1", "m": "reb", "per": None, "L": 7.5, "mu": 8, "sd": 3,
                        "cu_mas": 1.8, "cu_menos": 1.9, "p": 0.55, "pk": 0.5, "c": "amarillo"},
                       {"id": 3, "j": "C", "eq": "CCC", "gid": "g2", "m": "ast", "per": None, "L": 5.5, "mu": 5, "sd": 2,
                        "cu_mas": 1.8, "cu_menos": 1.9, "p": 0.3, "pk": 0.5, "c": "rojo"},
                       {"id": 4, "j": "D", "eq": "DDD", "gid": "g2", "m": "pts", "per": "1q", "L": 5.5, "p": 0.8, "c": "verde"}],
            "escalera": [{"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 18.5, "cu": 1.3, "p": 0.8, "c": "verde"}] * 50,
            "sugeridas": [{"id": "segura", "nombre": "Segura", "n": 2, "T": 1.99, "cuota": 2.1, "p": 0.5,
                           "legs": [{"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 18.5, "cu": 1.3, "p": 0.8},
                                    {"id": 2, "gid": "g1", "m": "reb", "per": None, "L": 5.5, "cu": 1.4, "p": 0.8}]}]}

    def test_foto_liviana_trae_lo_que_usa_resultados_js(self):
        lite = res.foto_liviana(self.FOTO)
        self.assertEqual(lite["fecha"], "2026-12-01")
        self.assertNotIn("escalera", lite)
        self.assertEqual(lite["sugeridas"], self.FOTO["sugeridas"])
        verdes = [x for x in lite["lineas"] if x.get("c") == "verde"]
        self.assertEqual([x["id"] for x in verdes], [1])                    # la verde de un período (id 4) no cuenta, como en la página
        self.assertEqual(set(verdes[0]), set(res.CLAVES_LINEA_LITE))
        self.assertNotIn("mu", verdes[0])
        # el nombre del jugador de una pata sugerida que no es verde viaja igual (y sin «c», para no contar como verde)
        self.assertIn({"id": 2, "j": "B", "eq": "BBB", "gid": "g1"}, lite["lineas"])
        self.assertNotIn(3, [x["id"] for x in lite["lineas"]])
        self.assertLess(len(json.dumps(lite)), len(json.dumps(self.FOTO)) / 5)

    def test_la_foto_liviana_del_fixture_de_la_pagina_esta_al_dia(self):
        """tests/e2e.js sirve esta foto liviana al abrir un día de Resultados: tiene que ser la que genera el script."""
        d = os.path.join(AQUI, "fixtures", "historial")
        completa, liviana = leer(os.path.join(d, "2026-11-12.json")), leer(os.path.join(d, "2026-11-12.lite.json"))
        self.assertEqual(liviana, res.foto_liviana(completa))

    def test_foto_sin_sugeridas(self):
        lite = res.foto_liviana({k: v for k, v in self.FOTO.items() if k != "sugeridas"})
        self.assertNotIn("sugeridas", lite)

    def test_la_foto_liviana_lleva_el_top(self):
        self.assertNotIn("top", res.foto_liviana(self.FOTO))
        top = {"l10": [{"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 9.5, "cu": 1.5, "p": 0.7, "pi": 0.65, "h": 0.9, "n": 10}], "l15": [], "l20": []}
        lite = res.foto_liviana(dict(self.FOTO, top={"l10": [dict(top["l10"][0], id=3)], "l15": [], "l20": []}))
        self.assertIn(3, [x["id"] for x in lite["lineas"]])             # el nombre de quien está en el top viaja aunque no sea verde
        self.assertEqual(res.foto_liviana(dict(self.FOTO, top=top))["top"], top)

    def test_generar_livianas_escribe_solo_si_cambia(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "2026-12-01.json"), "w", encoding="utf-8") as fh:
                json.dump(self.FOTO, fh)
            self.assertEqual(res.generar_livianas(d), 1)
            self.assertEqual(sorted(os.listdir(d)), ["2026-12-01.json", "2026-12-01.lite.json"])
            self.assertEqual(res.generar_livianas(d), 0)                   # sin cambios no reescribe (ni toca las .lite)
            with open(os.path.join(d, "2026-12-01.lite.json"), encoding="utf-8") as fh:
                self.assertEqual(json.load(fh), res.foto_liviana(self.FOTO))


class CalibracionDeResultados(unittest.TestCase):
    """El bloque «calibrador» de calibracion.json y la escritura de calibrador.json."""

    def dias(self, n_dias, por_dia, semilla=3):
        rnd = random.Random(semilla)
        out = []
        for d in range(n_dias):
            fecha = f"2026-12-{d + 1:02d}"
            esc, jug = [], {}
            for i in range(por_dia):
                pi = min(0.92, max(0.06, rnd.gauss(0.45, 0.2)))
                pe = min(0.95, max(0.03, pi + rnd.gauss(0.03, 0.1)))
                pp = min(0.95, max(0.03, pi + rnd.gauss(0.03, 0.1)))
                pc = cal.p_crudo(pe, pp)
                gano = rnd.random() < cal.calibrar(pc, pi, {"a": -0.05, "b": 1.1, "c": 0.2}, 0.999, 0.001)
                jid = d * 100000 + i
                esc.append({"id": jid, "gid": "g", "m": "pts", "per": None, "L": 10.5, "cu": 1.9, "p": round(pc, 3), "pi": round(pi, 3),
                            "pe": round(pe, 3), "pp": round(pp, 3), "c": "rojo"})
                jug[str(jid)] = {"min": 30.0, "pts": 12 if gano else 9}
            res_dia = {"partidos": {"g": {"estado": 3, "box": True}}, "jugadores": jug, "completo": True}
            out.append((fecha, {"fecha": fecha, "lineas": [], "escalera": esc}, res_dia))
        return out

    def test_bloque_con_pocos_datos_usa_los_valores_por_defecto(self):
        c = res.calibracion(self.dias(3, 100))
        cb = c["calibrador"]
        self.assertEqual(cb["origen"], "defecto")
        self.assertEqual((cb["a"], cb["b"], cb["c"]), (round(cal.DEFECTO["a"], 4), round(cal.DEFECTO["b"], 4), round(cal.DEFECTO["c"], 4)))
        self.assertEqual(cb["n"], 300)
        self.assertNotIn("fuera_de_muestra", cb)                           # menos de 6 días

    def test_bloque_con_muchos_datos_mejora_el_brier_dentro_y_fuera_de_muestra(self):
        c = res.calibracion(self.dias(12, 700))
        cb = c["calibrador"]
        self.assertEqual(cb["origen"], "resultados")
        self.assertEqual(cb["n"], 8400)
        b = cb["dentro_de_muestra"]["brier"]
        self.assertLess(b["calibrado"], b["crudo"])
        f = cb["fuera_de_muestra"]
        self.assertLess(f["brier"]["calibrado"], f["brier"]["crudo"])
        self.assertEqual(f["corte"], "2026-12-09")
        self.assertGreater(f["entrenado_con"], 5000)
        json.dumps(c, allow_nan=False)
        # lo que se escribe en calibrador.json lo acepta el pipeline
        self.assertIsNotNone(cal.limpiar({k: cb[k] for k in "abc"}))

    def test_el_resto_de_calibracion_json_no_cambia(self):
        c = res.calibracion(self.dias(2, 50))
        for k in ("actualizado", "dias", "lineas", "escalera", "sugeridas"):
            self.assertIn(k, c)
        self.assertEqual(c["escalera"]["por_color"]["rojo"]["n"], 100)


if __name__ == "__main__":
    unittest.main()
