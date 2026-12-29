// Pruebas de las apuestas ficticias del seguimiento (docs/seguimiento.js): qué simples, dobles y soñadora se eligen, con qué stake,
// y la foto que queda en el historial (scripts/foto_sugeridas.js).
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

test('candidatas: «más» de toda la escalera y «menos» solo si es muy claro o muy beneficioso, con cuota de 1,40 o más, ordenadas por probabilidad', () => {
  const gs = [
    grupo('Ana', 'g1', 'pts', [paso(8.5, 1.30, 0.75), paso(10.5, 1.45, 0.66), paso(12.5, 1.90, 0.50)], [10.5, 2.40, 0.34]),   // el «menos» no es claro ni paga bien
    grupo('Beto', 'g2', 'stl', [paso(1.5, 2.60, 0.30)], [1.5, 1.42, 0.72]),                                                      // muy claro
    grupo('Caro', 'g2', 'reb', [paso(6.5, 1.40, 0.66)], [6.5, 1.39, 0.80]),                                                      // el «menos» paga 1,39: afuera
    grupo('Dani', 'g3', 'blk', [], [0.5, 1.80, 0.62]),                                                                           // muy beneficioso: +11,6 %
    grupo('Ema', 'g3', 'tov', [], [2.5, 1.45, 0.71]),                                                                            // ni claro (71 %) ni beneficioso (+3 %)
  ];
  assert.deepStrictEqual(texto(S.candidatas(gs)), ['Beto menos 1.5 @1.42', 'Ana mas 10.5 @1.45', 'Caro mas 6.5 @1.4', 'Dani menos 0.5 @1.8', 'Ana mas 12.5 @1.9', 'Beto mas 1.5 @2.6']);
  assert.deepStrictEqual(texto(S.candidatas(gs, { lados: ['mas'] })).filter((t) => /menos/.test(t)), []);
  assert.deepStrictEqual(texto(S.candidatas(gs, { cuotaMin: 2 })), ['Beto mas 1.5 @2.6']);
  assert.strictEqual(S.candidatas(gs)[0].pi, null, 'el «menos» no trae probabilidad de la casa');
  assert.strictEqual(S.candidatas(gs)[1].pi, 0.65);
});

test('menosVale: 72 % o más, o valor esperado de +10 % o más con 60 % o más', () => {
  const casos = [[0.72, 1.40, true], [0.719, 1.40, false], [0.60, 1.84, true], [0.60, 1.83, false], [0.55, 2.10, false], [0.65, 1.70, true], [NaN, 1.5, false], [0.7, null, false]];
  for (const [p, cu, vale] of casos) assert.strictEqual(S.menosVale(p, cu), vale, p + ' @' + cu);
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

// un grupo con una sola línea «más de»
const mas = (j, gid, p, cu, x) => grupo(j, gid, 'pts', [paso(9.5, cu || 1.5, p)], null, x);

test('simples: cuota de 1,50 o más, una por jugador y una por partido mientras alcance; con pocos partidos se permite la segunda y la tercera', () => {
  const gs = [mas('A1', 'g1', 0.68), mas('A1', 'g1', 0.67), mas('A2', 'g1', 0.66), mas('B1', 'g2', 0.65), mas('C1', 'g3', 0.64), mas('D1', 'g4', 0.63), mas('E1', 'g5', 0.62), mas('F1', 'g6', 0.61),
    mas('Baja', 'g7', 0.70, 1.49)];
  gs[1].id = gs[0].id;                                                    // el mismo jugador en otro mercado
  const cinco = S.simples(gs);
  assert.deepStrictEqual(cinco.map((x) => x.g.j), ['A1', 'B1', 'C1', 'D1', 'E1'], 'A2 queda afuera: su partido ya tiene una; la de 1,49 también');
  assert.ok(cinco.every((x) => x.cu >= S.CUOTA_SIMPLES));
  assert.strictEqual(S.simples(gs, { cuotaMin: 1.4 })[0].g.j, 'Baja');
  // solo dos partidos: primero una de cada uno, después la segunda de cada uno, después la tercera
  const pocos = [mas('P1', 'g1', 0.68), mas('P2', 'g1', 0.67), mas('P3', 'g1', 0.66), mas('P4', 'g1', 0.65), mas('Q1', 'g2', 0.60), mas('Q2', 'g2', 0.59)];
  assert.deepStrictEqual(S.simples(pocos).map((x) => x.g.j), ['P1', 'Q1', 'P2', 'Q2', 'P3']);
  assert.deepStrictEqual(S.simples(pocos, { n: 2 }).map((x) => x.g.j), ['P1', 'Q1']);
  assert.deepStrictEqual(S.simples(pocos, { n: 0 }), []);
  assert.strictEqual(S.simples(pocos.slice(4)).length, 2, 'un solo partido con dos jugadores: salen las que hay');
});

test('simples: un «menos» como mucho, y solo si vale', () => {
  const menos = (j, gid, p) => grupo(j, gid, 'stl', [], [1.5, 1.5, p]);
  const gs = [menos('U1', 'g1', 0.76), menos('U2', 'g2', 0.75), menos('U3', 'g3', 0.71)].concat(['g4', 'g5', 'g6', 'g7', 'g8'].map((g, i) => mas('M' + i, g, 0.60 - i / 100)));
  assert.deepStrictEqual(S.simples(gs).map((x) => x.g.j), ['U1', 'M0', 'M1', 'M2', 'M3']);
});

test('simples: a igual probabilidad gana la que paga más, y el orden no depende del orden de los datos', () => {
  const gs = [mas('Zeta', 'g1', 0.65, 1.50), mas('Alfa', 'g2', 0.65, 1.50), mas('Beta', 'g3', 0.65, 1.58)];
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
  const x = S.simples([mas('Uno', 'g1', 0.685)])[0];
  assert.deepStrictEqual([x.stake, x.ve], [3, 0.0275]);
});

// La mejor combinada por fuerza bruta (todas las de nMin a nMax patas), para comparar
function fuerzaBruta(cands, nMin, nMax, cuotaMin) {
  let mejor = 0;
  (function ir(i, legs, p, cu, u) {
    if (legs.length >= nMin && cu >= cuotaMin - 1e-9 && p > mejor) mejor = p;
    if (legs.length === nMax) return;
    for (let k = i; k < cands.length; k++) {
      const x = cands[k], u2 = u + (x.lado === 'menos' ? 1 : 0);
      if (u2 <= S.MENOS.max && !legs.includes(x.g.gid)) ir(k + 1, legs.concat(x.g.gid), p * x.p, cu * x.cu, u2);
    }
  })(0, [], 1, 1, 0);
  return mejor;
}

test('mejorCombinada: la más probable con esa cuota o más, una pata por partido y un «menos» como mucho (igual que probar todas)', () => {
  let s = 7; const azar = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let v = 0; v < 40; v++) {
    const gs = [];
    for (let i = 0; i < 12; i++) {
      const p = 0.45 + azar() * 0.25, cu = (x) => +Math.max(1.4, (0.9 + azar() * 0.12) / x).toFixed(2);
      gs.push(azar() < 0.3 ? grupo('J' + i, 'g' + (i % 6), 'stl', [], [1.5, cu(p), 0.72 + azar() * 0.05]) : mas('J' + i, 'g' + (i % 6), p, cu(p)));
    }
    const cands = S.candidatas(gs);
    for (const [a, b, T] of [[2, 2, 1.95], [3, 6, 5], [3, 4, 9]]) {
      const legs = S.mejorCombinada(cands, a, b, T), esperado = fuerzaBruta(cands, a, b, T);
      if (!legs) { assert.strictEqual(esperado, 0); continue; }
      assert.ok(Math.abs(legs.reduce((x, l) => x * l.p, 1) - esperado) < 1e-9, `vuelta ${v}, ${a}-${b} a ${T}`);
      assert.ok(legs.reduce((x, l) => x * l.cu, 1) >= T - 1e-6 && legs.length >= a && legs.length <= b);
      assert.strictEqual(new Set(legs.map((l) => l.g.gid)).size, legs.length, 'una por partido');
      assert.ok(legs.filter((l) => l.lado === 'menos').length <= 1);
    }
  }
  assert.strictEqual(S.mejorCombinada([], 2, 2, 1.95), null);
});

test('dobles: hasta 3, de partidos distintos, cuota de 1,95 o más y sin repetir jugadores entre ellas', () => {
  const gs = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7'].map((g, i) => mas('J' + i, g, 0.68 - i / 100, 1.40 + i / 100));
  const ds = S.dobles(gs);
  assert.deepStrictEqual(ds.map((d) => d.legs.map((x) => x.g.j).join('+')), ['J0+J1', 'J2+J3', 'J4+J5']);
  ds.forEach((d) => { assert.strictEqual(d.stake, 2); assert.ok(d.cuota >= 1.95); });
  assert.deepStrictEqual([ds[0].cuota, ds[0].p], [Math.round(1.40 * 1.41 * 1e3) / 1e3, Math.round(0.68 * 0.67 * 1e4) / 1e4]);
  assert.strictEqual(S.dobles(gs.slice(0, 3)).length, 1, 'con tres jugadores alcanza para una sola');
  assert.deepStrictEqual(S.dobles([mas('A', 'g1', 0.6), mas('B', 'g1', 0.6)]), [], 'dos del mismo partido no se combinan');
  [null, undefined, 'x', {}].forEach((x) => { assert.deepStrictEqual(S.dobles(x), []); assert.deepStrictEqual(S.sonadora(x), []); });
});

test('soñadora: una de cuota 5 o más, de 3 a 6 patas; con dos partidos, de 2', () => {
  const gs = ['g1', 'g2', 'g3', 'g4'].map((g, i) => grupo('J' + i, g, 'pts', [paso(9.5, 1.45, 0.65), paso(14.5, 1.80, 0.52), paso(19.5, 2.60, 0.36)]));
  const una = S.sonadora(gs);
  assert.strictEqual(una.length, 1);
  assert.ok(una[0].cuota >= 5 && una[0].legs.length >= 3 && una[0].stake === 0.5);
  const dos = S.sonadora(gs.slice(0, 2));
  assert.deepStrictEqual([dos.length, dos[0].legs.length, dos[0].cuota], [1, 2, 6.76]);
  assert.deepStrictEqual(S.sonadora(gs.slice(0, 1)), []);
});

test('foto: el bloque «seg» que queda en el historial', () => {
  const gs = ['g1', 'g2', 'g3', 'g4'].map((gid, i) => mas('J' + i, gid, 0.66 - i / 100, 1.8, { eq: 'E' + i }));
  const f = S.foto(gs);
  assert.deepStrictEqual(Object.keys(f), ['v', 'regla', 'simples', 'dobles', 'sonadora']);
  assert.deepStrictEqual([f.v, f.regla], [2, S.REGLA]);
  assert.deepStrictEqual(f.simples[0], { id: gs[0].id, j: 'J0', eq: 'E0', gid: 'g1', m: 'pts', per: null, L: 9.5, lado: 'mas', cu: 1.8, p: 0.66, pi: 0.65, stake: 3 });
  assert.strictEqual(f.dobles.length, 2);
  assert.strictEqual(f.sonadora.length, 1);
  assert.deepStrictEqual(Object.keys(f.dobles[0]), ['stake', 'cuota', 'p', 'legs']);
  assert.deepStrictEqual(f.dobles[0].legs[0], { id: gs[0].id, j: 'J0', eq: 'E0', gid: 'g1', m: 'pts', per: null, L: 9.5, lado: 'mas', cu: 1.8, p: 0.66, pi: 0.65 });
  assert.strictEqual(S.foto([]), null);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(f)), f);
});

// ---------------------------------------------------------------- foto del historial (scripts/foto_sugeridas.js)
function hoy(estados) {
  const partidos = estados.map((e, i) => ({ gid: 'g' + (i + 1), estado: e }));
  const grupos = partidos.map((p, i) => mas('H' + i, p.gid, 0.68 - i / 100));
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
  const h3 = hoy([1, 1, 1]); h3.grupos[1].pasos[0].p = 0.75;
  const r3 = Foto.actualizarFoto(r1.foto, h3, 'x');
  assert.ok(r3.cambio);
  assert.strictEqual(r3.foto.seg.simples[0].j, 'H1');
  // empezó un partido: no se toca más, aunque los datos digan otra cosa
  const h4 = hoy([2, 1, 1]); h4.grupos[2].pasos[0].p = 0.9;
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
