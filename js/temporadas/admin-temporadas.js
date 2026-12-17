// Panel «Apariencia y temporadas» (admin.html → #sec-temporadas).
// Guarda en configuracion/temporadas (publicado), configuracion/temporadasBorrador
// (borrador) y configuracion/temporadasHistorial (últimos cambios, sin datos
// personales). Las acciones rápidas se publican al instante; los cambios del
// editor quedan en borrador hasta tocar «Publicar».

import { db, doc, getDoc, setDoc, onSnapshot } from '/js/firebase-web.js';
import {
  TEMAS, CATEGORIAS, configEfectiva, resolver, ocurrencia, proximoCambio, simular, avisos,
  instanteDesdeMs, msDesdeInstante, sumarDias, formatoInstante, finInclusivo,
} from './motor.js';

const REF_PUB = () => doc(db, 'configuracion', 'temporadas');
const REF_BOR = () => doc(db, 'configuracion', 'temporadasBorrador');
const REF_HIS = () => doc(db, 'configuracion', 'temporadasHistorial');
const MAX_HIST = 60, MAX_SNAP = 12;
const ETAPAS = { navidad: [['inicial', 'Inicio (1 al 7/12)'], ['completa', 'Completa'], ['intensa', 'Últimos días'], ['nochebuena', 'Nochebuena y Navidad']], otono: [['', 'Normal'], ['profundo', 'Otoño profundo']], invierno: [['', 'Normal'], ['pleno', 'Pleno'], ['transicion', 'Transición']] };
const PAGINAS = [['inicio', 'Inicio', 'index.html'], ['servicios', 'Servicios', 'servicios.html'], ['depilacion', 'Depilación', 'depilacion.html'], ['kit', 'Kit facial', 'kit-facial.html'], ['curso', 'Curso de maquillaje', 'curso-maquillaje.html'], ['reservas', 'Reservas y agendas', 'fecha.html'], ['admin', 'Panel admin', null], ['otras', 'Otras páginas', null]];
const NIVELES = [['completa', 'Completa'], ['moderada', 'Moderada'], ['discreta', 'Discreta'], ['minima', 'Mínima (solo luces/borde)'], ['ninguna', 'Sin decoración']];
const ELEMENTOS = { luces: 'Luces / guirnalda', nieve: 'Nieve tenue (toda la pantalla)', santaVuela: 'Papá Noel en trineo (cruza cada tanto)', destellos: 'Destellos dorados (toda la pantalla)', papaNoel: 'Papá Noel', arboles: 'Arbolitos', regalos: 'Regalos', esferas: 'Esferas', ramas: 'Ramas de pino', estrellas: 'Estrellas', particulas: 'Partículas', separadores: 'Detalles de borde', pie: 'Detalle en el pie', mensaje: 'Mensaje', fuegos: 'Fuegos artificiales', confeti: 'Confeti', brindis: 'Copas', cuentaRegresiva: 'Cuenta regresiva', hojas: 'Hojas', agua: 'Reflejos de agua', sol: 'Sol', burbujas: 'Burbujas', corazones: 'Corazones', petalos: 'Pétalos', mascaras: 'Máscaras', cintas: 'Cintas', huevos: 'Huevos', flores: 'Flores', neblina: 'Neblina', vapor: 'Vapor', gotas: 'Gotas', copos: 'Copos', mariposas: 'Mariposas', escarapela: 'Escarapela', coronas: 'Coronas', lazo: 'Lazo rosa' };

const clon = (x) => JSON.parse(JSON.stringify(x ?? null));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ahoraInst = () => instanteDesdeMs(Date.now());
const ddmm = (f) => f ? f.slice(0, 10).split('-').reverse().join('/') : '';
const vacia = () => ({ ajustes: {}, eventos: {}, eventosPropios: [], temas: {} });
const norm = (g) => ({ ...vacia(), ...(clon(g) || {}) });

const S = { pub: vacia(), bor: vacia(), dirty: false, hist: [], anio: Number(ahoraInst().slice(0, 4)), prev: { fecha: '', tema: '', etapa: '', pagina: 'inicio', disp: 'pc' }, iniciado: false, cont: null, timerBor: 0, reloj: 0 };

// ── Estilos ─────────────────────────────────────────────────────────────
const CSS = `
#sec-temporadas{--tpa-r:14px}
.tpa-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin:4px 0 14px}
.tpa-head h2{margin:0;font-family:'Playfair Display',serif;font-size:1.55em;color:var(--ink)}
.tpa-head p{margin:4px 0 0;color:var(--ink-soft);font-size:13.5px}
.tpa-reloj{font-size:12.5px;color:var(--ink-soft);background:var(--surface);border:1px solid var(--border);border-radius:999px;padding:6px 12px;white-space:nowrap}
.tpa-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px;align-items:start}
.tpa-col{display:flex;flex-direction:column;gap:16px;min-width:0}
.tpa-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--tpa-r);padding:18px;box-shadow:var(--shadow-sm)}
.tpa-card h3{margin:0 0 4px;font-family:'Playfair Display',serif;font-size:1.15em;color:var(--ink)}
.tpa-card .tpa-sub{margin:0 0 14px;color:var(--ink-soft);font-size:12.5px;line-height:1.45}
.tpa-ahora{display:flex;gap:16px;align-items:stretch}
.tpa-muestra{flex:0 0 92px;border-radius:12px;min-height:92px;position:relative;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(0,0,0,.06)}
.tpa-muestra i{position:absolute;inset:auto 0 0 0;height:30%}
.tpa-ahora-txt{min-width:0;flex:1}
.tpa-tema{font-family:'Playfair Display',serif;font-size:1.45em;color:var(--ink);line-height:1.15}
.tpa-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}
.tpa-chip{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;letter-spacing:.02em;border-radius:999px;padding:3px 10px;background:var(--forest-soft);color:var(--forest)}
.tpa-chip.warn{background:var(--warning-soft);color:var(--warning)}
.tpa-chip.err{background:var(--danger-soft);color:var(--danger)}
.tpa-chip.info{background:var(--info-soft);color:var(--info)}
.tpa-datos{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:13px;color:var(--ink)}
.tpa-datos dt{color:var(--ink-soft)}
.tpa-datos dd{margin:0}
.tpa-acciones{display:flex;flex-wrap:wrap;gap:8px}
.tpa-btn{appearance:none;border:1px solid var(--border-strong);background:var(--surface);color:var(--ink);border-radius:10px;padding:8px 13px;font-family:inherit;font-size:13px;font-weight:600;line-height:1.2;cursor:pointer;transition:background .15s,border-color .15s,transform .15s}
.tpa-btn:hover{background:var(--forest-soft);border-color:var(--forest)}
.tpa-btn:focus-visible{outline:2px solid var(--forest);outline-offset:2px}
.tpa-btn.pri{background:var(--forest);border-color:var(--forest);color:#fff}
.tpa-btn.pri:hover{background:var(--forest-deep)}
.tpa-btn.peligro{color:var(--danger);border-color:rgba(173,46,46,.45)}
.tpa-btn.peligro:hover{background:var(--danger-soft)}
.tpa-btn.chico{padding:5px 10px;font-size:12px;border-radius:8px}
.tpa-btn[disabled]{opacity:.45;cursor:not-allowed}
.tpa-fila{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px}
.tpa-fila label{font-size:12.5px;color:var(--ink-soft)}
.tpa-in,.tpa-sel{border:1px solid var(--border-strong);border-radius:9px;padding:7px 9px;font-family:inherit;font-size:14px;color:var(--ink);background:var(--surface);min-width:0}
.tpa-in:focus,.tpa-sel:focus{outline:2px solid var(--forest);outline-offset:1px}
.tpa-sep{height:1px;background:var(--border);margin:14px 0}
.tpa-borrador{display:none;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:var(--warning-soft);border:1px solid rgba(138,102,20,.3);color:var(--warning);border-radius:12px;padding:10px 14px;margin-bottom:14px;font-size:13.5px;font-weight:600}
.tpa-borrador.on{display:flex}
.tpa-avisos{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.tpa-avisos li{font-size:12.8px;border-radius:9px;padding:8px 10px;background:var(--info-soft);color:var(--info);line-height:1.4}
.tpa-avisos li.warn{background:var(--warning-soft);color:var(--warning)}
.tpa-avisos li.err{background:var(--danger-soft);color:var(--danger)}
.tpa-cal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.tpa-cal{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.tpa-mes h4{margin:0 0 5px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-soft)}
.tpa-dias{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}
.tpa-dia{appearance:none;border:0;padding:0;aspect-ratio:1;border-radius:4px;font-size:9.5px;line-height:1;color:rgba(255,255,255,.95);cursor:pointer;position:relative;font-family:inherit}
.tpa-dia.vacio{visibility:hidden}
.tpa-dia.hoy{outline:2px solid var(--ink);outline-offset:1px}
.tpa-dia.conf::after{content:"";position:absolute;top:1px;right:1px;width:5px;height:5px;border-radius:50%;background:#E03A3A;box-shadow:0 0 0 1px #fff}
.tpa-dia.claro{color:rgba(0,0,0,.7)}
.tpa-leyenda{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:12px;font-size:12px;color:var(--ink-soft)}
.tpa-leyenda span{display:inline-flex;align-items:center;gap:5px}
.tpa-leyenda i{width:11px;height:11px;border-radius:3px;display:inline-block}
.tpa-ev-grupo h4{margin:12px 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-soft)}
.tpa-ev{display:grid;grid-template-columns:14px minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:8px 10px;border:1px solid var(--border);border-radius:10px;margin-bottom:6px;background:var(--surface)}
.tpa-ev.off{opacity:.55}
.tpa-ev-color{width:14px;height:14px;border-radius:4px}
.tpa-ev-nom{font-weight:600;font-size:13.5px;color:var(--ink);overflow-wrap:anywhere}
.tpa-ev-det{font-size:12px;color:var(--ink-soft)}
.tpa-ev-pri{font-size:11.5px;color:var(--ink-soft);white-space:nowrap}
.tpa-switch{position:relative;display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;color:var(--ink)}
.tpa-switch input{position:absolute;opacity:0;width:1px;height:1px}
.tpa-switch b{width:34px;height:20px;border-radius:999px;background:#C9D2CB;position:relative;transition:background .15s;flex:0 0 auto}
.tpa-switch b::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .15s}
.tpa-switch input:checked+b{background:var(--forest)}
.tpa-switch input:checked+b::after{transform:translateX(14px)}
.tpa-switch input:focus-visible+b{outline:2px solid var(--forest);outline-offset:2px}
.tpa-lib{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
.tpa-tcard{border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--surface);display:flex;flex-direction:column}
.tpa-tcard-pal{display:flex;height:34px}
.tpa-tcard-pal i{flex:1}
.tpa-tcard-b{padding:10px 12px;display:flex;flex-direction:column;gap:6px;flex:1}
.tpa-tcard-b strong{font-size:13.5px;color:var(--ink)}
.tpa-tcard-b small{font-size:11.8px;color:var(--ink-soft);line-height:1.35;flex:1}
.tpa-tcard-b .tpa-acciones{gap:6px}
.tpa-rango{display:grid;grid-template-columns:120px 1fr 46px;gap:10px;align-items:center;margin:8px 0;font-size:13px}
.tpa-rango input{accent-color:var(--forest);width:100%}
.tpa-paginas{display:grid;grid-template-columns:1fr auto;gap:6px 12px;align-items:center;font-size:13px}
.tpa-prev-ctrl{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:12px}
.tpa-prev-ctrl label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--ink-soft)}
.tpa-prev-marco{position:relative;width:100%;border-radius:12px;border:1px solid var(--border);background:#0E1A14;overflow:hidden}
.tpa-prev-marco iframe{position:absolute;top:0;left:0;border:0;transform-origin:0 0;background:#0E1A14}
.tpa-prev-nota{font-size:12px;color:var(--ink-soft);margin-top:8px}
.tpa-hist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:340px;overflow:auto}
.tpa-hist li{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;font-size:12.8px;border-bottom:1px solid var(--border);padding:6px 2px}
.tpa-hist time{color:var(--ink-soft);font-size:11.5px;white-space:nowrap}
.tpa-modal-fondo{position:fixed;inset:0;z-index:20000;background:rgba(20,32,26,.48);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px)}
.tpa-modal{background:var(--surface);border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.25);width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:20px 20px 16px}
.tpa-modal h3{margin:0 0 6px;font-family:'Playfair Display',serif;font-size:1.25em;color:var(--ink)}
.tpa-modal p{margin:0 0 12px;color:var(--ink-soft);font-size:13.5px;line-height:1.5}
.tpa-form{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.tpa-form label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--ink-soft)}
.tpa-form .ancho{grid-column:1/-1}
.tpa-modal-pie{display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap}
.tpa-error{color:var(--danger);font-size:12.5px;min-height:1em;margin-top:8px}
.tpa-elems{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px 12px}
.tpa-colores{display:flex;gap:10px;flex-wrap:wrap}
.tpa-colores label{flex-direction:row;align-items:center;gap:6px}
.tpa-colores input[type=color]{width:38px;height:30px;border:1px solid var(--border-strong);border-radius:8px;padding:2px;background:#fff}
.tpa-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:20001;background:var(--ink);color:#fff;border-radius:12px;padding:10px 16px;font-size:13.5px;box-shadow:0 10px 30px rgba(0,0,0,.25);max-width:calc(100vw - 32px)}
.tpa-toast.err{background:var(--danger)}
@media (max-width:980px){.tpa-grid{grid-template-columns:1fr}}
@media (max-width:560px){.tpa-ahora{flex-direction:column}.tpa-muestra{flex-basis:auto;min-height:54px}.tpa-form{grid-template-columns:1fr}.tpa-rango{grid-template-columns:90px 1fr 40px}.tpa-ev{grid-template-columns:12px minmax(0,1fr) auto}.tpa-ev-pri{display:none}}
`;

// ── Utilidades de UI ────────────────────────────────────────────────────
function toast(t, err) {
  const d = document.createElement('div'); d.className = 'tpa-toast' + (err ? ' err' : ''); d.setAttribute('role', 'status'); d.textContent = t;
  document.body.appendChild(d); setTimeout(() => d.remove(), err ? 5200 : 2800);
}
function modal(html, alAbrir) {
  return new Promise((res) => {
    const f = document.createElement('div'); f.className = 'tpa-modal-fondo';
    f.innerHTML = `<div class="tpa-modal" role="dialog" aria-modal="true">${html}</div>`;
    const cerrar = (v) => { f.remove(); document.removeEventListener('keydown', tecla); res(v); };
    const tecla = (e) => { if (e.key === 'Escape') cerrar(null); };
    document.addEventListener('keydown', tecla);
    f.addEventListener('click', (e) => { if (e.target === f) cerrar(null); const b = e.target.closest('[data-cerrar]'); if (b) cerrar(null); });
    document.body.appendChild(f);
    alAbrir && alAbrir(f.querySelector('.tpa-modal'), cerrar);
    const pri = f.querySelector('input,select,textarea,button.pri'); pri && pri.focus();
  });
}
function confirmar(titulo, texto, si = 'Confirmar', peligro) {
  return modal(`<h3>${esc(titulo)}</h3><p>${texto}</p><div class="tpa-modal-pie"><button class="tpa-btn" data-cerrar>Cancelar</button><button class="tpa-btn ${peligro ? 'peligro' : 'pri'}" data-si>${esc(si)}</button></div>`,
    (m, cerrar) => m.querySelector('[data-si]').addEventListener('click', () => cerrar(true)));
}
const cfgPub = () => configEfectiva(S.pub);
const cfgBor = () => configEfectiva(S.bor);
const nombreTema = (cfg, id) => (cfg.temas[id] || {}).nombre || id;
function duracion(ms) {
  if (ms <= 0) return 'ya terminó';
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000);
  if (d) return `${d} día${d > 1 ? 's' : ''}${h ? ` y ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}
const textoClaro = (hex) => { const n = parseInt(String(hex).slice(1), 16); const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 165; };

// ── Persistencia ────────────────────────────────────────────────────────
async function guardarHistorial(accion, detalle, antes) {
  const item = { ts: Date.now(), accion, detalle: String(detalle || '').slice(0, 220) };
  if (antes) item.antes = JSON.stringify(antes);
  S.hist = [item, ...S.hist].slice(0, MAX_HIST);
  let n = 0; S.hist.forEach((h) => { if (h.antes && ++n > MAX_SNAP) delete h.antes; });
  try { await setDoc(REF_HIS(), { items: S.hist }); } catch (e) { console.warn('[temporadas] historial', e); }
  pintarHistorial();
}
async function publicar(nueva, accion, detalle) {
  const antes = clon(S.pub);
  const g = norm(nueva); g.actualizadoMs = Date.now();
  await setDoc(REF_PUB(), g);
  S.pub = g;
  await guardarHistorial(accion, detalle, antes);
}
// Acción rápida: se publica ya y se copia también al borrador.
async function accionRapida(mut, accion, detalle) {
  try {
    const p = norm(S.pub); mut(p); await publicar(p, accion, detalle);
    const b = norm(S.bor); mut(b); S.bor = b; if (!S.dirty) S.bor = norm(S.pub); else guardarBorradorYa();
    toast('Listo: ' + accion.toLowerCase());
  } catch (e) { console.error(e); toast('No se pudo guardar. Revisá la conexión y que hayas entrado como administradora.', true); }
  pintarTodo();
}
function marcarBorrador() {
  S.dirty = true; pintarTodo();
  clearTimeout(S.timerBor); S.timerBor = setTimeout(guardarBorradorYa, 1200);
}
async function guardarBorradorYa() {
  clearTimeout(S.timerBor);
  try { await setDoc(REF_BOR(), { config: S.bor, pendiente: S.dirty, actualizadoMs: Date.now() }); } catch (e) { console.warn('[temporadas] borrador', e); }
}

// ── Mutaciones ──────────────────────────────────────────────────────────
const aj = (g) => (g.ajustes = g.ajustes || {});
function sobreEv(g, id) { g.eventos = g.eventos || {}; return (g.eventos[id] = g.eventos[id] || {}); }

// ── Pintado ─────────────────────────────────────────────────────────────
function pintarTodo() {
  if (!S.cont) return;
  pintarAhora(); pintarAvisos(); pintarCalendario(); pintarEventos(); pintarBiblioteca(); pintarAjustes(); pintarHistorial(); enviarPreview();
  S.cont.querySelector('#tpa-borrador').classList.toggle('on', S.dirty);
}
function muestra(T) { const p = T.paleta || {}; return `background:linear-gradient(135deg,${p.d} 0%,${p.d} 40%,${p.a} 100%)"><i style="background:linear-gradient(90deg,${p.a},${p.b},${p.c})`; }

function pintarAhora() {
  const cfg = cfgPub(), inst = ahoraInst(), r = resolver(cfg, inst), T = cfg.temas[r.principal.tema] || TEMAS.original;
  const pc = proximoCambio(cfg, inst, 400);
  const fin = r.principal.fin;
  const etq = { auto: ['Automático', ''], manual: ['Manual', 'warn'], mantener: ['Se mantiene', 'warn'], original: ['Modo original', 'warn'], emergencia: ['Todo apagado', 'err'] }[r.modo] || ['', ''];
  const etapa = r.principal.etapa ? ((ETAPAS[r.principal.tema] || []).find((x) => x[0] === r.principal.etapa) || [0, r.principal.etapa])[1] : '';
  S.cont.querySelector('#tpa-ahora').innerHTML = `
    <div class="tpa-ahora">
      <div class="tpa-muestra" style="${muestra(T)}"></i></div>
      <div class="tpa-ahora-txt">
        <div class="tpa-tema">${esc(T.nombre)}${etapa ? ` <small style="font-size:.6em;color:var(--ink-soft)">· ${esc(etapa)}</small>` : ''}</div>
        <div class="tpa-chips"><span class="tpa-chip ${etq[1]}">${etq[0]}</span>${r.complementos.map((c) => `<span class="tpa-chip info">+ ${esc(c.nombre)}</span>`).join('')}</div>
        <dl class="tpa-datos">
          <dt>Motivo</dt><dd>${esc(r.principal.motivo || '')}</dd>
          ${r.principal.inicio ? `<dt>Desde</dt><dd>${ddmm(r.principal.inicio)}</dd>` : ''}
          ${fin ? `<dt>Hasta</dt><dd>${esc(finInclusivo(fin))} · quedan ${duracion(msDesdeInstante(fin) - Date.now())}</dd>` : ''}
          <dt>Próximo cambio</dt><dd>${pc ? `${esc(pc.resultado.principal.nombre)}${pc.resultado.principal.etapa ? ' (' + esc(((ETAPAS[pc.resultado.principal.tema] || []).find((x) => x[0] === pc.resultado.principal.etapa) || [0, pc.resultado.principal.etapa])[1]) + ')' : ''} · ${esc(formatoInstante(pc.instante))}` : 'Sin cambios en el próximo año'}</dd>
          ${r.desplazados.length ? `<dt>Desplazadas</dt><dd>${r.desplazados.map((d) => esc(d.nombre)).join(', ')}</dd>` : ''}
        </dl>
      </div>
    </div>`;
  const a = cfg.ajustes;
  S.cont.querySelector('#tpa-emergencia').textContent = a.emergencia ? 'Reactivar decoraciones' : 'Desactivar todo';
  S.cont.querySelector('#tpa-emergencia').classList.toggle('pri', !!a.emergencia);
  S.cont.querySelector('#tpa-emergencia').classList.toggle('peligro', !a.emergencia);
  S.cont.querySelector('#tpa-original').textContent = a.modo === 'original' ? 'Salir del modo original' : 'Ver diseño original';
  S.cont.querySelector('#tpa-auto').disabled = a.modo === 'auto' && !a.mantener && !a.emergencia;
}
function pintarAvisos() {
  const lista = avisos(cfgPub(), ahoraInst());
  if (S.dirty) lista.unshift({ tipo: 'warn', texto: 'Tenés cambios en borrador que todavía no se ven en la web.' });
  S.cont.querySelector('#tpa-avisos').innerHTML = lista.length ? lista.map((x) => `<li class="${x.tipo}">${esc(x.texto)}</li>`).join('') : '<li>Todo en orden. La web sigue el calendario automático.</li>';
}
function pintarCalendario() {
  const cfg = cfgBor(), y = S.anio, hoy = ahoraInst().slice(0, 10);
  const dias = simular(cfg, `${y}-01-01`, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);
  const usados = new Map();
  const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  let h = '';
  for (let m = 0; m < 12; m++) {
    const delMes = dias.filter((d) => Number(d.fecha.slice(5, 7)) === m + 1);
    const dow = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
    h += `<div class="tpa-mes"><h4>${MES[m]}</h4><div class="tpa-dias">${'<span class="tpa-dia vacio"></span>'.repeat(dow)}`;
    delMes.forEach((d) => {
      const T = cfg.temas[d.tema] || TEMAS.original, col = d.tema === 'original' ? '#E5E9E5' : T.paleta.a;
      usados.set(d.tema, T);
      const t = `${ddmm(d.fecha)} · ${T.nombre}${d.etapa ? ' (' + d.etapa + ')' : ''}${d.complementos.length ? ' + ' + d.complementos.map((c) => nombreTema(cfg, c)).join(', ') : ''}${d.conflictos.length ? ' · CONFLICTO de prioridad' : ''}`;
      h += `<button type="button" class="tpa-dia${d.fecha === hoy ? ' hoy' : ''}${d.conflictos.length ? ' conf' : ''}${textoClaro(col) ? ' claro' : ''}" style="background:${col}" data-fecha="${d.fecha}" title="${esc(t)}" aria-label="${esc(t)}">${Number(d.fecha.slice(8))}</button>`;
    });
    h += '</div></div>';
  }
  S.cont.querySelector('#tpa-cal-anio').textContent = y;
  S.cont.querySelector('#tpa-cal').innerHTML = h;
  S.cont.querySelector('#tpa-leyenda').innerHTML = [...usados.entries()].map(([id, T]) => `<span><i style="background:${id === 'original' ? '#E5E9E5' : T.paleta.a}"></i>${esc(T.nombre)}</span>`).join('');
}
function descRegla(ev, y) {
  const o = ocurrencia(ev, y) || null, r = ev.regla || {};
  const tipo = { fija: 'Todos los años', pascua: 'Según Pascua', domingo: 'Domingo móvil', fechas: 'Fechas por año', unica: 'Una sola vez' }[r.tipo] || '';
  const ex = (ev.excepciones || {})[y];
  return `${o ? `${ddmm(o.inicio)} al ${esc(finInclusivo(o.fin))}` : (r.tipo === 'fechas' ? `Sin fechas para ${y}` : `No ocurre en ${y}`)} · ${tipo}${ex ? ` · <b>cambiado solo en ${y}</b>` : ''}`;
}
function pintarEventos() {
  const cfg = cfgBor(), y = S.anio;
  const grupos = {};
  cfg.eventos.forEach((ev) => { (grupos[ev.categoria] = grupos[ev.categoria] || []).push(ev); });
  let h = '';
  Object.keys(CATEGORIAS).forEach((cat) => {
    if (!grupos[cat]) return;
    h += `<div class="tpa-ev-grupo"><h4>${esc(CATEGORIAS[cat])}</h4>`;
    grupos[cat].forEach((ev) => {
      const T = cfg.temas[ev.tema] || TEMAS.original;
      h += `<div class="tpa-ev${ev.activo ? '' : ' off'}"><span class="tpa-ev-color" style="background:${T.paleta.a}"></span>
        <div style="min-width:0"><div class="tpa-ev-nom">${esc(ev.nombre)}${ev.rol === 'complemento' ? ' <span class="tpa-chip info" style="font-size:10px;padding:1px 7px">detalle</span>' : ''}${ev.requiereConfirmacion && !Object.keys((ev.regla || {}).porAnio || {}).length ? ' <span class="tpa-chip warn" style="font-size:10px;padding:1px 7px">a confirmar</span>' : ''}</div><div class="tpa-ev-det">${descRegla(ev, y)} · ${esc(T.nombre)}</div></div>
        <span class="tpa-ev-pri">Prioridad ${ev.prioridad}</span>
        <span style="display:flex;gap:6px;align-items:center"><label class="tpa-switch" title="Activar o desactivar"><input type="checkbox" data-ev-activo="${esc(ev.id)}" ${ev.activo ? 'checked' : ''}><b></b></label><button class="tpa-btn chico" data-ev-editar="${esc(ev.id)}">Editar</button></span></div>`;
    });
    h += '</div>';
  });
  S.cont.querySelector('#tpa-eventos').innerHTML = h;
}
function pintarBiblioteca() {
  const cfg = cfgBor();
  S.cont.querySelector('#tpa-lib').innerHTML = Object.values(cfg.temas).filter((T) => T.id !== 'original').map((T) => `
    <div class="tpa-tcard"><div class="tpa-tcard-pal">${['d', 'a', 'b', 'c'].map((k) => `<i style="background:${T.paleta[k]}"></i>`).join('')}</div>
    <div class="tpa-tcard-b"><strong>${esc(T.nombre)}</strong><small>${esc(T.descripcion || '')}</small>
    <div class="tpa-acciones"><button class="tpa-btn chico" data-tema-ver="${esc(T.id)}">Vista previa</button><button class="tpa-btn chico" data-tema-editar="${esc(T.id)}">Personalizar</button><button class="tpa-btn chico" data-tema-usar="${esc(T.id)}">Usar ahora</button></div></div></div>`).join('');
}
function pintarAjustes() {
  const a = cfgBor().ajustes;
  const c = S.cont.querySelector('#tpa-ajustes');
  if (c.contains(document.activeElement) && document.activeElement.type === 'range') return; // no cortar el arrastre
  c.innerHTML = `
    <div class="tpa-rango"><label for="tpa-int-pc">Computadora</label><input id="tpa-int-pc" type="range" min="0" max="100" step="5" value="${a.intensidad.pc}" data-int="pc"><output>${a.intensidad.pc}%</output></div>
    <div class="tpa-rango"><label for="tpa-int-cel">Celular</label><input id="tpa-int-cel" type="range" min="0" max="100" step="5" value="${a.intensidad.cel}" data-int="cel"><output>${a.intensidad.cel}%</output></div>
    <div class="tpa-sep"></div>
    <div class="tpa-paginas">${PAGINAS.map(([id, n]) => `<label for="tpa-pg-${id}">${n}</label><select class="tpa-sel" id="tpa-pg-${id}" data-pagina="${id}">${NIVELES.map(([v, t]) => `<option value="${v}" ${a.paginas[id] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`).join('')}</div>
    <div class="tpa-sep"></div>
    <label class="tpa-switch"><input type="checkbox" data-aj="mensajeVisible" ${a.mensajeVisible !== false ? 'checked' : ''}><b></b>Mostrar el mensaje de temporada debajo de la portada</label>`;
}
function pintarHistorial() {
  const ul = S.cont && S.cont.querySelector('#tpa-hist'); if (!ul) return;
  ul.innerHTML = S.hist.length ? S.hist.map((h, i) => `<li><div><b>${esc(h.accion)}</b>${h.detalle ? `<br><span style="color:var(--ink-soft)">${esc(h.detalle)}</span>` : ''}</div><div style="text-align:right"><time>${new Date(h.ts).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>${h.antes ? `<br><button class="tpa-btn chico" data-restaurar="${i}" style="margin-top:4px">Deshacer</button>` : ''}</div></li>`).join('') : '<li>Sin cambios registrados todavía.</li>';
}

// ── Vista previa ────────────────────────────────────────────────────────
function urlPreview() {
  const pg = PAGINAS.find((p) => p[0] === S.prev.pagina && p[2]) || PAGINAS[0];
  const q = new URLSearchParams({ tm_preview: '1', tm_pagina: pg[0] });
  if (S.prev.fecha) q.set('tm_fecha', S.prev.fecha);
  if (S.prev.tema) q.set('tm_tema', S.prev.tema);
  if (S.prev.etapa) q.set('tm_etapa', S.prev.etapa);
  return `/${pg[2]}?${q}`;
}
function cargarPreview() {
  const marco = S.cont.querySelector('#tpa-prev-marco'); if (!marco) return;
  const anchoDisp = { pc: 1366, tablet: 820, cel: 390 }[S.prev.disp] || 1366, altoDisp = { pc: 820, tablet: 1000, cel: 780 }[S.prev.disp] || 820;
  let f = marco.querySelector('iframe');
  if (!f) { f = document.createElement('iframe'); f.title = 'Vista previa de la ambientación'; f.loading = 'lazy'; marco.appendChild(f); }
  const k = Math.min(1, (marco.clientWidth || 600) / anchoDisp);
  f.style.width = anchoDisp + 'px'; f.style.height = altoDisp + 'px'; f.style.transform = `scale(${k})`;
  marco.style.height = Math.round(altoDisp * k) + 'px';
  if (S.prev.disp !== 'pc' && k === 1) { f.style.left = `calc(50% - ${anchoDisp / 2}px)`; } else f.style.left = '0';
  const u = urlPreview(); if (f.dataset.url !== u) { f.dataset.url = u; f.src = u; }
}
function enviarPreview() {
  const f = S.cont && S.cont.querySelector('#tpa-prev-marco iframe'); if (!f || !f.contentWindow) return;
  try { f.contentWindow.postMessage({ tipo: 'tm-config', guardada: S.bor, instante: S.prev.fecha || null, tema: S.prev.tema || null, etapa: S.prev.etapa || null }, location.origin); } catch (e) { /* aún cargando */ }
}

// ── Editores ────────────────────────────────────────────────────────────
function opcionesTema(sel) { return Object.values(cfgBor().temas).map((T) => `<option value="${esc(T.id)}" ${T.id === sel ? 'selected' : ''}>${esc(T.nombre)}</option>`).join(''); }
const mdAFecha = (y, md) => `${y}-${md}`;
async function editarEvento(id) {
  const cfg = cfgBor(), ev = id ? cfg.eventos.find((e) => e.id === id) : null, y = S.anio, nuevo = !ev;
  const e = ev || { id: 'c' + Date.now().toString(36), nombre: '', tema: 'personalizado', categoria: 'personalizado', prioridad: 800, rol: 'principal', activo: true, regla: { tipo: 'unica', desde: ahoraInst().slice(0, 10), hasta: sumarDias(ahoraInst().slice(0, 10), 6) } };
  const r = e.regla || {}, o = ocurrencia(e, y), base = !!e.base;
  const editaFechas = ['fija', 'fechas', 'unica'].includes(r.tipo);
  const desdeY = o ? o.inicio.slice(0, 10) : (r.tipo === 'fija' ? mdAFecha(y, r.desde) : ''), hastaY = o ? sumarDias(o.fin.slice(0, 10), -1) : (r.tipo === 'fija' ? mdAFecha(y, r.hasta) : '');
  const html = `<h3>${nuevo ? 'Nueva campaña' : esc(e.nombre)}</h3>
    <p>${nuevo ? 'Una campaña propia muestra una temática entre dos fechas. No cambia precios ni inventa promociones: solo la ambientación y el mensaje.' : `Regla: ${descRegla(e, y)}`}</p>
    <div class="tpa-form">
      <label class="ancho">Nombre<input class="tpa-in" name="nombre" maxlength="60" value="${esc(e.nombre)}" ${base ? 'readonly' : ''}></label>
      <label>Temática<select class="tpa-sel" name="tema">${opcionesTema(e.tema)}</select></label>
      <label>Prioridad (más alto gana)<input class="tpa-in" type="number" name="prioridad" min="1" max="899" value="${e.prioridad}"></label>
      <label>Papel<select class="tpa-sel" name="rol"><option value="principal" ${e.rol !== 'complemento' ? 'selected' : ''}>Principal (cambia toda la ambientación)</option><option value="complemento" ${e.rol === 'complemento' ? 'selected' : ''}>Detalle (se suma a la principal)</option></select></label>
      <label>Etapa<select class="tpa-sel" name="etapa"><option value="">—</option>${(ETAPAS[e.tema] || []).filter((x) => x[0]).map(([v, t]) => `<option value="${v}" ${e.etapa === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${editaFechas || nuevo ? `
      <label>Desde (${y})<input class="tpa-in" type="date" name="desde" value="${desdeY}"></label>
      <label>Hasta inclusive<input class="tpa-in" type="date" name="hasta" value="${hastaY}"></label>
      <label class="ancho">¿A qué años se aplica?<select class="tpa-sel" name="ambito">
        ${nuevo ? '<option value="unica">Solo estas fechas (una vez)</option><option value="todos">Todos los años (mismo día y mes)</option>' : `<option value="anio">Solo en ${y} (esta ocasión)</option>${r.tipo !== 'unica' ? '<option value="todos">Todos los años</option>' : ''}`}
      </select></label>` : `<p class="ancho" style="margin:0">Las fechas de este evento se calculan solas cada año. Para moverlo solo en ${y} usá «Mover en ${y}».</p>
      <label>Desde (${y})<input class="tpa-in" type="date" name="desde" value="${desdeY}"></label>
      <label>Hasta inclusive<input class="tpa-in" type="date" name="hasta" value="${hastaY}"></label>
      <input type="hidden" name="ambito" value="anio">`}
      <label class="ancho">Mensaje propio (opcional, reemplaza al de la temática)<input class="tpa-in" name="mensaje" maxlength="140" value="${esc(e.mensaje || '')}" placeholder="Ej.: Gracias por elegirnos"></label>
      ${!nuevo ? `<label class="ancho tpa-switch" style="flex-direction:row"><input type="checkbox" name="omitir" ${((e.excepciones || {})[y] || {}).omitir ? 'checked' : ''}><b></b>No mostrar en ${y}</label>` : ''}
    </div>
    <div class="tpa-error" aria-live="polite"></div>
    <div class="tpa-modal-pie">${base && !nuevo ? '<button class="tpa-btn" data-restablecer>Volver a lo predeterminado</button>' : ''}${!base && !nuevo ? '<button class="tpa-btn peligro" data-borrar>Eliminar campaña</button>' : ''}<button class="tpa-btn" data-cerrar>Cancelar</button><button class="tpa-btn pri" data-si>Guardar en borrador</button></div>`;
  await modal(html, (m, cerrar) => {
    const v = (n) => m.querySelector(`[name="${n}"]`);
    m.querySelector('[data-restablecer]')?.addEventListener('click', () => { delete (S.bor.eventos || {})[e.id]; marcarBorrador(); cerrar(true); toast('Evento restablecido (en borrador).'); });
    m.querySelector('[data-borrar]')?.addEventListener('click', async () => { cerrar(true); if (await confirmar('Eliminar campaña', `¿Eliminar «${esc(e.nombre)}»?`, 'Eliminar', true)) { S.bor.eventosPropios = (S.bor.eventosPropios || []).filter((x) => x.id !== e.id); marcarBorrador(); } });
    m.querySelector('[data-si]').addEventListener('click', () => {
      const err = m.querySelector('.tpa-error'); err.textContent = '';
      const nombre = v('nombre').value.trim(), prioridad = Math.round(Number(v('prioridad').value));
      const desde = v('desde') ? v('desde').value : '', hasta = v('hasta') ? v('hasta').value : '', ambito = v('ambito') ? v('ambito').value : 'anio';
      if (!nombre) { err.textContent = 'Poné un nombre.'; return; }
      if (!(prioridad >= 1 && prioridad <= 899)) { err.textContent = 'La prioridad va de 1 a 899 (900 y 1000 son para los controles manuales).'; return; }
      if ((desde || hasta) && (!desde || !hasta || hasta < desde)) { err.textContent = 'Revisá las fechas: «hasta» no puede ser antes que «desde».'; return; }
      const cambios = { nombre, tema: v('tema').value, prioridad, rol: v('rol').value, etapa: v('etapa').value || undefined, mensaje: v('mensaje').value.trim() || undefined };
      if (nuevo) {
        const regla = ambito === 'todos' ? { tipo: 'fija', desde: desde.slice(5), hasta: hasta.slice(5) } : { tipo: 'unica', desde, hasta };
        S.bor.eventosPropios = [...(S.bor.eventosPropios || []), { id: e.id, categoria: 'personalizado', activo: true, ...cambios, regla }];
      } else if (base) {
        const ov = sobreEv(S.bor, e.id);
        ['tema', 'prioridad', 'rol', 'etapa', 'mensaje'].forEach((k) => { if (cambios[k] === undefined) delete ov[k]; else ov[k] = cambios[k]; });
        aplicarFechas(ov, e, y, desde, hasta, ambito, v('omitir') && v('omitir').checked, desdeY, hastaY);
      } else {
        const lista = S.bor.eventosPropios || [], i = lista.findIndex((x) => x.id === e.id); if (i < 0) return;
        const x = { ...lista[i], ...cambios }; Object.keys(x).forEach((k) => x[k] === undefined && delete x[k]);
        aplicarFechas(x, e, y, desde, hasta, ambito, v('omitir') && v('omitir').checked, desdeY, hastaY);
        lista[i] = x;
      }
      marcarBorrador(); cerrar(true); toast('Guardado en borrador. Tocá «Publicar» para que se vea en la web.');
    });
  });
}
function aplicarFechas(destino, ev, y, desde, hasta, ambito, omitir, desdeY, hastaY) {
  const ex = { ...(ev.excepciones || {}) };
  if (omitir) ex[y] = { omitir: true };
  else if (ambito === 'todos' && desde && hasta) {
    const r = ev.regla || {};
    if (r.tipo === 'fija') destino.regla = { tipo: 'fija', desde: desde.slice(5), hasta: hasta.slice(5) };
    else if (r.tipo === 'fechas') destino.regla = { ...r, porAnio: { ...(r.porAnio || {}), [y]: { desde, hasta } } };
    delete ex[y];
  } else if (desde && hasta && (desde !== desdeY || hasta !== hastaY)) {
    if ((ev.regla || {}).tipo === 'fechas') destino.regla = { ...ev.regla, porAnio: { ...(ev.regla.porAnio || {}), [y]: { desde, hasta } } };
    else if ((ev.regla || {}).tipo === 'unica') destino.regla = { tipo: 'unica', desde, hasta };
    else ex[y] = { desde, hasta };
  } else if (ex[y] && ex[y].omitir) delete ex[y];
  if (Object.keys(ex).length) destino.excepciones = ex; else delete destino.excepciones;
}
async function editarTema(id) {
  const T = cfgBor().temas[id]; if (!T) return;
  const elems = Object.keys(T.elementos || {});
  const html = `<h3>Personalizar · ${esc(T.nombre)}</h3><p>Elegí qué se muestra y el mensaje. Nada se publica hasta tocar «Publicar».</p>
    <div class="tpa-form">
      ${elems.length ? `<div class="ancho"><div style="font-size:12px;color:var(--ink-soft);margin-bottom:6px">Elementos</div><div class="tpa-elems">${elems.map((k) => `<label class="tpa-switch" style="flex-direction:row"><input type="checkbox" data-el="${k}" ${T.elementos[k] ? 'checked' : ''}><b></b>${esc(ELEMENTOS[k] || k)}</label>`).join('')}</div></div>` : ''}
      <label class="ancho">Mensajes (uno por línea; se van alternando por día)<textarea class="tpa-in" name="mensajes" rows="3" maxlength="600">${esc((Array.isArray(T.mensajes) ? T.mensajes : T.mensajes ? [T.mensajes] : []).join('\n'))}</textarea></label>
      <div class="ancho"><div style="font-size:12px;color:var(--ink-soft);margin-bottom:6px">Colores</div><div class="tpa-colores">${[['a', 'Acento'], ['b', 'Secundario'], ['c', 'Luz'], ['d', 'Fondo']].map(([k, n]) => `<label>${n}<input type="color" data-col="${k}" value="${T.paleta[k]}"></label>`).join('')}</div></div>
    </div>
    <div class="tpa-modal-pie"><button class="tpa-btn" data-restablecer>Restablecer temática</button><button class="tpa-btn" data-cerrar>Cancelar</button><button class="tpa-btn pri" data-si>Guardar en borrador</button></div>`;
  await modal(html, (m, cerrar) => {
    m.querySelector('[data-restablecer]').addEventListener('click', () => { delete (S.bor.temas || {})[id]; marcarBorrador(); cerrar(true); });
    m.querySelector('[data-si]').addEventListener('click', () => {
      const ov = { elementos: {}, paleta: {} };
      m.querySelectorAll('[data-el]').forEach((c) => { ov.elementos[c.dataset.el] = c.checked; });
      m.querySelectorAll('[data-col]').forEach((c) => { ov.paleta[c.dataset.col] = c.value; });
      ov.mensajes = m.querySelector('[name=mensajes]').value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8);
      S.bor.temas = S.bor.temas || {}; S.bor.temas[id] = ov;
      marcarBorrador(); cerrar(true); toast('Temática guardada en borrador.');
    });
  });
}
async function elegirAMano(temaInicial) {
  const hoy = ahoraInst().slice(0, 10);
  const html = `<h3>Elegir temática a mano</h3><p>Se publica ya. Mientras dure, el calendario automático queda en pausa. Al terminar vuelve solo al automático.</p>
    <div class="tpa-form"><label>Temática<select class="tpa-sel" name="tema">${opcionesTema(temaInicial || 'navidad')}</select></label>
    <label>Etapa<select class="tpa-sel" name="etapa"></select></label>
    <label class="ancho">Hasta (inclusive)<input class="tpa-in" type="date" name="hasta" min="${hoy}" value="${sumarDias(hoy, 7)}"></label>
    <label class="ancho tpa-switch" style="flex-direction:row"><input type="checkbox" name="sinfin"><b></b>Sin fecha de fin (hasta que vuelva a automático)</label></div>
    <div class="tpa-error"></div><div class="tpa-modal-pie"><button class="tpa-btn" data-cerrar>Cancelar</button><button class="tpa-btn pri" data-si>Publicar</button></div>`;
  await modal(html, (m, cerrar) => {
    const tema = m.querySelector('[name=tema]'), et = m.querySelector('[name=etapa]');
    const pinta = () => { et.innerHTML = '<option value="">Normal</option>' + (ETAPAS[tema.value] || []).filter((x) => x[0]).map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); };
    tema.addEventListener('change', pinta); pinta();
    m.querySelector('[data-si]').addEventListener('click', () => {
      const sinfin = m.querySelector('[name=sinfin]').checked, hasta = m.querySelector('[name=hasta]').value;
      if (!sinfin && (!hasta || hasta < hoy)) { m.querySelector('.tpa-error').textContent = 'Elegí una fecha de fin desde hoy en adelante.'; return; }
      const manual = { tema: tema.value, etapa: et.value || undefined, hasta: sinfin ? null : sumarDias(hasta, 1) + 'T00:00' };
      if (!manual.etapa) delete manual.etapa;
      cerrar(true);
      accionRapida((g) => { const a = aj(g); a.modo = 'manual'; a.manual = manual; a.mantener = null; a.emergencia = false; }, 'Temática elegida a mano', `${nombreTema(cfgPub(), manual.tema)}${manual.hasta ? ' hasta ' + finInclusivo(manual.hasta) : ' sin fecha de fin'}`);
    });
  });
}
async function mantenerHasta() {
  const cfg = cfgPub(), r = resolver(cfg, ahoraInst()), hoy = ahoraInst().slice(0, 10);
  if (r.principal.tema === 'original') { toast('Ahora no hay ninguna temática para mantener.', true); return; }
  const sug = r.principal.fin ? sumarDias(r.principal.fin.slice(0, 10), 2) : sumarDias(hoy, 3);
  await modal(`<h3>Mantener «${esc(r.principal.nombre)}»</h3><p>Se sigue viendo esta ambientación hasta el día que elijas, aunque el calendario diga otra cosa. Después vuelve sola al automático.</p>
    <div class="tpa-form"><label class="ancho">Hasta (inclusive)<input class="tpa-in" type="date" name="hasta" min="${hoy}" value="${sug}"></label></div><div class="tpa-error"></div>
    <div class="tpa-modal-pie"><button class="tpa-btn" data-cerrar>Cancelar</button><button class="tpa-btn pri" data-si>Publicar</button></div>`, (m, cerrar) => {
    m.querySelector('[data-si]').addEventListener('click', () => {
      const h = m.querySelector('[name=hasta]').value; if (!h || h < hoy) { m.querySelector('.tpa-error').textContent = 'Elegí una fecha desde hoy.'; return; }
      cerrar(true); mantener(r, sumarDias(h, 1) + 'T00:00', `hasta el ${ddmm(h)} inclusive`);
    });
  });
}
function mantener(r, hasta, txt) {
  const p = r.principal;
  const m = { tema: p.tema, hasta, nombre: p.evento || p.nombre }; if (p.etapa) m.etapa = p.etapa; if (p.eventoId) m.eventoId = p.eventoId;
  accionRapida((g) => { const a = aj(g); a.mantener = m; if (a.modo === 'manual') { a.modo = 'auto'; a.manual = null; } }, `Se mantiene ${m.nombre}`, txt);
}
function extender(horas) {
  const cfg = cfgPub(), inst = ahoraInst(), r = resolver(cfg, inst);
  if (r.principal.tema === 'original') { toast('Ahora no hay ninguna temática para extender.', true); return; }
  const base = r.principal.fin && r.principal.fin > inst ? r.principal.fin : inst;
  mantener(r, instanteDesdeMs(msDesdeInstante(base) + horas * 3600000), `${horas >= 24 ? horas / 24 + ' día' + (horas > 24 ? 's' : '') : horas + ' h'} más (hasta ${formatoInstante(instanteDesdeMs(msDesdeInstante(base) + horas * 3600000))})`);
}
function posponerProxima(dias) {
  const cfg = cfgPub(), inst = ahoraInst(), r = resolver(cfg, inst), pc = proximoCambio(cfg, inst, 400);
  if (!pc) { toast('No hay un cambio próximo para posponer.', true); return; }
  if (r.principal.tema === 'original') { toast('Ahora no hay temática activa para estirar.', true); return; }
  const hasta = instanteDesdeMs(msDesdeInstante(pc.instante) + dias * 86400000);
  mantener(r, hasta, `«${pc.resultado.principal.nombre}» empieza ${dias} día${dias > 1 ? 's' : ''} después`);
}
function volverAnterior() {
  const cfg = cfgPub(), inst = ahoraInst(), r = resolver(cfg, inst);
  const desde = r.principal.inicio || inst;
  const ant = resolver({ ...cfg, ajustes: { ...cfg.ajustes, manual: null, mantener: null, modo: 'auto' } }, instanteDesdeMs(msDesdeInstante(desde) - 60000));
  if (ant.principal.tema === r.principal.tema || ant.principal.tema === 'original') { toast('No hay una temática anterior distinta para volver.', true); return; }
  const manual = { tema: ant.principal.tema, hasta: r.principal.fin || instanteDesdeMs(Date.now() + 3 * 86400000) }; if (ant.principal.etapa) manual.etapa = ant.principal.etapa;
  accionRapida((g) => { const a = aj(g); a.modo = 'manual'; a.manual = manual; a.mantener = null; }, 'Volver a la temática anterior', `${ant.principal.nombre} hasta ${finInclusivo(manual.hasta)}`);
}
async function finalizarAhora() {
  const cfg = cfgPub(), inst = ahoraInst(), r = resolver(cfg, inst), p = r.principal;
  if (p.tema === 'original') { toast('No hay ninguna temática activa.', true); return; }
  if (!(await confirmar('Finalizar ahora', `«${esc(p.evento || p.nombre)}» deja de verse ya y sigue lo que corresponda por calendario. Afecta solo a esta ocasión (${inst.slice(0, 4)}).`, 'Finalizar ahora'))) return;
  accionRapida((g) => {
    const a = aj(g);
    if (r.modo === 'manual') { a.modo = 'auto'; a.manual = null; return; }
    if (r.modo === 'mantener') { a.mantener = null; return; }
    if (p.eventoId) {
      const ev = cfg.eventos.find((e) => e.id === p.eventoId), anio = (ocurrencia(ev, Number(inst.slice(0, 4))) && ocurrencia(ev, Number(inst.slice(0, 4))).inicio <= inst) ? Number(inst.slice(0, 4)) : Number(inst.slice(0, 4)) - 1;
      const ex = { ...(ev.excepciones || {}) }; ex[anio] = { ...(ex[anio] || {}), hasta: inst };
      if (ev.base) sobreEv(g, ev.id).excepciones = ex;
      else { const x = (g.eventosPropios || []).find((e) => e.id === ev.id); if (x) x.excepciones = ex; }
    }
  }, 'Finalizada antes de tiempo', p.evento || p.nombre);
}

// ── Estructura ──────────────────────────────────────────────────────────
function estructura() {
  return `
  <div class="tpa-head"><div><h2>Apariencia y temporadas</h2><p>La web cambia sola de ambientación según la fecha (hora de Argentina). Desde acá la podés mantener, extender, cambiar o apagar.</p></div><span class="tpa-reloj" id="tpa-reloj"></span></div>
  <div class="tpa-borrador" id="tpa-borrador" role="status"><span>Hay cambios en borrador que todavía no se ven en la web.</span><span class="tpa-acciones"><button class="tpa-btn chico" data-acc="descartar">Descartar</button><button class="tpa-btn chico pri" data-acc="publicar">Publicar cambios</button></span></div>
  <div class="tpa-grid">
    <div class="tpa-col">
      <section class="tpa-card" aria-labelledby="tpa-t-ahora"><h3 id="tpa-t-ahora">Ahora en la web</h3><p class="tpa-sub">Lo que ven las pacientes en este momento.</p><div id="tpa-ahora"></div>
        <div class="tpa-sep"></div>
        <div class="tpa-acciones">
          <button class="tpa-btn" data-acc="mantener">Mantener hasta…</button>
          <button class="tpa-btn" data-acc="ext24">+24 h</button><button class="tpa-btn" data-acc="ext72">+3 días</button><button class="tpa-btn" data-acc="ext168">+7 días</button>
          <button class="tpa-btn" data-acc="posponer">Posponer la próxima 1 día</button>
          <button class="tpa-btn" data-acc="anterior">Volver a la anterior</button>
          <button class="tpa-btn" data-acc="finalizar">Finalizar ahora</button>
          <button class="tpa-btn" data-acc="mano">Elegir a mano…</button>
          <button class="tpa-btn pri" data-acc="auto" id="tpa-auto">Volver a automático</button>
        </div>
        <div class="tpa-fila"><button class="tpa-btn" data-acc="original" id="tpa-original">Ver diseño original</button><button class="tpa-btn peligro" data-acc="emergencia" id="tpa-emergencia">Desactivar todo</button></div>
      </section>
      <section class="tpa-card" aria-labelledby="tpa-t-cal"><div class="tpa-cal-head"><h3 id="tpa-t-cal" style="margin:0">Calendario anual</h3><span class="tpa-acciones"><button class="tpa-btn chico" data-acc="anio-" aria-label="Año anterior">◀</button><b id="tpa-cal-anio" style="min-width:44px;text-align:center;align-self:center"></b><button class="tpa-btn chico" data-acc="anio+" aria-label="Año siguiente">▶</button></span></div>
        <p class="tpa-sub">Cada cuadradito es un día con el color de su temática (incluye el borrador). Tocá un día para verlo en la vista previa. Punto rojo: dos eventos con la misma prioridad.</p>
        <div class="tpa-cal" id="tpa-cal"></div><div class="tpa-leyenda" id="tpa-leyenda"></div></section>
      <section class="tpa-card" aria-labelledby="tpa-t-prev"><h3 id="tpa-t-prev">Vista previa</h3><p class="tpa-sub">Mirá cualquier fecha o temática antes de publicarla. Muestra el borrador.</p>
        <div class="tpa-prev-ctrl">
          <label>Fecha y hora<input class="tpa-in" type="datetime-local" id="tpa-prev-fecha"></label>
          <label>Temática<select class="tpa-sel" id="tpa-prev-tema"><option value="">Según calendario</option></select></label>
          <label>Etapa<select class="tpa-sel" id="tpa-prev-etapa"><option value="">—</option></select></label>
          <label>Página<select class="tpa-sel" id="tpa-prev-pagina">${PAGINAS.filter((p) => p[2]).map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
          <label>Dispositivo<select class="tpa-sel" id="tpa-prev-disp"><option value="pc">Computadora</option><option value="tablet">Tablet</option><option value="cel">Celular</option></select></label>
        </div>
        <div class="tpa-prev-marco" id="tpa-prev-marco"></div>
        <div class="tpa-fila"><button class="tpa-btn chico" data-acc="prev-hoy">Usar ahora</button><button class="tpa-btn chico" data-acc="prev-abrir">Abrir en pestaña nueva</button></div>
        <p class="tpa-prev-nota">La vista previa es solo para vos: no cambia lo que ve nadie más.</p></section>
      <section class="tpa-card" aria-labelledby="tpa-t-ev"><div class="tpa-cal-head"><h3 id="tpa-t-ev" style="margin:0">Eventos y fechas</h3><button class="tpa-btn chico pri" data-acc="nueva">+ Nueva campaña</button></div>
        <p class="tpa-sub">Prioridad: gana la más alta. Navidad y Fin de Año 700, fechas especiales 590–650, meses 300, estaciones 100. Lo manual va por encima de todo.</p><div id="tpa-eventos"></div></section>
    </div>
    <div class="tpa-col">
      <section class="tpa-card" aria-labelledby="tpa-t-av"><h3 id="tpa-t-av">Avisos</h3><ul class="tpa-avisos" id="tpa-avisos"></ul></section>
      <section class="tpa-card" aria-labelledby="tpa-t-aj"><h3 id="tpa-t-aj">Intensidad y páginas</h3><p class="tpa-sub">Cuánta decoración se ve y en qué páginas. La foto de Gimena, los botones de reserva y los formularios nunca se tapan.</p><div id="tpa-ajustes"></div></section>
      <section class="tpa-card" aria-labelledby="tpa-t-lib"><h3 id="tpa-t-lib">Biblioteca de temáticas</h3><p class="tpa-sub">Personalizá elementos, mensajes y colores de cada una.</p><div class="tpa-lib" id="tpa-lib"></div></section>
      <section class="tpa-card" aria-labelledby="tpa-t-his"><h3 id="tpa-t-his">Historial</h3><p class="tpa-sub">Últimos cambios publicados. «Deshacer» vuelve a como estaba antes de ese cambio.</p><ul class="tpa-hist" id="tpa-hist"></ul></section>
    </div>
  </div>`;
}

function conectarEventos() {
  const c = S.cont;
  c.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const acc = b.dataset.acc;
    if (acc === 'mantener') mantenerHasta();
    else if (acc && acc.startsWith('ext')) extender(Number(acc.slice(3)));
    else if (acc === 'posponer') posponerProxima(1);
    else if (acc === 'anterior') volverAnterior();
    else if (acc === 'finalizar') finalizarAhora();
    else if (acc === 'mano') elegirAMano();
    else if (acc === 'auto') accionRapida((g) => { const a = aj(g); a.modo = 'auto'; a.manual = null; a.mantener = null; a.emergencia = false; }, 'Volver a automático', 'La web sigue el calendario');
    else if (acc === 'original') { const on = cfgPub().ajustes.modo !== 'original'; accionRapida((g) => { const a = aj(g); a.modo = on ? 'original' : 'auto'; if (on) a.manual = null; }, on ? 'Diseño original activado' : 'Diseño original desactivado', on ? 'Sin decoraciones hasta volver a automático' : ''); }
    else if (acc === 'emergencia') {
      const on = !cfgPub().ajustes.emergencia;
      if (on && !(await confirmar('Desactivar todas las decoraciones', 'La web queda con su diseño de siempre en todas las páginas, al instante. Lo podés reactivar cuando quieras.', 'Desactivar todo', true))) return;
      accionRapida((g) => { aj(g).emergencia = on; }, on ? 'Decoraciones desactivadas (todas)' : 'Decoraciones reactivadas', '');
    }
    else if (acc === 'anio-' || acc === 'anio+') { S.anio += acc === 'anio-' ? -1 : 1; pintarCalendario(); pintarEventos(); }
    else if (acc === 'nueva') editarEvento(null);
    else if (acc === 'publicar') {
      if (!(await confirmar('Publicar cambios', 'Los cambios del borrador se van a ver en la web en unos segundos.', 'Publicar'))) return;
      try { await publicar(S.bor, 'Cambios publicados', 'Desde el editor'); S.dirty = false; await guardarBorradorYa(); toast('Publicado.'); } catch (er) { console.error(er); toast('No se pudo publicar. Revisá la conexión.', true); }
      pintarTodo();
    }
    else if (acc === 'descartar') { if (await confirmar('Descartar borrador', 'Se pierden los cambios que no publicaste.', 'Descartar', true)) { S.bor = norm(S.pub); S.dirty = false; await guardarBorradorYa(); pintarTodo(); } }
    else if (acc === 'prev-hoy') { S.prev.fecha = ''; c.querySelector('#tpa-prev-fecha').value = ahoraInst(); cargarPreview(); enviarPreview(); }
    else if (acc === 'prev-abrir') { window.open(urlPreview(), '_blank', 'noopener'); }
    else if (b.dataset.fecha) { S.prev.fecha = b.dataset.fecha + 'T12:00'; c.querySelector('#tpa-prev-fecha').value = S.prev.fecha; cargarPreview(); enviarPreview(); c.querySelector('#tpa-prev-marco').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (b.dataset.evEditar) editarEvento(b.dataset.evEditar);
    else if (b.dataset.temaEditar) editarTema(b.dataset.temaEditar);
    else if (b.dataset.temaVer) { S.prev.tema = b.dataset.temaVer; S.prev.etapa = ''; c.querySelector('#tpa-prev-tema').value = S.prev.tema; pintarEtapasPrev(); cargarPreview(); enviarPreview(); c.querySelector('#tpa-prev-marco').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (b.dataset.temaUsar) elegirAMano(b.dataset.temaUsar);
    else if (b.dataset.restaurar !== undefined) {
      const h = S.hist[Number(b.dataset.restaurar)]; if (!h || !h.antes) return;
      if (!(await confirmar('Deshacer cambio', `Vuelve la configuración a como estaba antes de «${esc(h.accion)}».`, 'Deshacer'))) return;
      try { await publicar(JSON.parse(h.antes), 'Cambio deshecho', h.accion); if (!S.dirty) S.bor = norm(S.pub); toast('Listo, se restauró.'); } catch (er) { toast('No se pudo restaurar.', true); }
      pintarTodo();
    }
  });
  c.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.evActivo) {
      const ev = cfgBor().eventos.find((x) => x.id === t.dataset.evActivo); if (!ev) return;
      if (ev.base) sobreEv(S.bor, ev.id).activo = t.checked; else { const x = (S.bor.eventosPropios || []).find((p) => p.id === ev.id); if (x) x.activo = t.checked; }
      marcarBorrador();
    } else if (t.dataset.pagina) { const a = aj(S.bor); a.paginas = { ...(a.paginas || {}), [t.dataset.pagina]: t.value }; marcarBorrador(); }
    else if (t.dataset.aj === 'mensajeVisible') { aj(S.bor).mensajeVisible = t.checked; marcarBorrador(); }
    else if (t.dataset.int) { const a = aj(S.bor); a.intensidad = { ...cfgBor().ajustes.intensidad, [t.dataset.int]: Number(t.value) }; marcarBorrador(); }
    else if (t.id === 'tpa-prev-fecha') { S.prev.fecha = t.value ? t.value.slice(0, 16) : ''; cargarPreview(); enviarPreview(); }
    else if (t.id === 'tpa-prev-tema') { S.prev.tema = t.value; S.prev.etapa = ''; pintarEtapasPrev(); cargarPreview(); enviarPreview(); }
    else if (t.id === 'tpa-prev-etapa') { S.prev.etapa = t.value; cargarPreview(); enviarPreview(); }
    else if (t.id === 'tpa-prev-pagina') { S.prev.pagina = t.value; cargarPreview(); }
    else if (t.id === 'tpa-prev-disp') { S.prev.disp = t.value; cargarPreview(); }
  });
  c.addEventListener('input', (e) => { const t = e.target; if (t.dataset.int) t.nextElementSibling.textContent = t.value + '%'; });
  window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.tipo === 'tm-listo') enviarPreview(); });
  let to = 0; window.addEventListener('resize', () => { clearTimeout(to); to = setTimeout(() => { if (c.offsetParent) cargarPreview(); }, 200); });
}
function pintarEtapasPrev() {
  const s = S.cont.querySelector('#tpa-prev-etapa');
  s.innerHTML = '<option value="">—</option>' + (ETAPAS[S.prev.tema] || []).filter((x) => x[0]).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  s.disabled = !S.prev.tema;
}

// ── Inicio ──────────────────────────────────────────────────────────────
export async function abrirTemporadas() {
  const cont = document.getElementById('sec-temporadas'); if (!cont) return;
  if (!S.iniciado) {
    S.iniciado = true; S.cont = cont;
    if (!document.getElementById('tpa-css')) { const st = document.createElement('style'); st.id = 'tpa-css'; st.textContent = CSS; document.head.appendChild(st); }
    cont.innerHTML = estructura();
    cont.querySelector('#tpa-prev-tema').innerHTML += Object.values(TEMAS).filter((T) => T.id !== 'original').map((T) => `<option value="${T.id}">${esc(T.nombre)}</option>`).join('');
    cont.querySelector('#tpa-prev-fecha').value = ahoraInst();
    pintarEtapasPrev();
    conectarEventos();
    try {
      const [p, b, h] = await Promise.all([getDoc(REF_PUB()), getDoc(REF_BOR()), getDoc(REF_HIS())]);
      S.pub = norm(p.exists() ? p.data() : null);
      const bd = b.exists() ? b.data() : null;
      if (bd && bd.pendiente && bd.config) { S.bor = norm(bd.config); S.dirty = true; } else S.bor = norm(S.pub);
      S.hist = h.exists() ? (h.data().items || []) : [];
    } catch (e) { console.error(e); toast('No se pudo leer la configuración de temporadas.', true); }
    // Si otra persona publica desde otro dispositivo, se actualiza solo.
    onSnapshot(REF_PUB(), (snap) => { if (typeof snap.exists !== 'function') return; const g = norm(snap.exists() ? snap.data() : null); if (JSON.stringify(g) !== JSON.stringify(S.pub)) { S.pub = g; if (!S.dirty) S.bor = norm(g); pintarTodo(); } }, () => {});
    const reloj = () => { const el = cont.querySelector('#tpa-reloj'); if (el) el.textContent = 'Hora Argentina: ' + formatoInstante(ahoraInst()).replace(' a las 00:00', ' 00:00'); };
    reloj(); S.reloj = setInterval(() => { reloj(); if (cont.offsetParent) pintarAhora(); }, 60000);
  }
  pintarTodo();
  requestAnimationFrame(cargarPreview);
}
window.abrirTemporadas = abrirTemporadas;
