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

  // ----------------------------------------------------------------- estados de lesión: un solo diccionario (Líneas, combinada, jugador e IA)
  /* Cómo se muestra el estado del jugador según el reporte de lesiones (g.est, en inglés como lo publica la NBA; null = no figura en ningún reporte). */
  var ESTADOS = {
    'Questionable': { txt: 'Cuestionable', nivel: 'medio', ayuda: 'Figura cuestionable: puede jugar o no (más o menos 50/50). Confirmá antes del partido.' },
    'Doubtful': { txt: 'Dudoso', nivel: 'alto', ayuda: 'Figura dudoso: es poco probable que juegue.' },
    'Probable': { txt: 'Probable', nivel: 'bajo', ayuda: 'Figura probable: lo normal es que juegue.' },
    'Day-To-Day': { txt: 'Día a día', nivel: 'medio', ayuda: 'Figura día a día: su estado se define cerca del partido.' },
    'Out': { txt: 'Baja', nivel: 'alto', ayuda: 'Figura baja: no juega.' },
    'Suspension': { txt: 'Suspendido', nivel: 'alto', ayuda: 'Figura suspendido: no juega.' },
    'Suspended': { txt: 'Suspendido', nivel: 'alto', ayuda: 'Figura suspendido: no juega.' }
  };
  var SIN_LESION = 'Sin lesión reportada';
  function estadoJugador(g) {
    var e = g && g.est, x = e && ESTADOS[e];
    if (!e) return { txt: SIN_LESION, nivel: 'ok', ayuda: 'No figura en el reporte de lesiones: se lo da por sano. Confirmá la alineación antes del partido.', crudo: null, fuente: null };
    var fuente = g.est_f || null;
    return { txt: x ? x.txt : String(e), nivel: x ? x.nivel : 'medio', crudo: e, fuente: fuente,
      ayuda: (x ? x.ayuda : 'Estado informado: ' + e + '.') + (fuente ? ' Dato de ' + (fuente === 'NBA' ? 'el reporte oficial de la NBA' : fuente) + ', más reciente que el reporte de LudoProps.' : '') };
  }
  /* «Dudoso o baja» en sentido amplio: cualquier estado que no sea Probable (la misma regla que el semáforo, ESTADOS_ROJO del script). */
  var esDudoso = function (g) { return !!g && !!g.est && g.est !== 'Probable'; };
  var txtEstado = function (e) { return ESTADOS[e] ? ESTADOS[e].txt : String(e); };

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
    [/^lesión: (.*)$/, function (_, e) { return txtEstado(e); }],
    [/^back-to-back$/, 'Back-to-back'],
    [/^historial en contra$/, 'Historial en contra'],
    [/^los modelos discrepan$/, 'Modelos discrepan']
  ];
  var decimalAR = function (t) { return String(t).replace(/(\d)\.(\d)/g, '$1,$2'); };
  var corto = function (f) {
    for (var i = 0; i < CORTO.length; i++) if (CORTO[i][0].test(f)) return decimalAR(f.replace(CORTO[i][0], CORTO[i][1]));
    return decimalAR(f.charAt(0).toUpperCase() + f.slice(1));
  };
  var GRAVE = /blowout alto|back-to-back|pocos minutos|no sugerir|mucho más probable|^lesión: (?!Probable)/;
  /* g.est + banderas del grupo + banderas de la línea → [{txt, full, nivel: 'alerta'|'medio', estado?}], graves primero, sin repetir.
     La etiqueta del estado de lesión (en español) lleva estado: true: la fila de Líneas la muestra aparte, siempre. */
  function etiquetas(g, s) {
    var graves = [], leves = [], vistos = {};
    var poner = function (full, grave) {
      full = full.replace(/^lesión: (.+)$/, function (m, e) { return 'lesión: ' + txtEstado(e); });
      var txt = corto(full); if (vistos[txt]) return; vistos[txt] = 1;
      var o = { txt: txt, full: decimalAR(full), nivel: grave ? 'alerta' : 'medio' };
      if (/^lesión: /.test(full)) o.estado = true;
      (grave ? graves : leves).push(o);
    };
    if (g.est) poner('lesión: ' + g.est, g.est !== 'Probable');          // «Questionable» y «lesión: Questionable» quedan en una sola
    (g.fl || []).concat((s && s.fl) || []).forEach(function (f) { if (typeof f === 'string') poner(f, GRAVE.test(f)); });
    return graves.concat(leves);
  }

  // ----------------------------------------------------------------- patas de la combinada
  var gkey = function (g) { return g.id + '|' + g.m + '|' + (g.per || ''); };
  var cuotaDe = function (s) { return s && s.cu != null ? s.cu : null; };
  /* Cuota de bet365 del «más» de un paso (s.b3: la trae LudoProps para esa misma línea) o null si no viene o no es una cuota.
     Es solo para comparar: el modelo, el semáforo, el filtro de cuota mínima, las sugeridas y Mi combinada usan la de Betano. */
  var cuotaB365 = function (s) { var x = s ? s.b3 : null; return typeof x === 'number' && isFinite(x) && x > 1 && x < 1000 ? x : null; };
  /* Qué casa paga más esa línea: 'betano' | 'bet365'. null si falta alguna de las dos o si pagan lo mismo a dos decimales (lo que se ve en pantalla). */
  function mejorCasa(s) {
    var b = cuotaB365(s), c = s && typeof s.cu === 'number' && isFinite(s.cu) && s.cu > 1 ? s.cu : null;
    if (b == null || c == null || fC(b) === fC(c)) return null;
    return b > c ? 'bet365' : 'betano';
  }
  var b365Mejor = function (s) { return mejorCasa(s) === 'bet365'; };
  /* Enlace a la página de bet365 de un jugador y mercado (g.b3u, viene de un tercero): solo vale si el dominio es exactamente uno
     de los de bet365 (los mismos que HOSTS_B365 de scripts/actualizar.py); «www.bet365.algo.example» no pasa. Cualquier otra cosa → ''. */
  var HOSTS_B365 = ['www.bet365.bet.ar', 'www.bet365.com'];
  function urlB365(u) {
    if (typeof u !== 'string' || u.length >= 200 || !/^[\x21-\x7e]+$/.test(u) || /["'<>\\`]/.test(u)) return '';
    try { var x = new URL(u); return x.protocol === 'https:' && HOSTS_B365.indexOf(x.hostname) >= 0 && !x.username && !x.password && !x.port ? u : ''; }
    catch (e) { return ''; }
  }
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
  /* Cuota que se prioriza (0.14): Líneas arranca con «cuota ≥ 1,40», la recomendada / segura / de valor salen de las que pagan al menos esto
     y las sugeridas, la IA y «armá tu combinada» solo arman con patas ≥ 1,40. Las de 1,30 a 1,39 siguen en los datos (bajando el filtro). */
  var CUOTA_PREF = 1.40;
  /* Línea recomendada de una escalera, igual que el script: la verde más alta, si no la amarilla más alta, si no la de mayor p. */
  function recLinea(pasos) {
    if (!pasos || !pasos.length) return null;
    var alta = function (a, b) { return b.L > a.L ? b : a; };
    var pref = pasos.filter(function (s) { return s.cu != null && +s.cu >= CUOTA_PREF; });   // se priorizan las cuotas ≥ 1,40
    var pools = pref.length && pref.length < pasos.length ? [pref, pasos] : [pasos];
    for (var j = 0; j < pools.length; j++) for (var i = 0; i < 2; i++) {
      var col = i ? 'amarillo' : 'verde', cand = pools[j].filter(function (s) { return s.c === col; });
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
    var nivel = { id: 'propia', nombre: 'A tu medida', T: op.T, colores: op.colores.slice(), pmin: op.pmin, cmin: esN(op.cuotaMin) ? op.cuotaMin : CUOTA_PREF, porJuego: op.porJuego, porMercado: op.n };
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


  // ----------------------------------------------------------------- v0.11: combinada (cuota, probabilidad, veredicto y avisos) — funciones puras
  /* Escalera de líneas de un jugador para la barra: de la línea más baja (más segura, menos cuota) a la más alta; solo pasos con cuota. */
  function escalera(g) {
    return (g && Array.isArray(g.pasos) ? g.pasos : []).filter(function (s) { return s && esN(s.L) && esN(s.cu) && s.cu > 1 && esN(s.p); }).sort(function (a, b) { return a.L - b.L; });
  }
  /* Cuota total y probabilidad conjunta (con correlación) de patas [{g, s}]. Con 0 patas: nulos. Corr = window.Correlacion. */
  function totales(legs, Corr) {
    legs = Array.isArray(legs) ? legs : [];
    if (!legs.length) return { cuota: null, p: null, indep: null, corr: 0, uno: null };
    var cuota = legs.reduce(function (a, l) { return a * l.s.cu; }, 1);
    var cj = Corr && Corr.conjunta ? Corr.conjunta(legs.map(function (l) { return { id: l.g.id, eq: l.g.eq, gid: l.g.gid, m: l.g.m, lado: 'mas', p: l.s.p }; })) :
      { conj: legs.reduce(function (a, l) { return a * l.s.p; }, 1), indep: null, correlacionadas: 0 };
    return { cuota: cuota, p: cj.conj, indep: cj.indep, corr: cj.correlacionadas || 0, uno: cj.conj > 0 ? Math.round(1 / cj.conj) : null };
  }
  /* Cuota total de patas de la combinada ({cuota}); null si falta alguna. */
  function cuotaTotalPatas(legs) {
    legs = Array.isArray(legs) ? legs : [];
    return legs.length && legs.every(function (l) { return l.cuota && l.cuota > 1; }) ? legs.reduce(function (a, l) { return a * l.cuota; }, 1) : null;
  }
  /* Números de una combinada de patas (formato de nuevaPata): {indep, conj, corr, cuota, impl, ev}. */
  function calcularCombinada(legs, Corr) {
    legs = Array.isArray(legs) ? legs : [];
    var patas = legs.map(function (l) { return { id: l.id, eq: l.eq, gid: l.gid, m: l.m, lado: l.lado, p: l.p }; });
    var cj = legs.length && Corr && Corr.conjunta ? Corr.conjunta(patas) : { indep: legs.reduce(function (a, l) { return a * l.p; }, 1), conj: legs.reduce(function (a, l) { return a * l.p; }, 1), correlacionadas: 0 };
    var cuota = cuotaTotalPatas(legs);
    return { indep: cj.indep, conj: cj.conj, corr: cj.correlacionadas || 0, cuota: cuota, impl: cuota ? 1 / cuota : null, ev: cuota ? cj.conj * cuota - 1 : null };
  }
  /* De dónde viene la cuota de una pata («Betano», «editada (Betano 1,85)», «sin cuota publicada»). */
  var etiquetaFuente = function (l) { return l.cuotaOrig != null ? (l.cuota !== l.cuotaOrig ? 'editada (' + l.fuente + ' ' + fC(l.cuotaOrig) + ')' : l.fuente) : 'sin cuota publicada'; };

  /* Umbrales de honestidad: una «ventaja» de más de 50 % en una combinada, o un mismo jugador en 3 patas o más, no se pueden marcar verdes. */
  var COMB_VENTAJA_ALTA = 0.5, COMB_VENTAJA_ABSURDA = 1, COMB_REPETIDO = 3, COMB_REPETIDO_ALTO = 4;
  var pctSigno = function (x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 100)) + '%'; };
  var cuentaPor = function (legs, k) { var o = {}; legs.forEach(function (l) { (o[l[k]] = o[l[k]] || []).push(l); }); return o; };
  /* Avisos de una combinada: [{txt, nivel: 'alto'|'medio'|'info', grave}], los graves primero (y dentro de cada nivel, en el orden en que se detectan).
     legs: patas (formato nuevaPata: id, j, eq, riv, gid, est, cuota…), c: calcularCombinada(legs), op.estadoDe(gid) → 0 | 1 | 2 | 3. */
  function avisosCombinada(legs, c, op) {
    legs = Array.isArray(legs) ? legs : []; c = c || {}; op = op || {};
    var a = [], porJug = cuentaPor(legs, 'id'), porJuego = cuentaPor(legs, 'gid');
    var poner = function (nivel, txt) { a.push({ txt: txt, nivel: nivel, grave: nivel === 'alto' }); };
    if (c.conj != null && c.conj < 0.10) poner('alto', 'Probabilidad conjunta menor al 10%: muy difícil de acertar. Más patas = más cuota pero mucho más riesgo.');
    if (c.ev != null && c.ev > COMB_VENTAJA_ALTA) poner('alto', 'La ventaja estimada es muy alta (' + pctSigno(c.ev) + '). Es casi seguro que el modelo se equivoca o que la cuota está mal cargada: revisá cada pata.');
    Object.keys(porJug).forEach(function (k) {
      var n = porJug[k].length, j = porJug[k][0].j;
      if (n >= COMB_REPETIDO) poner('alto', j + ' aparece ' + n + ' veces: si falla ese jugador cae toda la combinada, y la casa puede rechazarla o cambiar la cuota.');
    });
    legs.forEach(function (l) {
      var st = estadoJugador(l);
      if (st.nivel === 'alto') poner('alto', l.j + ' figura ' + st.txt.toLowerCase() + ': confirmá si juega antes de apostar.');
    });
    if (op.estadoDe) legs.forEach(function (l) {
      var e = op.estadoDe(l.gid);
      if (e) poner('alto', String(l.j) + ': el partido ' + (e === 3 ? 'ya terminó' : 'ya empezó') + '. La cuota y la probabilidad son de antes del inicio.');
    });
    Object.keys(porJug).forEach(function (k) {
      var n = porJug[k].length;
      if (n === 2) poner('medio', porJug[k][0].j + ' aparece 2 veces: las patas están correlacionadas (la probabilidad ya lo considera) y la casa puede rechazarlas o cambiar la cuota.');
    });
    legs.forEach(function (l) {
      var st = estadoJugador(l);
      if (st.nivel === 'medio') poner('medio', l.j + ' figura ' + st.txt.toLowerCase() + ': confirmá si juega antes de apostar.');
    });
    Object.keys(porJuego).forEach(function (k) {
      var n = porJuego[k].length; if (n > 1) poner('medio', n + ' patas del mismo partido (' + porJuego[k][0].eq + ' vs ' + porJuego[k][0].riv + '): algunas casas solo las aceptan como combinada del mismo partido, con otra cuota.');
    });
    if (legs.some(function (l) { return !l.cuota; })) poner('medio', 'Faltan cuotas: completá las que digan «sin cuota» (por ejemplo con la de Stake) para ver la cuota total.');
    if (legs.length > 6) poner('medio', 'Con ' + legs.length + ' patas la probabilidad de acertar todo es baja aunque cada pata sea buena.');
    if (c.corr && legs.length > 1 && !Object.keys(porJug).some(function (k) { return porJug[k].length > 1; }) && !Object.keys(porJuego).some(function (k) { return porJuego[k].length > 1; }))
      poner('info', c.corr + (c.corr === 1 ? ' par de patas está correlacionado' : ' pares de patas están correlacionados') + ' (la probabilidad ya lo considera).');
    var orden = { alto: 0, medio: 1, info: 2 };
    return a.map(function (x, i) { return { x: x, i: i }; }).sort(function (p, q) { return orden[p.x.nivel] - orden[q.x.nivel] || p.i - q.i; }).map(function (o) { return o.x; });
  }
  /* Veredicto de la combinada: {color, txt, motivos:[…]} o null sin patas. Parte del peor color de las patas y baja por honestidad:
     · probabilidad conjunta < 10 % → rojo; < 20 % con todo verde → amarillo.
     · ventaja estimada > 50 % → no puede ser verde (amarillo); > 100 % → rojo. Un jugador en 3 patas → amarillo; en 4 o más → rojo.
     · dos de esas alertas a la vez → rojo.
     Los motivos graves van primero en el texto. */
  function veredictoCombinada(legs, c, op) {
    legs = Array.isArray(legs) ? legs : []; c = c || {};
    if (!legs.length) return null;
    var col = legs.some(function (l) { return l.c === 'rojo'; }) ? 'rojo' : legs.some(function (l) { return l.c === 'amarillo'; }) ? 'amarillo' : 'verde';
    var bajar = function (a, b) { return RANGO[b] < RANGO[a] ? b : a; };
    var motivos = [], topes = 0, mx = 0, jMx = '';
    if (c.conj != null && c.conj < 0.10) { col = 'rojo'; motivos.push('Muy improbable: la probabilidad conjunta es menor al 10%. Más patas = más cuota pero mucho más riesgo.'); }
    else if (c.conj != null && c.conj < 0.20 && col === 'verde') col = 'amarillo';
    if (c.ev != null && c.ev > COMB_VENTAJA_ALTA) {
      topes++; col = bajar(col, c.ev > COMB_VENTAJA_ABSURDA ? 'rojo' : 'amarillo');
      motivos.push('Una ventaja de ' + pctSigno(c.ev) + ' no es creíble: casi seguro hay un error en el modelo o en la cuota. No la tomes por verde.');
    }
    var porJug = cuentaPor(legs, 'id');
    Object.keys(porJug).forEach(function (k) { if (porJug[k].length > mx) { mx = porJug[k].length; jMx = porJug[k][0].j; } });
    if (mx >= COMB_REPETIDO) {
      topes++; col = bajar(col, mx >= COMB_REPETIDO_ALTO ? 'rojo' : 'amarillo');
      motivos.push(jMx + ' está en ' + mx + ' patas: dependés de un solo jugador.');
    }
    if (topes >= 2) col = 'rojo';
    var txt = motivos.length ? motivos.join(' ') :
      col === 'verde' ? 'Todas las patas son verdes y la probabilidad conjunta es razonable.' :
      col === 'amarillo' ? 'Riesgo medio: hay patas amarillas o la probabilidad conjunta es baja.' : 'Riesgo alto: incluye patas rojas.';
    return { color: col, txt: txt, motivos: motivos };
  }

  // ----------------------------------------------------------------- v0.11: acierto real (calibración) y fechas
  /* Cuántas líneas (o combinadas) hacen falta para mostrar un porcentaje de acierto real sin engañar. */
  var MUESTRA_LINEAS = 30, MUESTRA_COMBS = 20;
  /* x = {n, aciertos | ganadas} de data/calibracion.json → {k, n, pct (null si la muestra es chica), chica} o null sin casos. */
  function hitReal(x, min) {
    if (!x || !esN(x.n) || x.n <= 0) return null;
    var k = esN(x.aciertos) ? x.aciertos : esN(x.ganadas) ? x.ganadas : 0, tasa = esN(x.tasa) ? x.tasa : k / x.n, chica = x.n < (min || MUESTRA_LINEAS);
    return { k: k, n: x.n, pct: chica ? null : tasa, chica: chica };
  }
  /* «5 de 25 (20%)» o, con muestra chica, «3 de 12 · muestra chica» (sin porcentaje). */
  var txtHitReal = function (h) { return !h ? '' : h.k + ' de ' + h.n + (h.pct == null ? ' · muestra chica' : ' (' + fP(h.pct) + ')'); };
  /* Fecha (AAAA-MM-DD) en Nueva York de un instante: el día operativo corta a la medianoche ET. */
  var fechaET = function (ms) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ms)); };
  var sumarDias = function (f, n) { var d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  /* ¿Una apuesta del día fechaApuesta sigue abierta para el seguimiento en vivo? Es del día de los datos, o del día ET anterior al de ahora
     (los partidos de la noche pasan la medianoche ET y hoy.json puede cambiar de día antes de que terminen). */
  function sigueAbierta(fechaApuesta, fechaDatos, ahoraMs) {
    if (typeof fechaApuesta !== 'string') return false;
    var hoy = fechaET(ahoraMs == null ? Date.now() : ahoraMs);
    return fechaApuesta === fechaDatos || fechaApuesta === hoy || fechaApuesta === sumarDias(hoy, -1);
  }
  /* Firma estable de una combinada (para no registrar dos veces la misma apuesta): jugadores, mercados, líneas y lados + casa, monto y cuota. */
  function firmaApuesta(a) {
    var p = (a.legs || []).map(function (l) { return [l.id, l.m, l.per || '', l.L, l.lado || 'mas'].join(':'); }).sort().join('|');
    var h = 5381, t = [a.fecha, a.casa, Math.round((a.monto || 0) * 100), Math.round((a.cuota || 0) * 1000), p].join('#');
    for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
    return 'a' + String(a.fecha || '').replace(/-/g, '') + (h >>> 0).toString(36);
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
    var minRel = esN(op.minRel) ? op.minRel : BAJA_REL_MIN, pmin = esN(op.pmin) ? op.pmin : BAJA_P_MIN, cmin = esN(op.cuotaMin) ? op.cuotaMin : CUOTA_PREF, mejor = new Map();
    (Array.isArray(grupos) ? grupos : []).forEach(function (g) {
      if (!g || g.per || MERC_BAJAS.indexOf(g.m) < 0 || !g.bj || !esN(g.bj.v) || g.bj.v <= 0 || !Array.isArray(g.bj.sin) || !g.bj.sin.length) return;
      if (!esN(g.L) || (g.est && g.est !== 'Probable') || (op.excluir && op.excluir(g))) return;
      var rel = g.bj.v / Math.max(g.L, 1); if (rel < minRel) return;
      var s = lineaBaja(g);
      if (!s || !esN(s.p) || s.p < pmin || (s.c !== 'verde' && s.c !== 'amarillo') || !esNum(s.cu) || s.cu < cmin) return;
      var prev = mejor.get(g.id);
      if (!prev || rel > prev.rel) mejor.set(g.id, { g: g, s: s, bj: g.bj, rel: rel, sin: g.bj.sin });
    });
    var edge = function (x) { return esN(x.s.edge) ? x.s.edge : -1; };
    var out = Array.from(mejor.values()).sort(function (a, b) { return b.rel - a.rel || edge(b) - edge(a) || a.g.id - b.g.id; });
    return op.limite ? out.slice(0, op.limite) : out;
  }
  // ----------------------------------------------------------------- v0.15: bajas recientes de titulares y ajuste de las sugeridas
  /* g.br = {q: [{id, j, min, pts, perdidos, fig}]}: titulares del equipo de g que hoy son baja y se perdieron como mucho 1 partido antes
     (lo marca scripts/actualizar.py con los resultados guardados). → {n, fig, nombres, corto, largo} o null. */
  var apellido = function (j) { var t = String(j || '').trim().split(/\s+/); if (t.length > 1 && /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(t[t.length - 1])) t.pop(); return t.length > 1 ? t.slice(1).join(' ') : t[0] || ''; };
  function bajaReciente(g) {
    var q = g && g.br && Array.isArray(g.br.q) ? g.br.q.filter(function (b) { return b && b.j; }) : [];
    if (!q.length) return null;
    var fig = q.some(function (b) { return b.fig === true; });
    return { n: q.length, fig: fig, q: q, nombres: q.map(function (b) { return b.j; }), corto: 'Sin ' + q.map(function (b) { return apellido(b.j); }).join(', '),
      largo: 'Baja reciente de ' + (q.length === 1 ? (q[0].fig ? 'una figura' : 'un titular') : q.length + ' titulares') + ' de su equipo: ' + q.map(txtBaja).join('; ') + '.' };
  }
  function txtBaja(b) {
    return b.j + ' (' + (esN(b.min) ? Math.round(b.min) + ' min' : 'titular') + (esN(b.pts) ? ', ' + fL(Math.round(b.pts * 10) / 10) + ' pts' : '') +
      (b.perdidos === 0 ? ', primer partido sin él' : b.perdidos === 1 ? ', segundo partido sin él' : '') + ')';
  }
  /* Fila de una tabla de «qué se cumple más» de calibracion.json (cumple.tablas) cuyo nombre empieza con `empieza`. */
  function filaCumple(cal, idTabla, empieza) {
    var t = cal && cal.cumple && Array.isArray(cal.cumple.tablas) ? cal.cumple.tablas.find(function (x) { return x && x.id === idTabla; }) : null;
    return t && Array.isArray(t.filas) ? t.filas.find(function (f) { return f && typeof f.k === 'string' && f.k.indexOf(empieza) === 0; }) || null : null;
  }
  /* Probabilidad de una pata corrida `delta` en escala logit (delta ≤ 0: nunca sube). Sirve para la «probabilidad ajustada» de las sugeridas. */
  function ajustarP(p, delta) {
    if (!esN(p) || !esN(delta) || delta >= 0 || p <= 0 || p >= 1) return p;
    return 1 / (1 + Math.exp(-(Math.log(p / (1 - p)) + delta)));
  }
  /* cal.sugeridas.ajuste → delta a aplicar (0 si no hay, no alcanza la muestra o no es una baja). */
  function deltaSugeridas(cal) {
    var a = cal && cal.sugeridas && cal.sugeridas.ajuste;
    return a && a.aplicado === true && esN(a.delta) && a.delta < 0 ? Math.max(-1, a.delta) : 0;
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
  /* Cuotas mínimas que ofrece el filtro de Líneas («Más filtros»). Cualquier otro valor → la prioritaria (1,40). */
  var CUOTAS_FILTRO = [1.30, 1.40, 1.50, 1.60, 1.80, 2.00];
  var leerCuotaMin = function (v) { var x = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return CUOTAS_FILTRO.filter(function (c) { return Math.abs(c - x) < 1e-9; })[0] || CUOTA_PREF; };
  /* El registro de partidos (tg) no viaja en hoy.json: está en data/tg.json y hoy.json marca con htg = true los grupos que lo tienen.
     Se baja una sola vez, la primera vez que hace falta (página del jugador, IA), y queda en memoria; la página lo pide con ?h=<tg_hash de hoy.json>
     (así nunca usa uno de otra corrida y el navegador lo conserva entre corridas livianas). Un hoy.json anterior trae g.tg adentro: sigue sirviendo. */
  var TG = { url: null, mapa: null, promesa: null };
  /* Registro de un grupo: el que trae adentro o el de tg.json si ya se bajó (null si no hay o todavía no llegó). */
  function tgDe(g) {
    if (!g) return null;
    if (Array.isArray(g.tg) && g.tg.length) return g.tg;
    return TG.mapa && Array.isArray(TG.mapa[gkey(g)]) ? TG.mapa[gkey(g)] : null;
  }
  /* Pide tg.json (una vez; un fallo se reintenta una vez y no queda en memoria: el pedido siguiente vuelve a probar). d = hoy.json (para tg_hash).
     Devuelve una promesa del mapa {clave de grupo: registro}. fetchFn: solo para pruebas. */
  function cargarTg(d, fetchFn) {
    var hash = d && typeof d.tg_hash === 'string' && /^[0-9a-f]{8,64}$/.test(d.tg_hash) ? d.tg_hash : '';
    var url = 'data/tg.json' + (hash ? '?h=' + hash : '');
    if (TG.promesa && TG.url === url) return TG.promesa;
    var f = fetchFn || (typeof fetch !== 'undefined' ? fetch.bind(null) : null);
    if (!f) return Promise.reject(new Error('este navegador no puede pedir archivos'));
    var intento = function (n) {
      return f(url, hash ? undefined : { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error(r.status === 404 ? 'no está data/tg.json' : 'HTTP ' + r.status);
        return r.json();
      }).then(function (doc) {
        if (!doc || !doc.tg || typeof doc.tg !== 'object' || Array.isArray(doc.tg)) throw new Error('formato inesperado');
        return doc.tg;
      }).catch(function (e) {
        if (n <= 1) throw e;
        return new Promise(function (ok) { setTimeout(ok, 900); }).then(function () { return intento(n - 1); });
      });
    };
    TG.url = url; TG.mapa = null;
    var p = intento(2).then(function (m) { if (TG.promesa === p) TG.mapa = m; return m; });
    TG.promesa = p;
    p.catch(function () { if (TG.promesa === p) { TG.promesa = null; TG.url = null; } });
    return p;
  }
  /* Solo para pruebas: deja el registro cargado (o, con null, lo descarga de la memoria). */
  function fijarTg(mapa) { TG.mapa = mapa || null; TG.url = mapa ? 'data/tg.json' : null; TG.promesa = mapa ? Promise.resolve(mapa) : null; }

  /* Filas válidas del registro tg (del más viejo al más nuevo): [valor, min, local, margen, b2b, fecha, rival, temporada]. */
  var filasTg = function (tg) { return (Array.isArray(tg) ? tg : []).filter(function (r) { return Array.isArray(r) && esN(r[0]); }); };
  /* Partidos de una ventana: los últimos N o los de esta temporada (r[7] === 1). */
  function filasVentana(tg, v) {
    var f = filasTg(tg);
    if (v === 't') return f.filter(function (r) { return r[7] === 1; });
    var n = { l5: 5, l10: 10, l20: 20, u50: 50 }[v] || f.length;
    return f.slice(Math.max(0, f.length - n));
  }
  /* Acierto de la línea L en cada ventana del registro: {l5: {k, n, p}, …}; p = null sin partidos. «Superar» = valor > L.
     Es la misma cuenta (contarLinea, más abajo) que usan aciertoLinea y las líneas cercanas: una sola regla para la tabla, los chips y las tiras. */
  function aciertos(tg, L) {
    var out = {};
    VENT_ID.forEach(function (v) { var x = contarLinea(tg, L, v); out[v] = { k: x.k, n: x.n, p: x.p }; });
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
  // ----------------------------------------------------------------- v0.12: líneas cercanas y «probar otra línea»
  /* Con menos partidos que esto el porcentaje cambia mucho por azar: se avisa «muestra chica». */
  var MUESTRA_CHICA = 10, LINEA_MAX = 999;
  var NOMINAL = { l5: 5, l10: 10, l20: 20 };            // partidos que pide cada ventana (la temporada y los últimos 50 no tienen tamaño fijo)
  /* Lo que el usuario escribe («22,5», «22.5», 22.5) → {ok: true, L} o {ok: false, motivo: 'vacia' | 'invalida' | 'no_positiva' | 'muy_alta' | 'decimales'}.
     Línea válida: mayor que 0, hasta 999 y con un solo decimal (la app muestra las líneas con uno). */
  function leerLinea(txt) {
    if (txt == null || (typeof txt === 'string' && !txt.trim())) return { ok: false, motivo: 'vacia' };
    var v = typeof txt === 'number' ? txt : leerDecimal(txt, false);
    if (typeof txt === 'string' && /^\s*-/.test(txt)) return { ok: false, motivo: 'no_positiva' };
    if (!esN(v)) return { ok: false, motivo: 'invalida' };
    if (v <= 0) return { ok: false, motivo: 'no_positiva' };
    if (v > LINEA_MAX) return { ok: false, motivo: 'muy_alta' };
    if (Math.abs(v * 10 - Math.round(v * 10)) > 1e-9) return { ok: false, motivo: 'decimales' };
    return { ok: true, L: Math.round(v * 10) / 10 };
  }
  var MOTIVO_LINEA = { vacia: 'Escribí una línea, por ejemplo 22,5.', invalida: 'No entiendo esa línea: escribí un número, por ejemplo 22,5.',
    no_positiva: 'La línea tiene que ser mayor que 0, por ejemplo 22,5.', muy_alta: 'Esa línea es demasiado alta: probá con un valor menor que ' + LINEA_MAX + '.',
    decimales: 'Usá como máximo un decimal, por ejemplo 22,5.' };
  var txtMotivoLinea = function (m) { return MOTIVO_LINEA[m] || MOTIVO_LINEA.invalida; };
  /* Acierto de UNA línea en UNA ventana del registro tg: {k, n, e, p, ventana, de, corta, chica} o null si la línea no es válida.
     k = partidos que la superaron (valor > L, igual que el resto de la página), n = partidos de la ventana, e = partidos que igualaron la línea
     (solo pasa con líneas enteras: en una apuesta real se anulan; acá no cuentan como «superó»), p = k / n (null sin partidos),
     de = tamaño pedido (5, 10, 20; null en temporada y últimos 50), corta = la ventana tiene menos partidos que los pedidos,
     chica = menos de MUESTRA_CHICA partidos (los últimos 5 no se marcan: ya son 5). ventana = id de VENTANAS; otra cosa = todo el registro. */
  function aciertoLinea(registro, linea, ventana) {
    var l = leerLinea(linea); return l.ok ? contarLinea(registro, l.L, ventana) : null;
  }
  /* La cuenta, sin validar la línea (las de Betano ya vienen bien). */
  function contarLinea(registro, L, ventana) {
    var v = esVentana(ventana) ? ventana : 'todo', filas = v === 'todo' ? filasTg(registro) : filasVentana(registro, v);
    var k = 0, e = 0;
    filas.forEach(function (r) { if (r[0] > L) k++; else if (r[0] === L) e++; });
    var n = filas.length, de = NOMINAL[v] || null;
    return { k: k, n: n, e: e, p: n ? k / n : null, ventana: v, de: de, corta: de != null && n < de, chica: v !== 'l5' && n < MUESTRA_CHICA };
  }
  /* Registro de respaldo cuando el mercado no trae tg: sus últimos 10 valores (sin fecha ni rival), con la forma de las filas de tg. */
  function filasDeUlt(g) {
    var ult = (g && Array.isArray(g.ult) ? g.ult : []).filter(esN);
    return ult.map(function (v) { return [v, null, null, null, null, null, null, 1]; });
  }
  /* Una fila de «líneas cercanas» para la línea L (sirve para las cercanas y para «probar otra línea»). Devuelve null si L no es válida.
     registro = tg del grupo (o vacío: se usan los últimos 10 valores de g.ult). La cuota sale del paso publicado con esa línea; sin paso
     no hay cuota, ni modelo, ni ventaja, ni semáforo (salen de la cuota): solo historial.
     {L, cuota, paso, principal, tasas: {l5, l10, l20, t}, tira: [{v, fecha, rival, local, previa, res: 'si'|'no'|'igual'}] (hasta 10, del más viejo al más nuevo),
      superoUlt: {k, n, e}, partidos, fuente: 'registro' | 'ult' | 'ninguna', chica, hayIguales}. */
  function filaLinea(g, registro, linea) {
    var l = leerLinea(linea); if (!l.ok || !g) return null;
    var L = l.L, filas = filasTg(registro), fuente = filas.length ? 'registro' : 'ult';
    if (fuente === 'ult') { filas = filasDeUlt(g); if (!filas.length) fuente = 'ninguna'; }
    var paso = (Array.isArray(g.pasos) ? g.pasos : []).find(function (s) { return esN(s.L) && Math.abs(s.L - L) < 1e-9; }) || null;
    var desdePaso = paso ? aciertosPaso(paso) : null, tasas = {};
    ['l5', 'l10', 'l20', 't'].forEach(function (v) {
      var a = filas.length ? aciertoLinea(filas, L, v) : null;
      // sin registro, L20 y temporada no se pueden calcular de 10 valores: solo se muestran las que publica el script para las líneas con cuota
      if (fuente !== 'registro' && (v === 'l20' || v === 't')) a = null;
      if (a && a.n) { tasas[v] = a; return; }
      var x = fuente !== 'registro' && desdePaso && desdePaso[v] && desdePaso[v].n ? desdePaso[v] : null;
      tasas[v] = x ? { k: x.k, n: x.n, e: 0, p: x.p, ventana: v, de: NOMINAL[v] || null, corta: NOMINAL[v] ? x.n < NOMINAL[v] : false, chica: v !== 'l5' && x.n < MUESTRA_CHICA, delScript: true }
        : { k: 0, n: 0, e: 0, p: null, ventana: v, de: NOMINAL[v] || null, corta: false, chica: false, sin: true };
    });
    var ult = filas.slice(Math.max(0, filas.length - 10)), iguales = 0;
    var tira = ult.map(function (r) {
      var res = r[0] > L ? 'si' : r[0] === L ? 'igual' : 'no'; if (res === 'igual') iguales++;
      return { v: r[0], fecha: r[5] || null, rival: r[6] || null, local: r[2] === 1 ? true : r[2] === 0 ? false : null, previa: r[7] === 0, res: res };
    });
    return { L: L, cuota: paso && esNum(paso.cu) ? +paso.cu : null, paso: paso, principal: esN(g.L) && Math.abs(g.L - L) < 1e-9, tasas: tasas, tira: tira,
      superoUlt: { k: tira.filter(function (x) { return x.res === 'si'; }).length, n: tira.length, e: iguales },
      partidos: filas.length, fuente: fuente, chica: filas.length < MUESTRA_CHICA, hayIguales: iguales > 0 };
  }
  /* Paso natural entre líneas: 1 (las líneas de Betano son x,5: de 22,5 a 23,5); si el mercado publica líneas más juntas, la menor distancia (mínimo 0,5). */
  function pasoLineas(g) {
    var Ls = (g && Array.isArray(g.pasos) ? g.pasos : []).map(function (s) { return s.L; }).filter(esN).sort(function (a, b) { return a - b; }), m = 1;
    for (var i = 1; i < Ls.length; i++) { var d = Math.round((Ls[i] - Ls[i - 1]) * 2) / 2; if (d > 0 && d < m) m = d; }
    return m;
  }
  /* Líneas alrededor de la elegida (opciones.L; si no, la principal de Betano): `abajo` escalones por debajo y `arriba` por encima (3 y 3 por defecto),
     del paso natural del mercado, sin pasar de 0 ni repetir. Cada una con su fila de filaLinea. Si el mercado publica una línea que cae dentro del rango
     pero fuera de la grilla, también entra. Devuelve {centro, paso, fuente, partidos, chica, corto, filas: [filaLinea…] de menor a mayor línea} o null sin línea de referencia.
     corto = el mercado no trae el registro completo (solo últimos 10) o tiene menos de 20 partidos. */
  function lineasCercanas(g, registro, opciones) {
    var op = opciones || {}, c = leerLinea(op.L != null ? op.L : g && g.L);
    if (!g || !c.ok) return null;
    var paso = op.paso > 0 ? +op.paso : pasoLineas(g), ab = esN(op.abajo) ? op.abajo : 3, ar = esN(op.arriba) ? op.arriba : 3, Ls = [];
    var r1 = function (x) { return Math.round(x * 100) / 100; };
    for (var i = -ab; i <= ar; i++) { var x = r1(c.L + i * paso); if (x > 0 && x <= LINEA_MAX) Ls.push(x); }
    var lo = Ls[0], hi = Ls[Ls.length - 1];
    (Array.isArray(g.pasos) ? g.pasos : []).forEach(function (s) { if (esN(s.L) && s.L >= lo && s.L <= hi && Ls.indexOf(s.L) < 0) Ls.push(s.L); });
    Ls.sort(function (a, b) { return a - b; });
    var filas = Ls.map(function (L) { return filaLinea(g, registro, L); }).filter(Boolean), f0 = filas[0] || { fuente: 'ninguna', partidos: 0, chica: true };
    return { centro: c.L, paso: paso, fuente: f0.fuente, partidos: f0.partidos, chica: f0.chica, corto: f0.fuente !== 'registro' || f0.partidos < 20, filas: filas };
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
  var historialCompleto = function (g) { return !!(g && g.htg) || filasTg(tgDe(g)).length > 0; };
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
    // por ventaja, las filas «revisá» (más de 15 puntos: casi siempre ruido) van después de las confiables, también ordenadas de mayor a menor
    var tier = function (x) { return orden === 'edge' && ventajaAlta(x.s.edge) ? 0 : 1; };
    return lista.map(function (x, i) { return { x: x, k: key(x), t: tier(x), i: i }; }).sort(function (a, b) {
      return b.t - a.t || b.k - a.k || num(b.x.s.p) - num(a.x.s.p) || String(a.x.g.j).localeCompare(String(b.x.g.j), 'es') || a.i - b.i;
    }).map(function (o) { return o.x; });
  }
  /* Una fila por jugador: [{id, j, lider: {g, s}, resto: [{g, s}…]}] en el orden de la lista (el líder es su fila mejor ubicada; el resto,
     sus otros mercados en el mismo orden). No modifica la lista. */
  function agruparPorJugador(lista) {
    var por = new Map(), out = [];
    (Array.isArray(lista) ? lista : []).forEach(function (x) {
      var o = por.get(x.g.id);
      if (!o) { o = { id: x.g.id, j: x.g.j, lider: x, resto: [] }; por.set(x.g.id, o); out.push(o); } else o.resto.push(x);
    });
    return out;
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

  /* ---- Logos de equipos (CDN público de la NBA, igual que las fotos; no se copia nada al repo).
     Código → [id de franquicia NBA, nombre]. Los códigos de hoy.json son los de ESPN/LudoProps; los alias cubren las otras grafías. */
  var EQUIPOS = {
    ATL: [1610612737, 'Atlanta Hawks'], BOS: [1610612738, 'Boston Celtics'], CLE: [1610612739, 'Cleveland Cavaliers'], NOP: [1610612740, 'New Orleans Pelicans'],
    CHI: [1610612741, 'Chicago Bulls'], DAL: [1610612742, 'Dallas Mavericks'], DEN: [1610612743, 'Denver Nuggets'], GSW: [1610612744, 'Golden State Warriors'],
    HOU: [1610612745, 'Houston Rockets'], LAC: [1610612746, 'Los Angeles Clippers'], LAL: [1610612747, 'Los Angeles Lakers'], MIA: [1610612748, 'Miami Heat'],
    MIL: [1610612749, 'Milwaukee Bucks'], MIN: [1610612750, 'Minnesota Timberwolves'], BKN: [1610612751, 'Brooklyn Nets'], NYK: [1610612752, 'New York Knicks'],
    ORL: [1610612753, 'Orlando Magic'], IND: [1610612754, 'Indiana Pacers'], PHI: [1610612755, 'Philadelphia 76ers'], PHX: [1610612756, 'Phoenix Suns'],
    POR: [1610612757, 'Portland Trail Blazers'], SAC: [1610612758, 'Sacramento Kings'], SAS: [1610612759, 'San Antonio Spurs'], OKC: [1610612760, 'Oklahoma City Thunder'],
    TOR: [1610612761, 'Toronto Raptors'], UTA: [1610612762, 'Utah Jazz'], MEM: [1610612763, 'Memphis Grizzlies'], WAS: [1610612764, 'Washington Wizards'],
    DET: [1610612765, 'Detroit Pistons'], CHA: [1610612766, 'Charlotte Hornets']
  };
  var ALIAS_EQUIPO = { GS: 'GSW', NY: 'NYK', SA: 'SAS', NO: 'NOP', NOR: 'NOP', UTAH: 'UTA', WSH: 'WAS', PHO: 'PHX', BRK: 'BKN', CHO: 'CHA' };
  var eqCodigo = function (c) { var k = String(c == null ? '' : c).trim().toUpperCase(); k = ALIAS_EQUIPO[k] || k; return EQUIPOS.hasOwnProperty(k) ? k : ''; };
  /* Id de franquicia NBA de un código (con alias), o null. */
  function idEquipo(c) { var k = eqCodigo(c); return k ? EQUIPOS[k][0] : null; }
  function nombreEquipo(c) { var k = eqCodigo(c); return k ? EQUIPOS[k][1] : ''; }
  /* Versión «D» (para fondos oscuros): la «L» pierde los negros y azules marinos (Spurs, Heat, Pelicans, Jazz…) sobre el fondo de la app. */
  var logoUrl = function (id) { return 'https://cdn.nba.com/logos/nba/' + id + '/global/D/logo.svg'; };
  var logosFallidos = {};   // ids cuyo logo no cargó: no se vuelve a pedir (se ve solo el código)
  /* Marca (o desmarca, con false) que el logo de ese id no cargó. */
  function logoFallido(id, si) { if (si === false) delete logosFallidos[id]; else logosFallidos[id] = true; }
  /* <img> del logo del equipo (tam px, cuadrado fijo: no mueve el layout). alt vacío porque el código ya está al lado como texto;
     con conNombre (no hay código a la vista) el alt es el nombre del equipo. Código desconocido o logo que ya falló → ''. */
  function logoEquipo(codigo, tam, conNombre) {
    var k = eqCodigo(codigo); if (!k || logosFallidos[EQUIPOS[k][0]]) return '';
    var t = tam || 18, id = EQUIPOS[k][0];
    return '<img class="logo-eq" src="' + logoUrl(id) + '" width="' + t + '" height="' + t + '" loading="lazy" decoding="async" alt="' + (conNombre ? EQUIPOS[k][1] : '') +
      '" referrerpolicy="no-referrer" data-eqid="' + id + '">';
  }

  // ----------------------------------------------------------------- «Mis filtros» de Líneas (filtros.js): criterios guardados con nombre
  /* Se guardan solo criterios estables (el partido elegido y la búsqueda cambian a diario y no entran).
     Formato en localStorage: {v: 1, filtros: [{id, nombre, f: {minP, colores, grupo, mercado, soloCompleto, ocultarBajas, orden, acierto}}]}. */
  var FILTROS_MAX = 8, NOMBRE_FILTRO_MAX = 24;
  var FILTRO_PROBS = [0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90], FILTRO_GRUPOS = ['principales', 'todos', 'pts', 'reb', 'ast', 'combos', 'otros'], FILTRO_COLORES = ['verde', 'amarillo', 'rojo'];
  var nombreFiltro = function (t) { return String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOMBRE_FILTRO_MAX).trim(); };
  var claveNombre = function (t) { return nombreFiltro(t).toLowerCase(); };
  /* Criterios de Líneas → criterios limpios o null si no se pueden usar (valores fuera de los que ofrecen los controles). */
  function leerCriterios(f) {
    if (!f || typeof f !== 'object') return null;
    var p = f.minP === 'rec' ? 'rec' : FILTRO_PROBS.filter(function (x) { return typeof f.minP === 'number' && Math.abs(x - f.minP) < 1e-9; })[0];
    if (p == null || !Array.isArray(f.colores) || FILTRO_GRUPOS.indexOf(f.grupo) < 0 || ORDENES.indexOf(f.orden) < 0 || !esVentana(f.acierto)) return null;
    if (f.mercado != null && typeof f.mercado !== 'string') return null;
    var mercado = f.mercado || ''; if (mercado && !/^[a-z0-9_]{1,12}$/.test(mercado)) return null;
    return { minP: p, colores: FILTRO_COLORES.filter(function (c) { return f.colores.indexOf(c) >= 0; }), grupo: f.grupo, mercado: mercado,
      soloCompleto: f.soloCompleto === true, ocultarBajas: f.ocultarBajas === true, orden: f.orden, acierto: f.acierto };
  }
  var mismosCriterios = function (a, b) { return !!a && !!b && JSON.stringify(leerCriterios(a)) === JSON.stringify(leerCriterios(b)); };
  /* Lo guardado (cualquier cosa que haya en localStorage) → lista válida: sin repetidos, hasta FILTROS_MAX. Basura → []. */
  function leerFiltrosGuardados(x) {
    var arr = x && typeof x === 'object' && x.v === 1 && Array.isArray(x.filtros) ? x.filtros : [], out = [], ids = {}, nombres = {};
    arr.forEach(function (it) {
      if (!it || typeof it !== 'object' || out.length >= FILTROS_MAX) return;
      var f = leerCriterios(it.f), nombre = nombreFiltro(it.nombre), id = typeof it.id === 'string' && /^f\d{1,6}$/.test(it.id) ? it.id : '';
      if (!f || !nombre || !id || ids[id] || nombres[claveNombre(nombre)]) return;
      ids[id] = nombres[claveNombre(nombre)] = 1; out.push({ id: id, nombre: nombre, f: f });
    });
    return out;
  }
  var serializarFiltros = function (lista) { return { v: 1, filtros: lista }; };
  function idFiltro(lista) { var n = 1; while (lista.some(function (x) { return x.id === 'f' + n; })) n++; return 'f' + n; }
  /* Guarda los criterios con un nombre: si ya hay uno con ese nombre (sin distinguir mayúsculas) lo actualiza.
     → {lista, estado: 'nuevo' | 'actualizado' | 'lleno' | 'sin-nombre' | 'invalido', filtro}. No modifica la lista que recibe. */
  function guardarFiltro(lista, nombre, criterios) {
    var n = nombreFiltro(nombre), f = leerCriterios(criterios), k = claveNombre(n);
    if (!n) return { lista: lista, estado: 'sin-nombre' };
    if (!f) return { lista: lista, estado: 'invalido' };
    var i = -1; lista.forEach(function (x, j) { if (claveNombre(x.nombre) === k) i = j; });
    if (i >= 0) { var nueva = lista.slice(); nueva[i] = { id: lista[i].id, nombre: n, f: f }; return { lista: nueva, estado: 'actualizado', filtro: nueva[i] }; }
    if (lista.length >= FILTROS_MAX) return { lista: lista, estado: 'lleno' };
    var nuevo = { id: idFiltro(lista), nombre: n, f: f };
    return { lista: lista.concat([nuevo]), estado: 'nuevo', filtro: nuevo };
  }
  /* → {lista, estado: 'ok' | 'sin-nombre' | 'repetido' | 'no-existe'} */
  function renombrarFiltro(lista, id, nombre) {
    var n = nombreFiltro(nombre), k = claveNombre(n), i = -1; lista.forEach(function (x, j) { if (x.id === id) i = j; });
    if (i < 0) return { lista: lista, estado: 'no-existe' };
    if (!n) return { lista: lista, estado: 'sin-nombre' };
    if (lista.some(function (x) { return x.id !== id && claveNombre(x.nombre) === k; })) return { lista: lista, estado: 'repetido' };
    var nueva = lista.slice(); nueva[i] = { id: id, nombre: n, f: lista[i].f };
    return { lista: nueva, estado: 'ok', filtro: nueva[i] };
  }
  /* → {lista, filtro (el borrado), pos (dónde estaba)} */
  function borrarFiltro(lista, id) {
    var pos = -1; lista.forEach(function (x, j) { if (x.id === id) pos = j; });
    if (pos < 0) return { lista: lista, filtro: null, pos: -1 };
    return { lista: lista.filter(function (x) { return x.id !== id; }), filtro: lista[pos], pos: pos };
  }
  /* Vuelve a meter un filtro borrado (Deshacer) en su lugar, si hay lugar y su nombre sigue libre. */
  function restaurarFiltro(lista, filtro, pos) {
    if (!filtro || lista.length >= FILTROS_MAX || lista.some(function (x) { return x.id === filtro.id || claveNombre(x.nombre) === claveNombre(filtro.nombre); })) return lista;
    var nueva = lista.slice(); nueva.splice(Math.max(0, Math.min(pos, nueva.length)), 0, filtro); return nueva;
  }

  return { fL: fL, fC: fC, fP: fP, fMonto: fMonto, fmtML: fmtML, leerDecimal: leerDecimal, leerCuota: leerCuota, leerMonto: leerMonto,
    cuotaB365: cuotaB365, mejorCasa: mejorCasa, b365Mejor: b365Mejor, urlB365: urlB365,
    corto: corto, etiquetas: etiquetas, gkey: gkey, cuotaDe: cuotaDe, nuevaPata: nuevaPata, refrescarPata: refrescarPata, recPaso: recPaso, RANGO: RANGO,
    splits: splits, contextoHoy: contextoHoy, tipoMercado: tipoMercado, armarCombinada: armarCombinada,
    CUOTA_MIN: CUOTA_MIN, CUOTA_PREF: CUOTA_PREF, recLinea: recLinea, filtrarCuotaMin: filtrarCuotaMin, iniciales: iniciales,
    VENTANAS: VENTANAS, esVentana: esVentana, leerVentana: leerVentana, CUOTAS_FILTRO: CUOTAS_FILTRO, leerCuotaMin: leerCuotaMin, filasTg: filasTg, tgDe: tgDe, cargarTg: cargarTg, fijarTg: fijarTg, filasVentana: filasVentana, aciertos: aciertos, aciertosPaso: aciertosPaso,
    leerLinea: leerLinea, txtMotivoLinea: txtMotivoLinea, aciertoLinea: aciertoLinea, filaLinea: filaLinea, lineasCercanas: lineasCercanas, pasoLineas: pasoLineas, MUESTRA_CHICA: MUESTRA_CHICA,
    ventanaGrafico: ventanaGrafico, nivelAcierto: nivelAcierto, insignias: insignias, INSIGNIA: INSIGNIA, fEdge: fEdge, fEv: fEv,
    VENTAJA_ALTA: VENTAJA_ALTA, historialCompleto: historialCompleto, ventajaAlta: ventajaAlta, partidosPaso: partidosPaso,
    ORDENES: ORDENES, ordenarLista: ordenarLista, resumenValores: resumenValores, pasoRotulos: pasoRotulos,
    esMasNuevo: esMasNuevo, ordenarMercados: ordenarMercados, hrefJugador: hrefJugador, leerRutaJugador: leerRutaJugador, lineaInicial: lineaInicial,
    beneficiadosBajas: beneficiadosBajas, lineaBaja: lineaBaja, fSigno: fSigno, MERC_BAJAS: MERC_BAJAS,
    EQUIPOS: EQUIPOS, idEquipo: idEquipo, nombreEquipo: nombreEquipo, logoUrl: logoUrl, logoEquipo: logoEquipo, logoFallido: logoFallido,
    ESTADOS: ESTADOS, SIN_LESION: SIN_LESION, estadoJugador: estadoJugador, esDudoso: esDudoso, txtEstado: txtEstado,
    escalera: escalera, totales: totales, cuotaTotalPatas: cuotaTotalPatas, calcularCombinada: calcularCombinada, etiquetaFuente: etiquetaFuente,
    avisosCombinada: avisosCombinada, veredictoCombinada: veredictoCombinada, agruparPorJugador: agruparPorJugador,
    bajaReciente: bajaReciente, txtBaja: txtBaja, filaCumple: filaCumple, ajustarP: ajustarP, deltaSugeridas: deltaSugeridas,
    MUESTRA_LINEAS: MUESTRA_LINEAS, MUESTRA_COMBS: MUESTRA_COMBS, hitReal: hitReal, txtHitReal: txtHitReal, fechaET: fechaET, sumarDias: sumarDias, sigueAbierta: sigueAbierta, firmaApuesta: firmaApuesta,
    FILTROS_MAX: FILTROS_MAX, NOMBRE_FILTRO_MAX: NOMBRE_FILTRO_MAX, nombreFiltro: nombreFiltro, leerCriterios: leerCriterios, mismosCriterios: mismosCriterios, leerFiltrosGuardados: leerFiltrosGuardados,
    serializarFiltros: serializarFiltros, guardarFiltro: guardarFiltro, renombrarFiltro: renombrarFiltro, borrarFiltro: borrarFiltro, restaurarFiltro: restaurarFiltro };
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
  var CLAVE_TICKET = 'nba_semaforo_ticket_v2', CLAVE_GUARDADAS = 'nba_semaforo_guardadas_v2', CLAVE_NOMBRES = 'nba_semaforo_nombres_v1', CLAVE_ACIERTO = 'nba_semaforo_acierto_v1', CLAVE_TOP = 'nba_semaforo_top_v1';
  var CLAVE_AVISOS = 'nba_semaforo_avisos_v1', CLAVE_LES_VISTO = 'nba_semaforo_les_visto_v1';     // «Lesiones al minuto»: avisos del navegador y lo último visto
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
    minP: 0.60, cuotaMin: U.CUOTA_PREF, q: '', mercado: '', orden: 'edge', soloCompleto: false, menos: false, ocultarBajas: false, soloBajaRec: false, soloB365: false,
    mostrar: PAGINA, ticket: [], guardadas: [], stake: 1000, lista: [], pos: new Map(), pintadas: new Set(), notaTicket: '',
    jug: [], expandidos: new Set(), tarjetaTicket: null, cal: null,
    // secciones: vista visible, última vista principal (no «combinada»), scroll por vista y qué falta pintar
    vista: '', ultimaPrincipal: 'partidos', scroll: {}, sucio: { filtro: true }, hecho: {},
    porId: new Map(), porGid: new Map(), porJugador: new Map(), porNombre: new Map(), nombres: {},
    acierto: 'l10', sinFoto: new Set(),
    // «Las 10 que más vienen saliendo» (Partidos): ventana y pestaña (mercado) elegidas, qué ventanas traen los datos y la lista [{g, s, v, h, n}]
    top: { ventana: 'l10', pestana: 'pts', disp: {}, lista: [] },
    // página del jugador: ruta pedida ({id, m, per, L}), dirección actual (cambia sin historial al elegir mercado o línea),
    // pestaña desde la que se abrió y cuántas navegaciones internas hubo (para que «Volver» use el historial)
    jugador: null, hashJugador: '', origenJugador: 'lineas', saltos: 0,
    // «Lesiones al minuto»: documento leído (data/lesiones.json ya validado), índice del día, estados oficiales que mandan (por gkey), novedades,
    // día y filtro elegidos, y desde cuándo una novedad cuenta como «nueva» (lo último visto al abrir la página)
    les: { doc: null, nuevo: null, idx: null, estados: null, items: [], claves: null, dia: 'hoy', todas: false, abierto: false, esperando: false, resuelto: false,
      pedido: 0, base: null, html: null, aLaVista: false }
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
    pedirLesiones();                         // en paralelo con hoy.json (pesa mucho menos: casi siempre llega antes y se pinta todo junto)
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
      $$('#partidos').innerHTML = ''; $$('#lineas').innerHTML = ''; $$('#seguimiento').innerHTML = ''; $$('#partidos').removeAttribute('aria-busy');   // fuera los esqueletos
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
    S.porNombre = new Map();                 // equipo + nombre normalizado → id (para cruzar el reporte de lesiones cuando no trae el id)
    if (L) pj.forEach(function (a, id) { var k = a[0].eq + '|' + L.clave(a[0].j); if (!S.porNombre.has(k)) S.porNombre.set(k, id); });
    S.porGid = new Map(d.partidos.map(function (p) { return [p.gid, p]; }));
    S.empezado = new Map();
    d.partidos.forEach(function (p) { var e = +p.estado; if (e && e !== 1) S.empezado.set(p.gid, e); });
    leerControles();

    S.guardadas = lista(leer(CLAVE_GUARDADAS, [])).filter(function (x) { return x && typeof x === 'object' && Array.isArray(x.legs); });
    var t = leer(CLAVE_TICKET, null);
    if (t && typeof t === 'object') {
      if (typeof t.stake === 'number' && isFinite(t.stake) && t.stake >= 0) S.stake = t.stake;
      if (t.fecha !== d.fecha) archivarTicketViejo(t);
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
    if (L) { var visto = leerVistoLes(); S.les.base = visto ? Date.parse(visto) : null; tomarLesiones(); }   // si lesiones.json ya llegó, todo se pinta de una con el estado oficial
    cabecera(); partidos(); pintarLes(); calcularTop(); pintarTop(); calcularBajas(); pintarBajas(); selectorPartidos(); selectorMercados();
    MODULOS.forEach(function (m) { if (window[m] && window[m].init) window[m].init(APP); });
    enlazar(); enlazarLes(); enlazarArmador(); pintarTicket(); pintarGuardadas();
    if (!esMovil()) $$('#mas-filtros').open = true;
    enrutar({ inicial: true });              // pinta solo la sección visible (Líneas, Sugeridas y Método se pintan al entrar)
    // Las sugeridas no hacen falta para el primer pintado: se calculan en una tarea aparte, después del frame.
    despues(function () { enReposo(function () { prepararSugeridas(); recordarNombres(); cargarCalibracion(); }); });
    if (!window.__sinVigilancia) { vigilarDatos(); vigilarLesiones(); }
  }

  /* Día operativo: el del tablero (hoy.json, en hora de Nueva York; corta a la medianoche ET). Cuando el tablero pasa a otro día, la combinada abierta
     del día anterior no se pierde en silencio: queda en «Combinadas guardadas» (marcada «sin registrar») y se puede volver a cargar. Idempotente por día. */
  function archivarTicketViejo(t) {
    try {
      var legs = lista(t.legs).filter(function (l) { return l && typeof l === 'object' && l.j && esNumero(+l.L); });
      if (!legs.length || typeof t.fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.fecha)) return;
      var id = 'tk-' + t.fecha;
      if (S.guardadas.some(function (x) { return x.id === id; })) return;
      var completas = legs.every(function (l) { return esNumero(l.p) && l.gid != null && l.m; }), c = completas ? U.calcularCombinada(legs, window.Correlacion) : { cuota: null, conj: null };
      S.guardadas.unshift({ id: id, auto: true, nombre: 'Combinada del ' + diaMes(t.fecha), fecha: t.fecha, legs: legs, cuota: c.cuota, p: c.conj });
      guardar(CLAVE_GUARDADAS, S.guardadas.slice(0, 50));
      var txt = 'Tu combinada del ' + diaMes(t.fecha) + ' quedó guardada en «Combinadas guardadas» (sin registrar), porque cambió el día de los datos.';
      S.notaTicket = txt; avisoGlobal(txt);
      guardarTicket();                                          // el ticket de hoy arranca vacío (misma fecha que los datos)
    } catch (e) { /* ticket ilegible: se descarta como antes */ }
  }

  /* Bug de «Atrás» desde otra página: el navegador restaura los controles pero S arranca con los valores por defecto. */
  function leerControles() {
    var fp = $('#f-prob'); if (fp) S.minP = fp.value === 'rec' ? 'rec' : (parseFloat(fp.value) || 0.7);
    var fcu = $('#f-cuota'); if (fcu) S.cuotaMin = U.leerCuotaMin(fcu.value);
    var fc = $('#f-completo'); if (fc) S.soloCompleto = fc.checked;
    var fm = $('#f-menos'); if (fm) S.menos = fm.checked;
    var fb = $('#f-ocultar-bajas'); if (fb) S.ocultarBajas = fb.checked;
    var fbr = $('#f-baja-rec'); if (fbr) S.soloBajaRec = fbr.checked;
    var fb3 = $('#f-b365'); if (fb3) S.soloB365 = fb3.checked;
    var fo = $('#f-orden'); if (fo && U.ORDENES.indexOf(fo.value) >= 0) S.orden = fo.value;
    var fq = $('#f-q'); if (fq) S.q = fq.value;
    S.acierto = U.leerVentana(leer(CLAVE_ACIERTO, 'l10'));          // «r10»/«rt» de la 0.6 → «l10»/«t»
    marcarAcierto(); marcarOrden();
  }
  /* Encabezado «L10 ▾»: un <select> nativo transparente sobre un rótulo corto (el rótulo largo no entra en 390 px). */
  function marcarAcierto() {
    var f = $('#f-acierto'); if (f) f.value = S.acierto;
    $$('#f-acierto-txt').textContent = VENT[S.acierto].corto; marcarMisFiltros();
    if (f) f.setAttribute('aria-label', VENT[S.acierto].corto + ' · columna de acierto: qué partidos mirar');   // empieza con el texto visible («L10»)
  }
  /* Orden: el selector de la barra y los encabezados «Modelo» / «Ventaja» (que también ordenan) quedan en sincronía. */
  function marcarOrden() {
    var f = $('#f-orden'); if (f) f.value = S.orden;
    document.querySelectorAll('.cab-tabla [data-orden]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.orden === S.orden ? 'true' : 'false'); });
    marcarMisFiltros();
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

  // ----------------------------------------------------------------- lesiones al minuto (reporte oficial de la NBA)
  /* data/lesiones.json (scripts/lesiones.py lo regenera cada 15 minutos) se lee al abrir y cada 3 minutos con la pestaña a la vista. docs/lesiones.js
     (window.Lesiones) valida y ordena; acá se pinta la sección del inicio, se muestra el estado de lesión del reporte cuando es más grave que el de
     hoy.json, y se avisa. Si el archivo no está (404) o falta lesiones.js (un HTML anterior en caché), nada de esto aparece y el resto sigue igual. */
  var L = window.Lesiones || null;
  var LES_CADA = window.__lesionesMs > 0 ? window.__lesionesMs : 3 * 60e3;       // __lesionesMs: solo para pruebas
  var LES_PRIMERAS = 5, LES_MAX = 60, LES_AVISOS_MAX = 3, LES_ESPERA = 45e3;
  var horaLes = function () { return S.les.idx ? S.les.idx.hora : ''; };
  var htmlHoraLes = function () { var h = horaLes(); return h ? ' de las <span class="les-hora">' + esc(h) + '</span> ET' : ''; };
  var segunLes = function () { var h = horaLes(); return 'según el reporte oficial de la NBA' + (h ? ' de las ' + h + ' ET' : ''); };
  /* La entrada del reporte de un grupo o de una pata: si manda sobre hoy.json (es más grave), si lo da en duda (cualquier estado salvo Probable),
     si lo da como baja o dudoso (no entra en el top 10) y si una pata con él lleva aviso (baja, dudoso o cuestionable). */
  var lesManda = function (x) { return L && S.les.idx ? L.manda(S.les.idx, x) : null; };
  var lesDudoso = function (g) { var e = L && S.les.idx ? L.oficial(S.les.idx, g) : null; return !!e && e.est !== 'Probable'; };
  var lesAusente = function (g) { return !!L && !!S.les.idx && L.ausente(S.les.idx, g); };
  var lesAviso = function (x) { return L && S.les.idx ? L.avisoPata(S.les.idx, x) : null; };
  /* Estado de lesión que se muestra: el de hoy.json o, si el reporte oficial trae hoy uno MÁS grave, ese (nunca baja la gravedad;
     «Available» y lo de la G League no cambian nada). Mismo formato que NbaUtil.estadoJugador, más oficial: true y el motivo. */
  function estadoVista(g) {
    var e = lesManda(g);
    if (!e) return U.estadoJugador(g);
    var st = U.estadoJugador({ est: e.est }), m = L.motivo(e.motivo);
    st.oficial = true; st.motivo = m; st.fuente = 'NBA';
    st.ayuda += ' Es ' + segunLes() + (m ? ' (' + m + ')' : '') + ', más nuevo que el resto de los datos.';
    return st;
  }
  /* Aviso de una pata de la combinada: «Baja según el reporte oficial (22:15 ET)». '' si el reporte no dice nada de ese jugador. */
  function avisoPataLes(p) {
    var e = lesAviso(p); if (!e) return '';
    var h = horaLes(), m = L.motivo(e.motivo);
    return '<div class="cx-les cx-les-' + L.nivel(e.est) + '" data-les-of><span aria-hidden="true">⚠</span> <span><b>' + esc(L.etiqueta(e.est)) + '</b> según el reporte oficial' +
      (h ? ' (<span class="les-hora">' + esc(h) + '</span> ET)' : '') + (m ? ' · <span lang="en">' + esc(m) + '</span>' : '') + '</span></div>';
  }
  /* id (de hoy.json) del jugador de una novedad si hoy tiene líneas; null si no. */
  function idJugadorLes(c) {
    if (c.id != null && S.porJugador.has(c.id)) return c.id;
    var id = S.porNombre.get(c.eq + '|' + c.k);
    return id == null ? null : id;
  }
  function contextoLes() {
    var eq = {};
    S.data.partidos.forEach(function (p) { eq[p.visita] = p.gid; eq[p.local] = p.gid; });
    return { fecha: S.data.fecha, equipos: eq, lineas: function (c) { return idJugadorLes(c) != null; },
      combinada: function (c) { return S.ticket.some(function (l) { return (c.id != null && +l.id === c.id) || (l.eq === c.eq && L.clave(l.j) === c.k); }); } };
  }
  /* Pide data/lesiones.json. Un fallo de red o un archivo raro no muestra nada: queda lo último que se leyó. */
  function pedirLesiones() {
    if (!L) return;
    var le = S.les;
    if (le.enCurso && Date.now() - le.pedido < LES_ESPERA) return;         // el pedido anterior sigue en camino: no se apilan
    le.pedido = Date.now(); le.enCurso = true;
    var turno = le.turno = (le.turno || 0) + 1;
    var p = window.__les || leerJSON('data/lesiones.json'); window.__les = null;
    if (!le.doc && !le.resuelto) le.esperando = true;
    Promise.resolve(p).then(function (d) { return d; }, function () { return undefined; }).then(function (d) {
      if (turno !== le.turno) return;                                      // llegó tarde: ya hay un pedido más nuevo
      le.enCurso = false;
      var primera = le.esperando; le.esperando = false; le.resuelto = true;
      var doc = d === undefined ? null : L.leer(d);
      if (doc && le.doc && doc.generado_en && le.doc.generado_en && Date.parse(doc.generado_en) < Date.parse(le.doc.generado_en)) doc = null;   // una copia vieja de la red
      if (doc) { le.nuevo = doc; if (S.data) aplicarLesiones(); }
      else if (primera && S.data) pintarLes();                             // no hay archivo: se va el «Leyendo…»
    }).catch(function (e) { if (window.console) console.error(e); });
  }
  /* Arma el índice del día y la lista de novedades con el documento que llegó. */
  function tomarLesiones() {
    var le = S.les; if (le.nuevo) { le.doc = le.nuevo; le.nuevo = null; }
    if (!le.doc) return;
    le.idx = L.indice(le.doc, S.data.fecha);
    le.estados = new Map();                                                // gkey → estado oficial que manda sobre el de hoy.json
    if (le.idx.n) S.grupos.forEach(function (g) { var e = L.manda(le.idx, g); if (e) le.estados.set(gkey(g), e.est); });
    listarNovedades();
  }
  function listarNovedades() {
    var le = S.les; if (!L || !le.doc || !S.data) return;
    le.items = L.novedades(le.doc, contextoLes());
    le.claves = new Set(le.items.map(function (x) { return x.clave; }));
  }
  /* Llegó un documento con la página ya pintada: se repinta solo lo que cambió y se avisa de lo nuevo. */
  function aplicarLesiones() {
    var le = S.les, antes = le.estados || new Map(), horaAntes = horaLes(), conocidas = le.doc ? le.claves : null;
    var avisables = function () { var s = []; S.ticket.forEach(function (l) { var e = lesAviso(l); if (e) s.push(l.key + e.est); }); return s.join('|'); }, patasAntes = avisables();
    tomarLesiones();
    var cambiaron = new Set();
    le.estados.forEach(function (v, k) { if (antes.get(k) !== v) cambiaron.add(k); });
    antes.forEach(function (v, k) { if (!le.estados.has(k)) cambiaron.add(k); });
    pintarLes(); refrescarPartidosLes();
    if (cambiaron.size) repintarEstados(cambiaron);
    if (patasAntes !== avisables()) le.ticketPend = true;
    repintarTicketLes();
    if (horaAntes && horaLes() && horaAntes !== horaLes()) ponerHoraLes(horaAntes, horaLes());
    avisarNovedades(conocidas);
  }
  /* Cambió el aviso de una pata: hay que repintar la combinada. No se hace mientras el usuario está escribiendo en ella (monto, cuota de
     una pata) o tiene abierto «Guardar para después»: perdería el foco y lo tipeado. Se hace apenas sale (o en la lectura siguiente). */
  function ticketOcupado() {
    var f = document.activeElement, ex = $('#t-extra');
    return !!(f && f.closest && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) && f.closest('#ticket-cuerpo')) || !!(ex && ex.firstChild);
  }
  function repintarTicketLes() {
    var le = S.les;
    if (!le.ticketPend || ticketOcupado()) return;
    le.ticketPend = false; pintarTicket();
  }
  /* ¿Alguno de esos jugador-mercado (gkeys) está en las sugeridas que se están mostrando? */
  function sugeridasTocadas(claves) {
    return COMBOS.some(function (c) { return (c.legs || []).some(function (l) { return claves.has(l.gkey); }); });
  }
  /* Cambió el estado oficial de jugadores con líneas hoy (claves = sus gkey): top 10, bajas, filas de Líneas, página del jugador y sugeridas. */
  function repintarEstados(claves) {
    var f = document.activeElement, art = f && f.closest ? f.closest('#top-lista .tf') : null, k = art ? art.dataset.k : null;
    listarTop(); pintarTop();
    if (k) { var a = $$('#top-lista').querySelector('.tf[data-k="' + CSS.escape(k) + '"] .tf-abrir'); if (a) a.focus({ preventScroll: true }); }
    if (window.NbaFicha) window.NbaFicha.refrescar();
    calcularBajas(); repintarBajas();
    if (window.NbaSeguimiento) window.NbaSeguimiento.refrescar();     // «Las 5 de hoy» provisorias: sin los que el reporte oficial acaba de dar como baja, dudosos o cuestionables
    if (S.ocultarBajas) {
      S.sucio.filtro = true;
      if (S.vista === 'lineas') {                                         // se rearma la lista, pero sin perder lo desplegado, el lugar ni el foco
        var mostradas = S.mostrar, y = window.pageYOffset, fl = document.activeElement, fila = fl && fl.closest ? fl.closest('#lineas .linea') : null, kf = fila ? fila.dataset.k : null;
        aplicarFiltros();
        if (mostradas > S.mostrar && S.jug.length > S.mostrar) { var desde = S.mostrar; S.mostrar = Math.min(mostradas, S.jug.length); agregarFilas(desde); }
        window.scrollTo(0, y);
        if (kf) { var otra = $$('#lineas').querySelector('.linea[data-k="' + CSS.escape(kf) + '"] .nombre'); if (otra) otra.focus({ preventScroll: true }); }
      }
    } else repintarFilas(claves);
    if (S.vista === 'jugador' && window.NbaJugador) window.NbaJugador.refrescar();
    if (S.hecho.sugeridas) {
      // Mirando Sugeridas solo se rearman si el cambio toca a un jugador de las que están en pantalla (rearmarlas deshace lo que el
      // usuario movió con las barras); si no, se rearman la próxima vez que se entre.
      if (S.vista !== 'sugeridas') S.hecho.sugeridas = false;
      else if (sugeridasTocadas(claves)) { S.hecho.sugeridas = false; prepararSugeridas(); }
      else S.les.sugPend = true;
    }
  }
  /* Salió un reporte más nuevo sin cambios de estado: la hora que nombran las etiquetas y los avisos se corrige en el lugar. */
  function ponerHoraLes(vieja, nueva) {
    document.querySelectorAll('[data-les-of]').forEach(function (el) {
      if (el.title) el.title = el.title.split('de las ' + vieja + ' ET').join('de las ' + nueva + ' ET');
      el.querySelectorAll('.les-hora').forEach(function (x) { x.textContent = nueva; });
    });
  }
  /* Novedades que no estaban en la lectura anterior (conocidas = sus claves; null en la primera lectura: no hay «anterior»). Las que tocan una pata
     de Mi combinada van con un aviso en pantalla; las demás importantes, solo al lector de pantalla. Después, las notificaciones del navegador. */
  function avisarNovedades(conocidas) {
    var le = S.les, nuevas = conocidas ? le.items.filter(function (x) { return !conocidas.has(x.clave); }) : [];
    var mias = nuevas.filter(function (x) { return x.comb && x.tipo === 'estado' && x.dia === 'hoy'; });
    var imp = nuevas.filter(function (x) { return x.importante; });
    var titulo = function (x) { return L.textoAviso(x, horaLes()).titulo; };
    if (mias.length) {
      var t = 'Novedad en tu combinada · ' + mias.slice(0, 2).map(titulo).join(' · ') + (mias.length > 2 ? ' y ' + (mias.length - 2) + ' más' : '');
      toast(t, verCombinadaBtn(), 10000); anunciar(t + ', ' + segunLes() + '.');
    } else if (imp.length) {
      anunciar((imp.length === 1 ? 'Novedad de lesiones: ' : imp.length + ' novedades de lesiones: ') + imp.slice(0, 3).map(titulo).join('. ') + (imp.length > 3 ? ' y ' + (imp.length - 3) + ' más.' : '.'));
    }
    notificarLes();
  }

  // --- la sección del inicio
  var itemsLes = function (dia, todas) { return S.les.items.filter(function (x) { return x.dia === dia && (todas || x.importante); }); };
  function txtFuenteLes() {
    var d = S.les.doc, f = L.frescura(d, Date.now()), r = d.reporte;
    var leido = d.generado_en ? 'leído ' + hace(d.generado_en) : '';
    if (!r || !r.hora) return { estado: f.fuente === 'error' ? 'error' : 'ok', txt: f.fuente === 'error' ? 'En la última actualización no se pudo leer el reporte oficial de la NBA. Se vuelve a intentar solo, cada 15 minutos.' : 'La NBA todavía no publicó el reporte de lesiones de estos partidos.' };
    var base = 'Reporte oficial de la NBA de las ' + r.hora + ' ET' + (r.fecha && r.fecha !== S.data.fecha ? ' del ' + diaMes(r.fecha) : '');
    if (f.fuente === 'error') return { estado: 'error', txt: base + ' · en la última actualización no se pudo leer uno más nuevo' + (leido ? ' (' + leido + ')' : '') + '. Se vuelve a intentar solo.' };
    if (f.atrasado) return { estado: 'viejo', txt: base + (leido ? ' · ' + leido : '') + ': la lectura automática viene atrasada y puede haber un reporte más nuevo.' };
    if (f.viejo) return { estado: 'viejo', txt: base + (r.publicado ? ' (' + hace(r.publicado) + ')' : '') + (leido ? ' · ' + leido : '') + ': la NBA no publicó otro desde entonces.' };
    return { estado: 'ok', txt: base + (leido ? ' · ' + leido : '') };
  }
  function pintarFuenteLes() {
    var el = $('#les-fuente'), d = S.les.doc; if (!el || !d) return;
    var f = txtFuenteLes(), eqs = contextoLes().equipos;
    var sin = d.sin_enviar.filter(function (s) { return s.dia === S.data.fecha && eqs[s.eq]; }).map(function (s) { return s.eq; });
    el.setAttribute('data-estado', f.estado);
    var html = esc(f.txt) + (sin.length ? ' <span class="les-sin">Todavía sin reporte de hoy: ' + esc(sin.join(', ')) + '.</span>' : '') +
      (d.reporte && d.reporte.url ? ' <a class="les-pdf" href="' + esc(d.reporte.url) + '" target="_blank" rel="noopener noreferrer">Ver el reporte<span class="sr-only"> oficial en PDF (se abre en otra pestaña)</span> <span aria-hidden="true">›</span></a>' : '');
    if (el.getAttribute('data-html') === html) return;
    var conFoco = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('les-pdf') && el.contains(document.activeElement);
    el.innerHTML = html; el.setAttribute('data-html', html);
    if (conFoco) { var a = el.querySelector('.les-pdf'); if (a) a.focus({ preventScroll: true }); }
  }
  /* «hace N min» de cada novedad y del encabezado: se actualiza sola cada minuto, sin volver a armar la lista. */
  function pintarHaceLes() {
    if (!S.les.doc) return;
    repintarTicketLes();                                                   // por si quedó pendiente mientras se escribía en la combinada
    pintarFuenteLes();
    document.querySelectorAll('#les-lista [data-hace]').forEach(function (el) { var t = hace(el.getAttribute('data-hace')); if (el.textContent !== t) el.textContent = t; });
  }
  var cambioLes = function (c) {
    if (c.a === L.FUERA) return 'Ya no figura: disponible';
    return c.de ? esc(L.etiqueta(c.de)) + ' <span aria-hidden="true">→</span><span class="sr-only"> pasa a </span> ' + esc(L.etiqueta(c.a)) : 'Nuevo en el reporte: ' + esc(L.etiqueta(c.a));
  };
  function htmlNovedad(x) {
    var c = x.c, le = S.les, nueva = le.base != null && (x.msVisto || x.ms) > le.base;
    var cab = function (quien) {
      return '<div class="les-cab-it"><div class="les-quien">' + quien + '</div><time class="les-hace" datetime="' + esc(x.t) + '" data-hace="' + esc(x.t) + '">' + esc(hace(x.t)) + '</time></div>';
    };
    var p = x.gid ? S.porGid.get(x.gid) : null;
    var ver = p && x.dia === 'hoy' && x.tipo === 'estado' && L.gravedad(c.a) >= 3
      ? '<a class="les-ver" href="#/lineas?partido=' + esc(encodeURIComponent(p.gid)) + '">Ver líneas del partido<span class="sr-only"> ' + esc(p.visita + ' en ' + p.local) + '</span> <span aria-hidden="true">›</span></a>' : '';
    var li = '<li class="les-it les-' + esc(x.nivel) + (x.tipo === 'quinteto' ? ' les-q' : '') + (x.importante ? '' : ' les-menor') + (nueva ? ' les-nueva' : '') + '" data-clave="' + esc(x.clave) + '">' +
      (nueva ? '<span class="sr-only">Nueva. </span>' : '');
    if (x.tipo === 'quinteto') {                                             // compacto: el partido es el enlace a sus líneas
      return li + cab('<b class="les-jug">' + (x.quintetos.length > 1 ? 'Quintetos confirmados' : 'Quinteto confirmado') + '</b>' +
          (p ? ' <a class="les-ver les-ver-q" href="#/lineas?partido=' + esc(encodeURIComponent(p.gid)) + '">' + esc(p.visita) + ' @ ' + esc(p.local) + '<span class="sr-only">: ver líneas del partido</span> <span aria-hidden="true">›</span></a>' : '')) +
        x.quintetos.map(function (q) { return '<p class="les-cambio"><span class="les-eq">' + U.logoEquipo(q.eq, 16) + '<b>' + esc(q.eq) + '</b></span> ' + esc(q.apellidos.join(', ')) + '</p>'; }).join('') + '</li>';
    }
    var id = idJugadorLes(c), m = L.motivo(c.motivo), marcas = '';
    if (x.fig) marcas += '<span class="tag les-fig">Figura</span>'; else if (x.tit) marcas += '<span class="tag">Titular</span>';
    if (x.comb) marcas += '<span class="tag les-comb">En tu combinada</span>';
    if (x.gl) marcas += '<span class="tag" lang="en">G League</span>';
    if (x.larga) marcas += '<span class="tag">Baja larga</span>';
    var falta = L.gravedad(c.a) >= 4 && c.perdidos >= 1 ? ' · lleva ' + c.perdidos + (c.perdidos === 1 ? ' partido' : ' partidos') + ' sin jugar' : '';
    return li + cab((id != null ? '<a class="les-jug" href="' + esc(U.hrefJugador(id)) + '">' + esc(c.j) + '</a>' : '<b class="les-jug">' + esc(c.j) + '</b>') +
        ' <span class="les-eq">' + U.logoEquipo(c.eq, 16) + esc(c.eq) + '</span>' + marcas) +
      '<p class="les-cambio"><b class="les-txt">' + cambioLes(c) + '</b>' + (m ? ' · <span lang="en">' + esc(m) + '</span>' : '') + esc(falta) + '</p>' + ver + '</li>';
  }
  /* Marca la opción elegida de un grupo de botones tipo radio y deja una sola en el orden de tabulación. */
  function marcarRadios(sel, attr, valor, rotulo) {
    document.querySelectorAll(sel + ' [role="radio"]').forEach(function (b) {
      var on = b.getAttribute(attr) === valor;
      b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
      if (rotulo) rotulo(b);
    });
  }
  function pintarLes() {
    var sec = $('#les'); if (!sec) return;
    var le = S.les;
    if (!L || !S.data || (!le.doc && !le.esperando)) { sec.hidden = true; puntoLes(); return; }
    sec.hidden = false;
    if (!le.doc) { sec.setAttribute('aria-busy', 'true'); return; }          // todavía leyendo: queda el texto del HTML
    sec.removeAttribute('aria-busy');
    pintarFuenteLes();
    $$('#les-ctl').hidden = false;
    marcarRadios('#les-dia', 'data-d', le.dia, function (b) {
      var n = itemsLes(b.getAttribute('data-d'), le.todas).length;
      b.innerHTML = (b.getAttribute('data-d') === 'hoy' ? 'Hoy' : 'Mañana') + (n ? ' <span class="les-n">' + n + '<span class="sr-only">' + (n === 1 ? ' novedad' : ' novedades') + '</span></span>' : '');
    });
    marcarRadios('#les-cuales', 'data-c', le.todas ? 'todas' : 'importantes');
    // primero los cambios de estado y después los quintetos (una tanda de quintetos no tapa una baja); sin desplegar, las 5 primeras
    var l = L.enOrden(itemsLes(le.dia, le.todas)), ver = l.slice(0, le.abierto ? LES_MAX : LES_PRIMERAS), ul = $$('#les-lista'), html = ver.map(htmlNovedad).join('');
    if (le.html !== html) {                                                  // solo se reescribe si cambió; el foco sigue en la misma novedad
      var f = document.activeElement, it = f && f.closest ? f.closest('#les-lista .les-it') : null, clave = it ? it.dataset.clave : null, cls = it && f.classList.contains('les-ver') ? '.les-ver' : '.les-jug';
      ul.innerHTML = html; le.html = html;
      if (clave) { var li = Array.prototype.filter.call(ul.children, function (x) { return x.dataset.clave === clave; })[0], a = li && li.querySelector('a' + cls); if (a) a.focus({ preventScroll: true }); }
    }
    ul.hidden = !l.length;
    var vacio = $$('#les-vacio'), dia = le.dia === 'hoy' ? 'hoy' : 'mañana', h = le.doc.reporte && le.doc.reporte.hora;
    vacio.hidden = !!l.length;
    if (!l.length) {
      var menores = le.todas ? 0 : itemsLes(le.dia, true).length, otro = itemsLes(le.dia === 'hoy' ? 'manana' : 'hoy', le.todas).length;
      vacio.textContent = 'Sin novedades ' + (le.todas ? '' : 'importantes ') + 'para los partidos de ' + dia + (h ? ' en el reporte de las ' + h + ' ET' : '') + '.' +
        (menores ? ' Hay ' + menores + (menores === 1 ? ' menor' : ' menores') + ' (suplentes sin líneas, bajas largas, G League): están en «Todas».' : '') +
        (otro ? ' Para los de ' + (le.dia === 'hoy' ? 'mañana' : 'hoy') + ' hay ' + otro + '.' : '');
    }
    var mas = $$('#les-mas');
    mas.hidden = l.length <= LES_PRIMERAS;
    mas.textContent = le.abierto ? 'Ver menos' : l.length > LES_MAX ? 'Ver las ' + LES_MAX + ' más nuevas (de ' + l.length + ')' : 'Ver todas (' + l.length + ')';
    mas.setAttribute('aria-expanded', le.abierto ? 'true' : 'false');
    pintarAvisosLes(); puntoLes(); marcarVistoLes();
  }
  function elegirLes(b) {
    if (!b || b.getAttribute('aria-checked') === 'true') return;
    var le = S.les;
    if (b.dataset.d) le.dia = b.dataset.d === 'manana' ? 'manana' : 'hoy'; else if (b.dataset.c) le.todas = b.dataset.c === 'todas'; else return;
    le.abierto = false;
    pintarLes();
    var n = itemsLes(le.dia, le.todas).length;
    anunciar((le.todas ? 'Todas las novedades' : 'Novedades importantes') + ' de los partidos de ' + (le.dia === 'hoy' ? 'hoy' : 'mañana') + ': ' + (n || 'ninguna') + '.');
  }
  /* Tarjetas de partido: el quinteto y las lesiones se cambian en el lugar (el desplegable sigue abierto y el foco donde estaba). */
  function quintetosPartido(p) {
    if (!L || !S.les.doc) return '';
    var h = [p.visita, p.local].map(function (eq) {
      var q = L.quinteto(S.les.doc, eq);
      return q && q.gid === p.gid ? '<div><b>' + esc(eq) + '</b> · quinteto ' + (q.confirmado ? 'confirmado' : 'previsto') + ': ' + esc(q.apellidos.join(', ')) + '</div>' : '';
    }).join('');
    return h ? '<div class="p-quint">' + h + '</div>' : '';
  }
  function refrescarPartidosLes() {
    if (!S.data) return;
    var tmp = document.createElement('div');
    document.querySelectorAll('#partidos .partido[data-gid]').forEach(function (el) {
      var p = S.porGid.get(el.dataset.gid), les = el.querySelector('.p-les'); if (!p || !les) return;
      tmp.innerHTML = lesiones(p); var nl = tmp.firstChild;
      if (nl && les.innerHTML !== nl.innerHTML) {
        var foco = les.contains(document.activeElement);
        if (les.open && nl.tagName === 'DETAILS') nl.open = true;
        les.replaceWith(nl); les = nl;
        if (foco) { var s = nl.querySelector('summary'); if (s) s.focus({ preventScroll: true }); }
      }
      tmp.innerHTML = quintetosPartido(p); var nq = tmp.firstChild, q = el.querySelector('.p-quint');
      if (q && !nq) q.remove(); else if (!q && nq) les.parentNode.insertBefore(nq, les); else if (q && nq && q.innerHTML !== nq.innerHTML) q.replaceWith(nq);
    });
  }

  // --- punto «hay novedades» en la pestaña Partidos: novedades importantes posteriores a la última vez que se vio la sección
  var leerVistoLes = function () { var v = leer(CLAVE_LES_VISTO, null); return typeof v === 'string' && !isNaN(Date.parse(v)) ? v : null; };
  var importantesLes = function () { return S.les.items.filter(function (x) { return x.importante; }); };
  function puntoLes() {
    var el = $('#les-punto'); if (!el) return;
    el.hidden = !(L && S.les.doc && L.posteriores(importantesLes(), leerVistoLes()).length);
  }
  function marcarVistoLes() {
    var le = S.les;
    if (!L || !le.doc || !le.aLaVista || S.vista !== 'partidos' || document.hidden) return;
    var u = L.ultima(importantesLes()), v = leerVistoLes();
    if (u && (!v || Date.parse(u) > Date.parse(v))) guardar(CLAVE_LES_VISTO, u);
    puntoLes();
  }

  // --- avisos del navegador (opcionales): una notificación por cada novedad importante de los partidos de hoy, con la página abierta
  var hayNotif = function () { return typeof window.Notification === 'function'; };
  var avisosLes = function () { var a = L.leerAvisos(leer(CLAVE_AVISOS, null)); a.on = a.on && hayNotif() && Notification.permission === 'granted'; return a; };
  function pintarAvisosLes() {
    var pie = $('#les-pie'); if (!pie) return;
    pie.hidden = !hayNotif() || !S.les.doc;
    if (pie.hidden) return;
    var on = avisosLes().on;
    $$('#les-avisos').textContent = on ? 'Desactivar avisos' : 'Activar avisos';
    $$('#les-avisos-nota').textContent = on ? 'Avisos activados en este dispositivo: te llega una notificación por cada novedad importante de los partidos de hoy, mientras esta página esté abierta.'
      : 'Te avisa con una notificación cuando entra una novedad importante de los partidos de hoy. Funciona mientras esta página esté abierta.';
  }
  function mostrarAviso(titulo, cuerpo, tag) {
    var n = new Notification(titulo, { body: cuerpo, tag: tag, lang: 'es' });
    n.onclick = function () { try { window.focus(); n.close(); } catch (e) { /* nada */ } ir('partidos'); };
    return n;
  }
  function alternarAvisosLes() {
    if (!L || !hayNotif()) return;
    var a = avisosLes();
    if (a.on) { guardar(CLAVE_AVISOS, { on: false, ultimo: a.ultimo }); pintarAvisosLes(); toast('Avisos desactivados.'); anunciar('Avisos desactivados.'); return; }
    if (Notification.permission === 'denied') {
      var t0 = 'El navegador tiene bloqueadas las notificaciones de este sitio. Habilitalas en los permisos del sitio y volvé a tocar «Activar avisos».';
      toast(t0, [], 10000); anunciar(t0); return;
    }
    var hecho = false, listo = function (perm) {
      if (hecho) return; hecho = true;
      var txt;
      if (perm !== 'granted') txt = 'Sin el permiso no puedo mandarte notificaciones. Las novedades igual aparecen acá.';
      else {
        // prueba: hay navegadores (Chrome en Android) que dan el permiso pero no dejan mostrar notificaciones desde una página abierta
        try {
          mostrarAviso('Avisos de lesiones activados', 'Te aviso de cada novedad importante mientras esta página esté abierta.', 'nba-les-prueba');
          guardar(CLAVE_AVISOS, { on: true, ultimo: L.ultima(S.les.items) });
          txt = 'Avisos activados: funcionan mientras esta página esté abierta.';
        } catch (e) { txt = 'Este navegador no deja mostrar notificaciones desde una página abierta (pasa en Chrome para Android). Las novedades igual aparecen acá y en el punto de la pestaña Partidos.'; }
      }
      pintarAvisosLes(); toast(txt, [], 10000); anunciar(txt);
    };
    try { var r = Notification.requestPermission(listo); if (r && r.then) r.then(listo, function () { listo('default'); }); }
    catch (e) { listo('default'); }
  }
  /* Una notificación por cada novedad importante de hoy posterior a la última ya avisada (como mucho 3 juntas, y una más con el resto). */
  function notificarLes() {
    if (!L || !S.les.doc) return;
    var a = avisosLes(); if (!a.on) return;
    var hoy = itemsLes('hoy', false), nuevas = L.posteriores(hoy, a.ultimo);
    if (!nuevas.length) return;
    guardar(CLAVE_AVISOS, { on: true, ultimo: L.ultima(S.les.items) });
    try {
      nuevas.slice(0, LES_AVISOS_MAX).forEach(function (x) { var t = L.textoAviso(x, horaLes()); mostrarAviso(t.titulo, t.cuerpo, 'nba-les-' + x.clave); });
      if (nuevas.length > LES_AVISOS_MAX) mostrarAviso((nuevas.length - LES_AVISOS_MAX) + ' novedades más de lesiones', 'Están en «Lesiones al minuto», en Partidos.', 'nba-les-resto');
    } catch (e) { /* el navegador no las deja mostrar: quedan en la sección */ }
  }

  function enlazarLes() {
    if (!L || !$('#les')) return;
    ['#les-dia', '#les-cuales'].forEach(function (sel) {
      var gr = $$(sel);
      gr.addEventListener('click', function (e) { elegirLes(e.target.closest('[role="radio"]')); });
      gr.addEventListener('keydown', function (e) {                          // flechas, Inicio y Fin: mueven el foco y eligen (patrón de radiogroup)
        var k = e.key, d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
        if (!d && k !== 'Home' && k !== 'End') return;
        var bs = Array.prototype.slice.call(gr.querySelectorAll('[role="radio"]')), i = bs.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        var j = k === 'Home' ? 0 : k === 'End' ? bs.length - 1 : (i + d + bs.length) % bs.length;
        if (j !== i) { elegirLes(bs[j]); bs[j].focus(); }
      });
    });
    $$('#les-mas').addEventListener('click', function () {
      var le = S.les; le.abierto = !le.abierto; pintarLes();
      anunciar(le.abierto ? 'Mostrando todas las novedades.' : 'Mostrando las ' + LES_PRIMERAS + ' más nuevas.');
    });
    $$('#les-avisos').addEventListener('click', alternarAvisosLes);
    // «vista» = los controles de la sección (justo arriba de la lista) entran enteros en pantalla, por encima de la barra de pestañas del celular
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { S.les.aLaVista = en[en.length - 1].isIntersecting; marcarVistoLes(); }, { threshold: 1, rootMargin: '0px 0px -64px 0px' }).observe($$('#les-ctl'));
    else S.les.aLaVista = true;
  }
  /* Cada 3 minutos con la pestaña a la vista (y al volver a ella si pasó más), se vuelve a leer; cada minuto se corrige el «hace N min». */
  function vigilarLesiones() {
    if (!L) return;
    setInterval(function () { if (!document.hidden) pedirLesiones(); }, LES_CADA);
    setInterval(function () { if (!document.hidden) pintarHaceLes(); }, 60e3);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (Date.now() - S.les.pedido > LES_CADA) pedirLesiones();
      pintarHaceLes(); marcarVistoLes();
    });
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
        '<a class="p-sel" href="#/lineas?partido=' + esc(encodeURIComponent(p.gid)) + '"><span class="p-equipos"><span class="p-eq">' + U.logoEquipo(p.visita, 20) + esc(p.visita) + rec1 + ' <small>@</small></span> <span class="p-eq">' + U.logoEquipo(p.local, 20) + esc(p.local) + rec2 + '</span></span>' +
          '<span class="p-ver">Ver líneas <span aria-hidden="true">›</span></span></a>' + verdes +
        '<div class="p-datos">' + tags.join('') + '</div>' + med + quintetosPartido(p) + lesiones(p) + '</div>';
    }).join('');
  }
  /* Lesionados del partido: los de ESPN que trae hoy.json y, si el reporte oficial de la NBA ya dice algo más (uno que ESPN no tiene, o un dudoso
     que pasó a baja), eso también (docs/lesiones.js). */
  function lesiones(p) {
    var idx = L ? S.les.idx : null, r = L ? L.lesionesPartido(p.lesiones, idx, idx ? [p.visita, p.local] : []) : null, partes = [], n = 0, of = r ? r.oficiales : 0;
    if (r) { n = r.n; r.equipos.forEach(function (e) { if (e.fuera.length || e.dudosos.length) partes.push({ eq: e.eq, out: e.fuera, dtd: e.dudosos }); }); }
    else Object.keys(p.lesiones || {}).forEach(function (t) {
      var l = lista(p.lesiones[t]);
      var out = l.filter(function (i) { return /out|susp/i.test(i.estado || ''); }).map(function (i) { return i.jugador; });
      var dtd = l.filter(function (i) { return /day|quest|doubt/i.test(i.estado || ''); }).map(function (i) { return i.jugador; });
      if (!out.length && !dtd.length) return;
      n += out.length + dtd.length; partes.push({ eq: t, out: out, dtd: dtd });
    });
    if (!n) return '<div class="p-les">Sin lesionados reportados.</div>';
    return '<details class="p-les"><summary>Lesiones (' + n + ')</summary>' + partes.map(function (x) {
      return '<div><b>' + esc(x.eq) + '</b>' + (x.out.length ? ' · fuera: ' + esc(x.out.join(', ')) : '') + (x.dtd.length ? ' · dudosos: ' + esc(x.dtd.join(', ')) : '') + '</div>';
    }).join('') + '<div class="p-fuente"' + (of ? ' data-les-of' : '') + '>Fuente: ESPN' + (of ? ' y el reporte oficial de la NBA' + htmlHoraLes() : '') + '. El estado oficial de la NBA se ve en la etiqueta de cada línea.</div></details>';
  }

  // ----------------------------------------------------------------- líneas que mejoran por las bajas (pantalla principal)
  var BAJAS_PRIMERAS = 6, BAJAS_MAX = 30;
  var TIPO_AJ = { real: 'real', mezcla: 'mezcla', estimado: 'estimado' };
  function calcularBajas() {
    S.bajas = U.beneficiadosBajas(S.grupos, { limite: BAJAS_MAX, cuotaMin: S.cuotaMin, excluir: function (g) { return !!estadoDe(g.gid) || lesDudoso(g); } });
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
  /* Titulares que hoy son baja reciente, por equipo (partidos[].bajas_rec), con el acierto real de esa situación en tu historial. */
  function pintarBajasRec() {
    var el = $('#bajas-rec'); if (!el) return false;
    var items = [];
    lista(S.data && S.data.partidos).forEach(function (p) {
      if (estadoDe(p.gid) || !p.bajas_rec || typeof p.bajas_rec !== 'object') return;
      Object.keys(p.bajas_rec).forEach(function (eq) {
        var q = lista(p.bajas_rec[eq]).filter(function (b) { return b && b.j; }); if (!q.length) return;
        var n = S.grupos.filter(function (g) { return g.gid === p.gid && g.eq === eq && U.bajaReciente(g); }).reduce(function (m, g) { m[g.id] = 1; return m; }, {});
        items.push({ p: p, eq: eq, q: q, fig: q.some(function (b) { return b.fig === true; }), n: Object.keys(n).length });
      });
    });
    el.hidden = !items.length;
    if (!items.length) { el.innerHTML = ''; return false; }
    items.sort(function (a, b) { return (b.fig ? 1 : 0) - (a.fig ? 1 : 0) || b.n - a.n; });
    var sin = U.filaCumple(S.cal, 'bajas', 'Equipo completo'), tit = U.filaCumple(S.cal, 'bajas', 'Falta un titular'), fig = U.filaCumple(S.cal, 'bajas', 'Falta una figura');
    var ok = function (f) { return f && !f.chica && typeof f.tasa === 'number'; };
    var real = ok(sin) && ok(tit) ? '<p class="br-real"><b>En tu historial</b>, el «más de» de los compañeros se cumplió <b>' + fP(tit.tasa) + '</b> de las veces cuando faltaba un titular' +
      (ok(fig) ? ' (<b>' + fP(fig.tasa) + '</b> si era una figura)' : '') + ' contra <b>' + fP(sin.tasa) + '</b> con el equipo completo (' + tit.n.toLocaleString('es-AR') + ' líneas principales). ' +
      'No alcanza para ganarle a la casa: sirve para elegir mejor. <a href="#/resultados">Ver qué se cumple más ›</a></p>' : '';
    el.innerHTML = '<h4 class="br-tit">Titulares que son baja reciente</h4>' + real + '<ul class="br-lista">' + items.map(function (it) {
      return '<li class="br-item' + (it.fig ? ' br-fig' : '') + '"><span class="br-eq">' + U.logoEquipo(it.eq, 18) + esc(it.eq) + '</span>' +
        '<span class="br-quien">sin ' + it.q.map(function (b) { return '<b>' + esc(b.j) + '</b>' + (b.fig ? ' <span class="tag baja-rec baja-fig">figura</span>' : '') + ' <span class="mut">' + esc(U.txtBaja(b).slice(b.j.length + 1)) + '</span>'; }).join(' y ') + '</span>' +
        (it.n ? '<a class="btn br-ver" data-br-ver href="#/lineas?partido=' + esc(encodeURIComponent(it.p.gid)) + '">Ver ' + it.n + (it.n === 1 ? ' compañero' : ' compañeros') + '<span class="sr-only"> de ' + esc(it.eq) + '</span></a>' : '') + '</li>';
    }).join('') + '</ul>';
    return true;
  }
  function pintarBajas() {
    var sec = $('#bajas'); if (!sec) return;
    var l = S.bajas || [], n = S.bajasN || BAJAS_PRIMERAS;
    var hayRec = pintarBajasRec();
    sec.hidden = !l.length && !hayRec;
    var tb = sec.querySelector('.tabla-bajas'); if (tb) tb.hidden = !l.length;
    if (!l.length) { $$('#bajas-mas').hidden = true; $$('#bajas-n').textContent = ''; return; }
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

  // ----------------------------------------------------------------- las 10 que más vienen saliendo (pantalla principal)
  /* La lista la arma docs/top.js (window.Top): «más de» con cuota de Betano ≥ 1,40, una línea por jugador, ordenadas por el acierto de los
     últimos 10, 15 o 20 partidos (a elección; queda guardado en el navegador). Una pestaña por mercado (puntos, rebotes, asistencias, triples)
     y «Todos», la lista mezclada que se guarda y se mide. Tocar una fila abre la tarjeta del jugador (docs/ficha.js). Con un HTML anterior en caché top.js puede faltar: no se muestra. */
  var T = window.Top || null, TOP_N = 10;
  /* La ventana que se muestra: la elegida o, si estos datos no la traen (un hoy.json anterior no tiene los últimos 15), la primera que sí. */
  function ventanaTop() {
    if (S.top.disp[S.top.ventana]) return S.top.ventana;
    var w = T.VENTANAS.filter(function (x) { return S.top.disp[x.k]; })[0];
    return w ? w.k : S.top.ventana;
  }
  var partidosTop = function (k) { return +String(k).slice(1); };              // 'l15' → 15
  function listarTop() {
    S.top.lista = T.lista(S.grupos, { ventana: ventanaTop(), mercado: S.top.pestana === 'todos' ? null : S.top.pestana, n: TOP_N, cuotaMin: T.CUOTA_MIN,
      excluir: function (g) { return !!estadoDe(g.gid) || lesAusente(g); } });       // ni partidos empezados ni quien el reporte oficial da como baja o dudoso
  }
  function calcularTop() {
    if (!T) return;
    var pref = T.leerPreferencias(leer(CLAVE_TOP, null));
    S.top.ventana = pref.ventana; S.top.pestana = pref.pestana; S.top.disp = T.disponibles(S.grupos);
    listarTop();
  }
  /* Los dos grupos de opciones (radiogroup): marca la elegida, deja una sola en el orden de tabulación y apaga las ventanas que los datos no traen. */
  function marcarTop() {
    var v = ventanaTop();
    document.querySelectorAll('#top-ventana [role="radio"]').forEach(function (b) {
      var k = b.dataset.v, hay = !!S.top.disp[k], on = hay && k === v;
      b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; b.disabled = !hay;
      if (hay) b.removeAttribute('title'); else b.title = 'Estos datos todavía no traen los últimos ' + partidosTop(k) + ' partidos: aparecen con la próxima actualización completa.';
    });
    document.querySelectorAll('#top-mercados [role="radio"]').forEach(function (b) {
      var on = b.dataset.m === S.top.pestana;
      b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
    });
  }
  /* «Hoy solo N líneas cumplen» o, sin ninguna, qué probar. '' con la lista completa. */
  function txtAvisoTop() {
    var n = S.top.lista.length;
    if (n >= TOP_N) return '';
    if (n) return 'Hoy solo ' + n + (n === 1 ? ' línea cumple' : ' líneas cumplen') + ' (cuota de 1,40 o más y los últimos ' + partidosTop(ventanaTop()) + ' partidos completos).';
    return 'Hoy ninguna línea cumple con los últimos ' + partidosTop(ventanaTop()) + ' partidos. Probá con otra cantidad de partidos u otra pestaña.';
  }
  function pintarTop() {
    var sec = $('#top'); if (!sec || !T || !S.data) return;
    var l = S.top.lista, pendientes = lista(S.data.partidos).some(function (p) { return !estadoDe(p.gid); });
    var hayVentana = T.VENTANAS.some(function (w) { return S.top.disp[w.k]; });
    sec.hidden = !l.length && (!pendientes || !hayVentana);                  // todos los partidos empezaron, o Betano todavía no publicó líneas: la sección no va
    if (sec.hidden) return;
    marcarTop();
    var av = $$('#top-aviso'), txt = txtAvisoTop();
    av.hidden = !txt; av.textContent = txt; av.classList.toggle('top-vacio', !l.length);
    $$('#top-tabla').hidden = !l.length;
    $$('#top-lista').innerHTML = l.map(filaTop).join('');
    pintarNotaTop();
  }
  /* Una fila del top: puesto, foto, jugador, partido y línea · las barras de los últimos 10 · el acierto de la ventana elegida · modelo y ventaja.
     Toda la fila es el botón que abre la tarjeta (el botón es el nombre, estirado sobre la fila). */
  function filaTop(x, i) {
    var g = x.g, s = x.s, c = color(s.c), a = T.acierto(s, x.v), p = partidoDe(g.gid) || {}, F = window.NbaFicha, lect = esc(lectura(g));
    return '<li class="tf c-' + c + '" data-k="' + esc(gkey(g)) + '" data-l="' + s.L + '">' +
      '<span class="tf-pos"><span class="sr-only">Puesto </span>' + (i + 1) + '</span>' + foto(g) +
      '<div class="tf-txt"><div class="tf-nom"><button type="button" class="tf-abrir" aria-haspopup="dialog">' + esc(g.j) + '</button>' + (estadoVista(g).crudo ? chipEstado(g) : '') + '</div>' +
        '<div class="tf-par">' + U.logoEquipo(g.eq, 16) + esc(g.eq) + ' ' + (g.loc ? 'vs' : '@') + ' ' + U.logoEquipo(g.riv, 16) + esc(g.riv) + (p.utc ? ' · ' + esc(hora(p.utc)) : '') + '</div>' +
        '<div class="tf-lin">Más de <b>' + fL(s.L) + '</b> ' + lect + ' ' + pillCuota(s.cu) + '</div></div>' +
      '<div class="tf-bar">' + (F ? F.barras(F.partidosDe(g, null, 10), s.L) : barras(g, s)) + '</div>' +
      '<div class="tf-hit hit hit-' + U.nivelAcierto(a ? a.p : null) + '"><span class="sr-only">Acierto en los últimos ' + partidosTop(x.v) + ' partidos: </span><b>' + (a ? fP(a.p) : '—') + '</b><small>' + (a ? a.k + ' de ' + a.n : 'sin PJ') + '</small></div>' +
      '<div class="tf-mod"><span>Modelo <b class="tf-p">' + fP(s.p) + '</b><span class="sr-only">, semáforo ' + c + '</span></span><span>Ventaja <b class="' + claseSigno(s.edge) + '">' + U.fEdge(s.edge) + '</b></span></div></li>';
  }
  /* Nota de honestidad: cuánto se cumplió este top en tu historial (calibracion.json → top) o, hasta que junte líneas, en la reconstrucción de 18 días. */
  function pintarNotaTop() {
    var el = $('#top-nota'); if (!el || !T) return;
    var v = ventanaTop(), r = T.registro(S.cal, v), cuando = [];
    if (r.medido && r.desde) cuando.push('desde ' + esc(diaMes(r.desde)));
    if (r.medido && r.dias) cuando.push(r.dias + (r.dias === 1 ? ' día' : ' días'));
    el.innerHTML = (r.medido
      ? '<b>En tu historial</b>' + (cuando.length ? ' (' + cuando.join(', ') + ')' : '') + ' el top de «Todos» se cumplió <b>' + r.ganadas + ' de ' + r.n + '</b> (' + fP(r.tasa) + ').' +
        (r.cuota_media ? ' A cuota media ' + fC(r.cuota_media) + ' hace falta ' + fP(r.equilibrio) + ' para no perder.' : '')
      : '<b>Reconstruido con ' + r.dias + ' días de historial</b>: el top 10 de «Todos» por últimos ' + partidosTop(v) + ' se cumplió <b>' + fP(r.tasa) + '</b> de las veces (cuota media ' + fC(r.cuota_media) +
        ': hace falta ' + fP(r.equilibrio) + ' para no perder).') +
      (S.top.pestana !== 'todos' ? ' Por mercado todavía no se mide aparte.' : '') +
      ' Que una línea venga saliendo no asegura que siga: la casa ya lo tiene en la cuota. <a href="#/resultados">Ver resultados ›</a>';
  }
  /* Eligieron otra ventana u otra pestaña (b = el botón de la opción): se guarda, se arma la lista de nuevo y se avisa cuántas hay. */
  function elegirTop(b) {
    if (!b || b.disabled || b.getAttribute('aria-checked') === 'true') return;
    if (b.dataset.v) S.top.ventana = b.dataset.v; else if (b.dataset.m) S.top.pestana = b.dataset.m; else return;
    guardar(CLAVE_TOP, { ventana: S.top.ventana, pestana: S.top.pestana });
    listarTop(); pintarTop();
    var n = S.top.lista.length;
    anunciar('Últimos ' + partidosTop(ventanaTop()) + ' partidos, ' + (S.top.pestana === 'todos' ? 'todos los mercados principales' : lectura({ m: S.top.pestana })) + ': ' + (n ? n + (n === 1 ? ' línea.' : ' líneas.') : 'ninguna línea cumple.'));
  }
  function enlazarTop() {
    ['#top-ventana', '#top-mercados'].forEach(function (sel) {
      var gr = $(sel); if (!gr) return;
      gr.addEventListener('click', function (e) { elegirTop(e.target.closest('[role="radio"]')); });
      gr.addEventListener('keydown', function (e) {                          // flechas, Inicio y Fin: mueven el foco y eligen (patrón de radiogroup)
        var k = e.key, d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
        if (!d && k !== 'Home' && k !== 'End') return;
        var bs = Array.prototype.filter.call(gr.querySelectorAll('[role="radio"]'), function (b) { return !b.disabled; }), i = bs.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        var j = k === 'Home' ? 0 : k === 'End' ? bs.length - 1 : (i + d + bs.length) % bs.length;
        if (j !== i) { elegirTop(bs[j]); bs[j].focus(); }
      });
    });
  }

  // ----------------------------------------------------------------- selección de la línea que se muestra
  /* Devuelve la línea «más de» a mostrar para el grupo, o null si no hay ninguna que cumpla. */
  function elegirPaso(g) {
    // cuota mínima de «Más filtros» (1,40 de arranque) y, con «Solo donde bet365 paga más que Betano», esa comparación línea por línea
    var cumple = function (s) { return s.cu != null && +s.cu >= S.cuotaMin - 1e-9 && (!S.soloB365 || U.b365Mejor(s)); };
    if (S.minP === 'rec') { var r = U.recPaso(g); return r && cumple(r) && S.colores.has(r.c) ? r : null; }   // la recomendada, solo si su color está activo
    var ok = g.pasos.filter(function (s) { return S.colores.has(s.c) && s.p >= S.minP && cumple(s); });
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
    if (S.ocultarBajas && (U.esDudoso(g) || lesDudoso(g))) return false;                 // dudosos y bajas: cualquier estado que no sea Probable
    if (S.soloBajaRec && !U.bajaReciente(g)) return false;             // solo compañeros de un titular que es baja reciente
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
      var cumple = function (s) { return s.cu != null && +s.cu >= S.cuotaMin - 1e-9 && (!S.soloB365 || U.b365Mejor(s)); };
      if (S.minP === 'rec') { var r = U.recPaso(g); if (r && cumple(r) && cuentas[r.c] != null) cuentas[r.c]++; }   // cada grupo cuenta una vez, por el color de su recomendada
      else COLORES.forEach(function (c) {    // grupos con alguna línea de ese color que cumpla la probabilidad y la cuota mínimas
        if (g.pasos.some(function (s) { return s.c === c && s.p >= S.minP && cumple(s); })) cuentas[c]++;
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
    S.jug = U.agruparPorJugador(S.lista);                       // una fila por jugador; sus otros mercados quedan detrás de «+N líneas»
    S.pos = new Map(S.lista.map(function (x, i) { return [gkey(x.g), i]; }));
    S.sucio.filtro = false;
    pintarLista();
  }
  function marcarMasFiltros() {
    var n = (S.mercado ? 1 : 0) + (S.soloCompleto ? 1 : 0) + (S.menos ? 1 : 0) + (S.ocultarBajas ? 1 : 0) + (S.soloBajaRec ? 1 : 0) + (S.soloB365 ? 1 : 0) + (S.partido ? 1 : 0) + (S.minP !== 0.6 ? 1 : 0) + (S.cuotaMin !== U.CUOTA_PREF ? 1 : 0);   // partido y probabilidad viven dentro de «Más filtros»
    $$('#mas-filtros-n').textContent = n ? '(' + n + (n === 1 ? ' activo)' : ' activos)') : '';
    marcarMisFiltros();
  }
  var marcarMisFiltros = function () { if (window.NbaFiltros) window.NbaFiltros.marcar(); };   // «Mis filtros»: qué filtro guardado coincide con los controles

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
  function etiquetas(g, s, max, soloGraves, sinEstado) {
    var t = U.etiquetas(g, s);
    if (soloGraves) t = t.filter(function (x) { return x.nivel === 'alerta'; });
    if (sinEstado) t = t.filter(function (x) { return !x.estado; });
    if (max) t = t.slice(0, max);
    return t.map(function (x) { return '<span class="tag ' + x.nivel + '"' + (/back-to-back|blowout/i.test(x.txt) ? ' lang="en"' : '') + (x.full !== x.txt ? ' title="' + esc(x.full) + '"' : '') + '>' + esc(x.txt) + '</span>'; }).join('');
  }
  /* Estado de lesión en español, siempre visible («Cuestionable», «Baja»… o «Sin lesión reportada»): el mismo diccionario en toda la página. */
  function chipEstado(g) {
    var st = estadoVista(g);                 // el del reporte oficial de la NBA si es más grave que el de hoy.json
    return '<span class="est-chip est-' + st.nivel + (st.oficial ? ' est-oficial' : '') + '" title="' + esc(st.ayuda) + '"' + (st.oficial ? ' data-les-of' : '') + '><span class="sr-only">Estado de lesión: </span>' + esc(st.txt) +
      (st.oficial ? '<span class="sr-only">, según el reporte oficial de la NBA' + htmlHoraLes() + '</span>' : '') + '</span>';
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
    if (im && im.tagName === 'IMG' && im.classList.contains('logo-eq')) { U.logoFallido(im.dataset.eqid); im.remove(); return; }   // logo de equipo: desaparece y queda el código
    if (!im || im.tagName !== 'IMG' || !im.classList.contains('foto')) return;
    S.sinFoto.add(+im.dataset.id);
    var sp = document.createElement('span');
    sp.className = im.className + ' foto-ini'; sp.setAttribute('aria-hidden', 'true'); sp.textContent = im.dataset.ini || '?';
    im.replaceWith(sp);
  }
  var pillCuota = function (cu, casa) { return '<span class="pill-cuota">' + (casa ? '<span class="pill-casa">Betano</span> ' : '') + '<b>' + fC(cu) + '</b></span>'; };
  /* Cuotas de una línea: la de Betano y, si el paso la trae (s.b3), la de bet365 al lado. La que paga más lleva una marca («▲» y, para el lector de
     pantalla, «paga más»); si pagan lo mismo a dos decimales, ninguna. Sin bet365 queda la píldora de siempre (casa = con el rótulo «Betano»). */
  function pillsCuota(s, casa) {
    var b = U.cuotaB365(s);
    if (b == null) return pillCuota(s.cu, casa);
    var m = U.mejorCasa(s), marca = '<span class="pill-mas" aria-hidden="true">▲</span><span class="sr-only"> (paga más)</span>';
    return '<span class="pill-cuota' + (m === 'betano' ? ' pill-mejor' : '') + '"><span class="pill-casa">Betano</span> <b>' + fC(s.cu) + '</b>' + (m === 'betano' ? marca : '') + '</span><span class="sr-only">, </span>' +
      '<span class="pill-cuota pill-b3' + (m === 'bet365' ? ' pill-mejor' : '') + '"><span class="pill-casa">bet365</span> <b>' + fC(b) + '</b>' + (m === 'bet365' ? marca : '') + '</span>';
  }
  /* «Ver en bet365 ›»: la página de bet365 de ese jugador y mercado, en otra pestaña. '' si el grupo no trae un enlace de bet365. */
  function linkB365(g) {
    var u = U.urlB365(g && g.b3u);
    return u ? '<a class="lnk-b3" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Ver en bet365 <span aria-hidden="true">›</span><span class="sr-only"> (se abre en otra pestaña)</span></a>' : '';
  }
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

  /* «+ Agregar» de una fila (Líneas, bajas y top): en la combinada si esa misma línea ya es una pata; bloqueado si el partido empezó. */
  function botonFila(g, s) {
    var t = legDe(g), activo = !!t && t.L === s.L && t.lado === 'mas';
    return botonMas(s.L, activo, !!estadoDe(g.gid) && !activo, false, g.j + ' más de ' + fL(s.L) + ' ' + lectura(g));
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
  /* «Sin Tatum»: a su equipo le falta un titular que es baja reciente (los «más de» de los compañeros se cumplieron más seguido). */
  function chipBaja(g) {
    var b = U.bajaReciente(g); if (!b) return '';
    return '<span class="tag baja-rec' + (b.fig ? ' baja-fig' : '') + '" title="' + esc(b.largo) + '">' + esc(b.corto) + '<span class="sr-only">. ' + esc(b.largo) + '</span></span>';
  }
  function tarjeta(it) {
    var g = it.g, s = it.s, k = gkey(g), est = estadoDe(g.gid), c = color(s.c);
    var href = hrefJug(g, s.L);
    var tags = etiquetas(g, s, 2, true, true);
    return '<article class="linea c-' + c + (est ? ' empezado' : '') + '" data-k="' + esc(k) + '" data-href="' + esc(href) + '">' +
      '<div class="col-jug">' + foto(g) +
        '<div class="jug-cab" title="' + esc(g.j + ' · ' + g.eq + ' ' + (g.loc ? 'vs' : '@') + ' ' + g.riv) + '"><a class="nombre" href="' + esc(href) + '">' + esc(g.j) + '</a> <span class="mut">' + U.logoEquipo(g.eq, 16) + esc(g.eq) + ' ' + (g.loc ? 'vs' : '@') + ' ' + U.logoEquipo(g.riv, 16) + esc(g.riv) +
          '<span class="jug-min"> · ' + Math.round(g.min || 0) + '\u00a0min</span></span>' + badgeEstado(est) + '</div>' +
        '<div class="apuesta">Más de <b>' + fL(s.L) + '</b> ' + esc(lectura(g)) + (g.per ? ' (' + esc(g.per) + ')' : '') + '<span class="sr-only">. Semáforo ' + c + '.</span></div>' +
        '<div class="jug-meta"><span class="sr-only">Cuota </span>' + pillsCuota(s, true) + chipEstado(g) + chipBaja(g) + tagHistorial(g, s) + tags + '</div>' +
      '</div>' +
      '<div class="col-ins">' + insignias(g, s.L, ['segura', 'valor']) + '</div>' +
      '<div class="col-barras">' + barras(g, s) + '</div>' +
      '<div class="col-num col-hit">' + htmlColHit(s) + '</div>' +
      '<div class="col-num col-prob"><span class="sr-only">Probabilidad del modelo </span><b>' + fP(s.p) + '</b></div>' +
      '<div class="col-num col-edge ' + claseSigno(s.edge) + (U.ventajaAlta(s.edge) ? ' edge-alta' : '') + '"' + (U.ventajaAlta(s.edge) ? ' title="' + esc(TXT_ALTA) + '"' : '') +
        '><span class="sr-only">Ventaja contra Betano, en puntos </span><b>' + U.fEdge(s.edge) + '</b>' + marcaAlta(s.edge) + '</div>' +
      '<div class="col-acc">' + botonFila(g, s) + '</div>' +
      '</article>';
  }

  function contador() {
    var l = S.jug, pp = S.partido && S.porGid.get(S.partido), umbral = S.minP === 'rec' ? 'línea recomendada por el semáforo' : 'probabilidad ≥ ' + Math.round(S.minP * 100) + '%';
    $$('#contador').textContent = l.length + (l.length === 1 ? ' jugador · ' : ' jugadores · ') + umbral + (S.mostrar < l.length ? ' · mostrando ' + S.mostrar : '') +
      (pp ? ' · ' + pp.visita + ' @ ' + pp.local : '');
    $$('#ver-mas').hidden = S.mostrar >= l.length;
  }
  /* Un jugador: su mejor fila y, si tiene otros mercados que cumplen los filtros, un botón «+N líneas» que los despliega. */
  function filaJugador(o) {
    var head = tarjeta(o.lider);
    if (!o.resto.length) return head;
    var abierto = S.expandidos.has(o.id), n = o.resto.length;
    return '<div class="jug-grupo" data-jid="' + esc(o.id) + '">' + head +
      '<div class="jug-mas"><button type="button" class="mas-lineas" data-expandir="' + esc(o.id) + '" aria-expanded="' + (abierto ? 'true' : 'false') + '" aria-controls="jg-' + esc(o.id) + '">' +
        (abierto ? 'Ocultar ' + n + (n === 1 ? ' línea' : ' líneas') : '+' + n + (n === 1 ? ' línea' : ' líneas')) + '<span class="sr-only"> de ' + esc(o.j) + '</span></button></div>' +
      '<div class="jug-resto" id="jg-' + esc(o.id) + '"' + (abierto ? '' : ' hidden') + '>' + o.resto.map(tarjeta).join('') + '</div></div>';
  }
  function pintarLista() {
    var cont = $$('#lineas'), vis = S.jug.slice(0, S.mostrar);
    cont.innerHTML = vis.length ? vis.map(filaJugador).join('') :
      '<div class="vacio vacio-accion"><b>No hay líneas con estos filtros.</b><p>Probá bajar la probabilidad mínima, activar el semáforo rojo o quitar filtros.</p><div class="vacio-acc"><button type="button" class="btn primario" data-limpiar>Limpiar filtros</button></div></div>';
    S.pintadas = new Set(S.ticket.map(function (x) { return x.gkey; }));
    contador();
  }
  /* «Limpiar filtros»: vuelve a los valores de arranque (todos los partidos, 60 %, Principales, verde y amarillo, sin búsqueda ni mercado). */
  function limpiarFiltros() {
    S.partido = ''; S.minP = 0.60; S.cuotaMin = U.CUOTA_PREF; S.grupo = 'principales'; S.colores = new Set(['verde', 'amarillo']); S.q = ''; S.mercado = ''; S.soloCompleto = false; S.ocultarBajas = false; S.soloBajaRec = false; S.soloB365 = false; S.scroll.lineas = 0;
    $$('#f-prob').value = '0.60'; if ($('#f-cuota')) $$('#f-cuota').value = U.CUOTA_PREF.toFixed(2); $$('#f-q').value = ''; $$('#f-mercado').value = ''; $$('#f-completo').checked = false; if ($('#f-ocultar-bajas')) $$('#f-ocultar-bajas').checked = false; if ($('#f-baja-rec')) $$('#f-baja-rec').checked = false; if ($('#f-b365')) $$('#f-b365').checked = false;
    document.querySelectorAll('#f-grupo .chip').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.g === 'principales' ? 'true' : 'false'); });
    document.querySelectorAll('#f-color .sem').forEach(function (b) { b.setAttribute('aria-pressed', S.colores.has(b.dataset.c) ? 'true' : 'false'); });
    marcarPartido(); history.replaceState(null, '', hrefVista('lineas'));
    aplicarFiltros(); anunciar('Filtros restablecidos: ' + S.lista.length + (S.lista.length === 1 ? ' jugador.' : ' jugadores.'));
    enfocar($('#lineas .nombre') || $('#h-lineas'));
  }
  /* «Mis filtros» (filtros.js): pone los criterios guardados en S, sincroniza los controles y la URL y repinta. El partido elegido no se toca.
     Devuelve false si el mercado exacto guardado ya no está en los datos de hoy (se aplica sin ese criterio). */
  function ponerFiltros(x) {
    var hay = !x.mercado || S.grupos.some(function (g) { return g.m === x.mercado; }), vent = S.acierto;
    S.minP = x.minP; S.grupo = x.grupo; S.colores = new Set(x.colores); S.mercado = hay ? x.mercado : ''; S.soloCompleto = x.soloCompleto; S.ocultarBajas = x.ocultarBajas;
    S.orden = x.orden; S.acierto = x.acierto; S.scroll.lineas = 0;
    $$('#f-prob').value = x.minP === 'rec' ? 'rec' : x.minP.toFixed(2); $$('#f-mercado').value = S.mercado; $$('#f-completo').checked = S.soloCompleto; $$('#f-ocultar-bajas').checked = S.ocultarBajas;
    document.querySelectorAll('#f-grupo .chip').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.g === S.grupo ? 'true' : 'false'); });
    document.querySelectorAll('#f-color .sem').forEach(function (b) { b.setAttribute('aria-pressed', S.colores.has(b.dataset.c) ? 'true' : 'false'); });
    marcarOrden(); marcarAcierto();
    if (S.acierto !== vent) { guardar(CLAVE_ACIERTO, S.acierto); repintarColHit('#bajas-lista', function (k) { return (S.bajas || []).find(function (b) { return gkey(b.g) === k; }); }); }
    history.replaceState(null, '', hrefVista('lineas'));
    aplicarFiltros();
    return hay;
  }
  /* «Ver más» (o llegar al final de la lista): agrega solo los jugadores nuevos, sin volver a armar los que ya están. */
  function agregarFilas(desde) {
    $$('#lineas').insertAdjacentHTML('beforeend', S.jug.slice(desde, S.mostrar).map(filaJugador).join(''));
    contador();
  }
  function verMas() { if (S.mostrar >= S.jug.length) return; var desde = S.mostrar; S.mostrar += PAGINA; agregarFilas(desde); }
  function expandirJugador(id, btn) {
    var abierto = !S.expandidos.has(id);
    if (abierto) S.expandidos.add(id); else S.expandidos.delete(id);
    var o = S.jug.find(function (x) { return String(x.id) === String(id); }), n = o ? o.resto.length : 0;
    btn.setAttribute('aria-expanded', abierto ? 'true' : 'false');
    btn.firstChild.textContent = abierto ? 'Ocultar ' + n + (n === 1 ? ' línea' : ' líneas') : '+' + n + (n === 1 ? ' línea' : ' líneas');
    var r = document.getElementById('jg-' + id); if (r) r.hidden = !abierto;
    anunciar(abierto ? 'Mostrando ' + n + (n === 1 ? ' línea más' : ' líneas más') + ' de ' + (o ? o.j : 'este jugador') + '.' : 'Líneas de ' + (o ? o.j : 'este jugador') + ' ocultas.');
  }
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
      var i = S.pos.get(k); if (i == null) return;
      var el = cont.querySelector('.linea[data-k="' + CSS.escape(k) + '"]'); if (!el) return;   // fila no pintada (otra página o plegada): nada que tocar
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
    if (!quitada) toast('Agregada: ' + descPata(nueva) + (nueva.cuota ? ' @' + fC(nueva.cuota) : '') + ' · ' + S.ticket.length + (S.ticket.length === 1 ? ' pata' : ' patas'), verCombinadaBtn());
  }
  /* Botón «Ver» de los avisos: lleva a Mi combinada (en escritorio, la columna ya está a la vista: solo se enfoca). */
  var verCombinadaBtn = function () { return S.vista === 'combinada' ? [] : [{ txt: 'Ver', fn: abrirTicket }]; };

  // ----------------------------------------------------------------- avisos flotantes (toast) y confirmación al cargar una combinada
  var toastEl = null, toastT = 0;
  function cerrarToast() { clearTimeout(toastT); if (toastEl) { toastEl.hidden = true; toastEl.innerHTML = ''; toastEl._acc = []; } }
  /* Aviso corto abajo de la pantalla, con botones opcionales ([{txt, fn}]). Se va solo a los 5 s (8 s con «Deshacer»), salvo que tengas
     el puntero o el foco encima. Un solo aviso a la vez. El lector de pantalla recibe el mismo texto por #anuncio. */
  function toast(txt, acciones, ms) {
    if (!toastEl) {
      toastEl = document.createElement('div'); toastEl.id = 'toast'; toastEl.className = 'toast'; toastEl.hidden = true; toastEl._acc = [];
      toastEl.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.hasAttribute('data-toast-cerrar')) { cerrarToast(); return; }
        var a = toastEl._acc[+b.dataset.toast]; cerrarToast(); if (a && a.fn) a.fn();
      });
      var pausa = function () { clearTimeout(toastT); }, sigue = function () { if (!toastEl.hidden) toastT = setTimeout(cerrarToast, 3000); };
      toastEl.addEventListener('mouseenter', pausa); toastEl.addEventListener('focusin', pausa);
      toastEl.addEventListener('mouseleave', sigue); toastEl.addEventListener('focusout', sigue);
      document.body.appendChild(toastEl);
    }
    var conf = document.getElementById('confirmar-carga'); if (conf) conf.hidden = true;
    acciones = acciones || [];
    toastEl._acc = acciones;
    toastEl.innerHTML = '<span class="toast-txt">' + esc(txt) + '</span>' + acciones.map(function (a, i) { return '<button type="button" class="toast-btn" data-toast="' + i + '">' + esc(a.txt) + '</button>'; }).join('') +
      '<button type="button" class="toast-x" data-toast-cerrar aria-label="Cerrar aviso">×</button>';
    toastEl.hidden = false; toastEl.classList.remove('toast-in'); void toastEl.offsetWidth; toastEl.classList.add('toast-in');
    clearTimeout(toastT); toastT = setTimeout(cerrarToast, ms || (acciones.some(function (a) { return a.deshacer; }) ? 8000 : 5000));
  }

  /* Nombre que lleva a la página del jugador (sin enlace si hoy no tiene líneas). */
  function lnkJug(id, m, per, L, j) {
    var g = S.porClave.get(id + '|' + m + '|' + (per || ''));
    var href = g ? hrefJug(g, g.pasos.some(function (s) { return s.L === L; }) ? L : null) : hrefJugadorHoy(id, m, L);
    return href ? '<a class="lnk-jug" href="' + esc(href) + '"><b title="' + esc(j) + '">' + esc(j) + '</b></a>' : '<b title="' + esc(j) + '">' + esc(j) + '</b>';
  }
  /* op.soloTotales: cambió solo una línea o una cuota dentro de la tarjeta (que ya se actualizó sola): no se vuelve a armar. */
  function cambioTicket(op) {
    guardarTicket();
    if (op && op.soloTotales) pintarTotales(); else pintarTicket();
    if (S.vista === 'jugador' && window.NbaJugador) window.NbaJugador.refrescar();
    // solo cambian las filas que estaban o están en la combinada (si Líneas no está pintada, no hay nada que tocar)
    var claves = new Set(S.pintadas);
    S.ticket.forEach(function (l) { claves.add(l.gkey); });
    S.pintadas = new Set(S.ticket.map(function (l) { return l.gkey; }));
    repintarFilas(claves);
    repintarBajas();
    if (window.NbaSeguimiento) window.NbaSeguimiento.refrescar();     // el «+» de «Las 5 de hoy»
    if (S.les.doc) { listarNovedades(); pintarLes(); }               // «En tu combinada» y qué novedades son importantes dependen de las patas
    if (window.NbaVivo) window.NbaVivo.refrescar();
  }

  var cuotaTotal = function () { return U.cuotaTotalPatas(S.ticket); };
  var calcular = function () { return U.calcularCombinada(S.ticket, window.Correlacion); };

  /* Mi combinada: arriba la tarjeta (totales fijos: cuota, probabilidad, ventaja y semáforo; avisos graves primero) con las patas compactas
     debajo; después la apuesta y las acciones. La tarjeta es la de las demás pantallas (tarjeta.js). */
  function pintarTicket() {
    var legs = S.ticket, cont = $$('#ticket-cuerpo'), n = legs.length;
    if (window.NbaPantallas) window.NbaPantallas.ticket(n);          // escritorio: la columna solo se ve con patas
    $$('#ticket-n').textContent = n;
    $$('#tab-ticket-n').textContent = n;
    $$('#tab-ticket-sr').textContent = n === 1 ? ' pata' : ' patas';
    $$('#tab-ticket').hidden = !n;
    S.tarjetaTicket = null;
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
    cont.innerHTML = nota + '<div id="t-card"></div><div id="t-totales"></div>';
    pintarTotales();
    var card = window.NbaTarjeta.crear({
      idT: 'cx-ticket', modo: 'ticket', compacta: true, quitable: true, patas: S.ticket,
      alLinea: function (k, pata) { S.ticket[k] = pata; S.notaTicket = ''; cambioTicket({ soloTotales: true }); anunciar('Línea de ' + pata.j + ': más de ' + fL(pata.L) + (pata.cuota ? ' a ' + fC(pata.cuota) : '') + '.'); },
      alQuitar: function (k) {
        var l = S.ticket[k]; if (!l) return;
        S.ticket.splice(k, 1); S.notaTicket = ''; cambioTicket();
        anunciar('Quitada: ' + descPata(l) + '. Combinada: ' + S.ticket.length + (S.ticket.length === 1 ? ' pata.' : ' patas.'));
        enfocar($('#ticket-cuerpo .cx-quitar') || $('#h-ticket'));
      },
      alCuota: function () { guardarTicket(); },
      alCambio: function (c) { actualizarResumen(c); }
    });
    S.tarjetaTicket = card;
    $$('#t-card').appendChild(card.el);
  }

  /* Píldora del encabezado (cuota y probabilidad), nombre accesible y «cobrarías» según la cuota total vigente. */
  function actualizarResumen(c) {
    var res = (c.cuota ? '@' + fC(c.cuota) + ' · ' : '') + fP(c.conj);
    $$('#ticket-resumen').textContent = res;
    $$('#abrir-ticket').setAttribute('aria-label', 'Combinada ' + S.ticket.length + ' ' + res + ' · Mi combinada: ' + S.ticket.length + (S.ticket.length === 1 ? ' pata' : ' patas') + (c.cuota ? ', cuota ' + fC(c.cuota) : '') + ', probabilidad ' + fP(c.conj));
    var sp = $('#t-totales .stake span:last-child'); if (sp) sp.textContent = c.cuota ? 'cobrarías ' + nfDin.format(S.stake * c.cuota) : '';
  }

  /* Debajo de la tarjeta: lo que se apuesta y las acciones. «Registrar apuesta» es el único botón principal. */
  function pintarTotales() {
    var cont = $('#t-totales'); if (!cont) return;
    var c = calcular(), gan = c.cuota ? S.stake * c.cuota : null;
    cont.innerHTML = '<div class="stake"><label for="stake">Apuesta</label><input id="stake" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="' + U.fMonto(S.stake) + '">' +
      '<span>' + (gan ? 'cobrarías ' + nfDin.format(gan) : '') + '</span></div>' +
      '<p class="nota">La ventaja estimada compara la probabilidad del modelo con la cuota total. El modelo todavía se está validando contra resultados: desconfiá de las ventajas muy altas.</p>' +
      '<div class="acciones"><button type="button" class="btn primario" id="t-registrar" aria-controls="registrar">Registrar apuesta</button>' +
      '<button type="button" class="btn" id="t-guardar" aria-expanded="false" aria-controls="t-extra">Guardar para después</button>' +
      '<button type="button" class="btn" id="t-copiar">Copiar texto</button><button type="button" class="btn btn-peligro" id="t-limpiar">Vaciar</button></div>' +
      '<div id="t-extra"></div>';
    actualizarResumen(c);
  }

  function textoTicket() {
    var c = calcular();
    return 'Combinada (' + S.ticket.length + ' patas)' + (c.cuota ? ' — cuota ' + fC(c.cuota) : '') + ' — prob. ' + fP(c.conj) + '\n' +
      S.ticket.map(function (l) { return '• ' + descPata(l) + ' (' + l.eq + (l.loc ? ' vs ' : ' @ ') + l.riv + ')' + (l.cuota ? ' @' + fC(l.cuota) : ''); }).join('\n');
  }
  /* Copia al portapapeles; si el navegador no deja, muestra el texto en un cuadro ya seleccionado para copiarlo a mano (sin window.prompt). */
  function copiar(txt, btn) {
    var ok = function () { btn.textContent = '¡Copiado!'; anunciar('Texto de la combinada copiado.'); setTimeout(function () { btn.textContent = 'Copiar texto'; }, 1500); };
    var manual = function () {
      var ex = $('#t-extra'); if (!ex) return;
      ex.innerHTML = '<div class="copia-manual"><label for="t-copia-txt">No pude copiar solo: seleccioná y copiá este texto.</label><textarea id="t-copia-txt" readonly rows="' + Math.min(8, txt.split('\n').length + 1) + '"></textarea></div>';
      var ta = $('#t-copia-txt'); ta.value = txt; ta.focus(); ta.select();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, manual); else manual();
  }
  /* «Guardar para después»: pide el nombre en un formulario dentro de la combinada (sin window.prompt). */
  function formularioGuardar() {
    var ex = $('#t-extra'), b = $('#t-guardar'); if (!ex) return;
    if (ex.querySelector('#t-guardar-form')) { ex.innerHTML = ''; if (b) b.setAttribute('aria-expanded', 'false'); return; }
    ex.innerHTML = '<form class="guardar-form" id="t-guardar-form" autocomplete="off"><label for="t-guardar-nombre">Nombre de la combinada</label>' +
      '<div class="guardar-fila"><input id="t-guardar-nombre" type="text" maxlength="60" value="Combinada ' + (S.guardadas.length + 1) + '">' +
      '<button type="submit" class="btn primario">Guardar</button><button type="button" class="btn" data-guardar-cancelar>Cancelar</button></div></form>';
    if (b) b.setAttribute('aria-expanded', 'true');
    var i = $('#t-guardar-nombre'); i.focus(); i.select();
  }
  function guardarCombinada(nombre) {
    var c = calcular(), n = String(nombre || '').trim() || 'Combinada';
    S.guardadas.unshift({ nombre: n, fecha: S.data.fecha, legs: JSON.parse(JSON.stringify(S.ticket)), cuota: c.cuota, p: c.conj });
    guardar(CLAVE_GUARDADAS, S.guardadas); pintarGuardadas();
    var ex = $('#t-extra'); if (ex) ex.innerHTML = '';
    var b = $('#t-guardar'); if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); }
    anunciar('Guardada: ' + n + '.');
    toast('Guardada «' + n + '» en Combinadas guardadas.');
  }
  function pintarGuardadas() {
    var g = S.guardadas, cont = $$('#guardadas');
    if (!g.length) { cont.innerHTML = '<p class="nota">Todavía no guardaste combinadas.</p>'; return; }
    cont.innerHTML = g.map(function (x, i) {
      var otroDia = x.fecha && S.data && x.fecha !== S.data.fecha;
      return '<div class="guardada"><span><b>' + esc(x.nombre || 'Combinada') + '</b>' + (x.auto ? ' <span class="tag corto" title="Era tu combinada abierta de ese día: se guardó sola al cambiar de día">sin registrar</span>' : '') + '<br><small>' + x.legs.length + (x.legs.length === 1 ? ' pata' : ' patas') + ' · ' +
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
    var nota = otroDia ? '«' + nombre + '» es del ' + diaMes(gu.fecha) + ': la armé de nuevo con las cuotas y probabilidades de hoy' + (r.quitadas.length ? '; saqué ' + r.quitadas.join(', ') + ' (hoy no está publicada)' : '') + '.'
      : (r.quitadas.length || r.cambiadas ? 'Cargué «' + nombre + '» con los datos actuales' + resumenCambios(r) + '.' : '');
    cargarEnTicket(r.legs, nombre, { nota: nota, enfocar: true });
  }

  // ----------------------------------------------------------------- cargar una combinada en Mi combinada (reemplazar / sumar / deshacer)
  /* nuevas: patas (formato nuevaPata). Con Mi combinada vacía se carga directo; si ya tiene patas se pregunta qué hacer, sin bloquear la página. */
  function cargarEnTicket(nuevas, nombre, op) {
    op = op || {};
    if (S.ticket.length) preguntarCarga(nuevas, nombre, op); else aplicarCarga(nuevas, nombre, 'reemplazar', op);
  }
  function aplicarCarga(nuevas, nombre, modo, op) {
    op = op || {};
    var antes = JSON.parse(JSON.stringify(S.ticket));
    if (modo === 'sumar') {
      var out = S.ticket.slice();
      nuevas.forEach(function (n) { var i = out.findIndex(function (x) { return x.gkey === n.gkey; }); if (i >= 0) out[i] = n; else out.push(n); });   // mismo jugador y mercado: gana la línea nueva
      S.ticket = out;
    } else S.ticket = nuevas.slice();
    S.notaTicket = op.nota || '';
    cambioTicket();
    var c = calcular(), cierre = S.ticket.length + (S.ticket.length === 1 ? ' pata' : ' patas') + (c.cuota ? ' · @' + fC(c.cuota) : '');
    anunciar('Cargada: ' + nombre + (modo === 'sumar' ? ' (sumada)' : '') + '. ' + cierre + '.' + (S.notaTicket ? ' ' + S.notaTicket : ''));
    abrirTicket();
    if (op.enfocar) enfocar($('#h-ticket'));
    toast((modo === 'sumar' ? 'Sumada «' : 'Cargada «') + nombre + '»: ' + cierre, [{ txt: 'Deshacer', deshacer: true, fn: function () {
      S.ticket = antes; S.notaTicket = ''; cambioTicket(); anunciar('Carga deshecha. Combinada: ' + S.ticket.length + (S.ticket.length === 1 ? ' pata.' : ' patas.'));
    } }]);
    if (op.alCargar) op.alCargar(modo);       // quien pidió la carga (p. ej. la IA al leer una imagen) se entera cuando de verdad se cargó
  }
  /* Confirmación en una barra abajo (role=group, no modal): «Reemplazar / Sumar / Cancelar». Escape cancela y devuelve el foco. */
  var pendienteCarga = null;
  function cerrarConfirmacion(devolverFoco) {
    var el = document.getElementById('confirmar-carga'); if (el) { el.hidden = true; el.innerHTML = ''; }
    var o = pendienteCarga; pendienteCarga = null;
    if (devolverFoco && o && o.opener && o.opener.isConnected) enfocar(o.opener);
  }
  function preguntarCarga(nuevas, nombre, op) {
    var el = document.getElementById('confirmar-carga');
    if (!el) {
      el = document.createElement('div'); el.id = 'confirmar-carga'; el.className = 'confirmar-carga'; el.hidden = true;
      el.setAttribute('role', 'group'); el.setAttribute('aria-labelledby', 'confirmar-carga-txt');
      el.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-c]'); if (!b || !pendienteCarga) return;
        var o = pendienteCarga, acc = b.dataset.c;
        cerrarConfirmacion(acc === 'cancelar');
        if (acc === 'reemplazar' || acc === 'sumar') aplicarCarga(o.nuevas, o.nombre, acc, o.op);
        else anunciar('Carga cancelada: tu combinada sigue igual.');
      });
      el.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pendienteCarga) { cerrarConfirmacion(true); anunciar('Carga cancelada: tu combinada sigue igual.'); } });
      document.body.appendChild(el);
    }
    cerrarToast();
    var n = S.ticket.length;
    pendienteCarga = { nuevas: nuevas, nombre: nombre, op: op, opener: document.activeElement };
    el.innerHTML = '<p id="confirmar-carga-txt">Ya tenés ' + n + (n === 1 ? ' pata' : ' patas') + ' en Mi combinada. ¿Qué hacemos con «' + esc(nombre) + '» (' + nuevas.length + (nuevas.length === 1 ? ' pata' : ' patas') + ')?</p>' +
      '<div class="confirmar-acc"><button type="button" class="btn primario" data-c="reemplazar">Reemplazar</button><button type="button" class="btn" data-c="sumar">Sumar</button><button type="button" class="btn" data-c="cancelar">Cancelar</button></div>';
    el.hidden = false;
    anunciar('Ya tenés ' + n + (n === 1 ? ' pata' : ' patas') + ' en Mi combinada. Elegí Reemplazar, Sumar o Cancelar.');
    enfocar(el.querySelector('[data-c="reemplazar"]'));
  }

  // ----------------------------------------------------------------- combinadas sugeridas del día
  var COMBOS = [];
  function prepararSugeridas() { if (!S.data || S.hecho.sugeridas) return; S.hecho.sugeridas = true; sugeridasDia(); }
  function sugeridasDia() {
    var libres = S.grupos.filter(function (g) { return !estadoDe(g.gid) && !lesDudoso(g); });   // sin partidos empezados ni jugadores que el reporte oficial da en duda
    COMBOS = window.Sugeridas.todas(libres);
    var cont = $$('#sug-dia');
    if (!COMBOS.length) {
      cont.innerHTML = '<div class="vacio vacio-accion">' + (S.grupos.length && !libres.length ? 'Todos los partidos de hoy ya empezaron: no hay combinadas sugeridas.' : 'Hoy no hay suficientes líneas verdes o amarillas con cuota para armar combinadas sugeridas.') + ' <div class="vacio-acc"><a class="btn" href="#/lineas">Ver todas las líneas</a></div></div>';
      return;
    }
    // en el orden de los niveles; una variante que hoy no se pudo armar deja su lugar con la explicación
    var vacias = [];
    cont.innerHTML = '';
    window.Sugeridas.NIVELES.forEach(function (nv) {
      nv.variantes.forEach(function (n) {
        var i = COMBOS.findIndex(function (c) { return c.id === nv.id && c.n === n; });
        if (i >= 0) {
          var c = COMBOS[i];
          c.card = window.NbaTarjeta.crear({
            idT: 'comb-t-' + i, nombre: c.nombre, meta: c.n + ' patas · cuota ≥ ' + fC(c.T), nivel: c.id, modo: 'propuesta', quitable: true, nota: c.resumen,
            patas: c.legs.map(function (l) { return U.nuevaPata(l.g, l.s, 'mas'); }),
            acciones: [{ id: 'cargar', txt: 'Cargar en mi combinada', clase: 'secundario', attrs: { 'data-comb': String(i) } }],
            alAccion: function (id, card) { if (id === 'cargar') cargarPatas(card.actuales(), c.nombre); }
          });
          cont.appendChild(c.card.el); return;
        }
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
    var tot = COMBOS.length + vacias.length, rs = $('#sug-resumen');
    if (rs) rs.textContent = COMBOS.length === tot ? 'Armadas con las mejores líneas «más de» de hoy, de más segura a más soñadora.' : 'Hoy se pudieron armar ' + COMBOS.length + ' de ' + tot + ' combinadas, de más segura a más soñadora.';
    if (vacias.length) cont.insertAdjacentHTML('beforeend', '<h3 class="sug-sub">No se pudieron armar hoy</h3>' + vacias.join(''));
    pintarRealSugeridas();
  }
  /* Patas {g, s} → Mi combinada (si ya hay patas, pregunta: reemplazar / sumar / cancelar) y abre «Mi combinada». */
  function cargarPatas(legs, nombre, op) {
    cargarEnTicket(legs.map(function (l) { return U.nuevaPata(l.g, l.s, 'mas'); }), nombre, op);
  }

  // ----------------------------------------------------------------- acierto real (data/calibracion.json) junto al semáforo y a las sugeridas
  var NOMBRE_NIVEL = { segura: 'Segura', intermedia: 'Intermedia', sonadora: 'Soñadora' };
  function cargarCalibracion() {
    pedirJSON('data/calibracion.json', 10 * 60e3).then(function (d) {
      S.cal = d && typeof d === 'object' ? d : null; pintarRealSemaforo(); pintarRealSugeridas(); if (S.data) { pintarBajas(); pintarNotaTop(); }
    }, function () { /* sin calibración (todavía no existe o sin red): no se muestra nada */ });
  }
  var diasCal = function () { return S.cal ? lista(S.cal.dias).length : 0; };
  /* Debajo de los filtros de semáforo: cuánto acertó cada color en las líneas principales de los días ya corregidos. Solo con muestra suficiente hay porcentaje. */
  function pintarRealSemaforo() {
    var f = $('#f-color'); if (!f) return;
    var el = $('#real-semaforo');
    if (!el) {
      var host = (f.closest && f.closest('.filtros')) || f.parentNode;
      el = document.createElement('p'); el.id = 'real-semaforo'; el.className = 'real-nota'; host.insertAdjacentElement('afterend', el);
    }
    var pc = S.cal && S.cal.lineas && S.cal.lineas.por_color;
    var partes = ['verde', 'amarillo', 'rojo'].map(function (c) {
      var h = U.hitReal(pc && pc[c], U.MUESTRA_LINEAS);
      return h ? '<span class="real-c"><span class="dot ' + c + '" aria-hidden="true"></span>' + c.charAt(0).toUpperCase() + c.slice(1) + ' ' + U.txtHitReal(h) + '</span>' : '';
    }).filter(Boolean);
    el.hidden = !partes.length;
    el.innerHTML = partes.length ? '<b>Acierto real</b> en ' + diasCal() + ' días (línea principal): ' + partes.join(' · ') + ' <a href="#/resultados">Ver resultados ›</a>' : '';
  }
  /* Bajo cada sugerida: la probabilidad ajustada por lo que de verdad se cumplieron las líneas de ese tipo, y el récord real del nivel
     (el total y, aparte, el de los días con probabilidades ya calibradas). */
  function pintarRealSugeridas() {
    if (!S.cal) return;
    var sg = S.cal.sugeridas || {}, aj = sg.ajuste, delta = U.deltaSugeridas(S.cal);
    COMBOS.forEach(function (c) {
      if (!c.card) return;
      var partes = [];
      if (delta < 0 && window.Correlacion) {
        var patas = function (d) { return c.legs.map(function (l) { return { id: l.g.id, eq: l.g.eq, gid: l.g.gid, m: l.g.m, lado: 'mas', p: U.ajustarP(l.s.p, d) }; }); };
        var cruda = window.Correlacion.conjunta(patas(0)).conj, ajustada = window.Correlacion.conjunta(patas(delta)).conj;
        partes.push('<b>Probabilidad ajustada de la propuesta: ' + fP(ajustada) + '</b> (el modelo dice ' + fP(cruda) + '). Las líneas que pueden entrar en una sugerida prometían ' +
          fP(aj.prometido) + ' y se cumplieron ' + fP(aj.real) + ' (' + aj.n.toLocaleString('es-AR') + ' líneas).');
      }
      var h = U.hitReal(sg[c.id], U.MUESTRA_COMBS), nom = esc(NOMBRE_NIVEL[c.id] || c.nombre);
      if (h) partes.push('<b>Acierto real de las ' + nom + '</b>: ' + esc(U.txtHitReal(h).replace('muestra chica', 'muestra chica, todavía no alcanza para un porcentaje')) + '.');
      var cal = sg[c.id] && sg[c.id].calibradas;
      if (cal && cal.n > 0 && sg[c.id].n > cal.n) partes.push('Con las probabilidades ya calibradas (desde el ' + esc(diaMes(cal.desde)) + '): ' + cal.ganadas + ' de ' + cal.n + '.');
      if (c.id === 'sonadora') partes.push('<b>Muy improbable</b>: con 7 patas el margen de la casa se cobra 7 veces. Si la jugás, que sea poca plata.');
      c.card.ponerReal(partes.length ? partes.join(' ') + ' <a href="#/resultados">Ver resultados ›</a>' : '');
    });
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
    var libres = S.grupos.filter(function (g) { return !estadoDe(g.gid) && !lesDudoso(g); });   // sin partidos empezados ni dudosos del reporte oficial, como las sugeridas
    if (!libres.length) return aviso('Todos los partidos de hoy ya empezaron: no se puede armar una combinada nueva.');
    var r = U.armarCombinada(libres, { T: op.T, n: op.n, pmin: op.pmin, colores: op.colores, porJuego: op.porJuego, tipos: op.tipos, excluidos: excl }, window.Sugeridas);
    var reglas = 'probabilidad ≥ ' + fP(op.pmin) + ', ' + op.colores.join(' o ') + ', ' + op.tipos.map(function (t) { return TIPO_TXT[t]; }).join(', ') +
      ', cuota de cada pata ≥ ' + fC(U.CUOTA_PREF) + ' y máximo ' + op.porJuego + ' por partido';
    var otraVez = otra && Object.keys(PROPIA.excl).length ? ' <button type="button" class="btn" data-propia="reiniciar">Volver a la primera opción</button>' : '';
    if (r.error === 'pocas') {
      return aviso(otra && Object.keys(PROPIA.excl).length ? 'No hay otra opción sin repetir los jugadores de las anteriores (' + esc(reglas) + ').'
        : 'No hay suficientes líneas que cumplan (' + esc(reglas) + '): alcanzan para ' + r.alcanza + ' de ' + op.n + ' patas. Probá bajar la probabilidad mínima, sumar colores o mercados, permitir más patas por partido o pedir menos patas.', otraVez);
    }
    if (r.error === 'cuota') {
      return aviso('Con ' + op.n + ' patas que cumplan (' + esc(reglas) + ') la cuota más alta posible es ≈ ' + fC(r.maxCuota) + ': no llega a ' + fC(op.T) +
        '. Probá bajar la cuota objetivo, sumar patas o bajar la probabilidad mínima.', otraVez);
    }
    var cj = window.Correlacion.conjunta(r.legs.map(function (l) { return { id: l.g.id, eq: l.g.eq, gid: l.g.gid, m: l.g.m, lado: 'mas', p: l.s.p }; }));
    PROPIA.n = otra ? PROPIA.n + 1 : 1;
    var c = { id: 'propia', nombre: 'A tu medida' + (PROPIA.n > 1 ? ' · opción ' + PROPIA.n : ''), n: op.n, T: op.T, legs: r.legs, p: cj.conj,
      cuota: r.legs.reduce(function (a, l) { return a * l.cu; }, 1), resumen: 'Reglas: ' + reglas + '.' };
    r.legs.forEach(function (l) { PROPIA.excl[l.g.id] = true; });
    PROPIA.res = c;
    c.card = window.NbaTarjeta.crear({
      idT: 'comb-propia-t', nombre: c.nombre, meta: c.n + ' patas · cuota ≥ ' + fC(c.T), nivel: 'propia', modo: 'propuesta', quitable: true, nota: c.resumen,
      patas: r.legs.map(function (l) { return U.nuevaPata(l.g, l.s, 'mas'); }),
      acciones: [{ id: 'cargar', txt: 'Cargar en mi combinada', clase: 'secundario', attrs: { 'data-propia': 'cargar' } }, { id: 'otra', txt: 'Otra opción', attrs: { 'data-propia': 'otra' } }],
      alAccion: function (id, card) {
        if (id === 'cargar') cargarPatas(card.actuales(), c.nombre);
        else if (id === 'otra') { armar(true); enfocar($('#armar-res [data-propia="otra"]') || $('#armar-res .armar-msg')); }
      }
    });
    res.innerHTML = ''; res.appendChild(c.card.el);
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
      var b = e.target.closest('[data-propia="reiniciar"]'); if (b) armar(false);       // cargar y «otra opción» los maneja la tarjeta
    });
  }

  // ----------------------------------------------------------------- método
  function metodo() {
    var m = S.data.modelo || {}, a = m.acierto || {};
    var we = typeof a.mezcla_empirico === 'number' ? a.mezcla_empirico : 0.30, vm = a.vida_media || 15, pa = a.peso_anterior != null ? a.peso_anterior : 0.6, kp = a.k_prior || 6, pmax = a.p_max || 0.96;
    $$('#metodo').innerHTML =
      '<h3>De dónde salen los datos</h3><p>Líneas, partidos de cada jugador, promedios, minutos, lesiones y cuotas de Betano (con su escalera de líneas «más de»): <a href="https://ludoprops.com" rel="noopener">LudoProps</a>. El estado de lesión (probable, cuestionable, dudoso, baja) sale del reporte oficial de la NBA vía LudoProps y se cruza en cada corrida con las lesiones de ESPN: si ESPN ya lo da de baja, se muestra como baja. Spread, total y moneyline: ESPN (DraftKings). Back-to-back: calendario de ESPN de los 3 días previos. <b>Stake no tiene API pública</b>: si apostás ahí, editá la cuota de cada pata en la combinada.</p>' +
      '<h3>La línea de referencia es la de Betano</h3><p>Cada jugador y mercado tiene la <b>línea principal de Betano</b> (la marcada «Betano») y su escalera de líneas «más de». Solo se muestran líneas con <b>cuota de al menos ' + fC(U.CUOTA_MIN) + '</b>: las que pagan menos casi no suman a una combinada. Los «menos de» están ocultos salvo que actives «Mostrar también «menos de»».</p>' +
      '<h3>La cuota de bet365, al lado</h3><p>Cuando <span lang="en">LudoProps</span> trae la cuota de <b>bet365</b> para esa misma línea, aparece al lado de la de Betano, con una marca (▲) en la que paga más. Es <b>solo para comparar</b>: mirar la misma línea en dos casas y quedarte con la que más paga es lo único que la investigación mostró que achica el margen de la casa. No entra en el modelo: la probabilidad, el semáforo, el filtro de cuota mínima, las sugeridas y Mi combinada siguen usando la cuota de Betano. En Líneas → «Más filtros» podés pedir solo las líneas donde bet365 paga más.</p>' +
      '<h3>Tasas de acierto (como props.cash)</h3><p>Para cada línea se cuenta en cuántos partidos el jugador hizo <b>más</b> que la línea: últimos 5 (L5), 10 (L10) y 20 (L20), esta temporada (Temp) y los últimos 50 partidos del registro (Últ. 50, incluye la temporada pasada). Solo temporada regular; los partidos en los que no jugó no cuentan. En la página de cada jugador ves el gráfico partido a partido con fecha y rival, y en Líneas elegís qué ventana mostrar.</p>' +
      '<h3>Probabilidad del modelo</h3><p>Se mezclan dos estimaciones: el <b>acierto ponderado</b> (los partidos recientes pesan más: uno de hace ' + fL(vm) + ' partidos pesa la mitad que el último, y los de la temporada pasada pesan ' + fL(pa) + ' más; la probabilidad de Betano sin margen entra como ' + fL(kp) + ' partidos «virtuales», así que con pocos partidos manda la casa) y la <b>proyección</b> de hoy (minutos y rol, riesgo de <b>paliza</b> —spread → probabilidad de que el margen supere ' + fL(m.umbral_blowout || 14.5) + ' puntos— y compañeros ausentes; el back-to-back no resta minutos porque en los resultados reales no rindieron menos). Modelo = ' + Math.round(we * 100) + '% acierto ponderado + ' + Math.round((1 - we) * 100) + '% proyección, con techo de ' + fP(pmax) + '. Esa cifra después se <b>calibra con los resultados reales</b> de los días anteriores: como el modelo agrega poca información sobre la casa, se lo acerca a la probabilidad de Betano y se corrige el margen de las líneas altas. La probabilidad que ves, la ventaja y el valor esperado ya están calibrados.</p>' +
      '<h3>Ventaja y mejores líneas</h3><ul><li><b>Ventaja</b> = Modelo − probabilidad de Betano sin margen, en puntos. Positiva: el modelo la ve más probable que la casa.</li><li><b>Valor esperado</b> = Modelo × cuota − 1: lo que se espera ganar o perder por cada peso apostado.</li><li><b>Más segura</b>: la línea de mayor probabilidad (con cuota ≥ ' + fC(U.CUOTA_MIN) + '). <b>Mejor valor</b>: la de mayor valor esperado entre las de probabilidad ≥ 55% y valor esperado positivo (muchos días no hay). <b>Recomendada</b>: la más alta de mejor color del semáforo.</li>' +
        '<li><b>Revisá</b>: una ventaja de más de ' + Math.round(U.VENTAJA_ALTA * 100) + ' puntos casi siempre es ruido de pocos partidos, una lesión o una cuota mal cargada; mirala antes de apostar.</li>' +
        '<li><b>Historial corto</b>: puntos, rebotes, asistencias y combos traen toda la temporada y los últimos 50 partidos; el resto de los mercados solo sus últimos ~20, así que sus tasas y su ventaja son más ruidosas. Por eso Líneas arranca en «Principales».</li></ul>' +
      '<h3>Semáforo (por línea)</h3><ul><li><b>Verde:</b> probabilidad calibrada ≥ 60%, al menos 24 minutos proyectados y sin ningún estado de lesión (amarillo si hay riesgo alto de paliza, el modelo es básico o no hay cuota de Betano).</li><li><b>Amarillo:</b> probabilidad calibrada ≥ 55%.</li><li><b>Rojo:</b> el resto. Automático si el jugador figura con cualquier estado de lesión que no sea Probable (Questionable, Doubtful, Out…), el sitio lo marca «no sugerir» o juega pocos minutos.</li></ul><p>El color mide la <b>solidez de la probabilidad</b>, no el valor: con los resultados reales, ni el verde ni el amarillo superaron a la casa (los dos aciertan lo que la cuota ya decía) y el margen de Betano (≈ 8% en la línea principal) hace que apostar a todas pierda plata. Las alertas de racha, promedios o historial en contra siguen apareciendo como aviso pero ya no cambian el color: a igual probabilidad no mejoraban el acierto. El «menos» de la línea principal usa la misma regla.</p>' +
      '<h3>Combinadas sugeridas</h3><p><b>Segura</b> (3 y 4 patas, cuota ≥ 1,99), <b>Intermedia</b> (4 y 5 patas, cuota ≥ 5) y <b>Soñadora</b> (7 patas, cuota ≥ 20). Para cada una se eligen las patas «más de» que maximizan la probabilidad conjunta con la cuota mínima, con un jugador por pata y solo líneas con cuota de al menos ' + fC(U.CUOTA_MIN) + ', modelo completo, sin jugadores dudosos y de partidos que no empezaron. La Segura usa solo líneas verdes de al menos 68% (la probabilidad ya viene calibrada con los resultados: una línea de 68% hoy equivale a una de ≈ 72% antes); la Intermedia, verdes y amarillas de al menos 60%; la Soñadora, de al menos 50%. Si un día no alcanzan las líneas, esa variante dice «No se pudo armar hoy».</p>' +
      '<h3>Combinadas</h3><p>La probabilidad conjunta usa una cópula gaussiana: patas del mismo jugador se tratan como correlacionadas y las del mismo partido con una correlación leve. Entre partidos distintos se asumen independientes. La cuota total es el producto de las cuotas.</p>' +
      '<h3>Partidos empezados</h3><p>Cuando un partido ya empezó, su tarjeta y sus líneas dicen «En juego» o «Final». Sus líneas no se pueden sumar a la combinada y no entran en las sugeridas, porque las cuotas publicadas son de antes del inicio.</p>' +
      '<h3>Las 10 que más vienen saliendo</h3><p>En Partidos, las líneas «más de» de hoy con <b>cuota de Betano de ' + fC(U.CUOTA_PREF) + ' o más</b> que más veces se cumplieron en los últimos 10, 15 o 20 partidos del jugador (elegís cuántos; tiene que haber jugado esa cantidad completa). Va <b>una sola línea por jugador</b>, la de mejor acierto; los empates se ordenan por la probabilidad del modelo y después por la cuota. De arranque solo entran puntos, rebotes, asistencias y combos; no entran las líneas de un cuarto, los jugadores que son baja o dudosos, ni los partidos que ya empezaron.</p><p><b>Ojo</b>: que una línea venga saliendo no asegura que siga. La casa ve la misma racha y la cuota ya la descuenta: en 18 días reconstruidos (2 al 27/12/2026) este top se cumplió entre 62% y 64% de las veces, y con una cuota media de 1,51 hace falta 66% para no perder. Sirve para elegir entre líneas parecidas, no para ganarle a la casa. Desde esta versión el top de cada día se guarda antes de los partidos y su acierto real aparece debajo de la lista.</p>' +
      '<h3>Lesiones al minuto</h3><p>En Partidos, las novedades del <b>reporte oficial de lesiones de la NBA</b> (el mismo del que salen los avisos de «out» y «questionable» que circulan en las redes) y los quintetos que se van confirmando. Se lee cada 15 minutos y la página lo vuelve a mirar cada 3. Cuando el reporte da a un jugador un estado <b>más grave</b> que el del resto de los datos, toda la página muestra el del reporte (nunca al revés), ese jugador sale de «Las 10 que más vienen saliendo» y de las sugeridas, y si está en tu combinada lo vas a ver marcado. La probabilidad del modelo y el semáforo <b>no</b> se recalculan con ese dato: se actualizan con la próxima corrida completa. «Importantes» deja afuera lo de la G League, las bajas que ya llevan 3 partidos o más y a los suplentes sin líneas hoy. Los avisos del navegador son opcionales y solo funcionan con la página abierta.</p>' +
      '<h3>Líneas que mejoran por las bajas</h3><p>Cuando falta un compañero, la proyección de otros jugadores sube (más minutos, más tiros). LudoProps calcula ese cambio por jugador y mercado, y la probabilidad del modelo <b>ya lo incluye</b>; la sección de la pantalla principal solo muestra a quienes más suben respecto de su línea, con su mejor línea «más de». Es una estimación: si el ausente en realidad juega, la ventaja desaparece. Verificá las lesiones antes de apostar.</p>' +
      '<h3>Seguimiento (apuestas ficticias)</h3><p>Cada día, antes del primer partido, quedan fijas <b>5 simples</b> (la mayor probabilidad del modelo con cuota de 1,50 o más, una por jugador y, mientras alcance, una por partido), <b>3 dobles</b> de cuota cercana a 2 o más y <b>1 soñadora</b> de cuota 5 o más. Están orientadas al «más de»: un «menos de» entra solo si es muy claro o muy beneficioso. Cada grupo se sigue por separado. Se les pone un stake en unidades y se anota cómo sale cada una, con un banco de 100 unidades por grupo. El margen de error del rendimiento («±») se calcula por día y aparece desde el segundo día cerrado; una apuesta que a los ' + ((window.Seguimiento && window.Seguimiento.DIAS_ESPERA) || 7) + ' días sigue sin resultado se anula. Es plata de mentira: sirve para medir si lo que muestra la página funciona, y hasta juntar unas 300 apuestas el resultado es sobre todo suerte. <a href="#/seguimiento">Ver el seguimiento</a></p>' +
      '<h3>La IA</h3><p>El chat usa <b>tu propia clave</b> de la API de Claude, guardada solo en tu navegador. La IA consulta los datos de esta página con herramientas y las combinadas las arma el mismo optimizador de las sugeridas: cuota y probabilidad las calcula el código, no el modelo. Las combinadas traen una barra por pata para subir o bajar la línea y ver cómo cambian la cuota total y la probabilidad, y cada jugador muestra su estado de lesión (cuestionable, dudoso, probable o sin reporte). Puede equivocarse en lo que escribe alrededor: es análisis estadístico, no una garantía.</p>' +
      '<h3>Límites</h3><ul><li>Las probabilidades se <b>contrastan con resultados</b> todos los días: lo ves en <a href="#/resultados">Resultados y calibración</a>. Con pocos días no se puede sacar ninguna conclusión.</li><li>Una tasa de acierto alta con pocos partidos (por ejemplo 5/5) cambia mucho por azar: mirá siempre la cantidad de partidos (x/n).</li><li>El defensa-por-posición se muestra solo como contexto: hay poca evidencia de que prediga.</li><li>Las lesiones cambian hasta minutos antes del partido. Verificá antes de apostar.</li><li>Esto es análisis estadístico, no una garantía ni consejo financiero. Apostá solo lo que puedas perder.</li></ul>';
  }

  // ----------------------------------------------------------------- secciones y rutas  (#/vista  ·  #/lineas?partido=GID)
  var VISTAS = ['partidos', 'lineas', 'sugeridas', 'seguimiento', 'combinada', 'mas', 'resultados', 'apuestas', 'metodo', 'asistente', 'jugador'];
  var TITULOS = { partidos: 'Partidos', lineas: 'Líneas', sugeridas: 'Sugeridas', seguimiento: 'Seguimiento', combinada: 'Mi combinada', mas: 'Más', resultados: 'Resultados y calibración',
    apuestas: 'Mis apuestas', metodo: 'Cómo se calcula', asistente: 'Preguntale a la IA', jugador: 'Jugador' };
  var TITULO_ID = { partidos: 'h-partidos', lineas: 'h-lineas', sugeridas: 'h-sug', seguimiento: 'h-seg', combinada: 'h-ticket', mas: 'h-mas', resultados: 'h-res', apuestas: 'h-apu', metodo: 'h-metodo', asistente: 'h-asistente', jugador: 'h-jugador' };
  var PESTANA = { resultados: 'mas', apuestas: 'mas', metodo: 'mas', asistente: 'mas' };       // secciones secundarias: se marca la pestaña «Más»
  var MODULOS = ['NbaTarjeta', 'NbaResultados', 'NbaApuestas', 'NbaVivo', 'NbaJugador', 'NbaAsistente', 'NbaPantallas', 'NbaFiltros', 'NbaSeguimiento', 'NbaFicha'];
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
    if (S.les.sugPend && S.vista === 'sugeridas' && v !== 'sugeridas') { S.les.sugPend = false; S.hecho.sugeridas = false; }   // al salir de Sugeridas: la próxima entrada las rearma
    if (window.NbaFicha) window.NbaFicha.ocultar();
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
    if (v === 'partidos') despues(marcarVistoLes);                           // al entrar a Partidos con la sección a la vista, las novedades quedan vistas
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
    else if (v === 'seguimiento' && window.NbaSeguimiento) window.NbaSeguimiento.abrir();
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
    $$('#f-cuota').addEventListener('change', function (e) { S.cuotaMin = U.leerCuotaMin(e.target.value); calcularBajas(); pintarBajas(); aplicarFiltros(); });
    $$('#f-mercado').addEventListener('change', function (e) { S.mercado = e.target.value; aplicarFiltros(); });
    var ordenar = function (o) {
      S.orden = U.ORDENES.indexOf(o) >= 0 ? o : 'edge'; marcarOrden();
      if (S.vista === 'lineas' && !S.sucio.filtro) ordenarYPintar(); else S.sucio.filtro = true;
      var f = $('#f-orden'); anunciar('Ordenado por ' + (f && f.selectedOptions[0] ? f.selectedOptions[0].textContent.toLowerCase() : S.orden) + '.');
    };
    $$('#f-orden').addEventListener('change', function (e) { ordenar(e.target.value); });
    document.querySelectorAll('.cab-tabla [data-orden]').forEach(function (b) { b.addEventListener('click', function () { ordenar(b.dataset.orden); }); });
    $$('#f-completo').addEventListener('change', function (e) { S.soloCompleto = e.target.checked; aplicarFiltros(); });
    $$('#f-ocultar-bajas').addEventListener('change', function (e) { S.ocultarBajas = e.target.checked; aplicarFiltros(); anunciar(S.ocultarBajas ? 'Ocultando jugadores dudosos y bajas.' : 'Mostrando también dudosos y bajas.'); });
    if ($('#f-baja-rec')) $$('#f-baja-rec').addEventListener('change', function (e) { S.soloBajaRec = e.target.checked; aplicarFiltros(); anunciar(S.soloBajaRec ? 'Solo compañeros de un titular que es baja reciente.' : 'Mostrando todos los jugadores.'); });
    if ($('#f-b365')) $$('#f-b365').addEventListener('change', function (e) { S.soloB365 = e.target.checked; aplicarFiltros(); anunciar(S.soloB365 ? 'Solo líneas donde bet365 paga más que Betano: ' + S.jug.length + (S.jug.length === 1 ? ' jugador.' : ' jugadores.') : 'Mostrando todas las líneas.'); });
    if ($('#bajas-rec')) $$('#bajas-rec').addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('[data-br-ver]')) return;
      S.soloBajaRec = true; S.sucio.filtro = true; if ($('#f-baja-rec')) $$('#f-baja-rec').checked = true;      // el enlace lleva a las líneas de ese partido, ya filtradas
    });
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
    $$('#lineas').addEventListener('click', function (e) {
      var x = e.target.closest('[data-expandir]');
      if (x) { expandirJugador(x.dataset.expandir, x); return; }
      clickFila(e);
    });
    $$('#bajas-lista').addEventListener('click', clickFila);        // las filas de «Líneas que mejoran por las bajas» se comportan igual
    /* Filas del inicio (top, bajas, franja y «Las 5 de hoy»): abren la tarjeta del jugador sin cambiar de pantalla. En captura, antes que
       clickFila. Con Ctrl, Cmd o Mayús (otra pestaña) y en un «menos de» sigue el enlace a su página. */
    $$('#vista-partidos').addEventListener('click', function (e) {
      if (!window.NbaFicha || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      if (window.getSelection && String(window.getSelection())) return;
      var t = e.target, g = null, L = null, r = null, top = t.closest('.tf');
      if (top) { g = S.porClave.get(top.dataset.k); L = +top.dataset.l; }
      else {
        var a = t.closest('#franja-top a[href^="#/jugador/"], #hoy5-lista [data-lado="mas"] a[href^="#/jugador/"], #bajas-lista a.nombre'), fila = a || t.closest('button, a, input, summary') ? null : t.closest('#bajas-lista .linea');
        r = a ? a.getAttribute('href') : fila ? fila.dataset.href : null;
        r = r ? U.leerRutaJugador(r.slice('#/jugador/'.length)) : null;
        if (r) { g = S.porClave.get(r.id + '|' + r.m + '|' + r.per); L = r.L; }
      }
      if (!g) return;
      var abre = top ? top.querySelector('.tf-abrir') : a || fila.querySelector('a.nombre'); if (abre) abre.focus({ preventScroll: true });   // al cerrar, el foco vuelve acá
      if (window.NbaFicha.abrir(g, L)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    enlazarTop();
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
      if (e.target.closest('[data-cerrar-nota]')) { S.notaTicket = ''; pintarTicket(); enfocar($('#h-ticket')); return; }
      if (e.target.id === 't-limpiar') { S.ticket = []; S.notaTicket = ''; cambioTicket(); anunciar('Combinada vacía.'); enfocar($('#h-ticket')); return; }
      if (e.target.id === 't-copiar') { copiar(textoTicket(), e.target); return; }
      if (e.target.id === 't-registrar') { if (window.NbaApuestas) window.NbaApuestas.formulario(); return; }
      if (e.target.id === 't-guardar') { formularioGuardar(); return; }
      if (e.target.closest('[data-guardar-cancelar]')) { var ex = $('#t-extra'); if (ex) ex.innerHTML = ''; var gb = $('#t-guardar'); if (gb) { gb.setAttribute('aria-expanded', 'false'); gb.focus(); } }
    });
    $$('#ticket-cuerpo').addEventListener('submit', function (e) {
      if (e.target.id !== 't-guardar-form') return;
      e.preventDefault(); guardarCombinada($('#t-guardar-nombre').value);
    });
    $$('#ticket-cuerpo').addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && e.target.closest('#t-guardar-form')) { var ex = $('#t-extra'); if (ex) ex.innerHTML = ''; var gb = $('#t-guardar'); if (gb) { gb.setAttribute('aria-expanded', 'false'); gb.focus(); } }
    });
    $$('#ticket-cuerpo').addEventListener('input', function (e) {
      var inp = e.target;
      if (inp.id === 'stake') {
        S.stake = U.leerMonto(inp.value);
        guardarTicket();
        actualizarResumen(calcular());                       // la cuota no depende de la probabilidad: sin Monte Carlo
      }
    });
    $$('#ticket-cuerpo').addEventListener('change', function (e) {      // al salir del campo, mostrar el número en formato es-AR
      if (e.target.id === 'stake') e.target.value = U.fMonto(S.stake);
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
    foto: foto, pillCuota: pillCuota, pillsCuota: pillsCuota, linkB365: linkB365, estadoVista: estadoVista, fueraOficial: lesDudoso, avisoPataLes: avisoPataLes, insignias: insignias, etiquetasHtml: etiquetas, botonMas: botonMas, legDe: legDe, alternar: alternar,
    claseSigno: claseSigno, tagHistorial: tagHistorial, txtHistorial: txtHistorial, marcaAlta: marcaAlta, TXT_ALTA: TXT_ALTA, hrefJugadorHoy: hrefJugadorHoy, lnkJug: lnkJug, hrefVista: hrefVista, lesiones: lesiones,
    cargarPatas: cargarPatas, toast: toast, chipEstado: chipEstado, ponerFiltros: ponerFiltros,
    titulo: function (t) { S.tituloJugador = t; if (S.vista === 'jugador') document.title = (t || TITULOS.jugador) + ' · NBA Semáforo'; }
  };

  cargar();
})(NbaUtil);
