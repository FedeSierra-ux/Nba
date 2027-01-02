// Pruebas de la tarjeta del jugador (docs/ficha.js): las funciones puras.
// Ejecutar: node --test tests/ficha.test.js
const test = require('node:test');
const assert = require('node:assert');
const F = require('../docs/ficha.js');

const tg = (n) => Array.from({ length: n }, (_, i) => [i, 30, i % 2, 5, 0, '2026-11-' + String(i + 1).padStart(2, '0'), 'BBB', 1]);

test('partidosDe(): con registro, los últimos N con fecha, rival y localía', () => {
  const ps = F.partidosDe({ ult: [9, 9] }, tg(20));
  assert.strictEqual(ps.length, F.MAX_BARRAS);
  assert.deepStrictEqual(ps[11], { v: 19, fecha: '2026-11-20', rival: 'BBB', local: true });
  assert.strictEqual(ps[10].local, false);
  assert.strictEqual(F.partidosDe({}, tg(3)).length, 3);
  assert.deepStrictEqual(F.partidosDe({}, tg(20), 8).map((p) => p.v), [12, 13, 14, 15, 16, 17, 18, 19]);
});

test('partidosDe(): sin registro, los de g.ult, con las fechas de g.fch solo si van uno a uno', () => {
  const g = { ult: [1, 4], fch: [['2026-11-02', 'BBB', 1], ['2026-11-04', 'CCC', 0]] };
  assert.deepStrictEqual(F.partidosDe(g, null), [{ v: 1, fecha: '2026-11-02', rival: 'BBB', local: true }, { v: 4, fecha: '2026-11-04', rival: 'CCC', local: false }]);
  const sin = { v: 1, fecha: null, rival: null, local: null };
  assert.deepStrictEqual(F.partidosDe({ ult: [1], fch: g.fch }, null), [sin]);
  assert.deepStrictEqual(F.partidosDe({ ult: [1, null, 'x'] }, []), [sin]);
  [null, {}, { ult: null }, { ult: 'x' }].forEach((x) => assert.deepStrictEqual(F.partidosDe(x, null), []));
});

test('escala(): barras y línea entre 0 y 1, sin dividir por cero', () => {
  const e = F.escala([10, 20, 0], 10);
  assert.deepStrictEqual(e, { linea: 0.5, barras: [0.5, 1, 0] });
  const baja = F.escala([1, 2], 10.5);
  assert.ok(baja.linea < 0.9 && baja.linea > 0.8, 'si nadie llega a la línea, la línea igual entra en el cuadro');
  assert.deepStrictEqual(F.escala([0, 0], 0.5), { linea: 0.5, barras: [0, 0] });
});

test('defensa(): 1 = el que más permite (bueno para un «más de»), 30 = el que menos', () => {
  assert.deepStrictEqual([1, 10, 11, 20, 21, 30].map((p) => F.defensa({ dvp: p }).nivel), ['bueno', 'bueno', 'medio', 'medio', 'malo', 'malo']);
  assert.strictEqual(F.defensa({ dvp: 8 }).puesto, 8);
  [null, {}, { dvp: null }, { dvp: 0 }, { dvp: 31 }, { dvp: 8.5 }, { dvp: '8' }, { dvp: NaN }].forEach((g) => assert.strictEqual(F.defensa(g), null));
});

test('posicionTxt() y barrasPorAncho()', () => {
  assert.deepStrictEqual(['G', 'F', 'C', 'G-F', '', null].map(F.posicionTxt), ['los bases y escoltas', 'los aleros', 'los pívots', 'los bases y escoltas', 'su posición', 'su posición']);
  assert.deepStrictEqual([320, 390, 1280].map(F.barrasPorAncho), [8, 10, 12]);
});

test('barras(): verde si supera la línea, rojo si no, y la descripción para el lector de pantalla', () => {
  global.NbaUtil = global.NbaUtil || require('../docs/app.js');
  const h = F.barras([{ v: 12, fecha: '2026-12-30', rival: 'B<B', local: false }, { v: 9, fecha: '2026-12-31', rival: 'CCC', local: true }], 9.5, true);
  assert.strictEqual((h.match(/bb-c ok/g) || []).length, 1); assert.strictEqual((h.match(/bb-c no/g) || []).length, 1);
  assert.ok(h.includes('12 el 30/12 @B&#60;B; 9 el 31/12 vs CCC. Línea 9,5.')); assert.ok(!h.includes('B<B'));
  assert.match(F.barras([], 9.5), /Sin partidos/);
});
