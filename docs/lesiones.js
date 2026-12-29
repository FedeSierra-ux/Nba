/* «Lesiones al minuto»: lectura de data/lesiones.json, que scripts/lesiones.py regenera cada 15 minutos con el reporte oficial de lesiones
   de la NBA y los quintetos del día. Sirve para tres cosas: la lista de novedades del inicio (quién pasó a baja, quién apareció en duda,
   qué quinteto se confirmó), el estado de lesión más fresco que el de hoy.json en toda la página, y los avisos de Mi combinada.
   Funciones puras, sin DOM: se usan en el navegador (window.Lesiones) y en Node (module.exports) para las pruebas (tests/lesiones.test.js).

   El archivo viene de la red y lo arma otro programa: acá se valida TODO lo que llega (leer). Lo que no tiene la forma esperada se descarta
   sin romper; la página pinta siempre escapado lo que sale de acá.

   Formato de entrada (v = 1): {generado_en, reporte: {fecha, hora (del este), url, publicado} | null, jugadores: [{j, k, id, eq, dia, partido, hora,
   est, motivo, gl, desde, antes, min, pts, tit, fig, perdidos}], sin_enviar: [{dia, eq}], quintetos: {EQ: {gid, est, t, tit: [{id, j, pos}], inact}},
   cambios: [{t, tipo: 'estado', dia, eq, j, k, id, de, a, motivo, tit, fig, perdidos, primera} | {t, tipo: 'quinteto', eq, gid, quinteto: [nombres]}],
   fuentes: {reporte, quintetos}}. */
(function (root) {
  'use strict';

  /* Gravedad de un estado, de menor a mayor: nada < Probable < Day-To-Day < Questionable < Doubtful < Out. El estado oficial solo reemplaza al de
     hoy.json cuando es MÁS grave: nunca se baja la gravedad. */
  var ORDEN = ['Probable', 'Day-To-Day', 'Questionable', 'Doubtful', 'Out'];
  var FIRMES = ['Suspension', 'Suspended', 'Inactive'];               // hoy.json puede traerlos: valen como una baja
  var OFICIALES = ['Out', 'Doubtful', 'Questionable', 'Probable', 'Available'];   // los únicos estados que publica el reporte
  var FUERA = 'Fuera';                                                // «a» de un cambio: ya no figura en el reporte (está disponible)
  /* Las mismas palabras que usa la página para g.est (NbaUtil.ESTADOS, en app.js; tests/lesiones.test.js cuida que sigan iguales). */
  var ETIQUETAS = { 'Out': 'Baja', 'Doubtful': 'Dudoso', 'Questionable': 'Cuestionable', 'Probable': 'Probable', 'Day-To-Day': 'Día a día', 'Available': 'Disponible' };
  var AVISAN = ['Out', 'Doubtful', 'Questionable'];                   // una pata de la combinada con el jugador así lleva un aviso
  var AUSENTES = ['Out', 'Doubtful'];                                 // no entran en «Las 10 que más vienen saliendo» (como Top.AUSENCIAS)
  var VIEJO_MIN = 45;                                                 // el reporte sale cada 15 minutos: con más de 45 algo anda lento
  var LARGA = 3;                                                      // partidos seguidos afuera desde los que una baja ya no es noticia
  var TOPE = { jugadores: 1500, cambios: 400, texto: 160 };

  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  var lista = function (x) { return Array.isArray(x) ? x : []; };
  var obj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
  var txt = function (x, max) { return typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || TOPE.texto) : ''; };
  var cmpTxt = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };
  var ms = function (x) { var t = typeof x === 'string' && x ? Date.parse(x) : NaN; return isFinite(t) ? t : null; };
  /* Una fecha del archivo, siempre en el mismo formato (AAAA-MM-DDTHH:MM:SSZ): va a atributos, a claves y a localStorage. */
  var iso = function (x) { var t = ms(x); return t == null ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z'); };
  var leerEq = function (x) { return typeof x === 'string' && /^[A-Z]{2,4}$/.test(x) ? x : ''; };
  var leerDia = function (x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && ms(x + 'T12:00:00Z') != null ? x : ''; };
  var leerHora = function (x) { return typeof x === 'string' && /^\d{1,2}:\d{2}$/.test(x) ? x : ''; };
  var leerId = function (x) { return esN(x) && x > 0 && Math.floor(x) === x ? x : typeof x === 'string' && /^[1-9]\d{0,9}$/.test(x) ? +x : null; };
  var leerNum = function (x) { return esN(x) ? x : null; };
  var bandera = function (x) { return x === 1 || x === true ? 1 : 0; };
  var esOficial = function (e) { return OFICIALES.indexOf(e) >= 0; };

  /* Nombre sin tildes, mayúsculas, puntos, apóstrofes, guiones ni sufijos (Jr., III): la misma cuenta que clave_nombre de scripts/actualizar.py,
     que es con la que el script arma «k». «De'Aaron Fox» → «de aaron fox»; «Jaren Jackson Jr.» → «jaren jackson». */
  var SUFIJOS = Object.assign(Object.create(null), { jr: 1, sr: 1, ii: 1, iii: 1, iv: 1, v: 1 });   // sin prototipo: «constructor» no es un sufijo
  function clave(nombre) {
    var t = String(nombre == null ? '' : nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’`,\-]/g, ' ');
    return t.split(/\s+/).filter(function (w) { return w && !SUFIJOS[w]; }).join(' ');
  }
  /* Apellido para las listas cortas: «Michael Porter Jr.» → «Porter», «Collin Murray-Boyles» → «Murray-Boyles». */
  function apellido(nombre) {
    var t = String(nombre == null ? '' : nombre).trim().split(/\s+/).filter(Boolean);
    if (t.length > 1 && SUFIJOS[t[t.length - 1].toLowerCase().replace(/\./g, '')]) t.pop();
    return t.length > 1 ? t.slice(1).join(' ') : t[0] || '';
  }
  var sumarDia = function (f, n) { var d = new Date(f + 'T12:00:00Z'); if (isNaN(d.getTime())) return ''; d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  /* 0 = nada (sin estado, «Available», «Fuera»); 1 a 5 según ORDEN. Un estado desconocido de hoy.json vale como «día a día» (la página lo pinta
     como riesgo medio), así el reporte oficial solo lo pisa con algo claramente más grave. */
  function gravedad(est) {
    if (est == null || est === '' || est === 'Available' || est === FUERA) return 0;
    var i = ORDEN.indexOf(est);
    return i >= 0 ? i + 1 : FIRMES.indexOf(est) >= 0 ? ORDEN.length : typeof est === 'string' ? 2 : 0;
  }
  /* Etiqueta en español: «Baja», «Dudoso», «Cuestionable», «Probable», «Día a día», «Disponible». Lo desconocido se devuelve tal cual. */
  function etiqueta(est) { return ETIQUETAS.hasOwnProperty(est) ? ETIQUETAS[est] : est === FUERA ? 'Disponible' : txt(est, 40); }
  /* Nivel para el color, igual que NbaUtil.ESTADOS: baja y dudoso «alto», cuestionable y día a día «medio», probable «bajo», sin problema «ok». */
  function nivel(est) { var g = gravedad(est); return g >= 4 ? 'alto' : g >= 2 ? 'medio' : g === 1 ? 'bajo' : 'ok'; }
  var esGLeague = function (motivo) { return /^\s*g\s*league/i.test(String(motivo == null ? '' : motivo)); };
  /* Motivo sin el prefijo del reporte: «Injury/Illness - Left Ankle Sprain» → «Left Ankle Sprain». */
  function motivo(m) { return txt(m).replace(/^injury\s*\/\s*illness\s*[-–—:]\s*/i, '').replace(/^injury\s*\/\s*illness$/i, ''); }

  // ----------------------------------------------------------------- validar lo que llega
  function leerReporte(r) {
    if (!obj(r)) return null;
    var url = typeof r.url === 'string' && r.url.length < 300 && /^https:\/\/[a-z0-9.-]+\.nba\.com\/[^\s"'<>\\]*$/i.test(r.url) ? r.url : '';   // solo un enlace al sitio de la NBA
    return { fecha: leerDia(r.fecha), hora: leerHora(r.hora), url: url, publicado: iso(r.publicado) };
  }
  function leerJugador(x) {
    if (!obj(x)) return null;
    var j = txt(x.j, 60), eq = leerEq(x.eq), dia = leerDia(x.dia);
    if (!j || !eq || !dia || !esOficial(x.est)) return null;
    var mot = txt(x.motivo);
    return { j: j, k: clave(j), id: leerId(x.id), eq: eq, dia: dia, partido: txt(x.partido, 12), hora: leerHora(x.hora), est: x.est, motivo: mot,
      gl: bandera(x.gl) || (esGLeague(mot) ? 1 : 0), desde: iso(x.desde), antes: esOficial(x.antes) ? x.antes : null,
      min: leerNum(x.min), pts: leerNum(x.pts), tit: bandera(x.tit), fig: bandera(x.fig), perdidos: esN(x.perdidos) && x.perdidos >= 0 ? x.perdidos : null };
  }
  function leerCambio(x) {
    if (!obj(x) || ms(x.t) == null) return null;
    var eq = leerEq(x.eq), t = iso(x.t), visto = iso(x.visto) || t; if (!eq || !t) return null;
    if (x.tipo === 'quinteto') {
      var q = lista(x.quinteto).map(function (n) { return txt(n, 60); }).filter(Boolean).slice(0, 8), gid = txt(x.gid, 20);
      return q.length && gid ? { t: t, visto: visto, tipo: 'quinteto', eq: eq, gid: gid, quinteto: q } : null;
    }
    if (x.tipo !== 'estado') return null;
    var j = txt(x.j, 60), dia = leerDia(x.dia), a = x.a === FUERA || esOficial(x.a) ? x.a : null;
    if (!j || !dia || !a) return null;
    return { t: t, visto: visto, rep: leerHora(x.rep), tipo: 'estado', dia: dia, eq: eq, j: j, k: clave(j), id: leerId(x.id), de: esOficial(x.de) ? x.de : null, a: a,
      motivo: txt(x.motivo), tit: bandera(x.tit), fig: bandera(x.fig), perdidos: esN(x.perdidos) && x.perdidos >= 0 ? x.perdidos : null, primera: bandera(x.primera) };
  }
  function leerQuintetos(q) {
    var out = {};
    if (!obj(q)) return out;
    Object.keys(q).forEach(function (k) {
      var eq = leerEq(k), x = q[k];
      if (!eq || !obj(x)) return;
      var quien = function (y) { return obj(y) && txt(y.j, 60) ? { id: leerId(y.id), j: txt(y.j, 60), pos: txt(y.pos, 4) } : null; };
      var tit = lista(x.tit).map(quien).filter(Boolean).slice(0, 8);
      if (!tit.length) return;
      out[eq] = { gid: txt(x.gid, 20), est: x.est === 'Confirmed' ? 'Confirmed' : 'Expected', t: txt(x.t, 30), tit: tit, inact: lista(x.inact).map(quien).filter(Boolean).slice(0, 30) };
    });
    return out;
  }
  var LIMPIOS = new WeakSet();          // documentos que ya salieron de leer(): no se validan dos veces (y nada de afuera puede hacerse pasar por uno)
  /* Lo que haya en data/lesiones.json (cualquier cosa) → documento limpio, o null si no es un archivo de la versión 1. */
  function leer(x) {
    if (!obj(x)) return null;
    if (LIMPIOS.has(x)) return x;                                           // ya pasó por acá
    if (x.v !== 1) return null;
    var f = obj(x.fuentes) ? x.fuentes : {};
    var d = { v: 1, generado_en: iso(x.generado_en), reporte: leerReporte(x.reporte),
      jugadores: lista(x.jugadores).slice(0, TOPE.jugadores).map(leerJugador).filter(Boolean),
      sin_enviar: lista(x.sin_enviar).map(function (s) { return obj(s) && leerEq(s.eq) && leerDia(s.dia) ? { dia: s.dia, eq: s.eq } : null; }).filter(Boolean),
      quintetos: leerQuintetos(x.quintetos),
      cambios: lista(x.cambios).slice(0, TOPE.cambios).map(leerCambio).filter(Boolean),
      fuentes: { reporte: txt(f.reporte) || 'sin dato', quintetos: txt(f.quintetos) || 'sin dato' } };
    LIMPIOS.add(d);
    return d;
  }

  // ----------------------------------------------------------------- índice del día y estado oficial de un jugador
  /* Jugadores del reporte para el día `fecha` (el de hoy.json), por id y por equipo + nombre normalizado.
     → {fecha, hora (del reporte, del este), n, porId: Map, porNombre: Map, porEquipo: Map(eq → [entradas])}. Con cualquier otra cosa, un índice vacío. */
  function indice(doc, fecha) {
    var d = leer(doc), idx = { fecha: leerDia(fecha), hora: d && d.reporte ? d.reporte.hora : '', n: 0, porId: new Map(), porNombre: new Map(), porEquipo: new Map() };
    if (!d || !idx.fecha) return idx;
    d.jugadores.forEach(function (j) {
      if (j.dia !== idx.fecha) return;
      var kn = j.eq + '|' + j.k;
      if (idx.porNombre.has(kn)) return;                                   // una entrada por jugador y día
      idx.porNombre.set(kn, j); idx.n++;
      if (j.id != null && !idx.porId.has(j.id)) idx.porId.set(j.id, j);
      var l = idx.porEquipo.get(j.eq); if (l) l.push(j); else idx.porEquipo.set(j.eq, [j]);
    });
    return idx;
  }
  /* La entrada del reporte de un grupo de hoy.json o de una pata ({id, j, eq}): primero por id, si no por equipo y nombre. null si no figura. */
  function buscar(idx, x) {
    if (!idx || !idx.porId || !obj(x)) return null;
    var id = leerId(x.id), e = id != null ? idx.porId.get(id) : null;
    if (!e && typeof x.j === 'string' && typeof x.eq === 'string') e = idx.porNombre.get(x.eq + '|' + clave(x.j));
    return e || null;
  }
  /* La entrada que cuenta: ni «Available» ni lo de la G League cambian nada. */
  function oficial(idx, x) { var e = buscar(idx, x); return e && !e.gl && gravedad(e.est) > 0 ? e : null; }
  /* La entrada oficial solo si es MÁS grave que el estado de hoy.json (x.est); si no, null: manda hoy.json. */
  function manda(idx, x) { var e = oficial(idx, x); return e && gravedad(e.est) > gravedad(x.est) ? e : null; }
  /* Estado a mostrar de un grupo de hoy.json: {est, oficial (true si sale del reporte), entrada, hora}. */
  function estado(idx, x) {
    var e = manda(idx, x);
    return { est: e ? e.est : (x && x.est) || null, oficial: !!e, entrada: e, hora: e ? idx.hora : '' };
  }
  /* ¿El reporte lo da como baja o dudoso? (no entra en el top 10 del inicio). */
  function ausente(idx, x) { var e = oficial(idx, x); return !!e && AUSENTES.indexOf(e.est) >= 0; }
  /* La entrada oficial si una pata con ese jugador merece aviso (baja, dudoso o cuestionable); si no, null. */
  function avisoPata(idx, x) { var e = oficial(idx, x); return e && AVISAN.indexOf(e.est) >= 0 ? e : null; }

  // ----------------------------------------------------------------- novedades
  var claveCambio = function (c) { return c.tipo === 'quinteto' ? [c.t, 'quinteto', c.gid].join('|') : [c.t, 'estado', c.eq, c.k, c.a].join('|'); };
  /* Qué cambió, en español: «Dudoso → Baja», «Nuevo en el reporte: Cuestionable», «Ya no figura: disponible»,
     «Quinteto confirmado · BOS: Walsh, George, White, Tatum, Queta». */
  function textoCambio(c) {
    if (!c) return '';
    if (c.tipo === 'quinteto') return 'Quinteto confirmado · ' + c.eq + ': ' + c.quinteto.map(apellido).join(', ');
    if (c.a === FUERA) return 'Ya no figura: disponible';
    return c.de ? etiqueta(c.de) + ' → ' + etiqueta(c.a) : 'Nuevo en el reporte: ' + etiqueta(c.a);
  }
  /* Lista de novedades para la página, de la más nueva a la más vieja; dentro de la misma hora, primero las figuras, después los titulares,
     los jugadores con líneas hoy y los de Mi combinada.
     ctx: {fecha (día de hoy.json), equipos: {EQ: gid} de los partidos de hoy, lineas(c) → true si el jugador tiene líneas hoy, combinada(c) → true si está en Mi combinada}.
     → [{c (el cambio), tipo, t, ms, clave, dia: 'hoy' | 'manana', eq, gid (partido de hoy de ese equipo o null), gl, larga, fig, tit, lineas, comb, importante, txt, nivel}].
     Los quintetos de un mismo partido que se confirman a la misma hora van en UN ítem (si no, una tanda de ocho partidos tapa las lesiones):
     trae quintetos: [{eq, nombres, apellidos, txt}], la visita primero. Lo de otros días (ayer, pasado mañana) no entra. NO es importante: lo de la G League; un equipo que manda recién su reporte con una baja que ya lleva
     3 partidos o más; quien aparece en el reporte ya como disponible; y quien no es titular, no tiene líneas hoy y no está en la combinada.
     Un quinteto confirmado de un partido de hoy siempre es importante. */
  function novedades(doc, ctx) {
    var d = leer(doc), c0 = obj(ctx) ? ctx : {}, fecha = leerDia(c0.fecha), out = [];
    if (!d || !fecha) return out;
    var manana = sumarDia(fecha, 1), equipos = obj(c0.equipos) ? c0.equipos : {};
    var si = function (f, c) { try { return typeof f === 'function' && !!f(c); } catch (e) { return false; } };
    var gids = Object.create(null), orden = Object.keys(equipos), juntos = Object.create(null);   // sin prototipo: las claves vienen del archivo
    orden.forEach(function (k) { if (typeof equipos[k] === 'string') gids[equipos[k]] = 1; });
    d.cambios.forEach(function (c) {
      var x = { c: c, tipo: c.tipo, t: c.t, ms: ms(c.t), msVisto: ms(c.visto) || ms(c.t), clave: claveCambio(c), eq: c.eq, gid: typeof equipos[c.eq] === 'string' ? equipos[c.eq] : null,
        gl: false, larga: false, fig: false, tit: false, lineas: false, comb: false, txt: textoCambio(c) };
      if (c.tipo === 'quinteto') {
        if (!gids[c.gid]) return;                                          // el quinteto de un partido que no es de hoy
        var q = { eq: c.eq, nombres: c.quinteto, apellidos: c.quinteto.map(apellido), txt: x.txt }, ya = juntos[x.clave];
        if (ya) { if (!ya.quintetos.some(function (y) { return y.eq === q.eq; })) ya.quintetos.push(q); return; }
        juntos[x.clave] = x;
        x.dia = 'hoy'; x.gid = c.gid; x.importante = true; x.nivel = 'ok'; x.quintetos = [q];
      } else {
        x.dia = c.dia === fecha ? 'hoy' : c.dia === manana ? 'manana' : '';
        if (!x.dia) return;
        if (x.dia !== 'hoy') x.gid = null;                                 // «Ver líneas del partido» solo vale para los partidos de hoy
        x.gl = esGLeague(c.motivo); x.fig = c.fig === 1; x.tit = c.tit === 1 || x.fig;
        x.larga = c.primera === 1 && c.a === 'Out' && esN(c.perdidos) && c.perdidos >= LARGA;
        x.lineas = si(c0.lineas, c); x.comb = si(c0.combinada, c);
        x.importante = !x.gl && !x.larga && !(c.a === 'Available' && !c.de) && (x.tit || x.lineas || x.comb);
        x.nivel = nivel(c.a);
      }
      out.push(x);
    });
    var b = function (v) { return v ? 1 : 0; }, puesto = function (eq) { var i = orden.indexOf(eq); return i < 0 ? orden.length : i; };
    Object.keys(juntos).forEach(function (k) {
      var x = juntos[k];
      x.quintetos.sort(function (p, q) { return puesto(p.eq) - puesto(q.eq) || cmpTxt(p.eq, q.eq); });
      x.eq = x.quintetos[0].eq; x.txt = x.quintetos.map(function (q) { return q.txt; }).join(' · ');
    });
    return out.sort(function (p, q) {
      return q.ms - p.ms || b(q.tipo === 'estado') - b(p.tipo === 'estado') || b(q.fig) - b(p.fig) || b(q.tit) - b(p.tit) || b(q.lineas) - b(p.lineas) || b(q.comb) - b(p.comb) ||
        cmpTxt(p.eq, q.eq) || cmpTxt(p.c.k || '', q.c.k || '') || cmpTxt(p.clave, q.clave);
    });
  }
  /* El orden en que se muestran: primero los cambios de estado y después los quintetos, cada tanda como viene (lo más nuevo arriba).
     Así una tanda de quintetos confirmados (llegan todos juntos, media hora antes de los partidos) no tapa una baja de hace un rato. */
  function enOrden(items) {
    var l = lista(items).filter(function (x) { return !!x; });
    return l.filter(function (x) { return x.tipo === 'estado'; }).concat(l.filter(function (x) { return x.tipo !== 'estado'; }));
  }
  /* Las n que se ven sin desplegar la lista: las primeras de enOrden() (los quintetos entran si sobra lugar). */
  function primeras(items, n) { return enOrden(items).slice(0, esN(n) && n > 0 ? Math.floor(n) : 5); }
  /* Momento (ISO) de la novedad más nueva de una lista de novedades(), o null. */
  function ultima(items) {
    var m = null; lista(items).forEach(function (x) { if (x && esN(msVisto(x)) && (!m || msVisto(x) > msVisto(m))) m = x; });
    return m ? iso(new Date(msVisto(m)).toISOString()) : null;
  }
  /* Cuándo se DETECTÓ una novedad (`visto` del archivo). No es lo mismo que su hora (`t`): un cambio de estado lleva la hora en que la NBA
     publicó el reporte, que puede ser anterior a un quinteto ya avisado. Lo «ya visto» y lo «ya avisado» se llevan por esta hora. */
  function msVisto(x) { return x && esN(x.msVisto) ? x.msVisto : x ? x.ms : null; }
  /* Las novedades detectadas después de `desde` (ISO). Sin `desde` (o ilegible), todas. */
  function posteriores(items, desde) {
    var t = ms(desde);
    return lista(items).filter(function (x) { return x && esN(msVisto(x)) && (t == null || msVisto(x) > t); });
  }
  /* Título y texto de un aviso (toast, notificación del navegador, lector de pantalla) de una novedad. */
  function textoAviso(x, hora) {
    if (!x || !x.c) return { titulo: '', cuerpo: '' };
    var pie = 'Reporte oficial de la NBA' + (hora ? ' · ' + hora + ' ET' : '');
    if (x.tipo === 'quinteto') {
      var qs = lista(x.quintetos);
      return { titulo: (qs.length > 1 ? 'Quintetos confirmados · ' : 'Quinteto confirmado · ') + qs.map(function (q) { return q.eq; }).join(' y '),
        cuerpo: qs.map(function (q) { return q.eq + ': ' + q.apellidos.join(', '); }).join(' · ') };
    }
    var m = motivo(x.c.motivo);
    return { titulo: x.c.j + ' (' + x.eq + '): ' + x.txt, cuerpo: (m ? m + ' · ' : '') + pie };
  }

  // ----------------------------------------------------------------- frescura, quintetos y lesiones de un partido
  /* Qué tan fresco está lo leído: {fuente: 'ok' | 'error' | 'sin-reporte', viejo (el reporte tiene más de 45 minutos), atrasado (hace más de 45 minutos
     que el script no lo lee: ahí puede haber uno más nuevo), minLeido, minReporte, hora}. */
  function frescura(doc, ahora) {
    var d = leer(doc), t = esN(ahora) ? ahora : Date.now();
    if (!d) return { fuente: 'sin-reporte', viejo: false, atrasado: false, minLeido: null, minReporte: null, hora: '' };
    var min = function (x) { var m = ms(x); return m == null ? null : Math.max(0, Math.round((t - m) / 60000)); };
    var minLeido = min(d.generado_en), minReporte = d.reporte ? min(d.reporte.publicado) : null, edad = minReporte != null ? minReporte : minLeido;
    return { fuente: d.fuentes.reporte !== 'ok' ? 'error' : d.reporte ? 'ok' : 'sin-reporte', viejo: edad != null && edad > VIEJO_MIN, atrasado: minLeido != null && minLeido > VIEJO_MIN,
      minLeido: minLeido, minReporte: minReporte,
      hora: d.reporte ? d.reporte.hora : '' };
  }
  /* Quinteto de un equipo: {gid, confirmado, etiqueta: 'Confirmado' | 'Previsto', nombres, apellidos} o null. */
  function quinteto(doc, eq) {
    var d = leer(doc), q = d && typeof eq === 'string' && d.quintetos.hasOwnProperty(eq) ? d.quintetos[eq] : null;
    if (!q) return null;
    var nombres = q.tit.map(function (x) { return x.j; });
    return { gid: q.gid, confirmado: q.est === 'Confirmed', etiqueta: q.est === 'Confirmed' ? 'Confirmado' : 'Previsto', nombres: nombres, apellidos: nombres.map(apellido) };
  }
  /* Lesiones de un partido para su tarjeta: las de ESPN que trae hoy.json (les = {EQ: [{jugador, estado}]}) más lo que diga el reporte oficial del día
     para sus equipos (equipos = [visita, local]).
     El reporte suma a quien ESPN no tiene y pasa a «fuera» a quien ESPN daba en duda; nunca saca a nadie ni baja la gravedad.
     → {equipos: [{eq, fuera: [nombres], dudosos: [nombres]}], n, oficiales (cuántos cambió o sumó el reporte)}. */
  function lesionesPartido(les, idx, equipos) {
    var l0 = obj(les) ? les : {}, eqs = Object.keys(l0), out = [], n = 0, oficiales = 0;
    lista(equipos).forEach(function (eq) { if (typeof eq === 'string' && eq && eqs.indexOf(eq) < 0) eqs.push(eq); });   // un equipo sin lesionados en ESPN puede tenerlos en el reporte
    eqs.forEach(function (eq) {
      var filas = [], por = Object.create(null);
      lista(l0[eq]).forEach(function (i) {
        if (!obj(i) || typeof i.jugador !== 'string' || !i.jugador) return;
        var e = typeof i.estado === 'string' ? i.estado : '', g = /out|susp/i.test(e) ? 'fuera' : /day|quest|doubt/i.test(e) ? 'dudosos' : '';
        if (!g) return;
        var f = { nombre: i.jugador, g: g }; filas.push(f); por[clave(i.jugador)] = f;
      });
      lista(idx && idx.porEquipo ? idx.porEquipo.get(eq) : null).forEach(function (e) {
        if (e.gl) return;
        var g = e.est === 'Out' ? 'fuera' : e.est === 'Doubtful' || e.est === 'Questionable' ? 'dudosos' : '';
        if (!g) return;
        var f = por[e.k];
        if (!f) { f = { nombre: e.j, g: g }; filas.push(f); por[e.k] = f; oficiales++; }
        else if (g === 'fuera' && f.g !== 'fuera') { f.g = 'fuera'; oficiales++; }
      });
      var de = function (g) { return filas.filter(function (f) { return f.g === g; }).map(function (f) { return f.nombre; }); };
      var fuera = de('fuera'), dudosos = de('dudosos');
      n += fuera.length + dudosos.length;
      out.push({ eq: eq, fuera: fuera, dudosos: dudosos });
    });
    return { equipos: out, n: n, oficiales: oficiales };
  }
  /* Lo guardado en el navegador para los avisos (cualquier cosa) → {on, ultimo (ISO de la última novedad ya avisada) | null}. */
  function leerAvisos(x) { var o = obj(x) ? x : {}; return { on: o.on === true, ultimo: iso(o.ultimo) }; }

  var api = { ORDEN: ORDEN, OFICIALES: OFICIALES, ETIQUETAS: ETIQUETAS, AVISAN: AVISAN, AUSENTES: AUSENTES, FUERA: FUERA, VIEJO_MIN: VIEJO_MIN, LARGA: LARGA,
    clave: clave, apellido: apellido, sumarDia: sumarDia, gravedad: gravedad, etiqueta: etiqueta, nivel: nivel, motivo: motivo, esGLeague: esGLeague,
    leer: leer, indice: indice, buscar: buscar, oficial: oficial, manda: manda, estado: estado, ausente: ausente, avisoPata: avisoPata,
    novedades: novedades, enOrden: enOrden, primeras: primeras, textoCambio: textoCambio, claveCambio: claveCambio, ultima: ultima, posteriores: posteriores, textoAviso: textoAviso,
    frescura: frescura, quinteto: quinteto, lesionesPartido: lesionesPartido, leerAvisos: leerAvisos };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lesiones = api;
})(typeof window !== 'undefined' ? window : globalThis);
