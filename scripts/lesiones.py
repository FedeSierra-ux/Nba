#!/usr/bin/env python3
"""Lesiones al minuto: lee el REPORTE OFICIAL DE LESIONES de la NBA y los quintetos de NBA.com y escribe docs/data/lesiones.json.

Por qué estas fuentes: la NBA publica un PDF nuevo del reporte cada 15 minutos (a las :00, :15, :30 y :45, hora del este), y es de
donde salen los avisos «listed out / questionable» de las cuentas de noticias (Underdog NBA los publica segundos después). Las
lesiones de ESPN, que es lo que la app usaba hasta la 0.16, llegan 10 a 15 minutos más tarde o más. El archivo de quintetos de
NBA.com trae los titulares (previstos o confirmados) y, ya con el partido cerca, los inactivos, con el id de cada jugador.

Son 2 consultas por corrida (el PDF y el archivo de quintetos), a servidores estáticos de la NBA. No toca LudoProps.
Solo librería estándar. Si una fuente falla, se conserva lo último que se había leído de ella y se avisa en `fuentes`.

Uso:
  python3 scripts/lesiones.py                       # lee, compara con docs/data/lesiones.json y lo reescribe
  python3 scripts/lesiones.py --previo URL_O_RUTA   # de dónde sale el estado anterior (por defecto, el archivo de --salida)
  python3 scripts/lesiones.py --pdf archivo.pdf --quintetos archivo.json --ahora 2026-12-28T22:47:00Z   # sin red (pruebas)

Formato de lesiones.json (lo lee la página cada pocos minutos y scripts/actualizar.py en cada corrida):
  v            1
  generado_en  hora UTC de esta lectura
  reporte      {fecha: "2026-12-28", hora: "17:45" (ET, la del reporte), url, publicado: hora UTC en que la NBA lo subió} o null
  jugadores    [{j, k (nombre sin tildes ni sufijos), id (id NBA o null), eq, dia (del partido, ET), partido: "NOP@TOR", hora: "19:30",
                 est: Out | Doubtful | Questionable | Probable | Available, motivo, gl (1 si el motivo es la G League),
                 desde (UTC: cuándo se lo vio por primera vez con ese estado), antes (estado anterior o null),
                 min, pts (promedios de sus últimos 10 partidos), tit (1 titular), fig (1 figura), perdidos (partidos seguidos
                 que ya se perdió su equipo sin él)}]      (las últimas cinco claves, solo si se lo pudo identificar)
  sin_enviar   [{dia, eq}] equipos que todavía no mandaron su reporte para ese día
  quintetos    {EQUIPO: {gid, est: "Expected" | "Confirmed", t (hora ET del archivo), tit: [{id, j, pos}], inact: [{id, j}]}}
  cambios      novedades, la más nueva primero (36 horas, 150 como mucho):
               {t (UTC), visto (UTC, cuándo lo detectó este script), rep ("17:45"), tipo: "estado", dia, eq, j, k, id, de (estado anterior, null si es nuevo en el reporte),
                a (estado nuevo; "Fuera" = ya no figura en el reporte), motivo, tit, fig, perdidos,
                primera (1 = su equipo mandó recién ahora el reporte de ese día: ahí aparecen juntas las bajas largas)}
               {t, tipo: "quinteto", eq, gid, quinteto: [nombres]}   (quinteto confirmado)
  fuentes      {reporte: "ok" | texto del error, quintetos: "ok" | texto del error}
"""
import argparse, datetime as dt, json, os, re, sys, time, urllib.request, zlib
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cumple                                    # noqa: E402
from actualizar import clave_nombre              # noqa: E402

ET = ZoneInfo("America/New_York")
UA = "NbaSemaforo/1.0 (uso personal; consultas espaciadas)"
URL_PDF = "https://ak-static.cms.nba.com/referee/injury/Injury-Report_{fecha}_{hora}.pdf"
URL_QUINTETOS = "https://stats.nba.com/js/data/leaders/00_daily_lineups_{fecha}.json"
MAX_PDF = 3_000_000          # el reporte pesa ≈ 100 KB; más que esto no es un reporte
MAX_PAGINA = 400_000         # cada página descomprimida pesa ≈ 14 KB
MAX_PAGINAS = 60
MAX_JSON = 8_000_000         # hoy.json publicado ≈ 1,1 MB; quintetos ≈ 60 KB
SEGUNDOS_REPORTE = 70        # presupuesto para buscar el reporte (el paso del workflow tiene 4 minutos para todo)
FRANJAS_ATRAS = 6          # si el PDF de esta franja todavía no está, se prueba hasta 6 franjas (90 minutos) hacia atrás
HORAS_CAMBIOS = 36
MAX_CAMBIOS = 150
ESTADOS = ("Out", "Doubtful", "Questionable", "Probable", "Available")
FUERA = "Fuera"            # «a» de un cambio: el jugador ya no figura en el reporte (está disponible)
SIN_ENVIAR = "NOT YET SUBMITTED"

EQUIPOS = {
    "Atlanta Hawks": "ATL", "Boston Celtics": "BOS", "Brooklyn Nets": "BKN", "Charlotte Hornets": "CHA", "Chicago Bulls": "CHI",
    "Cleveland Cavaliers": "CLE", "Dallas Mavericks": "DAL", "Denver Nuggets": "DEN", "Detroit Pistons": "DET",
    "Golden State Warriors": "GSW", "Houston Rockets": "HOU", "Indiana Pacers": "IND", "LA Clippers": "LAC",
    "Los Angeles Clippers": "LAC", "Los Angeles Lakers": "LAL", "Memphis Grizzlies": "MEM", "Miami Heat": "MIA",
    "Milwaukee Bucks": "MIL", "Minnesota Timberwolves": "MIN", "New Orleans Pelicans": "NOP", "New York Knicks": "NYK",
    "Oklahoma City Thunder": "OKC", "Orlando Magic": "ORL", "Philadelphia 76ers": "PHI", "Phoenix Suns": "PHX",
    "Portland Trail Blazers": "POR", "Sacramento Kings": "SAC", "San Antonio Spurs": "SAS", "Toronto Raptors": "TOR",
    "Utah Jazz": "UTA", "Washington Wizards": "WAS",
}
_EQ_NORM = {re.sub(r"[^a-z0-9]", "", k.lower()): v for k, v in EQUIPOS.items()}
COLUMNAS = ("fecha", "hora", "partido", "equipo", "jugador", "estado", "motivo")
# x de cada columna si la página no trae el encabezado (medidas del reporte 2026-27)
X_COLUMNAS = {"fecha": 19.1, "hora": 115.6, "partido": 196.0, "equipo": 260.2, "jugador": 421.0, "estado": 581.7, "motivo": 662.1}
_ENCABEZADOS = {"gamedate": "fecha", "gametime": "hora", "matchup": "partido", "team": "equipo", "playername": "jugador",
                "currentstatus": "estado", "reason": "motivo"}


# --------------------------------------------------------------------------- PDF del reporte
def _texto_pdf(s):
    """Texto de una cadena literal de PDF: \\( \\) \\\\ y \\ddd (octal)."""
    s = re.sub(r"\\([0-7]{1,3})", lambda m: chr(int(m.group(1), 8) & 255), s)
    return re.sub(r"\\(.)", r"\1", s)


def _paginas(pdf):
    """Contenido (texto) de cada página del PDF: los flujos comprimidos que dibujan texto. Un flujo que no descomprime se saltea
    (puede ser una fuente o una imagen); si era una página, leer_pdf lo nota porque falta su «Page x of N». Todo con topes: el
    archivo viene de afuera."""
    out, pos = [], 0
    while len(out) < MAX_PAGINAS:
        i = pdf.find(b"stream", pos)
        if i < 0:
            break
        i += 6
        i += 2 if pdf[i:i + 2] == b"\r\n" else 1 if pdf[i:i + 1] in (b"\n", b"\r") else 0
        j = pdf.find(b"endstream", i)
        if j < 0:
            break
        pos = j + 9
        try:
            z = zlib.decompressobj()
            d = z.decompress(pdf[i:j], MAX_PAGINA)
        except zlib.error:
            continue
        if z.unconsumed_tail:
            raise ValueError("una página del PDF es demasiado grande")
        if b" Tj" in d and b"BT" in d:
            out.append(d.decode("latin-1"))
    return out


# «ET» cierra el bloque de texto solo al principio de un renglón: «(YET) Tj» y «\(ET\)» también traen esas dos letras
_RE_RECT = re.compile(r"(-?[\d.]{1,24}) (-?[\d.]{1,24}) (-?[\d.]{1,24}) (-?[\d.]{1,24}) re\s{1,4}W\*? n")
_RE_BT = re.compile(r"(?<![^\n])BT\n")
_RE_ET = re.compile(r"\nET(?=\s|$)")
_RE_TXT = re.compile(r"(-?[\d.]{1,24}) (-?[\d.]{1,24}) Td|\(((?:\\.|[^\\)])*)\) Tj")
_RE_PAGINA = re.compile(r"\(Page\) Tj\s+[\d.-]+ [\d.-]+ Td \((\d{1,3})\) Tj\s+[\d.-]+ [\d.-]+ Td \(of\) Tj\s+[\d.-]+ [\d.-]+ Td \((\d{1,3})\) Tj")


def _operaciones(pagina):
    """Los recortes («x y w h re W* n») y los bloques de texto (BT … ET) de una página, en el orden en que se dibujan:
    [("re", (x, y, w, h)) | ("bt", texto)]. Recorre la página una sola vez (un BT sin su ET corta ahí)."""
    ev = [(m.start(), "re", tuple(float(m.group(i)) for i in (1, 2, 3, 4))) for m in _RE_RECT.finditer(pagina) if _floats(m.groups())]
    pos = 0
    while True:
        m = _RE_BT.search(pagina, pos)
        fin = _RE_ET.search(pagina, m.end() - 1) if m else None
        if not fin:
            break
        ev.append((m.start(), "bt", pagina[m.end():max(m.end(), fin.start())]))
        pos = fin.end()
    return [(tipo, dato) for _, tipo, dato in sorted(ev, key=lambda e: e[0])]


def _floats(textos):
    try:
        return all(float(t) == float(t) for t in textos)
    except ValueError:
        return False


def _celdas(pagina):
    """[(x, y, w, h, [(tx, ty, palabra)])]: cada bloque de texto con el rectángulo de recorte que lo contiene (su celda en la tabla).
    Un texto que no cae dentro del último recorte (el título, «Page 1 of 6») queda con rectángulo None."""
    out, rect = [], None
    for tipo, dato in _operaciones(pagina):
        if tipo == "re":
            rect = dato
            continue
        x = y = 0.0
        palabras = []
        for t in _RE_TXT.finditer(dato):
            if t.group(1) is not None:
                if not _floats((t.group(1), t.group(2))):
                    continue
                x += float(t.group(1))
                y += float(t.group(2))
            else:
                palabras.append((x, y, _texto_pdf(t.group(3))))
        if not palabras:
            continue
        dentro = rect and all(rect[0] - 1 <= px <= rect[0] + rect[2] + 1 and rect[1] - 1 <= py <= rect[1] + rect[3] + 1 for px, py, _ in palabras)
        out.append(((rect if dentro else None), palabras))
    return out


def _unir(palabras):
    """Palabras de una celda → texto. Una palabra cortada con guion («Two-» «Way», «Jackson-» «Davis,») se pega sin espacio."""
    out = ""
    for _, _, w in sorted(palabras, key=lambda p: (round(p[1], 1), p[0])):
        if out and not (out.endswith("-") and len(out) > 1 and not out.endswith(" -") and w[:1].isalnum()):
            out += " "
        out += w
    return out.strip()


def nombre_natural(texto):
    """'Pierre Jr., Jaron' → 'Jaron Pierre Jr.'; 'Butler III, Jimmy' → 'Jimmy Butler III'; sin coma, queda igual."""
    if "," not in texto:
        return " ".join(texto.split())
    ap, nom = texto.split(",", 1)
    return " ".join((nom + " " + ap).split())


def equipo_tri(nombre, partido=None):
    """'New Orleans Pelicans' → 'NOP'. Un nombre que no se conoce se resuelve con el partido ('NOP@TOR') si alcanza; si no, None."""
    tri = _EQ_NORM.get(re.sub(r"[^a-z0-9]", "", str(nombre or "").lower()))
    if tri:
        return tri
    lados = [x for x in str(partido or "").split("@") if re.fullmatch(r"[A-Z]{2,3}", x)]
    ini = "".join(w[0] for w in str(nombre or "").split()).upper()
    cand = [x for x in lados if x == ini or (nombre and x[0] == str(nombre)[0].upper())]
    return cand[0] if len(cand) == 1 else None


def _fecha_iso(texto):
    """'12/28/2026' o '12/28/26' → '2026-12-28'; None si no se puede leer."""
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})", str(texto or "").strip())
    if not m:
        return None
    a = int(m.group(3))
    try:
        return dt.date(a + 2000 if a < 100 else a, int(m.group(1)), int(m.group(2))).isoformat()
    except ValueError:
        return None


def _hora_24(texto):
    """'05:45 PM' → '17:45'; '07:30 (ET)' (hora del partido, siempre de tarde o noche salvo que diga AM) → '19:30'."""
    m = re.search(r"(\d{1,2}):(\d{2})\s*(AM|PM)?", str(texto or ""), re.I)
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2)), (m.group(3) or "").upper()
    if ap == "PM" and h < 12:
        h += 12
    elif ap == "AM" and h == 12:
        h = 0
    elif not ap and h < 11:
        h += 12                                   # los partidos se listan sin AM/PM: 07:30 es de noche; 11:00 y 12:00 son del mediodía
    return f"{h:02d}:{mi:02d}" if h < 24 and mi < 60 else None


def leer_pdf(pdf):
    """PDF del reporte → {"fecha", "hora" (del reporte, ET), "filas": [{dia, hora, partido, eq, equipo, j, est, motivo}],
    "sin_enviar": [{dia, eq}]}. ValueError si no parece un reporte de lesiones (así no se pisa lo anterior con basura)."""
    paginas = _paginas(pdf)
    if not paginas:
        raise ValueError("el PDF no trae texto")
    # cada página dice «Page x of N»: si no están todas (archivo cortado, una página que no descomprime) no se acepta, porque las
    # filas de la página siguiente heredarían el equipo de la anterior y aparecerían novedades falsas
    numeros = [m.groups() for m in (_RE_PAGINA.search(p) for p in paginas) if m]
    if len(numeros) != len(paginas) or [int(a) for a, _ in numeros] != list(range(1, len(paginas) + 1)) \
            or {int(b) for _, b in numeros} != {len(paginas)}:
        raise ValueError(f"el PDF está incompleto: {len(paginas)} páginas leídas, numeración {numeros[:8]}")
    fecha_rep = hora_rep = None
    filas, sin_enviar = [], []
    ctx = {"fecha": None, "hora": None, "partido": None, "equipo": None}
    cols = dict(X_COLUMNAS)
    for pagina in paginas:
        celdas = _celdas(pagina)
        for rect, palabras in celdas:
            t = _unir(palabras)
            if rect is None or not fecha_rep:
                m = re.search(r"Injury Report:\s*(\S+)\s+(\d{1,2}:\d{2}\s*[AP]M)", t)
                if m:
                    fecha_rep, hora_rep = _fecha_iso(m.group(1)), _hora_24(m.group(2))
            col = _ENCABEZADOS.get(re.sub(r"[^a-z]", "", t.lower())) if rect else None
            if col:
                cols[col] = rect[0]               # el encabezado dice dónde empieza cada columna
        encab_y = {round(rect[1], 1) for rect, palabras in celdas if rect and re.sub(r"[^a-z]", "", _unir(palabras).lower()) in _ENCABEZADOS}
        renglones, y_fila = {}, None              # y de la fila → {columna: texto}
        for rect, palabras in sorted((c for c in celdas if c[0]), key=lambda c: (c[0][1], c[0][0])):
            if round(rect[1], 1) in encab_y:
                continue
            col = min(cols, key=lambda c: abs(cols[c] - rect[0]))
            if abs(cols[col] - rect[0]) > 6:
                continue                          # no es una celda de la tabla
            if y_fila is None or rect[1] - y_fila > 2:
                y_fila = rect[1]                  # las celdas de una misma fila empiezan a la misma altura (± 1 punto por los bordes)
            renglones.setdefault(y_fila, {})[col] = _unir(palabras)
        for y in sorted(renglones):
            r = renglones[y]
            for c in ("fecha", "hora", "partido", "equipo"):
                if r.get(c):
                    ctx[c] = r[c]
                    if c == "fecha":
                        ctx["hora"] = ctx["partido"] = ctx["equipo"] = None      # día nuevo: lo demás viene en esta misma fila
                    elif c == "hora":
                        ctx["partido"] = ctx["equipo"] = None
                    elif c == "partido":
                        ctx["equipo"] = None
            for c in ("fecha", "hora", "partido", "equipo"):                       # (se vuelven a poner los de esta fila)
                if r.get(c):
                    ctx[c] = r[c]
            dia, eq = _fecha_iso(ctx["fecha"]), equipo_tri(ctx["equipo"], ctx["partido"])
            motivo = r.get("motivo") or ""
            if not r.get("jugador"):
                if motivo.upper().startswith(SIN_ENVIAR):
                    if dia and eq:
                        sin_enviar.append({"dia": dia, "eq": eq})
                elif motivo and filas and not r.get("estado"):
                    filas[-1]["motivo"] = (filas[-1]["motivo"] + " " + motivo).strip()       # el motivo siguió en la página siguiente
                continue
            est = (r.get("estado") or "").strip().title()
            if est not in ESTADOS or not dia or not eq:
                continue
            filas.append({"dia": dia, "hora": _hora_24(ctx["hora"]), "partido": ctx["partido"], "eq": eq, "equipo": ctx["equipo"],
                          "j": nombre_natural(r["jugador"]), "est": est, "motivo": motivo})
    if not fecha_rep or not hora_rep:
        raise ValueError("no encontré el título «Injury Report: fecha hora»")
    if not filas and not sin_enviar:
        raise ValueError("el reporte no trae ninguna fila")
    return {"fecha": fecha_rep, "hora": hora_rep, "filas": filas, "sin_enviar": sin_enviar}


# --------------------------------------------------------------------------- quintetos
def leer_quintetos(d):
    """Archivo de quintetos de NBA.com → {EQUIPO: {gid, est, t, tit: [{id, j, pos}], inact: [{id, j}]}}."""
    out = {}
    d = d if isinstance(d, dict) else {}
    for g in d.get("games") if isinstance(d.get("games"), list) else []:
        if not isinstance(g, dict):
            continue
        for lado in ("homeTeam", "awayTeam"):
            t = g.get(lado) if isinstance(g.get(lado), dict) else {}
            eq, js = t.get("teamAbbreviation"), [p for p in (t.get("players") if isinstance(t.get("players"), list) else []) if isinstance(p, dict)]
            if not isinstance(eq, str) or not eq or not js:
                continue
            tit = [p for p in js if p.get("lineupStatus") in ("Expected", "Confirmed") and p.get("position")]
            if not tit:
                continue
            est = "Confirmed" if all(p.get("lineupStatus") == "Confirmed" for p in tit) else "Expected"
            out[str(eq)] = {
                "gid": str(g.get("gameId") or ""), "est": est, "t": max((str(p.get("timestamp") or "") for p in js), default=""),
                "tit": [{"id": _id(p.get("personId")), "j": str(p.get("playerName") or ""), "pos": str(p.get("position"))} for p in tit][:5],
                "inact": [{"id": _id(p.get("personId")), "j": str(p.get("playerName") or "")} for p in js if p.get("rosterStatus") == "Inactive"],
            }
    return out


def _id(x):
    """Un id de jugador solo si es un entero o un texto corto (viene de afuera: una lista o un objeto romperían las búsquedas)."""
    return x if (isinstance(x, int) and not isinstance(x, bool)) or (isinstance(x, str) and 0 < len(x) < 20) else None


# --------------------------------------------------------------------------- armado y comparación
def _iso(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _de_iso(s):
    try:
        return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except (TypeError, ValueError):
        return None


def es_g_league(motivo):
    return str(motivo or "").strip().lower().startswith("g league")


class Identidad:
    """Quién es cada jugador del reporte: id NBA y, con los box scores guardados, si es titular o figura y cuántos partidos lleva afuera."""

    def __init__(self, plantel=None, extra=None):
        self.pl = plantel or cumple.Plantel()
        self.por_nombre = {}                                    # (equipo, clave) → id
        solo = {}                                               # clave → {ids}: para el que cambió de equipo (si el nombre es único)
        for pid, eq in self.pl.eq.items():
            k = clave_nombre(self.pl.nombre.get(pid))
            if k:
                self.por_nombre[(eq, k)] = pid
                solo.setdefault(k, set()).add(pid)
        for x in extra or []:                                   # [{id, j, eq}] de hoy.json o de los quintetos: lo más nuevo manda
            if not isinstance(x, dict) or not isinstance(x.get("j"), str) or not isinstance(x.get("eq"), str):
                continue
            k = clave_nombre(x.get("j"))
            if _id(x.get("id")) is not None and x.get("eq") and k:
                self.por_nombre[(x["eq"], k)] = x["id"]
                solo.setdefault(k, set()).add(x["id"])
        self.unico = {k: next(iter(ids)) for k, ids in solo.items() if len(ids) == 1}

    def datos(self, eq, nombre):
        k = clave_nombre(nombre)
        pid = self.por_nombre.get((eq, k), self.unico.get(k))
        if pid is None:
            return {"id": None}
        out = {"id": pid}
        pf = self.pl.perfil(pid)
        if pf:
            out.update({"min": round(pf["min"], 1), "pts": round(pf["pts"], 1), "tit": int(pf["min"] >= cumple.MIN_TITULAR),
                        "fig": int(pf["min"] >= cumple.MIN_TITULAR and pf["pts"] >= cumple.PTS_FIGURA),
                        "perdidos": sum(1 for d in self.pl.juegos.get(eq, ()) if d > pf["ultimo"])})
        return out


def armar(previo, reporte, quintetos, identidad, ahora, publicado=None, url=None, fuentes=None):
    """El lesiones.json nuevo. `previo` = el anterior (o None la primera vez); `reporte` = leer_pdf(...) o None si falló (se conserva lo
    anterior); `quintetos` = leer_quintetos(...) o None si falló. No modifica nada de lo que recibe.
    Novedades (`cambios`): solo se anotan si había un estado anterior con qué comparar (la primera lectura no inunda la lista), y nunca
    por los jugadores que están en la G League."""
    previo = previo_limpio(previo)
    t_ahora = _iso(ahora)
    nuevos = []
    out = {"v": 1, "generado_en": t_ahora}
    hay_previo = isinstance(previo.get("jugadores"), list) and isinstance(previo.get("reporte"), dict)
    if reporte:
        t_rep = publicado or t_ahora
        ant = {(x.get("dia"), x.get("eq"), x.get("k")): x for x in previo.get("jugadores") or [] if isinstance(x, dict)}
        # «primera»: el equipo manda su reporte de ese día por primera vez (antes figuraba «sin enviar» o ese día todavía no estaba en el
        # reporte). Ahí aparecen juntas las bajas largas, que no son noticia; un equipo que ya había mandado y suma un nombre, sí lo es.
        dias_antes = {x.get("dia") for x in ant.values()}
        faltaban = {(x.get("dia"), x.get("eq")) for x in previo.get("sin_enviar") or [] if isinstance(x, dict)}
        dias_antes |= {d for d, _ in faltaban}
        jugadores, vistos = [], set()
        for f in reporte["filas"]:
            k = clave_nombre(f["j"])
            clave = (f["dia"], f["eq"], k)
            if not k or clave in vistos:
                continue
            vistos.add(clave)
            x = {"j": f["j"], "k": k, "eq": f["eq"], "dia": f["dia"], "partido": f.get("partido"), "hora": f.get("hora"),
                 "est": f["est"], "motivo": f.get("motivo") or ""}
            x.update(identidad.datos(f["eq"], f["j"]))
            if es_g_league(x["motivo"]):
                x["gl"] = 1
            a = ant.get(clave)
            if a and a.get("est") == x["est"]:
                x["desde"], x["antes"] = a.get("desde") or t_rep, a.get("antes")
            else:
                x["desde"], x["antes"] = t_rep, (a.get("est") if a else None)
                # (los que arrastran una baja larga también entran: la página decide qué resalta con «primera» y «perdidos»)
                if hay_previo and not x.get("gl"):
                    nuevos.append({"t": t_rep, "rep": reporte["hora"], "tipo": "estado", "dia": x["dia"], "eq": x["eq"], "j": x["j"], "k": k,
                                   "id": x.get("id"), "de": x["antes"], "a": x["est"], "motivo": x["motivo"],
                                   "tit": x.get("tit", 0), "fig": x.get("fig", 0), "perdidos": x.get("perdidos"),
                                   "primera": int(not a and ((x["dia"], x["eq"]) in faltaban or x["dia"] not in dias_antes))})
            jugadores.append(x)
        # quien estaba y ya no figura, con su equipo todavía en el reporte para ese día: está disponible
        equipos_hoy = {(x["dia"], x["eq"]) for x in jugadores}
        for clave, a in ant.items():
            if clave in vistos or a.get("gl") or (clave[0], clave[1]) not in equipos_hoy or a.get("est") == "Available":
                continue
            nuevos.append({"t": t_rep, "rep": reporte["hora"], "tipo": "estado", "dia": a.get("dia"), "eq": a.get("eq"), "j": a.get("j"),
                           "k": a.get("k"), "id": a.get("id"), "de": a.get("est"), "a": FUERA, "motivo": a.get("motivo") or "",
                           "tit": a.get("tit", 0), "fig": a.get("fig", 0), "perdidos": a.get("perdidos"), "primera": 0})
        jugadores.sort(key=lambda x: (x["dia"], x.get("hora") or "", x.get("partido") or "", x["eq"], x["k"]))
        out["reporte"] = {"fecha": reporte["fecha"], "hora": reporte["hora"], "url": url, "publicado": t_rep}
        out["jugadores"] = jugadores
        out["sin_enviar"] = sorted(reporte.get("sin_enviar") or [], key=lambda x: (x["dia"], x["eq"]))
    else:
        out["reporte"] = previo.get("reporte")
        out["jugadores"] = previo.get("jugadores") or []
        out["sin_enviar"] = previo.get("sin_enviar") or []
    if quintetos is not None:
        qa = previo.get("quintetos") if isinstance(previo.get("quintetos"), dict) else {}
        for eq, q in sorted(quintetos.items()):
            antes = qa.get(eq) if isinstance(qa.get(eq), dict) else None
            mismo = antes and antes.get("gid") == q["gid"]
            if q["est"] == "Confirmed" and isinstance(previo.get("quintetos"), dict) and not (mismo and antes.get("est") == "Confirmed"):
                nuevos.append({"t": t_ahora, "tipo": "quinteto", "eq": eq, "gid": q["gid"], "quinteto": [p["j"] for p in q["tit"]]})
        out["quintetos"] = quintetos
    else:
        # no se pudieron leer: quedan los anteriores, salvo los de otro día (un quinteto de ayer no sirve para hoy)
        desde = (ahora.astimezone(ET) - dt.timedelta(hours=18)).strftime("%Y-%m-%d")
        qa = previo.get("quintetos") if isinstance(previo.get("quintetos"), dict) else {}
        out["quintetos"] = {eq: q for eq, q in qa.items() if isinstance(q, dict) and str(q.get("t") or "")[:10] >= desde}
    for c in nuevos:
        c["visto"] = t_ahora                       # cuándo se detectó (t es la hora del reporte, que puede ser anterior a lo ya avisado)
    limite = ahora - dt.timedelta(hours=HORAS_CAMBIOS)
    viejos = [c for c in previo.get("cambios") or [] if isinstance(c, dict) and (_de_iso(c.get("t")) or limite) > limite]
    nuevos.sort(key=lambda c: (-(c.get("fig") or 0), -(c.get("tit") or 0), c.get("eq") or "", c.get("k") or ""))
    todos = nuevos + viejos
    if len(todos) > MAX_CAMBIOS:
        # sobran: primero se van las más viejas de los envíos en bloque («primera» = 1, casi todas bajas largas), no las novedades de verdad
        sobran = len(todos) - MAX_CAMBIOS
        for i in range(len(todos) - 1, -1, -1):
            if sobran and todos[i].get("primera") == 1:
                del todos[i]
                sobran -= 1
    out["cambios"] = todos[:MAX_CAMBIOS]
    out["fuentes"] = fuentes or {}
    return out


def previo_limpio(p):
    """El lesiones.json anterior, solo con lo que tiene la forma esperada. Se baja del sitio en cada corrida: una entrada rara no
    debe trabar todas las lecturas siguientes (se descarta esa entrada y se sigue)."""
    if not isinstance(p, dict):
        return {}
    texto = lambda v: isinstance(v, str)                                               # noqa: E731
    uno = lambda v: 1 if v == 1 else 0                                                 # noqa: E731
    out = {"reporte": p.get("reporte") if isinstance(p.get("reporte"), dict) else None, "jugadores": None, "sin_enviar": [], "cambios": []}
    if isinstance(p.get("jugadores"), list):
        out["jugadores"] = []
        for x in p["jugadores"]:
            if isinstance(x, dict) and all(texto(x.get(c)) for c in ("j", "k", "eq", "dia", "est")):
                x = dict(x, id=_id(x.get("id")), motivo=x.get("motivo") if texto(x.get("motivo")) else "",
                         desde=x.get("desde") if texto(x.get("desde")) else None, antes=x.get("antes") if texto(x.get("antes")) else None)
                for c in ("tit", "fig", "gl"):
                    if c in x:
                        x[c] = uno(x[c])
                if "gl" in x and not x["gl"]:
                    del x["gl"]
                out["jugadores"].append(x)
    for x in p.get("sin_enviar") if isinstance(p.get("sin_enviar"), list) else []:
        if isinstance(x, dict) and texto(x.get("dia")) and texto(x.get("eq")):
            out["sin_enviar"].append({"dia": x["dia"], "eq": x["eq"]})
    for c in p.get("cambios") if isinstance(p.get("cambios"), list) else []:
        if isinstance(c, dict) and texto(c.get("t")) and c.get("tipo") in ("estado", "quinteto"):
            out["cambios"].append(c)
    if isinstance(p.get("quintetos"), dict):
        out["quintetos"] = {eq: q for eq, q in p["quintetos"].items() if isinstance(q, dict)}
    return out


# --------------------------------------------------------------------------- red
def bajar(url, timeout=25, intentos=2, tope=MAX_JSON):
    """(bytes, encabezados). Lanza la última excepción si no se pudo, o ValueError si pesa más que `tope`."""
    ultimo = None
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                datos = r.read(tope + 1)
                if len(datos) > tope:
                    raise ValueError(f"la respuesta pesa más de {tope} bytes")
                return datos, dict(r.headers)
        except Exception as e:  # noqa: BLE001
            ultimo = e
            if getattr(e, "code", None) in (403, 404) or isinstance(e, ValueError) or i == intentos - 1:
                break                              # ese archivo no existe (todavía) o no sirve: no tiene sentido insistir
            time.sleep(2 * (i + 1))
    raise ultimo


def franjas(ahora, n=FRANJAS_ATRAS):
    """Las últimas n+1 franjas de 15 minutos (hora del este), de la más nueva a la más vieja: [(fecha 'AAAA-MM-DD', 'HH_MMAM')]."""
    t = ahora.astimezone(ET).replace(second=0, microsecond=0)
    t -= dt.timedelta(minutes=t.minute % 15)
    return [((t - dt.timedelta(minutes=15 * i)).strftime("%Y-%m-%d"), (t - dt.timedelta(minutes=15 * i)).strftime("%I_%M%p")) for i in range(n + 1)]


def _publicado(encabezados):
    """Last-Modified → ISO UTC (cuándo subió la NBA ese PDF); None si no viene."""
    from email.utils import parsedate_to_datetime
    try:
        return _iso(parsedate_to_datetime(next(v for k, v in encabezados.items() if k.lower() == "last-modified")))
    except Exception:  # noqa: BLE001
        return None


def bajar_reporte(ahora, url_previa=None):
    """El PDF más nuevo que esté publicado → (reporte, url, publicado). None, url, None si el más nuevo es el que ya se había leído."""
    ultimo, limite = None, time.monotonic() + SEGUNDOS_REPORTE
    for fecha, hora in franjas(ahora):
        url = URL_PDF.format(fecha=fecha, hora=hora)
        if url == url_previa:
            return None, url, None
        if time.monotonic() > limite:
            raise RuntimeError(f"se acabó el tiempo buscando el reporte ({ultimo})")
        try:
            pdf, enc = bajar(url, timeout=12, intentos=1, tope=MAX_PDF)
        except Exception as e:  # noqa: BLE001
            if getattr(e, "code", None) in (403, 404):
                ultimo = e                         # esa franja no está publicada (todavía): se prueba la anterior
                continue
            raise                                  # el servidor no responde: probar franjas más viejas solo gastaría tiempo
        return leer_pdf(pdf), url, _publicado(enc)
    raise RuntimeError(f"ninguno de los últimos {FRANJAS_ATRAS + 1} reportes está publicado ({ultimo})")


def _leer(ruta_o_url):
    try:
        if re.match(r"https?://", ruta_o_url):
            return json.loads(bajar(ruta_o_url, timeout=20)[0].decode("utf-8"))
        with open(ruta_o_url, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:  # noqa: BLE001
        return None


def _leer_json(ruta):
    try:
        with open(ruta, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError, RecursionError):
        return None


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--salida", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "data"))
    ap.add_argument("--previo", help="lesiones.json anterior (ruta o URL). Por defecto, el de --salida.")
    ap.add_argument("--hoy", help="hoy.json del que salen los ids de los jugadores con líneas (ruta o URL). Por defecto, el de --salida.")
    ap.add_argument("--pdf", help="leer este PDF en vez de bajarlo")
    ap.add_argument("--quintetos", help="leer este archivo de quintetos en vez de bajarlo")
    ap.add_argument("--ahora", help="hora UTC a usar (AAAA-MM-DDTHH:MM:SSZ), para pruebas")
    a = ap.parse_args(argv)
    ahora = _de_iso(a.ahora) or dt.datetime.now(dt.timezone.utc)
    destino = os.path.join(a.salida, "lesiones.json")
    previo = _leer(a.previo) if a.previo else None
    if not isinstance(previo, dict):
        previo = _leer_json(destino)
    previo = previo_limpio(previo)
    fuentes, reporte, url, publicado = {}, None, None, None
    rep_previo = previo.get("reporte") or {}
    url_previa = rep_previo.get("url") if isinstance(rep_previo.get("url"), str) else None
    try:
        if a.pdf:
            with open(a.pdf, "rb") as fh:
                reporte, url = leer_pdf(fh.read()), None
        else:
            reporte, url, publicado = bajar_reporte(ahora, url_previa)
            # nunca para atrás: en la hora que se repite al terminar el horario de verano los nombres de archivo se repiten
            if reporte and publicado and isinstance(rep_previo.get("publicado"), str) and publicado < rep_previo["publicado"]:
                reporte, url, publicado = None, url_previa, None
        fuentes["reporte"] = "ok"
    except Exception as e:  # noqa: BLE001
        fuentes["reporte"] = f"no se pudo leer: {e}"[:200]
    fecha_et = ahora.astimezone(ET)
    if fecha_et.hour < 6:
        fecha_et -= dt.timedelta(days=1)             # de madrugada todavía se juegan (o recién terminaron) los partidos de ayer
    quintetos = None
    try:
        if a.quintetos:
            quintetos = leer_quintetos(_leer_json(a.quintetos))
        else:
            # un solo intento y corto: stats.nba.com a veces deja colgadas las conexiones que vienen de servidores
            crudo = bajar(URL_QUINTETOS.format(fecha=fecha_et.strftime("%Y%m%d")), timeout=12, intentos=1)[0]
            quintetos = leer_quintetos(json.loads(crudo.decode("utf-8")))
        fuentes["quintetos"] = "ok"
    except Exception as e:  # noqa: BLE001
        fuentes["quintetos"] = f"no se pudo leer: {e}"[:200]
    # quién es quién: box scores e historial guardados (titulares, partidos perdidos) + hoy.json y los quintetos (ids de hoy)
    try:
        plantel = cumple.cargar_plantel(a.salida, fecha_et.strftime("%Y-%m-%d"), _leer_json)
    except Exception as e:  # noqa: BLE001
        plantel, fuentes["plantel"] = None, f"no se pudo armar: {e}"[:200]          # sin titulares ni figuras, pero con el reporte
    extra = []
    hoy = (_leer(a.hoy) if a.hoy else None) or _leer_json(os.path.join(a.salida, "hoy.json"))
    hoy = hoy if isinstance(hoy, dict) else {}
    for g in hoy.get("grupos") if isinstance(hoy.get("grupos"), list) else []:
        if isinstance(g, dict):
            extra.append({"id": g.get("id"), "j": g.get("j"), "eq": g.get("eq")})
    for eq, q in (quintetos or {}).items():
        extra += [{"id": p.get("id"), "j": p.get("j"), "eq": eq} for p in q["tit"] + q["inact"]]
    extra = [x for x in extra if _id(x.get("id")) is not None]
    try:
        nuevo = armar(previo, reporte, quintetos, Identidad(plantel, extra), ahora, publicado=publicado, url=url or url_previa, fuentes=fuentes)
    except Exception as e:  # noqa: BLE001
        # algo de lo anterior (o del plantel) tenía una forma que no se previó: se arma de cero antes que quedarse sin lesiones
        fuentes["previo"] = f"se descartó: {e}"[:200]
        previo = {}
        nuevo = armar({}, reporte, quintetos, Identidad(None, extra), ahora, publicado=publicado, url=url, fuentes=fuentes)
    os.makedirs(a.salida, exist_ok=True)
    tmp = destino + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(nuevo, fh, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    os.replace(tmp, destino)
    rep = nuevo.get("reporte") or {}
    n_cambios = len(nuevo["cambios"]) - len([c for c in previo.get("cambios") or [] if c in nuevo["cambios"]])
    print(f"lesiones: reporte {rep.get('fecha')} {rep.get('hora')} ET ({'nuevo' if reporte else 'sin cambios o sin leer'}), "
          f"{len(nuevo['jugadores'])} jugadores, {len(nuevo['quintetos'])} quintetos, {n_cambios} novedades; fuentes: {fuentes}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
