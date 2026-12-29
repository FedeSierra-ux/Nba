// Pruebas de las apuestas ficticias del seguimiento (docs/seguimiento.js): qué 5 simples se eligen, con qué stake, las combinadas que se arman
// con ellas y la foto que queda en el historial (scripts/foto_sugeridas.js).
// Ejecutar: node --test tests/seguimiento.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../docs/seguimiento.js');
const Foto = require('../scripts/foto_sugeridas.js');

const paso = (L, cu, p, x) => Object.assign({ L, cu, p, pi: +(p - 0.01).toFixed(3), c: 'verde' }, x || {});
let n = 0;
function grupo(j, gid, m, pasos, menos, x) {
  const g = Object.assign({ id: ++n, j, eq: 'AAA', riv: 'BBB', gid, m, mn: m, per: null, est: null, mod: 'completo', pasos: pasos || [] }, x || {});
  if (menos) g.menos = { L: menos[0], cu: menos[1], p: menos[2], c: 'verde', ju: 1.4 };
  return g;
}
const texto = (l) => l.map((x) => `${x.g.j} ${x.lado} ${x.L} @${x.cu}`);

test('candidatas: «más» de toda la escalera y «menos» de la línea principal, con cuota de 1,40 o más, ordenadas por probabilidad', () => {
  const gs = [
    grupo('Ana', 'g1', 'pts', [paso(8.5, 1.30, 0.75), paso(10.5, 1.45, 0.66), paso(12.5, 1.90, 0.50)], [10.5, 2.40, 0.34]),
    grupo('Beto', 'g2', 'stl', [paso(1.5, 2.60, 0.30)], [1.5, 1.42, 0.70]),
    grupo('Caro', 'g2', 'reb', [paso(6.5, 1.40, 0.66)], [6.5, 1.39, 0.69]),                 // el «menos» paga 1,39: afuera
  ];
  assert.deepStrictEqual(texto(S.candidatas(gs)), ['Beto menos 1.5 @1.42', 'Ana mas 10.5 @1.45', 'Caro mas 6.5 @1.4', 'Ana mas 12.5 @1.9', 'Ana menos 10.5 @2.4', 'Beto mas 1.5 @2.6']);
  assert.deepStrictEqual(texto(S.candidatas(gs, { lados: ['mas'] })).filter((t) => /menos/.test(t)), []);
  assert.deepStrictEqual(texto(S.candidatas(gs, { cuotaMin: 2 })), ['Ana menos 10.5 @2.4', 'Beto mas 1.5 @2.6']);
  assert.strictEqual(S.candidatas(gs)[0].pi, null, 'el «menos» no trae probabilidad de la casa');
  assert.strictEqual(S.candidatas(gs)[1].pi, 0.65);
});

test('candidatas: afuera los de un cuarto, los mercados que no se pueden corregir, los lesionados y lo que excluya la página', () => {
  const gs = [
    grupo('Cuarto', 'g1', 'pts', [paso(4.5, 1.5, 0.7)], null, { per: '1Q' }),
    grupo('Dos puntos', 'g1', 'fg2a', [paso(4.5, 1.5, 0.7)], [4.5, 1.5, 0.7]),
    grupo('Triples intentados', 'g1', 'fg3a', [paso(4.5, 1.5, 0.7)]),
    grupo('Cuestionable', 'g1', 'pts', [paso(4.5, 1.5, 0.7)], null, { est: 'Questionable' }),
    grupo('Baja', 'g1', 'pts', [paso(4.5, 1.5, 0.7)], null, { est: 'Out' }),
    grupo('Probable', 'g1', 'pts', [paso(4.5, 1.5, 0.69)], null, { est: 'Probable' }),
    grupo('Empezado', 'g9', 'pts', [paso(4.5, 1.5, 0.7)]),
    grupo('Sin partido', null, 'pts', [paso(4.5, 1.5, 0.7)]),
    grupo('Rara', 'g1', 'pts', [paso(4.5, 1.5, NaN), paso('x', 1.5, 0.7), paso(4.5, null, 0.7), paso(4.5, 1.5, 1), null, 7]),
    null, 7, 'x',
  ];
  assert.deepStrictEqual(texto(S.candidatas(gs, { excluir: (g) => g.gid === 'g9' })), ['Probable mas 4.5 @1.5']);
  [null, undefined, 'x', {}, 7].forEach((x) => assert.deepStrictEqual(S.simples(x), []));
});

test('los mercados que se pueden seguir son exactamente los que resultados.py sabe corregir', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'resultados.py'), 'utf8');
  const est = /^ESTADISTICAS = \(([^)]+)\)/m.exec(src), combos = /^COMBOS = \{(.+)\}$/m.exec(src);
  assert.ok(est && combos, 'resultados.py define ESTADISTICAS y COMBOS');
  const lista = est[1].split(',').map((x) => x.trim().replace(/"/g, '')).filter((x) => x && x !== 'min');
  const claves = Array.from(combos[1].matchAll(/"(\w+)":\s*\(/g)).map((m) => m[1]);
  assert.deepStrictEqual(S.CALIFICABLES.slice().sort(), lista.concat(claves).sort());
});

test('simples: una por jugador y una por partido mientras alcance; con pocos partidos se permite la segunda y la tercera', () => {
  const gs = [
    grupo('A1', 'g1', 'stl', [], [1.5, 1.42, 0.72]), Object.assign(grupo('A1', 'g1', 'pts', [paso(9.5, 1.40, 0.71)]), { id: 1001 }),
    grupo('A2', 'g1', 'stl', [], [1.5, 1.42, 0.70]),
    grupo('B1', 'g2', 'blk', [], [0.5, 1.50, 0.69]),
    grupo('C1', 'g3', 'tov', [], [2.5, 1.45, 0.68]),
    grupo('D1', 'g4', 'reb', [paso(5.5, 1.44, 0.67)]),
    grupo('E1', 'g5', 'ast', [paso(3.5, 1.41, 0.66)]),
    grupo('F1', 'g6', 'pts', [paso(7.5, 1.40, 0.65)]),
  ];
  gs[1].id = gs[0].id;                                                    // el mismo jugador en otro mercado
  const cinco = S.simples(gs);
  assert.deepStrictEqual(texto(cinco), ['A1 menos 1.5 @1.42', 'B1 menos 0.5 @1.5', 'C1 menos 2.5 @1.45', 'D1 mas 5.5 @1.44', 'E1 mas 3.5 @1.41']);
  assert.strictEqual(new Set(cinco.map((x) => x.g.gid)).size, 5, 'A2 (0,70) queda afuera: su partido ya tiene una');
  // solo dos partidos: primero una de cada uno, después la segunda de cada uno, después la tercera
  const pocos = [grupo('P1', 'g1', 'stl', [], [1.5, 1.42, 0.72]), grupo('P2', 'g1', 'stl', [], [1.5, 1.42, 0.71]), grupo('P3', 'g1', 'stl', [], [1.5, 1.42, 0.70]),
    grupo('P4', 'g1', 'stl', [], [1.5, 1.42, 0.69]), grupo('Q1', 'g2', 'stl', [], [1.5, 1.42, 0.60]), grupo('Q2', 'g2', 'stl', [], [1.5, 1.42, 0.59])];
  assert.deepStrictEqual(S.simples(pocos).map((x) => x.g.j), ['P1', 'Q1', 'P2', 'Q2', 'P3']);
  assert.deepStrictEqual(S.simples(pocos, { n: 2 }).map((x) => x.g.j), ['P1', 'Q1']);
  assert.deepStrictEqual(S.simples(pocos, { n: 0 }), []);
  // un solo partido con dos jugadores: salen las que hay
  assert.strictEqual(S.simples(pocos.slice(4)).length, 2);
});

test('simples: a igual probabilidad gana la que paga más, y el orden no depende del orden de los datos', () => {
  const gs = [grupo('Zeta', 'g1', 'pts', [paso(9.5, 1.40, 0.70)]), grupo('Alfa', 'g2', 'pts', [paso(9.5, 1.40, 0.70)]), grupo('Beta', 'g3', 'pts', [paso(9.5, 1.48, 0.70)])];
  const a = S.simples(gs).map((x) => x.g.j), b = S.simples(gs.slice().reverse()).map((x) => x.g.j);
  assert.deepStrictEqual(a, ['Beta', 'Alfa', 'Zeta']);
  assert.deepStrictEqual(b, a);
});

test('stake de una simple: 3 u con valor esperado de +1 % o más, 2 u desde −2 %, 1 u por debajo', () => {
  assert.strictEqual(S.stakeSimple(0.70, 1.45), 3);             // +1,5 %
  assert.strictEqual(S.stakeSimple(0.70, 1.42), 2);             // −0,6 %
  assert.strictEqual(S.stakeSimple(0.70, 1.40), 2);             // −2,0 % justo
  assert.strictEqual(S.stakeSimple(0.69, 1.40), 1);             // −3,4 %
  assert.strictEqual(S.stakeSimple(0.505, 2.00), 3);            // +1,0 % justo
  assert.strictEqual(S.stakeSimple(null, 1.4), 1);
  assert.strictEqual(S.stakeSimple(0.7, undefined), 1);
  const x = S.simples([grupo('Uno', 'g1', 'pf', [], [2.5, 1.5, 0.685])])[0];
  assert.deepStrictEqual([x.stake, x.ve], [3, 0.0275]);
});

test('combinadas: doble, triple y las cinco con las primeras simples; solo si las patas son de partidos distintos', () => {
  const gs = ['g1', 'g2', 'g3', 'g4', 'g5'].map((gid, i) => grupo('J' + i, gid, 'stl', [], [1.5, 1.40 + i / 100, 0.72 - i / 100]));
  const cs = S.combinadas(S.simples(gs));
  assert.deepStrictEqual(cs.map((c) => [c.id, c.nombre, c.n, c.stake, c.legs.length]), [['doble', 'Doble', 2, 2, 2], ['triple', 'Triple', 3, 1, 3], ['cinco', 'Las cinco', 5, 0.5, 5]]);
  assert.strictEqual(cs[0].cuota, Math.round(1.40 * 1.41 * 1e3) / 1e3);
  assert.strictEqual(cs[0].p, Math.round(0.72 * 0.71 * 1e4) / 1e4);
  assert.ok(Math.abs(cs[2].cuota - 1.40 * 1.41 * 1.42 * 1.43 * 1.44) < 1e-3);
  // tres partidos: hay doble y triple, pero no «las cinco» (dos patas repetirían partido)
  const tres = S.simples(gs.slice(0, 3).concat([grupo('K1', 'g1', 'stl', [], [1.5, 1.4, 0.6]), grupo('K2', 'g2', 'stl', [], [1.5, 1.4, 0.59])]));
  assert.strictEqual(tres.length, 5);
  assert.deepStrictEqual(S.combinadas(tres).map((c) => c.id), ['doble', 'triple']);
  assert.deepStrictEqual(S.combinadas(S.simples(gs.slice(0, 1))), []);
  [null, undefined, 'x', {}].forEach((x) => assert.deepStrictEqual(S.combinadas(x), []));
});

test('sugeridas que se siguen: una por nivel (la primera variante), con su stake', () => {
  const legs = (...ms) => ms.map((m, k) => ({ id: k + 1, gid: 'g' + k, m: m, per: null, L: 9.5, cu: 1.5, p: 0.6 }));
  const sug = [{ id: 'segura', n: 3, legs: legs('pts', 'reb', 'ast') }, { id: 'segura', n: 4, legs: legs('pts', 'reb', 'ast', 'pra') },
    { id: 'intermedia', n: 4, legs: legs('pts', 'reb', 'ast', 'fg2m') }, { id: 'intermedia', n: 5, legs: legs('pts', 'reb', 'ast', 'pa', 'ra') },
    { id: 'sonadora', n: 7, legs: legs('pts', 'reb') }, { id: 'otra', legs: legs('pts', 'reb') }, null, 'x'];
  assert.deepStrictEqual(S.sugeridasSeguidas(sug), [{ i: 0, id: 'segura', stake: 2 }, { i: 2, id: 'intermedia', stake: 1 }, { i: 4, id: 'sonadora', stake: 0.5 }]);
  assert.deepStrictEqual(S.sugeridasSeguidas(sug.slice(2, 5)), [{ i: 0, id: 'intermedia', stake: 1 }, { i: 2, id: 'sonadora', stake: 0.5 }]);
  // una combinada con una pata que el box score no permite corregir no se sigue (podría perder pero nunca ganar): se pasa a la otra variante
  const cuarto = legs('pts', 'reb'); cuarto[1].per = '1Q';
  const raras = [{ id: 'segura', legs: legs('pts', 'fg3a') }, { id: 'segura', legs: legs('pts', 'reb') }, { id: 'intermedia', legs: cuarto },
    { id: 'sonadora', legs: legs('pts') }, { id: 'sonadora' }, { id: 'sonadora', legs: [null, 7] }];
  assert.deepStrictEqual(S.sugeridasSeguidas(raras), [{ i: 1, id: 'segura', stake: 2 }]);
  assert.deepStrictEqual(S.sugeridasSeguidas(null), []);
  assert.strictEqual(S.stakeSugerida('constructor'), null);
  assert.strictEqual(S.stakeSugerida('__proto__'), null);
});

test('foto: el bloque «seg» que queda en el historial', () => {
  const gs = ['g1', 'g2', 'g3'].map((gid, i) => grupo('J' + i, gid, 'stl', [], [1.5, 1.42, 0.72 - i / 100], { eq: 'E' + i }));
  const dos = [{ id: 1, gid: 'g1', m: 'pts', per: null, L: 9.5, cu: 1.5, p: 0.6 }, { id: 2, gid: 'g2', m: 'reb', per: null, L: 5.5, cu: 1.5, p: 0.6 }];
  const f = S.foto(gs, [{ id: 'intermedia', legs: dos }, { id: 'sonadora', legs: dos }]);
  assert.deepStrictEqual(Object.keys(f), ['v', 'regla', 'simples', 'combinadas', 'sugeridas']);
  assert.deepStrictEqual([f.v, f.regla], [1, S.REGLA]);
  assert.deepStrictEqual(f.simples[0], { id: gs[0].id, j: 'J0', eq: 'E0', gid: 'g1', m: 'stl', per: null, L: 1.5, lado: 'menos', cu: 1.42, p: 0.72, pi: null, stake: 3 });
  assert.deepStrictEqual(f.combinadas.map((c) => Object.keys(c)), [['id', 'n', 'stake', 'cuota', 'p'], ['id', 'n', 'stake', 'cuota', 'p']]);
  assert.deepStrictEqual(f.sugeridas, [{ i: 0, id: 'intermedia', stake: 1 }, { i: 1, id: 'sonadora', stake: 0.5 }]);
  assert.strictEqual(S.foto([], []), null);
  assert.doesNotThrow(() => JSON.stringify(f));
});

// ---------------------------------------------------------------- foto del historial (scripts/foto_sugeridas.js)
function hoy(estados) {
  const partidos = estados.map((e, i) => ({ gid: 'g' + (i + 1), estado: e }));
  const grupos = partidos.map((p, i) => grupo('H' + i, p.gid, 'stl', [], [1.5, 1.42, 0.72 - i / 100]));
  return { fecha: '2026-12-29', partidos, grupos };
}

test('actualizarFoto(): las apuestas del seguimiento se renuevan hasta que empieza el primer partido y después quedan fijas', () => {
  const vacia = { fecha: '2026-12-29', lineas: [], escalera: [] };
  const h1 = hoy([1, 1, 1]);
  const r1 = Foto.actualizarFoto(vacia, h1, 'x');
  assert.ok(r1.cambio);
  assert.deepStrictEqual(r1.foto.seg.simples.map((x) => x.j), ['H0', 'H1', 'H2']);
  assert.ok(r1.mensajes.some((m) => /apuestas del seguimiento guardadas/.test(m)));
  assert.strictEqual(vacia.seg, undefined, 'no modifica la foto que recibe');
  // misma corrida otra vez: nada cambia
  const r2 = Foto.actualizarFoto(r1.foto, h1, 'x');
  assert.ok(!r2.cambio && r2.mensajes.some((m) => /no cambiaron/.test(m)));
  // cambia una cuota antes del primer partido: se renueva
  const h3 = hoy([1, 1, 1]); h3.grupos[1].menos.p = 0.75;
  const r3 = Foto.actualizarFoto(r1.foto, h3, 'x');
  assert.ok(r3.cambio);
  assert.strictEqual(r3.foto.seg.simples[0].j, 'H1');
  // empezó un partido: no se toca más, aunque los datos digan otra cosa
  const h4 = hoy([2, 1, 1]); h4.grupos[2].menos.p = 0.9;
  const r4 = Foto.actualizarFoto(r3.foto, h4, 'x');
  assert.ok(!r4.cambio);
  assert.deepStrictEqual(r4.foto.seg, r3.foto.seg);
  assert.ok(r4.mensajes.some((m) => /seguimiento ya estaban guardadas y hay partidos empezados/.test(m)));
  // la foto no las tenía y ya hay partidos en juego: se arman con los que faltan
  const r5 = Foto.actualizarFoto(vacia, hoy([3, 2, 1]), 'x');
  assert.deepStrictEqual(r5.foto.seg.simples.map((x) => x.gid), ['g3']);
  // todos empezados: no hay nada para guardar
  const r6 = Foto.actualizarFoto(vacia, hoy([2, 3]), 'x');
  assert.strictEqual(r6.foto.seg, undefined);
  assert.ok(r6.mensajes.some((m) => /no hay apuestas para el seguimiento/.test(m)));
});

test('la página carga seguimiento.js con la misma versión que los demás', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  const v = /app\.js\?v=([\d.]+)/.exec(html);
  assert.ok(v, 'index.html carga app.js con versión');
  assert.ok(html.includes('seguimiento.js?v=' + v[1]), 'seguimiento.js?v=' + v[1]);
  assert.ok(html.indexOf('seguimiento.js') < html.indexOf('app.js'), 'antes que app.js');
});
