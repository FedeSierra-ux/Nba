/* «Las 10 que más vienen saliendo»: las líneas «más de» de hoy con cuota de Betano de 1,40 o más, ordenadas por cuántas veces
   se cumplieron en los últimos 10, 15 o 20 partidos del jugador (a elección). Una sola línea por jugador.
   Funciones puras, sin DOM: se usan en el navegador (window.Top) y en Node (module.exports) para las pruebas y para la foto
   del historial (scripts/foto_sugeridas.js), que guarda el top de cada día para medir después cuánto se cumplió.

   Datos que usa de cada grupo g (jugador + mercado) de hoy.json: id, j, m, per, est y pasos[]; de cada paso s: L, cu (cuota de Betano),
   p (probabilidad del modelo), h = {l10, l15, l20} (tasa de acierto, 0 a 1) y n = {l10, l15, l20} (partidos de cada ventana).
   Un hoy.json anterior no trae l15: ese top queda vacío y la página apaga la opción «15». */
(function (root) {
  'use strict';

  /* Ventanas que se pueden elegir: clave en pasos[].h / pasos[].n y cuántos partidos pide. */
  var VENTANAS = [{ k: 'l10', n: 10 }, { k: 'l15', n: 15 }, { k: 'l20', n: 20 }];
  var CUOTA_MIN = 1.40;
  /* Los mercados de «Principales»: los mismos que Líneas y la franja de Partidos (pantallas.js y app.js; tests/top.test.js cuida que sigan iguales). */
  var PRINCIPALES = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra'];
  /* Las pestañas del inicio (v0.20): un mercado cada una y «todos», que es la lista de los principales mezclados (la que se guarda y se mide). */
  var PESTANAS = ['pts', 'reb', 'ast', 'fg3m', 'todos'];
  /* Ausencias firmes: el jugador no juega (o es muy poco probable). Cuestionable, día a día y probable se quedan, con su etiqueta a la vista. */
  var AUSENCIAS = ['Out', 'Suspension', 'Suspended', 'Inactive', 'Doubtful'];

  var esN = function (x) { return typeof x === 'number' && isFinite(x); };
  var num = function (x) { return esN(x) ? x : -Infinity; };
  var txt = function (x) { return String(x == null ? '' : x); };
  var cmpTxt = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };          // por código de carácter: igual en cualquier navegador y en Node
  var ventana = function (v) { for (var i = 0; i < VENTANAS.length; i++) if (VENTANAS[i].k === v) return VENTANAS[i]; return VENTANAS[0]; };
  var esAusencia = function (est) { return AUSENCIAS.indexOf(est) >= 0; };

  /* Orden de la lista (y el que elige la mejor línea de cada jugador): acierto de la ventana, probabilidad del modelo, cuota (de mayor a menor);
     después nombre, mercado y línea (de menor a mayor) para que el resultado sea siempre el mismo.
     El desempate por probabilidad del modelo no es un gusto: en 18 días reconstruidos acertó 2 o 3 puntos más que desempatar por una ventana más larga. */
  function comparar(a, b) {
    return b.h - a.h || num(b.s.p) - num(a.s.p) || b.s.cu - a.s.cu || cmpTxt(txt(a.g.j), txt(b.g.j)) || cmpTxt(txt(a.g.m), txt(b.g.m)) || a.s.L - b.s.L ||
      cmpTxt(txt(a.g.id), txt(b.g.id));
  }

  /* Acierto de un paso en una ventana: {k (veces que se cumplió), n (partidos), p (tasa)} o null si el paso no trae esa ventana. */
  function acierto(s, v) {
    var h = s && s.h ? s.h[v] : null, n = s && s.n ? s.n[v] : null;
    if (!esN(h) || !esN(n) || n <= 0) return null;
    return { k: Math.round(h * n), n: n, p: h };
  }

  /* grupos: los de hoy.json. opciones: {ventana: 'l10' | 'l15' | 'l20' (l10), n: cuántas (10), cuotaMin (1,40), mercados: 'principales' | 'todos' (principales),
     mercado: un solo mercado ('pts', 'fg3m'…; si va, no se mira «mercados»),
     excluir: function (g) → true para saltear ese grupo (la página pasa «el partido ya empezó»)}.
     → [{g, s, v, h, n}] (v = ventana, h = s.h[v], n = s.n[v]), como mucho opciones.n, una línea por jugador.
     Quedan afuera: las líneas de un período (g.per: no se pueden corregir después), las ausencias firmes (AUSENCIAS), las cuotas menores a cuotaMin
     y los jugadores que no completan la ventana (con 7 partidos no hay «10 de 10»). */
  function lista(grupos, opciones) {
    var op = opciones || {}, vent = ventana(op.ventana), v = vent.k;
    var cmin = esN(op.cuotaMin) ? op.cuotaMin : CUOTA_MIN, max = esN(op.n) && op.n >= 0 ? Math.floor(op.n) : 10;
    var unico = typeof op.mercado === 'string' && op.mercado ? op.mercado : null;
    var soloPrincipales = !unico && op.mercados !== 'todos', excluir = typeof op.excluir === 'function' ? op.excluir : null;
    var mejor = new Map();
    (Array.isArray(grupos) ? grupos : []).forEach(function (g) {
      if (!g || typeof g !== 'object' || g.per != null || !Array.isArray(g.pasos)) return;
      if (unico && g.m !== unico) return;
      if (soloPrincipales && PRINCIPALES.indexOf(g.m) < 0) return;
      if (esAusencia(g.est) || (excluir && excluir(g))) return;
      g.pasos.forEach(function (s) {
        if (!s || typeof s !== 'object' || !esN(s.L) || !esN(s.cu) || s.cu < cmin - 1e-9) return;
        var h = s.h ? s.h[v] : null, n = s.n ? s.n[v] : null;
        if (!esN(h) || !esN(n) || n < vent.n) return;                          // ventana completa
        var x = { g: g, s: s, v: v, h: h, n: n }, prev = mejor.get(g.id);
        if (!prev || comparar(x, prev) < 0) mejor.set(g.id, x);
      });
    });
    return Array.from(mejor.values()).sort(comparar).slice(0, max);
  }

  /* ¿Los datos traen cada ventana? → {l10: bool, l15: bool, l20: bool}. Un hoy.json anterior no tiene l15. */
  function disponibles(grupos) {
    var out = {}, faltan = VENTANAS.length;
    VENTANAS.forEach(function (w) { out[w.k] = false; });
    var gs = Array.isArray(grupos) ? grupos : [];
    for (var i = 0; i < gs.length && faltan; i++) {
      var pasos = gs[i] && Array.isArray(gs[i].pasos) ? gs[i].pasos : [];
      for (var j = 0; j < pasos.length && faltan; j++) {
        var h = pasos[j] && pasos[j].h; if (!h) continue;
        for (var k = 0; k < VENTANAS.length; k++) { var w = VENTANAS[k].k; if (!out[w] && esN(h[w])) { out[w] = true; faltan--; } }
      }
    }
    return out;
  }

  /* Lo guardado en el navegador (cualquier cosa) → {ventana, pestana} válidos. Lo que guardaba la 0.19 («mercados») no cuenta: se abre en Puntos. */
  function leerPreferencias(x) {
    var o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
    return { ventana: ventana(o.ventana).k === o.ventana ? o.ventana : VENTANAS[0].k, pestana: PESTANAS.indexOf(o.pestana) >= 0 ? o.pestana : PESTANAS[0] };
  }

  /* Cuánto se cumplió este top, para la nota de honestidad.
     Reconstrucción de 18 días (2 al 27/12/2026) con las fotos del historial: lo que se muestra mientras el récord medido día a día
     (calibracion.json → top.ventanas[v], lo calcula scripts/resultados.py) no junta MUESTRA_MIN líneas. */
  var MUESTRA_MIN = 30;
  var RECONSTRUIDO = {
    dias: 18, desde: '2026-12-02', hasta: '2026-12-27',
    ventanas: { l10: { n: 180, ganadas: 112, cuota_media: 1.51 }, l15: { n: 172, ganadas: 110, cuota_media: 1.52 }, l20: { n: 167, ganadas: 105, cuota_media: 1.52 } }
  };
  /* cal = calibracion.json (o null). → {medido, dias, desde, n, ganadas, tasa, cuota_media, equilibrio}.
     medido = true si sale de tu historial; false si es la reconstrucción. equilibrio = 1 / cuota media: lo que hay que acertar para no perder (null sin cuota). */
  function registro(cal, v) {
    var k = ventana(v).k, t = cal && cal.top && typeof cal.top === 'object' ? cal.top : null;
    var x = t && t.ventanas && typeof t.ventanas === 'object' ? t.ventanas[k] : null;
    if (x && typeof x === 'object' && esN(x.n) && x.n >= MUESTRA_MIN && esN(x.tasa)) {
      var cu = esN(x.cuota_media) && x.cuota_media > 1 ? x.cuota_media : null;
      return { medido: true, dias: esN(x.dias) ? x.dias : null, desde: typeof t.desde === 'string' ? t.desde : null, n: x.n,
        ganadas: esN(x.ganadas) ? x.ganadas : Math.round(x.tasa * x.n), tasa: x.tasa, cuota_media: cu, equilibrio: cu ? 1 / cu : null };
    }
    var r = RECONSTRUIDO.ventanas[k];
    return { medido: false, dias: RECONSTRUIDO.dias, desde: RECONSTRUIDO.desde, n: r.n, ganadas: r.ganadas, tasa: r.ganadas / r.n, cuota_media: r.cuota_media, equilibrio: 1 / r.cuota_media };
  }

  var api = { VENTANAS: VENTANAS, CUOTA_MIN: CUOTA_MIN, PRINCIPALES: PRINCIPALES, PESTANAS: PESTANAS, AUSENCIAS: AUSENCIAS, MUESTRA_MIN: MUESTRA_MIN, RECONSTRUIDO: RECONSTRUIDO,
    lista: lista, comparar: comparar, acierto: acierto, disponibles: disponibles, leerPreferencias: leerPreferencias, registro: registro };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Top = api;
})(typeof window !== 'undefined' ? window : globalThis);
