// Pruebas de las funciones puras de la interfaz (docs/app.js → NbaUtil). Ejecutar: node --test tests/app.test.js
const test = require('node:test');
const assert = require('node:assert');
const U = require('../docs/app.js');

test('lee cuotas con coma decimal (es-AR) y con punto', () => {
  assert.strictEqual(U.leerCuota('1,85'), 1.85);
  assert.strictEqual(U.leerCuota('1.85'), 1.85);
  assert.strictEqual(U.leerCuota(' 2,1 '), 2.1);
  assert.strictEqual(U.leerCuota('@1,44'), 1.44);
  assert.strictEqual(U.leerCuota('185'), 185);           // número entero válido, no se inventa la coma
  assert.strictEqual(U.leerCuota('1'), null);            // una cuota tiene que ser mayor que 1
  assert.strictEqual(U.leerCuota('abc'), null);
  assert.strictEqual(U.leerCuota(''), null);
  assert.strictEqual(U.leerCuota('1,8,5'), null);
});

test('lee montos con coma decimal y separador de miles', () => {
  assert.strictEqual(U.leerMonto('1500,5'), 1500.5);
  assert.strictEqual(U.leerMonto('1.500'), 1500);        // en es-AR el punto separa miles
  assert.strictEqual(U.leerMonto('1.500,50'), 1500.5);
  assert.strictEqual(U.leerMonto('2.000.000'), 2000000);
  assert.strictEqual(U.leerMonto('1500.5'), 1500.5);
  assert.strictEqual(U.leerMonto('1,5'), 1.5);
  assert.strictEqual(U.leerMonto(''), 0);
  assert.strictEqual(U.leerMonto('-5'), 0);
});

test('formato es-AR: porcentajes, cuotas y moneyline solo numérica', () => {
  assert.strictEqual(U.fP(0.083), '8,3%');
  assert.strictEqual(U.fP(0.7), '70%');
  assert.strictEqual(U.fP(0), '0%');
  assert.strictEqual(U.fP(null), '—');
  assert.strictEqual(U.fC(1.5), '1,50');
  assert.strictEqual(U.fMonto(1500.5), '1500,5');
  assert.strictEqual(U.fmtML(150), '+150');
  assert.strictEqual(U.fmtML(-337), '−337');
  assert.strictEqual(U.fmtML('<img src=x onerror=alert(1)>'), '—');
  assert.strictEqual(U.fmtML('EVEN'), '—');
});

test('etiquetas: sin duplicar la lesión, cortas, graves primero y decimales con coma', () => {
  const g = { est: 'Questionable', fl: ['minutos justos (25)', 'lesión: Questionable'] };
  const s = { fl: ['riesgo de blowout alto (spread 15.5): titulares pueden sentarse', 'historial en contra'] };
  const t = U.etiquetas(g, s);
  assert.deepStrictEqual(t.map((x) => x.txt), ['Cuestionable', 'Blowout alto', 'Minutos justos (25)', 'Historial en contra']);
  assert.deepStrictEqual(t.map((x) => !!x.estado), [true, false, false, false], 'solo la etiqueta del estado de lesión lleva estado: true');
  assert.deepStrictEqual(t.map((x) => x.nivel), ['alerta', 'alerta', 'medio', 'medio']);
  assert.ok(t[1].full.includes('spread 15,5'));
  assert.strictEqual(U.etiquetas({ est: 'Probable', fl: [] }, {})[0].nivel, 'medio');
  assert.strictEqual(U.corto('el modelo lo ve mucho más probable que la casa (83% vs 61%)'), 'Modelo 83% vs casa 61%');
});

// ---------------------------------------------------------------- reconstrucción de patas con datos nuevos
const grupo = (o) => Object.assign({ id: 7, j: 'Jugador', eq: 'AAA', riv: 'BBB', loc: true, gid: 'g1', m: 'pts', mn: 'Puntos', per: null, est: null, fl: [], L: 12.5, rec: 10.5,
  pasos: [{ L: 10.5, cu: 1.44, p: 0.70, c: 'amarillo', ju: 1.43, fl: [] }, { L: 12.5, cu: 1.9, p: 0.55, c: 'rojo', ju: 1.82, fl: [] }],
  menos: { L: 12.5, cu: 1.85, p: 0.45, c: 'rojo', ju: 2.2 } }, o);
const mapa = (gs) => new Map(gs.map((g) => [U.gkey(g), g]));

test('refrescarPata toma la probabilidad, el color y la cuota de los datos nuevos', () => {
  const vieja = U.nuevaPata(grupo(), grupo().pasos[0], 'mas');
  const nuevo = grupo({ est: 'Doubtful', pasos: [{ L: 10.5, cu: 1.6, p: 0.6, c: 'rojo', ju: 1.67, fl: [] }] });
  const n = U.refrescarPata(vieja, mapa([nuevo]));
  assert.strictEqual(n.p, 0.6); assert.strictEqual(n.c, 'rojo'); assert.strictEqual(n.cuota, 1.6); assert.strictEqual(n.est, 'Doubtful');
});

test('refrescarPata respeta la cuota editada a mano y descarta líneas que ya no existen', () => {
  const vieja = Object.assign(U.nuevaPata(grupo(), grupo().pasos[0], 'mas'), { cuota: 1.5 });
  assert.strictEqual(U.refrescarPata(vieja, mapa([grupo()])).cuota, 1.5);
  const sinLinea = grupo({ pasos: [{ L: 12.5, cu: 1.9, p: 0.55, c: 'rojo', ju: 1.82 }] });
  assert.strictEqual(U.refrescarPata(vieja, mapa([sinLinea])), null);
  assert.strictEqual(U.refrescarPata(vieja, new Map()), null);
  const menos = U.nuevaPata(grupo(), null, 'menos');
  assert.strictEqual(U.refrescarPata(menos, mapa([grupo()])).lado, 'menos');
  assert.strictEqual(U.refrescarPata(menos, mapa([grupo({ menos: null })])), null);
});

test('refrescarPata no rompe con datos corruptos de localStorage', () => {
  const m = mapa([grupo()]);
  [null, 5, 'x', {}, { gkey: 3 }, { gkey: '7|pts|', L: 'a' }, { gkey: '7|pts|', L: 10.5, lado: 'otro' }].forEach((l) => assert.strictEqual(U.refrescarPata(l, m), null));
});

test('recPaso devuelve la recomendada o, si falta, la de mejor color más alta', () => {
  assert.strictEqual(U.recPaso(grupo()).L, 10.5);
  assert.strictEqual(U.recPaso(grupo({ rec: 99 })).L, 10.5);
});

// ---------------------------------------------------------------- cuota mínima 1,30 (hoy.json generado antes del filtro del script)
test('filtrarCuotaMin saca las líneas que pagan menos de 1,30, descarta grupos vacíos y recalcula la recomendada', () => {
  assert.strictEqual(U.CUOTA_MIN, 1.3);
  const paso = (L, cu, p, c) => ({ L, cu, p, c, r10: 0.5, rt: 0.5, fl: [] });
  const original = [
    // la verde más alta (7,5 @1,20) se va; la recomendada prioriza las cuotas ≥ 1,40 (0.14): la amarilla 10,5 @1,60 gana a la verde 8,5 @1,30
    grupo({ id: 1, rec: 9.5, pasos: [paso(6.5, 1.12, 0.9, 'verde'), paso(9.5, 1.25, 0.82, 'verde'), paso(8.5, 1.3, 0.78, 'verde'), paso(10.5, 1.6, 0.6, 'amarillo')] }),
    // sin verdes con cuota: la amarilla más alta
    grupo({ id: 2, rec: 4.5, pasos: [paso(4.5, 1.2, 0.85, 'verde'), paso(5.5, 1.4, 0.7, 'amarillo'), paso(6.5, 1.7, 0.62, 'amarillo'), paso(7.5, 2.1, 0.5, 'rojo')] }),
    // sin verdes ni amarillas: la de mayor probabilidad
    grupo({ id: 3, rec: 1.5, pasos: [paso(1.5, 1.1, 0.9, 'verde'), paso(2.5, 1.9, 0.48, 'rojo'), paso(3.5, 2.6, 0.35, 'rojo')] }),
    // todas por debajo de 1,30: el grupo desaparece
    grupo({ id: 4, pasos: [paso(0.5, 1.05, 0.95, 'verde'), paso(1.5, 1.29, 0.8, 'verde')] }),
    // nada que sacar: el mismo objeto, sin tocar
    grupo({ id: 5 }),
    // el «menos» con cuota baja también se va
    grupo({ id: 6, menos: { L: 12.5, cu: 1.18, p: 0.85, c: 'verde' } }),
  ];
  const copia = JSON.stringify(original);
  const r = U.filtrarCuotaMin(original);
  assert.strictEqual(JSON.stringify(original), copia, 'no modifica los datos de entrada');
  assert.deepStrictEqual(r.map((g) => g.id), [1, 2, 3, 5, 6]);
  const por = Object.fromEntries(r.map((g) => [g.id, g]));
  r.forEach((g) => g.pasos.forEach((s) => assert.ok(s.cu >= 1.3, `grupo ${g.id}: línea ${s.L} @${s.cu}`)));
  assert.deepStrictEqual(por[1].pasos.map((s) => s.L), [8.5, 10.5]);
  assert.strictEqual(por[1].rec, 10.5);
  assert.strictEqual(por[2].rec, 6.5);
  assert.strictEqual(por[3].rec, 2.5);
  assert.strictEqual(por[5], original[4]);
  assert.strictEqual(por[6].menos, null);
  assert.strictEqual(U.recPaso(por[1]).L, 10.5, 'recPaso usa la recomendada recalculada');
  // otra cuota mínima, entradas raras y líneas sin cuota (se dejan: no pagan menos, no tienen cuota publicada)
  assert.deepStrictEqual(U.filtrarCuotaMin([original[0]], 1.5)[0].pasos.map((s) => s.L), [10.5]);
  assert.deepStrictEqual(U.filtrarCuotaMin(null), []);
  assert.deepStrictEqual(U.filtrarCuotaMin([null, 3, { pasos: 'x' }, { pasos: [] }]), []);
  assert.strictEqual(U.filtrarCuotaMin([grupo({ pasos: [paso(3.5, null, 0.7, 'verde')] })])[0].pasos.length, 1);
});
test('cuota prioritaria 1,40 (0.14): recLinea, filtro de Líneas, armá tu combinada y bajas', () => {
  assert.strictEqual(U.CUOTA_PREF, 1.4);
  assert.deepStrictEqual(U.CUOTAS_FILTRO, [1.3, 1.4, 1.5, 1.6, 1.8, 2]);
  assert.strictEqual(U.leerCuotaMin('1.50'), 1.5); assert.strictEqual(U.leerCuotaMin('1,6'), 1.6); assert.strictEqual(U.leerCuotaMin(1.3), 1.3);
  ['x', null, undefined, '', 0, 9, '1.45'].forEach((v) => assert.strictEqual(U.leerCuotaMin(v), 1.4, String(v)));
  // la recomendada sale de las ≥ 1,40 si hay alguna verde o amarilla ahí; si no, de todas
  const P = (L, cu, c, p) => ({ L, cu, c, p });
  assert.strictEqual(U.recLinea([P(1, 1.32, 'verde', 0.8), P(3, 1.45, 'amarillo', 0.6), P(5, 2.1, 'rojo', 0.4)]), 3);
  assert.strictEqual(U.recLinea([P(1, 1.32, 'verde', 0.8), P(3, 1.35, 'verde', 0.7), P(5, 2.1, 'rojo', 0.4)]), 3, 'ninguna verde/amarilla ≥ 1,40: la de siempre');
  assert.strictEqual(U.recLinea([P(1, 1.32, 'verde', 0.8), P(3, 1.5, 'verde', 0.7)]), 3);
  // armá tu combinada: ninguna pata paga menos de 1,40 salvo que se pida
  const g = (id, gid, cu) => ({ id, gid, j: 'J' + id, eq: 'A', riv: 'B', m: 'pts', mod: 'completo', est: null, pasos: [{ L: 10.5, p: 0.8, cu, c: 'verde' }] });
  const grupos = [g(1, 'x', 1.35), g(2, 'y', 1.45), g(3, 'z', 1.5)];
  const op = { T: 2, n: 2, pmin: 0.6, colores: ['verde'], porJuego: 1, tipos: ['pts'], excluidos: {} };
  const r = U.armarCombinada(grupos, op, Sug);
  assert.deepStrictEqual(r.legs.map((l) => l.g.id).sort(), [2, 3]);
  const baja = U.armarCombinada(grupos, Object.assign({}, op, { n: 3, T: 2.5 }), Sug);
  assert.strictEqual(baja.error, 'pocas'); assert.strictEqual(baja.alcanza, 2);
  assert.strictEqual(U.armarCombinada(grupos, Object.assign({}, op, { n: 3, T: 2.5, cuotaMin: 1.3 }), Sug).legs.length, 3);
});
test('recLinea: verde más alta, si no amarilla más alta, si no la de mayor probabilidad', () => {
  assert.strictEqual(U.recLinea([]), null);
  assert.strictEqual(U.recLinea([{ L: 1, c: 'verde', p: 0.9 }, { L: 3, c: 'verde', p: 0.7 }, { L: 5, c: 'amarillo', p: 0.6 }]), 3);
  assert.strictEqual(U.recLinea([{ L: 1, c: 'rojo', p: 0.9 }, { L: 3, c: 'amarillo', p: 0.7 }, { L: 5, c: 'amarillo', p: 0.6 }]), 5);
  assert.strictEqual(U.recLinea([{ L: 1, c: 'rojo', p: 0.4 }, { L: 3, c: 'rojo', p: 0.45 }, { L: 5, c: 'rojo', p: 0.45 }]), 3);
});
test('iniciales para la foto de reemplazo', () => {
  assert.strictEqual(U.iniciales('Shai Gilgeous-Alexander'), 'SG');
  assert.strictEqual(U.iniciales('Jaren Jackson Jr.'), 'JJ');
  assert.strictEqual(U.iniciales('Nikola Jokić'), 'NJ');
  assert.strictEqual(U.iniciales('Nenê'), 'N');
  assert.strictEqual(U.iniciales(''), '?');
});

// ---------------------------------------------------------------- contexto (splits de la temporada)
// [valor, minutos, local, margen, b2b]
const TG = [
  [20, 34, 1, 5, 0], [12, 30, 0, -18, 1], [25, 36, 1, 16, 0], [8, 18, 0, -25, 0], [15, 33, 1, null, 0],
  [22, null, 0, 3, 1], [18, 32, 1, -7, 0],
];
test('splits: local/visitante, paliza (|margen| ≥ 15), parejo (≤ 8), back-to-back y minutos normales', () => {
  const s = U.splits(TG, 17.5), f = Object.fromEntries(s.filas.map((x) => [x.id, x]));
  assert.strictEqual(s.mediana, 32.5);
  assert.deepStrictEqual([f.todos.n, f.todos.k], [7, 4]);
  assert.ok(Math.abs(f.todos.prom - 120 / 7) < 1e-9);
  assert.deepStrictEqual([f.local.n, f.local.k, f.local.prom], [4, 3, 19.5]);
  assert.deepStrictEqual([f.visitante.n, f.visitante.k], [3, 1]);
  assert.deepStrictEqual([f.paliza.n, f.paliza.k], [3, 1]);             // 12, 25, 8 (el margen null no cuenta)
  assert.deepStrictEqual([f.parejo.n, f.parejo.k], [3, 3]);             // 20, 22, 18
  assert.deepStrictEqual([f.b2b.n, f.b2b.k], [2, 1]);
  assert.deepStrictEqual([f.minutos.n, f.minutos.k], [5, 3]);           // minutos ≥ 0,85 × 32,5 = 27,6: 34, 30, 36, 33, 32
  assert.strictEqual(f.minutos.sup, 3 / 5);
});
test('splits: sin datos no rompe', () => {
  const s = U.splits(undefined, 10.5);
  assert.strictEqual(s.mediana, null);
  assert.ok(s.filas.every((x) => x.n === 0 && x.prom === null && x.sup === null));
  assert.strictEqual(U.splits([null, 'x', [null, 30, 1, 2, 0], [5, 30, 1, 2, 0]], 4.5).filas[0].n, 1);
});
test('contextoHoy: local/visitante, back-to-back del equipo y paliza con p_blowout ≥ 0,45', () => {
  const p = { descanso: { AAA: { b2b: true }, BBB: { b2b: false } }, p_blowout: 0.47 };
  assert.deepStrictEqual(U.contextoHoy({ loc: true, eq: 'AAA' }, p), { local: true, b2b: true, paliza: true });
  assert.deepStrictEqual(U.contextoHoy({ loc: false, eq: 'BBB' }, Object.assign({}, p, { p_blowout: 0.44 })), { visitante: true });
  assert.deepStrictEqual(U.contextoHoy({ loc: false, eq: 'BBB' }, null), { visitante: true });
});

// ---------------------------------------------------------------- armá tu combinada
const Sug = require('../docs/sugeridas.js');
const fs = require('node:fs');
const path = require('node:path');
test('tipoMercado agrupa puntos, rebotes, asistencias, combos y otros', () => {
  assert.deepStrictEqual(['pts', 'reb', 'ast', 'pra', 'ra', 'fg3m', 'stl'].map((m) => U.tipoMercado({ m })), ['pts', 'reb', 'ast', 'combos', 'combos', 'otros', 'otros']);
  assert.strictEqual(U.tipoMercado({ m: 'pts', per: '1Q' }), 'otros');
});
test('armarCombinada (datos reales): cumple cuota objetivo, patas, colores, probabilidad, mercados y máximo por partido',
  { skip: process.env.SKIP_DATOS_REALES === '1' || !fs.existsSync(path.join(__dirname, '../docs/data/hoy.json')) }, () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/data/hoy.json'), 'utf8'));
  const grupos = U.filtrarCuotaMin(d.grupos.filter((g) => g.pasos && g.pasos.length));
  const op = { T: 3, n: 3, pmin: 0.65, colores: ['verde', 'amarillo'], porJuego: 1, tipos: ['pts', 'reb', 'ast', 'combos', 'otros'], excluidos: {} };
  const r = U.armarCombinada(grupos, op, Sug);
  if (r.error) return;                                                // un día sin líneas suficientes: se prueba el caso imposible abajo
  assert.strictEqual(r.legs.length, 3);
  assert.ok(r.legs.reduce((a, l) => a * l.cu, 1) >= 3 - 1e-9);
  assert.ok(r.legs.every((l) => l.s.p >= 0.65 && ['verde', 'amarillo'].includes(l.s.c) && l.cu >= 1.3));
  assert.strictEqual(new Set(r.legs.map((l) => l.g.gid)).size, 3, 'una pata por partido');
  assert.strictEqual(new Set(r.legs.map((l) => l.g.id)).size, 3, 'jugadores distintos');
  // solo rebotes
  const reb = U.armarCombinada(grupos, Object.assign({}, op, { tipos: ['reb'], T: 2 }), Sug);
  if (!reb.error) assert.ok(reb.legs.every((l) => l.g.m === 'reb'));
  // «otra opción»: excluye los jugadores anteriores
  const excl = Object.fromEntries(r.legs.map((l) => [l.g.id, true]));
  const otra = U.armarCombinada(grupos, Object.assign({}, op, { excluidos: excl }), Sug);
  if (!otra.error) assert.ok(otra.legs.every((l) => !excl[l.g.id]));
});
test('armarCombinada: ninguna pata paga menos de 1,30 aunque los datos la traigan', () => {
  const g = (id, gid, p, cu) => ({ id, gid, j: 'J' + id, eq: 'A', riv: 'B', m: 'pts', mod: 'completo', est: null, pasos: [{ L: 10.5, p, cu, c: 'verde' }] });
  const grupos = [g(1, 'x', 0.9, 1.29), g(2, 'y', 0.88, 1.2), g(3, 'z', 0.7, 1.45), g(4, 'w', 0.68, 1.5), g(5, 'v', 0.66, 1.6)];
  const op = { T: 2, n: 2, pmin: 0.65, colores: ['verde'], porJuego: 1, tipos: ['pts'], excluidos: {} };
  const r = U.armarCombinada(grupos, op, Sug);
  assert.ok(!r.error, JSON.stringify(r.error));
  assert.ok(r.legs.every((l) => l.cu >= 1.3), r.legs.map((l) => l.cu).join(', '));
});
test('armarCombinada: explica por qué no se puede (pocas líneas o cuota inalcanzable)', () => {
  const g = (id, gid, p, cu, c = 'verde') => ({ id, gid, j: 'J' + id, eq: 'A', riv: 'B', m: 'pts', mod: 'completo', est: null, pasos: [{ L: 10.5, p, cu, c }] });
  const grupos = [g(1, 'x', 0.8, 1.45), g(2, 'y', 0.75, 1.4), g(3, 'z', 0.5, 2.5)];
  const op = { T: 3, n: 3, pmin: 0.65, colores: ['verde'], porJuego: 1, tipos: ['pts'], excluidos: {} };
  const pocas = U.armarCombinada(grupos, op, Sug);
  assert.strictEqual(pocas.error, 'pocas'); assert.strictEqual(pocas.alcanza, 2);
  const cuota = U.armarCombinada(grupos, Object.assign({}, op, { n: 2 }), Sug);
  assert.strictEqual(cuota.error, 'cuota'); assert.ok(Math.abs(cuota.maxCuota - 2.03) < 1e-9);
  const ok = U.armarCombinada(grupos, Object.assign({}, op, { n: 2, T: 1.8 }), Sug);
  assert.deepStrictEqual(ok.legs.map((l) => l.g.id).sort(), [1, 2]);
  assert.strictEqual(U.armarCombinada(grupos, Object.assign({}, op, { n: 2, T: 1.8, porJuego: 1, excluidos: { 1: true } }), Sug).error, 'pocas');
});

// ---------------------------------------------------------------- v0.7: tasas de acierto por ventana, gráfico, insignias y orden
// [valor, min, local, margen, b2b, fecha, rival, temporada] del más viejo al más nuevo: 4 de la temporada pasada + 12 de esta
const TG7 = [];
for (let i = 0; i < 16; i++) TG7.push([10 + (i % 5) * 3, 30, i % 2, 5, 0, '2026-11-' + String(i + 1).padStart(2, '0'), 'AAA', i < 4 ? 0 : 1]);
test('ventanas: L5/L10/L20 toman los últimos N, Temp solo esta temporada y Últ. 50 todo el registro', () => {
  assert.deepStrictEqual(U.VENTANAS.map((v) => v.id), ['l5', 'l10', 'l20', 't', 'u50']);
  assert.deepStrictEqual(U.filasVentana(TG7, 'l5'), TG7.slice(11));
  assert.strictEqual(U.filasVentana(TG7, 'l10').length, 10);
  assert.strictEqual(U.filasVentana(TG7, 'l20').length, 16, 'con menos de 20 partidos, todos');
  assert.ok(U.filasVentana(TG7, 't').every((r) => r[7] === 1)); assert.strictEqual(U.filasVentana(TG7, 't').length, 12);
  assert.strictEqual(U.filasVentana(TG7, 'u50').length, 16);
  assert.deepStrictEqual(U.filasVentana([null, 'x', [null, 1], [5, 30, 1, 0, 0, 'f', 'R', 1]], 'u50'), [[5, 30, 1, 0, 0, 'f', 'R', 1]]);
  assert.deepStrictEqual(U.filasVentana(undefined, 'l10'), []);
});
test('aciertos: superar = valor > línea, con k/n por ventana y null sin partidos', () => {
  const a = U.aciertos(TG7, 15.5);                       // valores 10,13,16,19,22 en ciclo
  const cuenta = (rs) => rs.filter((r) => r[0] > 15.5).length;
  for (const v of ['l5', 'l10', 'l20', 't', 'u50']) {
    const rs = U.filasVentana(TG7, v);
    assert.deepStrictEqual([a[v].k, a[v].n], [cuenta(rs), rs.length], v);
    assert.strictEqual(a[v].p, cuenta(rs) / rs.length);
  }
  assert.strictEqual(U.aciertos(TG7, 16).l5.k, U.filasVentana(TG7, 'l5').filter((r) => r[0] > 16).length, 'igual a la línea no supera');
  const vacio = U.aciertos([], 10.5);
  assert.deepStrictEqual(vacio.t, { k: 0, n: 0, p: null });
  // sin registro: lo que publica el script en el paso
  const p = U.aciertosPaso({ h: { l5: 0.4, l10: 0.6, l20: null, t: 0.647, u50: 0.656 }, n: { l5: 5, l10: 10, l20: 20, t: 17, u50: 32 } });
  assert.deepStrictEqual(p.l5, { k: 2, n: 5, p: 0.4 }); assert.deepStrictEqual(p.t, { k: 11, n: 17, p: 0.647 });
  assert.deepStrictEqual(p.l20, { k: 0, n: 0, p: null });
  assert.deepStrictEqual(U.aciertosPaso(null).l10, { k: 0, n: 0, p: null });
});
// ---------------------------------------------------------------- v0.12: líneas cercanas y «probar otra línea»
// valores 10,13,16,19,22 en ciclo; TG7 tiene 16 partidos (12 de esta temporada)
const GLC = (extra) => Object.assign({ id: 7, m: 'pts', L: 15.5, ult: [10, 13, 16, 19, 22, 10, 13, 16, 19, 22], pasos: [
  { L: 13.5, cu: 1.4, p: 0.7, c: 'verde', h: { l5: 0.6, l10: 0.7, l20: 0.75, t: 0.7, u50: 0.7 }, n: { l5: 5, l10: 10, l20: 16, t: 12, u50: 16 } },
  { L: 15.5, cu: 1.9, p: 0.5, c: 'amarillo', edge: 0.02 }, { L: 17.5, cu: 2.4, p: 0.4, c: 'rojo' }] }, extra);
test('leerLinea: coma o punto, mayor que 0, un decimal; todo lo demás se rechaza con el motivo', () => {
  assert.deepStrictEqual(U.leerLinea('22,5'), { ok: true, L: 22.5 });
  assert.deepStrictEqual(U.leerLinea(' 22.5 '), { ok: true, L: 22.5 });
  assert.deepStrictEqual(U.leerLinea(22.5), { ok: true, L: 22.5 });
  assert.deepStrictEqual(U.leerLinea('22'), { ok: true, L: 22 });
  const motivo = (x) => U.leerLinea(x).motivo;
  assert.strictEqual(motivo(''), 'vacia'); assert.strictEqual(motivo('   '), 'vacia'); assert.strictEqual(motivo(null), 'vacia');
  assert.strictEqual(motivo('abc'), 'invalida'); assert.strictEqual(motivo('22,5,5'), 'invalida'); assert.strictEqual(motivo(NaN), 'invalida');
  assert.strictEqual(motivo('0'), 'no_positiva'); assert.strictEqual(motivo('-3'), 'no_positiva'); assert.strictEqual(motivo(-1.5), 'no_positiva');
  assert.strictEqual(motivo('22,25'), 'decimales'); assert.strictEqual(motivo('1000'), 'muy_alta');
  assert.match(U.txtMotivoLinea('no_positiva'), /mayor que 0/);
});
test('aciertoLinea: k/n/e por ventana con la regla «superó = valor > línea»; coma decimal; ventana mayor que el registro; línea inválida', () => {
  const cuenta = (rs, L) => rs.filter((r) => r[0] > L).length;
  const a = U.aciertoLinea(TG7, 15.5, 'l10');
  assert.deepStrictEqual([a.k, a.n, a.e, a.p, a.de, a.corta, a.chica], [cuenta(U.filasVentana(TG7, 'l10'), 15.5), 10, 0, cuenta(U.filasVentana(TG7, 'l10'), 15.5) / 10, 10, false, false]);
  assert.deepStrictEqual(U.aciertoLinea(TG7, '15,5', 'l10'), a, 'la coma decimal vale igual que el punto');
  // misma cuenta que la tabla «Todas las líneas»: aciertos() es esta función por ventana
  for (const v of ['l5', 'l10', 'l20', 't', 'u50']) { const x = U.aciertoLinea(TG7, 15.5, v), y = U.aciertos(TG7, 15.5)[v]; assert.deepStrictEqual([x.k, x.n, x.p], [y.k, y.n, y.p], v); }
  // ventana mayor que el registro: L20 con 16 partidos → n = 16, corta
  const l20 = U.aciertoLinea(TG7, 15.5, 'l20');
  assert.deepStrictEqual([l20.n, l20.de, l20.corta], [16, 20, true]);
  // línea entera: igualar la línea no es superarla; se cuenta aparte (apuesta anulada)
  const ent = U.aciertoLinea(TG7, 16, 'u50');
  assert.strictEqual(ent.k, cuenta(TG7, 16)); assert.strictEqual(ent.e, TG7.filter((r) => r[0] === 16).length); assert.ok(ent.e > 0);
  // sin partidos, muestra chica, temporada, ventana desconocida
  assert.deepStrictEqual(U.aciertoLinea([], 10.5, 'l10'), { k: 0, n: 0, e: 0, p: null, ventana: 'l10', de: 10, corta: true, chica: true });
  assert.strictEqual(U.aciertoLinea(TG7.slice(-6), 15.5, 'u50').chica, true);
  assert.strictEqual(U.aciertoLinea(TG7.slice(-6), 15.5, 'l5').chica, false, 'los últimos 5 no se marcan: ya son 5');
  assert.strictEqual(U.aciertoLinea(TG7, 15.5, 't').n, 12);
  assert.strictEqual(U.aciertoLinea(TG7, 15.5, 'zzz').n, 16, 'ventana desconocida: todo el registro');
  // línea inválida → null
  for (const malo of ['', 'abc', '0', '-2', '22,25', NaN, null, undefined]) assert.strictEqual(U.aciertoLinea(TG7, malo, 'l5'), null, String(malo));
});
test('lineasCercanas: 3 por debajo y 3 por encima, de menor a mayor; con cuota solo las publicadas; sin cuota no hay modelo', () => {
  const g = GLC(), r = U.lineasCercanas(g, TG7);
  assert.deepStrictEqual(r.filas.map((f) => f.L), [12.5, 13.5, 14.5, 15.5, 16.5, 17.5, 18.5]);
  assert.deepStrictEqual([r.centro, r.paso, r.fuente, r.partidos, r.chica, r.corto], [15.5, 1, 'registro', 16, false, true], 'con 16 partidos el registro es corto (< 20)');
  assert.deepStrictEqual(r.filas.map((f) => f.cuota), [null, 1.4, null, 1.9, null, 2.4, null]);
  assert.deepStrictEqual(r.filas.map((f) => f.principal), [false, false, false, true, false, false, false]);
  const con = r.filas[3], sin = r.filas[2];
  assert.strictEqual(con.paso.p, 0.5); assert.strictEqual(sin.paso, null, 'sin cuota: nada del modelo (ni probabilidad ni ventaja ni semáforo)');
  // las tasas salen del mismo helper (aciertoLinea) que el resto de la página
  for (const f of r.filas) for (const v of ['l5', 'l10', 'l20', 't']) assert.deepStrictEqual(f.tasas[v], U.aciertoLinea(TG7, f.L, v), f.L + ' ' + v);
  // tira: los últimos 10, del más viejo al más nuevo, con ✓/✗ coherentes con la línea
  assert.strictEqual(sin.tira.length, 10);
  assert.deepStrictEqual(sin.tira.map((x) => x.v), TG7.slice(-10).map((r) => r[0]));
  assert.ok(sin.tira.every((x) => x.res === (x.v > 14.5 ? 'si' : 'no')));
  assert.deepStrictEqual([sin.tira[9].fecha, sin.tira[9].rival, sin.tira[9].local], [TG7[15][5], 'AAA', TG7[15][2] === 1]);
  assert.strictEqual(sin.superoUlt.n, 10); assert.strictEqual(sin.superoUlt.k, sin.tira.filter((x) => x.res === 'si').length);
  // centro elegido, escalones y paso a pedido; nunca líneas ≤ 0 ni repetidas
  assert.deepStrictEqual(U.lineasCercanas(g, TG7, { L: 13.5, abajo: 1, arriba: 1 }).filas.map((f) => f.L), [12.5, 13.5, 14.5]);
  assert.deepStrictEqual(U.lineasCercanas(GLC({ L: 1.5 }), TG7, { L: 1.5 }).filas.map((f) => f.L), [0.5, 1.5, 2.5, 3.5, 4.5]);
  assert.deepStrictEqual(U.lineasCercanas(g, TG7, { paso: 2, abajo: 1, arriba: 1 }).filas.map((f) => f.L), [13.5, 15.5, 17.5]);
  assert.strictEqual(U.lineasCercanas(g, TG7, { L: 'x' }), null); assert.strictEqual(U.lineasCercanas(null, TG7), null);
});
test('lineasCercanas: una sola línea publicada (Kessler) sigue trayendo las vecinas; una línea de Betano fuera de la grilla también entra', () => {
  const g = { id: 1, m: 'pra', L: 23.5, ult: [27, 29, 23, 21, 23, 28, 22, 23, 23, 25], pasos: [{ L: 23.5, cu: 1.88, p: 0.54, c: 'rojo' }] };
  const r = U.lineasCercanas(g, TG7.map((x) => [x[0] + 10].concat(x.slice(1))));
  assert.deepStrictEqual(r.filas.map((f) => f.L), [20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5]);
  assert.strictEqual(r.filas.filter((f) => f.cuota != null).length, 1);
  const fuera = U.lineasCercanas(GLC({ pasos: GLC().pasos.concat([{ L: 16, cu: 1.7, p: 0.5, c: 'amarillo' }]) }), TG7);
  assert.ok(fuera.filas.some((f) => f.L === 16 && f.cuota === 1.7), 'línea entera publicada dentro del rango');
  assert.strictEqual(U.pasoLineas(GLC({ pasos: [{ L: 10.5 }, { L: 11 }] })), 0.5, 'si el mercado publica de a 0,5 el paso es 0,5');
  assert.strictEqual(U.pasoLineas(GLC()), 1);
});
test('lineasCercanas: muestra chica, sin registro (solo últimos 10) y ventana mayor que el registro', () => {
  // muestra chica: menos de 10 partidos
  const chica = U.lineasCercanas(GLC(), TG7.slice(-6));
  assert.deepStrictEqual([chica.fuente, chica.partidos, chica.chica], ['registro', 6, true]);
  assert.strictEqual(chica.filas[0].tira.length, 6); assert.strictEqual(chica.filas[0].tasas.l10.corta, true); assert.strictEqual(chica.filas[0].tasas.l10.n, 6);
  // sin registro (mercado de 20 partidos): los últimos 10 del grupo; L5/L10 se calculan, L20 y Temp solo donde el script las publica (línea con cuota)
  const sinReg = U.lineasCercanas(GLC(), null);
  assert.deepStrictEqual([sinReg.fuente, sinReg.partidos, sinReg.corto], ['ult', 10, true]);
  const f135 = sinReg.filas.find((f) => f.L === 13.5), f145 = sinReg.filas.find((f) => f.L === 14.5);
  assert.deepStrictEqual([f145.tasas.l10.n, f145.tasas.l10.k], [10, 6]); assert.strictEqual(f145.tira.length, 10);
  assert.ok(f145.tasas.l20.sin && f145.tasas.l20.p === null && f145.tasas.t.sin, 'sin cuota y sin registro: no se inventa L20 ni Temp');
  assert.deepStrictEqual([f135.tasas.l20.p, f135.tasas.l20.n, f135.tasas.l20.delScript], [0.75, 16, true], 'con cuota: lo que publica el script');
  assert.strictEqual(f135.tira[0].fecha, null); assert.strictEqual(f135.tira[0].rival, null);
  // sin nada de historial
  const nada = U.lineasCercanas(GLC({ ult: [] }), []);
  assert.deepStrictEqual([nada.fuente, nada.partidos, nada.filas[0].tira.length, nada.filas[0].tasas.l5.p], ['ninguna', 0, 0, null]);
});
test('filaLinea: línea entera marca los partidos que igualaron; línea inválida → null; la coma vale igual que el punto', () => {
  const f = U.filaLinea(GLC(), TG7, '16');
  assert.strictEqual(f.hayIguales, true); assert.ok(f.tira.some((x) => x.res === 'igual')); assert.strictEqual(f.cuota, null);
  assert.deepStrictEqual(U.filaLinea(GLC(), TG7, '15,5'), U.filaLinea(GLC(), TG7, 15.5));
  assert.strictEqual(U.filaLinea(GLC(), TG7, '15,5').cuota, 1.9);
  assert.strictEqual(U.filaLinea(GLC(), TG7, 'x'), null); assert.strictEqual(U.filaLinea(GLC(), TG7, ''), null); assert.strictEqual(U.filaLinea(GLC(), TG7, -1), null);
});
test('ventanaGrafico: Temporada con 10 partidos o más de esta temporada; si no, Últ. 20', () => {
  assert.strictEqual(U.ventanaGrafico(TG7), 't');
  assert.strictEqual(U.ventanaGrafico(TG7.map((r, i) => (i < 7 ? r.slice(0, 7).concat([0]) : r))), 'l20');   // 9 de esta temporada
  assert.strictEqual(U.ventanaGrafico([]), 'l20');
});
test('nivelAcierto: ≥ 70 alto, 55–70 medio, 45–55 neutro, < 45 bajo', () => {
  assert.deepStrictEqual([0.7, 0.69, 0.55, 0.5, 0.45, 0.44, 0, null].map(U.nivelAcierto), ['alto', 'medio', 'medio', 'neutro', 'neutro', 'bajo', 'bajo', 'nulo']);
});
test('insignias: más segura, mejor valor y recomendada según g.mejor', () => {
  const g = { mejor: { segura: 8.5, valor: 10.5, rec: 8.5 } };
  assert.deepStrictEqual(U.insignias(g, 8.5), ['segura', 'rec']);
  assert.deepStrictEqual(U.insignias(g, 10.5), ['valor']);
  assert.deepStrictEqual(U.insignias(g, 9.5), []);
  assert.deepStrictEqual(U.insignias({ mejor: { segura: 3.5, valor: null, rec: 4.5 } }, 3.5), ['segura']);
  assert.deepStrictEqual(U.insignias({}, 3.5), []);
  assert.strictEqual(U.INSIGNIA.valor, 'Mejor valor');
});
test('ventaja y valor esperado con signo en formato es-AR', () => {
  assert.strictEqual(U.fEdge(0.032), '+3,2'); assert.strictEqual(U.fEdge(-0.012), '−1,2'); assert.strictEqual(U.fEdge(0.0004), '0,0'); assert.strictEqual(U.fEdge(null), '—');
  assert.strictEqual(U.fEv(0.12), '+12%'); assert.strictEqual(U.fEv(-0.093), '−9%'); assert.strictEqual(U.fEv(undefined), '—');
});
test('ordenarLista: por ventaja (default), modelo, acierto de la ventana, cuota y minutos; sin tocar la entrada', () => {
  const it = (j, edge, p, cu, min, h) => ({ g: { j, min }, s: { edge, p, cu, h: { l5: h[0], l10: h[1] }, n: { l5: 5, l10: 10 } } });
  const l = [it('A', -0.05, 0.7, 1.4, 30, [0.6, 0.5]), it('B', 0.10, 0.5, 2.1, 20, [0.8, 0.4]), it('C', 0.02, 0.6, 1.7, 36, [0.2, 0.9]), it('D', null, 0.4, 2.5, 10, [null, null])];
  const copia = l.slice();
  const nombres = (o, v) => U.ordenarLista(l, o, v).map((x) => x.g.j).join('');
  assert.strictEqual(nombres('edge'), 'BCAD');
  assert.strictEqual(nombres('xx'), 'BCAD', 'orden desconocido = ventaja');
  assert.strictEqual(nombres('p'), 'ACBD');
  assert.strictEqual(nombres('hit', 'l5'), 'BACD');
  assert.strictEqual(nombres('hit', 'l10'), 'CABD');
  assert.strictEqual(nombres('hit', 'r10'), 'CABD', 'la ventana vieja «r10» se lee como L10');
  assert.strictEqual(nombres('cuota'), 'DBCA');
  assert.strictEqual(nombres('min'), 'CABD');
  assert.deepStrictEqual(l, copia);
  // empate de ventaja: manda el modelo
  assert.deepStrictEqual(U.ordenarLista([it('X', 0.01, 0.5, 2, 1, [0, 0]), it('Y', 0.01, 0.6, 2, 1, [0, 0])], 'edge').map((x) => x.g.j), ['Y', 'X']);
});
test('leerVentana migra la columna de la 0.6 («r10» / «rt») y descarta basura', () => {
  assert.deepStrictEqual(['l5', 'u50', 'r10', 'rt', 'xx', null].map(U.leerVentana), ['l5', 'u50', 'l10', 't', 'l10', 'l10']);
});
test('página del jugador: dirección, lectura de la ruta, línea inicial y orden de mercados', () => {
  assert.strictEqual(U.hrefJugador(1629660, 'pts', null, 17.5), '#/jugador/1629660?m=pts&L=17.5');
  assert.strictEqual(U.hrefJugador(7, 'pts', '1Q', null), '#/jugador/7?m=pts&per=1Q');
  assert.deepStrictEqual(U.leerRutaJugador('1629660?m=pts&L=17.5'), { id: 1629660, m: 'pts', per: '', L: 17.5 });
  assert.deepStrictEqual(U.leerRutaJugador('7'), { id: 7, m: '', per: '', L: null });
  assert.strictEqual(U.leerRutaJugador('abc?m=pts'), null);
  assert.strictEqual(U.leerRutaJugador('7?L=x').L, null);
  const g = grupo({ L: 12.5, rec: 10.5 });
  assert.strictEqual(U.lineaInicial(g, 10.5), 10.5, 'la de la dirección');
  assert.strictEqual(U.lineaInicial(g, 99), 12.5, 'si no existe: la principal de Betano');
  assert.strictEqual(U.lineaInicial(grupo({ L: 30.5 }), null), 10.5, 'sin principal en la escalera: la recomendada');
  const gs = ['fg3m', 'ast', 'pra', 'pts', 'blk', 'reb'].map((m) => ({ m, mn: { fg3m: 'Triples convertidos', blk: 'Tapas' }[m] || m }));
  assert.deepStrictEqual(U.ordenarMercados(gs).map((x) => x.m), ['pts', 'reb', 'ast', 'pra', 'blk', 'fg3m']);
});
test('resumenValores y rótulos del gráfico', () => {
  assert.deepStrictEqual(U.resumenValores([10, 20, 30, 41]), { n: 4, prom: 25.25, med: 25, max: 41 });
  assert.deepStrictEqual(U.resumenValores([]), { n: 0, prom: null, med: null, max: null });
  assert.strictEqual(U.pasoRotulos(40, 30), 1); assert.strictEqual(U.pasoRotulos(17, 34), 2); assert.strictEqual(U.pasoRotulos(10, 34), 4);
});
test('datos reales: las tasas calculadas del registro (tg) coinciden con las que publica el script (h, n)',
  { skip: process.env.SKIP_DATOS_REALES === '1' || !fs.existsSync(path.join(__dirname, '../docs/data/hoy.json')) }, () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/data/hoy.json'), 'utf8'));
  // el registro está en data/tg.json (un hoy.json anterior lo trae adentro de cada grupo)
  const ruta = path.join(__dirname, '../docs/data/tg.json');
  const lateral = fs.existsSync(ruta) ? JSON.parse(fs.readFileSync(ruta, 'utf8')).tg : {};
  const tgDe = (g) => (Array.isArray(g.tg) && g.tg.length ? g.tg : lateral[U.gkey(g)]);
  let n = 0;
  d.grupos.filter((g) => (tgDe(g) || []).length).forEach((g) => g.pasos.forEach((s) => {
    const a = U.aciertos(tgDe(g), s.L);
    for (const v of ['l5', 'l10', 'l20', 't', 'u50']) {
      assert.strictEqual(a[v].n, s.n[v], `${g.j} ${g.m} ${s.L} ${v} n`);
      if (a[v].p == null) assert.strictEqual(s.h[v], null); else assert.ok(Math.abs(a[v].p - s.h[v]) < 0.0006, `${g.j} ${g.m} ${s.L} ${v}`);
    }
    n++;
  }));
  assert.ok(n > 0);
  // ninguna clave retirada del contrato
  d.grupos.forEach((g) => { if (d.tg_hash) { assert.ok(!('tg' in g) && !('temp' in g), 'el registro va en tg.json'); assert.strictEqual(!!g.htg, !!lateral[U.gkey(g)], 'htg = tiene registro en tg.json ' + g.j + ' ' + g.m); } });
  d.grupos.forEach((g) => { ['aj', 'min_ult', 'dvp', 'sd', 'cu_mas', 'cu_menos'].forEach((k) => assert.ok(!(k in g), k)); g.pasos.forEach((s) => assert.ok(!('pm' in s) && !('pk' in s))); });
});
test('honestidad: historial corto (sin tg), partidos del paso y ventaja muy alta (> 15 puntos)', () => {
  assert.strictEqual(U.historialCompleto({ tg: [[10, 30, 1, 5, 0, '2026-11-01', 'BOS', 1]] }), true);
  assert.strictEqual(U.historialCompleto({ m: 'pf' }), false);
  assert.strictEqual(U.historialCompleto({ tg: [] }), false);
  assert.strictEqual(U.historialCompleto(null), false);
  assert.strictEqual(U.historialCompleto({ htg: true }), true, 'hoy.json marca con htg los grupos que tienen registro en tg.json');
  assert.strictEqual(U.historialCompleto({ htg: false, m: 'pf' }), false);
  assert.strictEqual(U.partidosPaso({ n: { l5: 5, l10: 10, l20: 20, t: 13, u50: 20 } }), 20);
  assert.strictEqual(U.partidosPaso({ n: { l5: 5, l10: 8, l20: 8, t: 8, u50: 8 } }), 8);
  assert.strictEqual(U.partidosPaso({}), 0);
  assert.strictEqual(U.VENTAJA_ALTA, 0.15);
  assert.strictEqual(U.ventajaAlta(0.234), true);
  assert.strictEqual(U.ventajaAlta(0.15), false, 'el límite no cuenta');
  assert.strictEqual(U.ventajaAlta(0.151), true);
  assert.strictEqual(U.ventajaAlta(-0.3), false, 'solo las positivas');
  assert.strictEqual(U.ventajaAlta(null), false);
  assert.strictEqual(U.ventajaAlta('0.3'), false, 'solo números');
});

// ---------------------------------------------------------------- vigilancia de datos nuevos (data/version.json)
test('esMasNuevo: solo avisa si la corrida remota es más de 1 minuto más nueva (version.json u hoy.json)', () => {
  const act = '2026-12-02T23:18:45Z';
  assert.strictEqual(U.esMasNuevo(act, { generado_en: '2026-12-02T23:48:50Z' }), true);
  assert.strictEqual(U.esMasNuevo(act, { generado_en: '2026-12-02T23:19:30Z' }), false);     // menos de 1 minuto: ruido de reloj
  assert.strictEqual(U.esMasNuevo(act, { generado_en: act }), false);
  assert.strictEqual(U.esMasNuevo(act, { generado_en: '2026-12-02T20:00:00Z' }), false);     // una corrida más vieja no es «nueva»
  // un version.json con los campos de version_de() de scripts/actualizar.py
  assert.strictEqual(U.esMasNuevo(act, { fecha: '2026-12-02', generado_en: '2026-12-03T00:05:00Z', completo_en: act, modo: 'liviano', bytes: 4590583, hash: 'ab12cd34ef56ab12' }), true);
});

test('esMasNuevo tolera respuestas vacías o rotas (404, sin campo, fecha ilegible)', () => {
  const act = '2026-12-02T23:18:45Z';
  [null, undefined, {}, { generado_en: null }, { generado_en: 'ayer' }, 'texto', 5].forEach((r) => assert.strictEqual(U.esMasNuevo(act, r), false, String(r)));
  assert.strictEqual(U.esMasNuevo(null, { generado_en: '2026-12-03T00:05:00Z' }), false);
});

// ------------------------------------------------------------------ v0.11: flujo de combinadas, estados, orden de Líneas
const pataC = (id, j, c, p, cuota, extra) => Object.assign({ id, j, eq: 'AAA', riv: 'BBB', gid: 'g' + id, m: 'pts', lado: 'mas', c, p, cuota, est: null }, extra || {});
test('diccionario de estados: en español, una sola fuente; sin lesión → «Sin lesión reportada»', () => {
  assert.strictEqual(U.estadoJugador({ est: 'Questionable' }).txt, 'Cuestionable');
  assert.strictEqual(U.estadoJugador({ est: 'Day-To-Day' }).txt, 'Día a día');
  assert.strictEqual(U.estadoJugador({ est: 'Out' }).nivel, 'alto');
  assert.strictEqual(U.estadoJugador({}).txt, 'Sin lesión reportada');
  assert.strictEqual(U.estadoJugador(null).nivel, 'ok');
  assert.strictEqual(U.txtEstado('Doubtful'), 'Dudoso');
  assert.strictEqual(U.txtEstado('Raro'), 'Raro');
  // «dudosos y bajas» = cualquier estado que no sea Probable (la regla del semáforo)
  assert.deepStrictEqual(['Questionable', 'Doubtful', 'Out', 'Day-To-Day', 'Probable', null].map((e) => U.esDudoso({ est: e })), [true, true, true, true, false, false]);
  assert.strictEqual(U.esDudoso(null), false);
  // las etiquetas de una línea también dicen el estado en español
  assert.strictEqual(U.corto('lesión: Out'), 'Baja');
  assert.strictEqual(U.etiquetas({ est: 'Doubtful' }, {})[0].txt, 'Dudoso');
});
test('veredicto de la combinada: todo verde y razonable sigue verde', () => {
  const legs = [pataC(1, 'A', 'verde', 0.8, 1.4), pataC(2, 'B', 'verde', 0.8, 1.5), pataC(3, 'C', 'verde', 0.75, 1.5)];
  const c = { conj: 0.46, ev: 0.12, cuota: 3.1 };
  const v = U.veredictoCombinada(legs, c, {});
  assert.strictEqual(v.color, 'verde'); assert.deepStrictEqual(v.motivos, []);
  assert.strictEqual(U.veredictoCombinada([], c), null);
});
test('veredicto honesto: una ventaja de más de 50% no puede ser verde', () => {
  const legs = [pataC(1, 'A', 'verde', 0.8, 1.4), pataC(2, 'B', 'verde', 0.8, 1.5)];
  assert.strictEqual(U.veredictoCombinada(legs, { conj: 0.6, ev: 0.5, cuota: 2.1 }).color, 'verde', 'el límite no cuenta');
  const v = U.veredictoCombinada(legs, { conj: 0.6, ev: 0.62, cuota: 2.7 });
  assert.strictEqual(v.color, 'amarillo'); assert.match(v.txt, /\+62%/); assert.match(v.txt, /no es creíble/);
  assert.strictEqual(U.veredictoCombinada(legs, { conj: 0.6, ev: 1.4, cuota: 4 }).color, 'rojo', 'más de 100%: rojo');
});
test('veredicto honesto: un jugador repetido en 3 patas baja a amarillo; en 4, a rojo; dos alertas juntas, rojo', () => {
  const rep = (n) => Array.from({ length: n }, (_, i) => pataC(7, 'Repetido', 'verde', 0.8, 1.4, { m: ['pts', 'reb', 'ast', 'pra'][i], gid: 'g7' }));
  const c = { conj: 0.4, ev: 0.1, cuota: 2.7 };
  assert.strictEqual(U.veredictoCombinada(rep(2), c).color, 'verde', 'dos patas del mismo jugador todavía no');
  const v3 = U.veredictoCombinada(rep(3), c);
  assert.strictEqual(v3.color, 'amarillo'); assert.match(v3.txt, /Repetido está en 3 patas/);
  assert.strictEqual(U.veredictoCombinada(rep(4), c).color, 'rojo');
  assert.strictEqual(U.veredictoCombinada(rep(3), { conj: 0.4, ev: 0.7, cuota: 4 }).color, 'rojo', 'ventaja irreal + jugador repetido');
});
test('veredicto: se mantiene la regla de probabilidad conjunta y el peor color de las patas', () => {
  const v = [pataC(1, 'A', 'verde', 0.8, 1.4), pataC(2, 'B', 'verde', 0.8, 1.5)];
  assert.strictEqual(U.veredictoCombinada(v, { conj: 0.15, ev: 0, cuota: 2 }).color, 'amarillo');
  assert.strictEqual(U.veredictoCombinada(v, { conj: 0.05, ev: 0, cuota: 2 }).color, 'rojo');
  assert.strictEqual(U.veredictoCombinada([pataC(1, 'A', 'amarillo', 0.6, 1.5), pataC(2, 'B', 'verde', 0.8, 1.5)], { conj: 0.5, ev: 0, cuota: 2 }).color, 'amarillo');
  assert.strictEqual(U.veredictoCombinada([pataC(1, 'A', 'rojo', 0.4, 1.5)], { conj: 0.5, ev: 0, cuota: 2 }).color, 'rojo');
});
test('avisos de la combinada: los graves van primero, sin repetir', () => {
  const legs = [pataC(1, 'Fuera', 'rojo', 0.5, 1.5, { est: 'Out', gid: 'g1' }), pataC(2, 'Duda', 'amarillo', 0.6, 1.5, { est: 'Questionable', gid: 'g1' }),
    pataC(3, 'Sano', 'verde', 0.8, null, { gid: 'g3' })];
  const a = U.avisosCombinada(legs, { conj: 0.05, ev: 0.8, cuota: null, corr: 1 }, { estadoDe: (gid) => (gid === 'g3' ? 2 : 0) });
  const niveles = a.map((x) => x.nivel);
  assert.deepStrictEqual(niveles, niveles.slice().sort((x, y) => ({ alto: 0, medio: 1, info: 2 })[x] - ({ alto: 0, medio: 1, info: 2 })[y]), 'orden: alto, medio, info');
  assert.ok(a[0].grave && a[0].nivel === 'alto');
  const txt = a.map((x) => x.txt).join('\n');
  assert.match(txt, /menor al 10%/); assert.match(txt, /ventaja estimada es muy alta \(\+80%\)/); assert.match(txt, /Fuera figura baja/);
  assert.match(txt, /Duda figura cuestionable/); assert.match(txt, /Sano: el partido ya empezó/); assert.match(txt, /Faltan cuotas/);
  assert.ok(a.findIndex((x) => /Fuera figura baja/.test(x.txt)) < a.findIndex((x) => /Duda figura cuestionable/.test(x.txt)), 'la baja antes que el cuestionable');
  const rep = U.avisosCombinada([pataC(7, 'R', 'verde', 0.8, 1.4), pataC(7, 'R', 'verde', 0.8, 1.4, { m: 'reb' }), pataC(7, 'R', 'verde', 0.8, 1.4, { m: 'ast' })], { conj: 0.4, ev: 0.1, cuota: 2.7 }, {});
  assert.ok(rep[0].grave && /R aparece 3 veces/.test(rep[0].txt));
  assert.deepStrictEqual(U.avisosCombinada([pataC(1, 'A', 'verde', 0.8, 1.5)], { conj: 0.8, ev: 0.1, cuota: 1.5 }, {}), []);
});
test('calcularCombinada y cuotaTotalPatas: cuota, probabilidad, ventaja y sin cuota', () => {
  const Corr = require('../docs/correlacion.js');
  const legs = [pataC(1, 'A', 'verde', 0.8, 1.5), pataC(2, 'B', 'verde', 0.7, 2)];
  const c = U.calcularCombinada(legs, Corr);
  assert.ok(Math.abs(c.cuota - 3) < 1e-9 && Math.abs(c.conj - 0.56) < 0.03 && Math.abs(c.ev - (c.conj * 3 - 1)) < 1e-9);
  assert.strictEqual(U.cuotaTotalPatas([pataC(1, 'A', 'verde', 0.8, null)]), null);
  assert.strictEqual(U.calcularCombinada([pataC(1, 'A', 'verde', 0.8, null)], Corr).ev, null);
  assert.strictEqual(U.cuotaTotalPatas([]), null);
});
test('orden de Líneas: por ventaja, las filas «revisá» (> 15 puntos) van después de las confiables', () => {
  const it = (j, edge, p) => ({ g: { j }, s: { edge, p, cu: 2, h: {}, n: {} } });
  const l = [it('Loco', 0.40, 0.7), it('A', 0.10, 0.6), it('Rev2', 0.20, 0.8), it('B', 0.05, 0.6), it('C', -0.02, 0.6)];
  assert.deepStrictEqual(U.ordenarLista(l, 'edge').map((x) => x.g.j), ['A', 'B', 'C', 'Loco', 'Rev2']);
  assert.deepStrictEqual(U.ordenarLista(l, 'p').map((x) => x.g.j), ['Rev2', 'Loco', 'A', 'B', 'C'], 'solo el orden por ventaja las manda al final');
  assert.deepStrictEqual(U.ordenarLista([it('X', 0.15, 0.5), it('Y', 0.16, 0.5)], 'edge').map((x) => x.g.j), ['X', 'Y'], '15 puntos justos no es «revisá»');
});
test('una fila por jugador: el líder es su fila mejor ubicada y el resto, sus otros mercados en el mismo orden', () => {
  const it = (id, j, m) => ({ g: { id, j, m }, s: {} });
  const l = [it(1, 'A', 'pts'), it(2, 'B', 'pts'), it(1, 'A', 'reb'), it(3, 'C', 'pts'), it(1, 'A', 'pra'), it(2, 'B', 'ast')];
  const g = U.agruparPorJugador(l);
  assert.deepStrictEqual(g.map((x) => x.j), ['A', 'B', 'C']);
  assert.deepStrictEqual(g.map((x) => x.lider.g.m), ['pts', 'pts', 'pts']);
  assert.deepStrictEqual(g.map((x) => x.resto.map((r) => r.g.m)), [['reb', 'pra'], ['ast'], []]);
  assert.deepStrictEqual(U.agruparPorJugador(null), []);
});
test('acierto real: porcentaje solo con muestra suficiente; si no, «muestra chica» sin porcentaje', () => {
  const h = U.hitReal({ n: 25, ganadas: 5, tasa: 0.2 }, U.MUESTRA_COMBS);
  assert.deepStrictEqual([h.k, h.n, h.pct, h.chica], [5, 25, 0.2, false]);
  assert.strictEqual(U.txtHitReal(h), '5 de 25 (20%)');
  const chica = U.hitReal({ n: 12, ganadas: 3, tasa: 0.25 }, U.MUESTRA_COMBS);
  assert.strictEqual(chica.pct, null); assert.strictEqual(U.txtHitReal(chica), '3 de 12 · muestra chica');
  const v = U.hitReal({ n: 290, aciertos: 169, tasa: 0.5828 }, U.MUESTRA_LINEAS);
  assert.strictEqual(U.txtHitReal(v), '169 de 290 (58%)');
  assert.strictEqual(U.txtHitReal(U.hitReal({ n: 29, aciertos: 20, tasa: 0.69 }, U.MUESTRA_LINEAS)), '20 de 29 · muestra chica');
  assert.strictEqual(U.hitReal({ n: 0 }), null); assert.strictEqual(U.hitReal(null), null); assert.strictEqual(U.txtHitReal(null), '');
});
test('día operativo (corte a medianoche ET) y seguimiento de apuestas abiertas', () => {
  const ms = (iso) => Date.parse(iso);
  assert.strictEqual(U.fechaET(ms('2026-12-19T04:59:00Z')), '2026-12-18', '23:59 ET sigue siendo el día 18');
  assert.strictEqual(U.fechaET(ms('2026-12-19T05:01:00Z')), '2026-12-19', 'pasada la medianoche ET ya es el 19');
  assert.strictEqual(U.fechaET(ms('2026-07-19T03:59:00Z')), '2026-07-18', 'en verano la medianoche ET son las 04:00 UTC');
  assert.strictEqual(U.sumarDias('2026-12-31', 1), '2027-01-01'); assert.strictEqual(U.sumarDias('2026-03-01', -1), '2026-02-28');
  const ahora = ms('2026-12-19T06:30:00Z');                   // 01:30 ET del 19, con la página todavía en el día 18 o ya en el 19
  assert.strictEqual(U.sigueAbierta('2026-12-18', '2026-12-18', ahora), true);
  assert.strictEqual(U.sigueAbierta('2026-12-18', '2026-12-19', ahora), true, 'apuesta de anoche con los datos ya de hoy');
  assert.strictEqual(U.sigueAbierta('2026-12-19', '2026-12-19', ahora), true);
  assert.strictEqual(U.sigueAbierta('2026-12-16', '2026-12-19', ahora), false, 'más vieja que el día anterior: no se sigue');
  assert.strictEqual(U.sigueAbierta(undefined, '2026-12-19', ahora), false);
});
test('firma de apuesta: mismo día, patas, casa, monto y cuota → mismo id (no se registra dos veces); si algo cambia, otro id', () => {
  const base = () => ({ fecha: '2026-12-18', casa: 'Betano', monto: 1000, cuota: 3.1, legs: [{ id: 1, m: 'pts', L: 20.5, lado: 'mas' }, { id: 2, m: 'reb', L: 7.5, lado: 'mas' }] });
  const a = U.firmaApuesta(base());
  assert.strictEqual(U.firmaApuesta(base()), a);
  const b = base(); b.legs.reverse(); assert.strictEqual(U.firmaApuesta(b), a, 'el orden de las patas no cambia la firma');
  const c = base(); c.monto = 1500; assert.notStrictEqual(U.firmaApuesta(c), a);
  const d = base(); d.legs[0].L = 21.5; assert.notStrictEqual(U.firmaApuesta(d), a);
  const e = base(); e.casa = 'Stake'; assert.notStrictEqual(U.firmaApuesta(e), a);
  assert.match(a, /^a20261218[0-9a-z]+$/);
});
test('escalera y totales viven en NbaUtil: la barra solo usa pasos con cuota y la IA los reexporta', () => {
  const g = { pasos: [{ L: 20.5, cu: 1.9, p: 0.6 }, { L: 10.5, cu: 1.2, p: 0.9 }, { L: 30.5, cu: null, p: 0.2 }, { L: 25.5, cu: 3, p: 0.3 }] };
  assert.deepStrictEqual(U.escalera(g).map((s) => s.L), [10.5, 20.5, 25.5]);
  assert.deepStrictEqual(U.escalera({ pasos: [{ L: 5.5, cu: 1.7, p: 0.7 }] }).length, 1, 'una sola línea publicada: la tarjeta no muestra barra');
  assert.deepStrictEqual(U.escalera(null), []);
  assert.deepStrictEqual(U.totales([]), { cuota: null, p: null, indep: null, corr: 0, uno: null });
});

// ------------------------------------------------------------------ registro de partidos aparte (data/tg.json)
const FILA = [20, 30, 1, 5, 0, '2026-11-20', 'AAA', 1];
const resp = (status, json) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => (json instanceof Error ? Promise.reject(json) : Promise.resolve(json)) });
const unGrupo = (extra) => Object.assign({ id: 7, m: 'pts', per: null, htg: true }, extra);

test('tgDe: el registro embebido (hoy.json anterior) gana; si no, el de tg.json ya bajado; si no, null', () => {
  U.fijarTg(null);
  assert.strictEqual(U.tgDe(unGrupo()), null);
  assert.strictEqual(U.tgDe(null), null);
  const emb = [FILA];
  assert.strictEqual(U.tgDe(unGrupo({ tg: emb })), emb);
  assert.strictEqual(U.historialCompleto(unGrupo({ htg: undefined, tg: emb })), true);
  U.fijarTg({ '7|pts|': [FILA, FILA] });
  assert.strictEqual(U.tgDe(unGrupo()).length, 2);
  assert.strictEqual(U.tgDe(unGrupo({ m: 'reb' })), null, 'otra clave');
  assert.strictEqual(U.tgDe(unGrupo({ tg: emb })), emb);
  assert.strictEqual(U.historialCompleto({ id: 7, m: 'pts' }), true, 'sin htg pero con registro cargado');
  U.fijarTg(null);
  assert.strictEqual(U.tgDe(unGrupo()), null);
});

test('cargarTg: pide data/tg.json?h=<hash> una sola vez, comparte la promesa y deja el mapa en memoria', async () => {
  U.fijarTg(null);
  const pedidos = [];
  const f = (url, op) => { pedidos.push([url, op]); return resp(200, { fecha: 'x', tg: { '7|pts|': [FILA] } }); };
  const d = { tg_hash: '0123456789abcdef' };
  const [a, b] = [U.cargarTg(d, f), U.cargarTg(d, f)];
  assert.strictEqual(a, b);
  assert.deepStrictEqual(await a, { '7|pts|': [FILA] });
  await U.cargarTg(d, f);
  assert.deepStrictEqual(pedidos, [['data/tg.json?h=0123456789abcdef', undefined]], 'con hash: URL versionada y caché normal del navegador');
  assert.deepStrictEqual(U.tgDe(unGrupo()), [FILA]);
  // otra corrida (otro hash): se vuelve a pedir
  await U.cargarTg({ tg_hash: 'fedcba9876543210' }, f);
  assert.strictEqual(pedidos.length, 2);
  // sin hash (o con basura en el hash, que va a una URL): sin ?h= y revalidando
  U.fijarTg(null); pedidos.length = 0;
  await U.cargarTg({ tg_hash: '../x?y' }, f);
  assert.deepStrictEqual(pedidos, [['data/tg.json', { cache: 'no-cache' }]]);
  U.fijarTg(null);
});

test('cargarTg: reintenta una vez; si sigue fallando rechaza y el pedido siguiente vuelve a probar (no queda el fallo en memoria)', async () => {
  U.fijarTg(null);
  let n = 0;
  const flojo = () => (++n === 1 ? Promise.reject(new TypeError('Failed to fetch')) : resp(200, { tg: { '7|pts|': [FILA] } }));
  assert.deepStrictEqual(await U.cargarTg({}, flojo), { '7|pts|': [FILA] });
  assert.strictEqual(n, 2, 'un reintento');
  U.fijarTg(null); n = 0;
  const roto = () => { n++; return resp(404, null); };
  await assert.rejects(U.cargarTg({}, roto), /no está data\/tg\.json/);
  assert.strictEqual(n, 2);
  assert.strictEqual(U.tgDe(unGrupo()), null);
  await assert.rejects(U.cargarTg({}, () => resp(200, { sin: 'tg' })), /formato inesperado/);
  await assert.rejects(U.cargarTg({}, () => resp(500, {})), /HTTP 500/);
  const bien = await U.cargarTg({}, () => resp(200, { tg: {} }));            // el fallo anterior no quedó guardado
  assert.deepStrictEqual(bien, {});
  U.fijarTg(null);
});

test('logos de equipos: las 30 franquicias tienen id único de la NBA y los códigos de hoy.json (y su local_id/visita_id) coinciden', () => {
  const fs = require('node:fs'), path = require('node:path');
  const cods = Object.keys(U.EQUIPOS);
  assert.strictEqual(cods.length, 30);
  const ids = cods.map((c) => U.idEquipo(c));
  assert.strictEqual(new Set(ids).size, 30, 'ids únicos');
  ids.forEach((id) => assert.ok(id >= 1610612737 && id <= 1610612766, 'id de franquicia: ' + id));
  for (const f of ['hoy.ejemplo.json', 'hoy.json']) {
    const ruta = path.join(__dirname, '../docs/data', f);
    if (!fs.existsSync(ruta)) continue;
    const d = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    assert.ok(d.partidos.length, f);
    d.partidos.forEach((p) => {
      ['local', 'visita'].forEach((k) => {
        assert.ok(U.idEquipo(p[k]), f + ': código sin id ' + p[k]);
        if (p[k + '_id'] != null) assert.strictEqual(U.idEquipo(p[k]), +p[k + '_id'], f + ': ' + p[k]);
      });
    });
    d.grupos.forEach((g) => { assert.ok(U.idEquipo(g.eq), f + ': eq ' + g.eq); assert.ok(U.idEquipo(g.riv), f + ': riv ' + g.riv); });
  }
});
test('logos de equipos: alias de ESPN/otras fuentes, mayúsculas y código desconocido (sin error)', () => {
  [['GS', 'GSW'], ['NY', 'NYK'], ['SA', 'SAS'], ['NO', 'NOP'], ['UTAH', 'UTA'], ['WSH', 'WAS'], ['PHO', 'PHX'], ['BRK', 'BKN'], ['CHO', 'CHA'], [' lal ', 'LAL']]
    .forEach(([alias, c]) => assert.strictEqual(U.idEquipo(alias), U.idEquipo(c), alias));
  ['', null, undefined, 'XXX', 'toString', '__proto__', 'constructor', 'LA'].forEach((c) => {
    assert.strictEqual(U.idEquipo(c), null, String(c)); assert.strictEqual(U.logoEquipo(c, 16), ''); assert.strictEqual(U.nombreEquipo(c), '');
  });
  assert.strictEqual(U.nombreEquipo('NO'), 'New Orleans Pelicans');
});
test('logoEquipo: <img> de tamaño fijo, perezoso, sin referrer, alt vacío (o el nombre si no hay código a la vista) y se omite si ya falló', () => {
  const h = U.logoEquipo('LAL', 18);
  assert.match(h, /^<img class="logo-eq" src="https:\/\/cdn\.nba\.com\/logos\/nba\/1610612747\/global\/D\/logo\.svg" width="18" height="18" loading="lazy" decoding="async" alt="" referrerpolicy="no-referrer" data-eqid="1610612747">$/);
  assert.strictEqual(U.logoUrl(1610612747), 'https://cdn.nba.com/logos/nba/1610612747/global/D/logo.svg');
  assert.match(U.logoEquipo('GS', 16, true), /alt="Golden State Warriors"/);
  assert.match(U.logoEquipo('PHI'), /width="18" height="18"/);
  U.logoFallido(1610612747);
  assert.strictEqual(U.logoEquipo('LAL', 18), '', 'logo que falló: no se vuelve a pedir');
  assert.ok(U.logoEquipo('PHI', 18));
  U.logoFallido(1610612747, false);
  assert.ok(U.logoEquipo('LAL', 18));
});

// ----------------------------------------------------------------- «Mis filtros» de Líneas (filtros.js usa estas funciones puras)
const CRIT = (o) => Object.assign({ minP: 0.65, colores: ['verde'], grupo: 'pts', mercado: '', soloCompleto: true, ocultarBajas: true, orden: 'p', acierto: 't' }, o);

test('filtros guardados: criterios válidos se normalizan y los inválidos se descartan', () => {
  assert.deepStrictEqual(U.leerCriterios(CRIT({ colores: ['rojo', 'verde', 'verde', 'azul'] })).colores, ['verde', 'rojo'], 'sin repetidos ni colores raros, en orden de semáforo');
  assert.strictEqual(U.leerCriterios(CRIT({ minP: 'rec' })).minP, 'rec');
  assert.strictEqual(U.leerCriterios(CRIT({ mercado: 'fg3m' })).mercado, 'fg3m');
  assert.strictEqual(U.leerCriterios(CRIT({ mercado: undefined })).mercado, '');
  [null, 3, 'x', [], CRIT({ minP: 0.5 }), CRIT({ minP: '0.65' }), CRIT({ grupo: 'nada' }), CRIT({ orden: 'x' }), CRIT({ acierto: 'r10' }), CRIT({ colores: 'verde' }),
    CRIT({ mercado: '<img src=x>' }), CRIT({ mercado: 5 })].forEach((c) => assert.strictEqual(U.leerCriterios(c), null, JSON.stringify(c)));
  assert.strictEqual(U.leerCriterios(CRIT({ soloCompleto: 'si' })).soloCompleto, false);
  assert.ok(U.mismosCriterios(CRIT(), CRIT({ colores: ['verde', 'verde'] })));
  assert.ok(!U.mismosCriterios(CRIT(), CRIT({ orden: 'edge' })));
  assert.ok(!U.mismosCriterios(CRIT(), null));
});

test('filtros guardados: localStorage corrupto o de otra versión no rompe nada y se queda con lo válido (tope de 8)', () => {
  [undefined, null, 'no es json', 5, [], {}, { v: 2, filtros: [] }, { v: 1, filtros: 'x' }, { v: 1, filtros: [null, 3, 'a', {}, { id: 'f1', nombre: '', f: CRIT() }, { id: '<b>', nombre: 'x', f: CRIT() }, { id: 'f2', nombre: 'x', f: { minP: 9 } }] }]
    .forEach((x) => assert.deepStrictEqual(U.leerFiltrosGuardados(x), [], JSON.stringify(x)));
  const buenos = Array.from({ length: 12 }, (_, i) => ({ id: 'f' + (i + 1), nombre: 'Filtro ' + (i + 1), f: CRIT() }));
  const l = U.leerFiltrosGuardados({ v: 1, filtros: [buenos[0], buenos[0], { id: 'f9', nombre: 'FILTRO 1', f: CRIT() }].concat(buenos.slice(1)) });
  assert.strictEqual(l.length, U.FILTROS_MAX); assert.strictEqual(U.FILTROS_MAX, 8);
  assert.deepStrictEqual(l.map((x) => x.id), ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'], 'sin ids ni nombres repetidos (sin distinguir mayúsculas)');
  assert.deepStrictEqual(U.leerFiltrosGuardados(JSON.parse(JSON.stringify(U.serializarFiltros(l)))), l, 'ida y vuelta por JSON');
  assert.strictEqual(U.serializarFiltros(l).v, 1);
});

test('filtros guardados: guardar (nuevo, actualizar por nombre, tope), renombrar, borrar y deshacer', () => {
  assert.strictEqual(U.nombreFiltro('  Mis   \t verdes \n'), 'Mis verdes');
  assert.strictEqual(U.nombreFiltro('x'.repeat(40)).length, U.NOMBRE_FILTRO_MAX);
  assert.strictEqual(U.nombreFiltro(null), '');
  let r = U.guardarFiltro([], '  Verdes  ', CRIT());
  assert.strictEqual(r.estado, 'nuevo'); assert.deepStrictEqual(r.lista.map((x) => [x.id, x.nombre]), [['f1', 'Verdes']]);
  const l1 = r.lista;
  r = U.guardarFiltro(l1, 'verdes', CRIT({ orden: 'edge' }));
  assert.strictEqual(r.estado, 'actualizado'); assert.strictEqual(r.lista.length, 1); assert.strictEqual(r.lista[0].id, 'f1'); assert.strictEqual(r.lista[0].f.orden, 'edge');
  assert.strictEqual(l1[0].f.orden, 'p', 'no modifica la lista que recibe');
  assert.strictEqual(U.guardarFiltro(l1, '   ', CRIT()).estado, 'sin-nombre');
  assert.strictEqual(U.guardarFiltro(l1, 'otro', { minP: 3 }).estado, 'invalido');
  let l = l1; for (let i = 2; i <= 8; i++) l = U.guardarFiltro(l, 'F' + i, CRIT()).lista;
  assert.strictEqual(l.length, 8);
  assert.strictEqual(U.guardarFiltro(l, 'uno más', CRIT()).estado, 'lleno');
  assert.strictEqual(U.guardarFiltro(l, 'f3', CRIT({ grupo: 'reb' })).estado, 'actualizado', 'con el tope se puede actualizar uno existente');
  // renombrar
  assert.strictEqual(U.renombrarFiltro(l, 'f2', 'Nuevo').lista[1].nombre, 'Nuevo');
  assert.strictEqual(U.renombrarFiltro(l, 'f2', 'F3').estado, 'repetido');
  assert.strictEqual(U.renombrarFiltro(l, 'f2', 'f2').estado, 'ok', 'puede quedarse con su propio nombre (cambiando mayúsculas)');
  assert.strictEqual(U.renombrarFiltro(l, 'f2', ' ').estado, 'sin-nombre');
  assert.strictEqual(U.renombrarFiltro(l, 'zzz', 'a').estado, 'no-existe');
  // borrar y deshacer
  const b = U.borrarFiltro(l, 'f3');
  assert.strictEqual(b.lista.length, 7); assert.strictEqual(b.filtro.id, 'f3'); assert.strictEqual(b.pos, 2);
  assert.deepStrictEqual(U.restaurarFiltro(b.lista, b.filtro, b.pos), l);
  assert.deepStrictEqual(U.restaurarFiltro(U.guardarFiltro(b.lista, 'F3', CRIT()).lista, b.filtro, b.pos).length, 8, 'si el nombre ya se usó, no se duplica');
  assert.strictEqual(U.borrarFiltro(l, 'nada').filtro, null);
  // el id nuevo es el primero libre
  assert.strictEqual(U.guardarFiltro(b.lista, 'Otro', CRIT()).filtro.id, 'f3');
});

// ---------------------------------------------------------------- v0.15: bajas recientes de titulares y ajuste de las sugeridas
test('bajaReciente: resume quién falta, marca la figura y arma el texto corto con el apellido', () => {
  assert.strictEqual(U.bajaReciente({}), null);
  assert.strictEqual(U.bajaReciente({ br: { q: [] } }), null);
  assert.strictEqual(U.bajaReciente({ br: { q: [{ id: 1 }] } }), null, 'sin nombre no se muestra');
  const b = U.bajaReciente({ br: { q: [{ id: 1, j: 'Jimmy Butler III', min: 33.1, pts: 19.4, perdidos: 0, fig: true }, { id: 2, j: 'Draymond Green', min: 28, pts: 8, perdidos: 1, fig: false }] } });
  assert.strictEqual(b.n, 2); assert.strictEqual(b.fig, true);
  assert.strictEqual(b.corto, 'Sin Butler, Green');
  assert.match(b.largo, /Baja reciente de 2 titulares de su equipo: Jimmy Butler III \(33 min, 19,4 pts, primer partido sin él\); Draymond Green \(28 min, 8 pts, segundo partido sin él\)\./);
  assert.match(U.bajaReciente({ br: { q: [{ id: 2, j: 'Draymond Green', min: 28, pts: 8, perdidos: 1, fig: false }] } }).largo, /^Baja reciente de un titular/);
  assert.match(U.bajaReciente({ br: { q: [{ id: 1, j: 'Nenê', fig: true }] } }).corto, /^Sin Nenê$/);
});

test('filaCumple: busca una fila de las tablas de «qué se cumple más» y aguanta datos rotos', () => {
  const cal = { cumple: { tablas: [{ id: 'bajas', filas: [{ k: 'Equipo completo (ninguna baja reciente)', n: 100, tasa: 0.47 }, { k: 'Falta un titular (baja reciente)', n: 50, tasa: 0.5 }] }] } };
  assert.strictEqual(U.filaCumple(cal, 'bajas', 'Falta un titular').tasa, 0.5);
  assert.strictEqual(U.filaCumple(cal, 'bajas', 'Falta una figura'), null);
  assert.strictEqual(U.filaCumple(cal, 'cuota', 'Falta'), null);
  assert.strictEqual(U.filaCumple(null, 'bajas', 'Falta'), null);
  assert.strictEqual(U.filaCumple({ cumple: { tablas: 'x' } }, 'bajas', 'Falta'), null);
});

test('ajustarP y deltaSugeridas: la probabilidad ajustada de las sugeridas solo baja y solo con muestra suficiente', () => {
  assert.strictEqual(U.ajustarP(0.7, 0), 0.7);
  assert.strictEqual(U.ajustarP(0.7, 0.3), 0.7, 'un ajuste positivo no se aplica');
  assert.ok(Math.abs(U.ajustarP(0.7, Math.log(0.6 / 0.4) - Math.log(0.7 / 0.3)) - 0.6) < 1e-9);
  assert.ok(U.ajustarP(0.5, -0.05) < 0.5 && U.ajustarP(0.5, -0.05) > 0.48);
  assert.strictEqual(U.ajustarP(null, -0.1), null);
  assert.strictEqual(U.deltaSugeridas({ sugeridas: { ajuste: { aplicado: true, delta: -0.05 } } }), -0.05);
  assert.strictEqual(U.deltaSugeridas({ sugeridas: { ajuste: { aplicado: false, delta: -0.05 } } }), 0);
  assert.strictEqual(U.deltaSugeridas({ sugeridas: { ajuste: { aplicado: true, delta: 0.2 } } }), 0);
  assert.strictEqual(U.deltaSugeridas({ sugeridas: { ajuste: { aplicado: true, delta: -9 } } }), -1, 'acotado');
  assert.strictEqual(U.deltaSugeridas({}), 0); assert.strictEqual(U.deltaSugeridas(null), 0);
});

test('lineasCercanas con ±20: recorre todas las líneas del partido alrededor de la principal sin pasar de 0', () => {
  const g = { L: 5.5, pasos: [{ L: 4.5, cu: 1.5 }, { L: 5.5, cu: 1.9 }], ult: [4, 6, 7, 3, 5, 8, 6, 2, 9, 5] };
  const n = Math.round(20 / U.pasoLineas(g)), r = U.lineasCercanas(g, null, { L: g.L, abajo: n, arriba: n });
  assert.strictEqual(r.filas[0].L, 0.5); assert.strictEqual(r.filas[r.filas.length - 1].L, 25.5);
  assert.strictEqual(r.filas.length, 26);
  assert.deepStrictEqual(r.filas.filter((f) => f.cuota != null).map((f) => f.L), [4.5, 5.5]);
  assert.strictEqual(r.filas.find((f) => f.L === 5.5).principal, true);
});

// ----------------------------------------------------------------- cuota de bet365 al lado de la de Betano (solo para comparar)
test('bet365: la cuota del paso (b3) se valida; cualquier otra cosa es «no hay»', () => {
  assert.strictEqual(U.cuotaB365({ L: 5.5, cu: 1.8, b3: 1.95 }), 1.95);
  assert.strictEqual(U.cuotaB365({ L: 5.5, cu: 1.8, b3: 1.005 }), 1.005);
  [{ cu: 1.8 }, { cu: 1.8, b3: null }, { b3: '1.95' }, { b3: 1 }, { b3: 0.5 }, { b3: 0 }, { b3: -2 }, { b3: NaN }, { b3: Infinity }, { b3: 5000 }, { b3: [1.9] }, null, undefined, 'x']
    .forEach((s) => assert.strictEqual(U.cuotaB365(s), null, JSON.stringify(s)));
});

test('bet365: qué casa paga más; iguales a dos decimales (lo que se ve) no marca a ninguna', () => {
  assert.strictEqual(U.mejorCasa({ cu: 1.8, b3: 1.95 }), 'bet365');
  assert.strictEqual(U.mejorCasa({ cu: 1.67, b3: 1.625 }), 'betano');
  assert.strictEqual(U.mejorCasa({ cu: 1.63, b3: 1.625 }), null, '1,625 se muestra 1,63: empate');
  assert.strictEqual(U.mejorCasa({ cu: 1.5, b3: 1.5 }), null);
  assert.strictEqual(U.mejorCasa({ cu: 1.5, b3: 1.504 }), null);
  assert.strictEqual(U.mejorCasa({ cu: 1.5, b3: 1.51 }), 'bet365');
  [{ cu: 1.8 }, { b3: 1.9 }, { cu: null, b3: 1.9 }, { cu: '1.8', b3: 1.9 }, { cu: 1.8, b3: 'x' }, null, undefined].forEach((s) => assert.strictEqual(U.mejorCasa(s), null, JSON.stringify(s)));
  assert.strictEqual(U.b365Mejor({ cu: 1.8, b3: 1.95 }), true);
  [{ cu: 1.95, b3: 1.8 }, { cu: 1.8, b3: 1.8 }, { cu: 1.8 }, null].forEach((s) => assert.strictEqual(U.b365Mejor(s), false, JSON.stringify(s)));
});

test('bet365: el enlace del grupo (b3u) solo vale si el dominio es exactamente uno de los de bet365', () => {
  ['https://www.bet365.com/#/AC/B18/C20604387/D43/E181378/F43/', 'https://www.bet365.bet.ar/#/AC/B18/', 'https://www.bet365.com/x?y=1'].forEach((u) => assert.strictEqual(U.urlB365(u), u));
  ['https://www.bet365.malo.example/x', 'https://www.bet365.com.malo.example/', 'https://www.bet365.com@malo.example/x', 'https://www.bet365.es/x?y=1', 'https://www.bet365.com/\u202ex',
    'https://www.bet365.com/x\ny', 'http://www.bet365.com/', 'https://bet365.com/', 'https://www.bet365.com.malo.example@malo.example/', 'https://malo.example/https://www.bet365.com/', 'javascript:alert(1)//https://www.bet365.com',
    ' https://www.bet365.com/', 'https://www.bet365.com/"onmouseover="x', 'https://www.bet365.com/<b>', "https://www.bet365.com/'x", 'https://www.bet365.com/a b', 'https://www.bet365.com/a\\b', 'https://www.bet365.com:8443/',
    'https://www.bet365.com/' + 'a'.repeat(200), 'https://www.bet365', '', null, undefined, 5, {}, ['https://www.bet365.com/']].forEach((u) => assert.strictEqual(U.urlB365(u), '', String(u).slice(0, 60)));
});

test('bet365: es solo para comparar — la pata, las líneas recomendadas, el top 10 y las sugeridas siguen con la cuota de Betano', () => {
  const Top = require('../docs/top.js'), Sug = require('../docs/sugeridas.js');
  const paso = (L, cu, p, b3) => Object.assign({ L, cu, p, pi: p - 0.01, c: 'verde', edge: 3, ju: 5, fl: [], h: { l5: 0.8, l10: 0.8, l15: 0.8, l20: 0.8, t: 0.7, u50: 0.7 }, n: { l5: 5, l10: 10, l15: 15, l20: 20, t: 30, u50: 50 } }, b3 == null ? {} : { b3 });
  const grupo = (id, pasos) => ({ id, j: 'Jugador ' + id, eq: 'AAA', riv: 'BBB', loc: true, gid: 'g' + id, m: 'pts', mn: 'Puntos', per: null, est: null, mod: 'completo', L: pasos[0].L, min: 30, pasos });
  // una línea que en Betano paga 1,35 y en bet365 1,90: para el top 10 (cuota de Betano ≥ 1,40) no existe
  const barata = grupo(1, [paso(10.5, 1.35, 0.7, 1.9)]), buena = grupo(2, [paso(12.5, 1.5, 0.66, 1.3)]);
  assert.deepStrictEqual(Top.lista([barata, buena], { ventana: 'l10', mercados: 'todos', n: 10, cuotaMin: Top.CUOTA_MIN }).map((x) => x.g.id), [2]);
  // la pata guarda la cuota de Betano y nada de bet365
  const pata = U.nuevaPata(buena, buena.pasos[0], 'mas');
  assert.deepStrictEqual([pata.cuota, pata.cuotaOrig, pata.fuente], [1.5, 1.5, 'Betano']);
  assert.ok(!('b3' in pata));
  // las mismas líneas con y sin b3 dan las mismas sugeridas y la misma línea recomendada
  const dia = (conB3) => [1, 2, 3, 4, 5, 6].map((id) => grupo(id, [paso(10.5, 1.5, 0.72, conB3 ? 2.4 : null), paso(12.5, 1.9, 0.62, conB3 ? 1.2 : null)]));
  const firma = (gs) => JSON.stringify(Sug.todas(gs).map((c) => [c.nombre, c.legs.map((l) => [l.g.id, l.s.L, l.cu])]));
  assert.strictEqual(firma(dia(true)), firma(dia(false)));
  assert.strictEqual(U.recPaso(dia(true)[0]).L, U.recPaso(dia(false)[0]).L);
  assert.strictEqual(U.cuotaDe(dia(true)[0].pasos[0]), 1.5);
});

test('bet365: el filtro «Solo donde bet365 paga más» está en la página y «Mis filtros» no lo guarda', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  assert.match(html, /<input type="checkbox" id="f-b365"[^>]*> Solo donde bet365 paga más que Betano<\/label>/);
  const c = U.leerCriterios({ minP: 0.6, colores: ['verde'], grupo: 'principales', mercado: '', soloCompleto: false, ocultarBajas: false, orden: 'edge', acierto: 'l10', soloB365: true, soloBajaRec: true });
  assert.ok(c, 'los criterios se leen');
  assert.ok(!('soloB365' in c) && !('soloBajaRec' in c), 'ninguno de los dos filtros de situación se guarda');
});
