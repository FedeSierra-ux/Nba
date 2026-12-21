/* NBA Semáforo — interfaz. Lee data/hoy.json (generado por scripts/actualizar.py).
   Cada «grupo» es un jugador + mercado con todas sus líneas «más de» (escalera).
   El primer bloque (NbaUtil) son funciones puras: formato es-AR, lectura de números con coma, etiquetas y
   reconstrucción de patas. Se prueban en Node (tests/app.test.js); el segundo bloque es la interfaz. */
var NbaUtil = (function () {
  'use strict';
  var nfLinea = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
  var nfCuota = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var nfP1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nfMonto = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, useGrouping: false });
  var esNum = function (x) { return x != null && x !== '' && isFinite(+x); };
  var fL = function (x) { return esNum(x) ? nfLinea.format(+x) : '—'; };
  var fC = function (x) { return esNum(x) ? nfCuota.format(+x) : '—'; };
  /* Porcentaje es-AR: «71%», y con un decimal por debajo de 10 % («8,3%»). */
  var fP = function (p) {
    if (!esNum(p)) return '—';
    p = +p; if (p === 0) return '0%';
    return (p < 0.1 ? nfP1.format(p * 100) : Math.round(p * 100)) + '%';
  };
  var fMonto = function (x) { return esNum(x) ? nfMonto.format(+x) : ''; };
  /* Moneyline: solo números (el dato viene de una API no oficial y va a innerHTML). */
  var fmtML = function (x) {
    if (!esNum(x)) return '—';
    x = Math.round(+x); return x > 0 ? '+' + x : x < 0 ? '−' + Math.abs(x) : '0';
  };

  /* Lee un número escrito a mano: «1,85», «1.85», «1500,5», «1.500,50». Con miles=true, «1.500» es mil quinientos.
     Devuelve NaN si no es un número. */
  function leerDecimal(txt, miles) {
    var s = String(txt == null ? '' : txt).trim().replace(/[\s  $@]/g, '');
    if (!s || !/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return NaN;
    var c = s.lastIndexOf(','), p = s.lastIndexOf('.');
    if (c >= 0 && p >= 0) {                                   // los dos: el último es el decimal
      var dec = c > p ? ',' : '.', mil = dec === ',' ? '.' : ',';
      var partes = s.split(dec); if (partes.length > 2) return NaN;
      if (!/^\d{1,3}([.,]\d{3})*$/.test(partes[0])) return NaN;
      s = partes[0].split(mil).join('') + '.' + partes[1];
    } else if (c >= 0) {
      if (s.split(',').length > 2) { if (miles && /^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, ''); else return NaN; }
      else s = s.replace(',', '.');
    } else if (p >= 0) {
      if (miles && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
      else if (s.split('.').length > 2) return NaN;
    }
    var v = parseFloat(s);
    return isFinite(v) ? v : NaN;
  }
  /* Cuota válida (1 < cuota < 1000) o null. */
  var leerCuota = function (txt) { var v = leerDecimal(txt, false); return v > 1 && v < 1000 ? Math.round(v * 1000) / 1000 : null; };
  /* Apuesta (≥ 0, dos decimales). */
  var leerMonto = function (txt) { var v = leerDecimal(txt, true); return v >= 0 ? Math.round(v * 100) / 100 : 0; };

  // ----------------------------------------------------------------- etiquetas (flags) cortas, sin duplicados, graves primero
  var CORTO = [
    [/^riesgo de blowout alto.*/, 'Blowout alto'],
    [/^riesgo de blowout medio.*/, 'Blowout medio'],
    [/^el modelo lo ve mucho más probable que la casa \((\d+%) vs (\d+%)\).*/, 'Modelo $1 vs casa $2'],
    [/^minutos inestables \((\d+) de (\d+).*/, 'Minutos inestables ($1/$2)'],
    [/^minutos justos \((.*)\)$/, 'Minutos justos ($1)'],
    [/^pocos minutos \((.*)\)$/, 'Pocos minutos ($1)'],
    [/^muestra chica \((\d+) partidos\)$/, 'Muestra chica ($1 PJ)'],
    [/^el sitio lo marca "no sugerir"$/, 'Sitio: no sugerir'],
    [/^cruce (\w+): el rival defiende bien.*/, 'Rival defiende bien ($1)'],
    [/^cruce (\w+): el rival defiende mal.*/, 'Rival defiende mal ($1)'],
    [/^modelo básico.*/, 'Modelo básico'],
    [/^sin cuota en Betano.*/, 'Sin cuota Betano'],
    [/^lesión: (.*)$/, '$1'],
    [/^back-to-back$/, 'Back-to-back'],
    [/^historial en contra$/, 'Historial en contra'],
    [/^los modelos discrepan$/, 'Modelos discrepan']
  ];
  var decimalAR = function (t) { return String(t).replace(/(\d)\.(\d)/g, '$1,$2'); };
  var corto = function (f) {
    for (var i = 0; i < CORTO.length; i++) if (CORTO[i][0].test(f)) return decimalAR(f.replace(CORTO[i][0], CORTO[i][1]));
    return decimalAR(f.charAt(0).toUpperCase() + f.slice(1));
  };
  /* Estados de lesión que vienen en inglés del reporte: se muestran en castellano («Questionable» → «Cuestionable»). */
  var ESTADO_ES = { 'Out': 'Baja', 'Questionable': 'Cuestionable', 'Doubtful': 'Dudoso', 'Probable': 'Probable', 'Day-To-Day': 'Día a día', 'Suspension': 'Suspendido', 'Suspended': 'Suspendido' };
  var estadoES = function (e) { return ESTADO_ES[e] || e; };
  var GRAVE = /blowout alto|back-to-back|pocos minutos|no sugerir|mucho más probable|^lesión: (?!Probable)/;
  /* g.est + banderas del grupo + banderas de la línea → [{txt, full, nivel: 'alerta'|'medio'}], graves primero, sin repetir. */
  function etiquetas(g, s) {
    var graves = [], leves = [], vistos = {};
    var poner = function (full, grave) {
      full = full.replace(/^lesión: (.+)$/, function (m, e) { return 'lesión: ' + estadoES(e); });
      var txt = corto(full); if (vistos[txt]) return; vistos[txt] = 1;
      (grave ? graves : leves).push({ txt: txt, full: decimalAR(full), nivel: grave ? 'alerta' : 'medio' });
    };
    if (g.est) poner('lesión: ' + g.est, g.est !== 'Probable');          // «Questionable» y «lesión: Questionable» quedan en una sola
    (g.fl || []).concat((s && s.fl) || []).forEach(function (f) { if (typeof f === 'string') poner(f, GRAVE.test(f)); });
    return graves.concat(leves);
  }

  // ----------------------------------------------------------------- patas de la combinada
  var gkey = function (g) { return g.id + '|' + g.m + '|' + (g.per || ''); };
  var cuotaDe = function (s) { return s && s.cu != null ? s.cu : null; };
  function nuevaPata(g, s, lado) {
    var k = gkey(g);
    if (lado === 'menos') {
      var m = g.menos || {};
      return { key: k + '|' + g.L + '|menos', gkey: k, id: g.id, j: g.j, eq: g.eq, riv: g.riv, loc: g.loc, gid: g.gid, m: g.m, mn: g.mn, L: g.L, lado: 'menos',
        cuota: m.cu || null, cuotaOrig: m.cu || null, fuente: m.cu ? 'Betano' : null, p: m.p, c: m.c || 'rojo', ju: m.ju, est: g.est, fl: (g.fl || []).slice() };
    }
    var cu = cuotaDe(s);
    return { key: k + '|' + s.L + '|mas', gkey: k, id: g.id, j: g.j, eq: g.eq, riv: g.riv, loc: g.loc, gid: g.gid, m: g.m, mn: g.mn, L: s.L, lado: 'mas',
      cuota: cu, cuotaOrig: cu, fuente: 'Betano', p: s.p, c: s.c, ju: s.ju, est: g.est, fl: (g.fl || []).concat(s.fl || []) };
  }
  /* Vuelve a armar una pata guardada con los datos de hoy (misma jugador, mercado, línea y lado).
     Conserva la cuota si el usuario la editó a mano. Devuelve null si la línea ya no existe o la pata es ilegible. */
  function refrescarPata(l, porClave) {
    if (!l || typeof l !== 'object' || typeof l.gkey !== 'string' || !esNum(l.L)) return null;
    var g = porClave.get(l.gkey); if (!g) return null;
    var n;
    if (l.lado === 'menos') { if (!g.menos || g.menos.L !== +l.L || g.L !== +l.L) return null; n = nuevaPata(g, null, 'menos'); }
    else if (l.lado === 'mas') {
      var s = (g.pasos || []).find(function (x) { return x.L === +l.L; }); if (!s) return null;
      n = nuevaPata(g, s, 'mas');
    } else return null;
    if (esNum(l.cuota) && +l.cuota > 1 && +l.cuota !== l.cuotaOrig) n.cuota = +l.cuota;   // cuota editada a mano: se respeta
    return n;
  }
  /* Cuota mínima: no se muestran líneas que paguen menos (la misma constante CUOTA_MIN de scripts/actualizar.py). */
  var CUOTA_MIN = 1.30;
  /* Línea recomendada de una escalera, igual que el script: la verde más alta, si no la amarilla más alta, si no la de mayor p. */
  function recLinea(pasos) {
    if (!pasos || !pasos.length) return null;
    var alta = function (a, b) { return b.L > a.L ? b : a; };
    for (var i = 0; i < 2; i++) {
      var col = i ? 'amarillo' : 'verde', cand = pasos.filter(function (s) { return s.c === col; });
      if (cand.length) return cand.reduce(alta).L;
    }
    return pasos.reduce(function (a, b) { return b.p > a.p ? b : a; }).L;
  }
  /* Saca de cada grupo las líneas con cuota de Betano menor a min (un hoy.json generado antes del filtro del script las trae),
     descarta los grupos que quedan sin líneas y recalcula la recomendada (rec). El «menos» con cuota baja también se saca.
     No modifica los grupos originales: devuelve copias de los que cambian. */
  function filtrarCuotaMin(grupos, min) {
    min = min == null ? CUOTA_MIN : min;
    var baja = function (x) { return !!x && x.cu != null && isFinite(+x.cu) && +x.cu < min; };
    var out = [];
    (Array.isArray(grupos) ? grupos : []).forEach(function (g) {
      if (!g || !Array.isArray(g.pasos)) return;
      var pasos = g.pasos.filter(function (s) { return s && typeof s === 'object' && !baja(s); });
      if (!pasos.length) return;
      if (pasos.length === g.pasos.length && !baja(g.menos)) { out.push(g); return; }
      var n = Object.assign({}, g, { pasos: pasos, rec: recLinea(pasos) });
      if (baja(g.menos)) n.menos = null;
      out.push(n);
    });
    return out;
  }
  /* Iniciales para la foto de reemplazo: «Shai Gilgeous-Alexander» → «SG», «Jaren Jackson Jr.» → «JJ». */
  function iniciales(nombre) {
    var w = String(nombre || '').trim().split(/\s+/).filter(function (x) { return x && !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(x); });
    if (!w.length) return '?';
    var ini = function (x) { var m = x.match(/[A-Za-zÀ-ÖØ-öø-ɏ0-9]/); return m ? m[0] : ''; };
    return (ini(w[0]) + (w.length > 1 ? ini(w[w.length - 1]) : '')).toUpperCase() || '?';
  }

  /* Línea recomendada por el semáforo (g.rec) o, si no está, la de mejor color y más alta. */
  var RANGO = { verde: 2, amarillo: 1, rojo: 0 };
  function recPaso(g) {
    var p = g.pasos || []; if (!p.length) return null;
    var r = p.find(function (s) { return s.L === g.rec; }); if (r) return r;
    var mejor = Math.max.apply(null, p.map(function (s) { return RANGO[s.c] || 0; }));
    return p.filter(function (s) { return (RANGO[s.c] || 0) === mejor; }).reduce(function (a, b) { return b.L > a.L ? b : a; });
  }

  // ----------------------------------------------------------------- contexto: splits de la temporada (tg)
  var mediana = function (a) {
    var s = a.slice().sort(function (x, y) { return x - y; }), n = s.length;
    return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
  };
  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  /* tg: [[valor, minutos, local 1|0, margen, b2b 1|0], …] (del más viejo al más nuevo) y la línea L.
     → {mediana (minutos), filas: [{id, nombre, n, prom, k (partidos que superó L), sup (k / n)}]}.
     Margen null o minutos null: ese partido no entra en los splits que los necesitan. */
  function splits(tg, L) {
    var filas = (Array.isArray(tg) ? tg : []).filter(function (r) { return Array.isArray(r) && esN(r[0]); });
    var med = mediana(filas.map(function (r) { return r[1]; }).filter(esN));
    var defs = [
      ['todos', 'Toda la temporada', function () { return true; }],
      ['local', 'Local', function (r) { return r[2] === 1; }],
      ['visitante', 'Visitante', function (r) { return r[2] === 0; }],
      ['paliza', 'Paliza (margen ≥ 15)', function (r) { return esN(r[3]) && Math.abs(r[3]) >= 15; }],
      ['parejo', 'Partido parejo (margen ≤ 8)', function (r) { return esN(r[3]) && Math.abs(r[3]) <= 8; }],
      ['b2b', 'Back-to-back', function (r) { return r[4] === 1; }],
      ['minutos', 'Minutos normales', function (r) { return med != null && esN(r[1]) && r[1] >= 0.85 * med; }]
    ];
    return { mediana: med, filas: defs.map(function (d) {
      var x = filas.filter(d[2]), n = x.length, k = x.filter(function (r) { return r[0] > L; }).length;
      return { id: d[0], nombre: d[1], n: n, k: k, prom: n ? x.reduce(function (a, r) { return a + r[0]; }, 0) / n : null, sup: n ? k / n : null };
    }) };
  }
  /* Qué situaciones aplican HOY al grupo g en el partido p: local/visitante, back-to-back y riesgo alto de paliza. */
  function contextoHoy(g, p) {
    var hoy = {}; hoy[g.loc ? 'local' : 'visitante'] = true;
    var d = p && p.descanso && p.descanso[g.eq];
    if (d && d.b2b) hoy.b2b = true;
    if (p && p.p_blowout != null && +p.p_blowout >= 0.45) hoy.paliza = true;
    return hoy;
  }

  // ----------------------------------------------------------------- armá tu combinada
  var TIPOS = { pts: ['pts'], reb: ['reb'], ast: ['ast'], combos: ['pra', 'pr', 'pa', 'ra'] };
  /* Tipo de mercado del grupo: 'pts' | 'reb' | 'ast' | 'combos' | 'otros' (los de un período van a «otros»). */
  function tipoMercado(g) {
    if (g.per) return 'otros';
    for (var t in TIPOS) if (TIPOS[t].indexOf(g.m) >= 0) return t;
    return 'otros';
  }
  /* Combinada a medida con el optimizador de las sugeridas (Sug = window.Sugeridas).
     op: {T, n, pmin, colores:[…], porJuego, tipos:[…], excluidos:{id:true}}; grupos: solo partidos que no empezaron.
     → {legs:[{g, s, cu}], nivel} o {error: 'pocas' | 'cuota', jugadores, maxCuota, nivel}. */
  function armarCombinada(grupos, op, Sug) {
    var nivel = { id: 'propia', nombre: 'A tu medida', T: op.T, colores: op.colores.slice(), pmin: op.pmin, cmin: CUOTA_MIN, porJuego: op.porJuego, porMercado: op.n };
    var gs = grupos.filter(function (g) { return op.tipos.indexOf(tipoMercado(g)) >= 0; });
    var pool = Sug.candidatas(gs, nivel, op.excluidos || {});
    var jug = {}; pool.forEach(function (x) { jug[x.g.id] = 1; });
    // la cuota más alta alcanzable respetando las reglas (voraz por cuota): sirve para explicar por qué no se puede
    var orden = pool.slice().sort(function (a, b) { return b.lc - a.lc; }), elegidas = [], porJ = {}, usados = {};
    for (var i = 0; i < orden.length && elegidas.length < op.n; i++) {
      var x = orden[i]; if (usados[x.g.id] || (porJ[x.g.gid] || 0) >= op.porJuego) continue;
      usados[x.g.id] = 1; porJ[x.g.gid] = (porJ[x.g.gid] || 0) + 1; elegidas.push(x);
    }
    var maxCuota = elegidas.reduce(function (a, x) { return a * x.cu; }, 1);
    var base = { nivel: nivel, jugadores: Object.keys(jug).length, alcanza: elegidas.length, maxCuota: elegidas.length === op.n ? maxCuota : null, candidatas: pool.length };
    if (elegidas.length < op.n) return Object.assign({ error: 'pocas' }, base);
    var legs = Sug.optimizar(pool, op.n, nivel);
    if (!legs) return Object.assign({ error: 'cuota' }, base);
    return Object.assign({ legs: legs.map(function (x) { return { g: x.g, s: x.s, cu: x.cu }; }) }, base);
  }

  // ----------------------------------------------------------------- v0.8: líneas que mejoran por las bajas
  /* Cada grupo puede traer «bj» = {v, min, sin:[ausentes], t}: cuánto sube (v > 0) la proyección del jugador, en la unidad del mercado,
     porque faltan esos compañeros (dato de LudoProps; la probabilidad del modelo ya lo incluye). Solo mercados principales, sin períodos. */
  var MERC_BAJAS = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra'];
  var BAJA_REL_MIN = 0.04, BAJA_P_MIN = 0.55;
  /* La línea que se muestra de un grupo: la de «mejor valor» si existe, si no la recomendada. */
  function lineaBaja(g) {
    var L = g.mejor && esN(g.mejor.valor) ? g.mejor.valor : null;
    var s = L != null && Array.isArray(g.pasos) ? g.pasos.find(function (x) { return x.L === L; }) : null;
    return s || (Array.isArray(g.pasos) && g.pasos.length ? recPaso(g) : null);
  }
  /* → [{g, s, bj, rel, sin}] ordenado por cuánto sube la proyección (relativo a la línea) y luego por ventaja; una fila por jugador
     (su mercado con más subida). op: {minRel, pmin, limite, excluir(g) → true para saltear (partido empezado, etc.)}. */
  function beneficiadosBajas(grupos, op) {
    op = op || {};
    var minRel = esN(op.minRel) ? op.minRel : BAJA_REL_MIN, pmin = esN(op.pmin) ? op.pmin : BAJA_P_MIN, mejor = new Map();
    (Array.isArray(grupos) ? grupos : []).forEach(function (g) {
      if (!g || g.per || MERC_BAJAS.indexOf(g.m) < 0 || !g.bj || !esN(g.bj.v) || g.bj.v <= 0 || !Array.isArray(g.bj.sin) || !g.bj.sin.length) return;
      if (!esN(g.L) || (g.est && g.est !== 'Probable') || (op.excluir && op.excluir(g))) return;
      var rel = g.bj.v / Math.max(g.L, 1); if (rel < minRel) return;
      var s = lineaBaja(g);
      if (!s || !esN(s.p) || s.p < pmin || (s.c !== 'verde' && s.c !== 'amarillo') || !esNum(s.cu) || s.cu < CUOTA_MIN) return;
      var prev = mejor.get(g.id);
      if (!prev || rel > prev.rel) mejor.set(g.id, { g: g, s: s, bj: g.bj, rel: rel, sin: g.bj.sin });
    });
    var edge = function (x) { return esN(x.s.edge) ? x.s.edge : -1; };
    var out = Array.from(mejor.values()).sort(function (a, b) { return b.rel - a.rel || edge(b) - edge(a) || a.g.id - b.g.id; });
    return op.limite ? out.slice(0, op.limite) : out;
  }
  var fSigno = function (x) { return esNum(x) ? (+x > 0 ? '+' : +x < 0 ? '−' : '') + fL(Math.abs(+x)) : '—'; };

  // ----------------------------------------------------------------- v0.7: tasas de acierto por ventana (estilo props.cash)
  /* Ventanas: últimos 5, 10 y 20, esta temporada y los 50 del registro (las mismas claves que pasos[].h y pasos[].n). */
  var VENTANAS = [
    { id: 'l5', corto: 'L5', largo: 'Últimos 5' }, { id: 'l10', corto: 'L10', largo: 'Últimos 10' }, { id: 'l20', corto: 'L20', largo: 'Últimos 20' },
    { id: 't', corto: 'Temp', largo: 'Temporada' }, { id: 'u50', corto: 'Últ. 50', largo: 'Últimos 50' }
  ];
  var VENT_ID = VENTANAS.map(function (v) { return v.id; });
  var esVentana = function (v) { return VENT_ID.indexOf(v) >= 0; };
  /* Ventana guardada por una versión anterior («r10», «rt») o basura → una de VENTANAS. */
  var leerVentana = function (v) { return esVentana(v) ? v : v === 'rt' ? 't' : 'l10'; };
  /* Filas válidas del registro tg (del más viejo al más nuevo): [valor, min, local, margen, b2b, fecha, rival, temporada]. */
  var filasTg = function (tg) { return (Array.isArray(tg) ? tg : []).filter(function (r) { return Array.isArray(r) && esN(r[0]); }); };
  /* Partidos de una ventana: los últimos N o los de esta temporada (r[7] === 1). */
  function filasVentana(tg, v) {
    var f = filasTg(tg);
    if (v === 't') return f.filter(function (r) { return r[7] === 1; });
    var n = { l5: 5, l10: 10, l20: 20, u50: 50 }[v] || f.length;
    return f.slice(Math.max(0, f.length - n));
  }
  /* Acierto de la línea L en cada ventana del registro: {l5: {k, n, p}, …}; p = null sin partidos. «Superar» = valor > L. */
  function aciertos(tg, L) {
    var out = {};
    VENT_ID.forEach(function (v) {
      var x = filasVentana(tg, v), k = x.filter(function (r) { return r[0] > L; }).length;
      out[v] = { k: k, n: x.length, p: x.length ? k / x.length : null };
    });
    return out;
  }
  /* Lo mismo, desde lo que publica el script en cada paso (h = tasa, n = partidos): sirve para los mercados sin registro. */
  function aciertosPaso(s) {
    var h = (s && s.h) || {}, n = (s && s.n) || {}, out = {};
    VENT_ID.forEach(function (v) {
      var p = esN(h[v]) ? h[v] : null, m = esN(n[v]) ? n[v] : 0;
      out[v] = { k: p == null ? 0 : Math.round(p * m), n: p == null ? 0 : m, p: p };
    });
    return out;
  }
  /* Ventana inicial del gráfico del jugador: la temporada si ya jugó 10 partidos o más; si no, los últimos 20. */
  var ventanaGrafico = function (tg) { return filasVentana(tg, 't').length >= 10 ? 't' : 'l20'; };
  /* Escala de color de una tasa de acierto: ≥ 70 % alto, 55–70 % medio, 45–55 % neutro, < 45 % bajo. */
  var nivelAcierto = function (p) { return !esN(p) ? 'nulo' : p >= 0.70 ? 'alto' : p >= 0.55 ? 'medio' : p >= 0.45 ? 'neutro' : 'bajo'; };
  /* Insignias de una línea según g.mejor: ['segura', 'valor', 'rec'] (en ese orden). */
  function insignias(g, L) {
    var m = (g && g.mejor) || {}, out = [];
    if (m.segura === L) out.push('segura');
    if (m.valor != null && m.valor === L) out.push('valor');
    if (m.rec === L) out.push('rec');
    return out;
  }
  var INSIGNIA = { segura: 'Más segura', valor: 'Mejor valor', rec: 'Recomendada' };
  /* Ventaja (p − pi) en puntos porcentuales con signo y un decimal: «+3,2», «−1,5», «0,0». */
  var fEdge = function (e) {
    if (!esNum(e)) return '—';
    var x = Math.round(+e * 1000) / 10;
    return (x > 0 ? '+' : x < 0 ? '−' : '') + nfP1.format(Math.abs(x));
  };
  /* Valor esperado por unidad apostada en %: «+12%», «−9%». */
  var fEv = function (ev) {
    if (!esNum(ev)) return '—';
    var x = Math.round(+ev * 100);
    return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x) + '%';
  };
  /* Honestidad de la lista. Los mercados sin registro tg (todos menos pts/reb/ast/pra/pr/pa/ra) solo traen sus últimos ~20 partidos:
     sus tasas y su ventaja son más ruidosas («historial corto»). Una ventaja de más de 15 puntos casi siempre es ruido de pocos partidos,
     una lesión o una cuota mal cargada: se marca «revisá». */
  var VENTAJA_ALTA = 0.15;
  var historialCompleto = function (g) { return filasTg(g && g.tg).length > 0; };
  var ventajaAlta = function (e) { return esN(e) && e > VENTAJA_ALTA; };
  /* Partidos en los que se basan las tasas de un paso: el mayor n publicado (en un mercado sin registro, ≈ 20). */
  var partidosPaso = function (s) { var n = (s && s.n) || {}; return VENT_ID.reduce(function (a, v) { return esN(n[v]) && n[v] > a ? n[v] : a; }, 0); };
  /* Orden de la lista de Líneas: ventaja, modelo, acierto (de la ventana elegida), cuota o minutos; de mayor a menor.
     lista = [{g, s}]. Desempate: modelo, después nombre. No modifica la lista. */
  var ORDENES = ['edge', 'p', 'hit', 'cuota', 'min'];
  function ordenarLista(lista, orden, ventana) {
    var v = leerVentana(ventana);
    var num = function (x) { return esN(x) ? x : -Infinity; };
    var key = {
      edge: function (x) { return num(x.s.edge); },
      p: function (x) { return num(x.s.p); },
      hit: function (x) { var h = x.s.h && x.s.h[v], n = x.s.n && x.s.n[v]; return esN(h) ? h + (esN(n) ? n : 0) * 1e-6 : -Infinity; },
      cuota: function (x) { return num(cuotaDe(x.s)); },
      min: function (x) { return num(x.g.min); }
    }[orden] || function (x) { return num(x.s.edge); };
    return lista.map(function (x, i) { return { x: x, k: key(x), i: i }; }).sort(function (a, b) {
      return b.k - a.k || num(b.x.s.p) - num(a.x.s.p) || String(a.x.g.j).localeCompare(String(b.x.g.j), 'es') || a.i - b.i;
    }).map(function (o) { return o.x; });
  }
  /* Promedio, mediana y máximo de una lista de valores (los de la temporada en la página del jugador). */
  function resumenValores(vals) {
    var v = (vals || []).filter(esN);
    if (!v.length) return { n: 0, prom: null, med: null, max: null };
    return { n: v.length, prom: v.reduce(function (a, x) { return a + x; }, 0) / v.length, med: mediana(v), max: Math.max.apply(null, v) };
  }
  /* Rótulos del eje del gráfico: con barras angostas se muestra uno cada k, contando desde el más reciente (que siempre se ve). */
  var pasoRotulos = function (ancho, minimo) { return Math.max(1, Math.ceil((minimo || 30) / Math.max(1, ancho))); };

  // ----------------------------------------------------------------- v0.7: página del jugador (#/jugador/<id>?m=…&L=…)
  var MERC_ORDEN = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra'];
  /* Grupos de un jugador en orden de pestañas: puntos, rebotes, asistencias y combos primero; después el resto por nombre. */
  function ordenarMercados(gs) {
    var rango = function (g) { var i = MERC_ORDEN.indexOf(g.m); return g.per ? 100 : i >= 0 ? i : 50; };
    return (gs || []).slice().sort(function (a, b) { return rango(a) - rango(b) || String(a.mn).localeCompare(String(b.mn), 'es') || String(a.per || '').localeCompare(String(b.per || '')); });
  }
  /* Dirección de la página de un jugador. */
  function hrefJugador(id, m, per, L) {
    var q = [];
    if (m) q.push('m=' + encodeURIComponent(m));
    if (per) q.push('per=' + encodeURIComponent(per));
    if (esNum(L)) q.push('L=' + (+L));
    return '#/jugador/' + encodeURIComponent(id) + (q.length ? '?' + q.join('&') : '');
  }
  /* «123?m=pts&L=17.5» (lo que sigue a «#/jugador/») → {id, m, per, L} o null. */
  function leerRutaJugador(resto) {
    var s = String(resto || ''), i = s.indexOf('?'), id = decodeURIComponent(i < 0 ? s : s.slice(0, i));
    if (!/^\d{1,10}$/.test(id)) return null;
    var q = new URLSearchParams(i < 0 ? '' : s.slice(i + 1)), L = q.get('L');
    return { id: +id, m: q.get('m') || '', per: q.get('per') || '', L: L != null && L !== '' && isFinite(+L) ? +L : null };
  }
  /* Línea elegida al abrir un mercado: la pedida (si existe), si no la principal de Betano (g.L), si no la recomendada. */
  function lineaInicial(g, L) {
    var p = (g && g.pasos) || [];
    var hay = function (x) { return x != null && p.some(function (s) { return s.L === x; }); };
    if (hay(L)) return L;
    if (hay(g.L)) return g.L;
    var r = recPaso(g); return r ? r.L : null;
  }

  /* ¿El archivo remoto ({generado_en}: version.json u hoy.json) es de una corrida más nueva (más de 1 minuto) que la que está abierta? */
  function esMasNuevo(actual, remoto) {
    return !!(remoto && remoto.generado_en && actual && new Date(remoto.generado_en).getTime() > new Date(actual).getTime() + 60e3);
  }

  return { fL: fL, fC: fC, fP: fP, fMonto: fMonto, fmtML: fmtML, leerDecimal: leerDecimal, leerCuota: leerCuota, leerMonto: leerMonto,
    corto: corto, estadoES: estadoES, etiquetas: etiquetas, gkey: gkey, cuotaDe: cuotaDe, nuevaPata: nuevaPata, refrescarPata: refrescarPata, recPaso: recPaso, RANGO: RANGO,
    splits: splits, contextoHoy: contextoHoy, tipoMercado: tipoMercado, armarCombinada: armarCombinada,
    CUOTA_MIN: CUOTA_MIN, recLinea: recLinea, filtrarCuotaMin: filtrarCuotaMin, iniciales: iniciales,
    VENTANAS: VENTANAS, esVentana: esVentana, leerVentana: leerVentana, filasTg: filasTg, filasVentana: filasVentana, aciertos: aciertos, aciertosPaso: aciertosPaso,
    ventanaGrafico: ventanaGrafico, nivelAcierto: nivelAcierto, insignias: insignias, INSIGNIA: INSIGNIA, fEdge: fEdge, fEv: fEv,
    VENTAJA_ALTA: VENTAJA_ALTA, historialCompleto: historialCompleto, ventajaAlta: ventajaAlta, partidosPaso: partidosPaso,
    ORDENES: ORDENES, ordenarLista: ordenarLista, resumenValores: resumenValores, pasoRotulos: pasoRotulos,
    esMasNuevo: esMasNuevo, ordenarMercados: ordenarMercados, hrefJugador: hrefJugador, leerRutaJugador: leerRutaJugador, lineaInicial: lineaInicial,
    beneficiadosBajas: beneficiadosBajas, lineaBaja: lineaBaja, fSigno: fSigno, MERC_BAJAS: MERC_BAJAS };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NbaUtil;

(function (U) {
  'use strict';
  if (typeof document === 'undefined') return;                     // en Node solo se usan las funciones puras
  var $ = function (s, r) { return (r || document).querySelector(s); };
  // Si falta un elemento (por ejemplo, HTML de otra versión en caché) no se rompe la página.
  var NULO = { set innerHTML(v) {}, set textContent(v) {}, set hidden(v) {}, set value(v) {}, set open(v) {}, addEventListener: function () {}, setAttribute: function () {},
    removeAttribute: function () {}, querySelector: function () { return null; }, scrollIntoView: function () {}, focus: function () {},
    classList: { toggle: function () {}, contains: function () { return false; }, add: function () {}, remove: function () {} } };
  var $$ = function (s) { return $(s) || NULO; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fL = U.fL, fC = U.fC, fP = U.fP, gkey = U.gkey, cuotaDe = U.cuotaDe, RANGO = U.RANGO;
  var nfDin = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  var COLORES = ['verde', 'amarillo', 'rojo'];
  var color = function (c) { return COLORES.indexOf(c) >= 0 ? c : 'rojo'; };
  var LADO = { mas: 'Más de', menos: 'Menos de' };
  var CLAVE_TICKET = 'nba_semaforo_ticket_v2', CLAVE_GUARDADAS = 'nba_semaforo_guardadas_v2', CLAVE_NOMBRES = 'nba_semaforo_nombres_v1', CLAVE_ACIERTO = 'nba_semaforo_acierto_v1';
  /* Columna de acierto de Líneas: una de las ventanas de U.VENTANAS (L5, L10, L20, Temp, Últ. 50). La 0.6 guardaba «r10»/«rt». */
  var VENT = {}; U.VENTANAS.forEach(function (v) { VENT[v.id] = v; });
  /* Fotos: CDN público de la NBA (los ids de jugador son los person id de la NBA). Si no cargan, se ven las iniciales. */
  var FOTO = function (id) { return 'https://cdn.nba.com/headshots/nba/latest/260x190/' + id + '.png'; };
  var PAGINA = 30;
  var PRINCIPALES = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra'];
  /* Chips de mercado. «Principales» (por defecto) = puntos, rebotes, asistencias y combos: los mercados con registro de toda
     la temporada y los últimos 50 (tg), y los que más se apuestan. Los demás solo traen ~20 partidos y sus ventajas son ruidosas. */
  var GRUPOS = { principales: PRINCIPALES, pts: ['pts'], reb: ['reb'], ast: ['ast'], combos: ['pra', 'pr', 'pa', 'ra'] };
  var MERCADOS_FUERA = ['oreb', 'dreb'];          // Betano no los ofrece: no se listan aunque un hoy.json viejo los traiga
  var ESTADO = { 2: 'En juego', 3: 'Final' };

  var S = {
    data: null, grupos: [], porClave: new Map(), empezado: new Map(), partido: '', grupo: 'principales', colores: new Set(['verde', 'amarillo']),
    minP: 0.60, q: '', mercado: '', orden: 'edge', soloCompleto: false, menos: false,
    mostrar: PAGINA, ticket: [], guardadas: [], stake: 1000, lista: [], pos: new Map(), pintadas: new Set(), notaTicket: '',
    // secciones: vista visible, última vista principal (no «combinada»), scroll por vista y qué falta pintar
    vista: '', ultimaPrincipal: 'partidos', scroll: {}, sucio: { filtro: true }, hecho: {},
    porId: new Map(), porGid: new Map(), porJugador: new Map(), nombres: {},
    acierto: 'l10', sinFoto: new Set(),
    // página del jugador: ruta pedida ({id, m, per, L}), dirección actual (cambia sin historial al elegir mercado o línea),
    // pestaña desde la que se abrió y cuántas navegaciones internas hubo (para que «Volver» use el historial)
    jugador: null, hashJugador: '', origenJugador: 'lineas', saltos: 0
  };

  // ----------------------------------------------------------------- almacenamiento (puede fallar: modo privado, datos corruptos)
  function leer(k, def) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin persistencia */ } }
  var lista = function (x) { return Array.isArray(x) ? x : []; };
  var guardarTicket = function () { guardar(CLAVE_TICKET, { fecha: S.data.fecha, legs: S.ticket, stake: S.stake }); };

  // ----------------------------------------------------------------- utilidades
  var FMT_HORA = null;        // Intl.DateTimeFormat cuesta ~0,3 ms por instancia: se crea una sola vez (se llama una vez por partido y por fila)
  function hora(utc) {
    try {
      if (!FMT_HORA) FMT_HORA = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
      return FMT_HORA.format(new Date(utc));
    }
    catch (e) { return ''; }
  }
  function hace(iso) {
    var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (isNaN(m)) return '';
    if (m < 1) return 'recién'; if (m < 60) return 'hace ' + m + ' min';
    var h = Math.floor(m / 60); return h < 24 ? 'hace ' + h + ' h' : 'hace ' + Math.floor(h / 24) + ' d';
  }
  var diaMes = function (f) { return String(f || '').split('-').reverse().slice(0, 2).join('/'); };
  var LECTURA = { pts: 'puntos', reb: 'rebotes', ast: 'asistencias', pra: 'pts + reb + asist', pr: 'pts + rebotes', pa: 'pts + asistencias',
    ra: 'reb + asistencias', fg3m: 'triples', fg3a: 'triples intentados', fgm: 'tiros de campo', fga: 'tiros de campo intentados',
    fg2m: 'dobles', fg2a: 'dobles intentados', ftm: 'libres', fta: 'libres intentados', stl: 'robos', blk: 'tapas', tov: 'pérdidas', pf: 'faltas' };
  var lectura = function (x) { return LECTURA[x.m] || String(x.mn || '').toLowerCase(); };
  var estadoDe = function (gid) { return S.empezado.get(gid) || 0; };
  var badgeEstado = function (e) { return e ? '<span class="estado-badge ' + (e === 3 ? 'final' : 'vivo') + '">' + (ESTADO[e] || 'Empezado') + '</span>' : ''; };
  var descPata = function (l) { return String(l.j || 'Pata') + ' ' + (LADO[l.lado] || 'más de').toLowerCase() + ' ' + fL(l.L) + ' ' + lectura(l); };
  var despues = function (f) { requestAnimationFrame(function () { setTimeout(f, 0); }); };
  /* Trabajo que no hace falta para el primer pintado: cuando el navegador está libre (a más tardar a los 2 s); sin requestIdleCallback (Safari), un setTimeout. */
  var enReposo = function (f) { if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 2000 }); else setTimeout(f, 300); };
  var partidoDe = function (gid) { return S.porGid.get(gid) || null; };

  /* JSON de data/ con caché en memoria (ttl en ms; sin ttl = toda la sesión). 404 → null (todavía no existe). */
  var CACHE = new Map();
  function pedirJSON(url, ttl) {
    var c = CACHE.get(url);
    if (c && (ttl == null || Date.now() - c.t < ttl)) return c.p;
    var p = fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
    CACHE.set(url, { t: Date.now(), p: p });
    p.catch(function () { if (CACHE.get(url) && CACHE.get(url).p === p) CACHE.delete(url); });
    return p;
  }

  /* Nombres de jugadores por id: el historial y los resultados solo guardan ids. Se buscan en hoy.json y, si no está,
     en una libreta local que se completa con cada día que se abre la página (los que no juegan hoy). */
  function recordarNombres() {
    var m = leer(CLAVE_NOMBRES, {});
    if (!m || typeof m !== 'object' || Array.isArray(m)) m = {};
    S.grupos.forEach(function (g) { m[g.id] = [String(g.j), String(g.eq)]; });
    var ks = Object.keys(m);
    if (ks.length > 2500) ks.slice(0, ks.length - 2500).forEach(function (k) { delete m[k]; });
    S.nombres = m; guardar(CLAVE_NOMBRES, m);
  }
  function nombreDe(id, x) {
    if (x && typeof x.j === 'string' && x.j) return { j: x.j, eq: typeof x.eq === 'string' ? x.eq : '' };
    var g = S.porId.get(+id); if (g) return { j: g.j, eq: g.eq };
    var n = S.nombres[id];
    if (Array.isArray(n) && typeof n[0] === 'string') return { j: n[0], eq: typeof n[1] === 'string' ? n[1] : '' };
    return { j: 'Jugador #' + id, eq: '' };
  }

  // ----------------------------------------------------------------- carga
  function cargar() {
    enrutar({ inicial: true });              // muestra la sección del hash (vacía) mientras llegan los datos
    window.addEventListener('hashchange', function () { enrutar(); });
    var p = window.__hoy || fetch('data/hoy.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
    p.then(function (d) {
      try { iniciar(d); }
      catch (e) {                            // un error al dibujar no es un error de red: decirlo distinto
        if (window.console) console.error(e);
        $$('#info-actualizado').textContent = 'Error'; $$('#fresca-txt').textContent = 'Error'; $$('#fresca').setAttribute('data-estado', 'muy-viejo');
        var a = $$('#aviso'); a.hidden = false;
        a.textContent = 'Los datos llegaron pero no pude mostrarlos (' + e.message + '). Probá recargar la página.';
      }
    }, function (e) {
      $$('#info-actualizado').textContent = 'Sin datos'; $$('#fresca-txt').textContent = 'Sin datos'; $$('#fresca').setAttribute('data-estado', 'muy-viejo');
      $$('#partidos').innerHTML = ''; $$('#lineas').innerHTML = ''; $$('#partidos').removeAttribute('aria-busy');   // fuera los esqueletos
      $$('#sin-datos').hidden = false;
      var a = $$('#aviso'); a.hidden = false;
      a.textContent = 'No pude cargar data/hoy.json (' + e.message + '). Si abriste el archivo con doble clic, servilo con: python3 -m http.server -d docs';
    });
  }

  function iniciar(d) {
    if (!d || !Array.isArray(d.grupos) || !Array.isArray(d.partidos)) throw new Error('formato de datos inesperado');
    S.data = d;
    // sin mercados que Betano no ofrece y sin líneas que paguen menos de 1,30 (un hoy.json viejo puede traerlas)
    S.grupos = U.filtrarCuotaMin(d.grupos.filter(function (g) { return g && Array.isArray(g.pasos) && g.pasos.length && MERCADOS_FUERA.indexOf(g.m) < 0; }));
    S.grupos.forEach(function (g) { g._q = norm(g.j + ' ' + g.eq + ' ' + g.riv); });   // texto de búsqueda, una sola vez
    S.porClave = new Map(S.grupos.map(function (g) { return [gkey(g), g]; }));
    S.porId = new Map(S.grupos.map(function (g) { return [g.id, g]; }));
    // índice por jugador (para su página): se arma una vez, en el orden de las pestañas de mercado
    var pj = new Map();
    S.grupos.forEach(function (g) { var a = pj.get(g.id); if (a) a.push(g); else pj.set(g.id, [g]); });
    pj.forEach(function (a, id) { pj.set(id, U.ordenarMercados(a)); });
    S.porJugador = pj;
    S.porGid = new Map(d.partidos.map(function (p) { return [p.gid, p]; }));
    S.empezado = new Map();
    d.partidos.forEach(function (p) { var e = +p.estado; if (e && e !== 1) S.empezado.set(p.gid, e); });
    leerControles();

    S.guardadas = lista(leer(CLAVE_GUARDADAS, [])).filter(function (x) { return x && typeof x === 'object' && Array.isArray(x.legs); });
    var t = leer(CLAVE_TICKET, null);
    if (t && typeof t === 'object') {
      if (typeof t.stake === 'number' && isFinite(t.stake) && t.stake >= 0) S.stake = t.stake;
      if (t.fecha === d.fecha) {
        var r = reconstruir(lista(t.legs));
        S.ticket = r.legs;
        if (r.quitadas.length || r.cambiadas) {
          var txt = 'Actualicé tu combinada con los datos nuevos' + resumenCambios(r) + '.';
          S.notaTicket = txt; avisoGlobal(txt);
          guardarTicket();
        }
      }
    }
    S.nombres = leer(CLAVE_NOMBRES, {}) || {};
    cabecera(); partidos(); calcularBajas(); pintarBajas(); selectorPartidos(); selectorMercados();
    MODULOS.forEach(function (m) { if (window[m] && window[m].init) window[m].init(APP); });
    enlazar(); enlazarArmador(); pintarTicket(); pintarGuardadas();
    if (!esMovil()) $$('#mas-filtros').open = true;
    enrutar({ inicial: true });              // pinta solo la sección visible (Líneas, Sugeridas y Método se pintan al entrar)
    // Las sugeridas no hacen falta para el primer pintado: se calculan en una tarea aparte, después del frame.
    despues(function () { enReposo(function () { prepararSugeridas(); recordarNombres(); }); });
    if (!window.__sinVigilancia) vigilarDatos();
  }

  /* Bug de «Atrás» desde otra página: el navegador restaura los controles pero S arranca con los valores por defecto. */
  function leerControles() {
    var fp = $('#f-prob'); if (fp) S.minP = fp.value === 'rec' ? 'rec' : (parseFloat(fp.value) || 0.7);
    var fc = $('#f-completo'); if (fc) S.soloCompleto = fc.checked;
    var fm = $('#f-menos'); if (fm) S.menos = fm.checked;
    var fo = $('#f-orden'); if (fo && U.ORDENES.indexOf(fo.value) >= 0) S.orden = fo.value;
    var fq = $('#f-q'); if (fq) S.q = fq.value;
    S.acierto = U.leerVentana(leer(CLAVE_ACIERTO, 'l10'));          // «r10»/«rt» de la 0.6 → «l10»/«t»
    marcarAcierto(); marcarOrden();
  }
  /* Encabezado «L10 ▾»: un <select> nativo transparente sobre un rótulo corto (el rótulo largo no entra en 390 px). */
  function marcarAcierto() {
    var f = $('#f-acierto'); if (f) f.value = S.acierto;
    $$('#f-acierto-txt').textContent = VENT[S.acierto].corto;
    if (f) f.setAttribute('aria-label', VENT[S.acierto].corto + ' · columna de acierto: qué partidos mirar');   // empieza con el texto visible («L10»)
  }
  /* Orden: el selector de la barra y los encabezados «Modelo» / «Ventaja» (que también ordenan) quedan en sincronía. */
  function marcarOrden() {
    var f = $('#f-orden'); if (f) f.value = S.orden;
    document.querySelectorAll('.cab-tabla [data-orden]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.orden === S.orden ? 'true' : 'false'); });
  }

  function cabecera() {
    var d = S.data, f = String(d.fecha).split('-').reverse().join('/');
    /* Corrida liviana (cada 30 min): las escaleras de cuotas y los registros de partidos son de la última corrida completa (cada 3 h). */
    var dif = Math.abs(new Date(d.generado_en).getTime() - new Date(d.completo_en).getTime());
    var escaleras = d.completo_en && (d.modo === 'liviano' || dif > 5 * 60e3) ? hace(d.completo_en) : '';
    var info = 'Datos del ' + f + ' · actualizado ' + hace(d.generado_en) +
      (d.reporte_lesiones ? ' · reporte de lesiones ' + String(d.reporte_lesiones).slice(11) + ' ET' : '') +
      (escaleras ? ' · escaleras de ' + escaleras : '');
    $$('#info-actualizado').textContent = info;
    $$('#info-hoy').textContent = info;      // .barra-info ya no se ve (queda para el lector de pantalla): el texto completo se repite en la franja de Partidos
    var avisos = lista(d.avisos).slice();
    var hoyET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    if (d.fecha !== hoyET) avisos.unshift('Estos datos son del ' + f + ', no de hoy. Corré el script o esperá la próxima actualización.');
    else if ((Date.now() - new Date(d.generado_en).getTime()) > 2 * 3600e3) avisos.unshift('Los datos tienen ' + hace(d.generado_en).replace(/^hace /, '') + ' (deberían actualizarse cada 30 minutos): puede que la actualización esté fallando y las lesiones hayan cambiado. Verificá el reporte antes de apostar.');
    var a = $$('#aviso');
    if (avisos.length) { a.hidden = false; a.textContent = avisos.join(' · '); }
  }

  /* Con la página abierta mucho rato, los datos quedan viejos: cada 10 minutos (y al volver a la pestaña) se mira si el servidor ya tiene una corrida más nueva. */
  var VIGILA_CADA = window.__vigilaMs > 0 ? window.__vigilaMs : 10 * 60e3, ultimaRevision = Date.now();      // __vigilaMs: solo para pruebas
  function hayDatosNuevos(iso) {
    var a = $('#aviso'); if (!a) return;
    a.hidden = false; a.textContent = '';
    a.appendChild(document.createTextNode('Hay datos nuevos (de ' + hace(iso) + '). '));
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'Recargar la página';
    b.addEventListener('click', function () { location.reload(); });
    a.appendChild(b);
  }
  var leerJSON = function (url) { return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }); };
  function revisarDatos() {
    ultimaRevision = Date.now();
    if (!S.data || !S.data.generado_en || S.hayNuevos) return;
    // data/version.json (≈ 150 B) en vez de hoy.json (varios MB); si no está (un despliegue anterior) o falla, se mira hoy.json
    leerJSON('data/version.json').catch(function () { return null; }).then(function (v) { return v && v.generado_en ? v : leerJSON('data/hoy.json'); }).then(function (d) {
      if (U.esMasNuevo(S.data.generado_en, d)) { S.hayNuevos = true; hayDatosNuevos(d.generado_en); }
    }).catch(function () { /* sin red: se vuelve a intentar a los 10 minutos */ });
  }
  function vigilarDatos() {
    setInterval(function () { if (!document.hidden) revisarDatos(); }, VIGILA_CADA);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - ultimaRevision > VIGILA_CADA) revisarDatos(); });
  }

  // ----------------------------------------------------------------- partidos
  function partidos() {
    var d = S.data, cont = $$('#partidos');
    cont.removeAttribute('aria-busy');
    if (!d.partidos.length) { cont.innerHTML = '<div class="vacio vacio-accion"><b>Hoy no hay partidos.</b><p>Los datos se actualizan cada 30 minutos.</p><div class="vacio-acc"><a class="btn" href="#/resultados">Ver resultados de días anteriores</a></div></div>'; return; }
    var P = window.NbaPantallas, resumen = P ? P.resumenDia(d.partidos, S.grupos, U, estadoDe) : null;   // líneas verdes por partido
    cont.innerHTML = d.partidos.map(function (p) {
      var desc = p.descanso || {}, tags = [], est = estadoDe(p.gid), sp = p.spread == null || !isFinite(+p.spread) ? null : +p.spread;
      if (sp != null) tags.push('<span class="tag">' + (sp === 0 ? '<span lang="en">Pick\'em</span>' : p.fav ? esc(p.fav) + ' −' + fL(Math.abs(sp)) : '<span lang="en">Spread</span> ' + fL(Math.abs(sp))) + '</span>');
      else tags.push('<span class="tag medio">Sin <span lang="en">spread</span></span>');
      if (p.total != null) tags.push('<span class="tag"><span lang="en">O/U</span> ' + fL(p.total) + '</span>');
      if (p.ml && p.ml[p.visita] != null) tags.push('<span class="tag" title="Moneyline">ML ' + esc(p.visita) + ' ' + U.fmtML(p.ml[p.visita]) + ' · ' + esc(p.local) + ' ' + U.fmtML(p.ml[p.local]) + '</span>');
      [p.visita, p.local].forEach(function (t) {
        var x = desc[t] || {};
        if (x.b2b) tags.push('<span class="tag alerta" title="Jugó ayer">' + esc(t) + ' <span lang="en">back-to-back</span></span>');
        else if (x.tres_en_cuatro) tags.push('<span class="tag medio" title="3er partido en 4 días">' + esc(t) + ' 3 en 4</span>');
      });
      var pb = p.p_blowout == null || !isFinite(+p.p_blowout) ? null : +p.p_blowout, nivel = pb == null ? '' : pb >= .45 ? 'alerta' : pb >= .38 ? 'medio' : 'ok';
      var pct = pb == null ? 0 : Math.max(0, Math.min(100, Math.round(pb * 100)));
      // zonas fijas (verde < 38 %, amarillo 38–45 %, rojo ≥ 45 %): el final del relleno tiene el color del nivel
      var palizaTxt = nivel === 'alerta' ? 'probable' : nivel === 'medio' ? 'posible' : 'poco probable';
      var med = pb == null ? '' : '<div class="blowout"><div class="medidor" aria-hidden="true"><i style="width:' + (100 - pct) + '%"></i></div>' +
        '<span class="tag ' + nivel + '" title="Probabilidad de que el partido termine con más de 14 puntos de diferencia: ahí los titulares se van al banco"><span class="sr-only">Riesgo de </span>Paliza ' + palizaTxt + ' · ' + pct + '%</span>' +
        (nivel !== 'ok' ? '<small class="paliza-txt">Si se define por más de 14 puntos, los titulares juegan menos y las líneas «más de» pierden chances.</small>' : '') + '</div>';
      var nv = resumen ? resumen.porPartido[p.gid] || 0 : null;
      var verdes = nv == null || est ? '' : '<div class="p-resumen"><span class="p-verdes' + (nv ? '' : ' nada') + '"><span class="dot ' + (nv ? 'verde' : '') + '" aria-hidden="true"></span>' +
        (nv ? '<b>' + nv + '</b> ' + (nv === 1 ? 'línea verde' : 'líneas verdes') : 'Sin líneas verdes') + '</span></div>';
      var rec1 = p.records && p.records[p.visita] ? ' <small>(' + esc(p.records[p.visita]) + ')</small>' : '';
      var rec2 = p.records && p.records[p.local] ? ' <small>(' + esc(p.records[p.local]) + ')</small>' : '';
      return '<div class="partido' + (p.gid === S.partido ? ' sel' : '') + (est ? ' empezado' : '') + '" data-gid="' + esc(p.gid) + '">' +
        '<div class="p-cab"><span>' + badgeEstado(est) + esc(hora(p.utc)) + ' ART · ' + esc(p.estado_texto) + '</span><span class="p-prov">' + (p.proveedor ? 'spread: ' + esc(p.proveedor) : '') + '</span></div>' +
        '<a class="p-sel" href="#/lineas?partido=' + esc(encodeURIComponent(p.gid)) + '"><span class="p-equipos">' + esc(p.visita) + rec1 + ' <small>@</small> ' + esc(p.local) + rec2 + '</span>' +
          '<span class="p-ver">Ver líneas <span aria-hidden="true">›</span></span></a>' + verdes +
        '<div class="p-datos">' + tags.join('') + '</div>' + med + lesiones(p) + '</div>';
    }).join('');
  }
  function lesiones(p) {
    var partes = [], n = 0;
    Object.keys(p.lesiones || {}).forEach(function (t) {
      var l = lista(p.lesiones[t]);
      var out = l.filter(function (i) { return /out|susp/i.test(i.estado || ''); }).map(function (i) { return i.jugador; });
      var dtd = l.filter(function (i) { return /day|quest|doubt/i.test(i.estado || ''); }).map(function (i) { return i.jugador; });
      if (!out.length && !dtd.length) return;
      n += out.length + dtd.length;
      partes.push('<div><b>' + esc(t) + '</b>' + (out.length ? ' · fuera: ' + esc(out.join(', ')) : '') + (dtd.length ? ' · dudosos: ' + esc(dtd.join(', ')) : '') + '</div>');
    });
    if (!n) return '<div class="p-les">Sin lesionados reportados.</div>';
    return '<details class="p-les"><summary>Lesiones (' + n + ')</summary>' + partes.join('') + '<div class="p-fuente">Fuente: ESPN. El estado oficial de la NBA se ve en la etiqueta de cada línea.</div></details>';
  }

  // ----------------------------------------------------------------- líneas que mejoran por las bajas (pantalla principal)
  var BAJAS_PRIMERAS = 6, BAJAS_MAX = 30;
  var TIPO_AJ = { real: 'real', mezcla: 'mezcla', estimado: 'estimado' };
  function calcularBajas() {
    S.bajas = U.beneficiadosBajas(S.grupos, { limite: BAJAS_MAX, excluir: function (g) { return !!estadoDe(g.gid); } });
  }
  /* La fila de Líneas, con una nota arriba: quién falta y cuánto sube la proyección. */
  function filaBaja(it) {
    var g = it.g, bj = it.bj, tipo = TIPO_AJ[bj.t];
    var nota = '<div class="baja-nota"><span class="baja-sin">Sin <b>' + esc(it.sin.join(', ')) + '</b></span>' +
      '<span class="baja-sube">proyección <b>' + U.fSigno(bj.v) + '</b> ' + esc(lectura(g)) + (esNumero(bj.min) && Math.abs(bj.min) >= 0.5 ? ' · ' + U.fSigno(bj.min) + '\u00a0min' : '') + '</span>' +
      (tipo ? '<span class="tag" title="Cómo calcula LudoProps este ajuste: real, mezcla o estimado">ajuste ' + esc(tipo) + '</span>' : '') + '</div>';
    return '<div class="baja-item">' + nota + tarjeta({ g: g, s: it.s }) + '</div>';
  }
  var esNumero = function (x) { return typeof x === 'number' && isFinite(x); };
  function pintarBajas() {
    var sec = $('#bajas'); if (!sec) return;
    var l = S.bajas || [], n = S.bajasN || BAJAS_PRIMERAS;
    sec.hidden = !l.length;
    if (!l.length) return;
    $$('#bajas-lista').innerHTML = l.slice(0, n).map(filaBaja).join('');
    var mas = $$('#bajas-mas');
    mas.hidden = n >= l.length;
    mas.textContent = 'Ver ' + Math.min(BAJAS_MAX, l.length - n) + ' más';
    $$('#bajas-n').textContent = l.length + (l.length === 1 ? ' jugador' : ' jugadores');
  }

  /* Cambió la combinada: se vuelve a pintar la sección (son pocas filas) y el foco vuelve al mismo botón. */
  function repintarBajas() {
    if (!S.bajas || !S.bajas.length) return;
    var f = document.activeElement, art = f && f.closest ? f.closest('#bajas-lista .linea') : null;
    var k = art ? art.dataset.k : null, add = f && f.dataset ? f.dataset.add : null;
    pintarBajas();
    if (k && add) { var b = $$('#bajas-lista').querySelector('.linea[data-k="' + CSS.escape(k) + '"] [data-add="' + add + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  // ----------------------------------------------------------------- selección de la línea que se muestra
  /* Devuelve la línea «más de» a mostrar para el grupo, o null si no hay ninguna que cumpla. */
  function elegirPaso(g) {
    if (S.minP === 'rec') { var r = U.recPaso(g); return r && S.colores.has(r.c) ? r : null; }   // la recomendada, solo si su color está activo
    var ok = g.pasos.filter(function (s) { return S.colores.has(s.c) && s.p >= S.minP; });
    return ok.length ? ok.reduce(function (a, b) { return b.L > a.L ? b : a; }) : null;
  }

  function grupoPasa(g, q) {
    if (S.partido && g.gid !== S.partido) return false;
    if (S.mercado && g.m !== S.mercado) return false;
    if (S.grupo !== 'todos') {
      if (S.grupo === 'otros') { if (PRINCIPALES.indexOf(g.m) >= 0 && !g.per) return false; }
      else if (GRUPOS[S.grupo].indexOf(g.m) < 0 || g.per) return false;
    }
    if (S.soloCompleto && g.mod !== 'completo') return false;
    if (q && g._q.indexOf(q) < 0) return false;
    return true;
  }

  function selectorPartidos() {
    $$('#f-partido').innerHTML = '<option value="">Todos los partidos</option>' + S.data.partidos.map(function (p) {
      var e = estadoDe(p.gid);
      return '<option value="' + esc(p.gid) + '">' + esc(p.visita + ' @ ' + p.local + ' · ' + hora(p.utc) + (e ? ' · ' + (ESTADO[e] || 'Empezado') : '')) + '</option>';
    }).join('');
    $$('#f-partido').value = S.partido;
  }

  function selectorMercados() {
    var m = new Map();
    S.grupos.forEach(function (g) { m.set(g.m, g.mn); });
    var arr = Array.from(m.entries()).sort(function (a, b) { return String(a[1]).localeCompare(String(b[1]), 'es'); });
    $$('#f-mercado').innerHTML = '<option value="">Cualquier mercado</option>' + arr.map(function (x) { return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>'; }).join('');
    $$('#f-mercado').value = S.mercado;
  }

  function aplicarFiltros() {
    var q = norm(S.q), cuentas = { verde: 0, amarillo: 0, rojo: 0 }, res = [];
    S.grupos.forEach(function (g) {
      if (!grupoPasa(g, q)) return;
      if (S.minP === 'rec') { var r = U.recPaso(g); if (r && cuentas[r.c] != null) cuentas[r.c]++; }   // cada grupo cuenta una vez, por el color de su recomendada
      else COLORES.forEach(function (c) {    // grupos con alguna línea de ese color que cumpla la probabilidad mínima
        if (g.pasos.some(function (s) { return s.c === c && s.p >= S.minP; })) cuentas[c]++;
      });
      var s = elegirPaso(g);
      if (s) res.push({ g: g, s: s });
    });
    COLORES.forEach(function (c) { $$('#n-' + c).textContent = cuentas[c]; });
    ordenarYPintar(res);
    marcarMasFiltros();
  }
  /* Ordena (ventaja, modelo, acierto de la ventana elegida, cuota o minutos) y pinta desde la primera página. */
  function ordenarYPintar(res) {
    S.lista = U.ordenarLista(res || S.lista, S.orden, S.acierto); S.mostrar = PAGINA;
    S.pos = new Map(S.lista.map(function (x, i) { return [gkey(x.g), i]; }));
    S.sucio.filtro = false;
    pintarLista();
  }
  function marcarMasFiltros() {
    var n = (S.mercado ? 1 : 0) + (S.soloCompleto ? 1 : 0) + (S.menos ? 1 : 0) + (S.partido ? 1 : 0) + (S.minP !== 0.6 ? 1 : 0);   // partido y probabilidad viven dentro de «Más filtros»
    $$('#mas-filtros-n').textContent = n ? '(' + n + (n === 1 ? ' activo)' : ' activos)') : '';
  }

  // ----------------------------------------------------------------- filas (tabla densa estilo props.cash)
  /* Gráfico de los últimos 10 (el más reciente a la derecha) con la línea punteada. Verde = superó la línea; rojo = no.
     Los partidos de la temporada pasada (g.n = partidos de esta temporada) van más apagados.
     Sin <title> por barra: el aria-label del SVG ya trae los valores (≈ 10 nodos menos por fila). */
  function barras(g, s) {
    var ult = lista(g.ult).filter(function (v) { return typeof v === 'number' && isFinite(v); }), W = 124, H = 40, n = ult.length || 1, paso = W / n, ancho = Math.max(2, paso - 2.6);
    var nTemp = typeof g.n === 'number' && isFinite(g.n) && g.n >= 0 ? g.n : ult.length, previas = Math.max(0, ult.length - nTemp);
    var mx = Math.max.apply(null, ult.concat([s.L * 1.25, 1])) * 1.06;
    var yL = H - s.L / mx * H;
    var rects = ult.map(function (v, i) {
      var h = Math.max(2, v / mx * H);
      return '<rect x="' + (i * paso + 1.3).toFixed(1) + '" y="' + (H - h).toFixed(1) + '" width="' + ancho.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.2" class="' + (v > s.L ? 'ok' : 'no') + (i < previas ? ' prev' : '') + '"/>';
    }).join('');
    return '<svg class="mini" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Últimos ' + ult.length + ' partidos (el más reciente a la derecha): ' + esc(ult.map(fL).join('; ')) + '. Línea ' + fL(s.L) +
      (previas ? '. ' + (previas === 1 ? 'El primero es' : 'Los ' + previas + ' primeros son') + ' de la temporada pasada' : '') + '">' +
      rects + '<line x1="0" x2="' + W + '" y1="' + yL.toFixed(1) + '" y2="' + yL.toFixed(1) + '" class="raya" vector-effect="non-scaling-stroke"/></svg>';
  }
  function etiquetas(g, s, max, soloGraves) {
    var t = U.etiquetas(g, s);
    if (soloGraves) t = t.filter(function (x) { return x.nivel === 'alerta'; });
    if (max) t = t.slice(0, max);
    return t.map(function (x) { return '<span class="tag ' + x.nivel + '"' + (/back-to-back|blowout/i.test(x.txt) ? ' lang="en"' : '') + (x.full !== x.txt ? ' title="' + esc(x.full) + '"' : '') + '>' + esc(x.txt) + '</span>'; }).join('');
  }
  var legDe = function (g) { var k = gkey(g); return S.ticket.find(function (l) { return l.gkey === k; }); };
  /* Foto del jugador (alt vacío: el nombre ya está como texto). Si ya falló una vez, directamente las iniciales. */
  function foto(g, tam) {
    var ini = U.iniciales(g.j), t = tam || 44, cls = 'foto' + (tam ? ' foto-' + tam : '');
    if (!/^\d{1,10}$/.test(String(g.id)) || S.sinFoto.has(+g.id)) return '<span class="' + cls + ' foto-ini" aria-hidden="true">' + esc(ini) + '</span>';
    return '<img class="' + cls + '" src="' + FOTO(+g.id) + '" width="' + t + '" height="' + t + '" loading="lazy" decoding="async" alt="" data-id="' + (+g.id) + '" data-ini="' + esc(ini) + '">';
  }
  function fotoFallida(e) {
    var im = e.target;
    if (!im || im.tagName !== 'IMG' || !im.classList.contains('foto')) return;
    S.sinFoto.add(+im.dataset.id);
    var sp = document.createElement('span');
    sp.className = im.className + ' foto-ini'; sp.setAttribute('aria-hidden', 'true'); sp.textContent = im.dataset.ini || '?';
    im.replaceWith(sp);
  }
  var pillCuota = function (cu, casa) { return '<span class="pill-cuota">' + (casa ? '<span class="pill-casa">Betano</span> ' : '') + '<b>' + fC(cu) + '</b></span>'; };
  /* Insignias «Más segura» / «Mejor valor» / «Recomendada» (solo = cuáles mostrar). */
  function insignias(g, L, solo) {
    return U.insignias(g, L).filter(function (x) { return !solo || solo.indexOf(x) >= 0; })
      .map(function (x) { return '<span class="ins ins-' + x + '">' + U.INSIGNIA[x] + '</span>'; }).join('');
  }
  /* Píldora de acierto (ventana v) desde lo que publica el script en el paso: «70%» y «7/10» debajo. */
  function pillAcierto(s, v) {
    var a = U.aciertosPaso(s)[v] || { p: null, n: 0, k: 0 };
    return '<span class="hit hit-' + U.nivelAcierto(a.p) + '"><b>' + (a.p == null ? '—' : fP(a.p)) + '</b><small>' + (a.n ? a.k + '/' + a.n : 'sin PJ') + '</small></span>';
  }
  var claseSigno = function (x) { return typeof x !== 'number' ? '' : x > 0.0005 ? 'pos' : x < -0.0005 ? 'neg' : ''; };
  /* Marcas de honestidad (ver U.historialCompleto y U.ventajaAlta). */
  var TXT_ALTA = 'Ventaja muy alta (más de ' + Math.round(U.VENTAJA_ALTA * 100) + ' puntos): revisá. Casi siempre es ruido de pocos partidos, una lesión o una cuota mal cargada.';
  var txtHistorial = function (s) {
    var n = U.partidosPaso(s);
    return 'Sin historial completo: este mercado solo trae ' + (n ? 'sus últimos ' + n + ' partidos' : 'pocos partidos') + ' (no toda la temporada ni los últimos 50), así que el acierto y la ventaja son menos confiables.';
  };
  function tagHistorial(g, s) {
    if (U.historialCompleto(g)) return '';
    var t = txtHistorial(s);
    return '<span class="tag corto" title="' + esc(t) + '">Historial corto<span class="sr-only">. ' + esc(t) + '</span></span>';
  }
  /* «revisá» debajo de una ventaja de más de 15 puntos ('' si no lo es). */
  var marcaAlta = function (e) { return U.ventajaAlta(e) ? '<small class="edge-rev" title="' + esc(TXT_ALTA) + '"><span class="sr-only">Ventaja muy alta: </span>revisá</small>' : ''; };
  var hrefJug = function (g, L) { return U.hrefJugador(g.id, g.m, g.per, L); };
  /* Enlace al jugador si juega hoy (resultados, apuestas): '' si no. */
  function hrefJugadorHoy(id, m, L) {
    var gs = S.porJugador.get(+id); if (!gs) return '';
    var g = gs.find(function (x) { return x.m === m && !x.per; }) || gs[0];
    return U.hrefJugador(g.id, g.m, g.per, g.m === m && g.pasos.some(function (s) { return s.L === L; }) ? L : null);
  }

  /* desc: qué se agrega («Jrue Holiday más de 9,5 puntos»), para que el botón no se llame igual en todas las filas. */
  function botonMas(L, activo, bloq, chico, desc) {
    // en la fila de Líneas el texto largo se oculta en el celular (queda «+»); el nombre accesible es aria-label
    var etiqueta = activo ? (chico ? '✓' : '✓<span class="add-txt"> En combinada</span>') : bloq ? (chico ? '—' : '—<span class="add-txt"> Empezado</span>') : (chico ? '+' : '+<span class="add-txt"> Agregar</span>');
    var nombre = chico ? (bloq ? 'Partido empezado: no se puede agregar' : (activo ? 'Quitar' : 'Agregar') + ' más de ' + fL(L) + (desc ? ' (' + desc + ')' : '')) :
      desc ? (activo ? 'En combinada' : bloq ? 'Partido empezado' : 'Agregar') + ': ' + desc : '';
    return '<button type="button" class="add' + (chico ? ' add-esc' : '') + (activo ? ' en-ticket' : '') + '" data-add="mas" data-l="' + L + '" aria-pressed="' + (activo ? 'true' : 'false') + '"' +
      (bloq ? ' disabled' : '') + (nombre ? ' aria-label="' + esc(nombre) + '"' : '') + '>' + etiqueta + '</button>';
  }

  /* Contenido de la columna de acierto (la ventana elegida: L5, L10, L20…). Aparte para poder repintar solo esa columna al cambiar la ventana. */
  function htmlColHit(s) { return '<span class="sr-only">Acierto en ' + VENT[S.acierto].largo.toLowerCase() + ' </span>' + pillAcierto(s, S.acierto); }
  /* Cambió la ventana de acierto y el orden no depende de ella: se reescribe solo .col-hit de cada fila ya pintada (en vez de armar de nuevo toda la tabla). */
  function repintarColHit(sel, buscar) {
    var filas = document.querySelectorAll(sel + ' .linea');
    for (var i = 0; i < filas.length; i++) {
      var it = buscar(filas[i].dataset.k), col = it && filas[i].querySelector('.col-hit');
      if (col) col.innerHTML = htmlColHit(it.s);
    }
  }

  /* Una fila: foto, jugador y partido · «Más de X mercado» con la cuota de Betano e insignias · acierto (ventana elegida) ·
     Modelo (color del semáforo) · Ventaja; abajo, los últimos 10 y «+ Agregar». Tocar la fila abre la página del jugador.
     (La escalera completa ya no se despliega en la fila: está en la página del jugador, con gráfico y tabla de todas las líneas.) */
  function tarjeta(it) {
    var g = it.g, s = it.s, k = gkey(g), t = legDe(g), est = estadoDe(g.gid), c = color(s.c);
    var activo = !!t && t.L === s.L && t.lado === 'mas', href = hrefJug(g, s.L);
    var tags = etiquetas(g, s, 2, true);
    return '<article class="linea c-' + c + (est ? ' empezado' : '') + '" data-k="' + esc(k) + '" data-href="' + esc(href) + '">' +
      '<div class="col-jug">' + foto(g) +
        '<div class="jug-cab" title="' + esc(g.j + ' · ' + g.eq + ' ' + (g.loc ? 'vs' : '@') + ' ' + g.riv) + '"><a class="nombre" href="' + esc(href) + '">' + esc(g.j) + '</a> <span class="mut">' + esc(g.eq) + ' ' + (g.loc ? 'vs' : '@') + ' ' + esc(g.riv) +
          '<span class="jug-min"> · ' + Math.round(g.min || 0) + '\u00a0min</span></span>' + badgeEstado(est) + '</div>' +
        '<div class="apuesta">Más de <b>' + fL(s.L) + '</b> ' + esc(lectura(g)) + (g.per ? ' (' + esc(g.per) + ')' : '') + '<span class="sr-only">. Semáforo ' + c + '.</span></div>' +
        '<div class="jug-meta"><span class="sr-only">Cuota </span>' + pillCuota(s.cu, true) + tagHistorial(g, s) + tags + '</div>' +
      '</div>' +
      '<div class="col-ins">' + insignias(g, s.L, ['segura', 'valor']) + '</div>' +
      '<div class="col-barras">' + barras(g, s) + '</div>' +
      '<div class="col-num col-hit">' + htmlColHit(s) + '</div>' +
      '<div class="col-num col-prob"><span class="sr-only">Probabilidad del modelo </span><b>' + fP(s.p) + '</b></div>' +
      '<div class="col-num col-edge ' + claseSigno(s.edge) + (U.ventajaAlta(s.edge) ? ' edge-alta' : '') + '"' + (U.ventajaAlta(s.edge) ? ' title="' + esc(TXT_ALTA) + '"' : '') +
        '><span class="sr-only">Ventaja contra Betano, en puntos </span><b>' + U.fEdge(s.edge) + '</b>' + marcaAlta(s.edge) + '</div>' +
      '<div class="col-acc">' + botonMas(s.L, activo, !!est && !activo, false, g.j + ' más de ' + fL(s.L) + ' ' + lectura(g)) + '</div>' +
      '</article>';
  }

  function contador() {
    var l = S.lista, pp = S.partido && S.porGid.get(S.partido), umbral = S.minP === 'rec' ? 'línea recomendada por el semáforo' : 'probabilidad ≥ ' + Math.round(S.minP * 100) + '%';
    $$('#contador').textContent = l.length + (l.length === 1 ? ' jugador · ' : ' jugadores · ') + umbral + (S.mostrar < l.length ? ' · mostrando ' + S.mostrar : '') +
      (pp ? ' · ' + pp.visita + ' @ ' + pp.local : '');
    $$('#ver-mas').hidden = S.mostrar >= l.length;
  }
  function pintarLista() {
    var cont = $$('#lineas'), vis = S.lista.slice(0, S.mostrar);
    cont.innerHTML = vis.length ? vis.map(tarjeta).join('') :
      '<div class="vacio vacio-accion"><b>No hay líneas con estos filtros.</b><p>Probá bajar la probabilidad mínima, activar el semáforo rojo o quitar filtros.</p><div class="vacio-acc"><button type="button" class="btn primario" data-limpiar>Limpiar filtros</button></div></div>';
    S.pintadas = new Set(S.ticket.map(function (x) { return x.gkey; }));
    contador();
  }
  /* «Limpiar filtros»: vuelve a los valores de arranque (todos los partidos, 60 %, Principales, verde y amarillo, sin búsqueda ni mercado). */
  function limpiarFiltros() {
    S.partido = ''; S.minP = 0.60; S.grupo = 'principales'; S.colores = new Set(['verde', 'amarillo']); S.q = ''; S.mercado = ''; S.soloCompleto = false; S.scroll.lineas = 0;
    $$('#f-prob').value = '0.60'; $$('#f-q').value = ''; $$('#f-mercado').value = ''; $$('#f-completo').checked = false;
    document.querySelectorAll('#f-grupo .chip').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.g === 'principales' ? 'true' : 'false'); });
    document.querySelectorAll('#f-color .sem').forEach(function (b) { b.setAttribute('aria-pressed', S.colores.has(b.dataset.c) ? 'true' : 'false'); });
    marcarPartido(); history.replaceState(null, '', hrefVista('lineas'));
    aplicarFiltros(); anunciar('Filtros restablecidos: ' + S.lista.length + (S.lista.length === 1 ? ' jugador.' : ' jugadores.'));
    enfocar($('#lineas .nombre') || $('#h-lineas'));
  }
  /* «Ver más» (o llegar al final de la lista): agrega solo las filas nuevas, sin volver a armar las que ya están. */
  function agregarFilas(desde) {
    $$('#lineas').insertAdjacentHTML('beforeend', S.lista.slice(desde, S.mostrar).map(tarjeta).join(''));
    contador();
  }
  function verMas() { if (S.mostrar >= S.lista.length) return; var desde = S.mostrar; S.mostrar += PAGINA; agregarFilas(desde); }
  /* Paginado automático: cuando el botón «Ver más» se acerca a la pantalla se agrega la página siguiente (el botón queda para el teclado). */
  function observarFinal() {
    var b = $('#ver-mas'); if (!b || !('IntersectionObserver' in window)) return;
    new IntersectionObserver(function (en) {
      if (en.some(function (x) { return x.isIntersecting; }) && S.vista === 'lineas' && !b.hidden) verMas();
    }, { rootMargin: '0px 0px 600px 0px' }).observe(b);
  }
  /* Vuelve a pintar solo las filas indicadas (por gkey), conservando el foco si estaba en una de ellas. */
  function repintarFilas(claves) {
    var cont = $('#lineas'); if (!cont) return;
    claves.forEach(function (k) {
      var i = S.pos.get(k); if (i == null || i >= S.mostrar) return;
      var el = cont.querySelector('.linea[data-k="' + CSS.escape(k) + '"]'); if (!el) return;
      var f = document.activeElement, sel = null;
      if (f && el.contains(f)) sel = f.dataset.add ? '[data-add="' + f.dataset.add + '"][data-l="' + f.dataset.l + '"]' : f.classList.contains('nombre') ? '.nombre' : null;
      var tmp = document.createElement('div'); tmp.innerHTML = tarjeta(S.lista[i]);
      var nuevo = tmp.firstChild; el.replaceWith(nuevo);
      if (sel) { var b = nuevo.querySelector(sel); if (b) b.focus({ preventScroll: true }); }
    });
  }

  // ----------------------------------------------------------------- ticket
  /* Rearma patas guardadas con los datos de hoy: {legs, quitadas:[texto], cambiadas: n}. */
  function reconstruir(legs) {
    var out = [], quitadas = [], cambiadas = 0, vistos = new Set();
    legs.forEach(function (l) {
      var n = U.refrescarPata(l, S.porClave);
      if (!n) { quitadas.push(l && typeof l === 'object' && l.j ? descPata(l) : 'una pata ilegible'); return; }
      if (vistos.has(n.gkey)) return;                                  // una pata por jugador y mercado
      vistos.add(n.gkey);
      if (l.c !== n.c || Math.round((+l.p || 0) * 100) !== Math.round(n.p * 100) || l.cuotaOrig !== n.cuotaOrig || l.gid !== n.gid) cambiadas++;
      out.push(n);
    });
    return { legs: out, quitadas: quitadas, cambiadas: cambiadas };
  }
  function resumenCambios(r) {
    var t = [];
    if (r.cambiadas) t.push(r.cambiadas + (r.cambiadas === 1 ? ' pata cambió' : ' patas cambiaron') + ' de probabilidad, color o cuota');
    if (r.quitadas.length) t.push('saqué ' + r.quitadas.join(', ') + ' (la línea ya no está publicada)');
    return t.length ? ': ' + t.join('; ') : '';
  }
  /* Aviso arriba de todas las secciones, solo en el celular fuera de «Combinada» (en escritorio la columna ya muestra la nota). */
  function avisoGlobal(txt) {
    if (!esMovil()) return;
    $$('#aviso-ticket-txt').textContent = txt; $$('#aviso-ticket').hidden = S.vista === 'combinada';
  }

  function alternar(g, L, lado) {
    var s = g.pasos.find(function (x) { return x.L === L; });
    if (lado === 'mas' && !s) return;
    var nueva = U.nuevaPata(g, s, lado), i = S.ticket.findIndex(function (l) { return l.gkey === nueva.gkey; }), quitada = false;
    if (i >= 0 && S.ticket[i].key === nueva.key) { S.ticket.splice(i, 1); quitada = true; }   // tocar de nuevo = quitar
    else if (estadoDe(g.gid)) { anunciar('El partido ya empezó: no se pueden sumar líneas nuevas.'); return; }
    else if (i >= 0) S.ticket[i] = nueva;                                  // otra línea del mismo jugador y mercado: reemplaza
    else S.ticket.push(nueva);
    S.notaTicket = '';
    cambioTicket();
    anunciar((quitada ? 'Quitada: ' : 'Agregada: ') + descPata(nueva) + '. Combinada: ' + S.ticket.length + (S.ticket.length === 1 ? ' pata.' : ' patas.'));
  }

  /* Nombre que lleva a la página del jugador (sin enlace si hoy no tiene líneas). */
  function lnkJug(id, m, per, L, j) {
    var g = S.porClave.get(id + '|' + m + '|' + (per || ''));
    var href = g ? hrefJug(g, g.pasos.some(function (s) { return s.L === L; }) ? L : null) : hrefJugadorHoy(id, m, L);
    return href ? '<a class="lnk-jug" href="' + esc(href) + '"><b>' + esc(j) + '</b></a>' : '<b>' + esc(j) + '</b>';
  }
  function cambioTicket() {
    guardarTicket();
    pintarTicket();
    if (S.vista === 'jugador' && window.NbaJugador) window.NbaJugador.refrescar();
    // solo cambian las filas que estaban o están en la combinada (si Líneas no está pintada, no hay nada que tocar)
    var claves = new Set(S.pintadas);
    S.ticket.forEach(function (l) { claves.add(l.gkey); });
    S.pintadas = new Set(S.ticket.map(function (l) { return l.gkey; }));
    repintarFilas(claves);
    repintarBajas();
    if (window.NbaVivo) window.NbaVivo.refrescar();
  }

  function cuotaTotal() {
    var legs = S.ticket;
    return legs.length && legs.every(function (l) { return l.cuota && l.cuota > 1; }) ? legs.reduce(function (a, l) { return a * l.cuota; }, 1) : null;
  }
  function calcular() {
    var legs = S.ticket, patas = legs.map(function (l) { return { id: l.id, eq: l.eq, gid: l.gid, m: l.m, lado: l.lado, p: l.p }; });
    var cj = legs.length ? window.Correlacion.conjunta(patas) : { indep: 1, conj: 1, correlacionadas: 0 };
    var cuota = cuotaTotal();
    return { indep: cj.indep, conj: cj.conj, corr: cj.correlacionadas, cuota: cuota,
      impl: cuota ? 1 / cuota : null, ev: cuota ? cj.conj * cuota - 1 : null };
  }

  function veredicto(c) {
    var legs = S.ticket;
    if (!legs.length) return null;
    var col = legs.some(function (l) { return l.c === 'rojo'; }) ? 'rojo' : legs.some(function (l) { return l.c === 'amarillo'; }) ? 'amarillo' : 'verde', txt;
    if (c.conj < 0.10) { col = 'rojo'; txt = 'Muy improbable: la probabilidad conjunta es menor al 10%. Más patas = más cuota pero mucho más riesgo.'; }
    else if (c.conj < 0.20 && col === 'verde') col = 'amarillo';
    if (!txt) txt = col === 'verde' ? 'Todas las patas son verdes y la probabilidad conjunta es razonable.' :
      col === 'amarillo' ? 'Riesgo medio: hay patas amarillas o la probabilidad conjunta es baja.' : 'Riesgo alto: incluye patas rojas.';
    return { color: col, txt: txt };
  }

  function avisosTicket(c) {
    var legs = S.ticket, a = [], porJug = {}, porJuego = {};
    legs.forEach(function (l) { (porJug[l.id] = porJug[l.id] || []).push(l); (porJuego[l.gid] = porJuego[l.gid] || []).push(l); });
    Object.keys(porJug).forEach(function (k) { if (porJug[k].length > 1) a.push(porJug[k][0].j + ' aparece ' + porJug[k].length + ' veces: las patas están correlacionadas (la probabilidad ya lo considera) y la casa puede rechazarlas o cambiar la cuota.'); });
    Object.keys(porJuego).forEach(function (k) { var n = porJuego[k].length; if (n > 1) a.push(n + ' patas del mismo partido (' + porJuego[k][0].eq + ' vs ' + porJuego[k][0].riv + '): algunas casas solo las aceptan como combinada del mismo partido, con otra cuota.'); });
    if (legs.some(function (l) { return !l.cuota; })) a.push('Faltan cuotas: completá las que digan «sin cuota» (por ejemplo con la de Stake) para ver la cuota total.');
    legs.forEach(function (l) { if (l.est && l.est !== 'Probable') a.push(l.j + ' figura ' + l.est + ': confirmá si juega antes de apostar.'); });
    legs.forEach(function (l) { var e = estadoDe(l.gid); if (e) a.push(descPata(l) + ': el partido ' + (e === 3 ? 'ya terminó' : 'ya empezó') + '. La cuota y la probabilidad son de antes del inicio.'); });
    if (c.ev != null && c.ev > 0.5) a.push('La ventaja estimada es muy alta (+' + Math.round(c.ev * 100) + '%). Es casi seguro que el modelo se equivoca o que la cuota está mal cargada: revisá cada pata.');
    if (legs.length > 6) a.push('Con ' + legs.length + ' patas la probabilidad de acertar todo es baja aunque cada pata sea buena.');
    return a;
  }

  var etiquetaFuente = function (l) { return l.cuotaOrig != null ? (l.cuota !== l.cuotaOrig ? 'editada (' + l.fuente + ' ' + fC(l.cuotaOrig) + ')' : l.fuente) : 'sin cuota publicada'; };

  function pintarTicket() {
    var legs = S.ticket, cont = $$('#ticket-cuerpo'), n = legs.length;
    if (window.NbaPantallas) window.NbaPantallas.ticket(n);          // escritorio: la columna solo se ve con patas
    $$('#ticket-n').textContent = n;
    $$('#tab-ticket-n').textContent = n;
    $$('#tab-ticket-sr').textContent = n === 1 ? ' pata' : ' patas';
    $$('#tab-ticket').hidden = !n;
    var nota = S.notaTicket ? '<div class="nota-ticket" role="status"><span>' + esc(S.notaTicket) + '</span><button type="button" class="cerrar-aviso" data-cerrar-nota aria-label="Cerrar aviso">×</button></div>' : '';
    if (!n) {
      cont.innerHTML = nota + '<div class="vacio vacio-accion vacio-chico"><b>Tu combinada está vacía</b><p>Sumá patas con «+ Agregar» en Líneas o cargá una sugerida. Vas a ver la cuota y la probabilidad a medida que sumás.</p>' +
        '<div class="vacio-acc"><a class="btn primario" href="#/lineas">Ir a Líneas</a><a class="btn" href="#/sugeridas">Ver sugeridas</a></div></div>';
      $$('#ticket-resumen').textContent = '—';
      $$('#abrir-ticket').classList.add('vacia');
      $$('#abrir-ticket').setAttribute('aria-label', 'Combinada 0 — · Mi combinada: vacía');
      if (window.NbaApuestas) window.NbaApuestas.cerrarFormulario();
      return;
    }
    $$('#abrir-ticket').classList.remove('vacia');
    cont.innerHTML = nota + '<div id="t-patas">' + legs.map(function (l, i) {
      var c = color(l.c);
      return '<div class="pata c-' + c + '" data-i="' + i + '"><div class="pata-txt">' + lnkJug(l.id, l.m, l.per, l.lado === 'mas' ? l.L : null, l.j) + ' <span class="pata-linea">' + esc(LADO[l.lado] || 'Más de') + ' ' + fL(l.L) + ' ' + esc(lectura(l)) + '</span>' +
        '<small>' + esc(l.eq) + (l.loc ? ' vs ' : ' @ ') + esc(l.riv) + ' · prob. ' + fP(l.p) + ' · <span class="dot ' + c + '" aria-hidden="true"></span>' + c + ' ' + badgeEstado(estadoDe(l.gid)) + '</small></div>' +
        '<button type="button" class="quitar" data-quitar="' + i + '" aria-label="Quitar ' + esc(descPata(l)) + '">×</button>' +
        '<label class="pata-cuota">Cuota <input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" data-cuota="' + i + '" value="' + (l.cuota ? fC(l.cuota) : '') + '" placeholder="ej. 1,85">' +
        '<span>' + esc(etiquetaFuente(l)) + '</span></label></div>';
    }).join('') + '</div><div id="t-totales"></div>';
    pintarTotales();
  }

  function pintarTotales() {
    var c = calcular(), v = veredicto(c), cont = $('#t-totales'); if (!cont) return;
    var gan = c.cuota ? S.stake * c.cuota : null, avs = avisosTicket(c);
    var corrTxt = c.corr ? ' <small>(independiente: ' + fP(c.indep) + ')</small>' : '';
    cont.innerHTML = '<div class="totales">' +
      '<div class="total"><span>Cuota total</span><b>' + (c.cuota ? fC(c.cuota) : '—') + '</b></div>' +
      '<div class="total"><span>Probabilidad</span><b>' + fP(c.conj) + '</b>' + corrTxt + '</div>' +
      '<div class="total"><span>Ventaja estimada</span><b>' + (c.ev == null ? '—' : (c.ev > 0 ? '+' : c.ev < 0 ? '−' : '') + Math.abs(Math.round(c.ev * 100)) + '%') + '</b></div>' +
      '</div>' +
      '<div class="stake"><label for="stake">Apuesta</label><input id="stake" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="' + U.fMonto(S.stake) + '">' +
      '<span>' + (gan ? 'cobrarías ' + nfDin.format(gan) : '') + '</span></div>' +
      (v ? '<div class="veredicto ' + v.color + '"><b>Semáforo de la combinada: ' + v.color + '.</b> ' + esc(v.txt) + '</div>' : '') +
      (avs.length ? '<ul class="avisos-ticket">' + avs.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="nota">La ventaja estimada compara la probabilidad del modelo con la cuota total. El modelo todavía se está validando contra resultados: desconfiá de las ventajas muy altas.</p>' +
      '<div class="acciones"><button type="button" class="btn primario" id="t-guardar">Guardar</button>' +
      '<button type="button" class="btn secundario" id="t-registrar" aria-controls="registrar">Registrar apuesta</button>' +
      '<button type="button" class="btn" id="t-copiar">Copiar texto</button><button type="button" class="btn btn-peligro" id="t-limpiar">Vaciar</button></div>';
    var res = (c.cuota ? '@' + fC(c.cuota) + ' · ' : '') + fP(c.conj);
    $$('#ticket-resumen').textContent = res;
    $$('#abrir-ticket').setAttribute('aria-label', 'Combinada ' + S.ticket.length + ' ' + res + ' · Mi combinada: ' + S.ticket.length + (S.ticket.length === 1 ? ' pata' : ' patas') + (c.cuota ? ', cuota ' + fC(c.cuota) : '') + ', probabilidad ' + fP(c.conj));
  }

  function textoTicket() {
    var c = calcular();
    return 'Combinada (' + S.ticket.length + ' patas)' + (c.cuota ? ' — cuota ' + fC(c.cuota) : '') + ' — prob. ' + fP(c.conj) + '\n' +
      S.ticket.map(function (l) { return '• ' + descPata(l) + ' (' + l.eq + (l.loc ? ' vs ' : ' @ ') + l.riv + ')' + (l.cuota ? ' @' + fC(l.cuota) : ''); }).join('\n');
  }
  function copiar(txt, btn) {
    var ok = function () { btn.textContent = '¡Copiado!'; setTimeout(function () { btn.textContent = 'Copiar texto'; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, function () { window.prompt('Copiá el texto:', txt); });
    else window.prompt('Copiá el texto:', txt);
  }
  function pintarGuardadas() {
    var g = S.guardadas, cont = $$('#guardadas');
    if (!g.length) { cont.innerHTML = '<p class="nota">Todavía no guardaste combinadas.</p>'; return; }
    cont.innerHTML = g.map(function (x, i) {
      var otroDia = x.fecha && S.data && x.fecha !== S.data.fecha;
      return '<div class="guardada"><span><b>' + esc(x.nombre || 'Combinada') + '</b><br><small>' + x.legs.length + (x.legs.length === 1 ? ' pata' : ' patas') + ' · ' +
        (typeof x.cuota === 'number' ? '@' + fC(x.cuota) + ' · ' : '') + fP(x.p) + (otroDia ? ' · del ' + esc(diaMes(x.fecha)) : '') + '</small></span>' +
        '<span class="guardada-acc"><button type="button" class="btn" data-cargar="' + i + '">Cargar</button> <button type="button" class="btn btn-icono" data-borrar="' + i + '" aria-label="Borrar ' + esc(x.nombre || 'combinada') + '">×</button></span></div>';
    }).join('');
  }
  function cargarGuardada(i) {
    var gu = S.guardadas[i]; if (!gu) return;
    var r = reconstruir(lista(gu.legs)), nombre = String(gu.nombre || 'Combinada'), otroDia = gu.fecha !== S.data.fecha;
    if (!r.legs.length) {
      S.notaTicket = 'No cargué «' + nombre + '»: ninguna de sus patas está en los datos de hoy' + (otroDia ? ' (es del ' + diaMes(gu.fecha) + ')' : '') + '.';
      pintarTicket(); anunciar(S.notaTicket); enfocar($('#h-ticket'));
      return;
    }
    S.ticket = r.legs;
    S.notaTicket = otroDia ? '«' + nombre + '» es del ' + diaMes(gu.fecha) + ': la armé de nuevo con las cuotas y probabilidades de hoy' + (r.quitadas.length ? '; saqué ' + r.quitadas.join(', ') + ' (hoy no está publicada)' : '') + '.'
      : (r.quitadas.length || r.cambiadas ? 'Cargué «' + nombre + '» con los datos actuales' + resumenCambios(r) + '.' : '');
    cambioTicket();
    anunciar('Cargada: ' + nombre + '. ' + S.ticket.length + (S.ticket.length === 1 ? ' pata.' : ' patas.') + (S.notaTicket ? ' ' + S.notaTicket : ''));
    enfocar($('#h-ticket'));
  }

  // ----------------------------------------------------------------- combinadas sugeridas del día
  var COMBOS = [];
  function prepararSugeridas() { if (!S.data || S.hecho.sugeridas) return; S.hecho.sugeridas = true; sugeridasDia(); }
  function sugeridasDia() {
    var libres = S.grupos.filter(function (g) { return !estadoDe(g.gid); });   // sin partidos empezados
    COMBOS = window.Sugeridas.todas(libres).map(function (c) {
      var patas = c.legs.map(function (l) { return { id: l.g.id, eq: l.g.eq, gid: l.g.gid, m: l.g.m, lado: 'mas', p: l.s.p }; });
      var cj = window.Correlacion.conjunta(patas);
      c.cuota = c.legs.reduce(function (a, l) { return a * l.cu; }, 1);
      c.p = cj.conj; c.indep = cj.indep;
      return c;
    });
    var cont = $$('#sug-dia');
    if (!COMBOS.length) {
      cont.innerHTML = '<div class="vacio vacio-accion">' + (S.grupos.length && !libres.length ? 'Todos los partidos de hoy ya empezaron: no hay combinadas sugeridas.' : 'Hoy no hay suficientes líneas verdes o amarillas con cuota para armar combinadas sugeridas.') + ' <div class="vacio-acc"><a class="btn" href="#/lineas">Ver todas las líneas</a></div></div>';
      return;
    }
    // en el orden de los niveles; una variante que hoy no se pudo armar deja su lugar con la explicación
    var html = [], vacias = [];
    window.Sugeridas.NIVELES.forEach(function (nv) {
      nv.variantes.forEach(function (n) {
        var i = COMBOS.findIndex(function (c) { return c.id === nv.id && c.n === n; });
        if (i >= 0) { html.push(htmlComb(COMBOS[i], 'comb-t-' + i, '<button type="button" class="btn secundario" data-comb="' + i + '">Cargar en mi combinada</button>')); return; }
        var pool = window.Sugeridas.candidatas(libres, nv, {}), jug = {}, jue = {};
        pool.forEach(function (x) { jug[x.g.id] = 1; jue[x.g.gid] = 1; });
        vacias.push('<article class="comb comb-' + esc(nv.id) + ' comb-vacia"><div class="comb-cab"><h3 class="comb-tipo"><span class="comb-punto" aria-hidden="true"></span>' + esc(nv.nombre) + '</h3>' +
          '<span class="comb-meta">' + n + ' patas · cuota ≥ ' + fC(nv.T) + '</span></div>' +
          '<p class="comb-nopudo"><b>No se pudo armar hoy.</b> Hacen falta ' + n + ' líneas ' + (nv.colores.length > 1 ? nv.colores.join(' o ') + 's' : nv.colores[0] + 's') + ' de ' + fP(nv.pmin) + ' o más, con cuota de al menos ' + fC(nv.cmin) +
          ', de jugadores distintos' + (nv.porJuego === 1 ? ' y partidos distintos' : '') + ', que lleguen a ' + fC(nv.T) + ' (y sin repetir jugadores de la otra variante). Hoy cumplen ' + Object.keys(jug).length +
          (Object.keys(jug).length === 1 ? ' jugador' : ' jugadores') + ' en ' + Object.keys(jue).length + (Object.keys(jue).length === 1 ? ' partido' : ' partidos') + '.</p></article>');
      });
    });
    // las que no se pudieron armar van al final, aparte, para que lo útil quede arriba
    var tot = html.length + vacias.length, rs = $('#sug-resumen');
    if (rs) rs.textContent = html.length === tot ? 'Armadas con las mejores líneas «más de» de hoy, de más segura a más soñadora.' : 'Hoy se pudieron armar ' + html.length + ' de ' + tot + ' combinadas, de más segura a más soñadora.';
    cont.innerHTML = html.join('') + (vacias.length ? '<h3 class="sug-sub">No se pudieron armar hoy</h3>' + vacias.join('') : '');
  }
  /* Tarjeta de combinada (sugeridas del día y «Armá tu combinada»): c = {id, nombre, n, T, cuota, p, resumen, legs:[{g, s, cu}]}. */
  function htmlComb(c, idTit, botones) {
    var uno = c.p > 0 ? Math.round(1 / c.p) : null;
    return '<article class="comb comb-' + esc(c.id) + '" aria-labelledby="' + idTit + '">' +
      '<div class="comb-cab"><h3 class="comb-tipo" id="' + idTit + '"><span class="comb-punto" aria-hidden="true"></span>' + esc(c.nombre) + '</h3><span class="comb-meta">' + c.n + ' patas · cuota ≥ ' + fC(c.T) + '</span></div>' +
      '<div class="comb-nums"><div><b>@' + fC(c.cuota) + '</b><span>cuota total</span></div><div><b>' + fP(c.p) + '</b><span>' + (uno ? '<span class="sr-only">probabilidad: </span>1 de ' + uno : 'probabilidad') + '</span></div></div>' +
      '<ul class="comb-patas">' + c.legs.map(function (l) {
        var lc = color(l.s.c);
        return '<li>' + lnkJug(l.g.id, l.g.m, l.g.per, l.s.L, l.g.j) + ' · Más de ' + fL(l.s.L) + ' ' + esc(lectura(l.g)) + '<small>' + esc(l.g.eq) + (l.g.loc ? ' vs ' : ' @ ') + esc(l.g.riv) + ' · ' + fP(l.s.p) + ' · @' + fC(l.cu) + ' Betano · <span class="dot ' + lc + '" aria-hidden="true"></span>' + lc + '</small></li>';
      }).join('') + '</ul>' +
      (c.resumen ? '<p class="nota">' + esc(c.resumen) + '</p>' : '') +
      '<div class="comb-acc">' + botones + '</div></article>';
  }
  /* Patas {g, s} → la combinada (reemplaza la actual) y abre «Mi combinada». */
  function cargarPatas(legs, nombre) {
    S.ticket = legs.map(function (l) { return U.nuevaPata(l.g, l.s, 'mas'); });
    S.notaTicket = '';
    cambioTicket();
    anunciar('Cargada la combinada ' + nombre + ' de ' + legs.length + ' patas.');
    abrirTicket();
  }

  // ----------------------------------------------------------------- armá tu combinada (en Sugeridas)
  var PROPIA = { excl: {}, res: null, n: 0 };
  var TIPO_TXT = { pts: 'puntos', reb: 'rebotes', ast: 'asistencias', combos: 'combos', otros: 'otros' };
  function opcionesArmador() {
    var T = U.leerCuota($$('#a-cuota').value);
    var pulsados = function (sel) { return Array.prototype.map.call(document.querySelectorAll(sel + ' [aria-pressed="true"]'), function (b) { return b.dataset.v; }); };
    return { T: T, n: +$$('#a-n').value || 3, pmin: +$$('#a-pmin').value || 0.65, porJuego: +$$('#a-porjuego').value || 1,
      colores: pulsados('#a-colores'), tipos: pulsados('#a-tipos'), evitar: !!$$('#a-evitar').checked };
  }
  function armar(otra) {
    var res = $$('#armar-res'), op = opcionesArmador(), cu = $('#a-cuota');
    if (cu) cu.setAttribute('aria-invalid', op.T ? 'false' : 'true');
    var alerta = $('#armar-alerta'), plano = function (h) { var d = document.createElement('div'); d.innerHTML = h; return d.textContent; };
    if (alerta) alerta.textContent = '';
    var aviso = function (txt, extra) {
      PROPIA.res = null; res.innerHTML = '<div class="armar-msg" tabindex="-1">' + txt + (extra || '') + '</div>';
      if (alerta) setTimeout(function () { alerta.textContent = plano(txt); }, 50);   // región role=alert que ya estaba en la página: el lector de pantalla la anuncia al cambiar su texto
      if (cu && !op.T) cu.setAttribute('aria-describedby', 'armar-alerta'); verResultado();
    };
    if (cu && op.T) cu.removeAttribute('aria-describedby');
    if (!op.T) return aviso('Escribí una cuota objetivo válida, por ejemplo <b>3,00</b>.');
    if (!op.colores.length) return aviso('Elegí al menos un color (verde o amarillo).');
    if (!op.tipos.length) return aviso('Elegí al menos un tipo de mercado.');
    if (!otra) PROPIA.excl = {};
    var excl = Object.assign({}, PROPIA.excl);
    if (op.evitar) S.ticket.forEach(function (l) { excl[l.id] = true; });
    var libres = S.grupos.filter(function (g) { return !estadoDe(g.gid); });   // sin partidos empezados, como las sugeridas
    if (!libres.length) return aviso('Todos los partidos de hoy ya empezaron: no se puede armar una combinada nueva.');
    var r = U.armarCombinada(libres, { T: op.T, n: op.n, pmin: op.pmin, colores: op.colores, porJuego: op.porJuego, tipos: op.tipos, excluidos: excl }, window.Sugeridas);
    var reglas = 'probabilidad ≥ ' + fP(op.pmin) + ', ' + op.colores.join(' o ') + ', ' + op.tipos.map(function (t) { return TIPO_TXT[t]; }).join(', ') +
      ', cuota de cada pata ≥ ' + fC(U.CUOTA_MIN) + ' y máximo ' + op.porJuego + ' por partido';
    var otraVez = otra && Object.keys(PROPIA.excl).length ? ' <button type="button" class="btn" data-propia="reiniciar">Volver a la primera opción</button>' : '';
    if (r.error === 'pocas') {
      return aviso(otra && Object.keys(PROPIA.excl).length ? 'No hay otra opción sin repetir los jugadores de las anteriores (' + esc(reglas) + ').'
        : 'No hay suficientes líneas que cumplan (' + esc(reglas) + '): alcanzan para ' + r.alcanza + ' de ' + op.n + ' patas. Probá bajar la probabilidad mínima, sumar colores o mercados, permitir más patas por partido o pedir menos patas.', otraVez);
    }
    if (r.error === 'cuota') {
      return aviso('Con ' + op.n + ' patas que cumplan (' + esc(reglas) + ') la cuota más alta posible es ≈ ' + fC(r.maxCuota) + ': no llega a ' + fC(op.T) +
        '. Probá bajar la cuota objetivo, sumar patas o bajar la probabilidad mínima.', otraVez);
    }
    var patas = r.legs.map(function (l) { return { id: l.g.id, eq: l.g.eq, gid: l.g.gid, m: l.g.m, lado: 'mas', p: l.s.p }; });
    var cj = window.Correlacion.conjunta(patas);
    PROPIA.n = otra ? PROPIA.n + 1 : 1;
    var c = { id: 'propia', nombre: 'A tu medida' + (PROPIA.n > 1 ? ' · opción ' + PROPIA.n : ''), n: op.n, T: op.T, legs: r.legs, p: cj.conj,
      cuota: r.legs.reduce(function (a, l) { return a * l.cu; }, 1), resumen: 'Reglas: ' + reglas + '.' };
    r.legs.forEach(function (l) { PROPIA.excl[l.g.id] = true; });
    PROPIA.res = c;
    res.innerHTML = htmlComb(c, 'comb-propia-t', '<button type="button" class="btn secundario" data-propia="cargar">Cargar en mi combinada</button>' +
      '<button type="button" class="btn" data-propia="otra">Otra opción</button>');
    anunciar('Combinada armada: ' + op.n + ' patas, cuota ' + fC(c.cuota) + ', probabilidad ' + fP(c.p) + '.');
    verResultado();
  }
  /* En el celular el resultado queda abajo del formulario: se trae a la vista. */
  function verResultado() {
    var r = $('#armar-res'); if (!r || !esMovil()) return;
    try { r.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } catch (e) { /* nada */ }
  }
  function enlazarArmador() {
    $$('#armar').addEventListener('submit', function (e) { e.preventDefault(); armar(false); });
    $$('#armar').addEventListener('click', function (e) {
      var b = e.target.closest('[aria-pressed]'); if (!b) return;
      b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
    });
    $$('#a-cuota').addEventListener('change', function (e) { var v = U.leerCuota(e.target.value); if (v) e.target.value = fC(v); });
    $$('#armar-res').addEventListener('click', function (e) {
      var b = e.target.closest('[data-propia]'); if (!b) return;
      var acc = b.dataset.propia;
      if (acc === 'cargar' && PROPIA.res) cargarPatas(PROPIA.res.legs, PROPIA.res.nombre);
      else if (acc === 'otra') { armar(true); enfocar($('#armar-res [data-propia="otra"]') || $('#armar-res .armar-msg')); }
      else if (acc === 'reiniciar') armar(false);
    });
  }
  function cargarCombo(i) { var c = COMBOS[i]; if (c) cargarPatas(c.legs, c.nombre); }

  // ----------------------------------------------------------------- método
  function metodo() {
    var m = S.data.modelo || {}, a = m.acierto || {};
    var we = typeof a.mezcla_empirico === 'number' ? a.mezcla_empirico : 0.55, vm = a.vida_media || 15, pa = a.peso_anterior != null ? a.peso_anterior : 0.6, kp = a.k_prior || 6, pmax = a.p_max || 0.96;
    $$('#metodo').innerHTML =
      '<h3>De dónde salen los datos</h3><p>Líneas, partidos de cada jugador, promedios, minutos, lesiones y cuotas de Betano (con su escalera de líneas «más de»): <a href="https://ludoprops.com" rel="noopener">LudoProps</a>. El estado de lesión (probable, cuestionable, dudoso, baja) sale del reporte oficial de la NBA vía LudoProps y se cruza en cada corrida con las lesiones de ESPN: si ESPN ya lo da de baja, se muestra como baja. Spread, total y moneyline: ESPN (DraftKings). Back-to-back: calendario de ESPN de los 3 días previos. <b>Stake no tiene API pública</b>: si apostás ahí, editá la cuota de cada pata en la combinada.</p>' +
      '<h3>La línea de referencia es la de Betano</h3><p>Cada jugador y mercado tiene la <b>línea principal de Betano</b> (la marcada «Betano») y su escalera de líneas «más de». Solo se muestran líneas con <b>cuota de al menos ' + fC(U.CUOTA_MIN) + '</b>: las que pagan menos casi no suman a una combinada. Los «menos de» están ocultos salvo que actives «Mostrar también «menos de»».</p>' +
      '<h3>Tasas de acierto (como props.cash)</h3><p>Para cada línea se cuenta en cuántos partidos el jugador hizo <b>más</b> que la línea: últimos 5 (L5), 10 (L10) y 20 (L20), esta temporada (Temp) y los últimos 50 partidos del registro (Últ. 50, incluye la temporada pasada). Solo temporada regular; los partidos en los que no jugó no cuentan. En la página de cada jugador ves el gráfico partido a partido con fecha y rival, y en Líneas elegís qué ventana mostrar.</p>' +
      '<h3>Probabilidad del modelo</h3><p>Se mezclan dos estimaciones: el <b>acierto ponderado</b> (los partidos recientes pesan más: uno de hace ' + fL(vm) + ' partidos pesa la mitad que el último, y los de la temporada pasada pesan ' + fL(pa) + ' más; la probabilidad de Betano sin margen entra como ' + fL(kp) + ' partidos «virtuales», así que con pocos partidos manda la casa) y la <b>proyección</b> de hoy (minutos y rol, riesgo de <b>paliza</b> —spread → probabilidad de que el margen supere ' + fL(m.umbral_blowout || 14.5) + ' puntos—, <b>back-to-back</b> y compañeros ausentes). Modelo = ' + Math.round(we * 100) + '% acierto ponderado + ' + Math.round((1 - we) * 100) + '% proyección, con techo de ' + fP(pmax) + '. Esa cifra después se <b>calibra con los resultados reales</b> de los días anteriores: como el modelo agrega poca información sobre la casa, se lo acerca a la probabilidad de Betano y se corrige el margen de las líneas altas. La probabilidad que ves, la ventaja y el valor esperado ya están calibrados.</p>' +
      '<h3>Ventaja y mejores líneas</h3><ul><li><b>Ventaja</b> = Modelo − probabilidad de Betano sin margen, en puntos. Positiva: el modelo la ve más probable que la casa.</li><li><b>Valor esperado</b> = Modelo × cuota − 1: lo que se espera ganar o perder por cada peso apostado.</li><li><b>Más segura</b>: la línea de mayor probabilidad (con cuota ≥ ' + fC(U.CUOTA_MIN) + '). <b>Mejor valor</b>: la de mayor valor esperado entre las de probabilidad ≥ 55% y valor esperado positivo (muchos días no hay). <b>Recomendada</b>: la más alta de mejor color del semáforo.</li>' +
        '<li><b>Revisá</b>: una ventaja de más de ' + Math.round(U.VENTAJA_ALTA * 100) + ' puntos casi siempre es ruido de pocos partidos, una lesión o una cuota mal cargada; mirala antes de apostar.</li>' +
        '<li><b>Historial corto</b>: puntos, rebotes, asistencias y combos traen toda la temporada y los últimos 50 partidos; el resto de los mercados solo sus últimos ~20, así que sus tasas y su ventaja son más ruidosas. Por eso Líneas arranca en «Principales».</li></ul>' +
      '<h3>Semáforo (por línea)</h3><ul><li><b>Verde:</b> probabilidad ≥ 60%, promedios de temporada, últimos 10 y proyección por encima de la línea, acierto ≥ 60% en los últimos 10 (y en la temporada, si jugó 6 o más), ≥ 26 minutos, minutos estables, sin lesión y sin riesgo alto de paliza ni back-to-back (salvo que la línea sea muy segura).</li><li><b>Amarillo:</b> probabilidad ≥ 55% con casi todo a favor, pero con una alerta.</li><li><b>Rojo:</b> el resto. Automático si el jugador figura con cualquier estado de lesión que no sea Probable (Questionable, Doubtful, Out…), el sitio lo marca «no sugerir» o juega pocos minutos.</li></ul>' +
      '<h3>Combinadas sugeridas</h3><p><b>Segura</b> (3 y 4 patas, cuota ≥ 1,99), <b>Intermedia</b> (4 y 5 patas, cuota ≥ 5) y <b>Soñadora</b> (7 patas, cuota ≥ 20). Para cada una se eligen las patas «más de» que maximizan la probabilidad conjunta con la cuota mínima, con un jugador por pata y solo líneas con cuota de al menos ' + fC(U.CUOTA_MIN) + ', modelo completo, sin jugadores dudosos y de partidos que no empezaron. La Segura usa solo líneas verdes de al menos 68% (la probabilidad ya viene calibrada con los resultados: una línea de 68% hoy equivale a una de ≈ 72% antes); la Intermedia, verdes y amarillas de al menos 60%; la Soñadora, de al menos 50%. Si un día no alcanzan las líneas, esa variante dice «No se pudo armar hoy».</p>' +
      '<h3>Combinadas</h3><p>La probabilidad conjunta usa una cópula gaussiana: patas del mismo jugador se tratan como correlacionadas y las del mismo partido con una correlación leve. Entre partidos distintos se asumen independientes. La cuota total es el producto de las cuotas.</p>' +
      '<h3>Partidos empezados</h3><p>Cuando un partido ya empezó, su tarjeta y sus líneas dicen «En juego» o «Final». Sus líneas no se pueden sumar a la combinada y no entran en las sugeridas, porque las cuotas publicadas son de antes del inicio.</p>' +
      '<h3>Líneas que mejoran por las bajas</h3><p>Cuando falta un compañero, la proyección de otros jugadores sube (más minutos, más tiros). LudoProps calcula ese cambio por jugador y mercado, y la probabilidad del modelo <b>ya lo incluye</b>; la sección de la pantalla principal solo muestra a quienes más suben respecto de su línea, con su mejor línea «más de». Es una estimación: si el ausente en realidad juega, la ventaja desaparece. Verificá las lesiones antes de apostar.</p>' +
      '<h3>La IA</h3><p>El chat usa <b>tu propia clave</b> de la API de Claude, guardada solo en tu navegador. La IA consulta los datos de esta página con herramientas y las combinadas las arma el mismo optimizador de las sugeridas: cuota y probabilidad las calcula el código, no el modelo. Las combinadas traen una barra por pata para subir o bajar la línea y ver cómo cambian la cuota total y la probabilidad, y cada jugador muestra su estado de lesión (cuestionable, dudoso, probable o sin reporte). Puede equivocarse en lo que escribe alrededor: es análisis estadístico, no una garantía.</p>' +
      '<h3>Límites</h3><ul><li>Las probabilidades se <b>contrastan con resultados</b> todos los días: lo ves en <a href="#/resultados">Resultados y calibración</a>. Con pocos días no se puede sacar ninguna conclusión.</li><li>Una tasa de acierto alta con pocos partidos (por ejemplo 5/5) cambia mucho por azar: mirá siempre la cantidad de partidos (x/n).</li><li>El defensa-por-posición se muestra solo como contexto: hay poca evidencia de que prediga.</li><li>Las lesiones cambian hasta minutos antes del partido. Verificá antes de apostar.</li><li>Esto es análisis estadístico, no una garantía ni consejo financiero. Apostá solo lo que puedas perder.</li></ul>';
  }

  // ----------------------------------------------------------------- secciones y rutas  (#/vista  ·  #/lineas?partido=GID)
  var VISTAS = ['partidos', 'lineas', 'sugeridas', 'combinada', 'mas', 'resultados', 'apuestas', 'metodo', 'asistente', 'jugador'];
  var TITULOS = { partidos: 'Partidos', lineas: 'Líneas', sugeridas: 'Sugeridas', combinada: 'Mi combinada', mas: 'Más', resultados: 'Resultados y calibración',
    apuestas: 'Mis apuestas', metodo: 'Cómo se calcula', asistente: 'Preguntale a la IA', jugador: 'Jugador' };
  var TITULO_ID = { partidos: 'h-partidos', lineas: 'h-lineas', sugeridas: 'h-sug', combinada: 'h-ticket', mas: 'h-mas', resultados: 'h-res', apuestas: 'h-apu', metodo: 'h-metodo', asistente: 'h-asistente', jugador: 'h-jugador' };
  var PESTANA = { resultados: 'mas', apuestas: 'mas', metodo: 'mas', asistente: 'mas' };       // secciones secundarias: se marca la pestaña «Más»
  var MODULOS = ['NbaResultados', 'NbaApuestas', 'NbaVivo', 'NbaJugador', 'NbaAsistente', 'NbaPantallas'];
  var MQ = window.matchMedia('(max-width: 980px)');          // mismo corte que estilos.css
  var esMovil = function () { return MQ.matches; };
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* nada */ }

  /* «#/lineas?partido=X» → { vista, partido }; «#/jugador/ID?m=pts&L=17.5» → { vista: 'jugador', jugador: {id, m, per, L} }.
     Un ancla que no es una vista (#algo) devuelve null y no se toca. */
  function leerRuta() {
    var h = location.hash;
    if (h && h.indexOf('#/') !== 0) { var v0 = h.slice(1); return VISTAS.indexOf(v0) >= 0 && v0 !== 'jugador' ? { vista: v0, partido: '' } : null; }
    h = h.slice(2);
    if (h.indexOf('jugador/') === 0) {
      var j = U.leerRutaJugador(h.slice(8));
      return j ? { vista: 'jugador', partido: '', jugador: j } : { vista: 'lineas', partido: '', limpiar: true };
    }
    var i = h.indexOf('?'), v = (i < 0 ? h : h.slice(0, i)) || 'partidos';
    var q = new URLSearchParams(i < 0 ? '' : h.slice(i + 1));
    return { vista: VISTAS.indexOf(v) >= 0 && v !== 'jugador' ? v : 'partidos', partido: q.get('partido') || '' };
  }
  function hrefVista(v) {
    if (v === 'jugador') return S.hashJugador || '#/lineas';
    return '#/' + v + (v === 'lineas' && S.partido ? '?partido=' + encodeURIComponent(S.partido) : '');
  }
  function ir(v) { var h = hrefVista(v); if (location.hash === h) enrutar(); else location.hash = h; }   // hashchange → enrutar()
  function enfocar(el) { if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } } }
  function anunciar(txt) { var a = $('#anuncio'); if (!a) return; a.textContent = ''; setTimeout(function () { a.textContent = txt; }, 60); }

  function enrutar(op) {
    op = op || {};
    var r = leerRuta(); if (!r) return;
    if (!op.inicial) S.saltos++;                          // hubo navegación dentro de la página: «Volver» puede usar el historial
    if ((location.hash && location.hash.indexOf('#/') !== 0) || r.limpiar) history.replaceState(null, '', '#/' + r.vista);   // #lineas → #/lineas
    if (r.vista === 'jugador') {
      S.jugador = r.jugador; S.hashJugador = location.hash;
      if (S.vista && S.vista !== 'jugador') S.origenJugador = PESTANA[S.vista] || S.vista;
    }
    if (r.vista === 'combinada' && !esMovil()) {          // escritorio: la combinada es la columna lateral, no una vista
      var atras = S.ultimaPrincipal || 'partidos';
      history.replaceState(null, '', hrefVista(atras));
      if (atras !== S.vista) mostrar(atras, { inicial: true });
      if (!op.inicial) { if (window.NbaPantallas) window.NbaPantallas.abrirColumna(); enfocar($('#h-ticket')); }
      return;
    }
    if (r.vista === 'lineas' && S.data) {
      var gid = S.data.partidos.some(function (p) { return p.gid === r.partido; }) ? r.partido : '';
      if (gid !== S.partido) { S.partido = gid; S.sucio.filtro = true; S.scroll.lineas = 0; marcarPartido(); }
      if (gid !== r.partido) history.replaceState(null, '', hrefVista('lineas'));   // partido inexistente: limpiar URL
    }
    mostrar(r.vista, op);
  }

  function mostrar(v, op) {
    op = op || {};
    if (S.vista && S.vista !== v) S.scroll[S.vista] = window.scrollY;      // recordar dónde quedó la vista que se va
    var vieneDe = S.vista;
    S.vista = v; if (v !== 'combinada') S.ultimaPrincipal = v; else $$('#aviso-ticket').hidden = true;   // en la combinada se ve la nota del ticket
    document.body.setAttribute('data-seccion', v);
    document.querySelectorAll('.vista').forEach(function (el) { el.hidden = el.getAttribute('data-vista') !== v; });
    var tab = v === 'jugador' ? S.origenJugador : PESTANA[v] || v;    // la página del jugador marca la pestaña desde la que se abrió
    if (v === 'asistente' && !esMovil()) tab = '';                     // escritorio: la IA tiene su botón en la barra (se marca con NbaPantallas.vista)
    if (window.NbaPantallas) window.NbaPantallas.vista(v);
    document.querySelectorAll('#nav-secciones a[data-vista]').forEach(function (a) {
      if (a.getAttribute('data-vista') === tab) a.setAttribute('aria-current', v === tab ? 'page' : 'true'); else a.removeAttribute('aria-current');
    });
    if (preparar(v) === 'nuevo') S.scroll[v] = 0;                         // otro jugador: arriba de todo
    document.title = (v === 'jugador' && S.tituloJugador ? S.tituloJugador : TITULOS[v]) + ' · NBA Semáforo';
    if (window.NbaVivo && S.data) window.NbaVivo.refrescar();
    window.scrollTo(0, S.scroll[v] || 0);                                   // cada pestaña conserva su scroll
    if (!op.inicial) enfocar((vieneDe === 'jugador' && v !== 'jugador' && focoDeVuelta(v)) || document.getElementById(TITULO_ID[v]));   // al cargar la página no se roba el foco
  }
  /* Al volver de la página de un jugador, el foco regresa a su enlace en la lista de origen (si está a la vista), no al título. */
  function focoDeVuelta(v) {
    var id = S.jugador && S.jugador.id, vista = document.getElementById('vista-' + v);
    if (id == null || !vista) return null;
    var re = new RegExp('^#/jugador/' + id + '(\\?|$)'), enl = vista.querySelectorAll('a[href^="#/jugador/"]');
    for (var i = 0; i < enl.length; i++) if (re.test(enl[i].getAttribute('href')) && enl[i].offsetParent) return enl[i];
    return null;
  }

  /* Pinta lo que la vista necesita la primera vez que se muestra, o si quedó desactualizada mientras estaba oculta. */
  function preparar(v) {
    if (!S.data) return '';
    if (v === 'jugador') return window.NbaJugador ? window.NbaJugador.abrir(S.jugador) : '';
    if (v === 'lineas') { if (S.sucio.filtro) aplicarFiltros(); }           // recalcula y vuelve a la página 1
    else if (v === 'sugeridas') prepararSugeridas();
    else if (v === 'metodo' && !S.hecho.metodo) { S.hecho.metodo = true; metodo(); }
    else if (v === 'resultados' && window.NbaResultados) window.NbaResultados.abrir();
    else if (v === 'apuestas' && window.NbaApuestas) window.NbaApuestas.abrir();
    else if (v === 'asistente' && window.NbaAsistente) window.NbaAsistente.abrir();
    else if (v === 'mas' && window.NbaApuestas) $$('#hub-apuestas-n').textContent = window.NbaApuestas.resumenCorto();
  }

  function abrirTicket() { if (esMovil()) ir('combinada'); else { if (window.NbaPantallas) window.NbaPantallas.abrirColumna(); enfocar($('#h-ticket')); } }

  function marcarPartido() {
    document.querySelectorAll('#partidos .partido').forEach(function (el) { el.classList.toggle('sel', el.dataset.gid === S.partido); });
    var f = $('#f-partido'); if (f) f.value = S.partido;
    var a = $('#nav-secciones a[data-vista="lineas"]'); if (a) a.setAttribute('href', hrefVista('lineas'));   // la pestaña recuerda el partido
  }

  // ----------------------------------------------------------------- eventos
  function enlazar() {
    $$('#f-color').addEventListener('click', function (e) {
      var b = e.target.closest('.sem'); if (!b) return;
      var c = b.dataset.c, on = !S.colores.has(c);
      if (on) S.colores.add(c); else S.colores.delete(c);
      b.setAttribute('aria-pressed', on ? 'true' : 'false'); aplicarFiltros();
    });
    $$('#f-grupo').addEventListener('click', function (e) {
      var b = e.target.closest('[data-g]'); if (!b) return;
      S.grupo = b.dataset.g;
      document.querySelectorAll('#f-grupo .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      aplicarFiltros();
    });
    var t; $$('#f-q').addEventListener('input', function (e) { clearTimeout(t); var v = e.target.value; t = setTimeout(function () { S.q = v; aplicarFiltros(); }, 120); });
    $$('#f-prob').addEventListener('change', function (e) { S.minP = e.target.value === 'rec' ? 'rec' : parseFloat(e.target.value); aplicarFiltros(); });
    $$('#f-mercado').addEventListener('change', function (e) { S.mercado = e.target.value; aplicarFiltros(); });
    var ordenar = function (o) {
      S.orden = U.ORDENES.indexOf(o) >= 0 ? o : 'edge'; marcarOrden();
      if (S.vista === 'lineas' && !S.sucio.filtro) ordenarYPintar(); else S.sucio.filtro = true;
      var f = $('#f-orden'); anunciar('Ordenado por ' + (f && f.selectedOptions[0] ? f.selectedOptions[0].textContent.toLowerCase() : S.orden) + '.');
    };
    $$('#f-orden').addEventListener('change', function (e) { ordenar(e.target.value); });
    document.querySelectorAll('.cab-tabla [data-orden]').forEach(function (b) { b.addEventListener('click', function () { ordenar(b.dataset.orden); }); });
    $$('#f-completo').addEventListener('change', function (e) { S.soloCompleto = e.target.checked; aplicarFiltros(); });
    $$('#f-menos').addEventListener('change', function (e) {
      S.menos = e.target.checked; marcarMasFiltros();
      if (window.NbaJugador) window.NbaJugador.refrescar();
    });
    $$('#ver-mas').addEventListener('click', verMas);
    $$('#reintentar-datos').addEventListener('click', function () { location.reload(); });
    $$('#lineas').addEventListener('click', function (e) { if (e.target.closest('[data-limpiar]')) limpiarFiltros(); });
    observarFinal();

    // Partido dentro de Líneas. replaceState: cambiar el filtro no crea una entrada nueva en el historial.
    $$('#f-partido').addEventListener('change', function (e) {
      S.partido = e.target.value; S.scroll.lineas = 0; marcarPartido();
      history.replaceState(null, '', hrefVista('lineas'));
      aplicarFiltros();
    });

    var clickFila = function (e) {
      var art = e.target.closest('.linea'); if (!art) return;
      var g = S.porClave.get(art.dataset.k); if (!g) return;
      var b = e.target.closest('.add');
      if (b) { if (!b.disabled) alternar(g, parseFloat(b.dataset.l), b.dataset.add); return; }
      // tocar la fila (fuera de los botones) abre la página del jugador; el nombre es el enlace para el teclado y el lector de pantalla
      var sel = window.getSelection ? String(window.getSelection()) : '';
      if (!sel && !e.target.closest('button, a, input, select, label')) location.hash = art.dataset.href;
    };
    $$('#lineas').addEventListener('click', clickFila);
    $$('#bajas-lista').addEventListener('click', clickFila);        // las filas de «Líneas que mejoran por las bajas» se comportan igual
    $$('#bajas-mas').addEventListener('click', function () { S.bajasN = BAJAS_MAX; pintarBajas(); anunciar('Mostrando todas las líneas que mejoran por las bajas.'); });
    document.addEventListener('error', fotoFallida, true);      // los errores de <img> no burbujean: se escuchan en captura (todas las fotos)
    $$('#f-acierto').addEventListener('change', function (e) {
      S.acierto = U.leerVentana(e.target.value);
      guardar(CLAVE_ACIERTO, S.acierto); marcarAcierto();
      if (S.vista === 'lineas' && !S.sucio.filtro) { if (S.orden === 'hit') ordenarYPintar(); else repintarColHit('#lineas', function (k) { return S.lista[S.pos.get(k)]; }); } else S.sucio.filtro = true;
      repintarColHit('#bajas-lista', function (k) { return (S.bajas || []).find(function (b) { return gkey(b.g) === k; }); });   // las filas de Partidos también muestran la ventana elegida
      anunciar('Columna de acierto: ' + VENT[S.acierto].largo.toLowerCase() + '.');
    });

    // Navegación: los enlaces cambian el hash solos; acá solo los casos especiales.
    $$('#saltar').addEventListener('click', function (e) {         // «Saltar al contenido»: al título de la sección visible
      e.preventDefault(); var h = document.getElementById(TITULO_ID[S.vista]); if (h) { h.focus(); }
    });
    $$('#abrir-ticket').addEventListener('click', function (e) {     // escritorio: la combinada ya está a la vista
      if (!esMovil()) { e.preventDefault(); enfocar($('#h-ticket')); }
    });
    $$('#aviso-ticket-ver').addEventListener('click', function (e) {
      $$('#aviso-ticket').hidden = true;
      if (!esMovil()) { e.preventDefault(); enfocar($('#h-ticket')); }
    });
    $$('#aviso-ticket-cerrar').addEventListener('click', function () { $$('#aviso-ticket').hidden = true; });
    $$('#nav-secciones').addEventListener('click', function (e) {     // tocar la pestaña activa = volver arriba
      var a = e.target.closest('a[data-vista]');
      if (!a || a.getAttribute('data-vista') !== S.vista) return;
      e.preventDefault(); S.scroll[S.vista] = 0;
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    var alCambiarAncho = function () { if (!esMovil() && S.vista === 'combinada') enrutar({ inicial: true }); };
    if (MQ.addEventListener) MQ.addEventListener('change', alCambiarAncho); else if (MQ.addListener) MQ.addListener(alCambiarAncho);   // Safari < 14

    $$('#ticket-cuerpo').addEventListener('click', function (e) {
      var q = e.target.closest('[data-quitar]');
      if (q) {
        var l = S.ticket[+q.dataset.quitar]; if (!l) return;
        S.ticket.splice(+q.dataset.quitar, 1); S.notaTicket = ''; cambioTicket();
        anunciar('Quitada: ' + descPata(l) + '. Combinada: ' + S.ticket.length + (S.ticket.length === 1 ? ' pata.' : ' patas.'));
        enfocar($('#ticket-cuerpo .quitar') || $('#h-ticket'));
        return;
      }
      if (e.target.closest('[data-cerrar-nota]')) { S.notaTicket = ''; pintarTicket(); enfocar($('#h-ticket')); return; }
      if (e.target.id === 't-limpiar') { S.ticket = []; S.notaTicket = ''; cambioTicket(); anunciar('Combinada vacía.'); enfocar($('#h-ticket')); return; }
      if (e.target.id === 't-copiar') { copiar(textoTicket(), e.target); return; }
      if (e.target.id === 't-registrar') { if (window.NbaApuestas) window.NbaApuestas.formulario(); return; }
      if (e.target.id === 't-guardar') {
        var c = calcular(), nombre = window.prompt('Nombre de la combinada:', 'Combinada ' + (S.guardadas.length + 1));
        if (nombre === null) return;
        S.guardadas.unshift({ nombre: nombre || 'Combinada', fecha: S.data.fecha, legs: JSON.parse(JSON.stringify(S.ticket)), cuota: c.cuota, p: c.conj });
        guardar(CLAVE_GUARDADAS, S.guardadas); pintarGuardadas();
        anunciar('Guardada: ' + (nombre || 'Combinada') + '.');
      }
    });
    $$('#ticket-cuerpo').addEventListener('input', function (e) {
      var inp = e.target;
      if (inp.dataset.cuota != null) {
        var l = S.ticket[+inp.dataset.cuota]; if (!l) return;
        var v = U.leerCuota(inp.value), malo = inp.value.trim() !== '' && v == null;
        l.cuota = v;
        inp.setAttribute('aria-invalid', malo ? 'true' : 'false');
        guardarTicket();
        var sp = inp.parentNode.querySelector('span'); if (sp) sp.textContent = malo ? 'cuota inválida: escribí, por ejemplo, 1,85' : etiquetaFuente(l);
        pintarTotales();
      } else if (inp.id === 'stake') {
        S.stake = U.leerMonto(inp.value);
        guardarTicket();
        var cu = cuotaTotal(), sp2 = inp.parentNode.querySelector('span:last-child');   // la cuota no depende de la probabilidad: sin Monte Carlo
        if (sp2) sp2.textContent = cu ? 'cobrarías ' + nfDin.format(S.stake * cu) : '';
      }
    });
    $$('#ticket-cuerpo').addEventListener('change', function (e) {      // al salir del campo, mostrar el número en formato es-AR
      var inp = e.target;
      if (inp.dataset.cuota != null) { var l = S.ticket[+inp.dataset.cuota]; if (l && l.cuota) inp.value = fC(l.cuota); }
      else if (inp.id === 'stake') inp.value = U.fMonto(S.stake);
    });

    $$('#sug-dia').addEventListener('click', function (e) {
      var b = e.target.closest('[data-comb]'); if (b) cargarCombo(+b.dataset.comb);
    });
    $$('#guardadas').addEventListener('click', function (e) {
      var c = e.target.closest('[data-cargar]'), b = e.target.closest('[data-borrar]');
      if (c) cargarGuardada(+c.dataset.cargar);
      if (b) {
        var x = S.guardadas.splice(+b.dataset.borrar, 1)[0]; guardar(CLAVE_GUARDADAS, S.guardadas); pintarGuardadas();
        anunciar('Borrada: ' + (x && x.nombre || 'combinada') + '.'); enfocar($('#guardadas [data-cargar]') || $('#h-ticket'));
      }
    });
  }

  /* Lo que usan los módulos de las secciones nuevas (resultados.js, apuestas.js, vivo.js). */
  var APP = {
    S: S, U: U, esc: esc, fL: fL, fC: fC, fP: fP, color: color, lectura: lectura, diaMes: diaMes, hace: hace, hora: hora, LADO: LADO,
    anunciar: anunciar, enfocar: enfocar, esMovil: esMovil, ir: ir, leer: leer, guardar: guardar, lista: lista,
    estadoDe: estadoDe, partidoDe: partidoDe, nombreDe: nombreDe, pedirJSON: pedirJSON, cuotaTotal: cuotaTotal, badgeEstado: badgeEstado,
    combinadaVisible: function () { return S.vista === 'combinada' || !esMovil(); },
    // página del jugador (jugador.js) y enlaces desde otras secciones
    foto: foto, pillCuota: pillCuota, insignias: insignias, etiquetasHtml: etiquetas, botonMas: botonMas, legDe: legDe, alternar: alternar,
    claseSigno: claseSigno, tagHistorial: tagHistorial, txtHistorial: txtHistorial, marcaAlta: marcaAlta, TXT_ALTA: TXT_ALTA, hrefJugadorHoy: hrefJugadorHoy, lnkJug: lnkJug, hrefVista: hrefVista, lesiones: lesiones,
    htmlComb: htmlComb, cargarPatas: cargarPatas,
    titulo: function (t) { S.tituloJugador = t; if (S.vista === 'jugador') document.title = (t || TITULOS.jugador) + ' · NBA Semáforo'; }
  };

  cargar();
})(NbaUtil);
