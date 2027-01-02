// Pruebas de «líneas que mejoran por las bajas» y del estado de lesión de un jugador (docs/app.js). Ejecutar: node --test tests/bajas.test.js
const test = require('node:test');
const assert = require('node:assert');
const U = require('../docs/app.js');

const paso = (L, cu, p, c, extra) => Object.assign({ L, cu, p, c, ju: +(1 / p).toFixed(2), edge: p - 1 / cu / 1.05, ev: p * cu - 1,
  h: { l5: 0.8, l10: 0.7, l20: 0.65, t: 0.6, u50: 0.6 }, n: { l5: 5, l10: 10, l20: 20, t: 20, u50: 40 } }, extra || {});
function grupo(id, j, eq, riv, gid, m, L, pasos, extra) {
  return Object.assign({ id, j, eq, riv, loc: true, gid, pos: 'G', m, mn: m, per: null, L, mu: L + 1, pt: L, p10: L, n: 20, ult: [L + 2, L - 1, L + 3, L, L + 1],
    min: 32, rol: 'titular probable', est: null, mod: 'completo', fl: [], rec: pasos[0].L, mejor: { segura: pasos[0].L, valor: pasos[0].L, rec: pasos[0].L },
    pasos, tg: [[20, 30, 1, 5, 0, '2026-12-01', 'XXX', 1]] }, extra || {});
}
function mundo() {
  const gs = [
    grupo(1, 'Kenrich Williams', 'OKC', 'CHA', 'g1', 'pts', 8.5, [paso(6.5, 1.35, 0.78, 'verde'), paso(8.5, 1.9, 0.6, 'verde')],
      { bj: { v: 1.88, min: 3.1, sin: ['Alex Caruso'], t: 'real' }, mejor: { segura: 6.5, valor: 8.5, rec: 8.5 }, rec: 8.5 }),
    grupo(2, 'Dennis Schröder', 'CHA', 'OKC', 'g1', 'pa', 10.5, [paso(8.5, 1.5, 0.7, 'verde')], { bj: { v: 0.2, min: 1, sin: ['Coby White'], t: 'mezcla' } }),   // subida chica: no entra
    grupo(3, 'Isaiah Hartenstein', 'OKC', 'CHA', 'g1', 'reb', 9.5, [paso(8.5, 1.55, 0.72, 'verde'), paso(10.5, 2.2, 0.5, 'rojo')], { rec: 8.5 }),
    grupo(4, 'Jugador En Vivo', 'BOS', 'MIA', 'g2', 'pts', 20.5, [paso(18.5, 1.4, 0.75, 'verde')], { bj: { v: 3, min: 5, sin: ['Estrella'], t: 'real' } }),
    grupo(5, 'Dudoso Questionable', 'CHA', 'OKC', 'g1', 'ast', 5.5, [paso(4.5, 1.5, 0.7, 'verde')], { est: 'Questionable', bj: { v: 2, min: 4, sin: ['Coby White'], t: 'real' } }),
    grupo(6, 'Jugador Triples', 'CHA', 'OKC', 'g1', 'fg3m', 2.5, [paso(1.5, 1.4, 0.7, 'verde')], { tg: undefined, bj: { v: 0.9, sin: ['Coby White'], t: 'real' } }),
    grupo(7, 'Otro Rebotero', 'CHA', 'OKC', 'g1', 'reb', 7.5, [paso(6.5, 1.45, 0.7, 'verde')], { bj: { v: 1.0, min: 2, sin: ['Coby White', 'Kon Knueppel'], t: 'estimado' } })
  ];
  const estados = { g2: 2 };
  return { grupos: gs, estadoDe: (gid) => estados[gid] || 0 };
}

// ------------------------------------------------------------------ líneas que mejoran por las bajas
test('beneficiadosBajas: solo subida relevante, partido libre, jugador sano, mercado principal, con la mejor línea', () => {
  const m = mundo();
  const r = U.beneficiadosBajas(m.grupos, { excluir: (g) => !!m.estadoDe(g.gid) });
  assert.deepStrictEqual(r.map((x) => x.g.j), ['Kenrich Williams', 'Otro Rebotero']);       // ordenados por subida relativa (22% y 13%)
  assert.strictEqual(r[0].s.L, 8.5);                                                         // la de «mejor valor»
  assert.deepStrictEqual(r[0].sin, ['Alex Caruso']);
  assert.ok(r[0].rel > r[1].rel);
});
test('beneficiadosBajas: ignora datos rotos y respeta límite y umbrales', () => {
  const m = mundo();
  assert.deepStrictEqual(U.beneficiadosBajas(null), []);
  assert.deepStrictEqual(U.beneficiadosBajas([{ bj: 5 }, null, { id: 1, m: 'pts', bj: { v: 'x', sin: ['A'] } }]), []);
  assert.strictEqual(U.beneficiadosBajas(m.grupos, { limite: 1, excluir: (g) => !!m.estadoDe(g.gid) }).length, 1);
  assert.strictEqual(U.beneficiadosBajas(m.grupos, { minRel: 0.5 }).length, 0);              // ninguna sube un 50% de su línea
  assert.strictEqual(U.beneficiadosBajas(m.grupos, { minRel: 0.01, pmin: 0.9 }).length, 0);  // y ninguna línea llega a 90%
});
test('fSigno', () => {
  assert.strictEqual(U.fSigno(1.88), '+1,9');
  assert.strictEqual(U.fSigno(-0.72), '−0,7');
  assert.strictEqual(U.fSigno(null), '—');
});

// ------------------------------------------------------------------ estado de lesión
test('estadoJugador: cuestionable, dudoso, probable, baja y sin reporte', () => {
  assert.strictEqual(U.estadoJugador({ est: 'Questionable' }).txt, 'Cuestionable');
  assert.strictEqual(U.estadoJugador({ est: 'Questionable' }).nivel, 'medio');
  assert.strictEqual(U.estadoJugador({ est: 'Doubtful' }).txt, 'Dudoso');
  assert.strictEqual(U.estadoJugador({ est: 'Doubtful' }).nivel, 'alto');
  assert.strictEqual(U.estadoJugador({ est: 'Probable' }).nivel, 'bajo');
  assert.strictEqual(U.estadoJugador({ est: 'Out' }).txt, 'Baja');
  assert.strictEqual(U.estadoJugador({ est: 'Algo Nuevo' }).txt, 'Algo Nuevo');
  const s = U.estadoJugador({ est: null });
  assert.strictEqual(s.txt, 'Sin lesión reportada'); assert.strictEqual(s.nivel, 'ok'); assert.strictEqual(s.crudo, null);
});
test('estadoJugador: si el estado lo puso ESPN (más reciente), se dice', () => {
  const e = U.estadoJugador({ est: 'Out', est_f: 'ESPN' });
  assert.strictEqual(e.txt, 'Baja'); assert.strictEqual(e.fuente, 'ESPN'); assert.match(e.ayuda, /Dato de ESPN, más reciente que el reporte de LudoProps/);
  assert.strictEqual(U.estadoJugador({ est: 'Out' }).fuente, null);
});
