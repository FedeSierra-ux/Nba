/* NBA Semáforo — tarjeta de combinada con barra por línea (un solo componente para las cuatro superficies:
   «Armá tu combinada», Sugeridas del día, la IA y Mi combinada).
   Arriba van los totales fijos (cuota, probabilidad, ventaja y semáforo de la combinada) y los avisos graves; debajo, las patas. Cada pata
   con más de una línea publicada tiene una barra sobre su escalera de líneas (al moverla cambian la línea, la cuota y la probabilidad de la
   pata y los totales de la combinada); si solo tiene una, dice «única línea publicada» en vez de mostrar una barra que no hace nada.
   Las cuentas (totales con correlación, veredicto, avisos, estado de lesión) son funciones puras de NbaUtil (app.js, con pruebas en Node).
   cfg: {
     idT, nombre, meta, nivel       título (id del <h4>), texto chico a su lado y nivel (segura / intermedia / soñadora) para el color del borde
     patas: [nuevaPata…]            las patas (en «ticket» son los mismos objetos de S.ticket: lo que se edita acá se ve allá)
     modo: 'propuesta' | 'ticket'   propuesta = la barra solo mueve la tarjeta (hasta «Cargar»); ticket = cada cambio se avisa a la app
     compacta, quitable             patas más bajas (Mi combinada) / botón × en cada pata
     acciones: [{id, txt, clase, attrs}] y alAccion(id, tarjeta)
     alLinea(k, pata), alQuitar(k), alCuota(k, pata), alCambio(calc, patas)   avisos a la app (modo ticket)
   } → {el, actuales() → [{g, s}], patas(), refrescar(), ponerReal(html)} */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  var A = null, serie = 0;
  var pctSigno = function (x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 100)) + '%'; };

  function crear(cfg) {
    var U = A.U, esc = A.esc, idT = cfg.idT || ('cx-t-' + (++serie)), ticket = cfg.modo === 'ticket';
    var raiz = document.createElement('article');
    raiz.className = 'cx' + (cfg.compacta ? ' cx-compacta' : '') + (ticket ? ' cx-ticket' : '') + (cfg.nivel ? ' cx-nv-' + cfg.nivel : '');
    if (cfg.nivel) raiz.dataset.nivel = cfg.nivel;
    if (cfg.nombre) raiz.setAttribute('aria-labelledby', idT); else raiz.setAttribute('aria-label', 'Combinada');
    var legs = (cfg.patas || []).map(function (p) {
      var g = A.S.porClave.get(p.gkey) || null, es = g && p.lado !== 'menos' ? U.escalera(g) : [], i = es.findIndex(function (x) { return x.L === p.L; });
      return { p: p, p0: p, g: g, esc: es, i: i, i0: i, barra: es.length >= 2 && i >= 0 };
    });
    var op = { estadoDe: A.estadoDe };

    function pasoDe(l) { return l.g ? l.g.pasos.find(function (x) { return x.L === l.p.L; }) : null; }
    function mover(l, i) {
      i = Math.max(0, Math.min(l.esc.length - 1, i)); l.i = i;
      l.p = U.nuevaPata(l.g, l.esc[i], 'mas');               // otra línea, otra cuota: la cuota editada a mano no se arrastra
    }

    function htmlPata(l, k) {
      var p = l.p, st = A.estadoVista(p), mercado = esc(A.lectura(p)), lado = esc(A.LADO[p.lado] || 'Más de');
      var linea = l.barra ?
        '<button type="button" class="cx-b" data-paso="-1" aria-disabled="false" aria-label="Bajar la línea de ' + esc(p.j) + '">−</button>' +
        '<div class="cx-linea"><span class="cx-mas">' + lado + '</span> <b data-t="L"></b> <span class="cx-merc">' + mercado + '</span></div>' +
        '<button type="button" class="cx-b" data-paso="1" aria-disabled="false" aria-label="Subir la línea de ' + esc(p.j) + '">+</button>' :
        '<div class="cx-linea cx-linea-unica"><span class="cx-mas">' + lado + '</span> <b data-t="L"></b> <span class="cx-merc">' + mercado + '</span>' +
        (p.lado === 'mas' ? ' <span class="cx-uni">única línea publicada</span>' : '') + '</div>';
      return '<li class="cx-pata" data-k="' + k + '">' +
        '<div class="cx-cab"><div class="cx-quien">' + A.lnkJug(p.id, p.m, p.per, p.lado === 'mas' ? p.L : null, p.j) + '<small>' + A.U.logoEquipo(p.eq, 16) + esc(p.eq) + (p.loc ? ' vs ' : ' @ ') + A.U.logoEquipo(p.riv, 16) + esc(p.riv) + ' ' + A.badgeEstado(A.estadoDe(p.gid)) + '</small></div>' +
          '<span class="cx-est cx-est-' + st.nivel + '" title="' + esc(st.ayuda) + '"' + (st.oficial ? ' data-les-of' : '') + '><span class="sr-only">Estado: </span>' + esc(st.txt) + '</span>' +
          (cfg.quitable ? '<button type="button" class="cx-quitar" data-quitar aria-label="Quitar a ' + esc(p.j) + ' de la combinada">×</button>' : '') + '</div>' +
        A.avisoPataLes(p) +                                       // «⚠ Baja según el reporte oficial (22:15 ET)»
        '<div class="cx-mando' + (l.barra ? '' : ' cx-mando-sola') + '">' + linea + '</div>' +
        '<div class="cx-datos"><b data-t="cu"></b><span data-t="pp"></span><span class="dot" data-t="dot" aria-hidden="true"></span></div>' +
        (l.barra ? '<input type="range" class="cx-barra" min="0" max="' + (l.esc.length - 1) + '" step="1" value="' + l.i + '" style="--pista:' + pista(l.esc) + '" aria-describedby="' + idT + '-d' + k + '" aria-label="Línea de ' + esc(p.j) + ' en ' + mercado + '">' +
          '<div class="cx-pie" id="' + idT + '-d' + k + '"><span class="cx-lim"><span aria-hidden="true">← </span>más segura</span><span class="cx-lim">más cuota<span aria-hidden="true"> →</span></span></div>' : '') +
        (ticket ? '<label class="cx-cuota-ed">Cuota <input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" data-cuota="' + k + '" value="' + (p.cuota ? A.fC(p.cuota) : '') + '" placeholder="ej. 1,85">' +
          '<span data-t="fuente"></span></label>' : '') +
        '</li>';
    }
    function pista(es) {
      var n = es.length; if (n < 2) return 'var(--panel3)';
      var col = function (s) { return 'color-mix(in srgb, var(--' + A.color(s.c) + ') 70%, var(--panel3))'; }, tramos = [];
      es.forEach(function (s, j) { var a = j === 0 ? 0 : (j - 0.5) / (n - 1) * 100, b = j === n - 1 ? 100 : (j + 0.5) / (n - 1) * 100; tramos.push(col(s) + ' ' + a.toFixed(1) + '% ' + b.toFixed(1) + '%'); });
      return 'linear-gradient(to right, ' + tramos.join(', ') + ')';
    }
    function armarDOM() {
      raiz.innerHTML =
        '<header class="cx-tot">' +
          (cfg.nombre ? '<h4 id="' + idT + '" class="cx-tit" tabindex="-1"><span class="comb-punto" aria-hidden="true"></span>' + esc(cfg.nombre) + (cfg.meta ? ' <span class="cx-meta">' + esc(cfg.meta) + '</span>' : '') + '</h4>' : '') +
          '<div class="cx-num"><div><b class="cx-cuota" data-t="cuota">—</b><span>cuota total</span></div><div><b data-t="p">—</b><span data-t="uno">probabilidad</span></div>' +
            '<div><b data-t="ev">—</b><span>ventaja</span></div></div>' +
          '<p class="cx-ver" data-t="ver" hidden></p>' +
          '<p class="cx-delta" data-t="delta" hidden></p>' +
          '<p class="cx-real" data-t="real" hidden></p>' +
        '</header>' +
        '<ul class="cx-avisos" data-t="avisos"></ul>' +
        (legs.length ? '<ul class="cx-patas">' + legs.map(htmlPata).join('') + '</ul>' : '<p class="cx-vacia">Sin patas.</p>') +
        (cfg.nota ? '<p class="nota cx-nota">' + esc(cfg.nota) + '</p>' : '') +
        ((cfg.acciones && cfg.acciones.length) || !ticket ? '<div class="cx-acc">' + (cfg.acciones || []).map(function (a) {
          var at = Object.keys(a.attrs || {}).map(function (n) { return ' ' + n + (a.attrs[n] === '' ? '' : '="' + esc(a.attrs[n]) + '"'); }).join('');
          return '<button type="button" class="btn ' + esc(a.clase || '') + '" data-accion="' + esc(a.id) + '"' + at + (legs.length ? '' : ' disabled') + '>' + esc(a.txt) + '</button>';
        }).join('') + (ticket ? '' : '<button type="button" class="btn" data-reset hidden>Volver a la propuesta</button>') + '</div>' : '') +
        '<p class="sr-only" role="status" data-t="vivo"></p>';
      pintar();
    }
    var q = function (el, t) { return el.querySelector('[data-t="' + t + '"]'); };

    var tvivo = null;
    function avisarVivo() {                  // role=status: un solo anuncio, 700 ms después del último movimiento (no uno por cada paso de la barra)
      clearTimeout(tvivo);
      tvivo = setTimeout(function () {
        var c = U.calcularCombinada(legs.map(function (l) { return l.p; }), root.Correlacion), v = q(raiz, 'vivo');
        if (c.cuota && v) v.textContent = 'Cuota total ' + A.fC(c.cuota) + ', probabilidad ' + A.fP(c.conj) + '.';
      }, 700);
    }
    function pintar(anunciar, solo) {        // solo = índice de la única pata que cambió (los totales siempre se recalculan)
      legs.forEach(function (l, k) {
        if (solo != null && k !== solo) return;
        var li = raiz.querySelector('.cx-pata[data-k="' + k + '"]'); if (!li) return;
        var p = l.p, col = A.color(p.c);
        q(li, 'L').textContent = A.fL(p.L); q(li, 'cu').textContent = p.cuota ? '@' + A.fC(p.cuota) : 'sin cuota'; q(li, 'pp').textContent = A.fP(p.p) + ' de acertar';
        q(li, 'dot').className = 'dot ' + col; li.dataset.color = col;
        var lk = li.querySelector('.lnk-jug'); if (lk && /[?&]L=/.test(lk.getAttribute('href'))) lk.setAttribute('href', lk.getAttribute('href').replace(/([?&]L=)[^&]*/, '$1' + (+p.L)));   // el enlace sigue a la línea elegida
        var inp = li.querySelector('.cx-barra');
        if (inp) {
          inp.value = l.i;
          inp.setAttribute('aria-valuetext', 'Más de ' + A.fL(p.L) + ', cuota ' + (p.cuota ? A.fC(p.cuota) : 'sin cuota') + ', ' + A.fP(p.p) + ' de probabilidad, ' + col);
          // aria-disabled (no disabled): el botón no pierde el foco al llegar al tope de la escalera
          li.querySelector('[data-paso="-1"]').setAttribute('aria-disabled', l.i <= 0 ? 'true' : 'false');
          li.querySelector('[data-paso="1"]').setAttribute('aria-disabled', l.i >= l.esc.length - 1 ? 'true' : 'false');
        }
        var f = q(li, 'fuente'); if (f && !li.querySelector('[data-cuota][aria-invalid="true"]')) f.textContent = U.etiquetaFuente(p);
      });
      var patas = legs.map(function (l) { return l.p; }), c = U.calcularCombinada(patas, root.Correlacion), v = U.veredictoCombinada(patas, c, op), av = U.avisosCombinada(patas, c, op);
      q(raiz, 'cuota').textContent = c.cuota ? '@' + A.fC(c.cuota) : '—';
      q(raiz, 'p').textContent = legs.length ? A.fP(c.conj) : '—';
      q(raiz, 'uno').textContent = legs.length && c.conj > 0 ? '1 de ' + Math.round(1 / c.conj) : 'probabilidad';
      q(raiz, 'ev').textContent = c.ev == null ? '—' : pctSigno(c.ev);
      q(raiz, 'ev').className = c.ev != null && c.ev > 0.5 ? 'cx-ev-alta' : '';
      var ve = q(raiz, 'ver'); ve.hidden = !v;
      if (v) { ve.className = 'cx-ver veredicto ' + v.color; ve.innerHTML = '<b>Semáforo de la combinada: ' + v.color + '.</b> ' + esc(v.txt); }
      var cambio = !ticket && legs.some(function (l) { return l.i !== l.i0; }), dl = q(raiz, 'delta');
      var c0 = cambio ? U.calcularCombinada(legs.map(function (l) { return l.p0; }), root.Correlacion) : null;
      dl.hidden = !c0 || !c0.cuota; if (c0 && c0.cuota) dl.textContent = 'Propuesta original: @' + A.fC(c0.cuota) + ' · ' + A.fP(c0.conj);
      var rs = raiz.querySelector('[data-reset]'); if (rs) rs.hidden = !cambio;
      var avH = av.map(function (x) { return '<li class="cx-av-' + x.nivel + '">' + (x.grave ? '<span class="sr-only">Importante: </span>' : '') + esc(x.txt) + '</li>'; }).join('');
      var ul = q(raiz, 'avisos'); if (ul.dataset.h !== avH) { ul.dataset.h = avH; ul.innerHTML = avH; }     // solo se reescribe si cambió: no se vuelve a leer lo mismo
      if (anunciar) avisarVivo();
      if (cfg.alCambio) cfg.alCambio(c, patas);
    }

    function commit(k) { if (ticket && cfg.alLinea) cfg.alLinea(k, legs[k].p); }
    raiz.addEventListener('input', function (e) {
      var inp = e.target;
      if (inp.classList && inp.classList.contains('cx-barra')) { var k = +inp.closest('[data-k]').dataset.k; mover(legs[k], +inp.value); pintar(false, k); return; }
      if (inp.dataset && inp.dataset.cuota != null) {
        var l = legs[+inp.dataset.cuota]; if (!l) return;
        var v = U.leerCuota(inp.value), malo = inp.value.trim() !== '' && v == null;
        l.p.cuota = v; inp.setAttribute('aria-invalid', malo ? 'true' : 'false');
        var sp = inp.parentNode.querySelector('span'); if (sp) sp.textContent = malo ? 'cuota inválida: escribí, por ejemplo, 1,85' : U.etiquetaFuente(l.p);
        if (cfg.alCuota) cfg.alCuota(+inp.dataset.cuota, l.p);
        pintar(false, +inp.dataset.cuota);
      }
    });
    raiz.addEventListener('change', function (e) {
      var inp = e.target;
      if (inp.classList && inp.classList.contains('cx-barra')) { var k = +inp.closest('[data-k]').dataset.k; avisarVivo(); commit(k); }     // ya se pintó en «input»: acá solo se anuncia
      else if (inp.dataset && inp.dataset.cuota != null) { var l = legs[+inp.dataset.cuota]; if (l && l.p.cuota) inp.value = A.fC(l.p.cuota); }
    });
    raiz.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || !raiz.contains(b)) return;
      var li = b.closest('[data-k]'), k = li ? +li.dataset.k : -1;
      if (b.dataset.paso && k >= 0) { var l = legs[k]; if (b.getAttribute('aria-disabled') === 'true') return; mover(l, l.i + (+b.dataset.paso)); pintar(true, k); commit(k); }
      else if (b.hasAttribute('data-quitar') && k >= 0) {
        if (ticket) { if (cfg.alQuitar) cfg.alQuitar(k); return; }
        legs.splice(k, 1); armarDOM(); A.anunciar('Pata quitada.');
        var qs = raiz.querySelectorAll('.cx-quitar'), sig = qs[Math.min(k, qs.length - 1)] || raiz.querySelector('.cx-tit');   // el foco queda en la misma posición (o la anterior si era la última)
        if (sig) sig.focus();
      }
      else if (b.hasAttribute('data-reset')) { legs.forEach(function (l) { l.i = l.i0; l.p = l.p0; }); pintar(true); }
      else if (b.dataset.accion && cfg.alAccion) cfg.alAccion(b.dataset.accion, api);
    });

    var api = {
      el: raiz,
      patas: function () { return legs.map(function (l) { return l.p; }); },
      /* Patas con la línea elegida, como las pide cargarPatas: [{g, s}]. */
      actuales: function () { return legs.map(function (l) { return { g: l.g, s: pasoDe(l) }; }).filter(function (x) { return x.g && x.s; }); },
      refrescar: function () { pintar(); },
      ponerReal: function (html) { var r = q(raiz, 'real'); r.hidden = !html; r.innerHTML = html || ''; }
    };
    armarDOM();
    return api;
  }

  root.NbaTarjeta = { init: function (app) { A = app; }, crear: crear };
})(typeof window !== 'undefined' ? window : globalThis);
