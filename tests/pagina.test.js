// La página entera, mirada como texto: qué archivos carga y qué versión dice. Ejecutar: node --test tests/pagina.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const DOCS = path.join(__dirname, '..', 'docs');
const HTML = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');

test('index.html: carga todos los scripts de docs/ (y ninguno que no exista), todos con la versión del pie', () => {
  const version = (HTML.match(/NBA Semáforo v(\d+\.\d+\.\d+)/) || [])[1];
  assert.ok(version, 'el pie dice la versión');
  const refs = [...HTML.matchAll(/(?:src|href)="([\w./-]+\.(?:js|css))(?:\?v=([\d.]+))?"/g)].map((m) => ({ f: m[1].replace(/^\.\//, ''), v: m[2] }));
  const js = refs.filter((r) => r.f.endsWith('.js')).map((r) => r.f);
  assert.deepStrictEqual(js.slice().sort(), fs.readdirSync(DOCS).filter((f) => f.endsWith('.js')).sort());
  refs.forEach((r) => assert.strictEqual(r.v, version, r.f));
  assert.ok(fs.readFileSync(path.join(DOCS, 'estilos.css'), 'utf8').slice(0, 300).includes('v' + version), 'estilos.css dice la misma versión');
});

test('ningún archivo de la página habla con la API de Anthropic, y la clave que se guardaba en el navegador se borra al abrir', () => {
  const js = fs.readdirSync(DOCS).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(DOCS, f), 'utf8'));
  [HTML].concat(js).forEach((t) => assert.ok(!/api\.anthropic\.com/.test(t)));
  const app = js.find((t) => t.includes('function olvidarClaveIA'));
  assert.ok(app && /olvidarClaveIA\(\);/.test(app) && app.includes('nba_semaforo_ia_v1'));
});
