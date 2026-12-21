/* NBA Semáforo — «Mis filtros» de Líneas: guarda la combinación actual de filtros con un nombre y la vuelve a aplicar con un toque.
   Vive dentro de «Más filtros». Se guarda en este navegador (localStorage, clave nba_semaforo_filtros_v1, hasta 8 filtros).
   Solo criterios estables: probabilidad mínima, semáforo, tipo y mercado exacto, «Solo modelo completo», «Ocultar dudosos y bajas»,
   columna de acierto y orden. El partido elegido y la búsqueda NO se guardan (cambian todos los días).
   La lógica pura (validar, guardar, renombrar, borrar) está en NbaUtil (app.js) y se prueba en Node (tests/app.test.js);
   poner los criterios en los controles y repintar es app.js (ponerFiltros). */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  var CLAVE = 'nba_semaforo_filtros_v1';
  var A = null, U = null;
  // lista guardada, modo edición (muestra renombrar / borrar), formulario abierto ({id} al renombrar) y último aviso
  var E = { lista: [], editando: false, form: null, msg: '', fallo: false };
  var $ = function (s) { return document.querySelector(s); };

  function init(app) {
    A = app; U = app.U;
    var c = $('#mis-filtros'); if (!c) return;
    E.lista = U.leerFiltrosGuardados(A.leer(CLAVE, null));     // basura en localStorage → lista vacía, sin romper nada
    c.addEventListener('click', clic);
    c.addEventListener('submit', function (e) { e.preventDefault(); enviar(); });
    c.addEventListener('keydown', function (e) { if (e.key === 'Escape' && E.form) { e.preventDefault(); cerrarForm(); A.enfocar($('#mf-guardar')); } });
    pintar();
  }

  function persistir() {
    try { localStorage.setItem(CLAVE, JSON.stringify(U.serializarFiltros(E.lista))); E.fallo = false; return true; }
    catch (e) { E.fallo = true; return false; }
  }
  var criteriosActuales = function () {
    var S = A.S;
    return { minP: S.minP, colores: Array.from(S.colores), grupo: S.grupo, mercado: S.mercado, soloCompleto: S.soloCompleto, ocultarBajas: S.ocultarBajas, orden: S.orden, acierto: S.acierto };
  };
  var buscar = function (id) { for (var i = 0; i < E.lista.length; i++) if (E.lista[i].id === id) return E.lista[i]; return null; };
  var nombreDe = function (id) { var f = buscar(id); return f ? f.nombre : ''; };

  // ------------------------------------------------------------------ pintar
  function pintar() {
    var c = $('#mis-filtros'); if (!c) return;
    var esc = A.esc, hay = E.lista.length > 0, ren = E.form && E.form.id;
    c.innerHTML = '<div class="mf-cab"><b id="mf-tit">Mis filtros</b>' +
      '<button type="button" class="btn" id="mf-guardar" data-mf-guardar aria-expanded="' + (!!E.form && !ren) + '" aria-controls="mf-form">Guardar filtros</button>' +
      (hay ? '<button type="button" class="btn" id="mf-editar" data-mf-editar aria-pressed="' + E.editando + '">' + (E.editando ? 'Listo' : 'Editar') + '</button>' : '') + '</div>' +
      '<form class="mf-form" id="mf-form" novalidate autocomplete="off"' + (E.form ? '' : ' hidden') + '>' +
        '<label class="campo" for="mf-nombre">' + (ren ? 'Nuevo nombre de «' + esc(nombreDe(ren)) + '»' : 'Nombre del filtro') + '</label>' +
        '<div class="mf-fila"><input id="mf-nombre" type="text" maxlength="' + U.NOMBRE_FILTRO_MAX + '" enterkeyhint="done" placeholder="ej. Verdes de puntos" aria-describedby="mf-ayuda mf-error">' +
        '<button type="submit" class="btn primario">' + (ren ? 'Renombrar' : 'Guardar') + '</button><button type="button" class="btn" data-mf-cancelar>Cancelar</button></div>' +
        '<p class="nota" id="mf-ayuda">' + (ren ? '' : 'Guarda los filtros de arriba, menos el partido y la búsqueda (cambian cada día). Con un nombre que ya existe, lo actualiza.') + '</p>' +
        '<p class="reg-error" id="mf-error" role="alert"></p></form>' +
      (hay ? '<ul class="mf-lista" aria-label="Filtros guardados">' + E.lista.map(function (f) {
        return '<li class="mf-item"><button type="button" class="chip" data-mf-aplicar="' + esc(f.id) + '" aria-pressed="' + U.mismosCriterios(f.f, criteriosActuales()) + '">' + esc(f.nombre) + '</button>' +
          (E.editando ? '<button type="button" class="mf-b" data-mf-renombrar="' + esc(f.id) + '" aria-label="Renombrar «' + esc(f.nombre) + '»"><span aria-hidden="true">✎</span></button>' +
            '<button type="button" class="mf-b mf-borrar" data-mf-borrar="' + esc(f.id) + '" aria-label="Borrar «' + esc(f.nombre) + '»"><span aria-hidden="true">×</span></button>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="nota mf-vacio">Todavía no guardaste ninguno: dejá los filtros como te sirven y tocá «Guardar filtros».</p>') +
      '<p class="mf-msg nota' + (E.fallo ? ' mf-fallo' : '') + '" id="mf-msg" role="status">' + esc(E.msg) + '</p>';
    var inp = $('#mf-nombre'); if (inp && E.form) inp.value = E.form.valor || '';
  }
  /* Solo el estado «aplicado» de cada filtro (cuando cambian los controles): no se vuelve a armar nada, así no se pierde el foco. */
  function marcar() {
    if (!A) return;
    var act = criteriosActuales();
    document.querySelectorAll('#mis-filtros [data-mf-aplicar]').forEach(function (b) {
      var f = buscar(b.dataset.mfAplicar); b.setAttribute('aria-pressed', f && U.mismosCriterios(f.f, act) ? 'true' : 'false');
    });
  }
  function aviso(txt, anunciar) {
    E.msg = txt; var m = $('#mf-msg'); if (m) { m.textContent = txt; m.classList.toggle('mf-fallo', E.fallo); }
    if (anunciar !== false) A.anunciar(txt);
  }

  // ------------------------------------------------------------------ formulario (guardar / renombrar)
  function abrirForm(id) {
    E.form = id ? { id: id, valor: nombreDe(id) } : { id: null, valor: '' };
    pintar(); var i = $('#mf-nombre'); if (i) { A.enfocar(i); try { i.select(); } catch (e) { /* nada */ } }
  }
  function cerrarForm() { E.form = null; pintar(); }
  function error(txt) {
    var e = $('#mf-error'), i = $('#mf-nombre'); if (e) e.textContent = txt; if (i) { i.setAttribute('aria-invalid', 'true'); A.enfocar(i); }
  }
  var errorDe = function (estado) {
    return { 'sin-nombre': 'Escribí un nombre para el filtro.', 'repetido': 'Ya tenés otro filtro con ese nombre.',
      'lleno': 'Ya tenés ' + U.FILTROS_MAX + ' filtros guardados: borrá uno o usá el nombre de uno existente para actualizarlo.' }[estado] || 'No pude leer los filtros actuales. Probá de nuevo.';
  };
  function enviar() {
    if (!E.form) return;
    var nombre = ($('#mf-nombre') || {}).value, id = E.form.id, r;
    if (id) {
      r = U.renombrarFiltro(E.lista, id, nombre);
      if (r.estado !== 'ok') { E.form.valor = nombre; error(errorDe(r.estado)); return; }
    } else {
      r = U.guardarFiltro(E.lista, nombre, criteriosActuales());
      if (r.estado !== 'nuevo' && r.estado !== 'actualizado') { E.form.valor = nombre; error(errorDe(r.estado)); return; }
    }
    E.lista = r.lista; E.form = null;
    var ok = persistir();
    E.msg = '';
    pintar();
    A.enfocar($('#mis-filtros [data-mf-aplicar="' + r.filtro.id + '"]') || $('#mf-guardar'));
    var txt = id ? 'Renombré el filtro a «' + r.filtro.nombre + '».' : r.estado === 'actualizado' ? 'Actualicé «' + r.filtro.nombre + '» con los filtros de ahora.' : 'Guardé «' + r.filtro.nombre + '». Tocalo cuando quieras volver a estos filtros.';
    aviso(ok ? txt : txt + ' Pero no pude guardarlo en este navegador (¿modo privado o sin espacio?): queda hasta que cierres o recargues la página.');
  }

  // ------------------------------------------------------------------ acciones
  function aplicar(id) {
    var f = buscar(id); if (!f) return;
    var hay = A.ponerFiltros(f.f), n = A.S.jug.length;
    aviso('Apliqué «' + f.nombre + '»: ' + n + (n === 1 ? ' jugador.' : ' jugadores.') + (hay ? '' : ' El mercado guardado no está en los datos de hoy: lo dejé en «Cualquier mercado».'));
  }
  function borrar(id) {
    var r = U.borrarFiltro(E.lista, id); if (!r.filtro) return;
    E.lista = r.lista; if (!E.lista.length) E.editando = false;
    var ok = persistir(); pintar();
    var sig = $('#mis-filtros [data-mf-borrar]') || $('#mf-guardar'); A.enfocar(sig);
    aviso(ok ? 'Borré «' + r.filtro.nombre + '».' : 'Borré «' + r.filtro.nombre + '», pero no pude actualizar lo guardado en este navegador.', true);
    A.toast('Borré «' + r.filtro.nombre + '».', [{ txt: 'Deshacer', deshacer: true, fn: function () {
      E.lista = U.restaurarFiltro(E.lista, r.filtro, r.pos); persistir(); pintar(); aviso('Volví a guardar «' + r.filtro.nombre + '».');
    } }]);
  }

  function clic(e) {
    var t = e.target, b;
    if ((b = t.closest('[data-mf-aplicar]'))) { aplicar(b.dataset.mfAplicar); return; }
    if (t.closest('[data-mf-guardar]')) { if (E.form && !E.form.id) { cerrarForm(); A.enfocar($('#mf-guardar')); } else abrirForm(null); return; }
    if (t.closest('[data-mf-cancelar]')) { var id = E.form && E.form.id; cerrarForm(); A.enfocar((id && $('#mis-filtros [data-mf-renombrar="' + id + '"]')) || $('#mf-guardar')); return; }
    if (t.closest('[data-mf-editar]')) { E.editando = !E.editando; E.form = null; pintar(); A.enfocar($('#mf-editar')); return; }
    if ((b = t.closest('[data-mf-renombrar]'))) { abrirForm(b.dataset.mfRenombrar); return; }
    if ((b = t.closest('[data-mf-borrar]'))) { borrar(b.dataset.mfBorrar); }
  }

  root.NbaFiltros = { init: init, marcar: marcar };
})(typeof window !== 'undefined' ? window : globalThis);
