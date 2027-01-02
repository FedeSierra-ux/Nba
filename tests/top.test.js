// Pruebas de «Las 10 que más vienen saliendo» (docs/top.js) y de su foto en el historial (scripts/foto_sugeridas.js).
// Ejecutar: node --test tests/top.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Top = require('../docs/top.js');
const U = require('../docs/app.js');
const Pantallas = require('../docs/pantallas.js');
const Foto = require('../scripts/foto_sugeridas.js');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'foto_sugeridas.js');

// un paso con las tres ventanas completas (10, 15 y 20 partidos); `x` pisa lo que haga falta
function paso(L, cu, p, h, x) {
  const hh = typeof h === 'number' ? { l10: h, l15: h, l20: h } : h;
  return Object.assign({ L, cu, p, pi: +(p - 0.01).toFixed(3), c: 'verde', h: Object.assign({ l5: 0.8, t: 0.7, u50: 0.7 }, hh), n: { l5: 5, l10: 10, l15: 15, l20: 20, t: 30, u50: 50 } }, x || {});
}
let gid = 0;
function grupo(id, j, m, pasos, x) {
  return Object.assign({ id, j, eq: 'AAA', riv: 'BBB', loc: true, gid: 'g' + (++gid % 3), m, mn: m.toUpperCase(), per: null, est: null, mod: 'completo', pasos }, x || {});
}
const nombres = (l) => l.map((x) => x.g.j);
const lineas = (l) => l.map((x) => x.g.j + ' ' + x.g.m + ' ' + x.s.L);

test('constantes: ventanas, cuota mínima y mercados principales iguales a los del resto de la página', () => {
  assert.deepStrictEqual(Top.VENTANAS, [{ k: 'l10', n: 10 }, { k: 'l15', n: 15 }, { k: 'l20', n: 20 }]);
  assert.strictEqual(Top.CUOTA_MIN, 1.40);
  assert.strictEqual(Top.CUOTA_MIN, U.CUOTA_PREF, 'la misma cuota que se prioriza en Líneas y en las sugeridas');
  assert.deepStrictEqual(Top.PRINCIPALES, Pantallas.PRINCIPALES, 'los mismos «Principales» que la franja de Partidos (pantallas.js)');
  assert.deepStrictEqual(Top.PRINCIPALES, U.MERC_BAJAS, 'y que «Líneas que mejoran por las bajas» (app.js)');
  // el filtro «Principales» de Líneas (app.js) es una lista interna: se lee del código para que no se separen
  const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8');
  const m = /var PRINCIPALES = (\[[^\]]+\]);/.exec(src);
  assert.ok(m, 'app.js define PRINCIPALES');
  assert.deepStrictEqual(JSON.parse(m[1].replace(/'/g, '"')), Top.PRINCIPALES);
});

test('forma del resultado: {g, s, v, h, n} y ventana l10 por defecto', () => {
  const g = grupo(1, 'Ana', 'pts', [paso(10.5, 1.5, 0.6, { l10: 0.9, l15: 0.8, l20: 0.7 })]);
  const r = Top.lista([g]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].g, g); assert.strictEqual(r[0].s, g.pasos[0]);
  assert.deepStrictEqual([r[0].v, r[0].h, r[0].n], ['l10', 0.9, 10]);
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['g', 'h', 'n', 's', 'v']);
  const r15 = Top.lista([g], { ventana: 'l15' })[0], r20 = Top.lista([g], { ventana: 'l20' })[0];
  assert.deepStrictEqual([r15.v, r15.h, r15.n], ['l15', 0.8, 15]);
  assert.deepStrictEqual([r20.v, r20.h, r20.n], ['l20', 0.7, 20]);
  assert.strictEqual(Top.lista([g], { ventana: 'l5' })[0].v, 'l10', 'una ventana que no existe → l10');
  assert.deepStrictEqual(Top.lista(null), []); assert.deepStrictEqual(Top.lista([null, {}, { id: 1, pasos: 'x' }]), []);
});

test('cuota mínima: 1,40 entra, 1,39 no; sin cuota o cuota ilegible tampoco; cuotaMin se puede cambiar', () => {
  const gs = [
    grupo(1, 'Justa', 'pts', [paso(5.5, 1.40, 0.6, 0.8)]),
    grupo(2, 'Baja', 'pts', [paso(5.5, 1.39, 0.7, 1)]),
    grupo(3, 'Sin', 'pts', [paso(5.5, null, 0.7, 1)]),
    grupo(4, 'Texto', 'pts', [paso(5.5, '1.80', 0.7, 1)]),
    grupo(5, 'Alta', 'pts', [paso(5.5, 2.10, 0.5, 0.7)]),
  ];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['Justa', 'Alta']);
  assert.deepStrictEqual(nombres(Top.lista(gs, { cuotaMin: 2 })), ['Alta']);
  assert.deepStrictEqual(nombres(Top.lista(gs, { cuotaMin: 1.3 })), ['Baja', 'Justa', 'Alta']);
});

test('ventana completa: con menos partidos que los pedidos no entra (7 partidos no son «10 de 10»)', () => {
  const corto = grupo(1, 'Corto', 'pts', [paso(5.5, 1.5, 0.7, 1, { n: { l10: 7, l15: 7, l20: 7 } })]);
  const doce = grupo(2, 'Doce', 'pts', [paso(5.5, 1.5, 0.6, { l10: 0.9, l15: 0.917, l20: 0.917 }, { n: { l10: 10, l15: 12, l20: 12 } })]);
  const veinte = grupo(3, 'Veinte', 'pts', [paso(5.5, 1.5, 0.6, 0.8)]);
  const sinN = grupo(4, 'SinN', 'pts', [paso(5.5, 1.5, 0.6, 1, { n: undefined })]);
  const gs = [corto, doce, veinte, sinN];
  assert.deepStrictEqual(nombres(Top.lista(gs, { ventana: 'l10' })), ['Doce', 'Veinte']);
  assert.deepStrictEqual(nombres(Top.lista(gs, { ventana: 'l15' })), ['Veinte']);
  assert.deepStrictEqual(nombres(Top.lista(gs, { ventana: 'l20' })), ['Veinte']);
});

test('acierto ilegible (null, texto, NaN) no entra', () => {
  const gs = [
    grupo(1, 'Nulo', 'pts', [paso(5.5, 1.5, 0.7, { l10: null })]),
    grupo(2, 'Texto', 'pts', [paso(5.5, 1.5, 0.7, { l10: '0.9' })]),
    grupo(3, 'NaN', 'pts', [paso(5.5, 1.5, 0.7, { l10: NaN })]),
    grupo(4, 'SinH', 'pts', [paso(5.5, 1.5, 0.7, 0.9, { h: null })]),
    grupo(5, 'Bien', 'pts', [paso(5.5, 1.5, 0.7, 0.5)]),
  ];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['Bien']);
});

test('una línea por jugador: gana su mejor paso entre todos sus mercados', () => {
  const gs = [
    grupo(1, 'Ana', 'pts', [paso(18.5, 1.45, 0.66, 0.8), paso(20.5, 1.7, 0.55, 0.6), paso(15.5, 1.2, 0.8, 1)]),   // el 10 de 10 paga 1,20: no cuenta
    grupo(1, 'Ana', 'reb', [paso(4.5, 1.5, 0.6, 0.9), paso(5.5, 1.9, 0.5, 0.7)]),
    grupo(1, 'Ana', 'ast', [paso(3.5, 1.6, 0.58, 0.8)]),
    grupo(2, 'Beto', 'pts', [paso(9.5, 1.5, 0.6, 0.85)]),
  ];
  const r = Top.lista(gs);
  assert.deepStrictEqual(lineas(r), ['Ana reb 4.5', 'Beto pts 9.5']);
  assert.strictEqual(new Set(r.map((x) => x.g.id)).size, r.length);
  // la mejor de Ana cambia con la ventana
  gs[0].pasos[0].h.l20 = 0.95;
  assert.strictEqual(lineas(Top.lista(gs, { ventana: 'l20' }))[0], 'Ana pts 18.5');
});

test('orden y desempates: acierto, probabilidad del modelo, cuota, nombre, mercado y línea', () => {
  // 1) acierto manda sobre todo lo demás
  let gs = [grupo(1, 'A', 'pts', [paso(5.5, 3, 0.9, 0.7)]), grupo(2, 'B', 'pts', [paso(5.5, 1.4, 0.4, 0.8)])];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['B', 'A']);
  // 2) mismo acierto: mayor probabilidad del modelo (aunque pague menos y el nombre venga después)
  gs = [grupo(1, 'A', 'pts', [paso(5.5, 2, 0.60, 0.8)]), grupo(2, 'B', 'pts', [paso(5.5, 1.4, 0.61, 0.8)])];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['B', 'A']);
  // 3) mismo acierto y probabilidad: mayor cuota
  gs = [grupo(1, 'A', 'pts', [paso(5.5, 1.5, 0.6, 0.8)]), grupo(2, 'B', 'pts', [paso(5.5, 1.6, 0.6, 0.8)])];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['B', 'A']);
  // 4) todo igual: nombre de la A a la Z
  gs = [grupo(1, 'Zoe', 'pts', [paso(5.5, 1.5, 0.6, 0.8)]), grupo(2, 'Ana', 'pts', [paso(5.5, 1.5, 0.6, 0.8)])];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['Ana', 'Zoe']);
  // 5) mismo jugador, todo igual: mercado de la A a la Z
  gs = [grupo(1, 'Ana', 'reb', [paso(5.5, 1.5, 0.6, 0.8)]), grupo(1, 'Ana', 'ast', [paso(5.5, 1.5, 0.6, 0.8)])];
  assert.deepStrictEqual(lineas(Top.lista(gs)), ['Ana ast 5.5']);
  // 6) mismo jugador y mercado, todo igual: la línea más baja
  gs = [grupo(1, 'Ana', 'pts', [paso(7.5, 1.5, 0.6, 0.8), paso(6.5, 1.5, 0.6, 0.8)])];
  assert.deepStrictEqual(lineas(Top.lista(gs)), ['Ana pts 6.5']);
  // los mismos niveles deciden la mejor línea de un jugador: acierto > probabilidad > cuota
  gs = [grupo(1, 'Ana', 'pts', [paso(5.5, 1.4, 0.7, 0.8), paso(6.5, 1.6, 0.6, 0.9), paso(7.5, 2, 0.65, 0.8)])];
  assert.deepStrictEqual(lineas(Top.lista(gs)), ['Ana pts 6.5']);
  gs = [grupo(1, 'Ana', 'pts', [paso(5.5, 1.4, 0.7, 0.8), paso(7.5, 2, 0.65, 0.8)])];
  assert.deepStrictEqual(lineas(Top.lista(gs)), ['Ana pts 5.5']);
  // un paso sin probabilidad del modelo pierde el desempate, pero no rompe
  gs = [grupo(1, 'A', 'pts', [paso(5.5, 1.5, null, 0.8)]), grupo(2, 'B', 'pts', [paso(5.5, 1.5, 0.3, 0.8)]), grupo(3, 'C', 'pts', [paso(5.5, 1.5, undefined, 0.8)])];
  assert.deepStrictEqual(nombres(Top.lista(gs)), ['B', 'A', 'C']);
});

test('quedan afuera: líneas de un período, ausencias firmes y lo que diga excluir()', () => {
  const base = () => [paso(5.5, 1.5, 0.7, 0.9)];
  const gs = [
    grupo(1, 'Cuarto', 'pts', base(), { per: '1Q' }),
    grupo(2, 'Baja', 'pts', base(), { est: 'Out' }),
    grupo(3, 'Suspension', 'pts', base(), { est: 'Suspension' }),
    grupo(4, 'Suspended', 'pts', base(), { est: 'Suspended' }),
    grupo(5, 'Inactivo', 'pts', base(), { est: 'Inactive' }),
    grupo(6, 'Dudoso', 'pts', base(), { est: 'Doubtful' }),
    grupo(7, 'Cuestionable', 'pts', base(), { est: 'Questionable' }),
    grupo(8, 'DiaADia', 'pts', base(), { est: 'Day-To-Day' }),
    grupo(9, 'Probable', 'pts', base(), { est: 'Probable' }),
    grupo(10, 'Sano', 'pts', base()),
    grupo(11, 'Empezado', 'pts', base(), { gid: 'empezado' }),
  ];
  assert.deepStrictEqual(nombres(Top.lista(gs)).sort(), ['Cuestionable', 'DiaADia', 'Empezado', 'Probable', 'Sano']);
  const vistos = [];
  const r = Top.lista(gs, { excluir: (g) => { vistos.push(g.j); return g.gid === 'empezado'; } });
  assert.deepStrictEqual(nombres(r).sort(), ['Cuestionable', 'DiaADia', 'Probable', 'Sano']);
  assert.ok(vistos.includes('Empezado') && !vistos.includes('Cuarto') && !vistos.includes('Baja'), 'excluir() solo se consulta para lo que podría entrar');
  assert.deepStrictEqual(Top.AUSENCIAS.slice().sort(), ['Doubtful', 'Inactive', 'Out', 'Suspended', 'Suspension']);
  // una ausencia firme en un mercado no deja pasar al jugador por otro (el estado es del jugador, viene igual en todos sus grupos)
  const dos = [grupo(1, 'Ana', 'pts', base(), { est: 'Out' }), grupo(1, 'Ana', 'reb', base(), { est: 'Out' })];
  assert.deepStrictEqual(Top.lista(dos), []);
});

test('«principales» (por defecto) solo puntos, rebotes, asistencias y combos; «todos» suma el resto, nunca los períodos', () => {
  const gs = [
    grupo(1, 'Triples', 'fg3m', [paso(1.5, 1.6, 0.6, 1)]),
    grupo(2, 'Puntos', 'pts', [paso(9.5, 1.5, 0.6, 0.8)]),
    grupo(3, 'Combo', 'pra', [paso(19.5, 1.5, 0.6, 0.9)]),
    grupo(4, 'Cuarto', '1q_pts', [paso(3.5, 1.5, 0.6, 1)], { per: '1Q' }),
    grupo(2, 'Puntos', 'stl', [paso(0.5, 1.5, 0.6, 0.95)]),
  ];
  assert.deepStrictEqual(lineas(Top.lista(gs)), ['Combo pra 19.5', 'Puntos pts 9.5']);
  assert.deepStrictEqual(lineas(Top.lista(gs, { mercados: 'principales' })), ['Combo pra 19.5', 'Puntos pts 9.5']);
  assert.deepStrictEqual(lineas(Top.lista(gs, { mercados: 'todos' })), ['Triples fg3m 1.5', 'Puntos stl 0.5', 'Combo pra 19.5']);
  assert.deepStrictEqual(lineas(Top.lista(gs, { mercados: 'cualquiera' })), ['Combo pra 19.5', 'Puntos pts 9.5'], 'un valor desconocido se trata como principales');
  Top.PRINCIPALES.forEach((m) => assert.strictEqual(Top.lista([grupo(1, 'X', m, [paso(5.5, 1.5, 0.6, 0.8)])]).length, 1, m));
});

test('datos sin l15 (hoy.json anterior): esa ventana queda vacía, las otras siguen andando', () => {
  const sin = (h) => { const p = paso(5.5, 1.5, 0.6, h); delete p.h.l15; delete p.n.l15; return p; };
  const gs = [grupo(1, 'Ana', 'pts', [sin(0.9)]), grupo(2, 'Beto', 'reb', [sin(0.8)])];
  assert.deepStrictEqual(Top.lista(gs, { ventana: 'l15' }), []);
  assert.deepStrictEqual(nombres(Top.lista(gs, { ventana: 'l10' })), ['Ana', 'Beto']);
  assert.deepStrictEqual(nombres(Top.lista(gs, { ventana: 'l20' })), ['Ana', 'Beto']);
  assert.deepStrictEqual(Top.disponibles(gs), { l10: true, l15: false, l20: true });
  gs.push(grupo(3, 'Caro', 'ast', [paso(2.5, 1.2, 0.6, 0.7)]));
  assert.deepStrictEqual(Top.disponibles(gs), { l10: true, l15: true, l20: true }, 'alcanza con que un paso la traiga');
  assert.deepStrictEqual(Top.disponibles([]), { l10: false, l15: false, l20: false });
  assert.deepStrictEqual(Top.disponibles(null), { l10: false, l15: false, l20: false });
});

test('opción n: 10 por defecto, y el número pedido', () => {
  const gs = [];
  for (let i = 1; i <= 25; i++) gs.push(grupo(i, 'J' + String(i).padStart(2, '0'), 'pts', [paso(5.5, 1.5, 0.5 + i / 100, 0.8)]));
  assert.strictEqual(Top.lista(gs).length, 10);
  assert.deepStrictEqual(nombres(Top.lista(gs, { n: 3 })), ['J25', 'J24', 'J23']);
  assert.strictEqual(Top.lista(gs, { n: 100 }).length, 25);
  assert.strictEqual(Top.lista(gs, { n: 0 }).length, 0);
  assert.strictEqual(Top.lista(gs, { n: 'x' }).length, 10);
  assert.strictEqual(Top.lista(gs.slice(0, 4)).length, 4, 'menos de 10 que cumplen: las que haya');
});

test('determinista: el orden de entrada no cambia el resultado y no modifica los datos', () => {
  const gs = [];
  for (let i = 1; i <= 30; i++) {
    const h = [0.7, 0.8, 0.9][i % 3], p = 0.55 + (i % 4) / 100, cu = 1.4 + (i % 2) / 10;
    gs.push(grupo(i, 'J' + (i % 7), ['pts', 'reb', 'ast'][i % 3], [paso(5.5, cu, p, h), paso(6.5, cu, p, h)]));
  }
  const antes = JSON.stringify(gs), ref = lineas(Top.lista(gs)).concat(Top.lista(gs).map((x) => x.g.id));
  assert.strictEqual(JSON.stringify(gs), antes);
  for (let k = 0; k < 20; k++) {
    const mezcla = gs.slice().sort((a, b) => ((a.id * 7919 * (k + 1)) % 31) - ((b.id * 7919 * (k + 1)) % 31));
    mezcla.forEach((g) => { if (k % 2) g.pasos.reverse(); });
    const r = Top.lista(mezcla);
    assert.deepStrictEqual(lineas(r).concat(r.map((x) => x.g.id)), ref, 'mezcla ' + k);
  }
});

test('acierto(): veces y partidos de un paso en una ventana', () => {
  const s = paso(5.5, 1.5, 0.6, { l10: 0.9, l15: 0.867, l20: 0.75 });
  assert.deepStrictEqual(Top.acierto(s, 'l10'), { k: 9, n: 10, p: 0.9 });
  assert.deepStrictEqual(Top.acierto(s, 'l15'), { k: 13, n: 15, p: 0.867 });
  assert.deepStrictEqual(Top.acierto(s, 'l20'), { k: 15, n: 20, p: 0.75 });
  delete s.h.l15;
  assert.strictEqual(Top.acierto(s, 'l15'), null);
  assert.strictEqual(Top.acierto(null, 'l10'), null); assert.strictEqual(Top.acierto({}, 'l10'), null);
});

test('leerPreferencias(): lo guardado en el navegador se valida', () => {
  const def = { ventana: 'l10', pestana: 'pts' };
  [null, undefined, 'l20', 7, [], {}, { ventana: 'l5', pestana: 'otros' }, { ventana: ['l15'] }, { mercados: 'todos' }].forEach((x) => assert.deepStrictEqual(Top.leerPreferencias(x), def, JSON.stringify(x)));
  Top.PESTANAS.forEach((p) => assert.deepStrictEqual(Top.leerPreferencias({ ventana: 'l15', pestana: p }), { ventana: 'l15', pestana: p }));
  assert.deepStrictEqual(Top.leerPreferencias({ ventana: 'l20', pestana: 7, otra: 1 }), { ventana: 'l20', pestana: 'pts' });
});

test('lista() con «mercado»: solo ese mercado (también los que no son principales) y una línea por jugador', () => {
  const gs = [
    grupo(1, 'Uno', 'pts', [paso(9.5, 1.5, 0.7, 0.8), paso(10.5, 1.6, 0.6, 0.7)]), grupo(1, 'Uno', 'reb', [paso(4.5, 1.5, 0.7, 1)]),
    grupo(2, 'Dos', 'fg3m', [paso(1.5, 1.5, 0.7, 0.9)]), grupo(3, 'Tres', 'pts', [paso(12.5, 1.5, 0.7, 0.9)]), grupo(4, 'Cuatro', 'pts', [paso(3.5, 1.5, 0.7, 1)], { per: '1Q' }),
  ];
  const de = (m) => lineas(Top.lista(gs, { mercado: m })).filter((x) => !/^Cuatro/.test(x));
  assert.deepStrictEqual(de('pts'), ['Tres pts 12.5', 'Uno pts 9.5'], 'el jugador entra por puntos aunque venga mejor en rebotes');
  assert.deepStrictEqual(de('reb'), ['Uno reb 4.5']); assert.deepStrictEqual(de('fg3m'), ['Dos fg3m 1.5']); assert.deepStrictEqual(de('ast'), []);
  assert.deepStrictEqual(Top.lista(gs, { mercado: null }), Top.lista(gs), 'sin mercado, la lista mezclada de siempre');
});

test('registro(): el récord medido con 30 líneas o más; si no, la reconstrucción de 18 días', () => {
  const r10 = Top.registro(null, 'l10');
  assert.deepStrictEqual([r10.medido, r10.dias, r10.ganadas, r10.n, r10.cuota_media], [false, 18, 112, 180, 1.51]);
  assert.strictEqual(Math.round(r10.tasa * 100), 62); assert.strictEqual(Math.round(r10.equilibrio * 100), 66);
  const r15 = Top.registro({}, 'l15'), r20 = Top.registro({ top: null }, 'l20');
  assert.deepStrictEqual([r15.ganadas, r15.n, r15.cuota_media, Math.round(r15.tasa * 100)], [110, 172, 1.52, 64]);
  assert.deepStrictEqual([r20.ganadas, r20.n, r20.cuota_media, Math.round(r20.tasa * 100)], [105, 167, 1.52, 63]);
  const cal = { top: { desde: '2026-12-28', ventanas: {
    l10: { dias: 6, n: 60, ganadas: 39, anuladas: 0, tasa: 0.65, casa: 0.66, p_media: 0.64, cuota_media: 1.5, roi: -0.03 },
    l15: { dias: 2, n: 20, ganadas: 15, tasa: 0.75, cuota_media: 1.5 },                 // pocas líneas: todavía no
    l20: { dias: 6, n: 58, ganadas: null, tasa: null, cuota_media: null } } } };       // campos nulos: no se usa
  const m = Top.registro(cal, 'l10');
  assert.deepStrictEqual([m.medido, m.desde, m.dias, m.ganadas, m.n, m.tasa, m.cuota_media], [true, '2026-12-28', 6, 39, 60, 0.65, 1.5]);
  assert.ok(Math.abs(m.equilibrio - 1 / 1.5) < 1e-12);
  assert.strictEqual(Top.registro(cal, 'l15').medido, false);
  assert.strictEqual(Top.registro(cal, 'l20').medido, false);
  // con tasa pero sin ganadas ni cuota: se muestra igual, sin el punto de equilibrio
  const p = Top.registro({ top: { ventanas: { l10: { n: 40, tasa: 0.6 } } } }, 'l10');
  assert.deepStrictEqual([p.medido, p.ganadas, p.n, p.cuota_media, p.equilibrio, p.desde, p.dias], [true, 24, 40, null, null, null, null]);
  assert.strictEqual(Top.registro({ top: { ventanas: { l10: { n: 29, tasa: 0.6 } } } }, 'l10').medido, false, 'con 29 todavía no');
  assert.strictEqual(Top.registro({ top: 'x' }, 'l10').medido, false);
  assert.strictEqual(Top.MUESTRA_MIN, 30);
});

// ---------------------------------------------------------------- foto del historial (scripts/foto_sugeridas.js)
function hoyDePrueba() {
  const gs = [];
  for (let i = 1; i <= 14; i++) gs.push(grupo(i, 'J' + String(i).padStart(2, '0'), ['pts', 'reb', 'ast'][i % 3], [paso(5.5, 1.5, 0.5 + i / 100, { l10: 0.9, l15: 0.8, l20: 0.7 })], { gid: i % 2 ? 'A' : 'B' }));
  gs.push(grupo(50, 'Triplero', 'fg3m', [paso(1.5, 1.6, 0.7, 1)], { gid: 'A' }));            // no es un mercado principal
  gs.push(grupo(51, 'Empezado', 'pts', [paso(9.5, 1.5, 0.9, 1)], { gid: 'C' }));            // su partido ya empezó
  return { fecha: '2026-12-28', partidos: [{ gid: 'A', estado: 1 }, { gid: 'B', estado: 1 }, { gid: 'C', estado: 2 }], grupos: gs };
}
/* El mismo día visto antes de que empiece ningún partido (sin el partido C, que en hoyDePrueba ya está en juego). */
function hoyTemprano() { const h = hoyDePrueba(); h.partidos = h.partidos.filter((p) => p.estado === 1); return h; }

test('fotoTop(): las tres ventanas, solo partidos sin empezar y mercados principales, con el formato del historial', () => {
  const hoy = hoyDePrueba(), top = Foto.fotoTop(hoy);
  assert.deepStrictEqual(Object.keys(top), ['l10', 'l15', 'l20']);
  ['l10', 'l15', 'l20'].forEach((v) => {
    assert.strictEqual(top[v].length, 10, v);
    top[v].forEach((x) => {
      assert.deepStrictEqual(Object.keys(x), ['id', 'gid', 'm', 'per', 'L', 'cu', 'p', 'pi', 'h', 'n']);
      assert.strictEqual(x.per, null);
      assert.ok(x.id !== 50 && x.id !== 51, 'ni mercados secundarios ni partidos empezados');
    });
    assert.deepStrictEqual(top[v].map((x) => x.id), Top.lista(hoy.grupos.filter((g) => g.gid !== 'C'), { ventana: v }).map((x) => x.g.id), 'la misma lista que muestra la página');
  });
  assert.deepStrictEqual(top.l10[0], { id: 14, gid: 'B', m: 'ast', per: null, L: 5.5, cu: 1.5, p: 0.64, pi: 0.63, h: 0.9, n: 10 });
  assert.deepStrictEqual([top.l15[0].h, top.l15[0].n, top.l20[0].h, top.l20[0].n], [0.8, 15, 0.7, 20]);
  // sin pi en los datos → null (no undefined: el JSON lo conserva)
  delete hoy.grupos[13].pasos[0].pi;
  assert.strictEqual(Foto.fotoTop(hoy).l10[0].pi, null);
  // todos los partidos empezados o sin datos → listas vacías
  assert.deepStrictEqual(Foto.fotoTop({ fecha: 'x', partidos: [{ gid: 'A', estado: 2 }], grupos: hoy.grupos }), { l10: [], l15: [], l20: [] });
  assert.deepStrictEqual(Foto.fotoTop({ fecha: 'x' }), { l10: [], l15: [], l20: [] });
  // un hoy.json sin l15: esa ventana queda vacía y las otras no
  const viejo = hoyDePrueba(); viejo.grupos.forEach((g) => g.pasos.forEach((s) => { delete s.h.l15; delete s.n.l15; }));
  const tv = Foto.fotoTop(viejo);
  assert.deepStrictEqual([tv.l10.length, tv.l15.length, tv.l20.length], [10, 0, 10]);
});

test('actualizarFoto(): las sugeridas, la primera foto; el top se renueva hasta que empieza el primer partido', () => {
  const hoy = hoyDePrueba(), vacia = { fecha: hoy.fecha, lineas: [], escalera: [] };
  // día nuevo: se guardan las dos cosas y la foto original no se modifica
  const r1 = Foto.actualizarFoto(vacia, hoy, 'historial/x.json'), sug1 = Foto.fotoSugeridas(hoy);
  assert.strictEqual(r1.cambio, true);
  assert.deepStrictEqual(Object.keys(vacia), ['fecha', 'lineas', 'escalera']);
  assert.deepStrictEqual(r1.foto.top, Foto.fotoTop(hoy));
  assert.ok(sug1.length > 0, 'los datos de prueba arman alguna sugerida');
  assert.deepStrictEqual(r1.foto.sugeridas, sug1);
  assert.strictEqual(r1.mensajes[0], '2026-12-28: ' + sug1.length + ' combinadas sugeridas guardadas en historial/x.json.', 'el mensaje de siempre de las sugeridas');
  assert.deepStrictEqual(r1.mensajes.slice(1, 1 + sug1.length), sug1.map((c) => `  ${c.nombre} ${c.n} patas: cuota ${c.cuota}, p ${c.p}`));
  // sin sugeridas posibles (todas las líneas rojas) el top se guarda igual
  const rojas = hoyDePrueba(); rojas.grupos.forEach((g) => g.pasos.forEach((s) => { s.c = 'rojo'; }));
  const r0 = Foto.actualizarFoto(vacia, rojas, 'x');
  assert.deepStrictEqual([r0.cambio, 'sugeridas' in r0.foto, r0.foto.top.l10.length], [true, false, 10]);
  assert.ok(r0.mensajes.includes('2026-12-28: no hay combinadas sugeridas con partidos sin empezar; no se escribe nada.'));
  assert.ok(r1.mensajes.some((m) => /top .* guardado en historial\/x\.json \(l10: 10, l15: 10, l20: 10\)/.test(m)));
  // segunda corrida con los mismos datos y ningún partido empezado: nada que escribir
  const r1b = Foto.actualizarFoto(r1.foto, hoyTemprano(), 'historial/x.json');
  assert.deepStrictEqual([r1b.cambio, r1b.foto === r1.foto], [false, true]);
  assert.ok(r1b.mensajes.some((m) => /top .* no cambió; no se toca/.test(m)));
  // segunda corrida con otros datos y ningún partido empezado: el top se renueva (la primera foto del día suele estar a medias) y las sugeridas no
  const otro = hoyTemprano(); otro.grupos.forEach((g) => g.pasos.forEach((s) => { s.h.l10 = 0.5; }));
  const r2 = Foto.actualizarFoto(r1.foto, otro, 'historial/x.json');
  assert.strictEqual(r2.cambio, true);
  assert.deepStrictEqual(r2.foto.top, Foto.fotoTop(otro));
  assert.notDeepStrictEqual(r2.foto.top.l10, r1.foto.top.l10);
  assert.strictEqual(r2.foto.sugeridas, r1.foto.sugeridas);
  assert.ok(r2.mensajes.some((m) => /top .* actualizado en historial\/x\.json/.test(m)));
  // empezó un partido: el top guardado queda fijo, aunque los datos cambien
  const empezado = hoyDePrueba(); empezado.grupos.forEach((g) => g.pasos.forEach((s) => { s.h.l10 = 0.5; }));      // el partido C ya está en juego
  const r2b = Foto.actualizarFoto(r1.foto, empezado, 'historial/x.json');
  assert.deepStrictEqual([r2b.cambio, r2b.foto === r1.foto], [false, true]);
  assert.ok(r2b.mensajes.some((m) => /top .* ya estaba guardado y hay partidos empezados; no se toca/.test(m)));
  // sugeridas ya guardadas y top no: las sugeridas quedan idénticas y se suma el top
  const sug = [{ id: 'segura', nombre: 'Segura', n: 3, legs: [] }];
  const conSug = { fecha: hoy.fecha, lineas: [{ id: 1 }], escalera: [], sugeridas: sug, otra: 7 };
  const r3 = Foto.actualizarFoto(conSug, hoy, 'x');
  assert.strictEqual(r3.cambio, true);
  assert.strictEqual(r3.foto.sugeridas, sug);
  assert.deepStrictEqual([r3.foto.lineas, r3.foto.otra], [[{ id: 1 }], 7], 'el resto de la foto se conserva');
  assert.ok(r3.mensajes.includes('2026-12-28: las sugeridas ya estaban guardadas (1); no se tocan.'));
  assert.strictEqual(r3.foto.top.l10.length, 10);
  // «top» guardado vacío o raro: con todos los partidos por empezar se reemplaza; con uno empezado, se deja
  assert.strictEqual(Foto.actualizarFoto({ fecha: hoy.fecha, sugeridas: [], top: {} }, hoyTemprano(), 'x').foto.top.l10.length, 10);
  const segFijo = { v: 1, regla: 1, simples: [], combinadas: [], sugeridas: [] };
  assert.strictEqual(Foto.actualizarFoto({ fecha: hoy.fecha, sugeridas: [], top: {}, seg: segFijo }, empezado, 'x').cambio, false);
  // (desde la 0.18, a una foto sin «seg» se le suman las apuestas del seguimiento con los partidos que faltan; el top raro se deja igual)
  const sinSeg = Foto.actualizarFoto({ fecha: hoy.fecha, sugeridas: [], top: {} }, empezado, 'x');
  assert.deepStrictEqual([sinSeg.cambio, sinSeg.foto.top, sinSeg.foto.sugeridas, Object.keys(sinSeg.foto).sort()], [true, {}, [], ['fecha', 'seg', 'sugeridas', 'top']]);
  assert.ok(sinSeg.foto.seg.simples.every((x) => x.gid !== 'C' && empezado.partidos.find((p) => p.gid === x.gid).estado === 1), 'solo de partidos sin empezar');
  // ningún partido sin empezar: no se guarda un top vacío (una corrida posterior no tiene nada que pisar)
  const tarde = hoyDePrueba(); tarde.partidos.forEach((p) => { p.estado = 3; });
  const r4 = Foto.actualizarFoto(vacia, tarde, 'x');
  assert.deepStrictEqual([r4.cambio, 'top' in r4.foto, r4.foto], [false, false, vacia]);
});

test('scripts/foto_sugeridas.js: escribe el top, no reescribe sin cambios, lo deja fijo con un partido empezado y no toca las sugeridas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foto-top-'));
  try {
    const hoy = hoyDePrueba(), ruta = path.join(dir, 'historial', hoy.fecha + '.json');
    fs.mkdirSync(path.dirname(ruta));
    const sug = [{ id: 'segura', nombre: 'Segura', n: 3, T: 1.99, cuota: 2.1, p: 0.4, legs: [{ id: 1, gid: 'A', m: 'pts', per: null, L: 5.5, cu: 1.5, p: 0.6 }] }];
    fs.writeFileSync(ruta, JSON.stringify({ fecha: hoy.fecha, lineas: [{ id: 9 }], escalera: [], sugeridas: sug }));
    fs.writeFileSync(path.join(dir, 'hoy.json'), JSON.stringify(hoyTemprano()));      // todavía no empezó ningún partido
    const correr = () => execFileSync(process.execPath, [SCRIPT, '--datos', dir], { encoding: 'utf8' });
    const s1 = correr(), f1 = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    assert.match(s1, /las sugeridas ya estaban guardadas \(1\); no se tocan\./);
    assert.match(s1, /top de líneas que más vienen saliendo guardado/);
    assert.deepStrictEqual(f1.sugeridas, sug);
    assert.deepStrictEqual(f1.lineas, [{ id: 9 }]);
    assert.deepStrictEqual(f1.top, JSON.parse(JSON.stringify(Foto.fotoTop(hoy))));
    // otra corrida con los mismos datos: ni siquiera se reescribe el archivo
    const antes = fs.readFileSync(ruta, 'utf8'), mtime = fs.statSync(ruta).mtimeMs;
    assert.match(correr(), /el top de líneas que más vienen saliendo no cambió; no se toca\./);
    assert.strictEqual(fs.readFileSync(ruta, 'utf8'), antes);
    assert.strictEqual(fs.statSync(ruta).mtimeMs, mtime);
    // datos distintos con un partido ya empezado: el top queda como estaba
    const otro = hoyDePrueba(); otro.grupos.forEach((g) => g.pasos.forEach((s) => { s.h.l10 = 0.5; }));      // con el partido C en juego
    fs.writeFileSync(path.join(dir, 'hoy.json'), JSON.stringify(otro));
    assert.match(correr(), /ya estaba guardado y hay partidos empezados; no se toca\./);
    assert.strictEqual(fs.readFileSync(ruta, 'utf8'), antes);
    assert.strictEqual(fs.statSync(ruta).mtimeMs, mtime);
    // día sin foto previa y sin partidos pendientes: no se crea el archivo
    const dir2 = path.join(dir, 'otro'); fs.mkdirSync(dir2);
    const tarde = hoyDePrueba(); tarde.partidos.forEach((p) => { p.estado = 3; });
    fs.writeFileSync(path.join(dir2, 'hoy.json'), JSON.stringify(tarde));
    execFileSync(process.execPath, [SCRIPT, '--datos', dir2], { encoding: 'utf8' });
    assert.strictEqual(fs.existsSync(path.join(dir2, 'historial', tarde.fecha + '.json')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fotoSugeridas() sigue igual: mismas combinadas que el optimizador de la página', () => {
  const ejemplo = path.join(__dirname, '..', 'docs', 'data', 'hoy.ejemplo.json');
  const hoy = JSON.parse(fs.readFileSync(ejemplo, 'utf8'));
  const sug = Foto.fotoSugeridas(hoy), r = Foto.actualizarFoto({ fecha: hoy.fecha, lineas: [], escalera: [] }, hoy, 'x');
  assert.deepStrictEqual(r.foto.sugeridas || [], sug);
  sug.forEach((c) => { assert.deepStrictEqual(Object.keys(c), ['id', 'nombre', 'n', 'T', 'cuota', 'p', 'legs']); c.legs.forEach((l) => assert.deepStrictEqual(Object.keys(l), ['id', 'gid', 'm', 'per', 'L', 'cu', 'p'])); });
  if (sug.length) assert.ok(r.mensajes[0].endsWith(sug.length + ' combinadas sugeridas guardadas en x.'));
  // el ejemplo es anterior a l15: el top se guarda igual con las ventanas que haya
  if (r.foto.top) Top.VENTANAS.forEach((v) => r.foto.top[v.k].forEach((x) => { assert.ok(x.cu >= 1.4 && x.n >= v.n && x.per === null && Top.PRINCIPALES.includes(x.m)); }));
});
