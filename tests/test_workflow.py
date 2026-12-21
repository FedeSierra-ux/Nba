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
        self.assertEqual(len(en_concurrencia), 2)                       # group y cancel-in-progress
        self.assertEqual(set(en_concurrencia), {env})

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
        self.assertEqual(d["on"]["workflow_dispatch"]["inputs"]["modo"]["options"], ["liviano", "completo"])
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
