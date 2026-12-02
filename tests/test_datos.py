"""Pruebas de los datos nuevos de actualizar.py: partidos de la temporada (tg) y foto del historial (sin red)."""
import importlib.util, os, unittest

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
                "cu_menos": 1.9, "pasos": [{"L": L - 2, "cu": 1.3, "p": 0.8, "pi": 0.7, "c": "verde"},
                                           {"L": L, "cu": 1.8, "p": 0.6, "pi": 0.52, "c": "amarillo"}]}

    def test_solo_no_empezados_con_pk_y_escalera(self):
        partidos = [{"gid": "g1", "estado": 1}, {"gid": "g2", "estado": 2}]
        f = act.foto_del_dia("2026-11-12", "t", partidos, [self.grupo(1, "g1"), self.grupo(2, "g2")])
        self.assertEqual([x["id"] for x in f["lineas"]], [1])
        self.assertEqual(f["lineas"][0]["pk"], 0.52)
        self.assertEqual(f["escalera"], [
            {"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 8.5, "cu": 1.3, "p": 0.8, "pi": 0.7, "c": "verde"},
            {"id": 1, "gid": "g1", "m": "pts", "per": None, "L": 10.5, "cu": 1.8, "p": 0.6, "pi": 0.52, "c": "amarillo"}])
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


if __name__ == "__main__":
    unittest.main()
