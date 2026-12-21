// Pruebas de scripts/validar_datos.js (el paso «Validar hoy.json» del workflow). Ejecutar: node --test tests/validar_datos.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { validar } = require('../scripts/validar_datos.js');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'validar_datos.js');
const HOY = { fecha: '2026-12-02', generado_en: '2026-12-02T23:18:45Z', completo_en: '2026-12-02T23:18:45Z', modo: 'completo',
  partidos: [{ gid: 'g1' }], grupos: [{ id: 1, pasos: [{ L: 9.5, cu: 1.5, p: 0.6 }] }] };
const version = (txt) => JSON.stringify({ fecha: HOY.fecha, generado_en: HOY.generado_en, completo_en: HOY.completo_en, modo: 'completo',
  bytes: Buffer.byteLength(txt), hash: crypto.createHash('sha256').update(txt).digest('hex').slice(0, 16) });

function carpeta(hoyTxt, verTxt) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'validar-'));
  if (hoyTxt != null) fs.writeFileSync(path.join(d, 'hoy.json'), hoyTxt);
  if (verTxt !== null) fs.writeFileSync(path.join(d, 'version.json'), verTxt === undefined ? version(hoyTxt) : verTxt);
  return d;
}

test('archivos válidos: sin problemas y código de salida 0', () => {
  const d = carpeta(JSON.stringify(HOY));
  assert.deepStrictEqual(validar(d), []);
  const r = spawnSync(process.execPath, [SCRIPT, d], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 grupos/);
});

test('un NaN o un Infinity (que Python sí escribe) hace fallar la validación', () => {
  for (const malo of ['NaN', 'Infinity', '-Infinity']) {
    const txt = JSON.stringify(HOY).replace('"p":0.6', '"p":' + malo);
    assert.ok(txt.includes(malo));
    const d = carpeta(txt, null);
    const p = validar(d);
    assert.ok(p.some((x) => /hoy\.json: no es JSON válido/.test(x)), malo + ' → ' + p);
    assert.strictEqual(spawnSync(process.execPath, [SCRIPT, d], { encoding: 'utf8' }).status, 1);
  }
});

test('JSON cortado, archivo ausente o forma incorrecta', () => {
  assert.ok(validar(carpeta('{"fecha":"2026-12-02","gru', null)).some((x) => /no es JSON válido/.test(x)));
  assert.ok(validar(carpeta(null, null)).some((x) => /hoy\.json: no se puede leer/.test(x)));
  assert.ok(validar(carpeta(JSON.stringify(Object.assign({}, HOY, { grupos: [] })), null)).some((x) => /ningún grupo/.test(x)));
  assert.ok(validar(carpeta(JSON.stringify(Object.assign({}, HOY, { grupos: [{ id: 1, pasos: [] }] })), null)).some((x) => /sin líneas/.test(x)));
  assert.ok(validar(carpeta(JSON.stringify(Object.assign({}, HOY, { generado_en: 'ayer' })), null)).some((x) => /generado_en/.test(x)));
  assert.ok(validar(carpeta('[1,2]', null)).some((x) => /no es un objeto/.test(x)));
});

test('un día sin partidos puede no tener grupos', () => {
  const d = carpeta(JSON.stringify(Object.assign({}, HOY, { partidos: [], grupos: [] })));
  assert.deepStrictEqual(validar(d), []);
});

test('version.json tiene que describir a ese hoy.json', () => {
  const txt = JSON.stringify(HOY);
  assert.ok(validar(carpeta(txt + ' ', version(txt))).some((x) => /hash/.test(x)));            // hoy.json cambió después
  assert.ok(validar(carpeta(txt, '{"generado_en":"2026-12-02T23:18:45Z"}')).some((x) => /faltan/.test(x)));
  assert.ok(validar(carpeta(txt, '{rota')).some((x) => /version\.json: no es JSON válido/.test(x)));
  assert.ok(validar(carpeta(txt, null)).some((x) => /version\.json: no se puede leer/.test(x)));
  const v = JSON.parse(version(txt));
  assert.ok(validar(carpeta(txt, JSON.stringify(Object.assign({}, v, { bytes: 1 })))).some((x) => /bytes/.test(x)));
  assert.ok(validar(carpeta(txt, JSON.stringify(Object.assign({}, v, { generado_en: '2026-12-03T00:00:00Z' })))).some((x) => /distinto/.test(x)));
});

// ------------------------------------------------------------------ tg.json (registro de partidos aparte)
const FILA = [20, 30, 1, 5, 0, '2026-11-20', 'AAA', 1];
const hash16 = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
/* Una carpeta con hoy.json (un grupo «htg»), tg.json y version.json coherentes; los cambios se aplican antes de escribir. */
function conTg(cambios = {}) {
  const tgDoc = Object.assign({ fecha: HOY.fecha, completo_en: HOY.completo_en, n: 1, tg: { '1|pts|': [FILA] } }, cambios.tg);
  const tgTxt = cambios.tgTxt || JSON.stringify(tgDoc);
  const hoy = Object.assign({}, HOY, { tg_hash: hash16(tgTxt), grupos: [{ id: 1, m: 'pts', htg: true, pasos: [{ L: 9.5, cu: 1.5, p: 0.6 }] }] }, cambios.hoy);
  const hoyTxt = JSON.stringify(hoy);
  const ver = Object.assign(JSON.parse(version(hoyTxt)), { tg_bytes: Buffer.byteLength(tgTxt), tg_hash: hash16(tgTxt) }, cambios.ver);
  const d = carpeta(hoyTxt, JSON.stringify(ver));
  if (cambios.sinTg !== true) fs.writeFileSync(path.join(d, 'tg.json'), tgTxt);
  return d;
}

test('tg.json coherente con hoy.json y version.json: sin problemas', () => {
  const d = conTg();
  assert.deepStrictEqual(validar(d), []);
  const r = spawnSync(process.execPath, [SCRIPT, d], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /tg\.json \(1 registros\)/);
  assert.deepStrictEqual(validar(conTg({ hoy: { grupos: [] , partidos: [] }, tg: { tg: {}, n: 0 } })), [], 'un día sin registros: tg.json vacío');
});

test('un hoy.json de formato anterior (sin htg ni tg_hash) no necesita tg.json', () => {
  assert.deepStrictEqual(validar(carpeta(JSON.stringify(HOY))), []);
});

test('tg.json: falta, roto, de otra corrida, incompleto o con basura', () => {
  assert.ok(validar(conTg({ sinTg: true })).some((x) => /tg\.json: no se puede leer/.test(x)));
  assert.ok(validar(conTg({ tgTxt: '{"tg":{"1|pts|":[[NaN]]}}' })).some((x) => /tg\.json: no es JSON válido/.test(x)));
  assert.ok(validar(conTg({ tg: { completo_en: '2026-12-02T20:15:00Z' } })).some((x) => /otra corrida completa/.test(x)));
  assert.ok(validar(conTg({ tg: { fecha: '2026-12-01' } })).some((x) => /«fecha» distinta/.test(x)));
  assert.ok(validar(conTg({ tg: { tg: {} } })).some((x) => /faltan los registros de 1 grupos/.test(x)));
  assert.ok(validar(conTg({ tg: { tg: { '1|pts|': [FILA], '9|reb|': [FILA] } } })).some((x) => /trae 1 registros de grupos/.test(x)));
  assert.ok(validar(conTg({ tg: { tg: { '1|pts|': [] } } })).some((x) => /no es una lista de filas/.test(x)));
  assert.ok(validar(conTg({ tg: { tg: { '1|pts|': ['x'] } } })).some((x) => /no es una lista de filas/.test(x)));
  assert.ok(validar(conTg({ tgTxt: '[1]' })).some((x) => /falta «tg»/.test(x)));
});

test('hoy.json y version.json tienen que describir a ese tg.json', () => {
  assert.ok(validar(conTg({ hoy: { tg_hash: 'x'.repeat(16) } })).some((x) => /hoy\.json: «tg_hash»/.test(x)));
  assert.ok(validar(conTg({ ver: { tg_hash: 'x'.repeat(16) } })).some((x) => /version\.json: «tg_hash»/.test(x)));
  assert.ok(validar(conTg({ ver: { tg_bytes: 3 } })).some((x) => /tg_bytes/.test(x)));
});

test('un grupo que sigue trayendo «tg» o «temp» adentro (regresión de peso) falla', () => {
  const g = { id: 1, m: 'pts', htg: true, tg: [FILA], pasos: [{ L: 9.5, cu: 1.5, p: 0.6 }] };
  assert.ok(validar(conTg({ hoy: { grupos: [g] } })).some((x) => /siguen trayendo/.test(x)));
});
