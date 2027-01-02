/* NBA Semáforo — tarjeta de un jugador y una línea, sobre el inicio (v0.20): se abre al tocar una fila y no cambia de pantalla.
   Foto, partido y hora · promedio de la temporada · línea y cuota · acierto de los últimos 20 · defensa del rival · barras con fecha y rival.
   El primer bloque son funciones puras (se prueban en Node: tests/ficha.test.js); las barras son las mismas que usan las filas del inicio.
   Las fechas y los rivales salen del registro de partidos (data/tg.json, que se baja la primera vez que hace falta) o de g.fch (triples). */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ funciones puras
  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  var MAX_BARRAS = 12;
  /* Cuántas barras entran con su fecha legible en una pantalla de ese ancho. */
  function barrasPorAncho(w) { return w < 360 ? 8 : w < 480 ? 10 : MAX_BARRAS; }

  /* Partidos para las barras, del más viejo al más nuevo: [{v, fecha, rival, local}] (fecha, rival y local en null si no se saben).
     tg: registro del mercado (filas [valor, min, local, margen, b2b, fecha, rival, temporada]) o null → los últimos 10 de g.ult, con g.fch si vino. */
  function partidosDe(g, tg, max) {
    var n = max || MAX_BARRAS;
    var filas = (Array.isArray(tg) ? tg : []).filter(function (r) { return Array.isArray(r) && esN(r[0]); });
    if (filas.length) return filas.slice(-n).map(function (r) { return { v: r[0], fecha: r[5] || null, rival: r[6] || null, local: r[2] == null ? null : !!r[2] }; });
    var ult = g && Array.isArray(g.ult) ? g.ult : [], f = g && Array.isArray(g.fch) && g.fch.length === ult.length ? g.fch : [];
    return ult.map(function (v, i) { var x = Array.isArray(f[i]) ? f[i] : []; return { v: v, fecha: x[0] || null, rival: x[1] || null, local: x[2] == null ? null : !!x[2] }; })
      .filter(function (x) { return esN(x.v); }).slice(-n);
  }
  /* Alto de cada barra y de la línea, de 0 a 1 (la línea nunca queda pegada arriba). */
  function escala(valores, L) {
    var mx = Math.max.apply(null, valores.concat([L * 1.2, 1]));
    return { linea: L / mx, barras: valores.map(function (v) { return Math.max(0, v) / mx; }) };
  }
  /* Puesto del rival defendiendo ese mercado ante la posición del jugador (g.dvp): 1 = el que más permite, 30 = el que menos.
     → {puesto, nivel: 'bueno' | 'medio' | 'malo' (para un «más de»), txt} o null. */
  function defensa(g) {
    var p = g ? g.dvp : null;
    if (!esN(p) || p < 1 || p > 30 || p !== Math.floor(p)) return null;
    return { puesto: p, nivel: p <= 10 ? 'bueno' : p <= 20 ? 'medio' : 'malo', txt: p <= 10 ? 'permite mucho' : p <= 20 ? 'término medio' : 'permite poco' };
  }
  var POSICIONES = { G: 'los bases y escoltas', F: 'los aleros', C: 'los pívots' };
  var posicionTxt = function (pos) { return POSICIONES[String(pos || '').charAt(0)] || 'su posición'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var diaMes = function (f) { var m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(f || '')); return m ? m[2] + '/' + m[1] : ''; };

  var api = { MAX_BARRAS: MAX_BARRAS, barrasPorAncho: barrasPorAncho, partidosDe: partidosDe, escala: escala, defensa: defensa, posicionTxt: posicionTxt };

  // ------------------------------------------------------------------ interfaz
  var A = null, U = null, D = null, E = { g: null, L: null, vieja: null, tg: 'listo', serie: 0, abajo: false, cerrando: false };

  /* Barras de los últimos partidos con el valor arriba y la línea punteada: verde = la superó, rojo = no. El más nuevo, a la derecha.
     conPie: fecha y rival debajo de cada una. Para el lector de pantalla es una sola imagen con los valores en el texto. */
  function barras(ps, L, conPie) {
    if (!ps.length) return '<p class="bb-vacio">Sin partidos para mostrar.</p>';
    var e = escala(ps.map(function (p) { return p.v; }), L), fL = root.NbaUtil.fL;      // (el inicio las pinta antes de init)
    var rival = function (p) { return p.rival ? (p.local === false ? '@' : 'vs ') + p.rival : ''; };
    var desc = ps.map(function (p) { return fL(p.v) + (conPie && p.fecha ? ' el ' + diaMes(p.fecha) + ' ' + rival(p) : ''); }).join('; ');
    return '<div class="bb' + (conPie ? ' bb-pie' : '') + '" role="img" aria-label="Últimos ' + ps.length + ' partidos, el más reciente a la derecha: ' + esc(desc) + '. Línea ' + fL(L) + '." style="--l:' + e.linea.toFixed(3) + '">' +
      ps.map(function (p, i) {
        return '<span class="bb-c ' + (p.v > L ? 'ok' : 'no') + '"><b>' + fL(p.v) + '</b><i style="--v:' + e.barras[i].toFixed(3) + '"></i>' +
          (conPie ? '<small>' + (esc(diaMes(p.fecha)) || '–') + '</small><small class="bb-riv">' + (p.rival ? (p.local === false ? '@' : '') + esc(p.rival) : '–') + '</small>' : '') + '</span>';
      }).join('') + '</div>';
  }

  function dato(titulo, valor, pie, cls) {
    return '<div class="fj-dato' + (cls ? ' ' + cls : '') + '"><dt>' + titulo + '</dt><dd><b>' + valor + '</b><small>' + pie + '</small></dd></div>';
  }
  function html() {
    var g = E.g, fL = A.fL, s = g.pasos.find(function (x) { return x.L === E.L; }), p = A.partidoDe(g.gid) || {}, lect = esc(A.lectura(g));
    var h = s.h && esN(s.h.l20) && s.n && s.n.l20 > 0 ? { p: s.h.l20, n: s.n.l20, k: Math.round(s.h.l20 * s.n.l20) } : null, d = defensa(g), letra = /^[A-F]$/.test(g.cruce || '') ? g.cruce : '';
    var tg = U.tgDe(g), ps = partidosDe(g, tg, barrasPorAncho(window.innerWidth)), cargando = E.tg === 'carga' && !tg;
    return '<div class="fj-caja">' +
      '<header class="fj-cab">' + A.foto(g, 64) +
        '<div class="fj-quien"><h2 id="fj-nom" tabindex="-1">' + esc(g.j) + '</h2>' +
          '<p class="fj-par">' + U.logoEquipo(g.eq, 18) + '<b>' + esc(g.eq) + '</b> ' + (g.loc ? 'vs' : '@') + ' ' + U.logoEquipo(g.riv, 18) + '<b>' + esc(g.riv) + '</b>' + (p.utc ? ' · ' + esc(A.hora(p.utc)) : '') + (g.pos ? ' · ' + esc(g.pos) : '') + '</p>' +
          '<p class="fj-est">' + A.badgeEstado(A.estadoDe(g.gid)) + A.chipEstado(g) + '</p></div>' +
        '<button type="button" class="fj-x" data-fj-cerrar aria-label="Cerrar">×</button></header>' +
      '<p class="fj-linea"><span>Más de <b>' + fL(s.L) + '</b> ' + lect + '</span>' + A.pillsCuota(s, true) + '</p>' +
      (E.vieja != null ? '<p class="nota fj-vieja">La línea ' + fL(E.vieja) + ' ya no está publicada: se muestra la ' + fL(s.L) + '.</p>' : '') +
      '<dl class="fj-datos">' +
        dato('Promedio', esN(g.pt) ? fL(g.pt) : '—', lect + ' en la temporada', esN(g.pt) && g.pt > s.L ? 'fj-bueno' : '') +
        dato('Línea', fL(s.L), 'más de, en ' + lect) +
        dato('Acierto', h ? A.fP(h.p) : '—', h ? h.k + ' de sus últimos ' + h.n : 'sin partidos', h ? 'fj-hit-' + U.nivelAcierto(h.p) : '') +
        dato('Defensa de ' + esc(g.riv), d ? d.puesto + '.º <em>de 30</em>' : '—', (d ? d.txt : 'sin dato') + (letra ? ' · cruce <strong>' + letra + '</strong>' : ''), d ? 'fj-' + d.nivel : '') +
      '</dl>' +
      '<section class="fj-graf" aria-labelledby="fj-graf-t"><div class="fj-graf-cab"><h3 id="fj-graf-t">Últimos ' + ps.length + ' partidos</h3><span class="fj-ley"><i aria-hidden="true"></i>línea ' + fL(s.L) + '</span></div>' +
        barras(ps, s.L, true) +
        (cargando ? '<p class="nota" role="status">Buscando fechas y rivales…</p>' : E.tg === 'error' && !tg ? '<p class="nota" role="status">No pude cargar las fechas y los rivales. <button type="button" class="link-btn" data-fj-reintentar>Reintentar</button></p>' : '') +
      '</section>' +
      '<p class="nota fj-nota">' + (d ? 'Defensa: el 1.º es el equipo que más ' + lect + ' le permite a ' + posicionTxt(g.pos) + ' y el 30.º, el que menos. Es contexto: predice poco.' : 'Verde: superó la línea. Rojo: no.') + '</p>' +
      '<a class="btn fj-ver" data-fj-ver href="' + esc(U.hrefJugador(g.id, g.m, g.per, s.L)) + '">Ver todas sus líneas</a></div>';
  }
  function pintar() {
    var f = document.activeElement, sel = f && D.contains(f) ? ['data-fj-cerrar', 'data-fj-ver'].filter(function (a) { return f.hasAttribute(a); })[0] : null, caja = D.firstElementChild, y = caja ? caja.scrollTop : 0;
    D.innerHTML = html(); D.firstElementChild.scrollTop = y;
    if (sel) A.enfocar(D.querySelector('[' + sel + ']')); else if (f && !document.contains(f)) A.enfocar(D.querySelector('#fj-nom'));
  }
  function pedirFechas() {
    var g = E.g, n = ++E.serie;
    if (!g.htg || U.tgDe(g)) { E.tg = 'listo'; return; }
    E.tg = 'carga';
    var fin = function (estado) { if (n !== E.serie || !D.open) return; E.tg = estado; pintar(); };
    U.cargarTg(A.S.data).then(function () { fin(U.tgDe(g) ? 'listo' : 'error'); }, function () { fin('error'); });
  }

  function crear() {
    D = document.createElement('dialog'); D.id = 'ficha'; D.className = 'fj'; D.setAttribute('aria-labelledby', 'fj-nom');
    D.addEventListener('pointerdown', function (e) { E.abajo = e.target === D; });
    D.addEventListener('click', function (e) {
      var t = e.target;
      if (t === D) { if (E.abajo && e.detail < 2) cerrar(); return; }                // afuera de la tarjeta (no cuentan el segundo clic de un doble clic en la fila ni un arrastre que empezó adentro)
      if (t.closest('[data-fj-cerrar]')) { cerrar(); return; }
      if (t.closest('[data-fj-reintentar]')) { pedirFechas(); pintar(); return; }
      var v = t.closest('[data-fj-ver]');
      if (v && !e.ctrlKey && !e.metaKey && !e.shiftKey) {                            // la página completa ocupa el lugar de la tarjeta en el historial: «Atrás» vuelve al inicio
        e.preventDefault(); var h = v.getAttribute('href'); ocultar(); location.replace(h);
      }
    });
    D.addEventListener('cancel', function (e) { e.preventDefault(); cerrar(); });    // Escape
    document.body.appendChild(D);
    window.addEventListener('popstate', function () { if (D.open) ocultar(); });     // «Atrás» del navegador (o del celular) cierra la tarjeta
  }
  function ocultar() {
    E.serie++; E.cerrando = false; D.close();
    var f = document.activeElement;
    if (!f || f === document.body || D.contains(f)) A.focoOrigen();       // la lista se volvió a pintar con la tarjeta abierta: la fila de donde salió ya no existe
  }
  function cerrar() {
    if (!D || !D.open || E.cerrando) return;
    if (history.state && history.state.ficha) { E.cerrando = true; history.back(); } else ocultar();
  }

  /* Abre la tarjeta de un grupo (jugador + mercado) en la línea L. Devuelve false si no se puede (navegador sin <dialog>): sigue el enlace de siempre. */
  api.abrir = function (g, L) {
    if (!A || !g || typeof HTMLDialogElement === 'undefined') return false;
    if (!D) crear();
    E.g = g; E.L = U.lineaInicial(g, L);
    if (E.L == null) return false;
    E.vieja = esN(L) && L !== E.L ? L : null;
    pedirFechas(); D.innerHTML = html();
    if (!D.open) { history.pushState({ ficha: 1 }, '', location.href); D.showModal(); }
    D.firstElementChild.scrollTop = 0;
    A.enfocar(D.querySelector('#fj-nom'));
    return true;
  };
  /* Cambió el estado de lesión de alguien: la tarjeta abierta lo muestra. */
  api.refrescar = function () { if (D && D.open) pintar(); };
  /* Cambió la pantalla por otro lado (un enlace, la barra de direcciones). */
  api.ocultar = function () { if (D && D.open) ocultar(); };
  api.barras = barras;
  api.init = function (app) {
    A = app; U = app.U;
    if (history.state && history.state.ficha) history.back();      // se recargó con la tarjeta abierta: sin esto, el primer «Atrás» no haría nada
  };

  root.NbaFicha = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
