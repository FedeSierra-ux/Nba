"""Pruebas de los workflows de GitHub Actions (sin red): sintaxis, consistencia del cron de la corrida completa,
concurrencia separada y que el paso de validación esté antes de publicar. Ejecutar: python3 -m unittest discover -s tests -v"""
import os, re, unittest

RAIZ = os.path.join(os.path.dirname(__file__), "..")
ACTUALIZAR = os.path.join(RAIZ, ".github", "workflows", "actualizar.yml")
CI = os.path.join(RAIZ, ".github", "workflows", "ci.yml")

try:                                       # PyYAML no viene con setup-python: sin él se saltan solo las pruebas de estructura
    import yaml
except ImportError:                        # pragma: no cover
    yaml = None


def leer(ruta):
    with open(ruta, encoding="utf-8") as fh:
        return fh.read()


def cargar(ruta):
    d = yaml.safe_load(leer(ruta))
    d["on"] = d.pop(True, d.get("on"))      # YAML 1.1 lee «on» como True
    return d


class Actualizar(unittest.TestCase):
    def setUp(self):
        self.txt = leer(ACTUALIZAR)

    def test_el_cron_de_la_completa_es_el_mismo_en_los_tres_lugares(self):
        env = re.search(r'CRON_COMPLETO:\s*"([^"]+)"', self.txt).group(1)
        crones = re.findall(r'-\s*cron:\s*"([^"]+)"', self.txt)
        self.assertIn(env, crones)
        en_concurrencia = re.findall(r"github\.event\.schedule == '([^']+)'", self.txt)
        self.assertEqual(en_concurrencia.count(env), 2)                 # group y cancel-in-progress
        self.assertEqual(set(en_concurrencia), {env, re.search(r'CRON_LESIONES:\s*"([^"]+)"', self.txt).group(1)})

    def test_la_corrida_de_lesiones_tiene_su_cron_y_no_choca_con_las_otras(self):
        env = re.search(r'CRON_LESIONES:\s*"([^"]+)"', self.txt).group(1)
        crones = re.findall(r'-\s*cron:\s*"([^"]+)"', self.txt)
        self.assertEqual(len(crones), 3)
        self.assertIn(env, crones)
        self.assertEqual(re.findall(r"github\.event\.schedule == '([^']+)'", self.txt).count(env), 1)      # solo en cancel-in-progress
        # dos programaciones en el mismo minuto disparan una sola corrida (y no se sabe cuál): los minutos no se repiten
        minutos = [m for c in crones for m in c.split()[0].split(",")]
        self.assertEqual(len(minutos), len(set(minutos)), minutos)
        self.assertRegex(self.txt, r'"\$PROGRAMACION" = "\$CRON_LESIONES" \]; then modo=lesiones')

    def test_la_corrida_de_lesiones_no_consulta_ludoprops_ni_pisa_datos_mas_nuevos(self):
        i_les, i_gen = self.txt.index("- name: Lesiones (reporte oficial de la NBA)"), self.txt.index("- name: Generar datos")
        self.assertLess(i_les, i_gen)                                   # actualizar.py usa el lesiones.json recién leído
        paso_generar = self.txt[i_gen:self.txt.index("- name: Validar hoy.json")]
        self.assertIn("if: steps.modo.outputs.modo != 'lesiones'", paso_generar)
        paso_lesiones = self.txt[i_les:i_gen]
        self.assertIn("continue-on-error: true", paso_lesiones)         # si la NBA no responde, el resto de la corrida sigue
        self.assertRegex(paso_lesiones, r"timeout-minutes: [1-5]\b")     # y no le come el tiempo a la corrida
        # ninguna corrida publica sin pasar las pruebas: el paso «Pruebas» no tiene condición
        paso_pruebas = self.txt[self.txt.index("- name: Pruebas"):self.txt.index("- name: Resultados y calibración")]
        self.assertNotRegex(paso_pruebas, r"(?m)^\s+if:")
        ordenes = "\n".join(r for r in paso_lesiones.splitlines() if not r.strip().startswith("#"))      # sin los comentarios
        self.assertNotIn("actualizar.py", ordenes)
        self.assertNotIn("ludoprops", ordenes.lower())
        self.assertIn("python3 scripts/lesiones.py", ordenes)
        # solo se vuelve a publicar si lo que se bajó sigue siendo lo publicado, y el despliegue depende de que se haya subido algo
        i_vig, i_sub = self.txt.index("id: vigente"), self.txt.index("- name: Subir el sitio a Pages")
        self.assertLess(self.txt.index("node scripts/validar_datos.js"), i_vig)
        self.assertLess(i_vig, i_sub)
        self.assertIn("steps.vigente.outputs.publicar == 'si'", self.txt[i_sub:])
        self.assertIn("needs.actualizar.outputs.subido == 'success'", self.txt)
        self.assertIn("docs/data/lesiones.json", leer(os.path.join(RAIZ, ".gitignore")).splitlines())

    def test_el_seguimiento_se_calcula_en_todas_las_corridas_despues_de_la_foto_y_sin_red(self):
        if yaml is None:
            self.skipTest("PyYAML no está instalado")
        pasos = cargar(ACTUALIZAR)["jobs"]["actualizar"]["steps"]
        nombres = [p.get("name") for p in pasos]
        i = nombres.index("Seguimiento de apuestas ficticias")
        paso = pasos[i]
        self.assertNotIn("if", paso, "también en las livianas y en las de lesiones: el archivo no está en git y el sitio se publica entero")
        self.assertTrue(paso.get("continue-on-error"))
        self.assertLessEqual(paso.get("timeout-minutes"), 3)
        self.assertEqual(paso["run"].strip(), "python3 scripts/seguimiento.py")
        self.assertGreater(i, nombres.index("Foto de las combinadas sugeridas"))
        self.assertLess(i, nombres.index("Subir el sitio a Pages"))
        script = leer(os.path.join(RAIZ, "scripts", "seguimiento.py"))
        for prohibido in ("urllib", "http.client", "socket", "ludoprops"):
            self.assertNotIn(prohibido, script.lower() if prohibido == "ludoprops" else script)
        self.assertIn("docs/data/seguimiento.json", leer(os.path.join(RAIZ, ".gitignore")))
        self.assertIn("git add -f docs/data/seguimiento.json", self.txt)          # modo legacy: se sube con el resto de docs/data
        # y si alguna vez quedó versionado (modo legacy), en modo workflow se deja como estaba: si no, el rebase aborta por cambios sin guardar
        self.assertIn("git checkout -- docs/data/seguimiento.json 2>/dev/null || true", self.txt)

    def test_completas_y_livianas_no_comparten_grupo_de_concurrencia(self):
        grupo = re.search(r"^\s*group:\s*(actualizar-.*)$", self.txt, re.M).group(1)
        self.assertIn("'completo'", grupo)
        self.assertIn("'liviano'", grupo)
        self.assertNotIn("group: actualizar-datos", self.txt)
        cancelar = re.search(r"^\s*cancel-in-progress:\s*(.*)$", self.txt, re.M).group(1)
        self.assertTrue(cancelar.strip().startswith("${{ !("), "las completas no se cancelan, las livianas sí")

    def test_pages_no_asume_legacy(self):
        self.assertNotIn("se asume legacy", self.txt)
        self.assertNotIn('tipo=legacy', self.txt)
        self.assertIn("PAGES_MODO", self.txt)
        self.assertRegex(self.txt, r"No pude saber cómo está configurado Pages")
        self.assertRegex(self.txt, r"exit 1")

    def test_valida_hoy_json_antes_de_subir_o_publicar(self):
        i_val = self.txt.index("node scripts/validar_datos.js")
        for paso in ("- name: Subir el sitio a Pages", "- name: Publicar en el repositorio", "- name: Foto de las combinadas sugeridas"):
            self.assertLess(i_val, self.txt.index(paso), paso)
        self.assertLess(self.txt.index("- name: Generar datos"), i_val)

    def test_tg_json_se_trata_igual_que_hoy_json(self):
        """tg.json (registro de partidos) no se versiona (.gitignore), va en el artefacto de Pages y, con Pages legacy, se sube con -f."""
        self.assertIn("docs/data/tg.json", leer(os.path.join(RAIZ, ".gitignore")).splitlines())
        self.assertIn("git add -f docs/data/hoy.json docs/data/tg.json docs/data/version.json", self.txt)
        self.assertIn("git checkout -- docs/data/hoy.json docs/data/tg.json docs/data/version.json", self.txt)
        self.assertRegex(self.txt, r"(?s)upload-pages-artifact@v3\s+with:\s+path: docs\b")       # docs/ completo: incluye data/tg.json

    def test_sube_calibrador_json(self):
        self.assertIn("docs/data/calibrador.json", self.txt)

    @unittest.skipIf(yaml is None, "PyYAML no está instalado")
    def test_yaml_valido_y_trabajos(self):
        d = cargar(ACTUALIZAR)
        self.assertEqual(set(d["jobs"]), {"actualizar", "desplegar"})
        self.assertIn("workflow_dispatch", d["on"])
        self.assertEqual(d["on"]["workflow_dispatch"]["inputs"]["modo"]["options"], ["liviano", "completo", "lesiones"])
        self.assertEqual(d["jobs"]["actualizar"]["outputs"]["subido"], "${{ steps.subir.outcome }}")
        ids = {p.get("id") for p in d["jobs"]["actualizar"]["steps"]}
        self.assertLessEqual({"modo", "pages", "lesiones", "validar", "real", "vigente", "subir"}, ids)
        pasos = [p["name"] for p in d["jobs"]["actualizar"]["steps"] if p.get("name")]
        self.assertEqual(len(pasos), len(set(pasos)), "nombres de paso repetidos")


class Ci(unittest.TestCase):
    def test_corre_las_pruebas_en_pull_requests(self):
        txt = leer(CI)
        self.assertIn("pull_request", txt)
        self.assertIn("python3 -m unittest discover -s tests", txt)
        self.assertIn("node --test tests/*.test.js", txt)
        self.assertIn("SKIP_DATOS_REALES", txt)
        self.assertNotIn("contents: write", txt)

    @unittest.skipIf(yaml is None, "PyYAML no está instalado")
    def test_yaml_valido(self):
        d = cargar(CI)
        self.assertIn("pull_request", d["on"])
        self.assertEqual(d["permissions"], {"contents": "read"})


if __name__ == "__main__":
    unittest.main()
