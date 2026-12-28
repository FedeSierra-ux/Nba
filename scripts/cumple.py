#!/usr/bin/env python3
"""«Qué se cumple más» y bajas recientes de titulares (solo librería estándar, sin red).

Dos usos:
  * scripts/resultados.py arma con `bloque()` la parte «cumple» de calibracion.json: cuánto se cumplieron las líneas ya calificadas
    según el lado (más / menos), el mercado, el tramo de cuota, la posición en la escalera, la probabilidad publicada y si al equipo
    le faltaba un titular. Y con `ajuste_sugeridas()` mide cuánto de más prometen las líneas que pueden entrar en una combinada sugerida.
  * scripts/actualizar.py usa `Plantel` para marcar, en los datos de hoy, a los compañeros de un titular que es baja reciente (`br`).

Definiciones (las mismas en los dos usos):
  titular       = promedió ≥ 27 minutos en sus últimos 10 partidos jugados (con al menos 5 partidos en los resultados guardados);
  figura        = titular que además promedió ≥ 18 puntos en esos partidos;
  baja reciente = el titular no juega y, antes de hoy, su equipo jugó como mucho 1 partido sin él (una baja larga ya está en las
                  cuotas y en los promedios de sus compañeros).

Advertencia: es análisis exploratorio. Las líneas de un mismo partido están muy correlacionadas y cada tabla es una comparación más;
una diferencia de 2 o 3 puntos con pocos días puede ser azar. Ninguna fila da ganancia esperada positiva con confianza.
"""
import math

MIN_TITULAR = 27.0       # minutos promedio para contar como titular
PTS_FIGURA = 18.0        # puntos promedio para contar como figura
MIN_PARTIDOS = 5         # partidos jugados mínimos para tener perfil
VENTANA = 10             # partidos del promedio
MAX_PERDIDOS = 1         # partidos del equipo sin el jugador (antes de hoy) para que la baja siga siendo «reciente»
DIAS_PARA_PERFIL = 8     # los primeros días con resultados solo arman promedios: no entran en las tablas de bajas
MIN_FILA = 100           # con menos líneas una fila se marca «chica»
CUOTA_SUG = 1.40         # cuota mínima de una pata de las sugeridas (docs/sugeridas.js)
P_SUG = 0.60             # probabilidad a partir de la que una línea puede entrar en una sugerida intermedia o segura
MIN_AJUSTE = 500         # líneas mínimas para aplicar el ajuste de las sugeridas
GRUPO = {"pts": "Puntos", "reb": "Rebotes", "ast": "Asistencias", "pra": "Combos (P+R+A, P+R, P+A, R+A)", "pr": "Combos (P+R+A, P+R, P+A, R+A)",
         "pa": "Combos (P+R+A, P+R, P+A, R+A)", "ra": "Combos (P+R+A, P+R, P+A, R+A)", "fg3m": "Triples",
         "fga": "Tiros (intentados, convertidos, libres)", "fgm": "Tiros (intentados, convertidos, libres)",
         "fta": "Tiros (intentados, convertidos, libres)", "ftm": "Tiros (intentados, convertidos, libres)",
         "stl": "Robos y tapas", "blk": "Robos y tapas", "tov": "Pérdidas y faltas", "pf": "Pérdidas y faltas"}
ORDEN_GRUPO = ["Puntos", "Rebotes", "Asistencias", "Combos (P+R+A, P+R, P+A, R+A)", "Triples",
               "Tiros (intentados, convertidos, libres)", "Robos y tapas", "Pérdidas y faltas"]
TRAMOS_CUOTA = ((1.30, 1.40), (1.40, 1.55), (1.55, 1.75), (1.75, 2.00), (2.00, 2.50), (2.50, 4.00), (4.00, 1e9))
TRAMOS_P = ((0.0, 0.45), (0.45, 0.55), (0.55, 0.60), (0.60, 0.65), (0.65, 1.01))


def _r(x, d=4):
    return None if x is None else round(x, d)


def _logit(p):
    p = min(0.995, max(0.005, p))
    return math.log(p / (1 - p))


# =========================================================================== plantel: quién es titular y quién falta
class Plantel:
    """Historial de minutos y puntos por jugador, armado día a día con los resultados (box scores) ya guardados."""

    def __init__(self):
        self.hist = {}       # id -> [(fecha, minutos, puntos)] solo partidos jugados, en orden
        self.eq = {}         # id -> equipo (el último que se le vio)
        self.nombre = {}     # id -> nombre
        self.juegos = {}     # equipo -> [fechas en las que jugó]

    def ubicar(self, lineas):
        """Equipo y nombre de cada jugador según las líneas de un día (historial o tablero): [{id, eq, j}]."""
        for x in lineas or []:
            if x.get("id") is None:
                continue
            if x.get("eq"):
                self.eq[x["id"]] = x["eq"]
            if x.get("j"):
                self.nombre[x["id"]] = x["j"]

    def sumar_dia(self, fecha, res):
        """Agrega los resultados de un día: {partidos: {gid: {local, visita}}, jugadores: {id: {min, pts}}}."""
        for pid, st in (res.get("jugadores") or {}).items():
            if (st.get("min") or 0) > 0:
                self.hist.setdefault(int(pid), []).append((fecha, st["min"], st.get("pts") or 0))
        for t in equipos_de(res):
            self.juegos.setdefault(t, []).append(fecha)

    def perfil(self, pid):
        """{min, pts, ultimo} con el promedio de sus últimos VENTANA partidos jugados, o None con menos de MIN_PARTIDOS."""
        hs = self.hist.get(pid) or []
        if len(hs) < MIN_PARTIDOS:
            return None
        ult = hs[-VENTANA:]
        return {"min": sum(h[1] for h in ult) / len(ult), "pts": sum(h[2] for h in ult) / len(ult), "ultimo": hs[-1][0]}

    def titulares(self, equipo):
        """[(id, perfil)] de los titulares del equipo según su último equipo conocido."""
        out = []
        for pid, eq in self.eq.items():
            if eq != equipo:
                continue
            pf = self.perfil(pid)
            if pf and pf["min"] >= MIN_TITULAR:
                out.append((pid, pf))
        return out

    def bajas_recientes(self, equipo, ausentes):
        """Titulares del equipo que están en `ausentes` (ids) y cuya baja es reciente. Devuelve
        [{id, j, min, pts, perdidos, fig}] ordenado por puntos (primero las figuras)."""
        ausentes = set(ausentes or ())
        out = []
        for pid, pf in self.titulares(equipo):
            if pid not in ausentes:
                continue
            perdidos = sum(1 for d in self.juegos.get(equipo, ()) if d > pf["ultimo"])
            if perdidos > MAX_PERDIDOS:
                continue
            out.append({"id": pid, "j": self.nombre.get(pid), "min": round(pf["min"], 1), "pts": round(pf["pts"], 1),
                        "perdidos": perdidos, "fig": pf["pts"] >= PTS_FIGURA})
        out.sort(key=lambda x: (-x["pts"], x["id"]))
        return out


def equipos_de(res):
    return {t for p in (res.get("partidos") or {}).values() for t in (p.get("local"), p.get("visita")) if t}


def plantel_de(dias, antes_de=None):
    """Plantel con todos los días de `dias` ([(fecha, foto_o_lineas, resultados)]) anteriores a `antes_de`."""
    pl = Plantel()
    for fecha, foto, res in sorted(dias, key=lambda d: d[0]):
        if antes_de and fecha >= antes_de:
            continue
        pl.ubicar((foto or {}).get("lineas") if isinstance(foto, dict) else foto)
        if res:
            pl.sumar_dia(fecha, res)
    return pl


def marca_br(bajas):
    """Marca compacta para una línea: 2 si entre las bajas recientes hay una figura, 1 si hay algún titular, None si no hay."""
    if not bajas:
        return None
    return 2 if any(b.get("fig") for b in bajas) else 1


# =========================================================================== tablas de «qué se cumple más»
class Fila:
    """Acumula líneas calificadas: acierto del «más», probabilidad de la casa y resultado de apostar 1 unidad a cada lado."""

    def __init__(self):
        self.n = self.aciertos = self.n_casa = self.n_menos = 0
        self.casa = self.u_mas = self.u_menos = 0.0
        self.dias = set()

    def sumar(self, fecha, y, cu_mas, pi=None, cu_menos=None):
        self.n += 1
        self.aciertos += y
        self.dias.add(fecha)
        self.u_mas += (cu_mas - 1.0) if y else -1.0
        if pi is not None:
            self.casa += pi
            self.n_casa += 1
        if cu_menos:
            self.n_menos += 1
            self.u_menos += -1.0 if y else (cu_menos - 1.0)

    def dict(self, k):
        n = self.n
        return {"k": k, "n": n, "dias": len(self.dias), "chica": n < MIN_FILA,
                "tasa": _r(self.aciertos / n) if n else None,
                "casa": _r(self.casa / self.n_casa) if self.n_casa else None,
                "roi": _r(self.u_mas / n) if n else None,
                "roi_menos": _r(self.u_menos / self.n_menos) if self.n_menos and self.n_menos == n else None}


def _tramo(x, tramos):
    for i, (a, b) in enumerate(tramos):
        if a <= x < b:
            return i
    return None


def _tabla(ident, titulo, nota, filas, orden):
    return {"id": ident, "titulo": titulo, "nota": nota, "filas": [filas[k].dict(k) for k in orden if k in filas and filas[k].n]}


def bloque(dias, calificar, ganada, perdida):
    """dias: [(fecha, foto_del_historial, resultados)]; calificar(x, res, gid_de) → ganada | perdida | otra cosa (no cuenta).
    Devuelve el bloque «cumple» de calibracion.json: {dias, desde, hasta, lineas, tablas: [{id, titulo, nota, filas}]}."""
    lado, merc, cuota, pos, prob, baja, avis = {}, {}, {}, {}, {}, {}, {}
    pl = Plantel()
    fechas, n_lineas = [], 0
    K_SIN, K_TIT, K_FIG = "Equipo completo (ninguna baja reciente)", "Falta un titular (baja reciente)", "Falta una figura (baja reciente, ≥ 18 pts)"
    A_SIN, A_TIT, A_FIG = "Sin aviso de baja reciente", "Aviso: falta un titular", "Aviso: falta una figura"
    POS = ["2 o más por debajo de la principal", "1 por debajo de la principal", "Línea principal", "1 por encima de la principal",
           "2 o más por encima de la principal"]
    for i, (fecha, foto, res) in enumerate(sorted(dias, key=lambda d: d[0])):
        if not foto or not res:
            continue
        gid_de = {x["id"]: x["gid"] for k in ("escalera", "lineas") for x in foto.get(k) or [] if x.get("gid")}
        pl.ubicar(foto.get("lineas"))
        # quién faltó de verdad hoy (según el box score) entre los titulares de cada equipo que jugó
        bajas_eq = {}
        if i >= DIAS_PARA_PERFIL:
            jug = res.get("jugadores") or {}
            for eq in equipos_de(res):
                aus = [pid for pid, _ in pl.titulares(eq) if (jug.get(str(pid), {}).get("min") or 0) <= 0]
                bajas_eq[eq] = pl.bajas_recientes(eq, aus)
        alguna = False
        principal = {}
        for x in foto.get("lineas") or []:
            principal[(x["id"], x["m"], x.get("per"))] = x.get("L")
            if x.get("per") is not None or not x.get("cu_mas"):
                continue
            r = calificar(x, res, gid_de)
            if r not in (ganada, perdida):
                continue
            y = 1 if r == ganada else 0
            cm, cn = x["cu_mas"], x.get("cu_menos")
            pi = (1 / cm) / (1 / cm + 1 / cn) if cn else None
            alguna = True
            n_lineas += 1
            lado.setdefault("Más de", Fila()).sumar(fecha, y, cm, pi)
            if cn:
                lado.setdefault("Menos de", Fila()).sumar(fecha, 1 - y, cn, None if pi is None else 1 - pi)
            g = GRUPO.get(x["m"])
            if g:
                merc.setdefault(g, Fila()).sumar(fecha, y, cm, pi, cn)
            if x.get("eq") in bajas_eq:
                bs = [b for b in bajas_eq[x["eq"]] if b["id"] != x["id"]]
                baja.setdefault(K_SIN if not bs else K_TIT, Fila()).sumar(fecha, y, cm, pi, cn)
                if any(b["fig"] for b in bs):
                    baja.setdefault(K_FIG, Fila()).sumar(fecha, y, cm, pi, cn)
            if "br" in x:                                   # aviso guardado antes del partido (desde la 0.15)
                avis.setdefault(A_SIN if not x["br"] else A_TIT, Fila()).sumar(fecha, y, cm, pi, cn)
                if x["br"] == 2:
                    avis.setdefault(A_FIG, Fila()).sumar(fecha, y, cm, pi, cn)
        grupos = {}
        for x in foto.get("escalera") or []:
            if x.get("per") is None and x.get("cu"):
                grupos.setdefault((x["id"], x["m"]), []).append(x)
        for (pid, m), xs in grupos.items():
            xs.sort(key=lambda x: x["L"])
            Ls = [x["L"] for x in xs]
            Lp = principal.get((pid, m, None))
            ip = Ls.index(Lp) if Lp in Ls else None
            for j, x in enumerate(xs):
                r = calificar(x, res, gid_de)
                if r not in (ganada, perdida):
                    continue
                y = 1 if r == ganada else 0
                alguna = True
                t = _tramo(x["cu"], TRAMOS_CUOTA)
                if t is not None:
                    cuota.setdefault(t, Fila()).sumar(fecha, y, x["cu"], x.get("pi"))
                if ip is not None:
                    d = max(-2, min(2, j - ip))
                    pos.setdefault(POS[d + 2], Fila()).sumar(fecha, y, x["cu"], x.get("pi"))
                if x["cu"] >= CUOTA_SUG and x.get("p") is not None:
                    tp = _tramo(x["p"], TRAMOS_P)
                    if tp is not None:
                        prob.setdefault(tp, Fila()).sumar(fecha, y, x["cu"], x.get("pi"))
        pl.sumar_dia(fecha, res)
        if alguna:
            fechas.append(fecha)

    def et_cuota(t):
        a, b = TRAMOS_CUOTA[t]
        return f"{a:.2f} o más".replace(".", ",") if b > 100 else f"{a:.2f} a {b - 0.01:.2f}".replace(".", ",")

    def et_p(t):
        a, b = TRAMOS_P[t]
        return f"{round(a * 100)} % o más" if b > 1 else (f"Menos de {round(b * 100)} %" if a == 0 else f"{round(a * 100)} a {round(b * 100)} %")

    cuota_n = {et_cuota(t): f for t, f in cuota.items()}
    prob_n = {et_p(t): f for t, f in prob.items()}
    tablas = [
        _tabla("lado", "Más de o menos de", "Línea principal de todos los mercados, a la cuota de Betano.", lado, ["Más de", "Menos de"]),
        _tabla("bajas", "Cuando falta un titular", "Línea principal de los compañeros. «Falta» se mira en el box score: incluye bajas que se "
               "anunciaron después de la foto de cuotas, así que la diferencia real para quien apuesta es menor. Titular: ≥ 27 minutos de "
               "promedio; reciente: el equipo jugó como mucho 1 partido sin él.", baja, [K_SIN, K_TIT, K_FIG]),
        _tabla("avisadas", "Bajas recientes avisadas antes del partido", "Lo mismo, pero solo con las bajas que la app ya marcaba en la foto "
               "previa al partido (se guarda desde la versión 0.15): es la medida honesta de la oportunidad.", avis, [A_SIN, A_TIT, A_FIG]),
        _tabla("cuota", "Por tramo de cuota", "Todas las líneas «más de» de la escalera. Cuanto más alta la cuota, más margen se queda la casa.",
               cuota_n, [et_cuota(t) for t in range(len(TRAMOS_CUOTA))]),
        _tabla("posicion", "Por altura de la línea", "Líneas «más de» de la escalera según su lugar respecto de la línea principal de Betano.",
               pos, POS),
        _tabla("mercado", "Por mercado", "Línea principal. «Menos» es el resultado de apostar al «menos de» de la misma línea.", merc, ORDEN_GRUPO),
        _tabla("modelo", "Por probabilidad del modelo", "Líneas «más de» con cuota de 1,40 o más, según la probabilidad que publicó la app.",
               prob_n, [et_p(t) for t in range(len(TRAMOS_P))]),
    ]
    return {"dias": len(fechas), "desde": fechas[0] if fechas else None, "hasta": fechas[-1] if fechas else None,
            "lineas": n_lineas, "min_fila": MIN_FILA, "tablas": [t for t in tablas if t["filas"]]}


# =========================================================================== ajuste de las sugeridas
def ajuste_sugeridas(filas):
    """filas: [(p_calibrada, y)] de las líneas que podrían entrar en una sugerida (cuota ≥ 1,40 y p ≥ 60 % con la calibración vigente).
    Al elegir siempre las de mayor probabilidad se eligen también las más sobreestimadas: acá se mide cuánto.
    Devuelve {n, prometido, real, delta, aplicado}: delta = logit(real) − logit(prometido), nunca positivo; se aplica (aplicado = true)
    solo con MIN_AJUSTE líneas o más."""
    n = len(filas)
    if not n:
        return {"n": 0, "prometido": None, "real": None, "delta": 0.0, "aplicado": False, "min": MIN_AJUSTE}
    prom = sum(p for p, _ in filas) / n
    real = sum(y for _, y in filas) / n
    delta = min(0.0, _logit(real) - _logit(prom))
    ok = n >= MIN_AJUSTE
    return {"n": n, "prometido": _r(prom), "real": _r(real), "delta": _r(delta if ok else 0.0), "aplicado": bool(ok and delta < 0), "min": MIN_AJUSTE}


def cargar_plantel(dir_datos, antes_de, leer):
    """Plantel con los resultados guardados en dir_datos/resultados anteriores a `antes_de` (AAAA-MM-DD). Los equipos y nombres salen
    de la foto COMPLETA de cada día (o de la liviana si no está): la liviana solo trae las líneas verdes y las patas sugeridas, y con ella
    1 de cada 4 titulares quedaba sin equipo ni nombre (no se lo podía reconocer cuando era baja). leer(ruta) → dict o None.
    Sin carpeta de resultados, queda vacío."""
    import glob, os
    dias = []
    for ruta in sorted(glob.glob(os.path.join(dir_datos, "resultados", "*.json"))):
        fecha = os.path.basename(ruta)[:-5]
        if fecha >= antes_de:
            continue
        res = leer(ruta)
        if not res:
            continue
        foto = leer(os.path.join(dir_datos, "historial", fecha + ".json")) or leer(os.path.join(dir_datos, "historial", fecha + ".lite.json"))
        dias.append((fecha, foto, res))
    return plantel_de(dias)
