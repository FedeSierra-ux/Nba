// Pruebas de las funciones puras de la franja de Partidos y de la frescura de los datos (docs/pantallas.js). Ejecutar: node --test tests/pantallas.test.js
const test = require('node:test');
const assert = require('node:assert');
const U = require('../docs/app.js');
const P = require('../docs/pantallas.js');

const paso = (L, c, p, edge, cu = 1.6) => ({ L, c, p, edge, cu });
const grupo = (id, gid, m, pasos, rec, extra = {}) => Object.assign({ id, j: 'J' + id, gid, m, pasos, rec, per: null }, extra);

test('lineasVerdes: solo la recomendada verde, de mercados principales, sin períodos ni partidos empezados', () => {
  const gs = [
    grupo(1, 'a', 'pts', [paso(10.5, 'verde', 0.7, 0.05)], 10.5),
    grupo(2, 'a', 'reb', [paso(5.5, 'amarillo', 0.6, 0.05)], 5.5),                  // amarilla
    grupo(3, 'a', 'fg3m', [paso(2.5, 'verde', 0.7, 0.05)], 2.5),                    // mercado «otro»
    grupo(4, 'a', 'pts', [paso(20.5, 'verde', 0.7, 0.05)], 20.5, { per: 'Q1' }),     // período
    grupo(5, 'b', 'ast', [paso(6.5, 'verde', 0.7, 0.05)], 6.5),                      // partido empezado
    grupo(6, 'a', 'pra', [paso(30.5, 'rojo', 0.7, 0.05), paso(25.5, 'verde', 0.8, 0.05)], 25.5),
  ];
  const r = P.lineasVerdes(gs, U, (g) => g.gid === 'b');
  assert.deepStrictEqual(r.map((x) => x.g.id), [1, 6]);
  assert.strictEqual(r[1].s.L, 25.5);
});

test('resumenDia: cuenta partidos y verdes, y arma el top 3 sin ventaja alta ni jugadores repetidos', () => {
  const gs = [
    grupo(1, 'a', 'pts', [paso(10.5, 'verde', 0.70, 0.04)], 10.5),
    grupo(1, 'a', 'pra', [paso(30.5, 'verde', 0.72, 0.09)], 30.5),                  // mismo jugador, más ventaja: gana este
    grupo(2, 'a', 'reb', [paso(5.5, 'verde', 0.66, 0.20)], 5.5),                    // ventaja de más de 15 puntos: afuera del top
    grupo(3, 'b', 'ast', [paso(6.5, 'verde', 0.64, 0.06)], 6.5),
    grupo(4, 'b', 'pts', [paso(8.5, 'verde', 0.61, 0.03)], 8.5),
    grupo(5, 'b', 'reb', [paso(4.5, 'verde', 0.68, 0.05)], 4.5),
    grupo(6, 'c', 'pts', [paso(9.5, 'verde', 0.9, 0.5)], 9.5),                      // partido empezado
  ];
  const partidos = [{ gid: 'a' }, { gid: 'b' }, { gid: 'c' }];
  const r = P.resumenDia(partidos, gs, U, (gid) => (gid === 'c' ? 2 : 0));
  assert.strictEqual(r.partidos, 3);
  assert.strictEqual(r.verdes, 6);
  assert.deepStrictEqual(r.porPartido, { a: 3, b: 3, c: 0 });
  assert.deepStrictEqual(r.top.map((x) => [x.g.id, x.g.m]), [[1, 'pra'], [3, 'ast'], [5, 'reb']]);
});

test('resumenDia: sin datos no rompe', () => {
  const r = P.resumenDia(undefined, undefined, U, null);
  assert.deepStrictEqual(r, { partidos: 0, verdes: 0, top: [], porPartido: {} });
});

test('frescura: ok hasta 45 min, viejo hasta 2 h, muy viejo después o si los datos son de otro día', () => {
  const ahora = Date.parse('2026-12-21T20:00:00Z'), hace = (m) => new Date(ahora - m * 60000).toISOString();
  assert.deepStrictEqual(P.frescura(hace(3), ahora, '2026-12-21', '2026-12-21'), { estado: 'ok', min: 3 });
  assert.strictEqual(P.frescura(hace(45), ahora).estado, 'ok');
  assert.strictEqual(P.frescura(hace(46), ahora).estado, 'viejo');
  assert.strictEqual(P.frescura(hace(120), ahora).estado, 'viejo');
  assert.strictEqual(P.frescura(hace(121), ahora).estado, 'muy-viejo');
  assert.strictEqual(P.frescura(hace(5), ahora, '2026-12-19', '2026-12-21').estado, 'muy-viejo');
  assert.deepStrictEqual(P.frescura('no es una fecha', ahora), { estado: 'muy-viejo', min: null });
  assert.strictEqual(P.frescura(hace(-10), ahora).min, 0);                          // reloj adelantado: nunca negativo
});
