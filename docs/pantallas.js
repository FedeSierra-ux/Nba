/* NBA Semáforo — pantallas Partidos / Líneas, cabecera y navegación (v0.11).
   - Franja resumen de Partidos («N partidos · X líneas verdes» + las 3 mejores líneas del día + acceso compacto a la IA).
   - Mini-barra de frescura del encabezado (hora de los datos + estado).
   - Guía de 3 pasos descartable (localStorage) y su vuelta desde «Cómo se calcula».
   - Columna «Mi combinada» del escritorio: solo se ve cuando hay patas (o si la abrís desde la píldora).
   El primer bloque son funciones puras (se prueban en Node: tests/pantallas.test.js); el segundo es la interfaz, que app.js inicia con init(APP). */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ funciones puras
  var PRINCIPALES = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra'];     // los mercados de «Principales» (los mismos que Líneas)
  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  var lista = function (x) { return Array.isArray(x) ? x : []; };

  /* Línea recomendada de cada grupo (jugador + mercado) que es verde, solo de mercados principales y sin períodos.
     excluir(g) → true para saltear (partido empezado). → [{g, s}] */
  function lineasVerdes(grupos, U, excluir) {
    var out = [];
    lista(grupos).forEach(function (g) {
      if (!g || g.per || PRINCIPALES.indexOf(g.m) < 0 || (excluir && excluir(g))) return;
      var s = U.recPaso(g);
      if (s && s.c === 'verde') out.push({ g: g, s: s });
    });
    return out;
  }

  /* Resumen del día: {partidos, verdes, top: [{g, s}], porPartido: {gid: líneas verdes}}.
     «top»: las 3 líneas verdes con más ventaja, un solo mercado por jugador, sin las de ventaja muy alta (más de 15 puntos: casi siempre ruido)
     y solo de partidos que no empezaron. estadoDe(gid) → 0 si no empezó. */
  function resumenDia(partidos, grupos, U, estadoDe) {
    var empezado = function (gid) { return !!(estadoDe && estadoDe(gid)); };
    var verdes = lineasVerdes(grupos, U, function (g) { return empezado(g.gid); });
    var porPartido = {};
    lista(partidos).forEach(function (p) { porPartido[p.gid] = 0; });
    verdes.forEach(function (x) { porPartido[x.g.gid] = (porPartido[x.g.gid] || 0) + 1; });
    var vistos = {}, top = verdes.filter(function (x) { return esN(x.s.edge) && !U.ventajaAlta(x.s.edge); })
      .sort(function (a, b) { return b.s.edge - a.s.edge || b.s.p - a.s.p || a.g.id - b.g.id; })
      .filter(function (x) { if (vistos[x.g.id]) return false; vistos[x.g.id] = 1; return true; })
      .slice(0, 3);
    return { partidos: lista(partidos).length, verdes: verdes.length, top: top, porPartido: porPartido };
  }

  /* Frescura de los datos: 'ok' hasta 45 min (la corrida liviana es cada 30), 'viejo' hasta 2 h, 'muy-viejo' más allá o si son de otro día.
     → {estado, min} (min = null si la fecha no se puede leer). */
  var FRESCO_MIN = 45, VIEJO_MIN = 120;
  function frescura(generadoEn, ahora, fechaDatos, hoyET) {
    var t = new Date(generadoEn).getTime(), min = isFinite(t) ? Math.max(0, Math.round(((ahora == null ? Date.now() : ahora) - t) / 60000)) : null;
    var estado = min == null ? 'muy-viejo' : min <= FRESCO_MIN ? 'ok' : min <= VIEJO_MIN ? 'viejo' : 'muy-viejo';
    if (fechaDatos && hoyET && fechaDatos !== hoyET) estado = 'muy-viejo';
    return { estado: estado, min: min };
  }

  // ------------------------------------------------------------------ interfaz
  var api = { PRINCIPALES: PRINCIPALES, lineasVerdes: lineasVerdes, resumenDia: resumenDia, frescura: frescura, FRESCO_MIN: FRESCO_MIN, VIEJO_MIN: VIEJO_MIN };
  var A = null, ticketN = 0, forzada = false, CLAVE_GUIA = 'nba_semaforo_guia_v1';
  var $ = function (s) { return document.querySelector(s); };

  // ---- franja resumen
  function pintarFranja() {
    var S = A.S, U = A.U, r = resumenDia(S.data.partidos, S.grupos, U, A.estadoDe);
    $('#franja-cifras').innerHTML = '<b>' + r.partidos + '</b> ' + (r.partidos === 1 ? 'partido' : 'partidos') + ' · <b>' + r.verdes + '</b> ' + (r.verdes === 1 ? 'línea verde' : 'líneas verdes');
    var top = $('#franja-top'), caja = $('#franja-top-caja');
    if (!caja) return;
    caja.hidden = !r.top.length;
    top.innerHTML = r.top.map(function (x, i) {
      var g = x.g, s = x.s;
      return '<li><a class="ft" href="' + A.esc(U.hrefJugador(g.id, g.m, g.per, s.L)) + '">' +
        '<span class="ft-n" aria-hidden="true">' + (i + 1) + '</span>' +
        '<span class="ft-txt"><b>' + A.esc(g.j) + '</b><small>' + U.logoEquipo(g.eq, 16, true) + 'Más de ' + A.fL(s.L) + ' ' + A.esc(A.lectura(g)) + ' · @' + A.fC(s.cu) + '</small></span>' +
        '<span class="ft-num"><b>' + A.fP(s.p) + '</b><small>' + A.esc(U.fEdge(s.edge)) + '<span class="sr-only"> puntos de ventaja</span></small></span></a></li>';
    }).join('');
  }

  // ---- mini-barra de frescura del encabezado
  function pintarFrescura() {
    var d = A && A.S && A.S.data, el = $('#fresca'); if (!d || !el) return;
    var hoyET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    var f = frescura(d.generado_en, Date.now(), d.fecha, hoyET);
    var otroDia = d.fecha !== hoyET, h = A.hora(d.generado_en), pre = otroDia ? 'Datos del ' + A.diaMes(d.fecha) : 'Datos de las ';
    var txt = (otroDia ? '' : h + ' · ') + A.hace(d.generado_en);
    $('#fresca-txt').innerHTML = '<span class="fresca-pre">' + A.esc(pre) + '</span>' + (otroDia ? '<span class="fresca-pre-sep"> · </span>' : '') + A.esc(txt);
    el.setAttribute('data-estado', f.estado);
    el.title = $('#info-actualizado') ? $('#info-actualizado').textContent + ' (hora de Argentina)' : '';
  }

  // ---- guía de 3 pasos
  function mostrarGuia(si) { var o = $('#onboard'); if (o) o.hidden = !si; }
  function cerrarGuia() {
    A.guardar(CLAVE_GUIA, true); mostrarGuia(false);
    A.anunciar('Guía cerrada. La podés volver a ver desde «Cómo se calcula».');
    A.enfocar($('#h-partidos'));
  }

  // ---- columna «Mi combinada» del escritorio: se ve con patas, o si la abrís desde la píldora
  function aplicarColumna() {
    var abierta = ticketN > 0 || forzada;
    document.body.setAttribute('data-ticket', abierta ? 'abierto' : 'vacio');
    var pil = $('#abrir-ticket');
    if (pil) { if (A && !A.esMovil()) pil.setAttribute('aria-expanded', abierta ? 'true' : 'false'); else pil.removeAttribute('aria-expanded'); }
  }
  api.ticket = function (n) { ticketN = n; aplicarColumna(); };           // lo llama pintarTicket() de app.js
  api.abrirColumna = function () { forzada = true; aplicarColumna(); };   // antes de enfocar «Mi combinada» en escritorio

  // ---- el resto
  api.vista = function (v) {                                                // lo llama mostrar() de app.js
    var ia = $('#abrir-ia'); if (!ia) return;
    if (v === 'asistente') ia.setAttribute('aria-current', 'page'); else ia.removeAttribute('aria-current');
  };

  api.init = function (app) {
    A = app;
    pintarFranja(); pintarFrescura();
    setInterval(function () { if (!document.hidden) pintarFrescura(); }, 60e3);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) pintarFrescura(); });

    mostrarGuia(!A.leer(CLAVE_GUIA, false));
    var ok = $('#onboard-ok'), x = $('#onboard-cerrar'), ver = $('#ver-guia');
    if (ok) ok.addEventListener('click', cerrarGuia);
    if (x) x.addEventListener('click', cerrarGuia);
    if (ver) ver.addEventListener('click', function () { A.guardar(CLAVE_GUIA, false); mostrarGuia(true); A.ir('partidos'); A.anunciar('Guía de inicio a la vista.'); });

    // escritorio: ayuda de Líneas abierta (hay lugar); en el celular queda cerrada
    if (!A.esMovil()) { var ay = $('#ayuda-lineas'); if (ay) ay.open = true; }

    // La píldora de la combinada: con la columna oculta (vacía), el primer toque la abre y el segundo la cierra (antes que el handler de app.js, que enfoca).
    var pil = $('#abrir-ticket');
    if (pil) pil.addEventListener('click', function () {
      if (A.esMovil()) return;
      if (ticketN === 0 && forzada) { forzada = false; aplicarColumna(); } else api.abrirColumna();
    });
    var mq = window.matchMedia ? window.matchMedia('(max-width: 980px)') : null;
    if (mq) { var f = function () { aplicarColumna(); }; if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f); }
    aplicarColumna();
  };

  root.NbaPantallas = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
