// Pruebas de «Lesiones al minuto» (docs/lesiones.js): validación de data/lesiones.json, índice del día, estado oficial, novedades y frescura.
// Ejecutar: node --test tests/lesiones.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../docs/lesiones.js');
const U = require('../docs/app.js');

const HOY = '2026-12-28', MANANA = '2026-12-29';
const jug = (j, eq, est, x) => Object.assign({ j, k: L.clave(j), id: null, eq, dia: HOY, partido: 'NOP@TOR', hora: '19:30', est, motivo: 'Injury/Illness - Left Ankle Sprain', gl: 0,
  desde: '2026-12-28T22:15:04Z', antes: null }, x || {});
const cambio = (t, j, eq, de, a, x) => Object.assign({ t, rep: '22:15', tipo: 'estado', dia: HOY, eq, j, k: L.clave(j), id: null, de, a, motivo: 'Injury/Illness - Left Ankle Sprain',
  tit: 0, fig: 0, perdidos: 0, primera: 0 }, x || {});
const quinteto = (t, eq, gid, nombres) => ({ t, tipo: 'quinteto', eq, gid, quinteto: nombres });
const doc = (x) => Object.assign({ v: 1, generado_en: '2026-12-29T03:28:29Z', reporte: { fecha: HOY, hora: '22:15', url: 'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-28_10_15PM.pdf', publicado: '2026-12-29T03:15:04Z' },
  jugadores: [], sin_enviar: [], quintetos: {}, cambios: [], fuentes: { reporte: 'ok', quintetos: 'ok' } }, x || {});
const CTX = (x) => Object.assign({ fecha: HOY, equipos: { NOP: 'g1', TOR: 'g1', CLE: 'g2', BOS: 'g2' }, lineas: () => false, combinada: () => false }, x || {});
const T1 = '2026-12-29T01:15:00Z', T2 = '2026-12-29T02:15:00Z', T3 = '2026-12-29T03:15:00Z';

test('clave: sin tildes, mayúsculas, puntos, apóstrofes, guiones ni sufijos (la misma cuenta que clave_nombre del script)', () => {
  assert.strictEqual(L.clave("De'Aaron Fox"), 'de aaron fox');
  assert.strictEqual(L.clave('Jaren Jackson Jr.'), 'jaren jackson');
  assert.strictEqual(L.clave('Nikola Jokić'), 'nikola jokic');
  assert.strictEqual(L.clave('Shai Gilgeous-Alexander'), 'shai gilgeous alexander');
  assert.strictEqual(L.clave('P.J. Washington'), 'p j washington');
  assert.strictEqual(L.clave('  Trey  Murphy III '), 'trey murphy');
  assert.strictEqual(L.clave('Kelly Oubre Jr'), L.clave('KELLY OUBRE JR.'));
  assert.strictEqual(L.clave(null), ''); assert.strictEqual(L.clave(undefined), ''); assert.strictEqual(L.clave(7), '7');
  // los sufijos que saca el script (scripts/actualizar.py → _SUFIJOS) son los mismos que saca la página
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'actualizar.py'), 'utf8');
  const m = /^_SUFIJOS = \{([^}]+)\}/m.exec(src);
  assert.ok(m, 'actualizar.py define _SUFIJOS');
  const sufijos = m[1].split(',').map((x) => x.trim().replace(/"/g, '')).filter(Boolean);
  assert.ok(sufijos.length >= 5);
  sufijos.forEach((s) => assert.strictEqual(L.clave('Juan Perez ' + s), 'juan perez', 'sufijo ' + s));
});

test('apellido: para las listas cortas de un quinteto', () => {
  assert.strictEqual(L.apellido('Jayson Tatum'), 'Tatum');
  assert.strictEqual(L.apellido('Derrick Jones Jr.'), 'Jones');
  assert.strictEqual(L.apellido('Collin Murray-Boyles'), 'Murray-Boyles');
  assert.strictEqual(L.apellido('Nikola Jokić'), 'Jokić');
  assert.strictEqual(L.apellido('Nenê'), 'Nenê');
  assert.strictEqual(L.apellido(''), ''); assert.strictEqual(L.apellido(null), '');
});

test('gravedad: nada < Probable < Day-To-Day < Questionable < Doubtful < Out; «Available» y «Fuera» no cuentan', () => {
  const orden = [null, 'Probable', 'Day-To-Day', 'Questionable', 'Doubtful', 'Out'].map(L.gravedad);
  assert.deepStrictEqual(orden, [0, 1, 2, 3, 4, 5]);
  assert.strictEqual(L.gravedad('Available'), 0); assert.strictEqual(L.gravedad('Fuera'), 0); assert.strictEqual(L.gravedad(''), 0); assert.strictEqual(L.gravedad(undefined), 0);
  assert.strictEqual(L.gravedad('Suspension'), 5, 'un suspendido de hoy.json vale como una baja: el reporte no lo pisa');
  assert.strictEqual(L.gravedad('Algo raro'), 2, 'un estado desconocido de hoy.json se muestra como riesgo medio');
});

test('etiqueta y nivel: las mismas palabras y colores que el resto de la página (NbaUtil.ESTADOS)', () => {
  ['Out', 'Doubtful', 'Questionable', 'Probable', 'Day-To-Day'].forEach((e) => {
    assert.strictEqual(L.etiqueta(e), U.ESTADOS[e].txt, e);
    assert.strictEqual(L.nivel(e), U.ESTADOS[e].nivel, e);
    assert.strictEqual(L.etiqueta(e), U.txtEstado(e));
  });
  assert.strictEqual(L.etiqueta('Available'), 'Disponible'); assert.strictEqual(L.etiqueta('Fuera'), 'Disponible');
  assert.strictEqual(L.nivel('Available'), 'ok'); assert.strictEqual(L.nivel(null), 'ok');
  assert.strictEqual(L.etiqueta('Otro'), 'Otro');
  assert.deepStrictEqual(L.AUSENTES, ['Out', 'Doubtful'], 'los que no entran en el top 10');
  const Top = require('../docs/top.js');
  L.AUSENTES.forEach((e) => assert.ok(Top.AUSENCIAS.includes(e), 'top.js también deja afuera ' + e));
});

test('motivo: sin el prefijo del reporte; G League reconocida', () => {
  assert.strictEqual(L.motivo('Injury/Illness - Left Ankle Sprain'), 'Left Ankle Sprain');
  assert.strictEqual(L.motivo('Injury/Illness - Left Knee; Soreness'), 'Left Knee; Soreness');
  assert.strictEqual(L.motivo('injury / illness – Illness'), 'Illness');
  assert.strictEqual(L.motivo('Injury/Illness'), '');
  assert.strictEqual(L.motivo('G League - Two-Way'), 'G League - Two-Way');
  assert.strictEqual(L.motivo('  Personal   Reasons '), 'Personal Reasons');
  assert.strictEqual(L.motivo(null), ''); assert.strictEqual(L.motivo({}), '');
  assert.strictEqual(L.esGLeague('G League - On Assignment'), true); assert.strictEqual(L.esGLeague('Injury/Illness - Knee'), false); assert.strictEqual(L.esGLeague(null), false);
});

test('leer: cualquier cosa que no sea un archivo de la versión 1 → null, sin romper', () => {
  [null, undefined, 0, 'x', [], [1], {}, { v: 2 }, { v: '1' }, { v: 1.5 }].forEach((x) => assert.strictEqual(L.leer(x), null, JSON.stringify(x)));
  const d = L.leer({ v: 1 });
  assert.deepStrictEqual([d.jugadores, d.cambios, d.sin_enviar, d.quintetos, d.reporte, d.generado_en], [[], [], [], {}, null, null]);
  assert.deepStrictEqual(d.fuentes, { reporte: 'sin dato', quintetos: 'sin dato' });
  assert.strictEqual(L.leer(d), d, 'un documento ya validado no se vuelve a validar');
});

test('leer: descarta lo que no tiene la forma esperada y no confía en nada de lo que llega', () => {
  const d = L.leer({ v: 1, generado_en: 'ayer', reporte: { fecha: '28/12', hora: '22:15<b>', url: 'javascript:alert(1)', publicado: 7 },
    jugadores: [null, 5, 'x', [], {}, jug('Sin Equipo', '', 'Out'), jug('Sin Estado', 'TOR', 'Roto'), jug('Sin Dia', 'TOR', 'Out', { dia: 'hoy' }), jug('<img src=x>', 'tor', 'Out'),
      jug('Vale Uno', 'TOR', 'Out', { id: '203', tit: true, fig: 'sí', perdidos: -2, min: 'mucho', desde: 'nunca', antes: 'Roto', gl: 'no' }),
      jug('Vale Dos', 'NOP', 'Questionable', { k: '', motivo: 'G League - Two-Way', id: 1.5 })],
    sin_enviar: [null, { dia: HOY }, { dia: HOY, eq: 'BOS' }, { dia: 'x', eq: 'BOS' }],
    quintetos: { BOS: { gid: 'g2', est: 'Confirmed', t: 'x', tit: [{ id: 1, j: 'Jayson Tatum', pos: 'F' }, null, { j: '' }], inact: 'no' }, bos: { tit: [{ j: 'X' }] }, CLE: { tit: [] }, NOP: null, TOR: { est: 'Raro', tit: [{ j: 'RJ Barrett' }] } },
    cambios: [null, {}, { t: T1 }, cambio('mal', 'A B', 'TOR', null, 'Out'), cambio(T1, 'A B', 'TOR', null, 'Roto'), cambio(T1, '', 'TOR', null, 'Out'), cambio(T1, 'A B', 'TOR', 'Roto', 'Fuera', { perdidos: 'x', primera: 2 }),
      { t: T1, tipo: 'quinteto', eq: 'BOS', gid: 'g2', quinteto: [] }, { t: T1, tipo: 'quinteto', eq: 'BOS', gid: 'g2', quinteto: ['Jayson Tatum', 5, ''] }, { t: T1, tipo: 'otro', eq: 'BOS' }],
    fuentes: 'ok' });
  assert.strictEqual(d.generado_en, null);
  assert.deepStrictEqual(d.reporte, { fecha: '', hora: '', url: '', publicado: null }, 'un enlace que no es del sitio de la NBA no se usa');
  assert.deepStrictEqual(d.jugadores.map((j) => j.j), ['Vale Uno', 'Vale Dos']);
  const [a, b] = d.jugadores;
  assert.deepStrictEqual([a.id, a.tit, a.fig, a.perdidos, a.min, a.desde, a.antes, a.gl], [203, 1, 0, null, null, null, null, 0]);
  assert.deepStrictEqual([b.k, b.id, b.gl], ['vale dos', null, 1], 'sin «k» se calcula; la G League se reconoce por el motivo');
  assert.deepStrictEqual(d.sin_enviar, [{ dia: HOY, eq: 'BOS' }]);
  assert.deepStrictEqual(Object.keys(d.quintetos), ['BOS', 'TOR']);
  assert.deepStrictEqual(d.quintetos.BOS.tit, [{ id: 1, j: 'Jayson Tatum', pos: 'F' }]);
  assert.strictEqual(d.quintetos.TOR.est, 'Expected');
  assert.deepStrictEqual(d.cambios.map((c) => c.tipo + ':' + (c.a || c.quinteto.join('+'))), ['estado:Fuera', 'quinteto:Jayson Tatum']);
  assert.deepStrictEqual([d.cambios[0].de, d.cambios[0].perdidos, d.cambios[0].primera], [null, null, 0]);
  assert.deepStrictEqual(d.fuentes, { reporte: 'sin dato', quintetos: 'sin dato' });
  // el enlace al reporte solo vale si es https y de nba.com
  const url = (u) => L.leer(doc({ reporte: { fecha: HOY, hora: '22:15', url: u, publicado: T1 } })).reporte.url;
  assert.strictEqual(url('https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-28_10_15PM.pdf'), 'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-28_10_15PM.pdf');
  ['http://ak-static.cms.nba.com/x.pdf', 'https://nba.com.malo.example/x.pdf', 'https://malo.example/nba.com/x.pdf', 'https://ak-static.cms.nba.com/x"onclick="y', 'https://ak-static.cms.nba.com/x y', '//nba.com/x', 7, null]
    .forEach((u) => assert.strictEqual(url(u), '', String(u)));
});

test('indice: solo los jugadores del día de hoy.json, por id y por equipo + nombre', () => {
  const d = doc({ jugadores: [jug('Jakob Poeltl', 'TOR', 'Out', { id: 1627751 }), jug('RJ Barrett', 'TOR', 'Questionable'), jug('Luka Dončić', 'LAL', 'Questionable', { dia: MANANA, id: 1629029 }),
    jug('Jakob Poeltl', 'TOR', 'Probable', { id: 1627751 })] });
  const idx = L.indice(d, HOY);
  assert.strictEqual(idx.n, 2, 'el de mañana no entra y el repetido tampoco');
  assert.strictEqual(idx.hora, '22:15');
  assert.strictEqual(L.buscar(idx, { id: 1627751, j: 'Otro Nombre', eq: 'XXX' }).est, 'Out', 'por id');
  assert.strictEqual(L.buscar(idx, { id: 99, j: 'RJ BARRETT', eq: 'TOR' }).est, 'Questionable', 'sin id en el reporte: por equipo y nombre normalizado');
  assert.strictEqual(L.buscar(idx, { id: 99, j: 'RJ Barrett', eq: 'NOP' }), null, 'el mismo nombre en otro equipo no es él');
  assert.strictEqual(L.buscar(idx, { id: 1629029, j: 'Luka Dončić', eq: 'LAL' }), null);
  assert.strictEqual(L.indice(d, MANANA).n, 1);
  // entradas raras: índice vacío, nada se rompe
  [[null, HOY], [d, null], [d, 'hoy'], [{ v: 3 }, HOY], ['x', 7]].forEach(([a, b]) => { const i = L.indice(a, b); assert.strictEqual(i.n, 0); assert.strictEqual(L.buscar(i, { id: 1627751 }), null); });
  [null, undefined, 'x', 5, []].forEach((x) => { assert.strictEqual(L.buscar(idx, x), null); assert.strictEqual(L.buscar(x, { id: 1627751 }), null); });
});

test('estado oficial: reemplaza al de hoy.json solo si es MÁS grave; «Available» y la G League no cambian nada', () => {
  const d = doc({ jugadores: [jug('Uno Baja', 'TOR', 'Out', { id: 1 }), jug('Dos Duda', 'TOR', 'Questionable', { id: 2 }), jug('Tres Libre', 'TOR', 'Available', { id: 3 }),
    jug('Cuatro Liga', 'TOR', 'Out', { id: 4, motivo: 'G League - Two-Way', gl: 1 }), jug('Cinco Probable', 'TOR', 'Probable', { id: 5 }), jug('Seis Dudoso', 'TOR', 'Doubtful', { id: 6 })] });
  const idx = L.indice(d, HOY), g = (id, est) => ({ id, j: 'x', eq: 'TOR', est: est || null });
  // sin estado en hoy.json: manda el reporte
  assert.deepStrictEqual([1, 2, 5, 6].map((id) => L.estado(idx, g(id)).est), ['Out', 'Questionable', 'Probable', 'Doubtful']);
  assert.ok(L.estado(idx, g(1)).oficial); assert.strictEqual(L.estado(idx, g(1)).hora, '22:15'); assert.strictEqual(L.estado(idx, g(1)).entrada.j, 'Uno Baja');
  // «Available» y G League: como si no figurara
  [3, 4, 99].forEach((id) => { assert.deepStrictEqual(L.estado(idx, g(id)), { est: null, oficial: false, entrada: null, hora: '' }); assert.strictEqual(L.oficial(idx, g(id)), null); });
  assert.strictEqual(L.estado(idx, g(3, 'Questionable')).est, 'Questionable', '«Available» no borra el estado de hoy.json');
  // nunca baja la gravedad
  assert.deepStrictEqual(L.estado(idx, g(2, 'Out')), { est: 'Out', oficial: false, entrada: null, hora: '' });
  assert.strictEqual(L.manda(idx, g(2, 'Questionable')), null, 'igual gravedad: queda el de hoy.json');
  assert.strictEqual(L.manda(idx, g(2, 'Doubtful')), null);
  assert.strictEqual(L.manda(idx, g(5, 'Day-To-Day')), null);
  assert.strictEqual(L.manda(idx, g(1, 'Suspension')), null);
  // sí la sube
  assert.strictEqual(L.estado(idx, g(2, 'Probable')).est, 'Questionable'); assert.strictEqual(L.estado(idx, g(2, 'Day-To-Day')).est, 'Questionable');
  assert.strictEqual(L.estado(idx, g(1, 'Doubtful')).est, 'Out'); assert.strictEqual(L.estado(idx, g(6, 'Questionable')).est, 'Doubtful');
  // top 10 y combinada
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 99].map((id) => L.ausente(idx, g(id))), [true, false, false, false, false, true, false]);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 99].map((id) => !!L.avisoPata(idx, g(id))), [true, true, false, false, false, true, false]);
  assert.strictEqual(L.avisoPata(idx, { id: 77, j: 'UNO BAJA JR.', eq: 'TOR' }).est, 'Out', 'una pata guardada sin el id del reporte se cruza por nombre');
  // sin índice no hay nada que decir
  assert.deepStrictEqual(L.estado(null, g(1, 'Probable')), { est: 'Probable', oficial: false, entrada: null, hora: '' });
  assert.strictEqual(L.ausente(null, g(1)), false); assert.strictEqual(L.avisoPata(undefined, g(1)), null); assert.deepStrictEqual(L.estado(idx, null), { est: null, oficial: false, entrada: null, hora: '' });
});

test('novedades: por hora, la más nueva primero; en la misma hora, figuras, titulares, con líneas y de la combinada', () => {
  const d = doc({ cambios: [
    cambio(T1, 'Viejo Titular', 'TOR', 'Questionable', 'Out', { tit: 1 }),
    cambio(T2, 'Suplente Lineas', 'NOP', null, 'Questionable', { id: 10 }),
    cambio(T2, 'Suplente Combinada', 'NOP', null, 'Doubtful', { id: 11 }),
    cambio(T2, 'Un Titular', 'CLE', 'Probable', 'Questionable', { tit: 1 }),
    cambio(T2, 'La Figura', 'BOS', 'Doubtful', 'Out', { tit: 1, fig: 1 }),
    cambio(T3, 'Nuevo Titular', 'TOR', 'Out', 'Fuera', { tit: 1 }),
    cambio(T2, 'Nadie', 'BOS', null, 'Out')] });
  const it = L.novedades(d, CTX({ lineas: (c) => c.id === 10, combinada: (c) => c.id === 11 }));
  assert.deepStrictEqual(it.map((x) => x.c.j), ['Nuevo Titular', 'La Figura', 'Un Titular', 'Suplente Lineas', 'Suplente Combinada', 'Nadie', 'Viejo Titular']);
  assert.deepStrictEqual(it.map((x) => x.importante), [true, true, true, true, true, false, true]);
  assert.deepStrictEqual(it.map((x) => x.txt), ['Ya no figura: disponible', 'Dudoso → Baja', 'Probable → Cuestionable', 'Nuevo en el reporte: Cuestionable', 'Nuevo en el reporte: Dudoso', 'Nuevo en el reporte: Baja', 'Cuestionable → Baja']);
  assert.deepStrictEqual(it.map((x) => x.nivel), ['ok', 'alto', 'medio', 'medio', 'alto', 'alto', 'alto']);
  assert.deepStrictEqual(it.map((x) => x.gid), ['g1', 'g2', 'g2', 'g1', 'g1', 'g2', 'g1']);
  assert.ok(it.every((x) => x.dia === 'hoy' && x.tipo === 'estado' && typeof x.clave === 'string' && x.ms === Date.parse(x.t)));
  assert.strictEqual(new Set(it.map((x) => x.clave)).size, it.length, 'cada novedad tiene su clave');
  assert.deepStrictEqual([it[1].fig, it[1].tit, it[3].lineas, it[4].comb], [true, true, true, true]);
  assert.strictEqual(L.ultima(it), T3); assert.strictEqual(L.ultima([]), null); assert.strictEqual(L.ultima(null), null);
  assert.deepStrictEqual(L.posteriores(it, T2).map((x) => x.c.j), ['Nuevo Titular']);
  assert.strictEqual(L.posteriores(it, null).length, 7); assert.strictEqual(L.posteriores(it, 'x').length, 7); assert.strictEqual(L.posteriores(it, T3).length, 0);
  assert.deepStrictEqual(L.posteriores(null, T1), []);
});

test('novedades: qué NO es importante (G League, ausencia larga en el primer envío, alta sin historia, suplente sin líneas ni combinada)', () => {
  const d = doc({ cambios: [
    cambio(T1, 'Liga Menor', 'TOR', null, 'Out', { tit: 1, motivo: 'G League - Two-Way' }),
    cambio(T1, 'Baja Larga', 'TOR', null, 'Out', { tit: 1, fig: 1, primera: 1, perdidos: 3 }),
    cambio(T1, 'Baja Corta', 'TOR', null, 'Out', { tit: 1, primera: 1, perdidos: 2 }),
    cambio(T1, 'Larga Pero Vieja', 'TOR', 'Doubtful', 'Out', { tit: 1, primera: 0, perdidos: 9 }),
    cambio(T1, 'Larga En Duda', 'TOR', null, 'Questionable', { tit: 1, primera: 1, perdidos: 9 }),
    cambio(T1, 'Alta Sin Historia', 'TOR', null, 'Available', { tit: 1 }),
    cambio(T1, 'Alta Con Historia', 'TOR', 'Questionable', 'Available', { tit: 1 }),
    cambio(T1, 'Suplente Solo', 'TOR', null, 'Out')] });
  const imp = (ctx) => { const o = {}; L.novedades(d, CTX(ctx)).forEach((x) => { o[x.c.j] = x.importante; }); return o; };
  assert.deepStrictEqual(imp(), { 'Liga Menor': false, 'Baja Larga': false, 'Baja Corta': true, 'Larga Pero Vieja': true, 'Larga En Duda': true, 'Alta Sin Historia': false, 'Alta Con Historia': true, 'Suplente Solo': false });
  // el suplente pasa a importar si tiene líneas hoy o está en la combinada; la G League y la ausencia larga, ni así
  assert.deepStrictEqual(imp({ lineas: () => true }), { 'Liga Menor': false, 'Baja Larga': false, 'Baja Corta': true, 'Larga Pero Vieja': true, 'Larga En Duda': true, 'Alta Sin Historia': false, 'Alta Con Historia': true, 'Suplente Solo': true });
  assert.strictEqual(imp({ combinada: (c) => c.j === 'Suplente Solo' })['Suplente Solo'], true);
  const it = L.novedades(d, CTX());
  assert.deepStrictEqual(it.filter((x) => x.gl).map((x) => x.c.j), ['Liga Menor']); assert.deepStrictEqual(it.filter((x) => x.larga).map((x) => x.c.j), ['Baja Larga']);
  // un contexto que falla no rompe la lista
  const r = L.novedades(d, CTX({ lineas: () => { throw new Error('x'); }, combinada: 'no es función' }));
  assert.strictEqual(r.length, 8); assert.ok(r.every((x) => x.lineas === false && x.comb === false));
});

test('novedades: hoy y mañana; lo de otros días y los quintetos de otros partidos no entran', () => {
  const d = doc({ cambios: [
    cambio(T2, 'De Hoy', 'TOR', null, 'Out', { tit: 1 }),
    cambio(T2, 'De Manana', 'LAL', null, 'Questionable', { tit: 1, dia: MANANA }),
    cambio(T2, 'Manana Juega Hoy', 'TOR', null, 'Questionable', { tit: 1, dia: MANANA }),
    cambio(T2, 'De Ayer', 'TOR', null, 'Out', { tit: 1, dia: '2026-12-27' }),
    cambio(T2, 'De Pasado', 'TOR', null, 'Out', { tit: 1, dia: '2026-12-30' }),
    quinteto(T2, 'LAL', 'g9', ['A Uno', 'B Dos', 'C Tres', 'D Cuatro', 'E Cinco'])] });
  const it = L.novedades(d, CTX());
  // misma hora y todos titulares: desempata el equipo (LAL antes que TOR) y después el nombre
  assert.deepStrictEqual(it.map((x) => x.c.j + ':' + x.dia + ':' + x.gid), ['De Manana:manana:null', 'De Hoy:hoy:g1', 'Manana Juega Hoy:manana:null']);
  assert.deepStrictEqual(L.novedades(d, CTX({ fecha: MANANA })).map((x) => x.c.j + ':' + x.dia), ['De Manana:hoy', 'De Pasado:manana', 'Manana Juega Hoy:hoy']);
  assert.strictEqual(L.sumarDia('2026-12-31', 1), '2027-01-01'); assert.strictEqual(L.sumarDia('2027-03-01', -1), '2027-02-28'); assert.strictEqual(L.sumarDia('x', 1), '');
  // sin contexto, sin fecha o con un documento raro: lista vacía
  [[d, null], [d, {}], [d, { fecha: 'hoy' }], [null, CTX()], [{ v: 9 }, CTX()], ['x', 'y']].forEach(([a, b]) => assert.deepStrictEqual(L.novedades(a, b), []));
  assert.strictEqual(L.novedades(d, { fecha: HOY }).length, 3, 'sin equipos ni funciones igual lista los cambios de estado');
});

test('novedades: los quintetos de un partido confirmados a la misma hora van en un ítem, la visita primero; siempre importantes', () => {
  const cinco = (p) => ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco'].map((n) => p + ' ' + n);
  const d = doc({ cambios: [
    quinteto(T2, 'BOS', 'g2', ['Jordan Walsh', 'Keyonte George', 'Derrick White', 'Jayson Tatum', 'Neemias Queta']),
    quinteto(T2, 'CLE', 'g2', ['Donovan Mitchell', 'Sam Merrill', 'James Harden', 'Evan Mobley', 'Jarrett Allen']),
    quinteto(T2, 'TOR', 'g1', cinco('Tor')), quinteto(T3, 'NOP', 'g1', cinco('Nop')),
    cambio(T2, 'Un Suplente', 'BOS', null, 'Out')] });
  const it = L.novedades(d, CTX());
  assert.deepStrictEqual(it.map((x) => x.tipo + ':' + x.eq), ['quinteto:NOP', 'estado:BOS', 'quinteto:CLE', 'quinteto:TOR'], 'en la misma hora, el cambio de estado va antes que el quinteto');
  const q = it[2];
  assert.deepStrictEqual(q.quintetos.map((y) => y.eq), ['CLE', 'BOS']);
  assert.deepStrictEqual(q.quintetos[1].apellidos, ['Walsh', 'George', 'White', 'Tatum', 'Queta']);
  assert.strictEqual(q.quintetos[1].txt, 'Quinteto confirmado · BOS: Walsh, George, White, Tatum, Queta');
  assert.strictEqual(L.textoCambio(d.cambios[0]), 'Quinteto confirmado · BOS: Walsh, George, White, Tatum, Queta');
  assert.deepStrictEqual([q.gid, q.dia, q.importante, q.nivel], ['g2', 'hoy', true, 'ok']);
  assert.strictEqual(it[0].quintetos.length, 1); assert.strictEqual(it[3].quintetos.length, 1, 'confirmados a distinta hora: cada uno su ítem');
  assert.strictEqual(new Set(it.map((x) => x.clave)).size, 4);
  assert.deepStrictEqual(L.textoAviso(q), { titulo: 'Quintetos confirmados · CLE y BOS', cuerpo: 'CLE: Mitchell, Merrill, Harden, Mobley, Allen · BOS: Walsh, George, White, Tatum, Queta' });
  assert.strictEqual(L.textoAviso(it[0]).titulo, 'Quinteto confirmado · NOP');
});

test('enOrden y primeras: se muestran primero los cambios de estado y después los quintetos, cada tanda en su orden', () => {
  const q = (n) => ({ tipo: 'quinteto', n }), e = (n) => ({ tipo: 'estado', n }), ns = (l) => l.map((x) => x.tipo[0] + x.n).join(' ');
  const l = [q(1), q(2), q(3), q(4), e(1), e(2), q(5), e(3)], copia = ns(l);
  assert.strictEqual(ns(L.enOrden(l)), 'e1 e2 e3 q1 q2 q3 q4 q5');
  assert.strictEqual(ns(l), copia, 'no toca la lista que recibe');
  assert.strictEqual(ns(L.primeras(l, 5)), 'e1 e2 e3 q1 q2', 'los quintetos entran si sobra lugar');
  assert.strictEqual(ns(L.primeras(l, 3)), 'e1 e2 e3');
  assert.strictEqual(ns(L.primeras(l, 2)), 'e1 e2');
  assert.strictEqual(ns(L.primeras(l, 20)), ns(L.enOrden(l)));
  assert.strictEqual(ns(L.primeras([q(1), q(2), q(3)], 2)), 'q1 q2');
  assert.strictEqual(L.primeras(l).length, 5, 'sin n: 5');
  assert.deepStrictEqual(L.primeras(null, 5), []); assert.deepStrictEqual(L.enOrden(null), []); assert.deepStrictEqual(L.primeras([null, e(1)], 5).length, 1);
});

test('textoAviso: título y cuerpo de un aviso de cambio de estado', () => {
  const d = doc({ cambios: [cambio(T2, 'Rui Hachimura', 'DEN', 'Doubtful', 'Out', { tit: 1, motivo: 'Injury/Illness - Left Calf Strain' }), cambio(T1, 'Sin Motivo', 'DEN', 'Out', 'Fuera', { tit: 1, motivo: '' })] });
  const it = L.novedades(d, CTX({ equipos: { DEN: 'g3' } }));
  assert.deepStrictEqual(L.textoAviso(it[0], '22:15'), { titulo: 'Rui Hachimura (DEN): Dudoso → Baja', cuerpo: 'Left Calf Strain · Reporte oficial de la NBA · 22:15 ET' });
  assert.deepStrictEqual(L.textoAviso(it[1]), { titulo: 'Sin Motivo (DEN): Ya no figura: disponible', cuerpo: 'Reporte oficial de la NBA' });
  assert.deepStrictEqual(L.textoAviso(null), { titulo: '', cuerpo: '' });
});

test('frescura: reporte al día, viejo (más de 45 minutos), lectura atrasada, fuente con error y sin reporte', () => {
  const ahora = Date.parse('2026-12-29T03:31:00Z');
  assert.deepStrictEqual(L.frescura(doc(), ahora), { fuente: 'ok', viejo: false, atrasado: false, minLeido: 3, minReporte: 16, hora: '22:15' });
  // la NBA no publicó otro: el reporte tiene 2 horas pero se leyó recién
  const viejo = L.frescura(doc({ generado_en: '2026-12-29T05:13:00Z' }), Date.parse('2026-12-29T05:16:00Z'));
  assert.deepStrictEqual([viejo.viejo, viejo.atrasado, viejo.minLeido, viejo.minReporte], [true, false, 3, 121]);
  // el script dejó de correr
  const atrasado = L.frescura(doc(), Date.parse('2026-12-29T05:16:00Z'));
  assert.deepStrictEqual([atrasado.viejo, atrasado.atrasado, atrasado.minLeido], [true, true, 108]);
  assert.strictEqual(L.frescura(doc(), Date.parse('2026-12-29T04:00:04Z')).viejo, false, '45 minutos justos todavía no es viejo');
  assert.strictEqual(L.frescura(doc(), Date.parse('2026-12-29T04:01:04Z')).viejo, true);
  assert.strictEqual(L.frescura(doc({ fuentes: { reporte: 'HTTP 503', quintetos: 'ok' } }), ahora).fuente, 'error');
  assert.deepStrictEqual(L.frescura(doc({ reporte: null }), ahora), { fuente: 'sin-reporte', viejo: false, atrasado: false, minLeido: 3, minReporte: null, hora: '' });
  assert.strictEqual(L.frescura(doc({ reporte: null, fuentes: { reporte: 'sin red' } }), ahora).fuente, 'error');
  assert.strictEqual(L.frescura(doc(), Date.parse('2026-12-29T03:00:00Z')).minLeido, 0, 'un reloj atrasado no da minutos negativos');
  assert.deepStrictEqual(L.frescura(null, ahora), { fuente: 'sin-reporte', viejo: false, atrasado: false, minLeido: null, minReporte: null, hora: '' });
  assert.strictEqual(L.VIEJO_MIN, 45);
});

test('quinteto: previsto o confirmado, con apellidos; null si el equipo no está', () => {
  const d = doc({ quintetos: { BOS: { gid: 'g2', est: 'Confirmed', t: '2026-12-28T21:29:00', tit: ['Jordan Walsh', 'Keyonte George', 'Derrick White', 'Jayson Tatum', 'Neemias Queta'].map((j, i) => ({ id: i + 1, j, pos: 'G' })), inact: [] },
    CLE: { gid: 'g2', est: 'Expected', t: '', tit: [{ id: 9, j: 'Donovan Mitchell', pos: 'G' }] } } });
  assert.deepStrictEqual(L.quinteto(d, 'BOS'), { gid: 'g2', confirmado: true, etiqueta: 'Confirmado', nombres: ['Jordan Walsh', 'Keyonte George', 'Derrick White', 'Jayson Tatum', 'Neemias Queta'], apellidos: ['Walsh', 'George', 'White', 'Tatum', 'Queta'] });
  assert.deepStrictEqual([L.quinteto(d, 'CLE').confirmado, L.quinteto(d, 'CLE').etiqueta], [false, 'Previsto']);
  ['NOP', 'toString', 'constructor', '__proto__', null, 5].forEach((eq) => assert.strictEqual(L.quinteto(d, eq), null, String(eq)));
  assert.strictEqual(L.quinteto(null, 'BOS'), null);
});

test('lesionesPartido: las de ESPN más lo que diga el reporte oficial; nunca saca a nadie ni baja la gravedad', () => {
  const espn = { TOR: [{ jugador: 'Jakob Poeltl', estado: 'Day-To-Day' }, { jugador: 'Gradey Dick', estado: 'Out' }, { jugador: 'Sano', estado: 'Active' }, null, { estado: 'Out' }], NOP: [] };
  // sin reporte: lo mismo que mostraba la tarjeta
  assert.deepStrictEqual(L.lesionesPartido(espn, null, []), { equipos: [{ eq: 'TOR', fuera: ['Gradey Dick'], dudosos: ['Jakob Poeltl'] }, { eq: 'NOP', fuera: [], dudosos: [] }], n: 2, oficiales: 0 });
  const d = doc({ jugadores: [jug('Jakob Poeltl', 'TOR', 'Out'), jug('Gradey Dick', 'TOR', 'Questionable'), jug('RJ Barrett', 'TOR', 'Doubtful'), jug('Zion Williamson', 'NOP', 'Out'),
    jug('Liga Menor', 'NOP', 'Out', { gl: 1 }), jug('Casi Sano', 'NOP', 'Probable'), jug('Sano Del Todo', 'NOP', 'Available'), jug('De Otro Partido', 'BOS', 'Out')] });
  const r = L.lesionesPartido(espn, L.indice(d, HOY), ['NOP', 'TOR']);
  assert.deepStrictEqual(r.equipos, [{ eq: 'TOR', fuera: ['Jakob Poeltl', 'Gradey Dick'], dudosos: ['RJ Barrett'] }, { eq: 'NOP', fuera: ['Zion Williamson'], dudosos: [] }]);
  assert.deepStrictEqual([r.n, r.oficiales], [4, 3], 'Poeltl pasó a fuera, Barrett y Williamson se sumaron; Dick sigue fuera aunque el reporte lo dé en duda');
  // un equipo que ESPN no trae
  assert.deepStrictEqual(L.lesionesPartido({}, L.indice(d, HOY), ['BOS', 'CLE']).equipos, [{ eq: 'BOS', fuera: ['De Otro Partido'], dudosos: [] }, { eq: 'CLE', fuera: [], dudosos: [] }]);
  [null, undefined, 'x', []].forEach((x) => assert.deepStrictEqual(L.lesionesPartido(x, null, null), { equipos: [], n: 0, oficiales: 0 }));
});

test('leerAvisos: lo guardado en el navegador, validado', () => {
  assert.deepStrictEqual(L.leerAvisos({ on: true, ultimo: T1 }), { on: true, ultimo: T1 });
  assert.deepStrictEqual(L.leerAvisos({ on: 'sí', ultimo: 'ayer' }), { on: false, ultimo: null });
  [null, undefined, 'x', 5, []].forEach((x) => assert.deepStrictEqual(L.leerAvisos(x), { on: false, ultimo: null }));
});

test('la página carga lesiones.js antes que app.js y con la misma versión que los demás', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  const v = /<script src="app\.js\?v=([\d.]+)"><\/script>/.exec(html), l = /<script src="lesiones\.js\?v=([\d.]+)"><\/script>/.exec(html);
  assert.ok(v && l, 'los dos scripts están');
  assert.strictEqual(l[1], v[1]);
  assert.ok(l.index < v.index, 'lesiones.js va antes que app.js');
  assert.match(html, /id="les"[^>]*hidden/, 'la sección arranca oculta: sin el archivo no aparece');
});

test('datos reales (si existen): data/lesiones.json se lee entero y sus claves coinciden con la normalización de la página',
  { skip: process.env.SKIP_DATOS_REALES === '1' || !fs.existsSync(path.join(__dirname, '../docs/data/lesiones.json')) || !fs.existsSync(path.join(__dirname, '../docs/data/hoy.json')) }, () => {
  const crudo = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/data/lesiones.json'), 'utf8'));
  const hoy = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/data/hoy.json'), 'utf8'));
  const d = L.leer(crudo);
  assert.ok(d, 'es un archivo de la versión 1');
  assert.strictEqual(d.jugadores.length, crudo.jugadores.length, 'ningún jugador descartado');
  assert.strictEqual(d.cambios.length, crudo.cambios.length, 'ningún cambio descartado');
  crudo.jugadores.forEach((j) => assert.strictEqual(L.clave(j.j), j.k, j.j));
  const eq = {}; hoy.partidos.forEach((p) => { eq[p.visita] = p.gid; eq[p.local] = p.gid; });
  const it = L.novedades(d, { fecha: hoy.fecha, equipos: eq });
  for (let i = 1; i < it.length; i++) assert.ok(it[i - 1].ms >= it[i].ms, 'ordenadas por hora');
  assert.ok(it.every((x) => typeof x.txt === 'string' && x.txt && typeof x.importante === 'boolean'));
  const f = L.frescura(d, Date.parse(d.generado_en));
  assert.strictEqual(f.minLeido, 0);
});

test('claves que vienen del archivo no tocan Object.prototype ni pasan por nombres heredados', () => {
  // un jugador cuya clave «k» dice __proto__: la página calcula la clave del nombre, no usa la del archivo
  const d = doc({ jugadores: [jug('X Y', 'TOR', 'Out', { k: '__proto__' }), jug('Constructor', 'TOR', 'Out', { k: 'constructor' })],
    cambios: [quinteto(T3, 'TOR', 'constructor', ['A B', 'C D']), quinteto(T3, 'NOP', '__proto__', ['A B']), quinteto(T3, 'TOR', 'g1', ['Uno Dos'])] });
  const leido = L.leer(d);
  assert.deepStrictEqual(leido.jugadores.map((x) => x.k), ['x y', 'constructor']);
  const r = L.lesionesPartido({ TOR: [{ jugador: '__proto__', estado: 'Out' }] }, L.indice(d, HOY), ['TOR']);
  assert.deepStrictEqual(r.equipos, [{ eq: 'TOR', fuera: ['__proto__', 'X Y', 'Constructor'], dudosos: [] }]);
  assert.strictEqual(({}).g, undefined, 'Object.prototype quedó como estaba');
  assert.strictEqual(({}).nombre, undefined);
  // un quinteto cuyo partido se llama «constructor» o «__proto__» no es «de hoy» por herencia
  const n = L.novedades(d, CTX());
  assert.deepStrictEqual(n.filter((x) => x.tipo === 'quinteto').map((x) => x.c.gid), ['g1']);
});

test('lo ya visto y lo ya avisado se llevan por la hora de detección (visto), no por la hora del reporte (t)', () => {
  // un quinteto detectado a las 03:15 y, en la lectura siguiente, una baja cuyo reporte es de las 03:00 (anterior) pero detectada a las 03:30
  const q = Object.assign(quinteto('2026-12-29T03:15:00Z', 'TOR', 'g1', ['Uno Dos']), { visto: '2026-12-29T03:15:00Z' });
  const baja = cambio('2026-12-29T03:00:04Z', 'Scottie Barnes', 'TOR', 'Questionable', 'Out', { tit: 1, fig: 1, visto: '2026-12-29T03:30:00Z' });
  const a = L.novedades(doc({ cambios: [q] }), CTX());
  const avisado = L.ultima(a);
  assert.strictEqual(avisado, '2026-12-29T03:15:00Z');
  const b = L.novedades(doc({ cambios: [baja, q] }), CTX());
  assert.deepStrictEqual(L.posteriores(b, avisado).map((x) => x.c.j), ['Scottie Barnes'], 'la baja es nueva aunque su reporte sea anterior al quinteto');
  assert.strictEqual(L.ultima(b), '2026-12-29T03:30:00Z');
  // un archivo sin «visto» (versión anterior del script): se usa t, como antes
  const viejo = L.novedades(doc({ cambios: [cambio(T2, 'Scottie Barnes', 'TOR', null, 'Out', { tit: 1 })] }), CTX());
  assert.strictEqual(L.ultima(viejo), T2);
  assert.strictEqual(L.posteriores(viejo, T1).length, 1);
  assert.strictEqual(L.posteriores(viejo, T2).length, 0);
});

test('las fechas del archivo se normalizan: nunca llega a la página un texto libre que Date.parse tolere', () => {
  const d = L.leer(doc({ generado_en: '<img src=x onerror=alert(1)> 1 Jan 2027', cambios: [cambio('<b>x</b> 29 Dec 2026 03:15:00 GMT', 'Uno Dos', 'TOR', null, 'Out'),
    cambio('2026-12-29T03:15:00+00:00', 'Tres Cuatro', 'TOR', null, 'Out'), cambio('no es fecha', 'Cinco Seis', 'TOR', null, 'Out')] }));
  d.cambios.forEach((c) => { assert.match(c.t, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/); assert.match(c.visto, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/); });
  assert.ok(d.cambios.length <= 2 && d.cambios.some((c) => c.t === '2026-12-29T03:15:00Z'));
  assert.ok(d.generado_en === null || /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(d.generado_en));
});
