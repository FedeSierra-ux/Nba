// Pruebas de «líneas que mejoran por las bajas» (docs/app.js) y del asistente de IA (docs/asistente.js).
// No llaman a la API de Anthropic: el fetch es simulado. Ejecutar: node --test tests/asistente.test.js
const test = require('node:test');
const assert = require('node:assert');
const U = require('../docs/app.js');
const Sug = require('../docs/sugeridas.js');
const Corr = require('../docs/correlacion.js');
const A = require('../docs/asistente.js');

const paso = (L, cu, p, c, extra) => Object.assign({ L, cu, p, c, ju: +(1 / p).toFixed(2), edge: p - 1 / cu / 1.05, ev: p * cu - 1,
  h: { l5: 0.8, l10: 0.7, l20: 0.65, t: 0.6, u50: 0.6 }, n: { l5: 5, l10: 10, l20: 20, t: 20, u50: 40 } }, extra || {});
function grupo(id, j, eq, riv, gid, m, L, pasos, extra) {
  return Object.assign({ id, j, eq, riv, loc: true, gid, pos: 'G', m, mn: m, per: null, L, mu: L + 1, pt: L, p10: L, n: 20, ult: [L + 2, L - 1, L + 3, L, L + 1],
    min: 32, rol: 'titular probable', est: null, mod: 'completo', fl: [], rec: pasos[0].L, mejor: { segura: pasos[0].L, valor: pasos[0].L, rec: pasos[0].L },
    pasos, tg: [[20, 30, 1, 5, 0, '2026-12-01', 'XXX', 1]] }, extra || {});
}
const DATOS = {
  fecha: '2026-12-18', generado_en: new Date(Date.now() - 20 * 60e3).toISOString(), modo: 'liviano', reporte_lesiones: '2026-12-18 12:30',
  partidos: [
    { gid: 'g1', visita: 'OKC', local: 'CHA', utc: '2026-12-19T00:00:00Z', estado: 1, estado_texto: '7:00 pm ET', spread: 3.5, fav: 'OKC', total: 212.5, p_blowout: 0.246,
      descanso: { CHA: { b2b: false }, OKC: { b2b: true } }, records: { CHA: '8-17', OKC: '14-12' },
      lesiones: { OKC: [{ jugador: 'Alex Caruso', estado: 'Out', nota: 'Ankle' }, { jugador: 'Sin Dato', estado: 'Active' }], CHA: [] } },
    { gid: 'g2', visita: 'BOS', local: 'MIA', utc: '2026-12-18T23:00:00Z', estado: 2, estado_texto: 'Q2', spread: 1, fav: 'BOS', total: 220, p_blowout: 0.2, descanso: {}, records: {}, lesiones: {} }
  ]
};
function mundo() {
  const gs = [
    grupo(1, 'Kenrich Williams', 'OKC', 'CHA', 'g1', 'pts', 8.5, [paso(6.5, 1.35, 0.78, 'verde'), paso(8.5, 1.9, 0.6, 'verde')],
      { bj: { v: 1.88, min: 3.1, sin: ['Alex Caruso'], t: 'real' }, mejor: { segura: 6.5, valor: 8.5, rec: 8.5 }, rec: 8.5 }),
    grupo(2, 'Dennis Schröder', 'CHA', 'OKC', 'g1', 'pa', 10.5, [paso(8.5, 1.5, 0.7, 'verde')], { bj: { v: 0.2, min: 1, sin: ['Coby White'], t: 'mezcla' } }),   // subida chica: no entra
    grupo(3, 'Isaiah Hartenstein', 'OKC', 'CHA', 'g1', 'reb', 9.5, [paso(8.5, 1.55, 0.72, 'verde'), paso(10.5, 2.2, 0.5, 'rojo')], { rec: 8.5 }),
    grupo(4, 'Jugador En Vivo', 'BOS', 'MIA', 'g2', 'pts', 20.5, [paso(18.5, 1.4, 0.75, 'verde')], { bj: { v: 3, min: 5, sin: ['Estrella'], t: 'real' } }),
    grupo(5, 'Dudoso Questionable', 'CHA', 'OKC', 'g1', 'ast', 5.5, [paso(4.5, 1.5, 0.7, 'verde')], { est: 'Questionable', bj: { v: 2, min: 4, sin: ['Coby White'], t: 'real' } }),
    grupo(6, 'Jugador Triples', 'CHA', 'OKC', 'g1', 'fg3m', 2.5, [paso(1.5, 1.4, 0.7, 'verde')], { tg: undefined, bj: { v: 0.9, sin: ['Coby White'], t: 'real' } }),
    grupo(7, 'Otro Rebotero', 'CHA', 'OKC', 'g1', 'reb', 7.5, [paso(6.5, 1.45, 0.7, 'verde')], { bj: { v: 1.0, min: 2, sin: ['Coby White', 'Kon Knueppel'], t: 'estimado' } })
  ];
  const estados = { g2: 2 };
  return { data: DATOS, grupos: gs, U, Sug, Corr, estadoDe: (gid) => estados[gid] || 0 };
}

// ------------------------------------------------------------------ líneas que mejoran por las bajas
test('beneficiadosBajas: solo subida relevante, partido libre, jugador sano, mercado principal, con la mejor línea', () => {
  const m = mundo();
  const r = U.beneficiadosBajas(m.grupos, { excluir: (g) => !!m.estadoDe(g.gid) });
  assert.deepStrictEqual(r.map((x) => x.g.j), ['Kenrich Williams', 'Otro Rebotero']);       // ordenados por subida relativa (22% y 13%)
  assert.strictEqual(r[0].s.L, 8.5);                                                         // la de «mejor valor»
  assert.deepStrictEqual(r[0].sin, ['Alex Caruso']);
  assert.ok(r[0].rel > r[1].rel);
});
test('beneficiadosBajas: ignora datos rotos y respeta límite y umbrales', () => {
  const m = mundo();
  assert.deepStrictEqual(U.beneficiadosBajas(null), []);
  assert.deepStrictEqual(U.beneficiadosBajas([{ bj: 5 }, null, { id: 1, m: 'pts', bj: { v: 'x', sin: ['A'] } }]), []);
  assert.strictEqual(U.beneficiadosBajas(m.grupos, { limite: 1, excluir: (g) => !!m.estadoDe(g.gid) }).length, 1);
  assert.strictEqual(U.beneficiadosBajas(m.grupos, { minRel: 0.5 }).length, 0);              // ninguna sube un 50% de su línea
  assert.strictEqual(U.beneficiadosBajas(m.grupos, { minRel: 0.01, pmin: 0.9 }).length, 0);  // y ninguna línea llega a 90%
});
test('fSigno', () => {
  assert.strictEqual(U.fSigno(1.88), '+1,9');
  assert.strictEqual(U.fSigno(-0.72), '−0,7');
  assert.strictEqual(U.fSigno(null), '—');
});

// ------------------------------------------------------------------ herramientas
const H = () => A.crear(mundo());
test('hay una definición por herramienta, con esquema válido, y no hay herramientas sin ejecutor', () => {
  const h = H();
  assert.strictEqual(h.definiciones.length, 7);
  h.definiciones.forEach((d) => {
    assert.match(d.name, /^[a-z_]+$/);
    assert.ok(d.description.length > 40);
    assert.strictEqual(d.input_schema.type, 'object');
    assert.ok(!('error' in h.ejecutar(d.name, {})) || d.input_schema.required, d.name);   // sin argumentos no se rompe
  });
  assert.ok(h.ejecutar('inexistente', {}).error);
});
test('partidos_del_dia: estado, edad de los datos y lesionados relevantes', () => {
  const r = H().ejecutar('partidos_del_dia', {});
  assert.strictEqual(r.partidos.length, 2);
  assert.strictEqual(r.datos_actualizados_hace_minutos, 20);
  const g1 = r.partidos.find((p) => p.id === 'g1');
  assert.strictEqual(g1.estado, 'no empezó');
  assert.deepStrictEqual(g1.back_to_back, ['OKC']);
  assert.deepStrictEqual(g1.lesiones.OKC.map((i) => i.jugador), ['Alex Caruso']);          // «Active» no aparece
  assert.strictEqual(r.partidos.find((p) => p.id === 'g2').estado, 'en juego');
});
test('buscar_lineas: filtros por defecto, orden, límite y partido empezado', () => {
  const h = H();
  const r = h.ejecutar('buscar_lineas', {});
  const nombres = r.lineas.map((l) => l.jugador);
  assert.ok(!nombres.includes('Jugador En Vivo'), 'partido empezado');
  assert.ok(!nombres.includes('Jugador Triples'), 'mercado no principal');
  assert.ok(r.lineas.every((l) => l.cuota_betano >= 1.4 && l.probabilidad >= 0.55 && l.lado === 'mas'));   // 0.14: de arranque, cuota ≥ 1,40
  const ventajas = r.lineas.map((l) => l.ventaja_vs_betano);
  assert.deepStrictEqual(ventajas, ventajas.slice().sort((a, b) => b - a));
  const kw = r.lineas.find((l) => l.jugador === 'Kenrich Williams');
  assert.strictEqual(kw.linea, 8.5);                                                         // la más alta que cumple
  assert.deepStrictEqual(kw.por_bajas.sin, ['Alex Caruso']);
  assert.strictEqual(h.ejecutar('buscar_lineas', { limite: 1 }).lineas.length, 1);
  assert.strictEqual(h.ejecutar('buscar_lineas', { solo_no_empezados: false, jugador: 'en vivo' }).lineas.length, 1);
  assert.strictEqual(h.ejecutar('buscar_lineas', { todas_las_lineas: true, jugador: 'kenrich' }).lineas.length, 1);          // la de 1,35 ya no entra de arranque
  assert.strictEqual(h.ejecutar('buscar_lineas', { todas_las_lineas: true, jugador: 'kenrich', cuota_min: 1.3 }).lineas.length, 2);   // pidiéndolo, sí
  assert.strictEqual(h.ejecutar('buscar_lineas', { mercados: ['fg3m'], jugador: 'triples' }).lineas[0].historial_corto, true);
  assert.ok(h.ejecutar('buscar_lineas', { jugador: 'nadie' }).nota);
  assert.strictEqual(h.ejecutar('buscar_lineas', { jugador: 'schroder' }).total_que_cumplen, 1);   // la búsqueda ignora diéresis y tildes
});
test('buscar_lineas: entradas raras no rompen (tipos erróneos, límites)', () => {
  const h = H();
  assert.ok(h.ejecutar('buscar_lineas', { limite: 9999, prob_min: 'x', colores: 'verde', mercados: 5, orden: 'raro' }).lineas.length <= 25);
  assert.ok(h.ejecutar('buscar_lineas', { cuota_min: 0.5 }).lineas.every((l) => l.cuota_betano >= 1.3));
});
test('detalle_jugador: ficha, ambigüedad y no encontrado', () => {
  const h = H();
  const r = h.ejecutar('detalle_jugador', { jugador: 'kenrich' });
  assert.strictEqual(r.equipo, 'OKC');
  assert.strictEqual(r.mercados[0].escalera.length, 2);
  assert.ok(r.mercados[0].por_bajas);
  assert.ok(h.ejecutar('detalle_jugador', { jugador: 'zzz' }).error);
  assert.ok(h.ejecutar('detalle_jugador', { jugador: 'o' }).error.includes('varios'));
  assert.ok(h.ejecutar('detalle_jugador', {}).error);
});
test('bajas_y_beneficiados: beneficiados sin partidos empezados y lesionados', () => {
  const r = H().ejecutar('bajas_y_beneficiados', {});
  assert.deepStrictEqual(r.beneficiados.map((b) => b.jugador), ['Kenrich Williams', 'Otro Rebotero']);
  assert.deepStrictEqual(r.beneficiados[0].sin_los_ausentes, ['Alex Caruso']);
  assert.strictEqual(r.lesionados_por_partido.length, 1);
});
test('armar_combinada: respeta cuota y patas, devuelve probabilidad conjunta y registra la tarjeta', () => {
  const tarjetas = [], ctx = mundo(); ctx.registrar = (c) => tarjetas.push(c);
  const h = A.crear(ctx);
  const r = h.ejecutar('armar_combinada', { cuota_objetivo: 2.5, patas: 2, prob_min: 0.6, max_por_partido: 3 });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.patas.length, 2);
  assert.ok(r.cuota_total >= 2.5);
  assert.ok(r.probabilidad_conjunta > 0 && r.probabilidad_conjunta < 1);
  assert.ok(!r.patas.some((p) => p.jugador === 'Jugador En Vivo'));
  assert.strictEqual(tarjetas.length, 1);
  assert.strictEqual(tarjetas[0].legs.length, 2);
  // reglas imposibles: explica por qué
  const mal = h.ejecutar('armar_combinada', { cuota_objetivo: 500, patas: 3, max_por_partido: 3 });
  assert.strictEqual(mal.ok, false); assert.ok(mal.motivo && mal.sugerencia);
  assert.strictEqual(h.ejecutar('armar_combinada', { cuota_objetivo: 'abc' }).ok, false);
  assert.strictEqual(h.ejecutar('armar_combinada', { cuota_objetivo: 3, patas: 50 }).ok, false);
  assert.strictEqual(h.ejecutar('armar_combinada', { cuota_objetivo: 2, patas: 2, equipo: 'BOS', max_por_partido: 2 }).ok, false);   // BOS-MIA ya empezó
});
test('armar_combinada: excluir_jugadores', () => {
  const r = H().ejecutar('armar_combinada', { cuota_objetivo: 2.5, patas: 2, prob_min: 0.6, max_por_partido: 3, excluir_jugadores: ['kenrich'] });
  if (r.ok) assert.ok(!r.patas.some((p) => p.jugador === 'Kenrich Williams'));
});
test('evaluar_combinada: calcula cuota y probabilidad; detecta patas inexistentes o empezadas', () => {
  const ctx = mundo(), tarjetas = []; ctx.registrar = (c) => tarjetas.push(c);
  const h = A.crear(ctx);
  const ok = h.ejecutar('evaluar_combinada', { patas: [{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5 }, { jugador: 'Hartenstein', mercado: 'reb', linea: 8.5 }] });
  assert.strictEqual(ok.ok, true, JSON.stringify(ok));
  assert.ok(Math.abs(ok.cuota_total - 1.9 * 1.55) < 0.01);
  assert.strictEqual(tarjetas.length, 1);
  const mal = h.ejecutar('evaluar_combinada', { patas: [{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 99 }, { jugador: 'En Vivo', mercado: 'pts', linea: 18.5 }, { jugador: 'Nadie', mercado: 'pts', linea: 1 }, 7] });
  assert.strictEqual(mal.ok, false);
  assert.strictEqual(mal.problemas.length, 4);
  assert.strictEqual(tarjetas.length, 1, 'una combinada inválida no genera tarjeta');
  assert.strictEqual(h.ejecutar('evaluar_combinada', { patas: [] }).ok, false);
});
test('el reporte oficial de la NBA también vale para la IA: no sugiere ni arma con un jugador que da como baja o dudoso', () => {
  const base = mundo(), fuera = new Set([3]);                            // Hartenstein, baja según el reporte oficial
  const ctx = Object.assign({}, base, { fueraOficial: (g) => fuera.has(g.id), estadoOficial: (g) => (fuera.has(g.id) ? { crudo: 'Out', oficial: true, fuente: 'NBA' } : { crudo: g.est || null }) });
  const h = A.crear(ctx), sin = A.crear(base);
  const nombres = (r) => JSON.stringify(r);
  const sug = h.ejecutar('combinadas_sugeridas_del_dia', {});
  assert.ok(!/Hartenstein/.test(nombres(sug)), 'no aparece en las sugeridas');
  const arm = h.ejecutar('armar_combinada', { patas: 2, cuota_minima: 1.5 });
  assert.ok(!/Hartenstein/.test(nombres(arm.patas || [])), 'no entra en una combinada armada');
  // sin el reporte, el mismo pedido sí puede usarlo (la exclusión viene del reporte, no de otra cosa)
  const libre = sin.ejecutar('buscar_lineas', { jugador: 'Hartenstein' });
  assert.ok(/Hartenstein/.test(nombres(libre)));
  // y cuando se pregunta por él, la IA ve el estado oficial y de dónde sale
  const det = h.ejecutar('detalle_jugador', { jugador: 'Hartenstein' });
  assert.ok(/"estado_lesion":"Out"/.test(nombres(det)), nombres(det).slice(0, 300));
  assert.ok(/reporte oficial de la NBA/.test(nombres(det)));
  // un ctx con funciones que fallan o devuelven cualquier cosa no rompe nada
  const raro = A.crear(Object.assign({}, base, { fueraOficial: () => { throw new Error('x'); }, estadoOficial: () => 7 }));
  assert.ok(typeof raro.ejecutar('combinadas_sugeridas_del_dia', {}).ok === 'boolean');
  assert.ok(raro.ejecutar('detalle_jugador', { jugador: 'Hartenstein' }));
});
test('combinadas_sugeridas_del_dia no rompe con pocos datos', () => {
  const r = H().ejecutar('combinadas_sugeridas_del_dia', {});
  assert.ok(typeof r.ok === 'boolean');
});

// ------------------------------------------------------------------ cliente de la API (fetch simulado)
function respuesta(status, json) { return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(json) }); }
test('conversar: bucle de herramientas, encabezados correctos y tarjetas', async () => {
  const llamadas = [];
  const fetchFn = (url, op) => {
    llamadas.push({ url, op, body: JSON.parse(op.body) });
    if (llamadas.length === 1) return respuesta(200, { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Veo…' },
      { type: 'tool_use', id: 'tu_1', name: 'armar_combinada', input: { cuota_objetivo: 2.5, patas: 2, prob_min: 0.6, max_por_partido: 3 } }] });
    return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Listo: **2 patas**.' }] });
  };
  const mensajes = [];
  const r = await A.conversar({ clave: 'sk-ant-test', modelo: 'claude-opus-5-5', fetch: fetchFn }, mensajes, 'Armame una', mundo());
  assert.strictEqual(r.texto, 'Listo: **2 patas**.');
  assert.deepStrictEqual(r.herramientas, ['armar_combinada']);
  assert.strictEqual(r.tarjetas.length, 1);
  const [c1, c2] = llamadas;
  assert.strictEqual(c1.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(c1.op.headers['x-api-key'], 'sk-ant-test');
  assert.strictEqual(c1.op.headers['anthropic-version'], '2023-06-01');
  assert.strictEqual(c1.op.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.strictEqual(c1.body.model, 'claude-opus-5-5');
  assert.strictEqual(c1.body.tools.length, 7);
  assert.ok(!('temperature' in c1.body) && !('thinking' in c1.body) && !('tool_choice' in c1.body));
  assert.strictEqual(c1.body.fallbacks, 'default');
  assert.strictEqual(c1.op.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  // la segunda llamada lleva el resultado de la herramienta y el turno del asistente tal cual
  const ult = c2.body.messages[c2.body.messages.length - 1];
  assert.strictEqual(ult.role, 'user');
  assert.strictEqual(ult.content[0].type, 'tool_result');
  assert.strictEqual(ult.content[0].tool_use_id, 'tu_1');
  assert.ok(JSON.parse(ult.content[0].content).ok);
  assert.strictEqual(c2.body.messages[c2.body.messages.length - 2].role, 'assistant');
  assert.strictEqual(mensajes.length, 2, 'de la pregunta ya respondida solo quedan el texto del usuario y la respuesta final');
  assert.deepStrictEqual(mensajes.map((m) => m.role), ['user', 'assistant']);
  assert.strictEqual(typeof mensajes[1].content, 'string');
  assert.match(mensajes[1].content, /^Listo: \*\*2 patas\*\*\./);
  assert.match(mensajes[1].content, /combinada con barras/, 'la IA puede retomar la combinada mostrada');
});
test('conversar: Haiku va sin fallbacks y un 400 por fallbacks se reintenta sin ellos', async () => {
  let n = 0;
  const f1 = (url, op) => { const b = JSON.parse(op.body); assert.ok(!('fallbacks' in b)); assert.ok(!op.headers['anthropic-beta']); return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hola' }] }); };
  assert.strictEqual((await A.conversar({ clave: 'k', modelo: 'claude-haiku-5-5', fetch: f1 }, [], 'x', mundo())).texto, 'hola');
  const f2 = (url, op) => { n++; const b = JSON.parse(op.body); return b.fallbacks ? respuesta(400, { error: { message: 'invalid fallbacks' } }) : respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }); };
  assert.strictEqual((await A.conversar({ clave: 'k', modelo: 'claude-sonnet-5-5', fetch: f2 }, [], 'x', mundo())).texto, 'ok');
  assert.strictEqual(n, 2);
});
test('conversar: errores de la API con mensajes en castellano y herramienta desconocida no rompe el bucle', async () => {
  await assert.rejects(A.conversar({ clave: 'mala', fetch: () => respuesta(401, { error: { message: 'invalid x-api-key' } }) }, [], 'x', mundo()), /clave de API no es válida/);
  await assert.rejects(A.conversar({ clave: 'k', dormir: () => Promise.resolve(), fetch: () => respuesta(429, {}) }, [], 'x', mundo()), /límite de uso/);
  await assert.rejects(A.conversar({ clave: 'k', fetch: () => Promise.reject(new TypeError('Failed to fetch')) }, [], 'x', mundo()), /Failed to fetch/);
  let n = 0;
  const f = () => (++n === 1 ? respuesta(200, { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'nope', input: {} }] }) : respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'sigo' }] }));
  const r = await A.conversar({ clave: 'k', fetch: f }, [], 'x', mundo());
  assert.strictEqual(r.texto, 'sigo');
  // bucle infinito de herramientas: se corta
  const inf = () => respuesta(200, { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'partidos_del_dia', input: {} }] });
  assert.match((await A.conversar({ clave: 'k', fetch: inf }, [], 'x', mundo())).texto, /demasiadas consultas/);
  const rech = () => respuesta(200, { stop_reason: 'refusal', content: [] });
  assert.match((await A.conversar({ clave: 'k', fetch: rech }, [], 'x', mundo())).texto, /rechazo/);
});
test('el prompt del sistema trae las reglas clave', () => {
  const p = A.promptSistema(DATOS, 12);
  ['español rioplatense', 'Nunca calcules a mano', 'herramientas', 'historial corto', 'no recomiendes montos', 'hace 12 minutos'].forEach((t) => assert.ok(p.includes(t), t));
});

// ------------------------------------------------------------------ markdown seguro
test('markdown escapa HTML y arma listas, negritas y tablas', () => {
  const h = A.markdown('Hola <img src=x onerror=alert(1)> **fuerte**\n\n- uno\n- dos\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>');
  assert.ok(!/<img|<script/i.test(h));
  assert.ok(h.includes('&lt;img'));
  assert.ok(h.includes('<b>fuerte</b>'));
  assert.ok(h.includes('<ul><li>uno</li><li>dos</li></ul>'));
  assert.ok(h.includes('<table>') && h.includes('<th>A</th>') && h.includes('<td>2</td>'));
  assert.ok(!/<a\b|href=/i.test(A.markdown('[x](javascript:alert(1))')));           // los enlaces no se convierten en <a>
});

// ------------------------------------------------------------------ v0.9: historial compacto, reintentos, barra de líneas, estado del jugador
test('conversar: la segunda pregunta no reenvía herramientas viejas y una pregunta fallida no ensucia el historial', async () => {
  const cuerpos = [];
  let n = 0;
  const f = (url, op) => {
    const b = JSON.parse(op.body); cuerpos.push(b); n++;
    if (n === 1) return respuesta(200, { stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: 'x', signature: 's' }, { type: 'tool_use', id: 'a', name: 'partidos_del_dia', input: {} }] });
    if (n === 2) return respuesta(200, { stop_reason: 'end_turn', content: [] });                      // respuesta vacía: no debe romper la pregunta siguiente
    if (n === 3) return respuesta(400, { error: { message: 'algo raro' } });
    return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'segunda' }] });
  };
  const hist = [], cfg = { clave: 'k', fetch: f, modelo: 'claude-haiku-5-5' };
  const r1 = await A.conversar(cfg, hist, 'primera', mundo());
  assert.strictEqual(r1.texto, 'No tengo una respuesta para eso.');
  assert.deepStrictEqual(hist, [{ role: 'user', content: 'primera' }, { role: 'assistant', content: 'No tengo una respuesta para eso.' }]);
  await assert.rejects(A.conversar(cfg, hist, 'tercera', mundo()), /400/);
  assert.strictEqual(hist.length, 2, 'si falla, el historial queda como estaba');
  const r2 = await A.conversar(cfg, hist, 'segunda', mundo());
  assert.strictEqual(r2.texto, 'segunda');
  const ult = cuerpos[cuerpos.length - 1].messages;
  assert.deepStrictEqual(ult.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.ok(ult.every((m) => typeof m.content === 'string'), 'solo texto plano: nada de tool_use, thinking ni tool_result de turnos anteriores');
  assert.strictEqual(hist.length, 4);
});
test('conversar: el historial se recorta y siempre empieza con un mensaje del usuario', async () => {
  const f = () => respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
  const hist = [];
  for (let i = 0; i < 12; i++) await A.conversar({ clave: 'k', fetch: f }, hist, 'p' + i, mundo());
  assert.ok(hist.length <= 16 && hist[0].role === 'user');
  assert.strictEqual(hist[hist.length - 2].content, 'p11');
});
test('llamar: ante un 429 espera lo que pide la API, avisa y reintenta (hasta 2 veces)', async () => {
  let n = 0; const esperas = [], avisos = [];
  const f = () => {
    n++;
    if (n < 3) return Promise.resolve({ ok: false, status: 429, headers: { get: (k) => (k === 'retry-after' ? '7' : null) }, json: () => Promise.resolve({ error: { message: 'rate limit' } }) });
    return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'listo' }] });
  };
  const r = await A.conversar({ clave: 'k', fetch: f, dormir: (ms) => { esperas.push(ms); return Promise.resolve(); } }, [], 'x', mundo(), { espera: (s) => avisos.push(s) });
  assert.strictEqual(r.texto, 'listo');
  assert.deepStrictEqual(esperas, [7000, 7000]);
  assert.deepStrictEqual(avisos, [7, 7]);
  n = 0;
  const siempre = () => { n++; return respuesta(429, { error: { message: 'tokens per minute' } }); };
  await assert.rejects(A.conversar({ clave: 'k', fetch: siempre, dormir: () => Promise.resolve() }, [], 'x', mundo()), /límite de uso.*Detalle: tokens per minute/);
  assert.strictEqual(n, 3, 'un intento y dos reintentos');
});
test('escalera: solo pasos con cuota, de la línea más baja a la más alta', () => {
  const g = { pasos: [{ L: 10.5, cu: 2, p: 0.5, c: 'rojo' }, { L: 6.5, cu: 1.3, p: 0.8, c: 'verde' }, { L: 8.5, cu: null, p: 0.6, c: 'verde' }, { L: 9.5, cu: 1.6, p: 0.65, c: 'amarillo' }] };
  assert.deepStrictEqual(A.escalera(g).map((s) => s.L), [6.5, 9.5, 10.5]);
  assert.deepStrictEqual(A.escalera(null), []);
});
test('totales: la cuota es el producto, sube con la línea y baja la probabilidad; con correlación', () => {
  const m = mundo();
  const g = m.grupos.find((x) => x.j === 'Kenrich Williams');
  const bajo = A.totales([{ g, s: g.pasos[0] }], Corr), alto = A.totales([{ g, s: g.pasos[1] }], Corr);
  assert.ok(Math.abs(bajo.cuota - 1.35) < 1e-9 && Math.abs(alto.cuota - 1.9) < 1e-9);
  assert.ok(alto.p < bajo.p && alto.cuota > bajo.cuota);
  const h = m.grupos.find((x) => x.j === 'Isaiah Hartenstein');
  const dos = A.totales([{ g, s: g.pasos[1] }, { g: h, s: h.pasos[0] }], Corr);
  assert.ok(Math.abs(dos.cuota - 1.9 * 1.55) < 1e-9);
  assert.ok(dos.p > 0 && dos.p < alto.p && dos.uno >= 2);
  assert.deepStrictEqual(A.totales([], Corr), { cuota: null, p: null, indep: null, corr: 0, uno: null });
});
test('estadoJugador: cuestionable, dudoso, probable, baja y sin reporte', () => {
  assert.strictEqual(A.estadoJugador({ est: 'Questionable' }).txt, 'Cuestionable');
  assert.strictEqual(A.estadoJugador({ est: 'Questionable' }).nivel, 'medio');
  assert.strictEqual(A.estadoJugador({ est: 'Doubtful' }).txt, 'Dudoso');
  assert.strictEqual(A.estadoJugador({ est: 'Doubtful' }).nivel, 'alto');
  assert.strictEqual(A.estadoJugador({ est: 'Probable' }).nivel, 'bajo');
  assert.strictEqual(A.estadoJugador({ est: 'Out' }).txt, 'Baja');
  assert.strictEqual(A.estadoJugador({ est: 'Algo Nuevo' }).txt, 'Algo Nuevo');
  const s = A.estadoJugador({ est: null });
  assert.strictEqual(s.txt, 'Sin lesión reportada'); assert.strictEqual(s.nivel, 'ok'); assert.strictEqual(s.crudo, null);
});
test('el prompt pide decir el estado de lesión junto al jugador', () => {
  const p = A.promptSistema(DATOS, 5);
  assert.ok(p.includes('estado_lesion') && p.includes('cuestionable') && p.includes('dudoso') && p.includes('probable'));
});
test('estadoJugador: si el estado lo puso ESPN (más reciente), se dice y la IA recibe la fuente', () => {
  const e = A.estadoJugador({ est: 'Out', est_f: 'ESPN' });
  assert.strictEqual(e.txt, 'Baja'); assert.strictEqual(e.fuente, 'ESPN'); assert.match(e.ayuda, /Dato de ESPN, más reciente que el reporte de LudoProps/);
  assert.strictEqual(A.estadoJugador({ est: 'Out' }).fuente, null);
  const m = mundo(), g = m.grupos.find((q) => q.j === 'Isaiah Hartenstein');
  g.est = 'Out'; g.est_f = 'ESPN';
  const r = A.crear(m).ejecutar('detalle_jugador', { jugador: 'Hartenstein' });
  assert.strictEqual(r.mercados[0].estado_lesion, 'Out');
  assert.match(r.mercados[0].estado_fuente, /ESPN/);
});
test('buscar_lineas: la fila trae estado_fuente cuando ESPN cambió el estado', () => {
  const m = mundo(), g = m.grupos.find((q) => q.j === 'Isaiah Hartenstein');
  g.est = 'Out'; g.est_f = 'ESPN';
  const r = A.crear(m).ejecutar('buscar_lineas', { jugador: 'Hartenstein' });
  const fila = (r.lineas || r.filas || r.resultados || [])[0];
  assert.ok(fila, JSON.stringify(r).slice(0, 200));
  assert.match(fila.estado_fuente, /ESPN/);
});

// ------------------------------------------------------------------ registro de partidos aparte (data/tg.json)
test('detalle_jugador: ultimos_partidos sale del registro (embebido o de tg.json ya bajado) y no se rompe sin él', () => {
  const m = mundo();
  const g = m.grupos.find((q) => q.j === 'Isaiah Hartenstein');
  g.tg = [[11, 28, 0, -3, 1, '2026-11-30', 'CHA', 1], [9, 25, 1, 4, 0, '2026-12-01', 'MIA', 1]];
  const r = A.crear(m).ejecutar('detalle_jugador', { jugador: 'Hartenstein' });
  assert.deepStrictEqual(r.mercados[0].ultimos_partidos, [
    { fecha: '2026-11-30', rival: 'CHA', local: false, valor: 11, minutos: 28 }, { fecha: '2026-12-01', rival: 'MIA', local: true, valor: 9, minutos: 25 }]);
  // grupo con htg (hoy.json nuevo): el registro llega de tg.json; sin cargarlo todavía, la ficha sale igual, sin ese detalle
  delete g.tg; g.htg = true;
  U.fijarTg(null);
  assert.strictEqual(A.crear(m).ejecutar('detalle_jugador', { jugador: 'Hartenstein' }).mercados[0].ultimos_partidos, undefined);
  assert.strictEqual(A.crear(m).ejecutar('detalle_jugador', { jugador: 'Hartenstein' }).mercados[0].historial_corto, false, 'htg cuenta como historial completo');
  U.fijarTg({ [U.gkey(g)]: [[14, 30, 1, 2, 0, '2026-12-02', 'BOS', 1]] });
  assert.strictEqual(A.crear(m).ejecutar('detalle_jugador', { jugador: 'Hartenstein' }).mercados[0].ultimos_partidos[0].rival, 'BOS');
  U.fijarTg(null);
});
test('conversar: detalle_jugador espera a que se baje tg.json (y sigue sin él si no se puede)', async () => {
  const m = mundo();
  const g = m.grupos.find((q) => q.j === 'Isaiah Hartenstein');
  delete g.tg; g.htg = true;
  U.fijarTg(null);
  const llamar = async (cargarTg) => {
    let n = 0, resultado = null;
    const f = (url, op) => {
      if (++n === 1) return respuesta(200, { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'detalle_jugador', input: { jugador: 'Hartenstein' } }] });
      resultado = JSON.parse(JSON.parse(op.body).messages.slice(-1)[0].content[0].content);
      return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'listo' }] });
    };
    await A.conversar({ clave: 'k', fetch: f }, [], 'x', Object.assign({}, m, { cargarTg }));
    return resultado;
  };
  const ok = await llamar(() => new Promise((res) => setTimeout(() => { U.fijarTg({ [U.gkey(g)]: [[14, 30, 1, 2, 0, '2026-12-02', 'BOS', 1]] }); res(); }, 20)));
  assert.strictEqual(ok.mercados[0].ultimos_partidos[0].rival, 'BOS', 'esperó la carga');
  U.fijarTg(null);
  const mal = await llamar(() => Promise.reject(new Error('sin red')));
  assert.strictEqual(mal.mercados[0].ultimos_partidos, undefined);
  assert.strictEqual(mal.jugador, 'Isaiah Hartenstein');
});

// ------------------------------------------------------------------ v0.12: leer una combinada desde una imagen (API simulada)
function mundoLec(extra) {
  const m = mundo();
  m.grupos.push(
    grupo(8, 'Jalen Williams', 'OKC', 'CHA', 'g1', 'pts', 20.5, [paso(18.5, 1.5, 0.7, 'verde'), paso(20.5, 1.9, 0.55, 'amarillo')]),
    grupo(9, 'Jaren Jackson Jr.', 'BOS', 'MIA', 'g2', 'pra', 30.5, [paso(28.5, 1.6, 0.6, 'verde')]),
    grupo(10, 'Nikola Jokić', 'CHA', 'OKC', 'g1', 'reb', 11.5, [paso(10.5, 1.5, 0.7, 'verde'), paso(12.5, 2.1, 0.45, 'amarillo')]));
  m.registrarLectura = (l) => { m.lecturas = (m.lecturas || []).concat([l]); };
  return Object.assign(m, extra || {});
}
const leer = (patas, extra) => { const m = mundoLec(); const r = A.crear(m).ejecutar('proponer_patas_leidas', Object.assign({ patas }, extra || {})); return { r, lec: (m.lecturas || [])[0] }; };
const IMG = { media_type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' };

test('proponer_patas_leidas: match exacto, tildes y sufijos, jugador por inicial y mercado con alias', () => {
  const { r, lec } = leer([
    { jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5, lado: 'mas', cuota: 1.9 },
    { jugador: 'dennis schroder', mercado: 'pa', linea: 8.5, lado: 'mas' },
    { jugador: 'Jaren Jackson', mercado: 'pra', linea: 28.5, lado: 'mas' },            // el sitio dice «Jaren Jackson Jr.»
    { jugador: 'Nikola Jokic', mercado: 'rebotes', linea: 10.5, lado: 'mas' },          // sin tilde y con alias del mercado
    { jugador: 'J. Williams', mercado: 'pts', linea: 20.5, lado: 'mas', partido: 'OKC @ CHA' },
    { jugador: 'Jugador Triples', mercado: '3pm', linea: 1.5, lado: 'mas' }]);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.patas_recibidas, 6);
  assert.deepStrictEqual(lec.patas.map((p) => p.estado), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  assert.deepStrictEqual(lec.patas.map((p) => p.g.j), ['Kenrich Williams', 'Dennis Schröder', 'Jaren Jackson Jr.', 'Nikola Jokić', 'Jalen Williams', 'Jugador Triples']);
  assert.strictEqual(lec.patas[0].s.L, 8.5);
  assert.strictEqual(lec.patas[5].g.m, 'fg3m');
  assert.ok(lec.patas[4].info.some((t) => /Jalen Williams/.test(t)), 'avisa cómo interpretó «J. Williams»');
  assert.strictEqual(lec.validas().length, 6);
  assert.ok(Math.abs(lec.cuotaSitio() - 1.9 * 1.5 * 1.6 * 1.5 * 1.9 * 1.4) < 1e-9, 'la cuota total sale del sitio');
});
test('proponer_patas_leidas: si la línea exacta no está publicada ofrece la más cercana con aviso, y se puede corregir', () => {
  const { lec } = leer([{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 9.5, lado: 'mas' }]);
  const p = lec.patas[0];
  assert.strictEqual(p.estado, 'aviso'); assert.strictEqual(p.s.L, 8.5);
  assert.match(p.motivos[0], /9,5.*no está publicada.*8,5/);
  assert.deepStrictEqual(p.lineas.map((x) => x.L), [6.5, 8.5]);
  lec.elegirLinea(0, 6.5);
  assert.strictEqual(lec.patas[0].s.L, 6.5); assert.strictEqual(lec.patas[0].estado, 'aviso');
  assert.strictEqual(lec.cuotaSitio(), 1.35);
  // empate entre dos líneas: la más baja
  assert.strictEqual(leer([{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 7.5, lado: 'mas' }]).lec.patas[0].s.L, 6.5);
});
test('proponer_patas_leidas: jugador ausente, mercado sin línea, lado «menos», mercado raro y línea ilegible quedan «no se puede seguir» con motivo', () => {
  const { lec } = leer([
    { jugador: 'Luka Doncic', mercado: 'pts', linea: 30.5, lado: 'mas' },
    { jugador: 'Kenrich Williams', mercado: 'ast', linea: 2.5, lado: 'mas' },
    { jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5, lado: 'menos' },
    { jugador: 'Kenrich Williams', mercado: 'otro', linea: 8.5, lado: 'mas' },
    { jugador: 'Kenrich Williams', mercado: 'pts', lado: 'mas', dudosa: true },
    { mercado: 'pts', linea: 8.5 }]);
  assert.deepStrictEqual(lec.patas.map((p) => p.estado), ['no', 'no', 'no', 'no', 'no', 'no']);
  assert.match(lec.patas[0].motivos[0], /No encontré a «Luka Doncic»/);
  assert.match(lec.patas[1].motivos[0], /no tiene línea de asistencias/);
  assert.match(lec.patas[2].motivos[0], /solo maneja «más de»/);
  assert.match(lec.patas[3].motivos[0], /No reconocí el mercado/);
  assert.match(lec.patas[4].motivos[0], /No pude leer la línea/);
  assert.match(lec.patas[5].motivos[0], /nombre del jugador/);
  assert.strictEqual(lec.validas().length, 0); assert.strictEqual(lec.cuotaSitio(), null);
});
test('proponer_patas_leidas: apellido ambiguo se elige a mano (o se desempata con el partido); repetidas y partido en juego', () => {
  const { lec } = leer([{ jugador: 'Williams', mercado: 'pts', linea: 18.5, lado: 'mas' }]);
  const p = lec.patas[0];
  assert.strictEqual(p.estado, 'ambigua'); assert.deepStrictEqual(p.jugadores.map((j) => j.id).sort(), [1, 8]); assert.strictEqual(lec.validas().length, 0);
  lec.elegirJugador(0, 8);
  assert.strictEqual(lec.patas[0].estado, 'ok'); assert.strictEqual(lec.patas[0].g.j, 'Jalen Williams'); assert.strictEqual(lec.validas().length, 1);
  // repetida: la segunda no se carga dos veces
  const d = leer([{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5 }, { jugador: 'K. Williams', mercado: 'pts', linea: 6.5 }]).lec;
  assert.deepStrictEqual(d.patas.map((x) => x.ef), ['ok', 'no']); assert.strictEqual(d.patas[1].repetida, true); assert.strictEqual(d.validas().length, 1);
  // partido ya empezado: se carga igual (para seguirla en vivo) y lo dice
  const v = leer([{ jugador: 'Jugador En Vivo', mercado: 'pts', linea: 18.5, lado: 'mas' }]).lec.patas[0];
  assert.strictEqual(v.estado, 'ok'); assert.ok(v.info.some((t) => /ya empezó.*En vivo/.test(t)));
});
test('proponer_patas_leidas: cuota de la imagen vs cuota del sitio, cuota total, casa, tope de 12 y entrada vacía', () => {
  const { lec } = leer([{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5, cuota: 1.5 }], { cuota_total: 1.5, casa: 'Betano', notas: 'x' });
  assert.deepStrictEqual([lec.patas[0].cuota_imagen, lec.patas[0].cuota_sitio, lec.cuota_total_imagen, lec.casa], [1.5, 1.9, 1.5, 'Betano']);
  const muchas = Array.from({ length: 15 }, () => ({ jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5 }));
  const g = leer(muchas).lec; assert.strictEqual(g.patas.length, 12); assert.strictEqual(g.omitidas, 3);
  assert.strictEqual(A.crear(mundoLec()).ejecutar('proponer_patas_leidas', { patas: [] }).ok, false);
  assert.ok(!('proponer_patas_leidas' in {}) && !H().definiciones.some((d) => d.name === 'proponer_patas_leidas'), 'sin imagen no se ofrece la herramienta de lectura');
  assert.strictEqual(A.DEF_LECTURA.input_schema.properties.patas.items.properties.lado.enum.join(), 'mas,menos');
});

test('conversar con imagen: la request lleva el bloque de imagen y la herramienta de lectura; la app resuelve contra los datos del sitio', async () => {
  const llamadas = [];
  const f = (url, op) => {
    const b = JSON.parse(op.body); llamadas.push(b);
    if (llamadas.length === 1) return respuesta(200, { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu1', name: 'proponer_patas_leidas', input: {
      patas: [{ jugador: 'Kenrich Williams', mercado: 'pts', linea: 8.5, lado: 'mas', cuota: 1.9 }, { jugador: 'Luka Doncic', mercado: 'pts', linea: 30.5, lado: 'mas' }], cuota_total: 5.2, casa: 'Betano' } }] });
    return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Leí 2 patas.' }] });
  };
  const hist = [], m = mundoLec();
  const r = await A.conversar({ clave: 'k', fetch: f, modelo: 'claude-opus-5-5' }, hist, 'Esta es mi combinada', m, null, { imagen: IMG });
  const u = llamadas[0].messages[llamadas[0].messages.length - 1];
  assert.strictEqual(u.role, 'user');
  assert.deepStrictEqual(u.content[0], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: IMG.data } });
  assert.deepStrictEqual(u.content[1], { type: 'text', text: 'Esta es mi combinada' });
  assert.strictEqual(llamadas[0].tools.length, 8); assert.ok(llamadas[0].tools.some((t) => t.name === 'proponer_patas_leidas'));
  assert.strictEqual(llamadas[0].model, 'claude-opus-5-5');
  assert.match(llamadas[0].system[0].text, /TRANSCRIBIR/);
  assert.match(llamadas[0].system[0].text, /no inventes/);
  assert.strictEqual(r.lecturas.length, 1);
  assert.deepStrictEqual(r.lecturas[0].patas.map((p) => p.estado), ['ok', 'no']);
  assert.strictEqual(r.texto, 'Leí 2 patas.'); assert.deepStrictEqual(r.herramientas, ['proponer_patas_leidas']);
  // la segunda vuelta lleva el resultado de la herramienta (corto, sin los números del sitio) y sigue con la imagen dentro del turno
  const tr = JSON.parse(llamadas[1].messages[llamadas[1].messages.length - 1].content[0].content);
  assert.deepStrictEqual([tr.ok, tr.patas_recibidas], [true, 2]);
  // el historial NO guarda la imagen: solo el texto, una nota y lo leído
  const js = JSON.stringify(hist);
  assert.ok(!js.includes(IMG.data) && !js.includes('base64') && !js.includes('"image"'));
  assert.strictEqual(hist.length, 2); assert.ok(hist.every((x) => typeof x.content === 'string'));
  assert.match(hist[0].content, /^Esta es mi combinada\n\[imagen de combinada adjunta; no se guarda\]$/);
  assert.match(hist[1].content, /Kenrich Williams más de 8.5 pts/);
  // la pregunta siguiente (sin imagen) viaja como texto plano y con las 7 herramientas de siempre
  const f2 = (url, op) => { const b = JSON.parse(op.body); llamadas.push(b); return respuesta(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }); };
  await A.conversar({ clave: 'k', fetch: f2 }, hist, 'y ahora?', m);
  const b3 = llamadas[llamadas.length - 1];
  assert.strictEqual(b3.tools.length, 7); assert.ok(b3.messages.every((x) => typeof x.content === 'string'));
});
test('conversar con imagen: formato inválido o demasiado grande se rechaza antes de llamar; 400/413 de la API con mensajes claros', async () => {
  let n = 0; const f = () => { n++; return respuesta(200, { stop_reason: 'end_turn', content: [] }); };
  await assert.rejects(A.conversar({ clave: 'k', fetch: f }, [], 'x', mundoLec(), null, { imagen: { media_type: 'image/bmp', data: 'AAAA' } }), (e) => e.status === 400 && /PNG, JPG, WebP o GIF/.test(e.message));
  await assert.rejects(A.conversar({ clave: 'k', fetch: f }, [], 'x', mundoLec(), null, { imagen: { media_type: 'image/jpeg', data: 'A'.repeat(A.MAX_B64 + 1) } }), (e) => e.status === 413 && /muy grande/.test(e.message));
  assert.strictEqual(n, 0, 'no se llama a la API');
  const hist = [];
  await assert.rejects(A.conversar({ clave: 'k', fetch: () => respuesta(400, { error: { message: 'messages.0.content.0.image.source.base64: invalid image data' } }) }, hist, 'x', mundoLec(), null, { imagen: IMG }), /no pudo leer la imagen/);
  await assert.rejects(A.conversar({ clave: 'k', fetch: () => respuesta(413, {}) }, hist, 'x', mundoLec(), null, { imagen: IMG }), /imagen es muy grande/);
  assert.deepStrictEqual(hist, [], 'si falla, el historial queda como estaba');
  await assert.rejects(A.conversar({ clave: 'k', fetch: () => respuesta(413, {}) }, [], 'x', mundoLec()), /conversación quedó demasiado larga/);   // sin imagen sigue igual
});
test('archivos de imagen: solo PNG/JPEG/WebP/GIF, hasta 10 MB, y se reduce a 1568 px de lado largo', () => {
  assert.deepStrictEqual(A.TIPOS_IMAGEN, ['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].forEach((t) => assert.strictEqual(A.validarArchivoImagen({ type: t, size: 1000 }).ok, true));
  ['image/bmp', 'application/pdf', 'image/svg+xml', 'text/plain', ''].forEach((t) => assert.strictEqual(A.validarArchivoImagen({ type: t, size: 1000 }).ok, false, t));
  assert.match(A.validarArchivoImagen({ type: 'image/png', size: 10 * 1024 * 1024 + 1 }).motivo, /10 MB/);
  assert.strictEqual(A.validarArchivoImagen({ type: 'image/png', size: 10 * 1024 * 1024 }).ok, true);
  assert.strictEqual(A.validarArchivoImagen({ type: 'image/png', size: 0 }).ok, false);
  assert.deepStrictEqual(A.planImagen(3136, 1000, 900000), { ancho: 1568, alto: 500, original: false });
  assert.deepStrictEqual(A.planImagen(800, 3136, 900000), { ancho: 400, alto: 1568, original: false });
  assert.deepStrictEqual(A.planImagen(600, 400, 50000), { ancho: 600, alto: 400, original: true });        // chica: se manda tal cual
  assert.strictEqual(A.planImagen(600, 400, 900000).original, false);                                       // entra pero pesa: se recomprime
});
