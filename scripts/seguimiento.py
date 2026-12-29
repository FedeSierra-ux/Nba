#!/usr/bin/env python3
"""Seguimiento de apuestas ficticias: cómo le habría ido a quien apostara cada día lo que la página elige.

Lee las fotos del historial (docs/data/historial/<fecha>.json) que traen el bloque «seg» (las apuestas que quedaron fijas antes de los
partidos, las arma docs/seguimiento.js desde scripts/foto_sugeridas.js) y los resultados de cada día (docs/data/resultados/<fecha>.json,
los baja scripts/resultados.py), y escribe docs/data/seguimiento.json con tres tableros, cada uno con su banco de 100 unidades:

  * simples      las 5 apuestas simples del día (stake de 1 a 3 unidades);
  * combinadas   una doble, una triple y una de cinco patas armadas con esas 5 (2, 1 y 0,5 unidades);
  * sugeridas    las combinadas de la pantalla Sugeridas, una por nivel (2, 1 y 0,5 unidades).

No usa la red ni toca el historial: solo lee y calcula. Corre en todas las corridas del workflow, después de la foto.

Reglas (las mismas de scripts/resultados.py, que es quien califica):
  * «más de L» gana si el valor supera la línea; «menos de L» gana si queda por debajo. Con una línea entera, el empate se anula.
  * jugador que no jugó: apuesta ANULADA (se devuelve el stake; no cuenta como apostada ni como acierto ni como falla).
  * combinada: pierde si pierde alguna pata; una pata anulada sale de la cuenta (la cuota se recalcula con las demás); si se anulan
    todas, se devuelve el stake.
  * partido sin terminar: la apuesta queda pendiente y no entra en ninguna cuenta. Si a los DIAS_ESPERA días sigue sin resultado
    (partido suspendido, o un dato que nunca llegó: resultados.py deja de reintentar a los 7 días), se anula, como hacen las casas.
  * dobles convertidos (fg2m) no vienen en el box score pero se calculan: tiros de campo convertidos − triples convertidos. Hace falta
    para las combinadas sugeridas, que a veces traen esa pata.
  * neto de una apuesta ganada = stake × (cuota − 1); perdida = −stake; anulada = 0.
  * rendimiento (yield) = neto / unidades apostadas en apuestas ganadas o perdidas. El banco es 100 + neto acumulado.
  * error = error estándar del rendimiento, agrupando por DÍA (la doble, la triple y «las cinco» de un día comparten patas: tratarlas
    como apuestas independientes daría un error un tercio más chico de lo que corresponde). Hacen falta 2 días con apuestas cerradas.

Si la foto o los resultados de un día vienen rotos, ese día se saltea (con aviso por consola) y el resto se calcula igual.

El seguimiento empieza el día DESDE y no se reconstruye hacia atrás: una regla elegida mirando el pasado siempre luce bien en el pasado.

Formato de seguimiento.json (v = 1):
  {v, generado_en, desde, banco_inicial, regla, muestra_min, dias_espera,
   tableros: {simples|combinadas|sugeridas: {apuestas, ganadas, perdidas, anuladas, pendientes, apostado, neto, rendimiento, error,
              acierto, cuota_media, equilibrio, stake_medio, banco, banco_min, caida_max, dias, dias_positivos, rendimiento_plano,
              por_stake: {"2": {n, ganadas, apostado, neto}}, por_tipo: {<lado o id>: {n, ganadas, apostado, neto}}}},
   dias: [{fecha, estado: "pendiente" | "parcial" | "cerrado",
           simples:    {apuestas: [{id, j, eq, gid, partido, m, L, lado, cu, p, stake, res, valor, neto[, vencida: 1]}], apostado, neto, banco},
           combinadas: {apuestas: [{id, nombre, stake, cuota, p, res, pago, neto, legs: [{id, j, eq, gid, partido, m, L, lado, cu, p, res, valor}]}], …},
           sugeridas:  {igual que combinadas}}]}        (dias va del más viejo al más nuevo)

Uso:
  python3 scripts/seguimiento.py [--datos docs/data] [--ahora AAAA-MM-DDTHH:MM:SSZ]

Solo usa la librería estándar de Python (>= 3.9).
"""
import argparse, copy, datetime as dt, glob, json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))     # con «python -I» el directorio del script no entra solo
import resultados as res                                           # noqa: E402

DESDE = "2026-12-29"             # primer día del seguimiento (versión 0.18.0); las fotos anteriores no se miran
BANCO = 100.0                    # unidades con las que arranca cada tablero (igual que docs/seguimiento.js; hay una prueba que lo cuida)
MUESTRA_MIN = 300                # apuestas cerradas hasta las cuales el rendimiento es ruido (igual que docs/seguimiento.js)
TABLEROS = ("simples", "combinadas", "sugeridas")
NOMBRES = {"doble": "Doble", "triple": "Triple", "cinco": "Las cinco", "segura": "Segura", "intermedia": "Intermedia", "sonadora": "Soñadora"}
LADOS = ("mas", "menos")
STAKE_MAX = 10.0                 # tope de cordura al leer una foto (los stakes de la regla van de 0,5 a 3)
CUOTA_MAX = 1000.0               # ídem para una cuota (una pata de Betano no pasa de 50)
PATAS_MAX = 12                   # ídem para las patas de una combinada (la Soñadora tiene 7)
DIAS_ESPERA = 7                  # días después de los cuales una apuesta sin resultado se anula (resultados.py reintenta 7 días)
DERIVADOS = {"fg2m": ("fgm", "fg3m")}   # mercados que se calculan restando dos estadísticas del box score
ARCHIVO = "seguimiento.json"


def _r(x, d=2):
    return None if x is None else round(x + 0.0, d)


def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _leer(ruta):
    try:
        with open(ruta, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


# =========================================================================== calificación
def valor_de(st, m):
    """Valor del mercado m en las estadísticas st de un jugador (None si no se puede calcular). Además de lo que sabe
    resultados.valor_mercado, los DERIVADOS (dobles convertidos = tiros de campo − triples)."""
    if not isinstance(st, dict) or not isinstance(m, str):
        return None
    if m in DERIVADOS:
        a, b = (st.get(k) for k in DERIVADOS[m])
        return a - b if _num(a) and _num(b) and a >= b else None
    v = res.valor_mercado(st, m)
    return v if _num(v) else None


def calificar_pata(x, rs, gid_de=None):
    """(resultado, valor real) de una pata {id, gid, m, L, lado} contra los resultados del día. resultado: 'ganada' | 'perdida' |
    'anulada' | None (sin calificar). Las mismas reglas que resultados.calificar (hay una prueba que las compara); el «menos» es el
    espejo del «más»: lo que pierde el uno lo gana el otro, y el empate anula a los dos."""
    if not isinstance(rs, dict):
        return None, None
    partidos = rs.get("partidos") if isinstance(rs.get("partidos"), dict) else {}
    jugadores = rs.get("jugadores") if isinstance(rs.get("jugadores"), dict) else {}
    gid = x.get("gid") or (gid_de or {}).get(x.get("id"))
    partido = partidos.get(gid) if isinstance(gid, str) else None
    if gid and (not isinstance(partido, dict) or partido.get("estado") != res.FINAL):
        return None, None                # partido sin terminar, suspendido o desconocido
    st = jugadores.get(str(x.get("id")))
    if not isinstance(st, dict) or not _num(x.get("L")):
        return None, None
    minutos = st.get("min")
    if not _num(minutos) or minutos <= 0:
        return res.ANULADA, None         # no jugó: la casa anula la pata
    v = valor_de(st, x.get("m"))
    if v is None:
        return None, None
    if v == x["L"]:
        return res.ANULADA, v            # empate: solo posible con líneas enteras
    gana = v < x["L"] if x.get("lado") == "menos" else v > x["L"]
    return (res.GANADA if gana else res.PERDIDA), v


def neto_de(estado, stake, pago):
    """Unidades que deja una apuesta cerrada (None si está pendiente). pago = lo que devuelve por unidad apostada."""
    if estado == res.GANADA:
        return stake * (pago - 1)
    if estado == res.PERDIDA:
        return -stake
    if estado == res.ANULADA:
        return 0.0
    return None


# =========================================================================== lectura de una foto
def _pata(x, nombres, partidos):
    """Una pata limpia desde la foto, o None si le falta algo."""
    if not isinstance(x, dict) or x.get("per") is not None:
        return None
    lado = x.get("lado", "mas")
    if not isinstance(x.get("id"), (int, str)) or isinstance(x.get("id"), bool) or not isinstance(x.get("m"), str) or not _num(x.get("L")) \
            or not _num(x.get("cu")) or not 1 < x["cu"] <= CUOTA_MAX or lado not in LADOS:
        return None
    j, eq = nombres.get(x["id"], (None, None))
    j, eq = (j if isinstance(j, str) else None), (eq if isinstance(eq, str) else None)
    gid = x.get("gid") if isinstance(x.get("gid"), str) else None
    return {"id": x["id"], "j": x["j"] if isinstance(x.get("j"), str) else j, "eq": x["eq"] if isinstance(x.get("eq"), str) else eq, "gid": gid,
            "partido": partidos.get(gid), "m": x["m"], "L": x["L"], "lado": lado, "cu": x["cu"], "p": x["p"] if _num(x.get("p")) else None}


def _stake(x):
    s = x.get("stake") if isinstance(x, dict) else None
    return s if _num(s) and 0 < s <= STAKE_MAX else None


def _lista(x):
    return x if isinstance(x, list) else []


def _clave(x):
    """El id de un jugador si sirve como clave (entero o texto), o None."""
    v = x.get("id") if isinstance(x, dict) else None
    return v if isinstance(v, (int, str)) and not isinstance(v, bool) else None


def nombres_partidos(foto, rs):
    """({id de partido: «VIS @ LOC»}) con los resultados si ya están; si no, con los dos equipos que la foto tiene en ese partido."""
    out, equipos = {}, {}
    for x in _lista(foto.get("lineas")):
        if isinstance(x, dict) and isinstance(x.get("gid"), str) and isinstance(x.get("eq"), str):
            equipos.setdefault(x["gid"], set()).add(x["eq"])
    for gid, eqs in equipos.items():
        if len(eqs) == 2:
            out[gid] = " – ".join(sorted(eqs))
    partidos = rs.get("partidos") if isinstance(rs, dict) and isinstance(rs.get("partidos"), dict) else {}
    for gid, p in partidos.items():
        if isinstance(p, dict) and isinstance(p.get("local"), str) and isinstance(p.get("visita"), str):
            out[gid] = f"{p['visita']} @ {p['local']}"
    return out


def apuestas_de(foto, rs, vencido=False):
    """Las apuestas del día, limpias y calificadas: {simples: [...], combinadas: [...], sugeridas: [...]} o None si la foto no trae «seg».
    vencido = pasaron DIAS_ESPERA días: lo que siga sin resultado se anula (y queda marcado con vencida = 1)."""
    seg = foto.get("seg") if isinstance(foto, dict) else None
    if not isinstance(seg, dict) or seg.get("v") != 1 or not isinstance(seg.get("simples"), list):
        return None
    nombres = {_clave(x): (x.get("j"), x.get("eq")) for x in _lista(foto.get("lineas")) if _clave(x) is not None}
    partidos = nombres_partidos(foto, rs)
    gid_de = {_clave(x): x["gid"] for k in ("escalera", "lineas") for x in _lista(foto.get(k)) if _clave(x) is not None and isinstance(x.get("gid"), str)}

    def pata_calificada(x):
        p = _pata(x, nombres, partidos)
        if p is None:
            return None
        p["res"], p["valor"] = calificar_pata(p, rs, gid_de)
        if p["res"] is None and vencido:
            p["res"], p["vencida"] = res.ANULADA, 1
        return p

    def combinada(ident, stake, legs, p_conj):
        legs = [pata_calificada(x) for x in legs]
        if stake is None or not isinstance(ident, str) or not 2 <= len(legs) <= PATAS_MAX or any(x is None for x in legs):
            return None
        cuota = 1.0
        for x in legs:
            cuota *= x["cu"]
        estado, pago = res.calificar_combinada([x["res"] for x in legs], [x["cu"] for x in legs])
        return {"id": ident, "nombre": NOMBRES.get(ident, ident), "stake": stake, "cuota": _r(cuota, 3), "p": p_conj if _num(p_conj) else None,
                "res": estado, "pago": _r(pago, 3), "neto": _r(neto_de(estado, stake, pago)), "legs": legs}

    simples, crudas = [], []
    for x in seg["simples"]:
        p, stake = pata_calificada(x), _stake(x)
        if p is None or stake is None:
            continue
        crudas.append(x)
        p["stake"] = stake
        p["neto"] = _r(neto_de(p["res"], stake, p["cu"]))
        simples.append(p)
    combinadas = []
    for c in _lista(seg.get("combinadas")):
        n = c.get("n") if isinstance(c, dict) else None
        if not isinstance(n, int) or isinstance(n, bool) or n < 2 or n > len(crudas) or len(crudas) != len(seg["simples"]):
            continue
        x = combinada(c.get("id"), _stake(c), crudas[:n], c.get("p"))
        if x:
            combinadas.append(x)
    sugeridas, lista = [], _lista(foto.get("sugeridas"))
    for c in _lista(seg.get("sugeridas")):
        i = c.get("i") if isinstance(c, dict) else None
        if not isinstance(i, int) or isinstance(i, bool) or not 0 <= i < len(lista) or not isinstance(lista[i], dict) or lista[i].get("id") != c.get("id"):
            continue
        x = combinada(c.get("id"), _stake(c), _lista(lista[i].get("legs")), lista[i].get("p"))
        if x:
            sugeridas.append(x)
    return {"simples": simples, "combinadas": combinadas, "sugeridas": sugeridas}


# =========================================================================== cuentas
class Cuenta:
    """Acumulado de un tablero."""

    def __init__(self):
        self.n = self.ganadas = self.perdidas = self.anuladas = self.pendientes = 0
        self.apostado = self.neto = self.suma_cuotas = self.neto_plano = 0.0
        self.por_dia = []                     # (apostado, neto) de cada día con apuestas ganadas o perdidas, para el error del rendimiento
        self.banco = self.pico = self.banco_min = BANCO
        self.caida_max = 0.0
        self.dias = self.dias_positivos = 0
        self.por_stake, self.por_tipo = {}, {}

    def sumar(self, a, tipo):
        estado, stake = a["res"], a["stake"]
        if estado is None:
            self.pendientes += 1
            return
        self.n += 1
        if estado == res.ANULADA:
            self.anuladas += 1
            return
        gano = estado == res.GANADA
        pago = a.get("pago") if "legs" in a else a["cu"]
        self.ganadas += gano
        self.perdidas += not gano
        self.apostado += stake
        self.neto += a["neto"]
        self.neto_plano += (pago - 1) if gano else -1.0
        self.suma_cuotas += a["cuota"] if "legs" in a else a["cu"]
        for clave, tabla in ((format(stake, "g"), self.por_stake), (tipo, self.por_tipo)):
            t = tabla.setdefault(clave, {"n": 0, "ganadas": 0, "apostado": 0.0, "neto": 0.0})
            t["n"] += 1
            t["ganadas"] += gano
            t["apostado"] += stake
            t["neto"] += a["neto"]

    def cerrar_dia(self, neto_dia, apostado_dia):
        """Al terminar de sumar un día: banco, pico y caída. apostado_dia > 0 si el día tuvo alguna apuesta ganada o perdida."""
        hubo = apostado_dia > 0
        if hubo:
            self.por_dia.append((apostado_dia, neto_dia))
        self.banco += neto_dia
        self.pico = max(self.pico, self.banco)
        self.banco_min = min(self.banco_min, self.banco)
        self.caida_max = max(self.caida_max, self.pico - self.banco)
        if hubo:
            self.dias += 1
            self.dias_positivos += neto_dia > 0

    def dict(self):
        jugadas = self.ganadas + self.perdidas
        rend = self.neto / self.apostado if self.apostado else None
        error = None
        d = len(self.por_dia)
        if d >= 2 and self.apostado:
            # error estándar de un cociente con los días como unidad: desvío de (neto del día − rendimiento × apostado del día)
            error = math.sqrt(sum((n - rend * a) ** 2 for a, n in self.por_dia) * d / (d - 1)) / self.apostado
        cuota = self.suma_cuotas / jugadas if jugadas else None
        limpiar = lambda t: {k: {"n": v["n"], "ganadas": int(v["ganadas"]), "apostado": _r(v["apostado"]), "neto": _r(v["neto"])} for k, v in sorted(t.items())}
        return {"apuestas": self.n, "ganadas": int(self.ganadas), "perdidas": int(self.perdidas), "anuladas": self.anuladas, "pendientes": self.pendientes,
                "apostado": _r(self.apostado), "neto": _r(self.neto), "rendimiento": _r(rend, 4), "error": _r(error, 4),
                "acierto": _r(self.ganadas / jugadas, 4) if jugadas else None, "cuota_media": _r(cuota, 3), "equilibrio": _r(1 / cuota, 4) if cuota else None,
                "stake_medio": _r(self.apostado / jugadas) if jugadas else None, "banco": _r(self.banco), "banco_min": _r(self.banco_min),
                "caida_max": _r(self.caida_max), "dias": self.dias, "dias_positivos": int(self.dias_positivos),
                "rendimiento_plano": _r(self.neto_plano / jugadas, 4) if jugadas else None,
                "por_stake": limpiar(self.por_stake), "por_tipo": limpiar(self.por_tipo)}


def _dia(fecha, foto, rs, cuentas, vencido):
    """Suma un día a las cuentas y devuelve su entrada de «dias» (None si la foto no trae apuestas)."""
    ap = apuestas_de(foto, rs, vencido)
    if not ap or not ap["simples"]:
        return None
    dia, todas = {"fecha": fecha}, []
    for t in TABLEROS:
        neto = apostado = 0.0
        for a in ap[t]:
            cuentas[t].sumar(a, a.get("lado") if t == "simples" else a["id"])
            if a["res"] in (res.GANADA, res.PERDIDA):
                neto += a["neto"]
                apostado += a["stake"]
        cuentas[t].cerrar_dia(neto, apostado)
        dia[t] = {"apuestas": ap[t], "apostado": _r(apostado), "neto": _r(neto), "banco": _r(cuentas[t].banco)}
        todas.extend(ap[t])
    cerradas = sum(1 for a in todas if a["res"] is not None)
    dia["estado"] = "pendiente" if cerradas == 0 else ("cerrado" if cerradas == len(todas) else "parcial")
    return dia


def armar(dias, ahora=None, avisos=None):
    """dias: [(fecha, foto, resultados o None)] en cualquier orden. Devuelve el contenido de seguimiento.json.
    Un día que no se puede leer se saltea entero (su mensaje va a `avisos`) sin tocar las cuentas de los demás."""
    ahora = ahora or dt.datetime.now(dt.timezone.utc)
    hoy_ny = ahora.astimezone(res.ZoneInfo("America/New_York")).date()
    cuentas = {t: Cuenta() for t in TABLEROS}
    salida, regla = [], None
    for fecha, foto, rs in sorted(dias, key=lambda d: str(d[0])):
        if not isinstance(fecha, str) or fecha < DESDE:
            continue
        copia = {t: copy.deepcopy(c) for t, c in cuentas.items()}
        try:
            vencido = (hoy_ny - dt.date.fromisoformat(fecha)).days >= DIAS_ESPERA
            dia = _dia(fecha, foto, rs, cuentas, vencido)
            json.dumps(dia, allow_nan=False)
        except Exception as e:                                   # noqa: BLE001  (una foto rota no puede dejar al sitio sin seguimiento)
            cuentas = copia
            if avisos is not None:
                avisos.append(f"{fecha}: no se pudo leer ({type(e).__name__}: {e}); se saltea")
            continue
        if dia:
            r = foto["seg"].get("regla")
            regla = r if isinstance(r, int) and not isinstance(r, bool) else regla
            salida.append(dia)
    return {"v": 1, "generado_en": ahora.strftime("%Y-%m-%dT%H:%M:%SZ"), "desde": DESDE, "banco_inicial": BANCO, "regla": regla, "muestra_min": MUESTRA_MIN,
            "dias_espera": DIAS_ESPERA, "tableros": {t: cuentas[t].dict() for t in TABLEROS}, "dias": salida}


def cargar(datos):
    """[(fecha, foto, resultados)] de las fotos completas desde DESDE."""
    out = []
    for ruta in sorted(glob.glob(os.path.join(datos, "historial", "*.json"))):
        nombre = os.path.basename(ruta)
        if nombre.endswith(".lite.json") or len(nombre) != 15 or nombre[:10] < DESDE:
            continue
        foto = _leer(ruta)
        if isinstance(foto, dict) and isinstance(foto.get("seg"), dict):
            rs = _leer(os.path.join(datos, "resultados", nombre))
            out.append((nombre[:10], foto, rs if isinstance(rs, dict) else None))
    return out


def main():
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ap = argparse.ArgumentParser(description="Seguimiento de las apuestas ficticias de cada día.")
    ap.add_argument("--datos", default=os.path.join(raiz, "docs", "data"))
    ap.add_argument("--ahora", help="hora actual en UTC (AAAA-MM-DDTHH:MM:SSZ), para pruebas")
    a = ap.parse_args()
    ahora = dt.datetime.strptime(a.ahora, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc) if a.ahora else None
    avisos = []
    doc = armar(cargar(a.datos), ahora, avisos)
    for m in avisos:
        print("AVISO seguimiento " + m, file=sys.stderr)
    ruta = os.path.join(a.datos, ARCHIVO)
    tmp = ruta + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        os.replace(tmp, ruta)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    t = doc["tableros"]
    print(f"seguimiento: {len(doc['dias'])} día(s) desde {DESDE}; " + "; ".join(
        f"{k} {t[k]['ganadas']}/{t[k]['ganadas'] + t[k]['perdidas']} neto {t[k]['neto']:+.2f} u (banco {t[k]['banco']:.2f})" for k in TABLEROS))


if __name__ == "__main__":
    main()
