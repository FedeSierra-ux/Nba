// Pruebas de la calificación de patas, combinadas y apuestas propias (docs/calificar.js). Ejecutar: node --test tests/calificar.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/calificar.js');

const RES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/resultados/2026-11-12.json'), 'utf8'));
const pata = (o) => Object.assign({ id: 9001, gid: '0022699001', m: 'pts', per: null, L: 18.5, lado: 'mas' }, o);

test('pata «más de»: gana si supera la línea, pierde si no; combos suman', () => {
  assert.deepStrictEqual(C.calificarPata(pata(), RES), { r: 'ganada', v: 24, min: 34 });
  assert.strictEqual(C.calificarPata(pata({ L: 24.5 }), RES).r, 'perdida');
  assert.strictEqual(C.calificarPata(pata({ id: 9004, gid: '0022699002', m: 'pra', L: 32.5 }), RES).v, 33);
  assert.strictEqual(C.calificarPata(pata({ id: 9004, gid: '0022699002', m: 'pra', L: 32.5 }), RES).r, 'ganada');
  assert.strictEqual(C.calificarPata(pata({ id: 9004, gid: '0022699002', m: 'ra', L: 13.5 }), RES).r, 'perdida');   // 8 + 5
});

test('pata: empate con línea entera, 0 minutos o fuera del box score → anulada', () => {
  assert.strictEqual(C.calificarPata(pata({ L: 24 }), RES).r, 'anulada');
  assert.strictEqual(C.calificarPata(pata({ id: 9003, m: 'ast', L: 4.5 }), RES).r, 'anulada');
  assert.strictEqual(C.calificarPata(pata({ id: 12345 }), RES).r, 'anulada');                 // partido terminado con box, no figura
});

test('pata: partido sin terminar, sin archivo, período o mercado desconocido → pendiente (null)', () => {
  assert.strictEqual(C.calificarPata(pata({ id: 9006, gid: '0022699003' }), RES).r, null);
  assert.strictEqual(C.calificarPata(pata(), null).r, null);
  assert.strictEqual(C.calificarPata(pata({ per: '1Q' }), RES).r, null);
  assert.strictEqual(C.calificarPata(pata({ gid: 'otro' }), RES).r, null);
  assert.strictEqual(C.calificarPata(pata({ m: 'raro' }), RES).r, null);
});

test('pata «menos de»: gana si queda abajo', () => {
  assert.strictEqual(C.calificarPata(pata({ lado: 'menos', L: 25.5 }), RES).r, 'ganada');
  assert.strictEqual(C.calificarPata(pata({ lado: 'menos', L: 20.5 }), RES).r, 'perdida');
});

test('combinada: una perdida la pierde, anuladas a 1,00, todas anuladas se devuelve, pendientes esperan', () => {
  assert.deepStrictEqual(C.calificarCombinada(['ganada', 'perdida', null], [2, 2, 2]), { estado: 'perdida', pago: 0 });
  assert.deepStrictEqual(C.calificarCombinada(['ganada', null], [2, 2]), { estado: null, pago: null });
  assert.deepStrictEqual(C.calificarCombinada(['anulada', 'anulada'], [2, 2]), { estado: 'anulada', pago: 1 });
  const g = C.calificarCombinada(['ganada', 'anulada', 'ganada'], [1.5, 3, 2]);
  assert.strictEqual(g.estado, 'ganada'); assert.ok(Math.abs(g.pago - 3) < 1e-9);
});
