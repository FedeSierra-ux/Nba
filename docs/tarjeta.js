/* NBA Semáforo — tarjeta de una combinada, de solo lectura: la usan las «Sugeridas del día» y «Armá tu combinada».
   Arriba van los totales fijos (cuota, probabilidad, ventaja y semáforo de la combinada) y los avisos; debajo, las patas con su línea, cuota,
   probabilidad y estado de lesión. No tiene botones (v0.20): se mira y se copia a mano en la casa.
   Las cuentas (totales con correlación, veredicto, avisos, estado de lesión) son funciones puras de NbaUtil (app.js, con pruebas en Node).
   cfg: {idT (id del <h4>), nombre, meta (texto chico al lado), nivel (segura / intermedia / sonadora / propia: color del borde), nota, patas: [nuevaPata…]}
   → {el, ponerReal(html)} */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  var A = null;
  var pctSigno = function (x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 100)) + '%'; };

  function htmlPata(p) {
    var U = A.U, esc = A.esc, st = A.estadoVista(p), col = A.color(p.c);
    return '<li class="cx-pata" data-color="' + col + '">' +
      '<div class="cx-cab"><div class="cx-quien">' + A.lnkJug(p.id, p.m, p.per, p.L, p.j) + '<small>' + U.logoEquipo(p.eq, 16) + esc(p.eq) + (p.loc ? ' vs ' : ' @ ') + U.logoEquipo(p.riv, 16) + esc(p.riv) + ' ' + A.badgeEstado(A.estadoDe(p.gid)) + '</small></div>' +
        '<span class="cx-est cx-est-' + st.nivel + '" title="' + esc(st.ayuda) + '"' + (st.oficial ? ' data-les-of' : '') + '><span class="sr-only">Estado: </span>' + esc(st.txt) + '</span></div>' +
      A.avisoPataLes(p) +                                       // «⚠ Baja según el reporte oficial (22:15 ET)»
      '<div class="cx-linea"><span class="cx-mas">' + esc(A.LADO[p.lado] || 'Más de') + '</span> <b>' + A.fL(p.L) + '</b> <span class="cx-merc">' + esc(A.lectura(p)) + '</span></div>' +
      '<div class="cx-datos"><b>' + (p.cuota ? '@' + A.fC(p.cuota) : 'sin cuota') + '</b><span>' + A.fP(p.p) + ' de acertar</span><span class="dot ' + col + '" aria-hidden="true"></span></div></li>';
  }

  function crear(cfg) {
    var U = A.U, esc = A.esc, patas = cfg.patas || [], op = { estadoDe: A.estadoDe };
    var c = U.calcularCombinada(patas, root.Correlacion), v = U.veredictoCombinada(patas, c, op), av = U.avisosCombinada(patas, c, op);
    var el = document.createElement('article');
    el.className = 'cx cx-nv-' + cfg.nivel; el.dataset.nivel = cfg.nivel; el.setAttribute('aria-labelledby', cfg.idT);
    el.innerHTML =
      '<header class="cx-tot">' +
        '<h4 id="' + cfg.idT + '" class="cx-tit" tabindex="-1"><span class="comb-punto" aria-hidden="true"></span>' + esc(cfg.nombre) + (cfg.meta ? ' <span class="cx-meta">' + esc(cfg.meta) + '</span>' : '') + '</h4>' +
        '<div class="cx-num"><div><b class="cx-cuota">' + (c.cuota ? '@' + A.fC(c.cuota) : '—') + '</b><span>cuota total</span></div>' +
          '<div><b class="cx-p">' + A.fP(c.conj) + '</b><span>' + (c.conj > 0 ? '1 de ' + Math.round(1 / c.conj) : 'probabilidad') + '</span></div>' +
          '<div><b class="cx-ev' + (c.ev != null && c.ev > 0.5 ? ' cx-ev-alta' : '') + '">' + (c.ev == null ? '—' : pctSigno(c.ev)) + '</b><span>ventaja</span></div></div>' +
        (v ? '<p class="cx-ver veredicto ' + v.color + '"><b>Semáforo de la combinada: ' + v.color + '.</b> ' + esc(v.txt) + '</p>' : '') +
        '<p class="cx-real" hidden></p>' +
      '</header>' +
      '<ul class="cx-avisos">' + av.map(function (x) { return '<li class="cx-av-' + x.nivel + '">' + (x.grave ? '<span class="sr-only">Importante: </span>' : '') + esc(x.txt) + '</li>'; }).join('') + '</ul>' +
      '<ul class="cx-patas">' + patas.map(htmlPata).join('') + '</ul>' +
      (cfg.nota ? '<p class="nota cx-nota">' + esc(cfg.nota) + '</p>' : '');
    return { el: el, ponerReal: function (html) { var r = el.querySelector('.cx-real'); r.hidden = !html; r.innerHTML = html || ''; } };
  }

  root.NbaTarjeta = { init: function (app) { A = app; }, crear: crear };
})(typeof window !== 'undefined' ? window : globalThis);
