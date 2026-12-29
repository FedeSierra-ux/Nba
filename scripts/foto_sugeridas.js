#!/usr/bin/env node
/* Guarda en la foto del día (docs/data/historial/<fecha>.json) las combinadas sugeridas pre-partido, «las 10 que más vienen saliendo»
   y las apuestas ficticias del seguimiento (simples, dobles y soñadora con su stake, docs/seguimiento.js), para poder medir después cuántas
   se ganaron (scripts/resultados.py y scripts/seguimiento.py).

   Usa el mismo optimizador que la página (docs/sugeridas.js), la misma probabilidad conjunta con correlación (docs/correlacion.js,
   Correlacion.conjunta) y la misma lista del top (docs/top.js). Solo considera partidos que no empezaron (estado 1).
   Sugeridas: la primera foto pre-partido gana (si el día ya las tiene, no se tocan). Top y seguimiento: se renuevan mientras no empiece
   ningún partido y quedan fijos desde el primero (ver actualizarFoto).
   Si hoy no se puede armar ninguna combinada (o ningún top), esa parte no se escribe (una corrida posterior puede intentarlo).
   El archivo se escribe una sola vez, y solo si algo cambió.

   Uso: node scripts/foto_sugeridas.js [--datos docs/data]
   Node >= 18, sin dependencias. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const Sugeridas = require(path.join(RAIZ, 'docs', 'sugeridas.js'));
const Correlacion = require(path.join(RAIZ, 'docs', 'correlacion.js'));
const Top = require(path.join(RAIZ, 'docs', 'top.js'));
const Seguimiento = require(path.join(RAIZ, 'docs', 'seguimiento.js'));

function argumento(nombre, porDefecto) {
  const i = process.argv.indexOf(nombre);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto;
}

const r = (x, d) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

/* Grupos de los partidos que no empezaron (estado 1): después del inicio las líneas ya no son pre-partido. */
function gruposSinEmpezar(hoy) {
  const noEmpezados = new Set((hoy.partidos || []).filter((p) => p.estado === 1).map((p) => p.gid));
  return (hoy.grupos || []).filter((g) => g && noEmpezados.has(g.gid));
}

/* hoy: contenido de hoy.json. Devuelve la lista de combinadas en el formato del historial. */
function fotoSugeridas(hoy) {
  const grupos = gruposSinEmpezar(hoy);
  if (!grupos.length) return [];
  return Sugeridas.todas(grupos).map((c) => {
    const patas = c.legs.map((l) => ({ id: l.g.id, eq: l.g.eq, gid: l.g.gid, m: l.g.m, lado: 'mas', p: l.s.p }));
    const cj = Correlacion.conjunta(patas);
    const cuota = c.legs.reduce((a, l) => a * l.cu, 1);
    return {
      id: c.id, nombre: c.nombre, n: c.n, T: c.T, cuota: r(cuota, 3), p: r(cj.conj, 4),
      legs: c.legs.map((l) => ({ id: l.g.id, gid: l.g.gid, m: l.g.m, per: l.g.per == null ? null : l.g.per, L: l.s.L, cu: l.cu, p: l.s.p })),
    };
  });
}

/* hoy: contenido de hoy.json. Devuelve «las 10 que más vienen saliendo» de cada ventana, como las muestra la página de arranque
   (mercados principales, cuota ≥ 1,40, una línea por jugador): {l10: [...], l15: [...], l20: [...]}, cada línea
   {id, gid, m, per: null, L, cu, p, pi, h (acierto de la ventana), n (partidos de la ventana)}. Una ventana sin líneas queda en []. */
function fotoTop(hoy) {
  const grupos = gruposSinEmpezar(hoy), out = {};
  Top.VENTANAS.forEach((v) => {
    out[v.k] = Top.lista(grupos, { ventana: v.k, mercados: 'principales' }).map((x) => ({
      id: x.g.id, gid: x.g.gid, m: x.g.m, per: null, L: x.s.L, cu: x.s.cu, p: x.s.p, pi: x.s.pi == null ? null : x.s.pi, h: x.h, n: x.n,
    }));
  });
  return out;
}
const hayTop = (top) => Top.VENTANAS.some((v) => top[v.k].length > 0);

/* hoy: contenido de hoy.json. Devuelve el bloque «seg» (las 5 simples, las 3 dobles y la soñadora del día con su stake; ver Seguimiento.foto)
   o null si no hay ninguna simple. */
function fotoSeguimiento(hoy) {
  return Seguimiento.foto(gruposSinEmpezar(hoy));
}

/* Lo que hay que sumarle a la foto del día con los datos de hoy. No modifica nada: devuelve {foto (la misma, o una copia con lo nuevo),
   cambio (¿hay que escribir el archivo?), mensajes (lo que se informa por consola)}. `donde` es la ruta que se nombra en los mensajes. */
function actualizarFoto(foto, hoy, donde) {
  const tiene = (k) => Object.prototype.hasOwnProperty.call(foto, k);
  const nueva = Object.assign({}, foto), mensajes = [];
  let cambio = false;
  if (tiene('sugeridas')) {
    mensajes.push(`${hoy.fecha}: las sugeridas ya estaban guardadas (${foto.sugeridas.length}); no se tocan.`);
  } else {
    const sug = fotoSugeridas(hoy);
    if (!sug.length) {
      mensajes.push(`${hoy.fecha}: no hay combinadas sugeridas con partidos sin empezar; no se escribe nada.`);
    } else {
      nueva.sugeridas = sug; cambio = true;
      mensajes.push(`${hoy.fecha}: ${sug.length} combinadas sugeridas guardadas en ${donde}.`);
      sug.forEach((c) => mensajes.push(`  ${c.nombre} ${c.n} patas: cuota ${c.cuota}, p ${c.p}`));
    }
  }
  /* El top se renueva en cada corrida completa MIENTRAS NO EMPIECE NINGÚN PARTIDO y queda fijo desde el primero. La primera foto del día
     sale apenas pasada la medianoche del este, cuando Betano todavía no publicó la mitad de los partidos: si ganara esa, el récord mediría
     un top que no es el que la página muestra el resto del día. */
  const partidos = Array.isArray(hoy.partidos) ? hoy.partidos : [];
  const nadieEmpezo = partidos.length > 0 && partidos.every((p) => p && p.estado === 1);
  if (tiene('top') && !nadieEmpezo) {
    mensajes.push(`${hoy.fecha}: el top de líneas que más vienen saliendo ya estaba guardado y hay partidos empezados; no se toca.`);
  } else {
    const top = fotoTop(hoy);
    if (!hayTop(top)) {
      mensajes.push(`${hoy.fecha}: no hay líneas para el top con partidos sin empezar; no se guarda.`);
    } else if (tiene('top') && JSON.stringify(foto.top) === JSON.stringify(top)) {
      mensajes.push(`${hoy.fecha}: el top de líneas que más vienen saliendo no cambió; no se toca.`);
    } else {
      nueva.top = top; cambio = true;
      mensajes.push(`${hoy.fecha}: top de líneas que más vienen saliendo ${tiene('top') ? 'actualizado' : 'guardado'} en ${donde} (` +
        Top.VENTANAS.map((v) => `${v.k}: ${top[v.k].length}`).join(', ') + ').');
    }
  }
  /* Las apuestas ficticias del seguimiento: igual que el top, se renuevan mientras no empiece ningún partido y quedan fijas desde el primero
     (una apuesta no se puede cambiar con el partido empezado). Si la foto no las tenía y ya hay partidos en juego, se arman con los que faltan. */
  if (tiene('seg') && !nadieEmpezo) {
    mensajes.push(`${hoy.fecha}: las apuestas del seguimiento ya estaban guardadas y hay partidos empezados; no se tocan.`);
  } else {
    const seg = fotoSeguimiento(hoy);
    if (!seg) {
      mensajes.push(`${hoy.fecha}: no hay apuestas para el seguimiento con partidos sin empezar; no se guardan.`);
    } else if (tiene('seg') && JSON.stringify(foto.seg) === JSON.stringify(seg)) {
      mensajes.push(`${hoy.fecha}: las apuestas del seguimiento no cambiaron; no se tocan.`);
    } else {
      nueva.seg = seg; cambio = true;
      mensajes.push(`${hoy.fecha}: apuestas del seguimiento ${tiene('seg') ? 'actualizadas' : 'guardadas'} en ${donde} (${seg.simples.length} simples, ` +
        `${seg.dobles.length} dobles, ${seg.sonadora.length} soñadora).`);
      const apuesta = (x) => `${x.j} ${x.lado === 'menos' ? 'menos' : 'más'} de ${x.L} ${x.m} @ ${x.cu} (p ${x.p})`;
      seg.simples.forEach((x) => mensajes.push(`  ${x.stake} u · ${apuesta(x)}`));
      seg.dobles.concat(seg.sonadora).forEach((c) => mensajes.push(`  ${c.stake} u · cuota ${c.cuota} (p ${c.p}): ${c.legs.map(apuesta).join(' + ')}`));
    }
  }
  return { foto: cambio ? nueva : foto, cambio, mensajes };
}

function main() {
  const datos = path.resolve(argumento('--datos', path.join(RAIZ, 'docs', 'data')));
  const hoy = JSON.parse(fs.readFileSync(path.join(datos, 'hoy.json'), 'utf8'));
  const ruta = path.join(datos, 'historial', hoy.fecha + '.json');
  let foto = { fecha: hoy.fecha, lineas: [], escalera: [] };
  if (fs.existsSync(ruta)) foto = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  const res = actualizarFoto(foto, hoy, path.relative(process.cwd(), ruta) || ruta);
  if (res.cambio) {
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.writeFileSync(ruta, JSON.stringify(res.foto));
  }
  res.mensajes.forEach((m) => console.log(m));
}

if (require.main === module) main();
module.exports = { fotoSugeridas, fotoTop, fotoSeguimiento, actualizarFoto };
