/* «Seguimiento»: las apuestas ficticias de cada día, para medir con plata de mentira si lo que muestra la página sirve.
   Tres tableros, cada uno con su banco de 100 unidades y su cuenta aparte:
     · simples:   5 apuestas simples por día, de cuota 1,50 o más;
     · dobles:    3 combinadas de dos patas por día, de cuota cercana a 2 o más;
     · sonadora:  1 combinada por día de cuota 5 o más («Soñadora»; no es la de 7 patas de la pantalla Sugeridas).

   Este archivo elige las apuestas y pone los stakes. Funciones puras, sin DOM: se usan en el navegador (window.Seguimiento) y en Node
   (module.exports) para las pruebas y para la foto del historial (scripts/foto_sugeridas.js), que deja las apuestas fijas antes de los
   partidos. El resultado de cada una lo calcula scripts/seguimiento.py (docs/data/seguimiento.json).

   REGLA 2 (la 0.19.0), orientada al «más de»:
     1. Candidatas (las mismas para los tres tableros): de cada jugador-mercado de un partido que no empezó, todas las líneas «más de» de la
        escalera con cuota de Betano de 1,40 o más (1,50 en las simples). El «menos de» de la línea principal entra SOLO si es muy claro (el modelo le da 72 % o
        más) o muy beneficioso (valor esperado de +10 % o más, con 60 % de probabilidad o más). Quedan afuera los mercados de un cuarto,
        los que el box score no permite corregir (tiros de dos, triples intentados) y los jugadores con cualquier estado de lesión que no
        sea «Probable».
     2. Simples: las 5 de cuota 1,50 o más con mayor probabilidad del modelo (si empatan, la que paga más); una por jugador y, mientras alcance, una por
        partido (con menos de 5 partidos se permite una segunda y después una tercera). Como mucho un «menos» entre las 5.
     3. Dobles: la pareja de partidos distintos con mayor probabilidad conjunta y cuota total de 1,95 o más; después la segunda y la tercera,
        sin repetir jugadores entre las tres. Como mucho un «menos» en cada una.
     4. Soñadora: la combinación de 3 a 6 patas (2 si no hay partidos para más), una por partido, con mayor probabilidad conjunta y cuota
        total de 5 o más. Como mucho un «menos».
   La misma línea puede estar en más de un tablero: se siguen por separado.
   Lo que dio reconstruida con el historial está en RECONSTRUIDO (scripts/backtest.py, bloque «Seguimiento»). No es una promesa.

   La regla 1 (0.18.0) elegía entre los dos lados por igual y terminaba apostando casi siempre al «menos» (86 de 95); no llegó a juntar registro.

   Stake de las simples (en unidades), según el valor esperado que les da el modelo (probabilidad × cuota − 1):
     3 u si es +1 % o más · 2 u si es −2 % o más · 1 u si es menos.
   Cada doble, 2 u; la soñadora, 0,5 u: cuantas más patas, más se queda la casa y más raro es acertar. */
(function (root) {
  'use strict';

  var REGLA = 2;
  var CUOTA_MIN = 1.40;                                              // de cada pata de una combinada
  var CUOTA_SIMPLES = 1.50;                                          // de cada simple
  var N = 5;
  var BANCO = 100;                                                   // unidades con las que arranca cada tablero
  var TABLEROS = ['simples', 'dobles', 'sonadora'];
  var STAKE_VE = [{ desde: 0.01, stake: 3 }, { desde: -0.02, stake: 2 }];   // por valor esperado; si no llega a ninguno, 1 u
  /* Cuándo un «menos de» entra en la lista: muy claro (p) o muy beneficioso (ve, con al menos pmin); max = cuántos puede haber entre las 5
     simples y en cada combinada. */
  var MENOS = { p: 0.72, ve: 0.10, pmin: 0.60, max: 1 };
  var DOBLES = { n: 3, patas: 2, cuotaMin: 1.95, stake: 2 };
  var SONADORA = { patasMin: 3, patasMax: 6, cuotaMin: 5, stake: 0.5 };
  var LADOS = ['mas', 'menos'];
  /* Mercados que después se pueden corregir con el box score (scripts/resultados.py: ESTADISTICAS y COMBOS; tests/test_seguimiento.py cuida
     que sigan iguales). Los tiros de dos y los triples intentados no vienen en el box score: una apuesta ahí quedaría pendiente para siempre. */
  var CALIFICABLES = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra', 'fg3m', 'stl', 'blk', 'tov', 'fgm', 'fga', 'fta', 'ftm', 'pf'];
  /* Lo que dio la regla reconstruida con el historial (scripts/backtest.py, bloque «Seguimiento»): se muestra como referencia mientras el
     seguimiento de verdad junta apuestas. No es el registro: el registro empieza vacío. menos = cuántas llevaron un «menos de». */
  var RECONSTRUIDO = { dias: 19, desde: '2026-12-07', hasta: '2026-12-28',
    simples: { n: 95, ganadas: 56, cuota_media: 1.521, equilibrio: 0.658, roi: -0.107, roi_ic: [-0.234, 0.02], menos: 3 },
    dobles: { n: 57, ganadas: 30, cuota_media: 2.019, equilibrio: 0.495, roi: 0.06, roi_ic: [-0.186, 0.339], menos: 6 },
    sonadora: { n: 19, ganadas: 0, cuota_media: 5.05, equilibrio: 0.198, roi: -1.0, roi_ic: [-1.0, -1.0], menos: 8 },
    simples140: { n: 95, ganadas: 70, cuota_media: 1.416, equilibrio: 0.706, roi: 0.042, roi_ic: [-0.077, 0.161], menos: 4 } };   // las simples, si la cuota mínima fuera 1,40
  var MUESTRA_MIN = 300;                                             // apuestas cerradas hasta las cuales el rendimiento es puro ruido
  var DESDE = '2026-12-29';                                          // primer día posible del seguimiento (el mismo DESDE de scripts/seguimiento.py): lo dice la pantalla mientras no hay archivo

  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  var txt = function (x) { return String(x == null ? '' : x); };
  var cmpTxt = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };          // por código de carácter: igual en el navegador y en Node
  var r4 = function (x) { return Math.round(x * 1e4) / 1e4; };

  /* Valor esperado por unidad apostada según el modelo. */
  function valorEsperado(p, cu) { return esN(p) && esN(cu) ? p * cu - 1 : null; }

  /* Stake de una simple: 1, 2 o 3 unidades. */
  function stakeSimple(p, cu) {
    var ve = valorEsperado(p, cu);
    if (ve == null) return 1;
    for (var i = 0; i < STAKE_VE.length; i++) if (ve >= STAKE_VE[i].desde - 1e-9) return STAKE_VE[i].stake;
    return 1;
  }

  /* Orden de las candidatas: probabilidad, cuota (de mayor a menor) y después nombre, mercado, lado y línea para que sea siempre el mismo. */
  function comparar(a, b) {
    return b.p - a.p || b.cu - a.cu || cmpTxt(txt(a.g.j), txt(b.g.j)) || cmpTxt(txt(a.g.m), txt(b.g.m)) || cmpTxt(a.lado, b.lado) || a.L - b.L ||
      cmpTxt(txt(a.g.id), txt(b.g.id));
  }

  /* ¿Este «menos de» es muy claro o muy beneficioso? Los demás no se apuestan: la regla está orientada al «más de». */
  function menosVale(p, cu) { var ve = valorEsperado(p, cu); return ve != null && (p >= MENOS.p - 1e-9 || (p >= MENOS.pmin - 1e-9 && ve >= MENOS.ve - 1e-9)); }

  var dudoso = function (g) { return !!g.est && g.est !== 'Probable'; };

  /* Todas las apuestas simples que se pueden hacer hoy según la regla (sin elegir todavía), ordenadas.
     opciones: {cuotaMin (1,40), lados (['mas', 'menos']), excluir: function (g) → true para saltear ese grupo (partido empezado, baja del reporte oficial)}.
     → [{g, lado, L, cu, p, pi}] (pi = probabilidad de la casa sin margen; null en el «menos»). */
  function candidatas(grupos, opciones) {
    var op = opciones || {}, cmin = esN(op.cuotaMin) ? op.cuotaMin : CUOTA_MIN;
    var lados = Array.isArray(op.lados) ? op.lados : LADOS, excluir = typeof op.excluir === 'function' ? op.excluir : null;
    var conMas = lados.indexOf('mas') >= 0, conMenos = lados.indexOf('menos') >= 0, out = [];
    var sirve = function (cu, p, L) { return esN(L) && esN(cu) && esN(p) && cu >= cmin - 1e-9 && p > 0 && p < 1; };
    (Array.isArray(grupos) ? grupos : []).forEach(function (g) {
      if (!g || typeof g !== 'object' || g.per != null || g.id == null || !g.gid || CALIFICABLES.indexOf(g.m) < 0 || dudoso(g) || (excluir && excluir(g))) return;
      if (conMas && Array.isArray(g.pasos)) {
        g.pasos.forEach(function (s) {
          if (s && typeof s === 'object' && sirve(s.cu, s.p, s.L)) out.push({ g: g, lado: 'mas', L: s.L, cu: s.cu, p: s.p, pi: esN(s.pi) ? s.pi : null });
        });
      }
      var m = g.menos;
      if (conMenos && m && typeof m === 'object' && sirve(m.cu, m.p, m.L) && menosVale(m.p, m.cu)) out.push({ g: g, lado: 'menos', L: m.L, cu: m.cu, p: m.p, pi: null });
    });
    return out.sort(comparar);
  }

  /* Las simples del día: como mucho opciones.n (5), con cuota de opciones.cuotaMin (1,50) o más. → [{g, lado, L, cu, p, pi, ve, stake}], en el orden en que se eligieron. */
  function simples(grupos, opciones) {
    var op = opciones || {}, n = esN(op.n) && op.n >= 0 ? Math.floor(op.n) : N;
    var cands = candidatas(grupos, Object.assign({}, op, { cuotaMin: esN(op.cuotaMin) ? op.cuotaMin : CUOTA_SIMPLES })), out = [], jugadores = new Set(), porPartido = new Map(), menos = 0;
    for (var ronda = 1; ronda <= 3 && out.length < n; ronda++) {
      for (var i = 0; i < cands.length && out.length < n; i++) {
        var x = cands[i], jid = txt(x.g.id), gid = txt(x.g.gid);
        if (jugadores.has(jid) || (porPartido.get(gid) || 0) >= ronda || (x.lado === 'menos' && menos >= MENOS.max)) continue;
        if (x.lado === 'menos') menos++;
        jugadores.add(jid); porPartido.set(gid, (porPartido.get(gid) || 0) + 1);
        out.push({ g: x.g, lado: x.lado, L: x.L, cu: x.cu, p: x.p, pi: x.pi, ve: r4(valorEsperado(x.p, x.cu)), stake: stakeSimple(x.p, x.cu) });
      }
    }
    return out;
  }

  /* La combinada de mayor probabilidad conjunta con cuota total ≥ cuotaMin y entre nMin y nMax patas, una por partido (así no hay correlación
     entre patas y la probabilidad es el producto) y con MENOS.max «menos de» como mucho. Exacta: se recorre partido por partido y, para cada
     cantidad de patas y de «menos», solo se guardan las combinaciones que ninguna otra mejora a la vez en probabilidad y en cuota.
     cands: lo que devuelve candidatas(). → [candidata, …] de mayor a menor probabilidad, o null si no se puede armar. */
  function mejorCombinada(cands, nMin, nMax, cuotaMin) {
    var T = Math.log(cuotaMin), porPartido = new Map(), estados = new Map([['0|0', { k: 0, u: 0, v: [{ lp: 0, lc: 0, legs: [] }] }]]);
    cands.forEach(function (x) {                                       // ya vienen ordenadas: una línea solo sirve si paga más que todas las más probables de su lado
      var gid = txt(x.g.gid), t = porPartido.get(gid);
      if (!t) porPartido.set(gid, t = { mas: [], menos: [] });
      var l = t[x.lado];
      if (!l.length || x.cu > l[l.length - 1].cu) l.push(x);
    });
    porPartido.forEach(function (t) {
      var lineas = t.mas.concat(t.menos), nuevos = new Map();
      estados.forEach(function (e, clave) { nuevos.set(clave, { k: e.k, u: e.u, v: e.v.slice() }); });
      estados.forEach(function (e) {
        if (e.k >= nMax) return;
        lineas.forEach(function (x) {
          var u = e.u + (x.lado === 'menos' ? 1 : 0), clave = (e.k + 1) + '|' + u, n = nuevos.get(clave), lp = Math.log(x.p), lc = Math.log(x.cu);
          if (u > MENOS.max) return;
          if (!n) nuevos.set(clave, n = { k: e.k + 1, u: u, v: [] });
          e.v.forEach(function (c) { n.v.push({ lp: c.lp + lp, lc: Math.min(T, c.lc + lc), legs: c.legs.concat([x]) }); });   // pasada la cuota mínima, pagar más no cuenta
        });
      });
      nuevos.forEach(function (n) {
        n.v.sort(function (a, b) { return b.lp - a.lp || b.lc - a.lc; });
        var tope = -1;
        n.v = n.v.filter(function (c) { if (c.lc <= tope + 1e-12) return false; tope = c.lc; return true; });
      });
      estados = nuevos;
    });
    var mejor = null;
    estados.forEach(function (e) {
      if (e.k < nMin || e.k > nMax) return;
      e.v.forEach(function (c) { if (c.lc >= T - 1e-9 && (!mejor || c.lp > mejor.lp + 1e-12)) mejor = c; });
    });
    return mejor ? mejor.legs.slice().sort(comparar) : null;
  }
  function combinada(legs, stake) {
    var cuota = 1, p = 1;
    legs.forEach(function (x) { cuota *= x.cu; p *= x.p; });
    return { stake: stake, cuota: Math.round(cuota * 1e3) / 1e3, p: r4(p), legs: legs };
  }

  /* Las dobles del día (hasta DOBLES.n), de la más a la menos probable y sin repetir jugadores entre ellas. → [{stake, cuota, p, legs}]. */
  function dobles(grupos, opciones) {
    var cands = candidatas(grupos, opciones), out = [];
    while (out.length < DOBLES.n) {
      var legs = mejorCombinada(cands, DOBLES.patas, DOBLES.patas, DOBLES.cuotaMin);
      if (!legs) break;
      out.push(combinada(legs, DOBLES.stake));
      var usados = new Set(legs.map(function (x) { return txt(x.g.id); }));
      cands = cands.filter(function (x) { return !usados.has(txt(x.g.id)); });
    }
    return out;
  }
  /* La soñadora del día, en una lista de 0 o 1 (así los tres tableros se leen igual). → [{stake, cuota, p, legs}]. */
  function sonadora(grupos, opciones) {
    var cands = candidatas(grupos, opciones);
    var legs = mejorCombinada(cands, SONADORA.patasMin, SONADORA.patasMax, SONADORA.cuotaMin) || mejorCombinada(cands, 2, 2, SONADORA.cuotaMin);
    return legs ? [combinada(legs, SONADORA.stake)] : [];
  }

  /* El bloque «seg» que se guarda en la foto del día (historial/<fecha>.json): las apuestas tal como quedaron fijas antes de los partidos.
     → {v, regla, simples: [{id, j, eq, gid, m, per: null, L, lado, cu, p, pi, stake}], dobles: [{stake, cuota, p, legs: [igual que una simple, sin stake]}],
        sonadora: [igual que dobles]} o null si hoy no hay ninguna simple. */
  function foto(grupos, opciones) {
    var xs = simples(grupos, opciones);
    if (!xs.length) return null;
    var pata = function (x) {
      return { id: x.g.id, j: txt(x.g.j), eq: x.g.eq == null ? null : txt(x.g.eq), gid: txt(x.g.gid), m: txt(x.g.m), per: null, L: x.L, lado: x.lado, cu: x.cu, p: x.p, pi: x.pi };
    };
    var fijar = function (c) { return { stake: c.stake, cuota: c.cuota, p: c.p, legs: c.legs.map(pata) }; };
    return { v: 2, regla: REGLA, simples: xs.map(function (x) { return Object.assign(pata(x), { stake: x.stake }); }),
      dobles: dobles(grupos, opciones).map(fijar), sonadora: sonadora(grupos, opciones).map(fijar) };
  }

  // ===================================================================== lectura y presentación de docs/data/seguimiento.json
  /* Lo que sigue lo usan la pantalla «Seguimiento» y «Las 5 de hoy» del inicio (docs/seguimiento_vista.js). Siguen siendo funciones puras.
     seguimiento.json viene de afuera: leer() revisa el tipo de cada campo y descarta lo que no entiende, así un archivo roto o malicioso
     no rompe la página (la vista, además, escapa todos los textos). */
  var RESULTADOS = ['ganada', 'perdida', 'anulada'];
  var ESTADOS_DIA = ['pendiente', 'parcial', 'cerrado'];
  var NOMBRE_TABLERO = { simples: 'Simples', dobles: 'Dobles', sonadora: 'Soñadora' };
  /* Tipo de una simple: su lado. De una combinada: si lleva algún «menos de» o no (para medir si los pocos «menos» que entran suman o restan). */
  var NOMBRE_TIPO = { mas: 'Más de', menos: 'Menos de', solo_mas: 'Solo «más de»', con_menos: 'Con un «menos de»', doble: 'Doble', sonadora: 'Soñadora' };
  var ORDEN_TIPO = ['mas', 'menos', 'solo_mas', 'con_menos'];
  var tipoDe = function (a) { return !a.legs ? a.lado : a.legs.some(function (l) { return l.lado === 'menos'; }) ? 'con_menos' : 'solo_mas'; };
  /* Topes de cordura: la regla da 5 simples, 3 dobles, 1 soñadora y stakes de 0,5 a 3; una temporada son unos 170 días. Lo que se pasa de acá no es un
     seguimiento de verdad: el campo se descarta (la pantalla muestra «—») en vez de dibujar «+999.900,0%». */
  var TOPE = { dias: 400, crudos: 4000, apuestas: 12, patas: 12, claves: 12, nombre: 60, stake: 10, cuota: 1000, cuenta: 1e4, plata: 1e5, tasa: 100 };
  var DIAS_ESPERA = 7;                                                 // días tras los cuales una apuesta sin resultado se anula (igual que scripts/seguimiento.py)
  var PROHIBIDAS = ['__proto__', 'constructor', 'prototype'];          // claves que nunca se aceptan como nombre de un tipo o de una combinada
  var DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  var LIMPIOS = typeof WeakSet === 'function' ? new WeakSet() : { has: function () { return false; }, add: function () {} };

  var esObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
  var arr = function (x) { return Array.isArray(x) ? x : []; };
  var tiene = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  /* Número finito entre min y max, o null. */
  var numEn = function (x, min, max) { return esN(x) && x >= min && x <= max ? x : null; };
  var cuenta = function (x) { return esN(x) && x >= 0 && x <= TOPE.cuenta ? Math.floor(x) : 0; };
  var plata = function (x) { return numEn(x, -TOPE.plata, TOPE.plata); };                 // unidades (puede ser negativa)
  var r2 = function (x) { return Math.round(x * 100) / 100; };
  /* Nombre de un tipo de apuesta ('mas', 'solo_mas'…): solo las claves propias del diccionario (nunca «constructor» ni «__proto__»). */
  var nombreTipo = function (k) { return typeof k === 'string' && tiene(NOMBRE_TIPO, k) ? NOMBRE_TIPO[k] : null; };
  /* Texto de una línea, sin caracteres de control y con tope de largo; '' si no es un texto. */
  var texto = function (x, max) { return typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''; };
  /* 'AAAA-MM-DD' de un día que existe, o null. */
  function leerFecha(x) {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return null;
    var d = new Date(x + 'T12:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x ? x : null;
  }
  var leerRes = function (x) { return RESULTADOS.indexOf(x) >= 0 ? x : null; };
  var leerStake = function (x) { return esN(x) && x > 0 && x <= TOPE.stake ? x : null; };
  function leerId(x) {
    if (esN(x) && x >= 0 && x <= 1e12 && Math.floor(x) === x) return x;
    return typeof x === 'string' && /^\d{1,12}$/.test(x) ? +x : null;
  }

  /* Una pata (o una simple sin stake): null si le falta algo imprescindible (mercado, línea, lado o cuota). */
  function leerPata(x) {
    if (!esObj(x)) return null;
    var m = typeof x.m === 'string' && /^[a-z0-9]{1,8}$/.test(x.m) ? x.m : null, L = numEn(x.L, 0, 999), cu = esN(x.cu) && x.cu > 1 && x.cu < 1000 ? x.cu : null;
    if (!m || L == null || cu == null || LADOS.indexOf(x.lado) < 0) return null;
    var id = leerId(x.id), j = texto(x.j, TOPE.nombre);
    return { id: id, j: j || (id != null ? 'Jugador #' + id : 'Jugador'), eq: typeof x.eq === 'string' && /^[A-Za-z]{2,4}$/.test(x.eq) ? x.eq.toUpperCase() : '',
      gid: typeof x.gid === 'string' && /^[\w-]{1,20}$/.test(x.gid) ? x.gid : null, partido: texto(x.partido, 24), m: m, L: L, lado: x.lado, cu: cu,
      p: numEn(x.p, 0, 1), res: leerRes(x.res), valor: numEn(x.valor, -999, 9999), vencida: x.vencida === 1 || x.vencida === true };   // vencida: anulada porque el resultado nunca llegó
  }
  function leerSimple(x) {
    var a = leerPata(x), stake = a ? leerStake(x.stake) : null;
    if (stake == null) return null;
    a.stake = stake; a.neto = numEn(x.neto, -TOPE.stake, TOPE.stake * 1000);
    return a;
  }
  function leerCombinada(x) {
    if (!esObj(x) || typeof x.id !== 'string' || !/^[a-z0-9_]{1,20}$/.test(x.id) || PROHIBIDAS.indexOf(x.id) >= 0) return null;
    var stake = leerStake(x.stake), cuota = esN(x.cuota) && x.cuota > 1 && x.cuota <= TOPE.cuota ? x.cuota : null;
    var legs = arr(x.legs).slice(0, TOPE.patas).map(leerPata).filter(Boolean);
    if (stake == null || cuota == null || !legs.length) return null;
    return { id: x.id, nombre: texto(x.nombre, 30) || nombreTipo(x.id) || x.id, stake: stake, cuota: cuota, p: numEn(x.p, 0, 1), res: leerRes(x.res),
      pago: numEn(x.pago, 0, TOPE.cuota), neto: numEn(x.neto, -TOPE.stake, TOPE.plata), legs: legs };
  }
  /* Neto de una apuesta cerrada: el del archivo o, si falta, el que sale de la regla (ganada: stake × (pago − 1); perdida: −stake; anulada: 0). */
  function netoDe(a) {
    if (esN(a.neto)) return a.neto;
    if (a.res === 'ganada') return r2(a.stake * ((a.legs ? (esN(a.pago) && a.pago > 0 ? a.pago : a.cuota) : a.cu) - 1));
    return a.res === 'perdida' ? -a.stake : 0;
  }
  function leerDiaTablero(x, tablero) {
    var o = esObj(x) ? x : {}, aps = arr(o.apuestas).slice(0, TOPE.apuestas).map(tablero === 'simples' ? leerSimple : leerCombinada).filter(Boolean);
    var neto = 0, apostado = 0;                                              // por si el archivo no los trae: lo que suman las apuestas ganadas o perdidas
    aps.forEach(function (a) { if (a.res === 'ganada' || a.res === 'perdida') { neto += netoDe(a); apostado += a.stake; } });
    var an = plata(o.neto), aa = numEn(o.apostado, 0, TOPE.plata);
    return { apuestas: aps, apostado: aa != null ? aa : r2(apostado), neto: an != null ? an : r2(neto), banco: plata(o.banco) };
  }
  function leerDia(x) {
    var fecha = esObj(x) ? leerFecha(x.fecha) : null;
    if (!fecha) return null;
    var d = { fecha: fecha, estado: null }, total = 0, cerradas = 0;
    TABLEROS.forEach(function (t) {
      d[t] = leerDiaTablero(x[t], t);
      d[t].apuestas.forEach(function (a) { total++; if (a.res) cerradas++; });
    });
    if (!total) return null;
    d.estado = ESTADOS_DIA.indexOf(x.estado) >= 0 ? x.estado : !cerradas ? 'pendiente' : cerradas === total ? 'cerrado' : 'parcial';
    return d;
  }
  /* {clave: {n, ganadas, apostado, neto}} → lo mismo, solo con claves cortas y números de verdad. */
  function leerDesglose(x) {
    var out = Object.create(null);                                           // sin prototipo: ninguna clave del archivo pisa ni hereda nada
    if (!esObj(x)) return out;
    Object.keys(x).slice(0, TOPE.claves).forEach(function (k) {
      var v = x[k];
      if (!/^[a-z0-9_.]{1,20}$/.test(k) || PROHIBIDAS.indexOf(k) >= 0 || !esObj(v) || !cuenta(v.n)) return;
      out[k] = { n: cuenta(v.n), ganadas: Math.min(cuenta(v.ganadas), cuenta(v.n)), apostado: numEn(v.apostado, 0, TOPE.plata) || 0, neto: plata(v.neto) || 0 };
    });
    return out;
  }
  function leerTablero(x, banco) {
    var o = esObj(x) ? x : {};
    return { apuestas: cuenta(o.apuestas), ganadas: cuenta(o.ganadas), perdidas: cuenta(o.perdidas), anuladas: cuenta(o.anuladas), pendientes: cuenta(o.pendientes),
      apostado: numEn(o.apostado, 0, TOPE.plata) || 0, neto: plata(o.neto) || 0, rendimiento: numEn(o.rendimiento, -1, TOPE.tasa), error: numEn(o.error, 0, TOPE.tasa),
      acierto: numEn(o.acierto, 0, 1), cuota_media: esN(o.cuota_media) && o.cuota_media > 1 && o.cuota_media <= TOPE.cuota ? o.cuota_media : null, equilibrio: numEn(o.equilibrio, 0, 1),
      stake_medio: numEn(o.stake_medio, 0, TOPE.stake), banco: plata(o.banco) != null ? o.banco : banco, banco_min: plata(o.banco_min),
      caida_max: numEn(o.caida_max, 0, TOPE.plata), dias: cuenta(o.dias), dias_positivos: Math.min(cuenta(o.dias_positivos), cuenta(o.dias)),
      rendimiento_plano: numEn(o.rendimiento_plano, -1, TOPE.tasa), por_stake: leerDesglose(o.por_stake), por_tipo: leerDesglose(o.por_tipo) };
  }
  /* El resumen de un tablero sacado de los días (las mismas cuentas que scripts/seguimiento.py, clase Cuenta): para un archivo que trae días con
     resultados pero no su bloque «tableros». Así la pantalla nunca dice «Banco 100 u · sin movimientos» arriba de un día con neto. */
  function resumir(dias, tablero, banco0) {
    var c = { n: 0, ganadas: 0, perdidas: 0, anuladas: 0, pendientes: 0, apostado: 0, neto: 0, cuotas: 0, plano: 0 };
    var banco = banco0, pico = banco0, bancoMin = banco0, caida = 0, nDias = 0, positivos = 0, porDia = [];
    var porStake = Object.create(null), porTipo = Object.create(null);
    var anotar = function (tabla, k, gano, stake, neto) {
      if (PROHIBIDAS.indexOf(k) >= 0) return;
      var t = tabla[k] || (tabla[k] = { n: 0, ganadas: 0, apostado: 0, neto: 0 });
      t.n++; t.ganadas += gano ? 1 : 0; t.apostado += stake; t.neto += neto;
    };
    dias.forEach(function (d) {
      var netoDia = 0, apDia = 0;
      d[tablero].apuestas.forEach(function (a) {
        if (!a.res) { c.pendientes++; return; }
        c.n++;
        if (a.res === 'anulada') { c.anuladas++; return; }
        var gano = a.res === 'ganada', neto = netoDe(a), cuota = a.legs ? a.cuota : a.cu, pago = a.legs && esN(a.pago) && a.pago > 0 ? a.pago : cuota;
        if (gano) c.ganadas++; else c.perdidas++;
        c.apostado += a.stake; c.neto += neto; c.cuotas += cuota; c.plano += gano ? pago - 1 : -1;
        netoDia += neto; apDia += a.stake;
        anotar(porStake, String(a.stake), gano, a.stake, neto); anotar(porTipo, tipoDe(a), gano, a.stake, neto);
      });
      if (apDia > 0) { porDia.push([apDia, netoDia]); nDias++; if (netoDia > 0) positivos++; }
      banco += netoDia; pico = Math.max(pico, banco); bancoMin = Math.min(bancoMin, banco); caida = Math.max(caida, pico - banco);
    });
    var jugadas = c.ganadas + c.perdidas, rend = c.apostado ? c.neto / c.apostado : null, error = null, cm = jugadas ? c.cuotas / jugadas : null;
    if (porDia.length >= 2 && c.apostado && c.ganadas && c.perdidas) {                                  // error estándar del rendimiento con los días como unidad
      var suma = 0; porDia.forEach(function (x) { suma += Math.pow(x[1] - rend * x[0], 2); });
      error = Math.sqrt(suma * porDia.length / (porDia.length - 1)) / c.apostado;
    }
    var limpiar = function (t) { Object.keys(t).forEach(function (k) { t[k].apostado = r2(t[k].apostado); t[k].neto = r2(t[k].neto); }); return t; };
    return leerTablero({ apuestas: c.n, ganadas: c.ganadas, perdidas: c.perdidas, anuladas: c.anuladas, pendientes: c.pendientes, apostado: r2(c.apostado), neto: r2(c.neto),
      rendimiento: rend == null ? null : r4(rend), error: error == null ? null : r4(error), acierto: jugadas ? r4(c.ganadas / jugadas) : null, cuota_media: cm == null ? null : Math.round(cm * 1e3) / 1e3,
      equilibrio: cm ? r4(1 / cm) : null, stake_medio: jugadas ? r2(c.apostado / jugadas) : null, banco: r2(banco), banco_min: r2(bancoMin), caida_max: r2(caida), dias: nDias, dias_positivos: positivos,
      rendimiento_plano: jugadas ? r4(c.plano / jugadas) : null, por_stake: limpiar(porStake), por_tipo: limpiar(porTipo) }, banco0);
  }
  /* seguimiento.json (cualquier cosa) → el documento limpio, o null si no es un seguimiento v = 2 (la v = 1 de la 0.18 tenía otros tableros).
     → {v, generado_en, desde, banco_inicial, muestra_min, ejemplo, tableros: {simples, dobles, sonadora}, dias: [del más viejo al más nuevo]}.
     Un día sin fecha válida, repetido o sin ninguna apuesta legible se descarta; una apuesta a la que le falta algo, también. */
  function leer(x) {
    if (!esObj(x)) return null;
    if (LIMPIOS.has(x)) return x;                                           // ya pasó por acá
    if (x.v !== 2) return null;
    var banco = esN(x.banco_inicial) && x.banco_inicial > 0 && x.banco_inicial <= TOPE.plata ? x.banco_inicial : BANCO;
    var vistos = new Set(), dias = [];
    arr(x.dias).slice(0, TOPE.crudos).forEach(function (d) {
      var dia = leerDia(d);
      if (dia && !vistos.has(dia.fecha)) { vistos.add(dia.fecha); dias.push(dia); }
    });
    dias.sort(function (a, b) { return cmpTxt(a.fecha, b.fecha); });         // primero se ordena y después se corta: de un archivo al revés también quedan los más nuevos
    dias = dias.slice(-TOPE.dias);
    var t = esObj(x.tableros) ? x.tableros : {}, tableros = {};
    TABLEROS.forEach(function (k) {
      var leido = tiene(t, k) && esObj(t[k]) ? leerTablero(t[k], banco) : null;
      // sin su bloque (o con un bloque que dice «ninguna apuesta» cuando los días traen apuestas), el resumen sale de los días
      var hay = dias.some(function (d) { return d[k].apuestas.length > 0; });
      tableros[k] = leido && (leido.apuestas + leido.pendientes > 0 || !hay) ? leido : resumir(dias, k, banco);
    });
    var doc = { v: 2, generado_en: typeof x.generado_en === 'string' && x.generado_en.length <= 40 && !isNaN(Date.parse(x.generado_en)) ? x.generado_en : null,
      desde: leerFecha(x.desde), banco_inicial: banco, muestra_min: esN(x.muestra_min) && x.muestra_min >= 1 && x.muestra_min <= TOPE.cuenta ? Math.floor(x.muestra_min) : MUESTRA_MIN,
      dias_espera: esN(x.dias_espera) && x.dias_espera >= 1 && x.dias_espera <= 60 ? Math.floor(x.dias_espera) : DIAS_ESPERA,
      ejemplo: x.ejemplo === true, tableros: tableros, dias: dias };
    LIMPIOS.add(doc);
    return doc;
  }

  /* Tablero guardado en el navegador (cualquier cosa) → uno de TABLEROS; el primero si no vale. */
  function leerTableroElegido(x) { return TABLEROS.indexOf(x) >= 0 ? x : TABLEROS[0]; }

  // ----------------------------------------------------------------- formato (es-AR: coma decimal)
  var NF2 = null, NF1 = null;
  var nf2 = function (x) { if (!NF2) NF2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }); return NF2.format(x); };
  var nf1 = function (x) { if (!NF1) NF1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); return NF1.format(x); };
  var signo = function (x) { return x > 0 ? '+' : x < 0 ? '−' : ''; };
  var red = function (x, d) { var k = Math.pow(10, d), r = Math.round(x * k) / k; return r === 0 ? 0 : r; };       // sin «−0»
  /* Unidades: «2 u», «0,5 u», «95,44 u» (un banco negativo: «−3,5 u»). Con signo: «+4,44 u», «−6,03 u». «—» si no hay número. */
  function fU(x) { if (!esN(x)) return '—'; var r = red(x, 2); return (r < 0 ? '−' : '') + nf2(Math.abs(r)) + '\u00a0u'; }      // el menos de verdad («−»), no el guion
  function fUS(x) { if (!esN(x)) return '—'; var r = red(x, 2); return signo(r) + nf2(Math.abs(r)) + '\u00a0u'; }
  /* Porcentaje con un decimal: «67,2%». Con signo: «−2,6%». */
  function fPct(x) { return esN(x) ? nf1(red(x * 100, 1)) + '%' : '—'; }
  function fPctS(x) { if (!esN(x)) return '—'; var r = red(x * 100, 1); return signo(r) + nf1(Math.abs(r)) + '%'; }
  /* «Lunes 28/12» (corto: «Lun 28/12»); '' si la fecha no vale. */
  function diaTexto(fecha, corto) {
    var f = leerFecha(fecha);
    if (!f) return '';
    var nombre = DIAS_SEMANA[new Date(f + 'T12:00:00Z').getUTCDay()];
    return (corto ? nombre.slice(0, 3) : nombre) + ' ' + f.slice(8, 10) + '/' + f.slice(5, 7);
  }
  /* «28/12» o, si hace falta el año, «28/12/2026». */
  function fechaCorta(fecha, conAnio) { var f = leerFecha(fecha); return f ? f.slice(8, 10) + '/' + f.slice(5, 7) + (conAnio ? '/' + f.slice(0, 4) : '') : ''; }

  // ----------------------------------------------------------------- cuentas para la pantalla
  /* ¿Alcanza la muestra para leer el rendimiento? → {n (apuestas ganadas o perdidas), min, alcanza}. Hasta ahí el resultado es sobre todo suerte. */
  function muestra(doc, tablero) {
    var t = doc && doc.tableros && TABLEROS.indexOf(tablero) >= 0 ? doc.tableros[tablero] : null, n = t ? t.ganadas + t.perdidas : 0, min = doc && esN(doc.muestra_min) ? doc.muestra_min : MUESTRA_MIN;
    return { n: n, min: min, alcanza: n >= min };
  }
  /* El banco de un tablero día por día: [{inicio: true, fecha: null, banco: el inicial, neto: null}, {fecha, banco, neto}, …] del más viejo al más nuevo.
     Solo entran los días en los que ese tablero ya tiene alguna apuesta con resultado. */
  function serie(doc, tablero) {
    var out = [];
    if (!doc || TABLEROS.indexOf(tablero) < 0) return out;
    var banco = doc.banco_inicial;
    out.push({ inicio: true, fecha: null, banco: banco, neto: null });
    doc.dias.forEach(function (d) {
      var x = d[tablero];
      if (!x || !x.apuestas.some(function (a) { return !!a.res; })) return;
      banco = esN(x.banco) ? x.banco : red(banco + x.neto, 2);
      out.push({ fecha: d.fecha, banco: banco, neto: x.neto });
    });
    return out;
  }
  /* Paso «redondo» (1, 2, 5 × 10ⁿ) para que el eje tenga entre 3 y 6 marcas. */
  function pasoEje(rango) {
    var crudo = rango / 4, pot = Math.pow(10, Math.floor(Math.log(crudo) / Math.LN10)), f = crudo / pot;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pot;
  }
  /* Geometría del gráfico del banco, en porcentajes del área (x de izquierda a derecha, y de arriba hacia abajo).
     → null con menos de 2 días con resultado; si no {min, max, base, yBase, marcas: [{v, y}], puntos: [{i, x, y, fecha, banco, neto, inicio}]}.
     El eje siempre incluye la línea de base (el banco inicial) y termina en marcas redondas. */
  function grafico(puntosSerie, base) {
    var s = arr(puntosSerie).filter(function (p) { return p && esN(p.banco); });
    if (s.length < 3 || !esN(base)) return null;                           // el punto de inicio + 2 días
    var lo = base, hi = base;
    s.forEach(function (p) { if (p.banco < lo) lo = p.banco; if (p.banco > hi) hi = p.banco; });
    var paso = pasoEje(Math.max(hi - lo, 1)), min = Math.floor(lo / paso) * paso, max = Math.ceil(hi / paso) * paso;
    if (max - hi < paso * 0.15) max += paso;                               // aire arriba y abajo: ni la curva ni la línea de base quedan pegadas al borde
    if (lo - min < paso * 0.15) min -= paso;
    var y = function (v) { return red((max - v) / (max - min) * 100, 2); }, marcas = [];
    for (var v = min, i = 0; v <= max + paso / 1e6 && i < 12; v += paso, i++) marcas.push({ v: red(v, 6), y: y(v) });
    return { min: min, max: max, base: base, yBase: y(base), marcas: marcas,
      puntos: s.map(function (p, k) { return { i: k, x: red(k / (s.length - 1) * 100, 2), y: y(p.banco), fecha: p.fecha || null, banco: p.banco, neto: esN(p.neto) ? p.neto : null, inicio: !!p.inicio }; }) };
  }
  /* Filas de un desglose del tablero, listas para una tabla: cual = 'por_stake' (de menor a mayor stake) o 'por_tipo' (en el orden de ORDEN_TIPO).
     → [{k, nombre, n, ganadas, apostado, neto, acierto, rendimiento}]; [] si no hay nada cerrado. */
  function desglose(tableroDoc, cual) {
    var porStake = cual === 'por_stake';
    var x = tableroDoc && (porStake || cual === 'por_tipo') && esObj(tableroDoc[cual]) ? tableroDoc[cual] : {};
    var ks = Object.keys(x).filter(function (k) { return PROHIBIDAS.indexOf(k) < 0 && esObj(x[k]); });
    if (porStake) ks = ks.filter(function (k) { return isFinite(+k) && +k > 0; }).sort(function (a, b) { return +a - +b; });
    else ks.sort(function (a, b) { var i = ORDEN_TIPO.indexOf(a), j = ORDEN_TIPO.indexOf(b); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || cmpTxt(a, b); });
    return ks.map(function (k) {
      var v = x[k];
      return { k: k, nombre: porStake ? fU(+k) : nombreTipo(k) || k, n: v.n, ganadas: v.ganadas, apostado: v.apostado, neto: v.neto,
        acierto: v.n ? v.ganadas / v.n : null, rendimiento: v.apostado ? v.neto / v.apostado : null };
    });
  }
  /* El día `fecha` del documento, o null. */
  function diaDe(doc, fecha) {
    if (!doc || typeof fecha !== 'string') return null;
    for (var i = doc.dias.length - 1; i >= 0; i--) if (doc.dias[i].fecha === fecha) return doc.dias[i];
    return null;
  }
  /* «Las 5 de hoy» del inicio. Si el documento ya trae las simples del día `fecha` (quedaron fijas antes de los partidos), son esas, con su resultado
     si ya lo tienen; si no, se calculan ahora con la misma regla y son provisorias hasta la próxima actualización completa.
     → {fijas: bool, filas: [{id, j, eq, gid, m, L, lado, cu, p, stake, res, valor, neto}]}. */
  function deHoy(doc, fecha, grupos, opciones) {
    var dia = diaDe(doc, fecha);
    if (dia && dia.simples.apuestas.length) return { fijas: true, filas: dia.simples.apuestas.slice(0, N) };
    return { fijas: false, filas: simples(grupos, opciones).map(function (x) {
      return { id: x.g.id, j: txt(x.g.j), eq: x.g.eq == null ? '' : txt(x.g.eq), gid: txt(x.g.gid), partido: '', m: txt(x.g.m), L: x.L, lado: x.lado, cu: x.cu, p: x.p,
        stake: x.stake, res: null, valor: null, neto: null };
    }) };
  }

  /* La cuota de HOY de la misma línea de una apuesta (x) en su grupo de hoy.json (g); null si esa línea ya no está publicada. La fila de una
     apuesta fija muestra la cuota con la que quedó fija, pero lo que se suma a Mi combinada es lo que hoy se puede apostar. */
  function cuotaHoy(g, x) {
    if (!g || !x || !Array.isArray(g.pasos)) return null;
    if (x.lado === 'menos') { var m = g.menos; return m && g.L === x.L && (m.L == null || m.L === x.L) && esN(m.cu) && m.cu > 1 ? m.cu : null; }
    for (var i = 0; i < g.pasos.length; i++) { var s = g.pasos[i]; if (s && s.L === x.L && esN(s.cu) && s.cu > 1) return s.cu; }
    return null;
  }
  /* Título de la sección del inicio: «Las 5 de hoy» si los datos son del día de hoy (hoy = fecha en Nueva York, la misma cuenta del cartel
     «Estos datos son del…, no de hoy»); si no, el día de los datos: «Las 5 del lunes 28/12». */
  function tituloHoy(fecha, hoy) { var f = leerFecha(fecha); return !f || f === hoy ? 'Las 5 de hoy' : 'Las 5 del ' + diaTexto(f).toLowerCase(); }

  var api = { REGLA: REGLA, CUOTA_MIN: CUOTA_MIN, CUOTA_SIMPLES: CUOTA_SIMPLES, N: N, BANCO: BANCO, TABLEROS: TABLEROS, STAKE_VE: STAKE_VE, MENOS: MENOS, DOBLES: DOBLES, SONADORA: SONADORA,
    LADOS: LADOS, CALIFICABLES: CALIFICABLES, RECONSTRUIDO: RECONSTRUIDO, MUESTRA_MIN: MUESTRA_MIN, DESDE: DESDE, DIAS_ESPERA: DIAS_ESPERA, TOPE: TOPE,
    valorEsperado: valorEsperado, stakeSimple: stakeSimple, comparar: comparar, candidatas: candidatas, menosVale: menosVale, simples: simples,
    mejorCombinada: mejorCombinada, dobles: dobles, sonadora: sonadora, foto: foto,
    // pantalla «Seguimiento» y «Las 5 de hoy»
    NOMBRE_TABLERO: NOMBRE_TABLERO, NOMBRE_TIPO: NOMBRE_TIPO, nombreTipo: nombreTipo, tipoDe: tipoDe, resumir: resumir, leer: leer, leerTableroElegido: leerTableroElegido, fU: fU, fUS: fUS, fPct: fPct, fPctS: fPctS,
    diaTexto: diaTexto, fechaCorta: fechaCorta, muestra: muestra, serie: serie, grafico: grafico, desglose: desglose, diaDe: diaDe, deHoy: deHoy, cuotaHoy: cuotaHoy, tituloHoy: tituloHoy };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Seguimiento = api;
})(typeof window !== 'undefined' ? window : globalThis);
