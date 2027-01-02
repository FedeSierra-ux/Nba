/* NBA Semáforo — calificación de patas y combinadas (funciones puras).
   Mismas reglas que scripts/resultados.py:
     · «más de» gana si el valor supera la línea; con una línea entera el empate se anula.
     · combos: pra = pts+reb+ast, pr = pts+reb, pa = pts+ast, ra = reb+ast.
     · jugador con 0 minutos o que no figura en el box score de un partido terminado: pata ANULADA.
     · partido sin terminar (o sin box score todavía): la pata queda PENDIENTE (null).
     · líneas de un período (1er cuarto): no se califican (el box score es del partido entero).
     · combinada: pierde si pierde una pata; una anulada cuenta como ganada a cuota 1,00; si se anulan todas, se devuelve.
   Se usa en el navegador (window.Calificar) y en Node para pruebas (module.exports). */
(function (root) {
  'use strict';
  var GANADA = 'ganada', PERDIDA = 'perdida', ANULADA = 'anulada', FINAL = 3;
  var ESTADISTICAS = ['pts', 'reb', 'ast', 'fg3m', 'stl', 'blk', 'tov', 'fgm', 'fga', 'fta', 'ftm', 'pf'];
  var COMBOS = { pra: ['pts', 'reb', 'ast'], pr: ['pts', 'reb'], pa: ['pts', 'ast'], ra: ['reb', 'ast'] };
  var esNum = function (x) { return typeof x === 'number' && isFinite(x); };

  /* Valor del mercado m en una línea de estadísticas ({pts, reb, …}). null si no se puede calcular. */
  function valorMercado(st, m) {
    if (!st || typeof st !== 'object') return null;
    var partes = COMBOS[m] || [m], v = 0;
    for (var i = 0; i < partes.length; i++) {
      if (ESTADISTICAS.indexOf(partes[i]) < 0 || !esNum(st[partes[i]])) return null;
      v += st[partes[i]];
    }
    return v;
  }

  /* Resultado de una pata contra un día de resultados.
     pata: {id, gid, m, per, L, lado ('mas' por defecto)} · res: contenido de resultados/<fecha>.json (o null)
     → {r: 'ganada'|'perdida'|'anulada'|null, v: valor del jugador o null, min} */
  function calificarPata(pata, res) {
    var out = { r: null, v: null, min: null };
    if (!pata || !res || typeof res !== 'object' || pata.per || !esNum(+pata.L)) return out;
    var partido = (res.partidos || {})[pata.gid];
    if (!partido || partido.estado !== FINAL) return out;                    // sin terminar, suspendido o desconocido
    var st = (res.jugadores || {})[String(pata.id)];
    if (!st) { if (partido.box) out.r = ANULADA; return out; }                // terminó y no figura: no jugó
    out.min = esNum(st.min) ? st.min : 0;
    if (out.min <= 0) { out.r = ANULADA; return out; }
    var v = valorMercado(st, pata.m); if (v == null) return out;
    var L = +pata.L; out.v = v;
    if (v === L) out.r = ANULADA;
    else if (pata.lado === 'menos') out.r = v < L ? GANADA : PERDIDA;
    else out.r = v > L ? GANADA : PERDIDA;
    return out;
  }

  /* (estado, pago por unidad). estado: 'ganada' | 'perdida' | 'anulada' | null (pendiente). */
  function calificarCombinada(rs, cuotas) {
    if (rs.indexOf(PERDIDA) >= 0) return { estado: PERDIDA, pago: 0 };
    if (rs.some(function (r) { return r == null; })) return { estado: null, pago: null };
    if (rs.every(function (r) { return r === ANULADA; })) return { estado: ANULADA, pago: 1 };
    var pago = 1;
    rs.forEach(function (r, i) { if (r === GANADA) pago *= cuotas[i] || 1; });
    return { estado: GANADA, pago: pago };
  }

  var api = { GANADA: GANADA, PERDIDA: PERDIDA, ANULADA: ANULADA, valorMercado: valorMercado, calificarPata: calificarPata,
    calificarCombinada: calificarCombinada };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Calificar = api;
})(typeof window !== 'undefined' ? window : globalThis);
