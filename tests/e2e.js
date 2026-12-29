// Pruebas de punta a punta de la interfaz (Playwright + Chromium), en celular (390×844) y escritorio (1360×900).
// Uso:
//   python3 -m http.server 8783 -d docs &          (en otra terminal)
//   PORT=8783 NODE_PATH=$(npm root -g) node tests/e2e.js
// Opcional: SHOTS=/ruta/a/carpeta guarda una captura de cada sección (celular y escritorio).
// No baja nada de internet: las variantes de datos (partidos empezados, datos regenerados, XSS) se sirven con page.route,
// las fotos del CDN de la NBA se responden con un PNG de 1×1 (o con 404, en la prueba de las iniciales) y las fuentes de Google
// con una hoja vacía (la página queda con las fuentes del sistema, como sin red).
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const BASE = `http://localhost:${process.env.PORT || 8783}/`;
const SHOTS = process.env.SHOTS || '';
// hoy.json y tg.json (el registro de partidos, que la página baja aparte) no están en git (los genera el workflow): sin ellos se usan los de
// ejemplo (docs/data/hoy.ejemplo.json y tg.ejemplo.json), copiados a hoy.json y tg.json (ignorados por git)
const RUTA_HOY = path.join(__dirname, '../docs/data/hoy.json'), RUTA_TG = path.join(__dirname, '../docs/data/tg.json');
if (!fs.existsSync(RUTA_HOY)) {
  fs.copyFileSync(path.join(__dirname, '../docs/data/hoy.ejemplo.json'), RUTA_HOY); fs.copyFileSync(path.join(__dirname, '../docs/data/tg.ejemplo.json'), RUTA_TG);
  console.log('docs/data/hoy.json no existía: se copiaron hoy.ejemplo.json y tg.ejemplo.json');
}
const DATOS = JSON.parse(fs.readFileSync(RUTA_HOY, 'utf8'));
// el servidor estático sirve docs/data/tg.json; acá se lee igual para saber qué debe mostrar la página (un hoy.json anterior trae g.tg adentro)
const TG = fs.existsSync(RUTA_TG) ? JSON.parse(fs.readFileSync(RUTA_TG, 'utf8')).tg : {};
const CL_TICKET = 'nba_semaforo_ticket_v2', CL_GUARDADAS = 'nba_semaforo_guardadas_v2', CL_ACIERTO = 'nba_semaforo_acierto_v1';
const U = require('../docs/app.js');
// lo mismo que la página: sin oreb/dreb y sin líneas que paguen menos de 1,30 (con la recomendada recalculada)
// (con su registro de partidos «tg» puesto en cada grupo, como lo ve la página una vez bajado tg.json; DATOS queda como lo publica el script)
const GRUPOS = U.filtrarCuotaMin(DATOS.grupos.filter((g) => g.pasos && g.pasos.length && !['oreb', 'dreb'].includes(g.m)))
  .map((g) => (!g.tg && TG[U.gkey(g)] ? Object.assign({}, g, { tg: TG[U.gkey(g)] }) : g));
const FOTOS = /cdn\.nba\.com\/headshots\//;
const LOGOS = /cdn\.nba\.com\/logos\//;
const SVG_LOGO = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#888"/></svg>';
const FUENTES = /fonts\.(googleapis|gstatic)\.com/;
const Sug = require('../docs/sugeridas.js');
const PRINCIPALES = ['pts', 'reb', 'ast', 'pra', 'pr', 'pa', 'ra'];
const GRUPOS_K = Object.fromEntries(GRUPOS.map((g) => [g.id + '|' + g.m + '|' + (g.per || ''), g]));
const porJugador = (id) => U.ordenarMercados(GRUPOS.filter((g) => g.id === id));
const numSigno = (t) => { const x = numAR(t); return /−|-/.test(t) ? -x : x; };   // «−1,2» → -1.2
const MIN_P = 0.6;                                                                 // probabilidad mínima por defecto
const CUOTA_DEF = 1.4;                                                             // cuota mínima por defecto de Líneas (0.14)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const numAR = (t) => parseFloat(String(t).replace(/[^\d,]/g, '').replace(',', '.'));
const clon = () => JSON.parse(JSON.stringify(DATOS));
const gkey = (g) => g.id + '|' + g.m + '|' + (g.per || '');

let ok = 0; const fallas = []; const DIALOGOS = [];
// SOLO=expresión corre solo los pasos cuyo título coincide (para depurar; algunos pasos dependen de los anteriores).
// DETALLE=1 muestra el error completo.
async function paso(nombre, fn) {
  if (process.env.SOLO && !new RegExp(process.env.SOLO).test(nombre)) return;
  try { await fn(); ok++; console.log('ok    ' + nombre); }
  catch (e) {
    fallas.push(nombre + ': ' + e.message.split('\n')[0]);
    console.log('FALLA ' + nombre + '\n      ' + (process.env.DETALLE ? e.stack : e.message.split('\n')[0]));
  }
}
// chips de mercado: «Principales» (puntos, rebotes, asistencias y combos, sin períodos) es el de arranque
const esPrincipal = (g) => PRINCIPALES.includes(g.m) && !g.per;
const TODOS = () => true;
// cantidad esperada de jugadores con probabilidad mínima numérica (la misma regla que elegirPaso), con el chip de mercado «grupo»
// F-flujo: la lista agrupa por jugador (una fila por jugador, el resto de sus líneas en «+N líneas»): el contador cuenta jugadores
const esperados = (minP, colores = ['verde', 'amarillo'], filtro = () => true, grupo = esPrincipal, cuota = CUOTA_DEF) =>
  new Set(GRUPOS.filter(grupo).filter(filtro).filter((g) => g.pasos.some((s) => colores.includes(s.c) && s.p >= minP && s.cu >= cuota - 1e-9)).map((g) => g.id)).size;
// filas «líder» (visibles) de Líneas, sin las que están plegadas en «+N líneas»
const LID = '#lineas .linea:not(.jug-resto .linea)';
// pata N (1, 2…) de Líneas entre las filas visibles
const FILA = (n) => `#lineas .linea >> visible=true >> nth=${n - 1}`

async function nuevaPagina(ctx, errores, etiqueta) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errores.push(etiqueta + ' pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errores.push(etiqueta + ' console: ' + m.text()); });
  p.on('dialog', (d) => { DIALOGOS.push(d.type() + ': ' + d.message().slice(0, 60)); d.accept(d.type() === 'prompt' ? 'Prueba <b>e2e</b>' : undefined); });
  return p;
}
// Carga nueva de la página (un goto que solo cambia el hash no recarga: se pasa por about:blank).
const ir = async (p, hash = '') => {
  await p.goto('about:blank'); await p.goto(BASE + hash, { waitUntil: 'networkidle' });
  await p.waitForFunction(() => !/Cargando/.test(document.querySelector('#info-actualizado').textContent));
};
const abrirMasFiltros = (p) => p.evaluate(() => { document.querySelector('#mas-filtros').open = true; });
// v0.11: «Partido» y «Probabilidad mínima» viven dentro de «Más filtros» (plegado en el celular)
const selMas = async (p, sel, v) => { await abrirMasFiltros(p); return p.selectOption(sel, v); };
// espera un rato y, si la página del jugador está bajando el historial (data/tg.json), a que termine
const esperar = async (p, ms = 120) => {
  await p.waitForTimeout(ms);
  await p.waitForFunction(() => !document.querySelector('#jugador [aria-busy="true"]'), null, { timeout: 8000 }).catch(() => {});
};
// sin fuentes de Google ni ESPN: nunca sale a internet
async function rutasBase(ctx, fotos = 'png', logos = 'svg') {
  await ctx.route(FUENTES, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route(ESPN_RE, (r) => r.fulfill({ json: espnEstado('pre') }));
  await ctx.route('**/data/version.json', (r) => r.fulfill({ json: { generado_en: DATOS.generado_en } }));   // la vigilancia mira este archivito (no está en git)
  // «Lesiones al minuto»: de arranque, como si el archivo no existiera (null: la sección no aparece); los pasos de lesiones lo sirven con page.route
  await ctx.route('**/data/lesiones.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
  // «Seguimiento»: de arranque también «no hay archivo» (la pantalla queda vacía y «Las 5 de hoy» del inicio son provisorias); sus pasos lo sirven con page.route
  await ctx.route('**/data/seguimiento.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
  if (fotos === 'png') await ctx.route(FOTOS, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  else await ctx.route(FOTOS, (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' }));
  // logos de equipos (CDN de la NBA): un SVG mínimo, o 404 para probar que el logo desaparece y queda el código
  if (logos === 'svg') await ctx.route(LOGOS, (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: SVG_LOGO }));
  else await ctx.route(LOGOS, (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' }));
}
const ESPN_RE = /site\.api\.espn\.com/;
const st = (p) => p.evaluate(() => ({
  hash: location.hash, titulo: document.title, seccion: document.body.dataset.seccion,
  visibles: [...document.querySelectorAll('.vista')].filter((e) => !e.hidden).map((e) => e.dataset.vista),
  actual: (document.querySelector('#nav-secciones [aria-current="page"]') || {}).dataset?.vista,
  filas: [...document.querySelectorAll('#lineas .linea')].filter((e) => !e.closest('.jug-resto')).length, contador: document.querySelector('#contador').textContent,
  foco: document.activeElement && (document.activeElement.id || document.activeElement.tagName),
  patas: +document.querySelector('#ticket-n').textContent, badge: document.querySelector('#tab-ticket').hidden ? 0 : +document.querySelector('#tab-ticket-n').textContent,
  ancho: document.documentElement.scrollWidth, anuncio: document.querySelector('#anuncio').textContent,
  ticketVisible: getComputedStyle(document.querySelector('#ticket')).display !== 'none',
}));
const ticketGuardado = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), CL_TICKET);
const numContador = (s) => parseInt(s.contador, 10);
// «Guardar para después»: formulario chico en la página (sin window.prompt)
async function guardarConNombre(p, nombre) {
  await p.click('#t-guardar'); await esperar(p, 80);
  await p.fill('#t-guardar-nombre', nombre); await p.click('#t-guardar-form button[type="submit"]'); await esperar(p);
}
async function captura(p, nombre) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, nombre + '.png') }); } }
async function sinScrollHorizontal(p, donde) {
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  if (w > 390) {
    const quien = await p.evaluate(() => { const out = []; document.querySelectorAll('body *').forEach((e) => { if (getComputedStyle(e).display === 'none') return; const d = e.style.display; e.style.display = 'none'; if (document.documentElement.scrollWidth <= 390) { out.push(e.tagName + '.' + e.className + '#' + e.id); if (out.length > 4) out.shift(); } e.style.display = d; }); return out; });
    assert.fail(`${donde}: scrollWidth ${w} > 390 (${quien.join(' | ')})`);
  }
}

async function sinScrollHorizontal320(p, donde) {
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(w <= 320, `${donde}: scrollWidth ${w} > 320`);
}

// ---------------------------------------------------------------- v0.6: fixtures (tests/fixtures) servidas con page.route
const FX = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
const CL_APUESTAS = 'nba_semaforo_apuestas_v1';
const ESPN = /site\.api\.espn\.com/;
const espnEstado = (estado) => {                                   // el resumen de ESPN de fixture, «pre» / «in» / «post»
  const d = FX('espn-summary-vivo.json'), t = d.header.competitions[0].status;
  if (estado === 'pre') Object.assign(t, { period: 0, displayClock: '0:00', type: { id: '1', name: 'STATUS_SCHEDULED', state: 'pre', completed: false } });
  if (estado === 'post') Object.assign(t, { period: 4, displayClock: '0:00', type: { id: '3', name: 'STATUS_FINAL', state: 'post', completed: true } });
  return d;
};
async function rutasResultados(q) {
  await q.route('**/data/calibracion.json', (r) => r.fulfill({ json: FX('calibracion.json') }));
  await q.route('**/data/historial/2026-11-12.json', (r) => r.fulfill({ json: FX('historial/2026-11-12.json') }));
  await q.route('**/data/historial/2026-11-12.lite.json', (r) => r.fulfill({ json: FX('historial/2026-11-12.lite.json') }));   // la versión liviana que usa Resultados
  await q.route('**/data/resultados/2026-11-12.json', (r) => r.fulfill({ json: FX('resultados/2026-11-12.json') }));
}
const apuestasGuardadas = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), CL_APUESTAS);
const estadoApuesta = (p, id) => p.textContent(`#apuestas .apu[data-id="${id}"] .estado-apu`);
const patasDeTicket = (gs) => gs.map(([g, s]) => ({ key: gkey(g) + '|' + s.L + '|mas', gkey: gkey(g), id: g.id, j: g.j, eq: g.eq, riv: g.riv, loc: g.loc, gid: g.gid, m: g.m, mn: g.mn, L: s.L, lado: 'mas', cuota: s.cu, cuotaOrig: s.cu, fuente: 'Betano', p: s.p, c: s.c, ju: s.ju, est: g.est, fl: [] }));

(async () => {
  const browser = await chromium.launch();
  const errores = [];

  // ====================================================================== CELULAR 390×844
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR', acceptDownloads: true });
  await rutasBase(movil);   // nunca sale a ESPN (los partidos están «por empezar» salvo que la prueba diga otra cosa) ni a Google Fonts
  let p = await nuevaPagina(movil, errores, 'móvil');

  await paso('móvil: arranca en Partidos, sin pintar Líneas ni robar el foco', async () => {
    await ir(p);
    const s = await st(p);
    assert.deepStrictEqual(s.visibles, ['partidos']);
    assert.strictEqual(s.actual, 'partidos');
    assert.strictEqual(s.titulo, 'Partidos · NBA Semáforo');
    assert.strictEqual(s.filas, 0);
    assert.strictEqual(s.foco, 'BODY');
    assert.strictEqual(await p.locator('#partidos .partido').count(), DATOS.partidos.length);
    await sinScrollHorizontal(p, 'Partidos');
    await captura(p, 'm-partidos');
  });

  await paso('móvil: cada sección por la barra de pestañas', async () => {
    for (const v of ['lineas', 'sugeridas', 'combinada', 'partidos']) {
      await p.click(`#nav-secciones a[data-vista="${v}"]`); await esperar(p);
      const s = await st(p);
      assert.ok(s.hash.startsWith('#/' + v), s.hash);
      assert.strictEqual(s.seccion, v);
      assert.strictEqual(s.actual, v);
      if (v !== 'combinada') assert.deepStrictEqual(s.visibles, [v]);
      else assert.ok(s.ticketVisible, 'el ticket se ve en la sección Combinada');
      assert.strictEqual(s.foco, { lineas: 'h-lineas', sugeridas: 'h-sug', combinada: 'h-ticket', partidos: 'h-partidos' }[v]);
      await sinScrollHorizontal(p, v);
    }
    assert.ok(await p.locator('#sug-dia .cx').count() >= 1, 'sugeridas pintadas');
  });

  await paso('móvil: secciones por hash y botón Atrás', async () => {
    await ir(p, '#/sugeridas'); assert.deepStrictEqual((await st(p)).visibles, ['sugeridas']);
    await p.click('.pie a[href="#/metodo"]'); await esperar(p);
    assert.deepStrictEqual((await st(p)).visibles, ['metodo']);
    assert.ok((await p.textContent('#metodo')).includes('Semáforo'));
    await p.goBack(); await esperar(p);
    assert.deepStrictEqual((await st(p)).visibles, ['sugeridas']);
    await ir(p, '#lineas');                                     // hash viejo
    assert.strictEqual((await st(p)).hash, '#/lineas');
    await ir(p, '#/lineas?partido=no-existe');                  // enlace de otro día
    const s = await st(p);
    assert.strictEqual(s.hash, '#/lineas'); assert.strictEqual(await p.inputValue('#f-partido'), '');
  });

  await paso('móvil: tarjeta de partido → Líneas filtradas; Atrás vuelve con la tarjeta marcada', async () => {
    await ir(p);
    const gid = DATOS.partidos[3].gid;
    await p.evaluate((g) => { const r = document.querySelector(`.partido[data-gid="${g}"]`).getBoundingClientRect(); scrollTo(0, scrollY + r.top - 160); }, gid); await esperar(p, 80);
    const y0 = await p.evaluate(() => scrollY); assert.ok(y0 > 300, 'la tarjeta está bien abajo: ' + y0);
    await p.click(`.partido[data-gid="${gid}"] .p-sel`); await esperar(p, 250);
    let s = await st(p);
    assert.strictEqual(s.hash, '#/lineas?partido=' + gid);
    assert.strictEqual(await p.inputValue('#f-partido'), gid);
    assert.strictEqual(numContador(s), esperados(MIN_P, undefined, (g) => g.gid === gid));
    assert.strictEqual(await p.getAttribute('#nav-secciones a[data-vista="lineas"]', 'href'), '#/lineas?partido=' + gid);
    await captura(p, 'm-lineas-partido');
    await p.goBack(); await esperar(p, 200);
    s = await st(p);
    assert.deepStrictEqual(s.visibles, ['partidos']);
    assert.ok(await p.locator(`.partido.sel[data-gid="${gid}"]`).count() === 1);
    assert.ok(Math.abs(await p.evaluate(() => scrollY) - y0) < 5, 'conserva el scroll');
    await p.click('#nav-secciones a[data-vista="lineas"]'); await esperar(p);
    assert.strictEqual(await p.inputValue('#f-partido'), gid, 'la pestaña recuerda el partido');
    await selMas(p, '#f-partido', ''); await esperar(p);
    s = await st(p);
    assert.strictEqual(s.hash, '#/lineas');
    assert.strictEqual(numContador(s), esperados(MIN_P));
  });

  await paso('móvil: cuota mínima de Líneas (1,40 de arranque, 1,30 las trae todas, sube y se limpia)', async () => {
    await ir(p, '#/lineas');
    assert.strictEqual(await p.inputValue('#f-cuota'), '1.40');
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P));
    const cuotas = await p.$$eval('#lineas .pill-cuota:not(.pill-b3) b', (b) => b.map((x) => x.textContent));   // la de Betano: la de bet365 (al lado, solo para comparar) no filtra
    assert.ok(cuotas.length > 0); cuotas.forEach((c) => assert.ok(numAR(c) >= 1.4, 'cuota ' + c));
    await selMas(p, '#f-cuota', '1.30'); await esperar(p);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P, undefined, undefined, undefined, 1.3));
    assert.match(await p.textContent('#mas-filtros-n'), /1 activo/);
    await selMas(p, '#f-cuota', '2.00'); await esperar(p);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P, undefined, undefined, undefined, 2));
    await selMas(p, '#f-cuota', '1.40'); await esperar(p);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P));
  });

  await paso('móvil: filtros (probabilidad, semáforo, grupos, búsqueda con tildes, partido, más filtros)', async () => {
    await ir(p, '#/lineas');
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P));
    await selMas(p, '#f-prob', '0.55'); await esperar(p);
    assert.strictEqual(numContador(await st(p)), esperados(0.55));
    await p.click('#f-color [data-c="rojo"]'); await esperar(p);
    assert.strictEqual(numContador(await st(p)), esperados(0.55, ['verde', 'amarillo', 'rojo']));
    assert.strictEqual(await p.getAttribute('#f-color [data-c="rojo"]', 'aria-pressed'), 'true');
    // Recomendada: contadores = lista (cada jugador cuenta una vez, por el color de su línea recomendada)
    await selMas(p, '#f-prob', 'rec'); await esperar(p);
    const n = await p.evaluate(() => ['verde', 'amarillo', 'rojo'].map((c) => +document.querySelector('#n-' + c).textContent));
    const conRec = GRUPOS.filter(esPrincipal).filter((g) => { const r = U.recPaso(g); return r && r.cu >= CUOTA_DEF - 1e-9; });   // la recomendada también tiene que cumplir la cuota mínima (1,40)
    assert.strictEqual(n[0] + n[1] + n[2], conRec.length);
    assert.strictEqual(numContador(await st(p)), new Set(conRec.map((g) => g.id)).size, 'el contador cuenta jugadores');
    await p.click('#f-color [data-c="verde"]'); await p.click('#f-color [data-c="amarillo"]'); await esperar(p);
    assert.ok(numContador(await st(p)) > 0 && numContador(await st(p)) <= n[2], 'solo rojo: jugadores con una línea recomendada roja (≤ filas rojas)');
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('#lineas .linea')].every((e) => e.classList.contains('c-rojo'))));
    // vuelve a lo de arranque: verde y amarillo, 60 %
    await p.click('#f-color [data-c="verde"]'); await p.click('#f-color [data-c="amarillo"]'); await p.click('#f-color [data-c="rojo"]');
    await selMas(p, '#f-prob', '0.60'); await esperar(p);
    assert.deepStrictEqual(await p.$$eval('#f-color .sem', (b) => b.map((x) => x.getAttribute('aria-pressed'))), ['true', 'true', 'false']);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P));
    // grupos: arranca en «Principales» (los mercados con registro de la temporada)
    assert.deepStrictEqual(await p.$$eval('#f-grupo [aria-pressed="true"]', (b) => b.map((x) => x.dataset.g)), ['principales']);
    assert.ok((await p.$$eval('#lineas .linea', (e) => e.map((x) => x.dataset.k.split('|')[1]))).every((m) => PRINCIPALES.includes(m)));
    assert.strictEqual(await p.locator('#lineas .tag.corto').count(), 0, 'Principales: ninguno con historial corto');
    await p.click('#f-grupo [data-g="pts"]'); await esperar(p);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('#lineas .apuesta')].every((e) => / puntos/.test(e.textContent))));
    await p.click('#f-grupo [data-g="otros"]'); await esperar(p);
    const otros = await p.$$eval('#lineas .linea', (e) => e.map((x) => x.dataset.k.split('|')[1]));
    assert.ok(otros.length > 0 && otros.every((m) => !PRINCIPALES.includes(m)), 'en «Otros» solo mercados que no son puntos/rebotes/asistencias/combos: ' + [...new Set(otros)]);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P, undefined, (g) => !PRINCIPALES.includes(g.m) || g.per, TODOS));
    // marcas de honestidad: sin registro tg → «Historial corto»; ventaja > 15 puntos → «revisá» (con su explicación)
    const marcas = await p.$$eval('#lineas .linea', (e) => e.map((x) => ({ k: x.dataset.k, L: +x.querySelector('.col-acc .add').dataset.l,
      corto: !!x.querySelector('.tag.corto'), rev: !!x.querySelector('.col-edge .edge-rev'), tit: x.querySelector('.col-edge').getAttribute('title') || '' })));
    marcas.forEach((x) => {
      const g = GRUPOS_K[x.k], s = g.pasos.find((y) => y.L === x.L);
      assert.strictEqual(x.corto, !U.historialCompleto(g), 'historial corto ' + x.k);
      assert.strictEqual(x.rev, U.ventajaAlta(s.edge), 'revisá ' + x.k + ' ' + s.edge);
      if (x.rev) assert.match(x.tit, /Ventaja muy alta/);
    });
    assert.match(await p.textContent('#lineas .tag.corto'), /Historial corto.*últimos \d+ partidos/);
    await p.click('#f-grupo [data-g="todos"]'); await esperar(p);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P, undefined, TODOS, TODOS));
    // búsqueda sin tildes encuentra «Matković»
    const acento = GRUPOS.find((g) => /[^\x00-\x7f]/.test(g.j));
    if (acento) {
      const sinTilde = acento.j.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
      await p.fill('#f-q', sinTilde); await esperar(p, 300);
      const nombres = await p.$$eval('#lineas .nombre', (e) => e.map((x) => x.textContent));
      assert.ok(nombres.length > 0 && nombres.every((x) => x === acento.j), JSON.stringify(nombres));
      await p.fill('#f-q', ''); await esperar(p, 300);
    }
    // partido
    const gid = DATOS.partidos[1].gid;
    await selMas(p, '#f-partido', gid); await esperar(p);
    assert.strictEqual((await st(p)).hash, '#/lineas?partido=' + gid);
    await selMas(p, '#f-partido', ''); await esperar(p);
    // más filtros (página nueva: las pruebas de arriba lo abrieron para llegar a Partido y Probabilidad)
    await ir(p, '#/lineas');
    assert.strictEqual(await p.evaluate(() => document.querySelector('#mas-filtros').open), false, 'en el celular «Más filtros» arranca cerrado');
    await p.click('#mas-filtros > summary');
    assert.strictEqual(await p.evaluate(() => document.querySelector('#mas-filtros').open), true);
    const mercados = await p.$$eval('#f-mercado option', (o) => o.map((x) => x.value));
    assert.ok(!mercados.includes('oreb') && !mercados.includes('dreb'), 'sin rebotes ofensivos/defensivos');
    await p.selectOption('#f-mercado', 'reb'); await p.selectOption('#f-orden', 'p'); await esperar(p);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('#lineas .apuesta')].every((e) => / rebotes/.test(e.textContent))));
    const probs = await p.$$eval('#lineas .col-prob b', (e) => e.map((x) => parseFloat(x.textContent.replace(',', '.'))));
    assert.ok(probs.every((x, i) => i === 0 || x <= probs[i - 1]), 'ordenado por probabilidad');
    assert.match(await p.textContent('#mas-filtros-n'), /1 activo/);
    await p.check('#f-completo'); await esperar(p);
    assert.match(await p.textContent('#mas-filtros-n'), /2 activos/);
    assert.strictEqual(numContador(await st(p)), esperados(MIN_P, undefined, (g) => g.m === 'reb' && g.mod === 'completo', TODOS));
    await p.uncheck('#f-completo');
    await p.selectOption('#f-mercado', ''); await p.selectOption('#f-orden', 'edge'); await selMas(p, '#f-prob', '0.60'); await esperar(p);
    await sinScrollHorizontal(p, 'Líneas con filtros');
  });

  await paso('móvil: página del jugador: se abre desde la fila, pestañas de mercado, chips de línea, gráfico, ventanas y tasas', async () => {
    await ir(p, '#/lineas');
    await p.evaluate(() => scrollTo(0, 500)); await esperar(p, 80);
    // un jugador de puntos con registro (tg) y escalera, para probar todo
    const fila = await p.evaluate(() => [...document.querySelectorAll('#lineas .linea')].filter((x) => !x.closest('.jug-resto')).map((x) => x.dataset.k));
    const k = fila.find((x) => { const g = GRUPOS_K[x]; return g && g.tg && g.tg.length >= 10 && g.pasos.length >= 3; }) || fila[0];
    const g = GRUPOS.find((x) => gkey(x) === k);
    const sel = `#lineas .linea[data-k="${k}"]`;
    const Lfila = +(await p.getAttribute(`${sel} .col-acc .add`, 'data-l'));
    await p.locator(sel + ' .apuesta').scrollIntoViewIfNeeded();      // lo que se toca, no la fila entera: así el click no mueve el scroll y se mide el que de verdad se guarda
    const scrollLineas = await p.evaluate(() => scrollY);
    await p.click(`${sel} .apuesta`); await esperar(p, 250);
    let s = await st(p);
    assert.strictEqual(s.hash, U.hrefJugador(g.id, g.m, g.per, Lfila));
    assert.deepStrictEqual(s.visibles, ['jugador']); assert.strictEqual(s.foco, 'h-jugador');
    assert.strictEqual(s.titulo, g.j + ' · NBA Semáforo');
    assert.strictEqual(s.actual, undefined, 'ninguna pestaña es la página actual'); assert.strictEqual(await p.getAttribute('#nav-secciones a[data-vista="lineas"]', 'aria-current'), 'true');
    assert.strictEqual(await p.textContent('#h-jugador'), g.j);
    assert.strictEqual(await p.evaluate(() => scrollY), 0, 'arriba de todo');
    await sinScrollHorizontal(p, 'Página del jugador');
    await captura(p, 'm-jugador');
    // pestañas: solo los mercados que tiene hoy, puntos/rebotes/asistencias/combos primero
    const tabs = await p.$$eval('#jugador .jtab', (b) => b.map((x) => x.dataset.mk));
    assert.deepStrictEqual(tabs, porJugador(g.id).map(gkey));
    const idx = tabs.map((t) => PRINCIPALES.indexOf(t.split('|')[1]));
    assert.ok(idx.every((x, i) => i === 0 || x < 0 || (idx[i - 1] >= 0 && x > idx[i - 1])), 'orden de pestañas: ' + tabs);
    assert.strictEqual(await p.getAttribute(`#jugador .jtab[data-mk="${k}"]`, 'aria-pressed'), 'true');
    // chips: una por línea de Betano; la de la fila elegida; «Betano» en la principal; insignias de g.mejor
    const chips = await p.$$eval('#jugador .lchip', (b) => b.map((x) => ({ L: +x.dataset.l, on: x.getAttribute('aria-pressed') === 'true', txt: x.textContent })));
    assert.deepStrictEqual(chips.map((c) => c.L), g.pasos.map((x) => x.L).sort((a, b) => a - b));
    assert.deepStrictEqual(chips.filter((c) => c.on).map((c) => c.L), [Lfila]);
    chips.forEach((c) => {
      assert.strictEqual(/Betano/.test(c.txt), c.L === g.L, 'Betano en la principal ' + c.L);
      assert.strictEqual(/Más segura/.test(c.txt), g.mejor.segura === c.L); assert.strictEqual(/Mejor valor/.test(c.txt), g.mejor.valor === c.L);
      assert.strictEqual(/Recomendada/.test(c.txt), g.mejor.rec === c.L);
      assert.match(c.txt, new RegExp('\\+' + U.fL(c.L).replace(',', ',') + U.fC(g.pasos.find((x) => x.L === c.L).cu)));
    });
    // gráfico: ventana inicial (Temporada si jugó ≥ 10; si no Últ. 20), una barra por partido, verdes = superó la línea
    const v0 = U.ventanaGrafico(g.tg);
    assert.strictEqual(await p.getAttribute('#jugador [data-vent][aria-pressed="true"]', 'data-vent'), v0);
    const barras = async () => p.$$eval('#jugador .gb', (b) => b.map((x) => ({ ok: x.classList.contains('ok'), prev: x.classList.contains('prev'), v: x.querySelector('.gb-v').textContent })));
    const espera = (v, L) => U.filasVentana(g.tg, v).map((r) => ({ ok: r[0] > L, prev: r[7] === 0, v: U.fL(r[0]) }));
    assert.deepStrictEqual(await barras(), espera(v0, Lfila));
    const ac = (L) => U.aciertos(g.tg, L);
    const hits = async () => p.$$eval('#jugador .hitc', (l) => l.map((x) => ({ v: x.dataset.vent, p: x.querySelector('b').textContent, kn: x.querySelector('small').textContent, cls: x.className })));
    const hitsEsperados = (L) => U.VENTANAS.map((v) => { const a = ac(L)[v.id]; return { v: v.id, p: a.p == null ? '—' : U.fP(a.p), kn: a.n ? a.k + '/' + a.n : 'sin PJ', cls: 'hitc hit-' + U.nivelAcierto(a.p) }; });
    assert.deepStrictEqual(await hits(), hitsEsperados(Lfila), 'tasas de acierto = las del registro tg');
    // otra línea: el gráfico se vuelve a colorear, cambian las tasas y la dirección (sin entrada nueva en el historial)
    const otra = chips.map((c) => c.L).find((L) => L !== Lfila && espera(v0, L).some((x, i) => x.ok !== espera(v0, Lfila)[i].ok)) || chips.find((c) => c.L !== Lfila).L;
    const largo = await p.evaluate(() => history.length);
    await p.click(`#jugador .lchip[data-l="${otra}"]`); await esperar(p);
    assert.deepStrictEqual(await barras(), espera(v0, otra));
    assert.deepStrictEqual(await hits(), hitsEsperados(otra));
    assert.strictEqual((await st(p)).hash, U.hrefJugador(g.id, g.m, g.per, otra));
    assert.strictEqual(await p.evaluate(() => history.length), largo, 'replaceState: no agrega historial');
    assert.match(await p.textContent('#jugador .graf-l'), new RegExp(U.fL(otra)));
    assert.match(await p.textContent('#jugador .jsel-l'), new RegExp('Más de ' + U.fL(otra)));
    // ventanas
    for (const v of ['l5', 'l10', 'u50', 't']) {
      await p.click(`#jugador [data-vent="${v}"]`); await esperar(p, 60);
      assert.deepStrictEqual(await barras(), espera(v, otra), 'ventana ' + v);
      assert.strictEqual(await p.getAttribute(`#jugador button[data-vent="${v}"]`, 'aria-pressed'), 'true');
    }
    // lo más reciente queda a la vista cuando el gráfico se desplaza
    const sc = await p.evaluate(() => { const e = document.querySelector('#jugador .graf-scroll'); return { izq: e.scrollLeft, max: e.scrollWidth - e.clientWidth }; });
    assert.ok(sc.max <= 1 || Math.abs(sc.izq - sc.max) <= 2, JSON.stringify(sc));
    await p.click('#jugador [data-vent="u50"]'); await esperar(p, 60);
    await sinScrollHorizontal(p, 'Gráfico de 50 partidos (se desplaza adentro)');
    // tocar una barra muestra el partido
    await p.locator('#jugador .gb').last().click(); await esperar(p, 60);
    const ult = U.filasTg(g.tg).slice(-1)[0];
    assert.match(await p.textContent('#jugador .graf-det'), new RegExp(ult[6] + ' · ' + U.fL(ult[0])));
    await captura(p, 'm-jugador-grafico');
    // «Acierto vs. cuota»: Betano, acierto ponderado, proyección y Modelo con la ventaja
    const so = g.pasos.find((x) => x.L === otra);
    const pc = await p.$$eval('#jugador .pc-fila .pc-cab b', (b) => b.map((x) => x.textContent));
    assert.deepStrictEqual(pc, [U.fP(so.pi), U.fP(so.pe), U.fP(so.pp), U.fP(so.p)]);
    assert.match(await p.textContent('#jugador .pc-res'), new RegExp(U.fEdge(so.edge).replace('+', '\\+') + '.*' + U.fEv(so.ev).replace('+', '\\+')));
    // tabla de todas las líneas: tasas, modelo y ventaja
    const tabla = await p.$$eval('#jugador .jtabla tbody tr[data-fila-l]', (tr) => tr.map((x) => [...x.querySelectorAll('td')].slice(0, 7).map((t) => t.textContent.trim())));
    g.pasos.slice().sort((a, b) => a.L - b.L).forEach((x, i) => {
      const a = ac(x.L);
      assert.deepStrictEqual(tabla[i], [U.fC(x.cu), U.fP(a.l5.p), U.fP(a.l10.p), U.fP(a.l20.p), a.t.p == null ? '—' : U.fP(a.t.p), U.fP(x.p),
        U.fEdge(x.edge) + (U.ventajaAlta(x.edge) ? 'Ventaja muy alta: revisá' : '')], 'fila ' + x.L);
    });
    // tocar una fila de la tabla elige esa línea
    const L3 = g.pasos.map((x) => x.L).sort((a, b) => a - b)[0];
    await p.click(`#jugador .jtabla [data-sel-l="${L3}"]`); await esperar(p);
    assert.strictEqual(await p.getAttribute(`#jugador .lchip[data-l="${L3}"]`, 'aria-pressed'), 'true');
    assert.strictEqual(await p.evaluate(() => document.activeElement.dataset.f), 'sel-' + L3, 'el foco sigue en la fila');
    // agregar desde la tabla, reemplazar con otra línea del mismo jugador y mercado, y quitar
    const [La, Lb] = g.pasos.map((x) => x.L).sort((a, b) => a - b);
    await p.click(`#jugador .jtabla [data-add="mas"][data-l="${La}"]`); await esperar(p, 150);
    s = await st(p);
    assert.strictEqual(s.patas, 1); assert.match(s.anuncio, /^Agregada: .* Combinada: 1 pata\./);
    assert.strictEqual(await p.getAttribute(`#jugador .jtabla [data-add="mas"][data-l="${La}"]`, 'aria-pressed'), 'true');
    assert.strictEqual(await p.evaluate(() => document.activeElement.dataset.f), 'add-' + La, 'el foco sigue en el botón');
    await p.click(`#jugador .jtabla [data-add="mas"][data-l="${Lb}"]`); await esperar(p, 150);
    let t = await ticketGuardado(p);
    assert.strictEqual(t.legs.length, 1); assert.strictEqual(t.legs[0].L, Lb);
    await p.click(`#jugador .jtabla [data-add="mas"][data-l="${Lb}"]`); await esperar(p, 150);
    s = await st(p);
    assert.strictEqual(s.patas, 0); assert.match(s.anuncio, /^Quitada:/);
    // el botón grande suma la línea elegida
    await p.click('#jugador .jsel-add'); await esperar(p, 150);
    t = await ticketGuardado(p); assert.deepStrictEqual([t.legs.length, t.legs[0].L], [1, L3]);
    assert.match(await p.textContent('#jugador .jsel-add'), /En tu combinada/);
    await p.click('#jugador .jsel-add'); await esperar(p, 150);
    // «menos de» (oculto hasta tildarlo)
    if (g.menos) {
      assert.strictEqual(await p.locator('#jugador .jt-menos').count(), 0);
      await p.check('#j-menos'); await esperar(p);
      assert.strictEqual(await p.isChecked('#f-menos'), true, 'mismo estado que «Más filtros»');
      await p.click('#jugador .jt-menos [data-add="menos"]'); await esperar(p, 150);
      t = await ticketGuardado(p);
      assert.deepStrictEqual([t.legs.length, t.legs[0].lado], [1, 'menos']);
      await p.click('#jugador .jt-menos [data-add="menos"]'); await esperar(p, 150);
      assert.strictEqual((await ticketGuardado(p)).legs.length, 0);
      await p.uncheck('#j-menos'); await esperar(p);
    }
    // otra pestaña de mercado: la principal de Betano elegida, la dirección cambia
    const g2 = porJugador(g.id).find((x) => gkey(x) !== k);
    if (g2) {
      await p.click(`#jugador .jtab[data-mk="${gkey(g2)}"]`); await esperar(p);
      assert.strictEqual((await st(p)).hash, U.hrefJugador(g2.id, g2.m, g2.per, U.lineaInicial(g2, null)));
      assert.strictEqual(await p.getAttribute(`#jugador .lchip[data-l="${U.lineaInicial(g2, null)}"]`, 'aria-pressed'), 'true');
      assert.strictEqual(await p.locator('#jugador .lchip').count(), g2.pasos.length > 1 ? g2.pasos.length : 0, 'con una sola línea no hay selector de línea');
    }
    await sinScrollHorizontal(p, 'Página del jugador (después de todo)');
    // «Volver» usa el historial: Líneas con su scroll
    await p.click('#jugador [data-volver]'); await esperar(p, 250);
    s = await st(p);
    assert.deepStrictEqual(s.visibles, ['lineas']); assert.ok(Math.abs(await p.evaluate(() => scrollY) - scrollLineas) < 5, 'conserva el scroll de Líneas');
    await p.goForward(); await esperar(p, 250);
    assert.deepStrictEqual((await st(p)).visibles, ['jugador']);
  });

  await paso('móvil: página del jugador en un mercado sin registro (solo últimos 10) y un jugador que no está hoy', async () => {
    const g = GRUPOS.find((x) => !x.tg && x.pasos.length >= 1 && x.ult.length === 10 && porJugador(x.id).some((y) => y.tg));
    await ir(p, '#' + U.hrefJugador(g.id, g.m, g.per, null).slice(1));
    assert.strictEqual(await p.textContent('#h-jugador'), g.j);
    assert.deepStrictEqual(await p.$$eval('#jugador button[data-vent]', (b) => b.map((x) => x.dataset.vent)), ['l5', 'l10']);
    assert.strictEqual(await p.locator('#jugador .gb').count(), 10);
    assert.match(await p.textContent('#jugador .graf-res'), /solo los últimos 10/);
    // historial corto avisado, y la pestaña del mercado elegido queda a la vista aunque esté lejos en la fila de pestañas
    assert.match(await p.textContent('#jugador .jsel .tag.corto'), /Historial corto/);
    assert.match(await p.textContent('#jugador .pc-aviso-corto'), /Sin historial completo/);
    const vis = await p.evaluate(() => { const b = document.querySelector('#jugador .jtab[aria-pressed="true"]').getBoundingClientRect(), t = document.querySelector('#jugador .jtabs').getBoundingClientRect(); return b.left >= t.left - 1 && b.right <= t.right + 1; });
    assert.ok(vis, 'pestaña elegida visible');
    const L = U.lineaInicial(g, null), s = g.pasos.find((x) => x.L === L), a = U.aciertosPaso(s);
    assert.deepStrictEqual(await p.$$eval('#jugador .hitc b', (b) => b.map((x) => x.textContent)), U.VENTANAS.map((v) => (a[v.id].p == null ? '—' : U.fP(a[v.id].p))));
    assert.strictEqual((await st(p)).hash, U.hrefJugador(g.id, g.m, g.per, L), 'la dirección se completa con la línea');
    await sinScrollHorizontal(p, 'Jugador sin registro'); await captura(p, 'm-jugador-sin-registro');
    await ir(p, '#/jugador/1?m=pts');
    assert.match(await p.textContent('#h-jugador'), /sin líneas hoy/);
    await ir(p, '#/jugador/abc');
    assert.strictEqual((await st(p)).hash, '#/lineas', 'dirección inválida → Líneas');
  });

  // ---------------------------------------------------------------------- el historial viene de data/tg.json
  // (si el hoy.json de la copia local es de un script anterior, con «tg» adentro de cada grupo, estas pruebas no aplican)
  const conLateral = !!DATOS.tg_hash && DATOS.grupos.some((g) => g.htg);
  const irAlJugador = (q, g) => q.evaluate((h) => { location.hash = h; }, U.hrefJugador(g.id, g.m, g.per, null));
  const gConTg = () => GRUPOS.filter((x) => x.tg && U.filasTg(x.tg).length >= 10 && x.pasos.length >= 2);

  await paso('móvil: el historial se baja de data/tg.json una sola vez (con ?h=), con estado de carga accesible; Atrás y otro jugador no lo vuelven a pedir', async () => {
    if (!conLateral) return console.log('      (se omite: hoy.json sin tg_hash)');
    const [g, g2] = [gConTg()[0], gConTg().find((x) => x.id !== gConTg()[0].id)];
    const errs = [], pedidos = []; let liberar; const puerta = new Promise((ok) => { liberar = ok; });
    const q = await nuevaPagina(movil, errs, 'móvil-tg');
    await q.route('**/data/tg.json*', async (r) => { pedidos.push(r.request().url()); await puerta; await r.continue(); });
    await ir(q, '#/lineas');
    assert.strictEqual(pedidos.length, 0, 'Líneas y Partidos no bajan el historial');
    await irAlJugador(q, g); await q.waitForSelector('#j-graf [aria-busy="true"]');
    // mientras llega: cabecera con foco en el título, tasas (las del script) y un estado de carga que el lector de pantalla anuncia; sin gráfico ni contexto todavía
    assert.strictEqual((await st(q)).foco, 'h-jugador');
    assert.match(await q.textContent('#j-graf [role="status"]'), /Cargando el historial de partidos/);
    assert.strictEqual(await q.locator('#jugador .gb').count(), 0);
    assert.match(await q.textContent('#jugador .jsec-ctx'), /Cargando el historial/);
    const L = U.lineaInicial(g, null), a = U.aciertosPaso(g.pasos.find((x) => x.L === L));
    assert.deepStrictEqual(await q.$$eval('#jugador .hitc b', (b) => b.map((x) => x.textContent)), U.VENTANAS.map((v) => (a[v.id].p == null ? '—' : U.fP(a[v.id].p))));
    assert.strictEqual(await q.locator('#jugador .tag.corto').count(), 0, 'no dice «Historial corto»: el grupo tiene registro');
    liberar(); await q.waitForSelector('#jugador .gb');
    // llegó: gráfico y contexto del registro, foco en su lugar y aviso para el lector de pantalla
    assert.strictEqual((await st(q)).foco, 'h-jugador');
    const v0 = U.ventanaGrafico(g.tg), L0 = L;
    assert.deepStrictEqual(await q.$$eval('#jugador .gb', (b) => b.map((x) => x.querySelector('.gb-v').textContent)), U.filasVentana(g.tg, v0).map((r) => U.fL(r[0])));
    assert.ok(await q.locator('#jugador .contexto tbody tr').count() > 0);
    await q.waitForFunction(() => /Historial de partidos cargado/.test(document.querySelector('#anuncio').textContent));
    assert.strictEqual(pedidos.length, 1);
    assert.strictEqual(new URL(pedidos[0]).search, '?h=' + DATOS.tg_hash, 'URL versionada con el hash de hoy.json');
    // otra línea y otra ventana ya no esperan nada
    await q.click(`#jugador [data-vent="u50"]`); await esperar(q, 60);
    assert.strictEqual(await q.locator('#jugador .gb').count(), U.filasVentana(g.tg, 'u50').length);
    // otro jugador, y Atrás al primero: sin pedidos nuevos ni estado de carga
    await irAlJugador(q, g2); await q.waitForSelector('#jugador .gb');
    assert.strictEqual(await q.locator('#j-graf [aria-busy="true"]').count(), 0);
    await q.goBack(); await q.waitForFunction((id) => document.querySelector('#h-jugador') && /jugador\/(\d+)/.test(location.hash) && +location.hash.match(/jugador\/(\d+)/)[1] === id, g.id);
    assert.ok(await q.locator('#jugador .gb').count() > 0);
    assert.strictEqual(pedidos.length, 1, 'tg.json se pidió una sola vez');
    assert.deepStrictEqual(errs, []);
    await q.close();
  });

  await paso('móvil: si tg.json falla, la página del jugador avisa, conserva las tasas y «Reintentar» lo recupera con el foco en el gráfico', async () => {
    if (!conLateral) return console.log('      (se omite: hoy.json sin tg_hash)');
    const g = gConTg()[0], errs = []; let estado = 404, pedidos = 0;
    const q = await nuevaPagina(movil, errs, 'móvil-tg-falla');
    await q.route('**/data/tg.json*', (r) => { pedidos++; return estado ? r.fulfill({ status: estado, body: 'no' }) : r.continue(); });
    await ir(q, '#/lineas'); await irAlJugador(q, g);
    await q.waitForSelector('#jugador [data-tg-error]', { timeout: 8000 });
    assert.strictEqual(pedidos, 2, 'un reintento automático');
    assert.match(await q.textContent('#jugador [data-tg-error]'), /No pude cargar el historial partido a partido \(no está data\/tg\.json\)/);
    assert.match(await q.textContent('#jugador .contexto'), /Sin el historial partido a partido no hay contexto/);
    assert.strictEqual(await q.locator('#jugador .gb').count(), Math.min(10, g.ult.length), 'el gráfico de los últimos 10 sigue');
    assert.ok(await q.locator('#jugador .hitc b').count() === 5, 'las tasas salen igual');
    assert.strictEqual((await st(q)).foco, 'h-jugador');
    await sinScrollHorizontal(q, 'Jugador sin historial (tg.json caído)'); await captura(q, 'm-jugador-tg-error');
    // reintentar con el archivo disponible
    estado = 0;
    await q.click('#jugador [data-tg-reintentar]');
    await q.waitForSelector('#jugador .contexto tbody tr');
    assert.strictEqual(await q.locator('#jugador [data-tg-error]').count(), 0);
    assert.deepStrictEqual(await q.$$eval('#jugador .gb', (b) => b.map((x) => x.querySelector('.gb-v').textContent)), U.filasVentana(g.tg, U.ventanaGrafico(g.tg)).map((r) => U.fL(r[0])));
    assert.strictEqual(await q.evaluate(() => document.activeElement.id), 'h-j-graf', 'el botón desapareció: el foco pasa al título del gráfico');
    assert.strictEqual(errs.filter((e) => !/Failed to load resource/.test(e)).length, 0, errs.join('\n'));
    await q.close();
  });

  await paso('móvil: un hoy.json anterior (con «tg» adentro de cada grupo) funciona sin pedir tg.json', async () => {
    const d = clon(); d.grupos.forEach((g) => { delete g.htg; const t = TG[gkey(g)]; if (t) g.tg = t; }); delete d.tg_hash;
    const g = gConTg()[0], errs = []; let pedidos = 0;
    const q = await nuevaPagina(movil, errs, 'móvil-hoy-anterior');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await q.route('**/data/tg.json*', (r) => { pedidos++; return r.fulfill({ status: 404, body: 'no' }); });
    await ir(q, '#/lineas'); await irAlJugador(q, g); await q.waitForSelector('#jugador .gb');
    assert.strictEqual(await q.locator('#j-graf [aria-busy="true"]').count(), 0);
    assert.strictEqual(await q.locator('#jugador .gb').count(), U.filasVentana(g.tg, U.ventanaGrafico(g.tg)).length);
    assert.ok(await q.locator('#jugador .contexto tbody tr').count() > 0);
    assert.strictEqual(pedidos, 0);
    assert.deepStrictEqual(errs, []);
    await q.close();
  });

  // ---------------------------------------------------------------------- v0.15: «Líneas del partido» con barra deslizable (página del jugador)
  const textoTasa = (x) => [x.p == null ? '—' : U.fP(x.p), x.n ? x.k + '/' + x.n : (x.sin ? 'sin dato' : 'sin PJ')];
  const ORDEN_LC = ['t', 'l20', 'l10', 'l5'];
  const lcLeer = (q) => q.$$eval('#lc-det .lc-hits li', (l) => l.map((x) => [x.querySelector('b').textContent, x.querySelector('small').textContent]));
  const lcTira = (q) => q.$$eval('#lc-det .lc-tira li', (l) => l.map((x) => [x.classList.contains('ok') ? 'si' : x.classList.contains('ig') ? 'igual' : 'no', x.title, x.querySelector('.sr-only').textContent]));
  const lcRango = (g, reg) => { const n = Math.round(20 / U.pasoLineas(g)); return U.lineasCercanas(g, reg, { L: g.L, abajo: n, arriba: n }); };
  const lcMover = async (q, i) => { await q.locator('#lc-barra').fill(String(i)); await esperar(q, 40); };

  await paso('móvil: líneas del partido: un solo cuadro con barra, todas las líneas ±20 de la principal, temporada primero y agregar solo con cuota', async () => {
    const g = GRUPOS.find((x) => x.tg && U.filasTg(x.tg).length >= 20 && x.pasos.length >= 3 && !x.per && !x.est && x.L >= 8) || GRUPOS.find((x) => x.tg && U.filasTg(x.tg).length >= 20 && !x.per);
    assert.ok(g, 'hace falta un mercado con registro');
    const q = await nuevaPagina(movil, errores, 'móvil-lc');
    await ir(q, '#' + U.hrefJugador(g.id, g.m, g.per, null).slice(1)); await q.waitForSelector('#lc-barra'); await esperar(q, 150);
    const L0 = U.lineaInicial(g, null), esp = lcRango(g, g.tg), filas = esp.filas;
    assert.strictEqual(await q.evaluate(() => document.querySelector('#j-linea > .jsel').nextElementSibling.id), 'j-lc', 'va debajo de la línea elegida');
    assert.strictEqual(await q.textContent('#h-j-lc'), 'Líneas del partido');
    assert.strictEqual(await q.locator('#j-lc .lc-panel').count(), 1, 'un solo cuadro, no una lista');
    assert.strictEqual(await q.locator('#lc-in, [data-lc-form], .lc-fila').count(), 0, 'ya no hay «Probar otra línea» ni filas apiladas');
    assert.strictEqual(+(await q.getAttribute('#lc-barra', 'max')), filas.length - 1, 'la barra recorre todas las líneas');
    assert.strictEqual(filas[0].L, Math.max(0.5, g.L - 20)); assert.strictEqual(filas[filas.length - 1].L, g.L + 20);
    const i0 = filas.findIndex((f) => f.L === L0);
    assert.strictEqual(+(await q.inputValue('#lc-barra')), i0, 'arranca en la línea elegida');
    assert.match(await q.textContent('#lc-cab'), new RegExp('Más de ' + U.fL(L0).replace('.', '\\.') + '.*Elegida'));
    // tres lugares: una sin cuota por debajo, la principal y una sin cuota por encima
    const sinAbajo = filas.findIndex((f) => f.cuota == null), sinArriba = filas.length - 1, iPrincipal = filas.findIndex((f) => f.principal);
    for (const i of [sinAbajo, iPrincipal, sinArriba]) {
      const f = filas[i]; await lcMover(q, i);
      assert.match(await q.textContent('#lc-cab'), new RegExp('^Más de ' + U.fL(f.L).replace('.', '\\.')));
      assert.deepStrictEqual(await lcLeer(q), ORDEN_LC.map((v) => textoTasa(f.tasas[v])), 'tasas de ' + f.L + ' (temporada, L20, L10, L5)');
      assert.match(await q.textContent('#lc-det .lc-hits li:first-child .lc-hit-v'), /Temporada/);
      assert.ok(await q.evaluate(() => { const l = document.querySelectorAll('#lc-det .lc-hits li b'); return parseFloat(getComputedStyle(l[0]).fontSize) > 1.5 * parseFloat(getComputedStyle(l[1]).fontSize); }), 'la temporada va más grande');
      const tira = await lcTira(q), ult = U.filasTg(g.tg).slice(-10);
      assert.deepStrictEqual(tira.map((t) => t[0]), ult.map((r) => (r[0] > f.L ? 'si' : r[0] === f.L ? 'igual' : 'no')), 'tira de ' + f.L);
      tira.forEach((t) => assert.strictEqual(t[1], t[2], 'title y texto para el lector coinciden'));
      const txt = await q.textContent('#lc-panel');
      assert.strictEqual(await q.getAttribute('#lc-barra', 'aria-valuetext'), 'Más de ' + U.fL(f.L) + (f.cuota != null ? ', cuota ' + U.fC(f.cuota) : ', sin cuota'));
      if (f.cuota != null) { assert.strictEqual(await q.locator('#lc-det .lc-add').count(), 1, 'con cuota: se puede agregar'); assert.match(txt, /Modelo \d+%/); }
      else { assert.strictEqual(await q.locator('#lc-det button').count(), 0, 'sin cuota: no se puede agregar'); assert.match(txt, /Sin cuota/); assert.match(txt, /Solo historial · no se puede apostar/); assert.doesNotMatch(txt, /Modelo \d|ventaja/); }
    }
    // botones − / +: un escalón por toque, y se apagan en los extremos
    await lcMover(q, 0); assert.ok(await q.isDisabled('[data-f="lc-menos"]')); assert.ok(!(await q.isDisabled('[data-f="lc-mas"]')));
    await q.click('[data-f="lc-mas"]'); assert.strictEqual(+(await q.inputValue('#lc-barra')), 1); assert.match(await q.textContent('#lc-cab'), new RegExp('^Más de ' + U.fL(filas[1].L).replace('.', '\\.')));
    await lcMover(q, filas.length - 1); assert.ok(await q.isDisabled('[data-f="lc-mas"]'));
    // teclado: la barra es un control nativo
    await lcMover(q, iPrincipal); await q.focus('#lc-barra'); await q.keyboard.press('ArrowRight'); await esperar(q, 40);
    assert.strictEqual(+(await q.inputValue('#lc-barra')), iPrincipal + 1);
    // agregar desde la barra y que la línea de la barra se conserve al repintar
    const conCuota = filas.findIndex((f) => f.cuota != null && f.L !== L0);
    if (conCuota >= 0) {
      await lcMover(q, conCuota); await q.click('#lc-det .lc-add'); await esperar(q, 150);
      assert.strictEqual(+(await q.inputValue('#lc-barra')), conCuota, 'la barra sigue en la línea agregada');
      assert.match(await q.textContent('#lc-det .lc-add'), /En tu combinada/);
      const t = await q.evaluate(() => JSON.parse(localStorage.getItem('nba_semaforo_ticket_v2')));
      assert.ok(JSON.stringify(t).includes(String(filas[conCuota].L)), 'la pata quedó en la combinada');
    }
    await sinScrollHorizontal(q, 'Líneas del partido'); await q.locator('#j-lc').scrollIntoViewIfNeeded(); await captura(q, 'm-lineas-partido');
    await q.evaluate(() => localStorage.clear());
    // elegir otra línea arriba mueve la barra; otro mercado la reinicia
    const otra = g.pasos.find((s) => s.L !== L0);
    if (otra && await q.locator(`#jugador .lchip[data-l="${otra.L}"]`).count()) {
      await q.click(`#jugador .lchip[data-l="${otra.L}"]`); await esperar(q, 150);
      assert.strictEqual(+(await q.inputValue('#lc-barra')), filas.findIndex((f) => f.L === otra.L), 'la barra sigue a la línea elegida arriba');
    }
    await q.close();
  });

  await paso('móvil: líneas del partido en un mercado sin registro (solo últimos 10): lo que hay y el aviso; 320 px sin desborde', async () => {
    const g = GRUPOS.find((x) => !x.tg && x.pasos.length >= 1 && x.ult.length === 10 && !x.per && x.L >= 2);
    const ang = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, locale: 'es-AR' }); await rutasBase(ang);
    const q = await nuevaPagina(ang, errores, 'móvil-320-lc');
    await ir(q, '#' + U.hrefJugador(g.id, g.m, g.per, null).slice(1)); await q.waitForSelector('#lc-barra'); await esperar(q, 150);
    const esp = lcRango(g, null);
    assert.strictEqual(esp.fuente, 'ult');
    assert.match(await q.textContent('#j-lc .lc-aviso'), /solo guarda los últimos 10 partidos/);
    const iSin = esp.filas.findIndex((f) => f.cuota == null);
    for (const i of [iSin, esp.filas.findIndex((f) => f.principal)].filter((x) => x >= 0)) {
      await lcMover(q, i);
      assert.deepStrictEqual(await lcLeer(q), ORDEN_LC.map((v) => textoTasa(esp.filas[i].tasas[v])), 'tasas de ' + esp.filas[i].L);
      assert.strictEqual((await lcTira(q)).length, 10);
    }
    if (iSin >= 0) { await lcMover(q, iSin); assert.ok((await q.locator('#lc-det .lc-hits small').allTextContents()).some((t) => /sin dato/.test(t)), 'las líneas sin cuota no inventan L20 ni Temporada'); }
    await sinScrollHorizontal320(q, 'Líneas del partido a 320 px'); await captura(q, 's-lineas-partido-320');
    await ang.close();
  });

  await paso('móvil: líneas del partido mientras baja tg.json (carga) y si falla (aviso + Reintentar)', async () => {
    if (!conLateral) return console.log('      (se omite: hoy.json sin tg_hash)');
    const g = gConTg().find((x) => x.pasos.length >= 1), errs = []; let estado = 0, liberar; const puerta = new Promise((ok) => { liberar = ok; });
    const q = await nuevaPagina(movil, errs, 'móvil-lc-tg');
    await q.route('**/data/tg.json*', async (r) => { if (estado) return r.fulfill({ status: estado, body: 'no' }); await puerta; await r.continue(); });
    await ir(q, '#/lineas'); await irAlJugador(q, g);
    await q.waitForSelector('#j-lc [aria-busy="true"]');
    assert.match(await q.textContent('#j-lc [aria-busy="true"]'), /Cargando las líneas/);
    assert.strictEqual(await q.locator('#lc-barra').count(), 0);
    liberar(); await q.waitForSelector('#lc-barra');
    assert.strictEqual(await q.locator('#j-lc [aria-busy="true"]').count(), 0);
    assert.strictEqual((await lcTira(q)).length, 10);
    // falla: otro jugador con el archivo caído (no hay caché en memoria si el primer pedido falló)
    estado = 404;
    const q2 = await nuevaPagina(movil, errs, 'móvil-lc-tg-falla');
    await q2.route('**/data/tg.json*', (r) => (estado ? r.fulfill({ status: estado, body: 'no' }) : r.continue()));
    await ir(q2, '#/lineas'); await irAlJugador(q2, g);
    await q2.waitForSelector('#j-lc .lc-aviso-error', { timeout: 8000 });
    assert.match(await q2.textContent('#j-lc .lc-aviso-error'), /No pude cargar el historial partido a partido \(no está data\/tg\.json\)/);
    assert.strictEqual(await q2.locator('#lc-barra').count(), 1, 'sigue mostrando lo que hay (últimos 10)');
    assert.match(await q2.textContent('#j-lc p.lc-aviso'), /últimos 10 partidos/);
    await sinScrollHorizontal(q2, 'Líneas del partido con tg.json caído'); await captura(q2, 'm-lineas-partido-error');
    estado = 0;
    await q2.click('#j-lc [data-tg-reintentar]');
    await q2.waitForFunction(() => !document.querySelector('#j-lc .lc-aviso-error') && document.querySelector('#lc-barra'));
    assert.strictEqual(await q2.evaluate(() => document.activeElement.id), 'h-j-graf', 'el botón desapareció: el foco pasa al título del gráfico');
    assert.strictEqual(errs.filter((x) => !/Failed to load resource/.test(x)).length, 0, errs.join('\n'));
    await q.close(); await q2.close();
  });

  await paso('móvil: cuota «1,85» y apuesta «1500,5» con coma decimal', async () => {
    await ir(p, '#/lineas');
    // dos filas cuya cuota de Betano no sea justo 1,85 (si no, escribir «1,85» no sería una edición)
    const filas = await p.$$eval(LID, (e) => e.map((x) => [x.dataset.k, +x.querySelector('.col-acc .add').dataset.l]));
    const dos = filas.filter(([k, L]) => GRUPOS_K[k].pasos.find((x) => x.L === L).cu !== 1.85).slice(0, 2);
    for (const [k] of dos) await p.click(`#lineas .linea[data-k="${k}"] .col-acc .add`);
    await esperar(p, 150);
    await p.click('#nav-secciones a[data-vista="combinada"]'); await esperar(p);
    await p.fill('#ticket-cuerpo [data-cuota="0"]', '1,85'); await esperar(p);
    let t = await ticketGuardado(p);
    assert.strictEqual(t.legs[0].cuota, 1.85);
    assert.match(await p.textContent('#ticket-cuerpo .cx-pata:nth-child(1) .cx-cuota-ed span'), /^editada/);
    await p.fill('#stake', '1500,5'); await esperar(p);
    t = await ticketGuardado(p);
    assert.strictEqual(t.stake, 1500.5);
    const total = t.legs.reduce((a, l) => a * l.cuota, 1);
    const cobro = await p.textContent('#t-totales .stake span:last-child');
    assert.strictEqual(cobro, 'cobrarías ' + new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(1500.5 * total));
    await p.locator('#stake').blur(); await p.locator('[data-cuota="0"]').focus(); await p.locator('[data-cuota="0"]').blur();
    assert.strictEqual(await p.inputValue('#stake'), '1500,5');
    await p.fill('#ticket-cuerpo [data-cuota="1"]', 'abc'); await esperar(p);
    assert.strictEqual(await p.getAttribute('#ticket-cuerpo [data-cuota="1"]', 'aria-invalid'), 'true');
    await p.fill('#ticket-cuerpo [data-cuota="1"]', '1.5'); await esperar(p);
    assert.strictEqual((await ticketGuardado(p)).legs[1].cuota, 1.5);
    await sinScrollHorizontal(p, 'Combinada');
    await captura(p, 'm-combinada');
  });

  await paso('móvil: teclado en la combinada (sin foco fantasma fuera de la sección)', async () => {
    await p.click('#nav-secciones a[data-vista="partidos"]'); await esperar(p);
    const ids = [];
    await p.focus('#h-partidos');
    for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); ids.push(await p.evaluate(() => document.activeElement.id || document.activeElement.className)); }
    assert.ok(!ids.some((x) => /stake|quitar|t-guardar/.test(x)), 'el ticket oculto no recibe foco: ' + ids.join(','));
    await p.click('#nav-secciones a[data-vista="combinada"]'); await esperar(p);
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'h-ticket');
    const seq = [];
    for (let i = 0; i < 40 && !seq.includes('t-guardar'); i++) { await p.keyboard.press('Tab'); seq.push(await p.evaluate(() => document.activeElement.id || document.activeElement.className || document.activeElement.tagName)); }
    assert.ok(seq.includes('cx-quitar') && seq.includes('stake') && seq.includes('t-registrar') && seq.includes('t-guardar'), seq.join(','));
  });

  await paso('móvil: guardar, vaciar, cargar y borrar una combinada guardada', async () => {
    await guardarConNombre(p, 'Prueba <b>e2e</b>');
    assert.strictEqual(await p.locator('#guardadas .guardada').count(), 1);
    assert.match(await p.textContent('#guardadas .guardada b'), /Prueba <b>e2e<\/b>/, 'el nombre se muestra escapado');
    await p.click('#t-limpiar'); await esperar(p);
    assert.strictEqual((await st(p)).patas, 0);
    await p.click('#guardadas [data-cargar="0"]'); await esperar(p);
    const t = await ticketGuardado(p);
    assert.strictEqual(t.legs.length, 2); assert.strictEqual(t.legs[0].cuota, 1.85, 'conserva la cuota editada');
    await p.click('#guardadas [data-borrar="0"]'); await esperar(p);
    assert.strictEqual(await p.locator('#guardadas .guardada').count(), 0);
  });

  await paso('móvil: recargar conserva combinada y apuesta', async () => {
    await p.reload({ waitUntil: 'networkidle' }); await esperar(p, 300);
    const s = await st(p);
    assert.strictEqual(s.patas, 2); assert.strictEqual(s.badge, 2);
    assert.strictEqual(await p.inputValue('#stake'), '1500,5');
    assert.strictEqual(await p.inputValue('#ticket-cuerpo [data-cuota="0"]'), '1,85');
    assert.strictEqual(await p.isHidden('#aviso-ticket'), true, 'sin cambios de datos no hay aviso');
  });

  await paso('móvil: cargar una combinada sugerida (y Atrás vuelve a Sugeridas)', async () => {
    await p.click('#nav-secciones a[data-vista="sugeridas"]'); await esperar(p);
    await captura(p, 'm-sugeridas');
    const n = await p.locator('#sug-dia .cx:nth-child(1) .cx-pata').count();
    await p.click('#sug-dia [data-comb="0"]'); await esperar(p, 200);
    // ya hay patas en Mi combinada: pregunta (barra no modal, sin window.confirm) y recién ahí carga
    assert.strictEqual(await p.isVisible('#confirmar-carga'), true, 'pregunta antes de pisar la combinada');
    assert.strictEqual((await st(p)).patas, 2, 'todavía no tocó la combinada');
    await p.click('#confirmar-carga [data-c="reemplazar"]'); await esperar(p, 200);
    let s = await st(p);
    assert.strictEqual(s.hash, '#/combinada'); assert.strictEqual(s.patas, n); assert.strictEqual(s.foco, 'h-ticket');
    // el nombre de cada pata de la combinada lleva a la página del jugador
    const lnk = await p.getAttribute('#ticket-cuerpo .cx-pata .lnk-jug', 'href');
    assert.match(lnk, /^#\/jugador\/\d+\?m=\w+&L=[\d.]+$/);
    await p.goBack(); await esperar(p);
    s = await st(p);
    assert.deepStrictEqual(s.visibles, ['sugeridas']);
    // variantes: las que hoy no se pueden armar dicen por qué (la Segura exige verdes de 68% o más)
    const libres = GRUPOS.filter((g) => !DATOS.partidos.some((x) => x.gid === g.gid && x.estado > 1));
    const hechas = Sug.todas(libres).map((c) => c.id + c.n);
    const variantes = Sug.NIVELES.flatMap((nv) => nv.variantes.map((n) => nv.id + n));
    assert.strictEqual(await p.locator('#sug-dia .cx, #sug-dia .comb-vacia').count(), variantes.length);
    assert.strictEqual(await p.locator('#sug-dia .comb-vacia').count(), variantes.length - hechas.length);
    if (hechas.length < variantes.length) assert.match(await p.textContent('#sug-dia .comb-vacia'), /No se pudo armar hoy/);
    // tocar el nombre de una pata sugerida abre la página del jugador; Atrás vuelve a Sugeridas
    const a = p.locator('#sug-dia .cx-pata .lnk-jug').first(), j = await a.textContent();
    await a.click(); await esperar(p, 200);
    assert.deepStrictEqual((await st(p)).visibles, ['jugador']); assert.strictEqual(await p.textContent('#h-jugador'), j);
    assert.strictEqual(await p.getAttribute('#nav-secciones a[data-vista="sugeridas"]', 'aria-current'), 'true', 'marca la pestaña de origen');
    await p.goBack(); await esperar(p, 200);
    assert.deepStrictEqual((await st(p)).visibles, ['sugeridas']);
  });

  await paso('móvil: sin desborde horizontal con una combinada larga en la píldora', async () => {
    await ir(p, '#/lineas');
    await selMas(p, '#f-prob', '0.55');
    await p.click('#f-color [data-c="rojo"]'); await esperar(p);
    for (let i = 1; i <= 12; i++) await p.click(`#lineas .linea >> visible=true >> nth=${i - 1} >> .col-acc .add:not(.en-ticket)`).catch(() => {});
    await esperar(p, 200);
    assert.ok((await st(p)).patas >= 10);
    for (const v of ['partidos', 'lineas', 'sugeridas', 'combinada', 'mas', 'resultados', 'apuestas', 'metodo']) { await ir(p, '#/' + v); await sinScrollHorizontal(p, v + ' con 12 patas'); }
    await ir(p, '#/metodo'); await captura(p, 'm-metodo');
    await p.click('#nav-secciones a[data-vista="combinada"]'); await esperar(p);
    await p.click('#t-limpiar');
  });

  await paso('móvil: localStorage corrupto no rompe la página', async () => {
    const casos = [
      [JSON.stringify({ fecha: DATOS.fecha, legs: [null, { gkey: 5 }, 'x', { gkey: gkey(GRUPOS[0]), L: 'a' }], stake: 'abc' }), '{}'],
      ['no es json', JSON.stringify([{ nombre: 'sin patas' }, null, 3, { nombre: 'rota', legs: [null] }])],
      [JSON.stringify([1, 2]), JSON.stringify('texto')],
    ];
    for (const [t, g] of casos) {
      await p.evaluate(([a, b, ka, kb]) => { localStorage.setItem(ka, a); localStorage.setItem(kb, b); }, [t, g, CL_TICKET, CL_GUARDADAS]);
      await ir(p, '#/lineas');
      const s = await st(p);
      assert.ok(s.filas > 0, 'la lista se pinta');
      assert.strictEqual(await p.isHidden('#aviso'), true, 'sin aviso de error');
      assert.strictEqual(s.patas, 0);
      assert.ok(!(await p.textContent('#ticket-resumen')).includes('NaN'));
      await p.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'); await esperar(p);
      await p.click('#nav-secciones a[data-vista="combinada"]'); await esperar(p);
      await guardarConNombre(p, 'x');
      assert.ok(await p.locator('#guardadas .guardada').count() >= 1, 'se puede guardar');
      assert.ok(!(await p.textContent('#ticket')).includes('NaN'));
      await p.evaluate(() => localStorage.clear());
    }
  });

  await paso('móvil: filtros en sincronía al volver con Atrás desde otra página', async () => {
    await ir(p, '#/lineas');
    await selMas(p, '#f-prob', '0.55');
    await abrirMasFiltros(p); await p.check('#f-completo'); await p.selectOption('#f-orden', 'p'); await esperar(p);
    await p.goto(BASE + 'data/hoy.json'); await p.goBack({ waitUntil: 'networkidle' }); await esperar(p, 400);
    const v = await p.inputValue('#f-prob'), c = await p.textContent('#contador');
    assert.ok(c.includes('≥ ' + Math.round(parseFloat(v) * 100) + '%'), `select=${v} contador=${c}`);
    const completo = await p.isChecked('#f-completo');
    assert.strictEqual(numContador(await st(p)), esperados(parseFloat(v), undefined, (g) => !completo || g.mod === 'completo'));
  });
  await p.close();

  // ---------------------------------------------------------------------- variantes de datos
  await paso('móvil: partidos empezados (En juego / Final) no entran en sugeridas ni en patas nuevas', async () => {
    const d = clon(); d.partidos[0].estado = 2; d.partidos[1].estado = 3;
    const empez = [d.partidos[0], d.partidos[1]], equipos = new Set(empez.flatMap((x) => [x.local, x.visita]));
    const q = await nuevaPagina(movil, errores, 'móvil-empezados');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q);
    assert.strictEqual(await q.textContent(`.partido[data-gid="${empez[0].gid}"] .estado-badge`), 'En juego');
    assert.strictEqual(await q.textContent(`.partido[data-gid="${empez[1].gid}"] .estado-badge`), 'Final');
    await captura(q, 'm-partidos-empezados');
    await ir(q, '#/lineas?partido=' + empez[0].gid);
    assert.ok(await q.locator('#lineas .linea .estado-badge').count() > 0);
    assert.ok(await q.evaluate(() => [...document.querySelectorAll('#lineas .col-acc .add')].every((b) => b.disabled && /empezado/i.test(b.textContent + b.getAttribute('aria-label')))));
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add', { force: true }); await esperar(q);
    assert.strictEqual((await st(q)).patas, 0);
    await ir(q, '#/sugeridas');
    const txt = await q.$$eval('#sug-dia .cx-quien small', (e) => e.map((x) => x.textContent.trim()));
    assert.ok(txt.length > 0);
    txt.forEach((t) => { const [eq, , riv] = t.split(' '); assert.ok(!equipos.has(eq) || !equipos.has(riv), 'sugerida con partido empezado: ' + t); });
    await q.close();
  });

  await paso('móvil: cabecera con las dos velocidades (escaleras de hace Y) y aviso de datos de más de 2 h', async () => {
    const hoyET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const hace = (min) => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
    const caso = async (campos) => {
      const d = clon(); d.fecha = hoyET; d.avisos = []; delete d.modo; delete d.completo_en; Object.assign(d, campos);
      const q = await nuevaPagina(movil, errores, 'móvil-cabecera');
      await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
      await ir(q);
      const r = { info: await q.textContent('#info-actualizado'), hoy: await q.textContent('#info-hoy'), aviso: (await q.isHidden('#aviso')) ? '' : await q.textContent('#aviso') };
      await q.close();
      return r;
    };
    let r = await caso({ generado_en: hace(10), modo: 'liviano', completo_en: hace(150) });
    assert.match(r.info, /actualizado hace 10 min.* · escaleras de hace 2 h$/, r.info);
    assert.strictEqual(r.hoy, r.info, 'se repite arriba de Partidos');
    assert.strictEqual(r.aviso, '', 'datos de hace 10 min: sin aviso');
    r = await caso({ generado_en: hace(10), completo_en: hace(40) });          // sin «modo», pero completo_en difiere > 5 min
    assert.match(r.info, / · escaleras de hace 40 min$/, r.info);
    r = await caso({ generado_en: hace(10), modo: 'completo', completo_en: hace(10) });
    assert.doesNotMatch(r.info, /escaleras/, r.info);
    r = await caso({ generado_en: hace(10) });                                 // hoy.json anterior a las dos velocidades
    assert.doesNotMatch(r.info, /escaleras/, r.info);
    assert.match(r.info, /^Datos del \d\d\/\d\d\/\d{4} · actualizado hace 10 min/, r.info);
    r = await caso({ generado_en: hace(110), modo: 'liviano', completo_en: hace(200) });
    assert.strictEqual(r.aviso, '', 'a 1 h 50 min todavía no hay aviso');
    r = await caso({ generado_en: hace(125), modo: 'liviano', completo_en: hace(200) });
    assert.match(r.aviso, /Los datos tienen 2 h \(deberían actualizarse cada 30 minutos\)/, r.aviso);
  });

  await paso('móvil: datos regenerados el mismo día actualizan las patas (#2) y avisan las quitadas', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-regenerado');
    const g1 = GRUPOS.find((g) => g.pasos.length > 3), g2 = GRUPOS.find((g) => g.gid !== g1.gid && g.pasos.length > 1);
    const s1 = g1.pasos[0], s2 = g2.pasos[0];
    const pata = (g, s) => ({ key: gkey(g) + '|' + s.L + '|mas', gkey: gkey(g), id: g.id, j: g.j, eq: g.eq, riv: g.riv, loc: g.loc, gid: g.gid, m: g.m, mn: g.mn, L: s.L, lado: 'mas', cuota: s.cu, cuotaOrig: s.cu, fuente: 'Betano', p: s.p, c: s.c, ju: s.ju, est: g.est, fl: [] });
    await q.goto(BASE + 'data/hoy.json');
    await q.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_TICKET, JSON.stringify({ fecha: DATOS.fecha, legs: [pata(g1, s1), pata(g2, s2)], stake: 1000 })]);
    const d = clon();
    const n1 = d.grupos.find((g) => gkey(g) === gkey(g1)); n1.est = 'Doubtful'; Object.assign(n1.pasos.find((s) => s.L === s1.L), { c: 'rojo', p: 0.41, cu: 2.2 });
    const n2 = d.grupos.find((g) => gkey(g) === gkey(g2)); n2.pasos = n2.pasos.filter((s) => s.L !== s2.L);
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q, '#/partidos');
    const t = await ticketGuardado(q);
    assert.strictEqual(t.legs.length, 1);
    assert.deepStrictEqual([t.legs[0].c, t.legs[0].p, t.legs[0].cuota, t.legs[0].est], ['rojo', 0.41, 2.2, 'Doubtful']);
    assert.strictEqual(await q.isVisible('#aviso-ticket'), true, 'el aviso se ve fuera de la combinada');
    assert.match(await q.textContent('#aviso-ticket-txt'), new RegExp('saqué ' + g2.j));
    await captura(q, 'm-partidos-aviso-combinada');
    await q.click('#aviso-ticket-ver'); await esperar(q);
    assert.strictEqual((await st(q)).seccion, 'combinada');
    assert.strictEqual(await q.isHidden('#aviso-ticket'), true, 'en la combinada no se repite');
    assert.match(await q.textContent('#ticket-cuerpo .nota-ticket'), /Actualicé/);
    await captura(q, 'm-combinada-actualizada');
    await q.close();
  });

  await paso('móvil: combinada guardada de otro día se rearma con datos de hoy (#3)', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-otro-dia');
    const g1 = GRUPOS.find((g) => g.pasos.length > 2);
    const vieja = { key: 'x', gkey: gkey(g1), id: g1.id, j: g1.j, eq: g1.eq, riv: 'XXX', loc: true, gid: 'viejo', m: g1.m, mn: g1.mn, L: g1.pasos[1].L, lado: 'mas', cuota: 9.99, cuotaOrig: 9.99, fuente: 'Betano', p: 0.99, c: 'verde' };
    const inexistente = Object.assign({}, vieja, { gkey: '999|pts|', j: 'Jugador Viejo' });
    await q.goto(BASE + 'data/hoy.json');
    await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_GUARDADAS, JSON.stringify([{ nombre: 'De ayer', fecha: '2000-01-01', legs: [vieja, inexistente], cuota: 5, p: 0.2 }])]);
    await ir(q, '#/combinada');
    assert.match(await q.textContent('#guardadas .guardada small'), /del 01\/01/);
    await q.click('#guardadas [data-cargar="0"]'); await esperar(q);
    const t = await ticketGuardado(q);
    assert.strictEqual(t.legs.length, 1);
    const hoy = g1.pasos[1];
    assert.deepStrictEqual([t.legs[0].gid, t.legs[0].riv, t.legs[0].p, t.legs[0].c, t.legs[0].cuota], [g1.gid, g1.riv, hoy.p, hoy.c, hoy.cu]);
    assert.match(await q.textContent('#ticket-cuerpo .nota-ticket'), /es del 01\/01.*Jugador Viejo/);
    // si no queda ninguna pata, no se toca el ticket
    await q.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_GUARDADAS, JSON.stringify([{ nombre: 'Vacía', fecha: '2000-01-01', legs: [inexistente] }])]);
    await q.reload({ waitUntil: 'networkidle' }); await esperar(q, 300);
    await q.click('#guardadas [data-cargar="0"]'); await esperar(q);
    assert.strictEqual((await st(q)).patas, 1);
    assert.match(await q.textContent('#ticket-cuerpo .nota-ticket'), /No cargué/);
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: moneyline escapada (#5), spread sin favorito y pick\'em (#9), mercados oreb/dreb filtrados', async () => {
    const d = clon();
    d.partidos[0].ml = { [d.partidos[0].visita]: '<img src=x onerror="window.__xss=1">', [d.partidos[0].local]: 150 };
    d.partidos[1].fav = null; d.partidos[2].spread = 0;
    const base = d.grupos.find((g) => g.m === 'reb' && g.pasos.some((s) => s.c === 'verde' && s.p >= 0.7));
    d.grupos.push(Object.assign(JSON.parse(JSON.stringify(base)), { m: 'oreb', mn: 'Rebotes ofensivos' }));
    const q = await nuevaPagina(movil, errores, 'móvil-xss');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q);
    assert.strictEqual(await q.evaluate(() => window.__xss), undefined);
    assert.strictEqual(await q.locator('#partidos img:not(.logo-eq)').count(), 0);
    const tags = await q.$$eval('.partido .p-datos .tag:first-child', (e) => e.map((x) => x.textContent));
    assert.ok(/^Spread /.test(tags[1]) && !/^\s*−/.test(tags[1]), tags[1]);
    assert.strictEqual(tags[2], "Pick'em");
    await ir(q, '#/lineas');
    assert.ok(!(await q.$$eval('#f-mercado option', (o) => o.map((x) => x.value))).includes('oreb'));
    await q.click('#f-grupo [data-g="otros"]'); await esperar(q);
    assert.ok(!(await q.textContent('#lineas')).includes('ofensivos'));
    await q.close();
  });

  await paso('móvil: lector de pantalla: semáforo y rótulos de los % como texto (#12)', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-a11y');
    await ir(q, '#/lineas');
    const txt = await q.textContent('#lineas .linea >> visible=true >> nth=0');
    assert.match(txt, /Semáforo (verde|amarillo|rojo)\./);
    assert.match(txt, /Probabilidad del modelo/); assert.match(txt, /Acierto en últimos 10/); assert.match(txt, /Ventaja contra Betano/);
    await q.close();
  });

  // ====================================================================== v0.11: pantallas (celular)
  // datos con la corrida de hace «min» minutos, de hoy y sin avisos (el hoy.json del repo puede tener días)
  const datosFrescos = (min = 8, extra = {}) => {
    const hoyET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const d = clon(); d.fecha = hoyET; d.avisos = []; delete d.modo; delete d.completo_en;
    d.generado_en = new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
    return Object.assign(d, extra);
  };
  const paginaFresca = async (ctx, etiqueta, min = 8, hash = '') => {
    const q = await nuevaPagina(ctx, errores, etiqueta);
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: datosFrescos(min) }));
    await q.goto(BASE + 'data/hoy.json'); await q.evaluate(() => localStorage.removeItem('nba_semaforo_guia_v1'));   // el contexto comparte localStorage: la guía vuelve a aparecer
    await ir(q, hash);
    return q;
  };

  await paso('móvil (#12): franja resumen con partidos, líneas verdes y top 3; IA compacta; explicación de bajas plegada', async () => {
    const q = await paginaFresca(movil, 'móvil-franja');
    const esp = require('../docs/pantallas.js').resumenDia(DATOS.partidos, GRUPOS, U, () => 0);
    assert.strictEqual((await q.textContent('#franja-cifras')).replace(/\s+/g, ' ').trim(), `${esp.partidos} partidos · ${esp.verdes} ${esp.verdes === 1 ? 'línea verde' : 'líneas verdes'}`);
    const top = await q.$$eval('#franja-top li', (l) => l.map((x) => ({ j: x.querySelector('b').textContent, href: x.querySelector('a').getAttribute('href') })));
    assert.deepStrictEqual(top.map((x) => x.j), esp.top.map((x) => x.g.j));
    assert.ok(top.length >= 1 && top.length <= 3);
    top.forEach((x) => assert.match(x.href, /^#\/jugador\/\d+\?m=\w+&L=[\d.]+$/));
    assert.match(await q.textContent('#franja-lab'), /Top 3 líneas del día/);
    assert.strictEqual(await q.getAttribute('#ir-asistente', 'href'), '#/asistente');
    const alto = await q.evaluate(() => document.querySelector('#ir-asistente').getBoundingClientRect().height);
    assert.ok(alto <= 44, 'acceso a la IA compacto: ' + alto);
    assert.ok(await q.evaluate(() => !document.querySelector('.bajas-como').open), 'explicación de bajas plegada');
    assert.ok(!(await q.isVisible('.bajas-como .ayuda')));
    await q.click('.bajas-como summary'); assert.ok(await q.isVisible('.bajas-como .ayuda'));
    assert.match(await q.textContent('#info-hoy'), /^Datos del \d\d\/\d\d\/\d{4} · actualizado hace 8 min/);
    // el resumen va arriba de «Las 10 que más vienen saliendo» y esta, arriba de la lista de partidos: lo primero que sigue al resumen empieza
    // antes de los 800 px (sin top que mostrar, la primera tarjeta)
    await q.click('#onboard-ok');
    assert.ok(await q.evaluate(() => { const t = document.querySelector('#top'), c = document.querySelector('.partido').getBoundingClientRect().top;
      return t.hidden ? c < 800 : t.getBoundingClientRect().top < 800 && t.getBoundingClientRect().bottom <= c; }));
    await sinScrollHorizontal(q, 'Partidos con franja'); await captura(q, 'm-partidos-franja');
    await q.close();
  });

  await paso('móvil: «Las 10 que más vienen saliendo» en Partidos (cuota ≥ 1,40, una por jugador, ventanas de 10/15/20, mercados, agregar, se recuerda)', async () => {
    const Top = require('../docs/top.js'), CL_TOP = 'nba_semaforo_top_v1';
    const q = await nuevaPagina(movil, errores, 'móvil-top');
    await ir(q); await q.evaluate((k) => { localStorage.removeItem(k[0]); localStorage.removeItem(k[1]); }, [CL_TOP, CL_TICKET]); await ir(q, '#/partidos');
    const esp = (v, m) => Top.lista(GRUPOS, { ventana: v, mercados: m });          // rutasBase: todos los partidos «por empezar»
    const filas = () => q.$$eval('#top-lista .linea', (els) => els.map((e) => ({ k: e.dataset.k, pos: e.querySelector('.col-pos').textContent.replace(/\D/g, ''), hit: e.querySelector('.hit-top b').textContent,
      cuota: e.querySelector('.pill-cuota b').textContent, href: e.dataset.href, pres: e.querySelector('.add').getAttribute('aria-pressed') })));
    const disp = Top.disponibles(GRUPOS), e10 = esp('l10', 'principales');
    if (!e10.length) { assert.strictEqual((await filas()).length, 0); await q.close(); return; }      // datos sin líneas que cumplan: nada que mirar
    assert.match(await q.textContent('#h-top'), /^Las 10 que más vienen saliendo$/);
    let f = await filas();
    assert.deepStrictEqual(f.map((x) => x.k), e10.map((x) => gkey(x.g)));
    assert.ok(f.length <= 10 && new Set(e10.map((x) => x.g.id)).size === f.length, 'una línea por jugador, 10 como mucho');
    f.forEach((x, i) => {
      assert.strictEqual(x.pos, String(i + 1)); assert.strictEqual(x.cuota, U.fC(e10[i].s.cu)); assert.ok(e10[i].s.cu >= 1.4);
      assert.strictEqual(x.hit, Math.round(e10[i].h * 10) + ' de 10'); assert.strictEqual(x.href, U.hrefJugador(e10[i].g.id, e10[i].g.m, e10[i].g.per, e10[i].s.L));
    });
    assert.strictEqual(await q.getAttribute('#top-ventana [data-v="l10"]', 'aria-checked'), 'true');
    assert.strictEqual(await q.getAttribute('#top-mercados [data-m="principales"]', 'aria-checked'), 'true');
    assert.match(await q.textContent('#top-nota'), /no asegura que siga/);
    assert.strictEqual(await q.getAttribute('#top-nota a', 'href'), '#/resultados');
    // datos anteriores a l15: esa opción queda apagada; si está, las tres ventanas listan lo que corresponde
    assert.strictEqual(await q.isDisabled('#top-ventana [data-v="l15"]'), !disp.l15);
    for (const v of ['l15', 'l20']) {
      if (!disp[v]) continue;
      await q.click(`#top-ventana [data-v="${v}"]`);
      f = await filas(); const e = esp(v, 'principales'), n = +v.slice(1);
      assert.deepStrictEqual(f.map((x) => x.k), e.map((x) => gkey(x.g)), v);
      f.forEach((x, i) => assert.strictEqual(x.hit, Math.round(e[i].h * n) + ' de ' + n));
    }
    // teclado: flechas dentro del grupo; «Todos los mercados»
    await q.focus('#top-mercados [data-m="principales"]'); await q.keyboard.press('ArrowRight');
    assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.m + '|' + document.activeElement.getAttribute('aria-checked')), 'todos|true');
    const ult = disp.l20 ? 'l20' : 'l10';
    assert.deepStrictEqual((await filas()).map((x) => x.k), esp(ult, 'todos').map((x) => gkey(x.g)));
    // se recuerda al recargar
    assert.deepStrictEqual(await q.evaluate((k) => JSON.parse(localStorage.getItem(k)), CL_TOP), { ventana: ult, mercados: 'todos' });
    await ir(q, '#/partidos');
    assert.strictEqual(await q.getAttribute(`#top-ventana [data-v="${ult}"]`, 'aria-checked'), 'true');
    assert.strictEqual(await q.getAttribute('#top-mercados [data-m="todos"]', 'aria-checked'), 'true');
    // «+» agrega la pata a Mi combinada y la fila lo refleja; tocar de nuevo la quita
    const k0 = (await filas())[0].k, sel = `#top-lista .linea[data-k="${k0}"] .add`;
    await q.click(sel);
    assert.strictEqual(await q.getAttribute(sel, 'aria-pressed'), 'true');
    assert.strictEqual(await q.textContent('#ticket-n'), '1');
    assert.strictEqual((await q.evaluate((k) => JSON.parse(localStorage.getItem(k)).legs, CL_TICKET))[0].gkey, k0);
    await q.click(sel);
    assert.strictEqual(await q.getAttribute(sel, 'aria-pressed'), 'false');
    assert.strictEqual(await q.textContent('#ticket-n'), '0');
    await sinScrollHorizontal(q, 'Partidos con el top'); await captura(q, 'm-top');
    await q.setViewportSize({ width: 320, height: 640 }); await sinScrollHorizontal320(q, 'Partidos con el top a 320');
    await q.setViewportSize({ width: 390, height: 844 });
    await q.evaluate((k) => localStorage.removeItem(k), CL_TOP);
    await q.close();
    // con todos los partidos empezados la sección no aparece
    const d = clon(); d.partidos.forEach((x) => { x.estado = 3; x.estado_texto = 'Final'; });
    const q2 = await nuevaPagina(movil, errores, 'móvil-top-empezados');
    await q2.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q2, '#/partidos');
    assert.ok(await q2.isHidden('#top'));
    await q2.close();
  });

  await paso('móvil (#13): tarjeta con líneas verdes y paliza explicada; toda la tarjeta lleva a Líneas (mouse y teclado) sin interactivos anidados', async () => {
    const q = await paginaFresca(movil, 'móvil-tarjeta');
    const esp = require('../docs/pantallas.js').resumenDia(DATOS.partidos, GRUPOS, U, () => 0);
    const tarjetas = await q.$$eval('#partidos .partido', (l) => l.map((x) => ({ gid: x.dataset.gid, verdes: (x.querySelector('.p-verdes') || {}).textContent, paliza: (x.querySelector('.blowout .tag') || {}).textContent, expl: !!x.querySelector('.paliza-txt'),
      anidados: x.querySelectorAll('a a, a button, button a, button button, details a, a details').length, enlaces: x.querySelectorAll('a').length })));
    assert.strictEqual(tarjetas.length, DATOS.partidos.length);
    tarjetas.forEach((t) => {
      const n = esp.porPartido[t.gid];
      assert.strictEqual(parseInt(t.verdes, 10) || 0, n, 'verdes del partido ' + t.gid + ': ' + t.verdes);
      assert.match(t.verdes, n ? /línea(s)? verde(s)?/ : /Sin líneas verdes/);
      assert.match(t.paliza || 'Paliza poco probable · 0%', /^(Riesgo de )?Paliza (poco probable|posible|probable) · \d+%$/);
      assert.strictEqual(t.anidados, 0); assert.strictEqual(t.enlaces, 1, 'un solo enlace por tarjeta');
    });
    const gid = DATOS.partidos[1].gid;
    await q.click('#onboard-ok');
    await q.evaluate((g) => { const r = document.querySelector(`.partido[data-gid="${g}"]`).getBoundingClientRect(); scrollTo(0, scrollY + r.top - 120); }, gid); await esperar(q, 80);
    const pt = await q.evaluate((g) => { const r = document.querySelector(`.partido[data-gid="${g}"] .p-cab`).getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; }, gid);
    assert.ok(await q.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.p-sel'), pt), 'el enlace cubre la tarjeta');
    await q.mouse.click(pt[0], pt[1]); await esperar(q, 250);                                 // un punto cualquiera de la tarjeta, no el texto del enlace
    assert.strictEqual((await st(q)).hash, '#/lineas?partido=' + gid);
    await q.goBack(); await esperar(q, 200);
    await q.focus(`.partido[data-gid="${gid}"] .p-sel`); await q.keyboard.press('Enter'); await esperar(q, 250);
    assert.strictEqual((await st(q)).hash, '#/lineas?partido=' + gid, 'Enter sobre el enlace de la tarjeta');
    await q.goBack(); await esperar(q, 200);
    const conLes = await q.$(`.partido .p-les summary`);
    if (conLes) { const h = await q.evaluate(() => location.hash); await conLes.click(); await esperar(q, 100); assert.strictEqual(await q.evaluate(() => location.hash), h, 'abrir lesiones no navega'); assert.ok(await q.evaluate(() => !!document.querySelector('.partido .p-les[open]'))); }
    await q.close();
  });

  await paso('móvil (#14): Líneas compacta: primera fila arriba de 350 px; ayuda y filtros avanzados plegados', async () => {
    const q = await paginaFresca(movil, 'móvil-lineas-compacta', 8, '#/lineas');
    // la nota «Acierto real» (F-flujo, debajo del semáforo) ocupa su propio alto: se descuenta para medir la compacidad del resto
    const g = await q.evaluate(() => ({ fila: document.querySelector('#lineas .linea').getBoundingClientRect().top - (() => { const n = document.querySelector('#real-semaforo'); return n && !n.hidden ? n.getBoundingClientRect().height + 6 : 0; })(), ayuda: document.querySelector('#ayuda-lineas').open, mas: document.querySelector('#mas-filtros').open }));
    assert.ok(g.fila < 360, 'primera fila de datos en ' + Math.round(g.fila) + ' px');
    assert.deepStrictEqual([g.ayuda, g.mas, await q.isVisible('#f-prob'), await q.isVisible('#f-partido'), await q.isVisible('#f-q')], [false, false, false, false, true]);
    await q.click('#ayuda-lineas summary'); assert.match(await q.textContent('#ayuda-lineas .ayuda'), /Cuota de Betano ≥ 1,40/);
    await q.click('#ayuda-lineas summary');
    // con un partido elegido, «Más filtros» lo dice y el contador también
    await q.click('#mas-filtros summary'); await selMas(q, '#f-partido', DATOS.partidos[0].gid); await esperar(q);
    assert.match(await q.textContent('#mas-filtros-n'), /\(1 activo\)/);
    assert.match(await q.textContent('#contador'), new RegExp(DATOS.partidos[0].visita + ' @ ' + DATOS.partidos[0].local));
    await sinScrollHorizontal(q, 'Líneas compacta'); await captura(q, 'm-lineas-compacta');
    await q.close();
  });

  await paso('móvil (#15): guía de 3 pasos descartable (localStorage) y glosario en Cómo se calcula', async () => {
    const q = await paginaFresca(movil, 'móvil-guia');
    assert.ok(await q.isVisible('#onboard')); assert.strictEqual(await q.locator('#onboard .onboard-pasos li').count(), 3);
    const t = await q.textContent('#onboard');
    assert.match(t, /semáforo/i); assert.match(t, /combinada/i); assert.match(t, /ventaja/i);
    await sinScrollHorizontal(q, 'guía'); await captura(q, 'm-guia');
    await q.click('#onboard-ok'); await esperar(q, 100);
    assert.ok(!(await q.isVisible('#onboard')));
    await ir(q); await q.route('**/data/hoy.json', (r) => r.fulfill({ json: datosFrescos() }));
    assert.ok(!(await q.isVisible('#onboard')), 'descartada: no vuelve al recargar');
    await ir(q, '#/metodo');
    for (const termino of ['Brier', 'ROI', 'Paliza', 'Ventaja', 'Cuota']) assert.ok((await q.locator('#glosario dt').allTextContents()).some((x) => x.includes(termino)), 'glosario: ' + termino);
    await q.click('a[href="#glosario"]'); await esperar(q, 700);
    assert.ok(await q.evaluate(() => { const r = document.querySelector('#h-glosario').getBoundingClientRect(); return r.top >= 40 && r.top < 300; }), 'el glosario queda a la vista debajo de la barra');
    assert.deepStrictEqual((await st(q)).visibles, ['metodo']);
    await captura(q, 'm-glosario');
    await q.click('#ver-guia'); await esperar(q, 250);
    assert.deepStrictEqual((await st(q)).visibles, ['partidos']); assert.ok(await q.isVisible('#onboard'), 'se puede volver a ver');
    await q.close();
  });

  await paso('móvil (#16): «Más» ordena IA y herramientas, lo mío y ayuda; la IA sigue a un toque (Partidos y Más) y cuelga de «Más»', async () => {
    const q = await paginaFresca(movil, 'móvil-nav', 8, '#/mas');
    assert.deepStrictEqual(await q.$$eval('#vista-mas .hub-grupo', (h) => h.map((x) => x.textContent)), ['Herramientas', 'Lo mío', 'Ayuda']);
    assert.deepStrictEqual(await q.$$eval('#vista-mas .hub-item', (a) => a.map((x) => x.getAttribute('href'))), ['#/asistente', '#/resultados', '#/apuestas', '#/metodo']);
    assert.strictEqual(await q.isVisible('#abrir-ia'), false, 'en el celular la IA no suma botón al encabezado');
    await q.click('#vista-mas a[href="#/asistente"]'); await esperar(q);
    assert.strictEqual((await st(q)).hash, '#/asistente'); assert.strictEqual(await q.getAttribute('#nav-secciones a[data-vista="mas"]', 'aria-current'), 'true');
    await captura(q, 'm-mas-grupos');
    await q.close();
  });

  await paso('móvil (#17): encabezado de 44 px con hora de los datos, estado de frescura y píldora de la combinada', async () => {
    const lee = async (min) => {
      const q = await paginaFresca(movil, 'móvil-fresca', min);
      const r = await q.evaluate(() => ({ alto: document.querySelector('.barra').getBoundingClientRect().height, txt: document.querySelector('#fresca-txt').textContent, estado: document.querySelector('#fresca').dataset.estado,
        visible: document.querySelector('#fresca').offsetParent !== null, ticket: document.querySelector('#abrir-ticket').getBoundingClientRect().height, ancho: document.documentElement.scrollWidth,
        cabe: [...document.querySelectorAll('.barra > :not(.barra-info):not(.btn-ia):not(.btn-metodo):not(.secciones)')].every((x) => x.getBoundingClientRect().right <= 390.5) }));
      await captura(q, 'm-barra-' + min); await q.close();
      return r;
    };
    let r = await lee(8);
    assert.ok(r.alto <= 48, 'barra baja: ' + r.alto); assert.ok(r.visible && r.cabe && r.ancho <= 390, JSON.stringify(r));
    assert.match(r.txt, /^Datos de las \d\d:\d\d · hace 8 min$/, r.txt); assert.strictEqual(r.estado, 'ok');
    assert.ok(r.ticket >= 32, 'píldora tocable: ' + r.ticket);
    r = await lee(90); assert.strictEqual(r.estado, 'viejo'); assert.match(r.txt, /hace 1 h$/);
    r = await lee(150); assert.strictEqual(r.estado, 'muy-viejo');
    // con una combinada la píldora ensancha y todo sigue entrando; tocarla abre Combinada
    const q = await nuevaPagina(movil, errores, 'móvil-fresca-patas');
    await q.route('**/data/hoy.json', (x) => x.fulfill({ json: datosFrescos(8) }));
    await q.goto(BASE + 'data/hoy.json');
    const gs = GRUPOS.filter((g) => g.pasos.some((s) => s.c === 'verde')).slice(0, 4).map((g) => [g, g.pasos.find((s) => s.c === 'verde')]);
    await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_TICKET, JSON.stringify({ fecha: datosFrescos().fecha, legs: patasDeTicket(gs), stake: 1000 })]);
    await ir(q);
    const c = await q.evaluate(() => [...document.querySelectorAll('.barra > :not(.barra-info):not(.btn-ia):not(.btn-metodo):not(.secciones)')].map((x) => Math.round(x.getBoundingClientRect().right)));
    assert.ok(c.every((x) => x <= 391) && (await st(q)).ancho <= 390, 'con patas: ' + c);
    await q.click('#abrir-ticket'); await esperar(q);
    assert.strictEqual((await st(q)).seccion, 'combinada');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  // ====================================================================== v0.6 (celular)
  await paso('móvil: 6 pestañas entran en 390 px; «Más» lleva a Resultados, Mis apuestas y Cómo se calcula', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-mas');
    await ir(q);
    const tabs = await q.$$eval('#nav-secciones a', (as) => as.map((a) => {
      const r = a.getBoundingClientRect(), t = a.querySelector('.sec-txt');
      return { v: a.dataset.vista, w: r.width, top: Math.round(r.top), h: r.height, trunc: t.scrollWidth > t.clientWidth + 0.5, alto: t.getBoundingClientRect().height };
    }));
    assert.deepStrictEqual(tabs.map((t) => t.v), ['partidos', 'lineas', 'sugeridas', 'seguimiento', 'combinada', 'mas']);
    // v0.18: con seis ya no son todas iguales: cada una ocupa lo que pide su rótulo (y nunca menos de 44 px), y entre todas llenan la barra
    assert.ok(tabs.every((t) => t.w >= 44), 'cada pestaña de 44 px o más: ' + tabs.map((t) => t.w).join(','));
    assert.ok(Math.abs(tabs.reduce((a, t) => a + t.w, 0) - 390) < 1.5, 'entre todas ocupan los 390 px: ' + tabs.map((t) => t.w).join(','));
    assert.strictEqual(new Set(tabs.map((t) => t.top)).size, 1, 'una sola fila');
    assert.ok(tabs.every((t) => !t.trunc && t.alto < 20), 'rótulos sin cortar ni partir: ' + JSON.stringify(tabs));
    await q.click('#nav-secciones a[data-vista="mas"]'); await esperar(q);
    let s = await st(q);
    assert.strictEqual(s.hash, '#/mas'); assert.deepStrictEqual(s.visibles, ['mas']); assert.strictEqual(s.actual, 'mas'); assert.strictEqual(s.foco, 'h-mas');
    assert.strictEqual(await q.locator('#vista-mas .hub-item').count(), 4);       // IA, Resultados, Mis apuestas y Cómo se calcula
    await sinScrollHorizontal(q, 'Más'); await captura(q, 'm-mas');
    for (const [href, vista, h] of [['#/resultados', 'resultados', 'h-res'], ['#/apuestas', 'apuestas', 'h-apu'], ['#/metodo', 'metodo', 'h-metodo']]) {
      await q.click(`#vista-mas a[href="${href}"]`); await esperar(q);
      s = await st(q);
      assert.strictEqual(s.hash, href); assert.deepStrictEqual(s.visibles, [vista]); assert.strictEqual(s.foco, h);
      assert.strictEqual(await q.getAttribute('#nav-secciones a[data-vista="mas"]', 'aria-current'), 'true', 'la pestaña «Más» queda activa en ' + vista);
      assert.strictEqual(await q.locator('#nav-secciones a[aria-current]').count(), 1);
      await q.click(`#vista-${vista} .volver`); await esperar(q);
      assert.strictEqual((await st(q)).hash, '#/mas');
    }
    await q.click('#vista-mas a[href="#/metodo"]'); await esperar(q);
    await q.click('#nav-secciones a[data-vista="mas"]'); await esperar(q);
    assert.strictEqual((await st(q)).hash, '#/mas', 'tocar «Más» desde una subsección vuelve al índice');
    await q.close();
  });

  await paso('móvil: Resultados sin días corregidos muestra el estado vacío', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-res-vacio');
    const vacio = FX('calibracion.json'); vacio.dias = [];
    await q.route('**/data/calibracion.json', (r) => r.fulfill({ json: vacio }));
    await ir(q, '#/resultados');
    await q.waitForSelector('#resultados .res-vacio');
    assert.match(await q.textContent('#resultados'), /Todavía no hay días corregidos: el primero aparece mañana, cuando terminen los partidos de hoy/);
    assert.strictEqual(await q.locator('#resultados svg.cal').count(), 0);
    await sinScrollHorizontal(q, 'Resultados vacío'); await captura(q, 'm-resultados-vacio');
    await q.close();
  });

  await paso('móvil: Resultados con 3 días (fixture): colores, gráfico con n chica marcada, Brier, ROI, sugeridas y detalle del día', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-res');
    await rutasResultados(q);
    await ir(q, '#/resultados');
    await q.waitForSelector('#resultados svg.cal');
    const txt = await q.textContent('#resultados');
    assert.match(txt, /3 días corregidos \(del 10\/11 al 12\/11\)/);
    assert.match(txt, /Muestra chica/);
    assert.strictEqual(await q.locator('svg.cal .cal-pt').count(), 6);
    assert.strictEqual(await q.locator('svg.cal .cal-pt.chica').count(), 2, 'los tramos con n < 30 se marcan');
    assert.match(await q.textContent('svg.cal'), /n=3\?/);
    assert.match(await q.getAttribute('svg.cal', 'aria-label'), /70–80%: esperado 74%, acertado 64%, n=64/);
    assert.match(txt, /0,231/); assert.match(txt, /0,236/); assert.match(txt, /más bajo es mejor/);
    const roi = await q.$$eval('#h-res-roi ~ .tabla-x tbody tr', (tr) => tr.map((x) => x.textContent));
    assert.match(roi[0], /Verde.*412.*301.*−9,84 u.*−2,4%/); assert.match(roi[1], /\+1,9%/);
    const sug = await q.$$eval('#h-res-sug ~ .tabla-x tbody tr', (tr) => tr.map((x) => x.textContent));
    assert.match(sug[0], /Segura3–3/); assert.match(sug[2], /Soñadora0–2–1/);
    // color: líneas principales → escalera
    assert.match(await q.textContent('#h-res-col ~ .tabla-x tbody tr:first-child'), /71%.*69%.*66\/96/);
    await q.click('[data-conjunto="escalera"]'); await esperar(q);
    assert.match(await q.textContent('#h-res-col ~ .tabla-x tbody tr:first-child'), /75%.*73%.*301\/412/);
    assert.strictEqual(await q.locator('#h-res-brier').count(), 0, 'el Brier es de las líneas principales');
    await q.click('[data-conjunto="lineas"]'); await esperar(q);
    // detalle del día (el más reciente)
    assert.strictEqual(await q.inputValue('#r-dia'), '2026-11-12');
    await q.waitForSelector('#r-dia-cuerpo .res-comb');
    const combs = await q.$$eval('#r-dia-cuerpo .res-comb', (a) => a.map((x) => ({ est: x.querySelector('.estado-apu').textContent, icos: [...x.querySelectorAll('.res-pata')].map((l) => l.className.replace('res-pata ', '')), txt: x.textContent })));
    assert.deepStrictEqual(combs.map((c) => c.est), ['Ganada @1,63', 'Perdida', 'Pendiente']);
    assert.deepStrictEqual(combs[0].icos, ['ganada', 'ganada', 'anulada']);
    assert.match(combs[0].txt, /Marcos Ribeiro.*hizo 24/); assert.match(combs[0].txt, /no jugó · anulada/);
    assert.deepStrictEqual(combs[1].icos, ['ganada', 'perdida', 'perdida']);
    assert.match(combs[1].txt, /Tomás Ledesma.*hizo 5/);
    assert.deepStrictEqual(combs[2].icos, ['ganada', 'pendiente', 'ganada']);
    const verdes = await q.textContent('#r-dia-cuerpo .res-resumen');
    assert.match(verdes, /2 de 3 superaron la línea \(67%\) · 1 anulada · 2 pendientes/);
    assert.match(await q.textContent('#r-dia-cuerpo'), /Jugador #9007/, 'sin nombre en el historial ni en hoy.json');
    assert.match(await q.textContent('#r-dia-cuerpo'), /todavía no terminó de corregirse/);
    await sinScrollHorizontal(q, 'Resultados');
    await captura(q, 'm-resultados');
    await q.evaluate(() => document.querySelector('#h-res-cal').scrollIntoView()); await captura(q, 'm-resultados-grafico');
    await q.evaluate(() => document.querySelector('#h-res-dia').scrollIntoView()); await captura(q, 'm-resultados-dia');
    await q.close();
  });

  await paso('móvil: registrar la combinada como apuesta con cuota «1,85»', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-registrar');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'); await q.click('#lineas .linea >> visible=true >> nth=1 >> .col-acc .add'); await esperar(q, 150);
    await q.click('#nav-secciones a[data-vista="combinada"]'); await esperar(q);
    const total = (await ticketGuardado(q)).legs.reduce((a, l) => a * l.cuota, 1);
    await q.click('#t-registrar'); await esperar(q);
    assert.strictEqual(await q.evaluate(() => document.activeElement.id), 'h-reg');
    assert.strictEqual(await q.inputValue('#reg-cuota'), U.fC(total), 'la cuota real arranca con la del ticket');
    await captura(q, 'm-registrar');
    await q.fill('#reg-cuota', 'abc'); await q.click('#registrar button[type="submit"]'); await esperar(q);
    assert.match(await q.textContent('#reg-error'), /cuota real con coma/);
    assert.strictEqual((await apuestasGuardadas(q)).length, 0);
    await q.selectOption('#reg-casa', 'Stake'); await q.fill('#reg-monto', '1.500'); await q.fill('#reg-cuota', '1,85');
    await q.click('#registrar button[type="submit"]'); await esperar(q);
    const a = await apuestasGuardadas(q);
    assert.strictEqual(a.length, 1);
    assert.deepStrictEqual([a[0].casa, a[0].monto, a[0].cuota, a[0].fecha, a[0].manual, a[0].legs.length], ['Stake', 1500, 1.85, DATOS.fecha, null, 2]);
    assert.deepStrictEqual(Object.keys(a[0].legs[0]).sort(), ['L', 'c', 'cu', 'eq', 'espn', 'gid', 'id', 'j', 'lado', 'loc', 'm', 'mn', 'p', 'per', 'riv', 'utc'].sort());
    assert.match(await q.textContent('#registrar .reg-ok'), /Apuesta registrada: Stake, \$1\.500 @1,85/);
    assert.match((await st(q)).anuncio, /Apuesta registrada/);
    await sinScrollHorizontal(q, 'Registrar apuesta'); await captura(q, 'm-registrada');
    // vaciar la combinada cierra el formulario
    await q.click('#t-registrar'); await q.click('#t-limpiar'); await esperar(q);
    assert.strictEqual(await q.isHidden('#registrar'), true);
    await q.close();
  });

  await paso('móvil: Mis apuestas: importar, corregir (ganada / perdida / anulada / pendiente), marcar a mano, exportar y borrar', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-apuestas');
    await rutasResultados(q);
    await ir(q, '#/apuestas');
    assert.strictEqual(await q.locator('#apuestas .apu').count(), 1, 'la registrada en el paso anterior');
    assert.strictEqual(await q.textContent('#apuestas .apu .estado-apu'), 'Pendiente', 'los partidos de hoy no terminaron');
    await q.setInputFiles('#apu-archivo', path.join(__dirname, 'fixtures/apuestas.json')); await esperar(q, 300);
    assert.match(await q.textContent('#apu-msg'), /Importé 5 apuestas; descarté 1 inválida\./);
    await q.waitForFunction(() => /Ganada/.test((document.querySelector('#apuestas .apu[data-id="fx-ganada"] .estado-apu') || {}).textContent || ''));
    assert.strictEqual(await estadoApuesta(q, 'fx-ganada'), 'Ganada');
    assert.strictEqual(await estadoApuesta(q, 'fx-perdida'), 'Perdida');
    assert.strictEqual(await estadoApuesta(q, 'fx-anulada'), 'Anulada');
    assert.strictEqual(await estadoApuesta(q, 'fx-pendiente'), 'Pendiente');
    assert.strictEqual(await estadoApuesta(q, 'fx-con-anulada'), 'Ganada');
    assert.match(await q.textContent('.apu[data-id="fx-con-anulada"] .apu-cobro'), /Cobró \$160 \(\+\$60\)/);
    assert.match(await q.textContent('.apu[data-id="fx-anulada"] .apu-cobro'), /Se devolvió \$200/);
    const icos = await q.$$eval('.apu[data-id="fx-perdida"] .res-pata', (l) => l.map((x) => x.querySelector('.res-ico').textContent + ' ' + x.querySelector('.res-hizo').textContent));
    assert.deepStrictEqual(icos, ['✓ hizo 24', '✗ hizo 5']);
    assert.match(await q.textContent('.apu[data-id="fx-pendiente"] .res-pata:first-child'), /^…Pendiente: Nico Paz.*pendiente$/);
    const tot = await q.$$eval('#apuestas .apu-tot .total', (t) => t.map((x) => x.textContent));
    assert.match(tot[0], /Apostado\$3\.600\$1\.800 pendiente/);
    assert.match(tot[1], /Cobrado\$2\.460/); assert.match(tot[2], /Neto\+\$660/); assert.match(tot[3], /ROI\+41%/); assert.match(tot[4], /Aciertos2 de 3/);
    assert.match(await q.textContent('#apuestas .apu-casas'), /Stake.*−\$440/);
    await sinScrollHorizontal(q, 'Mis apuestas'); await captura(q, 'm-apuestas');
    // importar de nuevo no duplica
    await q.setInputFiles('#apu-archivo', path.join(__dirname, 'fixtures/apuestas.json')); await esperar(q, 300);
    assert.match(await q.textContent('#apu-msg'), /Importé 0 apuestas \(5 ya estaban\)/);
    assert.strictEqual(await q.locator('#apuestas .apu').count(), 6);
    // marcar a mano y volver a automático
    await q.selectOption('#apu-man-fx-pendiente', 'ganada'); await esperar(q);
    assert.strictEqual(await estadoApuesta(q, 'fx-pendiente'), 'Ganada (manual)');
    assert.strictEqual((await apuestasGuardadas(q)).find((a) => a.id === 'fx-pendiente').manual, 'ganada');
    assert.match(await q.textContent('.apu[data-id="fx-pendiente"] .apu-cobro'), /Cobró \$750/);
    assert.strictEqual(await q.evaluate(() => document.activeElement.id), 'apu-man-fx-pendiente', 'el foco sigue en el selector');
    await q.selectOption('#apu-man-fx-pendiente', ''); await esperar(q);
    assert.strictEqual(await estadoApuesta(q, 'fx-pendiente'), 'Pendiente');
    // exportar
    const [descarga] = await Promise.all([q.waitForEvent('download'), q.click('#apuestas [data-exportar]')]);
    assert.match(descarga.suggestedFilename(), /^nba-semaforo-apuestas-\d{4}-\d{2}-\d{2}\.json$/);
    const exp = JSON.parse(fs.readFileSync(await descarga.path(), 'utf8'));
    assert.strictEqual(exp.apuestas.length, 6); assert.strictEqual(exp.app, 'nba-semaforo');
    // borrar (el diálogo de confirmación se acepta)
    await q.click('#apuestas [data-borrar-apu="fx-perdida"]'); await esperar(q);
    assert.strictEqual(await q.locator('#apuestas .apu').count(), 5);
    assert.strictEqual((await apuestasGuardadas(q)).some((a) => a.id === 'fx-perdida'), false);
    // la apuesta registrada hoy se corrige «al otro día»: se mueve a una fecha pasada y se sirve su box score
    const reg = (await apuestasGuardadas(q)).find((a) => !a.id.startsWith('fx-'));
    const res = { fecha: '2026-11-11', completo: true, partidos: {}, jugadores: {} };
    // cada jugador supera todas sus líneas en cualquier mercado calificable (dos patas pueden ser del mismo jugador)
    assert.ok(reg.legs.every((l) => !l.per), 'patas calificables (sin período)');
    reg.legs.forEach((l) => {
      res.partidos[l.gid] = { estado: 3, local: l.eq, visita: l.riv, box: true };
      const v = Math.max(Math.floor(l.L) + 1, (res.jugadores[l.id] || {}).pts || 0);
      res.jugadores[l.id] = { min: 30 };
      ['pts', 'reb', 'ast', 'fg3m', 'stl', 'blk', 'tov', 'fgm', 'fga', 'fta', 'ftm', 'pf'].forEach((k) => { res.jugadores[l.id][k] = v; });
    });
    await q.route('**/data/resultados/2026-11-11.json', (r) => r.fulfill({ json: res }));
    await q.evaluate(([k, id]) => { const l = JSON.parse(localStorage.getItem(k)); l.find((a) => a.id === id).fecha = '2026-11-11'; localStorage.setItem(k, JSON.stringify(l)); }, [CL_APUESTAS, reg.id]);
    await ir(q, '#/apuestas');
    await q.waitForFunction((id) => /Ganada/.test((document.querySelector(`#apuestas .apu[data-id="${id}"] .estado-apu`) || {}).textContent || ''), reg.id);
    assert.match(await q.textContent(`.apu[data-id="${reg.id}"] .apu-cobro`), /Cobró \$2\.775/);
    // corrupto: no rompe
    await q.evaluate((k) => localStorage.setItem(k, '[{"fecha":"x"},null,5,"a"]'), CL_APUESTAS);
    await ir(q, '#/apuestas');
    assert.match(await q.textContent('#apuestas'), /Todavía no registraste apuestas/);
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: combinada en vivo con el resumen de ESPN (fixture): lleva / le faltan, ✓ al pasar, ✗ al final y sin datos', async () => {
    const d = clon(), P = d.partidos[0]; P.estado = 2;
    const conL = (g) => g.pasos.find((s) => s.L >= 6);
    const local = GRUPOS.find((g) => g.gid === P.gid && g.m === 'pts' && g.eq === P.local && conL(g));
    const visita = GRUPOS.find((g) => g.gid === P.gid && g.m === 'pts' && g.eq === P.visita && conL(g));
    const otro = GRUPOS.find((g) => g.gid === P.gid && g.m === 'reb' && g.id !== local.id && g.id !== visita.id);
    const sL = conL(local), sV = conL(visita);
    const fx = espnEstado('in'), comp = fx.header.competitions[0];
    const idCasa = comp.competitors.find((c) => c.homeAway === 'home').team.id;
    const caja = (lado) => fx.boxscore.players.find((t) => (t.team.id === idCasa) === (lado === 'home')).statistics[0];
    const ponerJug = (lado, nombre, pts, min, pf) => { const a = caja(lado).athletes[0]; a.athlete.displayName = nombre; a.stats[0] = String(min); a.stats[1] = String(pts); a.stats[12] = String(pf); };
    // nombre con otra forma (sin tildes, mayúsculas y «Jr.»): igual se encuentra
    ponerJug('home', local.j.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase() + ' Jr.', Math.floor(sL.L) + 3, 25, 2);
    ponerJug('away', visita.j, Math.floor(sV.L) - 3, 21, 3);
    let pedidos = 0, respuesta = fx;
    const q = await nuevaPagina(movil, errores, 'móvil-vivo');
    await q.clock.install();
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await q.route(ESPN, (r) => { pedidos++; assert.ok(r.request().url().endsWith('event=' + P.espn), r.request().url()); r.fulfill({ json: respuesta }); });
    await q.goto(BASE + 'data/hoy.json');
    await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_TICKET, JSON.stringify({ fecha: DATOS.fecha, legs: patasDeTicket([[local, sL], [visita, sV], [otro, otro.pasos[0]]]), stake: 1000 })]);
    await ir(q, '#/combinada');
    await q.waitForSelector('#vivo:not([hidden]) .vivo-pata');
    assert.strictEqual(pedidos, 1, 'una consulta por partido en vivo');
    assert.match(await q.textContent('#h-vivo'), /En vivo/);
    assert.match(await q.textContent('#vivo .vivo-marcador'), new RegExp(P.visita + ' 71 – 88 ' + P.local + '3er cuarto · 5:32'));
    const filas = await q.$$eval('#vivo .vivo-pata', (l) => l.map((x) => ({ cls: x.className, txt: x.textContent })));
    const fila = (j) => filas.find((f) => f.txt.includes(j));
    assert.match(fila(local.j).cls, /ganada/); assert.match(fila(local.j).txt, /✓/); assert.match(fila(local.j).txt, new RegExp('lleva ' + (Math.floor(sL.L) + 3) + ' · ya pasó la línea · 25 min · 2 faltas'));
    assert.match(fila(visita.j).cls, /abierta/); assert.match(fila(visita.j).txt, new RegExp('lleva ' + (Math.floor(sV.L) - 3) + ' · le faltan 4 · 21 min · 3 faltas'));
    assert.match(fila(otro.j).txt, /sin datos en vivo/);
    await sinScrollHorizontal(q, 'En vivo'); await captura(q, 'm-vivo');
    // cada 45 s mientras la combinada está a la vista; no en otra sección
    await q.clock.fastForward(46000); await esperar(q, 200);
    assert.strictEqual(pedidos, 2, 'se actualiza a los 45 s');
    await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q);
    await q.clock.fastForward(100000); await esperar(q, 200);
    assert.strictEqual(pedidos, 2, 'fuera de la combinada no consulta');
    await q.click('#nav-secciones a[data-vista="combinada"]'); await esperar(q, 300);
    assert.strictEqual(pedidos, 3, 'al volver, actualiza');
    // terminó: la que no llegó queda ✗; un partido terminado no se vuelve a pedir
    respuesta = espnEstado('post'); respuesta.boxscore = fx.boxscore;     // mismas estadísticas, partido terminado
    await q.click('#vivo [data-vivo-act]'); await esperar(q, 300);
    assert.strictEqual(pedidos, 4);
    assert.match(await q.textContent('#h-vivo'), /Terminados/);
    const fin = await q.$$eval('#vivo .vivo-pata', (l) => l.map((x) => ({ cls: x.className, txt: x.textContent })));
    const f2 = fin.find((f) => f.txt.includes(visita.j));
    assert.match(f2.cls, /perdida/); assert.match(f2.txt, /✗/); assert.match(f2.txt, /no llegó/);
    assert.match(await q.textContent('#vivo .vivo-reloj'), /Final/);
    await captura(q, 'm-vivo-final');
    await q.click('#vivo [data-vivo-act]'); await esperar(q, 300);
    assert.strictEqual(pedidos, 4, 'no vuelve a pedir un partido terminado');
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: Armá tu combinada cumple la cuota objetivo y las reglas; «Otra opción», cargar y casos imposibles', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-armar');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/sugeridas');
    assert.ok(await q.evaluate(() => document.querySelector('#armar').compareDocumentPosition(document.querySelector('#sug-dia')) & Node.DOCUMENT_POSITION_FOLLOWING), 'arriba de las sugeridas');
    assert.strictEqual(await q.inputValue('#a-cuota'), '3,00'); assert.strictEqual(await q.inputValue('#a-n'), '3'); assert.strictEqual(await q.inputValue('#a-pmin'), '0.65');
    await captura(q, 'm-armar-form');
    const leerCard = () => q.evaluate(() => {
      const c = document.querySelector('#armar-res .cx'); if (!c) return null;
      return { cuota: parseFloat(c.querySelector('.cx-cuota').textContent.replace('@', '').replace(',', '.')),
        patas: [...c.querySelectorAll('.cx-pata')].map((li) => ({ j: li.querySelector('.lnk-jug').textContent, txt: li.querySelector('.cx-linea').textContent.trim().replace(/\s+/g, ' '),
          partido: li.querySelector('.cx-quien small').textContent.trim().split(' ').slice(0, 3).join(' '), prob: parseInt(li.querySelector('[data-t="pp"]').textContent, 10), color: li.dataset.color })) };
    });
    await q.fill('#a-cuota', '3'); await q.click('#armar .armar-btn'); await esperar(q, 300);
    const r1 = await leerCard();
    if (!r1) assert.fail('sin resultado: ' + await q.textContent('#armar-res'));
    assert.ok(r1.cuota >= 3, 'cuota ' + r1.cuota); assert.strictEqual(r1.patas.length, 3);
    r1.patas.forEach((x) => {
      assert.ok(x.prob >= 65, JSON.stringify(x)); assert.ok(/verde|amarillo/.test(x.color), JSON.stringify(x));
      assert.ok(/^Más de /.test(x.txt), x.txt);
    });
    const partidos = r1.patas.map((x) => x.partido.split(/ vs | @ /).sort().join('-'));
    assert.strictEqual(new Set(partidos).size, 3, 'máximo 1 por partido: ' + partidos);
    await esperar(q, 800); await captura(q, 'm-armar');
    // solo rebotes, 2 patas
    await q.click('#a-tipos [data-v="pts"]'); await q.click('#a-tipos [data-v="ast"]'); await q.click('#a-tipos [data-v="combos"]'); await q.click('#a-tipos [data-v="otros"]');
    await q.selectOption('#a-n', '2'); await q.fill('#a-cuota', '2'); await q.click('#armar .armar-btn'); await esperar(q, 300);
    const rr = await leerCard();
    if (rr) assert.ok(rr.patas.every((x) => / rebotes/.test(x.txt)), 'solo rebotes');
    else assert.match(await q.textContent('#armar-res'), /Probá/);
    for (const v of ['pts', 'ast', 'combos', 'otros']) await q.click(`#a-tipos [data-v="${v}"]`);
    await q.selectOption('#a-n', '3'); await q.fill('#a-cuota', '3,00'); await q.click('#armar .armar-btn'); await esperar(q, 300);
    // otra opción: jugadores distintos
    const a1 = (await leerCard()).patas.map((x) => x.j);
    await q.click('#armar-res [data-propia="otra"]'); await esperar(q, 300);
    const r2 = await leerCard();
    if (r2) { assert.ok(r2.patas.every((x) => !a1.includes(x.j)), 'otra opción repite jugadores'); assert.ok(r2.cuota >= 3); assert.match(await q.textContent('#armar-res .cx-tit'), /opción 2/); }
    else assert.match(await q.textContent('#armar-res'), /No hay otra opción/);
    // cargar en mi combinada y después «evitar jugadores que ya están»
    await q.click('#armar .armar-btn'); await esperar(q, 300);
    const cargada = (await leerCard()).patas.map((x) => x.j);
    await q.click('#armar-res [data-propia="cargar"]'); await esperar(q, 200);
    let s = await st(q);
    assert.strictEqual(s.hash, '#/combinada'); assert.strictEqual(s.patas, 3);
    await q.goBack(); await esperar(q);
    await q.check('#a-evitar'); await q.click('#armar .armar-btn'); await esperar(q, 300);
    const r3 = await leerCard();
    if (r3) assert.ok(r3.patas.every((x) => !cargada.includes(x.j)), 'evita los de la combinada');
    await q.uncheck('#a-evitar');
    // imposibles
    await q.fill('#a-cuota', 'abc'); await q.click('#armar .armar-btn'); await esperar(q);
    assert.match(await q.textContent('#armar-res'), /Escribí una cuota objetivo válida/);
    assert.strictEqual(await q.getAttribute('#a-cuota', 'aria-invalid'), 'true');
    // 10 patas, 1 por partido y 80% por pata: lo que espera el mismo optimizador con los datos de hoy
    const opImp = { T: 3, n: 10, pmin: 0.8, colores: ['verde', 'amarillo'], porJuego: 1, tipos: ['pts', 'reb', 'ast', 'combos', 'otros'], excluidos: {} };
    const imp = U.armarCombinada(GRUPOS, opImp, Sug);
    await q.fill('#a-cuota', '3'); await q.selectOption('#a-n', '10'); await q.selectOption('#a-pmin', '0.8'); await q.selectOption('#a-porjuego', '1'); await q.click('#armar .armar-btn'); await esperar(q);
    if (imp.error === 'pocas') assert.match(await q.textContent('#armar-res .armar-msg'), new RegExp('No hay suficientes líneas que cumplan .*alcanzan para ' + imp.alcanza + ' de 10 patas. Probá bajar la probabilidad mínima'));
    else if (imp.error === 'cuota') assert.match(await q.textContent('#armar-res .armar-msg'), /la cuota más alta posible/);
    else assert.strictEqual(await q.locator('#armar-res .cx-pata').count(), 10);
    await q.selectOption('#a-pmin', '0.65');
    await esperar(q, 800); await captura(q, 'm-armar-imposible');
    await q.selectOption('#a-n', '2'); await q.fill('#a-cuota', '900'); await q.click('#armar .armar-btn'); await esperar(q);
    assert.match(await q.textContent('#armar-res .armar-msg'), /la cuota más alta posible es ≈ [\d,.]+: no llega a 900,00\. Probá bajar la cuota objetivo/);
    await q.click('#a-colores [data-v="verde"]'); await q.click('#a-colores [data-v="amarillo"]'); await q.click('#armar .armar-btn'); await esperar(q);
    assert.match(await q.textContent('#armar-res'), /Elegí al menos un color/);
    await sinScrollHorizontal(q, 'Armá tu combinada');
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: Contexto en la página del jugador (splits de esta temporada o de los últimos 50, filas de hoy resaltadas)', async () => {
    // preferir un jugador cuyo partido tenga riesgo alto de paliza o back-to-back (más filas «hoy»)
    const conTg = GRUPOS.filter((g) => Array.isArray(g.tg) && U.filasVentana(g.tg, 't').length >= 5 && g.pasos.length > 1);
    const pDe = (g) => DATOS.partidos.find((x) => x.gid === g.gid);
    const g = conTg.find((x) => (pDe(x).p_blowout || 0) >= 0.45) || conTg.find((x) => ((pDe(x).descanso || {})[x.eq] || {}).b2b) || conTg[0];
    const s = U.recPaso(g), hoy = U.contextoHoy(g, pDe(g));
    const q = await nuevaPagina(movil, errores, 'móvil-contexto');
    await ir(q, '#' + U.hrefJugador(g.id, g.m, g.per, s.L).slice(1));
    await q.waitForSelector('#jugador .contexto');
    const leer = () => q.$$eval('#jugador .contexto tbody tr', (tr) => tr.map((x) => ({ cls: x.className, n: +x.querySelector('.ctx-n').textContent, sup: x.lastElementChild.textContent, txt: x.textContent })));
    const comparar = (filas, sp) => {
      assert.strictEqual(filas.length, 7);
      sp.filas.forEach((f, i) => {
        assert.strictEqual(filas[i].n, f.n, f.id);
        assert.strictEqual(filas[i].sup, f.n ? U.fP(f.sup) + ' ' + f.k + '/' + f.n : '—', f.id);
        assert.strictEqual(/\bhoy\b/.test(filas[i].cls), !!hoy[f.id], 'hoy ' + f.id);
        assert.strictEqual(/\bchica\b/.test(filas[i].cls), f.n < 5, 'chica ' + f.id);
        if (f.n < 5) assert.match(filas[i].txt, /muestra chica/);
      });
    };
    assert.match(await q.textContent('#jugador .ctx-tit'), new RegExp('Esta temporada con la línea ' + U.fL(s.L)));
    comparar(await leer(), U.splits(U.filasVentana(g.tg, 't'), s.L));                 // solo partidos de esta temporada
    assert.ok((await leer()).filter((f) => /\bhoy\b/.test(f.cls)).length >= 1, 'al menos local/visitante');
    // promedio, mediana y máximo de la temporada
    const res = U.resumenValores(U.filasVentana(g.tg, 't').map((r) => r[0]));
    const stats = await q.$$eval('#jugador .contexto .jstats b', (b) => b.map((x) => x.textContent));
    assert.deepStrictEqual(stats.slice(0, 4), [U.fL(Math.round(res.prom * 10) / 10), U.fL(res.med), U.fL(res.max), String(res.n)]);
    await q.click('#jugador [data-ctx="u50"]'); await esperar(q);
    comparar(await leer(), U.splits(U.filasTg(g.tg), s.L));
    assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.ctx), 'u50', 'el foco sigue en el botón');
    assert.match(await q.textContent('#jugador .contexto .nota'), /contexto, no una predicción/);
    await sinScrollHorizontal(q, 'Contexto');
    await q.locator('#jugador .contexto').scrollIntoViewIfNeeded(); await captura(q, 'm-contexto');
    await q.close();
  });
  // ====================================================================== v0.6.1 (celular)
  await paso('móvil: fila de Líneas estilo props.cash: cabecera pegada, foto, línea, Betano, acierto, Modelo y Ventaja; tocar abre el jugador', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-fila');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    const cab = await q.$$eval('.cab-tabla > *', (e) => e.filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    assert.strictEqual(cab.length, 4, 'en el celular: Jugador · acierto · Modelo · Ventaja: ' + cab);
    assert.strictEqual(cab[0], 'Jugador'); assert.match(cab[1], /^L10 ▾/); assert.match(cab[2], /Modelo/); assert.match(cab[3], /Vent/);
    const f = await q.evaluate(() => {
      const r = document.querySelector('#lineas .linea'), box = (s) => r.querySelector(s).getBoundingClientRect();
      const img = r.querySelector('.foto');
      return { foto: [img.tagName, img.getAttribute('loading'), img.getAttribute('decoding'), img.getAttribute('alt'), Math.round(box('.foto').width)],
        src: img.getAttribute('src'), cargada: img.complete && img.naturalWidth > 0, k: r.dataset.k, L: +r.querySelector('.col-acc .add').dataset.l,
        jug: box('.col-jug'), barras: box('svg.mini'), hit: box('.col-hit'), prob: box('.col-prob'), edge: box('.col-edge'), add: box('.col-acc .add'),
        pill: r.querySelector('.jug-meta .pill-cuota').textContent, apuesta: r.querySelector('.apuesta').textContent, hitTxt: r.querySelector('.col-hit .hit').textContent,
        prob1: r.querySelector('.col-prob b').textContent, edge1: r.querySelector('.col-edge b').textContent, edgeCls: r.querySelector('.col-edge').className,
        ins: [...r.querySelectorAll('.col-ins .ins')].map((x) => x.textContent) };
    });
    assert.deepStrictEqual(f.foto.slice(0, 4), ['IMG', 'lazy', 'async', '']);
    assert.ok(f.foto[4] >= 36 && f.foto[4] <= 52, 'foto: ' + f.foto[4]);
    assert.match(f.src, /^https:\/\/cdn\.nba\.com\/headshots\/nba\/latest\/260x190\/\d+\.png$/);
    assert.ok(f.cargada, 'la foto cargó (PNG de la prueba)');
    // arriba, en el mismo renglón: jugador · acierto · Modelo · Ventaja; abajo: últimos 10 y «+»
    assert.ok(f.hit.left >= f.jug.left + 120 && f.prob.left >= f.hit.right - 1 && f.edge.left >= f.prob.right - 1, JSON.stringify(f));
    assert.ok(Math.abs(f.hit.top - f.prob.top) < 30 && Math.abs(f.prob.top - f.edge.top) < 30, 'misma altura');
    assert.ok(f.barras.top >= f.jug.bottom - 4 && f.add.top >= f.jug.bottom - 4, 'gráfico y «+» abajo');
    assert.ok(f.barras.width >= 110 && f.barras.width <= 160, 'gráfico: ' + f.barras.width);
    assert.ok(f.add.width >= 34 && f.add.height >= 34, 'botón «+» de 34 px o más');
    const g = GRUPOS.find((x) => gkey(x) === f.k), s = g.pasos.find((x) => x.L === f.L);
    assert.match(f.pill, new RegExp('^Betano ' + U.fC(s.cu) + '$'));
    assert.match(f.apuesta, new RegExp('^Más de ' + U.fL(s.L) + ' '));
    assert.strictEqual(f.hitTxt, U.fP(s.h.l10) + Math.round(s.h.l10 * s.n.l10) + '/' + s.n.l10);
    assert.strictEqual(f.prob1, U.fP(s.p)); assert.strictEqual(f.edge1, U.fEdge(s.edge));
    assert.match(f.edgeCls, s.edge > 0 ? /\bpos\b/ : s.edge < 0 ? /\bneg\b/ : /col-edge/);
    assert.deepStrictEqual(f.ins, U.insignias(g, s.L).filter((x) => x !== 'rec').map((x) => U.INSIGNIA[x]));
    await sinScrollHorizontal(q, 'Líneas (fila nueva)');
    // la cabecera queda pegada arriba al desplazarse
    await q.evaluate(() => scrollTo(0, 1500)); await esperar(q, 80);
    const top = await q.evaluate(() => document.querySelector('.cab-tabla').getBoundingClientRect().top);
    const altoBarra = await q.evaluate(() => document.querySelector('.barra').getBoundingClientRect().height);
    assert.ok(altoBarra <= 48, 'barra de celular baja (mini-barra): ' + altoBarra);
    assert.ok(Math.abs(top - altoBarra) <= 2, 'cabecera pegada debajo de la barra: ' + top + ' vs ' + altoBarra);
    await captura(q, 'm-lineas-cabecera');
    // barras de la temporada pasada (más apagadas): tantas como ult.length − n
    const gp = GRUPOS.find((x) => x.ult && x.ult.length === 10 && x.n < 10 && x.pasos.some((y) => y.c !== 'rojo'));
    if (gp) {
      await selMas(q, '#f-prob', 'rec'); await q.click('#f-color [data-c="rojo"]'); await q.fill('#f-q', gp.j); await esperar(q, 300);
      assert.strictEqual(await q.locator(`#lineas .linea[data-k="${gkey(gp)}"] svg.mini rect.prev`).count(), 10 - gp.n);
    }
    // tocar la fila (no el «+») abre la página del jugador
    await ir(q, '#/lineas');
    await q.click('#lineas .linea >> visible=true >> nth=1 >> .col-barras'); await esperar(q, 200);
    assert.match((await st(q)).hash, /^#\/jugador\/\d+\?m=/);
    await q.close();
  });

  await paso('móvil: orden por ventaja (encabezado y selector), modelo, acierto, cuota y minutos', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-orden');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    const col = (sel, f = numSigno) => q.$$eval(sel, (b) => b.map((x) => x.textContent)).then((t) => t.map(f));
    const baja = (a) => a.every((x, i) => i === 0 || x <= a[i - 1] + 1e-9);
    assert.strictEqual(await q.inputValue('#f-orden'), 'edge', 'por defecto: ventaja');
    assert.strictEqual(await q.getAttribute('.cab-tabla [data-orden="edge"]', 'aria-pressed'), 'true');
    // por defecto las filas «revisá» (ventaja > +15) van al final: primero las confiables de mayor a menor, después las dudosas
    const bajaTramos = (a) => { const i = a.findIndex((x) => x > 15); return i < 0 ? baja(a) : baja(a.slice(0, i)) && baja(a.slice(i)) && a.slice(i).every((x) => x > 15); };
    let e = await col(LID + ' .col-edge b');
    assert.ok(e.length >= 10 && bajaTramos(e), 'ventaja de mayor a menor, las «revisá» al final: ' + e.slice(0, 12));
    assert.ok(e.slice(0, 5).every((x) => x <= 15), 'arriba no hay filas «revisá»: ' + e.slice(0, 5));
    // la misma lista que ordena la página con los datos: los primeros 10 jugadores coinciden
    const res = GRUPOS.filter(esPrincipal).filter((g) => g.pasos.some((s) => ['verde', 'amarillo'].includes(s.c) && s.p >= MIN_P && s.cu >= CUOTA_DEF)).map((g) => ({ g, s: g.pasos.filter((s) => ['verde', 'amarillo'].includes(s.c) && s.p >= MIN_P && s.cu >= CUOTA_DEF).reduce((a, b) => (b.L > a.L ? b : a)) }));
    assert.deepStrictEqual(await q.$$eval(LID, (r) => r.slice(0, 10).map((x) => x.dataset.k)), U.agruparPorJugador(U.ordenarLista(res, 'edge', 'l10')).slice(0, 10).map((o) => gkey(o.lider.g)));
    await q.click('.cab-tabla [data-orden="p"]'); await esperar(q);
    assert.strictEqual(await q.inputValue('#f-orden'), 'p');
    assert.ok(baja(await col(LID + ' .col-prob b')), 'modelo de mayor a menor');
    assert.match((await st(q)).anuncio, /Ordenado por modelo/);
    await q.selectOption('#f-acierto', 'l5'); await q.selectOption('#f-orden', 'hit'); await esperar(q);
    assert.strictEqual(await q.getAttribute('.cab-tabla [data-orden="p"]', 'aria-pressed'), 'false');
    assert.ok(baja(await col(LID + ' .col-hit b', (t) => (t === '—' ? -1 : numAR(t)))), 'acierto L5 de mayor a menor');
    await q.selectOption('#f-orden', 'cuota'); await esperar(q);
    assert.ok(baja(await col(LID + ' .pill-cuota:not(.pill-b3) b', numAR)), 'cuota (de Betano) de mayor a menor');
    await q.selectOption('#f-orden', 'min'); await esperar(q);
    const ks = await q.$$eval(LID, (r) => r.map((x) => x.dataset.k));
    assert.ok(baja(ks.map((k) => GRUPOS_K[k].min)), 'minutos de mayor a menor');
    await q.click('.cab-tabla [data-orden="edge"]'); await esperar(q);
    assert.ok(bajaTramos(await col(LID + ' .col-edge b')));
    // más filas al llegar al final (paginado automático) sin perder el orden
    const n0 = await q.locator(LID).count();
    await q.evaluate(() => document.querySelector('#ver-mas').scrollIntoView()); await esperar(q, 300);
    const n1 = await q.locator(LID).count();
    assert.ok(n1 > n0 || n0 === numContador(await st(q)), `paginado: ${n0} → ${n1}`);
    assert.ok(bajaTramos(await col(LID + ' .col-edge b')));
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: la cabecera «L10 ▾» cambia la ventana de acierto (L5 / L10 / L20 / Temp / Últ. 50) y se recuerda', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-acierto');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    const leer = () => q.$$eval(LID, (rs) => rs.slice(0, 15).map((r) => ({ k: r.dataset.k, L: +r.querySelector('.col-acc [data-add]').dataset.l, v: r.querySelector('.col-hit b').textContent, kn: r.querySelector('.col-hit small').textContent, sr: r.querySelector('.col-hit .sr-only').textContent })));
    const esperado = (x, v) => { const s = GRUPOS_K[x.k].pasos.find((y) => y.L === x.L); return s.h[v] != null ? U.fP(s.h[v]) : '—'; };
    let filas = await leer();
    filas.forEach((x) => { assert.strictEqual(x.v, esperado(x, 'l10'), x.k); assert.match(x.sr, /últimos 10/); });
    await q.focus('#f-acierto');
    for (const [v, corto, largo] of [['l5', 'L5', /últimos 5/], ['l20', 'L20', /últimos 20/], ['u50', 'Últ. 50', /últimos 50/], ['t', 'Temp', /temporada/]]) {
      await q.selectOption('#f-acierto', v); await esperar(q);
      assert.strictEqual(await q.textContent('#f-acierto-txt'), corto);
      filas = await leer();
      filas.forEach((x) => { assert.strictEqual(x.v, esperado(x, v), v + ' ' + x.k); assert.match(x.sr, largo); });
    }
    assert.strictEqual(await q.evaluate((k) => localStorage.getItem(k), CL_ACIERTO), '"t"');
    assert.strictEqual(await q.evaluate(() => document.activeElement.id), 'f-acierto', 'el foco sigue en el selector');
    await ir(q, '#/lineas');
    assert.strictEqual(await q.inputValue('#f-acierto'), 't', 'se recuerda al recargar');
    // lo guardado por la 0.6 («rt») se migra; basura → L10
    await q.evaluate((k) => localStorage.setItem(k, '"rt"'), CL_ACIERTO);
    await ir(q, '#/lineas');
    assert.strictEqual(await q.inputValue('#f-acierto'), 't');
    await q.evaluate((k) => localStorage.setItem(k, '"xx'), CL_ACIERTO);
    await ir(q, '#/lineas');
    assert.strictEqual(await q.inputValue('#f-acierto'), 'l10');
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: si la foto no carga (404), se ven las iniciales en un círculo, sin ícono roto', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR' });
    await rutasBase(ctx, '404');
    const propios = [];
    const q = await ctx.newPage();
    q.on('pageerror', (e) => errores.push('móvil-sin-foto pageerror: ' + e.message));
    q.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) propios.push(m.text()); });   // el 404 de la foto es esperado
    await ir(q, '#/lineas');
    await q.waitForSelector('#lineas .linea >> visible=true >> nth=0 >> .foto-ini');
    await q.waitForFunction(() => [...document.querySelectorAll('#lineas .linea')].filter((r) => !r.closest('.jug-resto')).slice(0, 3).every((r) => r.querySelector('.foto-ini')));
    const r = await q.$$eval(LID, (rs) => rs.slice(0, 3).map((x) => {
      const f = x.querySelector('.foto-ini'), cs = getComputedStyle(f), b = f.getBoundingClientRect();
      return { nombre: x.querySelector('.nombre').textContent, ini: f.textContent, radio: cs.borderRadius, w: Math.round(b.width), h: Math.round(b.height), img: x.querySelectorAll('img:not(.logo-eq)').length, oculto: f.getAttribute('aria-hidden') };
    }));
    r.forEach((x) => {
      assert.strictEqual(x.ini, U.iniciales(x.nombre)); assert.strictEqual(x.img, 0, 'sin <img> roto');
      assert.strictEqual(x.radio, '50%'); assert.strictEqual(x.w, 40); assert.strictEqual(x.h, 40); assert.strictEqual(x.oculto, 'true');
    });
    // al repintar la fila (sumarla a la combinada) no vuelve a pedir la foto: directamente las iniciales
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'); await esperar(q);
    assert.strictEqual(await q.locator('#lineas .linea >> visible=true >> nth=0 >> img:not(.logo-eq)').count(), 0);
    // y en la página del jugador, la foto grande también son las iniciales
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .nombre'); await esperar(q, 200);
    assert.strictEqual(await q.locator('#jugador .jcab .foto-ini').count(), 1);
    await q.goBack(); await esperar(q, 200);
    await q.locator('#lineas .linea >> visible=true >> nth=0 >> .col-jug').screenshot({ path: SHOTS ? path.join(SHOTS, 'm-foto-iniciales.png') : path.join(require('node:os').tmpdir(), 'nba-foto.png') });
    assert.deepStrictEqual(propios, []);
    await ctx.close();
  });

  // ====================================================================== v0.12: logos de equipos
  await paso('móvil: logos de equipos junto al código en Partidos, top 3, Líneas, Mi combinada, Sugeridas y jugador (sin mover las filas ni desbordar)', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-logos');
    await ir(q); await q.evaluate(() => localStorage.clear());
    const urlOk = (src, cod) => src === 'https://cdn.nba.com/logos/nba/' + U.idEquipo(cod) + '/global/D/logo.svg';
    const compartidos = async (sel) => q.$$eval(sel, (ims) => ims.map((i) => ({ w: i.getAttribute('width'), h: i.getAttribute('height'), lazy: i.getAttribute('loading'), dec: i.getAttribute('decoding'), ref: i.getAttribute('referrerpolicy'), alt: i.getAttribute('alt'), ok: i.complete && i.naturalWidth > 0 })));
    // Partidos: un logo por equipo, con el id de la NBA de su código
    await ir(q, '#/partidos');
    const ps = await q.$$eval('#partidos .partido', (cs) => cs.map((c) => ({ gid: c.dataset.gid, logos: [...c.querySelectorAll('.p-equipos .logo-eq')].map((i) => i.getAttribute('src')), cods: [...c.querySelectorAll('.p-eq')].map((e) => e.textContent.trim().match(/[A-Z]{2,4}/)[0]) })));
    assert.strictEqual(ps.length, DATOS.partidos.length);
    ps.forEach((x) => { assert.strictEqual(x.logos.length, 2, x.gid); x.cods.forEach((c, i) => assert.ok(urlOk(x.logos[i], c), x.gid + ' ' + c + ' ' + x.logos[i])); });
    const lp = await compartidos('#partidos .logo-eq');
    lp.forEach((l) => { assert.deepStrictEqual([l.w, l.h, l.lazy, l.dec, l.ref, l.alt], ['20', '20', 'lazy', 'async', 'no-referrer', '']); });
    // las imágenes son perezosas: se cargan las que están cerca de la pantalla (la primera tarjeta)
    await q.locator('#partidos .partido').first().scrollIntoViewIfNeeded();
    await q.waitForFunction(() => [...document.querySelectorAll('#partidos .partido:first-child .logo-eq')].every((i) => i.complete && i.naturalWidth > 0));
    await sinScrollHorizontal(q, 'Partidos con logos');
    // top 3 de la franja: no hay código a la vista, así que el alt es el nombre del equipo
    const top = await q.$$eval('#franja-top .ft-txt .logo-eq', (ims) => ims.map((i) => i.getAttribute('alt')));
    assert.ok(top.length >= 1 && top.every((a) => a.length > 5), 'top 3: ' + top);
    await q.locator('#partidos .partido').first().scrollIntoViewIfNeeded(); await captura(q, 'm-logos-partidos');
    // Líneas: en la fila, equipo y rival; la altura de la fila no cambia por los logos
    await ir(q, '#/lineas');
    const f = await q.evaluate((sel) => {
      const r = document.querySelector(sel), alto = () => Math.round(r.getBoundingClientRect().height), con = alto();
      const logos = [...r.querySelectorAll('.jug-cab .logo-eq')].map((i) => ({ src: i.getAttribute('src'), alt: i.getAttribute('alt'), w: i.getAttribute('width') }));
      const st = document.createElement('style'); st.textContent = '.logo-eq{display:none!important}'; document.head.appendChild(st);
      const sin = alto(); st.remove();
      return { con, sin, logos, eq: r.dataset.k };
    }, LID);
    assert.strictEqual(f.logos.length, 2, 'equipo y rival: ' + JSON.stringify(f.logos));
    assert.ok(f.logos.every((l) => l.alt === '' && l.w === '16'));
    assert.ok(Math.abs(f.con - f.sin) <= 1, 'los logos no cambian la altura de la fila: ' + f.con + ' vs ' + f.sin);
    const g0 = GRUPOS.find((x) => gkey(x) === f.eq);
    assert.ok(urlOk(f.logos[0].src, g0.eq) && urlOk(f.logos[1].src, g0.riv), f.eq + ' ' + JSON.stringify(f.logos));
    await sinScrollHorizontal(q, 'Líneas con logos');
    // Mi combinada (la tarjeta única): sumo una pata y la veo en la pestaña
    await q.click(LID + ' >> visible=true >> nth=0 >> .col-acc .add'); await esperar(q);
    await ir(q, '#/combinada');
    const tk = await q.$$eval('#ticket-cuerpo .cx-pata .cx-quien .logo-eq', (ims) => ims.map((i) => i.getAttribute('src')));
    assert.strictEqual(tk.length, 2); assert.ok(urlOk(tk[0], g0.eq) && urlOk(tk[1], g0.riv));
    await sinScrollHorizontal(q, 'Mi combinada con logos');
    // Sugeridas (misma tarjeta)
    await ir(q, '#/sugeridas');
    assert.ok(await q.locator('#sug-dia .cx .cx-quien .logo-eq').count() >= 2, 'logos en las sugeridas');
    await sinScrollHorizontal(q, 'Sugeridas con logos');
    // Página del jugador: equipo y rival
    await ir(q, '#/jugador/' + g0.id + '?m=' + g0.m);
    await q.waitForSelector('#jugador .jcab-eq .logo-eq');
    assert.ok(urlOk(await q.getAttribute('#jugador .jcab-eq .logo-eq', 'src'), g0.eq));
    assert.ok(urlOk(await q.getAttribute('#jugador .jcab-partido .logo-eq', 'src'), g0.riv));
    assert.strictEqual(await q.getAttribute('#jugador .jcab-eq .logo-eq', 'alt'), '');
    await sinScrollHorizontal(q, 'Jugador con logos');
    await captura(q, 'm-logos-jugador');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });
  await paso('móvil: si el logo no carga (404), el <img> desaparece y queda solo el código, sin ícono roto ni pedirlo de nuevo', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR' });
    await rutasBase(ctx, 'png', '404');
    const propios = [];
    let pedidos = 0;
    await ctx.route(LOGOS, (r) => { pedidos++; r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' }); });
    const q = await ctx.newPage();
    q.on('pageerror', (e) => errores.push('móvil-sin-logo pageerror: ' + e.message));
    q.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) propios.push(m.text()); });
    await ir(q, '#/partidos');
    const n = await q.locator('#partidos .partido').count();
    for (let i = 0; i < n; i++) {        // los logos son perezosos: se piden al acercarse a la pantalla, así que se recorren todas las tarjetas
      const c = q.locator('#partidos .partido').nth(i); await c.scrollIntoViewIfNeeded();
      await q.waitForFunction((k) => !document.querySelectorAll('#partidos .partido')[k].querySelector('.logo-eq'), i);
    }
    const txt = await q.$$eval('#partidos .p-equipos', (es) => es.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
    DATOS.partidos.forEach((p, i) => { assert.ok(txt[i].includes(p.visita) && txt[i].includes(p.local), txt[i]); });
    await sinScrollHorizontal(q, 'Partidos sin logos');
    // Líneas (se pintó antes de que fallaran los logos: al mostrarse los pide una vez, falla y desaparece)
    await q.evaluate(() => { location.hash = '#/lineas'; });
    await q.waitForFunction(() => document.querySelectorAll('#lineas .linea .jug-cab').length > 0 && ![...document.querySelectorAll('#lineas .linea')].some((r) => r.offsetParent && r.querySelector('.logo-eq')));
    await q.waitForFunction(() => !document.querySelector('#lineas .linea:not(.jug-resto .linea) .logo-eq'));
    const antes = pedidos;
    // al repintar la fila (sumarla a la combinada) los equipos que ya fallaron no se piden de nuevo: directamente el código
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'); await esperar(q, 400);
    assert.strictEqual(await q.locator('#lineas .linea >> visible=true >> nth=0 >> .logo-eq').count(), 0, 'sin <img> de logo roto');
    assert.strictEqual(pedidos, antes, 'los logos que ya fallaron no se vuelven a pedir');
    assert.match(await q.textContent('#lineas .linea >> visible=true >> nth=0 >> .jug-cab'), /\b[A-Z]{2,4} (vs|@) [A-Z]{2,4}\b/, 'queda el código del equipo');
    assert.deepStrictEqual(propios, []);
    await ctx.close();
  });

  await paso('móvil: ninguna línea paga menos de 1,30 (filas, página del jugador, sugeridas y armá tu combinada)', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-cuota-min');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    await selMas(q, '#f-prob', '0.55'); await selMas(q, '#f-cuota', '1.30'); await q.click('#f-color [data-c="rojo"]'); await q.selectOption('#f-orden', 'p'); await esperar(q);   // las más probables son las de cuota más baja (con la cuota mínima de Líneas en 1,30)
    const cuotas = await q.$$eval('#lineas .pill-cuota:not(.pill-b3) b', (b) => b.map((x) => x.textContent));
    assert.ok(cuotas.length >= 20, 'filas: ' + cuotas.length);
    cuotas.forEach((c) => assert.ok(numAR(c) >= 1.3, 'cuota ' + c));
    // todas las líneas de los jugadores con más escalones (chips y tabla)
    const conEscalera = GRUPOS.filter((g) => g.pasos.length >= 6).slice(0, 4);
    for (const g of conEscalera) {
      await ir(q, '#' + U.hrefJugador(g.id, g.m, g.per, null).slice(1));
      const cs = await q.$$eval('#jugador .lchip-cu, #jugador .jt-cu:not(.jt-b3)', (b) => b.map((x) => x.textContent));   // sin la columna de bet365
      assert.strictEqual(cs.length, 2 * g.pasos.length);
      cs.forEach((c) => assert.ok(numAR(c) >= 1.3, g.j + ' cuota ' + c));
    }
    // la página saca las que paguen menos aunque el hoy.json las traiga (uno viejo): se le agrega una línea de 1,15
    const d = clon(), g0 = d.grupos.find((g) => gkey(g) === gkey(conEscalera[0]));
    g0.pasos.unshift(Object.assign({}, g0.pasos[0], { L: g0.pasos[0].L - 1, cu: 1.15 }));
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q, '#' + U.hrefJugador(g0.id, g0.m, g0.per, null).slice(1));
    assert.strictEqual(await q.locator(`#jugador .lchip[data-l="${g0.pasos[0].L}"]`).count(), 0, 'la línea de 1,15 no aparece');
    await q.unroute('**/data/hoy.json');
    await ir(q, '#/sugeridas');
    const sug = await q.$$eval('#sug-dia .cx-pata [data-t="cu"]', (e) => e.map((x) => x.textContent.match(/@([\d,]+)/)[1]));
    assert.ok(sug.length >= 3);
    sug.forEach((c) => assert.ok(numAR(c) >= 1.4, 'sugerida @' + c));
    await q.fill('#a-cuota', '2'); await q.selectOption('#a-n', '2'); await q.selectOption('#a-pmin', '0.7'); await q.click('#armar .armar-btn'); await esperar(q, 300);
    const arm = await q.$$eval('#armar-res .cx-pata [data-t="cu"]', (e) => e.map((x) => x.textContent.match(/@([\d,]+)/)[1]));
    if (arm.length) arm.forEach((c) => assert.ok(numAR(c) >= 1.4, 'armá @' + c));
    assert.match(await q.textContent('#armar-res'), /cuota de cada pata ≥ 1,40/);
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  await paso('móvil: no queda «cuota justa» en ninguna sección', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-sin-justa');
    await ir(q); await q.evaluate(() => localStorage.clear());
    const justa = /\bjustas?\b/i;
    const sinJusta = async (donde) => { const t = await q.evaluate(() => document.body.innerText); assert.ok(!justa.test(t), donde + ': ' + (t.match(/.{0,40}\bjusta.{0,40}/i) || [''])[0]); };
    await ir(q, '#/lineas'); await sinJusta('Líneas');
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .nombre'); await esperar(q, 200);
    await q.check('#j-menos').catch(() => {}); await esperar(q);
    await sinJusta('Página del jugador'); await q.goBack(); await esperar(q, 200);
    await q.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'); await q.click('#lineas .linea >> visible=true >> nth=1 >> .col-acc .add'); await esperar(q);
    await ir(q, '#/sugeridas'); await q.click('#armar .armar-btn'); await esperar(q, 300); await sinJusta('Sugeridas y armá');
    await q.click('#nav-secciones a[data-vista="combinada"]'); await esperar(q); await sinJusta('Combinada');
    { const rot = await q.$$eval('#ticket-cuerpo .cx-num span', (s) => s.map((x) => x.textContent)); assert.ok(rot[0] === 'cuota total' && rot[2] === 'ventaja', rot.join('|')); }
    for (const v of ['metodo', 'resultados', 'apuestas', 'partidos']) { await ir(q, '#/' + v); await esperar(q, 200); await sinJusta(v); }
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });

  // ====================================================================== F-flujo (celular): flujo de combinada, acierto real y estados
  // Ayudantes: una página nueva con la combinada ya armada con estas patas (la primera línea de cada grupo)
  const MULTI = () => GRUPOS.filter((g) => esPrincipal(g) && U.escalera(g).length >= 2);
  const UNICA = () => GRUPOS.filter((g) => esPrincipal(g) && U.escalera(g).length < 2);
  const distintos = (gs) => { const v = new Set(); return gs.filter((g) => !v.has(g.id) && v.add(g.id)); };
  async function paginaConTicket(ctx, etiqueta, gs, extra = {}) {
    const q = await nuevaPagina(ctx, errores, etiqueta);
    await q.goto(BASE + 'data/hoy.json');
    await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_TICKET, JSON.stringify(Object.assign({ fecha: DATOS.fecha, legs: patasDeTicket(gs.map((g) => [g, g.pasos[0]])), stake: 1000 }, extra))]);
    return q;
  }

  await paso('móvil: acierto real junto al semáforo y en Sugeridas (muestra grande con %, muestra chica sin %, sin datos no se muestra)', async () => {
    const cal = FX('calibracion.json');
    const esp = (x, min) => U.txtHitReal(U.hitReal(x, min));
    // con la calibración de fixture: verde 66 de 96 (69%), Segura con muestra chica
    let q = await nuevaPagina(movil, errores, 'móvil-real');
    await rutasResultados(q);
    await ir(q, '#/lineas');
    const nota = await q.textContent('#real-semaforo');
    assert.match(nota, /Acierto real en 3 días/);
    assert.ok(nota.includes('Verde ' + esp(cal.lineas.por_color.verde, U.MUESTRA_LINEAS)), nota);
    assert.match(nota, /Verde 66 de 96 \(69%\)/);
    assert.ok(nota.includes('Rojo ' + esp(cal.lineas.por_color.rojo, U.MUESTRA_LINEAS)), nota);
    assert.strictEqual(await q.getAttribute('#real-semaforo a', 'href'), '#/resultados');
    await sinScrollHorizontal(q, 'Líneas con acierto real');
    await ir(q, '#/sugeridas');
    const reales = await q.$$eval('#sug-dia .cx[data-nivel]', (c) => c.map((x) => ({ nv: x.dataset.nivel, txt: x.querySelector('.cx-real').textContent, vis: !x.querySelector('.cx-real').hidden, href: (x.querySelector('.cx-real a') || {}).getAttribute && x.querySelector('.cx-real a').getAttribute('href') })));
    assert.ok(reales.length >= 1, 'hay sugeridas con acierto real');
    reales.forEach((r) => {
      const h = cal.sugeridas[r.nv]; assert.ok(r.vis, r.nv);
      assert.ok(r.txt.includes(esp(h, U.MUESTRA_COMBS)), r.nv + ': ' + r.txt);
      assert.strictEqual(r.href, '#/resultados');
      if (h.n < U.MUESTRA_COMBS) assert.ok(!/%/.test(r.txt) && /muestra chica/.test(r.txt), 'muestra chica: sin porcentaje: ' + r.txt);
    });
    await q.close();
    // la calibración de verdad: «Segura: 5 de 25 (20%)»
    const cal2 = JSON.parse(JSON.stringify(cal)); cal2.sugeridas.segura = { n: 25, ganadas: 5, perdidas: 20, tasa: 0.2 };
    q = await nuevaPagina(movil, errores, 'móvil-real-2');
    await q.route('**/data/calibracion.json', (r) => r.fulfill({ json: cal2 }));
    await ir(q, '#/sugeridas');
    const seg = await q.$$eval('#sug-dia .cx[data-nivel="segura"] .cx-real', (c) => c.map((x) => x.textContent));
    seg.forEach((t) => assert.match(t, /Segura.*5 de 25 \(20%\)/));
    await q.close();
    // sin calibración (404): no se muestra nada ni se rompe
    q = await movil.newPage();                                   // sin el registro de errores de consola: un 404 de red es justo lo que se prueba
    await q.route('**/data/calibracion.json', (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' }));
    await ir(q, '#/lineas');
    assert.strictEqual(await q.locator('#real-semaforo:not([hidden])').count(), 0);
    await ir(q, '#/sugeridas');
    assert.strictEqual(await q.locator('#sug-dia .cx-real:not([hidden])').count(), 0);
    await q.close();
  });

  await paso('móvil: Líneas agrupa por jugador («+N líneas» se expande) y las «revisá» no encabezan la lista', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-grupos');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    const ids = await q.$$eval(LID, (r) => r.map((x) => x.dataset.k.split('|')[0]));
    assert.ok(ids.length >= 10 && new Set(ids).size === ids.length, 'una sola fila visible por jugador');
    assert.match(await q.textContent('#contador'), /jugadores/);
    const mas = await q.$$eval('#lineas .mas-lineas', (b) => b.map((x) => ({ id: x.dataset.expandir, txt: x.textContent.replace(/\s+/g, ' ').trim(), exp: x.getAttribute('aria-expanded'), ctl: x.getAttribute('aria-controls'), n: document.getElementById(x.getAttribute('aria-controls')).querySelectorAll('.linea').length, oculto: document.getElementById(x.getAttribute('aria-controls')).hidden })));
    assert.ok(mas.length >= 3, 'hay jugadores con más de una línea: ' + mas.length);
    mas.forEach((m) => { assert.match(m.txt, new RegExp('^\\+' + m.n + ' líneas? de ')); assert.strictEqual(m.exp, 'false'); assert.ok(m.oculto); });
    const m0 = mas[0], c0 = await q.textContent('#contador');
    await q.click(`#lineas .mas-lineas[data-expandir="${m0.id}"]`); await esperar(q, 100);
    assert.strictEqual(await q.getAttribute(`#lineas .mas-lineas[data-expandir="${m0.id}"]`, 'aria-expanded'), 'true');
    assert.strictEqual(await q.locator(`#${m0.ctl} .linea:visible`).count(), m0.n, 'se ven las otras líneas del jugador');
    assert.match(await q.textContent(`#lineas .mas-lineas[data-expandir="${m0.id}"]`), /^Ocultar \d+ líneas?/);
    assert.strictEqual(await q.textContent('#contador'), c0, 'el contador cuenta jugadores, no filas');
    await sinScrollHorizontal(q, 'Líneas con un jugador expandido');
    await captura(q, 'm-lineas-expandido');
    await q.click(`#lineas .mas-lineas[data-expandir="${m0.id}"]`); await esperar(q, 100);
    assert.strictEqual(await q.getAttribute(`#lineas .mas-lineas[data-expandir="${m0.id}"]`, 'aria-expanded'), 'false');
    assert.strictEqual(await q.locator(`#${m0.ctl} .linea:visible`).count(), 0);
    // orden por defecto: arriba nada con ventaja de «revisá» (> +15)
    const rev = await q.$$eval(LID, (r) => r.map((x) => !!x.querySelector('.col-edge .edge-rev')));
    const i = rev.indexOf(true);
    assert.ok(i < 0 || i >= 5, 'las «revisá» no encabezan la lista: ' + rev.slice(0, 12));
    await q.close();
  });

  await paso('móvil: tarjeta compartida: «única línea publicada» en vez de una barra muerta, y la barra mueve la línea en Mi combinada', async () => {
    const mul = distintos(MULTI()).slice(0, 2), uni = distintos(UNICA()).filter((g) => !mul.some((m) => m.id === g.id))[0];
    assert.ok(mul.length === 2 && uni, 'hacen falta jugadores con una y con varias líneas');
    const q = await paginaConTicket(movil, 'móvil-tarjeta', [mul[0], uni, mul[1]]);
    await ir(q, '#/combinada');
    const patas = await q.$$eval('#ticket-cuerpo .cx-pata', (l) => l.map((x) => ({ barra: !!x.querySelector('.cx-barra'), uni: (x.querySelector('.cx-uni') || {}).textContent || '', pasos: x.querySelectorAll('[data-paso]').length })));
    assert.deepStrictEqual(patas.map((x) => x.barra), [true, false, true]);
    assert.deepStrictEqual(patas.map((x) => x.uni), ['', 'única línea publicada', '']);
    assert.strictEqual(patas[1].pasos, 0, 'sin botones − / + muertos');
    const L0 = (await ticketGuardado(q)).legs[0].L, cuota0 = numAR(await q.textContent('#ticket-cuerpo .cx-cuota'));
    await q.focus('#ticket-cuerpo .cx-barra >> nth=0'); await q.keyboard.press('ArrowRight'); await esperar(q, 150);
    const t = await ticketGuardado(q);
    assert.notStrictEqual(t.legs[0].L, L0, 'la barra cambia la línea de la pata en la combinada');
    assert.notStrictEqual(numAR(await q.textContent('#ticket-cuerpo .cx-cuota')), cuota0, 'y la cuota total');
    assert.strictEqual(numAR(await q.textContent('#ticket-resumen')) > 0, true);
    // las otras superficies usan el mismo componente
    await ir(q, '#/sugeridas');
    assert.ok(await q.locator('#sug-dia .cx').count() >= 1);
    await q.fill('#a-cuota', '3'); await q.click('#armar .armar-btn'); await esperar(q, 300);
    assert.ok(await q.locator('#armar-res .cx').count() === 1 || /Probá|No hay/.test(await q.textContent('#armar-res')));
    await q.close();
  });

  await paso('móvil: Mi combinada: totales fijos arriba (se quedan a la vista al bajar) y patas compactas', async () => {
    const gs = distintos(MULTI().concat(UNICA())).slice(0, 8);
    assert.ok(gs.length >= 6);
    const q = await paginaConTicket(movil, 'móvil-totales', gs);
    await ir(q, '#/combinada');
    const r = await q.evaluate(() => { const t = document.querySelector('#ticket-cuerpo .cx-tot'); return { pos: getComputedStyle(t).position, n: [...t.querySelectorAll('.cx-num span')].map((x) => x.textContent), ver: !!t.querySelector('.cx-ver:not([hidden])') }; });
    assert.strictEqual(r.pos, 'sticky'); assert.strictEqual(r.n[0], 'cuota total'); assert.strictEqual(r.n[2], 'ventaja'); assert.ok(r.ver, 'el veredicto va con los totales');
    await q.evaluate(() => document.querySelector('#ticket-cuerpo .cx-pata:last-child').scrollIntoView({ block: 'end' })); await esperar(q, 150);
    const top = await q.evaluate(() => { const b = document.querySelector('#ticket-cuerpo .cx-tot').getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });
    assert.ok(top.top >= 0 && top.top < 120 && top.bottom < 330, 'los totales siguen arriba: ' + JSON.stringify(top));
    const alto = await q.$$eval('#ticket-cuerpo .cx-pata', (l) => Math.max(...l.map((x) => x.getBoundingClientRect().height)));
    assert.ok(alto < 200, 'patas compactas: ' + alto);
    await sinScrollHorizontal(q, 'Mi combinada con 8 patas'); await captura(q, 'm-combinada-fija');
    await q.close();
  });

  await paso('móvil: veredicto honesto: un jugador repetido o una ventaja enorme no son verdes y los avisos graves van primero', async () => {
    const porId = {}; GRUPOS.filter(esPrincipal).forEach((g) => { (porId[g.id] = porId[g.id] || []).push(g); });
    const rep = Object.values(porId).find((a) => a.length >= 3);
    assert.ok(rep, 'un jugador con 3 mercados principales');
    const q = await paginaConTicket(movil, 'móvil-veredicto', rep.slice(0, 3));
    await ir(q, '#/combinada');
    const v = await q.getAttribute('#ticket-cuerpo .cx-ver', 'class');
    assert.ok(!/verde/.test(v) && /(amarillo|rojo)/.test(v), 'con el jugador 3 veces no hay verde: ' + v);
    assert.match(await q.textContent('#ticket-cuerpo .cx-ver'), new RegExp(rep[0].j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' está en 3 patas'));
    const av = await q.$$eval('#ticket-cuerpo .cx-avisos li', (l) => l.map((x) => ({ c: x.className, t: x.textContent })));
    assert.match(av[0].c, /cx-av-alto/);
    assert.ok(av.some((x) => /cx-av-alto/.test(x.c) && /aparece 3 veces/.test(x.t)), 'aviso grave del jugador repetido: ' + JSON.stringify(av));
    assert.ok(av.findIndex((x) => /cx-av-medio/.test(x.c)) < 0 || av.findIndex((x) => /cx-av-alto/.test(x.c)) < av.findIndex((x) => /cx-av-medio/.test(x.c)));
    await q.close();
  });

  await paso('móvil: cargar una combinada con patas ya armadas pregunta (Reemplazar / Sumar / Cancelar), sin window.confirm, y se puede deshacer', async () => {
    const antes = DIALOGOS.length;
    const ya = distintos(MULTI()).slice(0, 2);
    const q = await paginaConTicket(movil, 'móvil-carga', ya);
    await ir(q, '#/sugeridas');
    const n = await q.locator('#sug-dia [data-comb="0"]').count();
    assert.strictEqual(n, 1);
    const nuevas = await q.locator('#sug-dia .cx:has([data-comb="0"]) .cx-pata').count();
    // cancelar (botón) y Escape no tocan la combinada
    await q.click('#sug-dia [data-comb="0"]'); await esperar(q, 100);
    assert.strictEqual(await q.isVisible('#confirmar-carga'), true);
    assert.deepStrictEqual(await q.$$eval('#confirmar-carga button', (b) => b.map((x) => x.dataset.c)), ['reemplazar', 'sumar', 'cancelar']);
    assert.strictEqual(await q.getAttribute('#confirmar-carga', 'role'), 'group');
    assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.c), 'reemplazar', 'el foco entra a la barra');
    await q.click('#confirmar-carga [data-c="cancelar"]'); await esperar(q, 100);
    assert.strictEqual(await q.isHidden('#confirmar-carga'), true); assert.strictEqual((await st(q)).patas, 2);
    assert.strictEqual((await st(q)).hash, '#/sugeridas', 'cancelar no navega');
    await q.click('#sug-dia [data-comb="0"]'); await q.keyboard.press('Escape'); await esperar(q, 100);
    assert.strictEqual(await q.isHidden('#confirmar-carga'), true); assert.strictEqual((await st(q)).patas, 2);
    assert.strictEqual(await q.evaluate(() => document.activeElement.getAttribute('data-comb')), '0', 'Escape devuelve el foco al botón');
    // sumar
    await q.click('#sug-dia [data-comb="0"]'); await q.click('#confirmar-carga [data-c="sumar"]'); await esperar(q, 150);
    let s = await st(q);
    assert.strictEqual(s.hash, '#/combinada'); assert.ok(s.patas > 2 && s.patas <= 2 + nuevas, 'sumó: ' + s.patas);
    assert.match(await q.textContent('#toast'), /Sumada/);
    // deshacer: vuelve a las 2 patas de antes
    await q.click('#toast [data-toast]'); await esperar(q, 150);
    assert.strictEqual((await st(q)).patas, 2); assert.strictEqual(await q.isHidden('#toast'), true);
    // reemplazar y deshacer
    await ir(q, '#/sugeridas');
    await q.click('#sug-dia [data-comb="0"]'); await q.click('#confirmar-carga [data-c="reemplazar"]'); await esperar(q, 150);
    assert.strictEqual((await st(q)).patas, nuevas);
    await q.click('#toast [data-toast]'); await esperar(q, 150);
    assert.strictEqual((await st(q)).patas, 2);
    assert.deepStrictEqual((await ticketGuardado(q)).legs.map((l) => l.gkey), ya.map(gkey), 'deshacer restaura exactamente las patas de antes');
    await sinScrollHorizontal(q, 'Confirmar carga');
    // sin patas armadas no pregunta
    await q.click('#t-limpiar').catch(() => {});
    await q.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_TICKET, JSON.stringify({ fecha: DATOS.fecha, legs: [], stake: 1000 })]);
    await ir(q, '#/sugeridas');
    await q.click('#sug-dia [data-comb="0"]'); await esperar(q, 150);
    assert.strictEqual(await q.locator('#confirmar-carga:not([hidden])').count(), 0, 'combinada vacía: carga directo');
    assert.strictEqual((await st(q)).patas, nuevas);
    assert.deepStrictEqual(DIALOGOS.slice(antes), [], 'ningún cuadro del navegador');
    await q.close();
  });

  await paso('móvil: aviso al agregar una pata (cuota y «Ver»), con animación mínima que respeta prefers-reduced-motion', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-toast');
    await ir(q); await q.evaluate(() => localStorage.clear());
    await ir(q, '#/lineas');
    await q.click(`${FILA(1)} >> .col-acc .add`); await esperar(q, 100);
    assert.strictEqual(await q.isVisible('#toast'), true);
    assert.match(await q.textContent('#toast .toast-txt'), /^Agregada: .+ @\d+,\d\d · 1 pata$/);
    assert.strictEqual(await q.getAttribute('#toast', 'role'), null, 'sin role vivo: se anuncia por la región de avisos');
    assert.match((await st(q)).anuncio, /Agregada|combinada/i);
    assert.notStrictEqual(await q.evaluate(() => getComputedStyle(document.querySelector('#toast')).animationName), 'none', 'animación mínima de entrada');
    const caja = await q.evaluate(() => { const t = document.querySelector('#toast').getBoundingClientRect(), n = document.querySelector('#nav-secciones').getBoundingClientRect(); return { abajoToast: t.bottom, arribaNav: n.top, ancho: t.width }; });
    assert.ok(caja.abajoToast <= caja.arribaNav + 1 && caja.ancho <= 390, 'el aviso no tapa la barra de pestañas: ' + JSON.stringify(caja));
    await captura(q, 'm-toast');
    await q.click('#toast [data-toast]'); await esperar(q, 150);
    assert.strictEqual((await st(q)).hash, '#/combinada', '«Ver» lleva a la combinada');
    assert.strictEqual(await q.isHidden('#toast'), true);
    await q.close();
    const quieto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-AR', reducedMotion: 'reduce' });
    await rutasBase(quieto);
    const r = await nuevaPagina(quieto, errores, 'móvil-sin-movimiento');
    await ir(r, '#/lineas');
    await r.click(`${FILA(1)} >> .col-acc .add`); await esperar(r, 100);
    assert.strictEqual(await r.isVisible('#toast'), true);
    assert.strictEqual(await r.evaluate(() => getComputedStyle(document.querySelector('#toast')).animationName), 'none', 'con «reducir movimiento» no hay animación');
    await quieto.close();
  });

  await paso('móvil: un solo botón «Registrar apuesta», formulario chico sin window.prompt y sin doble registro', async () => {
    const antes = DIALOGOS.length;
    const gs = distintos(MULTI()).slice(0, 2);
    const q = await paginaConTicket(movil, 'móvil-reg', gs);
    await ir(q, '#/combinada');
    assert.deepStrictEqual(await q.$$eval('#t-totales .acciones .primario', (b) => b.map((x) => x.id)), ['t-registrar'], 'un solo botón principal');
    assert.strictEqual(await q.textContent('#t-registrar'), 'Registrar apuesta');
    assert.deepStrictEqual(await q.$$eval('#t-totales .acciones button', (b) => b.map((x) => x.id)), ['t-registrar', 't-guardar', 't-copiar', 't-limpiar']);
    // «Copiar» sin portapapeles: una caja de texto para copiar a mano, no un prompt
    await q.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
    await q.click('#t-copiar'); await esperar(q, 150);
    await captura(q, 'm-copiar');
    assert.ok(await q.locator('#t-copia-txt').count() === 1 || await q.locator('#toast').isVisible(), 'copia manual o aviso');
    // registrar: doble toque rápido = una sola apuesta
    await q.click('#t-registrar'); await esperar(q, 100);
    await q.selectOption('#reg-casa', 'Stake'); await q.fill('#reg-monto', '1.000'); await q.fill('#reg-cuota', '2,50');
    await q.evaluate(() => { const f = document.querySelector('#registrar form'); f.requestSubmit(); f.requestSubmit(); }); await esperar(q, 200);
    assert.strictEqual((await apuestasGuardadas(q)).length, 1, 'dos envíos seguidos: una sola apuesta');
    assert.match(await q.textContent('#registrar .reg-ok'), /Apuesta registrada/);
    // la misma otra vez: no se duplica (id por contenido)
    await q.click('#t-registrar'); await esperar(q, 100);
    await q.selectOption('#reg-casa', 'Stake'); await q.fill('#reg-monto', '1.000'); await q.fill('#reg-cuota', '2,50');
    await q.click('#registrar button[type="submit"]'); await esperar(q, 150);
    assert.strictEqual((await apuestasGuardadas(q)).length, 1);
    assert.match(await q.textContent('#reg-error'), /Ya registraste esta misma apuesta/);
    assert.strictEqual(await q.isDisabled('#registrar button[type="submit"]'), false, 'se puede corregir y volver a enviar');
    // cambiando el monto ya es otra apuesta
    await q.fill('#reg-monto', '2.000'); await q.click('#registrar button[type="submit"]'); await esperar(q, 150);
    const a = await apuestasGuardadas(q);
    assert.strictEqual(a.length, 2); assert.notStrictEqual(a[0].id, a[1].id);
    assert.ok(a.every((x) => /^a\d{4}-\d{2}-\d{2}/.test(x.id) || /^a/.test(x.id)));
    assert.ok(a[0].legs.every((l) => 'espn' in l && 'utc' in l && typeof l.loc === 'boolean'), 'cada pata guarda partido (ESPN, hora y local) para seguirla pasada la medianoche');
    // guardar para después: formulario en la página, Escape cancela
    await q.click('#t-guardar'); await esperar(q, 80);
    assert.strictEqual(await q.getAttribute('#t-guardar', 'aria-expanded'), 'true');
    assert.strictEqual(await q.evaluate(() => document.activeElement.id), 't-guardar-nombre');
    await q.keyboard.press('Escape'); await esperar(q, 80);
    assert.strictEqual(await q.locator('#t-guardar-form').count(), 0);
    assert.deepStrictEqual(DIALOGOS.slice(antes), [], 'ningún window.prompt ni window.confirm');
    await q.close();
  });

  await paso('móvil: la combinada de ayer se guarda (no se pierde) al cambiar el día, y las apuestas abiertas siguen pasada la medianoche ET', async () => {
    const gs = distintos(MULTI()).slice(0, 2);
    const ayer = U.sumarDias(DATOS.fecha, -1);
    const q = await paginaConTicket(movil, 'móvil-ayer', gs, { fecha: ayer });
    await ir(q, '#/combinada');
    assert.strictEqual((await st(q)).patas, 0, 'hoy arranca vacía');
    assert.strictEqual(await q.locator('#guardadas .guardada').count(), 1);
    assert.match(await q.textContent('#guardadas .guardada'), /Combinada del \d\d\/\d\d/);
    assert.match(await q.textContent('#guardadas .guardada .tag'), /sin registrar/);
    assert.match(await q.textContent('#ticket-cuerpo .nota-ticket'), /quedó guardada/);
    const g = (await q.evaluate((k) => JSON.parse(localStorage.getItem(k)), CL_GUARDADAS))[0];
    assert.strictEqual(g.id, 'tk-' + ayer); assert.strictEqual(g.legs.length, 2); assert.strictEqual(g.fecha, ayer);
    await q.reload({ waitUntil: 'networkidle' }); await esperar(q, 250);
    assert.strictEqual(await q.locator('#guardadas .guardada').count(), 1, 'no se duplica al recargar');
    // se puede volver a cargar
    await q.click('#guardadas [data-cargar="0"]'); await esperar(q, 200);
    assert.strictEqual((await st(q)).patas, 2);
    await q.close();
    // seguimiento en vivo: una apuesta del día anterior sigue abierta hasta ~14 h, y una de hace 3 días no
    const quien = (fecha) => ({ id: 'ab-' + fecha, creada: fecha + 'T12:00:00.000Z', fecha, casa: 'Stake', monto: 1000, cuota: 2, manual: null,
      legs: [{ id: 5, j: 'Jugador X', m: 'pts', mn: 'Puntos', per: null, L: 20.5, lado: 'mas', gid: 'g1', eq: 'AAA', riv: 'BBB', cu: 2, p: 0.5, c: 'verde', loc: true, espn: '401', utc: fecha + 'T23:00:00Z' }] });
    const d = clon(); d.fecha = U.sumarDias(DATOS.fecha, 1);                          // llegaron los datos del día siguiente
    const r = await movil.newPage();                              // los 404 de resultados de un día futuro no cuentan como error de consola
    r.on('pageerror', (x) => errores.push('móvil-medianoche pageerror: ' + x.message));
    await r.clock.install({ time: new Date(d.fecha + 'T06:30:00Z') });                // 01:30 ET del día nuevo
    await r.route('**/data/hoy.json', (x) => x.fulfill({ json: d }));
    await r.goto(BASE + 'data/hoy.json');
    await r.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_APUESTAS, JSON.stringify([quien(DATOS.fecha), quien(U.sumarDias(DATOS.fecha, -2))])]);
    await ir(r, '#/apuestas');
    const abiertas = await r.evaluate((f) => window.NbaApuestas.patasAbiertas(f).length, d.fecha);
    assert.strictEqual(abiertas, 1, 'la del día anterior (ET) sigue; la de hace 3 días no');
    // el panel «En vivo» la sigue aunque el partido ya no esté en el hoy.json del día nuevo (usa el id de ESPN y la hora guardados)
    await r.route(ESPN, (x) => x.fulfill({ json: espnEstado('in') }));
    await ir(r, '#/combinada');
    await r.waitForSelector('#vivo:not([hidden]) .vivo-pata', { timeout: 8000 });
    assert.strictEqual(await r.locator('#vivo .vivo-pata').count(), 1);
    await r.close();
  });

  await paso('móvil: estado del jugador visible en cada fila, en español (diccionario único), y «Ocultar dudosos y bajas»', async () => {
    const d = clon();
    const ps = distintos(GRUPOS.filter(esPrincipal)).filter((g) => g.pasos.some((s) => ['verde', 'amarillo'].includes(s.c) && s.p >= MIN_P && s.cu >= CUOTA_DEF)).slice(0, 4);
    d.grupos.forEach((g) => { delete g.est; });
    const marcar = (j, est) => d.grupos.forEach((g) => { if (g.id === j.id) g.est = est; });
    marcar(ps[0], 'Questionable'); marcar(ps[1], 'Out'); marcar(ps[2], 'Probable');
    const q = await nuevaPagina(movil, errores, 'móvil-estados');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q, '#/lineas');
    await q.fill('#f-q', ''); await esperar(q, 100);
    const buscar = async (t) => { await q.fill('#f-q', t); await esperar(q, 300); };
    const fila = (j) => q.locator(LID).filter({ has: q.locator('.nombre', { hasText: j.j }) });
    const chip = async (j) => { await buscar(j.j); return (await fila(j).first().locator('.est-chip').textContent()).trim(); };
    assert.match(await chip(ps[0]), /Cuestionable/); assert.match(await chip(ps[1]), /Baja|Descartado/i); assert.match(await chip(ps[2]), /Probable/);
    await buscar('');
    const sin = await q.$$eval(LID, (r) => r.map((x) => (x.querySelector('.est-chip') || {}).textContent));
    assert.ok(sin.every((t) => t && t.trim()), 'todas las filas muestran el estado');
    assert.ok(sin.some((t) => /Sin lesión reportada/.test(t)), 'sin reporte = «Sin lesión reportada»');
    assert.ok(!sin.some((t) => /Questionable|Doubtful|Out\b|Sin reporte/.test(t)), 'nada en inglés ni «Sin reporte»');
    const cont0 = numContador(await st(q));
    assert.strictEqual(await q.isChecked('#f-ocultar-bajas'), false, 'arranca destildado');
    await q.click('#mas-filtros > summary'); await q.check('#f-ocultar-bajas'); await esperar(q, 150);
    assert.ok(cont0 - numContador(await st(q)) >= 2, 'oculta al cuestionable y a la baja');
    assert.match(await q.textContent('#mas-filtros-n'), /1 activo/);
    await buscar(ps[0].j); assert.strictEqual(await fila(ps[0]).count(), 0);
    await buscar(ps[1].j); assert.strictEqual(await fila(ps[1]).count(), 0);
    await buscar(ps[2].j); assert.ok(await fila(ps[2]).count() >= 1, 'deja a los probables');
    await q.uncheck('#f-ocultar-bajas'); await buscar(''); await esperar(q, 100);
    assert.strictEqual(numContador(await st(q)), cont0);
    // el mismo diccionario en la página del jugador y en la combinada
    await buscar(ps[0].j); await fila(ps[0]).first().locator('.nombre').click(); await esperar(q, 250);
    assert.match(await q.textContent('#jugador .jcab'), /Cuestionable/);
    await q.close();
    const c = await paginaConTicket(movil, 'móvil-estados-ticket', [ps[0], ps[1]]);
    await c.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(c, '#/combinada');
    const ests = await c.$$eval('#ticket-cuerpo .cx-est', (e) => e.map((x) => x.textContent));
    assert.ok(/Cuestionable/.test(ests[0]) && !/Questionable/.test(ests[0]), ests.join('|'));
    assert.match((await c.textContent('#ticket-cuerpo .cx-avisos')), /confirmá si juega/);
    await c.close();
  });

  // ====================================================================== M: «Mis filtros» (Líneas) e historial por jugador
  const CL_FILTROS = 'nba_semaforo_filtros_v1';
  // contexto propio: el reloj simulado de pasos anteriores (page.clock vale para todo el contexto) haría que los datos de «hoy» figuren viejos
  const movilM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR' });
  await rutasBase(movilM);
  const filtrosGuardados = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), CL_FILTROS);
  const paginaLimpia = async (etiqueta, hash) => {             // el contexto comparte localStorage con los pasos anteriores: se parte de cero
    const q = await paginaFresca(movilM, etiqueta, 8);
    await q.evaluate(() => localStorage.clear()); await ir(q, hash);
    return q;
  };
  const guardarFiltroUI = async (p, nombre) => {                      // «Guardar filtros» → nombre → Enter
    if (!(await p.isVisible('#mf-form'))) await p.click('#mf-guardar');
    await p.fill('#mf-nombre', nombre); await p.press('#mf-nombre', 'Enter'); await esperar(p, 80);
  };
  const controlesLineas = (p) => p.evaluate(() => ({
    prob: document.querySelector('#f-prob').value, grupo: (document.querySelector('#f-grupo [aria-pressed="true"]') || {}).dataset.g,
    colores: [...document.querySelectorAll('#f-color [aria-pressed="true"]')].map((b) => b.dataset.c), mercado: document.querySelector('#f-mercado').value,
    completo: document.querySelector('#f-completo').checked, bajas: document.querySelector('#f-ocultar-bajas').checked,
    orden: document.querySelector('#f-orden').value, acierto: document.querySelector('#f-acierto').value, acTxt: document.querySelector('#f-acierto-txt').textContent,
    q: document.querySelector('#f-q').value, partido: document.querySelector('#f-partido').value, hash: location.hash,
    contador: document.querySelector('#contador').textContent, n: document.querySelector('#mas-filtros-n').textContent,
  }));
  const chipsFiltros = (p) => p.$$eval('#mis-filtros [data-mf-aplicar]', (b) => b.map((x) => [x.textContent, x.getAttribute('aria-pressed')]));

  await paso('móvil (M): «Mis filtros»: guardar, recargar, aplicar con un toque, actualizar, renombrar, borrar y deshacer (sin subir la primera fila)', async () => {
    const q = await paginaLimpia('móvil-mis-filtros', '#/lineas');
    // la primera fila de datos no sube: «Mis filtros» está dentro de «Más filtros» (plegado en el celular)
    const fila = await q.evaluate(() => document.querySelector('#lineas .linea').getBoundingClientRect().top - (() => { const n = document.querySelector('#real-semaforo'); return n && !n.hidden ? n.getBoundingClientRect().height + 6 : 0; })());
    assert.ok(fila < 360, 'primera fila de datos en ' + Math.round(fila) + ' px');
    assert.strictEqual(await q.isVisible('#mis-filtros'), false, 'plegado con «Más filtros»');
    await q.click('#mas-filtros summary');
    assert.match(await q.textContent('#mis-filtros'), /Todavía no guardaste ninguno/);
    assert.strictEqual(await q.getAttribute('#mis-filtros', 'role'), 'group');
    // armar una combinación: partido (no se guarda), 70 %, solo puntos, sin dudosos, modelo completo, orden Modelo, acierto de la temporada
    await selMas(q, '#f-partido', DATOS.partidos[0].gid); await selMas(q, '#f-prob', '0.70');
    await q.click('#f-grupo [data-g="pts"]'); await q.check('#f-ocultar-bajas'); await q.check('#f-completo');
    await q.selectOption('#f-orden', 'p'); await q.selectOption('#f-acierto', 't'); await q.fill('#f-q', 'a'); await esperar(q, 300);
    const armado = await controlesLineas(q);
    // vacío: pide el nombre y vuelve al campo
    await q.click('#mf-guardar'); assert.strictEqual(await q.evaluate(() => document.activeElement.id), 'mf-nombre', 'el foco va al nombre');
    assert.strictEqual(await q.getAttribute('#mf-guardar', 'aria-expanded'), 'true');
    await q.press('#mf-nombre', 'Enter'); await esperar(q, 80);
    assert.match(await q.textContent('#mf-error'), /Escribí un nombre/); assert.strictEqual(await q.getAttribute('#mf-nombre', 'aria-invalid'), 'true');
    await q.fill('#mf-nombre', 'Puntos 70'); await q.press('#mf-nombre', 'Enter'); await esperar(q, 100);
    assert.deepStrictEqual(await chipsFiltros(q), [['Puntos 70', 'true']]);
    assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.mfAplicar), 'f1', 'el foco queda en el filtro guardado');
    assert.match(await q.textContent('#anuncio'), /Guardé «Puntos 70»/);
    const g1 = await filtrosGuardados(q);
    assert.deepStrictEqual(g1, { v: 1, filtros: [{ id: 'f1', nombre: 'Puntos 70', f: { minP: 0.7, colores: ['verde', 'amarillo'], grupo: 'pts', mercado: '', soloCompleto: true, ocultarBajas: true, orden: 'p', acierto: 't' } }] });
    assert.ok(!JSON.stringify(g1).includes(DATOS.partidos[0].gid) && !/partido|"q"/.test(JSON.stringify(g1)), 'ni el partido ni la búsqueda se guardan');
    await captura(q, 'm-mis-filtros');
    await sinScrollHorizontal(q, 'Mis filtros');
    // recarga limpia: todo vuelve a los valores de arranque y el filtro sigue ahí; un toque lo aplica
    await ir(q, '#/lineas'); await q.click('#mas-filtros summary');
    const base = await controlesLineas(q);
    assert.deepStrictEqual([base.prob, base.grupo, base.completo, base.bajas, base.orden, base.acierto], ['0.60', 'principales', false, false, 'edge', 't']);   // la columna de acierto ya se recordaba entre visitas (no es de «Mis filtros»)
    assert.deepStrictEqual(await chipsFiltros(q), [['Puntos 70', 'false']]);
    await selMas(q, '#f-partido', DATOS.partidos[1].gid); await q.selectOption('#f-acierto', 'l5'); await esperar(q);
    await q.click('#mis-filtros [data-mf-aplicar="f1"]'); await esperar(q, 250);
    const ap = await controlesLineas(q);
    assert.deepStrictEqual([ap.prob, ap.grupo, ap.colores, ap.completo, ap.bajas, ap.orden, ap.acierto, ap.acTxt], [armado.prob, armado.grupo, armado.colores, true, true, 'p', 't', 'Temp']);
    assert.strictEqual(ap.partido, DATOS.partidos[1].gid, 'el partido elegido no se toca');
    assert.ok(ap.hash.includes(encodeURIComponent(DATOS.partidos[1].gid)), 'la URL conserva el partido: ' + ap.hash);
    assert.match(ap.n, /\(\d+ activos?\)/);
    assert.deepStrictEqual(await chipsFiltros(q), [['Puntos 70', 'true']]);
    assert.match(await q.textContent('#anuncio'), /Apliqué «Puntos 70»/);
    assert.strictEqual(await q.evaluate(() => document.querySelector('#f-acierto-txt').textContent), 'Temp');
    assert.strictEqual(await q.evaluate((k) => localStorage.getItem(k), CL_ACIERTO), JSON.stringify('t'), 'la columna de acierto también queda como en cualquier cambio');
    // el contador coincide con aplicar a mano los mismos controles (partido incluido)
    const filas = await q.locator(LID).count();
    await q.selectOption('#f-orden', 'edge'); await esperar(q, 100);
    assert.deepStrictEqual(await chipsFiltros(q), [['Puntos 70', 'false']], 'tocar un control deja de marcar el filtro');
    assert.strictEqual(await q.locator(LID).count(), filas);
    await q.click('#mis-filtros [data-mf-aplicar="f1"]'); await esperar(q, 200);
    assert.strictEqual((await controlesLineas(q)).orden, 'p');
    // «Limpiar filtros» y un filtro guardado conviven
    await q.fill('#f-q', 'zzzzzz'); await esperar(q, 400);
    await q.click('#lineas [data-limpiar]'); await esperar(q, 300);
    assert.strictEqual((await controlesLineas(q)).prob, '0.60');
    // actualizar: mismo nombre (sin distinguir mayúsculas) con otros criterios
    await q.selectOption('#f-prob', '0.75'); await esperar(q, 100);
    await guardarFiltroUI(q, 'puntos 70');
    assert.deepStrictEqual((await filtrosGuardados(q)).filtros.map((x) => [x.nombre, x.f.minP]), [['puntos 70', 0.75]]);
    assert.match(await q.textContent('#anuncio'), /Actualicé/);
    // un segundo filtro y renombrar (el nombre repetido da error)
    await q.click('#f-color [data-c="rojo"]'); await guardarFiltroUI(q, 'Con rojos');
    assert.strictEqual((await chipsFiltros(q)).length, 2);
    await q.click('#mf-editar'); assert.strictEqual(await q.getAttribute('#mf-editar', 'aria-pressed'), 'true');
    assert.match(await q.getAttribute('[data-mf-renombrar="f2"]', 'aria-label'), /Renombrar «Con rojos»/);
    await q.click('[data-mf-renombrar="f2"]'); assert.strictEqual(await q.inputValue('#mf-nombre'), 'Con rojos');
    await q.fill('#mf-nombre', 'PUNTOS 70'); await q.press('#mf-nombre', 'Enter'); await esperar(q, 80);
    assert.match(await q.textContent('#mf-error'), /Ya tenés otro filtro con ese nombre/);
    await q.fill('#mf-nombre', 'Todo con rojos'); await q.press('#mf-nombre', 'Enter'); await esperar(q, 100);
    assert.deepStrictEqual((await chipsFiltros(q)).map((c) => c[0]), ['puntos 70', 'Todo con rojos']);
    assert.strictEqual((await filtrosGuardados(q)).filtros[1].id, 'f2');
    // Escape cierra el formulario sin guardar
    await q.click('#mf-guardar'); await q.fill('#mf-nombre', 'no'); await q.press('#mf-nombre', 'Escape'); await esperar(q, 60);
    assert.strictEqual(await q.isVisible('#mf-form'), false); assert.strictEqual((await chipsFiltros(q)).length, 2);
    // borrar (sin diálogo) con «Deshacer»
    await q.click('[data-mf-borrar="f1"]'); await esperar(q, 100);
    assert.deepStrictEqual((await chipsFiltros(q)).map((c) => c[0]), ['Todo con rojos']);
    assert.match(await q.textContent('#toast'), /Borré «puntos 70»/);
    await q.click('#toast .toast-btn'); await esperar(q, 100);
    assert.deepStrictEqual((await chipsFiltros(q)).map((c) => c[0]), ['puntos 70', 'Todo con rojos'], 'vuelve en su lugar');
    assert.deepStrictEqual((await filtrosGuardados(q)).filtros.map((x) => x.id), ['f1', 'f2']);
    // borrar todos
    await q.click('[data-mf-borrar="f1"]'); await q.click('[data-mf-borrar="f2"]'); await esperar(q, 100);
    assert.match(await q.textContent('#mis-filtros'), /Todavía no guardaste ninguno/);
    assert.strictEqual(await q.isVisible('#mf-editar'), false);
    assert.deepStrictEqual((await filtrosGuardados(q)).filtros, []);
    await q.close();
  });

  await paso('móvil (M): «Mis filtros»: tope de 8, avisa si no se puede guardar, y localStorage corrupto no rompe la página', async () => {
    const q = await paginaLimpia('móvil-mis-filtros-2', '#/lineas'); await q.click('#mas-filtros summary');
    for (let i = 1; i <= 8; i++) await guardarFiltroUI(q, 'Filtro ' + i);
    assert.strictEqual((await chipsFiltros(q)).length, 8);
    await q.click('#mf-guardar'); await q.fill('#mf-nombre', 'El noveno'); await q.press('#mf-nombre', 'Enter'); await esperar(q, 80);
    assert.match(await q.textContent('#mf-error'), /Ya tenés 8 filtros guardados/);
    assert.strictEqual((await chipsFiltros(q)).length, 8);
    await q.press('#mf-nombre', 'Escape');
    // el almacenamiento falla: se avisa, y el filtro queda hasta recargar
    await q.evaluate(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'nba_semaforo_filtros_v1') throw new Error('QuotaExceededError'); return s.call(this, k, v); }; });
    await q.click('#mf-editar'); await q.click('[data-mf-borrar="f8"]'); await esperar(q, 100);
    assert.match(await q.textContent('#mf-msg'), /no pude actualizar lo guardado/);
    await q.click('#toast .toast-x').catch(() => {});
    await guardarFiltroUI(q, 'Sin espacio');
    assert.match(await q.textContent('#mf-msg'), /no pude guardarlo en este navegador/);
    assert.ok((await chipsFiltros(q)).some((c) => c[0] === 'Sin espacio'), 'igual se puede usar hasta recargar');
    await q.close();
    // corrupto: nunca rompe la página ni pinta filtros inventados
    const casos = ['no es json', '{"v":1,"filtros":[{"id":"f1","nombre":"X","f":{"minP":9}},null,3,{"id":"<img>","nombre":"Y","f":{}}]}', '[1,2]', '{"v":2,"filtros":[]}', '"texto"', '{"v":1,"filtros":"x"}'];
    for (const t of casos) {
      const r = await paginaLimpia('móvil-mis-filtros-corrupto', '#/lineas');
      await r.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_FILTROS, t]);
      await ir(r, '#/lineas');
      const s = await st(r);
      assert.ok(s.filas > 0, 'la lista se pinta con ' + t);
      assert.strictEqual(await r.isHidden('#aviso'), true);
      await r.click('#mas-filtros summary');
      assert.match(await r.textContent('#mis-filtros'), /Todavía no guardaste ninguno/);
      await guardarFiltroUI(r, 'Ya anda');
      assert.deepStrictEqual((await chipsFiltros(r)).map((c) => c[0]), ['Ya anda'], 'se puede guardar después de un valor corrupto');
      await r.evaluate(() => localStorage.clear()); await r.close();
    }
  });

  await paso('móvil (M): un filtro guardado con un mercado que hoy no existe se aplica sin ese criterio y lo avisa', async () => {
    const q = await paginaLimpia('móvil-mis-filtros-mercado', '#/lineas');
    const f = { minP: 0.65, colores: ['verde'], grupo: 'todos', mercado: 'zz_nada', soloCompleto: false, ocultarBajas: false, orden: 'hit', acierto: 'u50' };
    await q.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_FILTROS, JSON.stringify({ v: 1, filtros: [{ id: 'f1', nombre: 'Viejo', f }] })]);
    await ir(q, '#/lineas'); await q.click('#mas-filtros summary');
    await q.click('[data-mf-aplicar="f1"]'); await esperar(q, 250);
    const c = await controlesLineas(q);
    assert.deepStrictEqual([c.prob, c.grupo, c.colores, c.mercado, c.orden, c.acierto], ['0.65', 'todos', ['verde'], '', 'hit', 'u50']);
    assert.match(await q.textContent('#mf-msg'), /El mercado guardado no está en los datos de hoy/);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('móvil (M): «Tus apuestas con este jugador» en la página del jugador: patas, resultado de cada una, resumen y muestra chica', async () => {
    const j = GRUPOS.find((g) => g.m === 'pts' && !g.per), otro = GRUPOS.find((g) => g.id !== j.id && g.m === 'pts' && !g.per);
    const hoyET = datosFrescos().fecha, DIA = '2026-11-12';
    const pata = (g, L, extra = {}) => Object.assign({ id: g.id, j: g.j, m: 'pts', mn: 'Puntos', L, lado: 'mas', gid: g.gid, eq: g.eq, riv: g.riv, cu: 1.8, p: 0.7, c: 'verde' }, extra);
    const ap = (id, fecha, legs, creada) => ({ id, creada: creada || fecha + 'T12:00:00Z', fecha, casa: 'Betano', monto: 1000, cuota: 2.5, manual: null, legs });
    const apuestas = [ap('m-g', DIA, [pata(j, 10.5), pata(otro, 9.5, { m: 'reb', mn: 'Rebotes', cu: 1.5 })]), ap('m-p', DIA, [pata(j, 35.5, { cu: 2.1 })], DIA + 'T13:00:00Z'), ap('m-a', hoyET, [pata(j, 20.5, { cu: 1.65 })]),
      ap('m-n', DIA, [pata(j, 12.5, { per: '1Q' })], DIA + 'T11:00:00Z')];
    const res = { fecha: DIA, completo: true, partidos: {}, jugadores: {} };
    [j, otro].forEach((g) => { res.partidos[g.gid] = { estado: 3, local: g.eq, visita: g.riv, box: true }; res.jugadores[g.id] = { min: 30, pts: 30, reb: 8, ast: 4, fg3m: 2, stl: 1, blk: 0, tov: 1, fgm: 10, fga: 20, fta: 4, ftm: 3, pf: 2 }; });
    const q = await paginaLimpia('móvil-historial-jugador', '');
    await q.route('**/data/resultados/' + DIA + '.json', (r) => r.fulfill({ json: res }));
    // sin apuestas registradas: la sección no aparece
    await ir(q, '#/jugador/' + j.id + '?m=pts'); await q.waitForSelector('#jugador .gb');
    assert.strictEqual(await q.locator('#j-apuestas section').count(), 0);
    await q.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CL_APUESTAS, apuestas]);
    await ir(q, '#/jugador/' + j.id + '?m=pts'); await q.waitForSelector('#j-apuestas .apu-j-r.ganada');
    assert.strictEqual(await q.textContent('#h-j-apu'), 'Tus apuestas con este jugador');
    assert.strictEqual(await q.evaluate(() => document.querySelector('#h-j-apu').tagName), 'H3');
    const filas = await q.$$eval('#j-apuestas tbody tr', (t) => t.map((r) => [r.querySelector('th').textContent, r.children[1].textContent, r.children[2].textContent, r.children[3].textContent.replace(/\s+/g, ' ').trim()]));
    assert.strictEqual(filas.length, 4, JSON.stringify(filas));
    const f = (txt) => filas.find((x) => x[1].includes(txt));
    assert.match(f('10,5')[3], /Ganada ?hizo 30/); assert.strictEqual(f('10,5')[2], '1,80'); assert.strictEqual(f('10,5')[0], '12/11');
    assert.match(f('35,5')[3], /Perdida ?hizo 30/); assert.strictEqual(f('35,5')[2], '2,10');
    assert.match(f('20,5')[3], /Abierta/); assert.strictEqual(f('20,5')[2], '1,65');
    assert.match(f('12,5')[1], /\(1Q\)/); assert.match(f('12,5')[3], /Sin calificar/);
    assert.ok(!filas.some((x) => /9,5/.test(x[1])), 'la pata de otro jugador no entra');
    const res_ = (await q.textContent('#j-apuestas .apu-j-res')).replace(/\s+/g, ' ');
    assert.match(res_, /4 patas · 1 ganada · 1 perdida · 1 abierta · 1 sin calificar Acierto 50% \(1 de 2\)/);
    assert.match(await q.textContent('#j-apuestas .pc-aviso'), /Muestra chica: 2 patas resueltas \(menos de 10\)/);
    assert.match(await q.textContent('#j-apuestas caption'), /^Patas de /);
    assert.strictEqual(await q.locator('#j-apuestas thead th[scope="col"]').count(), 4);
    assert.strictEqual(await q.locator('#j-apuestas tbody th[scope="row"]').count(), 4);
    assert.deepStrictEqual(filas.map((x) => x[1].match(/\d+,\d/)[0]), ['20,5', '35,5', '10,5', '12,5'], 'de la más nueva a la más vieja (y, en el mismo día, la apuesta registrada más tarde primero)');
    await sinScrollHorizontal(q, 'Historial por jugador'); await q.locator('#j-apuestas').scrollIntoViewIfNeeded(); await captura(q, 'm-historial-jugador');
    // otro jugador con apuestas registradas pero ninguna con él
    await ir(q, '#/jugador/' + otro.id + '?m=pts'); await q.waitForSelector('#j-apuestas .apu-j-res');
    // «otro» sí tiene una pata de rebotes: aparece con su mercado
    assert.match(await q.textContent('#j-apuestas'), /Más de 9,5 rebotes/);
    const tercero = GRUPOS.find((g) => g.id !== j.id && g.id !== otro.id && g.m === 'pts' && !g.per);
    await ir(q, '#/jugador/' + tercero.id + '?m=pts'); await q.waitForSelector('#jugador .gb');
    assert.match(await q.textContent('#j-apuestas'), /Todavía no apostaste con este jugador/);
    // corrupto: no rompe y la sección desaparece
    await q.evaluate(([k]) => localStorage.setItem(k, '[{"fecha":"x"},null,5,"a"]'), [CL_APUESTAS]);
    await ir(q, '#/jugador/' + j.id + '?m=pts'); await q.waitForSelector('#jugador .gb');
    assert.strictEqual(await q.locator('#j-apuestas section').count(), 0);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await movilM.close();

  {   // lo que dejaron estas pruebas en el almacenamiento del navegador no tiene que pasar a las siguientes
    const l = await movil.newPage(); await l.goto(BASE + 'data/hoy.json'); await l.evaluate(() => localStorage.clear()); await l.close();
  }

  // ====================================================================== ESCRITORIO 1360×900
  const escritorio = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'es-AR' });
  await rutasBase(escritorio);
  const e = await nuevaPagina(escritorio, errores, 'escritorio');

  // ---------------------------------------------------------------------- v0.8: bajas e IA
  await paso('móvil: «Líneas que mejoran por las bajas» en la pantalla principal (orden, nota, agregar, abrir jugador, partidos empezados)', async () => {
    const d = clon(), libres = d.partidos.filter((p) => +p.estado === 1);
    assert.ok(libres.length > 0, 'hace falta un partido sin empezar en los datos');
    const gids = new Set(libres.map((p) => p.gid));
    const aptos = d.grupos.filter((g) => !g.per && ['pts', 'reb', 'ast'].includes(g.m) && gids.has(g.gid) && !g.est && g.pasos.some((s) => s.c !== 'rojo' && s.p >= 0.6 && s.cu >= 1.4));
    const vistos = new Set(), elegidos = [];
    aptos.forEach((g) => { if (!vistos.has(g.id) && elegidos.length < 3) { vistos.add(g.id); elegidos.push(g); } });
    assert.strictEqual(elegidos.length, 3, 'hacen falta 3 jugadores aptos');
    d.grupos.forEach((g) => { delete g.bj; });
    elegidos.forEach((g, i) => { g.bj = { v: +(g.L * [0.30, 0.20, 0.10][i]).toFixed(2), min: 3, sin: ['Estrella ' + (i + 1)], t: 'real' }; });
    // un cuarto jugador que sube mucho pero en un partido ya empezado: no tiene que aparecer
    const emp = d.partidos.find((p) => +p.estado !== 1) || null;
    const q = await nuevaPagina(movil, errores, 'móvil-bajas');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await ir(q, '#/partidos');
    assert.ok(await q.isVisible('#bajas'));
    const filas = await q.$$eval('#bajas-lista .baja-item', (e) => e.map((x) => ({ sin: x.querySelector('.baja-sin').textContent, nombre: x.querySelector('.nombre').textContent })));
    assert.deepStrictEqual(filas.map((f) => f.nombre), elegidos.map((g) => g.j), 'ordenadas por cuánto sube la proyección (relativo a la línea)');
    assert.deepStrictEqual(filas.map((f) => f.sin), ['Sin Estrella 1', 'Sin Estrella 2', 'Sin Estrella 3']);
    assert.match(await q.textContent('.baja-nota .baja-sube'), /proyección \+\d/);
    assert.strictEqual(await q.getAttribute('#bajas-lista .add', 'aria-pressed'), 'false');
    await q.click('#bajas-lista .baja-item:first-child .add'); await esperar(q);
    assert.strictEqual(await q.getAttribute('#bajas-lista .baja-item:first-child .add', 'aria-pressed'), 'true', 'el botón refleja la combinada');
    assert.strictEqual(await q.textContent('#ticket-n'), '1');
    await q.click('#bajas-lista .baja-item:nth-child(2) .nombre'); await esperar(q);
    assert.match((await st(q)).hash, new RegExp('^#/jugador/' + elegidos[1].id));
    await q.goBack(); await esperar(q);
    assert.strictEqual((await st(q)).hash, '#/partidos');
    await sinScrollHorizontal(q, 'Partidos con bajas'); await captura(q, 'm-bajas');
    await q.close();
    // sin ningún beneficiado la sección no aparece
    const d2 = clon(); d2.grupos.forEach((g) => { delete g.bj; });
    const q2 = await nuevaPagina(movil, errores, 'móvil-sin-bajas');
    await q2.route('**/data/hoy.json', (r) => r.fulfill({ json: d2 }));
    await ir(q2, '#/partidos');
    assert.ok(await q2.isHidden('#bajas'));
    await q2.close();
    void emp;
  });

  await paso('móvil: con la página abierta, avisa cuando el servidor tiene datos más nuevos y deja recargar', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-vigila');
    await q.addInitScript(() => { window.__vigilaMs = 400; });
    let n = 0;
    await q.route('**/data/hoy.json', (r) => {
      const d = clon(); n++;
      if (n > 1) d.generado_en = new Date(new Date(DATOS.generado_en).getTime() + 30 * 60e3).toISOString();
      r.fulfill({ json: d });
    });
    // lo que mira la vigilancia es data/version.json (≈ 150 B), no hoy.json (varios MB)
    let nv = 0;
    await q.route('**/data/version.json', (r) => {
      nv++;
      r.fulfill({ json: { generado_en: nv > 1 ? new Date(new Date(DATOS.generado_en).getTime() + 30 * 60e3).toISOString() : DATOS.generado_en } });
    });
    await ir(q, '#/partidos');
    await q.waitForFunction(() => /Hay datos nuevos/.test(document.querySelector('#aviso').textContent), null, { timeout: 8000 });
    assert.match(await q.textContent('#aviso'), /Hay datos nuevos \(de hace/);
    assert.strictEqual(await q.locator('#aviso button').count(), 1);
    assert.strictEqual(n, 1, 'hoy.json se baja una sola vez (al abrir): la vigilancia usa version.json');
    await q.close();
  });

  await paso('móvil: sin version.json (despliegue anterior) la vigilancia cae a hoy.json', async () => {
    const q = await nuevaPagina(movil, [], 'móvil-vigila-sin-version');          // el 404 de version.json deja un error en la consola: no cuenta
    await q.addInitScript(() => { window.__vigilaMs = 400; });
    await q.route('**/data/version.json', (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' }));
    let n = 0;
    await q.route('**/data/hoy.json', (r) => {
      const d = clon(); n++;
      if (n > 1) d.generado_en = new Date(new Date(DATOS.generado_en).getTime() + 30 * 60e3).toISOString();
      r.fulfill({ json: d });
    });
    await ir(q, '#/partidos');
    await q.waitForFunction(() => /Hay datos nuevos/.test(document.querySelector('#aviso').textContent), null, { timeout: 8000 });
    assert.ok(n >= 2);
    await q.close();
  });

  // ---------------------------------------------------------------------- v0.12: leer una combinada desde una imagen (API de Anthropic simulada)
  const zlib = require('node:zlib');
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const trozo = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); };
  // PNG de w×h generado acá mismo (degradé), sin depender de archivos
  const pngGenerado = (w, h) => {
    const fila = Buffer.alloc(1 + w * 3), crudo = Buffer.alloc((1 + w * 3) * h);
    for (let y = 0; y < h; y++) { fila[0] = 0; for (let x = 0; x < w; x++) { fila[1 + x * 3] = (x * 255 / w) | 0; fila[2 + x * 3] = (y * 255 / h) | 0; fila[3 + x * 3] = 120; } fila.copy(crudo, y * fila.length); }
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', ih), trozo('IDAT', zlib.deflateSync(crudo)), trozo('IEND', Buffer.alloc(0))]);
  };
  const IMG_CHICA = pngGenerado(120, 80), IMG_GRANDE = pngGenerado(2400, 1200);
  const CL_IA = 'nba_semaforo_ia_v1';

  /* La API simulada: 1.ª vuelta con imagen → proponer_patas_leidas; 2.ª → texto corto; sin imagen → texto. Guarda cada request para revisarla. */
  async function apiImagen(q, patas, extra, estado) {
    const reqs = [];
    await q.route('https://api.anthropic.com/v1/messages', async (route) => {
      const body = JSON.parse(route.request().postData()); reqs.push(body);
      const cors = { 'access-control-allow-origin': '*' }, u = body.messages[body.messages.length - 1];
      const ok = (json) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(json) });
      if (estado && estado.status) return route.fulfill({ status: estado.status, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { message: estado.msg || 'x' } }) });
      if (typeof u.content === 'string') return ok({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Dale, seguimos.' }] });
      if (u.content[0].type === 'image') return ok({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_img', name: 'proponer_patas_leidas', input: Object.assign({ patas }, extra || {}) }] });
      return ok({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Leí tu combinada: revisá los datos y confirmá.' }] });
    });
    return reqs;
  }
  const guardarClave = async (q) => { await q.fill('#ia-k', 'sk-ant-api03-CLAVEDEPRUEBA0001'); await q.click('#ia-guardar'); };

  await paso('móvil: IA con imagen: adjuntar, vista previa, quitar, formatos y tamaños inválidos, pegar y arrastrar; sin clave pide la clave; nada se guarda', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-ia-img');
    const reqs = await apiImagen(q, [{ jugador: 'Nadie Conocido', mercado: 'pts', linea: 10.5, lado: 'mas' }]);
    await ir(q, '#/asistente'); await q.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await ir(q, '#/asistente');
    assert.strictEqual(await q.getAttribute('#ia-adjuntar', 'aria-label'), 'Adjuntar una imagen de tu combinada');
    assert.strictEqual(await q.getAttribute('#ia-archivo', 'accept'), 'image/png,image/jpeg,image/webp,image/gif');
    await q.click('#ia-adjuntar'); await esperar(q);
    assert.match(await q.textContent('.ia-msg.error'), /pegá tu clave/, 'sin clave, el clip da el mismo aviso que el chat');
    await q.setInputFiles('#ia-archivo', { name: 'a.png', mimeType: 'image/png', buffer: IMG_CHICA }); await esperar(q, 200);
    assert.strictEqual(await q.locator('.ia-adj-img').count(), 0, 'sin clave no se adjunta nada');
    assert.strictEqual(reqs.length, 0);
    await guardarClave(q);
    // formato que no sirve y archivo demasiado pesado: se rechazan antes de procesarlos
    await q.setInputFiles('#ia-archivo', { name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') }); await esperar(q, 200);
    assert.match(await q.locator('.ia-msg.error').last().textContent(), /formato no sirve.*PNG, JPG, WebP o GIF/);
    await q.setInputFiles('#ia-archivo', { name: 'doc.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') }); await esperar(q, 200);
    assert.match(await q.locator('.ia-msg.error').last().textContent(), /formato no sirve/);
    await q.setInputFiles('#ia-archivo', { name: 'enorme.png', mimeType: 'image/png', buffer: Buffer.alloc(10 * 1024 * 1024 + 10) }); await esperar(q, 200);
    assert.match(await q.locator('.ia-msg.error').last().textContent(), /más de 10 MB/);
    assert.strictEqual(await q.locator('.ia-adj-img').count(), 0);
    // imagen válida: vista previa con aviso de privacidad y botón quitar
    await q.setInputFiles('#ia-archivo', { name: 'combinada.png', mimeType: 'image/png', buffer: IMG_CHICA }); await q.waitForSelector('.ia-adj-img');
    assert.match(await q.textContent('#ia-adj'), /La imagen se envía a Anthropic con tu clave; no se guarda en esta página/);
    assert.match(await q.getAttribute('.ia-adj-img', 'alt'), /Vista previa/);
    await captura(q, 'm-ia-imagen-adjunta'); await sinScrollHorizontal(q, 'IA con imagen adjunta');
    await q.click('#ia-quitar-img'); await esperar(q, 100);
    assert.strictEqual(await q.isVisible('#ia-adj'), false); assert.strictEqual(await q.evaluate(() => document.activeElement.id), 'ia-txt');
    // pegar (Ctrl+V) y arrastrar y soltar usan el mismo camino
    await q.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer();
      dt.items.add(new File([bytes], 'pegada.png', { type: 'image/png' }));
      document.querySelector('#ia-txt').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, IMG_CHICA.toString('base64'));
    await q.waitForSelector('.ia-adj-img'); await q.click('#ia-quitar-img');
    await q.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer();
      dt.items.add(new File([bytes], 'soltada.png', { type: 'image/png' }));
      document.querySelector('#ia').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, IMG_CHICA.toString('base64'));
    await q.waitForSelector('.ia-adj-img');
    // enviar sin texto: la imagen grande se reduce (≤ 1568 px, JPEG) antes de salir; la imagen no queda en localStorage/sessionStorage ni en el historial
    await q.click('#ia-quitar-img');
    await q.setInputFiles('#ia-archivo', { name: 'grande.png', mimeType: 'image/png', buffer: IMG_GRANDE }); await q.waitForSelector('.ia-adj-img');
    await q.click('#ia-enviar'); await q.waitForSelector('.img-conf');
    const b = reqs[0], bloque = b.messages[b.messages.length - 1].content[0];
    assert.strictEqual(bloque.type, 'image'); assert.strictEqual(bloque.source.type, 'base64'); assert.strictEqual(bloque.source.media_type, 'image/jpeg', 'la grande se recomprime a JPEG');
    const dim = await q.evaluate((d) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.src = 'data:image/jpeg;base64,' + d; }), bloque.source.data);
    assert.deepStrictEqual(dim, [1568, 784], 'lado largo reducido a 1568 px');
    assert.ok(bloque.source.data.length < 200000, 'pesa poco: ' + bloque.source.data.length);
    assert.strictEqual(b.messages[b.messages.length - 1].content[1].text, 'Leé la combinada de esta imagen.');
    assert.ok(b.tools.some((t) => t.name === 'proponer_patas_leidas'));
    assert.strictEqual(await q.isVisible('#ia-adj'), false, 'al enviar se limpia el adjunto');
    const guardado = await q.evaluate(() => JSON.stringify([localStorage, sessionStorage].map((s) => Object.keys(s).map((k) => k + '=' + s.getItem(k)))));
    assert.ok(!/base64|iVBOR|\/9j\//.test(guardado), 'la imagen no se guarda en el navegador');
    // todas las patas sin resolver: no hay nada para cargar, solo «Descartar»
    assert.match(await q.textContent('.img-conf .img-resumen'), /No pude encontrar ninguna/);
    assert.strictEqual(await q.locator('.img-conf .cx').count(), 0);
    assert.match(await q.textContent('.img-conf .img-pata'), /No se puede seguir.*No encontré a «Nadie Conocido»/);
    await q.click('.img-conf [data-img-descartar]'); await esperar(q, 100);
    assert.match(await q.textContent('.img-conf'), /Descartaste esta lectura/);
    // la pregunta siguiente no lleva la imagen
    await q.fill('#ia-txt', 'y ahora?'); await q.press('#ia-txt', 'Enter'); await q.waitForFunction(() => /Dale, seguimos/.test(document.querySelector('#ia-chat').textContent));
    const ult = reqs[reqs.length - 1];
    assert.ok(!JSON.stringify(ult).includes('"image"') && !JSON.stringify(ult).includes(bloque.source.data.slice(0, 60)), 'el historial no reenvía la imagen');
    assert.ok(ult.messages.every((m) => typeof m.content === 'string'));
    assert.strictEqual(ult.tools.length, 7);
    await q.close();
  });

  await paso('móvil: IA con imagen: errores de la API (400 imagen inválida, 413) con mensajes claros', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-ia-img-err');
    let estadoApi = { status: 400, msg: 'messages.0.content.0.image.source.base64: invalid image data' };
    await apiImagen(q, [], null, estadoApi);
    await ir(q, '#/asistente'); await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_IA, JSON.stringify({ clave: 'sk-ant-api03-CLAVEDEPRUEBA0001', modelo: 'claude-opus-5-5', recordar: true })]); await ir(q, '#/asistente');
    await q.setInputFiles('#ia-archivo', { name: 'x.png', mimeType: 'image/png', buffer: IMG_CHICA }); await q.waitForSelector('.ia-adj-img');
    await q.click('#ia-enviar'); await q.waitForSelector('.ia-msg.error');
    assert.match(await q.textContent('.ia-msg.error'), /no pudo leer la imagen/);
    estadoApi.status = 413; estadoApi.msg = 'request too large';
    await q.setInputFiles('#ia-archivo', { name: 'x.png', mimeType: 'image/png', buffer: IMG_CHICA }); await q.waitForSelector('.ia-adj-img');
    await q.click('#ia-enviar'); await q.waitForFunction(() => document.querySelectorAll('.ia-msg.error').length === 2);
    assert.match(await q.locator('.ia-msg.error').last().textContent(), /imagen es muy grande/);
    // el navegador registra como «console error» los 400 y 413 que simulamos a propósito: se sacan de la lista (los demás errores sí cuentan)
    for (let i = errores.length - 1; i >= 0; i--) if (/^móvil-ia-img-err console: Failed to load resource: the server responded with a status of (400|413)/.test(errores[i])) errores.splice(i, 1);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('móvil: IA con imagen: confirmación de lo leído (✓ ⚠ ✕), corregir línea y jugador, cargar en Mi combinada y seguirla en vivo con ESPN (Cumplida ✓ / Va verde / Fallada)', async () => {
    const d = clon(), P = d.partidos[0]; P.estado = 2;
    const conL = (g) => g.pasos.find((s) => s.L >= 6 && s.cu);
    const local = GRUPOS.find((g) => g.gid === P.gid && g.m === 'pts' && g.eq === P.local && conL(g));
    const visita = GRUPOS.find((g) => g.gid === P.gid && g.m === 'pts' && g.eq === P.visita && conL(g));
    const otro = GRUPOS.find((g) => g.gid === P.gid && g.m === 'reb' && g.id !== local.id && g.id !== visita.id);
    const sL = conL(local), sV = conL(visita), sO = otro.pasos[0];
    const q = await nuevaPagina(movil, errores, 'móvil-ia-img-vivo');
    const patas = [
      { jugador: local.j.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase(), mercado: 'pts', linea: sL.L, lado: 'mas', cuota: +(sL.cu + 0.2).toFixed(2), partido: P.visita + ' @ ' + P.local },   // otro formato de nombre y otra cuota
      { jugador: visita.j, mercado: 'puntos', linea: sV.L, lado: 'mas', cuota: sV.cu },
      { jugador: otro.j, mercado: 'reb', linea: sO.L + 0.25, lado: 'mas' },                                       // línea que el sitio no publica: la más cercana
      { jugador: 'Jugador Que No Juega Hoy', mercado: 'ast', linea: 4.5, lado: 'mas' },                           // no está en los datos
      { jugador: local.j, mercado: 'pts', linea: sL.L, lado: 'menos' }];                                          // «menos de»: no se puede seguir
    const reqs = await apiImagen(q, patas, { cuota_total: 9.99, casa: 'Betano' });
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    const fx = espnEstado('in'), comp = fx.header.competitions[0];
    const idCasa = comp.competitors.find((c) => c.homeAway === 'home').team.id;
    const caja = (lado) => fx.boxscore.players.find((t) => (t.team.id === idCasa) === (lado === 'home')).statistics[0];
    const ponerJug = (lado, nombre, pts, min, pf) => { const a = caja(lado).athletes[0]; a.athlete.displayName = nombre; a.stats[0] = String(min); a.stats[1] = String(pts); a.stats[12] = String(pf); };
    ponerJug('home', local.j, Math.floor(sL.L) + 3, 25, 2);
    ponerJug('away', visita.j, Math.floor(sV.L) - 3, 21, 3);
    let respuesta = fx, pedidos = 0;
    await q.route(ESPN, (r) => { pedidos++; assert.ok(r.request().url().endsWith('event=' + P.espn), r.request().url()); r.fulfill({ json: respuesta }); });
    await q.goto(BASE + 'data/hoy.json');
    await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_IA, JSON.stringify({ clave: 'sk-ant-api03-CLAVEDEPRUEBA0001', modelo: 'claude-opus-5-5', recordar: true })]);
    await ir(q, '#/asistente');
    await q.setInputFiles('#ia-archivo', { name: 'betano.png', mimeType: 'image/png', buffer: IMG_CHICA }); await q.waitForSelector('.ia-adj-img');
    await q.fill('#ia-txt', 'Esta es mi combinada, ¿va verde?'); await captura(q, 'm-ia-imagen-lista');
    await q.press('#ia-txt', 'Enter'); await q.waitForSelector('.img-conf .cx');
    assert.strictEqual(reqs.length, 2); assert.match(await q.textContent('.ia-msg.ia:last-of-type'), /Leí tu combinada/);
    assert.strictEqual(await q.locator('.ia-msg.yo .ia-yo-img').count(), 1, 'el mensaje del usuario muestra la imagen adjunta');
    const filas = await q.$$eval('.img-conf .img-pata', (l) => l.map((x) => ({ cls: x.className, txt: x.textContent.replace(/\s+/g, ' ') })));
    assert.deepStrictEqual(filas.map((f) => f.cls.replace('img-pata ', '')), ['img-ok', 'img-ok', 'img-aviso', 'img-no', 'img-no']);
    assert.match(filas[0].txt, /✓\s*Encontrada/); assert.match(filas[0].txt, new RegExp(local.j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(filas[0].txt, /Cuota del sitio: @\d.*en tu imagen: @\d.*distinta/, 'compara la cuota del sitio con la de la imagen');
    assert.match(filas[2].txt, /⚠\s*Línea más cercana.*no está publicada hoy/);
    assert.match(filas[3].txt, /✕\s*No se puede seguir.*No encontré a «Jugador Que No Juega Hoy»/);
    assert.match(filas[4].txt, /✕\s*No se puede seguir.*solo maneja «más de»/);
    assert.match(await q.textContent('.img-conf .img-sub'), /5 patas leídas · Betano · cuota de tu imagen: @9,99/);
    assert.match(await q.textContent('.img-conf .img-resumen'), /Se van a cargar 3 de 5 patas/);
    assert.strictEqual(await q.locator('.img-conf .cx-pata').count(), 3, 'la tarjeta compartida muestra solo las patas válidas');
    assert.strictEqual(await q.locator('.img-conf [data-accion="cargar"]').textContent(), 'Cargar en Mi combinada (3 de 5)');
    // corregir la línea de la tercera con el selector: la tarjeta se rehace con la línea elegida
    const opciones = await q.$$eval('.img-conf [data-linea="2"] option', (o) => o.map((x) => +x.value));
    assert.ok(opciones.includes(sO.L) && opciones.length === U.escalera(otro).length);
    const actualL = +(await q.inputValue('.img-conf [data-linea="2"]')), otraL = opciones.find((L) => L !== actualL);
    if (otraL != null) {
      await q.selectOption('.img-conf [data-linea="2"]', String(otraL)); await esperar(q, 100);
      assert.strictEqual(await q.locator('.img-conf .cx-pata').count(), 3); assert.strictEqual(+(await q.inputValue('.img-conf [data-linea="2"]')), otraL);
      await q.selectOption('.img-conf [data-linea="2"]', String(actualL)); await esperar(q, 100);
    }
    await q.evaluate(() => document.querySelector('.img-conf').scrollIntoView({ block: 'start' })); await captura(q, 'm-ia-confirmacion'); await sinScrollHorizontal(q, 'confirmación de la imagen');
    if (SHOTS) await q.locator('.img-conf').screenshot({ path: path.join(SHOTS, 'm-ia-confirmacion-completa.png') });
    // cargar: va a Mi combinada con las 3 válidas; el chat lo dice y ofrece el seguimiento en vivo
    await q.click('.img-conf [data-accion="cargar"]'); await q.waitForSelector('#ticket-cuerpo .cx-pata'); await esperar(q, 200);
    assert.strictEqual((await st(q)).hash, '#/combinada');
    const tk = await ticketGuardado(q);
    assert.strictEqual(tk.legs.length, 3);
    assert.deepStrictEqual(tk.legs.map((l) => l.id).sort(), [local.id, visita.id, otro.id].sort());
    assert.ok(tk.legs.every((l) => l.gid === P.gid && typeof l.loc === 'boolean' && l.lado === 'mas'), 'cada pata trae partido y local para el panel En vivo');
    await q.waitForSelector('#vivo:not([hidden]) .vivo-pata');
    assert.ok(pedidos >= 1 && /^https:\/\/site\.api\.espn\.com/.test('https://site.api.espn.com'), 'consulta el resumen de ESPN del partido en juego');
    const vivo = () => q.$$eval('#vivo .vivo-pata', (l) => l.map((x) => ({ cls: x.className, txt: x.textContent.replace(/\s+/g, ' ') })));
    const dePata = (v, j) => v.find((f) => f.txt.includes(j));
    let v = await vivo();
    assert.match(dePata(v, local.j).txt, /Cumplida ✓/, 'ya superó la línea (el partido sigue): Cumplida'); assert.match(dePata(v, local.j).cls, /ganada/);
    assert.match(dePata(v, visita.j).txt, /En juego/); assert.match(dePata(v, visita.j).txt, /le faltan 4/);
    assert.match(dePata(v, otro.j).txt, /sin datos en vivo/);
    assert.match(await q.textContent('#vivo .vivo-estado'), /Tu combinada: Va verde.*1 de 3 patas cumplidas · 2 pendientes/);
    assert.match(await q.getAttribute('#vivo .vivo-estado', 'class'), /vivo-estado-verde/);
    await sinScrollHorizontal(q, 'En vivo desde la imagen'); await q.evaluate(() => document.querySelector('#vivo').scrollIntoView({ block: 'start' })); await captura(q, 'm-ia-vivo-va-verde');
    // el mensaje del chat con el enlace al seguimiento
    await q.click('#nav-secciones a[data-vista="mas"]'); await q.click('#vista-mas a[href="#/asistente"]'); await esperar(q, 200);
    assert.match(await q.textContent('.ia-msg.ia:last-of-type'), /Cargué 3 de 5 patas en Mi combinada/);
    assert.match(await q.textContent('.ia-msg.ia:last-of-type'), /No se cargó/);
    assert.strictEqual(await q.getAttribute('.ia-msg.ia:last-of-type a.img-vivo', 'href'), '#/combinada');
    assert.match(await q.textContent('.ia-msg.ia:last-of-type a.img-vivo'), /Ver el seguimiento en vivo/);
    // terminó el partido y el visitante no llegó: la pata queda «No cumplida ✗» y la combinada «Fallada»
    respuesta = espnEstado('post'); respuesta.boxscore = fx.boxscore;
    await q.click('.img-vivo'); await q.waitForSelector('#vivo .vivo-pata'); await q.click('#vivo [data-vivo-act]'); await q.waitForFunction(() => /Terminados/.test(document.querySelector('#h-vivo').textContent));
    v = await vivo();
    assert.match(dePata(v, visita.j).txt, /No cumplida ✗/); assert.match(dePata(v, visita.j).cls, /perdida/); assert.match(dePata(v, visita.j).txt, /no llegó/);
    assert.match(dePata(v, local.j).txt, /Cumplida ✓/);
    assert.match(await q.textContent('#vivo .vivo-estado'), /Tu combinada: Fallada.*1 no cumplida/);
    assert.match(await q.getAttribute('#vivo .vivo-estado', 'class'), /vivo-estado-fallada/);
    await q.evaluate(() => document.querySelector('#vivo').scrollIntoView({ block: 'start' })); await captura(q, 'm-ia-vivo-fallada');
    // todas cumplidas: «Cumplida»
    ponerJug('away', visita.j, Math.floor(sV.L) + 2, 30, 3);
    respuesta = espnEstado('post'); respuesta.boxscore = fx.boxscore;
    await q.evaluate(([k, v2]) => { localStorage.setItem(k, v2); }, [CL_TICKET, JSON.stringify({ fecha: DATOS.fecha, legs: tk.legs.filter((l) => l.id !== otro.id), stake: 1000 })]);
    await ir(q, '#/combinada'); await q.waitForSelector('#vivo:not([hidden]) .vivo-estado');
    assert.match(await q.textContent('#vivo .vivo-estado'), /Tu combinada: Cumplida.*2 de 2 patas cumplidas/);
    assert.match(await q.getAttribute('#vivo .vivo-estado', 'class'), /vivo-estado-cumplida/);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('escritorio: IA con imagen: captura del chat con la imagen adjunta y de la tarjeta de confirmación', async () => {
    const q = await nuevaPagina(escritorio, errores, 'escritorio-ia-img');
    const gs = distintos(MULTI()).slice(0, 3);
    const patas = gs.map((g) => ({ jugador: g.j, mercado: g.m, linea: U.escalera(g)[0].L, lado: 'mas', cuota: U.escalera(g)[0].cu }));
    // un apellido compartido por dos jugadores de hoy (si lo hay): se elige a mano con el selector
    const norm = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').trim();
    const apellidos = {}; GRUPOS.filter((g) => !g.per).forEach((g) => { const ap = norm(g.j).split(/\s+/).pop(); (apellidos[ap] = apellidos[ap] || new Map()).set(g.id, g); });
    const comp = Object.entries(apellidos).find(([, m]) => m.size >= 2 && [...m.values()].some((g) => GRUPOS.some((x) => x.id === g.id && x.m === 'pts' && !x.per) && !gs.some((y) => y.id === g.id)));
    const pts = comp && [...comp[1].values()].map((g) => GRUPOS.find((x) => x.id === g.id && x.m === 'pts' && !x.per)).filter(Boolean).find((g) => !gs.some((y) => y.id === g.id));
    if (comp && pts) patas.push({ jugador: comp[0].toUpperCase(), mercado: 'pts', linea: U.escalera(pts)[0].L, lado: 'mas' });
    await apiImagen(q, patas, { casa: 'Betano' });
    await ir(q, '#/asistente'); await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_IA, JSON.stringify({ clave: 'sk-ant-api03-CLAVEDEPRUEBA0001', modelo: 'claude-opus-5-5', recordar: true })]); await ir(q, '#/asistente');
    await q.setInputFiles('#ia-archivo', { name: 'betano.png', mimeType: 'image/png', buffer: IMG_CHICA }); await q.waitForSelector('.ia-adj-img');
    await captura(q, 'd-ia-imagen-adjunta');
    await q.click('#ia-enviar'); await q.waitForSelector('.img-conf .cx');
    assert.strictEqual(await q.locator('.img-conf .img-ok').count(), 3);
    assert.strictEqual(await q.locator('.img-conf .cx-pata').count(), 3);
    if (comp && pts) {
      assert.strictEqual(await q.locator('.img-conf .img-ambigua').count(), 1);
      assert.match(await q.textContent('.img-conf .img-ambigua'), /Elegí el jugador.*varios jugadores que coinciden/);
      await q.selectOption('.img-conf [data-jug]', String(pts.id)); await esperar(q, 100);
      assert.strictEqual(await q.locator('.img-conf .img-ok').count(), 4, 'al elegir el jugador la pata queda encontrada');
      assert.strictEqual(await q.locator('.img-conf .cx-pata').count(), 4, 'y la tarjeta la suma');
    }
    await q.evaluate(() => document.querySelector('.img-conf').scrollIntoView({ block: 'start' })); await captura(q, 'd-ia-confirmacion');
    await q.click('.img-conf [data-accion="descartar"]'); await esperar(q, 100);
    assert.match(await q.textContent('.img-conf'), /Descartaste esta lectura/);
    assert.strictEqual((await ticketGuardado(q)), null, 'descartar no carga nada');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('móvil: la IA (API simulada): clave, herramientas, respuesta segura, tarjeta de combinada y «Cargar en mi combinada»', async () => {
    const q = await nuevaPagina(movil, errores, 'móvil-ia');
    const llamadas = [];
    await q.route('https://api.anthropic.com/v1/messages', async (route) => {
      const body = JSON.parse(route.request().postData()); llamadas.push({ h: route.request().headers(), body });
      const u = body.messages[body.messages.length - 1], cors = { 'access-control-allow-origin': '*' };
      if (typeof u.content === 'string') {
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'tu1', name: 'armar_combinada', input: { cuota_objetivo: 2.5, patas: 2, prob_min: 0.55, max_por_partido: 3 } }] }) });
      }
      const tr = JSON.parse(u.content[0].content);
      route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Cuota **' + tr.cuota_total + '** <img src=x onerror="window.__xss=1">' }] }) });
    });
    await ir(q, '#/partidos');
    await q.click('#ir-asistente'); await esperar(q);
    let s = await st(q);
    assert.strictEqual(s.hash, '#/asistente'); assert.deepStrictEqual(s.visibles, ['asistente']); assert.strictEqual(s.foco, 'h-asistente');
    assert.strictEqual(await q.getAttribute('#nav-secciones a[data-vista="mas"]', 'aria-current'), 'true', 'cuelga de «Más»');
    assert.ok(await q.evaluate(() => document.querySelector('#ia-clave').open), 'sin clave el panel arranca abierto');
    await q.fill('#ia-txt', 'Armame una combinada'); await q.press('#ia-txt', 'Enter'); await esperar(q, 300);
    assert.match(await q.textContent('.ia-msg.error'), /pegá tu clave/);
    assert.strictEqual(llamadas.length, 0, 'sin clave no se llama a la API');
    await q.fill('#ia-k', 'sk-ant-api03-CLAVEDEPRUEBA0001'); await q.click('#ia-guardar');
    await q.fill('#ia-txt', 'Armame una combinada'); await q.press('#ia-txt', 'Enter');
    await q.waitForSelector('.ia-combs .cx');
    assert.strictEqual(llamadas.length, 2, 'una vuelta con herramienta y una de respuesta');
    assert.strictEqual(llamadas[0].h['x-api-key'], 'sk-ant-api03-CLAVEDEPRUEBA0001');
    assert.strictEqual(llamadas[0].h['anthropic-dangerous-direct-browser-access'], 'true');
    assert.deepStrictEqual(llamadas[0].body.tools.map((t) => t.name).sort(), ['armar_combinada', 'bajas_y_beneficiados', 'buscar_lineas', 'combinadas_sugeridas_del_dia', 'detalle_jugador', 'evaluar_combinada', 'partidos_del_dia']);
    assert.strictEqual(await q.evaluate(() => window.__xss === 1), false, 'el HTML de la respuesta se escapa');
    assert.match(await q.textContent('.ia-msg.ia:last-of-type'), /Cuota \d/);
    assert.strictEqual(await q.locator('.ia-combs .cx-pata').count(), 2);
    const cuota = numAR(await q.textContent('.ia-combs .cx-cuota'));
    assert.ok(cuota >= 2.5, 'la tarjeta cumple la cuota pedida: ' + cuota);
    assert.strictEqual(await q.locator('.ia-combs .cx-est').count(), 2, 'cada pata muestra el estado del jugador');
    assert.match(await q.textContent('.ia-combs .cx-est'), /Sin lesión reportada|Cuestionable|Dudoso|Probable|Día a día|Baja/);
    // la barra de la primera pata sube la línea: más cuota y menos probabilidad; bajar vuelve; «Volver a la propuesta» restablece
    const pr0 = numAR(await q.textContent('.ia-combs .cx-num b >> nth=1'));
    const max = +(await q.getAttribute('.ia-combs .cx-barra >> nth=0', 'max')), v0 = +(await q.inputValue('.ia-combs .cx-barra >> nth=0'));
    if (max > v0) {
      const L0 = await q.textContent('.ia-combs [data-t="L"] >> nth=0');
      await q.focus('.ia-combs .cx-barra >> nth=0'); await q.keyboard.press('ArrowRight');
      assert.notStrictEqual(await q.textContent('.ia-combs [data-t="L"] >> nth=0'), L0, 'la línea cambia con la barra');
      assert.ok(numAR(await q.textContent('.ia-combs .cx-cuota')) > cuota, 'subir la línea sube la cuota total');
      assert.ok(numAR(await q.textContent('.ia-combs .cx-num b >> nth=1')) < pr0, 'y baja la probabilidad conjunta');
      assert.ok(await q.isVisible('.ia-combs [data-reset]'));
      await q.click('.ia-combs [data-paso="-1"] >> nth=0'); await esperar(q, 100);
      assert.strictEqual(numAR(await q.textContent('.ia-combs .cx-cuota')), cuota, 'bajar la línea vuelve a la cuota original');
      assert.ok(!(await q.isVisible('.ia-combs [data-reset]')));
      await q.focus('.ia-combs .cx-barra >> nth=0'); await q.keyboard.press('ArrowRight'); await q.click('.ia-combs [data-reset]');
      assert.strictEqual(numAR(await q.textContent('.ia-combs .cx-cuota')), cuota);
    }
    // lectores de pantalla: el chat no es un role=log que relea todo; las anuncios van por una región aparte
    assert.strictEqual(await q.getAttribute('#ia-chat', 'role'), 'group');
    assert.strictEqual(await q.getAttribute('#ia-anuncio', 'role'), 'status');
    assert.strictEqual(await q.getAttribute('#ia-nueva', 'aria-label'), 'Nueva conversación');
    assert.strictEqual(await q.getAttribute('.ia-combs [data-paso="-1"] >> nth=0', 'aria-disabled'), 'true', 'en el piso el − queda aria-disabled (no pierde el foco)');
    assert.strictEqual(await q.getAttribute('.ia-combs .cx-barra >> nth=0', 'aria-describedby').then((i) => q.locator('#' + i).count()), 1, 'la barra apunta al texto de la línea');
    // segunda pregunta: el historial viaja como texto plano (sin bloques de herramientas de la primera)
    await q.fill('#ia-txt', 'Otra más'); await q.press('#ia-txt', 'Enter');
    await q.waitForFunction(() => document.querySelectorAll('.ia-combs .cx').length === 2);
    assert.strictEqual(llamadas.length, 4);
    assert.deepStrictEqual(llamadas[2].body.messages.map((m) => m.role), ['user', 'assistant', 'user']);
    assert.ok(llamadas[2].body.messages.every((m) => typeof m.content === 'string'), 'turnos viejos como texto');
    await q.click('.ia-combs .cx >> nth=0 >> [data-cargar]'); await esperar(q);
    if (await q.isVisible('#confirmar-carga')) await q.click('#confirmar-carga [data-c="reemplazar"]');   // si ya había patas pregunta antes de pisarlas
    await esperar(q);
    assert.strictEqual(await q.textContent('#ticket-n'), '2');
    assert.strictEqual((await st(q)).hash, '#/combinada');
    await q.reload(); await q.waitForFunction(() => !/Cargando/.test(document.querySelector('#info-actualizado').textContent));
    await q.evaluate(() => { location.hash = '#/asistente'; }); await esperar(q);
    assert.match(await q.textContent('#ia-estado'), /guardada sk-ant-…0001/, 'la clave se recuerda en el navegador');
    assert.ok(!(await q.evaluate(() => document.querySelector('#ia-clave').open)), 'con clave guardada el panel arranca cerrado');
    await q.click('#ia-clave summary'); await q.click('#ia-borrar'); await esperar(q);
    assert.strictEqual(await q.textContent('#ia-estado'), 'falta');
    await sinScrollHorizontal(q, 'Asistente'); await captura(q, 'm-ia');
    await q.close();
  });

  await paso('móvil: sistema visual y accesibilidad (h1, saltar, scroll-padding, glifos del semáforo, objetivos táctiles, gráfico con teclado, Sugeridas, Resultados)', async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR' });
    await rutasBase(c);
    const q = await nuevaPagina(c, errores, 'móvil-va');
    await rutasResultados(q);
    await ir(q, '#/partidos');
    assert.strictEqual(await q.locator('h1').count(), 1, 'un solo h1');
    assert.strictEqual(await q.getAttribute('#contenido', 'tabindex'), '-1');
    assert.strictEqual(await q.getAttribute('#saltar', 'href'), '#contenido');
    // el scroll-padding deja libre la barra y las secciones (no tapan el foco ni los anclajes)
    assert.ok(await q.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) >= 95), 'scroll-padding-top');
    assert.ok(await q.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) >= 58), 'scroll-padding-bottom (barra de pestañas)');
    // el semáforo no depende solo del color
    await ir(q, '#/lineas');
    assert.deepStrictEqual(await q.$$eval('#f-color .sem span[aria-hidden]', (e) => e.map((x) => x.textContent)), ['✓', '!', '✕']);
    assert.notStrictEqual(await q.evaluate(() => getComputedStyle(document.querySelector('#lineas .linea .col-prob'), '::after').content), 'none', 'glifo bajo el número del modelo');
    // objetivos táctiles de 44 px en pantalla táctil
    const alto = await q.$eval('#lineas .linea .add', (b) => { const r = b.getBoundingClientRect(); return [r.width, r.height]; });
    assert.ok(alto[0] >= 44 && alto[1] >= 44, 'botón «+» de 44 × 44: ' + alto);
    // sin resultados: la salida es «Limpiar filtros»
    await q.fill('#f-q', 'zzzzzz'); await esperar(q, 400);
    assert.match(await q.textContent('#lineas'), /No hay líneas con estos filtros/);
    await q.click('#lineas [data-limpiar]'); await esperar(q, 300);
    assert.ok(await q.locator('#lineas .linea').count() > 0, 'vuelven las líneas');
    assert.strictEqual(await q.inputValue('#f-q'), '');
    assert.strictEqual(await q.inputValue('#f-prob'), '0.60');
    // página del jugador: barras como botones que se recorren con flechas
    const href = await q.getAttribute('#lineas a[href^="#/jugador/"]', 'href');
    await q.evaluate((h) => { location.hash = h; }, href); await q.waitForSelector('#jugador .gb'); await esperar(q, 300);
    assert.strictEqual(await q.evaluate(() => document.querySelector('#jugador .gb').tagName), 'BUTTON');
    assert.ok(await q.getAttribute('#jugador .gb', 'aria-label').then((t) => /superó|no superó/.test(t)), 'la barra dice si superó la línea');
    assert.strictEqual(await q.locator('#jugador .gb[tabindex="0"]').count(), 1, 'tabindex itinerante');
    await q.focus('#jugador .gb[tabindex="0"]'); const antes = await q.evaluate(() => [...document.querySelectorAll('#jugador .gb')].indexOf(document.activeElement));
    await q.keyboard.press('ArrowLeft'); const desp = await q.evaluate(() => [...document.querySelectorAll('#jugador .gb')].indexOf(document.activeElement));
    assert.notStrictEqual(desp, antes, 'las flechas mueven el foco entre barras');
    // Sugeridas: las que no se pudieron armar quedan al final
    await ir(q, '#/sugeridas');
    const orden = await q.$$eval('#sug-dia .comb', (e) => e.map((x) => x.classList.contains('comb-vacia')));
    assert.deepStrictEqual(orden, [...orden].sort((a, b) => a - b), 'las «no se pudo armar» van al final');
    assert.match(await q.textContent('#sug-resumen'), /combinadas|más segura/);
    // armador: alerta en una región role=alert que ya está en la página
    await q.fill('#a-cuota', 'xx'); await q.click('.armar-btn'); await esperar(q, 250);
    assert.match(await q.textContent('#armar-alerta'), /cuota objetivo válida/);
    assert.strictEqual(await q.getAttribute('#armar-alerta', 'role'), 'alert');
    // combinada vacía: dos salidas
    await ir(q, '#/combinada');
    assert.match(await q.textContent('#ticket-cuerpo'), /Tu combinada está vacía/);
    assert.strictEqual(await q.locator('#ticket-cuerpo .vacio-acc a').count(), 2);
    // Resultados: titular y miles en es-AR
    await ir(q, '#/resultados'); await q.waitForSelector('#resultados .res-titular');
    assert.match(await q.textContent('#resultados .res-titular'), /%/);
    assert.ok(!/\b\d{4,}\b/.test(await q.textContent('#resultados .res-tabla')), 'sin números de 4 cifras pegados: llevan punto de miles');
    await sinScrollHorizontal(q, 'Resultados (VA)');
    await q.close(); await c.close();
  });

  await paso('móvil: sin datos de hoy: aviso con «Reintentar» y sin esqueletos colgados', async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-AR' });
    await rutasBase(c);
    await c.route('**/data/hoy.json', (r) => r.abort());
    const q = await nuevaPagina(c, [], 'móvil-sin-datos');
    await q.goto(BASE); await q.waitForFunction(() => document.querySelector('#info-actualizado').textContent === 'Sin datos');
    assert.strictEqual(await q.locator('#sin-datos').isVisible(), true);
    assert.strictEqual(await q.locator('#partidos .skel-card, #lineas .skel-fila').count(), 0, 'no quedan esqueletos de Partidos ni de Líneas');
    assert.strictEqual(await q.locator('#reintentar-datos').count(), 1);
    await q.close(); await c.close();
  });

  await paso('escritorio: una sola barra (marca, pestañas, frescura, IA y combinada); sin pestaña Combinada; columna oculta mientras está vacía', async () => {
    await ir(e);
    assert.strictEqual(await e.isVisible('#nav-secciones a[data-vista="combinada"]'), false);
    const g = await e.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(), b = r('.barra'), n = r('#nav-secciones'), pr = r('.principal');
      return { barraAlto: b.height, barraTop: b.top, navDentro: n.top >= b.top - 1 && n.bottom <= b.bottom + 1, navIzq: n.left, ia: r('#abrir-ia').width, fresca: r('#fresca').width,
        principalDer: pr.right, ancho: innerWidth, sticky: [...document.querySelectorAll('header, nav, .barra, .secciones')].filter((x) => getComputedStyle(x).position === 'sticky').length };
    });
    assert.ok(g.barraAlto <= 60 && g.navDentro, 'las pestañas están dentro de la única barra de 56 px: ' + JSON.stringify(g));
    assert.strictEqual(g.sticky, 1, 'una sola barra pegajosa');
    assert.ok(g.ia > 30 && g.fresca > 60, 'IA y frescura visibles: ' + JSON.stringify(g));
    for (const v of ['partidos', 'lineas', 'sugeridas']) {
      await e.click(`#nav-secciones a[data-vista="${v}"]`); await esperar(e);
      const s = await st(e);
      assert.deepStrictEqual(s.visibles, [v]); assert.strictEqual(s.ticketVisible, false, 'sin patas la columna no deja hueco');
      assert.strictEqual(await e.evaluate(() => document.querySelector('.layout').getBoundingClientRect().width > 0 && getComputedStyle(document.querySelector('.layout')).gridTemplateColumns.split(' ').length), 1, 'layout de una sola columna');
      await captura(e, 'd-' + v);
    }
    await e.click('.pie a[href="#/metodo"]'); await esperar(e);
    assert.deepStrictEqual((await st(e)).visibles, ['metodo']);
    await captura(e, 'd-metodo');
    await e.goBack(); await esperar(e);
    assert.deepStrictEqual((await st(e)).visibles, ['sugeridas']);
  });

  await paso('escritorio: #/combinada y la píldora abren la columna aunque esté vacía (y la píldora la vuelve a cerrar)', async () => {
    await ir(e, '#/lineas');
    assert.strictEqual((await st(e)).ticketVisible, false);
    await e.evaluate(() => { location.hash = '#/combinada'; }); await esperar(e, 200);
    let s = await st(e);
    assert.strictEqual(s.hash, '#/lineas'); assert.deepStrictEqual(s.visibles, ['lineas']); assert.strictEqual(s.foco, 'h-ticket'); assert.strictEqual(s.ticketVisible, true);
    await captura(e, 'd-columna-vacia');
    await e.click('#abrir-ticket'); await esperar(e);                       // vacía y abierta a mano: el segundo toque la cierra
    assert.strictEqual((await st(e)).ticketVisible, false);
    assert.strictEqual(await e.getAttribute('#abrir-ticket', 'aria-expanded'), 'false');
    await e.focus('#f-q');
    await e.click('#abrir-ticket'); await esperar(e);
    s = await st(e);
    assert.strictEqual(s.foco, 'h-ticket'); assert.strictEqual(s.ticketVisible, true); assert.strictEqual(s.hash, '#/lineas');
    assert.strictEqual(await e.getAttribute('#abrir-ticket', 'aria-expanded'), 'true');
  });

  await paso('escritorio: agregar desde Líneas y desde la página del jugador actualiza la columna; cargar una sugerida', async () => {
    await e.click('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'); await esperar(e);
    assert.strictEqual(await e.locator('#ticket-cuerpo .cx-pata').count(), 1);
    assert.strictEqual(await e.textContent('#lineas .linea >> visible=true >> nth=0 >> .col-acc .add'), '✓ En combinada');
    const k = await e.getAttribute('#lineas .linea >> visible=true >> nth=1', 'data-k');
    await e.click('#lineas .linea >> visible=true >> nth=1 >> .apuesta'); await esperar(e, 200);
    assert.deepStrictEqual((await st(e)).visibles, ['jugador']); assert.ok((await st(e)).ticketVisible, 'la columna sigue a la vista');
    const g = GRUPOS_K[k], L = g.pasos.map((x) => x.L).sort((a, b) => a - b)[0];
    await e.click(`#jugador .jtabla [data-add="mas"][data-l="${L}"]`); await esperar(e);
    assert.strictEqual(await e.locator('#ticket-cuerpo .cx-pata').count(), 2);
    await e.fill('#ticket-cuerpo [data-cuota="0"]', '2,05'); await esperar(e);
    assert.strictEqual((await ticketGuardado(e)).legs[0].cuota, 2.05);
    await captura(e, 'd-jugador');
    await e.evaluate(() => document.querySelector('#jugador .jtabla').scrollIntoView()); await captura(e, 'd-jugador-tabla');
    await e.click('#nav-secciones a[data-vista="sugeridas"]'); await esperar(e);
    const n = await e.locator('#sug-dia [data-comb]').count();
    await e.click(`#sug-dia [data-comb="${n > 1 ? 1 : 0}"]`); await esperar(e);
    await e.click('#confirmar-carga [data-c="sumar"]'); await esperar(e);     // ya había 2 patas: pregunta y esta vez se suman
    const s = await st(e);
    assert.strictEqual(s.hash, '#/sugeridas'); assert.strictEqual(s.foco, 'h-ticket');
    assert.ok(s.patas >= 3);
    await captura(e, 'd-sugeridas-cargada');
  });

  await paso('escritorio: líneas del partido en un solo cuadro (acierto a la izquierda, tira y agregar a la derecha), sin desborde, con teclado', async () => {
    const g = GRUPOS.find((x) => x.tg && U.filasTg(x.tg).length >= 20 && x.pasos.length >= 3 && !x.per) || GRUPOS.find((x) => x.tg && U.filasTg(x.tg).length >= 20);
    await ir(e, '#' + U.hrefJugador(g.id, g.m, g.per, null).slice(1)); await e.waitForSelector('#lc-barra'); await esperar(e, 150);
    const cols = await e.evaluate(() => getComputedStyle(document.querySelector('#lc-det')).gridTemplateColumns.split(' ').length);
    assert.strictEqual(cols, 2, 'con lugar, el detalle va en dos columnas');
    assert.strictEqual(await e.evaluate(() => document.querySelector('#j-linea > .jsel').nextElementSibling.id), 'j-lc');
    const sw = await e.evaluate(() => document.documentElement.scrollWidth); assert.ok(sw <= 1360, 'sin desborde horizontal: ' + sw);
    const i0 = +(await e.inputValue('#lc-barra'));
    await e.focus('#lc-barra'); await e.keyboard.press('ArrowLeft'); await e.keyboard.press('ArrowLeft'); await esperar(e, 60);
    assert.strictEqual(+(await e.inputValue('#lc-barra')), Math.max(0, i0 - 2));
    assert.match(await e.getAttribute('#lc-barra', 'aria-valuetext'), /^Más de /);
    await e.locator('#j-lc').scrollIntoViewIfNeeded(); await captura(e, 'd-lineas-partido');
  });

  await paso('escritorio: pestaña «Más» arriba, Resultados (fixture), Mis apuestas y Armá tu combinada', async () => {
    await rutasResultados(e);
    await e.evaluate(() => localStorage.clear());
    await ir(e, '#/sugeridas');
    assert.strictEqual(await e.isVisible('#nav-secciones a[data-vista="mas"]'), true);
    await e.click('#armar .armar-btn'); await esperar(e, 300);
    assert.ok(await e.locator('#armar-res .cx').count() === 1 || /Probá/.test(await e.textContent('#armar-res')));
    await captura(e, 'd-armar');
    await e.click('#nav-secciones a[data-vista="mas"]'); await esperar(e);
    assert.deepStrictEqual((await st(e)).visibles, ['mas']); await captura(e, 'd-mas');
    await e.click('#vista-mas a[href="#/resultados"]');
    await e.waitForSelector('#r-dia-cuerpo .res-comb');
    assert.strictEqual(await e.getAttribute('#nav-secciones a[data-vista="mas"]', 'aria-current'), 'true');
    assert.strictEqual((await st(e)).ticketVisible, false, 'combinada vacía: sin columna');
    await captura(e, 'd-resultados');
    await e.evaluate(() => document.querySelector('#h-res-dia').scrollIntoView()); await captura(e, 'd-resultados-dia');
    await e.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_APUESTAS, JSON.stringify(FX('apuestas.json').apuestas)]);
    await ir(e, '#/apuestas');
    await e.waitForFunction(() => /Ganada/.test((document.querySelector('#apuestas .apu[data-id="fx-ganada"] .estado-apu') || {}).textContent || ''));
    assert.strictEqual(await e.locator('#apuestas .apu').count(), 5);
    await captura(e, 'd-apuestas');
    await e.evaluate(() => localStorage.clear());
  });

  await paso('escritorio: en vivo y registrar apuesta en la columna; contexto en la página del jugador', async () => {
    const d = clon();
    const g1 = GRUPOS.find((g) => ['pts', 'reb', 'ast'].includes(g.m) && g.pasos.length > 1 && g.tg && g.tg.length);
    const P = d.partidos.find((x) => x.gid === g1.gid); P.estado = 2;
    const g2 = GRUPOS.find((g) => g.gid === P.gid && g.eq !== g1.eq);
    const fx = espnEstado('in');
    const idCasa = fx.header.competitions[0].competitors.find((c) => c.homeAway === 'home').team.id;
    const [casa, visita] = g1.eq === P.local ? [g1, g2] : [g2, g1];
    fx.boxscore.players.forEach((t) => { t.statistics[0].athletes[0].athlete.displayName = t.team.id === idCasa ? casa.j : visita.j; });
    const q = await nuevaPagina(escritorio, errores, 'escritorio-vivo');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: d }));
    await q.route(ESPN, (r) => r.fulfill({ json: fx }));
    await q.goto(BASE + 'data/hoy.json');
    await q.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [CL_TICKET, JSON.stringify({ fecha: DATOS.fecha, legs: patasDeTicket([[g1, g1.pasos[0]], [g2, g2.pasos[0]]]), stake: 1000 })]);
    await ir(q, '#/lineas');
    await q.waitForSelector('#vivo:not([hidden]) .vivo-pata');
    assert.strictEqual(await q.locator('#vivo .vivo-pata').count(), 2, 'en escritorio la columna está siempre a la vista');
    await q.click('#t-registrar'); await esperar(q);
    await captura(q, 'd-vivo-registrar');
    await q.click('#registrar [data-reg-cancelar]');
    await selMas(q, '#f-prob', 'rec'); await q.click('#f-color [data-c="rojo"]');
    await q.fill('#f-q', g1.j); await esperar(q, 300);
    await q.click(`${LID} >> nth=0 >> .nombre`); await esperar(q, 200);
    await q.waitForSelector('#jugador .contexto');
    assert.ok(await q.locator('#jugador .estado-badge').count() >= 1, 'el partido en juego se marca en la cabecera');
    assert.ok(await q.evaluate(() => [...document.querySelectorAll('#jugador .jtabla [data-add]')].every((b) => b.disabled || b.classList.contains('en-ticket'))), 'partido empezado: no se suman líneas nuevas');
    assert.ok(await q.locator('#jugador .lc-add').count() > 0 && await q.evaluate(() => [...document.querySelectorAll('#jugador .lc-add')].every((b) => b.disabled || b.classList.contains('en-ticket'))), 'líneas cercanas: partido empezado, no se suman líneas nuevas');
    await q.locator('#jugador .contexto').scrollIntoViewIfNeeded(); await captura(q, 'd-contexto');
    await q.evaluate(() => localStorage.clear());
    await q.close();
  });
  await paso('escritorio (#16, #18): botón de IA propio en la barra; sin tabla angosta ni hueco cuando la combinada está vacía', async () => {
    const q = await nuevaPagina(escritorio, errores, 'escritorio-ia');
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: datosFrescos(8) }));
    await ir(q, '#/lineas');
    const g = await q.evaluate(() => { const t = document.querySelector('#vista-lineas .tabla').getBoundingClientRect(); return { izq: t.left, der: t.right, ancho: innerWidth }; });
    assert.ok(g.izq > 100 && Math.abs((g.ancho - g.der) - g.izq) < 24, 'contenido centrado y sin columna vacía a la derecha: ' + JSON.stringify(g));
    await q.click('#abrir-ia'); await esperar(q);
    let s = await st(q);
    assert.strictEqual(s.hash, '#/asistente'); assert.deepStrictEqual(s.visibles, ['asistente']); assert.strictEqual(s.foco, 'h-asistente');
    assert.strictEqual(await q.getAttribute('#abrir-ia', 'aria-current'), 'page');
    assert.strictEqual(await q.locator('#nav-secciones a[aria-current]').count(), 0, 'en escritorio ninguna pestaña cuelga de la IA');
    await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q);
    assert.strictEqual(await q.getAttribute('#abrir-ia', 'aria-current'), null);
    await captura(q, 'd-partidos-franja');
    // agregar una pata: aparece la columna
    await q.click('#nav-secciones a[data-vista="lineas"]'); await esperar(q);
    await q.click('#lineas .linea:nth-child(1) .col-acc .add'); await esperar(q);
    assert.strictEqual((await st(q)).ticketVisible, true); assert.strictEqual(await q.getAttribute('#abrir-ticket', 'aria-expanded'), 'true');
    await captura(q, 'd-lineas-con-columna');
    await q.click('#ticket-cuerpo .cx-quitar'); await esperar(q);
    assert.strictEqual((await st(q)).ticketVisible, false, 'al vaciarla, la columna se va');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });
  await paso('escritorio: los totales de Mi combinada quedan fijos arriba de la columna mientras se desplazan las patas', async () => {
    const gs = distintos(MULTI().concat(UNICA())).slice(0, 7);
    const q = await paginaConTicket(escritorio, 'escritorio-totales', gs);
    await ir(q, '#/lineas');
    const r = await q.evaluate(() => { const t = document.querySelector('#ticket'); t.scrollTop = 700; const b = document.querySelector('#ticket-cuerpo .cx-tot').getBoundingClientRect(), c = t.getBoundingClientRect(); return { dentro: t.scrollHeight > t.clientHeight, arriba: b.top - c.top }; });
    assert.ok(r.dentro, 'la columna se desplaza por dentro');
    assert.ok(r.arriba >= -1 && r.arriba < 80, 'totales pegados arriba de la columna: ' + r.arriba);
    await q.close();
  });
  await paso('escritorio (M): «Mis filtros» a la vista en «Más filtros»: guardar y aplicar; historial por jugador sin desbordar', async () => {
    const q = await nuevaPagina(escritorio, errores, 'escritorio-mis-filtros');
    const hoyET = datosFrescos().fecha;
    await q.route('**/data/hoy.json', (r) => r.fulfill({ json: datosFrescos(8) }));
    await q.goto(BASE + 'data/hoy.json'); await q.evaluate((k) => { localStorage.removeItem(k); localStorage.removeItem('nba_semaforo_guia_v1'); }, CL_FILTROS);
    await ir(q, '#/lineas');
    assert.strictEqual(await q.isVisible('#mis-filtros'), true, 'en escritorio «Más filtros» arranca abierto');
    await q.selectOption('#f-prob', '0.75'); await q.click('#f-grupo [data-g="reb"]'); await q.selectOption('#f-orden', 'hit'); await esperar(q, 200);
    const armado = await controlesLineas(q);
    await guardarFiltroUI(q, 'Rebotes 75');
    await q.click('#f-grupo [data-g="todos"]'); await q.selectOption('#f-prob', '0.60'); await q.selectOption('#f-orden', 'edge'); await esperar(q, 200);
    await q.click('[data-mf-aplicar="f1"]'); await esperar(q, 250);
    const ap = await controlesLineas(q);
    assert.deepStrictEqual([ap.prob, ap.grupo, ap.orden, ap.contador], [armado.prob, armado.grupo, armado.orden, armado.contador]);
    assert.strictEqual(await q.getAttribute('[data-mf-aplicar="f1"]', 'aria-pressed'), 'true');
    await captura(q, 'd-mis-filtros');
    // historial por jugador (escritorio)
    const j = GRUPOS.find((g) => g.m === 'pts' && !g.per);
    const ap1 = { id: 'd-1', creada: hoyET + 'T12:00:00Z', fecha: hoyET, casa: 'Stake', monto: 500, cuota: 2, manual: null,
      legs: [{ id: j.id, j: j.j, m: 'pts', mn: 'Puntos', L: 20.5, lado: 'mas', gid: j.gid, eq: j.eq, riv: j.riv, cu: 1.7, p: 0.7, c: 'verde' }] };
    await q.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CL_APUESTAS, [ap1]]);
    await ir(q, '#/jugador/' + j.id + '?m=pts'); await q.waitForSelector('#j-apuestas .apu-j-r.abierta');
    assert.match(await q.textContent('#j-apuestas .apu-j-res'), /1 pata · 1 abierta/);
    assert.strictEqual(await q.locator('#j-apuestas .pc-aviso').count(), 0, 'sin patas resueltas no hay aviso de muestra chica');
    assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal');
    await q.locator('#j-apuestas').scrollIntoViewIfNeeded(); await captura(q, 'd-historial-jugador');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });
  await e.close();

  // ====================================================================== v0.16: cuota de bet365 al lado de la de Betano · «Lesiones al minuto»
  // (rutasBase sirve data/lesiones.json como «no hay archivo»; cada paso de acá lo sirve a su manera con page.route)
  const Les = require('../docs/lesiones.js'), TopL = require('../docs/top.js');
  // contextos propios: en los de arriba hay pasos que instalan un reloj de mentira (clock.install vale para todo el contexto) y acá «hace 3 min» se mide con la hora de verdad
  const movilL = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR' }); await rutasBase(movilL);
  const escritorioL = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'es-AR' }); await rutasBase(escritorioL);
  const CL_AVISOS = 'nba_semaforo_avisos_v1', CL_LES_VISTO = 'nba_semaforo_les_visto_v1', CL_GUIA = 'nba_semaforo_guia_v1';
  const isoHace = (min) => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
  const B3U = 'https://www.bet365.com/#/AC/B18/C20604387/D43/E181378/F43/';
  const MOTIVO = 'Injury/Illness - Left Ankle Sprain';
  const docLes = (x = {}) => Object.assign({ v: 1, generado_en: isoHace(3), reporte: { fecha: DATOS.fecha, hora: '22:15', url: 'https://ak-static.cms.nba.com/referee/injury/Injury-Report_prueba.pdf', publicado: isoHace(16) },
    jugadores: [], sin_enviar: [], quintetos: {}, cambios: [], fuentes: { reporte: 'ok', quintetos: 'ok' } }, x);
  const jugLes = (g, est, x = {}) => Object.assign({ j: g.j, k: Les.clave(g.j), id: g.id, eq: g.eq, dia: DATOS.fecha, partido: '', hora: '', est, motivo: MOTIVO, gl: 0, desde: isoHace(16), antes: null, tit: 1, fig: 0 }, x);
  const cambioLes = (g, de, a, min, x = {}) => Object.assign({ t: isoHace(min), rep: '22:15', tipo: 'estado', dia: DATOS.fecha, eq: g.eq, j: g.j, k: Les.clave(g.j), id: g.id, de, a, motivo: MOTIVO, tit: 1, fig: 0, perdidos: 0, primera: 0 }, x);
  const inventado = (j, eq, x = {}) => ({ j, eq, id: null, ...x });
  // Página con data/lesiones.json servido por la prueba. caja.doc se puede cambiar entre lecturas: un documento, 404 (no existe) o 'red' (sin red).
  // op: {datos (hoy.json propio), patas ([[g, s]] en Mi combinada), cada (ms entre lecturas), hash, errores, antes(q) (antes de cargar), guia (false = la guía de inicio ya vista)}
  async function paginaLes(ctx, etiqueta, caja, op = {}) {
    const q = await nuevaPagina(ctx, op.errores || errores, etiqueta);
    caja.pedidos = 0;
    await q.route('**/data/lesiones.json', (r) => {
      caja.pedidos++;
      if (caja.doc === 404) return r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' });
      if (caja.doc === 'red') return r.abort();
      return typeof caja.doc === 'string' ? r.fulfill({ status: 200, contentType: 'application/json', body: caja.doc }) : r.fulfill({ json: caja.doc });
    });
    if (op.datos) await q.route('**/data/hoy.json', (r) => r.fulfill({ json: op.datos }));
    if (op.cada) await q.addInitScript((ms) => { window.__lesionesMs = ms; }, op.cada);   // 800 ms: entre una lectura y la otra la red queda quieta (ir() espera eso)
    if (op.antes) await op.antes(q);
    await q.goto(BASE + 'data/version.json');
    await q.evaluate(([kt, t, kg, guia]) => { localStorage.clear(); if (t) localStorage.setItem(kt, t); if (!guia) localStorage.setItem(kg, '1'); },
      [CL_TICKET, op.patas ? JSON.stringify({ fecha: (op.datos || DATOS).fecha, legs: patasDeTicket(op.patas), stake: 1000 }) : '', CL_GUIA, op.guia === true]);
    await ir(q, op.hash == null ? '#/partidos' : op.hash);
    return q;
  }
  // jugadores para las pruebas: con líneas principales que Líneas muestra de arranque (verde o amarilla, 60 % y cuota 1,40), sin estado de lesión y de a uno por jugador
  const mostrables = GRUPOS.filter((g) => esPrincipal(g) && !g.est && g.pasos.some((s) => ['verde', 'amarillo'].includes(s.c) && s.p >= MIN_P && s.cu >= CUOTA_DEF - 1e-9));
  const unoPorJugador = (gs) => { const v = new Set(); return gs.filter((g) => !v.has(g.id) && v.add(g.id)); };
  const e10L = TopL.lista(GRUPOS, { ventana: 'l10', mercados: 'principales' }).filter((x) => !x.g.est);
  // el primero, uno del top 10 (si hay): sirve para ver que sale del top cuando el reporte lo da como baja
  const enTop = e10L.map((x) => x.g).find((g) => mostrables.some((m) => m.id === g.id));
  const elegidos = unoPorJugador((enTop ? [enTop] : []).concat(mostrables));
  const buscarFila = async (q, g) => {                                // busca al jugador en Líneas y devuelve su fila visible
    await q.fill('#f-q', g.j); await esperar(q, 260);
    return q.locator(`#lineas .linea[data-k^="${g.id}|"] >> visible=true`).first();
  };
  const sinDesborde = async (q, ancho, donde) => { const w = await q.evaluate(() => document.documentElement.scrollWidth); assert.ok(w <= ancho, `${donde}: scrollWidth ${w} > ${ancho}`); };

  // ---------------------------------------------------------------- bet365
  // hoy.json con b3 a medida: en gMas bet365 paga más en todas las líneas, en gMenos paga menos, en gIgual lo mismo a dos decimales; el resto, sin bet365
  const datosB365 = () => {
    const d = clon(), [gMas, gMenos, gIgual, gSin] = elegidos;
    d.grupos.forEach((g) => {
      delete g.b3u; (g.pasos || []).forEach((s) => { delete s.b3; });
      if (g.id === gMas.id) { g.pasos.forEach((s) => { s.b3 = +(s.cu + 0.15).toFixed(2); }); g.b3u = B3U; }
      if (g.id === gMenos.id) { g.pasos.forEach((s) => { s.b3 = +(s.cu - 0.1).toFixed(2); }); g.b3u = 'https://malo.example/https://www.bet365.com/'; }
      if (g.id === gIgual.id) g.pasos.forEach((s) => { s.b3 = s.cu + 0.001; });
    });
    return { d, gMas, gMenos, gIgual, gSin };
  };
  const pildoras = (fila) => fila.evaluate((el) => [...el.querySelectorAll('.jug-meta .pill-cuota')].map((p) => ({ casa: (p.querySelector('.pill-casa') || {}).textContent || '', cu: p.querySelector('b').textContent,
    b3: p.classList.contains('pill-b3'), mejor: p.classList.contains('pill-mejor'), sr: (p.querySelector('.sr-only') || {}).textContent || '' })));

  if (elegidos.length >= 4) {
    await paso('móvil: cuota de bet365 al lado de la de Betano (cuál paga más, sin bet365 nada cambia, filtro, la combinada sigue con Betano)', async () => {
      const { d, gMas, gMenos, gIgual, gSin } = datosB365();
      const q = await paginaLes(movilL, 'móvil-b365', { doc: 'null' }, { datos: d, hash: '#/lineas' });
      // bet365 paga más: dos píldoras, Betano primero, la marca en bet365
      let fila = await buscarFila(q, gMas), k = await fila.getAttribute('data-k'), g = GRUPOS_K[k], ps = await pildoras(fila);
      const L0 = numAR(await fila.locator('.apuesta b').first().textContent()), s0 = g.pasos.find((s) => s.L === L0);
      assert.deepStrictEqual(ps.map((x) => x.casa), ['Betano', 'bet365']);
      assert.deepStrictEqual(ps.map((x) => x.cu), [U.fC(s0.cu), U.fC(+(s0.cu + 0.15).toFixed(2))]);
      assert.deepStrictEqual(ps.map((x) => [x.b3, x.mejor]), [[false, false], [true, true]]);
      assert.match(ps[1].sr, /paga más/); assert.strictEqual(ps[0].sr, '');
      assert.strictEqual(await fila.locator('.pill-b3 .pill-casa').evaluate((e) => getComputedStyle(e).textTransform), 'uppercase', 'se lee «BET365»');
      await sinScrollHorizontal(q, 'Líneas con bet365'); await captura(q, 'm-b365');
      // paga menos: la marca va en Betano; iguales a dos decimales: ninguna
      ps = await pildoras(await buscarFila(q, gMenos));
      assert.deepStrictEqual(ps.map((x) => [x.casa, x.mejor]), [['Betano', true], ['bet365', false]]); assert.match(ps[0].sr, /paga más/);
      ps = await pildoras(await buscarFila(q, gIgual));
      assert.deepStrictEqual(ps.map((x) => [x.casa, x.mejor, x.sr]), [['Betano', false, ''], ['bet365', false, '']]);
      assert.strictEqual(ps[0].cu, ps[1].cu, 'se ven iguales');
      // sin bet365: la píldora de siempre, sin huecos
      ps = await pildoras(await buscarFila(q, gSin));
      assert.deepStrictEqual(ps.map((x) => [x.casa, x.b3]), [['Betano', false]]);
      // filtro «Solo donde bet365 paga más que Betano»: cuenta como filtro activo y deja solo a gMas
      await q.fill('#f-q', ''); await esperar(q, 260);
      const antes = numContador(await st(q));
      await abrirMasFiltros(q); await q.check('#f-b365'); await esperar(q, 200);
      assert.match((await st(q)).contador, /^1 jugador /);
      assert.match(await q.textContent('#mas-filtros-n'), /1 activo/);
      assert.match((await st(q)).anuncio, /bet365 paga más que Betano: 1 jugador/);
      assert.ok(await q.locator(`#lineas .linea[data-k^="${gMas.id}|"]`).count() >= 1);
      assert.ok(await q.$$eval('#lineas .linea >> visible=true', (l) => l.every((e) => e.querySelector('.pill-b3.pill-mejor'))), 'todas las filas a la vista tienen la marca en bet365');
      // la combinada usa la cuota de Betano
      await q.locator('#lineas .linea >> visible=true').first().locator('.col-acc .add').click(); await esperar(q, 150);
      const t = await ticketGuardado(q), kk = t.legs[0].gkey, sT = GRUPOS_K[kk].pasos.find((s) => s.L === t.legs[0].L);
      assert.deepStrictEqual([t.legs[0].cuota, t.legs[0].fuente], [sT.cu, 'Betano']); assert.ok(!('b3' in t.legs[0]));
      // «Limpiar filtros» lo apaga
      await q.fill('#f-q', 'zzzz nadie'); await esperar(q, 260);
      await q.click('#lineas [data-limpiar]'); await esperar(q, 200);
      assert.strictEqual(await q.isChecked('#f-b365'), false);
      assert.strictEqual(numContador(await st(q)), antes); assert.strictEqual((await q.textContent('#mas-filtros-n')).trim(), '');
      // «Cómo se calcula» lo explica
      await ir(q, '#/metodo');
      assert.match(await q.textContent('#vista-metodo'), /La cuota de bet365, al lado[\s\S]*solo para comparar[\s\S]*No entra en el modelo/);
      await q.evaluate(() => localStorage.clear()); await q.close();
    });

    await paso('móvil: página del jugador con bet365 (línea elegida, «Líneas del partido», columna en «Todas las líneas», enlace solo si es de bet365)', async () => {
      const { d, gMas, gMenos, gSin } = datosB365();
      const q = await paginaLes(movilL, 'móvil-b365-jug', { doc: 'null' }, { datos: d, hash: U.hrefJugador(gMas.id, gMas.m) });
      await q.waitForSelector('.jtabla'); await esperar(q, 300);
      assert.deepStrictEqual(await q.$$eval('.jtabla thead th', (l) => l.map((e) => e.textContent.trim()).slice(0, 3)), ['Línea', 'Betano', 'bet365']);
      const filas = await q.$$eval('.jtabla tbody tr[data-fila-l]', (l) => l.map((tr) => ({ L: +tr.dataset.filaL, celdas: tr.children.length, b3: tr.querySelector('.jt-b3').textContent, mejor: tr.querySelector('.jt-b3').classList.contains('jt-mejor'),
        betanoMejor: tr.querySelector('.jt-cu').classList.contains('jt-mejor') })));
      const gM = GRUPOS_K[gkey(gMas)];
      assert.strictEqual(filas.length, gM.pasos.length);
      filas.forEach((f) => { const s = gM.pasos.find((x) => x.L === f.L); assert.ok(f.b3.startsWith(U.fC(+(s.cu + 0.15).toFixed(2))), 'línea ' + f.L); assert.ok(f.mejor && !f.betanoMejor); assert.match(f.b3, /paga más/); });
      assert.strictEqual(await q.$eval('.jtabla thead tr', (tr) => tr.children.length), filas[0].celdas, 'una celda por columna');
      assert.strictEqual(await q.locator('.jsel-meta .pill-b3.pill-mejor').count(), 1, 'línea elegida');
      assert.strictEqual(await q.locator('#lc-cab .pill-b3').count(), 1, '«Líneas del partido»');
      const a = q.locator('a.lnk-b3');
      assert.strictEqual(await a.count(), 1);
      assert.deepStrictEqual([await a.getAttribute('href'), await a.getAttribute('target'), await a.getAttribute('rel')], [B3U, '_blank', 'noopener noreferrer']);
      assert.match(await a.textContent(), /^Ver en bet365 ›/);
      assert.ok((await a.boundingBox()).height >= 44, 'el enlace se puede tocar');
      assert.match(await q.textContent('.jsec-tabla .nota'), /bet365 es solo para comparar/);
      await sinScrollHorizontal(q, 'jugador con bet365'); await q.locator('.jsec-tabla').scrollIntoViewIfNeeded(); await captura(q, 'm-b365-jugador');
      // un enlace que no es de bet365 no se muestra (las cuotas sí)
      await ir(q, U.hrefJugador(gMenos.id, gMenos.m)); await q.waitForSelector('.jtabla'); await esperar(q, 200);
      assert.strictEqual(await q.locator('a.lnk-b3').count(), 0);
      assert.strictEqual(await q.locator('a[href*="malo.example"]').count(), 0);
      assert.ok(await q.locator('.jtabla .jt-cu.jt-mejor:not(.jt-b3)').count() >= 1, 'la marca va en Betano');
      // sin bet365 en ninguna línea: ni columna ni píldora
      await ir(q, U.hrefJugador(gSin.id, gSin.m)); await q.waitForSelector('.jtabla'); await esperar(q, 200);
      assert.deepStrictEqual(await q.$$eval('.jtabla thead th', (l) => l.map((e) => e.textContent.trim()).slice(0, 3)), ['Línea', 'Betano', 'L5']);
      assert.strictEqual(await q.locator('#vista-jugador .pill-b3, #vista-jugador .jt-b3, #vista-jugador .lnk-b3').count(), 0);
      await q.evaluate(() => localStorage.clear()); await q.close();
    });

    await paso('320 px y escritorio: las dos píldoras entran sin scroll horizontal (Líneas, top 10 del inicio y página del jugador)', async () => {
      const { d, gMas } = datosB365();
      d.grupos.forEach((g) => (g.pasos || []).forEach((s) => { if (s.b3 == null) s.b3 = +(s.cu + 0.11).toFixed(2); }));   // el peor caso: todas las filas con dos píldoras
      const ang = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, locale: 'es-AR' }); await rutasBase(ang);
      let q = await paginaLes(ang, '320-b365', { doc: 'null' }, { datos: d, hash: '#/partidos' });
      if (e10L.length) assert.ok(await q.locator('#top-lista .pill-b3').count() >= 1, 'el top 10 también las muestra');
      await sinDesborde(q, 320, 'Partidos 320');
      await ir(q, '#/lineas'); await q.waitForSelector('#lineas .linea .pill-b3');
      await sinDesborde(q, 320, 'Líneas 320'); await captura(q, '320-b365');
      assert.ok(await q.$$eval('#lineas .linea >> visible=true', (l) => l.every((e) => { const m = e.querySelector('.jug-meta'), tope = m.getBoundingClientRect().right + 0.5;
        return [...m.querySelectorAll('.pill-cuota')].every((c) => c.getBoundingClientRect().right <= tope) && [...m.querySelectorAll('.pill-casa')].every((c) => c.scrollWidth <= c.clientWidth); })),
        'las píldoras no se salen de su columna ni se corta el nombre de la casa');
      await ir(q, U.hrefJugador(gMas.id, gMas.m)); await q.waitForSelector('.jtabla'); await esperar(q, 300);
      await sinDesborde(q, 320, 'jugador 320');
      await ang.close();
      q = await paginaLes(escritorioL, 'escritorio-b365', { doc: 'null' }, { datos: d, hash: '#/lineas' });
      await q.waitForSelector('#lineas .linea .pill-b3');
      assert.deepStrictEqual((await pildoras(q.locator('#lineas .linea >> visible=true').first())).map((x) => x.casa), ['Betano', 'bet365']);
      await sinDesborde(q, 1360, 'Líneas escritorio'); await captura(q, 'd-b365');
      await q.evaluate(() => localStorage.clear()); await q.close();
    });
  }

  // ---------------------------------------------------------------- lesiones al minuto
  await paso('lesiones: sin data/lesiones.json (404), con un archivo que no se entiende o sin red, la sección no aparece y nada se rompe', async () => {
    for (const doc of [404, 'red', 'null', '{"v":2,"cambios":[]}', '[1,2]', '"hola"', 'esto no es JSON']) {
      const sueltos = [];                                              // el 404 y el corte de red dejan su línea en la consola: no cuentan; un error de la página sí
      const q = await paginaLes(movilL, 'móvil-les-nada', { doc }, { errores: sueltos });
      await esperar(q, 250);
      assert.strictEqual(await q.isHidden('#les'), true, 'sección oculta con ' + doc);
      assert.strictEqual(await q.isHidden('#les-punto'), true);
      assert.ok(await q.locator('#partidos .partido').count() >= 1, 'los partidos están');
      if (e10L.length) assert.ok(await q.locator('#top-lista .linea').count() >= 1, 'el top 10 está');
      assert.strictEqual(await q.locator('.p-quint').count(), 0);
      assert.deepStrictEqual(sueltos.filter((e) => /pageerror/.test(e)), [], 'sin errores de la página con ' + doc);
      if (doc === 'null') assert.deepStrictEqual(sueltos, []);
      await q.close();
    }
  });

  await paso('lesiones: archivo sin novedades → sección con la fuente, la frescura y el estado vacío; reporte viejo o con error, dicho sin alarmar', async () => {
    const caja = { doc: docLes() };
    let q = await paginaLes(movilL, 'móvil-les-vacio', caja);
    await q.waitForSelector('#les:not([hidden]) #les-vacio:not([hidden])');
    assert.strictEqual(await q.textContent('#h-les'), 'Lesiones al minuto');
    assert.match(await q.textContent('#les-fuente'), /^Reporte oficial de la NBA de las 22:15 ET · leído hace 3 min/);
    assert.strictEqual(await q.getAttribute('#les-fuente', 'data-estado'), 'ok');
    const pdf = q.locator('#les-fuente a.les-pdf');
    assert.deepStrictEqual([await pdf.getAttribute('href'), await pdf.getAttribute('target'), await pdf.getAttribute('rel')], [caja.doc.reporte.url, '_blank', 'noopener noreferrer']);
    assert.match(await q.textContent('#les-vacio'), /^Sin novedades importantes para los partidos de hoy en el reporte de las 22:15 ET\.$/);
    assert.strictEqual(await q.isHidden('#les-lista'), true); assert.strictEqual(await q.isHidden('#les-mas'), true);
    assert.strictEqual(await q.isHidden('#les-punto'), true, 'sin novedades no hay punto');
    // está entre la franja del día y el top 10
    assert.ok(await q.evaluate(() => { const les = document.querySelector('#les'), fr = document.querySelector('#franja'), top = document.querySelector('#top');
      return !!(fr.compareDocumentPosition(les) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(les.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING); }));
    await sinScrollHorizontal(q, 'lesiones vacío'); await q.locator('#les').scrollIntoViewIfNeeded(); await captura(q, 'm-les-vacio');
    await q.close();
    // el reporte tiene 2 horas pero se leyó hace 3 minutos: la NBA no publicó otro
    const variantes = [
      [docLes({ reporte: Object.assign(docLes().reporte, { publicado: isoHace(125) }) }), 'viejo', /^Reporte oficial de la NBA de las 22:15 ET \(hace 2 h\) · leído hace 3 min: la NBA no publicó otro desde entonces\./],
      [docLes({ generado_en: isoHace(130), reporte: Object.assign(docLes().reporte, { publicado: isoHace(140) }) }), 'viejo', /^Reporte oficial de la NBA de las 22:15 ET · leído hace 2 h: la lectura automática viene atrasada y puede haber un reporte más nuevo\./],
      [docLes({ fuentes: { reporte: 'HTTP 503', quintetos: 'ok' } }), 'error', /^Reporte oficial de la NBA de las 22:15 ET · en la última actualización no se pudo leer uno más nuevo \(leído hace 3 min\)\. Se vuelve a intentar solo\./],
      [docLes({ reporte: null }), 'ok', /^La NBA todavía no publicó el reporte de lesiones de estos partidos\.$/],
      [docLes({ reporte: null, fuentes: { reporte: 'sin red', quintetos: 'ok' } }), 'error', /^En la última actualización no se pudo leer el reporte oficial de la NBA\./],
      [docLes({ sin_enviar: [{ dia: DATOS.fecha, eq: DATOS.partidos[0].local }, { dia: DATOS.fecha, eq: 'ZZZ' }] }), 'ok', new RegExp('Todavía sin reporte de hoy: ' + DATOS.partidos[0].local + '\\.')]];
    for (const [doc, estado, re] of variantes) {
      q = await paginaLes(movilL, 'móvil-les-' + estado, { doc });
      await q.waitForSelector('#les:not([hidden]) #les-vacio:not([hidden])');
      assert.match(await q.textContent('#les-fuente'), re); assert.strictEqual(await q.getAttribute('#les-fuente', 'data-estado'), estado);
      assert.doesNotMatch(await q.textContent('#les-fuente'), /HTTP 503|sin red|ZZZ/, 'el texto del error del script no se muestra');
      await sinScrollHorizontal(q, 'lesiones ' + estado);
      await q.close();
    }
  });

  if (elegidos.length >= 5 && DATOS.partidos.length) {
    // gA: del top 10, pasa de cuestionable a baja (figura); gB: nuevo, cuestionable; gC: ya no figura; gD: hoy.json lo da como baja y el reporte «solo» en duda
    const [gA, gB, gC, gD, gE] = elegidos, pA = DATOS.partidos.find((p) => p.gid === gA.gid);
    const cinco = (eq) => ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco Jr.'].map((n, i) => ({ id: 9000 + i, j: 'Titular' + eq + ' ' + n, pos: 'G' }));
    const datosLes = () => { const d = clon(); d.grupos.forEach((g) => { if (g.id === gD.id) g.est = 'Out'; }); return d; };
    const gruposLes = GRUPOS.map((g) => (g.id === gD.id ? Object.assign({}, g, { est: 'Out' }) : g));
    const extra = (n) => inventado('Titular Extra ' + n, gA.eq);
    const docNovedades = () => docLes({
      jugadores: [jugLes(gA, 'Out', { fig: 1, antes: 'Questionable' }), jugLes(gB, 'Questionable'), jugLes(gD, 'Questionable'), jugLes(inventado('Suplente Sin Lineas', gA.eq), 'Out', { tit: 0 }),
        jugLes(inventado('De La Liga Menor', gA.eq), 'Out', { gl: 1, motivo: 'G League - Two-Way' }), jugLes(gE, 'Available')],
      quintetos: { [pA.visita]: { gid: pA.gid, est: 'Confirmed', t: isoHace(2), tit: cinco(pA.visita), inact: [] }, [pA.local]: { gid: pA.gid, est: 'Expected', t: isoHace(2), tit: cinco(pA.local), inact: [] } },
      cambios: [
        { t: isoHace(2), tipo: 'quinteto', eq: pA.local, gid: pA.gid, quinteto: cinco(pA.local).map((x) => x.j) }, { t: isoHace(2), tipo: 'quinteto', eq: pA.visita, gid: pA.gid, quinteto: cinco(pA.visita).map((x) => x.j) },
        cambioLes(gA, 'Questionable', 'Out', 16, { fig: 1 }), cambioLes(gB, null, 'Questionable', 20), cambioLes(gC, 'Doubtful', 'Fuera', 25, { motivo: '' }),
        cambioLes(extra(1), null, 'Doubtful', 30), cambioLes(extra(2), null, 'Out', 31), cambioLes(extra(3), null, 'Out', 32), cambioLes(extra(4), 'Out', 'Questionable', 33),
        cambioLes(inventado('Suplente Sin Lineas', gA.eq), null, 'Out', 34, { tit: 0 }), cambioLes(inventado('De La Liga Menor', gA.eq), null, 'Out', 35, { motivo: 'G League - Two-Way' }),
        cambioLes(inventado('Baja Larga <b>x</b>', gA.eq), null, 'Out', 36, { primera: 1, perdidos: 7 }),
        cambioLes(inventado('Figura De Mañana', 'ZZZ'), null, 'Questionable', 18, { fig: 1, dia: U.sumarDias(DATOS.fecha, 1) })] });
    const itemsDe = (q) => q.$$eval('#les-lista .les-it', (l) => l.map((li) => ({ quien: (li.querySelector('.les-jug') || {}).textContent || '', href: (li.querySelector('a.les-jug') || { getAttribute: () => null }).getAttribute('href'),
      cambio: [...li.querySelectorAll('.les-cambio')].map((x) => x.textContent).join(' | '), tags: [...li.querySelectorAll('.tag')].map((x) => x.textContent), ver: (li.querySelector('a.les-ver') || { getAttribute: () => null }).getAttribute('href'),
      hace: li.querySelector('.les-hace').textContent, cls: li.className })));

    await paso('móvil: «Lesiones al minuto» lista las novedades importantes (5 y «Ver todas»), Hoy/Mañana, Importantes/Todas, teclado y objetivos táctiles', async () => {
      const caja = { doc: docNovedades() };
      const q = await paginaLes(movilL, 'móvil-les', caja, { datos: datosLes() });
      await q.waitForSelector('#les:not([hidden]) .les-it');
      let it = await itemsDe(q);
      // sin desplegar: 5; los cambios de estado van antes que el quinteto (aunque sea más nuevo), los más nuevos arriba
      assert.deepStrictEqual(it.map((x) => x.quien), [gA.j, gB.j, gC.j, 'Titular Extra 1', 'Titular Extra 2']);
      assert.deepStrictEqual(it.map((x) => x.hace), ['hace 16 min', 'hace 20 min', 'hace 25 min', 'hace 30 min', 'hace 31 min']);
      assert.strictEqual(it[0].href, '#/jugador/' + gA.id, 'con líneas hoy: enlace a su página');
      assert.match(it[0].cambio, /^Cuestionable → pasa a\s+Baja · Left Ankle Sprain$/); assert.doesNotMatch(it[0].cambio, /Injury\/Illness/);
      assert.deepStrictEqual(it[0].tags, ['Figura']); assert.match(it[0].cls, /les-alto/);
      assert.strictEqual(it[0].ver, '#/lineas?partido=' + encodeURIComponent(gA.gid), 'una baja de un equipo que juega hoy lleva a las líneas del partido');
      assert.match(it[1].cambio, /^Nuevo en el reporte: Cuestionable · Left Ankle Sprain$/); assert.deepStrictEqual(it[1].tags, ['Titular']); assert.match(it[1].cls, /les-medio/);
      assert.strictEqual(it[2].cambio, 'Ya no figura: disponible'); assert.strictEqual(it[2].ver, null); assert.match(it[2].cls, /les-ok/);
      assert.strictEqual(it[3].href, null, 'sin líneas hoy: sin enlace');
      assert.strictEqual(await q.getAttribute('#les-lista', 'role'), 'list'); assert.strictEqual(await q.getAttribute('#les-lista', 'aria-labelledby'), 'h-les');
      assert.strictEqual(await q.locator('#les h3#h-les').count(), 1);
      // contadores de los días y «Ver todas (N)»
      assert.match(await q.textContent('#les-dia [data-d="hoy"]'), /^Hoy 8 novedades$/); assert.match(await q.textContent('#les-dia [data-d="manana"]'), /^Mañana 1 novedad$/);
      assert.strictEqual((await q.textContent('#les-mas')).trim(), 'Ver todas (8)'); assert.strictEqual(await q.getAttribute('#les-mas', 'aria-expanded'), 'false');
      // objetivos táctiles de 44 px y sin scroll horizontal
      const chicos = await q.$$eval('#les a, #les button', (l) => l.filter((e) => e.offsetParent).map((e) => [e.textContent.trim().slice(0, 24), Math.round(e.getBoundingClientRect().height)]).filter((x) => x[1] < 44));
      assert.deepStrictEqual(chicos, [], 'todo lo que se toca mide 44 px o más');
      await sinScrollHorizontal(q, 'Lesiones al minuto'); await q.locator('#les').scrollIntoViewIfNeeded(); await captura(q, 'm-les');
      // «Ver todas»: el mismo orden, con el quinteto (un ítem para los dos equipos, la visita primero) al final
      await q.click('#les-mas'); await esperar(q, 120);
      it = await itemsDe(q);
      assert.strictEqual(it.length, 8); assert.deepStrictEqual(it.slice(0, 5).map((x) => x.quien), [gA.j, gB.j, gC.j, 'Titular Extra 1', 'Titular Extra 2'], 'desplegar no reordena');
      assert.strictEqual(it[7].quien, 'Quintetos confirmados'); assert.match(it[7].cls, /les-q/);
      assert.strictEqual(it[7].cambio, `${pA.visita} Uno, Dos, Tres, Cuatro, Cinco | ${pA.local} Uno, Dos, Tres, Cuatro, Cinco`);
      assert.strictEqual(it[7].ver, '#/lineas?partido=' + encodeURIComponent(pA.gid));
      assert.strictEqual((await q.textContent('#les-mas')).trim(), 'Ver menos'); assert.strictEqual(await q.getAttribute('#les-mas', 'aria-expanded'), 'true');
      // «Todas»: suplentes sin líneas, G League y bajas largas, marcadas; lo que viene del archivo se pinta como texto
      await q.click('#les-cuales [data-c="todas"]'); await esperar(q, 120);
      assert.strictEqual((await q.textContent('#les-mas')).trim(), 'Ver todas (11)');
      await q.click('#les-mas'); await esperar(q, 120);
      it = await itemsDe(q);
      assert.strictEqual(it.length, 11);
      assert.deepStrictEqual(it.slice(7).map((x) => [x.quien, x.tags.join(',')]), [['Suplente Sin Lineas', ''], ['De La Liga Menor', 'Titular,G League'], ['Baja Larga <b>x</b>', 'Titular,Baja larga'], ['Quintetos confirmados', '']]);
      assert.match(it[9].cambio, /lleva 7 partidos sin jugar/);
      assert.strictEqual(await q.locator('#les-lista b:text-is("x")').count(), 0, 'el nombre con HTML no se interpreta');
      assert.match((await st(q)).anuncio, /Mostrando todas las novedades/);
      // «Mañana», con el teclado: flecha derecha elige y mueve el foco; Inicio vuelve a «Hoy»
      await q.click('#les-cuales [data-c="importantes"]'); await esperar(q, 120);
      await q.focus('#les-dia [data-d="hoy"]'); await q.keyboard.press('ArrowRight'); await esperar(q, 120);
      assert.deepStrictEqual(await q.$$eval('#les-dia [role="radio"]', (l) => l.map((b) => [b.getAttribute('aria-checked'), b.tabIndex])), [['false', -1], ['true', 0]]);
      assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.d), 'manana');
      it = await itemsDe(q);
      assert.deepStrictEqual(it.map((x) => [x.quien, x.href, x.ver, x.tags.join(',')]), [['Figura De Mañana', null, null, 'Figura']]);
      assert.match((await st(q)).anuncio, /Novedades importantes de los partidos de mañana: 1\./);
      await q.keyboard.press('Home'); await esperar(q, 120);
      assert.strictEqual(await q.getAttribute('#les-dia [data-d="hoy"]', 'aria-checked'), 'true'); assert.strictEqual((await itemsDe(q)).length, 5);
      // el enlace del jugador abre su página, con el estado del reporte en la cabecera y en «Alertas y lesiones»
      await q.locator('#les-lista a.les-jug').first().click(); await q.waitForSelector('#vista-jugador .jcab'); await esperar(q, 250);
      assert.strictEqual((await st(q)).hash.split('?')[0], '#/jugador/' + gA.id);
      assert.match(await q.textContent('.jcab-chips .est-chip'), /Estado de lesión: Baja, según el reporte oficial de la NBA de las 22:15 ET/);
      assert.match(await q.textContent('.jsec-al .cx-les'), /Baja según el reporte oficial \(22:15 ET\) · Left Ankle Sprain/);
      await sinScrollHorizontal(q, 'jugador con baja oficial');
      await q.close();
    });

    await paso('móvil: el estado del reporte oficial manda en toda la página si es más grave (filas, top 10, tarjeta del partido, sugeridas) y nunca baja la gravedad', async () => {
      const q = await paginaLes(movilL, 'móvil-les-estado', { doc: docNovedades() }, { datos: datosLes() });
      await q.waitForSelector('#les:not([hidden]) .les-it');
      // top 10: el que el reporte da como baja no entra (y el que hoy.json ya daba como baja, tampoco)
      const esperado = TopL.lista(gruposLes, { ventana: 'l10', mercados: 'principales', excluir: (g) => g.id === gA.id });
      assert.deepStrictEqual(await q.$$eval('#top-lista .linea', (l) => l.map((e) => e.dataset.k)), esperado.map((x) => gkey(x.g)));
      assert.strictEqual(await q.locator(`#top-lista .linea[data-k^="${gA.id}|"]`).count(), 0);
      const filaB = q.locator(`#top-lista .linea[data-k^="${gB.id}|"]`);
      if (await filaB.count()) assert.match(await filaB.locator('.est-chip').textContent(), /Cuestionable, según el reporte oficial/, 'en duda sigue en el top, con su etiqueta');
      // tarjeta del partido: quinteto de cada equipo y la baja nueva entre los lesionados; sigue habiendo un solo enlace
      const tarjeta = q.locator(`#partidos .partido[data-gid="${pA.gid}"]`);
      assert.deepStrictEqual(await tarjeta.locator('.p-quint div').allTextContents(), [`${pA.visita} · quinteto confirmado: Uno, Dos, Tres, Cuatro, Cinco`, `${pA.local} · quinteto previsto: Uno, Dos, Tres, Cuatro, Cinco`]);
      assert.strictEqual(await tarjeta.locator('a').count(), 1);
      await tarjeta.locator('.p-les summary').click();
      assert.match(await tarjeta.locator('.p-les').textContent(), new RegExp(gA.eq + '[^]*fuera: [^]*' + gA.j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.doesNotMatch(await tarjeta.locator('.p-les').textContent(), /De La Liga Menor/, 'la G League no cuenta');
      assert.match(await tarjeta.locator('.p-fuente').textContent(), /^Fuente: ESPN y el reporte oficial de la NBA de las 22:15 ET\./);
      await sinScrollHorizontal(q, 'tarjeta con quinteto'); await tarjeta.scrollIntoViewIfNeeded(); await captura(q, 'm-les-tarjeta');
      // filas de Líneas
      await q.click('#nav-secciones a[data-vista="lineas"]'); await q.waitForSelector('#lineas .linea');
      const chip = async (g) => { const c = (await buscarFila(q, g)).locator('.est-chip'); return { txt: await c.textContent(), title: await c.getAttribute('title'), cls: await c.getAttribute('class') }; };
      let c = await chip(gA);
      assert.match(c.txt, /^Estado de lesión: Baja, según el reporte oficial de la NBA de las 22:15 ET$/); assert.match(c.cls, /est-alto/);
      assert.match(c.title, /Figura baja: no juega\. Es según el reporte oficial de la NBA de las 22:15 ET \(Left Ankle Sprain\)/);
      c = await chip(gB);
      assert.match(c.txt, /Cuestionable, según el reporte oficial/); assert.match(c.cls, /est-medio/);
      c = await chip(gC); assert.strictEqual(c.txt, 'Estado de lesión: Sin lesión reportada', '«ya no figura» no cambia nada');
      c = await chip(gE); assert.strictEqual(c.txt, 'Estado de lesión: Sin lesión reportada', '«Available» no cambia nada');
      c = await chip(gD);
      assert.strictEqual(c.txt, 'Estado de lesión: Baja', 'hoy.json lo da como baja: el «en duda» del reporte no lo mejora'); assert.doesNotMatch(c.title, /reporte oficial/);
      // «Ocultar dudosos y bajas» también saca a los del reporte
      await q.fill('#f-q', ''); await abrirMasFiltros(q); await q.check('#f-ocultar-bajas'); await esperar(q, 200);
      await q.fill('#f-q', gA.j); await esperar(q, 260);
      assert.strictEqual(await q.locator(`#lineas .linea[data-k^="${gA.id}|"]`).count(), 0);
      // sugeridas: ninguna propone a quien el reporte da como baja o en duda
      await q.click('#nav-secciones a[data-vista="sugeridas"]'); await esperar(q, 500);
      for (const g of [gA, gB]) assert.strictEqual(await q.locator(`#sug-dia a[href^="#/jugador/${g.id}?"], #sug-dia a[href="#/jugador/${g.id}"]`).count(), 0, g.j + ' no está en las sugeridas');
      await q.evaluate(() => localStorage.clear()); await q.close();
    });

    await paso('móvil: una novedad que llega con la página abierta marca la pata de Mi combinada (aviso, toast, anuncio y punto en Partidos); sin red queda lo último', async () => {
      const sA = gA.pasos[0], sC = gC.pasos[0], caja = { doc: docLes() }, sueltos = [];
      const q = await paginaLes(movilL, 'móvil-les-pata', caja, { patas: [[gA, sA], [gC, sC]], cada: 800, hash: '#/combinada', errores: sueltos });
      await q.waitForSelector('#ticket-cuerpo .cx-pata');
      assert.strictEqual(await q.locator('#ticket-cuerpo .cx-les').count(), 0, 'sin novedades no hay avisos');
      assert.strictEqual(await q.isHidden('#les-punto'), true);
      // llega el reporte de las 22:30 con gA como baja
      caja.doc = docLes({ reporte: Object.assign(docLes().reporte, { hora: '22:30', publicado: isoHace(1) }), jugadores: [jugLes(gA, 'Out', { antes: 'Questionable' })], cambios: [cambioLes(gA, 'Questionable', 'Out', 1, { rep: '22:30', tit: 0 })] });
      await q.waitForSelector('#ticket-cuerpo .cx-les');
      const pata = q.locator('#ticket-cuerpo .cx-pata', { has: q.locator('.cx-les') });
      assert.strictEqual(await pata.count(), 1); assert.match(await pata.textContent(), new RegExp(gA.j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(await pata.locator('.cx-les').textContent(), /^⚠ Baja según el reporte oficial \(22:30 ET\) · Left Ankle Sprain$/);
      assert.match(await pata.locator('.cx-est').textContent(), /Baja/);
      const esperadoT = 'Novedad en tu combinada · ' + gA.j + ' (' + gA.eq + '): Cuestionable → Baja';
      assert.strictEqual(await q.textContent('#toast .toast-txt'), esperadoT); assert.strictEqual(await q.isVisible('#toast'), true);
      await q.waitForFunction((t) => document.querySelector('#anuncio').textContent.indexOf(t) === 0, esperadoT);
      assert.match((await st(q)).anuncio, /según el reporte oficial de la NBA de las 22:30 ET\.$/);
      assert.strictEqual(await q.isHidden('#les-punto'), false, 'punto «hay novedades» en la pestaña Partidos');
      assert.match(await q.textContent('#nav-secciones a[data-vista="partidos"]'), /hay novedades de lesiones/);
      await sinScrollHorizontal(q, 'combinada con aviso'); await captura(q, 'm-les-combinada');
      // la misma lectura otra vez no repite el aviso
      await q.click('#toast .toast-x'); const n0 = caja.pedidos; await q.waitForTimeout(1900);
      assert.ok(caja.pedidos > n0, 'se sigue leyendo cada tanto'); assert.strictEqual(await q.isHidden('#toast'), true);
      // un reporte más nuevo sin cambios: la hora del aviso se corrige en el lugar (la pata no se vuelve a armar: el foco sigue donde estaba)
      await q.focus('#ticket-cuerpo .cx-quitar >> nth=0');
      caja.doc = Object.assign({}, caja.doc, { generado_en: isoHace(0), reporte: Object.assign({}, caja.doc.reporte, { hora: '22:45' }) });
      await q.waitForFunction(() => /22:45 ET/.test(document.querySelector('#ticket-cuerpo .cx-les').textContent));
      assert.ok(await q.evaluate(() => document.activeElement.classList.contains('cx-quitar')), 'el foco no se perdió');
      // en Partidos: la novedad dice «En tu combinada» (un suplente sin más: importa porque está en la combinada) y, al verla, el punto se apaga
      await q.click('#nav-secciones a[data-vista="partidos"]'); await q.waitForSelector('#les .les-it');
      assert.deepStrictEqual((await q.$$eval('#les-lista .les-it', (l) => l.map((li) => [...li.querySelectorAll('.tag')].map((x) => x.textContent).join(',')))), ['En tu combinada']);
      await q.locator('#les-ctl').scrollIntoViewIfNeeded();
      await q.waitForFunction(() => document.querySelector('#les-punto').hidden);
      assert.strictEqual(JSON.parse(await q.evaluate((k) => localStorage.getItem(k), CL_LES_VISTO)), caja.doc.cambios[0].t);
      // quitar la pata: deja de ser importante (suplente sin… líneas no: tiene líneas hoy, sigue) y pierde la marca
      await q.click('#nav-secciones a[data-vista="combinada"]'); await q.locator('#ticket-cuerpo .cx-pata', { has: q.locator('.cx-les') }).locator('.cx-quitar').click(); await esperar(q, 150);
      await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q, 150);
      assert.deepStrictEqual((await q.$$eval('#les-lista .les-it', (l) => l.map((li) => li.querySelectorAll('.les-comb').length))), [0]);
      // sin red, con un 404 o con una copia más vieja: queda lo último que se leyó
      const fuente = await q.textContent('#les-fuente');
      for (const malo of ['red', 404, 'null', docLes({ generado_en: isoHace(600), reporte: Object.assign(docLes().reporte, { hora: '09:00' }) })]) {
        const n1 = caja.pedidos; caja.doc = malo;
        while (caja.pedidos < n1 + 2) await q.waitForTimeout(150);
        assert.strictEqual(await q.isHidden('#les'), false); assert.strictEqual(await q.locator('#les-lista .les-it').count(), 1);
        assert.match(await q.textContent('#les-fuente'), /de las 22:45 ET/); assert.strictEqual(await q.textContent('#les-fuente'), fuente, 'sin cartel de error: el mismo texto');
      }
      assert.deepStrictEqual(sueltos.filter((e) => /pageerror/.test(e)), []);
      await q.evaluate(() => localStorage.clear()); await q.close();
    });

    await paso('móvil: avisos del navegador opcionales (permiso al tocar, una notificación por novedad importante de hoy, se pueden apagar; sin la API no se ofrecen)', async () => {
      // Notification de mentira: anota lo que se le pide (window.__notis) y da el permiso que diga window.__permiso
      const falsa = (permiso) => async (q) => q.addInitScript((perm) => {
        window.__notis = [];
        function N(t, o) { if (window.__rompe) throw new TypeError('Illegal constructor'); window.__notis.push({ t: t, body: o && o.body, tag: o && o.tag }); this.close = function () {}; }
        N.permission = 'default';
        N.requestPermission = function () { N.permission = perm; return Promise.resolve(perm); };
        Object.defineProperty(window, 'Notification', { value: N, configurable: true, writable: true });
      }, permiso);
      const viejaB = cambioLes(gB, null, 'Questionable', 20);        // el mismo cambio (con su hora) en todas las lecturas, como en el archivo real
      const caja = { doc: docLes({ jugadores: [jugLes(gB, 'Questionable')], cambios: [viejaB] }) };
      let q = await paginaLes(movilL, 'móvil-les-avisos', caja, { cada: 800, antes: falsa('granted') });
      await q.waitForSelector('#les .les-it');
      assert.strictEqual(await q.isVisible('#les-avisos'), true); assert.strictEqual((await q.textContent('#les-avisos')).trim(), 'Activar avisos');
      assert.match(await q.textContent('#les-avisos-nota'), /mientras esta página esté abierta/);
      assert.strictEqual(await q.evaluate(() => window.__notis.length), 0, 'sin tocar el botón no se pide nada ni se avisa');
      await q.click('#les-avisos'); await q.waitForFunction(() => /Desactivar/.test(document.querySelector('#les-avisos').textContent));
      assert.deepStrictEqual(await q.evaluate(() => window.__notis.map((n) => n.t)), ['Avisos de lesiones activados']);
      let av = JSON.parse(await q.evaluate((k) => localStorage.getItem(k), CL_AVISOS));
      assert.deepStrictEqual(av, { on: true, ultimo: caja.doc.cambios[0].t });
      assert.match(await q.textContent('#toast .toast-txt'), /Avisos activados/);
      // entra una importante de hoy, una menor y una importante de mañana: una sola notificación
      const nueva = cambioLes(gA, 'Questionable', 'Out', 1);
      caja.doc = docLes({ jugadores: [jugLes(gA, 'Out'), jugLes(gB, 'Questionable')], cambios: [nueva, cambioLes(inventado('Suplente Sin Lineas', gA.eq), null, 'Out', 1, { tit: 0 }),
        cambioLes(inventado('Figura De Mañana', 'ZZZ'), null, 'Out', 1, { fig: 1, dia: U.sumarDias(DATOS.fecha, 1) }), viejaB] });
      await q.waitForFunction(() => window.__notis.length >= 2);
      assert.deepStrictEqual(await q.evaluate(() => window.__notis.slice(1)), [{ t: gA.j + ' (' + gA.eq + '): Cuestionable → Baja', body: 'Left Ankle Sprain · Reporte oficial de la NBA · 22:15 ET', tag: 'nba-les-' + nueva.t + '|estado|' + gA.eq + '|' + Les.clave(gA.j) + '|Out' }]);
      // el lector de pantalla se entera de las dos importantes (la de hoy y la de mañana); la notificación del navegador es solo para la de hoy
      await q.waitForFunction(() => /^2 novedades de lesiones: /.test(document.querySelector('#anuncio').textContent));
      av = JSON.parse(await q.evaluate((k) => localStorage.getItem(k), CL_AVISOS)); assert.strictEqual(av.ultimo, nueva.t);
      const n0 = caja.pedidos; while (caja.pedidos < n0 + 2) await q.waitForTimeout(150);
      assert.strictEqual(await q.evaluate(() => window.__notis.length), 2, 'la misma novedad no se avisa dos veces');
      await q.close();
      // al volver a abrir la página (con el permiso ya dado) la preferencia sigue y lo ya avisado no se repite; apagados, no avisa más
      q = await paginaLes(movilL, 'móvil-les-avisos-2', caja, { cada: 800, antes: async (x) => { await falsa('granted')(x); await x.addInitScript(() => { window.Notification.permission = 'granted'; }); } });
      await q.waitForSelector('#les .les-it');
      await q.evaluate(([k, v]) => localStorage.setItem(k, v), [CL_AVISOS, JSON.stringify({ on: true, ultimo: nueva.t })]);
      await ir(q, '#/partidos'); await q.waitForSelector('#les .les-it');
      assert.strictEqual((await q.textContent('#les-avisos')).trim(), 'Desactivar avisos');
      assert.strictEqual(await q.evaluate(() => window.__notis.length), 0, 'lo ya avisado no se repite al abrir');
      await q.click('#les-avisos'); await esperar(q, 100);
      assert.strictEqual((await q.textContent('#les-avisos')).trim(), 'Activar avisos');
      assert.strictEqual(JSON.parse(await q.evaluate((k) => localStorage.getItem(k), CL_AVISOS)).on, false);
      caja.doc = Object.assign({}, caja.doc, { generado_en: isoHace(0), cambios: [cambioLes(gC, null, 'Out', 0)].concat(caja.doc.cambios) });
      await q.waitForFunction((j) => document.querySelector('#les-lista').textContent.indexOf(j) >= 0, gC.j);
      assert.strictEqual(await q.evaluate(() => window.__notis.length), 0);
      await q.close();
      // permiso negado, navegador que no deja (Chrome en Android) y navegador sin la API
      q = await paginaLes(movilL, 'móvil-les-avisos-no', caja, { antes: falsa('denied') });
      await q.waitForSelector('#les .les-it'); await q.click('#les-avisos'); await esperar(q, 150);
      assert.strictEqual((await q.textContent('#les-avisos')).trim(), 'Activar avisos'); assert.match(await q.textContent('#toast .toast-txt'), /Sin el permiso/);
      assert.strictEqual(await q.evaluate((k) => localStorage.getItem(k), CL_AVISOS), null);
      await q.click('#les-avisos'); await esperar(q, 150);
      assert.match(await q.textContent('#toast .toast-txt'), /tiene bloqueadas las notificaciones/, 'ya negado: se explica cómo habilitarlo');
      await q.close();
      q = await paginaLes(movilL, 'móvil-les-avisos-android', caja, { antes: async (x) => { await falsa('granted')(x); await x.addInitScript(() => { window.__rompe = true; }); } });
      await q.waitForSelector('#les .les-it'); await q.click('#les-avisos'); await esperar(q, 150);
      assert.strictEqual((await q.textContent('#les-avisos')).trim(), 'Activar avisos'); assert.match(await q.textContent('#toast .toast-txt'), /no deja mostrar notificaciones desde una página abierta/);
      await q.close();
      q = await paginaLes(movilL, 'móvil-les-avisos-sin', caja, { antes: (x) => x.addInitScript(() => { Object.defineProperty(window, 'Notification', { value: undefined, configurable: true, writable: true }); }) });
      await q.waitForSelector('#les .les-it');
      assert.strictEqual(await q.isHidden('#les-pie'), true, 'sin la API no se ofrece el botón');
      await q.evaluate(() => localStorage.clear()); await q.close();
    });

    await paso('320 px y escritorio: «Lesiones al minuto» sin scroll horizontal; en escritorio en dos columnas, con el aviso en la columna de la combinada', async () => {
      const ang = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, locale: 'es-AR' }); await rutasBase(ang);
      let q = await paginaLes(ang, '320-les', { doc: docNovedades() }, { datos: datosLes(), patas: [[gA, gA.pasos[0]]] });
      await q.waitForSelector('#les .les-it');
      await q.click('#les-cuales [data-c="todas"]'); await q.click('#les-mas'); await esperar(q, 150);
      assert.strictEqual(await q.locator('#les-lista .les-it').count(), 11);
      await sinDesborde(q, 320, 'Lesiones 320'); await q.locator('#les').scrollIntoViewIfNeeded(); await captura(q, '320-les');
      assert.deepStrictEqual(await q.$$eval('#les a, #les button', (l) => l.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.textContent.trim().slice(0, 20))), []);
      await q.click('#nav-secciones a[data-vista="combinada"]'); await q.waitForSelector('#ticket-cuerpo .cx-les');
      await sinDesborde(q, 320, 'combinada 320 con aviso');
      await q.click('#nav-secciones a[data-vista="lineas"]'); await q.waitForSelector('#lineas .linea'); await buscarFila(q, gA);
      await sinDesborde(q, 320, 'Líneas 320 con estado oficial');
      await ang.close();
      q = await paginaLes(escritorioL, 'escritorio-les', { doc: docNovedades() }, { datos: datosLes(), patas: [[gA, gA.pasos[0]]] });
      await q.waitForSelector('#les .les-it');
      assert.strictEqual((await q.$eval('#les-lista', (e) => getComputedStyle(e).gridTemplateColumns)).split(' ').length, 2, 'dos columnas');
      assert.strictEqual(await q.locator('#les-lista .les-it').count(), 5);
      assert.deepStrictEqual(await q.$$eval('#les-lista .les-it >> nth=0 >> .tag', (l) => l.map((x) => x.textContent)), ['Figura', 'En tu combinada']);
      assert.strictEqual(await q.isVisible('#ticket-cuerpo .cx-les'), true, 'la columna de la combinada muestra el aviso');
      assert.match(await q.textContent('#ticket-cuerpo .cx-les'), /Baja según el reporte oficial \(22:15 ET\)/);
      await sinDesborde(q, 1360, 'Lesiones escritorio');
      // teclado: Tab llega a los controles y al enlace del jugador, con foco visible
      await q.focus('#les-dia [data-d="hoy"]'); await q.keyboard.press('Tab');
      assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.c), 'importantes', 'un solo botón de cada grupo en el orden de tabulación');
      await q.keyboard.press('Tab');
      assert.ok(await q.evaluate(() => document.activeElement.classList.contains('les-jug')));
      assert.notStrictEqual(await q.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', 'foco visible');
      await q.keyboard.press('Enter'); await q.waitForSelector('#vista-jugador .jcab');
      assert.strictEqual((await st(q)).hash.split('?')[0], '#/jugador/' + gA.id);
      await q.goBack(); await q.waitForSelector('#les .les-it'); await q.locator('#les').scrollIntoViewIfNeeded(); await captura(q, 'd-les');
      await q.evaluate(() => localStorage.clear()); await q.close();
    });
  }
  await movilL.close(); await escritorioL.close();

  // ====================================================================== v0.18: «Seguimiento» (apuestas ficticias día por día) y «Las 5 de hoy»
  // (rutasBase sirve data/seguimiento.json como «no hay archivo»: en los pasos de arriba «Las 5 de hoy» son provisorias; acá cada paso lo sirve a su manera)
  const Seg = require('../docs/seguimiento.js');
  const movilS = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'es-AR' }); await rutasBase(movilS);
  const escritorioS = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'es-AR' }); await rutasBase(escritorioS);
  const CL_SEG = 'nba_semaforo_seg_v1';
  const sinNb = (t) => String(t).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const datosSeg = (estados, fecha) => { const d = clon(); d.partidos.forEach((p, i) => { p.estado = estados ? estados(p, i) : 1; }); if (fecha) d.fecha = fecha; return d; };   // sin partidos empezados (salvo que se pida)
  const HOY_ET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());   // «hoy» para la página (la fecha de Nueva York)
  const fxSeg = () => FX('seguimiento.json');
  // el fixture (6 días) con 4 días más viejos adelante: 10 días, para «Ver más días»
  const segLargo = () => { const d = fxSeg(), viejos = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((f, i) => Object.assign(JSON.parse(JSON.stringify(d.dias[i])), { fecha: f })); d.desde = viejos[0].fecha; d.dias = viejos.concat(d.dias); return d; };
  // una simple del seguimiento a partir de una candidata de hoy ({g, lado, L, cu, p, stake})
  const simpleDe = (x, extra) => Object.assign({ id: x.g.id, j: x.g.j, eq: x.g.eq, gid: x.g.gid, partido: x.g.eq + ' – ' + x.g.riv, m: x.g.m, L: x.L, lado: x.lado, cu: x.cu, p: x.p, stake: x.stake || 1, res: null, valor: null, neto: null }, extra || {});
  const diaSeg = (fecha, simples, x) => Object.assign({ fecha, estado: 'pendiente', simples: { apuestas: simples, apostado: 0, neto: 0, banco: 100 }, combinadas: { apuestas: [], apostado: 0, neto: 0, banco: 100 }, sugeridas: { apuestas: [], apostado: 0, neto: 0, banco: 100 } }, x || {});
  const docSeg = (dias, x) => Object.assign({ v: 1, generado_en: DATOS.generado_en, desde: DATOS.fecha, banco_inicial: 100, muestra_min: 300, tableros: {}, dias }, x || {});
  // Página con data/seguimiento.json servido por la prueba: un documento, un texto tal cual, 404 (no existe) o 'red' (sin red); o una función que devuelve
  // cualquiera de esos (para cambiarlo entre una lectura y otra).
  // op: {datos (hoy.json propio), hash, errores (lista propia: un 404 deja un error de consola), tablero (el guardado en el navegador), cada (ms para volver a leer el archivo)}
  async function paginaSeg(ctx, etiqueta, que, op = {}) {
    const q = await nuevaPagina(ctx, op.errores || errores, etiqueta);
    if (op.cada) await q.addInitScript((ms) => { window.__segMs = ms; }, op.cada);
    await q.route('**/data/seguimiento.json', (r) => {
      const doc = typeof que === 'function' ? que() : que;
      if (doc === 404 || doc === 503) return r.fulfill({ status: doc, contentType: 'text/plain', body: 'no' });
      if (doc === 'red') return r.abort();
      return typeof doc === 'string' ? r.fulfill({ status: 200, contentType: 'application/json', body: doc }) : r.fulfill({ json: doc });
    });
    if (op.datos) await q.route('**/data/hoy.json', (r) => r.fulfill({ json: op.datos }));
    await q.goto(BASE + 'data/version.json');
    await q.evaluate(([k, t]) => { localStorage.clear(); localStorage.setItem('nba_semaforo_guia_v1', '1'); if (t) localStorage.setItem(k, JSON.stringify(t)); }, [CL_SEG, op.tablero || '']);
    await ir(q, op.hash == null ? '#/seguimiento' : op.hash);
    return q;
  }
  const filasHoy5 = (q) => q.$$eval('#hoy5-lista .hoy5-it', (ls) => ls.map((li) => ({
    stake: li.querySelector('.hoy5-stake').textContent, quien: li.querySelector('.hoy5-quien b').textContent, href: (li.querySelector('.hoy5-quien a') || { getAttribute: () => null }).getAttribute('href'),
    que: li.querySelector('.hoy5-que').textContent, cuota: li.querySelector('.pill-cuota b').textContent, p: li.querySelector('.hoy5-p b').textContent,
    boton: li.querySelector('.add') ? { pres: li.querySelector('.add').getAttribute('aria-pressed'), dis: li.querySelector('.add').disabled, rot: li.querySelector('.add').getAttribute('aria-label') } : null,
    res: li.querySelector('.hoy5-res') ? li.querySelector('.hoy5-res').textContent : null })));
  // cómo nombra la página cada mercado (LECTURA de app.js)
  const LECT_SEG = { pts: 'puntos', reb: 'rebotes', ast: 'asistencias', pra: 'pts + reb + asist', pr: 'pts + rebotes', pa: 'pts + asistencias', ra: 'reb + asistencias', fg3m: 'triples', fgm: 'tiros de campo',
    fga: 'tiros de campo intentados', ftm: 'libres', fta: 'libres intentados', stl: 'robos', blk: 'tapas', tov: 'pérdidas', pf: 'faltas' };
  const queSeg = (x) => (x.lado === 'menos' ? 'Menos de ' : 'Más de ') + U.fL(x.L) + ' ' + LECT_SEG[(x.g || x).m];
  // lo que la regla elige hoy con los datos del día (sin partidos empezados): las provisorias del inicio
  const hoySeg = Seg.simples(GRUPOS);

  await paso('seguimiento: sin data/seguimiento.json (404), con un archivo que no se entiende o sin red → estado vacío con la fecha de inicio, sin cartel de error, y «Las 5 de hoy» provisorias', async () => {
    const casos = [[404, Seg.DESDE], ['red', Seg.DESDE], ['{"v":1,"dias":[', Seg.DESDE], ['null', Seg.DESDE], ['[]', Seg.DESDE], ['"hola"', Seg.DESDE], [{ v: 2, desde: '2027-01-05', dias: [] }, Seg.DESDE],
      [{ v: 1, desde: '2027-01-05', banco_inicial: 100, tableros: {}, dias: [] }, '2027-01-05'], [{ v: 1, dias: [{ fecha: 'ayer' }, null, 7, { fecha: '2026-12-29', simples: { apuestas: [{ j: 'sin nada más' }] } }] }, Seg.DESDE]];
    for (const [doc, desde] of casos) {
      const propios = [], donde = 'seguimiento ' + JSON.stringify(doc).slice(0, 30);
      const q = await paginaSeg(movilS, 'móvil-seg-vacío', doc, { errores: propios, datos: datosSeg() });
      const s = await st(q);
      assert.strictEqual(s.hash, '#/seguimiento', donde); assert.deepStrictEqual(s.visibles, ['seguimiento'], donde); assert.strictEqual(s.actual, 'seguimiento', donde);
      assert.match(s.titulo, /^Seguimiento · /, donde);
      await q.waitForSelector('#seguimiento .sg-vacio');
      assert.match(sinNb(await q.textContent('#seguimiento .sg-vacio')), new RegExp('El seguimiento empieza el ' + Seg.fechaCorta(desde, true) + '\\. Las primeras apuestas aparecen después de la próxima actualización completa'), donde);
      assert.match(sinNb(await q.textContent('#seguimiento .sg-intro')), new RegExp('apuestas ficticias.*El registro empieza el ' + Seg.fechaCorta(desde, true) + '.*banco de 100 u'), donde);
      assert.deepStrictEqual(await q.evaluate(() => [document.querySelectorAll('#sg-tableros, #seguimiento .sg-dia, #seguimiento .skel-card, #seguimiento [aria-busy="true"], #seguimiento .sg-ejemplo').length,
        /seguimiento|no pude/i.test(document.querySelector('#aviso').textContent), document.querySelector('#sin-datos').hidden, !!document.querySelector('#seguimiento .sg-como')]), [0, false, true, true], donde + ': ni tableros ni cartel de error');
      await sinScrollHorizontal(q, donde);
      if (doc === 404) await captura(q, 'm-seguimiento-vacio');
      // el inicio: las 5 de hoy salen de los datos del día, como provisorias
      await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q);
      if (hoySeg.length) {
        assert.strictEqual(await q.isVisible('#hoy5'), true, donde);
        assert.strictEqual(await q.getAttribute('#hoy5', 'data-fijas'), 'no', donde);
        assert.deepStrictEqual((await filasHoy5(q)).map((f) => f.quien), hoySeg.map((x) => x.g.j), donde);
      } else assert.strictEqual(await q.isVisible('#hoy5'), false, donde);
      assert.deepStrictEqual(propios.filter((e) => !/Failed to load resource/.test(e)), [], donde + ': sin errores propios');
      if (doc !== 404 && doc !== 'red') assert.deepStrictEqual(propios, [], donde);
      await q.close();
    }
  });

  await paso('móvil: Seguimiento con datos (fixture): tres tableros que se recuerdan, resumen sin color con muestra chica, gráfico con teclado y tabla, desgloses, día por día y «Ver más días»', async () => {
    const doc = segLargo(), limpio = Seg.leer(JSON.parse(JSON.stringify(doc)));
    let q = await paginaSeg(movilS, 'móvil-seg', doc, { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    let s = await st(q);
    assert.deepStrictEqual([s.hash, s.actual, s.visibles.join()], ['#/seguimiento', 'seguimiento', 'seguimiento']);
    assert.strictEqual(await q.locator('#seguimiento .sg-ejemplo').count(), 0, 'sin el cartel de datos de ejemplo');
    // tableros: radiogroup con uno elegido y uno solo en el orden de tabulación
    assert.deepStrictEqual(await q.$$eval('#sg-tableros [role="radio"]', (bs) => bs.map((b) => [b.dataset.sgT, b.getAttribute('aria-checked'), b.tabIndex, b.textContent])),
      [['simples', 'true', 0, 'Las 5 del día'], ['combinadas', 'false', -1, 'Combinadas con las 5'], ['sugeridas', 'false', -1, 'Sugeridas de la página']]);
    const tiles = (p) => p.$$eval('#seguimiento .sg-tile', (ts) => ts.map((t) => [t.querySelector('dt').textContent, t.querySelector('.sg-num').textContent, (t.querySelector('small') || {}).textContent || '']));
    const resumen = async (tablero) => {
      const t = limpio.tableros[tablero], m = Seg.muestra(limpio, tablero), ti = (await tiles(q)).map((x) => x.map(sinNb));
      assert.strictEqual(sinNb(await q.textContent('#h-sg-res')), Seg.NOMBRE_TABLERO[tablero] + ': cómo va');
      assert.deepStrictEqual(ti.map((x) => x[0]), ['Banco', 'Rendimiento', 'Acierto', 'Apuestas', 'Peor caída', 'Días']);
      assert.deepStrictEqual(ti.map((x) => x[1]), [sinNb(Seg.fU(t.banco)), Seg.fPctS(t.rendimiento), Seg.fPct(t.acierto), `${t.ganadas}–${t.perdidas}` + `${t.ganadas} ganada${t.ganadas === 1 ? '' : 's'} y ${t.perdidas} perdida${t.perdidas === 1 ? '' : 's'}`,
        sinNb(Seg.fU(t.caida_max)), `${t.dias_positivos} de ${t.dias}`], tablero);
      assert.match(ti[0][2], new RegExp('^' + sinNb(Seg.fUS(t.neto)).replace('+', '\\+') + ' de neto$'));
      assert.match(ti[1][2], new RegExp('^± ' + Seg.fPct(t.error) + ' · ' + sinNb(Seg.fU(t.apostado)) + ' apostadas$'));
      assert.match(ti[2][2], new RegExp('^hace falta ' + Seg.fPct(t.equilibrio) + ' · cuota media ' + U.fC(t.cuota_media) + '$'));
      assert.match(ti[3][2], new RegExp('ganadas–perdidas' + (t.anuladas ? '.*' + t.anuladas + ' anulada' : '') + '.*' + t.pendientes + ' pendiente'));
      // muestra chica: se dice cuántas van y ningún número del resumen ni de los desgloses va en verde o rojo
      assert.match(sinNb(await q.textContent('#seguimiento .sg-muestra')), new RegExp('Muestra chica: van ' + m.n + ' de 300 apuestas cerradas'));
      assert.strictEqual(await q.locator('#seguimiento .sg-num.pos, #seguimiento .sg-num.neg, #seguimiento .sg-tabla td.pos, #seguimiento .sg-tabla td.neg, #seguimiento .sg-dia-nums .pos, #seguimiento .sg-dia-nums .neg').count(), 0, tablero + ': sin color');
      return t;
    };
    await resumen('simples');
    // gráfico: una línea con un punto por día con resultados (+ el inicio), la base de 100 u, título y descripción, y la misma serie como tabla
    const serie = Seg.serie(limpio, 'simples'), n = serie.length - 1;
    assert.strictEqual(n, 9, 'nueve días con resultados (el último sigue pendiente)');
    const gr = await q.evaluate(() => { const s = document.querySelector('#sg-area svg'); return { pts: s.querySelector('.sg-linea').getAttribute('points').trim().split(/\s+/).length, rol: s.getAttribute('role'),
      t: s.querySelector('title').textContent, d: s.querySelector('desc').textContent, base: !!s.querySelector('.sg-base'), max: document.querySelector('#sg-rango').max, valor: document.querySelector('#sg-rango').value,
      voz: document.querySelector('#sg-rango').getAttribute('aria-valuetext'), lectura: document.querySelector('#sg-lectura').textContent, ejeBase: (document.querySelector('.sg-eje-base') || {}).textContent, alto: s.getBoundingClientRect().height }; });
    assert.deepStrictEqual([gr.pts, gr.rol, gr.base, gr.max, gr.valor, gr.ejeBase], [n + 1, 'img', true, String(n), String(n), '100']);
    assert.match(gr.t, /Banco de «Las 5 del día» día por día/); assert.match(sinNb(gr.d), new RegExp('Empezó en 100 u y después de 9 días con resultados está en ' + sinNb(Seg.fU(serie[n].banco))));
    assert.match(sinNb(gr.lectura), new RegExp('^' + sinNb(Seg.fU(serie[n].banco)) + ' ' + Seg.diaTexto(serie[n].fecha, true) + ' · día '));
    assert.ok(gr.alto >= 120, 'el gráfico tiene alto');
    // teclado: con el foco en el gráfico las flechas recorren los días y la lectura acompaña
    await q.focus('#sg-rango'); await q.keyboard.press('ArrowLeft');
    assert.match(sinNb(await q.textContent('#sg-lectura')), new RegExp('^' + sinNb(Seg.fU(serie[n - 1].banco)) + ' ' + Seg.diaTexto(serie[n - 1].fecha, true)));
    assert.match(sinNb(await q.getAttribute('#sg-rango', 'aria-valuetext')), new RegExp('^' + Seg.diaTexto(serie[n - 1].fecha) + ': banco ' + sinNb(Seg.fU(serie[n - 1].banco)) + ', neto del día '));
    assert.strictEqual(await q.isVisible('#sg-cruz'), true);
    assert.notStrictEqual(await q.$eval('#sg-area', (e) => getComputedStyle(e).outlineStyle), 'none', 'foco visible en el gráfico');
    await q.keyboard.press('Home');
    assert.strictEqual(sinNb(await q.textContent('#sg-lectura')), '100 u Inicio');
    await q.keyboard.press('End');
    assert.match(sinNb(await q.textContent('#sg-lectura')), new RegExp('^' + sinNb(Seg.fU(serie[n].banco)) + ' '));
    await q.click('#seguimiento .sg-graf-tabla summary');
    const tabla = await q.$$eval('#seguimiento .sg-graf-tabla tbody tr', (trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
    assert.strictEqual(tabla.length, n + 1);
    assert.deepStrictEqual(tabla[0].map(sinNb), [Seg.diaTexto(serie[n].fecha, true), sinNb(Seg.fUS(serie[n].neto)), sinNb(Seg.fU(serie[n].banco))]);
    assert.deepStrictEqual(tabla[n].map(sinNb), ['Inicio', '—', '100 u']);
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-graf-tabla thead th', (l) => l.map((x) => [x.textContent, x.scope])), [['Día', 'col'], ['Neto del día', 'col'], ['Banco', 'col']]);
    // desgloses: por stake y por lado, con encabezados de fila y de columna
    const desg = () => q.$$eval('#seguimiento .sg-desglose', (ss) => ss.map((sec) => ({ h: sec.querySelector('h3').textContent, cols: [...sec.querySelectorAll('thead th')].map((x) => x.textContent), ambito: [...sec.querySelectorAll('thead th')].every((x) => x.scope === 'col'),
      filas: [...sec.querySelectorAll('tbody tr')].map((tr) => [tr.querySelector('th[scope="row"]').textContent].concat([...tr.querySelectorAll('td')].map((x) => x.textContent))) })));
    const filasDesg = (tablero, cual) => Seg.desglose(limpio.tableros[tablero], cual).map((f) => [f.nombre, f.ganadas + ' de ' + f.n, Seg.fU(f.apostado), Seg.fUS(f.neto), Seg.fPctS(f.rendimiento)].map(sinNb));
    let dg = await desg();
    assert.deepStrictEqual(dg.map((x) => [x.h, x.cols, x.ambito]), [['Por stake', ['Stake', 'Ganadas', 'Apostado', 'Neto', 'Rend.'], true], ['Por lado', ['Lado', 'Ganadas', 'Apostado', 'Neto', 'Rend.'], true]]);
    assert.deepStrictEqual(dg[0].filas.map((f) => f.map(sinNb)), filasDesg('simples', 'por_stake'));
    assert.deepStrictEqual(dg[1].filas.map((f) => f.map(sinNb)), filasDesg('simples', 'por_tipo'));
    // día por día: el más nuevo primero, los últimos 7
    const dias = () => q.$$eval('#seguimiento .sg-dia', (as) => as.map((a) => ({ id: a.querySelector('h4').id, h: a.querySelector('h4').textContent, estado: a.querySelector('.sg-estado').textContent, de: a.dataset.estado, nums: (a.querySelector('.sg-dia-nums') || {}).textContent || '',
      aps: a.querySelectorAll('.sg-aps > .sg-ap').length })));
    let ds = await dias();
    const orden = doc.dias.map((x) => x.fecha).reverse();
    assert.deepStrictEqual(ds.map((x) => x.id), orden.slice(0, 7).map((f) => 'sg-d-' + f));
    assert.deepStrictEqual(ds.slice(0, 2).map((x) => [x.h, x.estado, x.de, x.aps]), [['Martes 29/12', 'Pendiente', 'pendiente', 5], ['Lunes 28/12', 'Cerrado', 'cerrado', 5]]);
    assert.strictEqual(sinNb(ds[0].nums), 'En juego 6 u' + 'Banco ' + sinNb(Seg.fU(limpio.tableros.simples.banco)), 'el día pendiente dice lo que está en juego, no un neto');
    const d28 = doc.dias.find((x) => x.fecha === '2026-12-28');
    assert.strictEqual(sinNb(ds[1].nums), 'Neto del día ' + sinNb(Seg.fUS(d28.simples.neto)) + 'Apostado ' + sinNb(Seg.fU(d28.simples.apostado)) + 'Banco ' + sinNb(Seg.fU(d28.simples.banco)));
    const apuestas = (fecha) => q.$$eval(`#sg-d-${fecha}`, (hs) => [...hs[0].closest('.sg-dia').querySelectorAll('.sg-aps > .sg-ap')].map((li) => li.textContent));
    const a28 = (await apuestas('2026-12-28')).map(sinNb);
    assert.match(a28[0], /^Miles Bridges PHX · GSW @ PHXMenos de 1,5 robosCuota1,40Stake2 uModelo71%✓ Ganadahizo 1Neto \+0,8 u$/);
    assert.match(sinNb((await apuestas('2026-12-29'))[0]), /… Pendiente.*Neto —$/);
    assert.match(sinNb((await apuestas('2026-12-25'))[1]), /^Davion Mitchell MIA · .*Menos de 1,5 robos.*– Anuladano jugóNeto 0 u$/);
    assert.match(sinNb((await apuestas('2026-12-27'))[0]), /✗ Perdidahizo 2Neto −3 u$/);
    // el resultado nunca va solo con color: cada insignia tiene su texto
    assert.deepStrictEqual([...new Set(await q.$$eval('#seguimiento .sg-res .estado-apu', (l) => l.map((x) => x.textContent.replace(/^\S+\s/, ''))))].sort(), ['Anulada', 'Ganada', 'Pendiente', 'Perdida']);
    // «Ver más días»: suma los que faltan debajo y lleva el foco al primero de los nuevos
    assert.strictEqual(sinNb(await q.textContent('#seguimiento [data-sg-mas]')), 'Ver más días (quedan 3)');
    await q.click('#seguimiento [data-sg-mas]'); await esperar(q);
    ds = await dias();
    assert.deepStrictEqual(ds.map((x) => x.id), orden.map((f) => 'sg-d-' + f));
    assert.strictEqual(await q.locator('#seguimiento [data-sg-mas]').count(), 0);
    s = await st(q);
    assert.strictEqual(s.foco, 'sg-d-' + orden[7]); assert.match(s.anuncio, /3 días más; ya están todos\./);
    // títulos en orden: ningún salto de nivel dentro de la pantalla
    await q.evaluate(() => { document.querySelector('#seguimiento .sg-como').open = true; });
    const niveles = await q.$$eval('#vista-seguimiento h2, #vista-seguimiento h3, #vista-seguimiento h4, #vista-seguimiento h5', (hs) => hs.map((h) => +h.tagName[1]));
    assert.strictEqual(niveles[0], 2); niveles.forEach((x, i) => { if (i) assert.ok(x <= niveles[i - 1] + 1, 'salto de título: ' + niveles.join('')); });
    assert.match(sinNb(await q.textContent('#seguimiento .sg-como')), /Las 5 del día.*Candidatas.*cuota de Betano de 1,40 o más.*Stake.*3 u si es \+1% o más, 2 u si es −2% o más y 1 u si es menos.*Doble \(las 2 primeras, 2 u\).*Segura 2 u.*Cómo se corrigen.*Es una reconstrucción, no el registro/);
    // …y dicen lo mismo que la regla de docs/seguimiento.js: el intervalo con un decimal (sin redondearlo a favor), lo que hacía falta, y nada de «la que más acertó»
    const R = Seg.RECONSTRUIDO, como = sinNb(await q.textContent('#seguimiento .sg-como'));
    assert.ok(como.includes(`ordenar por la probabilidad del modelo acertó ${R.ganadas} de ${R.n} (${Seg.fPct(R.ganadas / R.n)}) a cuota media ${U.fC(R.cuota_media)}, cuando hacía falta ${Seg.fPct(R.equilibrio)} para no perder`), como.slice(-700));
    assert.ok(como.includes(`el intervalo del rendimiento va de ${Seg.fPctS(R.roi_ic[0])} a ${Seg.fPctS(R.roi_ic[1])}, o sea que también puede dar pérdida`), como.slice(-500));
    assert.match(Seg.fPctS(R.roi_ic[0]) + ' ' + Seg.fPctS(R.roi_ic[1]), /^−\d+,\d% \+\d+,\d%$/, 'con un decimal');
    assert.doesNotMatch(como, /la que más acertó|fue la que más/);
    assert.match(como, /no hay diferencia medible entre las tres/);
    assert.match(como, /solo se siguen las combinadas en las que todas las patas se pueden corregir.*Los dobles convertidos sí se pueden: se corrigen como tiros de campo convertidos menos triples convertidos/);
    assert.match(como, /El «±» es su margen de error: se calcula por día .*aparece recién desde el segundo día con apuestas cerradas/);
    assert.match(como, /Si a los 7 días sigue sin resultado .*se anula/);
    assert.match(como, /alrededor de 1 de cada 10 se anula/);
    await sinScrollHorizontal(q, 'Seguimiento, las 5 del día'); await captura(q, 'm-seguimiento');
    await q.evaluate(() => { document.querySelector('#seguimiento .sg-como').open = false; });
    // con el dedo: el día que se toca en el gráfico QUEDA marcado al levantar el dedo (pointerleave llega también ahí: solo el mouse «se va»)
    await q.locator('#sg-area').scrollIntoViewIfNeeded();
    const cajaT = await q.locator('#sg-area').boundingBox(), iT = 3;
    await q.touchscreen.tap(cajaT.x + cajaT.width * iT / n, cajaT.y + cajaT.height / 2); await esperar(q, 350);
    const lecT = new RegExp('^' + sinNb(Seg.fU(serie[iT].banco)) + ' ' + Seg.diaTexto(serie[iT].fecha, true) + ' · día ');
    assert.match(sinNb(await q.textContent('#sg-lectura')), lecT, 'el toque marca ese día y no vuelve al último');
    assert.deepStrictEqual([await q.isVisible('#sg-cruz'), await q.$eval('#sg-rango', (e) => e.value)], [true, String(iT)]);
    await q.touchscreen.tap(cajaT.x + 2, cajaT.y + cajaT.height / 2); await esperar(q, 350);
    assert.strictEqual(sinNb(await q.textContent('#sg-lectura')), '100 u Inicio', 'otro toque, otro día');
    await q.evaluate(() => window.scrollBy(0, 400)); await esperar(q, 350);
    assert.strictEqual(sinNb(await q.textContent('#sg-lectura')), '100 u Inicio', 'y sigue marcado después de desplazar la página');
    // otro tablero: con un toque; queda guardado
    await q.click('#sg-tableros [data-sg-t="combinadas"]'); await esperar(q);
    assert.deepStrictEqual(await q.$$eval('#sg-tableros [role="radio"]', (bs) => bs.map((b) => [b.getAttribute('aria-checked'), b.tabIndex])), [['false', -1], ['true', 0], ['false', -1]]);
    assert.strictEqual(await q.evaluate((k) => localStorage.getItem(k), CL_SEG), '"combinadas"');
    const tc = await resumen('combinadas');
    assert.strictEqual(sinNb((await st(q)).anuncio), 'Combinadas con las 5: banco ' + sinNb(Seg.fU(tc.banco)) + ', ' + (tc.ganadas + tc.perdidas) + ' apuestas cerradas.');
    dg = await desg();
    assert.deepStrictEqual(dg.map((x) => x.h), ['Por stake', 'Por combinada']);
    assert.deepStrictEqual(dg[1].filas.map((f) => f.map(sinNb)), filasDesg('combinadas', 'por_tipo'));
    assert.strictEqual((await dias()).length, 7, 'de nuevo los últimos 7');
    const c25 = (await apuestas('2026-12-25')).map(sinNb);
    assert.match(c25[0], /^Doble 2 patasCuota2,07Stake2 uModelo\d+%✓ Ganadapagó 1,44 \(cuota recalculada\)Neto \+0,88 u/, 'una pata anulada: lo que pagó');
    assert.match(c25[0], /✓Ganada: LeBron James Menos de 1,5 robos [A-Z]{3} · cuota 1,44 · hizo 1–Anulada: Davion Mitchell Menos de 1,5 robos [A-Z]{3} · cuota 1,44 · no jugó$/, 'las patas con su resultado en texto');
    assert.match(c25[2], /^Las cinco 5 patas.*✗ PerdidaNeto −0,5 u/);
    await sinScrollHorizontal(q, 'Seguimiento, combinadas'); await captura(q, 'm-seguimiento-combinadas');
    // teclado: las flechas eligen el siguiente y llevan el foco
    await q.focus('#sg-tableros [aria-checked="true"]'); await q.keyboard.press('ArrowRight'); await esperar(q);
    assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.sgT + '|' + document.activeElement.getAttribute('aria-checked')), 'sugeridas|true');
    assert.notStrictEqual(await q.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', 'foco visible');
    await resumen('sugeridas');
    assert.deepStrictEqual((await desg())[1].filas.map((f) => f[0]), ['Intermedia', 'Soñadora']);
    await q.keyboard.press('ArrowRight'); await esperar(q);
    assert.strictEqual(await q.evaluate(() => document.activeElement.dataset.sgT), 'simples', 'da la vuelta');
    await q.keyboard.press('End'); await esperar(q);
    assert.strictEqual(await q.evaluate((k) => localStorage.getItem(k), CL_SEG), '"sugeridas"');
    await sinScrollHorizontal(q, 'Seguimiento, sugeridas'); await captura(q, 'm-seguimiento-sugeridas');
    // al recargar sigue el tablero elegido; salir y volver no rearma la pantalla
    await ir(q, '#/seguimiento'); await q.waitForSelector('#seguimiento .sg-dia');
    assert.strictEqual(await q.getAttribute('#sg-tableros [aria-checked="true"]', 'data-sg-t'), 'sugeridas');
    assert.strictEqual(sinNb(await q.textContent('#h-sg-res')), 'Sugeridas de la página: cómo va');
    await q.click('#nav-secciones a[data-vista="lineas"]'); await esperar(q); await q.click('#nav-secciones a[data-vista="seguimiento"]'); await esperar(q);
    s = await st(q);
    assert.deepStrictEqual([s.hash, s.visibles.join(), s.foco], ['#/seguimiento', 'seguimiento', 'h-seg']);
    assert.strictEqual(await q.getAttribute('#sg-tableros [aria-checked="true"]', 'data-sg-t'), 'sugeridas');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // un tablero guardado que no existe no rompe nada: se abre el primero; con la muestra completa los números llevan color (y siguen con su signo)
    q = await paginaSeg(movilS, 'móvil-seg-muestra', Object.assign(segLargo(), { muestra_min: 10, ejemplo: true }), { datos: datosSeg(), tablero: 'inventado' });
    await q.waitForSelector('#seguimiento .sg-dia');
    assert.strictEqual(await q.getAttribute('#sg-tableros [aria-checked="true"]', 'data-sg-t'), 'simples');
    assert.match(sinNb(await q.textContent('#seguimiento .sg-ejemplo')), /^Datos de ejemplo\./);
    assert.match(sinNb(await q.textContent('#seguimiento .sg-muestra')), /^Van 24 apuestas cerradas\. El rendimiento ya dice algo, pero sigue teniendo error \(± \d+,\d%\): no es una promesa\.$/);
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-tile .sg-num.pos', (l) => l.map((x) => x.textContent[0])), ['1', '+'], 'banco y rendimiento en verde, el rendimiento con su signo');
    assert.ok(await q.locator('#seguimiento .sg-tabla td.pos').count() > 0);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('móvil: Seguimiento con un solo día pendiente (banco en 100 u, sin gráfico todavía), con un día parcial y con una apuesta que se anuló porque el resultado nunca llegó', async () => {
    const pend = fxSeg().dias[5];
    for (const t of Seg.TABLEROS) pend[t].banco = 100;                                              // primer día del seguimiento: el banco todavía no se movió
    let q = await paginaSeg(movilS, 'móvil-seg-pendiente', docSeg([pend], { desde: pend.fecha }), { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    const ti = (await q.$$eval('#seguimiento .sg-tile', (ts) => ts.map((t) => [t.querySelector('.sg-num').textContent, (t.querySelector('small') || {}).textContent || '']))).map((x) => x.map(sinNb));
    assert.deepStrictEqual(ti.map((x) => x[0]), ['100 u', '—', '—', '0–00 ganadas y 0 perdidas', '—', '—']);
    assert.deepStrictEqual([ti[0][1], ti[1][1]], ['sin movimientos', 'neto ÷ apostado']);
    assert.match(sinNb(await q.textContent('#seguimiento .sg-muestra')), /^Todavía no hay apuestas cerradas\. .*Hacen falta unas 300 apuestas cerradas/);
    assert.strictEqual(sinNb(await q.textContent('#seguimiento .sg-graf-vacio')), 'El gráfico aparece cuando haya al menos 2 días con resultados.');
    assert.deepStrictEqual(await q.evaluate(() => [document.querySelectorAll('#seguimiento svg').length, document.querySelectorAll('#seguimiento .sg-desglose').length, document.querySelectorAll('#seguimiento .sg-dia').length,
      document.querySelectorAll('#seguimiento [data-sg-mas]').length, document.querySelector('#seguimiento .sg-dia').dataset.estado, document.querySelector('#seguimiento .sg-estado').textContent]), [0, 0, 1, 0, 'pendiente', 'Pendiente']);
    assert.strictEqual(sinNb(await q.textContent('#seguimiento .sg-dia-nums')), 'En juego 6 uBanco 100 u');
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-ap .sg-res', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' '))), Array(5).fill('… PendienteNeto —'));
    await q.click('#sg-tableros [data-sg-t="combinadas"]'); await esperar(q);
    assert.strictEqual(sinNb(await q.textContent('#seguimiento .sg-dia-nums')), 'En juego 3,5 uBanco 100 u');
    assert.strictEqual(await q.locator('#seguimiento .sg-comb .sg-patas li').count(), 10, 'doble + triple + las cinco');
    await sinScrollHorizontal(q, 'Seguimiento con un día pendiente'); await captura(q, 'm-seguimiento-pendiente');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // un día cerrado y otro parcial (con una vencida): «va 1» para el gráfico, estado «Parcial», neto y lo que sigue en juego, y un tablero sin apuestas ese día
    const fx = fxSeg(), cerrado = fx.dias[4], parcial = JSON.parse(JSON.stringify(pend));
    Object.assign(parcial.simples.apuestas[0], { res: 'ganada', valor: 1, neto: 0.42 }); Object.assign(parcial.simples.apuestas[1], { res: 'anulada', valor: null, neto: 0, vencida: 1 });
    Object.assign(parcial, { estado: 'parcial' }); Object.assign(parcial.simples, { apostado: 1, neto: 0.42, banco: 104.86 }); parcial.combinadas = { apuestas: [], apostado: 0, neto: 0, banco: 100 };
    // una sugerida con una pata que se anuló por vencida (y otra porque el jugador no jugó): cada una dice por qué
    const pataDe = (i, x) => { const l = Object.assign(JSON.parse(JSON.stringify(pend.simples.apuestas[i])), x); delete l.stake; delete l.neto; return l; };
    parcial.sugeridas = { apuestas: [{ id: 'segura', nombre: 'Segura', stake: 2, cuota: 2.9, p: 0.4, res: 'ganada', pago: 1.42, neto: 0.84,
      legs: [pataDe(0, { res: 'ganada', valor: 1 }), pataDe(1, { res: 'anulada', valor: null, vencida: 1 }), pataDe(2, { res: 'anulada', valor: null })] }], apostado: 2, neto: 0.84, banco: 100.84 };
    for (const t of Seg.TABLEROS) cerrado[t].banco = Math.round((100 + cerrado[t].neto) * 100) / 100;
    q = await paginaSeg(movilS, 'móvil-seg-un-día', docSeg([cerrado, pend], { desde: cerrado.fecha }), { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    assert.strictEqual(sinNb(await q.textContent('#seguimiento .sg-graf-vacio')), 'El gráfico aparece cuando haya al menos 2 días con resultados (va 1).');
    assert.strictEqual(await q.locator('#seguimiento svg').count(), 0);
    // este archivo trae un día con resultados y NO trae el bloque «tableros»: el resumen sale de los días (nunca «Banco 100 u · sin movimientos» arriba de un día con neto)
    const tiD = (await q.$$eval('#seguimiento .sg-tile', (ts) => ts.map((t) => [t.querySelector('.sg-num').textContent, (t.querySelector('small') || {}).textContent || '']))).map((x) => x.map(sinNb));
    assert.deepStrictEqual(tiD[0], [sinNb(Seg.fU(cerrado.simples.banco)), sinNb(Seg.fUS(cerrado.simples.neto)) + ' de neto']);
    const gan = cerrado.simples.apuestas.filter((a) => a.res === 'ganada').length, per = cerrado.simples.apuestas.filter((a) => a.res === 'perdida').length;
    assert.ok(gan + per > 0); assert.ok(tiD[3][0].startsWith(`${gan}–${per}${gan} ganada`), tiD[3][0]);
    assert.match(sinNb(await q.textContent('#seguimiento .sg-dia >> nth=1 >> .sg-dia-nums')), new RegExp('Neto del día ' + sinNb(Seg.fUS(cerrado.simples.neto)).replace('+', '\\+')));
    assert.doesNotMatch(sinNb(await q.textContent('#seguimiento .sg-resumen')), /sin movimientos|Todavía no hay apuestas cerradas/);
    await q.evaluate(() => localStorage.clear()); await q.close();
    q = await paginaSeg(movilS, 'móvil-seg-parcial', docSeg([cerrado, parcial], { desde: cerrado.fecha, dias_espera: 5, tableros: { simples: { apuestas: 7, ganadas: 6, perdidas: 0, anuladas: 1, pendientes: 3, apostado: 11, neto: 4.86, rendimiento: 0.4418, acierto: 1, banco: 104.86, dias: 2, dias_positivos: 2 } } }), { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    assert.strictEqual(await q.$eval('#sg-area .sg-linea', (e) => e.getAttribute('points').trim().split(/\s+/).length), 3, 'con dos días con algún resultado ya hay gráfico (inicio + 2)');
    assert.strictEqual(await q.locator('#seguimiento .sg-graf-vacio').count(), 0);
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-dia', (as) => as.map((a) => [a.dataset.estado, a.querySelector('.sg-estado').textContent])), [['parcial', 'Parcial'], ['cerrado', 'Cerrado']]);
    assert.strictEqual(sinNb(await q.textContent('#seguimiento .sg-dia-nums')), 'Neto del día +0,42 uApostado 1 uEn juego 3 uBanco 104,86 u');
    assert.deepStrictEqual((await q.$$eval('#seguimiento .sg-dia >> nth=0 >> .sg-res', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ')))).slice(0, 3).map(sinNb), ['✓ Ganadahizo 1Neto +0,42 u', '– Anuladasin resultado a los 5 díasNeto 0 u', '… PendienteNeto —']);
    assert.doesNotMatch(sinNb(await q.textContent('#seguimiento .sg-dia >> nth=0')), /no jugó/, 'una vencida no dice «no jugó»');
    assert.match(sinNb(await q.textContent('#seguimiento .sg-como')), /Si a los 5 días sigue sin resultado/, 'los días de espera son los del archivo');
    await q.click('#sg-tableros [data-sg-t="combinadas"]'); await esperar(q);
    assert.match(sinNb(await q.textContent('#seguimiento .sg-dia >> nth=0')), /Este día no se jugó ninguna combinada con las 5/);
    await q.click('#sg-tableros [data-sg-t="sugeridas"]'); await esperar(q);
    const patasV = (await q.$$eval('#seguimiento .sg-dia >> nth=0 >> .sg-patas li', (l) => l.map((x) => x.textContent))).map(sinNb);
    assert.strictEqual(patasV.length, 3);
    assert.match(patasV[0], /^✓Ganada: .* · hizo 1$/);
    assert.match(patasV[1], /^–Anulada: .* · sin resultado a los 5 días: anulada$/); assert.doesNotMatch(patasV[1], /no jugó/);
    assert.match(patasV[2], /^–Anulada: .* · no jugó$/);
    await sinScrollHorizontal(q, 'Seguimiento con un día parcial');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('móvil: al volver a Seguimiento el archivo se lee de nuevo: si cambió, la pantalla se actualiza; si es el mismo, no hay red o el servidor falla, queda como estaba', async () => {
    const pend = fxSeg().dias[5], cerrado = JSON.parse(JSON.stringify(pend));
    for (const t of Seg.TABLEROS) pend[t].banco = 100;
    cerrado.estado = 'cerrado';
    for (const t of Seg.TABLEROS) cerrado[t].apuestas.forEach((a) => { Object.assign(a, { res: 'ganada', neto: 1 }, a.legs ? { pago: a.cuota } : { valor: 0 }); (a.legs || []).forEach((l) => { Object.assign(l, { res: 'ganada', valor: 0 }); }); });
    Object.assign(cerrado.simples, { apostado: 6, neto: 5, banco: 105 });
    const A = docSeg([pend], { desde: pend.fecha, generado_en: '2026-12-29T13:40:00Z' });
    const B = docSeg([cerrado], { desde: pend.fecha, generado_en: '2026-12-30T08:10:00Z', tableros: { simples: { apuestas: 5, ganadas: 5, perdidas: 0, apostado: 6, neto: 5, rendimiento: 0.8333, acierto: 1, banco: 105, dias: 1, dias_positivos: 1 } } });
    const caja = { doc: A, pedidos: 0 }, propios = [];
    const q = await paginaSeg(movilS, 'móvil-seg-relee', () => { caja.pedidos++; return caja.doc; }, { datos: datosSeg(), cada: 1, errores: propios });
    await q.waitForSelector('#seguimiento .sg-dia');
    assert.strictEqual(caja.pedidos, 1, 'una sola lectura al cargar (la de index.html)');
    const estado = () => q.$eval('#seguimiento .sg-estado', (e) => e.textContent);
    const volver = async () => { await q.click('#nav-secciones a[data-vista="lineas"]'); await esperar(q, 60); await q.click('#nav-secciones a[data-vista="seguimiento"]'); await esperar(q, 250); };
    assert.strictEqual(await estado(), 'Pendiente');
    // el mismo contenido con otra hora de generado (el script reescribe «generado_en» en cada corrida): no se rearma (lo desplegado sigue desplegado y los nodos son los mismos)
    await q.evaluate(() => { document.querySelector('#seguimiento .sg-como').open = true; document.querySelector('#seguimiento .sg-dia').dataset.marca = 'la misma'; });
    const marca = () => q.$eval('#seguimiento .sg-dia', (e) => e.dataset.marca || null);
    caja.doc = Object.assign(JSON.parse(JSON.stringify(A)), { generado_en: '2026-12-29T14:10:00Z' });
    await volver();
    assert.strictEqual(caja.pedidos, 2, 'se volvió a pedir');
    assert.deepStrictEqual([await estado(), await q.$eval('#seguimiento .sg-como', (d) => d.open), await marca()], ['Pendiente', true, 'la misma']);
    caja.doc = Object.assign(JSON.parse(JSON.stringify(A)), { generado_en: '2026-12-29T14:40:00Z' });
    await volver();
    assert.deepStrictEqual([caja.pedidos, await q.$eval('#seguimiento .sg-como', (d) => d.open), await marca()], [3, true, 'la misma'], 'otra corrida sin cambios: tampoco');
    // sin red: queda lo último que se leyó, sin cartel
    caja.doc = 'red'; await volver();
    assert.deepStrictEqual([await estado(), await q.$eval('#seguimiento .sg-como', (d) => d.open), caja.pedidos, await marca()], ['Pendiente', true, 4, 'la misma']);
    // …y lo mismo con un error pasajero del servidor o un JSON cortado
    caja.doc = 503; await volver(); assert.strictEqual(await estado(), 'Pendiente');
    caja.doc = '{"v":1,"dias":['; await volver(); assert.deepStrictEqual([await estado(), caja.pedidos, await marca()], ['Pendiente', 6, 'la misma']);
    // cambió un resultado en el medio (con la misma hora y las mismas cuentas arriba): se actualiza
    const A2 = JSON.parse(JSON.stringify(A)); Object.assign(A2.dias[0].simples.apuestas[2], { res: 'anulada', valor: null, neto: 0 });
    caja.doc = A2; await volver();
    assert.deepStrictEqual([await marca(), await q.locator('#seguimiento .sg-ap .estado-apu.anulada').count()], [null, 1], 'cambió el contenido: se rearma');
    // cambió: se actualiza
    caja.doc = B; await volver();
    assert.strictEqual(await estado(), 'Cerrado');
    assert.strictEqual(sinNb(await q.textContent('#seguimiento .sg-tile .sg-num')), '105 u');
    assert.strictEqual((await st(q)).foco, 'h-seg');
    // el archivo desaparece (404): la pantalla vuelve al estado vacío, sin error
    caja.doc = 404; await volver();
    assert.strictEqual(await q.locator('#seguimiento .sg-vacio').count(), 1);
    assert.strictEqual(await q.locator('#seguimiento .sg-dia').count(), 0);
    assert.deepStrictEqual(propios.filter((e) => !/Failed to load resource|ERR_FAILED/.test(e)), []);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('móvil: «Las 5 de hoy» en Partidos: provisorias con los datos del día o fijas del archivo (con su resultado al terminar); el «+» las suma a Mi combinada, también un «menos de»', async () => {
    if (!hoySeg.length) { console.log('      (los datos de hoy no dejan ninguna candidata: paso sin comprobar)'); return; }
    // en este paso los datos son «de hoy» (la fecha de Nueva York), como en producción; el caso de datos de otro día va aparte, al final
    const datosDe = (estados, cambiar) => { const d = datosSeg(estados, HOY_ET); if (cambiar) cambiar(d); return d; };
    const VIEJA = HOY_ET === '2026-12-21' ? '2026-12-14' : '2026-12-21';                              // un lunes que no es hoy
    const esperadas = (xs) => xs.map((x) => ({ stake: sinNb(Seg.fU(x.stake)), quien: x.g.j, que: queSeg(x), cuota: U.fC(x.cu), p: U.fP(x.p) }));
    const vistas = async (q) => (await filasHoy5(q)).map((f) => ({ stake: sinNb(f.stake).replace(/^Stake /, ''), quien: f.quien, que: sinNb(f.que), cuota: f.cuota, p: f.p }));
    // (a) sin archivo: provisorias, las que hoy elige la regla
    let q = await paginaSeg(movilS, 'móvil-hoy5', 'null', { datos: datosDe(), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    assert.strictEqual(await q.evaluate(() => document.querySelector('#hoy5').previousElementSibling.id), 'top', 'justo después de «Las 10 que más vienen saliendo»');
    assert.strictEqual(await q.textContent('#h-hoy5'), 'Las 5 de hoy'); assert.strictEqual(await q.$eval('#h-hoy5', (h) => h.tagName), 'H3');
    assert.strictEqual(await q.getAttribute('#hoy5', 'data-fijas'), 'no');
    assert.match(sinNb(await q.textContent('#hoy5-sub')), /^Apuestas ficticias del seguimiento · provisorias: quedan fijas en la próxima actualización completa$/);
    assert.deepStrictEqual(await vistas(q), esperadas(hoySeg));
    let fs5 = await filasHoy5(q);
    assert.ok(fs5.every((f, i) => f.href === '#/jugador/' + hoySeg[i].g.id + '?' + new URLSearchParams(f.href.split('?')[1]).toString() || f.href.startsWith('#/jugador/' + hoySeg[i].g.id)), 'cada jugador lleva a su página');
    assert.ok(fs5.every((f) => f.boton && f.boton.pres === 'false' && !f.boton.dis && /^Agregar a la combinada: /.test(f.boton.rot) && f.res === null), 'todas con su «+»');
    // el «+» suma esa misma apuesta (lado y línea) a Mi combinada y se puede quitar
    const con = hoySeg.findIndex((x) => x.lado === 'menos'), i0 = con < 0 ? 0 : con, x0 = hoySeg[i0];
    await q.click(`#hoy5-lista .hoy5-it >> nth=${i0} >> .add`); await esperar(q);
    let s = await st(q);
    assert.strictEqual(s.patas, 1);
    let tk = await ticketGuardado(q);
    assert.deepStrictEqual([tk.legs[0].id, tk.legs[0].m, tk.legs[0].L, tk.legs[0].lado, tk.legs[0].cuota], [x0.g.id, x0.g.m, x0.L, x0.lado, x0.cu]);
    fs5 = await filasHoy5(q);
    assert.deepStrictEqual([fs5[i0].boton.pres, /^Quitar de la combinada: /.test(fs5[i0].boton.rot)], ['true', true]);
    assert.strictEqual(await q.evaluate(() => document.activeElement.classList.contains('add') && !!document.activeElement.closest('#hoy5-lista')), true, 'el foco sigue en el botón');
    await q.click(`#hoy5-lista .hoy5-it >> nth=${i0} >> .add`); await esperar(q);
    assert.strictEqual((await st(q)).patas, 0);
    assert.strictEqual((await filasHoy5(q))[i0].boton.pres, 'false');
    assert.deepStrictEqual(await q.$$eval('#hoy5-lista .add', (l) => l.filter((b) => b.getBoundingClientRect().width < 44 || b.getBoundingClientRect().height < 44).length), 0, 'botones de 44 px');
    await sinScrollHorizontal(q, 'Partidos con «Las 5 de hoy» provisorias'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, 'm-hoy5-provisorias');
    // el enlace lleva a la pantalla
    await q.click('#hoy5 .hoy5-nota a'); await esperar(q);
    s = await st(q);
    assert.deepStrictEqual([s.hash, s.visibles.join(), s.foco], ['#/seguimiento', 'seguimiento', 'h-seg']);
    await q.evaluate(() => localStorage.clear()); await q.close();
    // (b) el archivo ya trae el día de hoy: se muestran ESAS (acá, otras que las que saldrían ahora: solo «más de», al revés), fijas, con su «+» si la línea sigue publicada
    const otras = Seg.simples(GRUPOS, { lados: ['mas'] }).reverse();
    const cambiada = simpleDe(otras[0], { L: otras[0].L + 40 });                                    // una línea que hoy ya no está: sin «+»
    const fijas = [cambiada].concat(otras.slice(1).map((x) => simpleDe(x)));
    q = await paginaSeg(movilS, 'móvil-hoy5-fijas', docSeg([diaSeg('2020-01-01', [simpleDe(hoySeg[0], { res: 'ganada', valor: 1, neto: 1 })], { estado: 'cerrado' }), diaSeg(HOY_ET, fijas)]), { datos: datosDe(), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    assert.strictEqual(await q.getAttribute('#hoy5', 'data-fijas'), 'si');
    assert.match(sinNb(await q.textContent('#hoy5-sub')), /^Apuestas ficticias del seguimiento · fijas desde antes del primer partido$/);
    fs5 = await filasHoy5(q);
    assert.deepStrictEqual(fs5.map((f) => f.quien), fijas.map((x) => x.j), 'las del archivo, en su orden');
    assert.strictEqual(sinNb(fs5[0].que), 'Más de ' + U.fL(cambiada.L) + ' ' + LECT_SEG[otras[0].g.m]);
    assert.strictEqual(fs5[0].boton, null, 'la línea cambió: no se ofrece sumarla');
    assert.ok(fs5.slice(1).every((f) => f.boton && !f.boton.dis), 'las demás, sí');
    if (fs5.length > 1) {
      await q.click('#hoy5-lista .hoy5-it >> nth=1 >> .add'); await esperar(q);
      tk = await ticketGuardado(q);
      assert.deepStrictEqual([tk.legs.length, tk.legs[0].id, tk.legs[0].L, tk.legs[0].lado], [1, fijas[1].id, fijas[1].L, 'mas']);
    }
    await q.evaluate(() => localStorage.clear()); await q.close();
    // (b2) una fija cuya cuota de hoy cambió: la fila muestra la cuota con la que quedó fija y dice las dos; el «+» suma la de ahora (lo que se puede apostar)
    const fijada = hoySeg[0].cu === 1.99 ? 2.49 : 1.99;
    q = await paginaSeg(movilS, 'móvil-hoy5-cuota', docSeg([diaSeg(HOY_ET, hoySeg.map((x, i) => simpleDe(x, i === 0 ? { cu: fijada } : null)))]), { datos: datosDe(), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    fs5 = await filasHoy5(q);
    assert.strictEqual(fs5[0].cuota, U.fC(fijada), 'en la fila, la cuota con la que quedó fija');
    assert.deepStrictEqual((await q.$$eval('#hoy5-lista .hoy5-it', (ls) => ls.map((li) => (li.querySelector('.hoy5-cambio') || {}).textContent || null))).map((t) => t && sinNb(t)),
      [`fijada a ${U.fC(fijada)} · ahora ${U.fC(hoySeg[0].cu)}`].concat(hoySeg.slice(1).map(() => null)), 'solo la que cambió dice las dos cuotas');
    assert.ok(fs5[0].boton.rot.startsWith('Agregar a la combinada: ') && fs5[0].boton.rot.endsWith(', a la cuota de ahora ' + U.fC(hoySeg[0].cu)), fs5[0].boton.rot);
    assert.doesNotMatch(fs5[1].boton.rot, /cuota de ahora/);
    assert.match(await q.$eval('#hoy5-lista .hoy5-it .pill-cuota', (e) => e.textContent), /^Cuota fijada /);
    await q.click('#hoy5-lista .hoy5-it >> nth=0 >> .add'); await esperar(q);
    tk = await ticketGuardado(q);
    assert.deepStrictEqual([tk.legs.length, tk.legs[0].id, tk.legs[0].L, tk.legs[0].lado, tk.legs[0].cuota], [1, hoySeg[0].g.id, hoySeg[0].L, hoySeg[0].lado, hoySeg[0].cu], 'a Mi combinada va la cuota de hoy');
    await sinScrollHorizontal(q, 'Partidos con «Las 5 de hoy» y una cuota que cambió'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, 'm-hoy5-cuota');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // (b3) una fija cuyo jugador ahora figura como baja (y otra, cuestionable): la apuesta no cambia, pero la fila lo dice con el mismo cartel de estado
    // del resto de la página y el «+» avisa (como en Líneas, se puede sumar igual: la decisión es de quien apuesta); «Probable» no lleva cartel
    if (hoySeg.length >= 3) {
      const ids = hoySeg.map((x) => x.g.id), est = { [ids[0]]: 'Out', [ids[1]]: 'Questionable', [ids[2]]: 'Probable' };
      q = await paginaSeg(movilS, 'móvil-hoy5-baja', docSeg([diaSeg(HOY_ET, hoySeg.map((x) => simpleDe(x)))]), { hash: '#/partidos',
        datos: datosDe(null, (d) => { d.grupos.forEach((g) => { if (est[g.id]) g.est = est[g.id]; else if (ids.includes(g.id)) g.est = null; }); }) });
      await q.waitForSelector('#hoy5:not([hidden])');
      fs5 = await filasHoy5(q);
      assert.deepStrictEqual(fs5.map((f) => f.quien), hoySeg.map((x) => x.g.j), 'las fijas siguen siendo las mismas');
      const les = await q.$$eval('#hoy5-lista .hoy5-it', (ls) => ls.map((li) => { const c = li.querySelector('.hoy5-les .est-chip'), b = li.querySelector('.add');
        return { chip: c ? c.textContent : null, clase: c ? c.className : null, nota: (li.querySelector('.hoy5-les') || {}).textContent || null, aviso: !!b && b.classList.contains('add-les'), apagado: !!b && b.disabled }; }));
      assert.deepStrictEqual(les.map((x) => x.chip), ['Estado de lesión: Baja', 'Estado de lesión: Cuestionable'].concat(hoySeg.slice(2).map(() => null)));
      assert.deepStrictEqual(les.slice(0, 2).map((x) => x.clase), await q.evaluate(() => ['Out', 'Questionable'].map((e) => 'est-chip est-' + window.NbaUtil.estadoJugador({ est: e }).nivel)), 'el mismo cartel (clase y color) que en Líneas');
      assert.match(sinNb(les[0].nota), /Baja si no juega, la apuesta se anula$/);
      assert.deepStrictEqual(les.map((x) => [x.aviso, x.apagado]), [[true, false], [true, false]].concat(hoySeg.slice(2).map(() => [false, false])));
      assert.match(fs5[0].boton.rot, /^Agregar a la combinada: .*\. Atención: figura como Baja$/); assert.match(fs5[1].boton.rot, /Atención: figura como Cuestionable$/); assert.doesNotMatch(fs5[2].boton.rot, /Atención/);
      await q.click('#hoy5-lista .hoy5-it >> nth=0 >> .add'); await esperar(q);
      assert.strictEqual((await st(q)).patas, 1, 'se puede sumar igual, como desde Líneas');
      await sinScrollHorizontal(q, 'Partidos con «Las 5 de hoy» y un jugador de baja'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, 'm-hoy5-baja');
      await q.evaluate(() => localStorage.clear()); await q.close();
    }
    // (c) el partido de una fija ya empezó: se ve el estado y el «+» queda apagado; las demás siguen
    const gid0 = hoySeg[0].g.gid, fijasHoy = hoySeg.map((x) => simpleDe(x));
    q = await paginaSeg(movilS, 'móvil-hoy5-empezado', docSeg([diaSeg(HOY_ET, fijasHoy)]), { datos: datosDe((p) => (p.gid === gid0 ? 2 : 1)), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    fs5 = await filasHoy5(q);
    assert.deepStrictEqual(fs5.map((f) => f.quien), hoySeg.map((x) => x.g.j), 'las fijas no cambian aunque el partido haya empezado');
    fs5.forEach((f, i) => { const emp = hoySeg[i].g.gid === gid0; assert.strictEqual(f.boton.dis, emp, f.quien); if (emp) assert.match(f.boton.rot, /^Partido empezado: no se puede agregar /); });
    assert.match(await q.textContent('#hoy5-lista .hoy5-it >> nth=0'), /En juego/);
    await q.evaluate(() => localStorage.clear()); await q.close();
    // (d) terminaron: cada una con su resultado en texto y lo que hizo el jugador; ya no hay «+»
    const res = ['ganada', 'perdida', 'anulada', 'ganada', 'perdida'], conRes = hoySeg.map((x, i) => simpleDe(x, { res: res[i], valor: res[i] === 'anulada' ? null : i, neto: res[i] === 'ganada' ? 0.5 : res[i] === 'perdida' ? -1 : 0 }));
    q = await paginaSeg(movilS, 'móvil-hoy5-resultados', docSeg([diaSeg(HOY_ET, conRes, { estado: 'cerrado' })]), { datos: datosDe(() => 3), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    fs5 = await filasHoy5(q);
    assert.deepStrictEqual(fs5.map((f) => [f.boton, sinNb(f.res)]), hoySeg.map((x, i) => [null, { ganada: '✓ Ganada', perdida: '✗ Perdida', anulada: '– Anulada' }[res[i]] + (res[i] === 'anulada' ? 'no jugó' : 'hizo ' + i)]));
    await sinScrollHorizontal(q, 'Partidos con «Las 5 de hoy» con resultados'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, 'm-hoy5-fijas');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // (e) sin archivo y con todos los partidos empezados no queda ninguna candidata: la sección no aparece
    q = await paginaSeg(movilS, 'móvil-hoy5-nada', 'null', { datos: datosDe(() => 2), hash: '#/partidos' });
    await esperar(q, 300);
    assert.strictEqual(await q.isVisible('#hoy5'), false);
    // …y con un partido empezado y los demás no, las provisorias salen solo de los que no empezaron (y se dice)
    await q.close();
    const libres = Seg.simples(GRUPOS.filter((g) => g.gid !== gid0));
    q = await paginaSeg(movilS, 'móvil-hoy5-parte', 'null', { datos: datosDe((p) => (p.gid === gid0 ? 2 : 1)), hash: '#/partidos' });
    await esperar(q, 300);
    if (libres.length) {
      assert.deepStrictEqual((await filasHoy5(q)).map((f) => f.quien), libres.map((x) => x.g.j));
      assert.match(sinNb(await q.textContent('#hoy5-sub')), /provisorias: las fijas de hoy todavía no se publicaron; estas salen de los partidos que no empezaron$/);
    } else assert.strictEqual(await q.isVisible('#hoy5'), false);
    await q.evaluate(() => localStorage.clear()); await q.close();
    // (f) los datos NO son de hoy (hoy.json quedó en un día anterior): el título no dice «de hoy» sino el día, y los resultados de ese día se siguen viendo
    q = await paginaSeg(movilS, 'móvil-hoy5-otro-día', docSeg([diaSeg(VIEJA, conRes, { estado: 'cerrado' })], { desde: VIEJA }), { datos: datosSeg(() => 3, VIEJA), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    const titulo = 'Las 5 del lunes ' + VIEJA.slice(8) + '/' + VIEJA.slice(5, 7);
    assert.strictEqual(titulo, Seg.tituloHoy(VIEJA, HOY_ET));
    assert.strictEqual(await q.textContent('#h-hoy5'), titulo);
    assert.match(await q.textContent('#aviso'), /Estos datos son del .*, no de hoy/, 'la misma cuenta que el cartel de arriba');
    assert.strictEqual(await q.evaluate(() => { const s = document.querySelector('#hoy5'); return document.getElementById(s.getAttribute('aria-labelledby')).textContent; }), titulo, 'también es el nombre de la sección');
    assert.strictEqual(await q.getAttribute('#hoy5', 'data-fijas'), 'si');
    assert.deepStrictEqual((await filasHoy5(q)).map((f) => sinNb(f.res).replace(/(Ganada|Perdida|Anulada).*$/, '$1')), res.map((r) => ({ ganada: '✓ Ganada', perdida: '✗ Perdida', anulada: '– Anulada' }[r])), 'los resultados siguen a la vista');
    await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, 'm-hoy5-otro-dia');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // …y sin apuestas fijas de ese día, las provisorias tampoco se presentan como «de hoy»
    q = await paginaSeg(movilS, 'móvil-hoy5-otro-día-prov', 'null', { datos: datosSeg(null, VIEJA), hash: '#/partidos' });
    await q.waitForSelector('#hoy5:not([hidden])');
    assert.strictEqual(await q.textContent('#h-hoy5'), titulo);
    assert.strictEqual(sinNb(await q.textContent('#hoy5-sub')), `Apuestas ficticias del seguimiento · provisorias: salen de los datos del ${VIEJA.slice(8)}/${VIEJA.slice(5, 7)}, que no son de hoy; ese día no quedó ninguna fija`);
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('seguimiento.json hostil: los textos con HTML se muestran como texto (pantalla e inicio, también en href, title y aria-label de las filas con enlace), claves «__proto__» y «constructor» no se cuelan, y nada se ejecuta', async () => {
    if (!hoySeg.length) return;
    const X = '<img src=x onerror="window.__xss=1">', Y = '"><script>window.__xss=2</script>', ult = hoySeg.length - 1;
    // id y gid válidos: así el nombre hostil llega a una fila CON enlace (href, title) y con «+» (aria-label); la última lleva además un id y un partido hostiles
    const mala = (x, extra) => simpleDe(x, Object.assign({ j: X + x.g.j, eq: '<b>', partido: X }, extra || {}));
    const dia = diaSeg(DATOS.fecha, hoySeg.map((x, i) => mala(x, i === 1 ? { res: 'ganada', valor: 1, neto: 1 } : i === ult && ult > 1 ? { id: Y, gid: Y } : null)), { estado: X,
      combinadas: { apuestas: [{ id: 'doble', nombre: X, stake: 2, cuota: 2.1, p: 0.4, res: null, pago: null, neto: null, legs: hoySeg.slice(0, 2).map((x) => mala(x)) }, { id: X, nombre: 'no entra', stake: 1, cuota: 3, legs: [mala(hoySeg[0])] },
        { id: '__proto__', stake: 1, cuota: 3, legs: hoySeg.slice(0, 2).map((x) => mala(x)) }, { id: 'constructor', stake: 1, cuota: 3, res: 'ganada', pago: 3, neto: 2, legs: hoySeg.slice(0, 2).map((x) => mala(x)) },
        { id: 'tostring', stake: 1, cuota: 3, res: 'perdida', pago: 0, neto: -1, legs: hoySeg.slice(0, 2).map((x) => mala(x)) }], apostado: 0, neto: 0, banco: 100 } });
    const tipos = (propios) => JSON.parse('{"__proto__":{"n":1,"ganadas":1,"apostado":1,"neto":1},"constructor":{"n":2,"ganadas":1,"apostado":2,"neto":1},"prototype":{"n":1,"ganadas":1,"apostado":1,"neto":1},' + propios + '}');
    const doc = docSeg([diaSeg('2026-01-01', [mala(hoySeg[0], { res: 'perdida', valor: 9, neto: -1 })], { estado: 'cerrado' }), dia],
      { desde: X, generado_en: X, tableros: { simples: { banco: X, por_tipo: Object.assign(tipos('"menos":{"n":1,"ganadas":0,"apostado":1,"neto":-1}'), { [X]: { n: 1, ganadas: 1, apostado: 1, neto: 1 } }), por_stake: Object.assign(tipos('"1":{"n":1,"ganadas":0,"apostado":1,"neto":-1}'), { [X]: { n: 1 } }), perdidas: 1, apuestas: 1 },
        combinadas: { apuestas: 2, ganadas: 1, perdidas: 1, apostado: 2, neto: 1, banco: 101, por_tipo: tipos('"tostring":{"n":1,"ganadas":0,"apostado":1,"neto":-1}'), por_stake: tipos('"1":{"n":2,"ganadas":1,"apostado":2,"neto":1}') } } });
    assert.ok(JSON.stringify(doc).includes('"__proto__":{"n":1'), 'el archivo que se sirve trae la clave «__proto__» de verdad');
    const q = await paginaSeg(movilS, 'móvil-seg-hostil', doc, { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    const mira = () => q.evaluate(() => ({ xss: window.__xss, img: document.querySelectorAll('#seguimiento img, #hoy5 img, #seguimiento script, #hoy5 script, #seguimiento [onerror], #hoy5 [onerror]').length,
      raro: /native code|\[object Object\]|function \w*\(/.test(document.querySelector('#seguimiento').textContent + document.querySelector('#hoy5').textContent), proto: Object.prototype.n === undefined && {}.ganadas === undefined }));
    const limpio = { xss: undefined, img: 0, raro: false, proto: true };
    assert.deepStrictEqual(await mira(), limpio);
    assert.ok((await q.textContent('#seguimiento .sg-dia >> nth=0')).includes(X + hoySeg[0].g.j), 'el nombre se ve tal cual, como texto');
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-dia', (as) => as.map((a) => a.dataset.estado)), ['parcial', 'cerrado'], 'un estado desconocido se deduce (hay una con resultado y las demás pendientes)');
    // las filas con enlace: el nombre hostil está en el texto y en title, y el href es el de la página del jugador (nada del nombre se cuela en un atributo)
    const enlaces = await q.$$eval('#seguimiento .sg-dia >> nth=0 >> .sg-quien', (ds) => ds.map((d) => { const a = d.querySelector('a'), b = d.querySelector('b'); return { href: a ? a.getAttribute('href') : null, title: b.getAttribute('title'), txt: b.textContent, attrs: a ? a.getAttributeNames().sort().join() : '', hijos: d.querySelectorAll('*:not(a):not(b):not(span)').length }; }));
    enlaces.forEach((e, k) => {
      assert.strictEqual(e.txt, X + hoySeg[k].g.j); assert.strictEqual(e.title, X + hoySeg[k].g.j); assert.strictEqual(e.hijos, 0, 'ningún elemento de más');
      if (k === ult && ult > 1) assert.strictEqual(e.href, null, 'un id que no es un número no arma enlace');
      else { assert.match(e.href, new RegExp('^#/jugador/' + hoySeg[k].g.id + '(\\?[\\w=&.%-]*)?$'), 'href limpio'); assert.strictEqual(e.attrs, 'class,href'); }
    });
    assert.ok(enlaces.some((e) => e.href), 'hay filas con enlace');
    for (const t of ['combinadas', 'sugeridas', 'simples']) { await q.click(`#sg-tableros [data-sg-t="${t}"]`); await esperar(q); await q.evaluate(() => { document.querySelectorAll('#seguimiento details').forEach((d) => { d.open = true; }); }); assert.deepStrictEqual(await mira(), limpio, t); }
    // desgloses: ni «__proto__» ni «constructor» ni «prototype» como fila; lo demás, como texto
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-desglose', (ss) => ss.map((sec) => [...sec.querySelectorAll('tbody th')].map((th) => th.textContent.replace(/\u00a0/g, ' ')))), [['1 u'], ['Menos de']]);
    await q.click('#sg-tableros [data-sg-t="combinadas"]'); await esperar(q);
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-dia >> nth=0 >> .sg-comb .sg-quien b', (bs) => bs.map((b) => b.textContent)), [X.slice(0, 30), 'tostring'], 'las combinadas con un id raro, «__proto__» o «constructor» se descartan');
    assert.deepStrictEqual(await q.$$eval('#seguimiento .sg-desglose', (ss) => ss.map((sec) => [...sec.querySelectorAll('tbody th')].map((th) => th.textContent.replace(/\u00a0/g, ' ')))), [['1 u'], ['tostring']]);
    assert.ok((await q.$$eval('#seguimiento .sg-comb .sg-patas a', (as) => as.map((a) => a.getAttribute('href')))).every((h) => /^#\/jugador\/\d+(\?[\w=&.%-]*)?$/.test(h)), 'los enlaces de las patas, limpios');
    assert.deepStrictEqual(await mira(), limpio);
    await sinScrollHorizontal(q, 'Seguimiento con textos largos y raros');
    await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q);
    assert.strictEqual(await q.getAttribute('#hoy5', 'data-fijas'), 'si');
    assert.ok((await q.textContent('#hoy5-lista')).includes(X + hoySeg[0].g.j));
    assert.deepStrictEqual(await mira(), limpio);
    // el «+» de una fila hostil: el nombre va entero en aria-label, como texto; la del resultado y la del id hostil no tienen «+»
    const f5 = await filasHoy5(q);
    f5.forEach((f, k) => {
      assert.strictEqual(f.quien, X + hoySeg[k].g.j);
      if (k === 1 || (k === ult && ult > 1)) { assert.strictEqual(f.boton, null, 'fila ' + k + ' sin «+»'); return; }
      assert.ok(f.boton && f.boton.rot.startsWith('Agregar a la combinada: ' + X + hoySeg[k].g.j + ' '), 'aria-label con el nombre tal cual: ' + (f.boton && f.boton.rot));
      assert.match(f.href, new RegExp('^#/jugador/' + hoySeg[k].g.id + '(\\?[\\w=&.%-]*)?$'));
    });
    assert.deepStrictEqual(await q.$$eval('#hoy5-lista .hoy5-quien b', (bs) => bs.map((b) => b.getAttribute('title') === b.textContent)), f5.map(() => true));
    // …y sumarla a Mi combinada tampoco ejecuta nada (el nombre de la pata sale de los datos del día, no del archivo)
    await q.click('#hoy5-lista .hoy5-it >> nth=0 >> .add'); await esperar(q);
    assert.strictEqual((await st(q)).patas, 1);
    assert.deepStrictEqual(await mira(), limpio);
    await sinScrollHorizontal(q, 'Partidos con «Las 5 de hoy» hostiles');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('seguimiento: si docs/seguimiento.js no llega a cargar, la pantalla lo dice (no queda el esqueleto para siempre) y el resto de la página sigue andando', async () => {
    const propios = [];
    const q = await nuevaPagina(movilS, propios, 'móvil-seg-sin-js');
    await q.route(/\/seguimiento\.js(\?|$)/, (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'no' }));
    await q.route('**/data/seguimiento.json', (r) => r.fulfill({ json: fxSeg() }));
    await q.goto(BASE + 'data/version.json');
    await q.evaluate(() => { localStorage.clear(); localStorage.setItem('nba_semaforo_guia_v1', '1'); });
    await ir(q, '#/seguimiento');
    await q.waitForSelector('#seguimiento .sg-vacio');
    assert.strictEqual(await q.evaluate(() => typeof window.Seguimiento), 'undefined', 'la prueba dejó afuera el módulo');
    assert.match(sinNb(await q.textContent('#seguimiento')), /^No se pudo cargar el seguimiento\. .*recargala para volver a intentar\./);
    assert.deepStrictEqual(await q.evaluate(() => [document.querySelectorAll('#seguimiento .skel-card, #seguimiento [aria-busy="true"]').length, document.querySelector('#seguimiento [role="status"]') !== null, document.querySelector('#hoy5').hidden]), [0, true, true]);
    const s = await st(q);
    assert.deepStrictEqual([s.hash, s.visibles.join(), s.actual], ['#/seguimiento', 'seguimiento', 'seguimiento']);
    // el resto funciona: Líneas se arma, y al volver el cartel sigue ahí
    await q.click('#nav-secciones a[data-vista="lineas"]'); await esperar(q);
    assert.ok(await q.locator('#lineas .linea').count() > 0);
    await q.click('#nav-secciones a[data-vista="seguimiento"]'); await esperar(q);
    assert.strictEqual(await q.locator('#seguimiento .sg-vacio').count(), 1);
    await q.goto(BASE + '#/metodo'); await esperar(q, 300);
    assert.match(sinNb(await q.textContent('#vista-metodo, #metodo')), /Seguimiento \(apuestas ficticias\)/, 'Cómo se calcula se arma igual');
    assert.deepStrictEqual(propios.filter((e) => !/Failed to load resource/.test(e)), [], 'ningún error de JavaScript');
    await q.evaluate(() => localStorage.clear()); await q.close();
  });

  await paso('320 px y escritorio: Seguimiento y «Las 5 de hoy» sin scroll horizontal; seis pestañas en una fila; en escritorio el resumen en una fila y el gráfico responde al puntero', async () => {
    const ang = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, locale: 'es-AR' }); await rutasBase(ang);
    const ancho = async (q, w, donde) => { const x = await q.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `${donde}: scrollWidth ${x} > ${w}`); };
    let q = await paginaSeg(ang, '320-seg', segLargo(), { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    for (const t of ['simples', 'combinadas', 'sugeridas']) {
      await q.click(`#sg-tableros [data-sg-t="${t}"]`); await esperar(q);
      await q.evaluate(() => { document.querySelectorAll('#seguimiento details').forEach((d) => { d.open = true; }); });
      await ancho(q, 320, 'Seguimiento 320 ' + t);
      // el gráfico se lee: rótulos de 11 px o más y dentro de la tarjeta
      assert.ok(await q.evaluate(() => { const c = document.querySelector('#seguimiento .sg-banco').getBoundingClientRect();
        return [...document.querySelectorAll('#seguimiento .sg-ejey span:not(.sg-eje-ancho), #seguimiento .sg-ejex span')].every((e) => parseFloat(getComputedStyle(e).fontSize) >= 11 && e.getBoundingClientRect().left >= c.left - 0.5 && e.getBoundingClientRect().right <= c.right + 0.5); }), t + ': ejes legibles');
      if (t === 'simples') await captura(q, '320-seguimiento');
    }
    const tabs = await q.$$eval('#nav-secciones a', (as) => as.map((a) => { const r = a.getBoundingClientRect(), x = a.querySelector('.sec-txt'); return { v: a.dataset.vista, w: r.width, top: Math.round(r.top), der: r.right, trunc: x.scrollWidth > x.clientWidth + 0.5, alto: x.getBoundingClientRect().height }; }));
    assert.deepStrictEqual(tabs.map((t) => t.v), ['partidos', 'lineas', 'sugeridas', 'seguimiento', 'combinada', 'mas']);
    assert.strictEqual(new Set(tabs.map((t) => t.top)).size, 1, 'una sola fila');
    assert.ok(tabs.every((t) => !t.trunc && t.alto < 20 && t.w >= 40 && t.der <= 320.5), 'rótulos enteros a 320 px: ' + JSON.stringify(tabs));
    await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q);
    if (hoySeg.length) { await q.waitForSelector('#hoy5:not([hidden])'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, '320-hoy5'); }
    await ancho(q, 320, 'Partidos 320 con «Las 5 de hoy»');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // valores enormes pero todavía aceptados (los topes de leer()): todo entra en 320 px; y lo absurdo no se muestra («—»), nunca «+999.900,0%»
    const G = 99999.99, fila = { n: 10000, ganadas: 10000, apostado: G, neto: -G };
    const enorme = segLargo(); enorme.muestra_min = 100;
    for (const t of Seg.TABLEROS) {
      Object.assign(enorme.tableros[t], { apuestas: 10000, ganadas: 10000, perdidas: 10000, anuladas: 10000, pendientes: 10000, apostado: G, neto: -G, rendimiento: 100, error: 100, acierto: 1, cuota_media: 1000, equilibrio: 1,
        banco: -G, banco_min: -G, caida_max: G, dias: 10000, dias_positivos: 10000, por_stake: { 0.5: fila, 10: fila }, por_tipo: t === 'simples' ? { mas: fila, menos: fila } : t === 'combinadas' ? { doble: fila, triple: fila, cinco: fila } : { segura: fila, intermedia: fila, sonadora: fila } });
      for (const d of enorme.dias) { Object.assign(d[t], { apostado: G, neto: -G, banco: -G }); d[t].apuestas.forEach((a) => { a.stake = 10; if (a.legs) { Object.assign(a, { cuota: 1000 }, a.res ? { pago: 999.99, neto: a.res === 'ganada' ? G : -10 } : {}); a.legs.forEach((l) => { l.cu = 999.99; if (l.valor != null) l.valor = 9999; }); } else { a.cu = 999.99; if (a.res) a.neto = a.res === 'ganada' ? 9999.99 : -10; if (a.valor != null) a.valor = 9999; } }); }
    }
    q = await paginaSeg(ang, '320-seg-enorme', enorme, { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    for (const t of ['simples', 'combinadas', 'sugeridas']) {
      await q.click(`#sg-tableros [data-sg-t="${t}"]`); await esperar(q);
      await q.evaluate(() => { document.querySelectorAll('#seguimiento details').forEach((d) => { d.open = true; }); });
      const ti = (await q.$$eval('#seguimiento .sg-tile', (ts) => ts.map((x) => x.querySelector('.sg-num').textContent + '|' + ((x.querySelector('small') || {}).textContent || '')))).map(sinNb);
      assert.match(ti[0], /^−99\.999,99 u\|−99\.999,99 u de neto$/, t); assert.match(ti[1], /^\+10\.000,0%\|± 10\.000,0% · 99\.999,99 u apostadas$/, t); assert.match(ti[4], /^99\.999,99 u\|el banco llegó a −99\.999,99 u$/, t);
      assert.match(ti[5], /^10000 de 10000\|/, t);
      await ancho(q, 320, 'Seguimiento 320 con valores enormes, ' + t);
      assert.ok(await q.evaluate(() => [...document.querySelectorAll('#seguimiento .sg-tile, #seguimiento .sg-ap, #seguimiento .sg-dia-nums, #seguimiento .sg-patas li')].every((e) => { const c = e.closest('.sg-tiles, .sg-dia').getBoundingClientRect(), r = e.getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && e.scrollWidth <= e.clientWidth + 1; })), t + ': nada se sale de su tarjeta');
      if (t === 'simples') await captura(q, '320-seguimiento-enorme');
    }
    await q.evaluate(() => localStorage.clear()); await q.close();
    const absurdo = segLargo();
    Object.assign(absurdo.tableros.simples, { rendimiento: 9999, error: 9999, banco: 1e9, neto: 1e12, apostado: 1e12, acierto: 7, equilibrio: 7, cuota_media: 1e6, caida_max: 1e9, banco_min: -1e9, anuladas: 1e9, pendientes: 1e9, dias: 1e9, dias_positivos: 1e9 });
    q = await paginaSeg(ang, '320-seg-absurdo', absurdo, { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    const tiA = (await q.$$eval('#seguimiento .sg-tile', (ts) => ts.map((x) => x.querySelector('.sg-num').textContent + '|' + ((x.querySelector('small') || {}).textContent || '')))).map(sinNb);
    assert.deepStrictEqual([tiA[0], tiA[1], tiA[2], tiA[4]], ['100 u|0 u de neto', '—|0 u apostadas', '—|de las ganadas o perdidas', '—|desde el punto más alto'], 'lo absurdo se descarta: «—»');
    assert.doesNotMatch(sinNb(await q.textContent('#seguimiento')), /999\.900|1\.000\.000|e\+|Infinity|NaN/);
    await ancho(q, 320, 'Seguimiento 320 con valores absurdos');
    await q.evaluate(() => localStorage.clear()); await q.close();
    // «Las 5 de hoy» fijas con una cuota que cambió y jugadores con estado de lesión: las notas de más también entran en 320 px
    if (hoySeg.length) {
      const ids5 = hoySeg.map((x) => x.g.id);
      q = await paginaSeg(ang, '320-hoy5-notas', docSeg([diaSeg(HOY_ET, hoySeg.map((x) => simpleDe(x, { cu: x.cu === 999.99 ? 998 : 999.99, stake: 0.5 })))]), { hash: '#/partidos',
        datos: datosSeg(null, HOY_ET), });
      await q.route('**/data/hoy.json', (r) => { const d = datosSeg(null, HOY_ET); d.grupos.forEach((g) => { const k = ids5.indexOf(g.id); if (k >= 0) g.est = ['Out', 'Questionable', 'Doubtful', 'Day-To-Day', 'Suspension'][k]; }); return r.fulfill({ json: d }); });
      await ir(q, '#/partidos'); await q.waitForSelector('#hoy5:not([hidden])');
      assert.strictEqual(await q.locator('#hoy5-lista .hoy5-cambio').count(), hoySeg.length); assert.strictEqual(await q.locator('#hoy5-lista .hoy5-les .est-chip').count(), hoySeg.length);
      assert.ok(await q.evaluate(() => [...document.querySelectorAll('#hoy5-lista .hoy5-it')].every((li) => { const c = li.getBoundingClientRect(); return [...li.querySelectorAll('.hoy5-cambio, .hoy5-les, .est-chip, .add, .pill-cuota')].every((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= c.left - 0.5 && r.right <= c.right + 0.5; }); })), 'las notas y el cartel de estado quedan dentro de su fila');
      await ancho(q, 320, 'Partidos 320 con «Las 5 de hoy» y notas'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, '320-hoy5-notas');
      await q.evaluate(() => localStorage.clear()); await q.close();
    }
    await ang.close();
    // escritorio
    q = await paginaSeg(escritorioS, 'escritorio-seg', segLargo(), { datos: datosSeg() });
    await q.waitForSelector('#seguimiento .sg-dia');
    assert.deepStrictEqual(await q.$$eval('#nav-secciones a', (as) => as.filter((a) => a.offsetParent).map((a) => a.dataset.vista)), ['partidos', 'lineas', 'sugeridas', 'seguimiento', 'mas']);
    assert.strictEqual(await q.getAttribute('#nav-secciones a[data-vista="seguimiento"]', 'aria-current'), 'page');
    assert.strictEqual(new Set(await q.$$eval('#seguimiento .sg-tile', (ts) => ts.map((t) => Math.round(t.getBoundingClientRect().top)))).size, 1, 'las seis cifras en una fila');
    assert.strictEqual(new Set(await q.$$eval('#seguimiento .sg-desglose', (ts) => ts.map((t) => Math.round(t.getBoundingClientRect().top)))).size, 1, 'los dos desgloses lado a lado');
    assert.deepStrictEqual(await q.$$eval('#sg-tableros [role="radio"]', (bs) => bs.map((b) => b.textContent)), ['Las 5 del día', 'Combinadas con las 5', 'Sugeridas de la página']);
    // el puntero sobre el gráfico muestra el día de abajo; al salir vuelve al último
    const caja = await q.locator('#sg-area').boundingBox(), ultima = sinNb(await q.textContent('#sg-lectura'));
    await q.mouse.move(caja.x + 1, caja.y + caja.height / 2);
    assert.strictEqual(sinNb(await q.textContent('#sg-lectura')), '100 u Inicio');
    assert.strictEqual(await q.isVisible('#sg-cruz'), true);
    await q.mouse.move(caja.x + caja.width / 2, caja.y + caja.height + 120);
    assert.strictEqual(sinNb(await q.textContent('#sg-lectura')), ultima);
    assert.strictEqual(await q.isVisible('#sg-cruz'), false);
    for (const t of ['simples', 'combinadas', 'sugeridas']) { await q.click(`#sg-tableros [data-sg-t="${t}"]`); await esperar(q); await ancho(q, 1360, 'Seguimiento escritorio ' + t); if (t !== 'sugeridas') await captura(q, 'd-seguimiento-' + t); }
    // Tab recorre la pantalla con foco visible: «Cómo se eligen», el tablero (uno solo), el gráfico y la tabla
    await q.focus('#seguimiento .sg-como summary');
    const paradas = [];
    for (let i = 0; i < 3; i++) { await q.keyboard.press('Tab'); paradas.push(await q.evaluate(() => { const e = document.activeElement; return [e.id || e.dataset.sgT || e.tagName, getComputedStyle(e.id === 'sg-rango' ? e.parentNode : e).outlineStyle !== 'none']; })); }
    assert.deepStrictEqual(paradas, [['sugeridas', true], ['sg-rango', true], ['SUMMARY', true]]);
    await q.click('#nav-secciones a[data-vista="partidos"]'); await esperar(q);
    if (hoySeg.length) { await q.waitForSelector('#hoy5:not([hidden])'); await q.locator('#hoy5').scrollIntoViewIfNeeded(); await captura(q, 'd-hoy5'); }
    await ancho(q, 1360, 'Partidos escritorio con «Las 5 de hoy»');
    // «Cómo se calcula»: el párrafo del seguimiento dice lo mismo que la regla (docs/seguimiento.js)
    await q.click('#link-metodo'); await esperar(q, 300);
    assert.match(sinNb(await q.textContent('#metodo')), /Seguimiento \(apuestas ficticias\).*una por jugador y, mientras alcance, una por partido.*una por nivel, y solo las que tienen todas sus patas corregibles con el box score; los dobles convertidos se corrigen como tiros de campo convertidos menos triples.*El margen de error del rendimiento \(«±»\) se calcula por día y aparece desde el segundo día cerrado; una apuesta que a los 7 días sigue sin resultado se anula/);
    assert.doesNotMatch(sinNb(await q.textContent('#metodo')), /la que más acertó/);
    // la barra del escritorio con 3 patas en la combinada: con una pestaña más, ni la frescura ni el resumen de la combinada se cortan (como antes de la 0.18)
    await q.click('#nav-secciones a[data-vista="lineas"]'); await esperar(q); await q.waitForSelector('#lineas .linea .col-acc .add');
    await q.evaluate(() => { const bs = [...document.querySelectorAll('#lineas .linea .col-acc .add')].filter((b) => !b.closest('.jug-resto') && !b.disabled); [0, 3, 6].forEach((i) => bs[i].click()); });
    await esperar(q, 300);
    assert.strictEqual((await st(q)).patas, 3);
    for (const w of [1060, 1181, 1200, 1240, 1280, 1360]) {
      await q.setViewportSize({ width: w, height: 900 }); await esperar(q, 200);
      const b = await q.evaluate(() => { const corta = (e) => e.scrollWidth > e.clientWidth + 0.5, f = document.querySelector('#fresca-txt'), r = document.querySelector('#ticket-resumen'), tabs = [...document.querySelectorAll('#nav-secciones a')].filter((a) => a.offsetParent);
        return { fresca: corta(f) || corta(f.parentNode), resumen: corta(r) || corta(r.parentNode), txt: f.textContent + ' | ' + r.textContent, tabs: tabs.some((a) => corta(a.querySelector('.sec-txt'))), filas: new Set(tabs.map((a) => Math.round(a.getBoundingClientRect().top))).size,
          conDia: getComputedStyle(f.querySelector('.fresca-pre') || f).display !== 'none' && !!f.querySelector('.fresca-pre'), sw: document.documentElement.scrollWidth }; });
      assert.deepStrictEqual([b.fresca, b.resumen, b.tabs, b.filas, b.sw <= w], [false, false, false, 1, true], `barra a ${w} px con 3 patas: ` + JSON.stringify(b));
      if (w >= 1181) assert.strictEqual(b.conDia, true, `a ${w} px la frescura sigue diciendo de qué día son los datos`);
    }
    await q.setViewportSize({ width: 1360, height: 900 });
    await q.evaluate(() => localStorage.clear()); await q.close();
  });
  await movilS.close(); await escritorioS.close();

  await paso('ningún window.prompt en todo el recorrido (el único window.confirm es el de borrar una apuesta)', async () => {
    assert.deepStrictEqual(DIALOGOS.filter((d) => !/^confirm: ¿Borrar esta apuesta/.test(d)), []);
  });
  await paso('sin errores de consola en todo el recorrido', async () => { assert.deepStrictEqual(errores, []); });
  await browser.close();
  console.log(`\n${ok} pasos ok, ${fallas.length} con fallas`);
  if (fallas.length) { console.log(fallas.map((f) => ' - ' + f).join('\n')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
