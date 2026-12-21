#!/usr/bin/env node
/* Valida los archivos que genera scripts/actualizar.py antes de publicarlos (lo corre el workflow después de «Generar datos»).

   Usa JSON.parse de Node, que es tan estricto como el del navegador: Python escribe NaN o Infinity sin quejarse y esos valores NO son
   JSON, así que un solo NaN dejaría la página sin datos. Además verifica la forma mínima de hoy.json y que version.json describa
   a ESE hoy.json (hash y tamaño).

   Uso: node scripts/validar_datos.js [docs/data]      → código 0 si está todo bien; 1 y un mensaje por cada problema si no.
   Node >= 18, sin dependencias. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/* Devuelve la lista de problemas (vacía si todo está bien). */
function validar(dir) {
  const problemas = [];
  const leer = (nombre) => {
    const ruta = path.join(dir, nombre);
    let buf;
    try { buf = fs.readFileSync(ruta); } catch (e) { problemas.push(`${nombre}: no se puede leer (${e.code || e.message})`); return null; }
    try { return { buf, json: JSON.parse(buf.toString('utf8')) }; } catch (e) { problemas.push(`${nombre}: no es JSON válido (${e.message})`); return null; }
  };
  const hoy = leer('hoy.json');
  const ver = leer('version.json');
  if (hoy) {
    const d = hoy.json;
    if (!d || typeof d !== 'object' || Array.isArray(d)) problemas.push('hoy.json: no es un objeto');
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha || '')) problemas.push('hoy.json: «fecha» inválida');
      if (!ISO.test(d.generado_en || '')) problemas.push('hoy.json: «generado_en» inválido');
      if (!ISO.test(d.completo_en || '')) problemas.push('hoy.json: «completo_en» inválido');
      if (!Array.isArray(d.partidos)) problemas.push('hoy.json: «partidos» no es una lista');
      if (!Array.isArray(d.grupos)) problemas.push('hoy.json: «grupos» no es una lista');
      else if (Array.isArray(d.partidos) && d.partidos.length && !d.grupos.length) problemas.push('hoy.json: hay partidos pero ningún grupo');
      if (Array.isArray(d.grupos) && d.grupos.some((g) => !g || !Array.isArray(g.pasos) || !g.pasos.length)) problemas.push('hoy.json: hay grupos sin líneas («pasos»)');
    }
  }
  if (ver) {
    const v = ver.json;
    if (!v || typeof v !== 'object' || !ISO.test(v.generado_en || '') || typeof v.hash !== 'string') problemas.push('version.json: faltan «generado_en» o «hash»');
    else if (hoy) {
      const hash = crypto.createHash('sha256').update(hoy.buf).digest('hex').slice(0, 16);
      if (v.hash !== hash) problemas.push(`version.json: el hash (${v.hash}) no corresponde a hoy.json (${hash})`);
      if (v.bytes !== hoy.buf.length) problemas.push(`version.json: «bytes» (${v.bytes}) no coincide con el tamaño de hoy.json (${hoy.buf.length})`);
      if (hoy.json && v.generado_en !== hoy.json.generado_en) problemas.push('version.json: «generado_en» distinto al de hoy.json');
    }
  }
  return problemas;
}

function main() {
  const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'docs', 'data'));
  const problemas = validar(dir);
  if (problemas.length) {
    problemas.forEach((p) => console.error(`::error::${p}`));
    console.error(`Validación de ${dir}: ${problemas.length} problema(s). No se publica.`);
    process.exit(1);
  }
  const hoy = JSON.parse(fs.readFileSync(path.join(dir, 'hoy.json'), 'utf8'));
  console.log(`hoy.json y version.json válidos: ${hoy.fecha}, ${hoy.grupos.length} grupos, ${hoy.partidos.length} partidos (${hoy.modo}).`);
}

if (require.main === module) main();
module.exports = { validar };
