// Pruebas de lo que usa la pantalla «Seguimiento» y «Las 5 de hoy» (docs/seguimiento.js, la parte de lectura y presentación de
// docs/data/seguimiento.json): validación del archivo (viene de afuera), formatos es-AR, la serie y la geometría del gráfico del banco,
// los desgloses y las apuestas de hoy (fijas o provisorias). Lo que se ve en la página lo prueba tests/e2e.js.
// Ejecutar: node --test tests/seguimiento_vista.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../docs/seguimiento.js');

const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/seguimiento.json'), 'utf8'));
const clon = (x) => JSON.parse(JSON.stringify(x == null ? FIX : x));
const NBSP = '\u00a0';
const plano = (x) => Object.assign({}, x);            // los desgloses salen sin prototipo: para compararlos con un objeto común
const simple = (x) => Object.assign({ id: 7, j: 'Ana Pérez', eq: 'BOS', gid: '0022600001', partido: 'BOS @ NYK', m: 'stl', L: 1.5, lado: 'menos', cu: 1.42, p: 0.7, stake: 2, res: null, valor: null, neto: null }, x || {});
const dia = (fecha, apuestas, x) => Object.assign({ fecha, estado: 'pendiente', simples: { apuestas, apostado: 0, neto: 0, banco: 100 }, dobles: { apuestas: [] }, sonadora: { apuestas: [] } }, x || {});
const doc = (dias, x) => Object.assign({ v: 2, desde: '2026-12-29', banco_inicial: 100, muestra_min: 300, tableros: {}, dias }, x || {});

test('leer: el archivo de ejemplo queda entero, con los días del más viejo al más nuevo', () => {
  const d = S.leer(clon());
  assert.deepStrictEqual(Object.keys(d), ['v', 'generado_en', 'desde', 'banco_inicial', 'muestra_min', 'dias_espera', 'ejemplo', 'tableros', 'dias']);
  assert.deepStrictEqual([d.v, d.desde, d.banco_inicial, d.muestra_min, d.ejemplo], [2, '2026-12-23', 100, 300, false]);
  assert.deepStrictEqual(d.dias.map((x) => x.fecha), FIX.dias.map((x) => x.fecha));
  assert.deepStrictEqual(d.dias.map((x) => x.estado), ['cerrado', 'cerrado', 'cerrado', 'cerrado', 'cerrado', 'pendiente']);
  assert.deepStrictEqual(Object.keys(d.tableros), ['simples', 'dobles', 'sonadora']);
  for (const t of S.TABLEROS) {
    for (const k of ['apuestas', 'ganadas', 'perdidas', 'anuladas', 'pendientes', 'apostado', 'neto', 'rendimiento', 'error', 'acierto', 'cuota_media', 'equilibrio', 'banco', 'banco_min', 'caida_max', 'dias', 'dias_positivos']) {
      assert.strictEqual(d.tableros[t][k], FIX.tableros[t][k], t + '.' + k);
    }
    assert.deepStrictEqual(plano(d.tableros[t].por_stake), FIX.tableros[t].por_stake);
    assert.deepStrictEqual(plano(d.tableros[t].por_tipo), FIX.tableros[t].por_tipo);
    d.dias.forEach((x, i) => assert.strictEqual(x[t].apuestas.length, FIX.dias[i][t].apuestas.length, t + ' ' + x.fecha));
  }
  const a = d.dias[0].simples.apuestas[0], o = FIX.dias[0].simples.apuestas[0];
  assert.deepStrictEqual(a, { id: o.id, j: o.j, eq: o.eq, gid: o.gid, partido: o.partido, m: o.m, L: o.L, lado: o.lado, cu: o.cu, p: o.p, res: o.res, valor: o.valor, vencida: false, stake: o.stake, neto: o.neto });
  const c = d.dias[1].dobles.apuestas[0];
  assert.deepStrictEqual(Object.keys(c), ['id', 'nombre', 'stake', 'cuota', 'p', 'res', 'pago', 'neto', 'legs']);
  assert.deepStrictEqual([c.id, c.nombre, c.res, c.cuota, c.pago], ['doble', 'Doble 1', 'ganada', 2.074, 1.44], 'una pata anulada: la cuota se recalculó');
  assert.strictEqual(S.leer(d), d, 'leer un documento ya limpio lo devuelve tal cual');
  assert.strictEqual(S.leer(Object.assign(clon(), { ejemplo: true })).ejemplo, true);
  assert.strictEqual(S.leer(Object.assign(clon(), { ejemplo: 'sí' })).ejemplo, false);
});

test('leer: lo que no es un seguimiento v = 1 da null (la página muestra el estado vacío, nunca un error)', () => {
  for (const x of [null, undefined, 0, 1, '', 'hola', true, [], [1, 2], () => 1, { v: 1, dias: [] }, { v: '2', dias: [] }, { dias: [] }, {}]) {
    assert.strictEqual(S.leer(x), null, JSON.stringify(x));
  }
  const vacio = S.leer({ v: 2 });
  assert.deepStrictEqual([vacio.dias, vacio.desde, vacio.banco_inicial, vacio.muestra_min, vacio.generado_en], [[], null, 100, 300, null]);
  assert.deepStrictEqual([vacio.tableros.simples.banco, vacio.tableros.simples.apuestas, vacio.tableros.simples.rendimiento, plano(vacio.tableros.sonadora.por_tipo)], [100, 0, null, {}]);
  assert.deepStrictEqual(S.muestra(vacio, 'simples'), { n: 0, min: 300, alcanza: false });
});

test('leer: un archivo roto o malicioso no rompe nada: tipos revisados, lo ilegible se descarta', () => {
  const malo = {
    v: 2, generado_en: '<img src=x onerror=alert(1)>', desde: '2026-13-45', banco_inicial: -5, muestra_min: 'muchas', ejemplo: 1,
    tableros: { simples: { apuestas: '12', ganadas: -3, perdidas: 1e99, banco: 'cien', rendimiento: NaN, acierto: 7, error: Infinity, cuota_media: 0.5, dias: 2, dias_positivos: 9,
      por_stake: { '2': { n: 3, ganadas: 9, apostado: 'x', neto: 1 }, '<b>': { n: 1 }, sinN: { ganadas: 1 }, lista: [1] }, por_tipo: 'no' }, dobles: [1, 2], sonadora: null },
    dias: [
      null, 7, 'x', [], { fecha: '2026-02-30', simples: { apuestas: [simple()] } }, { fecha: 20261229 }, { fecha: '2026-12-20' }, { fecha: '2026-12-21', simples: 'no' },
      dia('2026-12-28', [simple({ j: '<script>alert(1)</script>\u0000\n  Juan', eq: '<b>', partido: '<i>x</i>'.repeat(20), gid: '../../x', id: '0x10', p: 5, res: 'robada', valor: 'dos', neto: {}, vencida: 'sí' }),
        simple({ m: 'PTS<' }), simple({ L: '1.5' }), simple({ lado: 'ambos' }), simple({ cu: 1 }), simple({ cu: Infinity }), simple({ stake: 0 }), simple({ stake: 99 }), simple({ stake: '2' }), null, 'x', [simple()]],
        { estado: '<x>', dobles: { apuestas: [{ id: 'doble', stake: 2, cuota: 2.1, legs: [simple(), null, simple({ m: 9 })] }, { id: 'DOBLE!', stake: 2, cuota: 2, legs: [simple()] }, { id: 'triple', stake: 1, cuota: 3, legs: [] },
          { id: 'cinco', stake: 1, cuota: 'x', legs: [simple()] }, { id: 'rara', nombre: '<u>Rara</u>', stake: 0.5, cuota: 4, res: 'ganada', pago: -1, neto: 1e9, legs: [simple()] }] }, sonadora: 5 }),
      dia('2026-12-28', [simple({ j: 'Repetido' })]),
      dia('2026-12-27', [simple({ res: 'ganada', valor: 1, neto: 0.84 })], { estado: 'cerrado' }),
    ],
  };
  const d = S.leer(malo);
  assert.deepStrictEqual([d.generado_en, d.desde, d.banco_inicial, d.muestra_min, d.ejemplo], [null, null, 100, 300, false]);
  assert.deepStrictEqual(d.dias.map((x) => x.fecha), ['2026-12-27', '2026-12-28'], 'solo los días con fecha real y alguna apuesta legible, ordenados y sin repetir');
  const hoy = d.dias[1];
  assert.strictEqual(hoy.estado, 'parcial', 'un estado desconocido se deduce de las apuestas (una de las tres legibles tiene resultado)');
  assert.strictEqual(hoy.simples.apuestas.length, 1, 'solo queda la apuesta a la que no le falta nada imprescindible');
  const a = hoy.simples.apuestas[0];
  assert.strictEqual(a.j, '<script>alert(1)</script> Juan', 'el nombre queda como texto de una línea (la pantalla lo escapa)');
  assert.deepStrictEqual([a.eq, a.gid, a.id, a.p, a.res, a.valor, a.neto, a.vencida], ['', null, null, null, null, null, null, false]);
  assert.ok(a.partido.length <= 24);
  assert.deepStrictEqual(hoy.dobles.apuestas.map((c) => [c.id, c.nombre, c.legs.length, c.pago, c.neto]), [['doble', 'Doble', 1, null, null], ['rara', '<u>Rara</u>', 1, null, null]]);
  assert.deepStrictEqual(hoy.sonadora.apuestas, []);
  // el bloque «tableros» no se entiende (cuentas en texto, negativas, infinitas) y los días traen apuestas: el resumen sale de los días
  const t = d.tableros.simples;
  assert.deepStrictEqual([t.apuestas, t.ganadas, t.perdidas, t.pendientes, t.apostado, t.neto, t.banco, t.rendimiento, t.acierto, t.error, t.cuota_media, t.dias, t.dias_positivos],
    [1, 1, 0, 1, 2, 0.84, 100.84, 0.42, 1, null, 1.42, 1, 1]);
  assert.deepStrictEqual(plano(t.por_stake), { 2: { n: 1, ganadas: 1, apostado: 2, neto: 0.84 } });
  assert.deepStrictEqual(plano(t.por_tipo), { menos: { n: 1, ganadas: 1, apostado: 2, neto: 0.84 } });
  assert.deepStrictEqual([d.tableros.dobles.banco, d.tableros.dobles.ganadas, d.tableros.sonadora.apuestas, d.tableros.sonadora.banco], [101.5, 1, 0, 100]);
  // nada de lo que sale tiene un tipo inesperado: se puede volver a escribir como JSON y leer de nuevo
  assert.deepStrictEqual(JSON.parse(JSON.stringify(S.leer(JSON.parse(JSON.stringify(d))))), JSON.parse(JSON.stringify(d)));
  // topes de cordura: ni mil días ni cien apuestas por día
  const fechaN = (i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
  const muchos = S.leer(doc(Array.from({ length: 900 }, (_, i) => dia(fechaN(i), Array.from({ length: 80 }, () => simple())))));
  assert.strictEqual(muchos.dias.length, 400);
  assert.strictEqual(muchos.dias[399].fecha, '2022-06-18', 'quedan los últimos');
  assert.strictEqual(muchos.dias[0].simples.apuestas.length, 12);
});

test('leer: los días se ordenan ANTES de cortar a 400: de un archivo del más nuevo al más viejo también quedan los más nuevos', () => {
  const fechaN = (i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
  const alReves = Array.from({ length: 900 }, (_, i) => dia(fechaN(899 - i), [simple()]));
  assert.strictEqual(alReves[0].fecha, '2022-06-18');
  const d = S.leer(doc(alReves));
  assert.deepStrictEqual([d.dias.length, d.dias[0].fecha, d.dias[399].fecha], [400, fechaN(500), '2022-06-18']);
  // y desordenado: el día más nuevo, que está al principio del archivo, no se pierde
  const mezcla = alReves.slice(0, 1).concat(alReves.slice(450), alReves.slice(1, 450));
  const m = S.leer(doc(mezcla));
  assert.deepStrictEqual([m.dias.length, m.dias[0].fecha, m.dias[399].fecha], [400, fechaN(500), '2022-06-18']);
});

test('leer: claves «__proto__», «constructor» y «prototype» no entran ni como tipo de un desglose ni como combinada, y los desgloses no tienen prototipo', () => {
  const p = S.leer(JSON.parse('{"v":2,"__proto__":{"dias":[1]},"tableros":{"simples":{"apuestas":4,"por_stake":{"__proto__":{"n":3},"2":{"n":1,"ganadas":1,"apostado":2,"neto":1}},' +
    '"por_tipo":{"__proto__":{"n":1},"constructor":{"n":2,"ganadas":1},"prototype":{"n":1},"mas":{"n":1,"ganadas":1,"apostado":1,"neto":0.5},"tostring":{"n":1}}}},"dias":[]}'));
  const s = p.tableros.simples;
  for (const k of ['por_tipo', 'por_stake']) {
    assert.strictEqual(Object.getPrototypeOf(s[k]), null, k + ' sin prototipo');
    for (const mala of ['__proto__', 'constructor', 'prototype']) assert.strictEqual(Object.prototype.hasOwnProperty.call(s[k], mala), false, k + '.' + mala);
    assert.strictEqual(s[k].constructor, undefined); assert.strictEqual(s[k].toString, undefined);
  }
  assert.deepStrictEqual(Object.keys(s.por_tipo), ['mas', 'tostring']);
  assert.deepStrictEqual(Object.keys(s.por_stake), ['2']);
  assert.deepStrictEqual(S.desglose(s, 'por_tipo').map((f) => [f.k, f.nombre]), [['mas', 'Más de'], ['tostring', 'tostring']]);
  assert.strictEqual({}.dias, undefined);
  // desglose() con un objeto que no pasó por leer(): tampoco muestra «function Object() { [native code] }» ni «[object Object]»
  const sucio = { por_tipo: JSON.parse('{"constructor":{"n":2,"ganadas":1,"apostado":2,"neto":1},"__proto__":{"n":1,"ganadas":1,"apostado":1,"neto":1},"toString":{"n":1,"ganadas":0,"apostado":1,"neto":-1},"doble":{"n":1,"ganadas":1,"apostado":2,"neto":2}}') };
  const filas = S.desglose(sucio, 'por_tipo');
  assert.deepStrictEqual(filas.map((f) => f.nombre).sort(), ['Doble', 'toString']);
  filas.forEach((f) => assert.strictEqual(typeof f.nombre, 'string'));
  assert.deepStrictEqual(S.desglose(sucio, 'constructor'), []);
  assert.deepStrictEqual(S.desglose(sucio, '__proto__'), []);
  // el nombre de un tipo: solo las claves propias del diccionario
  assert.deepStrictEqual(['doble', 'mas', 'sonadora'].map(S.nombreTipo), ['Doble', 'Más de', 'Soñadora']);
  for (const k of ['constructor', '__proto__', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', '', 'otra', null, undefined, 1, {}, ['doble']]) assert.strictEqual(S.nombreTipo(k), null, String(k));
  // una combinada con esos nombres de id se descarta; las demás conservan un nombre de texto
  const patas = [simple(), simple({ id: 8, j: 'Otro' })];
  const c = S.leer(doc([dia('2026-12-30', [simple()], { dobles: { apuestas: [{ id: '__proto__', stake: 1, cuota: 2, legs: patas }, { id: 'constructor', stake: 1, cuota: 2, res: 'ganada', neto: 1, legs: patas },
    { id: 'prototype', stake: 1, cuota: 2, legs: patas }, { id: 'tostring', stake: 1, cuota: 2, res: 'ganada', neto: 1, legs: patas }, { id: 'triple', stake: 1, cuota: 2, legs: patas }] } })]));
  assert.deepStrictEqual(c.dias[0].dobles.apuestas.map((x) => [x.id, x.nombre]), [['tostring', 'tostring'], ['triple', 'triple']]);
  // …y el resumen sacado de los días tampoco las cuenta ni cambia el prototipo de sus tablas
  const r = c.tableros.dobles;
  assert.deepStrictEqual([r.apuestas, r.ganadas, r.pendientes, Object.getPrototypeOf(r.por_tipo), Object.keys(r.por_tipo)], [1, 1, 1, null, ['con_menos']]);
});

test('leer: valores absurdos se descartan (la pantalla muestra «—»): ni «+999.900,0%» ni un banco de millones', () => {
  const tab = (x) => S.leer(doc([], { tableros: { simples: Object.assign({ apuestas: 10, ganadas: 6, perdidas: 4 }, x) } })).tableros.simples;
  // tasas
  assert.deepStrictEqual([9999, 100.01, -1.01, Infinity, '0.1'].map((v) => tab({ rendimiento: v }).rendimiento), [null, null, null, null, null]);
  assert.deepStrictEqual([100, -1, 0.059].map((v) => tab({ rendimiento: v }).rendimiento), [100, -1, 0.059]);
  assert.deepStrictEqual([9999, 100.01, -0.1].map((v) => tab({ error: v }).error), [null, null, null]);
  assert.deepStrictEqual([null, 0, 0.204, 100].map((v) => tab({ error: v }).error), [null, 0, 0.204, 100], 'error: null hasta que hay 2 días cerrados');
  assert.deepStrictEqual([7, 1.01, -0.1].map((v) => tab({ acierto: v }).acierto), [null, null, null]);
  assert.deepStrictEqual([7, 1.01, -0.1].map((v) => tab({ equilibrio: v }).equilibrio), [null, null, null]);
  assert.deepStrictEqual([1001, 1, 0.5].map((v) => tab({ cuota_media: v }).cuota_media), [null, null, null]);
  assert.strictEqual(tab({ cuota_media: 1000 }).cuota_media, 1000);
  // cuentas
  assert.deepStrictEqual([1e9, 10001, -1, 2.7, 10000].map((v) => tab({ anuladas: v }).anuladas), [0, 0, 0, 2, 10000]);
  assert.deepStrictEqual([tab({ dias: 1e9 }).dias, tab({ dias: 5, dias_positivos: 9 }).dias_positivos], [0, 5]);
  // plata
  assert.deepStrictEqual([1e9, 100001, -100001].map((v) => tab({ banco: v }).banco), [100, 100, 100], 'un banco imposible vuelve al inicial');
  assert.deepStrictEqual([100000, -100000, 95.44].map((v) => tab({ banco: v }).banco), [100000, -100000, 95.44]);
  assert.deepStrictEqual([1e12, -1e12].map((v) => tab({ neto: v }).neto), [0, 0]);
  assert.deepStrictEqual([tab({ apostado: 1e12 }).apostado, tab({ caida_max: 1e9 }).caida_max, tab({ banco_min: -1e9 }).banco_min], [0, null, null]);
  assert.deepStrictEqual(plano(tab({ por_stake: { 2: { n: 1e9, ganadas: 3, apostado: 1e12, neto: -1e12 }, 3: { n: 4, ganadas: 9, apostado: 12, neto: 1.5 } } }).por_stake), { 3: { n: 4, ganadas: 4, apostado: 12, neto: 1.5 } });
  // lo más grande que se acepta cabe en pocos caracteres
  assert.ok(S.fPctS(S.TOPE.tasa).length <= 10, S.fPctS(S.TOPE.tasa));
  assert.ok(S.fUS(-S.TOPE.plata).length <= 10, S.fUS(-S.TOPE.plata));
  assert.strictEqual(S.fPctS(tab({ rendimiento: 9999 }).rendimiento), '—');
  // en un día: neto, apostado y banco con los mismos topes; cuota y pago de una combinada, hasta 1000 (como scripts/seguimiento.py)
  const d = S.leer(doc([dia('2026-12-30', [simple({ res: 'ganada', valor: 1, neto: 1e9 })], { simples: { apuestas: [simple({ res: 'ganada', valor: 1, neto: 1e9 })], apostado: 1e12, neto: -1e12, banco: 1e12 },
    dobles: { apuestas: [{ id: 'doble', stake: 2, cuota: 1001, legs: [simple(), simple({ id: 8 })] }, { id: 'triple', stake: 1, cuota: 1000, res: 'ganada', pago: 5000, neto: 1e9, legs: [simple(), simple({ id: 8 })] }] } })]));
  const x = d.dias[0];
  assert.deepStrictEqual([x.simples.apuestas[0].neto, x.simples.banco, x.simples.neto, x.simples.apostado], [null, null, 0.84, 2], 'lo que no vale se saca de las apuestas');
  assert.deepStrictEqual(x.dobles.apuestas.map((c) => [c.id, c.cuota, c.pago, c.neto]), [['triple', 1000, null, null]]);
  const py = fs.readFileSync(path.join(__dirname, '../scripts/seguimiento.py'), 'utf8');
  assert.ok(new RegExp('^CUOTA_MAX = ' + S.TOPE.cuota + '(\\.0)?\\b', 'm').test(py), 'CUOTA_MAX de scripts/seguimiento.py');
  assert.ok(new RegExp('^STAKE_MAX = ' + S.TOPE.stake + '(\\.0)?\\b', 'm').test(py), 'STAKE_MAX de scripts/seguimiento.py');
});

test('leer: días con resultados y sin el bloque «tableros» → el resumen sale de los días (nunca «banco 100, sin movimientos» arriba de un día con neto)', () => {
  const entero = S.leer(clon());
  for (const quitar of [(x) => { delete x.tableros; }, (x) => { x.tableros = {}; }, (x) => { x.tableros = { simples: {}, dobles: null, sonadora: [] }; }, (x) => { x.tableros = 'no'; }]) {
    const crudo = clon(); quitar(crudo);
    const d = S.leer(crudo);
    for (const t of S.TABLEROS) {
      const a = d.tableros[t], b = entero.tableros[t];
      for (const k of ['apuestas', 'ganadas', 'perdidas', 'anuladas', 'pendientes', 'apostado', 'neto', 'rendimiento', 'error', 'acierto', 'cuota_media', 'equilibrio', 'banco', 'banco_min', 'caida_max', 'dias', 'dias_positivos', 'rendimiento_plano']) {
        assert.strictEqual(a[k], b[k], t + '.' + k + ': igual que el que calcula scripts/seguimiento.py');
      }
      assert.ok(Math.abs(a.stake_medio - b.stake_medio) <= 0.011, t + '.stake_medio');
      assert.deepStrictEqual(plano(a.por_stake), plano(b.por_stake)); assert.deepStrictEqual(plano(a.por_tipo), plano(b.por_tipo));
      assert.strictEqual(a.banco, S.serie(d, t).pop().banco, t + ': el banco del resumen es el último del gráfico');
    }
    assert.notStrictEqual(d.tableros.simples.banco, 100);
    assert.strictEqual(S.muestra(d, 'simples').n, 24);
  }
  // un bloque que trae cuentas se respeta (es el del script); uno vacío con días vacíos queda en cero
  const propio = clon(); propio.tableros.simples.banco = 123.45;
  assert.strictEqual(S.leer(propio).tableros.simples.banco, 123.45);
  const nada = S.leer(doc([dia('2026-12-30', [simple()])]));
  assert.deepStrictEqual([nada.tableros.simples.banco, nada.tableros.simples.apuestas, nada.tableros.simples.pendientes, nada.tableros.simples.error], [100, 0, 1, null]);
  // el día sin neto ni apostado: salen de sus apuestas (ganada: stake × (cuota − 1); perdida: −stake; anulada: 0)
  const dd = S.leer(doc([{ fecha: '2026-12-30', simples: { apuestas: [simple({ res: 'ganada', valor: 1, cu: 1.5, stake: 2 }), simple({ id: 8, res: 'perdida', valor: 3, stake: 3 }), simple({ id: 9, res: 'anulada', stake: 1 }), simple({ id: 10 })] } },
    { fecha: '2026-12-31', simples: { apuestas: [simple({ res: 'ganada', valor: 1, cu: 2, stake: 1 })] } }]));
  assert.deepStrictEqual(dd.dias.map((x) => [x.simples.neto, x.simples.apostado, x.simples.banco]), [[-2, 5, null], [1, 1, null]]);
  const r = dd.tableros.simples;
  assert.deepStrictEqual([r.apuestas, r.ganadas, r.perdidas, r.anuladas, r.pendientes, r.apostado, r.neto, r.banco, r.banco_min, r.caida_max, r.dias, r.dias_positivos, r.acierto, r.cuota_media],
    [4, 2, 1, 1, 1, 6, -1, 99, 98, 2, 2, 1, 0.6667, 1.64]);
  assert.strictEqual(r.rendimiento, -0.1667);
  assert.ok(r.error > 0 && r.error < 2, 'con 2 días cerrados ya hay margen de error: ' + r.error);
  assert.deepStrictEqual(S.serie(dd, 'simples').map((x) => x.banco), [100, 98, 99]);
});

test('leer: una apuesta anulada porque el resultado nunca llegó queda marcada (vencida)', () => {
  const d = S.leer(doc([dia('2026-12-20', [simple({ res: 'anulada', vencida: 1, neto: 0 }), simple({ id: 8, res: 'anulada', neto: 0 })], { estado: 'cerrado' })]));
  assert.deepStrictEqual(d.dias[0].simples.apuestas.map((a) => a.vencida), [true, false]);
  // también en una pata de una combinada
  const c = S.leer(doc([dia('2026-12-20', [simple()], { dobles: { apuestas: [{ id: 'doble', stake: 2, cuota: 2, res: 'ganada', pago: 1.42, neto: 0.84,
    legs: [simple({ res: 'anulada', vencida: 1 }), simple({ id: 8, res: 'ganada', valor: 1 }), simple({ id: 9, res: 'anulada' })] }] } })]));
  assert.deepStrictEqual(c.dias[0].dobles.apuestas[0].legs.map((l) => [l.res, l.vencida]), [['anulada', true], ['ganada', false], ['anulada', false]]);
  // los días de espera vienen en el archivo; si no, los 7 de scripts/seguimiento.py
  assert.deepStrictEqual([undefined, 7, 5, 0, -1, 61, '7', 3.9].map((v) => S.leer(doc([], { dias_espera: v })).dias_espera), [7, 7, 5, 7, 7, 7, 7, 3]);
  const py = fs.readFileSync(path.join(__dirname, '../scripts/seguimiento.py'), 'utf8');
  assert.ok(new RegExp('^DIAS_ESPERA = ' + S.DIAS_ESPERA + '\\b', 'm').test(py), 'DIAS_ESPERA de scripts/seguimiento.py');
});

test('leerTableroElegido: lo guardado en el navegador, o «simples» si no vale', () => {
  assert.deepStrictEqual(['simples', 'dobles', 'sonadora'].map(S.leerTableroElegido), ['simples', 'dobles', 'sonadora']);
  for (const x of [null, undefined, '', 'Simples', 'constructor', '__proto__', 1, {}, [], ['sonadora']]) assert.strictEqual(S.leerTableroElegido(x), 'simples', JSON.stringify(x));
});

test('formatos: unidades y porcentajes con coma decimal y signo de verdad', () => {
  assert.deepStrictEqual([2, 0.5, 95.44, 100, 1234.5, 0.004, -0.001].map(S.fU), ['2' + NBSP + 'u', '0,5' + NBSP + 'u', '95,44' + NBSP + 'u', '100' + NBSP + 'u', '1.234,5' + NBSP + 'u', '0' + NBSP + 'u', '0' + NBSP + 'u']);
  assert.deepStrictEqual([-3.5, -99999.99].map(S.fU), ['−3,5' + NBSP + 'u', '−99.999,99' + NBSP + 'u'], 'un banco negativo lleva el signo menos de verdad, no un guion');
  assert.deepStrictEqual([4.44, -6.03, 0, -0.004, 3, -3].map(S.fUS), ['+4,44' + NBSP + 'u', '−6,03' + NBSP + 'u', '0' + NBSP + 'u', '0' + NBSP + 'u', '+3' + NBSP + 'u', '−3' + NBSP + 'u']);
  assert.deepStrictEqual([0.672, 0.7, 1, 0, 0.0004].map(S.fPct), ['67,2%', '70,0%', '100,0%', '0,0%', '0,0%']);
  assert.deepStrictEqual([-0.026, 0.194, 0, -0.0004, -1].map(S.fPctS), ['−2,6%', '+19,4%', '0,0%', '0,0%', '−100,0%']);
  // el intervalo de la reconstrucción se muestra con un decimal, sin redondearlo a favor («−6,5%», no «−6%»)
  assert.deepStrictEqual([-0.065, 0.177].map(S.fPctS), ['−6,5%', '+17,7%']);
  for (const t of S.TABLEROS) { assert.match(S.fPctS(S.RECONSTRUIDO[t].roi_ic[0]), /^[−+]?\d+,\d%$/); assert.match(S.fPct(S.RECONSTRUIDO[t].equilibrio), /^\d+,\d%$/); }
  for (const f of [S.fU, S.fUS, S.fPct, S.fPctS]) for (const x of [null, undefined, NaN, Infinity, '3', {}]) assert.strictEqual(f(x), '—');
});

test('fechas: «Lunes 28/12», «Lun 28/12», «29/12/2026»; una fecha que no existe da vacío', () => {
  assert.strictEqual(S.diaTexto('2026-12-28'), 'Lunes 28/12');
  assert.strictEqual(S.diaTexto('2026-12-28', true), 'Lun 28/12');
  assert.deepStrictEqual(['2026-12-27', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((f) => S.diaTexto(f)),
    ['Domingo 27/12', 'Martes 29/12', 'Miércoles 30/12', 'Jueves 31/12', 'Viernes 01/01', 'Sábado 02/01']);
  assert.strictEqual(S.diaTexto('2026-12-30', true), 'Mié 30/12');
  assert.strictEqual(S.fechaCorta('2026-12-29'), '29/12');
  assert.strictEqual(S.fechaCorta('2026-12-29', true), '29/12/2026');
  for (const x of ['2026-02-30', '2026-13-01', '28/12/2026', '2026-12-28T10:00', '', null, 20261228, {}]) { assert.strictEqual(S.diaTexto(x), ''); assert.strictEqual(S.fechaCorta(x, true), ''); }
  assert.strictEqual(S.DESDE, '2026-12-29', 'el mismo primer día que scripts/seguimiento.py');
  const py = fs.readFileSync(path.join(__dirname, '../scripts/seguimiento.py'), 'utf8');
  assert.ok(new RegExp('^DESDE = "' + S.DESDE + '"', 'm').test(py), 'DESDE de scripts/seguimiento.py');
  assert.ok(new RegExp('^MUESTRA_MIN = ' + S.MUESTRA_MIN + '\\b', 'm').test(py), 'MUESTRA_MIN de scripts/seguimiento.py');
});

test('muestra: cuenta ganadas + perdidas (ni anuladas ni pendientes) contra el mínimo del archivo', () => {
  const d = S.leer(clon());
  assert.deepStrictEqual(S.muestra(d, 'simples'), { n: 24, min: 300, alcanza: false });
  assert.deepStrictEqual(S.muestra(d, 'dobles'), { n: 15, min: 300, alcanza: false });
  assert.deepStrictEqual(S.muestra(S.leer(Object.assign(clon(), { muestra_min: 24 })), 'simples'), { n: 24, min: 24, alcanza: true });
  assert.deepStrictEqual(S.muestra(S.leer(Object.assign(clon(), { muestra_min: 25 })), 'simples'), { n: 24, min: 25, alcanza: false });
  assert.deepStrictEqual(S.muestra(d, 'otra'), { n: 0, min: 300, alcanza: false });
  assert.deepStrictEqual(S.muestra(null, 'simples'), { n: 0, min: 300, alcanza: false });
});

test('serie: el banco día por día desde el inicial; un día sin resultados en ese tablero no entra', () => {
  const d = S.leer(clon());
  const s = S.serie(d, 'simples');
  assert.deepStrictEqual(s[0], { inicio: true, fecha: null, banco: 100, neto: null });
  assert.deepStrictEqual(s.slice(1).map((p) => p.fecha), ['2026-12-23', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'], 'el 29/12 sigue pendiente');
  assert.deepStrictEqual(s.slice(1).map((p) => p.banco), FIX.dias.slice(0, 5).map((x) => x.simples.banco));
  assert.strictEqual(s[s.length - 1].banco, d.tableros.simples.banco, 'el último punto es el banco del resumen');
  let b = 100;
  s.slice(1).forEach((p) => { b = Math.round((b + p.neto) * 100) / 100; assert.strictEqual(p.banco, b, p.fecha); });
  for (const t of ['dobles', 'sonadora']) assert.strictEqual(S.serie(d, t)[5].banco, d.tableros[t].banco);
  assert.deepStrictEqual(S.serie(d, 'otra'), []);
  assert.deepStrictEqual(S.serie(null, 'simples'), []);
  // sin el banco del día en el archivo se acumula el neto
  const sin = clon(); sin.dias.forEach((x) => { delete x.simples.banco; });
  assert.deepStrictEqual(S.serie(S.leer(sin), 'simples').map((p) => p.banco), s.map((p) => p.banco));
  assert.strictEqual(S.serie(S.leer(doc([dia('2026-12-29', [simple()])])), 'simples').length, 1, 'solo el punto de inicio');
});

test('grafico: eje con marcas redondas que siempre incluye la línea de base, con aire arriba y abajo', () => {
  const d = S.leer(clon());
  for (const t of S.TABLEROS) {
    const s = S.serie(d, t), g = S.grafico(s, d.banco_inicial);
    assert.strictEqual(g.puntos.length, s.length);
    assert.deepStrictEqual([g.puntos[0].x, g.puntos[g.puntos.length - 1].x, g.puntos[0].inicio, g.puntos[0].y], [0, 100, true, g.yBase]);
    assert.ok(g.min < Math.min(...s.map((p) => p.banco)) && g.max > Math.max(...s.map((p) => p.banco)), t + ': la curva no toca los bordes');
    assert.ok(g.yBase > 0 && g.yBase < 100, t + ': la línea de base queda adentro');
    assert.ok(g.marcas.length >= 3 && g.marcas.length <= 8, t + ': ' + g.marcas.length + ' marcas');
    assert.ok(g.marcas.some((m) => m.v === 100 && m.y === g.yBase), t + ': hay una marca en el banco inicial');
    assert.deepStrictEqual([g.marcas[0].y, g.marcas[g.marcas.length - 1].y], [100, 0]);
    g.puntos.forEach((p) => assert.ok(p.x >= 0 && p.x <= 100 && p.y > 0 && p.y < 100, t + ' ' + JSON.stringify(p)));
    for (let i = 1; i < g.puntos.length; i++) assert.ok(g.puntos[i].x > g.puntos[i - 1].x);
    // más banco = más arriba (y menor)
    const [alto, bajo] = [g.puntos.reduce((a, p) => (p.banco > a.banco ? p : a)), g.puntos.reduce((a, p) => (p.banco < a.banco ? p : a))];
    assert.ok(alto.y < bajo.y);
  }
  const g = S.grafico(S.serie(d, 'simples'), 100);
  assert.deepStrictEqual([g.min, g.max, g.base], [95, 110, 100]);
  assert.deepStrictEqual(g.marcas.map((m) => m.v), [95, 100, 105, 110]);
  // con menos de 2 días con resultado no hay gráfico
  assert.strictEqual(S.grafico([], 100), null);
  assert.strictEqual(S.grafico([{ inicio: true, banco: 100 }], 100), null);
  assert.strictEqual(S.grafico([{ inicio: true, banco: 100 }, { fecha: '2026-12-29', banco: 101, neto: 1 }], 100), null);
  assert.ok(S.grafico([{ inicio: true, banco: 100 }, { fecha: '2026-12-29', banco: 101, neto: 1 }, { fecha: '2026-12-30', banco: 99, neto: -2 }], 100));
  assert.strictEqual(S.grafico(S.serie(d, 'simples'), NaN), null);
  assert.strictEqual(S.grafico('no', 100), null);
  // banco plano: igual hay un eje (no se divide por cero)
  const plano = S.grafico([{ inicio: true, banco: 100 }, { fecha: '2026-12-29', banco: 100, neto: 0 }, { fecha: '2026-12-30', banco: 100, neto: 0 }], 100);
  assert.ok(plano.max > 100 && plano.min < 100 && plano.puntos.every((p) => p.y === plano.yBase && isFinite(p.y)));
  // puntos sin número se saltean
  assert.strictEqual(S.grafico([{ inicio: true, banco: 100 }, { banco: 'x' }, null, { fecha: '2026-12-29', banco: 90, neto: -10 }, { fecha: '2026-12-30', banco: 250, neto: 160 }], 100).puntos.length, 3);
});

test('desglose: filas por stake (de menor a mayor) y por tipo (en el orden de la pantalla), con acierto y rendimiento', () => {
  const d = S.leer(clon());
  const st = S.desglose(d.tableros.simples, 'por_stake');
  assert.deepStrictEqual(st.map((f) => f.nombre), ['1' + NBSP + 'u', '2' + NBSP + 'u', '3' + NBSP + 'u']);
  assert.strictEqual(st.reduce((a, f) => a + f.n, 0), 24, 'las ganadas o perdidas');
  assert.strictEqual(Math.round(st.reduce((a, f) => a + f.neto, 0) * 100) / 100, d.tableros.simples.neto);
  assert.strictEqual(Math.round(st.reduce((a, f) => a + f.apostado, 0) * 100) / 100, d.tableros.simples.apostado);
  st.forEach((f) => { assert.strictEqual(f.acierto, f.ganadas / f.n); assert.strictEqual(f.rendimiento, f.neto / f.apostado); });
  assert.deepStrictEqual(S.desglose(d.tableros.simples, 'por_tipo').map((f) => [f.k, f.nombre]), [['mas', 'Más de'], ['menos', 'Menos de']]);
  assert.deepStrictEqual(S.desglose(d.tableros.dobles, 'por_tipo').map((f) => f.nombre), ['Con un «menos de»']);
  assert.deepStrictEqual(S.desglose(d.tableros.dobles, 'por_stake').map((f) => f.nombre), ['2' + NBSP + 'u']);
  assert.deepStrictEqual(S.desglose(d.tableros.sonadora, 'por_tipo').map((f) => f.nombre), ['Solo «más de»']);
  assert.deepStrictEqual(S.desglose({ por_tipo: { con_menos: { n: 1 }, solo_mas: { n: 1 } } }, 'por_tipo').map((f) => f.k), ['solo_mas', 'con_menos'], 'en el orden de la pantalla');
  assert.deepStrictEqual(S.desglose(S.leer({ v: 2 }).tableros.simples, 'por_stake'), []);
  assert.deepStrictEqual(S.desglose(null, 'por_stake'), []);
  assert.deepStrictEqual(S.desglose(d.tableros.simples, 'otra'), []);
  // un tipo que la pantalla no conoce va al final con su clave; sin apostado no hay rendimiento
  const raro = S.leer(doc([], { tableros: { dobles: { por_tipo: { zeta: { n: 2, ganadas: 1, apostado: 0, neto: 0 }, doble: { n: 1, ganadas: 1, apostado: 2, neto: 2 } }, por_stake: { x: { n: 1 }, '-1': { n: 1 }, 2: { n: 1, ganadas: 1, apostado: 2, neto: 2 } } } } }));
  assert.deepStrictEqual(S.desglose(raro.tableros.dobles, 'por_tipo').map((f) => [f.nombre, f.rendimiento]), [['Doble', 1], ['zeta', null]]);
  assert.deepStrictEqual(S.desglose(raro.tableros.dobles, 'por_stake').map((f) => f.k), ['2']);
});

test('diaDe y deHoy: las fijas del archivo si el día ya está; si no, las provisorias con la regla del día', () => {
  const d = S.leer(clon());
  assert.strictEqual(S.diaDe(d, '2026-12-28').fecha, '2026-12-28');
  for (const x of ['2026-12-24', '', null, undefined, 20261228]) assert.strictEqual(S.diaDe(d, x), null);
  assert.strictEqual(S.diaDe(null, '2026-12-28'), null);
  let n = 0;
  const grupo = (j, gid, p, x) => Object.assign({ id: ++n, j, eq: 'AAA', gid, m: 'stl', mn: 'Robos', per: null, est: null, pasos: [{ L: 1.5, cu: 1.52, p, pi: p }] }, x || {});
  const gs = [grupo('Uno', 'g1', 0.72), grupo('Dos', 'g2', 0.71), grupo('Tres', 'g3', 0.70), grupo('Cuatro', 'g4', 0.69), grupo('Cinco', 'g5', 0.68), grupo('Seis', 'g6', 0.67)];
  // el día está en el archivo: son esas (con su resultado), sin mirar los datos de hoy
  const fijas = S.deHoy(d, '2026-12-28', gs);
  assert.strictEqual(fijas.fijas, true);
  assert.deepStrictEqual(fijas.filas.map((x) => [x.j, x.res, x.stake]), FIX.dias[4].simples.apuestas.map((x) => [x.j, x.res, x.stake]));
  assert.deepStrictEqual(S.deHoy(d, '2026-12-29', gs).filas.map((x) => x.res), [null, null, null, null, null]);
  // el día no está (o no hay archivo): provisorias, con el mismo formato de fila
  for (const dd of [d, null, S.leer({ v: 2 })]) {
    const prov = S.deHoy(dd, '2026-12-30', gs);
    assert.strictEqual(prov.fijas, false);
    assert.deepStrictEqual(prov.filas.map((x) => x.j), ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco']);
    assert.deepStrictEqual(prov.filas[0], { id: gs[0].id, j: 'Uno', eq: 'AAA', gid: 'g1', partido: '', m: 'stl', L: 1.5, lado: 'mas', cu: 1.52, p: 0.72, stake: 3, res: null, valor: null, neto: null });
    assert.deepStrictEqual(prov.filas.map((x) => x.stake), gs.slice(0, 5).map((g) => S.stakeSimple(g.pasos[0].p, g.pasos[0].cu)));
  }
  // las mismas que elige la regla (las que quedarían fijas en la foto del historial)
  assert.deepStrictEqual(S.deHoy(null, '2026-12-30', gs).filas.map((x) => [x.id, x.lado, x.L, x.stake]), S.simples(gs).map((x) => [x.g.id, x.lado, x.L, x.stake]));
  // excluir: partidos empezados y bajas del reporte oficial quedan afuera de las provisorias, no de las fijas
  const sin = S.deHoy(null, '2026-12-30', gs, { excluir: (g) => g.gid === 'g1' || g.j === 'Tres' });
  assert.deepStrictEqual(sin.filas.map((x) => x.j), ['Dos', 'Cuatro', 'Cinco', 'Seis']);
  assert.strictEqual(S.deHoy(d, '2026-12-28', gs, { excluir: () => true }).filas.length, 5);
  // un día del archivo sin simples legibles no cuenta como fijo
  const roto = S.leer(doc([dia('2026-12-30', [], { dobles: { apuestas: [{ id: 'doble', stake: 2, cuota: 2, legs: [simple()] }] } })]));
  assert.strictEqual(S.deHoy(roto, '2026-12-30', gs).fijas, false);
  // sin candidatas no hay filas (la sección del inicio se esconde)
  assert.deepStrictEqual(S.deHoy(null, '2026-12-30', []), { fijas: false, filas: [] });
  assert.deepStrictEqual(S.deHoy(null, '2026-12-30', null), { fijas: false, filas: [] });
});

test('cuotaHoy: la cuota de hoy de la misma línea de una apuesta fija, o null si esa línea ya no está', () => {
  const g = { id: 7, m: 'stl', L: 1.5, pasos: [{ L: 0.5, cu: 1.1 }, { L: 1.5, cu: 2.4 }, { L: 2.5, cu: null }], menos: { L: 1.5, cu: 1.4, p: 0.7 } };
  assert.strictEqual(S.cuotaHoy(g, simple({ lado: 'menos', L: 1.5, cu: 1.99 })), 1.4, 'la de hoy, no la que quedó fija');
  assert.strictEqual(S.cuotaHoy(g, simple({ lado: 'mas', L: 1.5 })), 2.4);
  assert.strictEqual(S.cuotaHoy(g, simple({ lado: 'mas', L: 0.5 })), 1.1);
  assert.strictEqual(S.cuotaHoy(g, simple({ lado: 'mas', L: 2.5 })), null, 'línea sin cuota');
  assert.strictEqual(S.cuotaHoy(g, simple({ lado: 'mas', L: 3.5 })), null, 'línea que ya no está');
  assert.strictEqual(S.cuotaHoy(g, simple({ lado: 'menos', L: 2.5 })), null, 'el «menos de» es solo de la línea principal');
  assert.strictEqual(S.cuotaHoy(Object.assign({}, g, { L: 2.5 }), simple({ lado: 'menos', L: 1.5 })), null, 'la línea principal se movió');
  assert.strictEqual(S.cuotaHoy(Object.assign({}, g, { menos: { cu: 1.33 } }), simple({ lado: 'menos', L: 1.5 })), 1.33, 'un «menos» sin L es el de la línea principal');
  assert.strictEqual(S.cuotaHoy(Object.assign({}, g, { menos: null }), simple({ lado: 'menos', L: 1.5 })), null);
  for (const x of [null, undefined, {}, { pasos: 'x' }]) assert.strictEqual(S.cuotaHoy(x, simple()), null);
  assert.strictEqual(S.cuotaHoy(g, null), null);
});

test('tituloHoy: «Las 5 de hoy» solo si los datos son de hoy; si no, el día de los datos', () => {
  assert.strictEqual(S.tituloHoy('2026-12-29', '2026-12-29'), 'Las 5 de hoy');
  assert.strictEqual(S.tituloHoy('2026-12-28', '2026-12-29'), 'Las 5 del lunes 28/12');
  assert.strictEqual(S.tituloHoy('2026-12-26', '2026-12-29'), 'Las 5 del sábado 26/12');
  assert.strictEqual(S.tituloHoy('2026-12-30', '2026-12-29'), 'Las 5 del miércoles 30/12');
  for (const x of [null, undefined, '', '28/12', 20261228]) assert.strictEqual(S.tituloHoy(x, '2026-12-29'), 'Las 5 de hoy', 'sin fecha legible no se inventa un día');
});

test('resumen sacado de los días: con todas perdidas no hay margen de error (daría «± 0,0%», como si fuera seguro)', () => {
  const patas = [simple(), simple({ id: 8, j: 'Otro' })], una = (f) => dia(f, [], { estado: 'cerrado', sonadora: { apuestas: [{ id: 'sonadora', nombre: 'Soñadora', stake: 0.5, cuota: 5, res: 'perdida', neto: -0.5, legs: patas }] } });
  const t = S.leer(doc([una('2026-12-30'), una('2026-12-31')])).tableros.sonadora;
  assert.deepStrictEqual([t.perdidas, t.rendimiento, t.error], [2, -1, null]);
});

test('nombres de la pantalla: tres tableros y sus tipos, todos con rótulo', () => {
  assert.deepStrictEqual(Object.keys(S.NOMBRE_TABLERO), S.TABLEROS);
  assert.deepStrictEqual(S.TABLEROS.map((t) => S.NOMBRE_TABLERO[t]), ['Simples', 'Dobles', 'Soñadora']);
  for (const t of S.TABLEROS) for (const d of FIX.dias) for (const a of d[t].apuestas) assert.ok(S.NOMBRE_TIPO[S.tipoDe(a)], t);
  assert.strictEqual(S.tipoDe({ lado: 'menos' }), 'menos');
  assert.strictEqual(S.tipoDe({ legs: [{ lado: 'mas' }, { lado: 'mas' }] }), 'solo_mas');
  assert.strictEqual(S.tipoDe({ legs: [{ lado: 'mas' }, { lado: 'menos' }] }), 'con_menos');
});
