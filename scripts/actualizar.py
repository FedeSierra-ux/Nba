#!/usr/bin/env python3
"""Baja los datos del día y calcula el semáforo de riesgo.

Fuentes (todas públicas y sin clave):
  * LudoProps  (https://ludoprops.com/api/...)  -> líneas, promedios, minutos, lesiones, cuotas de Betano
  * ESPN       (site.api.espn.com)               -> spread, total, moneyline, partidos de días previos (back-to-back)
                                                    y lesiones (/injuries: una consulta, se cruza con el estado de LudoProps)

Dos velocidades (el workflow corre la liviana cada 30 min y la completa cada 3 h):
  * COMPLETA (por defecto): todo, incluida la escalera de Betano y los últimos 50 partidos de cada jugador
    (≈ 1 consulta a LudoProps por jugador y mercado: ≈ 430 por corrida).
  * LIVIANA (--liviano): solo lo que cambia rápido (versión y tablero de LudoProps, ESPN: spread, total, moneyline,
    lesiones, últimos 5 y estado de los partidos; ≈ 18 consultas). Las escaleras y los registros de partidos
    se reutilizan del hoy.json y el tg.json anteriores (--base: el tg.json se busca al lado de hoy.json). Si esa base no sirve, hace una corrida completa.

Antes de escribir nada se verifica que el resultado sea publicable (JSON estricto, sin NaN; no menos del 50 % de los grupos de la
base previa ni más del 30 % de fichas fallidas): si no, termina con código 3 y NO toca hoy.json. Escribe hoy.json y, al lado,
tg.json (el registro de partidos de cada jugador-mercado: se baja aparte, al abrir la página de un jugador; cada grupo de hoy.json que
lo tiene lleva htg=true) y version.json (≈ 200 B: generado_en, completo_en, hash de hoy.json y de tg.json) que la página consulta para saber si hay datos nuevos. Las probabilidades
se calibran con los resultados propios (scripts/calibrador.py; parámetros en docs/data/calibrador.json).

Uso:
  python3 scripts/actualizar.py [--fecha AAAA-MM-DD] [--salida docs/data]
  python3 scripts/actualizar.py --liviano [--base RUTA_O_URL]        # base: el hoy.json publicado (por defecto)
  python3 scripts/actualizar.py --cache DIR --salida /tmp/salida     # depuración: copia local de las respuestas

Solo usa la librería estándar de Python (>= 3.9).
"""
import argparse, datetime as dt, gzip, hashlib, json, math, os, re, statistics as st, sys, threading, time, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))     # con «python -I» el directorio del script no entra solo
import calibrador
import cumple                                                   # noqa: E402  (calibración con los resultados propios)

LUDO = "https://ludoprops.com/api/"
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/"
UA = "NbaSemaforo/1.0 (uso personal; consultas espaciadas)"

# --------------------------------------------------------------------------- parámetros del modelo
SD_PARTIDO = 12.0        # desvío del margen final de un partido NBA (puntos)
UMBRAL_BLOWOUT = 14.5    # margen a partir del cual los titulares suelen sentarse
CUOTA_MIN = 1.30        # no se muestran líneas que paguen menos (pedido del usuario)
CUOTA_PREF = 1.40       # cuota que se prioriza: la recomendada / segura / de valor salen de las que pagan ≥ CUOTA_PREF (si el grupo no tiene ninguna, de las ≥ CUOTA_MIN)
P_MAX = 0.96            # techo de probabilidad por línea (lesión en el partido, faltas, minutos de basura)
P_MAX_MODELO = 0.97
# modelo de tasas de acierto (tipo props.cash)
MAX_PARTIDOS = 50        # partidos por jugador en el registro (ficha con rango=50: esta temporada y la anterior)
VIDA_MEDIA = 15.0        # el peso de un partido se reduce a la mitad cada 15 partidos de antigüedad
PESO_ANTERIOR = 0.6      # peso de un partido de la temporada pasada frente a uno de esta
K_PRIOR = 6.0            # partidos «virtuales» que aporta la cuota de Betano (prior del acierto empírico)
MEZCLA_EMP = 0.30        # p = 0,30 · acierto empírico con prior + 0,70 · proyección del modelo (backtest: la proyección aporta más que el acierto histórico)
OVERROUND_DEF = 1.05     # sobreprecio supuesto si la línea principal no tiene cuota de «menos»
VENTANAS = (("l5", 5), ("l10", 10), ("l15", 15), ("l20", 20))
COMBOS = {"pts": ("pts",), "reb": ("reb",), "ast": ("ast",), "pra": ("pts", "reb", "ast"),
          "pr": ("pts", "reb"), "pa": ("pts", "ast"), "ra": ("reb", "ast")}
ESTADOS_ROJO = {"Questionable", "Doubtful", "Out", "Suspension", "Suspended", "Inactive", "Day-To-Day"}
R0 = 0.27                # probabilidad de blowout "típica" (ya incluida en los promedios de temporada)
CV = {  # coeficiente de variación a priori por mercado (heurístico)
    'pts': .38, 'reb': .50, 'ast': .55, 'pra': .30, 'pr': .32, 'pa': .33, 'ra': .42,
    'fga': .30, 'fgm': .38, 'fg3m': .75, 'fg3a': .50, 'fta': .55, 'ftm': .65,
    'tov': .60, 'pf': .55, 'stl': .85, 'blk': 1.0,
    'fg2a': .40, 'fg2m': .50, 'ast_prob': .55, 'reb_prob': .50,
    '1q_pts': .70, '1q_reb': .90, '1q_ast': 1.0,
}
NOMBRE = {
    'pts': 'Puntos', 'reb': 'Rebotes', 'ast': 'Asistencias', 'pra': 'Puntos + Reb + Asist', 'pr': 'Puntos + Rebotes',
    'pa': 'Puntos + Asistencias', 'ra': 'Rebotes + Asistencias', 'fga': 'Tiros de campo intentados',
    'fgm': 'Tiros de campo convertidos', 'fg3m': 'Triples convertidos', 'fg3a': 'Triples intentados',
    'fta': 'Libres intentados', 'ftm': 'Libres convertidos', 'tov': 'Pérdidas', 'pf': 'Faltas', 'stl': 'Robos',
    'blk': 'Tapas', 'fg2a': 'Dobles intentados',
    'fg2m': 'Dobles convertidos', 'ast_prob': 'Asistencias (escalera)', 'reb_prob': 'Rebotes (escalera)',
    '1q_pts': '1er cuarto: puntos', '1q_reb': '1er cuarto: rebotes', '1q_ast': '1er cuarto: asistencias',
}
ESPN_A_TRI = {'NY': 'NYK', 'SA': 'SAS', 'GS': 'GSW', 'NO': 'NOP', 'UTAH': 'UTA', 'WSH': 'WAS'}
# corrida liviana: hoy.json publicado del que se toman las escaleras y los registros de partidos
URL_BASE = "https://fedesierra-ux.github.io/Nba/data/hoy.json"
BASE_MAX_HORAS = 6       # una base cuya última corrida COMPLETA («completo_en») es más vieja que esto no se reutiliza:
                         # se hace una corrida completa (el workflow corre una cada 3 h: aguanta que falle una)

# Chequeos de sanidad antes de escribir hoy.json (ver verificar_sanidad): si no pasan, la corrida termina con EXIT_SANIDAD
# y no se escribe nada (el sitio sigue con el hoy.json anterior, que es mejor que uno roto).
EXIT_SANIDAD = 3
SANIDAD_MIN_GRUPOS = 0.5         # grupos publicables < 50 % de los de la base previa (mismos partidos sin empezar) → no se publica
SANIDAD_MAX_FICHAS_FALLIDAS = 0.30
SANIDAD_MIN_BASE = 20            # con menos grupos en la base la comparación es puro ruido
SANIDAD_MIN_FICHAS = 10          # con menos fichas objetivo el porcentaje de fallidas no dice nada
DESCARTES = {"no_finito": 0}     # filas, líneas y grupos descartados por traer NaN/infinito (se informa en «avisos»)


# --------------------------------------------------------------------------- red
# Copia local de las respuestas (opcional, apagada por defecto; el workflow no la usa):
#   --cache DIR (o la variable NBA_CACHE=DIR): si la respuesta de una URL ya está en DIR se lee de ahí, sin consultar;
#                si no, se consulta y se guarda. Sirve para depurar sin cargar el servidor de LudoProps (es gratuito).
#   --guardar-crudo DIR: consulta todo y guarda cada respuesta en DIR.
#   --repetir DIR: recalcula todo desde DIR sin consultar a nadie (falla si falta alguna respuesta).
# Los archivos son <sha1 de la URL>.json, así que los tres modos comparten carpeta. Nunca se suben al repositorio.
CRUDO = {"modo": None, "dir": None}
CONSULTAS = {"red": 0, "cache": 0}      # consultas reales y respuestas leídas de la copia local (se informan al final)
_CANDADO = threading.Lock()


def _contar(clave):
    with _CANDADO:
        CONSULTAS[clave] += 1


def en_copia(url):
    """True si la respuesta de `url` sale de la copia local (no hace falta esperar entre consultas)."""
    return CRUDO["modo"] == "repetir" or (CRUDO["modo"] == "cache" and os.path.exists(_ruta_crudo(url)))


def _ruta_crudo(url):
    return os.path.join(CRUDO["dir"], hashlib.sha1(url.encode("utf-8")).hexdigest() + ".json")


def _leer_crudo(url):
    with open(_ruta_crudo(url), encoding="utf-8") as fh:
        datos = json.load(fh)
    _contar("cache")
    return datos


def pedir(url, intentos=3, espera=2.0, timeout=60):
    if CRUDO["modo"] == "repetir":
        if not os.path.exists(_ruta_crudo(url)):
            raise RuntimeError(f"No hay copia cruda de {url}")
        return _leer_crudo(url)
    if CRUDO["modo"] == "cache" and os.path.exists(_ruta_crudo(url)):
        return _leer_crudo(url)
    ultimo = None
    for i in range(intentos):
        try:
            _contar("red")
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                datos = json.load(r)
            if CRUDO["modo"] in ("guardar", "cache"):
                tmp = _ruta_crudo(url) + ".tmp"
                with open(tmp, "w", encoding="utf-8") as fh:
                    json.dump(datos, fh, ensure_ascii=False)
                os.replace(tmp, _ruta_crudo(url))      # atómico: una corrida cortada no deja archivos a medias
            return datos
        except Exception as e:  # noqa: BLE001
            ultimo = e
            time.sleep(espera * (i + 1))
    raise RuntimeError(f"No pude leer {url}: {ultimo}")


def tri(a):
    return ESPN_A_TRI.get(a, a)


# --------------------------------------------------------------------------- matemática
def phi(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def sig(x):
    return 1 / (1 + math.exp(-x))


def logit(p):
    p = min(.995, max(.005, p))
    return math.log(p / (1 - p))


def nb_sf(linea, mu, var):
    """P(X > linea) con binomial negativa (o Poisson si no hay sobredispersión). Línea tipo x.5."""
    k = int(math.floor(linea))
    if k < 0:
        return 1.0
    if var <= mu * 1.02:
        pmf = math.exp(-mu); cdf = pmf
        for i in range(1, k + 1):
            pmf *= mu / i; cdf += pmf
        return 1 - cdf
    r = mu * mu / (var - mu); p = r / (r + mu)
    pmf = p ** r; cdf = pmf
    for i in range(1, k + 1):
        pmf *= (i - 1 + r) / i * (1 - p); cdf += pmf
    return 1 - cdf


def p_mas(linea, mu, sd):
    """P(X > linea). Binomial negativa para medias chicas, normal para grandes, y una mezcla entre 4 y 8
    para que la probabilidad no salte al cruzar un umbral."""
    if mu <= 0:
        return 0.0
    pn = 1 - phi((linea - mu) / sd)
    if mu >= 8:
        return pn
    pb = nb_sf(linea, mu, sd * sd)
    if mu <= 4:
        return pb
    w = (mu - 4) / 4
    return (1 - w) * pb + w * pn


def prob_blowout(spread):
    """P(|margen| >= 14.5) para un partido con spread dado (favorito por `spread` puntos)."""
    if spread is None:
        return None
    s = abs(spread)
    return (1 - phi((UMBRAL_BLOWOUT - s) / SD_PARTIDO)) + phi((-UMBRAL_BLOWOUT - s) / SD_PARTIDO)


def minutos_perdidos_blowout(min_proy):
    if min_proy >= 30:
        return 7.0
    if min_proy >= 24:
        return 5.0
    return 2.0


# --------------------------------------------------------------------------- contexto de partidos (ESPN)
def contexto_partidos(fecha, partidos_ludo, avisos):
    """Spread / total / moneyline / back-to-back por partido. Devuelve dict game_id -> info."""
    d0 = dt.date.fromisoformat(fecha)
    fechas = {i: (d0 - dt.timedelta(days=i)) for i in range(0, 4)}
    juegos = {}
    for i, dia in fechas.items():
        try:
            sb = pedir(ESPN + "scoreboard?dates=" + dia.strftime("%Y%m%d"))
        except Exception as e:  # noqa: BLE001
            avisos.append(f"ESPN scoreboard {dia}: {e}")
            juegos[i] = None
            continue
        juegos[i] = sb.get("events", [])
    jugaron = {i: set() for i in range(1, 4)}
    for i in range(1, 4):
        for ev in juegos.get(i) or []:
            estado_ev = (((ev.get("status") or {}).get("type") or {}).get("name") or "")
            if estado_ev in ("STATUS_POSTPONED", "STATUS_CANCELED", "STATUS_SUSPENDED"):
                continue
            for c in ev["competitions"][0]["competitors"]:
                jugaron[i].add(tri(c["team"]["abbreviation"]))

    por_equipos = {}
    for ev in juegos.get(0) or []:
        c = ev["competitions"][0]
        eq = {x["homeAway"]: tri(x["team"]["abbreviation"]) for x in c["competitors"]}
        por_equipos[(eq["home"], eq["away"])] = ev

    info = {}
    for p in partidos_ludo:
        loc, vis = p["local"], p["visita"]
        ev = por_equipos.get((loc, vis)) or por_equipos.get((vis, loc))
        r = {"spread": None, "fav": None, "total": None, "ml": {}, "proveedor": None, "espn_id": None,
             "records": {}, "lesiones": {}, "ultimos5": {}}
        if ev:
            r["espn_id"] = ev["id"]
            comp = ev["competitions"][0]
            for x in comp["competitors"]:
                rec = next((q["summary"] for q in x.get("records", []) if q.get("type") == "total"), None)
                r["records"][tri(x["team"]["abbreviation"])] = rec
            odds = (comp.get("odds") or [None])[0]
            if odds:
                r["proveedor"] = (odds.get("provider") or {}).get("name")
                r["total"] = odds.get("overUnder")
                sp = odds.get("spread")
                if sp is not None:
                    r["spread"] = abs(float(sp))
                    away_fav = (odds.get("awayTeamOdds") or {}).get("favorite")
                    home_fav = (odds.get("homeTeamOdds") or {}).get("favorite")
                    r["fav"] = vis if away_fav else loc if home_fav else None
                    if r["fav"] is None:
                        det = str(odds.get("details") or "").split()
                        if len(det) == 2 and det[1].startswith("-"):
                            cand = tri(det[0])
                            r["fav"] = cand if cand in (loc, vis) else None
                    if r["spread"] == 0:
                        r["fav"] = None
            # detalle: moneyline y lesiones
            try:
                s = pedir(ESPN + "summary?event=" + ev["id"])
                pc = (s.get("pickcenter") or [None])[0] or {}
                ml_a = (pc.get("awayTeamOdds") or {}).get("moneyLine")
                ml_h = (pc.get("homeTeamOdds") or {}).get("moneyLine")
                num = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else None
                r["ml"] = {vis: num(ml_a), loc: num(ml_h)}
                for bloque in s.get("injuries") or []:
                    t = tri(((bloque.get("team") or {}).get("abbreviation")) or "")
                    r["lesiones"][t] = [
                        {"jugador": (i.get("athlete") or {}).get("displayName"),
                         "estado": i.get("status"),
                         "nota": ((i.get("details") if isinstance(i.get("details"), dict) else {}).get("type")
                                  or (i.get("type") if isinstance(i.get("type"), dict) else {}).get("description"))}
                        for i in bloque.get("injuries", [])
                    ]
                for bloque in s.get("lastFiveGames") or []:
                    t = tri(((bloque.get("team") or {}).get("abbreviation")) or "")
                    r["ultimos5"][t] = [{"rival": tri(((e.get("opponent") or {}).get("abbreviation")) or ""),
                                         "res": e.get("gameResult"), "marcador": e.get("score"),
                                         "fecha": e.get("gameDate")} for e in bloque.get("events", [])]
            except Exception as e:  # noqa: BLE001
                avisos.append(f"ESPN summary {ev['id']}: {e}")
        else:
            avisos.append(f"Sin datos de ESPN para {vis} @ {loc}")
        # back-to-back
        for t in (loc, vis):
            ayer = t in jugaron[1]
            en4 = sum(1 for i in (1, 2, 3) if t in jugaron[i]) + 1
            r.setdefault("descanso", {})[t] = {"b2b": ayer, "tres_en_cuatro": en4 >= 3,
                                              "dias": 0 if ayer else (1 if t in jugaron[2] else 2 if t in jugaron[3] else 3)}
        r["p_blowout"] = prob_blowout(r["spread"])
        info[p["game_id"]] = r
    return info


# --------------------------------------------------------------------------- estado del jugador: cruce con las lesiones de ESPN
ESPN_MAX_DIAS = 7        # una anotación de ESPN más vieja que esto no se usa: puede ser un dato que quedó sin actualizar
ESTADOS_BAJA = {"Out", "Suspension", "Suspended", "Inactive"}
_SUFIJOS = {"jr", "sr", "ii", "iii", "iv", "v"}


def clave_nombre(nombre):
    """Nombre sin tildes, mayúsculas, puntos ni sufijos (Jr., III): 'Egor Dëmin' y 'Egor Demin' coinciden."""
    t = unicodedata.normalize("NFD", str(nombre or ""))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    t = re.sub(r"[.'’`,\-]", " ", t)
    return " ".join(w for w in t.split() if w not in _SUFIJOS)


def _fecha_espn(texto):
    """'2026-12-21T15:26Z' (ESPN, sin segundos) -> datetime UTC; None si no se puede leer."""
    for fmt in ("%Y-%m-%dT%H:%MZ", "%Y-%m-%dT%H:%M:%SZ"):
        try:
            return dt.datetime.strptime(texto, fmt).replace(tzinfo=dt.timezone.utc)
        except (TypeError, ValueError):
            pass
    return None


def lesiones_espn(datos, ahora, max_dias=ESPN_MAX_DIAS):
    """Respuesta de ESPN /injuries -> {(equipo, nombre): reg, (None, nombre): reg}.
    reg = {"estado": "Out" | "Day-To-Day", "fecha": 'AAAA-MM-DDTHH:MMZ'}. Se descartan las anotaciones de más de `max_dias`,
    las que no se entienden y los nombres repetidos (si dos jugadores se llaman igual, no se adivina). (None, nombre) sirve
    para cuando el equipo no coincide (cambio reciente de equipo) y solo existe si el nombre es único en toda la liga."""
    por_eq, por_nom, repetidos = {}, {}, set()
    for bloque in (datos or {}).get("injuries") or []:
        for i in (bloque or {}).get("injuries") or [] if isinstance(bloque, dict) else []:
            if not isinstance(i, dict):
                continue
            at = i.get("athlete") or {}
            nom = clave_nombre(at.get("displayName"))
            est = i.get("status")
            if not nom or est not in ("Out", "Day-To-Day") and est not in ESTADOS_BAJA:
                continue
            f = _fecha_espn(i.get("date"))
            if f is None or (ahora - f).total_seconds() > max_dias * 86400:
                continue
            eq = tri(((at.get("team") or {}).get("abbreviation")) or "") or None
            reg = {"estado": "Out" if est in ESTADOS_BAJA else "Day-To-Day", "fecha": i.get("date")}
            if nom in por_nom and por_nom[nom] != reg:
                repetidos.add(nom)
            por_nom[nom] = reg
            por_eq[(eq, nom)] = reg
    out = dict(por_eq)
    for nom, reg in por_nom.items():
        if nom not in repetidos:
            out[(None, nom)] = reg
    return out


def estado_con_espn(estado, reg):
    """(estado final, fuente). ESPN dice «Baja»: pisa cualquier estado que no sea ya una baja. ESPN dice «día a día»: solo completa
    cuando LudoProps no tiene estado. Nunca se baja la gravedad de lo que ya hay. La fuente es 'ESPN' solo si ESPN cambió algo."""
    if not reg:
        return estado, None
    if reg["estado"] == "Out" and estado not in ESTADOS_BAJA:
        return "Out", "ESPN"
    if reg["estado"] == "Day-To-Day" and not estado:
        return "Day-To-Day", "ESPN"
    return estado, None


# --- reporte oficial de lesiones de la NBA (docs/data/lesiones.json, lo escribe scripts/lesiones.py cada 15 minutos)
GRAVEDAD = {"Probable": 1, "Day-To-Day": 2, "Questionable": 3, "Doubtful": 4, "Out": 5, "Suspension": 5, "Suspended": 5, "Inactive": 5}
NBA_MAX_HORAS = 3        # un reporte más viejo que esto no se usa (el script dejó de correr o la NBA dejó de responder)


def lesiones_nba(datos, fecha, ahora, max_horas=NBA_MAX_HORAS):
    """lesiones.json → {(equipo, clave_nombre): {"estado", "hora"}} con lo que el reporte oficial dice para los partidos de `fecha`.
    Vacío si el archivo no está, es viejo o no se entiende. Quien figura «Available» (juega) no entra."""
    if not isinstance(datos, dict) or not isinstance(datos.get("reporte"), dict) or not isinstance(datos.get("jugadores"), list):
        return {}
    try:                                           # cuenta la hora del REPORTE (la NBA publica uno cada 15 minutos), no la de la lectura
        t = datos["reporte"].get("publicado") or datos.get("generado_en")
        leido = dt.datetime.strptime(t, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except (TypeError, ValueError):
        return {}
    if abs((ahora - leido).total_seconds()) > max_horas * 3600:
        return {}
    out = {}
    for x in datos["jugadores"]:
        if not isinstance(x, dict) or not all(isinstance(x.get(c), str) for c in ("j", "eq", "dia", "est")):
            continue
        if x["dia"] != fecha or x["est"] not in GRAVEDAD:
            continue
        nom = clave_nombre(x["j"])
        if nom and x["eq"]:
            out[(x["eq"], nom)] = {"estado": x["est"], "hora": datos["reporte"].get("hora")}
    return out


def estado_con_nba(estado, reg):
    """(estado final, fuente). El reporte oficial solo SUBE la gravedad (nada < probable < día a día < en duda < dudoso < baja):
    es más nuevo que el tablero, pero una baja que ya conocían LudoProps o ESPN no se levanta sola. La fuente es 'NBA' si cambió algo."""
    if not reg or GRAVEDAD.get(reg.get("estado"), 0) <= GRAVEDAD.get(estado, 0):
        return estado, None
    return reg["estado"], "NBA"


def buscar_lesion(lesiones, fila):
    nom = clave_nombre(fila.get("nombre"))
    return lesiones.get((tri(fila.get("equipo") or ""), nom)) or lesiones.get((None, nom))


# --------------------------------------------------------------------------- modelo por línea
_RE_SIN = re.compile(r"^Sin (.+?) se proyecta", re.I)
_RE_TIPO_AJ = re.compile(r"\((real|mezcla|estimado)", re.I)
AJ_MIN_ABS = 0.05        # por debajo de esto el ajuste por bajas no se publica (ruido)


def ajuste_bajas(f):
    """Cuánto sube (o baja) la proyección de un jugador por los compañeros ausentes, según LudoProps:
    {"v": cambio en la unidad del mercado, "min": cambio en minutos, "sin": [ausentes], "t": real|mezcla|estimado}.
    None si no hay ausentes que lo expliquen. La probabilidad del modelo YA incluye este ajuste (viene en la proyección)."""
    v = f.get("ajuste")
    if not isinstance(v, (int, float)) or isinstance(v, bool) or abs(v) < AJ_MIN_ABS:
        return None
    txt = f.get("ajuste_texto") or ""
    m = _RE_SIN.match(txt)
    sin = [x.strip() for x in m.group(1).split(",") if x.strip()] if m else []
    if not sin:
        return None
    mn = f.get("ajuste_min")
    t = _RE_TIPO_AJ.search(txt)
    return {"v": round(v, 2), "min": round(mn, 1) if isinstance(mn, (int, float)) and not isinstance(mn, bool) else None,
            "sin": sin, "t": t.group(1).lower() if t else None}


def _finito(x):
    """False si en `x` (número, lista, tupla o dict, a cualquier profundidad) hay un NaN o un infinito.
    json.load de Python acepta «NaN» y «Infinity» y json.dumps los escribe tal cual, pero no son JSON: el navegador
    rechaza el archivo entero (JSON.parse). Por eso se descartan la fila, la línea o el grupo que los traiga."""
    if isinstance(x, float):
        return math.isfinite(x)
    if isinstance(x, dict):
        return all(_finito(v) for v in x.values())
    if isinstance(x, (list, tuple)):
        return all(_finito(v) for v in x)
    return True


def _sin_no_finitos(x):
    """Copia de `x` con los NaN/infinitos reemplazados por None (un dato que falta, no un dato que rompe todo)."""
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _sin_no_finitos(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_sin_no_finitos(v) for v in x]
    return x


def evaluar(f, ctx):
    """Devuelve un dict liviano con el lado recomendado, probabilidad y semáforo.
    None si la fila no sirve (mercado sin modelo, sin línea o sin últimos partidos, o con NaN/infinitos)."""
    e = _evaluar(f, ctx)
    if e is not None and not _finito(e):
        DESCARTES["no_finito"] += 1
        return None
    return e


def _evaluar(f, ctx):
    merc = f["mercado"]
    ult = [x for x in (f.get("ult") or []) if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)]
    if merc not in CV or not ult or not isinstance(f.get("linea"), (int, float)) or not math.isfinite(f["linea"]) or f["linea"] <= 0:
        return None
    L = f["linea"]
    n_t = f.get("n_temp") or 0
    prom_t = f.get("prom_temp") if f.get("prom_temp") is not None else f.get("prom")
    m10 = st.mean(ult)
    completo = f.get("media") is not None
    mu0 = f["media"] if completo else (0.5 * (prom_t if prom_t is not None else m10) + 0.5 * m10)
    min_proy = f.get("min_proy") or f.get("min_prom") or 0

    # ---- contexto del partido: blowout. El back-to-back NO resta minutos: en los resultados reales (35 días, ≈4.600 líneas) quien
    # jugó en el segundo día de back-to-back rindió +0,15 desvíos POR ENCIMA de una proyección que ya le restaba 2 minutos, y en el registro
    # de 83 jugadores jugó +1,1 minutos (± 0,3) más que su promedio (quien descansa no juega y esas patas se anulan). Ver scripts/backtest.py.
    g = ctx.get(f["game_id"], {})
    desc = (g.get("descanso") or {}).get(f["equipo"], {})
    r = g.get("p_blowout")
    dmin = 0.0
    if r is not None and min_proy >= 20:
        dmin += (r - R0) * minutos_perdidos_blowout(min_proy)
    factor = 1.0 - (dmin / min_proy) if min_proy else 1.0
    factor = min(1.04, max(0.85, factor))
    mu = mu0 * factor

    sd10 = st.pstdev(ult) if len(ult) > 1 else 0
    prior = max(CV[merc] * mu0, .6)
    sd = math.sqrt(.6 * sd10 ** 2 + .4 * prior ** 2)
    p_propio0 = p_mas(L, mu0, sd)
    p_propio = p_mas(L, mu, sd)
    p_sitio = None
    if f.get("prob") is not None:
        p_sitio = min(.97, max(.03, f["prob"] + (p_propio - p_propio0)))
    p_modelo = p_propio if p_sitio is None else .5 * p_sitio + .5 * p_propio
    casa = f.get("casa")
    p_mkt_over = casa["prob"] if (casa and casa.get("prob") is not None) else None
    # Al elegir siempre el lado donde el modelo más discrepa con la casa se sobreestima (maldición del ganador):
    # cuando hay cuota, se promedia el modelo con la probabilidad de la casa sin margen.
    # Sin cuota no hay con qué contrastar: se acerca el modelo a 50% en la misma proporción.
    p_over = (.5 * p_modelo + .5 * .5) if p_mkt_over is None else .5 * p_modelo + .5 * p_mkt_over
    lado = 'mas' if p_over >= .5 else 'menos'
    p = p_over if lado == 'mas' else 1 - p_over
    sg = 1 if lado == 'mas' else -1

    def tasa(x):
        return None if x is None else (x if lado == 'mas' else 1 - x)
    r10, rtemp = tasa(f.get("pct_ult")), tasa(f.get("pct_temp"))
    rh2h = tasa(f.get("pct_h2h")) if (f.get("n_h2h") or 0) >= 4 else None
    senales = [x for x in (r10, rtemp, rh2h) if x is not None]
    a_favor = sum(1 for x in senales if x >= .6)
    en_contra = sum(1 for x in senales if x <= .4)

    def margen(x):
        return sg * (x - L) / L if L else 0
    prom_ok = sum(1 for x in (prom_t if prom_t is not None else m10, m10, mu) if margen(x) >= .04)
    prom_mal = sum(1 for x in (prom_t if prom_t is not None else m10, m10, mu) if margen(x) <= -.04)

    # ---- banderas
    mins = f.get("min_ult") or []
    med = st.median(mins) if mins else 0
    bajos = sum(1 for m in mins if m < .7 * med)
    estado = f.get("estado")
    banderas, rojo, graves = [], False, 0
    if estado in ESTADOS_ROJO:
        rojo = True; banderas.append(f"lesión: {estado}")
    elif estado:
        banderas.append(f"lesión: {estado}")
    if f.get("no_sugerir"):
        rojo = True; banderas.append('el sitio lo marca "no sugerir"')
    if f.get("rol") == 'poco minuto' or min_proy < 20:
        rojo = True; banderas.append(f"pocos minutos ({min_proy:.0f})")
    if n_t < 6:
        graves += 1; banderas.append(f"muestra chica ({n_t} partidos)")
    if bajos >= 2:
        graves += 1; banderas.append(f"minutos inestables ({bajos} de {len(mins)} partidos <70% de lo típico)")
    if min_proy < 26 and lado == 'mas':
        graves += 1; banderas.append(f"minutos justos ({min_proy:.0f})")
    if en_contra >= 1:
        graves += 1; banderas.append("historial en contra")
    if (lado == 'mas' and f.get("cruce") == 'F') or (lado == 'menos' and f.get("cruce") == 'A'):
        banderas.append(f"cruce {f['cruce']}: el rival defiende {'bien' if f['cruce'] == 'F' else 'mal'} esta posición (poca evidencia)")
    if p_sitio is not None and abs(p_propio - p_sitio) > .15:
        graves += 1; banderas.append("los modelos discrepan")
    tope_amarillo = False
    sp = g.get('spread')
    texto_spread = f"spread {sp:g}" if sp is not None else "spread no disponible"
    if p_mkt_over is not None:
        gap = (p_modelo - p_mkt_over) if lado == 'mas' else (p_mkt_over - p_modelo)
        if gap > .20:
            graves += 2
            banderas.append(f"el modelo lo ve mucho más probable que la casa ({p_modelo if lado == 'mas' else 1 - p_modelo:.0%} vs {p_mkt_over if lado == 'mas' else 1 - p_mkt_over:.0%})")
    if r is not None and r >= .45 and min_proy >= 26 and lado == 'mas':
        tope_amarillo = True
        banderas.append(f"riesgo de blowout alto ({texto_spread}): titulares pueden sentarse")
    elif r is not None and r >= .38 and min_proy >= 26 and lado == 'mas':
        banderas.append(f"riesgo de blowout medio ({texto_spread})")
    if not completo:
        tope_amarillo = True; banderas.append("modelo básico (sin proyección del sitio)")
    if casa is None:
        tope_amarillo = True
        banderas.append("sin cuota en Betano (no se puede contrastar con la casa)")

    # (p de aquí es la mezcla propia sin calibrar: el color que cuenta es el de paso(); este solo se usa para el lado «menos»)
    color = color_semaforo(p, rojo, min_proy, estado, tope_amarillo)

    cu_mas = casa["mas"] if casa else None
    cu_menos = casa["menos"] if casa else None
    cuota = (cu_mas if lado == 'mas' else cu_menos) if casa else None
    p_mkt = None
    if p_mkt_over is not None:
        p_mkt = p_mkt_over if lado == 'mas' else 1 - p_mkt_over
    ajuste = f.get("ajuste_texto")

    def r3(x):
        return None if x is None else round(x, 3)

    # parámetros que reutilizan las demás líneas (escalera) del mismo jugador y mercado
    p0_main = p_mas(L, mu, sd)
    k = {
        "mu": mu, "sd": sd, "prom_t": prom_t if prom_t is not None else m10, "m10": m10, "ult": ult,
        "min_proy": min_proy, "mins": mins, "bajos": bajos, "n_t": n_t, "est": estado, "completo": completo,
        "tiene_mercado": casa is not None,
        "d_modelo": max(-1.0, min(1.0, logit(p_modelo) - logit(p0_main))),
        "d_mkt": max(-1.0, min(1.0, logit(p_mkt_over) - logit(p0_main))) if p_mkt_over is not None else None,
        "overround": (1 / casa["mas"] + 1 / casa["menos"]) if (casa and casa.get("mas") and casa.get("menos")) else None,
        "p_over_main": p_over, "L": L, "pct_temp": f.get("pct_temp"), "pct_h2h": f.get("pct_h2h"), "n_h2h": f.get("n_h2h") or 0,
        "no_sugerir": bool(f.get("no_sugerir")), "rol": f.get("rol"), "cruce": f.get("cruce"),
        "blow": r, "texto_spread": texto_spread, "b2b": bool(desc.get("b2b")),
    }
    return {
        "_k": k,
        "id": f["id"], "j": f["nombre"], "eq": f["equipo"], "riv": f["rival"], "loc": bool(f["local"]),
        "gid": f["game_id"], "pos": f.get("posicion"), "m": merc, "mn": NOMBRE.get(merc, merc),
        "per": f.get("periodo"), "L": L, "lado": lado,
        "cu": cuota, "cu_mas": cu_mas, "cu_menos": cu_menos,
        "p": r3(p), "p_mkt": r3(p_mkt), "p_sitio": r3(None if p_sitio is None else (p_sitio if lado == 'mas' else 1 - p_sitio)),
        "p_propio": r3(p_propio if lado == 'mas' else 1 - p_propio),
        "p_modelo": r3(p_modelo if lado == 'mas' else 1 - p_modelo),
        "mu": round(mu, 2), "mu0": round(mu0, 2), "sd": round(sd, 2),
        "pt": None if prom_t is None else round(prom_t, 2), "p10": round(m10, 2), "n": n_t,
        "ult": ult, "r10": r3(r10), "rt": r3(rtemp), "rh": r3(rh2h),
        "min": round(min_proy, 1), "min_ult": mins, "rol": f.get("rol"), "est": estado, "est_f": f.get("estado_fuente"),
        "cruce": f.get("cruce"), "dvp": puesto_defensa(f), "aj": ajuste, "bj": ajuste_bajas(f),
        "fl": banderas, "c": color, "rojo_duro": bool(rojo), "mod": "completo" if completo else "basico",
    }


# --------------------------------------------------------------------------- partidos de la temporada (ficha de LudoProps)
def anio_temporada(tablero=None, fecha=None):
    """Primer año de la temporada actual (2026 para la 2026-27).
    Sale de «temporada_defensa» del tablero (["2026-27"]); si no está, de la fecha: de septiembre en adelante
    es la temporada que empieza ese año, antes es la que empezó el año anterior."""
    td = (tablero or {}).get("temporada_defensa")
    for t in (td if isinstance(td, list) else [td]):
        try:
            return int(str(t)[:4])
        except (TypeError, ValueError):
            continue
    d = dt.date.fromisoformat(fecha) if fecha else dt.date.today()
    return d.year if d.month >= 9 else d.year - 1


def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def log_jugador(grafico, anio):
    """Partidos del jugador a partir de la lista «grafico» de una ficha de LudoProps (pedida con rango=50).
    Cada partido trae fecha, rival, local, marcador [propio, rival], min, tipo y pts/reb/ast, así que de una
    sola consulta salen los registros de puntos, rebotes, asistencias y los combos.
    Devuelve una lista de dicts del más viejo al más nuevo (hasta MAX_PARTIDOS), solo con:
      * temporada regular («tipo» = Regular Season): se excluyen playoffs, play-in y pretemporada;
      * esta temporada (temporada = 1, desde el 1/10 de `anio`) y la anterior (0); las más viejas no entran;
      * partidos jugados: con 0 minutos o sin minutos no entran.
    b2b = 1 si el partido previo del jugador (de cualquier tipo) fue el día anterior."""
    items = [x for x in (grafico or []) if isinstance(x, dict) and x.get("fecha")]
    items.sort(key=lambda x: str(x.get("fecha")))            # estable: ya vienen en orden cronológico
    inicio, inicio_ant = f"{anio}-10-01", f"{anio - 1}-10-01"
    out, previa = [], None
    for x in items:
        fecha = str(x.get("fecha"))[:10]
        b2b = 0
        try:
            hoy = dt.date.fromisoformat(fecha)
            if previa is not None and (hoy - previa).days == 1:
                b2b = 1
            previa = hoy
        except ValueError:
            previa = None
            continue
        tipo = x.get("tipo")
        if tipo is not None and tipo != "Regular Season":
            continue
        if tipo is None and str(x.get("game_id") or "002")[:3] != "002":
            continue
        if fecha >= inicio:
            temporada = 1
        elif fecha >= inicio_ant:
            temporada = 0
        else:
            continue
        mins = _num(x.get("min"))
        if mins is None or mins <= 0:
            continue
        mc = x.get("marcador")
        margen = None
        if isinstance(mc, (list, tuple)) and len(mc) == 2 and all(_num(v) is not None for v in mc):
            margen = int(mc[0] - mc[1])
        out.append({"fecha": fecha, "rival": x.get("rival"), "min": round(float(mins), 1), "local": 1 if x.get("local") else 0,
                    "margen": margen, "b2b": b2b, "temporada": temporada,
                    "pts": _num(x.get("pts")), "reb": _num(x.get("reb")), "ast": _num(x.get("ast")), "valor": _num(x.get("valor"))})
    return out[-MAX_PARTIDOS:]


def tg_de(log, mercado, prop_ficha=None):
    """Registro de un mercado (pts, reb, ast o combo) desde el log del jugador.
    Fila: [valor, minutos, local (1|0), margen, b2b (1|0), "AAAA-MM-DD", rival, temporada (1 actual | 0 anterior)].
    Los combos suman los campos (PRA = pts + reb + ast). Si falta un campo, ese partido no entra."""
    partes = COMBOS.get(mercado)
    if not partes:
        return None
    tg = []
    for r in log:
        vals = [r.get(c) for c in partes]
        if any(v is None for v in vals):
            if mercado == prop_ficha and r.get("valor") is not None:
                vals = [r["valor"]]
            else:
                continue
        v = sum(vals)
        mins = r["min"]
        tg.append([v, int(mins) if mins == int(mins) else mins, r["local"], r["margen"], r["b2b"], r["fecha"], r["rival"], r["temporada"]])
    return tg


def serie_temporada(grafico, anio, mercado, prop_ficha=None):
    """(temp, tg) de un mercado: temp = valores de esta temporada (compatibilidad), tg = registro de hasta 50 partidos."""
    tg = tg_de(log_jugador(grafico, anio), mercado, prop_ficha) or []
    return [r[0] for r in tg if r[7] == 1], tg


# --------------------------------------------------------------------------- tasas de acierto (tipo props.cash)
def filas_de_tg(tg):
    """[(valor, minutos, temporada)] del más viejo al más nuevo, sin partidos de 0 minutos."""
    return [(r[0], r[1], r[7]) for r in tg or [] if _num(r[0]) is not None and _num(r[1]) is not None and r[1] > 0]


def filas_desde_tablero(f):
    """Plan B sin registro de la ficha: los últimos 20 (o 10) valores del tablero. Los últimos `n_temp` son de esta
    temporada; los minutos se conocen solo para los últimos 10 (min_ult). Devuelve (filas, temporada_completa)."""
    ult20 = f.get("ult20") if isinstance(f.get("ult20"), list) else []
    ult = f.get("ult") if isinstance(f.get("ult"), list) else []
    vals = ult20 if len(ult20) > len(ult) else ult
    mins = f.get("min_ult") if isinstance(f.get("min_ult"), list) else []
    n = len(vals)
    n_t = f.get("n_temp") or 0
    filas = []
    for i, v in enumerate(vals):
        j = i - (n - len(mins))
        m = _num(mins[j]) if 0 <= j < len(mins) else None
        if _num(v) is None or (m is not None and m <= 0):
            continue
        filas.append((v, m, 1 if i >= n - n_t else 0))
    return filas, n_t <= n


def pesos(filas):
    """Peso de cada partido: 0,5^(antigüedad / 15) × (1 esta temporada | 0,6 la anterior); antigüedad 0 = el más reciente."""
    n = len(filas)
    return [0.5 ** ((n - 1 - i) / VIDA_MEDIA) * (1.0 if fila[2] == 1 else PESO_ANTERIOR) for i, fila in enumerate(filas)]


def acierto_ponderado(filas, L):
    """(Σ w·acierto, Σ w) con acierto = valor > L."""
    w = pesos(filas)
    return sum(wi for wi, fila in zip(w, filas) if fila[0] > L), sum(w)


def posterior(sw_hit, sw, pi, k=K_PRIOR):
    """Acierto empírico con la cuota como prior: (Σ w·acierto + k·pi) / (Σ w + k)."""
    return (sw_hit + k * pi) / (sw + k)


def tasas(filas, L, temporada_completa=True):
    """Tasas de acierto (valor > L) por ventana: últimos 5, 10, 15 y 20, esta temporada y todo el registro (hasta 50).
    Devuelve (h, n): h con la tasa (None sin partidos) y n con la cantidad de partidos."""
    def tasa(x):
        return (round(sum(1 for f in x if f[0] > L) / len(x), 3) if x else None), len(x)
    h, n = {}, {}
    for clave, m in VENTANAS:
        h[clave], n[clave] = tasa(filas[-m:])
    if temporada_completa:
        h["t"], n["t"] = tasa([f for f in filas if f[2] == 1])
    else:
        h["t"], n["t"] = None, 0
    h["u50"], n["u50"] = tasa(filas)
    return h, n


# --------------------------------------------------------------------------- escalera de líneas ("más de X")
def color_semaforo(p, rojo, min_proy, estado, tope):
    """Color de una línea a partir de su probabilidad CALIBRADA y de las alertas duras.
    rojo: hay un motivo duro (lesión, «no sugerir», pocos minutos). Verde: p ≥ 60 %, ≥ 24 minutos y sin lesión (amarillo si hay
    un tope: blowout alto, modelo básico o sin cuota). Amarillo: p ≥ 55 %. Rojo: el resto.
    Antes también exigían promedios, tasas de acierto y señales a favor; el backtest (scripts/backtest.py) mostró que, dentro de
    la misma probabilidad calibrada, esas reglas no mejoraban el acierto (el amarillo acertaba 3 puntos MENOS que un rojo de igual p)."""
    if rojo:
        return "rojo"
    if p >= .60 and min_proy >= 24 and estado is None:
        return "amarillo" if tope else "verde"
    return "amarillo" if p >= .55 else "rojo"


def banderas_comunes(k):
    """Banderas que no dependen de la línea: lesión, minutos, muestra. Devuelve (rojo, avisos, graves)."""
    rojo, fl, graves = [], [], 0
    if k["est"] in ESTADOS_ROJO:
        rojo.append(f"lesión: {k['est']}")
    elif k["est"]:
        fl.append(f"lesión: {k['est']}")
    if k["no_sugerir"]:
        rojo.append('el sitio lo marca "no sugerir"')
    if k["rol"] == "poco minuto" or k["min_proy"] < 20:
        rojo.append(f"pocos minutos ({k['min_proy']:.0f})")
    if k["n_t"] < 6:
        graves += 1; fl.append(f"muestra chica ({k['n_t']} partidos)")
    if k["bajos"] >= 2:
        graves += 1; fl.append(f"minutos inestables ({k['bajos']} de {len(k['mins'])} partidos <70% de lo típico)")
    if k["min_proy"] < 26:
        graves += 1; fl.append(f"minutos justos ({k['min_proy']:.0f})")
    if k["cruce"] == "F":
        fl.append("cruce F: el rival defiende bien esta posición (poca evidencia)")
    return rojo, fl, graves


def r3(x):
    return None if x is None else round(x, 3)


def paso(k, L, cu, filas, principal, com, temporada_completa=True, pi_max=None, cal=None):
    """Evalúa 'más de L' para un jugador y mercado. cu = cuota de Betano; filas = [(valor, min, temporada)].
      pp = proyección paramétrica (incluye blowout y compañeros ausentes; el back-to-back no resta minutos), desplazada a la línea L
      pi = probabilidad implícita de Betano sin margen (1/cu / sobreprecio de la línea principal)
      pe = acierto ponderado por recencia y temporada, con la cuota como prior de K_PRIOR partidos
      p  = calibrar(min(P_MAX, 0,30·pe + 0,70·pp), pi)   (cal=None: sin calibrar; ver scripts/calibrador.py)
    cal: parámetros {a, b, c} de la calibración con resultados propios. Tira la probabilidad del modelo hacia la de la casa
    y corrige el margen de las líneas altas; el edge, el valor esperado, la cuota justa y el semáforo usan la p calibrada.
    pi_max: pi de la línea anterior (más baja) de la escalera. Si Betano publica una escalera desordenada (una línea
    más alta que paga menos), pi se recorta a ese valor para que pi, pe y p nunca suban al subir la línea."""
    rojo, fl_com, graves = com
    p0 = p_mas(L, k["mu"], k["sd"])
    pp = min(P_MAX_MODELO, sig(logit(p0) + k["d_modelo"]))
    real = bool(cu)
    if real:
        pi = min(.99, (1 / cu) / (k["overround"] or OVERROUND_DEF))
    elif k["d_mkt"] is not None:
        pi = sig(logit(p0) + k["d_mkt"])
    else:
        pi = None
    if pi is not None and pi_max is not None:
        pi = min(pi, pi_max)
    sw_hit, sw = acierto_ponderado(filas, L)
    pe = posterior(sw_hit, sw, pi if pi is not None else pp)
    # Siempre hay un riesgo que las estadísticas no ven (lesión en el partido, faltas, minutos de basura): ninguna línea es 100 % segura.
    p_crudo = min(P_MAX, MEZCLA_EMP * pe + (1 - MEZCLA_EMP) * pp)
    p = calibrador.calibrar(p_crudo, pi, cal, P_MAX)

    h, n = tasas(filas, L, temporada_completa)
    r10 = h["l10"]
    if n["t"] >= 6:
        rt, n_temp = h["t"], n["t"]
    elif principal and not temporada_completa and k["pct_temp"] is not None:
        rt, n_temp = k["pct_temp"], k["n_t"]          # plan B: la tasa de temporada del tablero (solo línea principal)
        h["t"], n["t"] = r3(rt), k["n_t"]
    else:
        rt, n_temp = None, n["t"]
    rh = k["pct_h2h"] if (principal and k["n_h2h"] >= 4 and k["pct_h2h"] is not None) else None
    senales = [x for x in (r10, rt, rh) if x is not None]
    en_contra = sum(1 for x in senales if x <= .4)

    # las alertas siguen visibles como texto, pero ya no deciden el color (ver color_semaforo)
    fl = []
    if en_contra >= 1:
        fl.append("historial en contra")
    if real and pi is not None and pp - pi > .20:
        fl.append(f"el modelo lo ve mucho más probable que la casa ({pp:.0%} vs {pi:.0%})")
    tope = False
    r = k["blow"]
    if p < .75 and r is not None and k["min_proy"] >= 26:
        if r >= .45:
            tope = True; fl.append(f"riesgo de blowout alto ({k['texto_spread']}): titulares pueden sentarse")
        elif r >= .38:
            fl.append(f"riesgo de blowout medio ({k['texto_spread']})")
    if not k["completo"] or not k["tiene_mercado"]:
        tope = True

    color = color_semaforo(p, rojo, k["min_proy"], k["est"], tope)
    out = {"L": L, "cu": cu, "p": r3(p), "ju": round(1 / max(p, .01), 2), "c": color, "r10": r3(r10), "rt": r3(rt),
           "pi": r3(pi), "pe": r3(pe), "pp": r3(pp),
           "edge": r3(p - pi) if pi is not None else None, "ev": r3(p * cu - 1) if cu else None,
           "h": h, "n": n, "_pi": pi}
    if fl:
        out["fl"] = fl
    return out


def mejores(pasos, rec):
    """Mejores líneas del grupo:
      segura: la de mayor probabilidad entre las que pagan ≥ CUOTA_PREF (o ≥ CUOTA_MIN si ninguna llega; a igual probabilidad, la más alta);
      valor : la de mayor valor esperado (p·cu − 1) entre las de p ≥ 55 % y valor esperado positivo (None si no hay);
      rec   : la recomendada por el semáforo."""
    ok = [s for s in pasos if s.get("cu") and s["cu"] >= CUOTA_MIN]
    pref = [s for s in ok if s["cu"] >= CUOTA_PREF]
    ok = pref or ok                              # se priorizan las cuotas ≥ CUOTA_PREF; sin ninguna, las ≥ CUOTA_MIN
    segura = max(ok, key=lambda s: (s["p"], s["L"]))["L"] if ok else None
    cand = [s for s in ok if s["p"] >= .55 and s.get("ev") is not None and s["ev"] > 0]
    valor = max(cand, key=lambda s: (s["ev"], s["p"]))["L"] if cand else None
    return {"segura": segura, "valor": valor, "rec": rec}


def construir_grupo(f, e, ladder, tg=None, cal=None):
    """Un jugador + mercado con todas sus líneas «más de» que tienen cuota de Betano.
    tg: registro de partidos del mercado (ver tg_de); sin registro se usan los últimos 20/10 del tablero.
    cal: parámetros de la calibración (ver paso). Una línea con NaN/infinito se descarta; un grupo sin líneas, también.
    Devuelve None si Betano no ofrece ese mercado para el jugador."""
    k = e.pop("_k")
    casa = f.get("casa")
    if not casa or not casa.get("mas"):
        return None
    rojo, fl_com, graves = banderas_comunes(k)
    extra = []
    if not k["completo"]:
        extra.append("modelo básico (sin proyección del sitio)")
    betano = dict(ladder["betano"]) if ladder else {}
    betano[f["linea"]] = casa["mas"]
    b365 = cuotas_b365(f, ladder)
    if tg:
        filas, completa = filas_de_tg(tg), True
        temp = [r[0] for r in tg if r[7] == 1]       # valores de esta temporada (la página los lista)
    else:
        filas, completa = filas_desde_tablero(f)
        temp = None
    com = (rojo, fl_com, graves)
    pasos, principal, pi_prev = [], None, None
    for L in sorted(betano):
        if L <= 0:
            continue
        if L != f["linea"] and betano[L] < CUOTA_MIN:
            continue
        s = paso(k, L, betano[L], filas, L == f["linea"], com, completa, pi_prev, cal)
        if not _finito(s):
            DESCARTES["no_finito"] += 1
            continue                          # una línea con NaN/infinito no se publica (ni sirve de «pi» de la siguiente)
        if s["pi"] is not None:
            pi_prev = s["_pi"]
        if L == f["linea"]:
            principal = s
        if L in b365:
            s["b3"] = b365[L]                 # cuota de bet365 para la misma línea (solo para comparar: el modelo no la usa)
        if betano[L] >= CUOTA_MIN:
            pasos.append(s)
    if not pasos or principal is None:
        return None                           # sin líneas válidas, o la principal fue descartada: no hay grupo
    rec = None
    pref = [s for s in pasos if s["cu"] >= CUOTA_PREF]
    for pool in (pref, pasos):               # la recomendada prioriza las cuotas ≥ CUOTA_PREF; sin verde ni amarilla ahí, las ≥ CUOTA_MIN
        for color in ("verde", "amarillo"):
            cand = [s for s in pool if s["c"] == color]
            if cand:
                rec = max(cand, key=lambda s: s["L"])["L"]
                break
        if rec is not None:
            break
    if rec is None:
        rec = max(pasos, key=lambda s: s["p"])["L"]
    g = {k2: e[k2] for k2 in ("id", "j", "eq", "riv", "loc", "gid", "pos", "m", "mn", "per", "mu", "sd", "pt", "p10", "n",
                                "ult", "min", "min_ult", "rol", "est", "est_f", "cruce", "dvp", "aj", "bj", "mod") if k2 in e}
    for x in pasos + [principal]:
        x.pop("_pi", None)
    if not g.get("bj"):
        g.pop("bj", None)            # sin ausentes que expliquen un ajuste: no ocupa lugar en hoy.json
    if not g.get("est_f"):
        g.pop("est_f", None)         # solo se publica cuando ESPN cambió el estado de LudoProps
    g.update({"L": f["linea"], "fl": rojo + fl_com + extra, "rec": rec, "mejor": mejores(pasos, rec),
              "pasos": pasos, "cu_mas": casa["mas"], "cu_menos": casa["menos"]})
    if ladder and _url_b365(ladder.get("b365_url")) and any("b3" in x for x in pasos):
        g["b3u"] = ladder["b365_url"]         # la página de bet365 de este jugador y mercado
    if temp:
        g["temp"] = temp
    if tg:
        g["tg"] = tg
        # las barras y el acierto cuentan los MISMOS partidos: el tablero suma la final de la Copa NBA y puede ir un partido adelante del registro
        g["ult"] = [fila[0] for fila in filas[-10:]] or g.get("ult")
    if not casa.get("menos"):
        return g
    p_menos = min(P_MAX, 1 - principal["p"])
    g["menos"] = {"L": f["linea"], "cu": casa["menos"], "p": r3(p_menos),
                  "c": color_menos(e, p_menos), "ju": round(1 / max(p_menos, .01), 2)}
    return g


def _cuota_ok(x):
    """Cuota decimal válida (número finito mayor que 1) redondeada a 3 decimales, o None."""
    x = _num(x)
    return round(x, 3) if x is not None and math.isfinite(x) and 1 < x < 1000 else None


HOSTS_B365 = {"www.bet365.bet.ar", "www.bet365.com"}


def _url_b365(u):
    """Solo se publica un enlace que de verdad sea de bet365 (viene de un tercero: no se confía en cualquier texto). El dominio
    tiene que ser exactamente uno de HOSTS_B365: «www.bet365.algo.example» o «www.bet365.com@otro.example» no pasan."""
    if not isinstance(u, str) or not 0 < len(u) < 200 or not u.isascii() or not u.isprintable() or any(c in u for c in " \"'<>\\"):
        return False
    try:
        p = urllib.parse.urlsplit(u)
        return p.scheme == "https" and p.hostname in HOSTS_B365 and p.username is None and p.password is None and p.port is None
    except ValueError:
        return False


def cuotas_b365(f, ladder):
    """{línea: cuota de bet365 del «más»} de un jugador y mercado. LudoProps las trae en tres lugares: la escalera de la ficha
    (líneas redondas; `ladder["b365"]`), la línea principal del tablero (`b365`) y la línea alternativa del tablero (`alt.b365`).
    El tablero se baja en todas las corridas y pisa a la escalera, que en una corrida liviana es la de la última completa."""
    out = {}
    for L, cu in ((ladder or {}).get("b365") or {}).items():
        L, cu = _num(L), _cuota_ok(cu)
        if L is not None and cu:
            out[float(L)] = cu
    alt = f.get("alt") if isinstance(f.get("alt"), dict) else {}
    for L, cu in ((alt.get("linea"), alt.get("b365")), (f.get("linea"), f.get("b365"))):
        L, cu = _num(L), _cuota_ok(cu)
        if L is not None and cu:
            out[float(L)] = cu
    return out


def color_menos(e, p_menos):
    """Color del lado «menos» de la línea principal, con la misma regla que el «más» (color_semaforo) sobre la p del «menos»
    (1 − p del «más» ya calibrada): rojo si hay una alerta dura (lesión, «no sugerir», pocos minutos); verde si p ≥ 60 % con ≥ 24
    minutos y sin lesión (amarillo si el modelo es básico: sin proyección del sitio); amarillo si p ≥ 55 %. El riesgo de blowout
    no limita al «menos» (una paliza favorece el «menos»). En el backtest los «menos» con p calibrada ≥ 60 % acertaron 63 % (n = 3.073)."""
    return color_semaforo(p_menos, e.get("rojo_duro", e.get("c") == "rojo"), e.get("min") or 0, e.get("est"), e.get("mod") == "basico")


def objetivo_fichas(filas, mercados):
    """[(id, mercado)] de las fichas que baja una corrida completa (una consulta a LudoProps cada una)."""
    return sorted({(f["id"], f["mercado"]) for f in filas
                   if f["mercado"] in mercados and f.get("casa") and f.get("periodo") is None and f.get("ult")})


def bajar_escaleras(filas, mercados, avisos, hilos=2, pausa=0.2, presupuesto_s=600):
    """Escalera de cuotas de Betano y últimos 50 partidos, por jugador y mercado (1 consulta cada uno, ~1 s).
    Devuelve {(id, mercado): {"betano": {línea: cuota}, "grafico": [...]}}."""
    objetivo = objetivo_fichas(filas, mercados)
    res = {}
    limite = time.monotonic() + presupuesto_s   # si LudoProps está lento, se publica igual con la línea principal

    def uno(par):
        if time.monotonic() > limite:
            raise TimeoutError("sin tiempo: se usa solo la línea principal")
        url = f"{LUDO}ficha?id={par[0]}&prop={par[1]}&rango=50"
        if not en_copia(url):
            time.sleep(pausa)
        d = pedir(url, intentos=2, espera=1.5, timeout=20)
        betano = {float(x["linea"]): float(x["cuota"]) for x in d.get("betano_esc") or []}
        b3 = d.get("b365") if isinstance(d.get("b365"), dict) else {}
        b365 = {}
        for x in b3.get("escalera") if isinstance(b3.get("escalera"), list) else []:        # bet365 es opcional: nada raro descarta la ficha
            if isinstance(x, dict) and _num(x.get("linea")) is not None and _cuota_ok(x.get("cuota")):
                b365[float(x["linea"])] = _cuota_ok(x["cuota"])
        return {"betano": betano, "grafico": d.get("grafico") or [], "b365": b365, "b365_url": b3.get("url")}

    with ThreadPoolExecutor(hilos) as ex:
        futs = {par: ex.submit(uno, par) for par in objetivo}
        for par, fu in futs.items():
            try:
                res[par] = fu.result()
            except Exception as e:  # noqa: BLE001
                avisos.append(f"ficha {par}: {e}")
    return res


def logs_por_jugador(escaleras, anio):
    """Un log por jugador (de la ficha de puntos; si no está, de la de rebotes o asistencias: todas traen
    pts/reb/ast por partido). Devuelve {id: (log, prop_de_la_ficha)}."""
    out = {}
    for prop in ("pts", "reb", "ast"):
        for (jid, m), esc in escaleras.items():
            if m == prop and jid not in out and esc.get("grafico"):
                out[jid] = (log_jugador(esc["grafico"], anio), prop)
    return out


# --------------------------------------------------------------------------- publicación (hoy.json)
# Claves internas que no se publican en hoy.json: ni la página (docs/*.js) ni los scripts las leen de ahí.
# La foto del historial se arma con los grupos completos y sí conserva sd, cu_mas y cu_menos.
#   aj (texto del ajuste por compañeros; lo que sí se publica es «bj», la versión estructurada), min_ult (minutos de los últimos 10),
#   sd (desvío del modelo), cu_mas / cu_menos (las cuotas ya están en pasos[].cu y en menos.cu).
SIN_PUBLICAR = ("aj", "min_ult", "sd", "cu_mas", "cu_menos")
# Claves que la página lee de cada grupo y de cada paso: si falta alguna, la página pierde una parte
# (prueba de regresión en tests/test_datos.py: la corrida del 2/12 dejó a los grupos sin «tg» ni «temp»; desde que el registro va aparte,
# en tg.json, la prueba exige «htg» en cada grupo de puntos, rebotes, asistencias y combos, y el registro en tg.json).
CLAVES_UI_GRUPO = ("id", "j", "eq", "riv", "loc", "gid", "pos", "m", "mn", "per", "L", "mu", "pt", "p10", "n", "ult",
                   "min", "rol", "est", "mod", "fl", "rec", "pasos")
CLAVES_UI_PASO = ("L", "cu", "p", "c", "ju", "r10", "rt")


MERCADOS_CON_FECHAS = ("fg3m",)     # sin registro propio, pero con pestaña en el inicio: la tarjeta del jugador muestra fecha y rival


def puesto_defensa(f):
    """Puesto del rival defendiendo ese mercado ante la posición del jugador, de 1 (el que más permite) a 30 (el que menos), o None."""
    x = _num(f.get("dvp"))
    return int(x) if x is not None and math.isfinite(x) and x == int(x) and 1 <= x <= 30 else None


def poner_fechas(grupos, ult_pts):
    """Suma «fch» ([fecha, rival, local (1|0)] de cada valor de «ult») a los mercados de MERCADOS_CON_FECHAS. Los partidos son los del jugador:
    salen de su registro de puntos, y solo si los últimos puntos del tablero (ult_pts = {id: [valores]}) son los del registro, uno por uno.
    Si no coinciden (la final de la Copa, un partido que el registro todavía no tiene) no se adivina: queda sin fechas."""
    regs = {g["id"]: g["tg"] for g in grupos if g["m"] == "pts" and g.get("per") is None and g.get("tg")}
    for g in grupos:
        if g["m"] not in MERCADOS_CON_FECHAS or g.get("per") is not None:
            continue
        ult, pts, tg = g.get("ult") or [], ult_pts.get(g["id"]) or [], regs.get(g["id"]) or []
        if ult and len(ult) == len(pts) <= len(tg) and [r[0] for r in tg[-len(pts):]] == list(pts):
            g["fch"] = [[r[5], r[6], r[2]] for r in tg[-len(pts):]]


def para_publicar(grupos):
    """Grupos tal como van en hoy.json: sin las claves de SIN_PUBLICAR. Los grupos originales no se tocan
    (la foto del historial los usa). «tg» y «temp» todavía vienen adentro: separar_tg los saca de cada grupo
    para ponerlos en tg.json (así hoy.json, que baja la página al abrir, pesa menos)."""
    return [{k: v for k, v in g.items() if k not in SIN_PUBLICAR} for g in grupos]


# --------------------------------------------------------------------------- tg.json (registro de partidos, archivo lateral)
TG_ARCHIVO = "tg.json"


def clave_tg(g):
    """Clave de un grupo en tg.json: la misma que NbaUtil.gkey de la página («id|mercado|período»)."""
    return f"{g.get('id')}|{g.get('m')}|{g.get('per') or ''}"


def separar_tg(publicados):
    """(grupos para hoy.json, registros para tg.json). Saca «tg» y «temp» de cada grupo publicado (no toca los originales:
    devuelve copias) y marca con htg=True los que tienen registro. «temp» no se guarda en ningún lado: son las filas de
    «tg» con temporada = 1 y la página las deriva de ahí (nunca leyó g.temp). Un «tg» sin ninguna fila con valor numérico
    no cuenta como registro (la página lo trata como «historial corto»)."""
    grupos, registros = [], {}
    for g in publicados:
        g = dict(g)
        tg = g.pop("tg", None)
        g.pop("temp", None)
        if any(isinstance(r, (list, tuple)) and r and _num(r[0]) is not None for r in tg or []):
            registros[clave_tg(g)] = tg
            g["htg"] = True
        grupos.append(g)
    return grupos, registros


def tg_a_documento(registros, fecha, completo_en):
    """Contenido de tg.json. Sin «generado_en» a propósito: las corridas livianas lo reescriben igual que la completa de la
    que salió y, con los mismos bytes, el navegador sigue usando su copia (la página lo pide con ?h=<hash>)."""
    return {"fecha": fecha, "completo_en": completo_en, "n": len(registros), "tg": registros}


def hash_de(txt):
    return hashlib.sha256(txt.encode("utf-8")).hexdigest()[:16]


# --------------------------------------------------------------------------- bajas recientes de titulares
def _leer_json(ruta):
    try:
        with open(ruta, encoding="utf-8") as fh:
            d = json.load(fh)
        return d if isinstance(d, dict) else None
    except (OSError, ValueError):
        return None


def nombres_de_baja(filas, esp, nba=None):
    """{equipo: {clave_nombre}} de quienes hoy son baja, por NOMBRE. El tablero de LudoProps solo trae filas de quienes tienen línea, así
    que un titular que es baja casi nunca figura en él con su id (hasta la 0.15 se buscaba ahí y el aviso de «baja reciente» no se marcó
    nunca). Tres fuentes: ESPN /injuries (estado «Out»), el reporte oficial de la NBA (`nba`, ver lesiones_nba) y el texto del ajuste
    de LudoProps («Sin X, Y se proyecta…»)."""
    out = {}
    for fuente in (esp, nba):                 # ESPN /injuries y el reporte oficial de la NBA
        for (eq, nom), reg in (fuente or {}).items():
            if eq and nom and isinstance(reg, dict) and reg.get("estado") == "Out":
                out.setdefault(eq, set()).add(nom)
    for f in filas or []:
        t = f.get("ajuste_texto") if isinstance(f, dict) else None
        m = _RE_SIN.match(t) if isinstance(t, str) else None       # una fila rara no debe tirar la corrida entera
        if not m or not f.get("equipo"):
            continue
        for x in m.group(1).split(","):
            if clave_nombre(x):
                out.setdefault(f["equipo"], set()).add(clave_nombre(x))
    return out


def marcar_bajas_recientes(grupos, tab, ausentes, dir_datos, fecha, plantel=None, nombres=None):
    """Marca con «br» a los compañeros de un titular que hoy es baja y hasta ahora se perdió como mucho 1 partido (definiciones en
    scripts/cumple.py; los promedios salen de los resultados guardados en dir_datos/resultados). En los resultados reales, el «más de» de
    esos compañeros se cumplió más seguido que el del resto. g["br"] = {"q": [{id, j, min, pts, perdidos, fig}]} (sin la clave si no hay).
    `ausentes` = {equipo: ids} (filas del tablero con estado de baja); `nombres` = {equipo: claves de nombre} (ver nombres_de_baja), que
    se resuelven a ids con el plantel: es lo que encuentra a los titulares que no tienen línea hoy. Quien figura en el tablero con línea y
    sin estado de baja no se cuenta como ausente aunque su nombre esté en `nombres` (LudoProps lo da por disponible).
    Devuelve {equipo: [bajas recientes]} para publicar en cada partido. Sin resultados guardados no marca nada."""
    pl = plantel or cumple.cargar_plantel(dir_datos, fecha, _leer_json)
    if not pl.hist:
        return {}
    filas = tab.get("filas", [])
    pl.ubicar([{"id": f.get("id"), "eq": f.get("equipo"), "j": f.get("nombre")} for f in filas])
    ausentes = {eq: set(ids) for eq, ids in (ausentes or {}).items()}
    if nombres:
        disponibles = {f.get("id") for f in filas if f.get("estado") not in ESTADOS_BAJA}
        for pid, eq in pl.eq.items():
            if pid not in disponibles and clave_nombre(pl.nombre.get(pid)) in nombres.get(eq, ()):
                ausentes.setdefault(eq, set()).add(pid)
    bajas_eq = {eq: pl.bajas_recientes(eq, ids) for eq, ids in ausentes.items()}
    bajas_eq = {eq: bs for eq, bs in bajas_eq.items() if bs}
    for g in grupos:
        bs = [b for b in bajas_eq.get(g.get("eq"), ()) if b["id"] != g["id"]]
        if bs:
            g["br"] = {"q": bs}
        else:
            g.pop("br", None)
    return bajas_eq


# --------------------------------------------------------------------------- foto del día (historial)
FOTO_CONSERVA = ("sugeridas", "top", "seg")   # bloques de la foto que no arma este script y que cada corrida deja como estaban


def foto_del_dia(fecha, generado_en, partidos, grupos, previa=None):
    """Foto liviana del día para medir la calibración contra los resultados (scripts/resultados.py).
      lineas   : línea principal de cada jugador (con nombre «j» y equipo «eq» para mostrar días pasados)-mercado (con «pk», la probabilidad de la casa sin margen, lado «más»)
      escalera : todas las líneas de la escalera {id, gid, m, per, L, cu, p, pi, pe, pp, c} (pi = probabilidad de Betano
                 sin margen; pe y pp = las dos partes de p, para poder calibrar la mezcla con los resultados)
      sugeridas: la escribe scripts/foto_sugeridas.js; acá solo se conserva.
      top      : «las 10 que más vienen saliendo» por ventana ({l10, l15, l20}); también la escribe foto_sugeridas.js y acá se conserva.
      partidos : {gid: {sp, fav, tot}} spread, favorito y total pre-partido. Cada línea principal lleva además «ap» (apertura).
    Solo partidos que no empezaron (estado 1): después del inicio las líneas ya no son pre-partido.
    Se combina con la foto anterior del mismo día (por jugador + mercado + período) para no perder
    la de los partidos que ya arrancaron."""
    previa = previa or {}
    no_empezados = {p["gid"] for p in partidos if p.get("estado") == 1}
    nuevas, escalera = [], []
    for g in grupos:
        if g["gid"] not in no_empezados:
            continue
        principal = next((x for x in g["pasos"] if x["L"] == g["L"]), None)
        if principal:
            nuevas.append({"id": g["id"], "j": g.get("j"), "eq": g.get("eq"), "gid": g["gid"], "m": g["m"], "per": g["per"],
                           "L": g["L"], "mu": g["mu"],
                           "sd": g["sd"], "cu_mas": g["cu_mas"], "cu_menos": g["cu_menos"],
                           "p": principal["p"], "pk": principal.get("pi", principal.get("pk")), "c": principal["c"],
                           # aviso de baja reciente que la app mostraba antes del partido: 0 no, 1 titular, 2 figura
                           "br": cumple.marca_br((g.get("br") or {}).get("q")) or 0})
        for s in g["pasos"]:
            fila = {"id": g["id"], "gid": g["gid"], "m": g["m"], "per": g["per"],
                    "L": s["L"], "cu": s["cu"], "p": s["p"], "pi": s.get("pi"), "pe": s.get("pe"),
                    "pp": s.get("pp"), "c": s["c"]}
            if s.get("b3"):
                fila["b3"] = s["b3"]          # cuota de bet365 pre-partido: para medir después si la diferencia con Betano dice algo
            escalera.append(fila)

    def combinar(nuevos, viejos):
        claves = {(x["id"], x["m"], x.get("per")) for x in nuevos}
        return nuevos + [x for x in (viejos or []) if (x["id"], x["m"], x.get("per")) not in claves]

    # «ap» = apertura: [línea, cuota más, cuota menos, p] de la PRIMERA foto del día en que se vio esa línea principal. El resto de la
    # fila es la última foto pre-partido, así que con las dos se mide cuánto y hacia dónde se movió Betano (CLV propio).
    ap_previa = {(x["id"], x["m"], x.get("per")): (x.get("ap") or [x.get("L"), x.get("cu_mas"), x.get("cu_menos"), x.get("p")])
                 for x in previa.get("lineas") or []}
    for x in nuevas:
        x["ap"] = ap_previa.get((x["id"], x["m"], x.get("per"))) or [x["L"], x["cu_mas"], x["cu_menos"], x["p"]]
    # spread, favorito y total de cada partido (última foto pre-partido): para medir después por tramo de spread
    juegos = dict(previa.get("partidos") or {})
    for p in partidos:
        if p.get("gid") in no_empezados and p.get("spread") is not None:
            juegos[p["gid"]] = {"sp": p.get("spread"), "fav": p.get("fav"), "tot": p.get("total")}

    foto = {"fecha": fecha, "generado_en": generado_en,
            "lineas": combinar(nuevas, previa.get("lineas")),
            "escalera": combinar(escalera, previa.get("escalera"))}
    if juegos:
        foto["partidos"] = juegos
    # las sugeridas, el top 10 y las apuestas del seguimiento los escribe scripts/foto_sugeridas.js: acá solo se conservan
    # (si «seg» no pasara de una foto a la siguiente, cada corrida completa volvería a elegir las apuestas con los partidos ya empezados)
    for k in FOTO_CONSERVA:
        if k in previa:
            foto[k] = previa[k]
    return foto


# --------------------------------------------------------------------------- corrida liviana: base
def _a_utc(texto):
    """'AAAA-MM-DDTHH:MM:SSZ' -> datetime con zona UTC; None si no se puede leer."""
    try:
        return dt.datetime.strptime(texto, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except (TypeError, ValueError):
        return None


def leer_base(origen, timeout=60, intentos=2):
    """hoy.json de la corrida anterior: una ruta local (o una carpeta con hoy.json) o una URL http(s).
    No pasa por `pedir` (no es LudoProps ni ESPN): no se cuenta como consulta ni se guarda en la copia local.
    Lanza una excepción si no se puede leer o no es un JSON."""
    if origen.startswith(("http://", "https://")):
        # la marca de tiempo evita que el CDN de GitHub Pages (caché de ~10 min) devuelva una versión anterior
        url = origen + ("&" if "?" in origen else "?") + "_=" + str(int(time.time()))
        ultimo = None
        for i in range(intentos):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json",
                                                           "Accept-Encoding": "gzip"})
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    crudo = r.read()
                    if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
                        crudo = gzip.decompress(crudo)
                return json.loads(crudo.decode("utf-8"))
            except Exception as e:  # noqa: BLE001
                ultimo = e
                time.sleep(2.0 * (i + 1))
        raise RuntimeError(f"no pude leer {origen}: {ultimo}")
    ruta = os.path.join(origen, "hoy.json") if os.path.isdir(origen) else origen
    with open(ruta, encoding="utf-8") as fh:
        return json.load(fh)


def origen_hermano(origen, nombre):
    """Ruta o URL de `nombre` (p. ej. tg.json) en la misma carpeta que la base (`origen`: hoy.json, una carpeta o una URL)."""
    if origen.startswith(("http://", "https://")):
        return origen.split("?")[0].rsplit("/", 1)[0] + "/" + nombre
    if os.path.isdir(origen):
        return os.path.join(origen, nombre)
    return os.path.join(os.path.dirname(origen), nombre)


def registros_de_base(base, origen):
    """({clave de grupo: tg}, motivo) de la base de una corrida liviana. motivo = None si se pudo; si no, texto corto (la base no sirve:
    sus registros de partidos no se pueden recuperar y una liviana quedaría con «historial corto» hasta la próxima completa, así que
    se hace una completa, igual que con una base inservible).
      * base con grupos «htg»: los registros salen de tg.json, que está al lado de hoy.json; tiene que ser de la MISMA corrida completa;
      * base anterior a tg.json (el registro viene adentro de cada grupo): se usan esos «tg»;
      * base sin registros (un día sin jugadores de puntos, rebotes o asistencias): nada que leer."""
    grupos = [g for g in base.get("grupos", []) if isinstance(g, dict)]
    if not any(g.get("htg") for g in grupos):
        return {clave_tg(g): g["tg"] for g in grupos if g.get("tg")}, None
    try:
        doc = leer_base(origen_hermano(origen, TG_ARCHIVO))
    except Exception as e:  # noqa: BLE001
        return {}, f"no se pudo leer {TG_ARCHIVO} ({e})"
    if not isinstance(doc, dict) or not isinstance(doc.get("tg"), dict):
        return {}, f"{TG_ARCHIVO} no tiene el formato esperado"
    if doc.get("fecha") != base.get("fecha") or doc.get("completo_en") != completo_en_de(base):
        return {}, f"{TG_ARCHIVO} es de otra corrida completa ({doc.get('completo_en')}; la base es de {completo_en_de(base)})"
    return doc["tg"], None


def motivo_base_inservible(base, fecha, ahora):
    """None si la base sirve para una corrida liviana; si no, el motivo (texto corto para `avisos`).
    La edad que cuenta es la de la última corrida COMPLETA («completo_en»), no la de la última publicada («generado_en»):
    las livianas renuevan generado_en cada 30 min pero arrastran las escaleras y los registros de partidos de la completa,
    así que sin este límite esos datos podrían envejecer sin que nada fuerce una completa. Un hoy.json anterior a las dos
    velocidades no trae completo_en: se toma su generado_en (siempre era completo)."""
    if not isinstance(base, dict) or not isinstance(base.get("grupos"), list) or not isinstance(base.get("partidos"), list):
        return "formato inválido (no es un hoy.json)"
    if base.get("fecha") != fecha:
        return f"es del {base.get('fecha')}, no del {fecha}"
    if _a_utc(base.get("generado_en")) is None:
        return "sin «generado_en» válido"
    completo = _a_utc(completo_en_de(base))
    horas = (ahora - completo).total_seconds() / 3600
    if horas > BASE_MAX_HORAS:
        return f"sus escaleras tienen {horas:.1f} h (la última corrida completa fue a las {completo_en_de(base)}; más de {BASE_MAX_HORAS} h)"
    return None


def completo_en_de(base):
    """Hora (UTC, texto) de la última corrida COMPLETA según la base: su «completo_en»; si no lo trae
    (hoy.json anterior a las dos velocidades, que siempre era completo), su «generado_en»."""
    ce = base.get("completo_en")
    return ce if _a_utc(ce) is not None else base["generado_en"]


def indice_base(base):
    """{(id, mercado, período): grupo} de los grupos de la base."""
    return {(g.get("id"), g.get("m"), g.get("per")): g for g in base.get("grupos", [])
            if isinstance(g, dict) and isinstance(g.get("pasos"), list)}


def escalera_de_base(grupo):
    """Entrada `ladder` de construir_grupo ({"betano": {línea: cuota}}) a partir de los pasos de un grupo publicado.
    Los pasos publicados son justo las líneas con cuota >= CUOTA_MIN, las únicas que una corrida completa conserva."""
    ok = [s for s in grupo["pasos"] if _num(s.get("L")) is not None and _num(s.get("cu")) and s["cu"] > 0]
    return {"betano": {float(s["L"]): float(s["cu"]) for s in ok},
            "b365": {float(s["L"]): s["b3"] for s in ok if _cuota_ok(s.get("b3"))}, "b365_url": grupo.get("b3u")}


# --------------------------------------------------------------------------- sanidad y versión
def verificar_sanidad(fecha, grupos, partidos, base, n_fichas, n_fichas_ok, hay_cuotas, n_tg=None):
    """Motivos (lista de textos; vacía si todo está bien) por los que NO se debe publicar esta corrida.
      * hay líneas con cuota de Betano en el tablero y no quedó ningún grupo publicable;
      * se bajaron bien menos del 70 % de las fichas de una corrida completa (LudoProps caído o limitando);
      * respecto de la base previa del mismo día, quedaron menos del 50 % de los grupos de los partidos que en las dos
        corridas siguen sin empezar (los de partidos ya empezados pueden desaparecer con razón);
      * n_tg (grupos con registro de partidos, los que van a tg.json): de los grupos de puntos, rebotes, asistencias y combos
        sin período, menos del 50 % con registro (la corrida del 2/12 publicó todo sin «tg» y la página perdió el panel «Contexto»)."""
    problemas = []
    if n_tg is not None:
        principales = sum(1 for g in grupos if g.get("m") in COMBOS and not g.get("per"))
        if principales >= SANIDAD_MIN_BASE and n_tg < SANIDAD_MIN_GRUPOS * principales:
            problemas.append(f"solo {n_tg} de {principales} jugador-mercado de puntos, rebotes, asistencias y combos traen registro de partidos "
                             f"(menos del {SANIDAD_MIN_GRUPOS:.0%})")
    if hay_cuotas and not grupos:
        problemas.append("el tablero trae líneas con cuota pero ningún jugador-mercado quedó publicable")
    if n_fichas >= SANIDAD_MIN_FICHAS and (n_fichas - n_fichas_ok) / n_fichas > SANIDAD_MAX_FICHAS_FALLIDAS:
        problemas.append(f"fallaron {n_fichas - n_fichas_ok} de {n_fichas} fichas ({(n_fichas - n_fichas_ok) / n_fichas:.0%}; "
                         f"el máximo tolerado es {SANIDAD_MAX_FICHAS_FALLIDAS:.0%})")
    if isinstance(base, dict) and base.get("fecha") == fecha and isinstance(base.get("grupos"), list) \
            and isinstance(base.get("partidos"), list):
        sin_empezar = lambda ps: {p.get("gid") for p in ps if isinstance(p, dict) and p.get("estado") == 1}
        comunes = sin_empezar(base["partidos"]) & sin_empezar(partidos)
        n_base = sum(1 for g in base["grupos"] if isinstance(g, dict) and g.get("gid") in comunes)
        n_hoy = sum(1 for g in grupos if g["gid"] in comunes)
        if n_base >= SANIDAD_MIN_BASE and n_hoy < SANIDAD_MIN_GRUPOS * n_base:
            problemas.append(f"quedaron {n_hoy} jugador-mercado de los partidos sin empezar contra {n_base} de la base previa "
                             f"(menos del {SANIDAD_MIN_GRUPOS:.0%})")
    return problemas


def a_texto_json(datos):
    """JSON compacto y VÁLIDO: sin NaN ni infinitos (ValueError si los hay, en vez de escribir un archivo que el navegador no lee)."""
    return json.dumps(datos, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def version_de(salida, txt, tg_txt=None):
    """Contenido de version.json (≈ 200 B): lo que la página mira cada 10 min para saber si hay una corrida nueva sin bajar hoy.json.
    Con tg_txt (el texto de tg.json) también describe a ese archivo: tg_bytes y tg_hash."""
    v = {"fecha": salida["fecha"], "generado_en": salida["generado_en"], "completo_en": salida["completo_en"],
         "modo": salida["modo"], "bytes": len(txt.encode("utf-8")), "hash": hash_de(txt)}
    if tg_txt is not None:
        v.update(tg_bytes=len(tg_txt.encode("utf-8")), tg_hash=hash_de(tg_txt))
    return v


def escribir_atomico(ruta, txt):
    """Escribe `txt` en `ruta` sin dejar nunca un archivo a medias (archivo temporal + os.replace)."""
    tmp = ruta + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(txt)
    os.replace(tmp, ruta)


# --------------------------------------------------------------------------- principal
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fecha", help="AAAA-MM-DD (hora ET). Por defecto, hoy en Nueva York.")
    ap.add_argument("--salida", default=os.path.join(os.path.dirname(__file__), "..", "docs", "data"))
    ap.add_argument("--mercados", default="pts,reb,ast",
                    help="Mercados para los que se baja la escalera real de cuotas (≈1 consulta por jugador y mercado). "
                         "'todos' baja todos los mercados que Betano ofrece. Los demás muestran solo su línea principal.")
    ap.add_argument("--liviano", action="store_true",
                    help="Corrida liviana (≈ 18 consultas): baja solo tablero y ESPN y reutiliza las escaleras y los registros "
                         "de partidos de la base (--base). Si la base no sirve, hace una corrida completa.")
    ap.add_argument("--base", metavar="RUTA_O_URL", default=None,
                    help="hoy.json anterior (ruta local o URL). Con --liviano es de donde se toman las escaleras (por defecto, "
                         f"el publicado: {URL_BASE}); en una corrida completa solo sirve de referencia para los chequeos de "
                         "sanidad (si no se puede leer, esos chequeos se omiten).")
    ap.add_argument("--hilos", type=int, default=2, help="Consultas simultáneas a LudoProps (se recomienda 1-2).")
    ap.add_argument("--guardar-crudo", metavar="DIR", help="Guarda cada respuesta cruda en DIR (para repetir la corrida sin red).")
    ap.add_argument("--repetir", metavar="DIR", help="Recalcula desde una copia hecha con --guardar-crudo, sin consultar a nadie.")
    ap.add_argument("--cache", metavar="DIR", default=os.environ.get("NBA_CACHE") or None,
                    help="Copia local para depurar (también NBA_CACHE=DIR): lee de DIR lo que ya está y guarda lo nuevo. "
                         "Apagada por defecto; no usar en el workflow.")
    a = ap.parse_args()
    meta = {}
    if a.repetir:
        CRUDO.update(modo="repetir", dir=a.repetir)
        with open(os.path.join(a.repetir, "_meta.json"), encoding="utf-8") as fh:
            meta = json.load(fh)
    elif a.guardar_crudo:
        os.makedirs(a.guardar_crudo, exist_ok=True)
        CRUDO.update(modo="guardar", dir=a.guardar_crudo)
    elif a.cache:
        os.makedirs(a.cache, exist_ok=True)
        CRUDO.update(modo="cache", dir=a.cache)
    fecha = a.fecha or meta.get("fecha") or dt.datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    inicio = meta.get("generado_en") or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if CRUDO["modo"] == "guardar":
        with open(os.path.join(a.guardar_crudo, "_meta.json"), "w", encoding="utf-8") as fh:
            json.dump({"fecha": fecha, "generado_en": inicio}, fh)
    avisos = []
    ahora = _a_utc(inicio) if CRUDO["modo"] == "repetir" else dt.datetime.now(dt.timezone.utc)
    ahora = ahora or dt.datetime.now(dt.timezone.utc)

    base, base_idx, modo = None, {}, "completo"
    tg_base = {}             # registros de partidos de la base (tg.json de la corrida completa); solo en una liviana
    base_ref = None          # hoy.json previo contra el que se comparan los chequeos de sanidad (aunque no sirva de base)
    cal, cal_origen = calibrador.vigente(a.salida)
    if a.liviano:
        motivo, origen = None, a.base or URL_BASE
        try:
            base = leer_base(origen)
            motivo = motivo_base_inservible(base, fecha, ahora)
            if not motivo:
                tg_base, motivo = registros_de_base(base, origen)      # sin sus registros de partidos la base tampoco sirve
        except Exception as e:  # noqa: BLE001
            motivo = f"no se pudo leer ({e})"
        if motivo:
            base_ref = base if isinstance(base, dict) else None
            base, tg_base = None, {}
            msg = f"Corrida liviana no disponible: la base {origen} {motivo}. Se hace una corrida completa."
            avisos.append(msg)
            print(msg)
        else:
            modo, base_ref = "liviano", base
    elif a.base:
        try:
            base_ref = leer_base(a.base)
        except Exception as e:  # noqa: BLE001
            avisos.append(f"Sin base de referencia para los chequeos de sanidad: {e}")

    ver = pedir(LUDO + "version")
    tab = pedir(LUDO + "tablero?fecha=" + urllib.parse.quote(fecha))
    if not isinstance(tab, dict) or "partidos" not in tab:
        sys.exit(f"Tablero inválido de LudoProps para {fecha}: no se sobrescriben los datos.")
    if modo == "liviano":
        base_idx = indice_base(base)
        if tab.get("filas") and not base_idx:
            msg = "Corrida liviana no disponible: la base no tiene jugadores y hoy hay líneas. Se hace una corrida completa."
            avisos.append(msg)
            print(msg)
            base, modo = None, "completo"
    if not tab.get("partidos"):
        ev = pedir(ESPN + "scoreboard?dates=" + fecha.replace("-", "")).get("events", [])
        if ev:
            sys.exit(f"LudoProps no tiene partidos el {fecha} pero ESPN tiene {len(ev)}: no se sobrescriben los datos.")
        print(f"No hay partidos NBA el {fecha}.")
    ctx = _sin_no_finitos(contexto_partidos(fecha, tab.get("partidos", []), avisos))   # un spread NaN de ESPN no debe tirar a todos los grupos
    # lesiones de ESPN (una consulta): se cruzan con el estado de LudoProps. Si falla, se sigue solo con LudoProps.
    esp, esp_hora, esp_aplicadas = {}, None, 0
    try:
        crudo_esp = pedir(ESPN + "injuries")
        esp, esp_hora = lesiones_espn(crudo_esp, ahora), crudo_esp.get("timestamp")
    except Exception as e:  # noqa: BLE001
        avisos.append(f"ESPN lesiones: {e}. Se usa solo el estado de LudoProps.")

    # reporte oficial de la NBA (sin consultas: lo deja scripts/lesiones.py en la carpeta de salida). Si no está o es viejo, no se usa.
    # Pase lo que pase con ese archivo, la corrida sigue: es un dato extra.
    nba, nba_aplicadas = {}, 0
    try:
        nba = lesiones_nba(_leer_json(os.path.join(a.salida, "lesiones.json")), fecha, ahora)
    except Exception as e:  # noqa: BLE001
        avisos.append(f"Reporte oficial de la NBA: {e}. Se usa solo el estado de LudoProps y de ESPN."[:200])

    mercados = set(CV) if a.mercados == "todos" else {m.strip() for m in a.mercados.split(",") if m.strip()}
    anio = anio_temporada(tab, fecha)
    n_fichas = n_fichas_ok = 0
    if modo == "liviano":
        escaleras, logs = {}, {}                  # liviana: ninguna consulta a «ficha»; todo sale de la base
    else:
        n_fichas = len(objetivo_fichas(tab.get("filas", []), mercados))
        escaleras = bajar_escaleras(tab.get("filas", []), mercados, avisos, hilos=a.hilos)
        n_fichas_ok = len(escaleras)
        logs = logs_por_jugador(escaleras, anio)  # sin consultas extra: los combos salen de la ficha de puntos

    grupos, sin_escalera, sin_registro = [], 0, 0
    ult_pts = {f.get("id"): f.get("ult") for f in tab.get("filas", []) if f.get("mercado") == "pts" and f.get("periodo") is None}
    ausentes = {}            # equipo -> ids de los jugadores que hoy son baja (LudoProps o ESPN)
    for f in tab.get("filas", []):
        try:
            est2, fuente = estado_con_espn(f.get("estado"), buscar_lesion(esp, f))
            if fuente:
                f = dict(f, estado=est2, estado_fuente=fuente)
                esp_aplicadas += 1
            est3, fuente = estado_con_nba(f.get("estado"), nba.get((f.get("equipo"), clave_nombre(f.get("nombre")))))
            if fuente:
                f = dict(f, estado=est3, estado_fuente=fuente)
                nba_aplicadas += 1
            if f.get("estado") in ESTADOS_BAJA and f.get("equipo") and f.get("id") is not None:
                ausentes.setdefault(f["equipo"], set()).add(f["id"])
            e = evaluar(f, ctx)
            if e:
                if modo == "liviano":
                    # misma regla que una corrida completa: la escalera solo para las filas de bajar_escaleras (mercados pedidos,
                    # sin período, con cuota) y el registro «tg» solo para puntos, rebotes, asistencias y combos sin período
                    sin_per = f.get("periodo") is None
                    con_ficha = sin_per and f["mercado"] in mercados and f.get("casa") and f.get("ult")
                    gb = base_idx.get((f["id"], f["mercado"], None)) if sin_per else None
                    esc = escalera_de_base(gb) if (gb and con_ficha) else None
                    tg = (tg_base.get(clave_tg(gb)) or gb.get("tg") or None) if (gb and f["mercado"] in COMBOS) else None
                    if gb and gb.get("htg") and not tg:
                        sin_registro += 1         # la base decía que tenía registro y tg.json no lo trae
                    nuevo = not gb and (con_ficha or (sin_per and f["mercado"] in COMBOS))
                else:
                    esc = escaleras.get((f["id"], f["mercado"])) if f.get("periodo") is None else None
                    tg = None
                    if f.get("periodo") is None and f["mercado"] in COMBOS and f["id"] in logs:
                        log, prop = logs[f["id"]]
                        tg = tg_de(log, f["mercado"], prop) or None
                g = construir_grupo(f, e, esc, tg, cal)
                if g and not _finito(g):
                    DESCARTES["no_finito"] += 1       # p. ej. un NaN en el registro «tg» que vino de LudoProps
                    g = None
                if g:
                    grupos.append(g)
                    if modo == "liviano" and nuevo:
                        sin_escalera += 1         # jugador-mercado nuevo: solo su línea principal hasta la próxima completa
        except Exception as ex:  # noqa: BLE001  una fila rara no debe tirar la corrida entera
            avisos.append(f"fila {f.get('nombre')} {f.get('mercado')}: {ex}")
    if sin_registro:
        avisos.append(f"{sin_registro} jugador-mercado de la base figuraban con registro de partidos y {TG_ARCHIVO} no lo trae: salen con historial corto hasta la próxima corrida completa.")
    poner_fechas(grupos, ult_pts)
    orden = {'verde': 0, 'amarillo': 1, 'rojo': 2}
    def color_rec(g):
        return next((x["c"] for x in g["pasos"] if x["L"] == g["rec"]), "rojo")
    # por color; dentro de cada color, por partido y jugador (los mercados de un jugador quedan juntos y su «tg»,
    # casi igual entre mercados, se comprime mucho mejor con gzip)
    grupos.sort(key=lambda g: (orden[color_rec(g)], g["gid"], g["id"]))

    bajas_eq = marcar_bajas_recientes(grupos, tab, ausentes, a.salida, fecha, nombres=nombres_de_baja(tab.get("filas", []), esp, nba))

    partidos = []
    for p in tab["partidos"]:
        c = ctx[p["game_id"]]
        partidos.append({
            "gid": p["game_id"], "espn": c.get("espn_id"), "local": p["local"], "visita": p["visita"],
            "local_nombre": p["local_eq"]["nombre"], "visita_nombre": p["visita_eq"]["nombre"],
            "local_id": p["local_eq"]["id"], "visita_id": p["visita_eq"]["id"],
            "utc": p["fecha_utc"], "estado": p["estado"], "estado_texto": p["estado_texto"],
            "spread": c["spread"], "fav": c["fav"], "total": c["total"], "ml": c["ml"], "proveedor": c["proveedor"],
            "p_blowout": None if c["p_blowout"] is None else round(c["p_blowout"], 3),
            "descanso": c["descanso"], "records": c["records"], "lesiones": c["lesiones"], "ultimos5": c["ultimos5"],
        })
        br = {eq: bajas_eq[eq] for eq in (p["local"], p["visita"]) if bajas_eq.get(eq)}
        if br:
            partidos[-1]["bajas_rec"] = br       # titulares que son baja reciente, por equipo (ver scripts/cumple.py)
    generado_en = inicio if CRUDO["modo"] == "repetir" else dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if DESCARTES["no_finito"]:
        avisos.append(f"{DESCARTES['no_finito']} fila(s), línea(s) o grupo(s) descartados por traer NaN o infinitos.")
    salida = {
        "fecha": fecha,
        "generado_en": generado_en,
        # modo: "completo" (todo) o "liviano" (escaleras y registros de la última completa); completo_en: cuándo fue esa
        "modo": modo,
        "completo_en": completo_en_de(base) if modo == "liviano" else generado_en,
        "ludo_version": ver.get("v"), "reporte_lesiones": ver.get("reporte"),
        "lesiones_espn": {"hora": esp_hora, "filas_cambiadas": esp_aplicadas},
        "lesiones_nba": {"jugadores": len(nba), "filas_cambiadas": nba_aplicadas},     # reporte oficial (scripts/lesiones.py)     # filas (jugador-mercado) cuyo estado cambió ESPN
        "avisos": avisos,
        "modelo": {"sd_partido": SD_PARTIDO, "umbral_blowout": UMBRAL_BLOWOUT, "r0": R0,
                   "acierto": {"vida_media": VIDA_MEDIA, "peso_anterior": PESO_ANTERIOR, "k_prior": K_PRIOR,
                               "mezcla_empirico": MEZCLA_EMP, "p_max": P_MAX, "cuota_min": CUOTA_MIN, "cuota_pref": CUOTA_PREF},
                   # p publicada = calibrar(min(p_max, mezcla·pe + (1 − mezcla)·pp), pi); ver scripts/calibrador.py
                   "calibracion": dict({k: round(v, 4) for k, v in cal.items()}, origen=cal_origen)},
        "temporada": {"actual": f"{anio}-{(anio + 1) % 100:02d}", "inicio": f"{anio}-10-01", "anterior_desde": f"{anio - 1}-10-01"},
        "partidos": partidos,
    }
    # el registro de partidos (tg y temp) va aparte, en tg.json; en hoy.json cada grupo que lo tiene lleva htg=true
    salida["grupos"], registros = separar_tg(para_publicar(grupos))
    if CRUDO["modo"] == "guardar":
        with open(os.path.join(a.guardar_crudo, "_meta.json"), "w", encoding="utf-8") as fh:
            json.dump({"fecha": fecha, "generado_en": salida["generado_en"]}, fh)

    # ---- todo lo que se va a escribir se prepara y se verifica ANTES de escribir nada: si algo falla, el sitio sigue con lo anterior
    hay_cuotas = any((f.get("casa") or {}).get("mas") for f in tab.get("filas", []))     # antes de que Betano publique, no hay grupos y es normal
    problemas = verificar_sanidad(fecha, grupos, partidos, base_ref, n_fichas, n_fichas_ok, hay_cuotas, n_tg=len(registros))
    try:
        tg_txt = a_texto_json(tg_a_documento(registros, fecha, salida["completo_en"]))
        salida["tg_hash"] = hash_de(tg_txt)          # la página pide tg.json con ?h=<hash>: nunca usa uno que no es de esta corrida
        txt = a_texto_json(salida)
        foto_txt = None
        if modo == "completo":
            # la foto del historial solo la escriben las corridas completas: una liviana no la toca
            ruta_foto = os.path.join(a.salida, "historial", fecha + ".json")
            previa = {}
            if os.path.exists(ruta_foto):
                try:
                    with open(ruta_foto, encoding="utf-8") as fh:
                        previa = json.load(fh)
                except (OSError, ValueError):
                    previa = {}
            foto_txt = a_texto_json(foto_del_dia(fecha, salida["generado_en"], partidos, grupos, previa))
    except ValueError as ex:
        problemas.append(f"el resultado no es un JSON válido ({ex})")
    if problemas:
        for pr in problemas:
            print(f"::error::Chequeo de sanidad: {pr}", file=sys.stderr)
        print(f"{fecha} [{modo}]: NO se escribió hoy.json (código de salida {EXIT_SANIDAD}). Los datos publicados siguen como estaban.", file=sys.stderr)
        sys.exit(EXIT_SANIDAD)
    os.makedirs(a.salida, exist_ok=True)
    escribir_atomico(os.path.join(a.salida, TG_ARCHIVO), tg_txt)                                         # primero: hoy.json lo referencia
    escribir_atomico(os.path.join(a.salida, "hoy.json"), txt)
    escribir_atomico(os.path.join(a.salida, "version.json"), a_texto_json(version_de(salida, txt, tg_txt)))     # al final
    if foto_txt is not None:
        os.makedirs(os.path.join(a.salida, "historial"), exist_ok=True)
        escribir_atomico(ruta_foto, foto_txt)
    cuenta = {c: sum(1 for x in grupos if color_rec(x) == c) for c in orden}
    n_pasos = sum(len(g["pasos"]) for g in grupos)
    if modo == "liviano":
        detalle_esc = f"escaleras de la corrida completa de {salida['completo_en']}" + (
            f" ({sin_escalera} jugador-mercado nuevos solo con su línea principal)" if sin_escalera else "")
    else:
        detalle_esc = f"{len(escaleras)} escaleras reales"
    print(f"{fecha} [{modo}]: {len(partidos)} partidos, {len(grupos)} jugador-mercado ({n_pasos} líneas) {cuenta}, "
          f"{detalle_esc}, hoy.json {len(txt)/1e6:.2f} MB + {TG_ARCHIVO} {len(tg_txt)/1e6:.2f} MB ({len(registros)} registros), avisos: {len(avisos)}, "
          f"consultas reales: {CONSULTAS['red']}" + (f" (copia local: {CONSULTAS['cache']})" if CRUDO["modo"] else ""))
    for av in avisos:
        print("  aviso:", av, file=sys.stderr)


if __name__ == "__main__":
    main()
