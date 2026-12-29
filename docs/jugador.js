/* NBA Semáforo — página del jugador (#/jugador/<id>?m=<mercado>&L=<línea>), al estilo de props.cash.
   Cabecera (foto, partido, spread, paliza, lesión, rol y minutos) · pestañas de mercado · selector de línea de Betano ·
   gráfico partido a partido (tg: L5 / L10 / L20 / Temporada / Últ. 50) · tasas de acierto · «Acierto vs. cuota» ·
   todas las líneas · contexto (splits) · alertas y lesiones.
   Se pinta a pedido (solo cuando se abre) y por partes: cambiar la línea vuelve a pintar el cuerpo, no la cabecera ni las pestañas.
   Las funciones puras (tasas por ventana, ventana del gráfico, insignias…) están en NbaUtil (app.js) y se prueban en Node. */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  var A = null, U = null;
  // estado: grupo y línea elegidos, ventana del gráfico, contexto (t | u50), barra tocada
  var E = { id: null, gs: [], g: null, L: null, vent: null, ctx: 't', barra: null, tg: 'listo', tgSeq: 0, tgError: '' };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var CORTO = { pts: 'Puntos', reb: 'Rebotes', ast: 'Asistencias', pra: 'P+R+A', pr: 'P+R', pa: 'P+A', ra: 'R+A', fg3m: 'Triples', fg3a: 'Triples int.',
    fgm: 'Tiros de campo', fga: 'Tiros de campo int.', fg2m: 'Dobles', fg2a: 'Dobles int.', ftm: 'Libres', fta: 'Libres int.', stl: 'Robos', blk: 'Tapas',
    tov: 'Pérdidas', pf: 'Faltas' };
  var SLOT_MIN = 17, GAP = 3, GUT = 40;           // ancho mínimo por barra y separación (px): si no entran, el gráfico se desplaza de costado
  var nfDin = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

  function init(app) {
    A = app; U = app.U;
    var c = $('#jugador'); if (!c) return;
    c.addEventListener('click', clic);
    c.addEventListener('keydown', teclaBarra);
    initLineasCercanas(c);
    c.addEventListener('change', function (e) {
      if (e.target.id === 'j-menos') {
        A.S.menos = e.target.checked;
        var f = $('#f-menos'); if (f) { f.checked = A.S.menos; f.dispatchEvent(new Event('change')); }   // mismo estado que «Más filtros»
        else refrescar();
      }
    });
  }

  // ------------------------------------------------------------------ abrir / refrescar
  /* r = {id, m, per, L}. Devuelve 'nuevo' si se pintó otro jugador (la vista vuelve arriba). */
  function abrir(r) {
    var cont = $('#jugador'); if (!cont || !A || !r) return '';
    var gs = A.S.porJugador.get(r.id);
    if (!gs || !gs.length) { E.id = null; E.g = null; sinDatos(cont, r); return 'nuevo'; }
    var g = gs.find(function (x) { return x.m === r.m && (x.per || '') === (r.per || ''); }) || gs[0];
    var L = U.lineaInicial(g, r.L), nuevo = E.id !== r.id;
    if (!nuevo && E.g === g && E.L === L && cont.querySelector('#j-linea')) { refrescar(); pintarApuestas(); return ''; }   // mismo jugador, mercado y línea (Atrás)
    var otroMercado = E.g !== g;
    E.id = r.id; E.gs = gs; E.g = g; E.L = L; E.barra = null;
    if (nuevo || otroMercado) E.vent = null;
    if (nuevo || otroMercado || E.tg === 'error') pedirTg();       // el historial partido a partido está en data/tg.json: se baja la primera vez (o se reintenta si falló)
    if (nuevo) { E.ctx = 't'; cont.innerHTML = cabecera(g) + pestanas() + '<div id="j-mercado"></div><div id="j-apuestas"></div>'; }
    marcarPestana();                     // también al abrir: la pestaña elegida (p. ej. «Triples») queda a la vista
    pintarMercado();
    pintarApuestas();
    sincronizarUrl();
    A.titulo(g.j);
    return nuevo ? 'nuevo' : '';
  }
  /* Repinta el cuerpo (botones «+ Agregar», «menos») sin perder el desplazamiento del gráfico ni el foco. */
  function refrescar() {
    if (!E.g || A.S.vista !== 'jugador') return;
    var g = A.S.porClave.get(U.gkey(E.g));
    if (g && g !== E.g) { E.g = g; E.gs = A.S.porJugador.get(E.id) || E.gs; }
    var chip = $('.jcab-chips .est-chip');
    if (chip) chip.outerHTML = A.chipEstado(E.g);                 // el estado de lesión puede haber cambiado con el reporte oficial de la NBA
    pintarLinea(true);
  }

  function sinDatos(cont, r) {
    A.titulo('Jugador');
    cont.innerHTML = '<a class="volver" href="#/lineas" data-volver><span aria-hidden="true">‹</span> Volver</a>' +
      '<div class="seccion-cab"><h2 id="h-jugador" tabindex="-1">Jugador sin líneas hoy</h2></div>' +
      '<div class="vacio">' + A.esc(A.nombreDe(r.id).j) + ' no tiene líneas de Betano en los datos del ' + A.esc(A.diaMes(A.S.data.fecha)) +
      ' (no juega, no tiene cuota o las líneas pagan menos de ' + A.fC(U.CUOTA_MIN) + '). <a href="#/lineas">Ver todas las líneas ›</a></div>';
  }

  /* La dirección refleja mercado y línea elegidos (sin crear entradas en el historial). */
  function sincronizarUrl() {
    var g = E.g, h = U.hrefJugador(g.id, g.m, g.per, E.L);
    A.S.hashJugador = h; A.S.jugador = { id: g.id, m: g.m, per: g.per || '', L: E.L };
    if (location.hash !== h) history.replaceState(null, '', h);
  }

  // ------------------------------------------------------------------ cabecera y pestañas
  function cabecera(g) {
    var p = A.partidoDe(g.gid) || {}, est = A.estadoDe(g.gid), chips = [];
    var sp = p.spread == null || !isFinite(+p.spread) ? null : +p.spread;
    if (sp != null) {
      var txt = sp === 0 ? 'Pick\'em' : !p.fav ? 'Spread ' + A.fL(Math.abs(sp)) : (p.fav === g.eq ? g.eq + ' −' : g.eq + ' +') + A.fL(Math.abs(sp));
      chips.push('<span class="tag" title="' + A.esc(p.fav ? 'Favorito: ' + p.fav + ' por ' + A.fL(Math.abs(sp)) : 'Spread') + '"><span lang="en">Spread</span> ' + A.esc(txt.replace(/^Spread /, '')) + '</span>');
    }
    var pb = p.p_blowout == null || !isFinite(+p.p_blowout) ? null : +p.p_blowout;
    if (pb != null) chips.push('<span class="tag ' + (pb >= 0.45 ? 'alerta' : pb >= 0.38 ? 'medio' : 'ok') + '" title="Probabilidad de que el margen final supere 14 puntos">Paliza ' + Math.round(pb * 100) + '%</span>');
    chips.push(A.chipEstado(g));                                  // estado de lesión en español, siempre (diccionario único de NbaUtil)
    var d = p.descanso && p.descanso[g.eq];
    if (d && d.b2b) chips.push('<span class="tag alerta" lang="en">Back-to-back</span>'); else if (d && d.tres_en_cuatro) chips.push('<span class="tag medio">3 en 4 días</span>');
    if (g.rol) chips.push('<span class="tag">' + A.esc(g.rol.charAt(0).toUpperCase() + g.rol.slice(1)) + '</span>');
    if (g.min) chips.push('<span class="tag">' + Math.round(g.min) + ' min proyectados</span>');
    var rec = p.records && p.records[g.eq] ? ' <span class="mut">(' + A.esc(p.records[g.eq]) + ')</span>' : '';
    var partido = (g.loc ? 'vs ' : '@ ') + U.logoEquipo(g.riv, 18) + A.esc(g.riv) + (p.utc ? ' · ' + A.esc(A.hora(p.utc)) + ' ART' : '');
    return '<a class="volver" href="' + A.esc(A.hrefVista(A.S.origenJugador === 'jugador' ? 'lineas' : A.S.origenJugador || 'lineas')) + '" data-volver><span aria-hidden="true">‹</span> Volver</a>' +
      '<header class="jcab">' + A.foto(g, 72) +
        '<div class="jcab-txt"><h2 id="h-jugador" tabindex="-1">' + A.esc(g.j) + '</h2>' +
          '<p class="jcab-eq">' + U.logoEquipo(g.eq, 22) + '<b>' + A.esc(g.eq) + '</b>' + rec + (g.pos ? ' · ' + A.esc(g.pos) : '') + '</p>' +
          '<p class="jcab-partido">' + A.badgeEstado(est) + 'Próximo: <b>' + partido + '</b></p></div>' +
        '<div class="jcab-chips">' + chips.join('') + '</div>' +
      '</header>';
  }
  function pestanas() {
    return '<div class="jtabs" role="group" aria-label="Mercados de ' + A.esc(E.g.j) + '">' + E.gs.map(function (x) {
      return '<button type="button" class="jtab" data-mk="' + A.esc(U.gkey(x)) + '" aria-pressed="' + (x === E.g) + '">' + A.esc(CORTO[x.m] || x.mn) + (x.per ? ' ' + A.esc(x.per) : '') +
        ' <small>' + A.fL(x.L) + '</small></button>';
    }).join('') + '</div>';
  }
  function marcarPestana() {
    document.querySelectorAll('#jugador .jtab').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.mk === U.gkey(E.g) ? 'true' : 'false'); });
    var b = $('#jugador .jtab[aria-pressed="true"]'); if (b && b.scrollIntoView) { var t = b.parentNode; t.scrollLeft = Math.max(0, b.offsetLeft - t.clientWidth / 2 + b.offsetWidth / 2); }
  }

  // ------------------------------------------------------------------ mercado: selector de línea + cuerpo
  function pintarMercado() {
    var cont = $('#j-mercado'); if (!cont) return;
    var g = E.g, pasos = g.pasos.slice().sort(function (a, b) { return a.L - b.L; });
    cont.innerHTML = (pasos.length < 2 ? '' :       // una sola línea: la tarjeta de abajo ya la muestra; no se repite en un selector
      '<section class="jsec jsec-lineas" aria-labelledby="h-j-lin"><div class="jsec-cab"><h3 id="h-j-lin">Línea de Betano</h3>' +
      '<span class="mut">' + pasos.length + ' líneas «más de» · cuota ≥ ' + A.fC(U.CUOTA_MIN) + '</span></div>' +
      '<div class="lchips" role="group" aria-label="Elegí la línea">' + pasos.map(function (s) { return chip(g, s); }).join('') + '</div></section>') +
      '<div id="j-linea"></div>';
    var sel = $('#jugador .lchip[aria-pressed="true"]');
    if (sel) { var t = sel.parentNode; t.scrollLeft = Math.max(0, sel.offsetLeft - t.clientWidth / 2 + sel.offsetWidth / 2); }
    pintarLinea(false);
  }
  function chip(g, s) {
    var c = A.color(s.c), ins = U.insignias(g, s.L), principal = s.L === g.L;
    // sin aria-label: el nombre sale del contenido («Betano +10,5 1,78 Más segura…») y lo que se agrega va al final, así contiene el texto visible
    return '<button type="button" class="lchip c-' + c + '" data-l="' + s.L + '" aria-pressed="' + (s.L === E.L) + '">' +
      (principal ? '<span class="lchip-casa">Betano</span>' : '<span class="lchip-casa lchip-vacia" aria-hidden="true">·</span>') +
      '<b class="lchip-l">+' + A.fL(s.L) + '</b><span class="lchip-cu">' + A.fC(s.cu) + '</span>' +
      (ins.length ? '<span class="lchip-ins">' + ins.map(function (x) { return '<span class="ins ins-' + x + '">' + U.INSIGNIA[x] + '</span>'; }).join('') + '</span>' : '') +
      '<span class="sr-only">, más de ' + A.fL(s.L) + ' a ' + A.fC(s.cu) + ', semáforo ' + c + '</span></button>';
  }
  function elegirLinea(L) {
    if (!E.g.pasos.some(function (s) { return s.L === L; }) || L === E.L) return;
    E.L = L; E.barra = null;
    document.querySelectorAll('#jugador .lchip').forEach(function (b) { b.setAttribute('aria-pressed', +b.dataset.l === L ? 'true' : 'false'); });
    pintarLinea(true);
    sincronizarUrl();
    A.anunciar('Línea: más de ' + A.fL(L) + ' ' + A.lectura(E.g) + '.');
  }
  var pasoDe = function (g, L) { return g.pasos.find(function (s) { return s.L === L; }); };
  var tgDe = function (g) { return U.tgDe(g); };
  var conTg = function (g) { return U.filasTg(tgDe(g)).length > 0; };
  /* Tasas de acierto de la línea: del registro (tg) si lo hay; si no, las que publica el script en el paso. */
  var tasas = function (g, s) { return conTg(g) ? U.aciertos(tgDe(g), s.L) : U.aciertosPaso(s); };

  /* Historial partido a partido (data/tg.json). 'listo' (lo trae el grupo o ya se bajó, o el grupo no tiene), 'carga' o 'error'.
     Mientras carga, el gráfico y el contexto muestran un aviso (las tasas ya salen de lo que publica el script en cada paso, igual a las del registro).
     Cuando llega o falla se avisa por la región en vivo (A.anunciar). */
  var estadoTg = function (g) { return !g.htg || tgDe(g) ? 'listo' : E.tg === 'listo' ? 'error' : E.tg; };
  function pedirTg() {
    var g = E.g, id = ++E.tgSeq;
    if (!g || !g.htg || tgDe(g)) { E.tg = 'listo'; return; }
    E.tg = 'carga'; E.tgError = '';
    U.cargarTg(A.S.data).then(function () { return ''; }, function (e) { return (e && e.message) || 'sin conexión'; }).then(function (err) {
      if (id !== E.tgSeq) return;                         // se pidió de nuevo (reintento u otro jugador): vale el último
      E.tg = err ? 'error' : 'listo'; E.tgError = err;
      if (A.S.vista === 'jugador' && E.g) repintarTg(err);
    });
  }
  /* Vuelve a pintar el cuerpo cuando llegó (o falló) el historial, sin perder foco ni desplazamiento. */
  function repintarTg(err) {
    var f = document.activeElement, eraReintento = !!(f && f.dataset && f.dataset.f === 'tg-reintentar');
    if (!err) E.vent = null;                              // la ventana que quedó de la vista sin historial (últimos 10) no vale para la del registro
    pintarLinea(true);
    if (eraReintento) { var h = $('#h-j-graf'); if (h) { h.tabIndex = -1; A.enfocar(h); } }       // el botón ya no está: el foco va al título del gráfico
    A.anunciar(err ? 'No pude cargar el historial de partidos.' : 'Historial de partidos cargado.');
  }
  var htmlTgCarga = '<div role="status" aria-busy="true"><span class="sr-only">Cargando el historial de partidos…</span>' +
    '<div class="skel-card" aria-hidden="true"><i class="skel w30"></i><i class="skel w70 alto"></i></div></div>';
  var htmlTgError = function () {
    return '<div class="pc-aviso" data-tg-error>No pude cargar el historial partido a partido (' + A.esc(E.tgError || 'el archivo no trae a este jugador') + '). ' +
      'Las tasas de acierto siguen siendo las de siempre. <button type="button" class="btn" data-f="tg-reintentar" data-tg-reintentar>Reintentar</button></div>';
  };

  /* Cuerpo de la línea elegida. conservar = mantener el desplazamiento del gráfico y de la tabla y el foco. */
  function pintarLinea(conservar) {
    var cont = $('#j-linea'); if (!cont) return;
    var g = E.g, s = pasoDe(g, E.L); if (!s) return;
    var foco = null, sc = $('#jugador .graf-scroll'), alFinal = true, izq = 0, tx = $('#jugador .jtabla-x'), txIzq = tx ? tx.scrollLeft : 0;
    if (conservar) {
      var f = document.activeElement; if (f && cont.contains(f) && f.dataset.f) foco = f.dataset.f;
      if (sc) { izq = sc.scrollLeft; alFinal = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 4; }
    }
    cont.innerHTML = resumen(g, s) + '<section class="jsec" aria-labelledby="h-j-graf" id="j-graf">' + grafico(g, s) + '</section>' + aciertosHtml(g, s) + panelCuota(g, s) +
      (g.pasos.length < 2 && !g.menos ? '' : tablaLineas(g)) + contexto(g, s) + alertas(g, s);     // con una sola línea (y sin «menos de») la tabla repetiría la tarjeta
    var sc2 = $('#jugador .graf-scroll');
    if (sc2) sc2.scrollLeft = conservar && !alFinal ? izq : sc2.scrollWidth;   // lo más reciente a la vista
    var tx2 = $('#jugador .jtabla-x'); if (tx2 && conservar) tx2.scrollLeft = txIzq;
    insertarLineasCercanas(cont, g, s);                      // «Líneas del partido» con barra deslizable, debajo de la línea elegida
    if (foco) { var el = cont.querySelector('[data-f="' + CSS.escape(foco) + '"]'); if (el) A.enfocar(el); }
  }

  /* Línea elegida: «Más de 17,5 puntos», cuota, Modelo, Ventaja y el botón para sumarla. */
  function resumen(g, s) {
    var t = A.legDe(g), activo = !!t && t.L === s.L && t.lado === 'mas', est = A.estadoDe(g.gid), c = A.color(s.c);
    var bloq = !!est && !activo;
    var txt = activo ? '✓ En tu combinada' : bloq ? 'Partido empezado' : '+ Agregar a la combinada';
    return '<section class="jsel c-' + c + '" aria-label="Línea elegida">' +
      '<div class="jsel-txt"><p class="jsel-l">Más de <b>' + A.fL(s.L) + '</b> ' + A.esc(A.lectura(g)) + (g.per ? ' (' + A.esc(g.per) + ')' : '') + '</p>' +
        '<p class="jsel-meta">' + A.pillsCuota(s, true) + A.insignias(g, s.L) + A.tagHistorial(g, s) + '<span class="sem-txt"><span class="dot ' + c + '" aria-hidden="true"></span>' + c + '</span></p>' +
        (A.linkB365(g) ? '<p class="jsel-b3">' + A.linkB365(g) + '</p>' : '') + '</div>' +
      '<div class="jsel-nums"><div class="big big-p"><b>' + A.fP(s.p) + '</b><small>Modelo</small></div>' +
        '<div class="big ' + A.claseSigno(s.edge) + '"><b>' + U.fEdge(s.edge) + '</b><small>Ventaja</small>' + A.marcaAlta(s.edge) + '</div></div>' +
      '<button type="button" class="btn primario jsel-add' + (activo ? ' en-ticket' : '') + '" data-add="mas" data-l="' + s.L + '" data-f="add-sel" aria-pressed="' + activo + '"' + (bloq ? ' disabled' : '') + '>' + txt + '</button>' +
      '</section>';
  }

  // ------------------------------------------------------------------ gráfico partido a partido
  /* Filas del gráfico: del registro tg o, sin registro, de los últimos 10 (sin fecha ni rival). */
  function filasGrafico(g) {
    if (conTg(g)) return U.filasTg(tgDe(g));
    var ult = A.lista(g.ult).filter(function (v) { return typeof v === 'number' && isFinite(v); }), n = typeof g.n === 'number' ? g.n : ult.length;
    return ult.map(function (v, i) { return [v, null, null, null, null, null, null, i >= ult.length - n ? 1 : 0]; });
  }
  function ventanasDisponibles(g) { return conTg(g) ? U.VENTANAS.map(function (v) { return v.id; }) : ['l5', 'l10']; }
  function grafico(g, s) {
    var est = estadoTg(g);
    if (est === 'carga') return '<div class="jsec-cab"><h3 id="h-j-graf">Partido a partido</h3></div>' + htmlTgCarga;
    var tg = conTg(g), disp = ventanasDisponibles(g), aviso = est === 'error' ? htmlTgError() : '';
    var v = E.vent && disp.indexOf(E.vent) >= 0 ? E.vent : tg ? U.ventanaGrafico(tgDe(g)) : 'l10';
    E.vent = v;
    var todas = filasGrafico(g), filas = tg ? U.filasVentana(tgDe(g), v) : todas.slice(Math.max(0, todas.length - (v === 'l5' ? 5 : 10)));
    var L = s.L, n = filas.length, lect = A.lectura(g);
    var botones = '<div class="seg-v" role="group" aria-label="Partidos del gráfico">' + disp.map(function (id) {
      var vv = U.VENTANAS.find(function (x) { return x.id === id; }), cnt = tg ? U.filasVentana(tgDe(g), id).length : Math.min(todas.length, id === 'l5' ? 5 : 10);
      return '<button type="button" data-vent="' + id + '" data-f="vent-' + id + '" aria-pressed="' + (id === v) + '"' + (cnt ? '' : ' disabled') + ' aria-label="' + vv.corto + ': ' + vv.largo.toLowerCase() + ' (' + cnt + ' partidos)">' + vv.corto + '</button>';
    }).join('') + '</div>';
    var cab = '<div class="jsec-cab"><h3 id="h-j-graf">Partido a partido</h3>' + botones + '</div>' + aviso;
    if (!n) return cab + '<p class="nota">Sin partidos en esta ventana.</p>';
    var vals = filas.map(function (r) { return r[0]; }), k = vals.filter(function (x) { return x > L; }).length;
    var mx = Math.max.apply(null, vals.concat([L * 1.2, 1]));
    // ancho útil del gráfico: el de la página menos el relleno de la tarjeta (12 px en el celular, 16 en escritorio) y los bordes
    var pad = window.innerWidth <= 640 ? 12 : 16, W = Math.max(200, (($('#jugador') || {}).clientWidth || 360) - 2 * pad - 2 - GUT);   // GUT: canal a la derecha para el rótulo de la línea
    var cabe = n * (SLOT_MIN + GAP) - GAP <= W, slot = cabe ? (W + GAP) / n - GAP : SLOT_MIN;
    var cada = U.pasoRotulos(slot, 34), prom = vals.reduce(function (a, x) { return a + x; }, 0) / n;
    var hayPrev = filas.some(function (r) { return r[7] === 0; });
    // cada barra es un botón (teclado y lector de pantalla); solo una está en el orden de Tab (la elegida o la más reciente) y las flechas mueven entre ellas
    var tabStop = E.barra != null && E.barra < n ? E.barra : n - 1;
    var barras = filas.map(function (r, i) {
      var ok = r[0] > L, h = Math.max(1.5, r[0] / mx * 100), sep = i > 0 && r[7] === 1 && filas[i - 1][7] === 0;
      var nombreBarra = (r[5] ? A.diaMes(r[5]) + ', ' : tg ? '' : 'hace ' + (n - i) + (n - i === 1 ? ' partido, ' : ' partidos, ')) + (r[6] ? (r[2] === 0 ? '@ ' : 'vs ') + r[6] + ', ' : '') +
        A.fL(r[0]) + ' ' + lect + ': ' + (ok ? 'superó ' : 'no superó ') + A.fL(L);
      return '<button type="button" class="gb ' + (ok ? 'ok' : 'no') + (r[7] === 0 ? ' prev' : '') + (sep ? ' sep' : '') + (E.barra === i ? ' sel' : '') + '" data-i="' + i + '" aria-pressed="' + (E.barra === i) + '"' +
        ' tabindex="' + (i === tabStop ? 0 : -1) + '" aria-label="' + A.esc(nombreBarra) + '"><i style="height:' + h.toFixed(1) + '%"><span class="gb-v" aria-hidden="true">' + A.fL(r[0]) + '</span></i></button>';
    }).join('');
    var rotulos = filas.map(function (r, i) {
      var ver = (n - 1 - i) % cada === 0;
      var riv = r[6] ? (r[2] === 0 ? '@' : '') + r[6] : '', fecha = r[5] ? A.diaMes(r[5]) : (tg ? '' : '−' + (n - i));
      return '<span class="gx' + (ver ? '' : ' gx-oculto') + '"' + (ver ? '' : ' aria-hidden="true"') + '>' + (riv ? '<b>' + A.esc(riv) + '</b>' : '') + '<small>' + A.esc(fecha) + '</small></span>';
    }).join('');
    var ancho = cabe ? '100%' : (n * (SLOT_MIN + GAP) - GAP + GUT) + 'px', cols = cabe ? 'repeat(' + n + ', minmax(0, 1fr))' : 'repeat(' + n + ', ' + SLOT_MIN + 'px)';
    var yL = Math.min(100, L / mx * 100);
    var desc = 'Gráfico de barras: ' + n + ' partidos (' + U.VENTANAS.find(function (x) { return x.id === v; }).largo.toLowerCase() + ', del más viejo al más nuevo). Superó ' + A.fL(L) + ' en ' + k + ' de ' + n +
      '. Cada barra es un botón: con las flechas te movés y con Enter ves el partido.';
    return cab +
      '<p class="graf-res"><b class="' + (k / n >= 0.5 ? 'pos' : 'neg') + '">' + k + '/' + n + '</b> superó ' + A.fL(L) + ' (' + A.fP(k / n) + ') · promedio <b>' + A.fL(Math.round(prom * 10) / 10) + '</b>' +
        (tg ? '' : ' <span class="mut">· sin detalle por partido en este mercado: solo los últimos 10</span>') + '</p>' +
      '<div class="graf-det" aria-live="polite">' + detalleBarra(filas, L, lect) + '</div>' +
      '<div class="graf-scroll" role="region" aria-label="Gráfico partido a partido (se desplaza de costado)">' +
        '<div class="graf" style="width:' + ancho + '">' +
          '<div class="graf-area" role="group" aria-label="' + A.esc(desc) + '" style="grid-template-columns:' + cols + '">' + barras +
            '<div class="graf-l" aria-hidden="true" style="bottom:' + yL.toFixed(1) + '%"><span>' + A.fL(L) + '</span></div></div>' +
          '<div class="graf-x" aria-hidden="true" style="grid-template-columns:' + cols + '">' + rotulos + '</div>' +
        '</div></div>' +
      '<p class="graf-ley"><span class="ley ley-ok"></span>Superó <span class="ley ley-no"></span>No superó' + (hayPrev ? ' <span class="ley ley-prev"></span>Temporada pasada' : '') +
        ' <span class="ley ley-l"></span>Línea ' + A.fL(L) + (cabe ? '' : '<span class="graf-desl"><span aria-hidden="true">‹ </span>deslizá para ver los anteriores</span>') + '</p>';
  }
  /* Texto de la barra tocada (o la ayuda si no hay ninguna). */
  function detalleBarra(filas, L, lect) {
    var r = E.barra != null ? filas[E.barra] : null;
    if (!r) return '<span class="mut">Tocá una barra para ver el partido.</span>';
    var m = typeof r[3] === 'number' ? (r[3] > 0 ? 'ganó por ' + r[3] : r[3] < 0 ? 'perdió por ' + Math.abs(r[3]) : 'empate') : '';
    return (r[5] ? '<b>' + A.esc(A.diaMes(r[5])) + '</b> · ' : '') + (r[6] ? (r[2] === 0 ? '@ ' : 'vs ') + A.esc(r[6]) + ' · ' : '') +
      '<b class="' + (r[0] > L ? 'pos' : 'neg') + '">' + A.fL(r[0]) + ' ' + A.esc(lect) + '</b>' + (r[1] != null ? ' · ' + Math.round(r[1]) + ' min' : '') + (m ? ' · ' + m : '') +
      (r[4] === 1 ? ' · back-to-back' : '') + (r[7] === 0 ? ' · temporada pasada' : '') + ' — ' + (r[0] > L ? 'superó' : 'no superó') + ' ' + A.fL(L);
  }

  // ------------------------------------------------------------------ tasas de acierto, «Acierto vs. cuota»
  function aciertosHtml(g, s) {
    var a = tasas(g, s);
    return '<section class="jsec jsec-hits" aria-labelledby="h-j-hit"><div class="jsec-cab"><h3 id="h-j-hit">Acierto de más de ' + A.fL(s.L) + '</h3></div>' +
      '<ul class="hits">' + U.VENTANAS.map(function (v) {
        var x = a[v.id];
        return '<li class="hitc hit-' + U.nivelAcierto(x.p) + '" data-vent="' + v.id + '"><span class="hitc-v">' + v.corto + '</span><b>' + (x.p == null ? '—' : A.fP(x.p)) + '</b><small>' + (x.n ? x.k + '/' + x.n : 'sin PJ') + '</small>' +
          '<span class="sr-only"> ' + v.largo + '</span></li>';
      }).join('') + '</ul></section>';
  }
  function panelCuota(g, s) {
    var mz = ((A.S.data.modelo || {}).acierto || {}), we = typeof mz.mezcla_empirico === 'number' ? mz.mezcla_empirico : 0.55, pmax = typeof mz.p_max === 'number' ? mz.p_max : 0.96;
    var fila = function (cls, nombre, p, txt, marca) {
      var w = typeof p === 'number' ? Math.max(0, Math.min(100, p * 100)) : 0;
      return '<div class="pc-fila ' + cls + '"><div class="pc-cab"><span>' + nombre + '</span><b>' + A.fP(p) + '</b></div>' +
        '<div class="pc-barra" aria-hidden="true"><i style="width:' + w.toFixed(1) + '%"></i>' + (marca != null ? '<em style="left:' + (marca * 100).toFixed(1) + '%"></em>' : '') + '</div>' +
        '<p class="pc-txt">' + txt + '</p></div>';
    };
    var pi = s.pi, ev = s.ev, edge = s.edge, cien = typeof ev === 'number' ? 100 * (1 + ev) : null;
    var edTxt = typeof edge !== 'number' ? '' : Math.abs(edge) < 0.0005 ? 'El modelo y Betano ven esta línea igual de probable.' :
      'El modelo ve esta línea ' + U.fEdge(Math.abs(edge)).replace('+', '') + ' puntos ' + (edge > 0 ? 'más' : 'menos') + ' probable que Betano' + (edge > 0 ? ': hay valor si el modelo tiene razón.' : '.');
    return '<section class="jsec pc" aria-labelledby="h-j-pc"><div class="jsec-cab"><h3 id="h-j-pc">Acierto vs. cuota</h3><span class="mut">Más de ' + A.fL(s.L) + ' @' + A.fC(s.cu) + '</span></div>' +
      fila('pc-casa', 'Betano (sin margen)', pi, 'Betano paga ' + A.fC(s.cu) + '. Sin su margen, eso dice que pasa ' + A.fP(pi) + ' de las veces.', null) +
      fila('pc-emp', 'Acierto ponderado', s.pe, 'Cuántas veces superó ' + A.fL(s.L) + ' en sus últimos partidos, con más peso a los recientes (con pocos partidos pesa más la cuota).', pi) +
      fila('pc-pro', 'Proyección', s.pp, 'Lo que espera el modelo para hoy por minutos, rol, rival y riesgo de paliza.', pi) +
      fila('pc-mod c-' + A.color(s.c), 'Modelo', s.p, 'La probabilidad final: ' + Math.round(we * 100) + '% acierto ponderado + ' + Math.round((1 - we) * 100) + '% proyección (máximo ' + A.fP(pmax) + '), calibrada con los resultados de los días anteriores.', pi) +
      '<div class="pc-res"><div class="big ' + A.claseSigno(edge) + '"><b>' + U.fEdge(edge) + '</b><small>Ventaja (puntos)</small>' + A.marcaAlta(edge) + '</div>' +
        '<div class="big ' + A.claseSigno(ev) + '"><b>' + U.fEv(ev) + '</b><small>Valor esperado</small></div></div>' +
      '<p class="pc-txt">' + A.esc(edTxt) + (cien != null ? ' Por cada $100 a ' + A.fC(s.cu) + ', el modelo espera recuperar $' + nfDin.format(cien) + '.' : '') +
        ' <span class="pc-marca" aria-hidden="true"></span> marca la probabilidad de Betano.</p>' +
      (U.ventajaAlta(edge) ? '<p class="pc-aviso">' + A.esc(A.TXT_ALTA) + '</p>' : '') +
      (U.historialCompleto(g) ? '' : '<p class="pc-aviso pc-aviso-corto">' + A.esc(A.txtHistorial(s)) + '</p>') + '</section>';
  }

  // ------------------------------------------------------------------ todas las líneas
  function tablaLineas(g) {
    var t = A.legDe(g), bloq = !!A.estadoDe(g.gid), pasos = g.pasos.slice().sort(function (a, b) { return a.L - b.L; });
    var celda = function (x) { return '<td><span class="hitt hit-' + U.nivelAcierto(x.p) + '">' + (x.p == null ? '—' : A.fP(x.p)) + '</span></td>'; };
    // cuota de bet365 (solo para comparar): la columna aparece si alguna línea de este mercado la trae; la casa que paga más lleva la marca
    var hayB3 = pasos.some(function (s) { return U.cuotaB365(s) != null; }), paga = '<span class="pill-mas" aria-hidden="true">▲</span><span class="sr-only"> (paga más)</span>';
    var filas = pasos.map(function (s) {
      var a = tasas(g, s), activo = !!t && t.L === s.L && t.lado === 'mas', c = A.color(s.c), b3 = U.cuotaB365(s), mejor = U.mejorCasa(s);
      return '<tr class="c-' + c + (s.L === E.L ? ' sel' : '') + '" data-fila-l="' + s.L + '">' +
        '<th scope="row"><button type="button" class="jt-l" data-sel-l="' + s.L + '" data-f="sel-' + s.L + '" aria-pressed="' + (s.L === E.L) + '">Más de ' + A.fL(s.L) + '</button>' +
          '<span class="sr-only"> · semáforo ' + c + '</span>' + (s.L === g.L ? '<span class="ins ins-casa">Betano</span>' : '') + A.insignias(g, s.L) + '</th>' +
        '<td class="jt-cu' + (mejor === 'betano' ? ' jt-mejor' : '') + '">' + A.fC(s.cu) + (mejor === 'betano' ? paga : '') + '</td>' +
        (hayB3 ? '<td class="jt-cu jt-b3' + (mejor === 'bet365' ? ' jt-mejor' : '') + '">' + (b3 == null ? '—' : A.fC(b3) + (mejor === 'bet365' ? paga : '')) + '</td>' : '') +
        celda(a.l5) + celda(a.l10) + celda(a.l20) + celda(a.t) +
        '<td class="jt-p">' + A.fP(s.p) + '</td><td class="jt-e ' + A.claseSigno(s.edge) + '">' + U.fEdge(s.edge) + A.marcaAlta(s.edge) + '</td>' +
        '<td class="jt-add">' + A.botonMas(s.L, activo, bloq && !activo, true, g.j + ' ' + A.lectura(g)).replace('class="add', 'data-f="add-' + s.L + '" class="add') + '</td></tr>';
    }).join('');
    var menos = '';
    if (A.S.menos && g.menos) {
      var m = g.menos, am = !!t && t.lado === 'menos', mc = A.color(m.c);
      menos = '<tr class="c-' + mc + ' jt-menos"><th scope="row"><span class="jt-l jt-l-txt">Menos de ' + A.fL(m.L) + '</span><span class="sr-only"> · semáforo ' + mc + '</span></th>' +
        '<td class="jt-cu">' + A.fC(m.cu) + '</td>' + (hayB3 ? '<td>—</td>' : '') + '<td>—</td><td>—</td><td>—</td><td>—</td><td class="jt-p">' + A.fP(m.p) + '</td><td>—</td>' +
        '<td class="jt-add"><button type="button" class="add add-esc' + (am ? ' en-ticket' : '') + '" data-add="menos" data-l="' + g.L + '" data-f="add-menos" aria-pressed="' + am + '"' + (bloq && !am ? ' disabled' : '') +
        ' aria-label="' + (am ? 'Quitar' : 'Agregar') + ' menos de ' + A.fL(g.L) + '">' + (am ? '✓' : bloq ? '—' : '+') + '</button></td></tr>';
    }
    return '<section class="jsec jsec-tabla" aria-labelledby="h-j-tab"><div class="jsec-cab"><h3 id="h-j-tab">Todas las líneas</h3>' +
      (g.menos ? '<label class="check check-chico"><input type="checkbox" id="j-menos"' + (A.S.menos ? ' checked' : '') + '> Ver «menos de»</label>' : '') + '</div>' +
      '<div class="tabla-x jtabla-x"><table class="jtabla"><thead><tr><th scope="col">Línea</th><th scope="col">Betano</th>' + (hayB3 ? '<th scope="col">bet365</th>' : '') + '<th scope="col">L5</th><th scope="col">L10</th><th scope="col">L20</th>' +
      '<th scope="col">Temp</th><th scope="col">Modelo</th><th scope="col"><abbr title="Ventaja: modelo − Betano, en puntos">Vent.</abbr></th><th scope="col"><span class="sr-only">Agregar</span></th></tr></thead>' +
      '<tbody>' + filas + menos + '</tbody></table></div>' +
      '<p class="nota">Tocá una línea para verla en el gráfico. «+» la suma a tu combinada (reemplaza otra línea de ' + A.esc(g.j) + ' en este mercado).' +
        (hayB3 ? ' La cuota de bet365 es solo para comparar: el modelo y la combinada usan la de Betano.' : '') + '</p></section>';
  }

  // ------------------------------------------------------------------ contexto (splits), promedios, alertas y lesiones
  function contexto(g, s) {
    var est = estadoTg(g);
    if (est !== 'listo') {
      return '<section class="jsec jsec-ctx contexto" aria-labelledby="h-j-ctx"><div class="jsec-cab"><h3 id="h-j-ctx">Contexto</h3></div>' +
        (est === 'carga' ? '<p class="nota" aria-busy="true">Cargando el historial de partidos…</p>' : '<p class="nota">Sin el historial partido a partido no hay contexto por situación.</p>') + '</section>';
    }
    var tg = U.filasTg(tgDe(g));
    var resumen = function (vals, titulo) {
      var r = U.resumenValores(vals);
      if (!r.n) return '';
      return '<div class="jstats" role="group" aria-label="' + A.esc(titulo) + '"><div><b>' + A.fL(Math.round(r.prom * 10) / 10) + '</b><small>Promedio</small></div><div><b>' + A.fL(r.med) + '</b><small>Mediana</small></div>' +
        '<div><b>' + A.fL(r.max) + '</b><small>Máximo</small></div><div><b>' + r.n + '</b><small>Partidos</small></div>' +
        (g.p10 != null ? '<div><b>' + A.fL(g.p10) + '</b><small>Prom. últ. 10</small></div>' : '') + (g.mu != null ? '<div><b>' + A.fL(g.mu) + '</b><small>Proyección hoy</small></div>' : '') + '</div>';
    };
    if (!tg.length) {
      return '<section class="jsec jsec-ctx" aria-labelledby="h-j-ctx"><div class="jsec-cab"><h3 id="h-j-ctx">Promedios</h3><span class="mut">últimos 10</span></div>' +
        resumen(A.lista(g.ult), 'Últimos 10') + '<p class="nota">Este mercado no trae el registro partido a partido: no hay contexto por situación.</p></section>';
    }
    var temp = tg.filter(function (r) { return r[7] === 1; }), ctx = E.ctx === 'u50' || !temp.length ? 'u50' : 't';
    var filasCtx = ctx === 't' ? temp : tg, sp = U.splits(filasCtx, s.L), hoy = U.contextoHoy(g, A.partidoDe(g.gid)), L = A.fL(s.L);
    var filas = sp.filas.map(function (f) {
      var chica = f.n < 5, aplica = !!hoy[f.id];
      var nombre = f.id === 'todos' ? (ctx === 't' ? 'Toda la temporada' : 'Últimos ' + tg.length) : f.nombre;
      if (f.id === 'minutos' && sp.mediana != null) nombre += ' (≥ ' + Math.round(0.85 * sp.mediana) + ' min)';
      return '<tr class="ctx-' + f.id + (aplica ? ' hoy' : '') + (chica ? ' chica' : '') + '"><th scope="row">' + A.esc(nombre) +
        (aplica ? ' <span class="hoy-tag">hoy</span>' : '') + (chica ? ' <small class="ctx-chica">muestra chica</small>' : '') + '</th>' +
        '<td class="ctx-n"><b>' + f.n + '</b></td><td>' + (f.prom == null ? '—' : A.fL(Math.round(f.prom * 10) / 10)) + '</td>' +
        '<td>' + (f.n ? '<b>' + A.fP(f.sup) + '</b> <small>' + f.k + '/' + f.n + '</small>' : '—') + '</td></tr>';
    }).join('');
    return '<section class="jsec jsec-ctx contexto" aria-labelledby="h-j-ctx"><div class="jsec-cab"><h3 id="h-j-ctx">Contexto</h3>' +
      '<div class="seg-v" role="group" aria-label="Partidos del contexto">' +
        '<button type="button" data-ctx="t" data-f="ctx-t" aria-pressed="' + (ctx === 't') + '"' + (temp.length ? '' : ' disabled') + '>Temporada</button>' +
        '<button type="button" data-ctx="u50" data-f="ctx-u50" aria-pressed="' + (ctx === 'u50') + '">Últ. 50</button></div></div>' +
      resumen(temp.length ? temp.map(function (r) { return r[0]; }) : tg.map(function (r) { return r[0]; }), temp.length ? 'Temporada' : 'Últimos partidos') +
      '<p class="ctx-tit">' + (ctx === 't' ? 'Esta temporada' : 'Últimos ' + tg.length + ' partidos (incluye la temporada pasada)') + ' con la línea <b>' + L + '</b></p>' +
      '<div class="tabla-x"><table><thead><tr><th scope="col">Situación</th><th scope="col"><abbr title="Partidos jugados">PJ</abbr></th><th scope="col">Prom.</th><th scope="col">Superó ' + L + '</th></tr></thead><tbody>' + filas + '</tbody></table></div>' +
      '<p class="nota">Es contexto, no una predicción: con pocos partidos (PJ) el porcentaje cambia mucho por azar. «Hoy» marca las situaciones de este partido.</p></section>';
  }
  function alertas(g, s) {
    var tags = A.etiquetasHtml(g, s), p = A.partidoDe(g.gid);
    return '<section class="jsec jsec-al" aria-labelledby="h-j-al"><div class="jsec-cab"><h3 id="h-j-al">Alertas y lesiones</h3></div>' +
      A.avisoPataLes(g) +                                          // el reporte oficial de la NBA lo da como baja, dudoso o cuestionable
      (tags ? '<div class="jtags">' + tags + '</div>' : '<p class="nota">Sin alertas para esta línea.</p>') +
      (p ? A.lesiones(p) : '') + '</section>';
  }

  // ------------------------------------------------------------------ «Tus apuestas con este jugador» (de Mis apuestas, en este navegador)
  var ETQ_APU = { ganada: 'Ganada', perdida: 'Perdida', anulada: 'Anulada', abierta: 'Abierta', sincalificar: 'Sin calificar' };
  var ICO_APU = { ganada: '✓', perdida: '✗', anulada: '–', abierta: '…', sincalificar: '–' };
  var APU_FILAS = 20;
  var plural = function (n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); };
  /* Sus patas en tus apuestas (calificadas con los resultados de cada día): fecha, mercado y línea, cuota, resultado y un resumen.
     Sin ninguna apuesta registrada no se muestra nada; con apuestas pero sin este jugador, una línea. Es del jugador (no cambia al elegir mercado o línea). */
  function pintarApuestas() {
    var cont = $('#j-apuestas'); if (!cont || E.id == null || !E.g || !root.NbaApuestas || !root.NbaApuestas.historialDe) return;
    var r = root.NbaApuestas.historialDe(E.id, E.g.j, pintarApuestas), h = r.h, esc = A.esc;
    if (!r.total) { cont.innerHTML = ''; return; }
    var cab = '<section class="jsec jsec-apu" aria-labelledby="h-j-apu"><div class="jsec-cab"><h3 id="h-j-apu">Tus apuestas con este jugador</h3>';
    if (!h.n) { cont.innerHTML = cab + '</div><p class="nota">Todavía no apostaste con este jugador.</p></section>'; return; }
    var partes = [plural(h.n, 'pata', 'patas')];
    if (h.ganadas) partes.push(plural(h.ganadas, 'ganada', 'ganadas')); if (h.perdidas) partes.push(plural(h.perdidas, 'perdida', 'perdidas'));
    if (h.anuladas) partes.push(plural(h.anuladas, 'anulada', 'anuladas')); if (h.abiertas) partes.push(plural(h.abiertas, 'abierta', 'abiertas'));
    if (h.sinCalificar) partes.push(plural(h.sinCalificar, 'sin calificar', 'sin calificar'));
    var filas = h.patas.slice(0, APU_FILAS).map(function (p) {
      var hizo = (p.estado === 'ganada' || p.estado === 'perdida') && p.v != null ? '<small>hizo ' + esc(A.fL(p.v)) + '</small>' : '';
      return '<tr><th scope="row">' + esc(A.diaMes(p.fecha)) + '</th>' +
        '<td class="apu-j-l">' + esc(A.LADO[p.lado] || 'Más de') + ' ' + esc(A.fL(p.L)) + ' ' + esc(A.lectura(p)) + (p.per ? ' (' + esc(p.per) + ')' : '') + '</td>' +
        '<td class="apu-j-cu">' + (p.cu ? esc(A.fC(p.cu)) : '—') + '</td>' +
        '<td><span class="apu-j-r ' + p.estado + '"><span class="res-ico ' + p.estado + '" aria-hidden="true">' + ICO_APU[p.estado] + '</span><span>' + ETQ_APU[p.estado] + hizo + '</span></span></td></tr>';
    }).join('');
    cont.innerHTML = cab + '<span class="mut">Mis apuestas · este navegador</span></div>' +
      '<p class="apu-j-res"><span>' + esc(partes.join(' · ')) + '</span> <span class="apu-j-ac">' + (h.pct == null ? 'Todavía sin patas resueltas' : 'Acierto <b>' + esc(A.fP(h.pct)) + '</b> (' + h.ganadas + ' de ' + h.resueltas + ')') + '</span></p>' +
      (h.chica && h.resueltas ? '<p class="pc-aviso pc-aviso-corto">Muestra chica: ' + plural(h.resueltas, 'pata resuelta', 'patas resueltas') + ' (menos de ' + root.Calificar.MUESTRA_HISTORIAL + '). El porcentaje cambia mucho por azar: tomalo como referencia.</p>' : '') +
      '<div class="tabla-x"><table class="jtabla apu-j"><caption class="sr-only">Patas de ' + esc(E.g.j) + ' en tus apuestas, de la más nueva a la más vieja</caption>' +
      '<thead><tr><th scope="col">Fecha</th><th scope="col">Mercado y línea</th><th scope="col">Cuota</th><th scope="col">Resultado</th></tr></thead><tbody>' + filas + '</tbody></table></div>' +
      '<div class="apu-j-pie"><p class="nota">' + (r.cargando ? 'Buscando resultados… ' : '') + (h.n > APU_FILAS ? 'Mostrando las ' + APU_FILAS + ' más recientes. ' : '') +
        'Solo cuenta lo que registraste en este navegador. <a href="#/apuestas">Ver Mis apuestas ›</a></p></div></section>';
  }

  // ------------------------------------------------------------------ líneas del partido con barra (v0.15; antes «líneas cercanas», v0.12)
  /* Un solo cuadro con una barra deslizable: recorre todas las líneas desde 20 por debajo hasta 20 por encima de la línea principal del partido
     (tengan o no cuota de Betano) y muestra, para la línea elegida con la barra, cuántas veces la superó: primero y más grande la temporada, después
     L20, L10 y L5, y la tira de los últimos 10 partidos. Las cuentas salen de NbaUtil.lineasCercanas / filaLinea (puras, con prueba en Node).
     Sin cuota no hay probabilidad del modelo ni ventaja ni semáforo: esas líneas muestran solo historial y no se pueden agregar a la combinada.
     LC recuerda la línea de la barra al repintar; vuelve a la elegida arriba cuando esa cambia, y se borra al cambiar de jugador o mercado. */
  var LC_RANGO = 20, LC_ORDEN = ['t', 'l20', 'l10', 'l5'];
  var LC = { clave: '', L: null, sel: null, res: null };
  /* Registro para las cuentas: el de tg.json si ya llegó; si no (cargando, falló o el mercado no lo trae), vale lo que haya (últimos 10). */
  var registroLC = function (g) { return estadoTg(g) === 'listo' && conTg(g) ? tgDe(g) : null; };
  function celdaLC(v, x, f) {
    var nota = x.sin ? '' : x.chica ? 'muestra chica' : x.corta ? 'solo ' + x.n + ' PJ' : '';
    return '<li class="lc-hit lc-hit-' + v.id + ' hit-' + U.nivelAcierto(x.p) + '"><span class="lc-hit-v">' + (v.id === 't' ? 'Temporada' : v.corto) + '</span><b>' + (x.p == null ? '—' : A.fP(x.p)) + '</b>' +
      '<small>' + (x.n ? x.k + '/' + x.n : x.sin && f.fuente !== 'registro' ? 'sin dato' : 'sin PJ') + '</small>' + (nota ? '<em class="lc-hit-n">' + nota + '</em>' : '') +
      '<span class="sr-only"> ' + v.largo + (x.sin ? ': sin datos' : x.delScript ? ' (dato publicado, sin detalle por partido)' : '') + (nota ? ', ' + nota : '') + '</span></li>';
  }
  function tiraLC(g, f) {
    if (!f.tira.length) return '<p class="lc-sinpj">Sin partidos para mostrar.</p>';
    var lect = A.lectura(g), L = A.fL(f.L);
    return '<ol class="lc-tira" aria-label="Últimos ' + f.tira.length + ' partidos con la línea ' + L + ', del más viejo al más nuevo">' + f.tira.map(function (x) {
      var cual = x.res === 'si' ? 'ok' : x.res === 'igual' ? 'ig' : 'no';
      var quien = (x.fecha ? A.diaMes(x.fecha) : '') + (x.rival ? (x.fecha ? ', ' : '') + (x.local === false ? '@ ' : 'vs ') + x.rival : '');
      var txt = (quien ? quien + ': ' : '') + A.fL(x.v) + ' ' + lect + ' · ' + (x.res === 'si' ? 'superó' : x.res === 'igual' ? 'igualó la línea (apuesta anulada)' : 'no superó') + ' ' + L + (x.previa ? ' (temporada pasada)' : '');
      return '<li class="lc-p ' + cual + (x.previa ? ' prev' : '') + '" title="' + A.esc(txt) + '"><span class="lc-p-s" aria-hidden="true">' + (cual === 'ok' ? '✓' : cual === 'ig' ? '=' : '✗') + '</span>' +
        '<span class="lc-p-v" aria-hidden="true">' + A.fL(x.v) + '</span><span class="sr-only">' + A.esc(txt) + '</span></li>';
    }).join('') + '</ol>';
  }
  /* Cabecera de la línea de la barra: «Más de 22,5», marcas y cuota (o «Sin cuota»). */
  function cabLC(f) {
    var s = f.paso;
    return '<p class="lc-l">Más de <b>' + A.fL(f.L) + '</b></p>' + (f.principal ? '<span class="ins ins-casa">Betano</span>' : '') +
      (f.L === E.L ? '<span class="ins lc-ins-sel">Elegida</span>' : '') + (s ? A.pillsCuota(s, false) : '<span class="lc-nocuota">Sin cuota</span>');
  }
  /* Detalle de la línea de la barra: acierto (temporada primero y destacada, después L20, L10 y L5), tira de los últimos 10, modelo y botón de agregar. */
  function detLC(g, f) {
    var t = A.legDe(g), activo = !!t && t.lado === 'mas' && t.L === f.L, bloq = !!A.estadoDe(g.gid) && !activo, s = f.paso, c = s ? A.color(s.c) : '';
    var mod = s ? '<p class="lc-mod">Modelo <b>' + A.fP(s.p) + '</b> · ventaja <b class="' + A.claseSigno(s.edge) + '">' + U.fEdge(s.edge) + '</b> <span class="sem-txt"><span class="dot ' + c + '" aria-hidden="true"></span>' + c + '</span></p>'
      : '<p class="lc-mod lc-solo"><b>Solo historial</b> · no se puede apostar: Betano no la publica.</p>';
    var acc = !s ? ''
      : '<div class="lc-acc"><button type="button" class="btn lc-add' + (activo ? ' en-ticket' : '') + '" data-l="' + f.L + '" data-f="lc-add" aria-pressed="' + activo + '"' + (bloq ? ' disabled' : '') + '>' +
        (activo ? '✓ En tu combinada' : bloq ? 'Partido empezado' : '+ Agregar a la combinada') + '<span class="sr-only"> más de ' + A.fL(f.L) + '</span></button></div>';
    var vs = LC_ORDEN.map(function (id) { return U.VENTANAS.find(function (v) { return v.id === id; }); }).filter(function (v) { return v && f.tasas[v.id]; });
    return '<ul class="lc-hits" aria-label="Acierto de más de ' + A.fL(f.L) + '">' + vs.map(function (v) { return celdaLC(v, f.tasas[v.id], f); }).join('') + '</ul>' +
      tiraLC(g, f) + mod + acc;
  }
  /* Pista de la barra: cada línea con cuota de Betano se pinta con su semáforo; las demás (solo historial), apagadas. */
  function pistaLC(filas) {
    var n = filas.length; if (n < 2) return 'var(--panel3)';
    return 'linear-gradient(to right, ' + filas.map(function (f, j) {
      var a = j === 0 ? 0 : (j - 0.5) / (n - 1) * 100, b = j === n - 1 ? 100 : (j + 0.5) / (n - 1) * 100;
      return (f.paso ? 'color-mix(in srgb, var(--' + A.color(f.paso.c) + ') 75%, var(--panel3))' : 'var(--panel3)') + ' ' + a.toFixed(2) + '% ' + b.toFixed(2) + '%';
    }).join(', ') + ')';
  }
  var txtValorLC = function (f) { return 'Más de ' + A.fL(f.L) + (f.cuota != null ? ', cuota ' + A.fC(f.cuota) : ', sin cuota'); };
  var indiceLC = function (filas, L) {
    var m = 0; filas.forEach(function (f, i) { if (Math.abs(f.L - L) < Math.abs(filas[m].L - L)) m = i; }); return m;
  };
  /* Avisos de honestidad sobre la muestra, según de dónde salen los partidos. */
  function avisosLC(res, error) {
    var out = [];
    if (res.fuente === 'ninguna') out.push('Este mercado no trae partidos anteriores: no hay historial para estas líneas.');
    else if (res.fuente === 'ult') out.push(error ? 'Sin el historial completo, las cuentas usan solo los últimos 10 partidos.' :
      'Este mercado solo guarda los últimos 10 partidos: L20 y Temporada aparecen solo en las líneas con cuota (con lo que publica el script).');
    else if (res.partidos < 20) out.push('El registro tiene solo ' + res.partidos + ' partidos: L20 y Temporada cubren menos de lo que dicen.');
    if (res.fuente !== 'ninguna' && res.chica) out.push('Muestra chica (' + res.partidos + (res.partidos === 1 ? ' partido' : ' partidos') + '): el porcentaje cambia mucho por azar.');
    return out.map(function (t) { return '<p class="lc-aviso">' + A.esc(t) + '</p>'; }).join('');
  }
  function lineasCercanasHtml(g, s) {
    if (LC.clave !== U.gkey(g)) LC = { clave: U.gkey(g), L: null, sel: null, res: null };
    if (LC.sel !== s.L) { LC.sel = s.L; LC.L = s.L; }                       // se eligió otra línea arriba: la barra la sigue
    var est = estadoTg(g), cab = '<div class="jsec-cab"><h3 id="h-j-lc">Líneas del partido</h3><span class="mut">deslizá la barra para cambiar la línea</span></div>';
    var abre = '<section class="jsec jsec-lc" aria-labelledby="h-j-lc" id="j-lc">' + cab;
    if (est === 'carga') return abre + '<div aria-busy="true"><span class="sr-only">Cargando las líneas…</span><div class="skel-card" aria-hidden="true"><i class="skel w30"></i><i class="skel w70 alto"></i></div></div></section>';
    var centro = U.leerLinea(g.L).ok ? g.L : s.L, n = Math.round(LC_RANGO / U.pasoLineas(g));
    var res = U.lineasCercanas(g, registroLC(g), { L: centro, abajo: n, arriba: n });
    if (!res || !res.filas.length) return '';
    LC.res = res;
    var filas = res.filas, i = indiceLC(filas, LC.L), f = filas[i], error = est === 'error', sc = f.paso ? A.color(f.paso.c) : '';
    var aviso = error ? '<div class="lc-aviso lc-aviso-error">No pude cargar el historial partido a partido (' + A.esc(E.tgError || 'el archivo no trae a este jugador') + '). ' +
      '<button type="button" class="btn" data-f="tg-reintentar" data-tg-reintentar>Reintentar</button></div>' : '';
    var conCuota = filas.filter(function (x) { return x.paso; }).length;
    return abre + aviso +
      '<div class="lc-panel' + (f.paso ? ' c-' + sc : ' lc-sin') + '" id="lc-panel">' +
        '<div class="lc-cab" id="lc-cab">' + cabLC(f) + '</div>' +
        '<div class="lc-mando">' +
          '<button type="button" class="cx-b lc-paso" data-lc-paso="-1" data-f="lc-menos" aria-label="Bajar la línea"' + (i <= 0 ? ' disabled' : '') + '>−</button>' +
          '<input type="range" class="cx-barra lc-barra" id="lc-barra" data-f="lc-barra" min="0" max="' + (filas.length - 1) + '" step="1" value="' + i + '" style="--pista:' + pistaLC(filas) + '"' +
            ' aria-label="Línea" aria-valuetext="' + A.esc(txtValorLC(f)) + '"' + (filas.length < 2 ? ' disabled' : '') + '>' +
          '<button type="button" class="cx-b lc-paso" data-lc-paso="1" data-f="lc-mas" aria-label="Subir la línea"' + (i >= filas.length - 1 ? ' disabled' : '') + '>+</button>' +
        '</div>' +
        '<p class="lc-pie"><span>' + A.fL(filas[0].L) + '</span><span class="lc-pie-c">' + (conCuota ? 'En color: las ' + conCuota + ' con cuota de Betano' : 'Ninguna con cuota de Betano') + '</span><span>' + A.fL(filas[filas.length - 1].L) + '</span></p>' +
        '<div class="lc-det" id="lc-det" aria-live="polite">' + detLC(g, f) + '</div>' +
      '</div>' +
      avisosLC(res, error) +
      '<p class="lc-ley"><span aria-hidden="true">✓</span> superó la línea · <span aria-hidden="true">✗</span> no la superó · <span aria-hidden="true">=</span> igualó (con línea entera la apuesta se anula)' +
        ' · de izquierda a derecha, del partido más viejo al más nuevo. Sin cuota es solo historial: no hay probabilidad del modelo y no se puede agregar a la combinada.</p></section>';
  }
  function insertarLineasCercanas(cont, g, s) {
    var html = lineasCercanasHtml(g, s); if (!html) return;
    var tmp = document.createElement('div'); tmp.innerHTML = html;
    var nodo = tmp.firstChild, sel = cont.querySelector('.jsel');
    if (sel) sel.after(nodo); else cont.insertBefore(nodo, cont.firstChild);
  }
  /* La barra se movió al lugar i: se repinta solo la cabecera y el detalle (la barra no se toca, así no se corta el arrastre). */
  function moverLC(i) {
    var g = E.g, res = LC.res, barra = $('#lc-barra'), panel = $('#lc-panel'); if (!g || !res || !barra || !panel) return;
    i = Math.max(0, Math.min(res.filas.length - 1, i));
    var f = res.filas[i]; LC.L = f.L;
    if (+barra.value !== i) barra.value = i;
    barra.setAttribute('aria-valuetext', txtValorLC(f));
    panel.className = 'lc-panel' + (f.paso ? ' c-' + A.color(f.paso.c) : ' lc-sin');
    $('#lc-cab').innerHTML = cabLC(f); $('#lc-det').innerHTML = detLC(g, f);
    var bs = panel.querySelectorAll('.lc-paso'); if (bs[0]) bs[0].disabled = i <= 0; if (bs[1]) bs[1].disabled = i >= res.filas.length - 1;
  }
  function initLineasCercanas(c) {
    c.addEventListener('input', function (e) { if (e.target.id === 'lc-barra') moverLC(+e.target.value); });
    c.addEventListener('click', function (e) {
      var p = e.target.closest && e.target.closest('.lc-paso');
      if (p) { var barra = $('#lc-barra'); if (barra && !p.disabled) moverLC(+barra.value + (+p.dataset.lcPaso)); return; }
      var b = e.target.closest && e.target.closest('.lc-add'); if (!b || !E.g) return;
      if (!b.disabled) A.alternar(E.g, +b.dataset.l, 'mas');
    });
  }

  // ------------------------------------------------------------------ eventos
  function clic(e) {
    var t = e.target;
    var v = t.closest('[data-volver]');
    if (v) { if (A.S.saltos > 0) { e.preventDefault(); history.back(); } return; }
    if (!E.g) return;
    if (t.closest('[data-tg-reintentar]')) {
      if (E.tg !== 'carga') { var rb = t.closest('[data-tg-reintentar]'); rb.setAttribute('aria-disabled', 'true'); rb.textContent = 'Reintentando…'; pedirTg(); }
      return;
    }
    var mk = t.closest('[data-mk]');
    if (mk) {
      var g = E.gs.find(function (x) { return U.gkey(x) === mk.dataset.mk; });
      if (g && g !== E.g) { E.g = g; E.L = U.lineaInicial(g, null); E.vent = null; E.barra = null; pedirTg(); marcarPestana(); pintarMercado(); sincronizarUrl(); A.anunciar('Mercado: ' + (g.mn || g.m) + '.'); }
      return;
    }
    var ch = t.closest('.lchip[data-l]'); if (ch) { elegirLinea(+ch.dataset.l); return; }
    var add = t.closest('.add, .jsel-add');
    if (add) { if (!add.disabled) A.alternar(E.g, +add.dataset.l, add.dataset.add); return; }
    var sl = t.closest('[data-sel-l]'); if (sl) { elegirLinea(+sl.dataset.selL); return; }
    var fila = t.closest('tr[data-fila-l]'); if (fila && !t.closest('button, a, input, label')) { elegirLinea(+fila.dataset.filaL); return; }
    var vb = t.closest('button[data-vent]');
    if (vb) { E.vent = vb.dataset.vent; E.barra = null; repintarGrafico(true); return; }
    var cx = t.closest('button[data-ctx]');
    if (cx) { E.ctx = cx.dataset.ctx; var sc = $('#jugador .contexto'); if (sc) { var tmp = document.createElement('div'); tmp.innerHTML = contexto(E.g, pasoDe(E.g, E.L)); sc.replaceWith(tmp.firstChild); A.enfocar($('#jugador [data-f="ctx-' + E.ctx + '"]')); } return; }
    var b = t.closest('.gb[data-i]');
    if (b) {
      E.barra = +b.dataset.i === E.barra ? null : +b.dataset.i;
      document.querySelectorAll('#jugador .gb').forEach(function (x) {
        var on = +x.dataset.i === E.barra; x.classList.toggle('sel', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
        x.tabIndex = +x.dataset.i === +b.dataset.i ? 0 : -1;
      });
      var s = pasoDe(E.g, E.L), d = $('#jugador .graf-det'), todas = filasGrafico(E.g);
      var filas = conTg(E.g) ? U.filasVentana(tgDe(E.g), E.vent) : todas.slice(Math.max(0, todas.length - (E.vent === 'l5' ? 5 : 10)));
      if (d) d.innerHTML = detalleBarra(filas, s.L, A.lectura(E.g));
    }
  }
  /* Flechas, Inicio y Fin entre las barras del gráfico (un solo botón está en el orden de Tab). */
  function teclaBarra(e) {
    var b = e.target.closest && e.target.closest('.gb'); if (!b) return;
    var k = e.key; if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
    var bs = Array.prototype.slice.call(document.querySelectorAll('#jugador .gb')), i = bs.indexOf(b);
    var j = k === 'Home' ? 0 : k === 'End' ? bs.length - 1 : Math.max(0, Math.min(bs.length - 1, i + (k === 'ArrowRight' ? 1 : -1)));
    e.preventDefault(); bs[i].tabIndex = -1; bs[j].tabIndex = 0; bs[j].focus();
  }
  /* Solo el gráfico (cambio de ventana): lo más reciente queda a la vista. */
  function repintarGrafico(enfocar) {
    var sec = $('#j-graf'); if (!sec) return;
    sec.innerHTML = grafico(E.g, pasoDe(E.g, E.L));
    var sc = $('#jugador .graf-scroll'); if (sc) sc.scrollLeft = sc.scrollWidth;
    if (enfocar) A.enfocar($('#jugador [data-vent="' + E.vent + '"]'));
  }

  root.NbaJugador = { init: init, abrir: abrir, refrescar: refrescar };
})(typeof window !== 'undefined' ? window : globalThis);
