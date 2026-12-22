"""Calibración de las probabilidades del modelo con los resultados propios (solo librería estándar).

Problema (auditoría del 21/12/2026): las probabilidades «p» salían infladas. Las líneas con p entre 60 y 70 % acertaban
57 %, las de 70-80 % acertaban 64 %, el Brier del modelo (0,2491) era peor que el de la casa (0,2466) y la «ventaja»
p - pi (pi = probabilidad de Betano sin margen) no se cumplía: las líneas con +10 a +20 puntos de ventaja acertaban
apenas 1 punto más que lo que dice la casa.

Método: una regresión logística de tres parámetros (calibración de Platt anclada en la casa) sobre las líneas ya
calificadas de la escalera:

    logit(p_cal) = a + b · logit(pi) + c · (logit(p_crudo) − logit(pi))

  * pi      probabilidad implícita de Betano sin margen (la mejor estimación independiente que hay de cada línea).
  * p_crudo la probabilidad del modelo antes de calibrar: min(P_MAX, MEZCLA_EMP · pe + (1 − MEZCLA_EMP) · pp).
            Se puede reconstruir siempre desde «pe» y «pp», que están en hoy.json y en el historial: por eso no se publica
            aparte (sumaría unos 0,5 MB por corrida).
  * c       cuánto se le cree al modelo cuando discrepa de la casa (c = 0: se usa solo la casa; c = 1: se usa el modelo
            tal cual). Con los datos de diciembre sale c ≈ 0,2: el modelo agrega poca información sobre la casa.
  * a, b    corrigen el sesgo de la propia casa: el margen (overround) de la línea principal NO es el de toda la escalera,
            crece en las líneas altas, así que pi sobreestima las líneas improbables (ver README, «Calibración»).

Reglas para que sea honesta y estable:
  * monótona: se exige c ≥ 0 y b ≥ c, así que p_cal nunca sube al subir la línea (pi y p_crudo ya son no crecientes);
  * se reajusta sola en cada corrida completa (scripts/resultados.py → docs/data/calibrador.json) pero solo con
    MIN_FILAS líneas calificadas; con menos se usan los valores por DEFECTO (ajustados con los datos del 2 al 20/12/2026);
  * los parámetros se regularizan hacia DEFECTO (RIDGE «observaciones virtuales») y se recortan a LIMITES, para que unos
    pocos días raros no den vuelta el modelo;
  * sin pi (una línea sin cuota) no se calibra: se deja p_crudo.
"""
import json
import math
import os

MEZCLA_EMP = 0.55        # igual que actualizar.MEZCLA_EMP (hay una prueba que lo verifica)
P_MAX = 0.96             # igual que actualizar.P_MAX
P_MIN = 0.01

DEFECTO = {"a": -0.046, "b": 1.082, "c": 0.21}
LIMITES = {"a": (-0.5, 0.5), "b": (0.7, 1.4), "c": (0.0, 1.0)}
MIN_FILAS = 5000         # líneas calificadas mínimas para usar parámetros propios en vez de DEFECTO
RIDGE = 300.0            # peso (en observaciones) con el que los parámetros se tiran hacia DEFECTO
EPS = 0.005              # las probabilidades se acotan a [EPS, 1 − EPS] antes del logit
NOMBRE_ARCHIVO = "calibrador.json"


def logit(p):
    p = min(1 - EPS, max(EPS, p))
    return math.log(p / (1 - p))


def sig(z):
    return 1.0 / (1.0 + math.exp(-z))


def p_crudo(pe, pp, mezcla=MEZCLA_EMP, p_max=P_MAX):
    """Probabilidad del modelo antes de calibrar. None si falta alguna de las dos partes."""
    if pe is None or pp is None:
        return None
    return min(p_max, mezcla * pe + (1 - mezcla) * pp)


def limpiar(cal):
    """Parámetros {a, b, c} válidos y dentro de LIMITES (con b ≥ c, para que sea monótona), o None si no sirven."""
    if not isinstance(cal, dict):
        return None
    out = {}
    for k, (lo, hi) in LIMITES.items():
        v = cal.get(k)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            return None
        out[k] = min(hi, max(lo, float(v)))
    out["c"] = min(out["c"], out["b"])
    return out


def calibrar(p, pi, cal, p_max=P_MAX, p_min=P_MIN):
    """p calibrada. cal=None (calibración apagada) o pi=None (sin cuota): devuelve p tal cual."""
    if cal is None or p is None or pi is None:
        return p
    lp, lpi = logit(p), logit(pi)
    z = cal["a"] + cal["b"] * lpi + cal["c"] * (lp - lpi)
    return min(p_max, max(p_min, sig(z)))


def _resolver(A, g):
    """Resuelve A·x = g (3×3) por eliminación gaussiana con pivote."""
    n = len(g)
    M = [A[i][:] + [g[i]] for i in range(n)]
    for i in range(n):
        piv = max(range(i, n), key=lambda r: abs(M[r][i]))
        if abs(M[piv][i]) < 1e-12:
            return None
        M[i], M[piv] = M[piv], M[i]
        for r in range(n):
            if r != i:
                m = M[r][i] / M[i][i]
                for c in range(i, n + 1):
                    M[r][c] -= m * M[i][c]
    return [M[i][n] / M[i][i] for i in range(n)]


def ajustar(filas, previo=None, iteraciones=25, min_filas=MIN_FILAS):
    """filas: [(pi, p_crudo, y)] con y = 1 (ganada) o 0 (perdida). Devuelve {a, b, c} (Newton–Raphson regularizado hacia
    DEFECTO) o None si hay menos de min_filas (por defecto MIN_FILAS) filas o no converge a algo válido."""
    filas = [f for f in filas if None not in f]
    if len(filas) < min_filas:
        return None
    prior = [DEFECTO["a"], DEFECTO["b"], DEFECTO["c"]]
    w = list(prior if not previo else (previo["a"], previo["b"], previo["c"]))
    X = [(1.0, logit(pi), logit(pc) - logit(pi)) for pi, pc, _ in filas]
    Y = [y for _, _, y in filas]
    for _ in range(iteraciones):
        g = [0.0] * 3
        H = [[0.0] * 3 for _ in range(3)]
        for f, y in zip(X, Y):
            p = sig(w[0] * f[0] + w[1] * f[1] + w[2] * f[2])
            r, v = y - p, p * (1 - p)
            for i in range(3):
                g[i] += r * f[i]
                for j in range(3):
                    H[i][j] += v * f[i] * f[j]
        # regularización: ½·RIDGE·‖w − prior‖² (equivale a RIDGE observaciones virtuales que votan por DEFECTO)
        for i in range(3):
            g[i] -= RIDGE * (w[i] - prior[i])
            H[i][i] += RIDGE
        paso = _resolver(H, g)
        if paso is None:
            return None
        w = [w[i] + paso[i] for i in range(3)]
        if max(abs(x) for x in paso) < 1e-7:
            break
    return limpiar({"a": w[0], "b": w[1], "c": w[2]})


def brier(filas, f):
    """Error cuadrático medio de f(pi, p_crudo) contra y."""
    return sum((f(pi, pc) - y) ** 2 for pi, pc, y in filas) / len(filas)


def metricas(filas, cal):
    """{n, brier: {crudo, calibrado, casa}} de las filas (pi, p_crudo, y) con los parámetros cal."""
    filas = [f for f in filas if None not in f]
    if not filas:
        return {"n": 0, "brier": {"crudo": None, "calibrado": None, "casa": None}}
    r = lambda x: round(x, 4)
    return {"n": len(filas),
            "brier": {"crudo": r(brier(filas, lambda pi, pc: pc)),
                      "calibrado": r(brier(filas, lambda pi, pc: calibrar(pc, pi, cal))),
                      "casa": r(brier(filas, lambda pi, pc: pi))}}


def leer(directorio):
    """Parámetros de <directorio>/calibrador.json (validados) o None si no está, no se puede leer o no sirve."""
    try:
        with open(os.path.join(directorio, NOMBRE_ARCHIVO), encoding="utf-8") as fh:
            return limpiar(json.load(fh))
    except (OSError, ValueError):
        return None


def vigente(directorio):
    """(parámetros, origen): los de calibrador.json si sirven; si no, DEFECTO."""
    cal = leer(directorio) if directorio else None
    return (cal, "resultados") if cal else (dict(DEFECTO), "defecto")
