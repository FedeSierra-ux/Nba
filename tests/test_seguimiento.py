"""Pruebas del seguimiento de apuestas ficticias (scripts/seguimiento.py), sin red.
Ejecutar: python3 -m unittest discover -s tests -v"""
import datetime as dt, importlib.util, json, os, re, subprocess, sys, tempfile, unittest

RAIZ = os.path.join(os.path.dirname(__file__), "..")
RUTA = os.path.join(RAIZ, "scripts", "seguimiento.py")
spec = importlib.util.spec_from_file_location("seguimiento", RUTA)
seg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seg)

AHORA = dt.datetime(2026, 12, 30, 12, 0, tzinfo=dt.timezone.utc)
D1, D2, D3 = "2026-12-29", "2026-12-30", "2026-12-31"


def leer_json(ruta):
    with open(ruta, encoding="utf-8") as f:
        return json.load(f)


def st(**kw):
    base = {"min": 30.0, "pts": 20, "reb": 8, "ast": 5, "fg3m": 2, "stl": 1, "blk": 0, "tov": 3, "fgm": 8, "fga": 16, "fta": 4, "ftm": 2, "pf": 2}
    base.update(kw)
    return base


def simple(i, m, L, lado, cu, stake, gid=None, p=0.7):
    return {"id": i, "j": f"Jugador {i}", "eq": "AAA", "gid": gid or f"g{i}", "m": m, "per": None, "L": L, "lado": lado, "cu": cu, "p": p, "pi": None, "stake": stake}


def foto(simples, combinadas=(), sugeridas=(), lista_sugeridas=None, lineas=None):
    f = {"fecha": D1, "lineas": lineas or [], "escalera": [],
         "seg": {"v": 1, "regla": 1, "simples": list(simples), "combinadas": list(combinadas), "sugeridas": list(sugeridas)}}
    if lista_sugeridas is not None:
        f["sugeridas"] = lista_sugeridas
    return f


def resultados(jugadores, finales=("g1", "g2", "g3", "g4", "g5"), sin_terminar=()):
    partidos = {g: {"estado": 3, "local": "LOC", "visita": "VIS", "pts_local": 100, "pts_visita": 90, "box": True} for g in finales}
    partidos.update({g: {"estado": 2, "local": "LOC", "visita": "VIS", "pts_local": 0, "pts_visita": 0} for g in sin_terminar})
    return {"fecha": D1, "completo": not sin_terminar, "partidos": partidos, "jugadores": {str(k): v for k, v in jugadores.items()}}


CINCO = [simple(1, "stl", 1.5, "menos", 1.40, 2), simple(2, "blk", 0.5, "menos", 1.50, 3), simple(3, "pts", 9.5, "mas", 1.45, 1),
         simple(4, "tov", 2.5, "menos", 1.44, 2), simple(5, "reb", 6.0, "mas", 1.60, 2)]
COMBOS = [{"id": "doble", "n": 2, "stake": 2, "cuota": 2.1, "p": 0.49}, {"id": "triple", "n": 3, "stake": 1, "cuota": 3.045, "p": 0.34},
          {"id": "cinco", "n": 5, "stake": 0.5, "cuota": 7.016, "p": 0.17}]


class CalificarPata(unittest.TestCase):
    def test_menos_es_el_espejo_del_mas(self):
        rs = resultados({1: st(stl=1), 2: st(stl=2)})
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "stl", "L": 1.5, "lado": "menos"}, rs), ("ganada", 1))
        self.assertEqual(seg.calificar_pata({"id": 2, "gid": "g1", "m": "stl", "L": 1.5, "lado": "menos"}, rs), ("perdida", 2))
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "stl", "L": 0.5, "lado": "mas"}, rs), ("ganada", 1))
        self.assertEqual(seg.calificar_pata({"id": 2, "gid": "g1", "m": "pra", "L": 40.5, "lado": "menos"}, rs), ("ganada", 33))

    def test_empate_no_jugo_y_partido_sin_terminar(self):
        rs = resultados({1: st(reb=6), 2: st(min=0)}, finales=("g1",), sin_terminar=("g2",))
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "reb", "L": 6.0, "lado": "menos"}, rs), ("anulada", 6))    # empate: se ve el valor
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "reb", "L": 6.0, "lado": "mas"}, rs), ("anulada", 6))
        self.assertEqual(seg.calificar_pata({"id": 2, "gid": "g1", "m": "reb", "L": 6.5, "lado": "menos"}, rs), ("anulada", None))  # no jugó
        self.assertEqual(seg.calificar_pata({"id": 9, "gid": "g1", "m": "reb", "L": 6.5, "lado": "menos"}, rs), (None, None))        # no figura en el box score
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g2", "m": "reb", "L": 6.5, "lado": "menos"}, rs), (None, None))        # partido en juego
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "reb", "L": 6.5, "lado": "menos"}, None), (None, None))      # día sin resultados

    def test_neto(self):
        self.assertAlmostEqual(seg.neto_de("ganada", 2, 1.45), 0.9)
        self.assertEqual(seg.neto_de("perdida", 2, 1.45), -2)
        self.assertEqual(seg.neto_de("anulada", 2, 1.0), 0.0)
        self.assertIsNone(seg.neto_de(None, 2, None))


class Armar(unittest.TestCase):
    def dia(self):
        # 1 gana (1 robo), 2 pierde (1 tapón con «menos de 0,5»), 3 gana (20 pts), 4 gana (2 pérdidas), 5 empata en 6 rebotes (anulada)
        rs = resultados({1: st(stl=1), 2: st(blk=1), 3: st(pts=20), 4: st(tov=2), 5: st(reb=6)})
        return seg.armar([(D1, foto(CINCO, COMBOS), rs)], AHORA)

    def test_simples_del_dia(self):
        d = self.dia()
        self.assertEqual([d["v"], d["desde"], d["banco_inicial"], d["regla"], d["generado_en"]], [1, seg.DESDE, 100.0, 1, "2026-12-30T12:00:00Z"])
        dia = d["dias"][0]
        self.assertEqual(dia["estado"], "cerrado")
        ap = dia["simples"]["apuestas"]
        self.assertEqual([a["res"] for a in ap], ["ganada", "perdida", "ganada", "ganada", "anulada"])
        self.assertEqual([a["neto"] for a in ap], [0.8, -3, 0.45, 0.88, 0.0])
        self.assertEqual([a["valor"] for a in ap], [1, 1, 20, 2, 6])
        self.assertEqual(ap[0]["partido"], "VIS @ LOC")
        self.assertEqual(dia["simples"]["apostado"], 8.0)              # la anulada (2 u) no cuenta como apostada
        self.assertEqual(dia["simples"]["neto"], -0.87)
        self.assertEqual(dia["simples"]["banco"], 99.13)
        t = d["tableros"]["simples"]
        self.assertEqual([t["apuestas"], t["ganadas"], t["perdidas"], t["anuladas"], t["pendientes"]], [5, 3, 1, 1, 0])
        self.assertEqual([t["apostado"], t["neto"], t["banco"], t["banco_min"], t["caida_max"]], [8.0, -0.87, 99.13, 99.13, 0.87])
        self.assertAlmostEqual(t["rendimiento"], -0.87 / 8, delta=1e-4)
        self.assertEqual(t["acierto"], 0.75)
        self.assertEqual(t["cuota_media"], round((1.40 + 1.50 + 1.45 + 1.44) / 4, 3))
        self.assertEqual(t["equilibrio"], round(1 / ((1.40 + 1.50 + 1.45 + 1.44) / 4), 4))
        self.assertEqual(t["stake_medio"], 2.0)
        self.assertEqual([t["dias"], t["dias_positivos"]], [1, 0])
        self.assertEqual(t["rendimiento_plano"], round((0.40 - 1 + 0.45 + 0.44) / 4, 4))
        self.assertEqual(t["por_stake"], {"1": {"n": 1, "ganadas": 1, "apostado": 1.0, "neto": 0.45}, "2": {"n": 2, "ganadas": 2, "apostado": 4.0, "neto": 1.68},
                                          "3": {"n": 1, "ganadas": 0, "apostado": 3.0, "neto": -3.0}})
        self.assertEqual(t["por_tipo"]["menos"], {"n": 3, "ganadas": 2, "apostado": 7.0, "neto": -1.32})
        self.assertEqual(t["por_tipo"]["mas"], {"n": 1, "ganadas": 1, "apostado": 1.0, "neto": 0.45})
        self.assertIsNone(t["error"], "con un solo día no hay error que estimar: el error se calcula entre días")

    def test_combinadas_con_las_simples(self):
        d = self.dia()
        cs = d["dias"][0]["combinadas"]["apuestas"]
        self.assertEqual([(c["id"], c["nombre"], c["res"], len(c["legs"])) for c in cs], [("doble", "Doble", "perdida", 2), ("triple", "Triple", "perdida", 3),
                                                                                    ("cinco", "Las cinco", "perdida", 5)])
        self.assertEqual([c["neto"] for c in cs], [-2, -1, -0.5])
        self.assertEqual(cs[0]["cuota"], 2.1)
        self.assertEqual(d["tableros"]["combinadas"]["neto"], -3.5)
        self.assertEqual(d["tableros"]["combinadas"]["por_tipo"]["doble"], {"n": 1, "ganadas": 0, "apostado": 2.0, "neto": -2.0})
        # si la segunda también gana: la doble y la triple cobran; en «las cinco» la pata anulada sale de la cuenta
        rs = resultados({1: st(stl=1), 2: st(blk=0), 3: st(pts=20), 4: st(tov=2), 5: st(reb=6)})
        d2 = seg.armar([(D1, foto(CINCO, COMBOS), rs)], AHORA)
        cs = d2["dias"][0]["combinadas"]["apuestas"]
        self.assertEqual([c["res"] for c in cs], ["ganada", "ganada", "ganada"])
        self.assertEqual(cs[0]["neto"], round(2 * (1.40 * 1.50 - 1), 2))
        self.assertEqual(cs[2]["pago"], round(1.40 * 1.50 * 1.45 * 1.44, 3))
        self.assertEqual(cs[2]["cuota"], round(1.40 * 1.50 * 1.45 * 1.44 * 1.60, 3))
        t = d2["tableros"]["combinadas"]
        self.assertEqual([t["ganadas"], t["perdidas"], t["acierto"]], [3, 0, 1.0])
        self.assertEqual(t["banco"], round(100 + cs[0]["neto"] + cs[1]["neto"] + cs[2]["neto"], 2))

    def test_sugeridas_una_por_nivel_con_los_nombres_de_la_foto(self):
        lista = [{"id": "intermedia", "nombre": "Intermedia", "n": 2, "cuota": 2.1, "p": 0.45,
                  "legs": [{"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 9.5, "cu": 1.4, "p": 0.7}, {"id": 2, "gid": "g2", "m": "reb", "per": None, "L": 5.5, "cu": 1.5, "p": 0.65}]},
                 {"id": "intermedia", "nombre": "Intermedia", "n": 2, "legs": []},
                 {"id": "sonadora", "nombre": "Soñadora", "n": 2, "cuota": 4, "p": 0.2,
                  "legs": [{"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 25.5, "cu": 2.0, "p": 0.5}, {"id": 2, "gid": "g2", "m": "reb", "per": None, "L": 5.5, "cu": 2.0, "p": 0.5}]}]
        f = foto(CINCO[:1], sugeridas=[{"i": 0, "id": "intermedia", "stake": 1}, {"i": 2, "id": "sonadora", "stake": 0.5}, {"i": 1, "id": "segura", "stake": 2},
                                        {"i": 9, "id": "segura", "stake": 2}], lista_sugeridas=lista,
                 lineas=[{"id": 1, "j": "Uno Primero", "eq": "AAA", "gid": "g1"}, {"id": 2, "j": "Dos Segundo", "eq": "BBB", "gid": "g2"}])
        d = seg.armar([(D1, f, resultados({1: st(pts=20), 2: st(reb=8)}))], AHORA)
        ss = d["dias"][0]["sugeridas"]["apuestas"]
        self.assertEqual([(s["id"], s["nombre"], s["stake"], s["res"]) for s in ss], [("intermedia", "Intermedia", 1, "ganada"), ("sonadora", "Soñadora", 0.5, "perdida")])
        self.assertEqual([x["j"] for x in ss[0]["legs"]], ["Uno Primero", "Dos Segundo"])
        self.assertEqual([x["lado"] for x in ss[0]["legs"]], ["mas", "mas"])
        self.assertEqual(ss[0]["neto"], 1.1)
        self.assertEqual(d["tableros"]["sugeridas"]["neto"], 0.6)

    def test_pendiente_parcial_y_cerrado(self):
        f = foto(CINCO, COMBOS)
        sin = seg.armar([(D1, f, None)], AHORA)
        self.assertEqual(sin["dias"][0]["estado"], "pendiente")
        self.assertEqual(sin["tableros"]["simples"]["pendientes"], 5)
        self.assertEqual([sin["tableros"]["simples"]["apuestas"], sin["tableros"]["simples"]["rendimiento"], sin["tableros"]["simples"]["banco"]], [0, None, 100.0])
        self.assertIsNone(sin["dias"][0]["simples"]["apuestas"][0]["neto"])
        self.assertEqual(sin["dias"][0]["simples"]["apuestas"][0]["partido"], None)
        rs = resultados({1: st(stl=1), 2: st(blk=1)}, finales=("g1", "g2"), sin_terminar=("g3", "g4", "g5"))
        par = seg.armar([(D1, f, rs)], AHORA)
        self.assertEqual(par["dias"][0]["estado"], "parcial")
        self.assertEqual([a["res"] for a in par["dias"][0]["simples"]["apuestas"]], ["ganada", "perdida", None, None, None])
        # una combinada con una pata perdida ya está perdida aunque falten partidos
        self.assertEqual([c["res"] for c in par["dias"][0]["combinadas"]["apuestas"]], ["perdida", "perdida", "perdida"])
        self.assertEqual(par["tableros"]["simples"]["dias"], 1)

    def test_varios_dias_banco_caida_y_orden(self):
        f1, f2, f3 = foto([simple(1, "stl", 1.5, "menos", 1.5, 2)]), foto([simple(1, "stl", 1.5, "menos", 1.5, 3)]), foto([simple(1, "stl", 1.5, "menos", 2.0, 1)])
        gana, pierde = resultados({1: st(stl=0)}), resultados({1: st(stl=3)})
        d = seg.armar([(D3, f3, gana), (D1, f1, gana), (D2, f2, pierde), ("2026-12-28", f1, gana)], AHORA)
        self.assertEqual([x["fecha"] for x in d["dias"]], [D1, D2, D3], "en orden y sin los días anteriores al comienzo")
        self.assertEqual([x["simples"]["banco"] for x in d["dias"]], [101.0, 98.0, 99.0])
        t = d["tableros"]["simples"]
        self.assertEqual([t["banco"], t["banco_min"], t["caida_max"], t["dias"], t["dias_positivos"]], [99.0, 98.0, 3.0, 3, 2])
        self.assertEqual(t["neto"], -1.0)

    def test_el_error_del_rendimiento_agrupa_por_dia(self):
        """La doble, la triple y «las cinco» de un día comparten patas: se ganan y se pierden juntas. El error tiene que salir de la
        variación entre días, no de contar cada combinada como una apuesta independiente."""
        gana = resultados({1: st(stl=0), 2: st(blk=0), 3: st(pts=20), 4: st(tov=1), 5: st(reb=9)})
        pierde = resultados({1: st(stl=3), 2: st(blk=0), 3: st(pts=20), 4: st(tov=1), 5: st(reb=9)})
        d = seg.armar([(D1, foto(CINCO, COMBOS), gana), (D2, foto(CINCO, COMBOS), pierde), (D3, foto(CINCO, COMBOS), gana)], AHORA)
        t = d["tableros"]["combinadas"]
        netos = [x["combinadas"]["neto"] for x in d["dias"]]
        apostado = [x["combinadas"]["apostado"] for x in d["dias"]]
        self.assertEqual(apostado, [3.5, 3.5, 3.5])
        rend = sum(netos) / sum(apostado)
        esperado = (sum((n - rend * a) ** 2 for n, a in zip(netos, apostado)) * 3 / 2) ** 0.5 / sum(apostado)
        self.assertAlmostEqual(t["error"], esperado, places=3)
        # contando las 9 combinadas como independientes el error saldría bastante más chico
        filas = [(c["stake"], c["neto"]) for x in d["dias"] for c in x["combinadas"]["apuestas"]]
        ingenuo = (sum((n - rend * s) ** 2 for s, n in filas) * 9 / 8) ** 0.5 / sum(apostado)
        self.assertGreater(t["error"], ingenuo * 1.2)

    def test_dobles_convertidos_se_corrigen_restando_los_triples(self):
        rs = resultados({1: st(fgm=8, fg3m=2), 2: st(fgm=1, fg3m=3)})
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "fg2m", "L": 5.5, "lado": "mas"}, rs), ("ganada", 6))
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "fg2m", "L": 6.5, "lado": "mas"}, rs), ("perdida", 6))
        self.assertEqual(seg.calificar_pata({"id": 2, "gid": "g1", "m": "fg2m", "L": 0.5, "lado": "mas"}, rs), (None, None), "dato imposible: no se inventa")
        self.assertEqual(seg.calificar_pata({"id": 1, "gid": "g1", "m": "fg3a", "L": 0.5, "lado": "mas"}, rs), (None, None))
        lista = [{"id": "sonadora", "p": 0.2, "legs": [{"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 9.5, "cu": 2.0, "p": 0.5},
                                                       {"id": 1, "gid": "g1", "m": "fg2m", "per": None, "L": 5.5, "cu": 2.0, "p": 0.5}]}]
        d = seg.armar([(D1, foto(CINCO[:1], sugeridas=[{"i": 0, "id": "sonadora", "stake": 0.5}], lista_sugeridas=lista), rs)], AHORA)
        s = d["dias"][0]["sugeridas"]["apuestas"][0]
        self.assertEqual([s["res"], s["neto"], d["dias"][0]["estado"]], ["ganada", 1.5, "cerrado"])

    def test_igual_que_resultados_py_en_los_mercados_del_box_score(self):
        """calificar_pata tiene su propia cuenta (por los «menos» y los derivados): para los «más» tiene que dar lo mismo que resultados.py."""
        rs = resultados({1: st(), 2: st(min=0), 3: st(reb=6)}, finales=("g1",), sin_terminar=("g2",))
        for m in ["pts", "reb", "ast", "pra", "pr", "pa", "ra", "fg3m", "stl", "blk", "tov", "fgm", "fga", "fta", "ftm", "pf", "fg3a", "xx"]:
            for i in (1, 2, 3, 9):
                for gid in ("g1", "g2", "g9"):
                    for L in (0.5, 2.0, 6.0, 6.5, 20.0, 33.5):
                        x = {"id": i, "gid": gid, "m": m, "per": None, "L": L, "lado": "mas"}
                        self.assertEqual(seg.calificar_pata(x, rs)[0], seg.res.calificar_entrada(x, rs), (m, i, gid, L))

    def test_lo_que_sigue_sin_resultado_a_la_semana_se_anula(self):
        f = foto(CINCO, COMBOS)
        rs = resultados({1: st(stl=1), 2: st(blk=0)}, finales=("g1", "g2"), sin_terminar=("g3", "g4", "g5"))    # tres partidos que nunca se jugaron
        antes = seg.armar([(D1, f, rs)], dt.datetime(2027, 1, 4, 12, 0, tzinfo=dt.timezone.utc))
        self.assertEqual([antes["dias"][0]["estado"], antes["tableros"]["simples"]["pendientes"]], ["parcial", 3])
        d = seg.armar([(D1, f, rs)], dt.datetime(2027, 1, 5, 12, 0, tzinfo=dt.timezone.utc))
        self.assertEqual(d["dias_espera"], 7)
        ss = d["dias"][0]["simples"]["apuestas"]
        self.assertEqual([(a["res"], a.get("vencida")) for a in ss], [("ganada", None), ("ganada", None), ("anulada", 1), ("anulada", 1), ("anulada", 1)])
        t = d["tableros"]["simples"]
        self.assertEqual([t["apuestas"], t["ganadas"], t["anuladas"], t["pendientes"], t["apostado"], d["dias"][0]["estado"]], [5, 2, 3, 0, 5.0, "cerrado"])
        cs = d["dias"][0]["combinadas"]["apuestas"]
        self.assertEqual([c["res"] for c in cs], ["ganada", "ganada", "ganada"], "las patas vencidas salen de la cuenta y la combinada se paga con las que quedan")
        self.assertEqual([c["pago"] for c in cs], [2.1, 2.1, 2.1])
        # un día entero sin resultados también se cierra: todo anulado, banco intacto
        nada = seg.armar([(D1, f, None)], dt.datetime(2027, 1, 5, 12, 0, tzinfo=dt.timezone.utc))
        self.assertEqual([nada["dias"][0]["estado"], nada["tableros"]["simples"]["anuladas"], nada["tableros"]["simples"]["banco"]], ["cerrado", 5, 100.0])

    def test_un_dia_roto_se_saltea_sin_tocar_a_los_demas(self):
        bueno = foto([simple(1, "stl", 1.5, "menos", 1.5, 2)])
        gana = resultados({1: st(stl=0)})
        limpio = seg.armar([(D1, bueno, gana), (D3, bueno, gana)], AHORA)
        nan = float("nan")
        rotos = [
            (dict(bueno, lineas="x"), gana), (dict(bueno, lineas=[{"id": [1], "j": "x"}, {"id": {"a": 1}}]), gana), (dict(bueno, escalera=[{"gid": "g1"}, 7, None]), gana),
            (dict(bueno, escalera="x", sugeridas={"a": 1}), gana),
            (foto([simple(1, "stl", 1.5, "menos", 1.5, 2)], [{"id": None, "n": 1, "stake": 1}, {"id": "doble", "n": 1, "stake": 1}], "x"), gana),
            (foto([simple(1, "stl", 1.5, "menos", 1e200, 2)]), gana), (foto([dict(simple(1, "stl", 1.5, "menos", 1.5, 2), id=[1])]), gana),
            (foto([dict(simple(1, "stl", 1.5, "menos", 1.5, 2), gid={"x": 1})]), gana), (dict(bueno, seg=dict(bueno["seg"], regla=nan, combinadas="x", sugeridas=7)), gana),
            (bueno, {"partidos": "x", "jugadores": []}), (bueno, {"partidos": {"g1": 7}, "jugadores": {"1": "x"}}), (bueno, "x"), (bueno, [1]),
            (bueno, resultados({1: st(min="30")})), (bueno, resultados({1: st(stl=nan)})), (bueno, resultados({1: st(stl="2")})), (bueno, resultados({1: st(stl=None)})),
            (bueno, {"partidos": {"g1": {"estado": 3, "local": 7, "visita": None}}, "jugadores": {"1": st(stl=0)}}),
        ]
        for i, (f, rs) in enumerate(rotos):
            avisos = []
            d = seg.armar([(D1, bueno, gana), (D2, f, rs), (D3, bueno, gana)], AHORA, avisos)
            json.dumps(d, allow_nan=False)
            self.assertEqual([x["fecha"] for x in d["dias"] if x["fecha"] != D2], [D1, D3], i)
            self.assertEqual(d["dias"][-1]["simples"]["banco"] - d["dias"][-1]["simples"]["neto"] - (d["dias"][-2]["simples"]["banco"] if len(d["dias"]) == 3 else 101.0), 0, i)
            medio = [x for x in d["dias"] if x["fecha"] == D2]
            if not medio or medio[0]["simples"]["neto"] == 0:                       # el día roto no movió nada: los totales son los del registro limpio
                self.assertEqual(d["tableros"]["simples"]["neto"], limpio["tableros"]["simples"]["neto"], i)
        # y si algo inesperado revienta adentro de un día, ese día se saltea con aviso y las cuentas vuelven a como estaban
        original, avisos = seg.apuestas_de, []
        seg.apuestas_de = lambda foto, rs, vencido=False: (_ for _ in ()).throw(RuntimeError("boom")) if foto.get("fecha") == "roto" else original(foto, rs, vencido)
        try:
            d = seg.armar([(D1, bueno, gana), (D2, dict(bueno, fecha="roto"), gana), (D3, bueno, gana)], AHORA, avisos)
        finally:
            seg.apuestas_de = original
        self.assertEqual([x["fecha"] for x in d["dias"]], [D1, D3])
        self.assertEqual(d["tableros"]["simples"], limpio["tableros"]["simples"])
        self.assertEqual(len(avisos), 1)
        self.assertIn(D2, avisos[0])

    def test_fotos_raras_no_rompen(self):
        rs = resultados({1: st()})
        raras = [None, [], "x", {}, {"seg": None}, {"seg": {"v": 2, "simples": CINCO}}, {"seg": {"v": 1, "simples": "x"}}, {"seg": {"v": 1, "simples": []}}]
        for f in raras:
            self.assertEqual(seg.armar([(D1, f, rs)], AHORA)["dias"], [])
        malas = [None, 7, {"id": 1}, dict(simple(1, "pts", 9.5, "mas", 1.5, 2), cu=1), dict(simple(1, "pts", 9.5, "mas", 1.5, 2), lado="x"),
                 dict(simple(1, "pts", 9.5, "mas", 1.5, 2), stake=999), dict(simple(1, "pts", 9.5, "mas", 1.5, 2), stake=True),
                 dict(simple(1, "pts", 9.5, "mas", 1.5, 2), per="1Q"), dict(simple(1, "pts", 9.5, "mas", 1.5, 2), L=float("nan")), simple(1, "pts", 9.5, "mas", 1.5, 2)]
        f = foto(malas, [{"id": "doble", "n": 2, "stake": 2}, None, {"id": "x", "n": True, "stake": 1}], [None, {"i": "0"}, {"i": 0, "id": "segura", "stake": 2}])
        f["sugeridas"] = "x"
        d = seg.armar([(D1, f, rs)], AHORA)
        self.assertEqual(len(d["dias"][0]["simples"]["apuestas"]), 1)
        self.assertEqual(d["dias"][0]["combinadas"]["apuestas"], [], "con simples descartadas no se arman combinadas (los puestos ya no coinciden)")
        self.assertEqual(d["dias"][0]["sugeridas"]["apuestas"], [])
        json.dumps(d, allow_nan=False)

    def test_constantes_iguales_a_las_de_la_pagina(self):
        with open(os.path.join(RAIZ, "docs", "seguimiento.js"), encoding="utf-8") as f:
            js = f.read()
        self.assertEqual(float(re.search(r"var BANCO = (\d+)", js).group(1)), seg.BANCO)
        self.assertEqual(int(re.search(r"var MUESTRA_MIN = (\d+)", js).group(1)), seg.MUESTRA_MIN)
        for ident, nombre in re.findall(r"\{ id: '(\w+)', nombre: '([^']+)', n: \d", js):
            self.assertEqual(seg.NOMBRES[ident], nombre)
        niveles = re.search(r"var STAKE_SUGERIDAS = \{([^}]+)\}", js).group(1)
        for ident in re.findall(r"(\w+):", niveles):
            self.assertIn(ident, seg.NOMBRES)


class Principal(unittest.TestCase):
    def correr(self, d, *args):
        return subprocess.run([sys.executable, RUTA, "--datos", d, "--ahora", "2026-12-30T12:00:00Z", *args], capture_output=True, text=True)

    def test_escribe_el_archivo_y_solo_mira_las_fotos_desde_el_comienzo(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "historial")); os.makedirs(os.path.join(d, "resultados"))
            for fecha in ("2026-12-28", D1, D2):
                with open(os.path.join(d, "historial", fecha + ".json"), "w") as f:
                    json.dump(dict(foto(CINCO, COMBOS), fecha=fecha), f)
            with open(os.path.join(d, "historial", D1 + ".lite.json"), "w") as f:
                f.write("{}")
            with open(os.path.join(d, "historial", D3 + ".json"), "w") as f:
                f.write("{ roto")
            with open(os.path.join(d, "resultados", D1 + ".json"), "w") as f:
                json.dump(resultados({1: st(stl=1), 2: st(blk=0), 3: st(pts=20), 4: st(tov=2), 5: st(reb=7)}), f)
            r = self.correr(d)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("seguimiento: 2 día(s)", r.stdout)
            doc = leer_json(os.path.join(d, "seguimiento.json"))
            self.assertEqual([x["fecha"] for x in doc["dias"]], [D1, D2])
            self.assertEqual([x["estado"] for x in doc["dias"]], ["cerrado", "pendiente"])
            self.assertEqual(doc["tableros"]["simples"]["ganadas"], 5)
            self.assertFalse(os.path.exists(os.path.join(d, "seguimiento.json.tmp")))

    def test_sin_historial_escribe_un_seguimiento_vacio(self):
        with tempfile.TemporaryDirectory() as d:
            r = self.correr(d)
            self.assertEqual(r.returncode, 0, r.stderr)
            doc = leer_json(os.path.join(d, "seguimiento.json"))
            self.assertEqual(doc["dias"], [])
            self.assertEqual(doc["tableros"]["simples"]["banco"], 100.0)
            self.assertEqual(doc["desde"], seg.DESDE)


if __name__ == "__main__":
    unittest.main()
