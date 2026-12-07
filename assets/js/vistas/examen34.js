// examen34.js — Examen práctico de los Temas 3 y 4 (parte práctica). Tres equipos, cada uno en la misma pantalla que su práctica:
//   1. «Cablea y repara» (vistas/cablea.js en modo examen): cablear desde cero y, al entregarlo, reparar la avería con la que vuelve.
//   2. «Este PC no arranca» (vistas/averia.js en modo examen): diagnosticar y escribir el informe de montaje.
//   3. «¿Está bien la fuente?»: preparar el polímetro, medir y diagnosticar.
// La página NO corrige ni conoce las soluciones: pide el examen al Apps Script del profesor, recoge lo que hace
// el alumno y lo envía. Mientras dura el examen no se dice si algo está bien o mal.
import { h, progreso } from '../util.js';
import { huecoVisor, pantallaGrande, informeCompleto } from './comun.js';
import { bancoMedida } from '../modelos-t4.js';
import { LINEAS, ORDEN, SELECTORES, RESPUESTAS_LINEA, medir } from '../practica/medidas.js';
import { vistaAveria } from './averia.js';
import { vistaCablea } from './cablea.js';
import { llamar, scriptConfigurado } from '../api.js';
import { configExamen, examen as datosExamen } from '../evaluacion.js';

const ID_EXAMEN = 't3t4', CLAVE = 'sesion:examen:t3t4';
const SEG_MEDIR = [['pulsera', 'Pulsera antiestática puesta'], ['puntas', 'Puntas revisadas: el aislante no está roto']];
const BORNES = [['v', 'VΩ'], ['ma', 'mA'], ['a10', '10 A']];
const es = (v, d = 2) => v.toFixed(d).replace('.', ',').replace('-', '−');
const nota = n => n.toLocaleString('es-ES', { maximumFractionDigits: 2 });
const NOMBRE_TIPO = { cablea: 'Cablea y repara', averia: 'No arranca', fuente: 'Fuente' };

/** Respuesta vacía de un equipo, según su tipo (la de cablea y la del PC que no arranca las rellenan sus vistas). */
const enBlanco = e => e.tipo === 'fuente'
  ? { tipo: 'manual', seg: [], roja: null, sel: null, prep: null, carga: false, medidas: [], cortos: 0, fusible: false, linea: null, causa: null }
  : null;
function completo(e, r) {
  if (!r) return false;
  if (e.tipo === 'cablea') return r.fase === 'fin';
  if (e.tipo === 'averia') return !!(r.fase && r.causa && informeCompleto(r.informe || {}));
  return !!(r.prep && r.medidas.length && r.linea && r.causa);
}
function empezado(e, r) {
  if (!r) return false;
  if (e.tipo === 'cablea') return r.fase !== 'cablear' || Object.keys((r.estado && r.estado.conex) || {}).length > 0;
  if (e.tipo === 'averia') return !!(r.fase || (r.seguridad || []).length);
  return !!(r.seg.length || r.roja || r.sel || r.prep);
}

export function vistaExamen34() {
  const info = datosExamen(ID_EXAMEN), activo = configExamen(ID_EXAMEN).activo;
  let s = progreso.get(CLAVE) || null;   // { casoId, caso, codigo, alumno, limite, desfase, actual, resp }
  const guardar = () => progreso.set(CLAVE, s);
  let banco = null, raf = 0, lectura = '', enviando = false, avisado = false;
  let congelada = null;   // lo que había al acabar el tiempo: se entrega eso y el examen ya no se puede tocar
  const sub = {};   // vistas de los equipos 1 y 2, que se crean al abrirlos y se quedan montadas

  const visor = huecoVisor({ pista: 'Arrastra para girar · rueda para acercar · toca un cable del conector para medirlo', alTocar: parte => tocar3D(parte) });
  const cab = h('div'), pestanas = h('div'), panel = h('div.av-panel'), pie = h('div');
  const rejilla = h('div.av-rejilla', h('div.av-visor', visor.el), panel);
  const zona = h('div', rejilla);
  const raiz = h('section.averia', cab, pestanas, zona, pie);

  // ---------- Reloj: cuenta atrás y entrega automática ----------
  const reloj = h('div.reloj', { role: 'timer', 'aria-live': 'off' });
  // copias del reloj para la barra de cada equipo: solo se ven en pantalla grande, donde la cabecera no está a la vista
  const espejos = [];
  const espejo = () => { const e = h('div.reloj', { 'aria-hidden': 'true' }); espejos.push(e); return e; };
  const grande = pantallaGrande(rejilla, { extra: espejo() });
  const restante = () => s && s.limite ? Date.parse(s.limite) - (Date.now() + (s.desfase || 0)) : null;
  function tic() {
    const ms = restante();
    if (ms === null) { reloj.hidden = true; return; }
    reloj.hidden = false;
    const seg = Math.max(0, Math.ceil(ms / 1000));
    reloj.textContent = `Tiempo: ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`;
    reloj.classList.toggle('poco', seg <= 300);
    for (const e of espejos) { e.textContent = reloj.textContent; e.classList.toggle('poco', seg <= 300); }
    if (seg <= 60 && !avisado) { avisado = true; reloj.setAttribute('aria-live', 'assertive'); }
    if (seg === 0 && !enviando && !congelada) {   // un solo intento automático: si falla, se reintenta con el botón, no cada segundo
      document.querySelectorAll('dialog[open]').forEach(d => d.close());
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      document.querySelectorAll('.av-grande, .cb-grande').forEach(e => e.classList.remove('av-grande', 'cb-grande'));
      document.documentElement.classList.remove('av-sin-scroll', 'cb-sin-scroll');
      enviar(true);
    }
  }
  const intervalo = setInterval(tic, 1000);

  const cabecera = extra => h('div.ej-cab',
    h('div', h('span.etiqueta', info.titulo), h('h1', 'Examen práctico · Temas 3 y 4')),
    extra || null);

  // ---------- Antes de empezar ----------
  function pintarInicio(msg) {
    zona.style.display = 'none'; pestanas.replaceChildren(); pie.replaceChildren();
    if (!activo) {
      cab.replaceChildren(cabecera(), h('div.mensaje', 'El examen todavía no está abierto. Mientras tanto, puedes hacer las prácticas todas las veces que quieras.'),
        h('div.fila', { style: 'margin-top:16px' }, h('a.btn.azul', { href: '#/practicas' }, 'Ir a las prácticas')));
      return;
    }
    if (!scriptConfigurado(ID_EXAMEN)) {
      cab.replaceChildren(cabecera(), h('div.mensaje.error', 'Este examen todavía no está conectado con la hoja del profesor. El resto de la web funciona igual.'));
      return;
    }
    const aviso = h('div.mensaje', { role: 'alert' }); if (msg) { aviso.className = 'mensaje error'; aviso.textContent = msg; } else aviso.hidden = true;
    const input = h('input', { id: 'codigo', autocomplete: 'off', inputmode: 'text', maxlength: 12, 'aria-describedby': 'ayuda-codigo' });
    const btn = h('button.btn.azul', { type: 'submit' }, 'Empezar el examen');
    const form = h('form.tarjeta.formulario', { onsubmit: async ev => {
      ev.preventDefault(); btn.disabled = true; btn.textContent = 'Conectando…';
      try {
        const codigo = input.value.trim().toUpperCase();
        const r = await llamar('examen-empezar', { codigo }, ID_EXAMEN);
        const previo = progreso.get(CLAVE), mismo = previo && previo.casoId === r.casoId;
        s = { casoId: r.casoId, caso: r.caso, codigo, alumno: r.alumno, limite: r.limite || null, desfase: r.ahora ? Date.parse(r.ahora) - Date.now() : 0,
          actual: mismo ? previo.actual : 0, resp: mismo ? previo.resp : r.caso.equipos.map(enBlanco) };
        guardar(); pintar(); tic();
      } catch (err) { aviso.hidden = false; aviso.className = 'mensaje error'; aviso.textContent = err.message; btn.disabled = false; btn.textContent = 'Empezar el examen'; }
    } },
      h('label', { for: 'codigo' }, h('b', 'Tu código de alumno')), input,
      h('p#ayuda-codigo', { style: 'margin:0;font-size:15px;color:var(--tinta-2)' }, 'Te lo da el profesor. Si recargas la página o se va la conexión, vuelve a poner tu código: recuperarás tu examen.'),
      btn, aviso);
    cab.replaceChildren(cabecera(),
      h('div.contenido', { style: 'max-width:70ch' },
        h('p', 'Te llegan ', h('b', 'tres equipos'), ', como en las prácticas del taller: uno sin cables que tienes que cablear y que después vuelve con una avería (', h('i', 'Cablea y repara'),
          '), uno que no arranca y del que escribes el informe (', h('i', 'Este PC no arranca'), ') y una fuente que hay que medir con el polímetro (', h('i', '¿Está bien la fuente?'),
          '). Puedes pasar de uno a otro y cambiar tus respuestas hasta que entregues.'),
        h('ul',
          h('li', 'Durante el examen la página no te dice si lo que haces está bien o mal.'),
          h('li', 'Trabaja como en el taller: la seguridad cuenta. Si haces algo peligroso, la página te para como en las prácticas, y eso ya cuenta como falta grave.'),
          h('li', 'Si un equipo queda sin arreglar o mal diagnosticado, o haces algo grave en él, su nota no pasa de un 4.'),
          h('li', 'El botón «Entregar el examen» está en el último equipo. Entrega cuando hayas terminado los tres.'),
          h('li', 'El informe del equipo 2 lo corrige el profesor después: la nota que verás al entregar todavía no lo cuenta.'),
          h('li', 'Cuando se acabe el tiempo, se entrega solo lo que tengas.'))),
      form);
  }

  // ---------- Equipos 1 y 2: sus prácticas, en modo examen ----------
  function abrirSub(i) {
    const e = s.caso.equipos[i];
    if (!sub[i]) {
      const opc = { caso: e, estado: s.resp[i], numero: i + 1, reloj: espejo(), alCambiar: est => { if (!s || enviando) return; s.resp[i] = est; guardar(); pintarPestanas(); } };
      const v = e.tipo === 'cablea' ? vistaCablea('examen', opc) : vistaAveria(null, opc);
      sub[i] = { v, el: h('div.ex-equipo', v.el), montado: false };
      zona.append(sub[i].el);
    }
    for (const [k, x] of Object.entries(sub)) x.el.hidden = Number(k) !== i;
    rejilla.style.display = 'none';
    if (!sub[i].montado) { sub[i].montado = true; sub[i].v.montado(); }
  }

  // ---------- Equipo 3: la fuente ----------
  function montar3D() {
    const v = visor.iniciar(); if (!v) return;
    cancelAnimationFrame(raf);
    const e = s.caso.equipos[s.actual], r = s.resp[s.actual];
    if (!banco) {
      banco = bancoMedida();
      v.mostrar(banco.grupo, { vista: 'arriba' });
      // encuadre cerrado: el polímetro y el conector, que es donde se trabaja
      v.camara.position.set(-2, 37, 31); v.controles.target.set(-2, 1.5, 5); v.controles.update();
    }
    banco.reposo();
    banco.led.material.emissiveIntensity = e.apagado || r.fusible ? 0 : 1.6;
    ponerPolimetro();
    v.resaltar(null); visor.rotulo('');
  }
  function ponerPolimetro() {
    if (!banco || !s) return;
    const r = s.resp[s.actual], p = banco.usar(r.tipo);
    banco.roja.clavija.position.copy(banco.borne(r.roja || 'v')); banco.negra.clavija.position.copy(banco.borne('com'));
    p.girarA(r.sel || 'off');
    p.lcd.pintar(r.sel ? { texto: r.sel === 'ohm' ? '1   .' : '0.00', unidad: r.sel === 'ohm' ? 'Ω' : r.sel === 'a10' ? 'A' : 'V', cc: r.sel === 'vca' ? false : r.sel === 'ohm' ? null : true, aviso: r.tipo === 'auto' ? 'AUTO' : '' } : { apagada: true });
    banco.colocar(banco.roja); banco.colocar(banco.negra);
  }
  function llevar(p, hilo, alLlegar) {
    cancelAnimationFrame(raf);
    const t0 = p.tip.clone(), d0 = p.dir.clone(), t1 = banco.sonda(hilo), d1 = p === banco.roja ? banco.DIR_ROJA : banco.DIR_NEGRA, ini = performance.now();
    const paso = ahora => {
      const t = Math.min(1, (ahora - ini) / 420), k = t * t * (3 - 2 * t);
      p.tip.lerpVectors(t0, t1, k); p.tip.y += Math.sin(Math.PI * k) * 4; p.dir.lerpVectors(d0, d1, k).normalize();
      banco.colocar(p);
      if (t < 1) raf = requestAnimationFrame(paso); else if (alLlegar) alLlegar();
    };
    raf = requestAnimationFrame(paso);
  }
  function tocar3D(parte) {
    if (!s || enviando || !parte) return;
    if (s.caso.equipos[s.actual].tipo === 'fuente' && /^c/.test(parte) && LINEAS[parte.slice(1)]) tocar(parte.slice(1));
  }

  const juzgable = (e, id) => LINEAS[id].min !== undefined && (!e.apagado || id === 'sb');
  // Como en la práctica: la preparación se valora la primera vez que se va a medir con la punta y el selector puestos
  function tocar(id) {
    const e = s.caso.equipos[s.actual], r = s.resp[s.actual];
    const listo = r.seg.length === SEG_MEDIR.length && r.roja && r.sel;
    if (!listo) {
      if (!r.prep && r.roja && r.sel) r.prep = { tipo: r.tipo, seguridad: r.seg.slice(), roja: r.roja, sel: r.sel };
      lectura = 'Antes de medir: las dos comprobaciones de seguridad, la punta roja en su borne y el selector en su posición.';
      guardar(); pintarEquipo(); return;
    }
    if (!r.prep) r.prep = { tipo: r.tipo, seguridad: r.seg.slice(), roja: r.roja, sel: r.sel };
    const conCarga = r.carga && e.conCarga;
    visor.rotulo(`${LINEAS[id].color}: ${LINEAS[id].nombre}`);
    if (r.fusible) { lectura = 'El polímetro no marca nada.'; guardar(); pintarEquipo(); return; }
    const m = medir(e, r.tipo, { roja: r.roja, sel: r.sel }, id, conCarga);
    if (banco) {
      banco.tocar(banco.negra, banco.hiloGnd); banco.colocar(banco.negra);
      if (visor.visor) visor.visor.resaltar('c' + id);
      llevar(banco.roja, banco.hilo(id, id === '5' ? 1 : 0), () => {
        banco.poli.lcd.pintar({ texto: m.texto, unidad: m.unidad, cc: m.cc, aviso: r.tipo === 'auto' ? 'AUTO' : '' });
        if (m.evento === 'corto') banco.led.material.emissiveIntensity = 0;
      });
    }
    if (m.evento === 'corto') {
      r.cortos++; r.fusible = true;
      lectura = 'Salta una chispa y el equipo se apaga. El polímetro se queda a cero: ha saltado su fusible.';
    } else if (m.evento) {
      lectura = `El polímetro marca ${m.texto.replace('.', ',')} ${m.unidad}.`;
    } else {
      const dec = m.pocaPrecision ? 1 : 2, i = r.medidas.findIndex(x => x.id === id && x.carga === conCarga);
      const nueva = { id, carga: conCarga, v: m.valor, dec, juicio: i >= 0 ? r.medidas[i].juicio : null };
      if (i >= 0) r.medidas[i] = nueva; else r.medidas.push(nueva);
      lectura = `El polímetro marca ${es(m.valor, dec)} V.`;
    }
    guardar(); pintarEquipo();
  }
  function panelFuente(e, r) {
    const cambia = (f, poli) => () => { f(); guardar(); if (poli) ponerPolimetro(); pintarEquipo(); };
    const ficha = h('div.tarjeta.av-ficha',
      h('span.etiqueta', e.equipo), h('h2', 'Lo que pasa'), h('p', e.sintoma),
      h('dl.av-datos',
        h('dt', 'Equipo'), h('dd', e.apagado ? 'Apagado (no enciende), enchufado y con la fuente en I' : 'Encendido, con la caja abierta'),
        h('dt', 'Fuente'), h('dd', 'ATX de 450 W')));

    const prep = h('div.tarjeta.av-paso', h('h3', '1 · Prepara el polímetro'),
      h('div.variantes', { role: 'group', 'aria-label': 'Tipo de polímetro' }, [['manual', 'Rango manual'], ['auto', 'Autorango']].map(([id, txt]) =>
        h('button', { type: 'button', 'aria-pressed': String(r.tipo === id), disabled: r.medidas.length > 0, onclick: cambia(() => { r.tipo = id; r.sel = null; }, true) }, txt))),
      h('div.av-seguridad', { style: 'margin-top:10px' }, SEG_MEDIR.map(([id, txt]) => h('button.av-check' + (r.seg.includes(id) ? '.hecho' : ''),
        { type: 'button', disabled: r.seg.includes(id), 'aria-pressed': String(r.seg.includes(id)), onclick: cambia(() => { r.seg = [...r.seg, id]; lectura = ''; }) },
        h('span', r.seg.includes(id) ? '✓' : ''), txt))),
      h('p.av-nota', { style: 'margin:12px 0 6px' }, 'La punta negra ya está en COM. ¿Dónde va la roja?'),
      h('div.av-zonas', BORNES.map(([id, txt]) => h('button.chip' + (r.roja === id ? '.ok' : ''), { type: 'button', 'aria-pressed': String(r.roja === id), onclick: cambia(() => { r.roja = id; lectura = ''; }, true) }, txt))),
      h('p.av-nota', { style: 'margin:8px 0 6px' }, 'Posición del selector:'),
      h('div.av-zonas', SELECTORES[r.tipo].map(([id, txt]) => h('button.chip' + (r.sel === id ? '.ok' : ''), { type: 'button', 'aria-pressed': String(r.sel === id), onclick: cambia(() => { r.sel = id; lectura = ''; }, true) }, txt))),
      r.fusible ? h('button.btn.sec', { type: 'button', style: 'margin-top:10px', onclick: cambia(() => { r.fusible = false; lectura = ''; if (banco) banco.led.material.emissiveIntensity = e.apagado ? 0 : 1.6; }, true) }, 'Cambiar el fusible y volver a encender') : null);

    const listo = r.seg.length === SEG_MEDIR.length && r.roja && r.sel;
    const fila = m => h('tr', h('td', LINEAS[m.id].color), h('td', LINEAS[m.id].nombre), h('td', m.carga ? 'Con carga' : e.apagado ? 'Apagado' : 'En reposo'), h('td.mono', es(m.v, m.dec) + ' V'),
      !juzgable(e, m.id) ? h('td', '—') : h('td', h('div.av-juicio', [[true, 'Bien'], [false, 'Fuera']].map(([val, txt]) =>
        h('button', { type: 'button', 'aria-pressed': String(m.juicio === val), onclick: () => { m.juicio = val; guardar(); pintarEquipo(); } }, txt)))));
    const med = h('div.tarjeta.av-paso' + (listo ? '' : '.bloqueado'), h('h3', '2 · Mide por detrás del conector'),
      e.conCarga ? h('div.variantes', { role: 'group', 'aria-label': 'Estado del equipo' }, [[false, 'En reposo'], [true, 'Con carga (un juego abierto)']].map(([c, txt]) =>
        h('button', { type: 'button', 'aria-pressed': String(r.carga === c), onclick: cambia(() => { r.carga = c; }) }, txt))) : null,
      h('p.av-nota', { style: 'margin-top:10px' }, 'La punta negra va a un cable negro (masa). Toca en el 3D el cable que quieras medir con la roja, o elígelo aquí:'),
      h('div.av-zonas', ORDEN.map(id => h('button.chip' + (r.medidas.some(m => m.id === id && m.carga === (r.carga && e.conCarga)) ? '.ok' : ''), { type: 'button', onclick: () => tocar(id) }, LINEAS[id].color))),
      lectura ? h('p.mensaje', { role: 'status' }, lectura) : null,
      r.medidas.length ? h('p.av-nota', { style: 'margin:10px 0 0' }, 'Di de cada medida si está dentro de su margen (±5 %) o fuera.') : null,
      r.medidas.length ? h('table.av-tabla', h('thead', h('tr', h('th', 'Cable'), h('th', 'Línea'), h('th', 'Equipo'), h('th', 'Medida'), h('th', '¿En margen?'))), h('tbody', r.medidas.map(fila))) : null);

    const hay = r.medidas.length > 0;
    const lin = h('div.tarjeta.av-paso' + (hay ? '' : '.bloqueado'), h('h3', '3 · ¿Qué línea está fuera de su margen?'),
      h('div.av-zonas', RESPUESTAS_LINEA.map(([id, txt]) => h('button.chip' + (r.linea === id ? '.ok' : ''), { type: 'button', disabled: !hay, 'aria-pressed': String(r.linea === id), onclick: cambia(() => { r.linea = id; }) }, txt))));
    const diag = h('div.tarjeta.av-paso' + (hay ? '' : '.bloqueado'), h('h3', '4 · Diagnóstico'),
      h('div.av-opciones', e.causas.map(c => h('button.opcion' + (r.causa === c.id ? '.elegida' : ''), { type: 'button', disabled: !hay, 'aria-pressed': String(r.causa === c.id), onclick: cambia(() => { r.causa = c.id; }) }, c.texto))));
    return [ficha, prep, med, lin, diag];
  }

  // ---------- Pantalla del examen ----------
  function pintarPestanas() {
    if (!s) return;
    pestanas.replaceChildren(h('div.variantes', { role: 'group', 'aria-label': 'Equipos del examen', style: 'margin:0 0 14px' },
      s.caso.equipos.map((e, i) => {
        const r = s.resp[i], marca = completo(e, r) ? ' ✓' : empezado(e, r) ? ' …' : '';
        return h('button', { type: 'button', 'aria-pressed': String(i === s.actual), onclick: () => irA(i) }, `Equipo ${i + 1} · ${NOMBRE_TIPO[e.tipo]}${marca}`);
      })));
  }
  function irA(i) {
    if (!s || i === s.actual) return;
    s.actual = i; lectura = ''; guardar(); mostrarEquipo(); pintarPie();
    window.scrollTo({ top: raiz.offsetTop, behavior: 'smooth' });
  }
  function pintarEquipo() {
    const e = s.caso.equipos[s.actual], r = s.resp[s.actual];
    if (e.tipo === 'fuente') panel.replaceChildren(...panelFuente(e, r));
    pintarPestanas();
  }
  function mostrarEquipo() {
    const e = s.caso.equipos[s.actual];
    if (e.tipo === 'fuente') {
      for (const x of Object.values(sub)) x.el.hidden = true;
      rejilla.style.display = ''; montar3D(); pintarEquipo();
    } else { abrirSub(s.actual); pintarPestanas(); }
  }
  function pintarExamen() {
    zona.style.display = '';
    cab.replaceChildren(cabecera(h('div.fila', reloj, s.alumno ? h('span.chip', s.alumno) : null)));
    mostrarEquipo(); pintarPie();
  }
  // Abajo: en los dos primeros equipos se pasa al siguiente; el examen solo se entrega desde el último
  function pintarPie() {
    const n = s.caso.equipos.length, i = s.actual, ultimo = i === n - 1;
    pie.replaceChildren(h('div.barra-acciones',
      h('span', { style: 'color:var(--tinta-2)' }, ultimo ? 'Es el último equipo. Puedes volver a los anteriores y cambiar tus respuestas hasta que entregues.'
        : `Te queda${n - 1 - i === 1 ? '' : 'n'} ${n - 1 - i} equipo${n - 1 - i === 1 ? '' : 's'}. El examen se entrega al final, en el equipo ${n}.`),
      h('div.fila',
        i > 0 ? h('button.btn.sec', { type: 'button', onclick: () => irA(i - 1) }, `← Volver al equipo ${i}`) : null,
        ultimo ? h('button.btn.azul', { type: 'button', onclick: confirmar }, 'Entregar el examen')
          : h('button.btn.azul', { type: 'button', onclick: () => irA(i + 1) }, `Pasar al equipo ${i + 2} →`))));
  }

  // ---------- Entrega ----------
  function confirmar() {
    const faltan = s.caso.equipos.map((e, i) => completo(e, s.resp[i]) ? null : `Equipo ${i + 1}`).filter(Boolean);
    const dlg = h('dialog',
      h('h2', '¿Entregar el examen?'),
      faltan.length ? h('p', h('b', 'Te faltan cosas en: '), faltan.join(', ') + '.') : h('p', 'Has completado los tres equipos.'),
      h('p', 'Después ya no podrás cambiar nada.'),
      h('div.fila', { style: 'justify-content:flex-end' },
        h('button.btn.sec', { type: 'button', onclick: () => dlg.close() }, 'Seguir con el examen'),
        h('button.btn.azul', { type: 'button', onclick: async ev => { ev.target.disabled = true; dlg.close(); await enviar(); } }, 'Entregar')));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal();
  }
  const MESA = ['conex', 'forzados', 'intentos', 'criticos', 'flojos', 'hw', 'diagnostico', 'manos', 'fallidosTras', 'sinComprobar'];
  const soloMesa = e => e ? Object.fromEntries(MESA.filter(k => k in e).map(k => [k, e[k]])) : null;
  /** Lo que se envía: solo lo que ha hecho el alumno, sin los valores que ya conoce el servidor. */
  const respuesta = () => ({ equipos: s.caso.equipos.map((e, i) => {
    const r = s.resp[i];
    if (e.tipo === 'cablea') {
      const g = r || {};
      // si no llegó a entregar el cableado, lo que hay en la mesa es el cableado
      return { cableado: soloMesa(g.cableado || g.estado) || {}, reparacion: g.cableado ? soloMesa(g.estado) : null };
    }
    if (e.tipo === 'averia') {
      const g = r || {};
      return { fase: g.fase || null, seguridad: g.seguridad || [], seguridadAntes: g.seguridadAntes ?? null, revisadas: g.revisadas || [], causa: g.causa || null, informe: g.informe || {} };
    }
    return { prep: r.prep, medidas: r.medidas.map(m => ({ id: m.id, carga: m.carga, juicio: m.juicio })), cortos: r.cortos, linea: r.linea, causa: r.causa };
  }) });
  // Entregas que el servidor ya no va a admitir: no tiene sentido insistir
  const DEFINITIVO = /^(Fuera de plazo|Este examen ya está entregado|Este examen no corresponde)/;
  async function enviar(automatico) {
    if (enviando || !s) return;
    enviando = true;
    const espera = h('div.mensaje', { role: 'status' }, automatico ? 'Se ha acabado el tiempo: entregando lo que tienes…' : 'Enviando…');
    if (automatico && !congelada) {
      // Al acabar el tiempo el examen se cierra: se guarda lo que había y desaparecen los tres equipos
      congelada = respuesta();
      cancelAnimationFrame(raf); cerrarSubs();
      zona.style.display = 'none'; panel.replaceChildren(); pestanas.replaceChildren(); pie.replaceChildren(); reloj.hidden = true;
    }
    if (congelada) { cab.replaceChildren(cabecera(), espera); window.scrollTo(0, 0); } else pie.append(espera);
    try {
      const r = await llamar('examen-entregar', { codigo: s.codigo, casoId: s.casoId, respuesta: congelada || respuesta(), automatica: !!automatico }, ID_EXAMEN);
      const caso = s.caso;
      s = null; congelada = null; progreso.set(CLAVE, undefined);
      pintarResultado(r, caso);
    } catch (err) {
      enviando = false;
      espera.className = 'mensaje error'; espera.setAttribute('role', 'alert');
      if (DEFINITIVO.test(err.message)) {
        // Se cierra la sesión de este navegador: así se puede volver a entrar con el código (por ejemplo, el día de la recuperación)
        s = null; congelada = null; progreso.set(CLAVE, undefined);
        cancelAnimationFrame(raf); cerrarSubs();
        zona.style.display = 'none'; panel.replaceChildren(); pestanas.replaceChildren(); pie.replaceChildren(); reloj.hidden = true;
        espera.textContent = err.message;
        cab.replaceChildren(cabecera(), espera, h('div.fila', { style: 'margin-top:16px' }, h('button.btn.sec', { type: 'button', onclick: () => pintarInicio() }, 'Volver a la pantalla del código')));
      } else if (congelada) {
        espera.textContent = err.message + ' Tus respuestas están guardadas en este navegador. No cierres la página.';
        cab.append(h('div.fila', { style: 'margin-top:16px' }, h('button.btn.azul', { type: 'button', onclick: () => enviar(true) }, 'Volver a intentar la entrega')));
      } else espera.textContent = err.message + ' Tus respuestas siguen guardadas en este navegador: vuelve a pulsar «Entregar el examen».';
    }
  }
  function cerrarSubs() { for (const x of Object.values(sub)) { x.v.destruir(); x.el.remove(); } for (const k of Object.keys(sub)) delete sub[k]; }
  function pintarResultado(r, caso) {
    cancelAnimationFrame(raf); cerrarSubs();
    zona.style.display = 'none'; panel.replaceChildren(); pestanas.replaceChildren(); pie.replaceChildren(); reloj.hidden = true;
    const partes = [cabecera(), h('div.mensaje.ok', { style: 'margin-bottom:16px' }, 'Examen entregado. Ya está guardado en la hoja del profesor.')];
    if (r.nota !== undefined) {
      const tope = (v, d) => String(v ?? d).replace('.', ',');
      partes.push(h('div.tarjeta', { style: 'padding:22px' },
        h('span.etiqueta', r.informePendiente ? 'Nota sin el informe' : 'Nota de la parte práctica'), h('div.nota-grande', nota(r.nota), h('small', { style: 'font-size:28px;color:var(--tinta-2)' }, ' / 10')),
        h('div.bloques', (r.equipos || []).map((x, i) => h('div.tarjeta.bloque', h('small', `Equipo ${i + 1} · ${NOMBRE_TIPO[x.tipo]}${r.informePendiente && x.tipo === 'averia' ? ' (sin el informe)' : ''}`), h('b', nota(x.nota) + ' / 10')))),
        (r.equipos || []).some(x => !x.resuelto) ? h('p.mensaje.error', { style: 'margin-top:14px' },
          `Sin arreglar o mal diagnosticado: ${(r.equipos || []).map((x, i) => x.resuelto ? null : 'equipo ' + (i + 1)).filter(Boolean).join(', ')}. ` +
          (r.topeNoResuelto === null ? '' : r.ambito === 'EXAMEN' ? `Por eso la nota del examen no pasa de ${tope(r.topeNoResuelto, 4)}.` : `La nota de esos equipos no pasa de ${tope(r.topeNoResuelto, 4)}.`)) : null,
        (r.equipos || []).some(x => x.grave) ? h('p.mensaje.error', { style: 'margin-top:10px' },
          `Has hecho algo grave en: ${(r.equipos || []).map((x, i) => x.grave ? 'equipo ' + (i + 1) : null).filter(Boolean).join(', ')}. En un taller real es una falta grave.` +
          (r.topeGrave === null ? '' : r.ambito === 'EXAMEN' ? ` Por eso la nota del examen no pasa de ${tope(r.topeGrave, 4)}.` : ` La nota de esos equipos no pasa de ${tope(r.topeGrave, 4)}.`)) : null,
        r.informePendiente
          ? h('p.mensaje', { style: 'margin-top:14px' }, h('b', 'Falta el informe del equipo 2. '), 'No lo corrige la web: lo corrige el profesor. Esta nota todavía no lo cuenta' +
            (r.notaMaxima > r.nota ? `; con el informe puede subir hasta ${nota(r.notaMaxima)}.` : '.'))
          : h('p.av-nota', { style: 'margin-top:12px' }, 'El informe lo revisa también el profesor: la nota puede cambiar un poco.')));
    }
    if (r.detalle) {
      const NOMBRES = { fase: 'Paso del arranque', seguridad: 'Seguridad antes de tocar', zona: 'Revisar donde estaba el fallo', causa: 'Qué estaba mal', informe: 'Informe',
        preparacion: 'Preparar el polímetro', medidas: 'Medir lo necesario', juicio: 'Decir si cada medida está en margen', linea: 'Línea fuera de margen',
        reparado: 'Equipo reparado', limpio: 'Trabajo limpio' };
      const MAX = { averia: { fase: 1, seguridad: 1, zona: 1, causa: 2, informe: 2 }, fuente: { preparacion: 1, medidas: 1, juicio: 1, linea: 1, causa: 2 }, cablea: { causa: 4, reparado: 4, limpio: 2 } };
      r.detalle.forEach((d, i) => {
        const t = caso.equipos[i].tipo, p = t === 'cablea' ? d.reparacion : d.puntos;
        partes.push(h('section.categoria', h('h3', `Equipo ${i + 1} · ${NOMBRE_TIPO[t]}`),
          h('ul.detalle',
            t === 'cablea' ? h('li', { class: d.cableado ? '' : 'ko' }, `Cableado: ${nota(d.cableado)} / 10`) : null,
            Object.keys(MAX[t]).map(k => t === 'averia' && k === 'informe' && r.informePendiente ? h('li', 'Informe: lo corrige el profesor (hasta 2)')
              : h('li', { class: p[k] ? '' : 'ko' }, `${p[k] ? '✓' : '✗'} ${t === 'fuente' && k === 'causa' ? 'Diagnóstico' : t === 'cablea' && k === 'causa' ? 'Diagnóstico de la avería' : NOMBRES[k]}: ${nota(p[k] || 0)} / ${nota(MAX[t][k])}`)))));
      });
    }
    partes.push(h('div.barra-acciones', h('a.btn.sec', { href: '#/' }, 'Volver al inicio'), h('span')));
    cab.replaceChildren(...partes);
    window.scrollTo(0, 0);
  }

  function pintar() { if (!s) pintarInicio(); else pintarExamen(); }

  return { el: raiz, montado() { pintar(); tic(); }, destruir() { cancelAnimationFrame(raf); clearInterval(intervalo); cerrarSubs(); grande.destruir(); visor.destruir(); } };
}
