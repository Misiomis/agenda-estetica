// Panel «🗓 Disponibilidad» de depilación (admin-depi y admin-depi-gime).
//
// Cada día tiene una JORNADA (franjas en las que el Box 5 queda reservado para
// depilación) y, dentro de ella, BLOQUEOS internos con motivo. La web solo
// ofrece los horarios de la jornada que no están bloqueados ni tomados.
//
// Todo cambio pasa por una vista previa (antes → después, conflictos con
// turnos y con tratamientos del Box 5) y se guarda en una sola transacción
// con su registro en el historial, desde donde se puede deshacer.
// Lógica pura: js/disponibilidad-depi.js · datos: js/disponibilidad-depi-datos.js
import * as D from './disponibilidad-depi.js?v=20261231';
import { crearDatosDepi, presetsDelDia, turnoActivo, COL_RES, COL_EX, COL_DIAS, ID_CONFIG } from './disponibilidad-depi-datos.js?v=20261231';

const CSS = `
.dd{--dd-s:#0f2219;--dd-s2:#12291e;--dd-b:rgba(255,255,255,.09);--dd-bf:rgba(160,210,182,.34);--dd-t:rgba(220,244,228,.94);--dd-ts:rgba(160,210,182,.80);--dd-v:#86efac;--dd-vv:#1e7a4e;--dd-a:#fcd34d;--dd-r:#fca5a5;--dd-i:#93c5fd;color:var(--dd-t);display:flex;flex-direction:column;gap:16px;font-size:13.5px}
.dd *{box-sizing:border-box}
.dd button{font:inherit}
.dd-card{background:var(--dd-s);border:1px solid var(--dd-b);border-radius:16px;padding:16px 18px}
.dd-h{display:flex;flex-wrap:wrap;align-items:flex-start;gap:10px 16px}
.dd-h h3{margin:0;font-size:17px;font-weight:800;letter-spacing:-.01em;color:var(--dd-t)}
.dd-h p{margin:4px 0 0;color:var(--dd-ts);font-size:12.5px;line-height:1.5;max-width:720px}
.dd-chip{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:800;padding:4px 10px;border-radius:999px;border:1px solid var(--dd-bf);color:var(--dd-v);background:rgba(30,122,78,.14);white-space:nowrap}
.dd-chip.gris{color:var(--dd-ts);background:rgba(255,255,255,.04);border-color:var(--dd-b)}
.dd-chip.amb{color:var(--dd-a);background:rgba(251,191,36,.12);border-color:rgba(251,191,36,.35)}
.dd-chip.roj{color:var(--dd-r);background:rgba(248,113,113,.12);border-color:rgba(248,113,113,.35)}
.dd-esp{flex:1}
.dd-aviso{border-radius:12px;padding:11px 14px;font-size:12.8px;line-height:1.5;border:1px solid rgba(251,191,36,.35);background:rgba(251,191,36,.09);color:#fde68a}
.dd-aviso.err{border-color:rgba(248,113,113,.4);background:rgba(248,113,113,.09);color:#fecaca}
.dd-aviso b{color:#fff}
.dd-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:16px;align-items:start}
.dd-btn{min-height:38px;padding:7px 14px;border-radius:999px;border:1px solid var(--dd-bf);background:rgba(255,255,255,.04);color:var(--dd-v);font-size:12.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;transition:background .15s,border-color .15s}
.dd-btn:hover{background:rgba(30,122,78,.22)}
.dd-btn:focus-visible,.dd-dia:focus-visible,.dd-in:focus-visible,.dd-seg button:focus-visible{outline:2px solid var(--dd-v);outline-offset:2px}
.dd-btn[disabled]{opacity:.45;cursor:not-allowed}
.dd-btn.p{background:var(--dd-vv);border-color:var(--dd-vv);color:#fff}.dd-btn.p:hover{background:#166534}
.dd-btn.peligro{color:var(--dd-r);border-color:rgba(248,113,113,.38)}.dd-btn.peligro:hover{background:rgba(248,113,113,.12)}
.dd-btn.mini{min-height:32px;padding:4px 11px;font-size:11.5px}
.dd-in{font:inherit;font-size:13px;font-weight:600;color:var(--dd-t);background:rgba(0,0,0,.25);border:1px solid var(--dd-bf);border-radius:10px;padding:7px 10px;min-height:38px}
.dd-in:focus{outline:none;border-color:var(--dd-v);box-shadow:0 0 0 3px rgba(134,239,172,.15)}
.dd-in.err{border-color:#f87171;background:rgba(248,113,113,.12)}
select.dd-in option{background:#0f2219;color:var(--dd-t)}
textarea.dd-in{width:100%;min-height:58px;resize:vertical;font-weight:500;line-height:1.45}
.dd-seg{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:4px;padding:4px;border-radius:14px;background:rgba(0,0,0,.25);border:1px solid var(--dd-b)}
.dd-seg button{min-width:0;min-height:36px;padding:6px 10px;border-radius:10px;border:0;background:transparent;color:var(--dd-ts);font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap}
.dd-seg button:hover{color:var(--dd-t);background:rgba(255,255,255,.04)}
.dd-seg button.on{background:rgba(30,122,78,.32);color:#fff;box-shadow:inset 0 0 0 1px rgba(134,239,172,.35)}
.dd-seg.acc button.on[data-v="bloquear"]{background:rgba(251,191,36,.2);box-shadow:inset 0 0 0 1px rgba(251,191,36,.45)}
.dd-seg.acc button.on[data-v="quitar"]{background:rgba(248,113,113,.18);box-shadow:inset 0 0 0 1px rgba(248,113,113,.45)}
.dd-cal-h{display:flex;align-items:center;gap:8px;margin-bottom:12px}
.dd-cal-h b{flex:1;text-align:center;font-size:15px;font-weight:800;text-transform:capitalize}
.dd-nav{width:38px;height:38px;border-radius:50%;border:1px solid var(--dd-bf);background:rgba(255,255,255,.03);color:var(--dd-v);font-size:18px;cursor:pointer}
.dd-nav:hover{background:rgba(30,122,78,.2)}
.dd-sem{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;margin-bottom:5px}
.dd-sem span{text-align:center;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--dd-ts)}
.dd-cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
.dd-dia{position:relative;min-height:58px;border-radius:12px;border:1px solid var(--dd-b);background:rgba(255,255,255,.02);color:var(--dd-t);cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;padding:6px 7px;text-align:left;transition:transform .12s,box-shadow .15s,border-color .15s;user-select:none}
.dd-dia:hover:not([disabled]){border-color:var(--dd-bf);transform:translateY(-1px)}
.dd-dia .n{font-size:13.5px;font-weight:800;line-height:1}
.dd-dia .t{font-size:10px;font-weight:700;line-height:1.15;color:var(--dd-ts);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dd-dia.abierto{background:rgba(74,222,128,.11);border-color:rgba(74,222,128,.38)}
.dd-dia.abierto .t{color:#bbf7d0}
.dd-dia.parcial{background:linear-gradient(135deg,rgba(74,222,128,.13) 0 52%,rgba(251,191,36,.16) 52% 100%);border-color:rgba(251,191,36,.42)}
.dd-dia.parcial .t{color:#fde68a}
.dd-dia.bloq{background:repeating-linear-gradient(135deg,rgba(248,113,113,.13) 0 6px,rgba(248,113,113,.05) 6px 12px);border-color:rgba(248,113,113,.4)}
.dd-dia.bloq .t{color:#fecaca}
.dd-dia.cerrado{border-style:dashed}
.dd-dia.cerrado .t{opacity:.75}
.dd-dia.hoy .n{color:var(--dd-v);text-decoration:underline;text-underline-offset:3px}
.dd-dia[disabled]{opacity:.32;cursor:default}
.dd-dia.sel{box-shadow:0 0 0 2px var(--dd-v),0 6px 18px rgba(30,122,78,.35);border-color:transparent}
.dd-dia.sel::after{content:'✓';position:absolute;top:4px;right:6px;font-size:11px;font-weight:900;color:#052e16;background:var(--dd-v);width:16px;height:16px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.dd-dia .fi{display:flex;align-items:center;gap:5px;width:100%}
.dd-dia .tu{font-size:9.5px;font-weight:800;color:var(--dd-i);white-space:nowrap}
.dd-dia .t-c{display:none}
.dd-dia .al{position:absolute;bottom:5px;right:5px;font-size:10px;font-weight:900;color:#1c1917;background:var(--dd-a);width:16px;height:16px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.dd-ley{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:12px;font-size:11.5px;color:var(--dd-ts)}
.dd-ley i{display:inline-block;width:12px;height:12px;border-radius:4px;vertical-align:-2px;margin-right:5px;border:1px solid var(--dd-b)}
.dd-ley .abierto{background:rgba(74,222,128,.3);border-color:rgba(74,222,128,.5)}.dd-ley .parcial{background:linear-gradient(135deg,rgba(74,222,128,.35) 0 50%,rgba(251,191,36,.4) 50%)}
.dd-ley .bloq{background:rgba(248,113,113,.3)}.dd-ley .cerrado{border-style:dashed}
.dd-selbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:12px;padding-top:12px;border-top:1px solid var(--dd-b)}
.dd-selbar .dd-in{min-height:32px;padding:4px 8px;font-size:12px}
.dd-lbl{display:block;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--dd-ts);margin:16px 0 7px}
.dd-lbl:first-child{margin-top:0}
.dd-ayuda{margin:10px 0 0;font-size:12.3px;line-height:1.5;color:var(--dd-ts)}
.dd-ayuda b{color:var(--dd-t)}
.dd-fr{display:flex;align-items:center;gap:8px;margin-bottom:7px}
.dd-fr span{font-size:12px;color:var(--dd-ts)}
.dd-ico{width:34px;height:34px;flex-shrink:0;border-radius:50%;border:1px solid var(--dd-b);background:transparent;color:var(--dd-ts);cursor:pointer}
.dd-ico:hover{color:var(--dd-r);border-color:rgba(248,113,113,.4)}
.dd-pf{border:1px solid var(--dd-b);border-radius:12px;padding:10px 12px;margin-bottom:8px;background:rgba(0,0,0,.14)}
.dd-pf-h{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-weight:800;font-size:12.5px}
.dd-pf-h .dd-esp{flex:1}
.dd-check{display:flex;align-items:flex-start;gap:9px;font-size:12.8px;line-height:1.45;cursor:pointer;margin:6px 0}
.dd-check input{width:17px;height:17px;margin-top:1px;accent-color:#1e7a4e;flex-shrink:0}
.dd-err{color:#fca5a5;font-size:12.3px;font-weight:700;margin:6px 0 0}
.dd-barra{position:sticky;bottom:12px;z-index:20;display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:11px 14px;border-radius:16px;background:rgba(12,30,21,.96);border:1px solid rgba(134,239,172,.3);box-shadow:0 10px 30px rgba(0,0,0,.45);backdrop-filter:blur(8px)}
.dd-barra .txt{flex:1;min-width:180px;font-size:12.8px;line-height:1.4;color:var(--dd-ts)}
.dd-barra .txt b{color:var(--dd-t)}
.dd-det{border-top:1px solid var(--dd-b);padding:11px 0}
.dd-det:first-of-type{border-top:0;padding-top:2px}
.dd-det h4{margin:0 0 6px;font-size:13.5px;font-weight:800}
.dd-kv{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:12.5px;line-height:1.45}
.dd-kv span{color:var(--dd-ts)}
.dd-warn{color:#fde68a;font-size:12.3px;margin-top:4px;line-height:1.45}
.dd-hist{display:flex;flex-direction:column;gap:8px}
.dd-hi{border:1px solid var(--dd-b);border-radius:12px;padding:10px 12px;background:rgba(0,0,0,.14)}
.dd-hi.desh{opacity:.6}
.dd-hi-h{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.dd-hi-h b{font-size:13px}
.dd-hi-m{font-size:11.8px;color:var(--dd-ts);margin-top:3px;line-height:1.45}
.dd-hi details{margin-top:6px}.dd-hi summary{cursor:pointer;font-size:12px;font-weight:700;color:var(--dd-v)}
.dd-hi ul{margin:6px 0 0;padding-left:18px;font-size:12px;line-height:1.55;color:var(--dd-ts)}
.dd-bg{position:fixed;inset:0;z-index:100500;background:rgba(2,8,5,.66);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:14px}
.dd-modal{width:min(780px,100%);max-height:92vh;max-height:92dvh;display:flex;flex-direction:column;background:#0d1f16;border:1px solid rgba(134,239,172,.28);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.6);color:var(--dd-t);overflow:hidden}
.dd-modal.dd{gap:0}
.dd-mh{padding:16px 20px 12px;border-bottom:1px solid var(--dd-b);display:flex;gap:12px;align-items:flex-start}
.dd-mh h3{margin:0;font-size:17px;font-weight:800}
.dd-mh p{margin:4px 0 0;font-size:12.5px;color:var(--dd-ts);line-height:1.45}
.dd-mb{flex:1;overflow-y:auto;padding:14px 20px;display:flex;flex-direction:column;gap:10px}
.dd-mf{padding:12px 20px;border-top:1px solid var(--dd-b);display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;align-items:center}
.dd-mf .dd-esp{flex:1;font-size:12px;color:var(--dd-ts)}
.dd-tot{display:flex;flex-wrap:wrap;gap:6px}
.dd-pv{border:1px solid var(--dd-b);border-radius:12px;padding:10px 12px;background:rgba(255,255,255,.02)}
.dd-pv.excl{border-color:rgba(248,113,113,.35);background:rgba(248,113,113,.05)}
.dd-pv.igual{opacity:.62}
.dd-pv-h{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-weight:800;font-size:13px}
.dd-pv-h .dd-esp{flex:1}
.dd-ab{display:grid;grid-template-columns:62px 1fr;gap:3px 8px;font-size:12.3px;line-height:1.45}
.dd-ab span{font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--dd-ts);padding-top:2px}
.dd-ab .nuevo{color:#bbf7d0}
.dd-cf{margin:6px 0 0;padding-left:0;list-style:none;font-size:12.2px;line-height:1.5}
.dd-cf li{color:#fde68a}.dd-cf li.r{color:#fecaca}
.dd-x{margin-left:auto;flex-shrink:0;width:36px;height:36px;border-radius:50%;border:1px solid var(--dd-bf);background:transparent;color:var(--dd-t);font-size:17px;cursor:pointer}
.dd-vacio{padding:18px;text-align:center;color:var(--dd-ts);font-size:12.8px;border:1px dashed var(--dd-b);border-radius:12px}
.dd-paso{display:flex;gap:10px;align-items:flex-start;font-size:12.8px;line-height:1.5;color:var(--dd-ts);margin:8px 0}
.dd-paso b{color:var(--dd-t)}
.dd-paso i{font-style:normal;flex-shrink:0;width:22px;height:22px;border-radius:50%;background:rgba(30,122,78,.3);color:#bbf7d0;font-weight:800;font-size:11.5px;display:flex;align-items:center;justify-content:center}
@media (max-width:900px){.dd-grid{grid-template-columns:1fr}}
@media (max-width:640px){
 .dd-card{padding:13px 12px;border-radius:14px}
 .dd-dia{min-height:50px;padding:5px 4px;border-radius:10px}
 .dd-dia .n{font-size:12.5px}.dd-dia .t{font-size:10px}.dd-dia .t-l{display:none}.dd-dia .t-c{display:block}.dd-dia .fi{flex-direction:column;align-items:flex-start;gap:1px}.dd-dia.sel::after{width:14px;height:14px;font-size:9.5px;top:3px;right:3px}
 .dd-cal,.dd-sem{gap:3px}
 .dd-barra{bottom:calc(var(--dd-abajo-cel,0px) + 8px)}
 .dd-barra .dd-btn{flex:1 1 100%}
 .dd-seg button{padding:6px 8px;font-size:12px}
 .dd-bg{padding:0;align-items:flex-end}
 .dd-modal{max-height:94dvh;border-radius:18px 18px 0 0}
 .dd-mh,.dd-mb,.dd-mf{padding-left:14px;padding-right:14px}
 .dd-mf .dd-btn{flex:1 1 auto}
}
`;

const HORAS_OPC = []; for (let m = D.HORA_MIN; m <= D.HORA_MAX; m += D.PASO_MIN) HORAS_OPC.push(D.aHora(m));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyF = () => D.fechaDe(new Date());
const mesDe = (f) => f.slice(0, 7);
const sumarMes = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const nombreMes = (ym) => { const [y, m] = ym.split('-').map(Number); return `${D.MESES[m - 1]} ${y}`; };
const horasCorto = (min) => { const h = Math.floor(min / 60), m = min % 60; return m ? `${h}h${String(m).padStart(2, '0')}` : `${h} h`; };
const textoBloqueos = (bl) => bl.length ? bl.map((b) => `${D.rangoTxt(b)}${b.motivo ? ` (${esc(D.MOTIVO_TXT[b.motivo] || b.motivo)})` : ''}`).join(', ') : '—';
const PRESETS = [['completa', 'Jornada completa'], ['manana', 'Mañana'], ['tarde', 'Tarde'], ['todo', 'Todo el día'], ['custom', 'Personalizado']];
const AYUDA = {
  habilitar: 'Los horarios elegidos quedan <b>disponibles para reservar</b>. Si el día no tenía jornada, se crea y el <b>Box 5 queda reservado</b> para depilación en ese horario. Si había un bloqueo, se quita solo en ese tramo.',
  bloquear: 'Nadie puede reservar en esos horarios (ni desde la web), pero el <b>Box 5 sigue reservado</b> para depilación. Ideal para mantenimiento, ausencias o descansos.',
  quitar: 'Ese horario <b>deja de ser de depilación</b>: no se puede reservar y el <b>Box 5 se libera</b> para otros tratamientos en la agenda central. Nunca se quita donde ya hay turnos.',
  consultar: 'Tocá uno o varios días para ver su jornada, bloqueos, horarios libres, turnos y conflictos con el Box 5.',
};

let _css = false;
const ponerCSS = () => { if (_css) return; _css = true; const st = document.createElement('style'); st.id = 'dd-css'; st.textContent = CSS; document.head.appendChild(st); };

// Estado del panel (uno por página).
const S = {
  el: null, datos: null, opts: null, db: null, F: null,
  mes: '', sel: new Set(), ancla: null, tipo: 'habilitar', preset: 'completa', franjasComun: [{ desde: '09:00', hasta: '13:00' }],
  porFechaOn: false, porFecha: new Map(), motivo: '', nota: '', conConf: 'excluir', bloquearConTurnos: false,
  cfg: undefined, horario: null, dias: new Map(), turnos: new Map(), box: new Map(), err: '', histMes: '', hist: null, histErr: '', ocupado: false,
  importHasta: '', importAbiertos: false, unsub: [], unsubCfg: null,
};

const activo = () => !!(S.cfg && D.esFecha(S.cfg.modeloDesde));

export function montarDisponibilidadDepi(el, { db, F, usuario, oscuro = true, abajoCel = 0, fecha = '' } = {}) {
  if (!el) return;
  ponerCSS();
  if (S.el !== el || !S.datos) {
    S.el = el; S.db = db; S.F = F; S.opts = { usuario, oscuro, abajoCel };
    S.datos = crearDatosDepi({ db, F, usuario });
    S.mes = mesDe(fecha && D.esFecha(fecha) ? fecha : hoyF());
    S.histMes = S.mes;
    S.importHasta = sumarMes(mesDe(hoyF()), 1);
    el.innerHTML = '';
    const raiz = document.createElement('div'); raiz.className = 'dd'; raiz.style.setProperty('--dd-abajo-cel', (abajoCel || 0) + 'px');
    el.appendChild(raiz);
    raiz.addEventListener('click', alClick);
    raiz.addEventListener('change', alCambio);
    raiz.addEventListener('input', alInput);
    S.datos.leerHorario().then((h) => { S.horario = h; pintar(); });
    S.unsubCfg = S.datos.escucharConfig((c) => {
      const antes = activo(); S.cfg = c || {};
      if (c && c._error) S.err = c._error;
      if (activo() !== antes || !S.unsub.length) escucharMes();
      pintar(); cargarHist();
      if (typeof window !== 'undefined') window.dispatchEvent(new window.CustomEvent('dispo-depi-config', { detail: S.cfg }));
    });
  }
  if (fecha && D.esFecha(fecha) && fecha >= hoyF()) { S.mes = mesDe(fecha); S.sel = new Set([fecha]); S.ancla = fecha; escucharMes(); }
  pintar();
}

// ── Datos del mes en tiempo real ──────────────────────────────────────────
function escucharMes() {
  S.unsub.forEach((u) => { try { u(); } catch (_) {} }); S.unsub = [];
  const dias = D.diasDelMes(S.mes); const desde = dias[0], hasta = dias[dias.length - 1];
  const { onSnapshot, query, collection, where } = S.F;
  S.unsub.push(S.datos.escucharRango(desde, hasta, (m) => { S.dias = m; S.err = ''; pintar(); }, (e) => { S.err = e?.code || e?.message || 'error'; pintar(); }));
  S.unsub.push(onSnapshot(query(collection(S.db, COL_RES), where('fecha', '>=', desde), where('fecha', '<=', hasta)), (snap) => {
    const m = new Map(); snap.forEach((d) => { const r = d.data(); if (!r.fecha || !turnoActivo(r)) return; const iv = D.intervaloTurno(r, 60); if (!iv) return; if (!m.has(r.fecha)) m.set(r.fecha, []); m.get(r.fecha).push({ ...iv, id: d.id, hora: String(r.hora || '').slice(0, 5) }); });
    m.forEach((l) => l.sort((a, b) => a.ini - b.ini)); S.turnos = m; pintar();
  }, () => {}));
  S.datos.turnosBoxRango(desde, hasta).then((m) => { S.box = m; pintar(); }).catch(() => {});
}

function infoDia(f) {
  const docD = S.dias.get(f) || null; const est = D.estadoDia(docD);
  const turnos = S.turnos.get(f) || []; const box = S.box.get(f) || [];
  const fuera = turnos.filter((t) => !D.contiene(est.franjas, t));
  const pisa = box.filter((t) => D.solapaAlguno(t, est.franjas) || turnos.some((x) => D.seSolapan(t, x)));
  const estado = !est.franjas.length ? 'cerrado' : !est.libres.length ? 'bloq' : est.bloqueos.length ? 'parcial' : 'abierto';
  return { doc: docD, est, turnos, box, fuera, pisa, estado };
}

// ── Franjas que se aplican a cada fecha ────────────────────────────────────
function franjasPreset(f, preset = S.preset) {
  if (preset === 'custom') return S.franjasComun.map((x) => ({ ...x }));
  if (preset === 'todo') return [{ desde: D.aHora(D.HORA_MIN), hasta: D.aHora(D.HORA_MAX) }];
  const p = presetsDelDia(S.horario, D.diaSemana(f));
  return (p[preset] || []).map((x) => ({ ...x }));
}
const franjasDe = (f) => S.porFechaOn ? (S.porFecha.get(f) || []) : franjasPreset(f);
const fechasSel = () => [...S.sel].sort();
function errores() {
  const out = [];
  const revisar = (lista, quien) => lista.forEach((x, i) => { const v = D.validarFranja(x.desde, x.hasta); if (!v.ok) out.push({ quien, i, txt: v.error }); });
  if (S.porFechaOn) fechasSel().forEach((f) => revisar(S.porFecha.get(f) || [], f));
  else if (S.preset === 'custom') { revisar(S.franjasComun, 'comun'); if (!S.franjasComun.length) out.push({ quien: 'comun', i: -1, txt: 'Agregá al menos un horario.' }); }
  if (S.tipo === 'bloquear' && !S.motivo) out.push({ quien: 'motivo', i: -1, txt: 'Elegí el motivo del bloqueo.' });
  return out;
}

// ── Pintado ────────────────────────────────────────────────────────────────
function pintar() {
  if (!S.el) return;
  const raiz = S.el.querySelector('.dd'); if (!raiz) return;
  const foco = document.activeElement && raiz.contains(document.activeElement) ? { dd: document.activeElement.dataset.dd, g: document.activeElement.dataset.g, i: document.activeElement.dataset.i } : null;
  const scrollY = window.scrollY;
  raiz.innerHTML = htmlCabecera() + (S.cfg === undefined ? '<div class="dd-card dd-vacio">Cargando disponibilidad…</div>' : activo() ? htmlActivo() : htmlActivar()) + htmlHist();
  if (foco && foco.dd) { const q = raiz.querySelector(`[data-dd="${foco.dd}"]${foco.g ? `[data-g="${foco.g}"]` : ''}${foco.i ? `[data-i="${foco.i}"]` : ''}`); if (q && q.focus) q.focus({ preventScroll: true }); }
  if (Math.abs(window.scrollY - scrollY) > 2) window.scrollTo({ top: scrollY });
}

function htmlCabecera() {
  const errReglas = /permission|insufficient/i.test(S.err || '');
  return `<div class="dd-h"><div style="flex:1;min-width:240px"><h3>📆 Disponibilidad de depilación</h3>
    <p>Definí en qué días y horarios se atiende depilación. Durante la jornada el <b>Box 5</b> queda reservado en la agenda central y la web solo ofrece los horarios libres.</p></div>
    ${activo() ? `<span class="dd-chip">● Gestión activa desde ${esc(D.fechaCorta(S.cfg.modeloDesde))}</span>` : S.cfg !== undefined ? '<span class="dd-chip amb">Sistema anterior en uso</span>' : ''}</div>
    ${errReglas ? `<div class="dd-aviso err"><b>Faltan publicar las reglas de seguridad nuevas en Firebase.</b> Hasta que se publiquen no se puede guardar ni leer la disponibilidad nueva; la web sigue funcionando con el sistema anterior.</div>` : S.err ? `<div class="dd-aviso err">No se pudo leer la disponibilidad (${esc(S.err)}). Revisá la conexión.</div>` : ''}`;
}

function htmlActivar() {
  const meses = []; for (let i = 0; i < 4; i++) meses.push(sumarMes(mesDe(hoyF()), i));
  return `<div class="dd-card">
    <div class="dd-h"><div style="flex:1"><h3>Activar la gestión de disponibilidad</h3>
    <p>Con el sistema anterior la web toma como libre <b>todo horario que no tenga un bloqueo cargado</b>, y el «Bloquear día» no impedía reservar desde la web. Con la gestión nueva cada día tiene su jornada: fuera de ella no se puede reservar.</p></div></div>
    <div class="dd-paso"><i>1</i><div>Se toma lo que hoy está abierto en cada día (más los turnos ya dados) y se convierte en su jornada. <b>No se borra nada</b> del sistema anterior.</div></div>
    <div class="dd-paso"><i>2</i><div>Los días marcados como bloqueados quedan <b>cerrados</b>. Donde haya un tratamiento en el Box 5, la jornada se ajusta para no pisarlo.</div></div>
    <div class="dd-paso"><i>3</i><div>Antes de guardar ves la vista previa día por día. Después todo se maneja desde este panel.</div></div>
    <span class="dd-lbl">Importar los días hasta</span>
    <select class="dd-in" data-dd="imp-hasta">${meses.map((m) => `<option value="${m}" ${m === S.importHasta ? 'selected' : ''}>fin de ${esc(nombreMes(m))}</option>`).join('')}</select>
    <label class="dd-check"><input type="checkbox" data-dd="imp-abiertos" ${S.importAbiertos ? 'checked' : ''}><span>Los días <b>sin ningún bloqueo cargado</b> quedan abiertos todo el día (07:30 a 22:30). Si no lo marcás, quedan <b>cerrados</b> y los habilitás vos acá.</span></label>
    <div style="margin-top:14px;display:flex;justify-content:flex-end"><button class="dd-btn p" data-dd="imp-prev" ${S.ocupado ? 'disabled' : ''}>Revisar la importación →</button></div>
  </div>`;
}

function htmlActivo() {
  return `<div class="dd-grid">${htmlCalendario()}<div>${htmlEditor()}</div></div>${htmlBarra()}`;
}

function htmlCalendario() {
  const dias = D.diasDelMes(S.mes); const hoy = hoyF();
  const off = (D.diaSemana(dias[0]) + 6) % 7;
  const celdas = [];
  for (let i = 0; i < off; i++) celdas.push('<span></span>');
  for (const f of dias) {
    const pas = f < hoy; const inf = infoDia(f);
    const libres = D.totalMin(inf.est.libres);
    const txt = inf.estado === 'cerrado' ? 'Cerrado' : inf.estado === 'bloq' ? 'Bloqueado' : horasCorto(libres) + ' libres';
    const corto = inf.estado === 'cerrado' ? '—' : inf.estado === 'bloq' ? 'Bloq.' : horasCorto(libres);
    const tit = [D.fechaLarga(f), inf.estado === 'cerrado' ? 'Sin jornada de depilación' : `Jornada ${D.textoFranjas(inf.est.franjas)}`,
      inf.est.bloqueos.length ? `Bloqueado ${inf.est.bloqueos.map(D.rangoTxt).join(', ')}` : '', inf.turnos.length ? `${inf.turnos.length} turno(s)` : '',
      inf.pisa.length ? `⚠ ${inf.pisa.length} tratamiento(s) en el Box 5 se superponen` : ''].filter(Boolean).join(' · ');
    celdas.push(`<button type="button" class="dd-dia ${inf.estado}${S.sel.has(f) ? ' sel' : ''}${f === hoy ? ' hoy' : ''}" data-dd="dia" data-f="${f}" ${pas ? 'disabled' : ''} title="${esc(tit)}" aria-pressed="${S.sel.has(f)}" aria-label="${esc(tit)}">
      <span class="fi"><span class="n">${Number(f.slice(8))}</span>${inf.turnos.length ? `<span class="tu">${inf.turnos.length}👤</span>` : ''}</span><span class="t t-l">${esc(txt)}</span><span class="t t-c">${esc(corto)}</span>${inf.pisa.length ? '<span class="al" aria-hidden="true">!</span>' : ''}</button>`);
  }
  const n = S.sel.size;
  return `<div class="dd-card">
    <div class="dd-cal-h"><button type="button" class="dd-nav" data-dd="mes" data-d="-1" aria-label="Mes anterior">‹</button><b>${esc(nombreMes(S.mes))}</b><button type="button" class="dd-nav" data-dd="mes" data-d="1" aria-label="Mes siguiente">›</button></div>
    <div class="dd-sem">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="dd-cal">${celdas.join('')}</div>
    <div class="dd-ley"><span><i class="abierto"></i>Disponible</span><span><i class="parcial"></i>Con bloqueos</span><span><i class="bloq"></i>Todo bloqueado</span><span><i class="cerrado"></i>Sin jornada</span><span>👤 turnos</span><span style="color:var(--dd-a)">! choca con el Box 5</span></div>
    <div class="dd-selbar"><span class="dd-chip ${n ? '' : 'gris'}">${n} día${n === 1 ? '' : 's'} elegido${n === 1 ? '' : 's'}</span>
      <button type="button" class="dd-btn mini" data-dd="sel-hoy">Hoy</button>
      <button type="button" class="dd-btn mini" data-dd="sel-semana">Semana</button>
      <button type="button" class="dd-btn mini" data-dd="sel-habiles">Lun a vie</button>
      <button type="button" class="dd-btn mini" data-dd="sel-mes">Todo el mes</button>
      <select class="dd-in" data-dd="sel-dow" aria-label="Elegir todos los días de la semana del mes"><option value="">Todos los…</option>${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}">${D.DIAS_LARGO[d].toLowerCase()}s</option>`).join('')}</select>
      ${n ? '<button type="button" class="dd-btn mini peligro" data-dd="sel-limpiar">Limpiar</button>' : ''}
    </div>
    <p class="dd-ayuda" style="margin-top:8px">Tocá los días para elegirlos. Con <b>Shift</b> elegís un rango.</p>
  </div>`;
}

const optsHoras = (v) => HORAS_OPC.map((h) => `<option ${h === v ? 'selected' : ''}>${h}</option>`).join('');
function htmlFranjas(lista, g) {
  const errs = errores().filter((e) => e.quien === g);
  return lista.map((x, i) => {
    const e = errs.find((z) => z.i === i);
    return `<div class="dd-fr"><select class="dd-in${e ? ' err' : ''}" data-dd="fr-desde" data-g="${g}" data-i="${i}" aria-label="Desde">${optsHoras(x.desde)}</select><span>a</span>
      <select class="dd-in${e ? ' err' : ''}" data-dd="fr-hasta" data-g="${g}" data-i="${i}" aria-label="Hasta">${optsHoras(x.hasta)}</select>
      <button type="button" class="dd-ico" data-dd="fr-del" data-g="${g}" data-i="${i}" aria-label="Quitar este horario">✕</button></div>${e ? `<div class="dd-err">${esc(e.txt)}</div>` : ''}`;
  }).join('') + `<button type="button" class="dd-btn mini" data-dd="fr-add" data-g="${g}">＋ Agregar horario</button>${errs.find((z) => z.i === -1) ? `<div class="dd-err">${esc(errs.find((z) => z.i === -1).txt)}</div>` : ''}`;
}

function htmlEditor() {
  const tipos = [['habilitar', '🔓 Desbloquear'], ['bloquear', '🔒 Bloquear'], ['quitar', '⊘ Quitar jornada'], ['consultar', '🔍 Consultar']];
  let cuerpo = '';
  const sel = fechasSel();
  if (S.tipo === 'consultar') cuerpo = htmlConsulta(sel);
  else {
    const presets = PRESETS.filter(([k]) => k !== 'todo' || S.tipo !== 'habilitar');
    const ejemplo = sel[0] || hoyF();
    const pr = S.preset !== 'custom' ? franjasPreset(ejemplo) : null;
    const varia = sel.length > 1 && S.preset !== 'custom' && S.preset !== 'todo' && new Set(sel.map((f) => D.textoFranjas(franjasPreset(f)))).size > 1;
    cuerpo = `<span class="dd-lbl">Horario</span>
      <div class="dd-seg" role="group" aria-label="Horario">${presets.map(([k, t]) => `<button type="button" data-dd="preset" data-v="${k}" class="${S.preset === k && !S.porFechaOn ? 'on' : ''}">${t}</button>`).join('')}</div>
      ${S.porFechaOn ? '' : S.preset === 'custom' ? `<div style="margin-top:10px">${htmlFranjas(S.franjasComun, 'comun')}</div>` : `<p class="dd-ayuda">${pr && pr.length ? `${varia ? 'Según el horario del local de cada día (ej. ' + esc(D.fechaCorta(ejemplo)) + ': ' : 'Horario: <b>'}${esc(D.textoFranjas(pr))}${varia ? ')' : '</b>'}` : 'El local no tiene horario ese día: no se aplica nada.'}</p>`}
      <label class="dd-check" style="margin-top:10px"><input type="checkbox" data-dd="porfecha" ${S.porFechaOn ? 'checked' : ''}><span>Horario distinto para cada fecha</span></label>
      ${S.porFechaOn ? (sel.length ? sel.map((f) => `<div class="dd-pf"><div class="dd-pf-h">${esc(D.fechaLarga(f))}<span class="dd-esp"></span><button type="button" class="dd-btn mini" data-dd="pf-copiar" data-g="${f}" title="Usar este horario en todas las fechas">Copiar a todas</button><button type="button" class="dd-ico" data-dd="pf-quitar" data-g="${f}" aria-label="Quitar esta fecha">✕</button></div>${htmlFranjas(S.porFecha.get(f) || [], f)}</div>`).join('') : '<div class="dd-vacio">Elegí días en el calendario.</div>') : ''}
      ${S.tipo !== 'habilitar' ? `<span class="dd-lbl">Motivo${S.tipo === 'bloquear' ? '' : ' (opcional)'}</span>
        <select class="dd-in${errores().some((e) => e.quien === 'motivo') ? ' err' : ''}" data-dd="motivo" style="width:100%"><option value="">Elegir…</option>${D.MOTIVOS.map(([k, t]) => `<option value="${k}" ${S.motivo === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <textarea class="dd-in" data-dd="nota" maxlength="160" placeholder="Nota interna (opcional)" style="margin-top:8px">${esc(S.nota)}</textarea>` : ''}
      <span class="dd-lbl">Si hay conflictos</span>
      <label class="dd-check"><input type="radio" name="dd-conf" data-dd="conf" value="excluir" ${S.conConf === 'excluir' ? 'checked' : ''}><span>No tocar esa fecha</span></label>
      <label class="dd-check"><input type="radio" name="dd-conf" data-dd="conf" value="ajustar" ${S.conConf === 'ajustar' ? 'checked' : ''}><span>Aplicar solo en los horarios sin conflicto</span></label>
      ${S.tipo === 'bloquear' ? `<label class="dd-check"><input type="checkbox" data-dd="bloqturnos" ${S.bloquearConTurnos ? 'checked' : ''}><span>Bloquear igual donde hay turnos (los turnos <b>se mantienen</b>; solo se impide reservar nuevos)</span></label>` : ''}`;
  }
  return `<div class="dd-card">
    <div class="dd-seg acc" role="group" aria-label="Acción">${tipos.map(([k, t]) => `<button type="button" data-dd="tipo" data-v="${k}" class="${S.tipo === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <p class="dd-ayuda">${AYUDA[S.tipo]}</p>${cuerpo}</div>`;
}

function htmlConsulta(sel) {
  if (!sel.length) return '<div class="dd-vacio" style="margin-top:12px">Elegí uno o más días en el calendario.</div>';
  const muestra = sel.slice(0, 10);
  return `<div style="margin-top:12px">${muestra.map((f) => {
    const inf = infoDia(f); const d = inf.doc;
    return `<div class="dd-det"><h4>${esc(D.fechaLarga(f))}</h4><div class="dd-kv">
      <span>Jornada</span><b>${inf.est.franjas.length ? esc(D.textoFranjas(inf.est.franjas)) + ' · Box 5 reservado' : 'Sin jornada (cerrado)'}</b>
      <span>Bloqueado</span><div>${textoBloqueos(inf.est.bloqueos)}</div>
      <span>Libre</span><div>${inf.est.libres.length ? `${esc(D.textoFranjas(inf.est.libres))} (${D.horasTxt(D.totalMin(inf.est.libres))})` : '—'}</div>
      <span>Turnos</span><div>${inf.turnos.length ? inf.turnos.map((t) => esc(D.rangoTxt(t))).join(', ') : 'Ninguno'}</div>
      ${d && d.actualizadoPor ? `<span>Modificado</span><div>${esc(d.actualizadoPor)}</div>` : ''}</div>
      ${inf.pisa.length ? `<div class="dd-warn">⚠ En el Box 5 hay ${inf.pisa.length} tratamiento(s) que se superponen: ${inf.pisa.map((t) => `${esc(D.rangoTxt(t))} (${esc(t.servicio)})`).join(', ')}. Reprogramalos desde la agenda central.</div>` : ''}
      ${inf.fuera.length ? `<div class="dd-warn">ℹ ${inf.fuera.length} turno(s) fuera de la jornada: ${inf.fuera.map((t) => esc(D.rangoTxt(t))).join(', ')}.</div>` : ''}</div>`;
  }).join('')}${sel.length > muestra.length ? `<p class="dd-ayuda">Y ${sel.length - muestra.length} día(s) más.</p>` : ''}</div>`;
}

function htmlBarra() {
  if (S.tipo === 'consultar') return '';
  const sel = fechasSel(); const errs = errores();
  const listo = sel.length && !errs.length;
  const que = S.porFechaOn ? 'horarios por fecha' : S.preset === 'custom' ? D.textoFranjas(S.franjasComun) : (PRESETS.find(([k]) => k === S.preset) || [])[1];
  return `<div class="dd-barra" role="region" aria-label="Resumen de la operación"><div class="txt">${sel.length ? `<b>${D.TIPOS_OP[S.tipo].verbo}</b> · ${sel.length} día${sel.length === 1 ? '' : 's'} · ${esc(que || '')}${errs.length ? ` · <span style="color:#fca5a5">${esc(errs[0].txt)}</span>` : ''}` : 'Elegí días en el calendario para empezar.'}</div>
    <button type="button" class="dd-btn p" data-dd="previa" ${listo && !S.ocupado ? '' : 'disabled'}>${S.ocupado ? 'Revisando…' : 'Ver vista previa →'}</button></div>`;
}

function htmlHist() {
  if (!activo() && !(S.hist && S.hist.length)) return '';
  const meses = []; for (let i = -3; i <= 2; i++) meses.push(sumarMes(mesDe(hoyF()), i));
  const lista = S.hist;
  return `<div class="dd-card"><div class="dd-h" style="align-items:center;margin-bottom:12px"><h3 style="flex:1">Historial de cambios</h3>
    <select class="dd-in" data-dd="hist-mes" aria-label="Mes del historial">${meses.map((m) => `<option value="${m}" ${m === S.histMes ? 'selected' : ''}>${esc(nombreMes(m))}</option>`).join('')}</select></div>
    ${S.histErr ? `<div class="dd-aviso err">${esc(S.histErr)}</div>` : lista === null ? '<div class="dd-vacio">Cargando…</div>' : !lista.length ? '<div class="dd-vacio">No hay cambios registrados para este mes.</div>' : `<div class="dd-hist">${lista.slice(0, 60).map((h) => {
      const r = h.resumen || {};
      const cuando = h.enISO ? new Date(h.enISO).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      return `<div class="dd-hi${h.deshecha ? ' desh' : ''}"><div class="dd-hi-h"><b>${esc(h.etiqueta || h.tipo)}</b>${h.masiva ? '<span class="dd-chip gris">masiva</span>' : ''}${h.deshecha ? '<span class="dd-chip gris">deshecha</span>' : ''}${h.deshacerDe ? '<span class="dd-chip amb">deshacer</span>' : ''}<span class="dd-esp"></span>
        ${!h.deshecha ? `<button type="button" class="dd-btn mini" data-dd="deshacer" data-g="${esc(h.id)}">↶ Deshacer</button>` : ''}</div>
        <div class="dd-hi-m">${esc(cuando)} · ${esc(h.por || '—')} · ${(h.fechas || []).length} día(s)${r.minutos ? ` · ${D.horasTxt(r.minutos)}` : ''}${h.motivo ? ` · ${esc(D.MOTIVO_TXT[h.motivo] || h.motivo)}` : ''}${h.nota ? ` · «${esc(h.nota)}»` : ''}</div>
        <details><summary>Ver detalle</summary><ul>${(h.cambios || []).slice(0, 40).map((c) => `<li>${esc(D.fechaCorta(c.fecha))}: ${esc(D.textoFranjas(c.antes?.franjas || []))} → <b>${esc(D.textoFranjas(c.despues?.franjas || []))}</b>${(c.despues?.bloqueos || []).length ? ` · bloq. ${esc(D.textoFranjas(c.despues.bloqueos))}` : ''}</li>`).join('')}</ul></details></div>`;
    }).join('')}</div>`}</div>`;
}

async function cargarHist() {
  if (!S.datos) return;
  S.hist = null; S.histErr = ''; pintar();
  try { S.hist = await S.datos.leerHistorial({ mes: S.histMes }); }
  catch (e) { S.hist = []; S.histErr = /permission|insufficient/i.test(e?.code || e?.message || '') ? 'No se puede leer el historial hasta que se publiquen las reglas nuevas.' : 'No se pudo leer el historial.'; }
  pintar();
}

// ── Selección ──────────────────────────────────────────────────────────────
function elegir(lista, sumar = true) {
  const hoy = hoyF();
  lista.filter((f) => f >= hoy).forEach((f) => { if (sumar) { S.sel.add(f); if (S.porFechaOn && !S.porFecha.has(f)) S.porFecha.set(f, franjasPreset(f, S.preset === 'todo' && S.tipo === 'habilitar' ? 'completa' : S.preset)); } else S.sel.delete(f); });
}

function alClick(ev) {
  const b = ev.target.closest('[data-dd]'); if (!b || b.disabled) return;
  const a = b.dataset.dd, g = b.dataset.g, i = Number(b.dataset.i);
  if (a === 'dia') {
    const f = b.dataset.f;
    if (ev.shiftKey && S.ancla) { const [x, y] = [S.ancla, f].sort(); elegir(D.rangoFechas(x, y)); }
    else if (S.sel.has(f)) S.sel.delete(f); else elegir([f]);
    S.ancla = f; pintar(); return;
  }
  if (a === 'mes') { S.mes = sumarMes(S.mes, Number(b.dataset.d)); escucharMes(); pintar(); return; }
  if (a === 'sel-hoy') { S.mes = mesDe(hoyF()); elegir([hoyF()]); S.ancla = hoyF(); escucharMes(); pintar(); return; }
  if (a === 'sel-semana') { elegir(D.semanaDe(S.ancla && mesDe(S.ancla) === S.mes ? S.ancla : (S.mes === mesDe(hoyF()) ? hoyF() : D.diasDelMes(S.mes)[0]))); pintar(); return; }
  if (a === 'sel-habiles') { elegir(D.diasDelMes(S.mes).filter((f) => { const d = D.diaSemana(f); return d >= 1 && d <= 5; })); pintar(); return; }
  if (a === 'sel-mes') { elegir(D.diasDelMes(S.mes)); pintar(); return; }
  if (a === 'sel-limpiar') { S.sel.clear(); pintar(); return; }
  if (a === 'tipo') { S.tipo = b.dataset.v; if (S.tipo === 'habilitar' && S.preset === 'todo') S.preset = 'completa'; pintar(); return; }
  if (a === 'preset') { S.preset = b.dataset.v; if (S.porFechaOn) { S.porFechaOn = false; } pintar(); return; }
  if (a === 'fr-add') {
    const l = g === 'comun' ? S.franjasComun : (S.porFecha.get(g) || []);
    const ult = l[l.length - 1]; const ini = ult ? Math.min(D.aMin(ult.hasta) + 60, D.HORA_MAX - 60) : 9 * 60;
    l.push({ desde: D.aHora(ini), hasta: D.aHora(Math.min(ini + 120, D.HORA_MAX)) });
    if (g !== 'comun') S.porFecha.set(g, l); pintar(); return;
  }
  if (a === 'fr-del') { const l = g === 'comun' ? S.franjasComun : (S.porFecha.get(g) || []); l.splice(i, 1); pintar(); return; }
  if (a === 'pf-copiar') { const base = S.porFecha.get(g) || []; fechasSel().forEach((f) => S.porFecha.set(f, base.map((x) => ({ ...x })))); pintar(); return; }
  if (a === 'pf-quitar') { S.sel.delete(g); pintar(); return; }
  if (a === 'previa') { vistaPrevia(); return; }
  if (a === 'imp-prev') { previaImportacion(); return; }
  if (a === 'deshacer') { deshacer(g); return; }
}
function alCambio(ev) {
  const t = ev.target; const a = t.dataset.dd; if (!a) return;
  if (a === 'fr-desde' || a === 'fr-hasta') {
    const g = t.dataset.g, i = Number(t.dataset.i); const l = g === 'comun' ? S.franjasComun : (S.porFecha.get(g) || []);
    if (l[i]) l[i][a === 'fr-desde' ? 'desde' : 'hasta'] = t.value; pintar(); return;
  }
  if (a === 'porfecha') { S.porFechaOn = t.checked; if (S.porFechaOn) fechasSel().forEach((f) => { if (!S.porFecha.has(f)) S.porFecha.set(f, franjasPreset(f)); }); pintar(); return; }
  if (a === 'motivo') { S.motivo = t.value; pintar(); return; }
  if (a === 'conf') { S.conConf = t.value; return; }
  if (a === 'bloqturnos') { S.bloquearConTurnos = t.checked; return; }
  if (a === 'sel-dow') { if (t.value !== '') elegir(D.delDiaDeSemana(S.mes, Number(t.value))); pintar(); return; }
  if (a === 'hist-mes') { S.histMes = t.value; cargarHist(); return; }
  if (a === 'imp-hasta') { S.importHasta = t.value; return; }
  if (a === 'imp-abiertos') { S.importAbiertos = t.checked; return; }
}
function alInput(ev) { if (ev.target.dataset.dd === 'nota') S.nota = ev.target.value.slice(0, 160); }

// ── Vista previa y confirmación ───────────────────────────────────────────
const aviso = (titulo, texto, tono) => (window.mimarAviso ? window.mimarAviso({ titulo, texto, tono }) : Promise.resolve());
const msgError = (e) => e?.code === 'version' ? e.message : /permission|insufficient/i.test(e?.code || e?.message || '') ? 'Firebase rechazó el cambio: faltan publicar las reglas de seguridad nuevas o tu usuario no tiene permiso.' : (e?.message || 'Error de conexión.');

function describirEstado(est) {
  if (!est.franjas.length) return 'Sin jornada';
  return `Jornada ${D.textoFranjas(est.franjas)}${est.bloqueos.length ? ` · bloqueado ${textoBloqueos(est.bloqueos)}` : ''}`;
}
function htmlPlan(p) {
  const conf = p.conflictos.map((c) => c.tipo === 'box' ? `<li class="r">⚠ Box 5 ocupado ${esc(D.rangoTxt(c.turno))} por un tratamiento (${esc(c.turno.servicio || 'Tratamiento')})</li>` : `<li>⚠ Turno de depilación ${esc(D.rangoTxt(c.turno))}</li>`).join('');
  const est = p.excluida ? '<span class="dd-chip roj">No se aplica</span>' : !p.cambia ? '<span class="dd-chip gris">Sin cambios</span>' : '<span class="dd-chip">Se aplica</span>';
  return `<div class="dd-pv${p.excluida ? ' excl' : !p.cambia ? ' igual' : ''}"><div class="dd-pv-h">${esc(D.fechaLarga(p.fecha))}<span class="dd-esp"></span>${est}</div>
    <div class="dd-ab"><span>Antes</span><div>${describirEstado(p.antes)}</div><span>Después</span><div class="${p.cambia && !p.excluida ? 'nuevo' : ''}">${p.excluida ? describirEstado(p.antes) : describirEstado(p.despues)}</div></div>
    ${conf || (p.avisos || []).length ? `<ul class="dd-cf">${conf}${(p.avisos || []).map((x) => `<li>ℹ ${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
}
function modal({ titulo, sub, cuerpo, si, peligro = false, problemas = [] }) {
  return new Promise((resolve) => {
    const bg = document.createElement('div'); bg.className = 'dd-bg';
    bg.innerHTML = `<div class="dd-modal dd" role="dialog" aria-modal="true" aria-label="${esc(titulo)}"><div class="dd-mh"><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div><button type="button" class="dd-x" data-r="no" aria-label="Cerrar">✕</button></div>
      <div class="dd-mb">${problemas.length ? `<div class="dd-aviso">${problemas.map(esc).join('<br>')}</div>` : ''}${cuerpo}</div>
      <div class="dd-mf"><span class="dd-esp">Nada se guarda hasta que confirmes.</span><button type="button" class="dd-btn" data-r="no">Cancelar</button>${si ? `<button type="button" class="dd-btn ${peligro ? 'peligro' : 'p'}" data-r="si">${esc(si)}</button>` : ''}</div></div>`;
    const cerrar = (v) => { document.removeEventListener('keydown', tecla); bg.remove(); resolve(v); };
    const tecla = (e) => { if (e.key === 'Escape') cerrar(false); };
    bg.addEventListener('click', (e) => { const r = e.target.closest('[data-r]'); if (r) cerrar(r.dataset.r === 'si'); else if (e.target === bg) cerrar(false); });
    document.addEventListener('keydown', tecla);
    document.body.appendChild(bg);
    (bg.querySelector('[data-r="si"]') || bg.querySelector('[data-r="no"]')).focus();
  });
}
function htmlTotales(r) {
  return `<div class="dd-tot"><span class="dd-chip">${r.fechas} día${r.fechas === 1 ? '' : 's'} a modificar</span>${r.minutos ? `<span class="dd-chip gris">${D.horasTxt(r.minutos)}</span>` : ''}${r.conflictos ? `<span class="dd-chip amb">${r.conflictos} conflicto${r.conflictos === 1 ? '' : 's'}</span>` : ''}${r.excluidas ? `<span class="dd-chip roj">${r.excluidas} sin aplicar</span>` : ''}${r.sinCambio ? `<span class="dd-chip gris">${r.sinCambio} sin cambios</span>` : ''}</div>`;
}

async function vistaPrevia() {
  const sel = fechasSel(); if (!sel.length || errores().length || S.ocupado) return;
  S.ocupado = true; pintar();
  let planes;
  try {
    planes = await S.datos.planificarOperacion({ tipo: S.tipo, items: sel.map((f) => ({ fecha: f, franjas: franjasDe(f) })), motivo: S.motivo, nota: S.nota, conConflictos: S.conConf, bloquearConTurnos: S.bloquearConTurnos });
  } catch (e) { S.ocupado = false; pintar(); aviso('No se pudo preparar la vista previa', msgError(e), 'peligro'); return; }
  S.ocupado = false; pintar();
  const r = D.resumen(planes);
  const ok = await modal({ titulo: `Vista previa · ${D.TIPOS_OP[S.tipo].titulo}`, sub: `Revisá cada día antes de confirmar.${S.tipo === 'quitar' ? ' El Box 5 queda libre en esos horarios.' : ''}`, cuerpo: htmlTotales(r) + planes.map(htmlPlan).join(''), si: r.fechas ? `Confirmar ${r.fechas} día${r.fechas === 1 ? '' : 's'}` : '', peligro: S.tipo === 'quitar' });
  if (!ok) return;
  S.ocupado = true; pintar();
  try {
    await S.datos.confirmarPlanes(planes, { tipo: S.tipo, motivo: S.motivo, nota: S.nota });
    S.ocupado = false; S.sel.clear(); S.nota = ''; pintar(); cargarHist();
    aviso('Listo', `Se guardaron los cambios en ${r.fechas} día${r.fechas === 1 ? '' : 's'}. La web ya muestra la disponibilidad nueva.`);
  } catch (e) { S.ocupado = false; pintar(); aviso('No se guardó nada', msgError(e), 'peligro'); }
}

async function deshacer(id) {
  const h = (S.hist || []).find((x) => x.id === id); if (!h || S.ocupado) return;
  S.ocupado = true; pintar();
  let res;
  try { res = await S.datos.planificarDeshacer(h); } catch (e) { S.ocupado = false; pintar(); aviso('No se pudo revisar', msgError(e), 'peligro'); return; }
  S.ocupado = false; pintar();
  if (!res.planes.length) { aviso('No se puede deshacer', res.problemas.join('\n') || 'No hay cambios para deshacer.', 'peligro'); return; }
  const r = D.resumen(res.planes);
  const ok = await modal({ titulo: `Deshacer · ${h.etiqueta || h.tipo}`, sub: 'Cada día vuelve a como estaba antes de esa operación.', problemas: res.problemas, cuerpo: htmlTotales(r) + res.planes.map(htmlPlan).join(''), si: `Deshacer en ${r.fechas} día${r.fechas === 1 ? '' : 's'}` });
  if (!ok) return;
  S.ocupado = true; pintar();
  try { await S.datos.confirmarPlanes(res.planes, { tipo: 'deshacer', etiqueta: `Deshacer: ${h.etiqueta || h.tipo}`, deshacerDe: h.id }); S.ocupado = false; pintar(); cargarHist(); aviso('Listo', 'Se deshizo la operación.'); }
  catch (e) { S.ocupado = false; pintar(); aviso('No se guardó nada', msgError(e), 'peligro'); }
}

// ── Activación: importar el sistema anterior ──────────────────────────────
async function previaImportacion() {
  if (S.ocupado) return;
  const desde = hoyF(); const ultimo = D.diasDelMes(S.importHasta); const hasta = ultimo[ultimo.length - 1];
  const fechas = D.rangoFechas(desde, hasta);
  S.ocupado = true; pintar();
  let planes, turnos;
  try {
    const [ex, tur] = await Promise.all([S.datos.excepcionesAnteriores(desde, hasta), S.datos.turnosDepiRango(desde, hasta)]);
    turnos = tur;
    const cat = new Map();
    const items = fechas.map((f) => {
      const ant = D.estadoAnterior(ex.get(f) || [], tur.get(f) || []);
      let franjas, c;
      if (ant.diaMarcado) { franjas = []; c = 'cerrado'; }
      else if (ant.todoAbierto) { franjas = S.importAbiertos ? D.aTexto(ant.jornada) : []; c = S.importAbiertos ? 'abierto' : 'sinconfig'; }
      else { franjas = D.aTexto(ant.jornada); c = franjas.length ? 'parcial' : 'cerrado'; }
      cat.set(f, c);
      return { fecha: f, franjas };
    });
    planes = await S.datos.planificarOperacion({ tipo: 'habilitar', items: items.filter((x) => x.franjas.length), conConflictos: 'ajustar' });
    const porFecha = new Map(planes.map((p) => [p.fecha, p]));
    planes = fechas.map((f) => porFecha.get(f) || { fecha: f, tipo: 'habilitar', antes: D.estadoDia(S.dias.get(f) || null), despues: D.estadoDia(null), cambia: false, excluida: false, conflictos: [], avisos: [cat.get(f) === 'sinconfig' ? 'No tenía nada cargado: queda cerrado.' : 'Estaba bloqueado: queda cerrado.'].concat((tur.get(f) || []).length ? [`Tiene ${(tur.get(f) || []).length} turno(s): se mantienen.`] : []), franjasAplicadas: [] });
  } catch (e) { S.ocupado = false; pintar(); aviso('No se pudo leer el sistema anterior', msgError(e), 'peligro'); return; }
  S.ocupado = false; pintar();
  const r = D.resumen(planes);
  const nTurnos = [...turnos.values()].reduce((t, l) => t + l.length, 0);
  const ok = await modal({ titulo: 'Activar la gestión de disponibilidad', sub: `Del ${esc(D.fechaCorta(desde))} al ${esc(D.fechaCorta(hasta))}. Los días que no aparecen con jornada quedan cerrados. ${nTurnos} turno(s) ya dados se mantienen y quedan protegidos.`, cuerpo: htmlTotales(r) + planes.map(htmlPlan).join(''), si: 'Activar' });
  if (!ok) return;
  S.ocupado = true; pintar();
  try {
    // 1) Candados de los turnos ya dados (así la web no puede pisarlos).
    const { writeBatch, doc, setDoc, serverTimestamp } = S.F;
    const locks = [];
    turnos.forEach((l, f) => l.forEach((t) => { for (let m = Math.floor(t.ini / 30) * 30, k = 0; m < t.fin; m += 30, k++) locks.push({ id: `dlock_${f}_${D.aHora(m).replace(':', '')}`, data: { fecha: f, hora: D.aHora(m), blocked: true, tipo: k === 0 ? 'reserva' : 'extension', reservaId: t.id, origen: 'activacion', updatedAt: serverTimestamp() } }); }));
    for (let i = 0; i < locks.length; i += 400) { const b = writeBatch(S.db); locks.slice(i, i + 400).forEach((x) => b.set(doc(S.db, COL_EX, x.id), x.data, { merge: true })); await b.commit(); }
    // 2) Jornadas (cada tanda: una transacción + su registro en el historial).
    const aplic = planes.filter((p) => !p.excluida && p.cambia);
    for (let i = 0; i < aplic.length; i += 150) await S.datos.confirmarPlanes(aplic.slice(i, i + 150), { tipo: 'habilitar', etiqueta: 'Activación: importado del sistema anterior' });
    // 3) Desde hoy rige el sistema nuevo.
    await setDoc(doc(S.db, COL_DIAS, ID_CONFIG), { modeloDesde: desde, boxId: D.BOX_DEPI_DEFECTO, activadoEn: serverTimestamp(), activadoPor: (S.opts.usuario && S.opts.usuario()) || null, importadoHasta: hasta }, { merge: true });
    S.ocupado = false; pintar();
    aviso('Gestión activada', 'Desde hoy la web solo ofrece los horarios de la jornada de cada día, y el Box 5 queda reservado en la agenda central.');
  } catch (e) { S.ocupado = false; pintar(); aviso('No se completó la activación', msgError(e) + ' Lo que no se guardó no cambió nada en la web.', 'peligro'); }
}

if (typeof window !== 'undefined') window.montarDisponibilidadDepi = montarDisponibilidadDepi;
