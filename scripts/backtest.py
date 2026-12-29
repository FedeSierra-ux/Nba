#!/usr/bin/env python3
"""Backtest honesto del modelo de probabilidades (solo librería estándar, sin red).

Reconstruye, con el historial (docs/data/historial/<fecha>.json) y los resultados (docs/data/resultados/<fecha>.json),
una tabla con una fila por línea «más de» de la escalera ya calificada (con la MISMA lógica de calificación que
scripts/resultados.py: líneas enteras empatadas y jugadores que no jugaron quedan anulados y no cuentan) y mide:

  * Brier, log-loss, curva de confiabilidad, acierto y ROI plano por color, por mercado, por posición de la línea
    respecto de la principal y por lado (más / menos) de la línea principal;
  * WALK-FORWARD por día: cada día se predice con una calibración entrenada SOLO con los días anteriores;
  * intervalos de confianza con bootstrap por DÍA (las líneas de un mismo jugador/partido están muy correlacionadas:
    remuestrear líneas sueltas daría intervalos varias veces más angostos de lo que corresponde);
  * calibración de la dispersión (z = (real − mu) / sd) y sesgo de mu por mercado, y el efecto del back-to-back.

Solo las fotos desde que el historial guarda pi/pe/pp en la escalera (desde el 02/12/2026) sirven para las variantes
del modelo; las líneas principales (con cuota de «más» y de «menos») sirven desde el primer día.

Advertencia de método: cada variante que se prueba es una «prueba» más. Con ~18 días (~120 partidos independientes)
las diferencias de Brier de 0,0001–0,0003 son ruido; un cambio solo se acepta si mejora en la mayoría de los días
y su intervalo por día no queda del lado equivocado (ver «dias_mejor» y el IC de cada variante).

Uso:
  python3 scripts/backtest.py [--datos docs/data] [--json salida.json] [--quiet]
"""
import argparse, datetime as dt, glob, json, math, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calibrador                                                    # noqa: E402
import resultados as res                                             # noqa: E402

EPS = 1e-3
BURN = 5                         # días iniciales que solo se usan para entrenar
BOOT = 2000                      # remuestreos del bootstrap por día
GRUPOS = {"pts": "pts", "reb": "reb", "ast": "ast", "pra": "combo", "pr": "combo", "pa": "combo", "ra": "combo",
          "fg3m": "bajo", "stl": "bajo", "blk": "bajo", "fga": "vol", "fgm": "vol", "fta": "vol", "ftm": "vol",
          "tov": "otro", "pf": "otro"}


# =========================================================================== utilidades numéricas
def logit(p):
    p = min(1 - 0.005, max(0.005, p))
    return math.log(p / (1 - p))


def sig(z):
    return 1.0 / (1.0 + math.exp(-z))


def brier(p, y):
    return (p - y) ** 2


def logloss(p, y):
    p = min(1 - EPS, max(EPS, p))
    return -math.log(p if y else 1 - p)


def bootstrap_dias(por_dia, nb=BOOT, semilla=1):
    """por_dia: [(numerador, denominador)] de cada día. Devuelve (estimación, lo, hi) del cociente Σnum/Σden con IC 95 %
    remuestreando DÍAS completos (no líneas)."""
    por_dia = [(a, b) for a, b in por_dia if b]
    if not por_dia:
        return None, None, None
    est = sum(a for a, _ in por_dia) / sum(b for _, b in por_dia)
    rnd = random.Random(semilla)
    n = len(por_dia)
    vals = []
    for _ in range(nb):
        sa = sb = 0.0
        for _ in range(n):
            a, b = por_dia[rnd.randrange(n)]
            sa += a
            sb += b
        if sb:
            vals.append(sa / sb)
    vals.sort()
    if not vals:
        return est, None, None
    return est, vals[int(0.025 * len(vals))], vals[min(len(vals) - 1, int(0.975 * len(vals)))]


def por_dia(filas, f):
    """[(Σ f(fila), n)] por fecha, en orden. f devuelve un número o None (se saltea)."""
    acc = {}
    for r in filas:
        v = f(r)
        if v is None:
            continue
        a = acc.setdefault(r["fecha"], [0.0, 0])
        a[0] += v
        a[1] += 1
    return [tuple(acc[k]) for k in sorted(acc)]


def _r(x, d=4):
    return None if x is None else round(x, d)


# =========================================================================== carga de la tabla
def _leer(ruta):
    return res.leer(ruta)


def cargar(datos):
    """Devuelve (escalera, principales).
    escalera: una fila por línea «más de» calificada de la escalera con pi/pe/pp (ver CLAVES); principales: una fila por
    línea principal calificada (con cuota de más y de menos, mu y sd), de todos los días con resultados."""
    dir_hist, dir_res = os.path.join(datos, "historial"), os.path.join(datos, "resultados")
    fechas = sorted(os.path.basename(f)[:-5] for f in glob.glob(os.path.join(dir_res, "*.json")))
    resultados = {fe: _leer(os.path.join(dir_res, fe + ".json")) for fe in fechas}
    equipos = {fe: {t for p in (r.get("partidos") or {}).values() for t in (p.get("local"), p.get("visita"))}
               for fe, r in resultados.items() if r}
    escalera, principales = [], []
    for fe in fechas:
        rs, foto = resultados[fe], _leer(os.path.join(dir_hist, fe + ".json"))
        if not rs or not foto:
            continue
        ayer = (dt.date.fromisoformat(fe) - dt.timedelta(days=1)).isoformat()
        gid_de = {x["id"]: x["gid"] for k in ("escalera", "lineas") for x in foto.get(k) or [] if x.get("gid")}
        main = {(x["id"], x["gid"], x["m"], x.get("per")): x for x in foto.get("lineas") or []}
        grupos = {}
        for x in foto.get("escalera") or []:
            grupos.setdefault((x["id"], x["gid"], x["m"], x.get("per")), []).append(x)

        def contexto(mn):
            eq = mn.get("eq") if mn else None
            part = (rs.get("partidos") or {}).get(mn.get("gid")) if mn else None
            if not eq or not part:
                return eq, None, None
            local = 1 if part.get("local") == eq else 0
            b2b = (1 if eq in equipos.get(ayer, ()) else 0) if ayer in equipos else None
            return eq, local, b2b

        for k, xs in grupos.items():
            xs.sort(key=lambda x: x["L"])
            mn = main.get(k)
            eq, local, b2b = contexto(mn)
            Ls = [x["L"] for x in xs]
            i_main = Ls.index(mn["L"]) if mn and mn.get("L") in Ls else None
            for i, x in enumerate(xs):
                if x.get("pi") is None or x.get("pe") is None or x.get("pp") is None or x.get("per") is not None:
                    continue
                r = res.calificar_entrada(x, rs, gid_de)
                if r not in (res.GANADA, res.PERDIDA):
                    continue
                # cu_menos: la cuota del «menos», solo en la línea principal (para las simples del día, que eligen entre los dos lados)
                es_main = i_main is not None and i == i_main and mn.get("cu_mas") == x["cu"]
                escalera.append({"fecha": fe, "id": x["id"], "gid": k[1], "m": x["m"], "L": x["L"], "cu": x["cu"], "pi": x["pi"],
                                 "pe": x["pe"], "pp": x["pp"], "p": x["p"], "c": x.get("c"),
                                 "y": 1 if r == res.GANADA else 0,
                                 "pos": None if i_main is None else i - i_main,
                                 "local": local, "b2b": b2b, "eq": eq, "cu_menos": mn.get("cu_menos") if es_main else None})
        for x in foto.get("lineas") or []:
            if x.get("per") is not None or not x.get("cu_mas") or not x.get("cu_menos"):
                continue
            r = res.calificar_entrada(x, rs, gid_de)
            st = (rs.get("jugadores") or {}).get(str(x["id"]))
            if r not in (res.GANADA, res.PERDIDA) or not st or x.get("mu") is None or not x.get("sd"):
                continue
            eq, local, b2b = contexto(x)
            principales.append({"fecha": fe, "m": x["m"], "L": x["L"], "mu": x["mu"], "sd": x["sd"],
                                "cu_mas": x["cu_mas"], "cu_menos": x["cu_menos"], "y": 1 if r == res.GANADA else 0,
                                "v": res.valor_mercado(st, x["m"]), "local": local, "b2b": b2b})
    return escalera, principales


# =========================================================================== ajuste logístico genérico (ridge)
def ajustar_logit(X, y, prior, ridge, iteraciones=30, w0=None):
    """Regresión logística con penalidad ½·ridge·‖w − prior‖² (Newton–Raphson). X: [[features]] (la primera suele ser 1)."""
    k = len(prior)
    w = list(w0 if w0 else prior)
    for _ in range(iteraciones):
        g = [0.0] * k
        H = [[0.0] * k for _ in range(k)]
        for f, yy in zip(X, y):
            p = sig(sum(w[i] * f[i] for i in range(k)))
            r, v = yy - p, p * (1 - p)
            for i in range(k):
                g[i] += r * f[i]
                fi = v * f[i]
                for j in range(i, k):
                    H[i][j] += fi * f[j]
        for i in range(k):
            for j in range(i):
                H[i][j] = H[j][i]
            g[i] -= ridge * (w[i] - prior[i])
            H[i][i] += ridge
        paso = calibrador._resolver(H, g)
        if paso is None:
            return None
        w = [w[i] + paso[i] for i in range(k)]
        if max(abs(s) for s in paso) < 1e-7:
            break
    return w


def mezcla(r, w_pe):
    """p_crudo con otra mezcla pe/pp (para probar el peso del acierto histórico)."""
    return min(calibrador.P_MAX, w_pe * r["pe"] + (1 - w_pe) * r["pp"])


def _prior_def():
    return [calibrador.DEFECTO["a"], calibrador.DEFECTO["b"], calibrador.DEFECTO["c"]]


def _f_abc(w_pe):
    return lambda r: [1.0, logit(r["pi"]), logit(mezcla(r, w_pe)) - logit(r["pi"])]


def _f_grupo(r):
    d = logit(mezcla(r, calibrador.MEZCLA_EMP)) - logit(r["pi"])
    g = GRUPOS.get(r["m"], "otro")
    return [1.0, logit(r["pi"]), d] + [d if g == k else 0.0 for k in sorted(set(GRUPOS.values()))]


def _f_ctx(r):
    d = logit(mezcla(r, calibrador.MEZCLA_EMP)) - logit(r["pi"])
    return [1.0, logit(r["pi"]), d, float(r["b2b"] or 0), float((r["local"] if r["local"] is not None else 0.5) - 0.5)]


# nombre -> (features, prior, ridge). «a+b» y «ctx»/«grupo» arrancan de 0 (salvo a,b,c) con ridge chico.
VARIANTES = {
    "a_b": (lambda r: [1.0, logit(r["pi"])], [0.0, 1.0], 1.0),
    "prod_a_b_c": (_f_abc(calibrador.MEZCLA_EMP), _prior_def(), calibrador.RIDGE),      # la calibración vigente (calibrador.py)
    "anterior_pe_0.55": (_f_abc(0.55), [-0.046, 1.082, 0.21], calibrador.RIDGE),      # modelo anterior (0,55 · pe; DEFECTO viejo)
    "mezcla_pe_0.00": (_f_abc(0.0), _prior_def(), calibrador.RIDGE),
    "mezcla_pe_1.00": (_f_abc(1.0), _prior_def(), calibrador.RIDGE),
    "c_por_grupo": (_f_grupo, _prior_def() + [0.0] * 5, 30.0),
    "con_b2b_local": (_f_ctx, _prior_def() + [0.0, 0.0], 30.0),
}


def walk_forward(filas, features, prior, ridge, burn=BURN):
    """Predicción de cada fila (de los días ≥ burn) con parámetros entrenados solo con los días anteriores.
    Devuelve {id(fila): p}."""
    dias = sorted({r["fecha"] for r in filas})
    X = {id(r): features(r) for r in filas}
    por = {d: [r for r in filas if r["fecha"] == d] for d in dias}
    out, w, ent = {}, None, []
    for i, d in enumerate(dias):
        if i >= burn:
            w = ajustar_logit([X[id(r)] for r in ent], [r["y"] for r in ent], prior, ridge, w0=w)
            if w is not None:
                for r in por[d]:
                    out[id(r)] = min(calibrador.P_MAX, max(calibrador.P_MIN, sig(sum(a * b for a, b in zip(w, X[id(r)])))))
        ent.extend(por[d])
    return out


# =========================================================================== métricas
def comparar(filas, pred, ref=None):
    """Brier y log-loss de pred (dict id→p) frente a la casa (o frente a ref, otro dict id→p), con IC por día, solo
    sobre las filas predichas (y presentes en ref)."""
    sub = [r for r in filas if id(r) in pred and (ref is None or id(r) in ref)]
    if not sub:
        return None
    n = len(sub)
    p0 = (lambda r: r["pi"]) if ref is None else (lambda r: ref[id(r)])
    dif_b = por_dia(sub, lambda r: brier(pred[id(r)], r["y"]) - brier(p0(r), r["y"]))
    dif_l = por_dia(sub, lambda r: logloss(pred[id(r)], r["y"]) - logloss(p0(r), r["y"]))
    eb, blo, bhi = bootstrap_dias(dif_b)
    el, llo, lhi = bootstrap_dias(dif_l)
    return {"n": n, "dias": len(dif_b),
            "brier": _r(sum(brier(pred[id(r)], r["y"]) for r in sub) / n), "brier_casa": _r(sum(brier(p0(r), r["y"]) for r in sub) / n),
            "logloss": _r(sum(logloss(pred[id(r)], r["y"]) for r in sub) / n), "logloss_casa": _r(sum(logloss(p0(r), r["y"]) for r in sub) / n),
            "d_brier": _r(eb, 5), "d_brier_ic": [_r(blo, 5), _r(bhi, 5)],
            "d_logloss": _r(el, 5), "d_logloss_ic": [_r(llo, 5), _r(lhi, 5)],
            "dias_mejor": sum(1 for a, b in dif_b if a < 0), "dias_peor": sum(1 for a, b in dif_b if a > 0)}


def confiabilidad(filas, pred, cortes=(0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1.01)):
    out = []
    for a, b in zip(cortes[:-1], cortes[1:]):
        s = [r for r in filas if id(r) in pred and a <= pred[id(r)] < b]
        if s:
            out.append({"desde": a, "hasta": min(b, 1.0), "n": len(s), "p_media": _r(sum(pred[id(r)] for r in s) / len(s)),
                        "pi_media": _r(sum(r["pi"] for r in s) / len(s)), "acierto": _r(sum(r["y"] for r in s) / len(s))})
    return out


def acierto_roi(filas, seleccion):
    """Acierto y ROI plano (1 unidad por línea) de las filas seleccionadas, con IC por día."""
    s = [r for r in filas if seleccion(r)]
    if not s:
        return {"n": 0}
    ha, hlo, hhi = bootstrap_dias(por_dia(s, lambda r: r["y"]))
    ro, rlo, rhi = bootstrap_dias(por_dia(s, lambda r: (r["cu"] - 1) if r["y"] else -1.0))
    n = len(s)
    return {"n": n, "acierto": _r(ha), "acierto_ic": [_r(hlo), _r(hhi)], "pi_media": _r(sum(r["pi"] for r in s) / n),
            "roi": _r(ro), "roi_ic": [_r(rlo), _r(rhi)]}


def por_mercado(filas, pred):
    out = {}
    for m in sorted({r["m"] for r in filas}):
        sub = [r for r in filas if r["m"] == m and id(r) in pred]
        if len(sub) >= 200:
            out[m] = comparar(sub, pred)
    return out


def sesgo_casa(principales):
    """Línea principal: acierto de «más» frente a la probabilidad justa de la casa y ROI plano de «más» y de «menos»."""
    if not principales:
        return None

    def fair(r):
        return (1 / r["cu_mas"]) / (1 / r["cu_mas"] + 1 / r["cu_menos"])
    out = {"n": len(principales), "overround_medio": _r(sum(1 / r["cu_mas"] + 1 / r["cu_menos"] for r in principales) / len(principales))}
    out["mas"] = {"acierto": _r(sum(r["y"] for r in principales) / len(principales)),
                  "justa": _r(sum(fair(r) for r in principales) / len(principales))}
    for lado, f in (("mas", lambda r: (r["cu_mas"] - 1) if r["y"] else -1.0), ("menos", lambda r: -1.0 if r["y"] else r["cu_menos"] - 1)):
        e, lo, hi = bootstrap_dias(por_dia(principales, f))
        out["roi_" + lado] = {"roi": _r(e), "ic": [_r(lo), _r(hi)]}
    e, lo, hi = bootstrap_dias(por_dia(principales, lambda r: (-1.0 if r["y"] else r["cu_menos"] - 1) - ((r["cu_mas"] - 1) if r["y"] else -1.0)))
    out["menos_menos_mas"] = {"roi": _r(e), "ic": [_r(lo), _r(hi)]}
    return out


def dispersion(principales):
    """Por mercado: sesgo relativo de mu, z medio, desvío de z (debería ser 1) y cobertura del intervalo central de 80 %."""
    out = {}
    for m in sorted({r["m"] for r in principales}):
        s = [r for r in principales if r["m"] == m and r.get("v") is not None]
        if len(s) < 200:
            continue
        z = [(r["v"] - r["mu"]) / r["sd"] for r in s]
        pit = [0.5 * (1 + math.erf(x / math.sqrt(2))) for x in z]
        mz = sum(z) / len(z)
        out[m] = {"n": len(s), "sesgo_rel": _r(sum(r["v"] - r["mu"] for r in s) / sum(r["mu"] for r in s), 3),
                  "z_medio": _r(mz, 3), "z_desvio": _r(math.sqrt(sum((x - mz) ** 2 for x in z) / len(z)), 3),
                  "cobertura80": _r(sum(1 for q in pit if abs(q - 0.5) < 0.4) / len(pit), 3)}
    return out


def efecto_b2b(principales):
    """z medio de los jugadores que jugaron en back-to-back frente al resto (mu ya incluye la penalización del modelo)."""
    out = {}
    for nombre, f in (("b2b", lambda r: r["b2b"] == 1), ("resto", lambda r: r["b2b"] == 0)):
        s = [r for r in principales if f(r)]
        if s:
            e, lo, hi = bootstrap_dias(por_dia(s, lambda r: (r["v"] - r["mu"]) / r["sd"]))
            out[nombre] = {"n": len(s), "z_medio": _r(e, 3), "ic": [_r(lo, 3), _r(hi, 3)]}
    return out


def colores(filas, pred):
    """Acierto/ROI de los colores publicados y de una regla por probabilidad calibrada (verde ≥ 0,60; amarillo ≥ 0,55)."""
    sub = [r for r in filas if id(r) in pred]
    out = {"publicados": {c: acierto_roi(sub, lambda r, c=c: r["c"] == c) for c in ("verde", "amarillo", "rojo")}}
    out["por_p_calibrada"] = {"verde(p>=0,60)": acierto_roi(sub, lambda r: pred[id(r)] >= 0.60),
                              "amarillo(0,55<=p<0,60)": acierto_roi(sub, lambda r: 0.55 <= pred[id(r)] < 0.60)}
    # dentro de la misma banda de p, ¿el color publicado agrega algo? (diferencia de acierto − p calibrada entre pares de colores)
    bandas = {}
    for c in ("verde", "amarillo", "rojo"):
        s = [r for r in sub if r["c"] == c and pred[id(r)] >= 0.5]
        e, lo, hi = bootstrap_dias(por_dia(s, lambda r: r["y"] - pred[id(r)]))
        bandas[c] = {"n": len(s), "acierto_menos_p": _r(e), "ic": [_r(lo), _r(hi)]}
    out["acierto_menos_p_calibrada(p>=0,5)"] = bandas
    # mismo número de líneas marcadas (verde + amarillo publicados): ¿publicadas o las N de mayor p calibrada?
    n_pub = sum(1 for r in sub if r["c"] in ("verde", "amarillo"))
    top = sorted(sub, key=lambda r: -pred[id(r)])[:n_pub]
    ids = {id(r) for r in top}
    out["mismo_n"] = {"n": n_pub, "publicadas": acierto_roi(sub, lambda r: r["c"] in ("verde", "amarillo")),
                      "top_por_p_calibrada": acierto_roi(sub, lambda r: id(r) in ids)}
    return out


# =========================================================================== las simples del día (docs/seguimiento.js)
SIMPLES_N = 5                    # igual que Seguimiento.N
SIMPLES_CUOTA_MIN = 1.40         # igual que Seguimiento.CUOTA_MIN


# Diferencias con la página, todas menores: acá no hay nombres, así que el desempate final (misma probabilidad y misma cuota) es por
# id y no por nombre del jugador (cambia alguna apuesta en 1 de cada 20 días); no se filtra por lesiones; y `cargar` solo trae líneas
# que se pudieron corregir, así que acá las 5 siempre tienen resultado (en vivo, alrededor de 1 de cada 10 se anula).
def elegir_simples(cands, n=SIMPLES_N, clave=None):
    """La misma elección que Seguimiento.simples (docs/seguimiento.js): de mayor a menor (probabilidad y, a igual probabilidad, cuota),
    una por jugador y una por partido mientras alcance (después dos y tres por partido). cands: [{id, gid, q, cuota, ...}]."""
    clave = clave or (lambda x: (-x["q"], -x["cuota"], str(x["id"]), x["m"], x["lado"], x["L"]))
    cands = sorted(cands, key=clave)
    out, jugadores, por_partido = [], set(), {}
    for ronda in (1, 2, 3):
        for x in cands:
            if len(out) >= n:
                return out
            if x["id"] in jugadores or por_partido.get(x["gid"], 0) >= ronda:
                continue
            jugadores.add(x["id"])
            por_partido[x["gid"]] = por_partido.get(x["gid"], 0) + 1
            out.append(x)
    return out


def candidatas_simples(filas, pred):
    """Las apuestas simples posibles de cada fila evaluada: el «más» de cada línea de la escalera y el «menos» de la línea principal
    (probabilidad 1 − p), con cuota ≥ SIMPLES_CUOTA_MIN. q = probabilidad de ganar según pred, qi = según la casa, g = 1 si ganó."""
    out = []
    for r in filas:
        p = pred.get(id(r))
        if p is None:
            continue
        base = {"fecha": r["fecha"], "id": r["id"], "gid": r.get("gid"), "m": r["m"], "L": r["L"]}
        if r["cu"] >= SIMPLES_CUOTA_MIN:
            out.append(dict(base, lado="mas", cuota=r["cu"], q=p, qi=r["pi"], g=r["y"]))
        if r.get("cu_menos") and r["cu_menos"] >= SIMPLES_CUOTA_MIN:
            out.append(dict(base, lado="menos", cuota=r["cu_menos"], q=1 - p, qi=1 - r["pi"], g=1 - r["y"]))
    return out


def simples_del_dia(filas, pred, n=SIMPLES_N):
    """Cómo le habría ido a la regla de las simples del día (y a otras, para comparar), día por día con probabilidades walk-forward.
    Cada regla: {n, ganadas, acierto, acierto_ic, cuota_media, equilibrio, roi, roi_ic, dias, menos (cuántas fueron «menos»)}."""
    cands = candidatas_simples(filas, pred)
    por = {}
    for x in cands:
        por.setdefault(x["fecha"], []).append(x)
    reglas = {
        "dos_lados_por_probabilidad": lambda xs: elegir_simples(xs, n),                       # la regla 1 de docs/seguimiento.js
        "solo_mas_por_probabilidad": lambda xs: elegir_simples([x for x in xs if x["lado"] == "mas"], n),
        "solo_menos_por_probabilidad": lambda xs: elegir_simples([x for x in xs if x["lado"] == "menos"], n),
        "dos_lados_por_probabilidad_de_la_casa": lambda xs: elegir_simples(xs, n, lambda x: (-x["qi"], -x["cuota"], str(x["id"]), x["m"], x["lado"], x["L"])),
        "dos_lados_por_valor_esperado": lambda xs: elegir_simples([x for x in xs if x["q"] >= 0.55], n,
                                                                    lambda x: (-(x["q"] * x["cuota"]), -x["q"], str(x["id"]), x["m"], x["lado"], x["L"])),
    }
    out = {}
    for nombre, f in reglas.items():
        sel = [x for d in sorted(por) for x in f(por[d])]
        if not sel:
            out[nombre] = {"n": 0}
            continue
        dias = {}
        for x in sel:
            a = dias.setdefault(x["fecha"], [0.0, 0.0, 0])
            a[0] += x["g"]
            a[1] += (x["cuota"] - 1) if x["g"] else -1.0
            a[2] += 1
        ha, hlo, hhi = bootstrap_dias([(a[0], a[2]) for a in dias.values()])
        ro, rlo, rhi = bootstrap_dias([(a[1], a[2]) for a in dias.values()])
        cu = sum(x["cuota"] for x in sel) / len(sel)
        out[nombre] = {"n": len(sel), "ganadas": int(sum(x["g"] for x in sel)), "acierto": _r(ha), "acierto_ic": [_r(hlo), _r(hhi)], "cuota_media": _r(cu, 3),
                       "equilibrio": _r(1 / cu), "roi": _r(ro), "roi_ic": [_r(rlo), _r(rhi)], "dias": len(dias), "menos": sum(1 for x in sel if x["lado"] == "menos")}
    return out


def por_posicion(filas, pred):
    out = {}
    for lo, hi, nombre in ((-9, -1, "bajo la principal"), (0, 0, "principal"), (1, 2, "+1 a +2"), (3, 9, "+3 o más")):
        s = [r for r in filas if id(r) in pred and r["pos"] is not None and lo <= r["pos"] <= hi]
        if len(s) >= 200:
            out[nombre] = comparar(s, pred)
            out[nombre]["acierto_menos_pi"] = _r(sum(r["y"] - r["pi"] for r in s) / len(s))
    return out


# =========================================================================== informe
def correr(datos, rapido=False):
    escalera, principales = cargar(datos)
    dias = sorted({r["fecha"] for r in escalera})
    rep = {"datos": {"dias_escalera": len(dias), "lineas_escalera": len(escalera), "lineas_principales": len(principales),
                     "dias_principales": len({r["fecha"] for r in principales}), "burn_in_dias": BURN}}
    if len(dias) <= BURN:
        rep["aviso"] = f"hacen falta más de {BURN} días con pi/pe/pp para evaluar con walk-forward"
        return rep
    # referencia: la p publicada se reconstruye con la calibración vigente (sin mirar el futuro, walk-forward)
    base = {id(r): r["pi"] for r in escalera}
    cruda = {id(r): mezcla(r, calibrador.MEZCLA_EMP) for r in escalera}
    ev_base = [r for r in escalera if r["fecha"] in dias[BURN:]]
    rep["casa"] = comparar(ev_base, base)
    rep["cruda"] = comparar(ev_base, cruda)
    preds = {}
    rep["variantes"] = {}
    for nombre, (feat, prior, ridge) in VARIANTES.items():
        if rapido and nombre not in ("a_b", "prod_a_b_c", "anterior_pe_0.55"):
            continue
        preds[nombre] = walk_forward(escalera, feat, prior, ridge)
        rep["variantes"][nombre] = comparar(escalera, preds[nombre])
    ref = preds["prod_a_b_c"]
    for nombre in rep["variantes"]:        # cada variante contra la calibración vigente (comparación pareada por día)
        rep["variantes"][nombre]["vs_vigente"] = None if nombre == "prod_a_b_c" else comparar(escalera, preds[nombre], ref)
    rep["confiabilidad_prod"] = confiabilidad(escalera, ref)
    rep["por_mercado_prod"] = por_mercado(escalera, ref)
    rep["por_posicion_prod"] = por_posicion(escalera, ref)
    rep["colores"] = colores(escalera, ref)
    rep["simples_del_dia"] = simples_del_dia(escalera, ref)
    rep["sesgo_casa_linea_principal"] = sesgo_casa(principales)
    rep["dispersion_por_mercado"] = dispersion(principales)
    rep["back_to_back"] = efecto_b2b(principales)
    return rep


def texto(rep):
    L = []
    d = rep["datos"]
    L.append(f"Datos: {d['dias_escalera']} días con pi/pe/pp ({d['lineas_escalera']:,} líneas de escalera calificadas, "
             f"walk-forward con {d['burn_in_dias']} días de entrenamiento inicial); {d['lineas_principales']:,} líneas principales en {d['dias_principales']} días.")
    if "casa" not in rep:
        return "\n".join(L + [rep.get("aviso", "")])

    def fila(nombre, c):
        return (f"  {nombre:18s} Brier {c['brier']:.4f} (casa {c['brier_casa']:.4f})  Δ {c['d_brier'] * 1e4:+.2f}e-4 "
                f"[{c['d_brier_ic'][0] * 1e4:+.2f}, {c['d_brier_ic'][1] * 1e4:+.2f}]  logloss {c['logloss']:.4f}  días mejor {c['dias_mejor']}/{c['dias']}")
    L.append("\n== Walk-forward por día (Δ = variante − casa; negativo = mejor; IC 95 % por bootstrap de días) ==")
    L.append(fila("cruda (sin calibrar)", rep["cruda"]))
    for k, v in rep["variantes"].items():
        L.append(fila(k, v))
        w = v.get("vs_vigente")
        if w:
            L.append(f"  {'':18s}   vs vigente: Δ Brier {w['d_brier'] * 1e4:+.2f}e-4 [{w['d_brier_ic'][0] * 1e4:+.2f}, {w['d_brier_ic'][1] * 1e4:+.2f}]  "
                     f"Δ logloss {w['d_logloss'] * 1e4:+.2f}e-4  días mejor {w['dias_mejor']}/{w['dias']}")
    L.append("\n== Confiabilidad (calibración vigente, walk-forward) ==")
    for b in rep["confiabilidad_prod"]:
        L.append(f"  p [{b['desde']:.1f}, {b['hasta']:.1f})  n={b['n']:5d}  p media {b['p_media']:.3f}  casa {b['pi_media']:.3f}  acierto {b['acierto']:.3f}")
    L.append("\n== Por mercado (calibración vigente vs casa) ==")
    for m, c in rep["por_mercado_prod"].items():
        L.append(f"  {m:5s} n={c['n']:5d} Brier {c['brier']:.4f} casa {c['brier_casa']:.4f}  Δ {c['d_brier'] * 1e4:+.1f}e-4 [{c['d_brier_ic'][0] * 1e4:+.1f}, {c['d_brier_ic'][1] * 1e4:+.1f}]")
    L.append("\n== Por posición de la línea respecto de la principal ==")
    for k, c in rep["por_posicion_prod"].items():
        L.append(f"  {k:18s} n={c['n']:5d} acierto − pi {c['acierto_menos_pi'] * 100:+.1f} pts  Δ Brier {c['d_brier'] * 1e4:+.1f}e-4")
    L.append("\n== Colores publicados (la mayoría de los días con p sin calibrar) vs regla por p calibrada ==")
    for grupo in ("publicados", "por_p_calibrada"):
        for k, c in rep["colores"][grupo].items():
            if c["n"]:
                L.append(f"  {k:24s} n={c['n']:5d} acierto {c['acierto'] * 100:.1f} % {c['acierto_ic']}  (casa {c['pi_media'] * 100:.1f} %)  ROI {c['roi'] * 100:+.1f} % [{c['roi_ic'][0] * 100:+.1f}, {c['roi_ic'][1] * 100:+.1f}]")
    L.append("  acierto − p calibrada (p ≥ 0,5) por color publicado: " + ", ".join(
        f"{k} {v['acierto_menos_p'] * 100:+.1f} pts (n={v['n']})" for k, v in rep["colores"]["acierto_menos_p_calibrada(p>=0,5)"].items() if v["acierto_menos_p"] is not None))
    mn = rep["colores"]["mismo_n"]
    L.append(f"  mismo N ({mn['n']}): publicadas acierto {mn['publicadas']['acierto'] * 100:.1f} % ROI {mn['publicadas']['roi'] * 100:+.1f} % | "
             f"top por p calibrada acierto {mn['top_por_p_calibrada']['acierto'] * 100:.1f} % ROI {mn['top_por_p_calibrada']['roi'] * 100:+.1f} %")
    if rep.get("simples_del_dia"):
        L.append(f"\n== Simples del día: las {SIMPLES_N} de cada día a cuota ≥ {SIMPLES_CUOTA_MIN:.2f}, una por jugador y por partido (docs/seguimiento.js) ==")
        for k, c in rep["simples_del_dia"].items():
            if c["n"]:
                L.append(f"  {k:38s} n={c['n']:4d} ({c['menos']} «menos») acierto {c['acierto'] * 100:.1f} % [{c['acierto_ic'][0] * 100:.1f}, {c['acierto_ic'][1] * 100:.1f}]  "
                         f"cuota {c['cuota_media']:.2f} (hace falta {c['equilibrio'] * 100:.1f} %)  ROI {c['roi'] * 100:+.1f} % [{c['roi_ic'][0] * 100:+.1f}, {c['roi_ic'][1] * 100:+.1f}]  días {c['dias']}")
    s = rep["sesgo_casa_linea_principal"]
    if s:
        L.append(f"\n== Línea principal ({s['n']:,} líneas): overround medio {s['overround_medio']} ==")
        L.append(f"  «más» acierta {s['mas']['acierto'] * 100:.1f} % vs {s['mas']['justa'] * 100:.1f} % que implica la casa sin margen")
        L.append(f"  ROI plano «más» {s['roi_mas']['roi'] * 100:+.1f} % {s['roi_mas']['ic']}; «menos» {s['roi_menos']['roi'] * 100:+.1f} % {s['roi_menos']['ic']}; "
                 f"menos − más {s['menos_menos_mas']['roi'] * 100:+.1f} pts {s['menos_menos_mas']['ic']}")
    L.append("\n== Dispersión: z = (real − mu)/sd (desvío ideal 1,0; cobertura ideal 0,80) ==")
    for m, c in rep["dispersion_por_mercado"].items():
        L.append(f"  {m:5s} n={c['n']:5d} sesgo mu {c['sesgo_rel'] * 100:+.1f} %  z medio {c['z_medio']:+.3f}  desvío z {c['z_desvio']:.2f}  cobertura 80 % {c['cobertura80']:.2f}")
    if rep["back_to_back"]:
        L.append("\n== Back-to-back (z medio de quienes jugaron; mu ya incluye −2 min en el modelo anterior) ==")
        for k, v in rep["back_to_back"].items():
            L.append(f"  {k:6s} n={v['n']:5d} z medio {v['z_medio']:+.3f} IC {v['ic']}")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--datos", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "data"))
    ap.add_argument("--json", help="además de imprimir, escribe el informe completo en este archivo")
    ap.add_argument("--rapido", action="store_true", help="solo las variantes principales")
    a = ap.parse_args()
    rep = correr(a.datos, a.rapido)
    print(texto(rep))
    if a.json:
        with open(a.json, "w", encoding="utf-8") as fh:
            json.dump(rep, fh, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
