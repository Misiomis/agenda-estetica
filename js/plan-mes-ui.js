// Planificación inteligente de sesiones — pantalla (panel admin).
//
// Todo se abre por encima de la pantalla actual (panel lateral en escritorio,
// hoja inferior en el celular): la Grilla no se recarga ni pierde su fecha.
// La lógica (contar, validar, proponer) vive en /js/plan-mes.js.
//
// Datos (solo administración, ver firestore.rules):
//   planesMensuales/{YYYY-MM}__{dni}   plan del mes de cada paciente
//   planesMensualesHist/{auto}         historial (solo se crea, nunca se edita)
//   reservas/{pm_…}                    turnos creados al completar el mes
//   reservas_slots/pm_{fecha}_{HHMM}_{box}  candados anti doble reserva
// Nunca se envían mensajes desde acá.

import * as PM from './plan-mes.js';
import { normalizarBloqueos, horaAMin, minAHora, normHora } from './duplicar-mes.js';
import { calcularControl } from './control-sesiones.js';
import { resumenPlanificacion } from './planificacion-paciente.js';

const CSS = `
.pm-fondo{position:fixed;inset:0;background:rgba(20,40,30,.32);backdrop-filter:blur(2px);z-index:100400;opacity:0;pointer-events:none;transition:opacity .2s}
.pm-fondo.visible{opacity:1;pointer-events:auto}
.pm-drawer{position:fixed;top:0;right:0;bottom:0;width:min(560px,100vw);z-index:100410;background:var(--bg,#F6F4ED);border-left:1px solid var(--border-strong,#7C8D81);box-shadow:-18px 0 50px rgba(22,61,50,.18);display:flex;flex-direction:column;transform:translateX(102%);transition:transform .24s cubic-bezier(.22,.82,.44,1);color:var(--ink,#20382B)}
.pm-drawer.visible{transform:none}
@media (max-width:760px){.pm-drawer{top:auto;left:0;width:100vw;height:90vh;height:90dvh;border-left:none;border-top:1px solid var(--border-strong,#7C8D81);border-radius:20px 20px 0 0;transform:translateY(102%)}.pm-drawer.visible{transform:none}.pm-drawer .pm-head:before{content:"";position:absolute;top:7px;left:50%;width:44px;height:4px;margin-left:-22px;border-radius:4px;background:var(--border-strong,#7C8D81);opacity:.5}}
@media (prefers-reduced-motion:reduce){.pm-drawer,.pm-fondo{transition:none}}
.pm-head{position:relative;display:flex;gap:10px;align-items:flex-start;padding:18px 18px 12px;background:var(--surface,#fff);border-bottom:1px solid var(--border,#D8DFD7)}
.pm-head-txt{flex:1;min-width:0}
.pm-eyebrow{margin:0;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--sage-ink,#4C6759)}
.pm-titulo{font-family:'Playfair Display',serif;font-size:1.35em;line-height:1.2;margin:2px 0 6px;overflow-wrap:anywhere}
.pm-x{flex:none;width:38px;height:38px;border-radius:12px;border:1px solid var(--border,#D8DFD7);background:var(--surface,#fff);color:var(--ink,#20382B);font-size:18px;cursor:pointer}
.pm-x:hover{background:var(--surface-2,#F1EEE6)}
.pm-x:focus-visible,.pm-btn:focus-visible,.pm-chip-btn:focus-visible,.pm-input:focus-visible,.pm-card-btn:focus-visible{outline:2px solid var(--forest,#2D4A32);outline-offset:2px}
.pm-cuerpo{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:14px 16px 28px;display:flex;flex-direction:column;gap:12px}
.pm-cuerpo>*,.pm-modal-b>*{flex-shrink:0}
.pm-mesbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.pm-mesbar b{font-size:13.5px;min-width:118px;text-align:center}
.pm-card{background:var(--surface,#fff);border:1px solid var(--border,#D8DFD7);border-radius:14px;padding:12px 14px;min-width:0}
.pm-card-t{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-weight:800;font-size:13px;margin:0 0 8px;color:var(--ink,#20382B)}
.pm-card-t small{font-weight:600;color:var(--ink-soft,#526358)}
.pm-muted{color:var(--ink-soft,#526358);font-size:12.5px;line-height:1.45;margin:0}
.pm-txt{font-size:13px;line-height:1.5;margin:0}
.pm-estado{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:800;border:1px solid transparent;white-space:nowrap}
.pm-t-rojo{background:var(--danger-soft,#F8E7E6);color:var(--danger,#AD2E2E);border-color:rgba(173,46,46,.25)}
.pm-t-amarillo{background:var(--warning-soft,#F5EEDA);color:var(--warning,#8A6614);border-color:rgba(138,102,20,.25)}
.pm-t-azul{background:var(--info-soft,#E9EEF5);color:var(--info,#3D5C86);border-color:rgba(61,92,134,.25)}
.pm-t-verde{background:var(--success-soft,#E6EFE8);color:var(--success,#2F6B4F);border-color:rgba(47,107,79,.25)}
.pm-t-gris{background:var(--surface-2,#F1EEE6);color:var(--ink-soft,#526358);border-color:var(--border,#D8DFD7)}
.pm-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.pm-kpis>div{background:var(--surface-2,#F1EEE6);border-radius:12px;padding:8px 6px;text-align:center;min-width:0}
.pm-kpis b{display:block;font-size:19px;line-height:1.1}
.pm-kpis small{display:block;font-size:10.5px;color:var(--ink-soft,#526358);font-weight:700;margin-top:2px}
@media (max-width:420px){.pm-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.pm-desglose th,.pm-desglose td{padding:6px 3px}.pm-desglose th{font-size:9px;letter-spacing:0}.pm-desglose th[scope=row]{font-size:12px!important}}
@media (max-width:760px){.pm-prev thead{display:none}.pm-prev,.pm-prev tbody,.pm-prev tr,.pm-prev td{display:block;width:100%;box-sizing:border-box}.pm-prev tr{position:relative;border:1px solid var(--border,#D8DFD7);border-radius:14px;background:var(--surface,#fff);padding:10px 12px 10px 42px;margin-bottom:10px}.pm-prev td{border:none;padding:3px 0}.pm-prev td:first-child{position:absolute;left:12px;top:12px;width:auto;padding:0}.pm-prev tr.pm-conf td:first-child,.pm-prev tr.pm-fij td:first-child{box-shadow:none}.pm-prev tr.pm-conf{border-color:var(--danger,#AD2E2E)}.pm-prev tr.pm-fij{border-color:var(--gold,#8A6A22)}.pm-prev td[data-l]{display:grid;grid-template-columns:86px minmax(0,1fr);gap:8px;align-items:center}.pm-prev td[data-l]:before{content:attr(data-l);font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft,#526358)}.pm-prev td .pm-input{min-width:0;width:100%}.pm-prev .pm-num{text-align:left}.pm-prev td:last-child{display:flex;gap:6px;padding-top:8px}.pm-prev td:last-child .pm-btn{flex:1}}
.pm-tabla{width:100%;border-collapse:collapse;font-size:12.5px}
.pm-tabla th{text-align:left;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft,#526358);padding:6px 6px;border-bottom:1px solid var(--border,#D8DFD7);white-space:nowrap}
.pm-tabla td{padding:7px 6px;border-bottom:1px solid var(--border,#D8DFD7);vertical-align:top}
.pm-tabla tr:last-child td{border-bottom:none}
.pm-num{text-align:center;font-variant-numeric:tabular-nums}
.pm-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}
.pm-barra{height:8px;border-radius:8px;background:var(--surface-2,#F1EEE6);overflow:hidden;display:flex;margin-top:6px}
.pm-barra span{display:block;height:100%}
.pm-b-real{background:var(--success,#2F6B4F)}.pm-b-ag{background:var(--info,#3D5C86)}
.pm-lista{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.pm-lista li{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12.5px;padding:7px 9px;border-radius:10px;background:var(--surface-2,#F1EEE6)}
.pm-lista li .pm-grow{flex:1;min-width:140px}
.pm-alerta{display:flex;gap:8px;align-items:flex-start;padding:9px 11px;border-radius:12px;font-size:12.8px;line-height:1.45;margin:0}
.pm-alerta+.pm-alerta{margin-top:6px}
.pm-al-err{background:var(--danger-soft,#F8E7E6);color:var(--danger,#AD2E2E)}
.pm-al-adv{background:var(--warning-soft,#F5EEDA);color:var(--warning,#8A6614)}
.pm-al-info{background:var(--info-soft,#E9EEF5);color:var(--info,#3D5C86)}
.pm-al-ok{background:var(--success-soft,#E6EFE8);color:var(--success,#2F6B4F)}
.pm-acciones{display:flex;gap:8px;flex-wrap:wrap}
.pm-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:8px 13px;border-radius:11px;border:1px solid var(--border-strong,#7C8D81);background:var(--surface,#fff);color:var(--ink,#20382B);font:inherit;font-size:12.8px;font-weight:700;cursor:pointer;text-align:center;line-height:1.2}
.pm-btn:hover{background:var(--surface-2,#F1EEE6)}
.pm-btn:disabled{opacity:.5;cursor:not-allowed}
.pm-btn-p{background:var(--forest,#2D4A32);border-color:var(--forest,#2D4A32);color:#fff}
.pm-btn-p:hover{background:var(--forest-deep,#223B28)}
.pm-btn-peligro{color:var(--danger,#AD2E2E);border-color:rgba(173,46,46,.45)}
.pm-btn-mini{min-height:30px;padding:4px 9px;font-size:11.5px;border-radius:9px}
.pm-acc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.pm-acc-grid .pm-btn{justify-content:flex-start;text-align:left}
@media (max-width:380px){.pm-acc-grid{grid-template-columns:1fr}}
.pm-chips{display:flex;gap:6px;flex-wrap:wrap}
.pm-chip{white-space:nowrap;display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:var(--surface-2,#F1EEE6);color:var(--ink,#20382B);border:1px solid var(--border,#D8DFD7)}
.pm-chip-pro{background:var(--danger-soft,#F8E7E6);color:var(--danger,#AD2E2E);border-color:rgba(173,46,46,.25)}
.pm-chip-forz{background:#FFF4DC;color:#7A5300;border-color:rgba(138,106,34,.35)}
.pm-btn-forz{margin-top:6px}.pm-btn-forz[aria-pressed="true"]{background:#FFF4DC;border-color:rgba(138,106,34,.45);color:#7A5300}
.pm-chip-pref{background:var(--success-soft,#E6EFE8);color:var(--success,#2F6B4F);border-color:rgba(47,107,79,.25)}
.pm-chip-perm{background:var(--info-soft,#E9EEF5);color:var(--info,#3D5C86);border-color:rgba(61,92,134,.25)}
.pm-chip-btn{cursor:pointer;font:inherit;font-size:12px;font-weight:700;min-height:32px;padding:4px 11px;border-radius:999px;border:1px solid var(--border-strong,#7C8D81);background:var(--surface,#fff);color:var(--ink,#20382B)}
.pm-chip-btn[aria-pressed="true"]{background:var(--forest,#2D4A32);border-color:var(--forest,#2D4A32);color:#fff}
.pm-modal-bg{position:fixed;inset:0;z-index:100600;background:rgba(20,40,30,.42);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px}
.pm-modal{width:min(760px,100%);max-height:92vh;max-height:92dvh;display:flex;flex-direction:column;background:var(--bg,#F6F4ED);border-radius:18px;border:1px solid var(--border-strong,#7C8D81);box-shadow:0 24px 70px rgba(22,61,50,.28);color:var(--ink,#20382B);overflow:hidden}
.pm-modal.pm-ancho{width:min(1100px,100%)}
.pm-modal.pm-chico{width:min(520px,100%)}
.pm-modal-h{display:flex;align-items:flex-start;gap:10px;padding:16px 18px 12px;background:var(--surface,#fff);border-bottom:1px solid var(--border,#D8DFD7)}
.pm-modal-h h3{margin:0;font-family:'Playfair Display',serif;font-size:1.2em;line-height:1.25;flex:1;min-width:0;overflow-wrap:anywhere}
.pm-modal-b{padding:14px 18px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:12px}
.pm-modal-f{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;padding:12px 18px;background:var(--surface,#fff);border-top:1px solid var(--border,#D8DFD7)}
@media (max-width:760px){.pm-modal-bg{align-items:flex-end;padding:0}.pm-modal,.pm-modal.pm-ancho,.pm-modal.pm-chico{width:100%;max-height:94vh;max-height:94dvh;border-radius:20px 20px 0 0}.pm-modal-f{position:sticky;bottom:0}.pm-modal-f .pm-btn{flex:1 1 auto}}
.pm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end}
.pm-campo{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:var(--ink-soft,#526358);min-width:0}
.pm-input{width:100%;box-sizing:border-box;min-height:38px;padding:7px 10px;border-radius:10px;border:1px solid var(--border-strong,#7C8D81);background:var(--surface,#fff);color:var(--ink,#20382B);font:inherit;font-size:13px}
textarea.pm-input{resize:vertical;min-height:64px}
.pm-fs{border:1px solid var(--border,#D8DFD7);border-radius:14px;padding:10px 12px 12px;margin:0;background:var(--surface,#fff);min-width:0}
.pm-fs legend{padding:0 6px;font-size:12px;font-weight:800;color:var(--ink,#20382B)}
.pm-fila{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px;border-radius:12px;background:var(--surface-2,#F1EEE6);margin-top:8px}
.pm-fila .pm-input{width:auto;flex:1 1 110px}
.pm-dias{display:flex;gap:4px;flex-wrap:wrap}
.pm-dias .pm-chip-btn{min-height:30px;padding:3px 8px;font-size:11.5px}
.pm-seg{display:inline-flex;border:1px solid var(--border-strong,#7C8D81);border-radius:11px;overflow:hidden;max-width:100%;flex-wrap:wrap}
.pm-seg button{font:inherit;font-size:12.5px;font-weight:700;min-height:36px;padding:6px 12px;border:none;background:var(--surface,#fff);color:var(--ink,#20382B);cursor:pointer}
.pm-seg button+button{border-left:1px solid var(--border,#D8DFD7)}
.pm-seg button[aria-pressed="true"]{background:var(--forest,#2D4A32);color:#fff}
.pm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.pm-card-btn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;padding:10px 12px;border-radius:14px;border:1px solid var(--border,#D8DFD7);background:var(--surface,#fff);color:var(--ink,#20382B);font:inherit;cursor:pointer;min-width:0}
.pm-card-btn b{font-size:22px;line-height:1.1}
.pm-card-btn span{font-size:11.5px;font-weight:700;color:var(--ink-soft,#526358);line-height:1.3}
.pm-card-btn[aria-pressed="true"]{border-color:var(--forest,#2D4A32);box-shadow:0 0 0 2px var(--forest,#2D4A32) inset}
.pm-card-btn:hover{background:var(--surface-2,#F1EEE6)}
.pm-prev td .pm-input{min-height:32px;padding:4px 6px;font-size:12px;min-width:92px}
.pm-prev tr.pm-excl td{opacity:.45}
.pm-prev tr.pm-conf td:first-child{box-shadow:3px 0 0 var(--danger,#AD2E2E) inset}
.pm-prev tr.pm-fij td:first-child{box-shadow:3px 0 0 var(--gold,#8A6A22) inset}
.pm-res{display:flex;gap:8px;flex-wrap:wrap}
.pm-mreg{margin:2px 0 12px;padding:9px 11px;border-radius:12px;background:var(--surface-2,#F1EEE6);border:1px solid var(--border,#D8DFD7);font-size:12.3px;line-height:1.45;color:var(--ink,#20382B)}
.pm-mreg b{font-weight:800}
.pm-mreg .pm-link{font:inherit;font-weight:800;color:var(--forest,#2D4A32);background:none;border:none;padding:0;cursor:pointer;text-decoration:underline}
.pm-tarjeta{margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:12px;background:var(--surface-2,#F1EEE6);font-size:12.5px}
.pm-tarjeta .pm-grow{flex:1;min-width:160px}
.pm-vacio{padding:18px;text-align:center;color:var(--ink-soft,#526358);font-size:13px}
.pm-carga{padding:26px;text-align:center;color:var(--ink-soft,#526358);font-size:13px}
.pm-banner{padding:10px 12px;border-radius:12px;background:var(--warning-soft,#F5EEDA);color:var(--warning,#8A6614);font-size:12.5px;line-height:1.45;font-weight:600}
`;

export function initPlanMes(ctx) {
  const { db, F } = ctx;
  const E = ctx.escapeHtml;
  const S = {
    planes: new Map(), cargados: new Set(), faltanReglas: false,
    acuerdos: new Map(), panel: null, enviando: false,
  };
  if (!document.getElementById('pm-css')) { const st = document.createElement('style'); st.id = 'pm-css'; st.textContent = CSS; document.head.appendChild(st); }

  // ── utilidades ───────────────────────────────────────────────────────
  const hoy = () => ctx.hoy();
  const periodoDe = (f) => String(f || hoy()).slice(0, 7);
  const finMes = (p) => { const [y, m] = p.split('-').map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
  const dniLimpio = (d) => String(d || '').replace(/\D/g, '');
  const pac = (dni) => (ctx.pacientes() || []).find((p) => dniLimpio(p.dni) === dniLimpio(dni)) || null;
  const nombreDe = (dni) => { const p = pac(dni); return (p && (p.fullName || p.nombre)) || `DNI ${dni}`; };
  const claveDe = (dni) => ctx.claveDni(dni);
  const esDel = (dni) => { const k = claveDe(dni); return (r) => ctx.claveDe(r) === k; };
  const fCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : '—');
  const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const fDia = (f) => { const d = new Date(f + 'T12:00:00Z').getUTCDay(); return `${DOW[d]} ${fCorta(f)}`; };
  const boxes = (fecha) => ctx.boxes(fecha || hoy());
  const boxNombre = (id, fecha) => { const b = boxes(fecha).find((x) => x.id === id); return b ? b.title : (id || '—'); };
  const $p = (n) => '$ ' + Math.round(n || 0).toLocaleString('es-AR');
  const usuario = () => ctx.usuario() || 'admin';
  const ahoraTxt = () => new Date().toISOString();
  const servicioInfo = (n) => ctx.servicioInfo(n);
  const errTxt = (e) => (e && e.code === 'permission-denied' ? 'Falta publicar las reglas de Firestore del Plan del mes (no se guardó nada).' : `No se pudo completar${e && e.code ? ` (${e.code})` : ''}. No se perdió nada: reintentá.`);
  const bannerReglas = () => (S.faltanReglas ? '<div class="pm-banner" role="status">⚠️ Falta publicar las reglas de Firestore del Plan del mes. Se puede ver todo, pero todavía no se pueden guardar planes.</div>' : '');

  // ── lecturas ─────────────────────────────────────────────────────────
  async function cargarPlanes(periodo, forzar = false) {
    if (S.cargados.has(periodo) && !forzar) return;
    try {
      const snap = await F.getDocs(F.query(F.collection(db, 'planesMensuales'), F.where('periodo', '==', periodo)));
      [...S.planes.keys()].filter((k) => k.startsWith(periodo + '__')).forEach((k) => S.planes.delete(k));
      snap.forEach((d) => S.planes.set(d.id, d.data()));
      S.cargados.add(periodo);
      S.faltanReglas = false;
    } catch (e) {
      if (e && e.code === 'permission-denied') S.faltanReglas = true;
      console.warn('Plan del mes: no se pudieron leer los planes', e);
      S.cargados.add(periodo);
    }
  }
  const planDe = (dni, periodo) => S.planes.get(PM.idPlan(periodo, dniLimpio(dni))) || null;

  async function acuerdosDe(dni) {
    const k = dniLimpio(dni);
    if (S.acuerdos.has(k)) return S.acuerdos.get(k);
    let lista = [];
    try {
      const s = await F.getDocs(F.query(F.collection(db, 'cuentasAcuerdos'), F.where('pacienteId', '==', k)));
      lista = s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => a.estado !== 'anulado');
    } catch (_) { /* sin permiso o sin conexión: el plan sigue sin monto */ }
    S.acuerdos.set(k, lista);
    return lista;
  }
  function acuerdoDelMes(lista, periodo) {
    const vig = (lista || []).filter((a) => (!a.desde || String(a.desde).slice(0, 7) <= periodo) && (!a.hasta || String(a.hasta).slice(0, 7) >= periodo));
    return vig.sort((a, b) => String(b.desde || '').localeCompare(String(a.desde || '')))[0] || null;
  }
  function montoDe(a, periodo) {
    if (!a) return '';
    const cargo = (a.cargos || []).find((c) => c.tipo === 'mes' && c.periodo === periodo);
    if (cargo) return `${$p(cargo.monto)} en ${PM.nombrePeriodo(periodo).toLowerCase()}`;
    if (a.modalidad === 'mensual') return `${$p(a.montoMensual)} por mes`;
    if (a.modalidad === 'sesion') return `${$p(a.valorSesion)} por sesión`;
    return `${$p(a.total)} total`;
  }

  async function reservasRango(desde, hasta) {
    const mapa = new Map();
    (ctx.reservasLocales() || []).forEach((r) => { if (r && r.id && r.fecha >= desde && r.fecha <= hasta) mapa.set(r.id, r); });
    try {
      const s = await F.getDocs(F.query(F.collection(db, 'reservas'), F.where('fecha', '>=', desde), F.where('fecha', '<=', hasta)));
      s.forEach((d) => mapa.set(d.id, { id: d.id, ...d.data() }));
    } catch (e) { console.warn('Plan del mes: se usan las reservas ya cargadas', e); }
    return [...mapa.values()];
  }
  async function reservasDelPaciente(dni) {
    const mapa = new Map();
    const del = esDel(dni);
    (ctx.reservasLocales() || []).forEach((r) => { if (r && r.id && del(r)) mapa.set(r.id, r); });
    try {
      const s = await F.getDocs(F.query(F.collection(db, 'reservas'), F.where('dni', '==', dniLimpio(dni))));
      s.forEach((d) => { const r = { id: d.id, ...d.data() }; if (del(r)) mapa.set(d.id, r); });
    } catch (_) { /* alcanza con las cargadas */ }
    return [...mapa.values()];
  }
  async function bloqueosRango(desde, hasta) {
    const docs = []; const cristina = {};
    try {
      const s = await F.getDocs(F.query(F.collection(db, 'calendarExceptions'), F.where('fecha', '>=', desde), F.where('fecha', '<=', hasta)));
      s.forEach((d) => { const x = d.data() || {}; if (x.tipo === 'viene_cristina') cristina[x.fecha] = { manana: x.manana === true, tarde: x.tarde === true }; else docs.push({ id: d.id, ...x }); });
    } catch (e) { console.warn('Plan del mes: bloqueos', e); }
    const n = normalizarBloqueos(docs);
    return { bloqueos: n.bloqueos, desbloqueos: n.desbloqueos, cristina };
  }

  const ctxControl = (dni, periodo, reservas) => ({ reservas, periodo, esDelPaciente: esDel(dni), yaPaso: ctx.yaPaso, esActiva: ctx.esActiva, servicioInfo, noCuenta: ctx.noCuenta, durDe: ctx.durDe, boxDe: ctx.boxDe });
  function controlDe(dni, periodo, reservas, acuerdo) {
    const plan = planDe(dni, periodo);
    const inc = plan ? PM.compararConAcuerdo(PM.normalizarPlan(plan), acuerdo) : [];
    return PM.controlMes(plan, { ...ctxControl(dni, periodo, reservas), inconsistencias: inc });
  }

  async function registrarHist(dni, periodo, accion, datos = {}) {
    try { await F.addDoc(F.collection(db, 'planesMensualesHist'), { planId: PM.idPlan(periodo, dniLimpio(dni)), dni: dniLimpio(dni), periodo, accion, ...datos, por: usuario(), en: F.serverTimestamp() }); } catch (e) { console.warn('Plan del mes: historial', e); }
  }

  // ── modales ──────────────────────────────────────────────────────────
  function modal({ titulo, cuerpo, pie = '', clase = '', id = 'pm-modal' }) {
    document.getElementById(id)?.remove();
    const bg = document.createElement('div');
    bg.className = 'pm-modal-bg'; bg.id = id;
    bg.innerHTML = `<div class="pm-modal ${clase}" role="dialog" aria-modal="true" aria-labelledby="${id}-t"><div class="pm-modal-h"><h3 id="${id}-t">${titulo}</h3><button type="button" class="pm-x" data-pm-cerrar aria-label="Cerrar">✕</button></div><div class="pm-modal-b">${cuerpo}</div>${pie ? `<div class="pm-modal-f">${pie}</div>` : ''}</div>`;
    document.body.appendChild(bg);
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-pm-cerrar]')) pedirCierre(id); });
    setTimeout(() => bg.querySelector('.pm-x')?.focus({ preventScroll: true }), 40);
    return bg;
  }
  // Antes de cerrar una ventana con cambios sin guardar se pregunta.
  const guardias = {};
  const pedirCierre = async (id) => { const g = guardias[id]; if (g && !(await g())) return; cerrarModal(id); };
  const cerrarModal = (id = 'pm-modal') => { const el = document.getElementById(id); if (el) { el.dispatchEvent(new CustomEvent('pm-cerrado')); el.remove(); } };
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.mdlg-fondo')) return; // primero se cierra el cuadro de confirmación
    const m = [...document.querySelectorAll('.pm-modal-bg')].pop();
    if (m) { e.stopPropagation(); pedirCierre(m.id); return; }
    if (S.panel) { e.stopPropagation(); cerrarPanel(); }
  }, true);

  // ══════════════════════════════════════════════════════════════════════
  // Panel «📊 Plan del mes»
  // ══════════════════════════════════════════════════════════════════════
  function asegurarDrawer() {
    if (document.getElementById('pm-drawer')) return;
    const fondo = document.createElement('div'); fondo.id = 'pm-fondo'; fondo.className = 'pm-fondo';
    fondo.addEventListener('click', () => cerrarPanel());
    const dr = document.createElement('aside'); dr.id = 'pm-drawer'; dr.className = 'pm-drawer'; dr.setAttribute('aria-hidden', 'true'); dr.setAttribute('aria-labelledby', 'pm-nombre');
    dr.innerHTML = '<div class="pm-head"><div class="pm-head-txt"><p class="pm-eyebrow">📊 Plan del mes</p><h2 class="pm-titulo" id="pm-nombre">—</h2><div id="pm-subhead"></div></div><button type="button" class="pm-x" data-pm-cerrar-panel aria-label="Cerrar panel">✕</button></div><div class="pm-cuerpo" id="pm-cuerpo"></div>';
    document.body.appendChild(fondo); document.body.appendChild(dr);
    dr.addEventListener('click', onClickPanel);
    dr.addEventListener('change', onChangePanel);
  }
  async function abrirPanel(dni, { periodo, reservaId } = {}) {
    if (!dni && reservaId) { const r = (ctx.reservasLocales() || []).find((x) => x.id === reservaId); dni = r && r.dni; if (!periodo && r) periodo = periodoDe(r.fecha); }
    dni = dniLimpio(dni);
    if (!dni) { ctx.aviso('Este turno no tiene DNI de paciente: no se puede vincular a un plan.'); return; }
    asegurarDrawer();
    S.panel = { dni, periodo: periodo || periodoDe(ctx.fechaGrilla ? ctx.fechaGrilla() : hoy()), cargando: true };
    document.getElementById('pm-nombre').textContent = nombreDe(dni);
    document.getElementById('pm-subhead').innerHTML = '';
    document.getElementById('pm-cuerpo').innerHTML = '<div class="pm-carga">Cargando plan, turnos y disponibilidad…</div>';
    const dr = document.getElementById('pm-drawer');
    document.getElementById('pm-fondo').classList.add('visible');
    dr.classList.add('visible'); dr.setAttribute('aria-hidden', 'false');
    setTimeout(() => dr.querySelector('[data-pm-cerrar-panel]')?.focus({ preventScroll: true }), 60);
    await refrescarPanel();
  }
  function cerrarPanel() {
    S.panel = null;
    document.getElementById('pm-fondo')?.classList.remove('visible');
    const dr = document.getElementById('pm-drawer');
    if (dr) { dr.classList.remove('visible'); dr.setAttribute('aria-hidden', 'true'); }
  }
  async function refrescarPanel() {
    const P = S.panel; if (!P) return;
    const { dni, periodo } = P;
    await cargarPlanes(periodo);
    const [todas, acuerdos] = await Promise.all([reservasDelPaciente(dni), acuerdosDe(dni)]);
    if (!S.panel || S.panel.dni !== dni || S.panel.periodo !== periodo) return;
    const acuerdo = acuerdoDelMes(acuerdos, periodo);
    const control = controlDe(dni, periodo, todas, acuerdo);
    P.datos = { todas, acuerdo, control };
    pintarPanel();
  }
  function filaCat(c, k) {
    const tot = Math.max(k.contratadas, k.realizadas + k.agendadas) || 1;
    return `<tr><th scope="row" style="text-transform:none;font-size:12.5px;color:inherit">${PM.ETIQUETA_CAT[c]}</th><td class="pm-num"><b>${k.contratadas}</b></td><td class="pm-num">${k.realizadas}</td><td class="pm-num">${k.agendadas}</td><td class="pm-num">${k.pendientes ? `<b style="color:var(--danger)">${k.pendientes}</b>` : 0}</td><td class="pm-num">${k.canceladas}</td><td class="pm-num">${k.revision ? `<b style="color:var(--warning)">${k.revision}</b>` : 0}</td></tr>
      <tr><td colspan="7" style="padding-top:0"><div class="pm-barra" role="img" aria-label="${k.realizadas} realizadas y ${k.agendadas} agendadas de ${k.contratadas}"><span class="pm-b-real" style="width:${(k.realizadas / tot) * 100}%"></span><span class="pm-b-ag" style="width:${(k.agendadas / tot) * 100}%"></span></div></td></tr>`;
  }
  function chipEstado(c) { return `<span class="pm-estado pm-t-${c.tono}">${c.ico} ${E(c.texto)}</span>`; }
  function pintarPanel() {
    const P = S.panel; if (!P || !P.datos) return;
    const { dni, periodo } = P;
    const { todas, acuerdo, control } = P.datos;
    const raw = planDe(dni, periodo);
    const plan = raw ? PM.normalizarPlan(raw) : null;
    const p = pac(dni);
    const h = hoy();
    document.getElementById('pm-subhead').innerHTML = `<div class="pm-mesbar"><button type="button" class="pm-btn pm-btn-mini" data-pm="mes" data-d="-1" aria-label="Mes anterior">◀</button><b>${E(PM.nombrePeriodo(periodo))}</b><button type="button" class="pm-btn pm-btn-mini" data-pm="mes" data-d="1" aria-label="Mes siguiente">▶</button>${chipEstado(control)}</div>`;
    const t = control.totales;
    const v = plan ? PM.validarPlan(plan, { acuerdo }) : null;
    const activas = todas.filter((r) => ctx.esActiva(r) && !ctx.noCuenta(r));
    const ultimas = activas.filter((r) => ctx.yaPaso(r)).sort((a, b) => (b.fecha + normHora(b.hora)).localeCompare(a.fecha + normHora(a.hora))).slice(0, 4);
    const proximas = activas.filter((r) => !ctx.yaPaso(r)).sort((a, b) => (a.fecha + normHora(a.hora)).localeCompare(b.fecha + normHora(b.hora))).slice(0, 5);
    const mesFilas = PM.CATEGORIAS.flatMap((c) => control.por[c].lista.map((x) => ({ ...x, c }))).sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
    const monto = acuerdo && ctx.puedeVerMontos() ? montoDe(acuerdo, periodo) : '';
    const sesAc = PM.sesionesAcuerdo(acuerdo);
    const alertas = [
      ...control.conflictos.map((x) => `<p class="pm-alerta pm-al-adv">🟡 ${E(x.texto)}</p>`),
      ...(v ? v.errores.map((x) => `<p class="pm-alerta pm-al-err">⛔ ${E(x.mensaje)}</p>`) : []),
      ...(v ? v.pendientes.map((x) => `<p class="pm-alerta pm-al-info">📝 ${E(x.mensaje)}</p>`) : []),
      ...(v && plan && plan.tratamientosAConsiderar.length ? [`<p class="pm-alerta pm-al-info">💭 A considerar (no contratado): ${E(plan.tratamientosAConsiderar.join(', '))}. Lo decide la profesional.</p>`] : []),
      ...(ctx.catalogoInconsistencias ? ctx.catalogoInconsistencias().filter((x) => plan && plan.servicios.some((s) => s.servicio === x.servicio)).map((x) => `<p class="pm-alerta pm-al-adv">🧩 ${E(x.texto)} Revisalo en Servicios y boxes.</p>`) : []),
    ];
    const hifuFilas = calcularControl({ reservas: todas, hoy: h, claveDe: ctx.claveDe, nombreDe: () => nombreDe(dni), esRealizada: (r) => ctx.esActiva(r) && ctx.yaPaso(r) });
    const hifu = PM.textoHifu(plan, hifuFilas);
    const horariosHtml = plan && plan.horarios.length ? `<ul class="pm-lista">${plan.horarios.map((x) => `<li><span class="pm-chip ${x.tipo === 'prohibido' ? 'pm-chip-pro' : x.tipo === 'obligatorio' ? 'pm-chip-perm' : x.tipo === 'preferido' ? 'pm-chip-pref' : ''}">${E(PM.TIPOS_HORARIO[x.tipo])}</span><span class="pm-grow">${E(x.dias.map((d) => PM.ETIQUETA_DIA[d].slice(0, 3)).join(', '))} · ${E(x.desde)}–${E(x.hasta)}</span>${x.confirmado ? '' : '<span class="pm-chip">Sin confirmar</span>'}</li>`).join('')}</ul>` : '<p class="pm-muted">Sin horarios en el plan de este mes.</p>';
    const general = p && p.planificacion ? resumenPlanificacion(p.planificacion) : '';
    const dispTxt = (p && (p.disponibilidadTexto || '')) || '';
    const boxesHtml = plan ? `<div class="pm-chips">${plan.boxes.prohibidos.map((b) => `<span class="pm-chip pm-chip-pro">🚫 ${E(boxNombre(b))}</span>`).join('')}${plan.boxes.preferidos.map((b) => `<span class="pm-chip pm-chip-pref">★ ${E(boxNombre(b))}</span>`).join('')}${plan.boxes.permitidos.map((b) => `<span class="pm-chip pm-chip-perm">✓ ${E(boxNombre(b))}</span>`).join('')}${!plan.boxes.prohibidos.length && !plan.boxes.preferidos.length && !plan.boxes.permitidos.length ? '<span class="pm-muted">Sin restricciones de box: se usa lo que permita cada servicio.</span>' : ''}</div>` : '<p class="pm-muted">Sin plan cargado.</p>';
    const sug = P.sugerencia;
    document.getElementById('pm-cuerpo').innerHTML = `
      ${bannerReglas()}
      <div class="pm-card">
        <div class="pm-card-t">Plan de ${E(PM.nombrePeriodo(periodo).toLowerCase())} ${plan ? `<small>${plan.estado === 'confirmado' ? '✓ confirmado' : '✎ borrador'} · modo ${plan.modo === 'automatico' ? 'automático' : 'asistido'}</small>` : ''}</div>
        ${plan ? `<p class="pm-txt">${E(PM.textoResumenControl(control))}</p>` : '<p class="pm-muted">Todavía no tiene plan para este mes. Cargalo con «Editar planificación» (podés importar sus preferencias como borrador).</p>'}
        ${monto ? `<p class="pm-txt" style="margin-top:6px">💳 Monto acordado: <b>${E(monto)}</b> <button type="button" class="pm-btn pm-btn-mini" data-pm="pagos">Ver en Pagos</button></p>` : ''}
        ${sesAc ? `<p class="pm-muted" style="margin-top:4px">Pagos indica ${sesAc.corporal != null ? `${sesAc.corporal} corporales + ${sesAc.facial || 0} faciales` : `${sesAc.total} sesiones`}.</p>` : ''}
        ${plan ? `<div class="pm-kpis" style="margin-top:10px"><div><b>${t.contratadas}</b><small>Contratadas</small></div><div><b>${t.realizadas}</b><small>Realizadas</small></div><div><b>${t.agendadas}</b><small>Agendadas</small></div><div><b style="${t.pendientes ? 'color:var(--danger)' : ''}">${t.pendientes}</b><small>Por agendar</small></div></div>
        ${control.horas.contratadas != null ? `<p class="pm-muted" style="margin-top:8px">⏱ Horas: ${control.horas.contratadas} contratadas · ${control.horas.realizadas} realizadas · ${control.horas.agendadas} agendadas · ${control.horas.pendientes} pendientes</p>` : `<p class="pm-muted" style="margin-top:8px">⏱ ${control.horas.realizadas} h realizadas · ${control.horas.agendadas} h agendadas</p>`}` : ''}
      </div>
      ${plan ? `<div class="pm-card"><div class="pm-card-t">Desglose</div><div class="pm-scroll"><table class="pm-tabla pm-desglose"><thead><tr><th></th><th class="pm-num">Contr.</th><th class="pm-num">Realiz.</th><th class="pm-num">Agend.</th><th class="pm-num">Faltan</th><th class="pm-num">Cancel.</th><th class="pm-num">Revisar</th></tr></thead><tbody>${PM.CATEGORIAS.filter((c) => control.por[c].contratadas || control.por[c].lista.length).map((c) => filaCat(c, control.por[c])).join('') || '<tr><td colspan="7" class="pm-muted">Sin sesiones.</td></tr>'}</tbody></table></div></div>` : ''}
      <div class="pm-card"><div class="pm-card-t">Acciones</div>
        <div class="pm-acc-grid">
          <button type="button" class="pm-btn pm-btn-p" data-pm="agendar">＋ Agendar sesión</button>
          <button type="button" class="pm-btn" data-pm="completar" ${plan && t.pendientes ? '' : 'disabled'}>＋ Completar pendientes</button>
          <button type="button" class="pm-btn" data-pm="automatizar" ${plan ? '' : 'disabled'}>＋ ${plan && plan.modo === 'automatico' ? 'Pasar a modo asistido' : 'Automatizar mes'}</button>
          <button type="button" class="pm-btn" data-pm="editar">＋ Editar planificación</button>
          <button type="button" class="pm-btn" data-pm="mejor" ${plan && t.pendientes ? '' : 'disabled'}>＋ Buscar mejor horario</button>
          <button type="button" class="pm-btn" data-pm="historial">＋ Ver historial</button>
          <button type="button" class="pm-btn" data-pm="ficha">＋ Abrir Ficha 360°</button>
          ${plan ? `<button type="button" class="pm-btn" data-pm="copiar">＋ Copiar al mes siguiente</button>` : ''}
        </div>
        ${sug ? `<div style="margin-top:10px">${sug}</div>` : ''}
      </div>
      ${alertas.length ? `<div class="pm-card"><div class="pm-card-t">Alertas</div>${alertas.join('')}</div>` : ''}
      <div class="pm-card"><div class="pm-card-t">Sesiones de ${E(PM.nombrePeriodo(periodo).toLowerCase())}</div>${mesFilas.length ? `<ul class="pm-lista">${mesFilas.map((x) => `<li><span class="pm-grow"><b>${E(fDia(x.fecha))} ${E(x.hora)}</b> · ${E(x.servicio)} · ${E(boxNombre(x.boxId, x.fecha))}${x.adicional ? ' · <span class="pm-chip">Adicional autorizada</span>' : ''}</span><span class="pm-chip ${x.estado === 'cancelada' ? 'pm-chip-pro' : x.estado === 'realizada' ? 'pm-chip-pref' : x.estado === 'revision' ? '' : 'pm-chip-perm'}">${E({ cancelada: 'Cancelada', realizada: 'Realizada', agendada: 'Agendada', revision: '🟡 No asistió · revisar', ausente_recuperada: 'No asistió · cupo recuperado' }[x.estado] || x.estado)}</span>${x.estado === 'realizada' ? `<button type="button" class="pm-btn pm-btn-mini" data-pm="asist" data-id="${E(x.id)}" data-v="ausente">No asistió</button>` : ''}${x.estado === 'revision' ? `<button type="button" class="pm-btn pm-btn-mini" data-pm="asist" data-id="${E(x.id)}" data-v="ausente_recupera">Recuperar cupo</button><button type="button" class="pm-btn pm-btn-mini" data-pm="asist" data-id="${E(x.id)}" data-v="ausente_cuenta">Cuenta igual</button>` : ''}</li>`).join('')}</ul>` : '<p class="pm-muted">No hay turnos en este mes.</p>'}</div>
      <div class="pm-card"><div class="pm-card-t">Últimas sesiones</div>${ultimas.length ? `<ul class="pm-lista">${ultimas.map((r) => `<li><span class="pm-grow">${E(fDia(r.fecha))} · ${E(r.servicio || '—')} · ${E(boxNombre(ctx.boxDe(r), r.fecha))}</span></li>`).join('')}</ul>` : '<p class="pm-muted">Sin sesiones realizadas.</p>'}</div>
      <div class="pm-card"><div class="pm-card-t">Próximos turnos</div>${proximas.length ? `<ul class="pm-lista">${proximas.map((r) => `<li><span class="pm-grow"><b>${E(fDia(r.fecha))} ${E(normHora(r.hora))}</b> · ${E(r.servicio || '—')} · ${E(boxNombre(ctx.boxDe(r), r.fecha))}</span><button type="button" class="pm-btn pm-btn-mini" data-pm="ir" data-f="${E(r.fecha)}">Ver en Grilla</button></li>`).join('')}</ul>` : '<p class="pm-alerta pm-al-adv">Sin turnos futuros agendados.</p>'}</div>
      <div class="pm-card"><div class="pm-card-t">Disponibilidad</div>${horariosHtml}${general ? `<p class="pm-muted" style="margin-top:8px">Planificación general: ${E(general)}</p>` : ''}${dispTxt ? `<p class="pm-muted" style="margin-top:4px">Nota: ${E(dispTxt)}</p>` : ''}${plan && plan.ausencias.length ? `<p class="pm-muted" style="margin-top:4px">Ausencias: ${plan.ausencias.map((a) => `${fCorta(a.desde)}–${fCorta(a.hasta)}${a.nota ? ` (${E(a.nota)})` : ''}`).join(' · ')}</p>` : ''}${plan && plan.observaciones ? `<p class="pm-muted" style="margin-top:4px">Observaciones: ${E(plan.observaciones)}</p>` : ''}</div>
      <div class="pm-card"><div class="pm-card-t">Boxes</div>${boxesHtml}</div>
      <div class="pm-card"><div class="pm-card-t">HIFU / Crio</div>${hifu.requiere ? `<p class="pm-txt"><b>${E(hifu.requiere)}</b>${hifu.detalle ? ` · ${E(hifu.detalle)}` : ''}</p>` : ''}${hifu.lineas.length ? `<ul class="pm-lista" style="margin-top:6px">${hifu.lineas.map((l) => `<li>${E(l)}</li>`).join('')}</ul>` : '<p class="pm-muted">Sin sesiones de HIFU corporal ni Crio registradas.</p>'}<p class="pm-muted" style="margin-top:6px">Cumplir el plazo solo habilita la revisión profesional (mismas reglas que Control de sesiones).</p></div>`;
  }

  async function onClickPanel(e) {
    if (e.target.closest('[data-pm-cerrar-panel]')) { cerrarPanel(); return; }
    const b = e.target.closest('[data-pm]'); if (!b || !S.panel) return;
    const P = S.panel; const acc = b.dataset.pm;
    if (acc === 'mes') { P.periodo = Number(b.dataset.d) > 0 ? PM.periodoSiguiente(P.periodo) : PM.periodoAnterior(P.periodo); P.sugerencia = ''; document.getElementById('pm-cuerpo').innerHTML = '<div class="pm-carga">Cargando…</div>'; await refrescarPanel(); return; }
    if (acc === 'pagos') { ctx.abrirPagos(P.dni); return; }
    if (acc === 'ficha') { cerrarPanel(); ctx.abrirFicha360(claveDe(P.dni)); return; }
    if (acc === 'editar') { abrirEditor(P.dni, P.periodo); return; }
    if (acc === 'historial') { verHistorial(P.dni); return; }
    if (acc === 'ir') { cerrarPanel(); ctx.irAGrilla(b.dataset.f); return; }
    if (acc === 'copiar') { copiarMes(P.dni, P.periodo); return; }
    if (acc === 'completar') { cerrarPanel(); abrirCompletar({ periodo: P.periodo, dnis: [P.dni] }); return; }
    if (acc === 'automatizar') { automatizar(P.dni, P.periodo); return; }
    if (acc === 'asist') { marcarAsistencia(b.dataset.id, b.dataset.v); return; }
    if (acc === 'mejor' || acc === 'agendar') {
      b.disabled = true;
      try {
        const r = await proponer({ periodo: P.periodo, dnis: [P.dni] });
        const ops = r.propuestas.filter((x) => x.dni === P.dni);
        if (acc === 'agendar') {
          const o = ops[0];
          cerrarPanel();
          if (o) ctx.registrarEn({ fecha: o.fecha, hora: o.hora, boxId: o.boxId, dni: P.dni, servicio: o.servicio });
          else ctx.registrarEn({ fecha: ctx.fechaGrilla ? ctx.fechaGrilla() : hoy(), hora: null, boxId: null, dni: P.dni });
          return;
        }
        const lista = ops.slice(0, 1).flatMap((o) => [o, ...o.alternativas.map((a) => ({ ...o, ...a }))]).slice(0, 6);
        P.sugerencia = lista.length
          ? `<p class="pm-muted" style="margin-bottom:6px">Mejores horarios libres según su plan (${E(PM.ETIQUETA_CAT[ops[0].categoria].toLowerCase())}):</p><ul class="pm-lista">${lista.map((o) => `<li><span class="pm-grow"><b>${E(fDia(o.fecha))} ${E(o.hora)}</b> · ${E(boxNombre(o.boxId, o.fecha))} · ${E(o.servicio)}</span><button type="button" class="pm-btn pm-btn-mini pm-btn-p" data-pm="usar" data-f="${E(o.fecha)}" data-h="${E(o.hora)}" data-b="${E(o.boxId)}" data-s="${E(o.servicio)}">Agendar acá</button></li>`).join('')}</ul>`
          : `<p class="pm-alerta pm-al-adv">${E(r.noUbicadas.find((x) => x.dni === P.dni)?.motivo || r.omitidas.find((x) => x.dni === P.dni)?.motivo || 'No hay horarios compatibles en lo que queda del mes.')}</p>`;
        pintarPanel();
      } finally { b.disabled = false; }
      return;
    }
    if (acc === 'usar') { cerrarPanel(); ctx.registrarEn({ fecha: b.dataset.f, hora: b.dataset.h, boxId: b.dataset.b, dni: P.dni, servicio: b.dataset.s }); }
  }
  function onChangePanel() { /* reservado */ }

  async function marcarAsistencia(id, valor) {
    const P = S.panel; if (!P) return;
    const textos = { ausente: '¿Marcar que no asistió? La sesión pasa a «pendiente de revisión» y deja de contar como realizada.', ausente_recupera: 'La sesión no cuenta y el cupo vuelve a quedar disponible para agendar.', ausente_cuenta: 'La sesión cuenta como realizada aunque no asistió (p. ej. no avisó).' };
    if (!(await ctx.confirmar({ titulo: 'Asistencia', texto: textos[valor], si: 'Confirmar', no: 'Volver' }))) return;
    try {
      await F.updateDoc(F.doc(db, 'reservas', id), { asistencia: valor, asistenciaPor: usuario(), asistenciaAt: F.serverTimestamp() });
      const loc = (ctx.reservasLocales() || []).find((r) => r.id === id); if (loc) loc.asistencia = valor;
      const r = P.datos.todas.find((x) => x.id === id); if (r) r.asistencia = valor;
      await registrarHist(P.dni, P.periodo, 'asistencia', { reservaId: id, valor });
      ctx.aviso('✓ Asistencia registrada');
      await refrescarPanel();
    } catch (e) { ctx.aviso(errTxt(e)); }
  }

  async function guardarPlan(dni, periodo, plan, accion, antes) {
    const id = PM.idPlan(periodo, dniLimpio(dni));
    const datos = { ...PM.normalizarPlan(plan, periodo, dniLimpio(dni)), periodo, dni: dniLimpio(dni), actualizadoPor: usuario(), actualizadoAt: F.serverTimestamp(), ...(antes ? { creadoPor: antes.creadoPor || usuario() } : { creadoPor: usuario(), creadoAt: F.serverTimestamp() }) };
    if (antes && antes.creadoAt) datos.creadoAt = antes.creadoAt;
    const b = F.writeBatch(db);
    b.set(F.doc(db, 'planesMensuales', id), datos);
    b.set(F.doc(F.collection(db, 'planesMensualesHist')), { planId: id, dni: dniLimpio(dni), periodo, accion, antes: antes ? PM.normalizarPlan(antes) : null, despues: PM.normalizarPlan(plan), por: usuario(), en: F.serverTimestamp() });
    await b.commit();
    S.planes.set(id, { ...datos, actualizadoAt: null, creadoAt: datos.creadoAt || null });
    S.faltanReglas = false;
  }

  async function copiarMes(dni, periodo) {
    const destino = PM.periodoSiguiente(periodo);
    await cargarPlanes(destino);
    const existe = planDe(dni, destino);
    if (existe && !(await ctx.confirmar({ titulo: `Ya hay un plan en ${PM.nombrePeriodo(destino)}`, texto: '¿Reemplazarlo por una copia de este mes? El plan actual de ese mes queda en el historial.', si: 'Reemplazar', no: 'Cancelar', tono: 'peligro' }))) return;
    try {
      await guardarPlan(dni, destino, PM.copiarAlMes(planDe(dni, periodo), destino), 'copia_mes_siguiente', existe);
      ctx.aviso(`✓ Copiado a ${PM.nombrePeriodo(destino)} como borrador (este mes no cambió).`);
    } catch (e) { ctx.aviso(errTxt(e)); }
  }

  async function automatizar(dni, periodo) {
    const raw = planDe(dni, periodo); if (!raw) return;
    const plan = PM.normalizarPlan(raw);
    if (plan.modo === 'automatico') {
      try { await guardarPlan(dni, periodo, { ...plan, modo: 'asistido', autorizacionAutomatica: null }, 'modo_asistido', raw); ctx.aviso('Modo asistido: cada propuesta se revisa antes de guardar.'); await refrescarPanel(); } catch (e) { ctx.aviso(errTxt(e)); }
      return;
    }
    const v = PM.validarPlan(plan, { acuerdo: S.panel && S.panel.datos ? S.panel.datos.acuerdo : null });
    if (!v.aptoAutomatizar) {
      modal({ id: 'pm-modal', clase: 'pm-chico', titulo: 'Todavía no se puede automatizar', cuerpo: `<p class="pm-txt">Para automatizar, el plan tiene que estar <b>confirmado</b> y completo:</p>${[...v.errores, ...v.pendientes].map((x) => `<p class="pm-alerta pm-al-info">📝 ${E(x.mensaje)}</p>`).join('')}${v.inconsistencias.map((x) => `<p class="pm-alerta pm-al-adv">🟡 ${E(x.texto)}</p>`).join('')}${plan.estado !== 'confirmado' ? '<p class="pm-alerta pm-al-info">📝 Está en borrador: confirmalo en «Editar planificación».</p>' : ''}`, pie: '<button type="button" class="pm-btn" data-pm-cerrar>Entendido</button><button type="button" class="pm-btn pm-btn-p" id="pm-ir-editar">Editar planificación</button>' });
      document.getElementById('pm-ir-editar').onclick = () => { cerrarModal(); abrirEditor(dni, periodo); };
      return;
    }
    if (!(await ctx.confirmar({ titulo: `Automatizar ${PM.nombrePeriodo(periodo)}`, texto: `Autorizás que, para ${nombreDe(dni)}, «Completar pendientes» guarde directamente los horarios compatibles (siempre revalidados y sin enviar mensajes). Queda registrado con tu usuario.`, si: 'Autorizar', no: 'Cancelar' }))) return;
    try { await guardarPlan(dni, periodo, { ...plan, modo: 'automatico', autorizacionAutomatica: { por: usuario(), en: ahoraTxt() } }, 'modo_automatico', raw); ctx.aviso('✓ Modo automático autorizado para este mes.'); await refrescarPanel(); } catch (e) { ctx.aviso(errTxt(e)); }
  }

  async function verHistorial(dni) {
    const m = modal({ titulo: `Historial del plan · ${E(nombreDe(dni))}`, cuerpo: '<div class="pm-carga">Cargando…</div>', pie: '<button type="button" class="pm-btn" data-pm-cerrar>Cerrar</button>' });
    let filas = [];
    try {
      const s = await F.getDocs(F.query(F.collection(db, 'planesMensualesHist'), F.where('dni', '==', dniLimpio(dni))));
      filas = s.docs.map((d) => d.data()).sort((a, b) => ((b.en && b.en.seconds) || 0) - ((a.en && a.en.seconds) || 0));
    } catch (e) { m.querySelector('.pm-modal-b').innerHTML = `<p class="pm-alerta pm-al-err">${E(errTxt(e))}</p>`; return; }
    const ACC = { guardar: 'Plan guardado', confirmar: 'Plan confirmado', copia_mes_siguiente: 'Copiado desde el mes anterior', modo_automatico: 'Modo automático autorizado', modo_asistido: 'Vuelta a modo asistido', reservas_creadas: 'Turnos creados según el plan', asistencia: 'Asistencia corregida', importar: 'Importado desde preferencias' };
    const fecha = (x) => (x.en && x.en.seconds ? new Date(x.en.seconds * 1000).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
    const det = (x) => {
      if (x.accion === 'reservas_creadas') return `${(x.reservas || []).length} turno(s): ${(x.reservas || []).slice(0, 6).map((r) => `${fCorta(r.fecha)} ${r.hora}`).join(', ')}`;
      if (x.accion === 'asistencia') return `Turno ${E(x.reservaId || '')}: ${E(x.valor || '')}`;
      if (x.antes && x.despues) { const a = x.antes.sesiones || {}, d = x.despues.sesiones || {}; const c = []; ['corporal', 'facial', 'otros'].forEach((k) => { if ((a[k] || 0) !== (d[k] || 0)) c.push(`${k}: ${a[k] || 0} → ${d[k] || 0}`); }); if (x.antes.estado !== x.despues.estado) c.push(`estado: ${x.antes.estado} → ${x.despues.estado}`); return c.join(' · ') || 'Cambios de horarios, boxes u observaciones'; }
      return x.despues ? `${PM.totalSesiones(PM.normalizarPlan(x.despues))} sesiones` : '';
    };
    m.querySelector('.pm-modal-b').innerHTML = filas.length ? `<div class="pm-scroll"><table class="pm-tabla"><thead><tr><th>Fecha</th><th>Mes</th><th>Qué pasó</th><th>Detalle</th><th>Usuario</th></tr></thead><tbody>${filas.map((x) => `<tr><td>${E(fecha(x))}</td><td>${E(PM.nombrePeriodo(x.periodo))}</td><td>${E(ACC[x.accion] || x.accion)}</td><td>${det(x)}</td><td>${E(x.por || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="pm-vacio">Todavía no hay cambios registrados.</p>';
  }

  // ══════════════════════════════════════════════════════════════════════
  // Editor del plan del mes
  // ══════════════════════════════════════════════════════════════════════
  let ED = null;
  async function abrirEditor(dni, periodo) {
    dni = dniLimpio(dni);
    periodo = periodo || periodoDe();
    await cargarPlanes(periodo);
    const raw = planDe(dni, periodo);
    const acuerdo = acuerdoDelMes(await acuerdosDe(dni), periodo);
    ED = { dni, periodo, raw, acuerdo, plan: raw ? PM.normalizarPlan(raw) : PM.planVacio(periodo, dni), sucio: false, guardando: false };
    modal({ id: 'pm-editor', clase: 'pm-ancho', titulo: `Planificación de ${E(PM.nombrePeriodo(periodo).toLowerCase())} · ${E(nombreDe(dni))}`, cuerpo: '', pie: '' });
    const bg = document.getElementById('pm-editor');
    guardias['pm-editor'] = async () => {
      if (ED && ED.guardando) return false;
      if (ED && ED.sucio && !(await ctx.confirmar({ titulo: 'Cambios sin guardar', texto: '¿Descartar los cambios del plan?', si: 'Descartar', no: 'Seguir editando' }))) return false;
      ED = null; return true;
    };
    bg.addEventListener('click', onClickEditor);
    bg.addEventListener('input', onInputEditor);
    bg.addEventListener('change', onInputEditor);
    pintarEditor();
  }
  const servLista = () => (ctx.serviciosLista ? ctx.serviciosLista() : []);
  function pintarEditor(foco) {
    const bg = document.getElementById('pm-editor'); if (!bg || !ED) return;
    const p = ED.plan;
    const v = PM.validarPlan(p, { acuerdo: ED.acuerdo });
    const fecha = `${ED.periodo}-15`;
    const bxs = boxes(fecha);
    const sesAc = PM.sesionesAcuerdo(ED.acuerdo);
    const estadoBox = (id) => (p.boxes.prohibidos.includes(id) ? 'prohibido' : p.boxes.preferidos.includes(id) ? 'preferido' : p.boxes.permitidos.includes(id) ? 'permitido' : '');
    const servSel = (cat) => { const s = PM.servicioDe(p, cat) || { servicio: '', duracion: '' }; return `<label class="pm-campo">Servicio ${E(PM.ETIQUETA_CAT[cat].toLowerCase())}<select class="pm-input" data-ed="serv" data-cat="${cat}"><option value="">— Elegí —</option>${servLista().map((n) => `<option value="${E(n)}" ${n === s.servicio ? 'selected' : ''}>${E(n)}</option>`).join('')}${s.servicio && !servLista().includes(s.servicio) ? `<option selected value="${E(s.servicio)}">${E(s.servicio)}</option>` : ''}</select></label><label class="pm-campo">Duración (min)<input class="pm-input" type="number" min="5" step="5" inputmode="numeric" data-ed="dur" data-cat="${cat}" value="${E(s.duracion || '')}"></label>`; };
    const inv = (n) => (n == null ? '' : n);
    bg.querySelector('.pm-modal-b').innerHTML = `
      ${bannerReglas()}
      <div class="pm-acciones" style="align-items:center">
        <div class="pm-seg" role="group" aria-label="Estado del plan"><button type="button" data-ed="estado" data-v="borrador" aria-pressed="${p.estado === 'borrador'}">✎ Borrador</button><button type="button" data-ed="estado" data-v="confirmado" aria-pressed="${p.estado === 'confirmado'}">✓ Confirmado</button></div>
        <span class="pm-muted">El borrador se puede guardar incompleto; solo un plan confirmado y completo se puede automatizar.</span>
      </div>
      ${!ED.raw ? `<div class="pm-alerta pm-al-info">💡 ¿Ya tiene preferencias cargadas en su ficha? <button type="button" class="pm-btn pm-btn-mini" data-ed="importar" style="margin-left:6px">Importar como borrador</button></div>` : ''}
      <fieldset class="pm-fs"><legend>Sesiones contratadas en el mes</legend>
        <div class="pm-grid">
          <label class="pm-campo">Corporales<input class="pm-input" type="number" min="0" step="1" inputmode="numeric" data-ed="ses" data-cat="corporal" value="${p.sesiones.corporal}"></label>
          <label class="pm-campo">Faciales<input class="pm-input" type="number" min="0" step="1" inputmode="numeric" data-ed="ses" data-cat="facial" value="${p.sesiones.facial}"></label>
          <label class="pm-campo">Otros<input class="pm-input" type="number" min="0" step="1" inputmode="numeric" data-ed="ses" data-cat="otros" value="${p.sesiones.otros}"></label>
          <label class="pm-campo">Sesiones dobles (mismo día)<input class="pm-input" type="number" min="0" step="1" inputmode="numeric" data-ed="num" data-k="sesionesDobles" value="${p.sesionesDobles}"></label>
          <label class="pm-campo">Horas contratadas (opcional)<input class="pm-input" type="number" min="0" step="0.5" inputmode="decimal" data-ed="num" data-k="horasContratadas" value="${inv(p.horasContratadas)}"></label>
        </div>
        <p class="pm-muted" style="margin-top:8px">Total: <b>${PM.totalSesiones(p)}</b> sesiones${p.sesionesDobles ? ` en <b>${PM.visitasPrevistas(p)}</b> visitas` : ''}.${sesAc ? ` Pagos: <b>${sesAc.corporal != null ? `${sesAc.corporal} corporales + ${sesAc.facial || 0} faciales` : `${sesAc.total} sesiones`}</b> <button type="button" class="pm-btn pm-btn-mini" data-ed="usarPagos" ${sesAc.corporal == null ? 'disabled' : ''}>Usar cantidades de Pagos</button>` : ' Sin acuerdo en Pagos para este mes.'}${ED.acuerdo && ctx.puedeVerMontos() ? ` · Monto: <b>${E(montoDe(ED.acuerdo, ED.periodo))}</b> (se edita en Pagos)` : ''}</p>
      </fieldset>
      <fieldset class="pm-fs"><legend>Servicios, duración y frecuencia</legend>
        <div class="pm-grid">${PM.CATEGORIAS.filter((c) => p.sesiones[c] || PM.servicioDe(p, c)).map(servSel).join('') || '<p class="pm-muted">Cargá primero cuántas sesiones tiene.</p>'}</div>
        <div class="pm-grid" style="margin-top:10px">
          <label class="pm-campo">Máximo por semana<input class="pm-input" type="number" min="1" step="1" inputmode="numeric" data-ed="num" data-k="frecuenciaSemanal" value="${inv(p.frecuenciaSemanal)}" placeholder="Sin límite"></label>
          <label class="pm-campo">Separación mínima (días)<input class="pm-input" type="number" min="0" step="1" inputmode="numeric" data-ed="num" data-k="separacionMinDias" value="${inv(p.separacionMinDias)}" placeholder="Sin mínimo"></label>
          <label class="pm-campo">Profesional<input class="pm-input" type="text" maxlength="80" data-ed="txt" data-k="profesional" value="${E(p.profesional)}"></label>
        </div>
        <p class="pm-muted" style="margin-top:6px">Los faciales siempre se separan ${PM.FACIAL_MIN_DIAS} días como mínimo.</p>
      </fieldset>
      <fieldset class="pm-fs"><legend>Boxes</legend>
        <div class="pm-grid">${bxs.map((b) => `<label class="pm-campo">${E(b.title)} <small style="font-weight:600">${E(b.sub || '')}</small><select class="pm-input" data-ed="box" data-id="${E(b.id)}"><option value="" ${estadoBox(b.id) === '' ? 'selected' : ''}>Según el servicio</option><option value="permitido" ${estadoBox(b.id) === 'permitido' ? 'selected' : ''}>✓ Permitido</option><option value="preferido" ${estadoBox(b.id) === 'preferido' ? 'selected' : ''}>★ Preferido</option><option value="prohibido" ${estadoBox(b.id) === 'prohibido' ? 'selected' : ''}>🚫 Prohibido</option></select></label>`).join('')}</div>
        <p class="pm-muted" style="margin-top:6px">Si marcás algún box como «permitido», solo se usan esos. La prohibición siempre gana sobre la preferencia.</p>
      </fieldset>
      <fieldset class="pm-fs"><legend>Días y horarios</legend>
        ${p.horarios.map((h, i) => `<div class="pm-fila"><div class="pm-dias" role="group" aria-label="Días del horario ${i + 1}">${PM.DIAS.map((d) => `<button type="button" class="pm-chip-btn" data-ed="dia" data-i="${i}" data-d="${d}" aria-pressed="${h.dias.includes(d)}">${PM.ETIQUETA_DIA[d].slice(0, 3)}</button>`).join('')}</div><input class="pm-input" type="time" step="900" data-ed="hor" data-i="${i}" data-k="desde" value="${E(h.desde)}" aria-label="Desde"><input class="pm-input" type="time" step="900" data-ed="hor" data-i="${i}" data-k="hasta" value="${E(h.hasta)}" aria-label="Hasta"><select class="pm-input" data-ed="hor" data-i="${i}" data-k="tipo" aria-label="Tipo de horario">${Object.entries(PM.TIPOS_HORARIO).map(([k, t]) => `<option value="${k}" ${h.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select>${h.confirmado ? '' : `<button type="button" class="pm-btn pm-btn-mini pm-btn-p" data-ed="confHor" data-i="${i}" title="Viene de una preferencia histórica">Confirmar</button>`}<button type="button" class="pm-btn pm-btn-mini pm-btn-peligro" data-ed="delHor" data-i="${i}" aria-label="Quitar horario ${i + 1}">Quitar</button></div>`).join('') || '<p class="pm-muted">Sin horarios. Agregá al menos uno para poder completar el mes.</p>'}
        <div class="pm-acciones" style="margin-top:8px"><button type="button" class="pm-btn pm-btn-mini" data-ed="addHor">＋ Agregar horario</button></div>
        <p class="pm-muted" style="margin-top:6px"><b>Obligatorio</b>: solo se agenda ahí. <b>Preferido</b>/<b>Alternativo</b>: se intenta primero el preferido. <b>Prohibido</b>: nunca se agenda.</p>
      </fieldset>
      <fieldset class="pm-fs"><legend>Ausencias del mes</legend>
        ${p.ausencias.map((a, i) => `<div class="pm-fila"><input class="pm-input" type="date" data-ed="aus" data-i="${i}" data-k="desde" value="${E(a.desde)}" aria-label="Desde"><input class="pm-input" type="date" data-ed="aus" data-i="${i}" data-k="hasta" value="${E(a.hasta)}" aria-label="Hasta"><input class="pm-input" type="text" maxlength="120" data-ed="aus" data-i="${i}" data-k="nota" value="${E(a.nota)}" placeholder="Motivo (opcional)" aria-label="Motivo"><button type="button" class="pm-btn pm-btn-mini pm-btn-peligro" data-ed="delAus" data-i="${i}">Quitar</button></div>`).join('')}
        <div class="pm-acciones" style="margin-top:8px"><button type="button" class="pm-btn pm-btn-mini" data-ed="addAus">＋ Agregar ausencia</button></div>
      </fieldset>
      <fieldset class="pm-fs"><legend>HIFU / Crio</legend>
        <div class="pm-grid">
          <label class="pm-campo">¿Requiere HIFU?<select class="pm-input" data-ed="hifu" data-k="requiere"><option value="no" ${p.hifu.requiere === 'no' ? 'selected' : ''}>No</option><option value="si" ${p.hifu.requiere === 'si' ? 'selected' : ''}>Sí</option><option value="evaluar" ${p.hifu.requiere === 'evaluar' ? 'selected' : ''}>A evaluar</option></select></label>
          ${p.hifu.requiere !== 'no' ? `<label class="pm-campo">Zona<select class="pm-input" data-ed="hifu" data-k="zona"><option value="">—</option><option value="facial" ${p.hifu.zona === 'facial' ? 'selected' : ''}>Facial</option><option value="corporal" ${p.hifu.zona === 'corporal' ? 'selected' : ''}>Corporal</option></select></label>
          <label class="pm-campo">Duración (min)<input class="pm-input" type="number" min="5" step="5" data-ed="hifu" data-k="duracion" value="${inv(p.hifu.duracion)}"></label>
          <label class="pm-campo">¿Incluido en el plan?<select class="pm-input" data-ed="hifu" data-k="incluido"><option value="incluido" ${p.hifu.incluido === 'incluido' ? 'selected' : ''}>Incluido</option><option value="adicional" ${p.hifu.incluido === 'adicional' ? 'selected' : ''}>Adicional</option></select></label>
          <label class="pm-campo" style="grid-column:1/-1">Indicación profesional<input class="pm-input" type="text" maxlength="300" data-ed="hifu" data-k="indicacion" value="${E(p.hifu.indicacion)}"></label>` : ''}
        </div>
        <p class="pm-muted" style="margin-top:6px">La última sesión y la próxima habilitada salen de Control de sesiones (HIFU corporal 45 días, Crio 30). Cumplir el plazo solo habilita la revisión profesional.</p>
      </fieldset>
      <fieldset class="pm-fs"><legend>Otros datos</legend>
        <label class="pm-campo">Tratamientos a considerar (no contratados, separados por coma)<input class="pm-input" type="text" data-ed="considerar" value="${E(p.tratamientosAConsiderar.join(', '))}"></label>
        <label class="pm-campo" style="margin-top:8px">Observaciones<textarea class="pm-input" rows="2" maxlength="1200" data-ed="txt" data-k="observaciones">${E(p.observaciones)}</textarea></label>
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:13px;font-weight:600"><input type="checkbox" data-ed="cont" ${p.continuidadAutomatica ? 'checked' : ''}> Continuidad automática (al copiar al mes siguiente, se sugiere el mismo plan)</label>
      </fieldset>
      <div id="pm-ed-valid" aria-live="polite">${validHtml(v)}</div>`;
    bg.querySelector('.pm-modal-f')?.remove();
    const pie = document.createElement('div'); pie.className = 'pm-modal-f';
    pie.innerHTML = `<button type="button" class="pm-btn" data-ed="cancelar">Cancelar</button><button type="button" class="pm-btn pm-btn-p" data-ed="guardar" ${v.errores.length || ED.guardando ? 'disabled' : ''}>${ED.guardando ? 'Guardando…' : p.estado === 'confirmado' ? 'Guardar plan confirmado' : 'Guardar borrador'}</button>`;
    bg.querySelector('.pm-modal').appendChild(pie);
    if (foco) { const el = bg.querySelector(foco); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'text') { const n = el.value.length; el.setSelectionRange(n, n); } } }
  }
  function validHtml(v) {
    let h = '';
    v.errores.forEach((x) => { h += `<p class="pm-alerta pm-al-err">⛔ ${E(x.mensaje)}</p>`; });
    v.inconsistencias.forEach((x) => { h += `<p class="pm-alerta pm-al-adv">🟡 ${E(x.texto)}</p>`; });
    v.advertencias.filter((x) => x.campo !== 'acuerdo').forEach((x) => { h += `<p class="pm-alerta pm-al-adv">⚠️ ${E(x.mensaje)}</p>`; });
    v.pendientes.forEach((x) => { h += `<p class="pm-alerta pm-al-info">📝 ${E(x.mensaje)}</p>`; });
    if (v.aptoAutomatizar) h += '<p class="pm-alerta pm-al-ok">✓ Plan completo y confirmado: listo para completar el mes.</p>';
    else if (!v.errores.length && v.plan.estado === 'confirmado' && (v.pendientes.length || v.inconsistencias.length)) h += '<p class="pm-alerta pm-al-info">Se puede guardar, pero hasta completar lo indicado no se usa para automatizar.</p>';
    return h;
  }
  function refrescarValid() {
    const bg = document.getElementById('pm-editor'); if (!bg || !ED) return;
    const v = PM.validarPlan(ED.plan, { acuerdo: ED.acuerdo });
    const el = document.getElementById('pm-ed-valid'); if (el) el.innerHTML = validHtml(v);
    const g = bg.querySelector('[data-ed="guardar"]'); if (g) g.disabled = !!v.errores.length || ED.guardando;
  }
  function setServicio(cat, servicio, dur) {
    const p = ED.plan;
    const i = p.servicios.findIndex((s) => s.categoria === cat);
    if (!servicio) { if (i >= 0) p.servicios.splice(i, 1); return; }
    const d = dur != null ? dur : ((servicioInfo(servicio) || {}).duracionMin || null);
    if (i >= 0) p.servicios[i] = { ...p.servicios[i], servicio, duracion: d }; else p.servicios.push({ categoria: cat, servicio, duracion: d, cantidad: 0 });
  }
  function onInputEditor(e) {
    const el = e.target.closest('[data-ed]'); if (!el || !ED || el.tagName === 'BUTTON') return;
    const p = ED.plan; const k = el.dataset.ed; ED.sucio = true;
    const num = (x) => (String(x).trim() === '' ? null : Math.max(0, Number(x)));
    if (k === 'ses') { p.sesiones[el.dataset.cat] = Math.max(0, parseInt(el.value, 10) || 0); if (e.type === 'change') pintarEditor(`[data-ed="ses"][data-cat="${el.dataset.cat}"]`); else refrescarValid(); return; }
    if (k === 'num') { const n = num(el.value); p[el.dataset.k] = el.dataset.k === 'sesionesDobles' ? (n || 0) : (n === 0 && el.dataset.k !== 'separacionMinDias' ? null : n); refrescarValid(); return; }
    if (k === 'txt') { p[el.dataset.k] = el.value; return; }
    if (k === 'serv') { setServicio(el.dataset.cat, el.value); pintarEditor(`[data-ed="serv"][data-cat="${el.dataset.cat}"]`); return; }
    if (k === 'dur') { const s = PM.servicioDe(p, el.dataset.cat); if (s) s.duracion = parseInt(el.value, 10) || null; refrescarValid(); return; }
    if (k === 'box') { const id = el.dataset.id; ['permitidos', 'preferidos', 'prohibidos'].forEach((l) => { p.boxes[l] = p.boxes[l].filter((x) => x !== id); }); if (el.value) p.boxes[el.value + 's'].push(id); refrescarValid(); return; }
    if (k === 'hor') { const h = p.horarios[+el.dataset.i]; if (h) h[el.dataset.k] = el.value; refrescarValid(); return; }
    if (k === 'aus') { const a = p.ausencias[+el.dataset.i]; if (a) a[el.dataset.k] = el.value; refrescarValid(); return; }
    if (k === 'hifu') { p.hifu[el.dataset.k] = el.dataset.k === 'duracion' ? (parseInt(el.value, 10) || null) : el.value; if (el.dataset.k === 'requiere') pintarEditor('[data-ed="hifu"][data-k="requiere"]'); else refrescarValid(); return; }
    if (k === 'considerar') { p.tratamientosAConsiderar = el.value.split(',').map((x) => x.trim()).filter(Boolean); return; }
    if (k === 'cont') { p.continuidadAutomatica = el.checked; }
  }
  async function onClickEditor(e) {
    const el = e.target.closest('button[data-ed]'); if (!el || !ED) return;
    const p = ED.plan; const k = el.dataset.ed;
    if (k === 'estado') { p.estado = el.dataset.v; ED.sucio = true; pintarEditor(`[data-ed="estado"][data-v="${el.dataset.v}"]`); return; }
    if (k === 'dia') { const h = p.horarios[+el.dataset.i]; const d = el.dataset.d; h.dias = h.dias.includes(d) ? h.dias.filter((x) => x !== d) : [...h.dias, d]; ED.sucio = true; pintarEditor(`[data-ed="dia"][data-i="${el.dataset.i}"][data-d="${d}"]`); return; }
    if (k === 'addHor') { p.horarios.push({ dias: [], desde: '', hasta: '', tipo: 'preferido', confirmado: true, origen: 'manual' }); ED.sucio = true; pintarEditor(`[data-ed="dia"][data-i="${p.horarios.length - 1}"]`); return; }
    if (k === 'delHor') { p.horarios.splice(+el.dataset.i, 1); ED.sucio = true; pintarEditor(); return; }
    if (k === 'confHor') { p.horarios[+el.dataset.i].confirmado = true; ED.sucio = true; pintarEditor(); return; }
    if (k === 'addAus') { p.ausencias.push({ desde: '', hasta: '', nota: '' }); ED.sucio = true; pintarEditor(`[data-ed="aus"][data-i="${p.ausencias.length - 1}"][data-k="desde"]`); return; }
    if (k === 'delAus') { p.ausencias.splice(+el.dataset.i, 1); ED.sucio = true; pintarEditor(); return; }
    if (k === 'usarPagos') { const s = PM.sesionesAcuerdo(ED.acuerdo); if (s && s.corporal != null) { p.sesiones.corporal = s.corporal || 0; p.sesiones.facial = s.facial || 0; ED.sucio = true; pintarEditor(); } return; }
    if (k === 'importar') {
      const pa = pac(ED.dni);
      const b = PM.borradorDesdePreferencias(pa && pa.planificacion, ED.periodo, ED.dni);
      ED.plan = { ...b, sesiones: p.sesiones, servicios: p.servicios };
      ED.sucio = true;
      ctx.aviso(b.horarios.length ? `Se importaron ${b.horarios.length} horario(s) como «sin confirmar». Revisalos y confirmalos.` : 'La ficha no tiene días ni horarios cargados para importar.');
      pintarEditor(); return;
    }
    if (k === 'cancelar') { pedirCierre('pm-editor'); return; }
    if (k === 'guardar') {
      if (ED.guardando) return;
      const v = PM.validarPlan(p, { acuerdo: ED.acuerdo });
      if (v.errores.length) { refrescarValid(); return; }
      ED.guardando = true; pintarEditor();
      try {
        // se relee antes de guardar: si otra persona lo cambió, se avisa
        const snap = await F.getDoc(F.doc(db, 'planesMensuales', PM.idPlan(ED.periodo, ED.dni)));
        const actual = snap.exists() ? snap.data() : null;
        const cambioAjeno = actual && ED.raw && JSON.stringify(PM.normalizarPlan(actual)) !== JSON.stringify(PM.normalizarPlan(ED.raw));
        if ((cambioAjeno || (actual && !ED.raw)) && !(await ctx.confirmar({ titulo: 'Otra persona cambió este plan', texto: 'Se guardó una versión distinta mientras editabas. ¿Reemplazarla con la tuya? La anterior queda en el historial.', si: 'Reemplazar', no: 'Volver' }))) { ED.guardando = false; pintarEditor(); return; }
        const accion = p.estado === 'confirmado' && (!actual || actual.estado !== 'confirmado') ? 'confirmar' : (p.origen === 'preferencias' && !actual ? 'importar' : 'guardar');
        await guardarPlan(ED.dni, ED.periodo, p, accion, actual);
        ctx.aviso(v.aptoAutomatizar ? '✓ Plan guardado y listo para completar el mes.' : `✓ Plan guardado${v.pendientes.length ? ` · quedan ${v.pendientes.length} dato(s) por completar` : ''}.`);
        const { dni, periodo } = ED;
        cerrarModal('pm-editor'); ED = null;
        if (S.panel && S.panel.dni === dni) { S.panel.periodo = periodo; await refrescarPanel(); }
        ctx.alCambiarPlanes && ctx.alCambiarPlanes();
      } catch (er) {
        console.error('Plan del mes: guardar', er);
        if (er && er.code === 'permission-denied') S.faltanReglas = true;
        ED.guardando = false; pintarEditor(); ctx.aviso(errTxt(er));
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // Completar mes según planificación (vista previa + guardado)
  // ══════════════════════════════════════════════════════════════════════
  async function datosMes(periodo) {
    const desde = `${PM.periodoAnterior(periodo)}-01`, hasta = finMes(PM.periodoSiguiente(periodo));
    const [reservas, bl, susp] = await Promise.all([reservasRango(desde, hasta), bloqueosRango(`${periodo}-01`, finMes(periodo)), ctx.suspendidos().catch(() => new Set())]);
    return { reservas, ...bl, suspendidos: susp };
  }
  async function proponer({ periodo, dnis, fijadas = [], excluidas = new Set(), datos }) {
    await cargarPlanes(periodo);
    const d = datos || await datosMes(periodo);
    const planes = [];
    for (const [id, raw] of S.planes) {
      if (!id.startsWith(periodo + '__')) continue;
      const dni = raw.dni || id.split('__')[1];
      if (dnis && !dnis.includes(dni)) continue;
      const acuerdo = acuerdoDelMes(await acuerdosDe(dni), periodo);
      const p = pac(dni) || { dni, fullName: nombreDe(dni) };
      planes.push({ plan: raw, paciente: { dni, fullName: p.fullName || nombreDe(dni), planificacion: p.planificacion, phone: p.phone }, acuerdo });
    }
    const susp = new Set([...d.suspendidos].map((k) => String(k).replace(/^dni:/, '')));
    return PM.completarMes({ periodo, hoy: hoy(), planes, reservas: d.reservas, esActiva: ctx.esActiva, yaPaso: ctx.yaPaso, boxDe: ctx.boxDe, durDe: ctx.durDe, noCuenta: ctx.noCuenta, boxes: boxes(`${periodo}-15`), servicioInfo, bloqueos: d.bloqueos, desbloqueos: d.desbloqueos, cristina: d.cristina, suspendidos: susp, clavePaciente: (r) => ctx.claveDe(r), claveDni: (d) => claveDe(d), soloDnis: dnis, fijadas, excluidas });
  }

  let PV = null;
  async function abrirCompletar({ periodo, dnis } = {}) {
    periodo = periodo || periodoDe(ctx.fechaGrilla ? ctx.fechaGrilla() : hoy());
    if (periodo < periodoDe(hoy())) { ctx.aviso('Ese mes ya pasó: solo se completan meses actuales o futuros.'); return; }
    PV = { periodo, dnis: dnis || null, filas: [], res: null, datos: null, fijadas: [], excluidas: new Set(), sel: new Set(), guardando: false };
    modal({ id: 'pm-prev', clase: 'pm-ancho', titulo: `✨ Completar mes según planificación · ${E(PM.nombrePeriodo(periodo))}`, cuerpo: '<div class="pm-carga">Buscando horarios compatibles…</div>', pie: '' });
    const bg = document.getElementById('pm-prev');
    guardias['pm-prev'] = async () => !(PV && PV.guardando);
    bg.addEventListener('click', onClickPrev);
    bg.addEventListener('change', onChangePrev);
    await recalcular();
  }
  async function recalcular() {
    if (!PV) return;
    PV.datos = await datosMes(PV.periodo);
    const r = await proponer({ periodo: PV.periodo, dnis: PV.dnis, fijadas: PV.fijadas, excluidas: PV.excluidas, datos: PV.datos });
    PV.res = r;
    PV.filas = r.propuestas.map((p) => ({ ...p, excluida: false }));
    PV.sel = new Set(PV.filas.map((f) => f.clave));
    revalidarFilas();
    pintarPrev();
  }
  function revalidarFilas() {
    PV.filas.forEach((f) => {
      const otras = PV.filas.filter((x) => x !== f && !x.excluida && PV.sel.has(x.clave)).map((x) => ({ id: x.idReserva, fecha: x.fecha, hora: x.hora, box: x.boxId, duracionMinutos: x.dur, dni: x.dni, estado: 'confirmado' }));
      const plan = planDe(f.dni, PV.periodo);
      const conf = PM.revalidarPropuesta(f, { reservas: [...PV.datos.reservas, ...otras], esActiva: ctx.esActiva, boxDe: (r) => r.box || ctx.boxDe(r), durDe: ctx.durDe, bloqueos: PV.datos.bloqueos, desbloqueos: PV.datos.desbloqueos, cristina: PV.datos.cristina, boxes: boxes(f.fecha), plan });
      const info = servicioInfo(f.servicio);
      if (info && (info.boxes || []).length && !info.boxes.includes(f.boxId)) conf.push(`«${f.servicio}» no está habilitado en ese box.`);
      if (f.fecha < hoy()) conf.push('La fecha ya pasó.');
      if (!f.fecha.startsWith(PV.periodo)) conf.push('La fecha quedó fuera del mes.');
      f.conflictos = conf; f.estado = conf.length ? 'conflicto' : 'compatible';
    });
  }
  function pintarPrev() {
    const bg = document.getElementById('pm-prev'); if (!bg || !PV) return;
    const r = PV.res;
    const activas = PV.filas.filter((f) => !f.excluida);
    const nComp = activas.filter((f) => f.estado === 'compatible').length, nConf = activas.filter((f) => f.estado === 'conflicto').length;
    const nSel = activas.filter((f) => PV.sel.has(f.clave) && (f.estado === 'compatible' || f.forzar)).length;
    const nForz = activas.filter((f) => PV.sel.has(f.clave) && f.estado === 'conflicto' && f.forzar).length;
    const modoAuto = PV.dnis && PV.dnis.length === 1 && (() => { const p = planDe(PV.dnis[0], PV.periodo); return p && p.modo === 'automatico'; })();
    const bxs = boxes(`${PV.periodo}-15`);
    bg.querySelector('.pm-modal-b').innerHTML = `
      ${bannerReglas()}
      <div class="pm-res">
        <span class="pm-estado pm-t-verde">✓ ${nComp} compatible${nComp === 1 ? '' : 's'}</span>
        <span class="pm-estado pm-t-rojo">⚠️ ${nConf} no sugerido${nConf === 1 ? '' : 's'}${nForz ? ` · ${nForz} a agendar igual` : ''}</span>
        <span class="pm-estado pm-t-amarillo">⏳ ${r.noUbicadas.length} sin ubicar</span>
        <span class="pm-estado pm-t-gris">⏸ ${r.omitidas.length} paciente${r.omitidas.length === 1 ? '' : 's'} sin automatizar</span>
        <span class="pm-estado pm-t-azul">${modoAuto ? '⚡ Modo automático autorizado' : '🧭 Modo asistido'}</span>
      </div>
      <p class="pm-txt"><b>${E(r.resumen.texto)}</b> Nada se guarda hasta que confirmes. No se envía ningún mensaje.</p>
      ${PV.filas.length ? `<div class="pm-scroll"><table class="pm-tabla pm-prev"><thead><tr><th><input type="checkbox" data-pv="todos" aria-label="Seleccionar todos" ${nSel && nSel === nComp ? 'checked' : ''}></th><th>Paciente</th><th>Fecha</th><th>Horario</th><th>Tratamiento</th><th>Box</th><th class="pm-num">Min</th><th>Motivo</th><th>Estado</th><th></th></tr></thead><tbody>
        ${PV.filas.map((f, i) => `<tr class="${f.excluida ? 'pm-excl' : ''} ${f.estado === 'conflicto' ? 'pm-conf' : ''} ${f.fijada ? 'pm-fij' : ''}">
          <td><input type="checkbox" data-pv="sel" data-i="${i}" aria-label="Incluir ${E(f.paciente)} ${E(f.fecha)}" ${PV.sel.has(f.clave) && !f.excluida ? 'checked' : ''} ${f.excluida ? 'disabled' : ''}></td>
          <td><b>${E(f.paciente)}</b></td>
          <td data-l="Fecha"><input class="pm-input" type="date" data-pv="fecha" data-i="${i}" value="${E(f.fecha)}" min="${E(PV.periodo)}-01" max="${E(finMes(PV.periodo))}" aria-label="Fecha"></td>
          <td data-l="Horario"><input class="pm-input" type="time" step="900" data-pv="hora" data-i="${i}" value="${E(f.hora)}" aria-label="Horario"></td>
          <td data-l="Tratamiento"><span>${E(f.servicio)} <small class="pm-muted">· ${E(PM.ETIQUETA_CAT[f.categoria])}</small></span></td>
          <td data-l="Box"><select class="pm-input" data-pv="box" data-i="${i}" aria-label="Box">${bxs.map((b) => `<option value="${E(b.id)}" ${b.id === f.boxId ? 'selected' : ''}>${E(b.title)}</option>`).join('')}</select></td>
          <td class="pm-num" data-l="Minutos">${f.dur}</td>
          <td data-l="Motivo"><span><small>${E(f.motivo || (f.fijada ? 'Fijada a mano' : ''))}</small>${(f.advertencias || []).length ? `<br><small style="color:var(--warning)">${E(f.advertencias.join(' '))}</small>` : ''}</span></td>
          <td data-l="Estado"><span>${f.excluida ? '<span class="pm-chip">Excluida</span>' : f.estado === 'compatible' ? '<span class="pm-chip pm-chip-pref">✓ Compatible</span>' : `${f.forzar ? '<span class="pm-chip pm-chip-forz">✋ Agendar igual</span>' : '<span class="pm-chip pm-chip-pro">⚠️ No sugerido</span>'}<br><small style="color:var(--danger)">${E(f.conflictos.join(' '))}</small><br><button type="button" class="pm-btn pm-btn-mini pm-btn-forz" data-pv="forzar" data-i="${i}" aria-pressed="${!!f.forzar}">${f.forzar ? '↺ Mejor no' : '✋ Agendar igual'}</button>`}</span></td>
          <td style="white-space:nowrap"><button type="button" class="pm-btn pm-btn-mini" data-pv="fijar" data-i="${i}" aria-pressed="${!!f.fijada}" title="Mantener este horario al recalcular">${f.fijada ? '📌 Fijada' : '📌 Fijar'}</button> <button type="button" class="pm-btn pm-btn-mini" data-pv="excluir" data-i="${i}">${f.excluida ? '↺ Incluir' : '✕ Excluir'}</button></td>
        </tr>`).join('')}</tbody></table></div>` : '<p class="pm-vacio">No hay horarios para proponer.</p>'}
      ${r.noUbicadas.length ? `<div class="pm-card"><div class="pm-card-t">⏳ Sesiones pendientes de ubicación (${r.noUbicadas.length})</div><ul class="pm-lista">${r.noUbicadas.map((x) => `<li><span class="pm-grow"><b>${E(x.paciente)}</b> · ${E(PM.ETIQUETA_CAT_1[x.categoria])} (${E(x.servicio)}) — ${E(x.motivo)}</span><button type="button" class="pm-btn pm-btn-mini" data-pv="panel" data-dni="${E(x.dni)}">📊 Plan</button></li>`).join('')}</ul></div>` : ''}
      ${r.omitidas.length ? `<div class="pm-card"><div class="pm-card-t">⏸ Pacientes que no se automatizan (${r.omitidas.length})</div><ul class="pm-lista">${r.omitidas.map((x) => `<li><span class="pm-grow"><b>${E(x.paciente)}</b> — ${E(x.motivo)}</span><button type="button" class="pm-btn pm-btn-mini" data-pv="editar" data-dni="${E(x.dni)}">Editar plan</button></li>`).join('')}</ul></div>` : ''}
      <div id="pm-prev-res" aria-live="polite"></div>`;
    bg.querySelector('.pm-modal-f')?.remove();
    const pie = document.createElement('div'); pie.className = 'pm-modal-f';
    pie.innerHTML = `<button type="button" class="pm-btn" data-pm-cerrar>Cerrar</button><button type="button" class="pm-btn" data-pv="recalcular" ${PV.guardando ? 'disabled' : ''}>↻ Recalcular</button><button type="button" class="pm-btn" data-pv="confSel" ${nSel && !PV.guardando ? '' : 'disabled'}>Confirmar seleccionados (${nSel})</button><button type="button" class="pm-btn pm-btn-p" data-pv="confTodos" ${nComp && !PV.guardando ? '' : 'disabled'}>${PV.guardando ? 'Guardando…' : `Confirmar todos los compatibles (${nComp})`}</button>`;
    bg.querySelector('.pm-modal').appendChild(pie);
  }
  function onChangePrev(e) {
    const el = e.target.closest('[data-pv]'); if (!el || !PV || PV.guardando) return;
    const k = el.dataset.pv; const f = PV.filas[+el.dataset.i];
    if (k === 'todos') { PV.filas.forEach((x) => { if (!x.excluida && x.estado === 'compatible') { if (el.checked) PV.sel.add(x.clave); else PV.sel.delete(x.clave); } }); pintarPrev(); return; }
    if (!f) return;
    if (k === 'sel') { if (el.checked) PV.sel.add(f.clave); else PV.sel.delete(f.clave); pintarPrev(); return; }
    if (k === 'fecha' || k === 'hora' || k === 'box') {
      const viejo = f.clave;
      if (k === 'fecha') f.fecha = el.value; if (k === 'hora') f.hora = normHora(el.value) || f.hora; if (k === 'box') f.boxId = el.value;
      f.clave = PM.claveSesion(PV.periodo, f.dni, f.categoria, f.fecha, f.hora); f.idReserva = PM.idReservaPlan(f.clave); f.motivo = 'Modificada a mano'; f.forzar = false;
      if (PV.sel.has(viejo)) { PV.sel.delete(viejo); PV.sel.add(f.clave); }
      revalidarFilas(); pintarPrev();
    }
  }
  async function onClickPrev(e) {
    const el = e.target.closest('button[data-pv]'); if (!el || !PV) return;
    const k = el.dataset.pv; const f = PV.filas[+el.dataset.i];
    if (k === 'panel') { cerrarModal('pm-prev'); abrirPanel(el.dataset.dni, { periodo: PV.periodo }); return; }
    if (k === 'editar') { abrirEditor(el.dataset.dni, PV.periodo); return; }
    if (PV.guardando) return;
    if (k === 'forzar' && f) { f.forzar = !f.forzar; if (f.forzar) PV.sel.add(f.clave); pintarPrev(); return; }
    if (k === 'fijar' && f) { f.fijada = !f.fijada; PV.fijadas = PV.filas.filter((x) => x.fijada && !x.excluida); pintarPrev(); return; }
    if (k === 'excluir' && f) { f.excluida = !f.excluida; if (f.excluida) { PV.excluidas.add(f.clave); PV.sel.delete(f.clave); } else { PV.excluidas.delete(f.clave); PV.sel.add(f.clave); } PV.fijadas = PV.filas.filter((x) => x.fijada && !x.excluida); revalidarFilas(); pintarPrev(); return; }
    if (k === 'recalcular') { el.disabled = true; document.querySelector('#pm-prev .pm-modal-b').insertAdjacentHTML('afterbegin', '<div class="pm-carga">Recalculando…</div>'); await recalcular(); return; }
    if (k === 'confSel' || k === 'confTodos') {
      const lista = PV.filas.filter((x) => !x.excluida && (x.estado === 'compatible' || (k === 'confSel' && x.forzar)) && (k === 'confTodos' || PV.sel.has(x.clave)));
      if (!lista.length) return;
      const forz = lista.filter((x) => x.estado === 'conflicto' && x.forzar);
      const txtForz = forz.length ? ` Vas a agendar igual ${forz.length} que no ${forz.length === 1 ? 'es' : 'son'} sugerido${forz.length === 1 ? '' : 's'} (${forz.map((x) => `${x.paciente} ${fCorta(x.fecha)} ${x.hora}: ${x.conflictos.join(' ')}`).join(' · ')}). Queda registrado que lo decidiste vos.` : '';
      if (!(await ctx.confirmar({ titulo: `¿Crear ${lista.length} turno${lista.length === 1 ? '' : 's'}?`, texto: `Se revalida cada horario con los datos actuales justo antes de guardar. No se envía ningún mensaje.${txtForz}`, si: forz.length ? 'Sí, agendar igual' : 'Sí, crear', no: 'Volver', tono: forz.length ? 'peligro' : undefined }))) return;
      await guardarPropuestas(lista);
    }
  }
  function docReserva(p, lote) {
    const pa = pac(p.dni) || {};
    const nombre = pa.fullName || p.paciente;
    const b = boxes(p.fecha).find((x) => x.id === p.boxId);
    return {
      cliente: nombre, clienteNombre: nombre, nombre, title: nombre, displayName: nombre,
      phone: pa.phone || null, telefono: pa.phone || null, dni: p.dni,
      servicio: p.servicio, fecha: p.fecha, hora: p.hora, origen: 'normal', status: 'confirmado', estado: 'confirmado', reminderSent: false,
      duracionMinutos: p.dur, timestamp: F.serverTimestamp(), creadoPor: 'admin_plan_mes', creadoPorEmail: usuario(),
      boxes: ctx.inferirBoxes(p.servicio), box: p.boxId, boxLabel: b ? b.title : null,
      planMes: { periodo: lote.periodo, planId: PM.idPlan(lote.periodo, p.dni), loteId: lote.id, categoria: p.categoria, clave: p.clave },
      ...(p.forzar ? { planForzado: { por: usuario(), en: ahoraTxt(), motivos: (p.conflictos || []).slice(0, 6) } } : {}),
    };
  }
  async function guardarPropuestas(lista) {
    PV.guardando = true; pintarPrev();
    const out = document.getElementById('pm-prev-res');
    if (out) out.innerHTML = '<div class="pm-carga">Revalidando con los datos actuales…</div>';
    const lote = { id: `pm_${PV.periodo}_${Date.now().toString(36)}`, periodo: PV.periodo };
    const res = { creadas: [], yaExistian: [], ocupadas: [], conflicto: [], errores: [] };
    try {
      const fresco = await datosMes(PV.periodo);
      const nuevas = [];
      for (const p of lista) {
        const conf = PM.revalidarPropuesta(p, { reservas: [...fresco.reservas, ...nuevas], esActiva: ctx.esActiva, boxDe: (r) => r.box || ctx.boxDe(r), durDe: ctx.durDe, bloqueos: fresco.bloqueos, desbloqueos: fresco.desbloqueos, cristina: fresco.cristina, boxes: boxes(p.fecha), plan: planDe(p.dni, PV.periodo) });
        if (conf.length && !p.forzar) { res.conflicto.push({ p, motivo: conf.join(' ') }); continue; }
        if (conf.length) p.conflictos = conf;
        const datos = docReserva(p, lote);
        const baseId = `reserva_admin_${p.fecha}_${p.hora.replace(':', '-')}`;
        const extras = [{ col: 'calendarExceptions', id: baseId, data: { fecha: p.fecha, hora: p.hora, blocked: true, tipo: 'reserva', reservaId: p.idReserva, boxes: ctx.inferirBoxes(p.servicio), updatedAt: F.serverTimestamp() } }];
        for (let m = horaAMin(p.hora) + 30; m < horaAMin(p.hora) + p.dur && m < 24 * 60; m += 30) extras.push({ col: 'calendarExceptions', id: `ext_${p.fecha}_${minAHora(m).replace(':', 'h')}`, data: { fecha: p.fecha, hora: minAHora(m), blocked: true, tipo: 'extension', reservaId: p.idReserva } });
        try {
          let r;
          await F.runTransaction(db, async (tx) => { r = await PM.reservarEnTransaccion(tx, (col, id) => F.doc(db, col, id), p, datos, extras, { forzar: !!p.forzar }); });
          if (r.resultado === 'creada') { res.creadas.push(p); nuevas.push({ id: p.idReserva, ...datos, timestamp: null }); }
          else if (r.resultado === 'ya_existia') res.yaExistian.push(p);
          else res.ocupadas.push(p);
        } catch (e) { console.error('Plan del mes: crear turno', e); res.errores.push({ p, motivo: errTxt(e) }); }
      }
      if (res.creadas.length) {
        ctx.agregarReservas(nuevas);
        const porDni = new Map(); res.creadas.forEach((p) => { if (!porDni.has(p.dni)) porDni.set(p.dni, []); porDni.get(p.dni).push({ id: p.idReserva, fecha: p.fecha, hora: p.hora, boxId: p.boxId, servicio: p.servicio }); });
        for (const [dni, rs] of porDni) await registrarHist(dni, PV.periodo, 'reservas_creadas', { loteId: lote.id, reservas: rs });
      }
    } catch (e) { res.errores.push({ p: null, motivo: errTxt(e) }); }
    PV.guardando = false;
    const lineas = [
      res.creadas.length && `<p class="pm-alerta pm-al-ok">✓ ${res.creadas.length} turno${res.creadas.length === 1 ? '' : 's'} creado${res.creadas.length === 1 ? '' : 's'}.</p>`,
      res.yaExistian.length && `<p class="pm-alerta pm-al-info">${res.yaExistian.length} ya existía${res.yaExistian.length === 1 ? '' : 'n'} (no se duplicó nada).</p>`,
      res.ocupadas.length && `<p class="pm-alerta pm-al-adv">${res.ocupadas.length} horario${res.ocupadas.length === 1 ? '' : 's'} lo tomó otra persona al mismo tiempo: ${res.ocupadas.map((p) => `${E(p.paciente)} ${fCorta(p.fecha)} ${p.hora}`).join(', ')}. Recalculá.</p>`,
      res.conflicto.length && `<p class="pm-alerta pm-al-adv">${res.conflicto.length} ya no ${res.conflicto.length === 1 ? 'era' : 'eran'} compatible${res.conflicto.length === 1 ? '' : 's'}: ${res.conflicto.map((x) => `${E(x.p.paciente)} ${fCorta(x.p.fecha)} ${x.p.hora} (${E(x.motivo)})`).join('; ')}</p>`,
      res.errores.length && `<p class="pm-alerta pm-al-err">${res.errores.map((x) => E(x.motivo)).join(' ')}</p>`,
    ].filter(Boolean).join('');
    await recalcular();
    const o2 = document.getElementById('pm-prev-res'); if (o2) o2.innerHTML = lineas;
    if (S.panel) refrescarPanel();
    ctx.aviso(res.creadas.length ? `✓ ${res.creadas.length} turno(s) creados según la planificación` : 'No se creó ningún turno');
  }

  // ══════════════════════════════════════════════════════════════════════
  // Validación antes de registrar / mover / duplicar
  // ══════════════════════════════════════════════════════════════════════
  // prop: { dni, nombre, fecha, hora, servicio, servicioAntes?, boxId, dur, ignorarId?, accion, onUsarBox?(id), onUsarServicio?(s) }
  // → { ok: bool, extra: {campos para la reserva} }
  async function validarAgenda(prop) {
    try {
      const dni = dniLimpio(prop.dni);
      const periodo = periodoDe(prop.fecha);
      const [bl] = await Promise.all([bloqueosRango(prop.fecha, prop.fecha), dni ? cargarPlanes(periodo) : null]);
      const cristina = bl.cristina[prop.fecha] || null;
      const raw = dni ? planDe(dni, periodo) : null;
      if (!raw && !(cristina && prop.boxId === PM.BOX_CRISTINA)) return { ok: true, extra: null };
      const [propias, delDia] = await Promise.all([dni ? reservasDelPaciente(dni) : [], reservasRango(prop.fecha, prop.fecha)]);
      const acuerdo = raw ? acuerdoDelMes(await acuerdosDe(dni), periodo) : null;
      const control = raw ? controlDe(dni, periodo, propias, acuerdo) : null;
      const ocupacion = delDia.filter((r) => ctx.esActiva(r) && r.id !== prop.ignorarId).map((r) => ({ id: r.id, fecha: r.fecha, ini: horaAMin(normHora(r.hora)), dur: ctx.durDe(r), boxId: ctx.boxDe(r), dni: dniLimpio(r.dni), nombre: '', servicio: r.servicio || '' })).filter((o) => o.ini != null);
      const ev = PM.evaluarAgenda({ ...prop, dni, nombre: prop.nombre || nombreDe(dni) }, {
        plan: raw, control, boxes: boxes(prop.fecha), servicioInfo, cristina, ocupacion, bloqueos: bl.bloqueos, desbloqueos: bl.desbloqueos,
        reservasPaciente: propias.filter((r) => ctx.esActiva(r) && !ctx.noCuenta(r)).map((r) => ({ id: r.id, fecha: r.fecha, categoria: PM.categoriaPlan(r.servicio, servicioInfo(r.servicio)) })),
      });
      if (!ev.hayAlgo) return { ok: true, extra: null };
      return await dialogoAgenda(prop, ev, { dni, periodo, control });
    } catch (e) {
      console.warn('Plan del mes: no se pudo validar, se sigue como siempre', e);
      return { ok: true, extra: null };
    }
  }
  function dialogoAgenda(prop, ev, { dni, periodo, control }) {
    return new Promise((resolve) => {
      let hecho = false;
      const fin = (v) => { if (hecho) return; hecho = true; cerrarModal('pm-alerta'); resolve(v); };
      const cupo = ev.alertas.some((a) => a.codigo === 'cubierta' || a.codigo === 'no_contratada');
      const otra = ev.otrasPendientes[0];
      const planOtra = otra ? PM.servicioDe(PM.normalizarPlan(planDe(dni, periodo) || {}), otra.categoria) : null;
      const verbo = { mover: 'Mover', registrar: 'Registrar', duplicar: 'Duplicar', reprogramar: 'Reprogramar' }[prop.accion] || 'Registrar';
      const cuerpo = `
        ${ev.bloqueos.map((b) => `<p class="pm-alerta pm-al-err">${E(b.texto)}</p>`).join('')}
        ${ev.bloqueos.length ? '<p class="pm-muted">Es una sugerencia según la planificación: si igual querés hacerlo, podés. Queda registrado que lo decidiste vos.</p>' : ''}
        ${ev.alertas.map((a) => `<p class="pm-alerta ${a.texto.startsWith('ℹ️') ? 'pm-al-info' : 'pm-al-adv'}">${E(a.texto)}</p>`).join('')}
        ${ev.boxesLibres.length ? `<div><p class="pm-muted" style="margin-bottom:6px">Boxes compatibles y libres a esa hora:</p><div class="pm-chips">${ev.boxesLibres.map((b) => `<button type="button" class="pm-chip-btn" data-al="box" data-id="${E(b.id)}">Usar ${E(b.nombre)}</button>`).join('')}</div></div>` : (ev.bloqueos.length ? '<p class="pm-muted">No hay otro box compatible libre a esa hora: probá con «Buscar mejor horario».</p>' : '')}
        ${control && control.estado !== 'sin_plan' ? `<p class="pm-muted">Plan de ${E(PM.nombrePeriodo(periodo).toLowerCase())}: ${E(PM.textoResumenControl(control))}.</p>` : ''}`;
      const pie = [
        '<button type="button" class="pm-btn" data-al="cancelar">Cancelar</button>',
        dni ? '<button type="button" class="pm-btn" data-al="revisar">Revisar planificación</button>' : '',
        dni ? '<button type="button" class="pm-btn" data-al="mejor">Buscar mejor horario</button>' : '',
        otra && planOtra && prop.onUsarServicio ? `<button type="button" class="pm-btn" data-al="otra">Agendar ${E(PM.ETIQUETA_CAT_1[otra.categoria])}</button>` : '',
        cupo ? `<button type="button" class="pm-btn pm-btn-p" data-al="adicional">${ev.bloqueos.length ? `✋ ${verbo} igual (sesión adicional)` : 'Registrar sesión adicional autorizada'}</button>` : '',
        !cupo ? `<button type="button" class="pm-btn pm-btn-p" data-al="seguir">${ev.bloqueos.length ? `✋ ${verbo} igual, lo decido yo` : `${verbo} igual`}</button>` : '',
      ].join('');
      const m = modal({ id: 'pm-alerta', clase: 'pm-chico', titulo: ev.bloqueos.length ? '⚠️ Te sugiero no agendar así' : '⚠️ Revisá antes de seguir', cuerpo, pie });
      m.addEventListener('pm-cerrado', () => { if (!hecho) { hecho = true; resolve({ ok: false }); } });
      m.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-al]'); if (!b) return;
        const a = b.dataset.al;
        if (a === 'cancelar') return fin({ ok: false });
        const forz = ev.bloqueos.length ? { planForzado: { por: usuario(), en: ahoraTxt(), motivos: ev.bloqueos.map((x) => x.codigo) } } : {};
        if (a === 'seguir') return fin({ ok: true, extra: ev.bloqueos.length ? forz : null });
        if (a === 'adicional') return fin({ ok: true, extra: { ...forz, planAdicional: { autorizado: true, por: usuario(), en: ahoraTxt(), motivo: ev.alertas.find((x) => x.codigo === 'cubierta' || x.codigo === 'no_contratada').codigo } } });
        if (a === 'box') { fin({ ok: false }); prop.onUsarBox && prop.onUsarBox(b.dataset.id); return; }
        if (a === 'otra') { fin({ ok: false }); prop.onUsarServicio(planOtra.servicio); return; }
        if (a === 'revisar') { fin({ ok: false }); abrirEditor(dni, periodo); return; }
        if (a === 'mejor') { fin({ ok: false }); abrirPanel(dni, { periodo }); setTimeout(() => document.querySelector('#pm-drawer [data-pm="mejor"]:not([disabled])')?.click(), 600); }
      });
    });
  }

  // ── Resumen en «Registrar turno» ────────────────────────────────────
  async function resumenRegistro(dni, fecha, host) {
    if (!host) return;
    dni = dniLimpio(dni);
    if (!dni) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false; host.innerHTML = '<span class="pm-muted">Cargando plan del mes…</span>';
    const periodo = periodoDe(fecha);
    await cargarPlanes(periodo);
    const propias = await reservasDelPaciente(dni);
    if (host.dataset.dni && host.dataset.dni !== dni) return;
    const control = controlDe(dni, periodo, propias, null);
    if (control.estado === 'sin_plan') { host.innerHTML = `⚪ Sin plan de ${E(PM.nombrePeriodo(periodo).toLowerCase())}. <button type="button" class="pm-link" data-pm-reg="editar">Cargar plan</button>`; }
    else {
      const det = PM.CATEGORIAS.filter((c) => control.por[c].contratadas).map((c) => { const k = control.por[c]; return `${PM.ETIQUETA_CAT[c]}: <b>${k.realizadas + k.agendadas}/${k.contratadas}</b>${k.pendientes ? ` (faltan ${k.pendientes})` : ''}`; }).join(' · ');
      host.innerHTML = `${control.ico} <b>${E(control.texto)}</b> · ${det} <button type="button" class="pm-link" data-pm-reg="panel">Ver plan</button>`;
    }
    host.onclick = (e) => { const b = e.target.closest('[data-pm-reg]'); if (!b) return; if (b.dataset.pmReg === 'editar') abrirEditor(dni, periodo); else abrirPanel(dni, { periodo }); };
  }

  // ── Tarjeta en Pacientes (sección «Plan del mes») ───────────────────
  const _indice = { n: -1, periodo: '', mapa: new Map() };
  function indiceMes(periodo) {
    const todas = ctx.reservasLocales() || [];
    if (_indice.n === todas.length && _indice.periodo === periodo) return _indice.mapa;
    const mapa = new Map();
    todas.forEach((r) => { if (!r || !String(r.fecha || '').startsWith(periodo)) return; const k = ctx.claveDe(r); if (!mapa.has(k)) mapa.set(k, []); mapa.get(k).push(r); });
    Object.assign(_indice, { n: todas.length, periodo, mapa });
    return mapa;
  }
  function tarjetaPaciente(p, { siempre = false } = {}) {
    if (!p || !p.dni) return '';
    const periodo = periodoDe();
    if (!S.cargados.has(periodo)) { cargarPlanes(periodo).then(() => ctx.alCambiarPlanes && ctx.alCambiarPlanes()); return ''; }
    const dni = dniLimpio(p.dni);
    const raw = planDe(dni, periodo);
    if (!raw && !siempre) return '';
    const reservas = indiceMes(periodo).get(claveDe(dni)) || [];
    const c = controlDe(dni, periodo, reservas, null);
    return `<div class="pm-tarjeta"><span class="pm-estado pm-t-${c.tono}">${c.ico} ${E(c.texto)}</span><span class="pm-grow"><b>Plan del mes · ${E(PM.nombrePeriodo(periodo))}</b><br><span class="pm-muted">${E(PM.textoResumenControl(c))}</span></span><button type="button" class="pm-btn pm-btn-mini" onclick="pmAbrirPanel('${E(dni)}')">📊 Ver plan</button><button type="button" class="pm-btn pm-btn-mini" onclick="pmEditarPlan('${E(dni)}')">✎ ${raw ? 'Editar' : 'Cargar'}</button></div>`;
  }

  // ── Card en la Ficha 360° ───────────────────────────────────────────
  function cardFicha(dni) {
    dni = dniLimpio(dni);
    if (!dni) return '';
    const periodo = periodoDe();
    if (!S.cargados.has(periodo)) { cargarPlanes(periodo).then(() => ctx.alCambiarPlanes && ctx.alCambiarPlanes()); return '<div class="f360-card"><div class="f360-card-t">📊 Plan del mes</div><p class="p360-ayuda">Cargando…</p></div>'; }
    const reservas = (ctx.reservasLocales() || []).filter(esDel(dni));
    const c = controlDe(dni, periodo, reservas, null);
    const det = c.estado === 'sin_plan' ? '' : PM.CATEGORIAS.filter((k) => c.por[k].contratadas).map((k) => `<div><b>${c.por[k].realizadas + c.por[k].agendadas}/${c.por[k].contratadas}</b><small>${PM.ETIQUETA_CAT[k]}${c.por[k].pendientes ? ` · faltan ${c.por[k].pendientes}` : ''}</small></div>`).join('');
    return `<div class="f360-card"><div class="f360-card-t">📊 Plan de ${E(PM.nombrePeriodo(periodo).toLowerCase())} <span class="pm-estado pm-t-${c.tono}">${c.ico} ${E(c.texto)}</span></div>
      <p class="f360-texto">${E(PM.textoResumenControl(c))}</p>${det ? `<div class="f360-kpis">${det}</div>` : ''}
      ${c.conflictos.map((x) => `<p class="p360-alerta warn">${E(x.texto)}</p>`).join('')}
      <div class="f360-ses-acc"><button class="p360-btn pri" onclick="pmAbrirPanel('${E(dni)}')">📊 Abrir plan del mes</button><button class="p360-btn" onclick="pmEditarPlan('${E(dni)}')">✎ ${c.estado === 'sin_plan' ? 'Cargar plan' : 'Editar plan'}</button></div></div>`;
  }

  // ══════════════════════════════════════════════════════════════════════
  // «📊 Estado del mes» (Grilla)
  // ══════════════════════════════════════════════════════════════════════
  let EM = null;
  async function abrirEstadoMes(periodo) {
    periodo = periodo || periodoDe(ctx.fechaGrilla ? ctx.fechaGrilla() : hoy());
    EM = { periodo, filtro: 'activos', q: '' };
    modal({ id: 'pm-estado', clase: 'pm-ancho', titulo: '📊 Estado del mes', cuerpo: '<div class="pm-carga">Calculando el mes…</div>', pie: '' });
    const bg = document.getElementById('pm-estado');
    bg.addEventListener('click', onClickEstado);
    bg.addEventListener('input', (e) => { if (e.target.id === 'pm-em-q') { EM.q = e.target.value; pintarListaEstado(); } });
    await calcularEstado();
  }
  async function calcularEstado() {
    if (!EM) return;
    const { periodo } = EM;
    await cargarPlanes(periodo, true);
    const [reservas, susp] = await Promise.all([reservasRango(`${periodo}-01`, finMes(periodo)), ctx.suspendidos().catch(() => new Set())]);
    const suspDni = new Set([...susp].map((k) => String(k).replace(/^dni:/, '')));
    const dnis = new Set();
    reservas.filter((r) => !ctx.noCuenta(r) && ctx.esActiva(r)).forEach((r) => { const k = ctx.claveDe(r); if (k && k.startsWith('dni:')) dnis.add(k.slice(4)); });
    [...S.planes.keys()].filter((k) => k.startsWith(periodo + '__')).forEach((k) => dnis.add(k.split('__')[1]));
    const filas = [...dnis].filter((d) => !suspDni.has(d)).map((dni) => ({ dni, nombre: nombreDe(dni), control: controlDe(dni, periodo, reservas.filter(esDel(dni)), null) }));
    EM.filas = filas; EM.estado = PM.estadoDelMes(filas);
    EM.sinTurnos = filas.filter((f) => f.control.estado !== 'sin_plan' && f.control.totales.agendadas + f.control.totales.realizadas === 0).map((f) => f.dni);
    EM.catalogo = ctx.catalogoInconsistencias ? ctx.catalogoInconsistencias() : [];
    pintarEstado();
  }
  function pintarEstado() {
    const bg = document.getElementById('pm-estado'); if (!bg || !EM) return;
    const L = EM.estado.listas, s = EM.estado.sumas;
    const card = (id, n, txt, tono) => `<button type="button" class="pm-card-btn" data-em="${id}" aria-pressed="${EM.filtro === id}"><b style="${tono ? `color:var(--${tono})` : ''}">${n}</b><span>${txt}</span></button>`;
    bg.querySelector('.pm-modal-h h3').textContent = `📊 Estado del mes · ${PM.nombrePeriodo(EM.periodo)}`;
    bg.querySelector('.pm-modal-b').innerHTML = `
      ${bannerReglas()}
      <div class="pm-mesbar"><button type="button" class="pm-btn pm-btn-mini" data-em="mes" data-d="-1" aria-label="Mes anterior">◀</button><b>${E(PM.nombrePeriodo(EM.periodo))}</b><button type="button" class="pm-btn pm-btn-mini" data-em="mes" data-d="1" aria-label="Mes siguiente">▶</button></div>
      <div class="pm-cards">
        ${card('activos', L.activos.length, 'Pacientes activos')}
        ${card('completos', L.completos.length, 'Con plan completo', 'success')}
        ${card('sinPlan', L.sinPlan.length, 'Sin planificación')}
        ${card('faltan', L.faltan.length, '🔴 Con sesiones por agendar', 'danger')}
        ${card('conflictos', L.conflictos.length, '🟡 Con conflictos', 'warning')}
        ${card('corpPend', s.corporalesPend, 'Corporales pendientes')}
        ${card('facPend', s.facialesPend, 'Faciales pendientes')}
        ${card('cancelSinReprog', L.cancelSinReprog.length, 'Cancelaciones sin reprogramar')}
        ${card('excedidas', L.excedidas.length, 'Con sesiones excedidas')}
        ${card('sinTurnos', EM.sinTurnos.length, 'Con plan y sin turnos')}
      </div>
      <p class="pm-muted"><b>${s.contratadas}</b> sesiones contratadas · <b>${s.realizadas}</b> realizadas · <b>${s.agendadas}</b> agendadas · <b style="color:var(--danger)">${s.pendientes}</b> pendientes de agendar. Mismo criterio que Control de sesiones (las pacientes en lista de suspensión no se cuentan).</p>
      ${EM.catalogo.length ? `<details class="pm-card"><summary class="pm-card-t" style="cursor:pointer;margin:0">🧩 Revisar el catálogo de Servicios y boxes (${EM.catalogo.length})</summary>${EM.catalogo.map((x) => `<p class="pm-alerta pm-al-adv" style="margin-top:6px">${E(x.texto)}</p>`).join('')}<p class="pm-muted" style="margin-top:6px">No se cambia nada solo: revisalo en Servicios y boxes.</p></details>` : ''}
      <div class="pm-acciones" style="align-items:center"><input id="pm-em-q" class="pm-input" type="search" placeholder="Buscar paciente…" value="${E(EM.q)}" style="flex:1 1 220px;width:auto" aria-label="Buscar paciente"></div>
      <div id="pm-em-lista"></div>`;
    bg.querySelector('.pm-modal-f')?.remove();
    const pie = document.createElement('div'); pie.className = 'pm-modal-f';
    pie.innerHTML = `<button type="button" class="pm-btn" data-pm-cerrar>Cerrar</button><button type="button" class="pm-btn pm-btn-p" data-em="resolver" ${s.pendientes && EM.periodo >= periodoDe(hoy()) ? '' : 'disabled'}>✨ Resolver pendientes automáticamente</button>`;
    bg.querySelector('.pm-modal').appendChild(pie);
    pintarListaEstado();
  }
  function pintarListaEstado() {
    const el = document.getElementById('pm-em-lista'); if (!el || !EM) return;
    const L = EM.estado.listas;
    const ids = new Set(EM.filtro === 'sinTurnos' ? EM.sinTurnos : (L[EM.filtro] || L.activos));
    const q = EM.q.trim().toLowerCase();
    const filas = EM.filas.filter((f) => ids.has(f.dni) && (!q || f.nombre.toLowerCase().includes(q) || f.dni.includes(q)))
      .sort((a, b) => { const o = { faltan: 0, revisar: 1, sin_plan: 2, agendado: 3, realizado: 4 }; return o[a.control.estado] - o[b.control.estado] || a.nombre.localeCompare(b.nombre, 'es'); });
    el.innerHTML = filas.length ? `<ul class="pm-lista">${filas.map((f) => `<li><span class="pm-estado pm-t-${f.control.tono}">${f.control.ico} ${E(f.control.texto)}</span><span class="pm-grow"><b>${E(f.nombre)}</b><br><span class="pm-muted">${E(PM.textoResumenControl(f.control))}</span></span><button type="button" class="pm-btn pm-btn-mini" data-em="panel" data-dni="${E(f.dni)}">📊 Plan</button>${f.control.estado === 'sin_plan' ? `<button type="button" class="pm-btn pm-btn-mini" data-em="editar" data-dni="${E(f.dni)}">✎ Cargar</button>` : ''}</li>`).join('')}</ul>` : '<p class="pm-vacio">No hay pacientes en este grupo.</p>';
  }
  async function onClickEstado(e) {
    const b = e.target.closest('[data-em]'); if (!b || !EM) return;
    const a = b.dataset.em;
    if (a === 'mes') { EM.periodo = Number(b.dataset.d) > 0 ? PM.periodoSiguiente(EM.periodo) : PM.periodoAnterior(EM.periodo); document.querySelector('#pm-estado .pm-modal-b').innerHTML = '<div class="pm-carga">Calculando…</div>'; await calcularEstado(); return; }
    if (a === 'panel') { abrirPanel(b.dataset.dni, { periodo: EM.periodo }); return; }
    if (a === 'editar') { abrirEditor(b.dataset.dni, EM.periodo); return; }
    if (a === 'resolver') { const p = EM.periodo; cerrarModal('pm-estado'); abrirCompletar({ periodo: p }); return; }
    EM.filtro = a; pintarEstado();
  }

  // ── API pública ──────────────────────────────────────────────────────
  window.pmAbrirPanel = (dni, opts) => abrirPanel(dni, opts || {});
  window.pmAbrirPanelReserva = (reservaId) => abrirPanel(null, { reservaId });
  window.pmEditarPlan = (dni, periodo) => abrirEditor(dni, periodo);
  window.pmEstadoMes = (periodo) => abrirEstadoMes(periodo);
  window.pmCompletarMes = (opts) => abrirCompletar(opts || {});
  window.pmValidarAgenda = validarAgenda;
  window.pmResumenRegistro = resumenRegistro;
  window.pmTarjetaPaciente = tarjetaPaciente;
  window.pmCardFicha = cardFicha;
  return { abrirPanel, abrirEditor, abrirEstadoMes, abrirCompletar, validarAgenda, cargarPlanes };
}

