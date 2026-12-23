// Continuidad mensual (Pacientes y Fichas → 💚 Continuidad mensual) — interfaz.
// Lógica pura en ./continuidad.js. Acá se lee/escribe Firestore y se arma la
// pantalla. Nunca se envía nada solo: cada mensaje lo abre la persona en
// WhatsApp y se registra únicamente cuando confirma que lo envió.
//
// Colecciones (todas solo-admin en firestore.rules):
//   continuidadMensual/{YYYY-MM}__{idPaciente}  seguimiento del mes (1 por paciente y período)
//   continuidadPeriodos/{YYYY-MM}               foto de incluidos (renovación idempotente)
//   reencuentroPacientes/{idPaciente}           recuperación (compartido con Frecuentes)
//   comunicacionesPacientes/{auto}              historial (solo se agrega, nunca se edita)
//   preferenciasContacto/{idPaciente}           "No desea comunicaciones", nombre habitual
//   continuidadConfig/general                   ajustes, plantillas y plantilla por mes
//   continuidadPlantillasHist/{auto}            versiones de plantillas

import * as L from './continuidad.js';

const COL = { cont: 'continuidadMensual', per: 'continuidadPeriodos', rec: 'reencuentroPacientes', com: 'comunicacionesPacientes', pref: 'preferenciasContacto', cfg: 'continuidadConfig', hist: 'continuidadPlantillasHist' };
const RESERVA_MIN = 10; // minutos que dura la "reserva" de un contacto mientras se prepara
const VIGENCIA_MS = 90000;

let C = null; // contexto inyectado por admin.html
const S = {
  tab: 'continuidad', periodo: '', filtro: 'pendiente', q: '', grupo: '', futuros: '', ultima: '', orden: 'nombre', pagina: 0,
  recFiltro: 'todos', recQ: '', recGrupo: '', recDesde: '', recHasta: '', recOrden: 'inactividad', recPagina: 0,
  frecRango: 'todos', frecOrden: 'sesiones', frecVerTrat: false, frecPagina: 0,
  estRango: '3m', estDesde: '', estHasta: '', histQ: '', histTipo: '', histUsuario: '', histDesde: '', histHasta: '', histAccion: '',
  columnas: { tratamiento: true, sesiones: true, contacto: true, disp: false, obs: false, resp: false },
  cfg: L.normalizarConfig({}), plantillas: L.mezclarPlantillas({}), plantillasMes: {},
  base: null, leidoMs: 0, cargando: null, error: '', docsCont: [], docsRec: new Map(), prefs: new Map(), coms: null, incluidos: new Map(),
  plantillaSel: 'continuidad', ultimoUndo: null,
};
const esc = (s) => (C ? C.escapeHtml(String(s == null ? '' : s)) : String(s));
const ahora = () => Date.now();
const hoy = () => (C && C.hoy ? C.hoy() : L.hoyAR());
const usuario = () => (C && C.usuario ? C.usuario() : '') || 'admin';
const aviso = (m) => C && C.aviso(m);
const $ = (sel, raiz = document) => raiz.querySelector(sel);
const enc = encodeURIComponent, dec = decodeURIComponent;
const fmtMs = (ms) => (ms ? new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const iniciales = (n) => String(n || '?').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';
const chip = (estados, e) => { const x = estados[e] || { txt: e, color: 'gris' }; return `<span class="ct-chip ct-${x.color}">${esc(x.txt)}</span>`; };
const WA = '<svg class="ct-wa-ico" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.04 3C9.06 3 3.4 8.66 3.4 15.64c0 2.23.58 4.4 1.69 6.32L3.3 28.7l6.9-1.81a12.6 12.6 0 0 0 5.84 1.44h.01c6.98 0 12.64-5.66 12.64-12.64A12.56 12.56 0 0 0 16.04 3zm0 23.13h-.01a10.5 10.5 0 0 1-5.35-1.46l-.38-.23-4.1 1.07 1.1-3.99-.25-.41a10.46 10.46 0 0 1-1.6-5.57c0-5.8 4.72-10.51 10.53-10.51 2.81 0 5.45 1.1 7.43 3.09a10.44 10.44 0 0 1 3.08 7.43c0 5.8-4.72 10.52-10.55 10.52zm5.77-7.88c-.32-.16-1.87-.92-2.16-1.03-.29-.1-.5-.16-.71.16-.21.32-.82 1.03-1 1.24-.18.21-.37.24-.69.08-.32-.16-1.33-.49-2.54-1.57-.94-.84-1.57-1.87-1.75-2.19-.18-.32-.02-.49.14-.65.14-.14.32-.37.48-.55.16-.18.21-.32.32-.53.1-.21.05-.4-.03-.55-.08-.16-.71-1.71-.97-2.34-.26-.62-.52-.53-.71-.54h-.61c-.21 0-.55.08-.84.4-.29.32-1.1 1.08-1.1 2.63s1.13 3.05 1.29 3.26c.16.21 2.22 3.39 5.38 4.75.75.32 1.34.52 1.8.66.76.24 1.44.21 1.99.13.61-.09 1.87-.76 2.13-1.5.26-.74.26-1.37.18-1.5-.08-.13-.29-.21-.61-.37z"/></svg>';
const SIGUE = new Set(['continua', 'turnos', 'interesado', 'info', 'quiere_agendar', 'turno_agendado', 'recuperado']);
const NO_SIGUE = new Set(['no_continua', 'pausa', 'no_contactar', 'sin_interes']);
const tono = (e) => (SIGUE.has(e) ? 'ct-sigue' : NO_SIGUE.has(e) ? 'ct-nosigue' : e === 'pendiente' ? 'ct-pend' : '');
const quien = (email) => String(email || '').split('@')[0] || '—';

// ── Preferencias de visualización (por usuario, en este navegador) ──
const claveVista = () => 'ct_vista_' + usuario();
function guardarVista() { try { localStorage.setItem(claveVista(), JSON.stringify({ columnas: S.columnas, filtro: S.filtro, orden: S.orden, tab: S.tab, recOrden: S.recOrden, frecOrden: S.frecOrden })); } catch (_) {} }
function leerVista() { try { const v = JSON.parse(localStorage.getItem(claveVista()) || 'null'); if (v) { Object.assign(S.columnas, v.columnas || {}); ['filtro', 'orden', 'tab', 'recOrden', 'frecOrden'].forEach((k) => { if (v[k]) S[k] = v[k]; }); } } catch (_) {} }

// ── Lectura ─────────────────────────────────────────────────────────────
const F = () => C.F;
const ref = (col, id) => F().doc(C.db, col, id);
async function leerColeccion(col) { const s = await F().getDocs(F().collection(C.db, col)); return s.docs.map((d) => ({ id: d.id, ...d.data() })); }

async function cargar(forzar) {
  if (!forzar && S.base && ahora() - S.leidoMs < VIGENCIA_MS) return S.base;
  if (S.cargando) return S.cargando;
  S.cargando = (async () => {
    const [reservas, clientes, excl, cfgSnap, cont, rec, prefs, pers] = await Promise.all([
      C.fetchReservas(), leerColeccion('clients'), C.excluidos(), F().getDoc(ref(COL.cfg, 'general')),
      leerColeccion(COL.cont), leerColeccion(COL.rec), leerColeccion(COL.pref), leerColeccion(COL.per),
    ]);
    const cfg = cfgSnap.exists() ? cfgSnap.data() : {};
    S.cfg = L.normalizarConfig(cfg.config);
    S.plantillas = L.mezclarPlantillas(cfg.plantillas);
    S.plantillasMes = cfg.plantillasMes && typeof cfg.plantillasMes === 'object' ? cfg.plantillasMes : {};
    const hoyISO = hoy();
    const idx = L.indexarPacientes(reservas, { claveDe: C.claveDe, nombreDe: C.nombreDe, esActiva: C.esActiva, noCuenta: C.noCuenta, esBloqueo: C.esBloqueo, yaPaso: C.yaPaso });
    const fichas = clientes.map((c) => {
      const id = String(c.id || '');
      const archivado = !!c.redirigidoA || !C.esDniValido(id) || c.archivado === true || c.eliminado === true;
      const pref = c.planificacion && c.planificacion.preferencias ? c.planificacion.preferencias : null;
      return { clave: C.claveDni(id), nombre: C.nombreFicha(c) || id, telefono: c.phone || c.telefono || '', archivado, estadoFormal: c.seguimiento && c.seguimiento.estado || '', ausencias: pref && Array.isArray(pref.ausencias) ? pref.ausencias : [] };
    });
    S.docsCont = cont;
    S.docsRec = new Map(rec.map((d) => [d.clave, d]));
    S.prefs = new Map(prefs.map((d) => [d.clave, d]));
    S.incluidos = new Map(pers.map((p) => [p.id, new Set(Object.values(p.incluidos || {}).map((x) => x.clave))]));
    const pausas = new Map();
    cont.forEach((d) => { if (d.estado === 'pausa' && d.regreso) { const prev = pausas.get(d.clave); if (!prev || d.regreso > prev) pausas.set(d.clave, d.regreso); } });
    S.base = { reservas, idx, pacientes: L.unirPacientes(fichas, idx), excluidos: excl, pausas, hoyISO };
    S.leidoMs = ahora();
    S.error = '';
    return S.base;
  })().finally(() => { S.cargando = null; });
  return S.cargando;
}
const recargarPronto = () => { S.leidoMs = 0; };

function docsDelPeriodo(p) { return new Map(S.docsCont.filter((d) => d.periodo === p).map((d) => [d.clave, d])); }
function calcCont(p = S.periodo) {
  const b = S.base;
  return L.filasContinuidad({ pacientes: b.pacientes, idx: b.idx, docs: docsDelPeriodo(p), prefs: S.prefs, pausas: b.pausas, excluidos: b.excluidos, incluidosPrevios: S.incluidos.get(p) || new Set(), periodo: p, hoy: hoy(), config: S.cfg, numeroWA: C.numeroWA, tratamientoDe: C.tratamientoDe });
}
function calcRec() {
  const b = S.base;
  return L.filasReencuentro({ pacientes: b.pacientes, idx: b.idx, docsRec: S.docsRec, prefs: S.prefs, excluidos: b.excluidos, hoy: hoy(), ahoraMs: ahora(), config: S.cfg, numeroWA: C.numeroWA, tratamientoDe: C.tratamientoDe });
}
const periodoPorDefecto = () => (S.cfg.mesPredeterminado === 'actual' ? L.periodoDe(hoy()) : L.periodoSiguiente(hoy()));

// Renovación mensual: la primera vez que se abre un período actual o futuro
// se guarda la foto de incluidos. setDoc con merge → idempotente (abrirlo 2
// veces no duplica nada) y nunca toca períodos pasados ni sus registros.
async function renovarPeriodo(p, filas) {
  if (p < L.periodoDe(hoy())) return;
  const ya = S.incluidos.get(p) || new Set();
  const nuevos = filas.filter((f) => !ya.has(f.clave));
  if (!nuevos.length) return;
  const incluidos = {};
  nuevos.forEach((f) => { incluidos[L.idSeguro(f.clave)] = { clave: f.clave, nombre: f.nombre, desde: hoy() }; });
  const datos = { periodo: p, incluidos, actualizadoEn: ahora() };
  if (!S.incluidos.has(p)) datos.generadoEn = ahora();
  try {
    await F().setDoc(ref(COL.per, p), datos, { merge: true });
    S.incluidos.set(p, new Set([...ya, ...nuevos.map((f) => f.clave)]));
  } catch (e) { console.warn('Continuidad: no se pudo guardar la foto del período', e); }
}

// ── Escrituras con transacción (dos administradoras a la vez) ──────────
// Cada cambio guarda "deshacer" con los valores anteriores de los campos que
// toca; al deshacer se restauran y queda registrado en el historial.
async function actualizar(col, id, base, cambiar, { esperarEstado } = {}) {
  const r = ref(col, id);
  let previo = null, nuevo = null;
  await F().runTransaction(C.db, async (tx) => {
    const s = await tx.get(r);
    const cur = s.exists() ? s.data() : {};
    if (esperarEstado !== undefined && (cur.estado || 'pendiente') !== esperarEstado) {
      const e = new Error('conflicto'); e.conflicto = cur.estado || 'pendiente'; e.por = cur.actualizadoPor || ''; throw e;
    }
    const cambios = cambiar(cur);
    previo = {}; Object.keys(cambios).forEach((k) => { previo[k] = cur[k] === undefined ? null : cur[k]; });
    nuevo = { ...base, ...cambios, actualizadoEn: ahora(), actualizadoPor: usuario(), version: (cur.version || 0) + 1, deshacer: { campos: previo, en: ahora(), por: usuario() } };
    tx.set(r, nuevo, { merge: true });
  });
  return { previo, nuevo };
}
async function registrarCom(d) {
  try {
    await F().addDoc(F().collection(C.db, COL.com), { ...d, en: ahora(), enServidor: F().serverTimestamp(), usuario: usuario(), confirmado: true });
    if (S.coms) S.coms.unshift({ ...d, en: ahora(), usuario: usuario(), confirmado: true });
  } catch (e) { console.warn('Continuidad: no se pudo guardar el historial', e); }
}
function aplicarLocal(col, clave, periodo, nuevo) {
  if (col === COL.cont) {
    const i = S.docsCont.findIndex((d) => d.clave === clave && d.periodo === periodo);
    const fus = { ...(i >= 0 ? S.docsCont[i] : {}), ...nuevo };
    if (i >= 0) S.docsCont[i] = fus; else S.docsCont.push(fus);
  } else if (col === COL.rec) S.docsRec.set(clave, { ...(S.docsRec.get(clave) || {}), ...nuevo });
}
function errorEscritura(e) {
  if (e && e.conflicto) return aviso(`Otra persona ya actualizó esta paciente (ahora: ${(L.ESTADOS_CONT[e.conflicto] || L.ESTADOS_REC[e.conflicto] || { txt: e.conflicto }).txt}${e.por ? ', ' + quien(e.por) : ''}). Se actualizó la lista.`);
  console.error(e);
  aviso(/permission/i.test(String(e && (e.code || e.message))) ? 'Sin permiso para guardar: falta activar las reglas de Continuidad en Firebase.' : 'No se pudo guardar. Revisá la conexión e intentá de nuevo.');
}

// Reserva temporal del contacto (advierte a otra administradora).
async function reservarContacto(col, id, base) {
  const r = ref(col, id);
  let otro = null;
  try {
    await F().runTransaction(C.db, async (tx) => {
      const s = await tx.get(r);
      const cur = s.exists() ? s.data() : {};
      const rv = cur.reserva;
      if (rv && rv.hasta > ahora() && rv.por && rv.por !== usuario()) otro = rv;
      tx.set(r, { ...base, reserva: { por: usuario(), hasta: ahora() + RESERVA_MIN * 60000 } }, { merge: true });
    });
  } catch (e) { console.warn('Continuidad: reserva de contacto', e); }
  return otro;
}
async function liberarContacto(col, id) { try { await F().setDoc(ref(col, id), { reserva: null }, { merge: true }); } catch (_) {} }

// ── Insignia del menú: pendientes del período + seguimientos vencidos/hoy ──
export async function actualizarInsignia() {
  try {
    await cargar(false);
    const p = periodoPorDefecto();
    const { filas } = calcCont(p);
    const seg = L.seguimientos({ filasCont: filas, filasRec: calcRec(), hoy: hoy(), ahoraMs: ahora(), config: S.cfg });
    const n = filas.filter((f) => f.estado === 'pendiente').length + seg.vencidos.length + seg.hoy.length + seg.sinRespuesta.length;
    document.querySelectorAll('.ct-insignia').forEach((el) => { el.textContent = n > 99 ? '99+' : String(n); el.hidden = !n; el.title = n + ' gestiones pendientes'; });
    return n;
  } catch (e) { console.warn('Continuidad: insignia', e); return null; }
}

// ── Estilos (identidad del panel: variables de admin.html) ─────────────
const CSS = `
#ct-root{--ct-r:14px}
.ct-head{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;justify-content:space-between;margin:0 0 6px}
.ct-head h3{margin:0;font-family:'Playfair Display',serif;font-size:1.45em;color:var(--ink)}
.ct-head p{margin:4px 0 0;color:var(--ink-soft);font-size:13.5px;max-width:720px;line-height:1.45}
.ct-tabs{display:flex;gap:2px;overflow-x:auto;border-bottom:1px solid var(--border);margin:12px 0 16px;scrollbar-width:none}
.ct-tabs::-webkit-scrollbar{display:none}
.ct-tabs button{flex:0 0 auto;padding:10px 13px;border:0;background:none;font:inherit;font-size:13.5px;font-weight:700;color:var(--ink-soft);cursor:pointer;border-bottom:2.5px solid transparent;margin-bottom:-1px;display:flex;align-items:center;gap:6px}
.ct-tabs button.on{color:var(--forest);border-bottom-color:var(--forest)}
.ct-tabs button:focus-visible{outline:2px solid var(--forest);outline-offset:-2px;border-radius:8px}
.ct-n{display:inline-block;min-width:18px;padding:1px 6px;border-radius:9px;background:#d32f2f;color:#fff;font-size:11px;font-weight:800;text-align:center}
.ct-per{display:flex;align-items:center;gap:6px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:4px}
.ct-per button{width:34px;height:34px;border-radius:9px;border:0;background:none;font-size:16px;cursor:pointer;color:var(--ink)}
.ct-per button:hover{background:var(--surface-2)}
.ct-per select{border:0;background:none;font:inherit;font-weight:800;font-size:14.5px;color:var(--ink);padding:6px;cursor:pointer}
.ct-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:8px;margin:0 0 12px}
.ct-kpi{text-align:left;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:var(--surface);cursor:pointer;font:inherit;color:var(--ink);transition:border-color .15s,box-shadow .15s;position:relative}
.ct-kpi:hover{border-color:var(--forest)}
.ct-kpi.on{border-color:var(--forest);box-shadow:0 0 0 2px rgba(47,90,71,.16)}
.ct-kpi.urg{background:#c62828;border-color:#c62828;color:#fff}
.ct-kpi.urg span{color:#fff;opacity:.95}
.ct-kpi.urg i{background:#fff!important;box-shadow:0 0 0 3px rgba(255,255,255,.35);animation:ctlatido 1.8s ease-in-out infinite}
.ct-kpi.urg:hover{background:#b71c1c;border-color:#b71c1c}
.ct-kpi.urg.on{box-shadow:0 0 0 3px rgba(198,40,40,.28)}
@keyframes ctlatido{50%{box-shadow:0 0 0 6px rgba(255,255,255,0)}}
@media (prefers-reduced-motion:reduce){.ct-kpi.urg i{animation:none}}
.ct-kpi b{display:block;font-size:21px;line-height:1.15;font-variant-numeric:tabular-nums}
.ct-kpi span{font-size:11.5px;color:var(--ink-soft);font-weight:600;line-height:1.25;display:block}
.ct-kpi i{position:absolute;top:10px;right:10px;width:8px;height:8px;border-radius:50%}
.ct-prog{background:var(--surface);border:1px solid var(--border);border-radius:var(--ct-r);padding:13px 15px;margin:0 0 14px}
.ct-prog-t{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;font-size:14px;font-weight:700;color:var(--ink)}
.ct-prog-t small{font-weight:600;color:var(--ink-soft);font-size:12.5px}
.ct-barra{height:10px;border-radius:99px;background:var(--surface-2);overflow:hidden;margin:9px 0 8px;display:flex}
.ct-barra span{display:block;height:100%;transition:width .4s ease}
.ct-prog-l{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12px;color:var(--ink-soft)}
.ct-prog-l b{color:var(--ink)}
.ct-fin{display:flex;gap:12px;align-items:center;background:linear-gradient(135deg,#e9f5ee,#f7fbf8);border:1px solid #bfe0cc;border-radius:var(--ct-r);padding:14px 16px;margin:0 0 14px;color:#1f5a3d}
.ct-fin b{font-size:15px;display:block}.ct-fin span{font-size:13px}
.ct-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}
.ct-q{flex:1 1 220px;min-width:180px;box-sizing:border-box;padding:10px 14px 10px 38px;border:1.5px solid var(--border-strong);border-radius:12px;font:inherit;font-size:14px;background:var(--surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%2367806f' stroke-width='1.8'%3E%3Ccircle cx='7' cy='7' r='5'/%3E%3Cpath d='m14.5 14.5-4-4' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 13px center;color:var(--ink);outline:none}
.ct-q:focus,.ct-sel:focus,.ct-in:focus,.ct-ta:focus{border-color:var(--forest);box-shadow:0 0 0 3px rgba(47,90,71,.12);outline:none}
.ct-sel,.ct-in{padding:8px 10px;border:1.5px solid var(--border-strong);border-radius:10px;background:var(--surface);font:inherit;font-size:13px;color:var(--ink);min-height:38px;box-sizing:border-box}
.ct-filtros{display:flex;gap:6px;overflow-x:auto;padding:0 0 10px;scrollbar-width:thin}
.ct-f{flex:0 0 auto;padding:7px 12px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);font:inherit;font-size:12.5px;font-weight:700;color:var(--ink-soft);cursor:pointer;min-height:34px}
.ct-f.on{background:var(--forest);border-color:var(--forest);color:#fff}
.ct-f small{opacity:.75;margin-left:4px}
.ct-f.urg{border-color:#e57373;color:#c62828}.ct-f.urg small{opacity:1;font-weight:800}
.ct-f.urg.on{background:#c62828;border-color:#c62828;color:#fff}
.ct-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:10px;border:1.5px solid var(--border-strong);background:var(--surface);font:inherit;font-size:13px;font-weight:700;color:var(--ink);cursor:pointer;min-height:38px;text-decoration:none;white-space:nowrap}
.ct-btn:hover{border-color:var(--forest)}
.ct-btn:focus-visible{outline:2px solid var(--forest);outline-offset:2px}
.ct-btn.pri{background:var(--forest);border-color:var(--forest);color:#fff}
.ct-btn.wa{background:#25d366;border-color:#25d366;color:#fff;box-shadow:0 1px 2px rgba(18,140,74,.25)}
.ct-btn.wa:hover{background:#1ebe5b;border-color:#1ebe5b}
.ct-btn.wa:active{background:#128c4a;border-color:#128c4a}
.ct-wa-ico{width:17px;height:17px;flex:0 0 17px;display:block}
.ct-btn.mini .ct-wa-ico{width:15px;height:15px;flex-basis:15px}
.ct-wa-ico.xl{width:32px;height:32px;flex-basis:32px}
.ct-btn.mini{padding:6px 10px;min-height:32px;font-size:12.5px}
.ct-btn.ico{width:36px;padding:0;justify-content:center}
.ct-btn:disabled{opacity:.45;cursor:not-allowed}
.ct-lista{border:1px solid var(--border);border-radius:var(--ct-r);overflow:visible;background:var(--surface)}
.ct-tabla{width:100%;border-collapse:collapse;font-size:13px}
.ct-tabla th{background:var(--surface-2);text-align:left;padding:9px 10px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft);white-space:nowrap;font-weight:800}
.ct-tabla th:first-child{border-top-left-radius:var(--ct-r)}.ct-tabla th:last-child{border-top-right-radius:var(--ct-r)}
.ct-tabla td{padding:10px;border-top:1px solid var(--border);vertical-align:middle}
.ct-tabla tr.ct-marca td{background:#fffaf0}
.ct-tabla td[data-t="Sesiones"]{white-space:nowrap;font-variant-numeric:tabular-nums}
.ct-tabla tr.ct-sigue td:first-child{box-shadow:inset 4px 0 0 #2e9e5b}
.ct-tabla tr.ct-nosigue td:first-child{box-shadow:inset 4px 0 0 #d32f2f}
.ct-tabla tr.ct-pend td:first-child{box-shadow:inset 4px 0 0 #ef9a9a}
.ct-sigue .ct-nom,.ct-sigue .ct-nom button{color:#1e7a46}
.ct-sigue .ct-av{background:#d8f0e2;color:#1e7a46}
.ct-nosigue .ct-nom,.ct-nosigue .ct-nom button{color:#c62828}
.ct-nosigue .ct-av{background:#fde0dc;color:#c62828}
.ct-tabla td:last-child{width:1%;white-space:nowrap}
.ct-tabla td:last-child .ct-acc{flex-wrap:wrap;width:max-content;max-width:292px;margin-left:auto}
.ct-oculto{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.ct-pac{display:flex;gap:10px;align-items:center;min-width:180px}
.ct-av{flex:0 0 36px;width:36px;height:36px;border-radius:50%;background:var(--forest-soft);color:var(--forest);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px}
.ct-av.star{background:#fff3cc;color:#8a6400}
.ct-nom{font-weight:700;color:var(--ink);line-height:1.25}
.ct-nom button{all:unset;cursor:pointer;border-radius:4px}.ct-nom button:hover{text-decoration:underline}
.ct-nom button:focus-visible{outline:2px solid var(--forest)}
.ct-sub{display:block;font-size:11.5px;color:var(--ink-soft);font-weight:500;margin-top:1px}
.ct-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:800;white-space:nowrap}
.ct-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.85}
.ct-naranja{background:#fdebd8;color:#9a5200}.ct-urgente{background:#d32f2f;color:#fff;box-shadow:0 1px 3px rgba(211,47,47,.35)}.ct-urgente::before{opacity:1;background:#fff}.ct-azul{background:#e3eefb;color:#245a9b}.ct-verde{background:#e3f3ea;color:#256b48}
.ct-amarillo{background:#fdf4cf;color:#7a5d00}.ct-rojo{background:#fde5e1;color:#a33b3b}.ct-violeta{background:#efe7fb;color:#6a3fa0}.ct-gris{background:#eceeed;color:#4a5550}
.ct-tag{display:inline-block;margin:4px 4px 0 0;padding:1px 7px;border-radius:6px;font-size:11px;font-weight:700;background:#efe7fb;color:#6a3fa0}
.ct-tag.warn{background:#fde5e1;color:#a33b3b}.ct-tag.info{background:var(--surface-2);color:var(--ink-soft)}
.ct-acc{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap;align-items:center}
.ct-mas{position:relative}
.ct-menu{position:absolute;right:0;top:calc(100% + 4px);z-index:50;min-width:230px;background:var(--surface);border:1px solid var(--border);border-radius:12px;box-shadow:0 14px 34px rgba(20,40,30,.16);padding:6px;display:none}
.ct-menu.on{display:block}
.ct-menu button{display:flex;width:100%;gap:8px;align-items:center;text-align:left;padding:9px 10px;border:0;background:none;border-radius:8px;font:inherit;font-size:13px;color:var(--ink);cursor:pointer}
.ct-menu button:hover,.ct-menu button:focus-visible{background:var(--surface-2);outline:none}
.ct-vacio{padding:34px 18px;text-align:center;color:var(--ink-soft)}
.ct-vacio b{display:block;color:var(--ink);font-size:15px;margin-bottom:4px}
.ct-pag{display:flex;gap:8px;align-items:center;justify-content:center;padding:10px;font-size:12.5px;color:var(--ink-soft);border-top:1px solid var(--border)}
.ct-cargando{padding:40px;text-align:center;color:var(--ink-soft)}
.ct-cargando::before{content:"";display:block;width:28px;height:28px;margin:0 auto 10px;border-radius:50%;border:3px solid var(--forest-soft);border-top-color:var(--forest);animation:ctgiro .9s linear infinite}
@keyframes ctgiro{to{transform:rotate(360deg)}}
.ct-alerta{padding:14px 16px;border-radius:12px;background:#fde5e1;color:#7d2a2a;font-size:13.5px;line-height:1.5}
.ct-fuera{margin:10px 0 0;border:1px solid var(--border);border-radius:12px;background:var(--surface);padding:0 14px}
.ct-fuera>summary{cursor:pointer;padding:11px 0;font-weight:700;font-size:13px;color:var(--ink-soft)}
.ct-fuera ul{margin:0 0 12px;padding:0 0 0 18px;font-size:12.5px;color:var(--ink-soft);columns:2;column-gap:28px}
.ct-cols{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:var(--ink-soft);padding:4px 2px 10px}
.ct-cols label{display:flex;gap:5px;align-items:center;cursor:pointer}
.ct-seg-b{margin:0 0 18px}
.ct-seg-b h4{margin:0 0 8px;font-size:12.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-soft);display:flex;gap:8px;align-items:center}
.ct-seg-it{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:11px 13px;border:1px solid var(--border);border-radius:12px;background:var(--surface);margin:0 0 6px}
.ct-seg-it.venc{border-left:4px solid #c0392b}.ct-seg-it.hoy{border-left:4px solid var(--forest)}.ct-seg-it.alerta{border-left:4px solid #d68910}
.ct-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.ct-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--ct-r);padding:15px 16px}
.ct-card h4{margin:0 0 10px;font-size:14px;color:var(--ink)}
.ct-card p.def{margin:8px 0 0;font-size:11.5px;color:var(--ink-soft);line-height:1.45}
.ct-met{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}
.ct-met div{padding:8px 10px;border-radius:10px;background:var(--surface-2)}
.ct-met b{display:block;font-size:18px;font-variant-numeric:tabular-nums}.ct-met span{font-size:11.5px;color:var(--ink-soft)}
.ct-chart{display:flex;flex-direction:column;gap:7px}
.ct-chart-f{display:grid;grid-template-columns:96px 1fr 62px;gap:8px;align-items:center;font-size:12px}
.ct-chart-f .pista{height:14px;border-radius:5px;background:var(--surface-2);display:flex;overflow:hidden}
.ct-chart-f .pista span{display:block;height:100%}
.ct-chart-f em{font-style:normal;text-align:right;font-variant-numeric:tabular-nums;color:var(--ink-soft)}
.ct-ley{display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--ink-soft);margin:0 0 8px}
.ct-ley i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px}
.ct-tl{position:relative;margin:4px 0 0 6px;padding:0 0 0 18px;border-left:2px solid var(--border)}
.ct-tl-m{margin:12px 0 6px -20px;font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-soft);background:var(--surface);padding:2px 0 2px 20px}
.ct-tl-i{position:relative;margin:0 0 9px;font-size:13px;line-height:1.4}
.ct-tl-i::before{content:"";position:absolute;left:-24px;top:5px;width:10px;height:10px;border-radius:50%;background:var(--forest);box-shadow:0 0 0 3px var(--surface)}
.ct-tl-i small{display:block;color:var(--ink-soft);font-size:11.5px}
.ct-form label.ct-l{display:block;font-size:11.5px;font-weight:800;letter-spacing:.04em;color:var(--ink-soft);margin:13px 0 6px;text-transform:uppercase}
.ct-form .ct-in,.ct-form .ct-sel{width:100%}
.ct-ta{width:100%;box-sizing:border-box;min-height:220px;padding:12px;border:1.5px solid var(--border-strong);border-radius:12px;font:inherit;font-size:14px;line-height:1.5;color:var(--ink);resize:vertical;background:var(--surface)}
.ct-ta.corta{min-height:74px}
.ct-ops{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px}
.ct-op{position:relative;cursor:pointer}
.ct-op input{position:absolute;opacity:0}
.ct-op span{display:block;padding:9px 11px;border:1.5px solid var(--border);border-radius:10px;font-size:13px;font-weight:600}
.ct-op input:checked+span{border-color:var(--forest);background:var(--forest-soft)}
.ct-op input:focus-visible+span{outline:2px solid var(--forest);outline-offset:2px}
.ct-pills{display:flex;flex-wrap:wrap;gap:6px}
.ct-pill{position:relative;cursor:pointer}
.ct-pill input{position:absolute;opacity:0}
.ct-pill span{display:inline-block;padding:7px 11px;border:1.5px solid var(--border-strong);border-radius:999px;font-size:12.5px;font-weight:700;color:var(--ink-soft)}
.ct-pill input:checked+span{background:var(--forest);border-color:var(--forest);color:#fff}
.ct-pill input:focus-visible+span{outline:2px solid var(--forest);outline-offset:2px}
.ct-2c{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.ct-sw{display:flex;gap:8px;align-items:center;font-size:13px;cursor:pointer;padding:4px 0}
.ct-wa-prev{background:#efeae2;border-radius:12px;padding:14px;max-height:300px;overflow:auto}
.ct-wa-burb{background:#d9fdd3;border-radius:10px 10px 2px 10px;padding:9px 11px;font-size:13.5px;line-height:1.45;color:#111b21;white-space:pre-wrap;word-wrap:break-word;box-shadow:0 1px .5px rgba(0,0,0,.13);margin-left:auto;max-width:94%}
.ct-vars{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 8px}
.ct-vars button{padding:4px 9px;border-radius:7px;border:1px dashed var(--border-strong);background:var(--surface-2);font:600 12px/1.3 ui-monospace,Menlo,monospace;color:var(--ink);cursor:pointer}
.ct-nota{font-size:12.5px;color:var(--ink-soft);line-height:1.45;margin:10px 0 0}
.ct-adv{padding:10px 12px;border-radius:10px;font-size:13px;line-height:1.45;margin:0 0 10px}
.ct-adv.warn{background:#fdf4cf;color:#6b5100}.ct-adv.err{background:#fde5e1;color:#7d2a2a}.ct-adv.ok{background:#e3f3ea;color:#1f5a3d}
.ct-modal-bg{position:fixed;inset:0;z-index:100000;background:rgba(16,30,22,.45);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:14px}
.ct-modal{width:min(720px,100%);max-height:calc(100vh - 28px);overflow:auto;background:var(--surface,#fff);border-radius:20px;box-shadow:0 30px 80px rgba(10,24,16,.3);padding:22px 22px 18px;color:var(--ink);box-sizing:border-box}
.ct-modal.chico{width:min(470px,100%)}
.ct-modal h3{margin:0 0 2px;font-family:'Playfair Display',serif;font-size:1.3em}
.ct-modal .ct-msub{margin:0 0 14px;color:var(--ink-soft);font-size:13px}
.ct-modal-pie{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}
.ct-ficha-d{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:6px 14px;font-size:12.5px;margin:0 0 12px;padding:10px 12px;border-radius:12px;background:var(--surface-2)}
.ct-ficha-d b{display:block;font-size:13.5px;color:var(--ink);word-break:break-word}
.ct-ficha-d span{color:var(--ink-soft)}
.ct-confirm-ops{display:grid;gap:8px;margin-top:6px}
.ct-confirm-ops .ct-btn{justify-content:center;min-height:46px;font-size:14px}
.ct-plist{display:flex;flex-direction:column;gap:4px}
.ct-plist button{display:flex;justify-content:space-between;gap:8px;text-align:left;padding:9px 11px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font:inherit;font-size:13px;cursor:pointer;color:var(--ink)}
.ct-plist button.on{border-color:var(--forest);background:var(--forest-soft);font-weight:700}
.ct-plist small{color:var(--ink-soft)}
.ct-cfg{display:grid;grid-template-columns:250px 1fr;gap:16px}
.ct-num{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px 14px}
.ct-num label{font-size:12.5px;color:var(--ink-soft);display:flex;flex-direction:column;gap:4px}
.ct-star{color:#c99700;font-size:14px}
@media (max-width:860px){
 .ct-cfg{grid-template-columns:1fr}
 .ct-lista{border:0;background:none}
 .ct-tabla thead{display:none}
 .ct-tabla,.ct-tabla tbody,.ct-tabla tr,.ct-tabla td{display:block;width:100%;box-sizing:border-box}
 .ct-tabla tr{background:var(--surface);border:1px solid var(--border);border-radius:14px;margin:0 0 10px;padding:6px 4px}
 .ct-tabla td{border:0;padding:5px 10px}
 .ct-tabla td[data-t]::before{content:attr(data-t);display:block;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-soft)}
 .ct-acc{justify-content:flex-start;padding-top:4px}
 .ct-2c{grid-template-columns:1fr}
 .ct-fuera ul{columns:1}
 .ct-modal{padding:18px 15px 14px;border-radius:18px}
 .ct-modal-pie .ct-btn{flex:1 1 auto;justify-content:center}
 .ct-pag{border:0}
}
@media print{
 body *{visibility:hidden}
 #ct-imprimir,#ct-imprimir *{visibility:visible}
 #ct-imprimir{position:absolute;inset:0 auto auto 0;width:100%}
}
@media (prefers-reduced-motion:reduce){.ct-barra span{transition:none}.ct-cargando::before{animation:none}}
`;
function asegurarCss() { if (!document.getElementById('ct-css')) { const s = document.createElement('style'); s.id = 'ct-css'; s.textContent = CSS; document.head.appendChild(s); } }

// ── Estructura ─────────────────────────────────────────────────────────
const TABS = [['continuidad', 'Continuidad de pacientes'], ['reencuentro', 'Reencuentro'], ['frecuentes', 'Pacientes frecuentes'], ['seguimientos', 'Seguimientos programados'], ['estadisticas', 'Estadísticas'], ['historial', 'Historial'], ['config', 'Configuración y mensajes']];
const raiz = () => document.getElementById('ct-root');

export async function abrir(tab) {
  asegurarCss();
  const r = raiz(); if (!r) return;
  if (!S.periodo) leerVista();
  if (tab) S.tab = tab;
  if (!r.dataset.listo) {
    r.dataset.listo = '1';
    r.addEventListener('click', onClick); r.addEventListener('input', onInput); r.addEventListener('change', onChange);
    document.addEventListener('click', (e) => { if (!e.target.closest('.ct-mas')) cerrarMenus(); });
  }
  r.innerHTML = cabecera() + '<div id="ct-cuerpo"><div class="ct-cargando">Leyendo pacientes y sesiones…</div></div>';
  try { await cargar(false); }
  catch (e) {
    console.error('Continuidad:', e);
    const permiso = /permission|insufficient/i.test(String(e && (e.code || e.message)));
    $('#ct-cuerpo').innerHTML = `<div class="ct-alerta">${permiso ? '<b>Falta activar los permisos de este módulo en Firebase.</b><br>Pegá las reglas nuevas de <code>firestore.rules</code> (colecciones de Continuidad) en la consola de Firebase y volvé a abrir esta sección.' : 'No se pudieron leer los datos (' + esc(e && (e.code || e.message) || 'sin conexión') + ').'}</div><p><button class="ct-btn" data-acc="reintentar">Reintentar</button></p>`;
    return;
  }
  if (!S.periodo) S.periodo = periodoPorDefecto();
  render();
}
function cabecera() {
  return `<div class="ct-head"><div><h3>Continuidad mensual</h3><p>Organizá la agenda del mes con tiempo, consultá a cada paciente si continúa y recuperá a quienes dejaron de venir. Cada mensaje se envía a mano desde WhatsApp y solo queda registrado cuando confirmás que salió.</p></div>
  <div class="ct-acc"><button class="ct-btn" data-acc="actualizar" title="Volver a leer los datos">↻ Actualizar</button></div></div>
  <nav class="ct-tabs" role="tablist" aria-label="Secciones de Continuidad">${TABS.map(([id, t]) => `<button type="button" role="tab" data-tab="${id}" class="${S.tab === id ? 'on' : ''}" aria-selected="${S.tab === id}">${esc(t)}<span class="ct-n" data-n="${id}" hidden></span></button>`).join('')}</nav>`;
}
function render() {
  const r = raiz(); if (!r || !S.base) return;
  r.querySelectorAll('.ct-tabs [data-tab]').forEach((b) => { const on = b.dataset.tab === S.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  const cuerpo = $('#ct-cuerpo'); if (!cuerpo) return;
  const foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.campo : null;
  const sel = foco && document.activeElement.selectionStart;
  try {
    cuerpo.innerHTML = S.tab === 'reencuentro' ? vistaReencuentro(false) : S.tab === 'frecuentes' ? vistaReencuentro(true) : S.tab === 'seguimientos' ? vistaSeguimientos()
      : S.tab === 'estadisticas' ? vistaEstadisticas() : S.tab === 'historial' ? vistaHistorial() : S.tab === 'config' ? vistaConfig() : vistaContinuidad();
  } catch (e) { console.error(e); cuerpo.innerHTML = '<div class="ct-alerta">Ocurrió un error al dibujar esta sección.</div>'; }
  if (foco) { const el = cuerpo.querySelector(`[data-campo="${foco}"]`); if (el) { el.focus(); try { if (sel != null) el.setSelectionRange(sel, sel); } catch (_) {} } }
  contadoresTabs();
  if ((S.tab === 'historial' || S.tab === 'estadisticas') && !S.coms) cargarComs();
}
function contadoresTabs() {
  try {
    const rec = calcRec();
    const seg = L.seguimientos({ filasCont: calcCont(periodoPorDefecto()).filas, filasRec: rec, hoy: hoy(), ahoraMs: ahora(), config: S.cfg });
    const n = { continuidad: calcCont(S.periodo).filas.filter((f) => f.estado === 'pendiente').length, reencuentro: rec.filter((f) => f.candidato && !f.ultimoContacto && f.habilitado).length, seguimientos: seg.vencidos.length + seg.hoy.length + seg.sinRespuesta.length };
    document.querySelectorAll('#ct-root [data-n]').forEach((el) => { const v = n[el.dataset.n]; el.hidden = !v; el.textContent = v || ''; });
  } catch (_) {}
  actualizarInsigniaLocal();
}
function actualizarInsigniaLocal() {
  try {
    const { filas } = calcCont(periodoPorDefecto());
    const seg = L.seguimientos({ filasCont: filas, filasRec: calcRec(), hoy: hoy(), ahoraMs: ahora(), config: S.cfg });
    const n = filas.filter((f) => f.estado === 'pendiente').length + seg.vencidos.length + seg.hoy.length + seg.sinRespuesta.length;
    document.querySelectorAll('.ct-insignia').forEach((el) => { el.textContent = n > 99 ? '99+' : String(n); el.hidden = !n; el.title = n + ' gestiones pendientes'; });
  } catch (_) {}
}

// ── Vista: Continuidad de pacientes ────────────────────────────────────
const KPIS = [
  ['total', 'Pacientes incluidos', 'todos', '#2f5a47'], ['pendientes', 'Pendientes de contactar', 'pendiente', '#d32f2f'], ['enviados', 'Mensajes enviados', 'enviados', '#2e86de'],
  ['esperando', 'Esperando respuesta', 'esperando', '#2e86de'], ['continuan', 'Continúan', 'continua', '#27ae60'], ['indecisos', 'Todavía no decidieron', 'indeciso', '#d4ac0d'],
  ['pausa', 'En pausa', 'pausa', '#c0392b'], ['noContinuan', 'No continúan', 'no_continua', '#c0392b'], ['turnos', 'Turnos confirmados', 'turnos', '#8e44ad'], ['sinTelefono', 'Sin teléfono válido', 'sin_tel', '#7f8c8d'],
];
const FILTROS_EXTRA = { enviados: { txt: 'Mensajes enviados', fn: (f) => !!(f.doc && f.doc.enviadoEn) }, turnos: { txt: 'Turnos confirmados', fn: (f) => f.estado === 'turnos' }, sin_tel: { txt: 'Sin teléfono válido', fn: (f) => !f.numero }, revisar: { txt: 'Revisar más tarde', fn: (f) => f.revisar } };
const filtroCont = (k) => L.FILTROS_CONT[k] || FILTROS_EXTRA[k] || L.FILTROS_CONT.pendiente;
const sinTildes = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const coincide = (f, q) => { if (!q) return true; const d = q.replace(/\D/g, ''); return sinTildes(f.nombre + ' ' + f.telefono + ' ' + f.tratamiento).includes(q) || (d.length >= 3 && (f.numero || '').includes(d)); };

function filasVisiblesCont(filas) {
  const q = sinTildes(S.q.trim());
  const h = hoy();
  let l = filas.filter(filtroCont(S.filtro).fn).filter((f) => coincide(f, q));
  if (S.grupo) l = l.filter((f) => f.grupo === S.grupo);
  if (S.futuros === 'con') l = l.filter((f) => !!f.proximo); else if (S.futuros === 'sin') l = l.filter((f) => !f.proximo);
  if (S.ultima === '30') l = l.filter((f) => f.ultima && L.diasEntre(f.ultima, h) <= 30);
  else if (S.ultima === 'mas30') l = l.filter((f) => !f.ultima || L.diasEntre(f.ultima, h) > 30);
  else if (S.ultima === 'sin_contacto') l = l.filter((f) => !f.ultimoContacto);
  const ord = { nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es'), ultima: (a, b) => (b.ultima || '').localeCompare(a.ultima || ''), contacto: (a, b) => (b.ultimoContacto || 0) - (a.ultimoContacto || 0), proximo: (a, b) => (a.proximo || '9').localeCompare(b.proximo || '9') }[S.orden] || ((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return l.sort((a, b) => (Number(b.revisar) - Number(a.revisar)) || ord(a, b));
}
function opcionesPeriodo() {
  const base = L.periodoDe(hoy()), op = [];
  for (let i = -12; i <= 6; i++) op.push(L.sumarMeses(base, i));
  if (!op.includes(S.periodo)) op.push(S.periodo);
  return op.sort().map((p) => `<option value="${p}" ${p === S.periodo ? 'selected' : ''}>${esc(L.etiquetaPeriodo(p))}</option>`).join('');
}
const etqGrupo = (g) => (C.etiquetaGrupo ? C.etiquetaGrupo(g) : g);
function vistaContinuidad() {
  const { filas, fuera } = calcCont(S.periodo);
  renovarPeriodo(S.periodo, filas);
  const m = L.metricasContinuidad(filas);
  const vis = filasVisiblesCont(filas);
  const pp = S.cfg.porPagina, pags = Math.max(1, Math.ceil(vis.length / pp));
  if (S.pagina >= pags) S.pagina = pags - 1;
  const pag = vis.slice(S.pagina * pp, (S.pagina + 1) * pp);
  const pasado = S.periodo < L.periodoDe(hoy());
  const grupos = [...new Set(filas.map((f) => f.grupo).filter(Boolean))].sort();
  const anchos = m.total ? [m.confirmados, m.respondidos - m.confirmados, m.contactados - m.respondidos].map((n) => Math.max(0, (n / m.total) * 100)) : [0, 0, 0];
  const plantillaMes = S.plantillasMes[S.periodo] && S.plantillasMes[S.periodo].continuidad;
  return `
  <div class="ct-bar" style="justify-content:space-between">
    <div class="ct-per" role="group" aria-label="Período que se organiza">
      <button type="button" data-acc="per" data-d="-1" aria-label="Mes anterior">‹</button>
      <select data-campo="periodo" aria-label="Mes y año">${opcionesPeriodo()}</select>
      <button type="button" data-acc="per" data-d="1" aria-label="Mes siguiente">›</button>
    </div>
    <div class="ct-acc">
      ${plantillaMes && S.plantillas[plantillaMes] ? `<span class="ct-sub">Plantilla del mes: <b>${esc(S.plantillas[plantillaMes].nombre)}</b></span>` : ''}
      <button class="ct-btn" data-acc="imprimir">🖨 Imprimir pendientes</button>
      <button class="ct-btn" data-acc="csv-cont">⬇ Excel / CSV</button>
    </div>
  </div>
  ${pasado ? '<div class="ct-adv warn">Estás viendo un período pasado: sus registros se conservan tal como quedaron.</div>' : ''}
  <div class="ct-kpis" role="group" aria-label="Indicadores del período (tocá uno para filtrar)">${KPIS.map(([k, t, f, col]) => `<button type="button" class="ct-kpi ${S.filtro === f ? 'on' : ''} ${f === 'pendiente' && m[k] ? 'urg' : ''}" data-acc="filtro" data-f="${f}" aria-pressed="${S.filtro === f}"><i style="background:${col}" aria-hidden="true"></i><b>${m[k]}</b><span>${esc(t)}</span></button>`).join('')}</div>
  <div class="ct-prog">
    <div class="ct-prog-t"><span>Se contactaron ${m.contactados} de ${m.total} pacientes</span><small>${m.pctContactados}% contactado</small></div>
    <div class="ct-barra" role="img" aria-label="${m.confirmados} confirmaron, ${m.respondidos - m.confirmados} respondieron otra cosa, ${m.contactados - m.respondidos} todavía sin responder"><span style="width:${anchos[0]}%;background:#27ae60"></span><span style="width:${anchos[1]}%;background:#d4ac0d"></span><span style="width:${anchos[2]}%;background:#2e86de"></span></div>
    <div class="ct-prog-l"><span><b>${m.pctRespuestas}%</b> de respuestas (sobre contactados)</span><span><b>${m.pctContinuidad}%</b> continuidad confirmada (sobre ${m.total} incluidos)</span><span><b>${m.pctContinuidadRespondidos}%</b> continúa entre quienes respondieron</span><span><b>${m.restantes}</b> por contactar</span></div>
  </div>
  ${m.total && !m.pendientes ? `<div class="ct-fin" role="status"><span style="font-size:26px" aria-hidden="true">🤩</span><div><b>¡Excelente trabajo! 🤩 Ya completaste los contactos pendientes de este período.</b><span>${m.esperando ? `Quedan <b>${m.esperando}</b> respuesta${m.esperando === 1 ? '' : 's'} por registrar.` : 'No quedan respuestas por registrar.'}</span></div></div>` : ''}
  <div class="ct-filtros" aria-label="Estado">${Object.entries(L.FILTROS_CONT).concat([['revisar', FILTROS_EXTRA.revisar]]).map(([k, f]) => `<button type="button" class="ct-f ${S.filtro === k ? 'on' : ''} ${k === 'pendiente' ? 'urg' : ''}" data-acc="filtro" data-f="${k}" aria-pressed="${S.filtro === k}">${esc(f.txt)}<small>${filas.filter(f.fn).length}</small></button>`).join('')}</div>
  <div class="ct-bar">
    <input class="ct-q" type="search" placeholder="Buscar por nombre, teléfono o tratamiento…" value="${esc(S.q)}" data-campo="q" aria-label="Buscar paciente">
    <select class="ct-sel" data-campo="grupo" aria-label="Tratamiento"><option value="">Todos los tratamientos</option>${grupos.map((g) => `<option value="${esc(g)}" ${S.grupo === g ? 'selected' : ''}>${esc(etqGrupo(g))}</option>`).join('')}</select>
    <select class="ct-sel" data-campo="futuros" aria-label="Turnos futuros"><option value="">Con y sin turnos futuros</option><option value="con" ${S.futuros === 'con' ? 'selected' : ''}>Con turnos futuros</option><option value="sin" ${S.futuros === 'sin' ? 'selected' : ''}>Sin turnos futuros</option></select>
    <select class="ct-sel" data-campo="ultima" aria-label="Última sesión o contacto"><option value="">Cualquier fecha</option><option value="30" ${S.ultima === '30' ? 'selected' : ''}>Sesión en los últimos 30 días</option><option value="mas30" ${S.ultima === 'mas30' ? 'selected' : ''}>Última sesión hace +30 días</option><option value="sin_contacto" ${S.ultima === 'sin_contacto' ? 'selected' : ''}>Sin contacto este período</option></select>
    <select class="ct-sel" data-campo="orden" aria-label="Ordenar"><option value="nombre" ${S.orden === 'nombre' ? 'selected' : ''}>Orden: A → Z</option><option value="ultima" ${S.orden === 'ultima' ? 'selected' : ''}>Última sesión</option><option value="contacto" ${S.orden === 'contacto' ? 'selected' : ''}>Último contacto</option><option value="proximo" ${S.orden === 'proximo' ? 'selected' : ''}>Próximo turno</option></select>
  </div>
  <details><summary class="ct-sub" style="cursor:pointer;margin:0 0 6px;display:list-item">Columnas visibles</summary><div class="ct-cols">${[['tratamiento', 'Tratamiento'], ['sesiones', 'Última sesión y próximo turno'], ['contacto', 'Último contacto'], ['disp', 'Disponibilidad'], ['obs', 'Observaciones'], ['resp', 'Responsable']].map(([k, t]) => `<label><input type="checkbox" data-col="${k}" ${S.columnas[k] ? 'checked' : ''}> ${t}</label>`).join('')}</div></details>
  <div class="ct-lista">${pag.length ? tablaCont(pag) : vacioCont(filas)}
  ${pags > 1 ? `<div class="ct-pag"><button class="ct-btn mini" data-acc="pag" data-d="-1" ${S.pagina ? '' : 'disabled'}>‹ Anterior</button>Página ${S.pagina + 1} de ${pags} · ${vis.length} pacientes<button class="ct-btn mini" data-acc="pag" data-d="1" ${S.pagina < pags - 1 ? '' : 'disabled'}>Siguiente ›</button></div>` : ''}</div>
  ${fuera.length ? `<details class="ct-fuera"><summary>${fuera.length} paciente${fuera.length === 1 ? '' : 's'} activa${fuera.length === 1 ? '' : 's'} no incluida${fuera.length === 1 ? '' : 's'} este mes (y por qué)</summary><ul>${fuera.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map((x) => `<li><b>${esc(x.nombre)}</b> — ${esc(x.motivo)}</li>`).join('')}</ul></details>` : ''}
  <p class="ct-nota">Incluye a todas las pacientes activas: sesión de tratamiento en los últimos ${S.cfg.mesesActividad} meses o turno futuro (Jornada Doc, consulta inicial, bronceado y depilación no cuentan). Quedan afuera la lista de suspensión, quienes pidieron no recibir mensajes, las pausas vigentes y las fichas archivadas.</p>`;
}
function vacioCont(filas) {
  if (!filas.length) return '<div class="ct-vacio"><b>No hay pacientes activas para este período.</b>Cuando haya sesiones recientes o turnos futuros, aparecen acá solas.</div>';
  if (S.filtro === 'pendiente' && !S.q) return '<div class="ct-vacio"><b>No quedan pendientes de contactar 🎉</b>Revisá «Esperando respuesta» para registrar lo que te contesten.</div>';
  return '<div class="ct-vacio"><b>No hay pacientes con estos filtros.</b>Probá con otro estado o borrá la búsqueda.</div>';
}
function tablaCont(l) {
  const c = S.columnas, ms = ahora();
  return `<table class="ct-tabla"><thead><tr><th>Paciente</th>${c.tratamiento ? '<th>Tratamiento</th>' : ''}${c.sesiones ? '<th>Sesiones</th>' : ''}<th>Estado</th>${c.disp ? '<th>Disponibilidad</th>' : ''}${c.obs ? '<th>Observaciones</th>' : ''}${c.resp ? '<th>Responsable</th>' : ''}<th><span class="ct-oculto">Acciones</span></th></tr></thead><tbody>
  ${l.map((f) => { const k = enc(f.clave); return `<tr class="${f.revisar ? 'ct-marca' : ''} ${tono(f.estado)}">
    <td><div class="ct-pac"><span class="ct-av" aria-hidden="true">${esc(iniciales(f.nombre))}</span><div><div class="ct-nom"><button type="button" data-acc="ficha" data-k="${k}" title="Abrir ficha">${esc(f.nombre)}</button>${f.revisar ? ' <span title="Marcada para revisar más tarde">🔖</span>' : ''}</div><span class="ct-sub">${f.numero ? esc(f.telefono) : '<span class="ct-tag warn">Sin teléfono válido</span>'}</span></div></div></td>
    ${c.tratamiento ? `<td data-t="Tratamiento">${esc(f.tratamiento || '—')}</td>` : ''}
    ${c.sesiones ? `<td data-t="Sesiones"><span class="ct-sub" style="margin:0">Última</span>${L.fechaCorta(f.ultima)}<span class="ct-sub">Próximo: ${f.proximo ? L.fechaCorta(f.proximo.slice(0, 10)) + ' ' + esc(f.proximo.slice(11)) : '—'}</span></td>` : ''}
    <td data-t="Estado">${chip(L.ESTADOS_CONT, f.estado)}${f.turnosMes ? `<br><span class="ct-tag">📅 ${f.turnosMes} turno${f.turnosMes === 1 ? '' : 's'} en ${esc(L.nombreMes(S.periodo))}</span>` : ''}${f.proximoContacto ? `<br><span class="ct-tag info">⏰ Contactar ${L.fechaCorta(f.proximoContacto)}</span>` : ''}${c.contacto && f.ultimoContacto ? `<span class="ct-sub">${f.doc.ultimoTipo === 'recordatorio' ? 'Recordatorio' : f.doc.ultimoTipo === 'seguimiento' ? 'Seguimiento' : 'Consulta'} ${esc(L.haceTexto(f.ultimoContacto, ms))}${f.recordatorios ? ' · ' + f.recordatorios + ' recordatorio' + (f.recordatorios === 1 ? '' : 's') : ''}</span>` : ''}</td>
    ${c.disp ? `<td data-t="Disponibilidad">${esc(L.textoDisponibilidad(f.disponibilidad)) || '—'}</td>` : ''}
    ${c.obs ? `<td data-t="Observaciones">${esc(f.obs) || '—'}</td>` : ''}
    ${c.resp ? `<td data-t="Responsable">${esc(quien(f.responsable))}</td>` : ''}
    <td><div class="ct-acc">
      ${f.numero && f.estado !== 'no_contactar' && !f.restringido ? `<button class="ct-btn wa mini" data-acc="wa" data-modo="continuidad" data-k="${k}" aria-label="WhatsApp a ${esc(f.nombre)}">${WA}WhatsApp</button>` : ''}
      <button class="ct-btn mini" data-acc="resp" data-modo="continuidad" data-k="${k}" title="Registrar respuesta">📝 Respuesta</button>
      ${f.turnosMes && f.estado === 'pendiente' ? `<button class="ct-btn mini" data-acc="confirmar-turnos" data-k="${k}" title="Ya tiene turnos en el mes: marcar la continuidad como confirmada sin enviar mensaje">✓ Confirmar</button>` : ''}
      ${['continua', 'turnos'].includes(f.estado) ? `<button class="ct-btn mini" data-acc="agendar" data-modo="continuidad" data-k="${k}">📅 Agendar turno</button>` : ''}
      ${menuMas('continuidad', f)}
    </div></td></tr>`; }).join('')}</tbody></table>`;
}
function menuMas(modo, f) {
  const k = enc(f.clave);
  const it = [
    ['ficha', '👤 Ver ficha'], ['agendar', '📅 Agendar turno'], f.telefono ? ['copiar-tel', '📋 Copiar teléfono'] : null,
    modo === 'continuidad' ? ['revisar', f.revisar ? '🔖 Quitar «revisar más tarde»' : '🔖 Revisar más tarde'] : null,
    ['obs', '📝 Observación interna'], ['programar', '⏰ Programar contacto'],
    f.doc && f.doc.deshacer ? ['deshacer', '↩ Deshacer último cambio'] : null,
    ['historial-p', '🕘 Historial de comunicaciones'],
    f.estado !== 'no_contactar' ? ['no-contactar', '🚫 No desea comunicaciones'] : ['si-contactar', '✅ Volver a permitir comunicaciones'],
  ].filter(Boolean);
  return `<div class="ct-mas"><button type="button" class="ct-btn ico mini" data-acc="menu" aria-haspopup="menu" aria-expanded="false" aria-label="Más acciones para ${esc(f.nombre)}">⋯</button><div class="ct-menu" role="menu">${it.map(([a, t]) => `<button type="button" role="menuitem" data-acc="${a}" data-modo="${modo}" data-k="${k}">${t}</button>`).join('')}</div></div>`;
}
function cerrarMenus() { document.querySelectorAll('#ct-root .ct-menu.on').forEach((m) => { m.classList.remove('on'); const b = m.previousElementSibling; if (b) b.setAttribute('aria-expanded', 'false'); }); }

// ── Vista: Reencuentro / Pacientes frecuentes (comparten registros) ────
function filasVisiblesRec(frec) {
  let l = calcRec();
  const q = sinTildes((frec ? '' : S.recQ).trim());
  if (frec) {
    l = l.filter((f) => f.frecuente && (f.candidato || f.estado === 'recuperado' || f.ultimoContacto)).filter(L.RANGOS_FREC[S.frecRango] ? L.RANGOS_FREC[S.frecRango].fn : () => true);
    const ord = { sesiones: (a, b) => b.sesiones - a.sesiones, inactividad: (a, b) => b.dias - a.dias, nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es') }[S.frecOrden];
    return l.sort(ord || ((a, b) => b.sesiones - a.sesiones));
  }
  l = l.filter((f) => (L.FILTROS_REC[S.recFiltro] || L.FILTROS_REC.todos).fn(f)).filter((f) => coincide(f, q));
  if (S.recGrupo) l = l.filter((f) => f.grupo === S.recGrupo);
  if (S.recDesde) l = l.filter((f) => f.ultima >= S.recDesde);
  if (S.recHasta) l = l.filter((f) => f.ultima <= S.recHasta);
  const ord = { inactividad: (a, b) => b.dias - a.dias, reciente: (a, b) => a.dias - b.dias, sesiones: (a, b) => b.sesiones - a.sesiones, nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es') }[S.recOrden];
  return l.sort(ord || ((a, b) => b.dias - a.dias));
}
function vistaReencuentro(frec) {
  const todas = calcRec();
  const l = filasVisiblesRec(frec);
  const pp = S.cfg.porPagina, clavePag = frec ? 'frecPagina' : 'recPagina';
  const pags = Math.max(1, Math.ceil(l.length / pp)); if (S[clavePag] >= pags) S[clavePag] = pags - 1;
  const pag = l.slice(S[clavePag] * pp, (S[clavePag] + 1) * pp);
  const grupos = [...new Set(todas.map((f) => f.grupo).filter(Boolean))].sort();
  const intro = frec
    ? `<p class="ct-nota" style="margin:0 0 12px">Pacientes con <b>${S.cfg.minSesionesFrecuentes} sesiones o más</b> que dejaron de venir (más de ${S.cfg.diasInactividad} días, sin turnos futuros). Comparten el seguimiento con Reencuentro: un contacto acá cuenta también allá.</p>`
    : `<p class="ct-nota" style="margin:0 0 12px">Personas con al menos una sesión de tratamiento realizada que no vienen hace más de <b>${S.cfg.diasInactividad} días</b> y no tienen turnos futuros. Se toma la última sesión <b>realizada</b> (no cuentan reservas, ausencias ni cancelaciones). Entre invitaciones pasan al menos ${S.cfg.diasEntreReencuentros} días.</p>`;
  const filtros = frec
    ? `<div class="ct-filtros">${Object.entries(L.RANGOS_FREC).map(([k, f]) => `<button type="button" class="ct-f ${S.frecRango === k ? 'on' : ''}" data-acc="frec-rango" data-f="${k}" aria-pressed="${S.frecRango === k}">${k === 'todos' ? 'Todas' : esc(f.txt) + ' sesiones'}<small>${todas.filter((x) => x.frecuente && (x.candidato || x.estado === 'recuperado' || x.ultimoContacto)).filter(f.fn).length}</small></button>`).join('')}</div>
       <div class="ct-bar"><select class="ct-sel" data-campo="frecOrden" aria-label="Ordenar"><option value="sesiones" ${S.frecOrden === 'sesiones' ? 'selected' : ''}>Más sesiones primero</option><option value="inactividad" ${S.frecOrden === 'inactividad' ? 'selected' : ''}>Más tiempo sin venir</option><option value="nombre" ${S.frecOrden === 'nombre' ? 'selected' : ''}>A → Z</option></select>
       <label class="ct-sw"><input type="checkbox" data-campo="frecVerTrat" ${S.frecVerTrat ? 'checked' : ''}> Mostrar tratamientos realizados</label></div>`
    : `<div class="ct-filtros">${Object.entries(L.FILTROS_REC).map(([k, f]) => `<button type="button" class="ct-f ${S.recFiltro === k ? 'on' : ''}" data-acc="rec-filtro" data-f="${k}" aria-pressed="${S.recFiltro === k}">${esc(f.txt)}<small>${todas.filter(f.fn).length}</small></button>`).join('')}</div>
       <div class="ct-bar"><input class="ct-q" type="search" placeholder="Buscar por nombre o teléfono…" value="${esc(S.recQ)}" data-campo="recQ" aria-label="Buscar paciente">
       <select class="ct-sel" data-campo="recGrupo" aria-label="Último tratamiento"><option value="">Último tratamiento: todos</option>${grupos.map((g) => `<option value="${esc(g)}" ${S.recGrupo === g ? 'selected' : ''}>${esc(etqGrupo(g))}</option>`).join('')}</select>
       <label class="ct-sub">Última sesión desde <input type="date" class="ct-in" data-campo="recDesde" value="${esc(S.recDesde)}"></label><label class="ct-sub">hasta <input type="date" class="ct-in" data-campo="recHasta" value="${esc(S.recHasta)}"></label>
       <select class="ct-sel" data-campo="recOrden" aria-label="Ordenar"><option value="inactividad" ${S.recOrden === 'inactividad' ? 'selected' : ''}>Más tiempo sin venir</option><option value="reciente" ${S.recOrden === 'reciente' ? 'selected' : ''}>Menos tiempo sin venir</option><option value="sesiones" ${S.recOrden === 'sesiones' ? 'selected' : ''}>Más sesiones</option><option value="nombre" ${S.recOrden === 'nombre' ? 'selected' : ''}>A → Z</option></select>
       <button class="ct-btn" data-acc="csv-rec">⬇ CSV</button></div>`;
  const ms = ahora();
  const tabla = pag.length ? `<table class="ct-tabla"><thead><tr><th>Paciente</th>${frec ? '<th>Sesiones</th><th>Primera / última visita</th><th>Frecuencia</th>' : '<th>Último tratamiento</th><th>Última sesión</th><th>Sesiones</th>'}<th>Último contacto</th><th>Estado</th><th><span class="ct-oculto">Acciones</span></th></tr></thead><tbody>
    ${pag.map((f) => { const k = enc(f.clave); const modo = frec ? 'frecuente' : 'reencuentro'; return `<tr class="${tono(f.estado)}">
      <td><div class="ct-pac"><span class="ct-av ${f.frecuente ? 'star' : ''}" aria-hidden="true">${f.frecuente ? '★' : esc(iniciales(f.nombre))}</span><div><div class="ct-nom"><button type="button" data-acc="ficha" data-k="${k}">${esc(f.nombre)}</button>${f.frecuente && !frec ? ' <span class="ct-star" title="Paciente frecuente">★</span>' : ''}</div><span class="ct-sub">${f.numero ? esc(f.telefono) : '<span class="ct-tag warn">Sin teléfono válido</span>'}</span></div></div></td>
      ${frec ? `<td data-t="Sesiones"><b>${f.sesiones}</b>${S.frecVerTrat ? `<span class="ct-sub">${esc(f.tratamientos.join(', '))}</span>` : ''}</td>
        <td data-t="Primera / última visita">${L.fechaCorta(f.primera)} → ${L.fechaCorta(f.ultima)}<span class="ct-sub">Paciente hace ${Math.max(1, Math.round(f.antiguedadDias / 30.44))} meses · ${esc(f.inactividad.toLowerCase())} sin venir</span></td>
        <td data-t="Frecuencia">${String(f.frecuenciaMes).replace('.', ',')} por mes</td>`
      : `<td data-t="Último tratamiento">${esc(f.tratamiento || '—')}</td><td data-t="Última sesión">${L.fechaCorta(f.ultima)}<span class="ct-sub">${esc(f.inactividad)}</span></td><td data-t="Sesiones">${f.sesiones}</td>`}
      <td data-t="Último contacto">${f.ultimoContacto ? `${esc(L.haceTexto(f.ultimoContacto, ms))}<span class="ct-sub">${f.intentos} intento${f.intentos === 1 ? '' : 's'} · ${f.ultimoTipo === 'frecuente' ? 'invitación frecuentes' : 'invitación reencuentro'}</span>` : '<span class="ct-sub">Nunca contactada</span>'}${!f.habilitado && f.estado !== 'no_contactar' && f.estado !== 'recuperado' ? `<span class="ct-tag info">Habilitada desde ${L.fechaCorta(f.proximaHabilitada)}</span>` : ''}</td>
      <td data-t="Estado">${chip(L.ESTADOS_REC, f.estado)}${f.recuperadoEn ? `<span class="ct-sub">Volvió el ${L.fechaCorta(f.recuperadoEn)}</span>` : ''}${f.obs ? `<span class="ct-sub">📝 ${esc(f.obs)}</span>` : ''}</td>
      <td><div class="ct-acc">
        ${f.numero && f.estado !== 'no_contactar' && f.estado !== 'recuperado' ? `<button class="ct-btn wa mini" data-acc="wa" data-modo="${modo}" data-k="${k}">${WA}WhatsApp</button>` : ''}
        <button class="ct-btn mini" data-acc="resp" data-modo="reencuentro" data-k="${k}">Registrar respuesta</button>
        ${menuMas('reencuentro', { ...f, doc: f.doc })}
      </div></td></tr>`; }).join('')}</tbody></table>`
    : `<div class="ct-vacio"><b>${frec ? 'No hay pacientes frecuentes que hayan dejado de venir.' : 'No hay pacientes para reencontrar con estos filtros.'}</b>${frec ? 'Se pueden ajustar los criterios en Configuración.' : 'Probá con otro filtro o ajustá los días de inactividad en Configuración.'}</div>`;
  return intro + filtros + `<div class="ct-lista">${tabla}${pags > 1 ? `<div class="ct-pag"><button class="ct-btn mini" data-acc="pag-rec" data-p="${clavePag}" data-d="-1" ${S[clavePag] ? '' : 'disabled'}>‹ Anterior</button>Página ${S[clavePag] + 1} de ${pags} · ${l.length} pacientes<button class="ct-btn mini" data-acc="pag-rec" data-p="${clavePag}" data-d="1" ${S[clavePag] < pags - 1 ? '' : 'disabled'}>Siguiente ›</button></div>` : ''}</div>`;
}

// ── Vista: Seguimientos programados ────────────────────────────────────
function vistaSeguimientos() {
  const filasCont = calcCont(periodoPorDefecto()).filas;
  const b = L.seguimientos({ filasCont, filasRec: calcRec(), hoy: hoy(), ahoraMs: ahora(), config: S.cfg });
  const item = (it, cl) => {
    const k = enc(it.clave), modoWA = it.origen === 'continuidad' ? (it.sinRespuesta ? 'recordatorio' : 'seguimiento') : 'reencuentro';
    const puedeWA = it.fila && it.fila.numero && (!it.sinRespuesta || it.puedeRecordar);
    return `<div class="ct-seg-it ${cl}"><div><div class="ct-nom"><button type="button" data-acc="ficha" data-k="${k}">${esc(it.nombre)}</button></div>
      <span class="ct-sub">${esc(it.motivo)}${it.fecha ? ' · ' + L.fechaCorta(it.fecha) : ''}${it.sinRespuesta ? ` · hace ${it.horas} h sin responder${it.puedeRecordar ? '' : ' · ya se usaron los recordatorios'}` : ''} · ${it.origen === 'continuidad' ? 'Continuidad ' + esc(L.nombreMes(periodoPorDefecto())) : 'Reencuentro'}</span></div>
      <div class="ct-acc">${puedeWA ? `<button class="ct-btn wa mini" data-acc="wa" data-modo="${modoWA}" data-origen="${it.origen}" data-k="${k}">${WA}${it.sinRespuesta ? 'Recordatorio' : 'WhatsApp'}</button>` : ''}
      <button class="ct-btn mini" data-acc="resp" data-modo="${it.origen === 'continuidad' ? 'continuidad' : 'reencuentro'}" data-k="${k}">Registrar respuesta</button>
      <button class="ct-btn mini" data-acc="programar" data-modo="${it.origen === 'continuidad' ? 'continuidad' : 'reencuentro'}" data-k="${k}">⏰ Reprogramar</button></div></div>`;
  };
  const bloque = (t, l, cl, vacio) => `<section class="ct-seg-b"><h4>${t} <span class="ct-n" ${l.length ? '' : 'hidden'}>${l.length}</span></h4>${l.length ? l.map((x) => item(x, cl)).join('') : `<p class="ct-sub" style="margin:0 0 6px">${vacio}</p>`}</section>`;
  const total = b.vencidos.length + b.hoy.length + b.semana.length + b.mes.length + b.sinRespuesta.length;
  return `<p class="ct-nota" style="margin:0 0 14px">Agenda interna de comunicaciones. Nada se envía solo: desde acá abrís cada mensaje y lo confirmás. Alerta cuando una consulta de continuidad lleva más de <b>${S.cfg.horasEspera} h</b> sin respuesta (se permite${S.cfg.maxRecordatorios === 1 ? ' 1 recordatorio' : 'n ' + S.cfg.maxRecordatorios + ' recordatorios'} por consulta).</p>
  ${!total ? '<div class="ct-vacio"><b>No hay seguimientos pendientes 🎉</b>Cuando programes un contacto o alguien no responda, aparece acá.</div>' : ''}
  ${bloque('Vencidos', b.vencidos, 'venc', 'Nada vencido.')}${bloque('Para hoy', b.hoy, 'hoy', 'Nada para hoy.')}${bloque(`Sin respuesta (más de ${S.cfg.horasEspera} h)`, b.sinRespuesta, 'alerta', 'Todas respondieron o están dentro del plazo.')}
  ${bloque('Próximos 7 días', b.semana, '', 'Nada en los próximos 7 días.')}${bloque('Próximos 30 días', b.mes, '', 'Nada en los próximos 30 días.')}${b.despues.length ? bloque('Más adelante', b.despues, '', '') : ''}`;
}

// ── Vista: Estadísticas ────────────────────────────────────────────────
function rangoEst() {
  const h = hoy(), act = L.periodoDe(h);
  const r = S.estRango;
  let desde, hasta;
  if (r === 'actual') { desde = act; hasta = act; }
  else if (r === 'anterior') { desde = L.sumarMeses(act, -1); hasta = desde; }
  else if (r === '6m') { desde = L.sumarMeses(act, -5); hasta = L.sumarMeses(act, 1); }
  else if (r === '12m') { desde = L.sumarMeses(act, -11); hasta = L.sumarMeses(act, 1); }
  else if (r === 'pers' && L.esFecha(S.estDesde) && L.esFecha(S.estHasta) && S.estDesde <= S.estHasta) { desde = L.periodoDe(S.estDesde); hasta = L.periodoDe(S.estHasta); }
  else { desde = L.sumarMeses(act, -2); hasta = L.sumarMeses(act, 1); }
  const periodos = []; for (let p = desde; p <= hasta; p = L.sumarMeses(p, 1)) periodos.push(p);
  const dISO = r === 'pers' && L.esFecha(S.estDesde) ? S.estDesde : L.inicioPeriodo(desde);
  const hISO = r === 'pers' && L.esFecha(S.estHasta) ? S.estHasta : L.finPeriodo(hasta);
  return { periodos, desdeISO: dISO, hastaISO: hISO };
}
const barras = (filas, series, fmt = (v) => v) => {
  const max = Math.max(1, ...filas.map((f) => series.reduce((t, s) => t + (f[s.k] || 0), 0)));
  return `<div class="ct-ley">${series.map((s) => `<span><i style="background:${s.c}"></i>${esc(s.t)}</span>`).join('')}</div><div class="ct-chart">${filas.map((f) => `<div class="ct-chart-f"><span>${esc(f.etq)}</span><div class="pista" role="img" aria-label="${esc(f.etq)}: ${series.map((s) => s.t + ' ' + (f[s.k] || 0)).join(', ')}">${series.map((s) => `<span style="width:${((f[s.k] || 0) / max) * 100}%;background:${s.c}"></span>`).join('')}</div><em>${fmt(series.reduce((t, s) => t + (f[s.k] || 0), 0), f)}</em></div>`).join('')}</div>`;
};
const pctTxt = (v) => (v == null ? '—' : String(v).replace('.', ',') + '%');
function vistaEstadisticas() {
  const { periodos, desdeISO, hastaISO } = rangoEst();
  const incl = new Map();
  periodos.forEach((p) => { const s = S.incluidos.get(p); let n = s ? s.size : 0; if (p >= L.periodoDe(hoy())) n = Math.max(n, calcCont(p).filas.length); incl.set(p, n); });
  const e = L.estadisticas({ docsCont: S.docsCont, periodos, incluidosPorPeriodo: incl, filasRec: calcRec(), coms: S.coms || [], desdeISO, hastaISO });
  const seg = L.seguimientos({ filasCont: calcCont(periodoPorDefecto()).filas, filasRec: calcRec(), hoy: hoy(), ahoraMs: ahora(), config: S.cfg });
  const t = e.tot, r = e.reenc, g = e.gestion;
  const met = (v, txt) => `<div><b>${v}</b><span>${esc(txt)}</span></div>`;
  const motivos = Object.entries(e.motivos).sort((a, b) => b[1] - a[1]);
  return `<div class="ct-bar">
    <select class="ct-sel" data-campo="estRango" aria-label="Período de las estadísticas"><option value="actual" ${S.estRango === 'actual' ? 'selected' : ''}>Mes actual</option><option value="anterior" ${S.estRango === 'anterior' ? 'selected' : ''}>Mes anterior</option><option value="3m" ${S.estRango === '3m' ? 'selected' : ''}>Últimos 3 meses (+ el que se organiza)</option><option value="6m" ${S.estRango === '6m' ? 'selected' : ''}>Últimos 6 meses</option><option value="12m" ${S.estRango === '12m' ? 'selected' : ''}>Últimos 12 meses</option><option value="pers" ${S.estRango === 'pers' ? 'selected' : ''}>Rango personalizado</option></select>
    ${S.estRango === 'pers' ? `<input type="date" class="ct-in" data-campo="estDesde" value="${esc(S.estDesde)}" aria-label="Desde"><input type="date" class="ct-in" data-campo="estHasta" value="${esc(S.estHasta)}" aria-label="Hasta">` : ''}
    <span class="ct-sub">${esc(L.etiquetaPeriodo(periodos[0]))}${periodos.length > 1 ? ' a ' + esc(L.etiquetaPeriodo(periodos[periodos.length - 1])) : ''}</span></div>
  <div class="ct-grid2">
    <div class="ct-card"><h4>Continuidad</h4><div class="ct-met">${met(t.incluidos, 'Pacientes incluidos')}${met(t.contactados, 'Contactados')}${met(t.pendientes, 'Pendientes')}${met(t.respondidos, 'Respuestas')}${met(t.continuan, 'Continúan')}${met(t.noContinuan, 'No continúan')}${met(t.pausa, 'En pausa')}${met(t.indecisos, 'Indecisos')}${met(pctTxt(t.pctRespuesta), '% de respuesta')}${met(pctTxt(t.pctContinuidad), '% continuidad')}${met(pctTxt(t.pctDiscontinuidad), '% discontinuidad')}</div>
      <p class="def"><b>% de respuesta</b> = respondieron ÷ contactados. <b>% continuidad</b> = confirmaron que siguen (o ya tienen turnos) ÷ incluidos: quien todavía no respondió <u>no</u> cuenta como que sigue. Entre quienes respondieron, continúa el <b>${pctTxt(t.pctContinuidadRespondidos)}</b>. <b>% discontinuidad</b> = no continúan ÷ incluidos. Cada paciente cuenta una vez por mes.</p></div>
    <div class="ct-card"><h4>Reencuentro</h4><div class="ct-met">${met(r.detectados, 'Antiguas detectadas hoy')}${met(r.contactados, 'Contactadas')}${met(r.interesados, 'Interesadas en volver')}${met(r.turnos, 'Con turno agendado')}${met(r.recuperados, 'Recuperadas')}${met(pctTxt(r.pctRecuperacion), '% recuperación')}${met(r.diasPromedioRegreso == null ? '—' : r.diasPromedioRegreso + ' d', 'Tiempo promedio hasta volver')}</div>
      <p class="def"><b>Recuperada</b> = hizo una sesión <u>realizada</u> dentro de los ${S.cfg.ventanaRecuperacionDias} días posteriores al contacto. Una reserva sola no cuenta como recuperación. <b>% recuperación</b> = recuperadas ÷ contactadas en el período.</p></div>
    <div class="ct-card"><h4>Gestión</h4><div class="ct-met">${met(g.envios, 'Mensajes enviados (confirmados)')}${met(String(g.promedioDiario).replace('.', ','), 'Por día, en promedio')}${met(g.respuestas, 'Respuestas registradas')}${met(seg.vencidos.length + seg.hoy.length + seg.sinRespuesta.length, 'Seguimientos pendientes hoy')}${met(seg.vencidos.length, 'Seguimientos vencidos')}${met(e.porMes.some((m) => m.horasRespuesta != null) ? Math.round(e.porMes.filter((m) => m.horasRespuesta != null).reduce((a, m) => a + m.horasRespuesta, 0) / e.porMes.filter((m) => m.horasRespuesta != null).length) + ' h' : '—', 'Tiempo promedio de respuesta')}</div>
      ${Object.keys(g.porUsuario).length ? `<p class="def" style="margin-top:10px"><b>Por responsable:</b> ${Object.entries(g.porUsuario).map(([u, n]) => esc(quien(u)) + ' ' + n).join(' · ')}</p>` : ''}
      ${S.coms ? '' : '<p class="def">Cargando historial…</p>'}</div>
    <div class="ct-card"><h4>Evolución mensual de continuidad</h4>${barras(e.porMes.map((m) => ({ etq: L.etiquetaPeriodo(m.periodo).replace(/ (\d{2})(\d{2})$/, ' $2'), ok: m.continuan, no: m.noContinuan, pa: m.pausa + m.indecisos, sin: Math.max(0, m.contactados - m.respondidos) })), [{ k: 'ok', t: 'Continúan', c: '#27ae60' }, { k: 'pa', t: 'Pausa / indecisos', c: '#d4ac0d' }, { k: 'no', t: 'No continúan', c: '#c0392b' }, { k: 'sin', t: 'Sin responder', c: '#9fc3ea' }])}</div>
    <div class="ct-card"><h4>Progreso de contacto por mes</h4>${barras(e.porMes.map((m) => ({ etq: L.etiquetaPeriodo(m.periodo).replace(/ (\d{2})(\d{2})$/, ' $2'), c: m.contactados, p: m.pendientes })), [{ k: 'c', t: 'Contactados', c: '#2e86de' }, { k: 'p', t: 'Pendientes', c: '#f5cba7' }], (v, f) => f.c + '/' + v)}</div>
    <div class="ct-card"><h4>Pacientes recuperados</h4>${r.porMes.some((m) => m.contactados || m.recuperados) ? barras(r.porMes.map((m) => ({ etq: L.etiquetaPeriodo(m.periodo).replace(/ (\d{2})(\d{2})$/, ' $2'), rc: m.recuperados, ct: Math.max(0, m.contactados - m.recuperados) })), [{ k: 'rc', t: 'Recuperadas', c: '#27ae60' }, { k: 'ct', t: 'Contactadas sin volver todavía', c: '#cfe3d6' }]) : '<p class="ct-sub">Todavía no hay invitaciones de reencuentro registradas en este período.</p>'}</div>
    <div class="ct-card"><h4>Motivos de pausa o discontinuidad</h4>${motivos.length ? barras(motivos.slice(0, 8).map(([m, n]) => ({ etq: m.length > 14 ? m.slice(0, 13) + '…' : m, n })), [{ k: 'n', t: 'Pacientes', c: '#b08fd6' }]) : '<p class="ct-sub">No hay motivos cargados en este período (el motivo es opcional al registrar la respuesta).</p>'}</div>
  </div>
  <p class="ct-nota">Los números salen solo de lo registrado: si falta un dato se muestra «—», no se estima. Los ingresos de pacientes recuperadas no se muestran acá para no atribuirle a un mensaje cobros que pueden tener otro origen; se consultan en Pagos.</p>`;
}

// ── Vista: Historial de comunicaciones ─────────────────────────────────
async function cargarComs() {
  try { S.coms = (await leerColeccion(COL.com)).sort((a, b) => (b.en || 0) - (a.en || 0)); }
  catch (e) { console.warn('Continuidad: historial', e); S.coms = []; }
  if (S.tab === 'historial' || S.tab === 'estadisticas') render();
}
const ACCION_TXT = { envio: 'Mensaje enviado', respuesta: 'Respuesta registrada', estado: 'Cambio de estado', programado: 'Contacto programado', deshacer: 'Cambio deshecho', preferencia: 'Preferencia de contacto', nota: 'Observación', confirmacion: 'Continuidad confirmada (con turnos)' };
const TIPO_TXT = { continuidad: 'Continuidad', recordatorio: 'Recordatorio', seguimiento: 'Seguimiento', reencuentro: 'Reencuentro', frecuente: 'Pacientes frecuentes' };
function textoCom(c) {
  const est = L.ESTADOS_CONT[c.estadoNuevo] || L.ESTADOS_REC[c.estadoNuevo];
  if (c.accion === 'envio') return (c.tipo === 'continuidad' ? 'Consulta de continuidad enviada' : c.tipo === 'recordatorio' ? 'Recordatorio enviado' : c.tipo === 'seguimiento' ? 'Seguimiento enviado' : c.tipo === 'frecuente' ? 'Invitación (frecuentes) enviada' : 'Mensaje de reencuentro enviado') + (c.periodo ? ' · ' + L.nombreMes(c.periodo) + ' ' + c.periodo.slice(0, 4) : '');
  if (c.accion === 'respuesta') return (L.RESPUESTAS[c.respuesta] ? L.RESPUESTAS[c.respuesta].txt : est ? est.txt : 'Respuesta') + (c.periodo ? ' (' + L.nombreMes(c.periodo) + ')' : '');
  if (c.accion === 'programado') return 'Contacto programado para el ' + L.fechaCorta(c.proximoContacto);
  if (c.accion === 'preferencia') return c.estadoNuevo === 'no_contactar' ? 'Pidió no recibir más comunicaciones' : 'Se volvieron a permitir comunicaciones';
  if (c.accion === 'deshacer') return 'Se deshizo un cambio' + (est ? ' (volvió a «' + est.txt + '»)' : '');
  return (ACCION_TXT[c.accion] || 'Registro') + (est ? ': ' + est.txt : '');
}
function vistaHistorial() {
  if (!S.coms) return '<div class="ct-cargando">Leyendo el historial…</div>';
  const q = sinTildes(S.histQ.trim());
  const usuarios = [...new Set(S.coms.map((c) => c.usuario).filter(Boolean))].sort();
  let l = S.coms.filter((c) => (!q || sinTildes(c.nombre).includes(q)) && (!S.histTipo || c.tipo === S.histTipo) && (!S.histAccion || c.accion === S.histAccion) && (!S.histUsuario || c.usuario === S.histUsuario));
  if (L.esFecha(S.histDesde)) l = l.filter((c) => L.isoDeMs(c.en) >= S.histDesde);
  if (L.esFecha(S.histHasta)) l = l.filter((c) => L.isoDeMs(c.en) <= S.histHasta);
  const vis = l.slice(0, 300);
  return `<div class="ct-bar"><input class="ct-q" type="search" placeholder="Buscar paciente…" value="${esc(S.histQ)}" data-campo="histQ" aria-label="Buscar paciente">
    <select class="ct-sel" data-campo="histTipo" aria-label="Tipo de comunicación"><option value="">Todos los tipos</option>${Object.entries(TIPO_TXT).map(([k, t]) => `<option value="${k}" ${S.histTipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <select class="ct-sel" data-campo="histAccion" aria-label="Acción"><option value="">Todas las acciones</option>${Object.entries(ACCION_TXT).map(([k, t]) => `<option value="${k}" ${S.histAccion === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <select class="ct-sel" data-campo="histUsuario" aria-label="Responsable"><option value="">Todas las personas</option>${usuarios.map((u) => `<option value="${esc(u)}" ${S.histUsuario === u ? 'selected' : ''}>${esc(quien(u))}</option>`).join('')}</select>
    <input type="date" class="ct-in" data-campo="histDesde" value="${esc(S.histDesde)}" aria-label="Desde"><input type="date" class="ct-in" data-campo="histHasta" value="${esc(S.histHasta)}" aria-label="Hasta">
    <button class="ct-btn" data-acc="csv-hist">⬇ CSV</button></div>
  <div class="ct-lista">${vis.length ? `<table class="ct-tabla"><thead><tr><th>Fecha</th><th>Paciente</th><th>Qué pasó</th><th>Tipo</th><th>Estado</th><th>Responsable</th></tr></thead><tbody>${vis.map((c) => `<tr>
    <td data-t="Fecha">${fmtMs(c.en)}</td><td data-t="Paciente"><div class="ct-nom"><button type="button" data-acc="ficha" data-k="${enc(c.clave || '')}">${esc(c.nombre || '—')}</button></div></td>
    <td data-t="Qué pasó">${esc(textoCom(c))}${c.obs ? `<span class="ct-sub">📝 ${esc(c.obs)}</span>` : ''}${c.disponibilidad && L.textoDisponibilidad(c.disponibilidad) ? `<span class="ct-sub">🕘 ${esc(L.textoDisponibilidad(c.disponibilidad))}</span>` : ''}${c.proximoContacto && c.accion !== 'programado' ? `<span class="ct-sub">⏰ Próximo contacto ${L.fechaCorta(c.proximoContacto)}</span>` : ''}</td>
    <td data-t="Tipo">${esc(TIPO_TXT[c.tipo] || c.tipo || '—')}${c.plantilla ? `<span class="ct-sub">Plantilla «${esc((S.plantillas[c.plantilla] || {}).nombre || c.plantilla)}» v${c.plantillaVersion || 0}</span>` : ''}</td>
    <td data-t="Estado">${c.estadoAnterior || c.estadoNuevo ? `${esc(((L.ESTADOS_CONT[c.estadoAnterior] || L.ESTADOS_REC[c.estadoAnterior] || {}).txt) || '—')} → ${esc(((L.ESTADOS_CONT[c.estadoNuevo] || L.ESTADOS_REC[c.estadoNuevo] || {}).txt) || '—')}` : '—'}</td>
    <td data-t="Responsable">${esc(quien(c.usuario))}</td></tr>`).join('')}</tbody></table>${l.length > 300 ? `<div class="ct-pag">Se muestran los 300 más recientes de ${l.length}. Usá los filtros o exportá a CSV.</div>` : ''}` : '<div class="ct-vacio"><b>Todavía no hay comunicaciones registradas.</b>Cada envío confirmado y cada respuesta quedan acá, con fecha, hora y responsable.</div>'}</div>
  <p class="ct-nota">El historial no guarda el texto del mensaje ni datos clínicos: solo qué se hizo, cuándo, quién y con qué plantilla.</p>`;
}

// Línea de tiempo para la ficha de la paciente (pestaña "Seguimiento y comunicaciones").
export async function fichaComunicaciones(clave, el) {
  if (!el) return;
  asegurarCss();
  el.innerHTML = '<div class="ct-cargando">Leyendo comunicaciones…</div>';
  try {
    const s = await F().getDocs(F().query(F().collection(C.db, COL.com), F().where('clave', '==', clave)));
    const l = s.docs.map((d) => d.data()).sort((a, b) => (a.en || 0) - (b.en || 0));
    const [pref, rec] = await Promise.all([F().getDoc(ref(COL.pref, L.idSeguro(clave))), F().getDoc(ref(COL.rec, L.idSeguro(clave)))]);
    const p = pref.exists() ? pref.data() : null, r = rec.exists() ? rec.data() : null;
    let mes = '';
    const items = l.map((c) => { const m = L.etiquetaPeriodo(L.isoDeMs(c.en).slice(0, 7)); const cab = m !== mes ? `<div class="ct-tl-m">${esc(m)}</div>` : ''; mes = m; return cab + `<div class="ct-tl-i">${esc(textoCom(c))}<small>${fmtMs(c.en)} · ${esc(quien(c.usuario))}${c.obs ? ' · 📝 ' + esc(c.obs) : ''}</small></div>`; }).join('');
    el.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px">${p && p.noContactar ? '<span class="ct-chip ct-gris">No desea comunicaciones</span>' : '<span class="ct-chip ct-verde">Acepta comunicaciones</span>'}${r ? chip(L.ESTADOS_REC, r.estado || 'pendiente') + '<span class="ct-sub" style="align-self:center">Reencuentro</span>' : ''}</div>
      ${items ? `<div class="ct-tl">${items}</div>` : '<p class="ct-sub">Todavía no hay comunicaciones registradas con esta paciente desde Continuidad mensual.</p>'}
      <p style="margin:12px 0 0"><button class="ct-btn mini" onclick="navegar('continuidad')">Ir a Continuidad mensual</button></p>`;
  } catch (e) {
    console.warn('Continuidad: ficha', e);
    el.innerHTML = `<p class="ct-alerta">${/permission/i.test(String(e && (e.code || e.message))) ? 'Falta activar las reglas de Continuidad en Firebase para ver este historial.' : 'No se pudo leer el historial de comunicaciones.'}</p>`;
  }
}

// ── Vista: Configuración y mensajes ────────────────────────────────────
const FICTICIO = { nombre: 'Lucía', apellido: 'Ejemplo', nombre_completo: 'Lucía Ejemplo', tratamiento: 'Tratamientos Corporales' };
const negritas = (t) => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/_([^_\n]+)_/g, '<i>$1</i>');
let _cfgHist = null;
function vistaConfig() {
  const lista = Object.values(S.plantillas).sort((a, b) => (TIPOS_ORD[a.tipo] - TIPOS_ORD[b.tipo]) || a.nombre.localeCompare(b.nombre, 'es'));
  if (!S.plantillas[S.plantillaSel]) S.plantillaSel = 'continuidad';
  const p = S.plantillas[S.plantillaSel];
  const per = periodoPorDefecto();
  const prevMes = L.sumarMeses(per, -1);
  const asig = (S.plantillasMes[per] || {}).continuidad || '';
  const asigPrev = (S.plantillasMes[prevMes] || {}).continuidad || '';
  const c = S.cfg;
  const num = (k, t, min, max, suf) => `<label>${t}<input type="number" class="ct-in" data-cfg="${k}" value="${c[k]}" min="${min}" max="${max}" inputmode="numeric">${suf ? `<span class="ct-sub">${suf}</span>` : ''}</label>`;
  return `<div class="ct-cfg">
   <div><div class="ct-plist" role="listbox" aria-label="Plantillas">${lista.map((x) => `<button type="button" role="option" aria-selected="${x.id === S.plantillaSel}" class="${x.id === S.plantillaSel ? 'on' : ''}" data-acc="pl-sel" data-id="${esc(x.id)}"><span>${esc(x.nombre)}</span><small>${esc(L.TIPOS_PLANTILLA[x.tipo] || x.tipo)} · v${x.version || 0}</small></button>`).join('')}</div>
     <p><button class="ct-btn mini" data-acc="pl-nueva">＋ Nueva plantilla</button></p></div>
   <div class="ct-card ct-form">
     <div class="ct-bar" style="justify-content:space-between;margin:0"><h4 style="margin:0">${esc(p.nombre)}</h4><span class="ct-sub">${p.base ? 'Plantilla del sistema' : 'Plantilla propia'} · versión ${p.version || 0}${p.actualizadoPor ? ' · ' + esc(quien(p.actualizadoPor)) + ' ' + esc(fmtMs(p.actualizadoEn)) : ''}</span></div>
     <label class="ct-l" for="ct-pl-nombre">Nombre</label><input id="ct-pl-nombre" class="ct-in" data-pl="nombre" value="${esc(p.nombre)}" maxlength="60">
     <label class="ct-l" for="ct-pl-tipo">Tipo</label><select id="ct-pl-tipo" class="ct-sel" data-pl="tipo" ${p.base ? 'disabled' : ''}>${Object.entries(L.TIPOS_PLANTILLA).map(([k, t]) => `<option value="${k}" ${p.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
     <label class="ct-l" for="ct-pl-texto">Texto</label>
     <div class="ct-vars" aria-label="Insertar variable">${L.VARIABLES.map((v) => `<button type="button" data-acc="pl-var" data-v="${esc(v)}">${esc(v)}</button>`).join('')}${Object.entries(L.OPCIONALES).map(([k, t]) => `<button type="button" data-acc="pl-op" data-v="${k}" title="Párrafo opcional: ${esc(t)}">[[${k}]]</button>`).join('')}<button type="button" data-acc="pl-op" data-v="sin_hifu" title="Párrafo que va cuando NO se incluye HIFU">[[sin_hifu]]</button></div>
     <textarea id="ct-pl-texto" class="ct-ta" data-pl="texto" spellcheck="true">${esc(p.texto)}</textarea>
     <p class="ct-nota">Usá <b>*texto*</b> para negrita. Los párrafos entre <code>[[hifu]] … [[/hifu]]</code>, <code>[[disculpas]]</code> y <code>[[anio_nuevo]]</code> se activan o desactivan al enviar; <code>[[sin_hifu]]</code> va cuando no se incluye HIFU. El saludo de año nuevo solo se usa en enero.</p>
     <label class="ct-l">Vista previa con datos ficticios</label>
     <div class="ct-bar" style="margin:0 0 8px">${Object.entries(L.OPCIONALES).map(([k, t]) => `<label class="ct-sw"><input type="checkbox" data-prev-op="${k}" ${k !== 'hifu' ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>
     <div class="ct-wa-prev"><div class="ct-wa-burb" id="ct-pl-prev">${negritas(L.armarMensaje(p.texto, { ...FICTICIO, periodo: L.esPeriodo(per) && per.endsWith('-01') ? per : L.periodoDe(hoy()).slice(0, 4) + '-01' }, { hifu: false, disculpas: true, anio_nuevo: true }))}</div></div>
     <div class="ct-modal-pie" style="justify-content:flex-start">
       <button class="ct-btn pri" data-acc="pl-guardar">Guardar cambios</button>
       <button class="ct-btn" data-acc="pl-duplicar">Duplicar</button>
       ${p.base ? '<button class="ct-btn" data-acc="pl-restaurar">Restaurar predeterminada</button>' : ''}
       <button class="ct-btn" data-acc="pl-versiones">Historial de versiones</button>
     </div>
     <div id="ct-pl-hist"></div>
   </div></div>
   <div class="ct-grid2" style="margin-top:16px">
    <div class="ct-card"><h4>Plantilla de continuidad por mes</h4>
      <p class="ct-nota" style="margin:0 0 8px">Para <b>${esc(L.etiquetaPeriodo(per))}</b> se usa:</p>
      <select class="ct-sel" data-campo="plMes" style="width:100%"><option value="">La predeterminada («Continuidad mensual» / «con HIFU» según el interruptor)</option>${lista.filter((x) => x.tipo === 'continuidad').map((x) => `<option value="${esc(x.id)}" ${asig === x.id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select>
      <p style="margin:10px 0 0"><button class="ct-btn mini" data-acc="pl-mes-prev" ${asigPrev ? '' : 'disabled'}>Reutilizar la de ${esc(L.nombreMes(prevMes))}${asigPrev && S.plantillas[asigPrev] ? ' («' + esc(S.plantillas[asigPrev].nombre) + '»)' : ''}</button></p></div>
    <div class="ct-card ct-form"><h4>Ajustes del módulo</h4><div class="ct-num">
      ${num('diasInactividad', 'Días sin asistir para Reencuentro', 7, 3650)}${num('diasEntreReencuentros', 'Días mínimos entre invitaciones de reencuentro', 1, 3650)}
      ${num('horasEspera', 'Horas de espera antes del recordatorio', 1, 720)}${num('maxRecordatorios', 'Recordatorios por consulta (máximo)', 0, 10)}
      ${num('minSesionesFrecuentes', 'Sesiones mínimas para «frecuente»', 1, 500)}${num('ventanaRecuperacionDias', 'Días para considerar «recuperada» tras el contacto', 1, 730)}
      ${num('porPagina', 'Pacientes por página', 10, 200)}
      <label>Mes que se organiza por defecto<select class="ct-sel" data-cfg="mesPredeterminado"><option value="siguiente" ${c.mesPredeterminado === 'siguiente' ? 'selected' : ''}>El mes siguiente</option><option value="actual" ${c.mesPredeterminado === 'actual' ? 'selected' : ''}>El mes actual</option></select></label>
    </div><div class="ct-modal-pie" style="justify-content:flex-start"><button class="ct-btn pri" data-acc="cfg-guardar">Guardar ajustes</button></div></div>
   </div>`;
}
const TIPOS_ORD = { continuidad: 0, recordatorio: 1, reencuentro: 2, seguimiento: 3 };
function previewPlantilla() {
  const tx = $('#ct-pl-texto'); const pv = $('#ct-pl-prev'); if (!tx || !pv) return;
  const op = {}; document.querySelectorAll('#ct-root [data-prev-op]').forEach((c) => { op[c.dataset.prevOp] = c.checked; });
  const per = L.periodoDe(hoy()).slice(0, 4) + '-01';
  pv.innerHTML = negritas(L.armarMensaje(tx.value, { ...FICTICIO, periodo: op.anio_nuevo ? per : periodoPorDefecto() }, op));
}
async function guardarConfig(parcial) {
  await F().setDoc(ref(COL.cfg, 'general'), { ...parcial, actualizadoEn: ahora(), actualizadoPor: usuario() }, { merge: true });
}
async function guardarPlantilla(p, accion) {
  const prev = S.plantillas[p.id];
  const nueva = { id: p.id, nombre: L.limpiarTexto(p.nombre, 60) || 'Sin nombre', tipo: L.TIPOS_PLANTILLA[p.tipo] ? p.tipo : 'seguimiento', texto: String(p.texto || '').slice(0, 4000), version: ((prev && prev.version) || 0) + 1, actualizadoEn: ahora(), actualizadoPor: usuario() };
  if (!nueva.texto.trim()) { aviso('La plantilla no puede quedar vacía.'); return false; }
  try {
    await guardarConfig({ plantillas: { [nueva.id]: nueva } });
    await F().addDoc(F().collection(C.db, COL.hist), { plantillaId: nueva.id, nombre: nueva.nombre, tipo: nueva.tipo, texto: nueva.texto, version: nueva.version, accion, en: ahora(), por: usuario() });
    S.plantillas[nueva.id] = { ...nueva, base: !!L.PLANTILLAS_DEFECTO[nueva.id] };
    _cfgHist = null;
    aviso('Plantilla guardada (versión ' + nueva.version + ')');
    return true;
  } catch (e) { errorEscritura(e); return false; }
}

// ── Modal genérico ─────────────────────────────────────────────────────
function modal(html, { chico, alCerrar } = {}) {
  const previo = document.activeElement;
  const bg = document.createElement('div');
  bg.className = 'ct-modal-bg';
  bg.innerHTML = `<div class="ct-modal ${chico ? 'chico' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(bg);
  const cerrar = (v) => { document.removeEventListener('keydown', tecla, true); bg.remove(); try { previo && previo.focus && previo.focus({ preventScroll: true }); } catch (_) {} if (alCerrar) alCerrar(v); };
  const tecla = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); cerrar('esc'); }
    if (e.key === 'Tab') { const f = [...bg.querySelectorAll('button,input,select,textarea,a[href]')].filter((x) => !x.disabled && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
  };
  document.addEventListener('keydown', tecla, true);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) cerrar('fondo'); });
  setTimeout(() => { const f = bg.querySelector('[data-foco]') || bg.querySelector('button,input,select,textarea'); if (f) f.focus(); }, 40);
  return { el: bg, cerrar };
}

// ── Vista previa de WhatsApp + confirmación de envío ───────────────────
// modo: continuidad | recordatorio | seguimiento | reencuentro | frecuente
function filaDe(modo, clave, origen) {
  if (modo === 'reencuentro' || modo === 'frecuente' || origen === 'reencuentro') return calcRec().find((f) => f.clave === clave);
  const per = modo === 'continuidad' ? S.periodo : periodoPorDefecto();
  return calcCont(S.tab === 'continuidad' ? S.periodo : per).filas.find((f) => f.clave === clave) || calcCont(per).filas.find((f) => f.clave === clave);
}
function plantillaPara(modo, hifu) {
  if (modo === 'continuidad') {
    const asig = (S.plantillasMes[S.periodo] || {}).continuidad;
    if (asig && S.plantillas[asig]) return S.plantillas[asig];
    return S.plantillas[hifu ? 'continuidad_hifu' : 'continuidad'];
  }
  return S.plantillas[modo === 'frecuente' ? 'frecuente' : modo === 'reencuentro' ? 'reencuentro' : modo === 'recordatorio' ? 'recordatorio' : 'seguimiento'];
}
let _envio = null; // { ... } pendiente de confirmar al volver de WhatsApp

async function abrirWhatsApp(modo, clave, origen) {
  let f = filaDe(modo, clave, origen);
  if (!f) return aviso('No se encontró la paciente en la lista actual.');
  if (!f.numero) return aviso('Esta paciente no tiene un teléfono válido.');
  const esRec = modo === 'reencuentro' || modo === 'frecuente';
  if (f.estado === 'no_contactar') return aviso('Esta paciente pidió no recibir comunicaciones.');
  let advert = '';
  if (!esRec) {
    const pc = L.puedeContactarContinuidad(f, ahora(), S.cfg);
    if (modo === 'continuidad' && pc.yaContactado) { if (pc.ok) modo = pc.tipo; else advert = `Ya se la contactó por la continuidad de ${L.nombreMes(S.periodo)}. ${pc.motivo}`; }
    else if (!pc.ok && modo !== 'seguimiento') advert = pc.motivo;
  } else if (!f.habilitado) advert = `Se la contactó ${L.haceTexto(f.ultimoContacto, ahora())}. La próxima invitación está habilitada desde el ${L.fechaCorta(f.proximaHabilitada)}.`;
  const periodo = esRec ? periodoPorDefecto() : (S.tab === 'continuidad' ? S.periodo : periodoPorDefecto());
  const col = esRec ? COL.rec : COL.cont;
  const id = esRec ? L.idSeguro(f.clave) : L.idContinuidad(periodo, f.clave);
  const otro = await reservarContacto(col, id, esRec ? { clave: f.clave, nombre: f.nombre } : { clave: f.clave, nombre: f.nombre, periodo });
  const pref = S.prefs.get(f.clave) || {};
  const hifuDef = modo === 'continuidad' ? !!f.hifuSugerido : false;
  const enero = periodo.slice(5, 7) === '01';
  const op = { hifu: hifuDef, disculpas: true, anio_nuevo: enero };
  let pl = plantillaPara(modo, op.hifu);
  let editado = false;
  const partes = () => L.partesNombre(f.nombre, ($('#ct-wa-saludo') || {}).value ?? pref.saludo);
  const generar = () => { const n = partes(); return L.armarMensaje(pl.texto, { nombre: n.nombre, apellido: n.apellido, nombre_completo: n.completo, periodo, tratamiento: f.tratamiento }, op); };
  const plantillasTipo = Object.values(S.plantillas).filter((x) => (modo === 'continuidad' ? x.tipo === 'continuidad' : esRec ? x.tipo === 'reencuentro' : x.tipo === modo || x.tipo === 'seguimiento'));
  const ult = esRec ? f.ultimoContacto : f.ultimoContacto;
  const tituloModo = { continuidad: 'Consulta de continuidad', recordatorio: 'Recordatorio de continuidad', seguimiento: 'Seguimiento', reencuentro: 'Mensaje de reencuentro', frecuente: 'Invitación a paciente frecuente' }[modo];
  const m = modal(`<h3>${esc(tituloModo)}</h3><p class="ct-msub">Revisá el mensaje antes de abrir WhatsApp. Nada se envía solo.</p>
    ${otro ? `<div class="ct-adv warn">⚠️ <b>${esc(quien(otro.por))}</b> está preparando un mensaje para esta paciente (reservado hasta las ${new Date(otro.hasta).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}). Coordinen para no escribirle dos veces.</div>` : ''}
    ${advert ? `<div class="ct-adv warn">⚠️ ${esc(advert)}</div>` : ''}
    <div class="ct-ficha-d"><div><span>Paciente</span><b>${esc(f.nombre)}</b></div><div><span>Teléfono</span><b>${esc(f.telefono)}</b></div><div><span>Período</span><b>${esc(L.etiquetaPeriodo(periodo))}</b></div><div><span>Última comunicación</span><b>${ult ? esc(fmtMs(ult)) : 'Nunca'}</b></div></div>
    <div class="ct-form">
      <div class="ct-2c"><div><label class="ct-l" for="ct-wa-pl">Plantilla</label><select id="ct-wa-pl" class="ct-sel">${plantillasTipo.map((x) => `<option value="${esc(x.id)}" ${x.id === pl.id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></div>
      <div><label class="ct-l" for="ct-wa-saludo">Nombre para el saludo</label><input id="ct-wa-saludo" class="ct-in" value="${esc(partes().nombre)}" placeholder="Sin nombre: saludo genérico" maxlength="40"></div></div>
      ${modo === 'continuidad' ? `<label class="ct-l">Personalización</label><div class="ct-bar" style="margin:0">
        <label class="ct-sw"><input type="checkbox" data-wa-op="hifu" ${op.hifu ? 'checked' : ''}> Incluir recordatorio de HIFU corporal ${f.hifuSugerido ? '<span class="ct-tag">tiene HIFU la 1ª semana</span>' : '<span class="ct-sub">(no hay HIFU planificado)</span>'}</label>
        <label class="ct-sw"><input type="checkbox" data-wa-op="disculpas" checked> Incluir párrafo de disculpas</label>
        <label class="ct-sw"><input type="checkbox" data-wa-op="anio_nuevo" ${op.anio_nuevo ? 'checked' : ''} ${enero ? '' : 'disabled'}> Saludo de año nuevo ${enero ? '' : '<span class="ct-sub">(solo enero)</span>'}</label></div>` : ''}
      <label class="ct-l" for="ct-wa-txt">Mensaje <span class="ct-sub" style="display:inline;text-transform:none;letter-spacing:0">— podés editarlo solo para esta paciente; la plantilla no cambia</span></label>
      <textarea id="ct-wa-txt" class="ct-ta">${esc(generar())}</textarea>
    </div>
    <div class="ct-modal-pie">
      <button class="ct-btn" data-wa="cancelar">Cancelar</button>
      <button class="ct-btn" data-wa="copiar">📋 Copiar mensaje</button>
      <button class="ct-btn" data-wa="ya">Ya lo envié</button>
      <button class="ct-btn wa" data-wa="abrir" data-foco>${WA}Abrir WhatsApp</button>
    </div>
    <p class="ct-nota" id="ct-wa-nota">Abrir WhatsApp no registra nada: al volver te preguntamos si el mensaje salió.</p>`, { alCerrar: (v) => { if (v !== 'confirmado' && v !== 'pregunta') liberarContacto(col, id); } });
  const tx = $('#ct-wa-txt', m.el);
  const regen = () => { if (!editado) tx.value = generar(); };
  tx.addEventListener('input', () => { editado = true; });
  $('#ct-wa-saludo', m.el).addEventListener('input', regen);
  $('#ct-wa-pl', m.el).addEventListener('change', (e) => { pl = S.plantillas[e.target.value] || pl; editado = false; regen(); });
  m.el.querySelectorAll('[data-wa-op]').forEach((c) => c.addEventListener('change', () => { op[c.dataset.waOp] = c.checked; if (c.dataset.waOp === 'hifu' && modo === 'continuidad' && !(S.plantillasMes[S.periodo] || {}).continuidad) { pl = plantillaPara('continuidad', op.hifu); $('#ct-wa-pl', m.el).value = pl.id; } editado = false; regen(); }));
  const datosEnvio = () => ({ modo, clave: f.clave, nombre: f.nombre, periodo, col, id, plantilla: pl.id, plantillaVersion: pl.version || 0, saludo: ($('#ct-wa-saludo', m.el).value || '').trim(), estadoAnterior: f.estado, esRec, numero: f.numero });
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-wa]'); if (!b) return;
    const a = b.dataset.wa;
    if (a === 'cancelar') return m.cerrar('cancelar');
    if (a === 'copiar') { await copiar(tx.value); return; }
    if (a === 'ya') { m.cerrar('pregunta'); return preguntarEnvio(datosEnvio()); }
    if (a === 'abrir') {
      const texto = tx.value;
      // Datos de tratamiento: no viajan en la URL. Se copia el mensaje y se abre el chat.
      const sensible = L.mencionaTratamiento(texto, f.tratamiento);
      if (sensible) await copiar(texto, true);
      const url = 'https://wa.me/' + f.numero + (sensible ? '' : '?text=' + encodeURIComponent(texto));
      _envio = { ...datosEnvio(), abiertoEn: ahora() };
      const w = window.open(url, '_blank', 'noopener');
      if (!w) location.href = url;
      $('#ct-wa-nota', m.el).innerHTML = sensible ? '📋 <b>Mensaje copiado.</b> Pegalo en el chat de WhatsApp (menciona un tratamiento, por eso no va en el enlace). Al volver te preguntamos si salió.' : 'Se abrió WhatsApp. Al volver te preguntamos si el mensaje salió.';
      m.cerrar('pregunta');
      esperarVuelta();
    }
  });
}
async function copiar(t, silencioso) {
  try { await navigator.clipboard.writeText(t); if (!silencioso) aviso('Copiado'); return true; }
  catch (_) { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (__) {} a.remove(); if (!silencioso) aviso(ok ? 'Copiado' : 'No se pudo copiar'); return ok; }
}
function esperarVuelta() {
  const volver = () => {
    if (document.visibilityState !== 'visible' || !_envio) return;
    if (ahora() - _envio.abiertoEn < 1200) return;
    document.removeEventListener('visibilitychange', volver); window.removeEventListener('focus', volver);
    const d = _envio; _envio = null; preguntarEnvio(d);
  };
  document.addEventListener('visibilitychange', volver); window.addEventListener('focus', volver);
  // Si el navegador no avisa la vuelta (misma pestaña), se pregunta igual a los pocos segundos.
  setTimeout(() => { if (_envio && document.visibilityState === 'visible' && document.hasFocus()) volver(); }, 4000);
}
function preguntarEnvio(d) {
  const m = modal(`<div style="text-align:center"><div style="width:56px;height:56px;margin:0 auto 10px;border-radius:50%;background:#25d366;color:#fff;display:flex;align-items:center;justify-content:center" aria-hidden="true">${WA.replace('class="ct-wa-ico"', 'class="ct-wa-ico xl"')}</div>
    <h3>¿Pudiste enviar el mensaje a ${esc(L.partesNombre(d.nombre).nombre || d.nombre)}?</h3><p class="ct-msub">Solo si salió se registra el contacto y la paciente pasa a «Esperando respuesta».</p></div>
    <div class="ct-confirm-ops"><button class="ct-btn pri" data-c="si" data-foco>Sí, mensaje enviado</button><button class="ct-btn wa" data-c="siguiente">Confirmar y continuar con el siguiente</button><button class="ct-btn" data-c="no">Todavía no</button><button class="ct-btn" data-c="cancelar">Cancelar</button></div>`, { chico: true, alCerrar: (v) => { if (v !== 'si' && v !== 'siguiente') liberarContacto(d.col, d.id); } });
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    if (c === 'no' || c === 'cancelar') return m.cerrar(c);
    b.disabled = true;
    const ok = await confirmarEnvio(d);
    m.cerrar(c);
    if (ok && c === 'siguiente') siguientePendiente(d);
  });
}
async function confirmarEnvio(d) {
  const t = ahora();
  try {
    let res;
    if (d.esRec) {
      res = await actualizar(COL.rec, d.id, { clave: d.clave, nombre: d.nombre }, (cur) => {
        const nuevoCiclo = !cur.contactadoEn || cur.estado === 'recuperado' || (t - cur.contactadoEn) > S.cfg.ventanaRecuperacionDias * 86400000;
        return { estado: 'esperando', ultimoContactoEn: t, ultimoContactoPor: usuario(), ultimoTipo: d.modo, intentos: (cur.intentos || 0) + 1, contactadoEn: nuevoCiclo ? t : cur.contactadoEn, proximoContacto: '', reserva: null };
      });
      aplicarLocal(COL.rec, d.clave, null, res.nuevo);
    } else {
      res = await actualizar(COL.cont, d.id, { clave: d.clave, nombre: d.nombre, periodo: d.periodo }, (cur) => {
        const c = { ultimoContactoEn: t, ultimoTipo: d.modo, intentos: (cur.intentos || 0) + 1, reserva: null, enviadoPor: usuario() };
        if (d.modo === 'recordatorio') c.recordatorios = (cur.recordatorios || 0) + 1;
        if (!cur.enviadoEn) c.enviadoEn = t;
        if (!cur.estado || cur.estado === 'pendiente' || d.modo === 'seguimiento') c.estado = 'esperando';
        if (d.modo === 'seguimiento') c.proximoContacto = '';
        return c;
      });
      aplicarLocal(COL.cont, d.clave, d.periodo, res.nuevo);
    }
    if (d.saludo !== undefined && d.saludo !== ((S.prefs.get(d.clave) || {}).saludo || '') && d.saludo !== L.partesNombre(d.nombre).nombre) {
      F().setDoc(ref(COL.pref, L.idSeguro(d.clave)), { clave: d.clave, saludo: L.limpiarTexto(d.saludo, 40), actualizadoEn: t, actualizadoPor: usuario() }, { merge: true }).then(() => S.prefs.set(d.clave, { ...(S.prefs.get(d.clave) || {}), saludo: d.saludo })).catch(() => {});
    }
    await registrarCom({ clave: d.clave, nombre: d.nombre, tipo: d.modo, accion: 'envio', periodo: d.esRec ? '' : d.periodo, plantilla: d.plantilla, plantillaVersion: d.plantillaVersion, estadoAnterior: d.estadoAnterior, estadoNuevo: res.nuevo.estado || d.estadoAnterior });
    avisoDeshacer(`Registrado: mensaje enviado a ${d.nombre}`, { col: d.esRec ? COL.rec : COL.cont, id: d.id, clave: d.clave, nombre: d.nombre, periodo: d.periodo, esRec: d.esRec });
    render();
    return true;
  } catch (e) { errorEscritura(e); recargarPronto(); return false; }
}
function siguientePendiente(d) {
  let lista;
  if (d.esRec) lista = filasVisiblesRec(d.modo === 'frecuente').filter((f) => f.habilitado && f.numero && f.clave !== d.clave && f.estado === 'pendiente');
  else lista = filasVisiblesCont(calcCont(S.periodo).filas).filter((f) => f.estado === 'pendiente' && f.numero && f.clave !== d.clave);
  if (!lista.length) { aviso(d.esRec ? 'No quedan más pacientes para invitar con estos filtros.' : '¡Excelente trabajo! 🤩 No quedan pendientes con estos filtros.'); return; }
  setTimeout(() => abrirWhatsApp(d.esRec ? d.modo : 'continuidad', lista[0].clave), 150);
}

// Aviso con "Deshacer" (también disponible en el menú ⋯ de cada paciente).
function avisoDeshacer(texto, x) {
  S.ultimoUndo = x;
  aviso(texto + ' · podés deshacerlo desde ⋯');
  const t = document.getElementById('toast') || document.querySelector('.toast,#aviso,#mensajeAviso');
  if (t && !t.querySelector('.ct-undo')) {
    const b = document.createElement('button'); b.className = 'ct-undo'; b.type = 'button'; b.textContent = 'Deshacer';
    b.style.cssText = 'margin-left:10px;background:none;border:0;color:inherit;font:inherit;font-weight:800;text-decoration:underline;cursor:pointer';
    b.addEventListener('click', () => deshacer(x)); t.appendChild(b); setTimeout(() => b.remove(), 6000);
  }
}
async function deshacer(x) {
  try {
    const r = ref(x.col, x.id);
    let restaurado = null, estadoAntes = null;
    await F().runTransaction(C.db, async (tx) => {
      const s = await tx.get(r);
      const cur = s.exists() ? s.data() : {};
      if (!cur.deshacer || !cur.deshacer.campos) throw new Error('nada');
      estadoAntes = cur.estado;
      restaurado = { ...cur.deshacer.campos, deshacer: null, actualizadoEn: ahora(), actualizadoPor: usuario(), version: (cur.version || 0) + 1 };
      tx.set(r, restaurado, { merge: true });
    });
    if (x.col === COL.rec) aplicarLocal(COL.rec, x.clave, null, restaurado); else aplicarLocal(COL.cont, x.clave, x.periodo, restaurado);
    if (restaurado.prefNoContactar !== undefined) {
      await F().setDoc(ref(COL.pref, L.idSeguro(x.clave)), { clave: x.clave, noContactar: !!restaurado.prefNoContactar, actualizadoEn: ahora(), actualizadoPor: usuario() }, { merge: true });
      S.prefs.set(x.clave, { ...(S.prefs.get(x.clave) || {}), noContactar: !!restaurado.prefNoContactar });
    }
    await registrarCom({ clave: x.clave, nombre: x.nombre, tipo: x.esRec ? 'reencuentro' : 'continuidad', accion: 'deshacer', periodo: x.esRec ? '' : x.periodo, estadoAnterior: estadoAntes, estadoNuevo: restaurado.estado || 'pendiente' });
    aviso('Cambio deshecho');
    render();
  } catch (e) { if (e && e.message === 'nada') aviso('No hay un cambio para deshacer.'); else errorEscritura(e); }
}

// ── Registrar respuesta ────────────────────────────────────────────────
function registrarRespuesta(modo, clave) {
  const esRec = modo === 'reencuentro';
  const f = esRec ? calcRec().find((x) => x.clave === clave) : calcCont(S.periodo).filas.find((x) => x.clave === clave);
  if (!f) return aviso('No se encontró la paciente en la lista actual.');
  const d = f.doc || {};
  const disp = L.normalizarDisponibilidad(d.disponibilidad);
  const opciones = esRec
    ? Object.entries(L.ESTADOS_REC).filter(([k]) => !['pendiente', 'enviado', 'recuperado', 'turno_agendado'].includes(k)).map(([k, v]) => [k, v.txt])
    : Object.entries(L.RESPUESTAS).map(([k, v]) => [k, v.txt]);
  const actual = esRec ? (d.estado || '') : (d.respuesta || '');
  const m = modal(`<h3>Registrar respuesta</h3><p class="ct-msub">${esc(f.nombre)} · ${esRec ? 'Reencuentro' : 'Continuidad de ' + esc(L.etiquetaPeriodo(S.periodo))}</p>
    <form class="ct-form" novalidate>
      <label class="ct-l">Respuesta</label><div class="ct-ops" role="radiogroup">${opciones.map(([k, t]) => `<label class="ct-op"><input type="radio" name="resp" value="${k}" ${actual === k ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>
      <label class="ct-l">Días disponibles</label><div class="ct-pills">${L.DIAS.map(([k, t]) => `<label class="ct-pill"><input type="checkbox" name="dia" value="${k}" ${disp.dias.includes(k) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <label class="ct-l">Franja horaria</label><div class="ct-pills">${L.FRANJAS.map(([k, t]) => `<label class="ct-pill"><input type="checkbox" name="franja" value="${k}" ${disp.franjas.includes(k) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <label class="ct-l" for="ct-r-hor">Horarios específicos</label><input id="ct-r-hor" class="ct-in" name="horarios" value="${esc(disp.horarios)}" placeholder="Ej.: martes y jueves después de las 17" maxlength="200">
      <div class="ct-2c"><div><label class="ct-l" for="ct-r-reg">Fecha estimada de regreso</label><input id="ct-r-reg" type="date" class="ct-in" name="regreso" value="${esc(d.regreso || '')}"></div>
      <div><label class="ct-l" for="ct-r-prox">Próximo contacto</label><input id="ct-r-prox" type="date" class="ct-in" name="proximoContacto" value="${esc(d.proximoContacto || '')}" min="${hoy()}"></div></div>
      <label class="ct-l" for="ct-r-mot">Motivo de pausa o discontinuidad (opcional)</label><input id="ct-r-mot" class="ct-in" name="motivo" value="${esc(d.motivo || '')}" maxlength="200" placeholder="Ej.: viaje, económico, horarios…">
      <label class="ct-l" for="ct-r-obs">Observaciones internas</label><textarea id="ct-r-obs" class="ct-ta corta" name="obs" maxlength="1000">${esc(d.obs || '')}</textarea>
      <div class="ct-adv err" id="ct-r-err" hidden></div>
    </form>
    <div class="ct-modal-pie"><button class="ct-btn" data-r="cancelar">Cancelar</button><button class="ct-btn pri" data-r="guardar">Guardar respuesta</button></div>`);
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    if (b.dataset.r === 'cancelar') return m.cerrar('cancelar');
    const fm = $('form', m.el);
    const raw = { respuesta: (fm.querySelector('[name=resp]:checked') || {}).value || '', disponibilidad: { dias: [...fm.querySelectorAll('[name=dia]:checked')].map((x) => x.value), franjas: [...fm.querySelectorAll('[name=franja]:checked')].map((x) => x.value), horarios: fm.horarios.value }, regreso: fm.regreso.value, proximoContacto: fm.proximoContacto.value, obs: fm.obs.value, motivo: fm.motivo.value };
    let v;
    if (esRec) {
      const err = []; if (!L.ESTADOS_REC[raw.respuesta]) err.push('Elegí una respuesta.');
      if (raw.proximoContacto && raw.proximoContacto < hoy()) err.push('El próximo contacto no puede ser una fecha pasada.');
      if (raw.respuesta === 'mas_adelante' && !raw.proximoContacto) err.push('Indicá cuándo volver a contactar.');
      v = { ok: !err.length, errores: err, datos: { estado: raw.respuesta, respuesta: raw.respuesta, disponibilidad: L.normalizarDisponibilidad(raw.disponibilidad), regreso: raw.regreso, proximoContacto: raw.proximoContacto, obs: L.limpiarTexto(raw.obs), motivo: L.limpiarTexto(raw.motivo, 200) } };
    } else v = L.validarRespuesta(raw, hoy());
    const er = $('#ct-r-err', m.el);
    if (!v.ok) { er.hidden = false; er.innerHTML = v.errores.map(esc).join('<br>'); return; }
    b.disabled = true;
    const ok = await guardarRespuesta(esRec, f, v.datos);
    if (!ok) { b.disabled = false; return; }
    m.cerrar('ok');
    if (!esRec && (v.datos.estado === 'continua')) ofrecerAgendar(f);
    if (esRec && ['quiere_agendar', 'interesado'].includes(v.datos.estado)) ofrecerAgendar(f);
  });
}
async function guardarRespuesta(esRec, f, dt) {
  const t = ahora();
  const col = esRec ? COL.rec : COL.cont;
  const id = esRec ? L.idSeguro(f.clave) : L.idContinuidad(S.periodo, f.clave);
  const noCom = dt.estado === 'no_contactar';
  try {
    const regreso = dt.respuesta === 'otro_mes' && !dt.regreso ? L.inicioPeriodo(L.sumarMeses(S.periodo, 1)) : dt.regreso;
    const res = await actualizar(col, id, esRec ? { clave: f.clave, nombre: f.nombre } : { clave: f.clave, nombre: f.nombre, periodo: S.periodo }, (cur) => {
      const c = { estado: dt.estado, respuesta: dt.respuesta, disponibilidad: dt.disponibilidad, regreso: regreso || '', proximoContacto: dt.proximoContacto || '', obs: dt.obs, motivo: dt.motivo, reserva: null };
      if (!cur.respondidoEn) c.respondidoEn = t;
      if (noCom) c.prefNoContactar = true;
      return c;
    }, { esperarEstado: f.doc ? (f.doc.estado || 'pendiente') : undefined });
    aplicarLocal(col, f.clave, S.periodo, res.nuevo);
    if (noCom) await marcarPreferencia(f, true, false);
    await registrarCom({ clave: f.clave, nombre: f.nombre, tipo: esRec ? 'reencuentro' : 'continuidad', accion: 'respuesta', periodo: esRec ? '' : S.periodo, respuesta: dt.respuesta, estadoAnterior: f.estado, estadoNuevo: dt.estado, disponibilidad: dt.disponibilidad, obs: dt.obs, proximoContacto: dt.proximoContacto || '' });
    avisoDeshacer('Respuesta registrada', { col, id, clave: f.clave, nombre: f.nombre, periodo: S.periodo, esRec });
    render();
    return true;
  } catch (e) { errorEscritura(e); recargarPronto(); if (e && e.conflicto) { await cargar(true); render(); } return false; }
}
function ofrecerAgendar(f) {
  const m = modal(`<div style="text-align:center"><div style="font-size:34px" aria-hidden="true">💚</div><h3>¡${esc(L.partesNombre(f.nombre).nombre || 'La paciente')} continúa!</h3><p class="ct-msub">¿Querés agendarle el turno ahora? Se abre la Grilla con la paciente ya elegida; el turno lo confirmás vos.</p></div>
    <div class="ct-confirm-ops"><button class="ct-btn pri" data-a="si" data-foco>📅 Agendar turno</button><button class="ct-btn" data-a="no">Más tarde</button></div>`, { chico: true });
  m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (!b) return; m.cerrar(b.dataset.a); if (b.dataset.a === 'si') agendar(f); });
}
function agendar(f) {
  const periodo = S.tab === 'continuidad' ? S.periodo : periodoPorDefecto();
  C.agendar({ clave: f.clave, dni: f.clave.startsWith('dni:') ? f.clave.slice(4) : '', nombre: f.nombre, phone: f.telefono, fecha: L.inicioPeriodo(periodo) > hoy() ? L.inicioPeriodo(periodo) : hoy() });
}

// ── Otras acciones (programar, observación, revisar, preferencias) ─────
function programarContacto(modo, clave) {
  const esRec = modo === 'reencuentro';
  const f = esRec ? calcRec().find((x) => x.clave === clave) : (calcCont(S.periodo).filas.find((x) => x.clave === clave) || calcCont(periodoPorDefecto()).filas.find((x) => x.clave === clave));
  if (!f) return;
  const per = esRec ? '' : (calcCont(S.periodo).filas.some((x) => x.clave === clave) ? S.periodo : periodoPorDefecto());
  const m = modal(`<h3>Programar contacto</h3><p class="ct-msub">${esc(f.nombre)}</p><form class="ct-form" novalidate>
    <label class="ct-l" for="ct-p-f">Fecha</label><input id="ct-p-f" type="date" class="ct-in" name="fecha" min="${hoy()}" value="${esc(f.proximoContacto || L.sumarDias(hoy(), 7))}" data-foco>
    <label class="ct-l" for="ct-p-n">Nota (opcional)</label><input id="ct-p-n" class="ct-in" name="nota" maxlength="200"><div class="ct-adv err" hidden></div></form>
    <div class="ct-modal-pie">${f.proximoContacto ? '<button class="ct-btn" data-p="quitar">Quitar programación</button>' : ''}<button class="ct-btn" data-p="cancelar">Cancelar</button><button class="ct-btn pri" data-p="ok">Programar</button></div>`, { chico: true });
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    if (b.dataset.p === 'cancelar') return m.cerrar();
    const fecha = b.dataset.p === 'quitar' ? '' : $('[name=fecha]', m.el).value;
    if (b.dataset.p === 'ok' && (!L.esFecha(fecha) || fecha < hoy())) { const er = $('.ct-adv', m.el); er.hidden = false; er.textContent = 'Elegí una fecha de hoy en adelante.'; return; }
    const nota = L.limpiarTexto($('[name=nota]', m.el).value, 200);
    const col = esRec ? COL.rec : COL.cont, id = esRec ? L.idSeguro(clave) : L.idContinuidad(per, clave);
    try {
      const res = await actualizar(col, id, esRec ? { clave, nombre: f.nombre } : { clave, nombre: f.nombre, periodo: per }, (cur) => ({ proximoContacto: fecha, ...(esRec && fecha && !['interesado', 'info', 'quiere_agendar'].includes(cur.estado) ? { estado: 'mas_adelante' } : {}), ...(nota ? { obs: nota } : {}) }));
      aplicarLocal(col, clave, per, res.nuevo);
      await registrarCom({ clave, nombre: f.nombre, tipo: esRec ? 'reencuentro' : 'seguimiento', accion: 'programado', periodo: per, proximoContacto: fecha, obs: nota, estadoAnterior: f.estado, estadoNuevo: res.nuevo.estado || f.estado });
      m.cerrar(); aviso(fecha ? 'Contacto programado para el ' + L.fechaCorta(fecha) : 'Programación quitada'); render();
    } catch (er) { errorEscritura(er); }
  });
}
function editarObs(modo, clave) {
  const esRec = modo === 'reencuentro';
  const f = esRec ? calcRec().find((x) => x.clave === clave) : calcCont(S.periodo).filas.find((x) => x.clave === clave);
  if (!f) return;
  const m = modal(`<h3>Observación interna</h3><p class="ct-msub">${esc(f.nombre)} · no se envía a la paciente</p><textarea class="ct-ta corta" maxlength="1000" data-foco>${esc(f.obs || '')}</textarea><div class="ct-modal-pie"><button class="ct-btn" data-o="no">Cancelar</button><button class="ct-btn pri" data-o="si">Guardar</button></div>`, { chico: true });
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-o]'); if (!b) return; if (b.dataset.o === 'no') return m.cerrar();
    const obs = L.limpiarTexto($('textarea', m.el).value);
    const col = esRec ? COL.rec : COL.cont, id = esRec ? L.idSeguro(clave) : L.idContinuidad(S.periodo, clave);
    try { const res = await actualizar(col, id, esRec ? { clave, nombre: f.nombre } : { clave, nombre: f.nombre, periodo: S.periodo }, () => ({ obs })); aplicarLocal(col, clave, S.periodo, res.nuevo); await registrarCom({ clave, nombre: f.nombre, tipo: esRec ? 'reencuentro' : 'continuidad', accion: 'nota', periodo: esRec ? '' : S.periodo, obs }); m.cerrar(); aviso('Observación guardada'); render(); }
    catch (er) { errorEscritura(er); }
  });
}
async function marcarPreferencia(f, noContactar, registrar = true) {
  const id = L.idSeguro(f.clave);
  const t = ahora();
  const prev = S.prefs.get(f.clave) || {};
  const historial = Array.isArray(prev.historial) ? prev.historial.slice(-19) : [];
  historial.push({ noContactar, en: t, por: usuario() });
  await F().setDoc(ref(COL.pref, id), { clave: f.clave, nombre: f.nombre, noContactar, desde: noContactar ? t : null, actualizadoEn: t, actualizadoPor: usuario(), historial }, { merge: true });
  S.prefs.set(f.clave, { ...prev, clave: f.clave, noContactar, historial });
  if (registrar) await registrarCom({ clave: f.clave, nombre: f.nombre, tipo: 'continuidad', accion: 'preferencia', estadoAnterior: noContactar ? f.estado : 'no_contactar', estadoNuevo: noContactar ? 'no_contactar' : 'pendiente' });
}

// ── Exportaciones ──────────────────────────────────────────────────────
function descargar(nombre, contenido) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8' })); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function confirmarCsv(titulo, alAceptar) {
  const m = modal(`<h3>${esc(titulo)}</h3><p class="ct-msub">Se exporta información administrativa (nombre, teléfono, estado, fechas). El tratamiento queda afuera salvo que lo pidas.</p><label class="ct-sw"><input type="checkbox" id="ct-csv-trat"> Incluir el tratamiento</label><div class="ct-modal-pie"><button class="ct-btn" data-x="no">Cancelar</button><button class="ct-btn pri" data-x="si" data-foco>Descargar CSV</button></div>`, { chico: true });
  m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; const trat = $('#ct-csv-trat', m.el).checked; m.cerrar(); if (b.dataset.x === 'si') alAceptar(trat); });
}
function csvCont() {
  confirmarCsv('Exportar ' + L.etiquetaPeriodo(S.periodo), (trat) => {
    const l = filasVisiblesCont(calcCont(S.periodo).filas);
    const cols = [{ titulo: 'Paciente', valor: (f) => f.nombre }, { titulo: 'Teléfono', valor: (f) => f.telefono }, ...(trat ? [{ titulo: 'Tratamiento', valor: (f) => f.tratamiento }] : []), { titulo: 'Última sesión', valor: (f) => L.fechaCorta(f.ultima) }, { titulo: 'Próximo turno', valor: (f) => f.proximo }, { titulo: 'Estado', valor: (f) => L.ESTADOS_CONT[f.estado].txt }, { titulo: 'Último contacto', valor: (f) => (f.ultimoContacto ? fmtMs(f.ultimoContacto) : '') }, { titulo: 'Disponibilidad', valor: (f) => L.textoDisponibilidad(f.disponibilidad) }, { titulo: 'Próximo contacto', valor: (f) => L.fechaCorta(f.proximoContacto) }, { titulo: 'Responsable', valor: (f) => quien(f.responsable) }];
    descargar(`continuidad-${S.periodo}.csv`, L.aCSV(l, cols));
  });
}
function csvRec() {
  confirmarCsv('Exportar Reencuentro', (trat) => {
    const l = filasVisiblesRec(false);
    descargar(`reencuentro-${hoy()}.csv`, L.aCSV(l, [{ titulo: 'Paciente', valor: (f) => f.nombre }, { titulo: 'Teléfono', valor: (f) => f.telefono }, ...(trat ? [{ titulo: 'Último tratamiento', valor: (f) => f.tratamiento }] : []), { titulo: 'Última sesión', valor: (f) => L.fechaCorta(f.ultima) }, { titulo: 'Sin venir', valor: (f) => f.inactividad }, { titulo: 'Sesiones', valor: (f) => f.sesiones }, { titulo: 'Último contacto', valor: (f) => (f.ultimoContacto ? fmtMs(f.ultimoContacto) : '') }, { titulo: 'Intentos', valor: (f) => f.intentos }, { titulo: 'Estado', valor: (f) => L.ESTADOS_REC[f.estado].txt }]));
  });
}
function csvHist() {
  const l = S.coms || [];
  descargar(`comunicaciones-${hoy()}.csv`, L.aCSV(l, [{ titulo: 'Fecha', valor: (c) => fmtMs(c.en) }, { titulo: 'Paciente', valor: (c) => c.nombre }, { titulo: 'Qué pasó', valor: (c) => textoCom(c) }, { titulo: 'Tipo', valor: (c) => TIPO_TXT[c.tipo] || c.tipo }, { titulo: 'Período', valor: (c) => c.periodo || '' }, { titulo: 'Responsable', valor: (c) => c.usuario }, { titulo: 'Plantilla', valor: (c) => (c.plantilla ? c.plantilla + ' v' + (c.plantillaVersion || 0) : '') }, { titulo: 'Observaciones', valor: (c) => c.obs || '' }]));
}
function imprimir() {
  const l = calcCont(S.periodo).filas.filter((f) => f.estado === 'pendiente').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  document.getElementById('ct-imprimir')?.remove();
  const d = document.createElement('div'); d.id = 'ct-imprimir';
  d.innerHTML = `<h2 style="font-family:'Playfair Display',serif;margin:0 0 4px">Pendientes de contactar — ${esc(L.etiquetaPeriodo(S.periodo))}</h2><p style="margin:0 0 12px;font-size:12px">Espacio Mimar T · ${l.length} pacientes · impreso el ${L.fechaCorta(hoy())}</p>
  <table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr>${['', 'Paciente', 'Teléfono', 'Última sesión', 'Próximo turno', 'Notas'].map((h) => `<th style="text-align:left;border-bottom:1.5px solid #333;padding:5px">${h}</th>`).join('')}</tr></thead><tbody>${l.map((f) => `<tr><td style="border-bottom:1px solid #ccc;padding:6px">☐</td><td style="border-bottom:1px solid #ccc;padding:6px">${esc(f.nombre)}</td><td style="border-bottom:1px solid #ccc;padding:6px">${esc(f.telefono)}</td><td style="border-bottom:1px solid #ccc;padding:6px">${L.fechaCorta(f.ultima)}</td><td style="border-bottom:1px solid #ccc;padding:6px">${f.proximo ? L.fechaCorta(f.proximo.slice(0, 10)) : ''}</td><td style="border-bottom:1px solid #ccc;padding:6px;width:30%"></td></tr>`).join('')}</tbody></table>`;
  document.body.appendChild(d);
  setTimeout(() => { window.print(); setTimeout(() => d.remove(), 800); }, 60);
}

// ── Eventos ────────────────────────────────────────────────────────────
async function onClick(e) {
  const tab = e.target.closest('.ct-tabs [data-tab]');
  if (tab) { S.tab = tab.dataset.tab; guardarVista(); return render(); }
  const b = e.target.closest('[data-acc]'); if (!b) return;
  const a = b.dataset.acc, k = b.dataset.k ? dec(b.dataset.k) : '', modo = b.dataset.modo || 'continuidad';
  if (a !== 'menu') cerrarMenus();
  if (S.tab === 'seguimientos' && modo === 'continuidad') S.periodo = periodoPorDefecto();
  const filaCualquiera = () => (modo === 'reencuentro' || modo === 'frecuente' ? calcRec().find((f) => f.clave === k) : calcCont(S.periodo).filas.find((f) => f.clave === k) || calcCont(periodoPorDefecto()).filas.find((f) => f.clave === k));
  switch (a) {
    case 'menu': { const mn = b.nextElementSibling; const on = !mn.classList.contains('on'); cerrarMenus(); if (on) { mn.classList.add('on'); b.setAttribute('aria-expanded', 'true'); const p = mn.querySelector('button'); if (p) p.focus(); } return; }
    case 'reintentar': case 'actualizar': S.coms = null; S.base = null; return abrir();
    case 'per': S.periodo = L.sumarMeses(S.periodo, Number(b.dataset.d)); S.pagina = 0; return render();
    case 'filtro': S.filtro = b.dataset.f; S.pagina = 0; guardarVista(); return render();
    case 'pag': S.pagina += Number(b.dataset.d); render(); return $('#ct-root .ct-lista')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    case 'pag-rec': S[b.dataset.p] += Number(b.dataset.d); return render();
    case 'rec-filtro': S.recFiltro = b.dataset.f; S.recPagina = 0; return render();
    case 'frec-rango': S.frecRango = b.dataset.f; S.frecPagina = 0; return render();
    case 'wa': return abrirWhatsApp(modo, k, b.dataset.origen);
    case 'resp': return registrarRespuesta(modo === 'frecuente' ? 'reencuentro' : modo, k);
    case 'ficha': return k && C.abrirFicha(k);
    case 'agendar': { const f = filaCualquiera(); return f && agendar(f); }
    case 'copiar-tel': { const f = filaCualquiera(); return f && copiar(f.telefono); }
    case 'obs': return editarObs(modo === 'frecuente' ? 'reencuentro' : modo, k);
    case 'programar': return programarContacto(modo === 'frecuente' ? 'reencuentro' : modo, k);
    case 'historial-p': S.histQ = (filaCualquiera() || {}).nombre || ''; S.tab = 'historial'; return render();
    case 'revisar': {
      const f = filaCualquiera(); if (!f) return;
      try { const res = await actualizar(COL.cont, L.idContinuidad(S.periodo, k), { clave: k, nombre: f.nombre, periodo: S.periodo }, () => ({ revisarLuego: !f.revisar })); aplicarLocal(COL.cont, k, S.periodo, res.nuevo); aviso(f.revisar ? 'Ya no está marcada' : 'Marcada para revisar más tarde'); render(); } catch (er) { errorEscritura(er); }
      return;
    }
    case 'confirmar-turnos': {
      const f = filaCualquiera(); if (!f) return;
      try {
        const id = L.idContinuidad(S.periodo, k);
        const res = await actualizar(COL.cont, id, { clave: k, nombre: f.nombre, periodo: S.periodo }, (cur) => ({ estado: 'turnos', respuesta: 'turnos', ...(cur.respondidoEn ? {} : { respondidoEn: ahora() }), sinMensaje: true }), { esperarEstado: f.doc ? (f.doc.estado || 'pendiente') : undefined });
        aplicarLocal(COL.cont, k, S.periodo, res.nuevo);
        await registrarCom({ clave: k, nombre: f.nombre, tipo: 'continuidad', accion: 'confirmacion', periodo: S.periodo, estadoAnterior: f.estado, estadoNuevo: 'turnos', respuesta: 'turnos' });
        avisoDeshacer('Continuidad confirmada (ya tiene turnos en ' + L.nombreMes(S.periodo) + ')', { col: COL.cont, id, clave: k, nombre: f.nombre, periodo: S.periodo, esRec: false });
        render();
      } catch (er) { errorEscritura(er); }
      return;
    }
    case 'deshacer': {
      const esRec = modo === 'reencuentro' || modo === 'frecuente';
      const f = filaCualquiera(); if (!f) return;
      return deshacer({ col: esRec ? COL.rec : COL.cont, id: esRec ? L.idSeguro(k) : L.idContinuidad(S.periodo, k), clave: k, nombre: f.nombre, periodo: S.periodo, esRec });
    }
    case 'no-contactar': case 'si-contactar': {
      const f = filaCualquiera(); if (!f) return;
      const no = a === 'no-contactar';
      const ok = await (window.mimarConfirmar ? window.mimarConfirmar({ titulo: no ? '¿Dejar de enviarle mensajes?' : '¿Volver a permitir mensajes?', texto: no ? `${f.nombre} no va a aparecer para contactar en ningún módulo (Continuidad, Reencuentro y Frecuentes) hasta que lo vuelvas a permitir. No se borra nada.` : `${f.nombre} vuelve a aparecer para contactar.`, si: no ? 'Sí, no enviar más' : 'Sí, permitir', no: 'Cancelar' }) : Promise.resolve(true));
      if (!ok) return;
      try { await marcarPreferencia(f, no); aviso(no ? 'Listo: no se le enviarán más mensajes' : 'Listo: se le pueden volver a enviar mensajes'); render(); } catch (er) { errorEscritura(er); }
      return;
    }
    case 'imprimir': return imprimir();
    case 'csv-cont': return csvCont();
    case 'csv-rec': return csvRec();
    case 'csv-hist': return csvHist();
    // Configuración
    case 'pl-sel': S.plantillaSel = b.dataset.id; _cfgHist = null; return render();
    case 'pl-var': case 'pl-op': {
      const tx = $('#ct-pl-texto'); if (!tx) return;
      const ins = a === 'pl-var' ? b.dataset.v : `[[${b.dataset.v}]]Texto del párrafo[[/${b.dataset.v}]]`;
      const i = tx.selectionStart ?? tx.value.length; tx.value = tx.value.slice(0, i) + ins + tx.value.slice(tx.selectionEnd ?? i); tx.focus(); tx.selectionStart = tx.selectionEnd = i + ins.length; return previewPlantilla();
    }
    case 'pl-guardar': {
      const p = S.plantillas[S.plantillaSel];
      return guardarPlantilla({ ...p, nombre: $('[data-pl=nombre]').value, tipo: ($('[data-pl=tipo]') || {}).value || p.tipo, texto: $('[data-pl=texto]').value }, 'edicion').then((ok) => ok && render());
    }
    case 'pl-restaurar': {
      const base = L.PLANTILLAS_DEFECTO[S.plantillaSel]; if (!base) return;
      const ok = await (window.mimarConfirmar ? window.mimarConfirmar({ titulo: '¿Restaurar la plantilla original?', texto: 'Se guarda como una versión nueva: la versión actual queda en el historial y la podés recuperar.', si: 'Restaurar', no: 'Cancelar' }) : Promise.resolve(true));
      if (ok) await guardarPlantilla({ ...base }, 'restaurar') && render();
      return;
    }
    case 'pl-duplicar': case 'pl-nueva': {
      const p = S.plantillas[S.plantillaSel];
      const id = 'p_' + ahora().toString(36);
      const nueva = a === 'pl-nueva' ? { id, nombre: 'Nueva plantilla', tipo: 'seguimiento', texto: '¡Hola, {nombre}! ¿Cómo estás? 🤩\n\n\n\n*¡Gracias por confiar en Espacio Mimar T!* 💚' } : { id, nombre: p.nombre + ' (copia)', tipo: p.tipo, texto: p.texto };
      if (await guardarPlantilla(nueva, a === 'pl-nueva' ? 'creacion' : 'duplicado')) { S.plantillaSel = id; render(); }
      return;
    }
    case 'pl-versiones': {
      const cont = $('#ct-pl-hist'); if (!cont) return;
      cont.innerHTML = '<p class="ct-sub">Cargando versiones…</p>';
      try {
        const s = await F().getDocs(F().query(F().collection(C.db, COL.hist), F().where('plantillaId', '==', S.plantillaSel)));
        _cfgHist = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => (y.version || 0) - (x.version || 0));
        cont.innerHTML = _cfgHist.length ? `<label class="ct-l">Versiones anteriores</label><div class="ct-plist">${_cfgHist.map((h, i) => `<button type="button" data-acc="pl-ver" data-i="${i}"><span>Versión ${h.version} · ${esc(h.accion || 'edición')}</span><small>${esc(fmtMs(h.en))} · ${esc(quien(h.por))}</small></button>`).join('')}</div><p class="ct-nota">Tocá una versión para cargarla en el editor; se guarda recién cuando tocás «Guardar cambios».</p>` : '<p class="ct-sub">Esta plantilla todavía no tiene versiones guardadas (se usa la original).</p>';
      } catch (er) { cont.innerHTML = '<p class="ct-sub">No se pudo leer el historial de versiones.</p>'; }
      return;
    }
    case 'pl-ver': { const h = _cfgHist && _cfgHist[Number(b.dataset.i)]; if (!h) return; $('#ct-pl-texto').value = h.texto; $('[data-pl=nombre]').value = h.nombre || ''; previewPlantilla(); return aviso('Versión ' + h.version + ' cargada en el editor (sin guardar)'); }
    case 'pl-mes-prev': {
      const prev = (S.plantillasMes[L.sumarMeses(periodoPorDefecto(), -1)] || {}).continuidad; if (!prev) return;
      return asignarPlantillaMes(prev);
    }
    case 'cfg-guardar': {
      const raw = {}; document.querySelectorAll('#ct-root [data-cfg]').forEach((x) => { raw[x.dataset.cfg] = x.value; });
      const cfg = L.normalizarConfig(raw);
      try { await guardarConfig({ config: cfg }); S.cfg = cfg; aviso('Ajustes guardados'); render(); } catch (er) { errorEscritura(er); }
      return;
    }
    default:
  }
}
async function asignarPlantillaMes(id) {
  const per = periodoPorDefecto();
  try { await guardarConfig({ plantillasMes: { [per]: { continuidad: id || null } } }); S.plantillasMes[per] = { continuidad: id || null }; aviso(id ? 'Plantilla asignada a ' + L.etiquetaPeriodo(per) : 'Se usa la predeterminada'); render(); }
  catch (er) { errorEscritura(er); }
}
let _tBusca = null;
function onInput(e) {
  const t = e.target;
  if (t.matches('#ct-pl-texto')) return previewPlantilla();
  const c = t.dataset.campo; if (!c) return;
  if (['q', 'recQ', 'histQ'].includes(c)) { S[c] = t.value; S.pagina = 0; S.recPagina = 0; clearTimeout(_tBusca); _tBusca = setTimeout(render, 160); }
}
function onChange(e) {
  const t = e.target;
  if (t.dataset.col) { S.columnas[t.dataset.col] = t.checked; guardarVista(); return render(); }
  if (t.dataset.prevOp) return previewPlantilla();
  const c = t.dataset.campo; if (!c || ['q', 'recQ', 'histQ'].includes(c)) return;
  if (c === 'plMes') return asignarPlantillaMes(t.value);
  S[c] = t.type === 'checkbox' ? t.checked : t.value;
  if (c === 'periodo' || c === 'grupo' || c === 'futuros' || c === 'ultima') S.pagina = 0;
  if (c.startsWith('rec')) S.recPagina = 0;
  if (c === 'orden' || c === 'recOrden' || c === 'frecOrden') guardarVista();
  render();
}

// ── Inicio ─────────────────────────────────────────────────────────────
export function initContinuidad(ctx) {
  C = ctx;
  window.ctAbrir = (tab) => abrir(tab);
  window.ctFichaComunicaciones = fichaComunicaciones;
  window.ctActualizarInsignia = actualizarInsignia;
}
