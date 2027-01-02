/* NBA Semáforo — pantalla «Seguimiento» (#/seguimiento) y sección «Las 5 de hoy» del inicio.
   Lee data/seguimiento.json (lo escribe scripts/seguimiento.py): las apuestas ficticias de cada día, fijas desde antes del primer partido,
   en tres tableros con su banco de 100 unidades. Las cuentas, la validación del archivo y los formatos son de docs/seguimiento.js
   (window.Seguimiento, funciones puras con pruebas); acá solo se pinta. Si el archivo no está, no se entiende o no hay red, la pantalla
   muestra el estado vacío y el inicio arma «Las 5 de hoy» con los datos del día, como provisorias: nunca un cartel de error.
   Todo texto que viene del archivo pasa por A.esc(). */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  var A = null, Sg = null;
  var CLAVE = 'nba_semaforo_seg_v1';                 // tablero elegido
  var PAGINA = 7;                                    // días que se muestran de entrada (y cuántos suma «Ver más días»)
  var CADA = +root.__segMs > 0 ? +root.__segMs : 5 * 60e3;   // al volver a la pantalla, el archivo se vuelve a pedir si pasaron 5 minutos (las pruebas lo acortan)
  var E = { doc: null, resuelto: false, pedido: 0, enCurso: null, tablero: 'simples', dias: PAGINA, pintada: false, geo: null, hoy: null };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var ICONO = { ganada: '✓', perdida: '✗', anulada: '–' };
  var ETQ = { ganada: 'Ganada', perdida: 'Perdida', anulada: 'Anulada' };
  var ESTADO_DIA = { pendiente: ['Pendiente', 'Ninguna apuesta de este día tiene resultado todavía.'], parcial: ['Parcial', 'Algunas apuestas ya tienen resultado y otras siguen pendientes.'],
    cerrado: ['Cerrado', 'Todas las apuestas de este día tienen resultado.'] };

  // ------------------------------------------------------------------ carga
  /* data/seguimiento.json: la primera vez, el pedido que index.html ya largó (window.__seg). 404, JSON roto, sin red o un archivo que no es
     un seguimiento → null. Si una lectura posterior falla (sin red, error del servidor, JSON roto), queda lo que ya se había leído; si el
     archivo ya no está (404), la pantalla vuelve al estado vacío. */
  function pedir() {
    if (E.enCurso) return E.enCurso;
    var p = root.__seg || fetch('data/seguimiento.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : r.status === 404 ? null : undefined; });   // un 5xx pasajero no vacía la pantalla
    root.__seg = null;
    E.enCurso = Promise.resolve(p).then(function (d) { return d; }, function () { return undefined; }).then(function (d) {
      var doc = null, antes = firma(E.doc), primera = !E.resuelto;
      try { doc = Sg.leer(d); } catch (e) { doc = null; }
      E.enCurso = null; E.pedido = Date.now();
      if (doc || !E.resuelto || d === null) E.doc = doc;                     // d === null: el archivo ya no está; undefined: falló la red (queda el anterior)
      E.resuelto = true;
      if (primera || firma(E.doc) !== antes) E.pintada = false;              // si llegó lo mismo, la pantalla queda como está (con lo desplegado y el día marcado)
    });
    return E.enCurso;
  }
  /* Lo que distingue una versión del archivo de otra (para no rearmar la pantalla si no cambió nada): todo su contenido menos «generado_en»,
     que el script reescribe en cada corrida aunque no haya cambiado ninguna apuesta. */
  function firma(doc) {
    if (!doc) return '';
    try { return JSON.stringify(doc, function (k, v) { return k === 'generado_en' ? undefined : v; }); } catch (e) { return String(Date.now()); }
  }
  function alLlegar() { pintarHoy(); if (A.S.vista === 'seguimiento' && !E.pintada) pintar(); }

  function init(app) {
    A = app; Sg = root.Seguimiento;
    if (!Sg || !Sg.leer) {                                                   // seguimiento.js no cargó: se dice, en vez de dejar el esqueleto para siempre
      Sg = null;
      var c0 = $('#seguimiento');
      if (c0) c0.innerHTML = '<div class="vacio sg-vacio" role="status"><p><b>No se pudo cargar el seguimiento.</b> Faltó una parte de la página (suele ser un corte de conexión): recargala para volver a intentar.</p>' +
        '<p class="nota">El resto de la página funciona igual.</p></div>';
      return;
    }
    E.tablero = Sg.leerTableroElegido(A.leer(CLAVE, null));
    var cont = $('#seguimiento');
    if (cont) {
      cont.addEventListener('click', function (e) {
        var b = e.target.closest('[data-sg-t]'); if (b) { elegir(b); return; }
        if (e.target.closest('[data-sg-mas]')) verMas();
      });
      cont.addEventListener('keydown', teclasTablero);
      cont.addEventListener('input', function (e) { if (e.target.id === 'sg-rango') marcar(+e.target.value); });
      cont.addEventListener('focusout', function (e) { if (e.target.id === 'sg-rango' && E.geo) marcar(E.geo.puntos.length - 1, true); });   // al salir del gráfico vuelve al último día
      cont.addEventListener('pointermove', alPuntero);
      cont.addEventListener('pointerdown', alPuntero);
      /* Solo el mouse «se va» del gráfico: con el dedo o el lápiz, pointerleave llega al levantarlo, y el día que se tocó tiene que quedar marcado. */
      cont.addEventListener('pointerleave', function (e) {                // no burbujea: se escucha en captura
        if (e.pointerType !== 'mouse') return;
        if (e.target.id === 'sg-area' && E.geo && document.activeElement !== $('#sg-rango')) marcar(E.geo.puntos.length - 1, true);
      }, true);
    }
    var lista = $('#hoy5-lista');
    if (lista) lista.addEventListener('click', function (e) {
      var b = e.target.closest('.add'), li = b && b.closest('[data-i]'), x = li && E.hoy ? E.hoy.filas[+li.dataset.i] : null;
      if (!x || b.disabled) return;
      var g = grupoDe(x); if (g) A.alternar(g, x.L, x.lado);              // suma la línea con la cuota de HOY (la que se puede apostar)
    });
    pedir().then(alLlegar);
  }

  /* Al entrar a la pantalla (app.js → preparar). */
  function abrir() {
    if (!A || !Sg) return;
    if (E.resuelto && !E.enCurso && Date.now() - E.pedido > CADA) pedir().then(alLlegar);
    if (!E.pintada) pintar();
  }

  // ------------------------------------------------------------------ piezas comunes
  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  var plural = function (n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); };
  /* «Menos de <b>1,5</b> robos» (el mercado, con el mismo diccionario que el resto de la página). */
  function htmlApuesta(x) { return A.esc(A.LADO[x.lado] || 'Más de') + ' <b>' + A.fL(x.L) + '</b> ' + A.esc(A.lectura(x) || x.m); }
  function txtApuesta(x) { return x.j + ' ' + (A.LADO[x.lado] || 'Más de').toLowerCase() + ' ' + A.fL(x.L) + ' ' + (A.lectura(x) || x.m); }
  var diasEspera = function () { return (E.doc && E.doc.dias_espera) || Sg.DIAS_ESPERA; };
  /* Lo que hizo el jugador: «hizo 1», «no jugó», «hizo 2 (empate)», «sin resultado a los 7 días» (el dato nunca llegó y la apuesta se anuló;
     en una pata, que no lleva el cartel «Anulada» al lado, se dice entero: «sin resultado a los 7 días: anulada»); '' si sigue pendiente. */
  function txtHizo(x, pata) {
    if (!x.res) return '';
    if (x.res === 'anulada') return x.vencida ? 'sin resultado a los ' + diasEspera() + ' días' + (pata ? ': anulada' : '') : x.valor == null ? 'no jugó' : 'hizo ' + A.fL(x.valor) + ' (empate)';
    return x.valor == null ? '' : 'hizo ' + A.fL(x.valor);
  }
  /* Resultado con texto y signo, no solo con color. */
  function insignia(res) {
    var r = ETQ[res] ? res : 'pendiente';
    return '<span class="estado-apu ' + r + '"><span aria-hidden="true">' + (ICONO[r] || '…') + ' </span>' + (ETQ[r] || 'Pendiente') + '</span>';
  }
  function icono(res) {
    var r = ETQ[res] ? res : 'pendiente';
    return '<span class="res-ico ' + r + '" aria-hidden="true">' + (ICONO[r] || '…') + '</span><span class="sr-only">' + (ETQ[r] || 'Pendiente') + ': </span>';
  }
  var quien = function (x) { return A.lnkJug(x.id, x.m, null, x.L, x.j); };
  var donde = function (x) { var t = [x.eq, x.partido].filter(Boolean).join(' · '); return t ? ' <span class="mut sg-donde">' + A.esc(t) + '</span>' : ''; };
  /* Mientras la muestra no alcanza, los números del resumen van sin color (con su signo): todavía no prueban nada. */
  var claseNum = function (x, alcanza) { return !alcanza || !esN(x) ? '' : x > 0.0005 ? ' pos' : x < -0.0005 ? ' neg' : ''; };

  // ------------------------------------------------------------------ pantalla
  function htmlIntro(doc) {
    var desde = (doc && doc.desde) || Sg.DESDE;
    return '<p class="sg-intro">Son <b>apuestas ficticias</b>: cada día, antes del primer partido, quedan fijas las que elige la página y acá se anota cómo salieron, ' +
      'para medir con plata de mentira si lo que muestra sirve. El registro empieza el <b>' + A.esc(Sg.fechaCorta(desde, true)) + '</b> y solo cuenta de ahí en adelante. ' +
      'Los stakes van en <b>unidades</b> (u) y cada tablero arranca con un banco de <b>' + Sg.fU((doc && doc.banco_inicial) || Sg.BANCO) + '</b>.</p>' +
      (doc && doc.ejemplo ? '<p class="res-honesto sg-ejemplo" role="note"><b>Datos de ejemplo.</b> Este archivo es una muestra armada con días anteriores para probar la pantalla: no es el registro real.</p>' : '') +
      htmlComo(doc);
  }
  function htmlComo(doc) {
    var R = Sg.RECONSTRUIDO, ve = Sg.STAKE_VE, mn = Sg.MENOS, db = Sg.DOBLES, so = Sg.SONADORA, espera = (doc && doc.dias_espera) || Sg.DIAS_ESPERA;
    var pct = function (x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 100)) + '%'; };     // los umbrales son enteros (+1%, −2%, +10%)
    var recon = function (rot, x) { return '<li><b>' + rot + '</b>: ' + x.ganadas + ' de ' + x.n + ' (' + Sg.fPct(x.ganadas / x.n) + ') a cuota media ' + A.fC(x.cuota_media) + '; hacía falta ' + Sg.fPct(x.equilibrio) +
      '. Rendimiento a apuesta fija ' + Sg.fPctS(x.roi) + (x.roi_ic[0] !== x.roi_ic[1] ? ' (entre ' + Sg.fPctS(x.roi_ic[0]) + ' y ' + Sg.fPctS(x.roi_ic[1]) + ')' : '') + '.</li>'; };
    return '<details class="ayuda-det sg-como"><summary>Cómo se eligen</summary><div class="sg-como-txt">' +
      '<h3>Qué líneas entran</h3><ul>' +
        '<li><b>Orientado al «más de»</b>: de cada jugador y mercado de un partido que no empezó, todas las líneas «más de» de la escalera con cuota de Betano de ' + A.fC(Sg.CUOTA_MIN) + ' o más (' + A.fC(Sg.CUOTA_SIMPLES) + ' en las simples).</li>' +
        '<li>El <b>«menos de»</b> entra solo si es <b>muy claro</b> (el modelo le da ' + pct(mn.p).slice(1) + ' o más) o <b>muy beneficioso</b> (valor esperado de ' + pct(mn.ve) + ' o más, con al menos ' + pct(mn.pmin).slice(1) + ' de probabilidad). ' +
          'Como mucho uno entre las 5 simples y uno en cada combinada.</li>' +
        '<li>No entran los mercados de un cuarto, los que el box score no permite corregir (tiros de dos, triples intentados) ni los jugadores con algún estado de lesión que no sea «Probable».</li></ul>' +
      '<h3>Simples</h3><ul>' +
        '<li>Las <b>' + Sg.N + '</b> de mayor probabilidad del modelo; si empatan, primero la que paga más. Una por jugador y, mientras alcance, una por partido (con menos de 5 partidos se permite una segunda y después una tercera).</li>' +
        '<li><b>Stake</b> según el valor esperado que les da el modelo (probabilidad × cuota − 1): ' + Sg.fU(ve[0].stake) + ' si es ' + pct(ve[0].desde) + ' o más, ' + Sg.fU(ve[1].stake) + ' si es ' + pct(ve[1].desde) + ' o más y 1\u00a0u si es menos.</li></ul>' +
      '<h3>Dobles</h3><p><b>' + db.n + ' combinadas de ' + db.patas + ' patas</b> con cuota total cercana a 2 o más (desde ' + A.fC(db.cuotaMin) + '), ' + Sg.fU(db.stake) + ' cada una: las parejas de partidos distintos con más probabilidad de salir, sin repetir jugadores entre ellas.</p>' +
      '<h3>Soñadora</h3><p><b>1 combinada</b> de cuota ' + A.fC(so.cuotaMin) + ' o más, ' + Sg.fU(so.stake) + ': la de más probabilidad entre las de ' + so.patasMin + ' a ' + so.patasMax + ' patas, una por partido (2 patas si hay solo dos partidos). ' +
        'No es la Soñadora de 7 patas de la pantalla Sugeridas.</p>' +
      '<p>Los tres tableros se siguen por separado y una misma línea puede estar en más de uno.</p>' +
      '<h3>Cómo se corrigen</h3><ul>' +
        '<li>«Más de» gana si el jugador supera la línea; «menos de», si queda por debajo. Con una línea entera, el empate <b>anula</b> la apuesta.</li>' +
        '<li>Si el jugador no juega, la apuesta se <b>anula</b>: se devuelve el stake y no cuenta como acierto ni como falla.</li>' +
        '<li>Una combinada pierde si pierde alguna pata. Una pata anulada sale de la cuenta y la <b>cuota se recalcula</b> con las demás; si se anulan todas, se devuelve el stake.</li>' +
        '<li>Hasta que el partido termina, la apuesta queda pendiente y no entra en ninguna cuenta. Si a los ' + espera + ' días sigue sin resultado (un partido suspendido o un dato que nunca llegó), se <b>anula</b>.</li></ul>' +
      '<h3>Qué es cada número</h3><ul>' +
        '<li><b>Neto</b>: una apuesta ganada deja stake × (cuota − 1); una perdida, −stake; una anulada, 0.</li>' +
        '<li><b>Rendimiento</b> = neto ÷ unidades apostadas en apuestas ganadas o perdidas. El «±» es su margen de error: se calcula por día (las apuestas de un mismo día comparten partidos y no son independientes), ' +
          'aparece recién desde el segundo día con apuestas cerradas y con pocos días es enorme.</li>' +
        '<li><b>Banco</b> = ' + Sg.fU(Sg.BANCO) + ' + neto acumulado. <b>Peor caída</b>: la mayor baja del banco desde su punto más alto.</li>' +
        '<li><b>Hace falta</b>: el acierto necesario para no perder a la cuota media de las apuestas (1 ÷ cuota media).</li></ul>' +
      '<h3>Qué habría pasado</h3><p>La misma regla reconstruida con ' + R.dias + ' días de historial (' + A.esc(Sg.fechaCorta(R.desde)) + ' al ' + A.esc(Sg.fechaCorta(R.hasta, true)) + '):</p><ul>' +
        recon('Simples', R.simples) + recon('Dobles', R.dobles) + recon('Soñadora', R.sonadora) + '</ul>' +
        '<p>Con cuota mínima de ' + A.fC(Sg.CUOTA_MIN) + ' en vez de ' + A.fC(Sg.CUOTA_SIMPLES) + ', las simples acertaban ' + R.simples140.ganadas + ' de ' + R.simples140.n + ' y rendían ' + Sg.fPctS(R.simples140.roi) + ': pedir más cuota hizo bajar el acierto más de lo que sube el pago. ' +
        '<b>Es una reconstrucción, no el registro</b>, y son pocas apuestas: los márgenes son enormes. Además solo usa las que se pudieron corregir (en vivo, alrededor de 1 de cada 10 se anula). Por eso el seguimiento solo cuenta de acá en adelante.</p>' +
      '</div></details>';
  }
  function htmlVacio(doc) {
    var desde = (doc && doc.desde) || Sg.DESDE;
    return '<div class="vacio sg-vacio"><p><b>El seguimiento empieza el ' + A.esc(Sg.fechaCorta(desde, true)) + '.</b> Las primeras apuestas aparecen después de la próxima actualización completa, antes de los partidos.</p>' +
      '<p class="nota">Cada día van a quedar fijas 5 simples, 3 dobles y 1 soñadora. Cuando terminen los partidos vas a ver acá cómo salió cada una y cómo va el banco de cada tablero.</p></div>';
  }
  function htmlTableros() {
    return '<div class="seg-v sg-tableros" id="sg-tableros" role="radiogroup" aria-label="Tablero">' + Sg.TABLEROS.map(function (t) {
      var on = t === E.tablero;
      return '<button type="button" role="radio" aria-checked="' + on + '" data-sg-t="' + t + '"' + (on ? '' : ' tabindex="-1"') + '>' + A.esc(Sg.NOMBRE_TABLERO[t]) + '</button>';
    }).join('') + '</div>';
  }

  /* Resumen del tablero: seis cifras y la nota de la muestra. */
  function htmlResumen(doc) {
    var t = doc.tableros[E.tablero], m = Sg.muestra(doc, E.tablero), hay = m.n > 0;
    var tile = function (rot, valor, sub, cls) { return '<div class="sg-tile"><dt>' + rot + '</dt><dd><b class="sg-num' + (cls || '') + '">' + valor + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</dd></div>'; };
    var otras = [];
    if (t.anuladas) otras.push(plural(t.anuladas, 'anulada', 'anuladas'));
    if (t.pendientes) otras.push(plural(t.pendientes, 'pendiente', 'pendientes'));
    var nota = !hay
      ? '<b>Todavía no hay apuestas cerradas.</b> Los números aparecen cuando terminen los primeros partidos. Hacen falta unas ' + m.min + ' apuestas cerradas para que el rendimiento diga algo.'
      : !m.alcanza
        ? '<b>Muestra chica: van ' + m.n + ' de ' + m.min + ' apuestas cerradas.</b> Con tan pocas, el resultado es sobre todo suerte: una racha buena o mala lo da vuelta. Por eso los números van sin color.' + (E.tablero === 'sonadora' ? ' Con una por día no se llega en una temporada: tomala como un juego, no como una medida.' : '')
        : '<b>Van ' + m.n + ' apuestas cerradas.</b> El rendimiento ya dice algo, pero sigue teniendo error' + (t.error != null ? ' (± ' + Sg.fPct(t.error) + ')' : '') + ': no es una promesa.';
    return '<section class="sg-resumen" aria-labelledby="h-sg-res"><h3 class="res-sub" id="h-sg-res">' + A.esc(Sg.NOMBRE_TABLERO[E.tablero]) + ': cómo va</h3>' +
      '<dl class="sg-tiles">' +
        tile('Banco', Sg.fU(t.banco), hay ? Sg.fUS(t.neto) + ' de neto' : 'sin movimientos', claseNum(t.neto, m.alcanza)) +
        tile('Rendimiento', Sg.fPctS(t.rendimiento), hay ? (t.error != null ? '± ' + Sg.fPct(t.error) + ' · ' : '') + Sg.fU(t.apostado) + ' apostadas' : 'neto ÷ apostado', claseNum(t.rendimiento, m.alcanza)) +
        tile('Acierto', Sg.fPct(t.acierto), t.equilibrio != null ? 'hace falta ' + Sg.fPct(t.equilibrio) + (t.cuota_media != null ? ' · cuota media ' + A.fC(t.cuota_media) : '') : 'de las ganadas o perdidas') +
        tile('Apuestas', '<span aria-hidden="true">' + t.ganadas + '–' + t.perdidas + '</span><span class="sr-only">' + plural(t.ganadas, 'ganada', 'ganadas') + ' y ' + plural(t.perdidas, 'perdida', 'perdidas') + '</span>',
          '<span aria-hidden="true">ganadas–perdidas</span>' + (otras.length ? '<span aria-hidden="true"> · </span><span class="sr-only">, </span>' + otras.join(' · ') : '')) +
        tile('Peor caída', hay && t.caida_max != null ? Sg.fU(t.caida_max) : '—', t.banco_min != null && hay ? 'el banco llegó a ' + Sg.fU(t.banco_min) : 'desde el punto más alto') +
        tile('Días', hay ? t.dias_positivos + ' de ' + t.dias : '—', 'en positivo') +
      '</dl><p class="' + (m.alcanza ? 'real-nota' : 'res-honesto') + ' sg-muestra" role="note">' + nota + '</p></section>';
  }

  /* Texto de un punto del gráfico: {valor: «95,44 u», resto: «Lun 28/12 · día +4,44 u», voz: para el lector de pantalla}. */
  function lecturaPunto(p) {
    if (p.inicio) return { valor: Sg.fU(p.banco), resto: 'Inicio', voz: 'Inicio: banco ' + Sg.fU(p.banco) };
    var dia = Sg.diaTexto(p.fecha, true);
    return { valor: Sg.fU(p.banco), resto: dia + (p.neto != null ? ' · día ' + Sg.fUS(p.neto) : ''), voz: Sg.diaTexto(p.fecha) + ': banco ' + Sg.fU(p.banco) + (p.neto != null ? ', neto del día ' + Sg.fUS(p.neto) : '') };
  }
  /* Evolución del banco: una línea (SVG estirado a lo ancho, con los rótulos en HTML para que se lean igual a 320 px que en escritorio),
     la línea de base de 100 u, lectura del día marcado (puntero, o flechas con el foco en el gráfico) y la misma serie como tabla. */
  function htmlGrafico(doc) {
    var s = Sg.serie(doc, E.tablero), g = Sg.grafico(s, doc.banco_inicial);
    E.geo = g;
    var cab = '<section class="res-card sg-banco" aria-labelledby="h-sg-banco"><h3 id="h-sg-banco">Evolución del banco</h3>';
    if (!g) return cab + '<p class="sg-graf-vacio">El gráfico aparece cuando haya al menos 2 días con resultados' + (s.length === 2 ? ' (va 1)' : '') + '.</p></section>';
    var pts = g.puntos, ult = pts[pts.length - 1], n = pts.length - 1, l = lecturaPunto(ult);
    var linea = pts.map(function (p) { return p.x + ',' + p.y; }).join(' ');
    var nombre = Sg.NOMBRE_TABLERO[E.tablero], minimo = pts.reduce(function (a, p) { return p.banco < a.banco ? p : a; }), maximo = pts.reduce(function (a, p) { return p.banco > a.banco ? p : a; });
    var desc = 'Empezó en ' + Sg.fU(g.base) + ' y después de ' + plural(n, 'día', 'días') + ' con resultados está en ' + Sg.fU(ult.banco) + '. Máximo ' + Sg.fU(maximo.banco) + (maximo.fecha ? ' (' + Sg.diaTexto(maximo.fecha, true) + ')' : '') +
      ', mínimo ' + Sg.fU(minimo.banco) + (minimo.fecha ? ' (' + Sg.diaTexto(minimo.fecha, true) + ')' : '') + '.';
    var medio = pts[Math.round(n / 2)];
    // el banco inicial siempre tiene su marca en el eje (resaltada): es la referencia de la línea punteada
    var marcas = g.marcas.some(function (m) { return m.v === g.base; }) ? g.marcas : g.marcas.concat([{ v: g.base, y: g.yBase }]);
    var rotX = function (p) { return p.inicio ? 'Inicio' : Sg.fechaCorta(p.fecha); };
    var filas = pts.slice().reverse().map(function (p) {
      return '<tr><th scope="row">' + (p.inicio ? 'Inicio' : A.esc(Sg.diaTexto(p.fecha, true))) + '</th><td>' + (p.neto != null ? Sg.fUS(p.neto) : '—') + '</td><td>' + Sg.fU(p.banco) + '</td></tr>';
    }).join('');
    return cab +
      '<figure class="sg-graf">' +
        '<p class="sg-lectura" id="sg-lectura" aria-hidden="true"><b>' + l.valor + '</b> <span>' + A.esc(l.resto) + '</span></p>' +
        '<div class="sg-plot">' +
          '<div class="sg-ejey" aria-hidden="true">' + marcas.map(function (m) { return '<span' + (m.v === g.base ? ' class="sg-eje-base"' : '') + ' style="top:' + m.y + '%">' + A.fL(m.v) + '</span>'; }).join('') +
            '<span class="sg-eje-ancho">' + A.fL(marcas.reduce(function (a, m) { return A.fL(m.v).length > A.fL(a).length ? m.v : a; }, g.base)) + '</span></div>' +
          '<div class="sg-area" id="sg-area">' +
            '<svg class="sg-svg" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-labelledby="sg-g-t sg-g-d"><title id="sg-g-t">Banco de «' + A.esc(nombre) + '» día por día, en unidades</title><desc id="sg-g-d">' + A.esc(desc) + '</desc>' +
              g.marcas.map(function (m) { return '<line class="sg-grid" x1="0" x2="100" y1="' + m.y + '" y2="' + m.y + '" vector-effect="non-scaling-stroke"/>'; }).join('') +
              '<polygon class="sg-relleno" points="0,' + g.yBase + ' ' + linea + ' 100,' + g.yBase + '"/>' +
              '<line class="sg-base" x1="0" x2="100" y1="' + g.yBase + '" y2="' + g.yBase + '" vector-effect="non-scaling-stroke"/>' +
              '<polyline class="sg-linea" points="' + linea + '" vector-effect="non-scaling-stroke"/></svg>' +
            '<i class="sg-cruz" id="sg-cruz" style="left:' + ult.x + '%" hidden></i>' +
            '<i class="sg-punto" id="sg-punto" style="left:' + ult.x + '%;top:' + ult.y + '%"></i>' +
            '<input type="range" class="sg-rango" id="sg-rango" min="0" max="' + n + '" step="1" value="' + n + '" aria-label="Recorrer el gráfico día por día" aria-valuetext="' + A.esc(l.voz) + '">' +
          '</div>' +
          '<div class="sg-ejex" aria-hidden="true"><span>' + A.esc(rotX(pts[0])) + '</span>' + (n >= 4 ? '<span>' + A.esc(rotX(medio)) + '</span>' : '') + '<span>' + A.esc(rotX(ult)) + '</span></div>' +
        '</div>' +
        '<figcaption class="sg-graf-pie">' + A.esc(desc) + ' La línea punteada es el banco inicial (' + Sg.fU(g.base) + ').</figcaption>' +
      '</figure>' +
      '<details class="ayuda-det sg-graf-tabla"><summary>Ver como tabla</summary><div class="tabla-x"><table class="res-tabla sg-tabla"><caption class="sr-only">Banco de «' + A.esc(nombre) + '» día por día (el más nuevo primero)</caption>' +
        '<thead><tr><th scope="col">Día</th><th scope="col">Neto del día</th><th scope="col">Banco</th></tr></thead><tbody>' + filas + '</tbody></table></div></details></section>';
  }
  /* Mueve la marca del gráfico al punto i (silencio = volver al último sin mostrar la cruz). */
  function marcar(i, silencio) {
    var g = E.geo; if (!g) return;
    var p = g.puntos[Math.max(0, Math.min(g.puntos.length - 1, Math.round(i)))]; if (!p) return;
    var l = lecturaPunto(p), lec = $('#sg-lectura'), cruz = $('#sg-cruz'), pt = $('#sg-punto'), rg = $('#sg-rango');
    if (lec) { lec.firstChild.textContent = l.valor; lec.lastChild.textContent = l.resto; }
    if (cruz) { cruz.style.left = p.x + '%'; cruz.hidden = !!silencio; }
    if (pt) { pt.style.left = p.x + '%'; pt.style.top = p.y + '%'; }
    if (rg) { if (+rg.value !== p.i) rg.value = p.i; rg.setAttribute('aria-valuetext', l.voz); }
  }
  function alPuntero(e) {
    var area = e.target.closest ? e.target.closest('#sg-area') : null; if (!area || !E.geo) return;
    var r = area.getBoundingClientRect(); if (!r.width) return;
    marcar((e.clientX - r.left) / r.width * (E.geo.puntos.length - 1));
  }

  function htmlDesgloses(doc) {
    var t = doc.tableros[E.tablero], m = Sg.muestra(doc, E.tablero);
    var tabla = function (id, titulo, col, filas) {
      if (!filas.length) return '';
      return '<section class="res-card sg-desglose" aria-labelledby="' + id + '"><h3 id="' + id + '">' + titulo + '</h3><div class="tabla-x"><table class="res-tabla sg-tabla">' +
        '<thead><tr><th scope="col">' + col + '</th><th scope="col">Ganadas</th><th scope="col">Apostado</th><th scope="col">Neto</th><th scope="col"><abbr title="Rendimiento">Rend.</abbr></th></tr></thead><tbody>' +
        filas.map(function (f) {
          return '<tr><th scope="row">' + A.esc(f.nombre) + '</th><td>' + f.ganadas + ' de ' + f.n + '</td><td>' + Sg.fU(f.apostado) + '</td><td class="' + claseNum(f.neto, m.alcanza).trim() + '">' + Sg.fUS(f.neto) +
            '</td><td class="' + claseNum(f.rendimiento, m.alcanza).trim() + '">' + Sg.fPctS(f.rendimiento) + '</td></tr>';
        }).join('') + '</tbody></table></div></section>';
    };
    // en dobles y soñadora todas llevan el mismo stake: esa tabla repetiría el resumen
    var h = (E.tablero === 'simples' ? tabla('h-sg-stake', 'Por stake', 'Stake', Sg.desglose(t, 'por_stake')) : '') + tabla('h-sg-tipo', 'Por lado', E.tablero === 'simples' ? 'Lado' : 'Patas', Sg.desglose(t, 'por_tipo'));
    return h ? '<div class="sg-desgloses">' + h + '</div>' + (m.alcanza ? '' : '<p class="real-nota sg-desg-nota">Con tan pocas apuestas en cada fila, las diferencias entre filas son ruido.</p>') : '';
  }

  /* Datos de una apuesta: cuota, stake y probabilidad del modelo (con su rótulo, también para el lector de pantalla). */
  function htmlDatos(cuota, stake, p) {
    return '<dl class="sg-datos"><div><dt>Cuota</dt><dd>' + A.fC(cuota) + '</dd></div><div><dt>Stake</dt><dd>' + Sg.fU(stake) + '</dd></div><div><dt>Modelo</dt><dd>' + (p != null ? A.fP(p) : '—') + '</dd></div></dl>';
  }
  function htmlRes(x, extra) {
    var hizo = extra != null ? extra : txtHizo(x);
    return '<div class="sg-res">' + insignia(x.res) + (hizo ? '<span class="sg-hizo">' + A.esc(hizo) + '</span>' : '') +
      '<b class="sg-neto"><span class="sr-only">Neto </span>' + (x.neto != null ? Sg.fUS(x.neto) : '—') + '</b></div>';
  }
  function htmlSimple(x) {
    return '<li class="sg-ap">' +
      '<div class="sg-quien">' + quien(x) + donde(x) + '</div>' +
      '<div class="sg-que">' + htmlApuesta(x) + '</div>' +
      htmlDatos(x.cu, x.stake, x.p) + htmlRes(x) + '</li>';
  }
  function htmlCombinada(c) {
    var extra = c.res === 'ganada' && c.pago != null && Math.abs(c.pago - c.cuota) > 0.01 ? 'pagó ' + A.fC(c.pago) + ' (cuota recalculada)' : c.res === 'anulada' ? 'se devolvió el stake' : '';
    return '<li class="sg-ap sg-comb">' +
      '<div class="sg-quien"><b>' + A.esc(c.nombre) + '</b> <span class="mut sg-donde">' + plural(c.legs.length, 'pata', 'patas') + '</span></div>' +
      htmlDatos(c.cuota, c.stake, c.p) + htmlRes(c, extra) +
      '<ul class="sg-patas" role="list">' + c.legs.map(function (l) {
        var hizo = txtHizo(l, true);
        return '<li>' + icono(l.res) + '<span class="sg-pata-txt">' + quien(l) + ' <span class="sg-pata-que">' + htmlApuesta(l) + '</span> <span class="mut sg-pata-dato">' + (l.eq ? A.esc(l.eq) + ' · ' : '') + '<span class="sr-only">cuota </span>' + A.fC(l.cu) +
          (hizo ? ' · ' + A.esc(hizo) : '') + '</span></span></li>';
      }).join('') + '</ul></li>';
  }
  function htmlDia(d, m) {
    var x = d[E.tablero], est = ESTADO_DIA[d.estado] || ESTADO_DIA.pendiente, cerradas = x.apuestas.some(function (a) { return !!a.res; });
    var id = 'sg-d-' + d.fecha;
    var juego = x.apuestas.reduce(function (a, y) { return a + (y.res ? 0 : y.stake); }, 0);      // stakes de lo que sigue pendiente
    var nums = !x.apuestas.length ? '' : '<p class="sg-dia-nums">' +
      (cerradas ? '<span>Neto del día <b class="' + claseNum(x.neto, m.alcanza).trim() + '">' + Sg.fUS(x.neto) + '</b></span><span>Apostado <b>' + Sg.fU(x.apostado) + '</b></span>' : '') +
      (juego > 0 ? '<span>En juego <b>' + Sg.fU(juego) + '</b></span>' : '') +
      (x.banco != null ? '<span>Banco <b>' + Sg.fU(x.banco) + '</b></span>' : '') + '</p>';
    var cuerpo = x.apuestas.length
      ? '<ul class="sg-aps" role="list">' + x.apuestas.map(E.tablero === 'simples' ? htmlSimple : htmlCombinada).join('') + '</ul>'
      : '<p class="sg-dia-vacio">' + (E.tablero === 'dobles' ? 'Este día no se pudo armar ninguna doble.' : E.tablero === 'sonadora' ? 'Este día no se pudo armar la soñadora.' : 'Este día no hubo apuestas en este tablero.') + '</p>';
    return '<article class="sg-dia" data-estado="' + d.estado + '" aria-labelledby="' + id + '"><header class="sg-dia-cab"><h4 id="' + id + '" tabindex="-1">' + A.esc(Sg.diaTexto(d.fecha)) + '</h4>' +
      '<span class="sg-estado sg-estado-' + d.estado + '" title="' + est[1] + '">' + est[0] + '</span>' + nums + '</header>' + cuerpo + '</article>';
  }
  function htmlDias(doc) {
    var m = Sg.muestra(doc, E.tablero), dias = doc.dias.slice().reverse(), ver = dias.slice(0, E.dias), quedan = dias.length - ver.length;
    return '<section class="sg-dias" aria-labelledby="h-sg-dias"><h3 class="res-sub" id="h-sg-dias">Día por día</h3>' +
      '<div id="sg-dias-lista">' + ver.map(function (d) { return htmlDia(d, m); }).join('') + '</div>' +
      (quedan > 0 ? '<button type="button" class="mas-btn" data-sg-mas>Ver más días <span class="mut">(' + (quedan === 1 ? 'queda 1' : 'quedan ' + quedan) + ')</span></button>' : '') + '</section>';
  }
  function htmlCuerpo(doc) { return htmlResumen(doc) + htmlGrafico(doc) + htmlDesgloses(doc) + htmlDias(doc); }

  function pintar() {
    var cont = $('#seguimiento'); if (!cont || !A || !Sg) return;
    if (!E.resuelto) {
      cont.innerHTML = '<div role="status" aria-busy="true"><span class="sr-only">Cargando el seguimiento…</span><div class="skel-card" aria-hidden="true"><i class="skel w30"></i><i class="skel w70 alto"></i><i class="skel w50"></i></div></div>';
      return;
    }
    var doc = E.doc;
    E.pintada = true; E.geo = null;
    if (!doc || !doc.dias.length) { cont.innerHTML = htmlIntro(doc) + htmlVacio(doc); return; }
    cont.innerHTML = htmlIntro(doc) + htmlTableros() + '<div id="sg-cuerpo">' + htmlCuerpo(doc) + '</div>';
  }

  /* Eligieron otro tablero (b = el botón): se guarda, se repinta lo de abajo y se avisa. */
  function elegir(b) {
    var t = b && b.dataset.sgT;
    if (!t || t === E.tablero || Sg.TABLEROS.indexOf(t) < 0 || !E.doc) return;
    E.tablero = t; E.dias = PAGINA; A.guardar(CLAVE, t);
    document.querySelectorAll('#sg-tableros [role="radio"]').forEach(function (x) { var on = x.dataset.sgT === t; x.setAttribute('aria-checked', on ? 'true' : 'false'); x.tabIndex = on ? 0 : -1; });
    var c = $('#sg-cuerpo'); if (c) c.innerHTML = htmlCuerpo(E.doc);
    var tb = E.doc.tableros[t], m = Sg.muestra(E.doc, t);
    A.anunciar(Sg.NOMBRE_TABLERO[t] + ': banco ' + Sg.fU(tb.banco) + ', ' + (m.n ? plural(m.n, 'apuesta cerrada', 'apuestas cerradas') : 'sin apuestas cerradas') + '.');
  }
  function teclasTablero(e) {                                                // flechas, Inicio y Fin: mueven el foco y eligen (patrón de radiogroup)
    var gr = e.target.closest ? e.target.closest('#sg-tableros') : null; if (!gr) return;
    var k = e.key, d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
    if (!d && k !== 'Home' && k !== 'End') return;
    var bs = Array.prototype.slice.call(gr.querySelectorAll('[role="radio"]')), i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    var j = k === 'Home' ? 0 : k === 'End' ? bs.length - 1 : (i + d + bs.length) % bs.length;
    if (j !== i) { elegir(bs[j]); bs[j].focus(); }
  }
  /* «Ver más días»: se agregan los siguientes debajo (sin rearmar los que ya están) y el foco va al primero de los nuevos. */
  function verMas() {
    var doc = E.doc, lista = $('#sg-dias-lista'); if (!doc || !lista) return;
    var m = Sg.muestra(doc, E.tablero), dias = doc.dias.slice().reverse(), desde = E.dias, nuevos = dias.slice(desde, desde + PAGINA);
    if (!nuevos.length) return;
    E.dias = desde + nuevos.length;
    lista.insertAdjacentHTML('beforeend', nuevos.map(function (d) { return htmlDia(d, m); }).join(''));
    var quedan = dias.length - E.dias, btn = $('#seguimiento [data-sg-mas]');
    if (btn) { if (quedan > 0) btn.querySelector('.mut').textContent = '(' + (quedan === 1 ? 'queda 1' : 'quedan ' + quedan) + ')'; else btn.remove(); }
    A.anunciar(plural(nuevos.length, 'día más', 'días más') + (quedan > 0 ? '; ' + (quedan === 1 ? 'queda 1' : 'quedan ' + quedan) + '.' : '; ya están todos.'));
    A.enfocar(document.getElementById('sg-d-' + nuevos[0].fecha));
  }

  // ------------------------------------------------------------------ «Las 5 de hoy» (inicio)
  /* El grupo de hoy.json de una apuesta, solo si esa misma línea sigue publicada (para poder sumarla a Mi combinada); si no, null. */
  var grupoHoy = function (x) { return A.S.porClave.get(x.id + '|' + x.m + '|') || null; };
  function grupoDe(x) { var g = grupoHoy(x); return g && Sg.cuotaHoy(g, x) != null ? g : null; }
  /* Estado de lesión de HOY del jugador de una apuesta (hoy.json o el reporte oficial, lo que sea más grave), si es algo distinto de «Probable»:
     {g, st} o null. Una apuesta fija no se cambia aunque después el jugador figure como baja: se avisa, como en el resto de la página. */
  function lesionHoy(x) {
    var gs = x.id != null && A.S.porJugador ? A.S.porJugador.get(x.id) : null, g = grupoHoy(x) || (gs && gs[0]) || null;
    if (!g) return null;
    var st = A.estadoVista(g);
    return st && st.crudo && st.crudo !== 'Probable' ? { g: g, st: st } : null;
  }
  function botonHoy(x, les, ahora) {
    var g = x.res ? null : grupoDe(x); if (!g) return '';
    var t = A.legDe(g), activo = !!t && t.L === x.L && t.lado === x.lado, bloq = !!A.estadoDe(g.gid) && !activo;
    var extra = (ahora != null ? ', a la cuota de ahora ' + A.fC(ahora) : '') + (les ? '. Atención: figura como ' + les.st.txt : '');
    return '<button type="button" class="add add-esc' + (activo ? ' en-ticket' : '') + (les ? ' add-les' : '') + '" data-add="' + x.lado + '" data-l="' + x.L + '" aria-pressed="' + activo + '"' + (bloq ? ' disabled' : '') +
      ' aria-label="' + A.esc((bloq ? 'Partido empezado: no se puede agregar ' : activo ? 'Quitar de la combinada: ' : 'Agregar a la combinada: ') + txtApuesta(x) + (bloq ? '' : extra)) + '">' + (activo ? '✓' : bloq ? '—' : '+') + '</button>';
  }
  function filaHoy(x, i) {
    var hizo = txtHizo(x), fija = !!(E.hoy && E.hoy.fijas), abierta = !x.res;
    var les = abierta ? lesionHoy(x) : null;
    // una apuesta fija muestra la cuota con la que quedó fija; si hoy esa línea paga otra cosa, se dicen las dos (el «+» suma la de ahora)
    var g = abierta && fija ? grupoHoy(x) : null, ahora = g ? Sg.cuotaHoy(g, x) : null, cambio = ahora != null && Math.abs(ahora - x.cu) >= 0.005;
    var notas = (cambio ? '<div class="hoy5-cambio">fijada a <b>' + A.fC(x.cu) + '</b> · ahora <b>' + A.fC(ahora) + '</b></div>' : '') +
      (les ? '<div class="hoy5-les">' + A.chipEstado(les.g) + ' <span>si no juega, la apuesta se anula</span></div>' : '');   // el mismo cartel de estado que el resto de la página
    return '<li class="hoy5-it' + (les ? ' hoy5-con-les' : '') + '" data-i="' + i + '" data-lado="' + A.esc(x.lado) + '">' +
      '<span class="hoy5-stake" title="Stake: ' + Sg.fU(x.stake) + ' (unidades ficticias)"><span class="sr-only">Stake </span>' + Sg.fU(x.stake) + '</span>' +
      '<div class="hoy5-txt"><div class="hoy5-quien">' + quien(x) + (x.eq ? ' <span class="mut">' + A.esc(x.eq) + '</span>' : '') + (x.gid && abierta ? A.badgeEstado(A.estadoDe(x.gid)) : '') + '</div>' +
        '<div class="hoy5-que">' + htmlApuesta(x) + '</div>' + notas + '</div>' +
      '<div class="hoy5-nums"><span class="pill-cuota"' + (cambio ? ' title="Cuota con la que quedó fija"' : '') + '><span class="sr-only">Cuota' + (cambio ? ' fijada' : '') + ' </span><b>' + A.fC(x.cu) + '</b></span>' +
        '<span class="hoy5-p"><span class="sr-only">Probabilidad del modelo </span><b>' + (x.p != null ? A.fP(x.p) : '—') + '</b></span></div>' +
      (x.res ? '<div class="hoy5-res">' + insignia(x.res) + (hizo ? '<span class="sg-hizo">' + A.esc(hizo) + '</span>' : '') + '</div>' : '<div class="hoy5-acc">' + botonHoy(x, les, cambio ? ahora : null) + '</div>') + '</li>';
  }
  /* Arma la lista de hoy: las fijas del archivo si ya están; si no, las provisorias con los datos del día (sin partidos empezados ni
     jugadores que el reporte oficial da como baja, dudosos o cuestionables). */
  function calcularHoy() {
    var S = A.S;
    E.hoy = Sg.deHoy(E.doc, S.data.fecha, S.grupos, { excluir: function (g) { return !!A.estadoDe(g.gid) || A.fueraOficial(g); } });
  }
  function pintarHoy() {
    var sec = $('#hoy5'); if (!sec || !A || !Sg || !A.S.data) return;
    if (!E.resuelto) { sec.hidden = true; return; }                          // hasta saber si hay apuestas fijas no se muestra nada (así no cambian a la vista)
    calcularHoy();
    var h = E.hoy;
    sec.hidden = !h.filas.length;
    if (sec.hidden) return;
    var empezo = A.lista(A.S.data.partidos).some(function (p) { return !!A.estadoDe(p.gid); });
    // ¿los datos son de hoy? La misma cuenta del cartel «Estos datos son del…, no de hoy» (fecha en Nueva York)
    var fecha = A.S.data.fecha, deHoy = fecha === A.U.fechaET(Date.now()), cuando = Sg.fechaCorta(fecha);
    var tit = $('#h-hoy5'), titulo = Sg.tituloHoy(fecha, A.U.fechaET(Date.now()));
    if (tit && tit.textContent !== titulo) tit.textContent = titulo;
    var sub = $('#hoy5-sub'), lista = $('#hoy5-lista'), f = document.activeElement, fi = f && f.closest && f.closest('#hoy5-lista [data-i]');
    var conFoco = fi ? { i: fi.dataset.i, boton: f.classList.contains('add') } : null;
    sec.setAttribute('data-fijas', h.fijas ? 'si' : 'no');
    if (sub) sub.innerHTML = 'Apuestas ficticias del seguimiento · ' + (h.fijas
      ? '<b class="hoy5-marca">fijas</b> desde antes del primer partido'
      : '<b class="hoy5-marca">provisorias</b>: ' + (!deHoy ? 'salen de los datos del ' + A.esc(cuando) + ', que no son de hoy; ese día no quedó ninguna fija'
        : empezo ? 'las fijas de hoy todavía no se publicaron; estas salen de los partidos que no empezaron' : 'quedan fijas en la próxima actualización completa'));
    if (lista) lista.innerHTML = h.filas.map(filaHoy).join('');
    if (conFoco && lista) { var li = lista.querySelector('[data-i="' + conFoco.i + '"]'), el = li && li.querySelector(conFoco.boton ? '.add' : 'a'); if (el) el.focus({ preventScroll: true }); }
  }

  root.NbaSeguimiento = { init: init, abrir: abrir,
    /* Cambió la combinada, el reporte de lesiones o el estado de un partido: se rearma «Las 5 de hoy». */
    refrescar: function () { if (A && Sg) pintarHoy(); } };
})(typeof window !== 'undefined' ? window : globalThis);
