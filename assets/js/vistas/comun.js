// comun.js — piezas de interfaz compartidas por las vistas.
import { h } from '../util.js';
import { Visor, webglDisponible } from '../visor3d.js';

/** Crea un hueco de visor 3D. Devuelve { el, visor (o null), rotulo(texto) }. */
export function huecoVisor({ autoRotar = false, pista = 'Arrastra para girar · rueda o pellizca para acercar · toca una zona para ver su nombre', alTocar } = {}) {
  const rot = h('div.rotulo', { role: 'status', 'aria-live': 'polite' });
  const el = h('div.visor', rot, h('div.pista', pista));
  const r = { el, visor: null, rotulo: t => { rot.textContent = t || ''; } };
  r.iniciar = () => {
    if (r.visor) return r.visor;
    if (!webglDisponible()) { el.append(h('p.aviso', { style: 'padding:20px' }, 'Este navegador no puede mostrar 3D (WebGL desactivado). El resto de la página funciona igual.')); return null; }
    r.visor = new Visor(el, { autoRotar, alTocar });
    return r.visor;
  };
  r.destruir = () => { if (r.visor) r.visor.destruir(); r.visor = null; };
  return r;
}

/**
 * Botón «Pantalla grande» para una rejilla de visor 3D + panel («Este PC no arranca», «¿Está bien la fuente?» y el examen).
 * Igual que en la mesa de «Cablea y repara»: pantalla completa si el navegador la tiene; si no (iPhone), ocupa toda la ventana.
 * Tecla F para entrar y salir; Esc para salir. «extra» es un elemento más para la barra (el reloj del examen).
 */
export function pantallaGrande(rejilla, { extra = null } = {}) {
  const boton = h('button.btn.sec', { type: 'button', 'aria-pressed': 'false', title: 'Pantalla grande (tecla F; Esc para salir)' }, 'Pantalla grande');
  rejilla.firstElementChild.prepend(h('div.fila.av-barra', boton, extra));
  const enGrande = () => document.fullscreenElement === rejilla || rejilla.classList.contains('av-grande');
  function marcar() {
    const g = enGrande();
    boton.setAttribute('aria-pressed', String(g)); boton.textContent = g ? 'Salir de pantalla grande' : 'Pantalla grande';
    document.documentElement.classList.toggle('av-sin-scroll', rejilla.classList.contains('av-grande'));
  }
  async function entrar() {
    if (rejilla.requestFullscreen) { try { await rejilla.requestFullscreen({ navigationUI: 'hide' }); return; } catch (e) { /* se queda en la ventana */ } }
    rejilla.classList.add('av-grande'); marcar();
  }
  function salir() {
    if (document.fullscreenElement === rejilla) document.exitFullscreen().catch(() => {});
    rejilla.classList.remove('av-grande'); marcar();
  }
  const alTeclear = ev => {
    if (ev.target.closest && ev.target.closest('input, select, textarea')) return;
    if (rejilla.offsetParent === null && !enGrande()) return; // no está a la vista (otro equipo del examen)
    if ((ev.key === 'f' || ev.key === 'F') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); enGrande() ? salir() : entrar(); }
    else if (ev.key === 'Escape' && rejilla.classList.contains('av-grande')) salir();
  };
  boton.addEventListener('click', () => (enGrande() ? salir() : entrar()));
  document.addEventListener('fullscreenchange', marcar); document.addEventListener('keydown', alTeclear);
  return { enGrande, salir, destruir() { document.removeEventListener('fullscreenchange', marcar); document.removeEventListener('keydown', alTeclear); salir(); } };
}

export function precio(n) { return n.toLocaleString('es-ES') + ' €'; }

/** Características de una pieza del catálogo para mostrarlas en una tarjeta. */
export function caracteristicas(p) {
  const s = [];
  const si = v => v ? 'Sí' : 'No';
  switch (p.cat) {
    case 'cpu': s.push(['Socket', p.socket], ['Memoria', p.ram.join(' / ')], ['Núcleos / hilos', p.nucleos + ' / ' + p.hilos],
      ['Frecuencia', p.base.toLocaleString('es-ES') + ' – ' + p.turbo.toLocaleString('es-ES') + ' GHz'], ['TDP', p.tdp + ' W'],
      ['Gráficos integrados', si(p.graficos)], ['Disipador de serie', si(p.disipadorSerie)]); break;
    case 'placa': s.push(['Formato', p.formato], ['Socket', p.socket], ['Chipset', p.chipset], ['Memoria', p.ranurasRam + ' × ' + p.ram + ' (máx. ' + p.ramMax + ' GB)'],
      ['M.2', p.m2.map(m => m.tipo.join('/')).join(' · ')], ['SATA', p.sata + ' puertos'], ['Salidas de vídeo', p.video.length ? p.video.join(', ') : 'Ninguna']); break;
    case 'ram': s.push(['Generación', p.gen], ['Formato', p.formato], ['Módulos', p.modulos + ' × ' + p.gbModulo + ' GB'], ['Velocidad', p.velocidad + ' MT/s'], ['Latencia', 'CL' + p.cl]); break;
    case 'almac': s.push(['Tipo', p.tipo], ['Formato', p.formato], ['Capacidad', p.gb >= 1000 ? (p.gb / 1000) + ' TB' : p.gb + ' GB']); break;
    case 'gpu': if (p.ninguna) s.push(['Imagen', 'Gráficos integrados del procesador']);
      else s.push(['Memoria de vídeo', p.vram + ' GB'], ['Longitud', p.largo + ' mm'], ['Conectores de corriente', p.pcie8 ? p.pcie8 + ' × PCIe 8 pines' : 'No lleva'], ['Fuente recomendada', p.fuenteRec + ' W']); break;
    case 'refri': if (p.serie) s.push(['Tipo', 'El que viene en la caja del procesador'], ['Pasta térmica', 'Ya aplicada']);
      else s.push(['Tipo', p.tipo === 'liquida' ? 'Líquida (AIO)' : 'Aire'], ['Sockets', p.sockets.join(', ')], ['TDP máximo', p.tdpMax + ' W'],
        [p.radiador ? 'Radiador' : 'Altura', p.radiador ? p.radiador + ' mm' : p.altura + ' mm'], ['Pasta térmica', p.pastaPuesta ? 'Ya aplicada' : 'Hay que ponerla']); break;
    case 'caja': s.push(['Placas', p.formatos.join(', ')], ['Gráfica máx.', p.gpuMax + ' mm'], ['Disipador máx.', p.refriMax + ' mm'],
      ['Radiador 240 mm', si(p.radiador240)], ['Fuente', p.fuente], ['Bahías 2,5"', p.bahias25]); break;
    case 'fuente': s.push(['Potencia', p.w + ' W'], ['Certificación', p.cert], ['Formato', p.formato], ['Conectores PCIe 8 pines', p.pcie8]); break;
  }
  return s;
}

/** Informe que escribe el alumno al final de una práctica (no se corrige solo: se compara con el de referencia). */
const CAMPOS_INFORME = [['incidencia', 'Incidencia: qué le pasa al equipo'], ['comprobaciones', 'Qué has comprobado o medido'], ['causa', 'Causa'], ['solucion', 'Solución']];
export function informeAlumno(valores, { bloqueado = false, alCambiar } = {}) {
  return h('div.informe', CAMPOS_INFORME.map(([id, txt]) => h('label', h('span', txt),
    h('textarea', { rows: 2, disabled: bloqueado, oninput: e => { valores[id] = e.target.value; if (alCambiar) alCambiar(); } }, valores[id] || ''))));
}
export const informeCompleto = v => CAMPOS_INFORME.every(([k]) => (v[k] || '').trim().length >= 8);
export function informeComparado(valores, referencia) {
  return h('div.informe-comparado',
    h('div', h('h4', 'Tu informe'), h('dl', CAMPOS_INFORME.flatMap(([id, txt]) => [h('dt', txt.split(':')[0]), h('dd', valores[id] || '—')]))),
    h('div', h('h4', 'Informe de referencia'), h('dl', CAMPOS_INFORME.flatMap(([id, txt]) => [h('dt', txt.split(':')[0]), h('dd', referencia[id])]))));
}
