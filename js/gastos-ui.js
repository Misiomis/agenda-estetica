// Gastos y balance (Gestión y Cierre → 🧾 Gastos) — interfaz.
// Lógica pura en ./finanzas.js. Acá se lee/escribe Firestore y se arma la
// pantalla. Lee (sin modificar) Pagos, Pacientes, Turnos, Kits y el sistema
// anterior «Precio y pagos»; escribe solo en sus colecciones fin*.
//
// Colecciones (solo admin en firestore.rules, sin borrado):
//   finGastos/{id}          gasto (fijo, variable, inversión o compra de stock)
//   finPagosGasto/{id}      pago total o parcial de un gasto
//   finProveedores/{id}     proveedores
//   finInsumos/{id}         ítems de inventario
//   finStock/{id}           consumos, mermas y ajustes (costo fijado al registrarlos)
//   finTransferencias/{id}  movimientos entre cuentas propias
//   finArqueos/{id}         arqueos de caja
//   finAcreditaciones/{movimientoId}  comisión y fecha de acreditación de un cobro
//   finRealizaciones/{acuerdoId}      fecha de realización indicada a mano
//   finPresupuestos/{YYYY-MM}         presupuesto por categoría
//   finCierres/{YYYY-MM}    cierre del mes (foto) y reaperturas con motivo
//   finHistorial/{id}       historial de cambios (solo se agrega)
//   finConfig/general       cuentas, áreas, profesional por servicio, recetas

import * as F from './finanzas.js';
import { parsearPesos, desdeMilesArs, CATEGORIAS_COBRO } from './pagos-cuentas.js';
import { crearXlsx, descargar } from './xlsx-mini.js';

const COL = { g: 'finGastos', pg: 'finPagosGasto', prov: 'finProveedores', ins: 'finInsumos', st: 'finStock', tr: 'finTransferencias', arq: 'finArqueos', acr: 'finAcreditaciones', real: 'finRealizaciones', pres: 'finPresupuestos', cie: 'finCierres', hist: 'finHistorial', cfg: 'finConfig' };
const VIGENCIA_MS = 60000;
let C = null;
const S = {
  tab: 'resumen', per: { tipo: 'mes', ym: '' }, base: null, L: null, leidoMs: 0, cargando: null, error: '', faltanReglas: [],
  fg: { desde: '', hasta: '', categoria: '', tipo: '', estado: '', proveedor: '', area: '', texto: '' }, rentDim: 'linea', cajaMedio: '', invVer: 'items', histQ: '', pagina: 0,
};
const esc = (s) => (C ? C.escapeHtml(String(s == null ? '' : s)) : String(s));
const fp = F.formatearPesos;
const hoy = () => (C && C.hoy ? C.hoy() : new Date().toISOString().slice(0, 10));
const usuario = () => (C && C.usuario ? C.usuario() : '') || 'admin';
const aviso = (m) => C && C.aviso(m);
const $ = (sel, raiz = document) => raiz.querySelector(sel);
const fFecha = (iso) => (F.esFecha(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
const fMs = (ms) => (ms ? new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const nuevoId = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const quien = (email) => String(email || '').split('@')[0] || '—';
const signo = (n) => (n > 0 ? 'fz-pos' : n < 0 ? 'fz-neg' : '');
const fpS = (n) => (n > 0 ? '+' : '') + fp(n);
const etiquetaPer = (ym) => `${F.etiquetaMes(ym)} ${ym.slice(0, 4)}`;
const catTxt = (k) => F.CATEGORIAS_GASTO[k]?.txt || CATEGORIAS_COBRO[k] || k || '—';
const nombreCuenta = (id) => (id === 'transito' ? 'Pendiente de acreditar' : (F.cuentasDe({ cuentas: S.base?.config.cuentas }).find((c) => c.id === id) || { nombre: id }).nombre);

// ── Lectura ─────────────────────────────────────────────────────────────
const Fs = () => C.F;
const ref = (col, id) => Fs().doc(C.db, col, id);
async function leer(col, opcional) {
  try { const s = await Fs().getDocs(Fs().collection(C.db, col)); return s.docs.map((d) => ({ id: d.id, ...d.data() })); }
  catch (e) { if (opcional) { if (/permission/i.test(e.code || e.message || '')) S.faltanReglas.push(col); return []; } throw e; }
}
function rango() {
  if (S.per.tipo === 'anio') return { desde: `${S.per.anio}-01-01`, hasta: `${S.per.anio}-12-31`, txt: `Año ${S.per.anio}` };
  return { desde: S.per.ym + '-01', hasta: F.finDeMes(S.per.ym), txt: etiquetaPer(S.per.ym) };
}
function rangoAnterior() {
  if (S.per.tipo === 'anio') { const a = S.per.anio - 1; return { desde: `${a}-01-01`, hasta: `${a}-12-31`, txt: `año ${a}` }; }
  const ym = F.sumarMeses(S.per.ym, -1); return { desde: ym + '-01', hasta: F.finDeMes(ym), txt: F.etiquetaMes(ym).toLowerCase() + ' ' + ym.slice(0, 4) };
}

async function cargar(forzar) {
  if (!forzar && S.base && Date.now() - S.leidoMs < VIGENCIA_MS) return S.base;
  if (S.cargando) return S.cargando;
  S.faltanReglas = [];
  S.cargando = (async () => {
    const [reservasRaw, acuerdos, movimientos, pagosRaw, prestRaw, kitsRaw, legacyGastos, gastos, pagosGasto, proveedores, insumos, consumos, transferencias, arqueos, acrs, reals, presupuestos, cierres, cfgDocs] = await Promise.all([
      C.fetchReservas(), leer('cuentasAcuerdos', true), leer('cuentasMovimientos', true), leer('pagos', true), leer('prestaciones', true), leer('pedidosKit', true), leer('gastos', true),
      leer(COL.g, true), leer(COL.pg, true), leer(COL.prov, true), leer(COL.ins, true), leer(COL.st, true), leer(COL.tr, true), leer(COL.arq, true), leer(COL.acr, true), leer(COL.real, true), leer(COL.pres, true), leer(COL.cie, true), leer(COL.cfg, true),
    ]);
    const cfg = cfgDocs.find((d) => d.id === 'general') || {};
    const config = { cuentas: cfg.cuentas && cfg.cuentas.length ? cfg.cuentas : F.CUENTAS_DEFECTO, areas: cfg.areas && cfg.areas.length ? cfg.areas : F.AREAS_DEFECTO, profesionalPorServicio: cfg.profesionalPorServicio || {}, recetas: cfg.recetas || {}, cuentaPorMedio: cfg.cuentaPorMedio || {} };
    const nombres = new Map();
    const reservas = [];
    const resPorId = new Map();
    reservasRaw.forEach((r) => {
      if (!r || !r.fecha || (C.esBloqueo && C.esBloqueo(r))) return;
      const clave = C.claveDe(r) || '';
      const pid = clave.replace(/^dni:/, '');
      if (pid && !nombres.has(pid)) nombres.set(pid, C.nombreDe(r));
      const activa = C.esActiva(r);
      const x = { id: r.id, pacienteId: pid, fecha: r.fecha, hora: r.hora || '', activa, realizada: activa && C.yaPaso(r), cuentaSesion: !C.noCuenta(r), servicio: String(r.servicio || '').trim() || null,
        box: C.boxDe ? C.boxDe(r) : null, profesional: config.profesionalPorServicio[String(r.servicio || '').trim()] || null, duracionMin: Number(r.duracionMinutos) > 0 ? Number(r.duracionMinutos) : 60 };
      reservas.push(x); resPorId.set(r.id, x);
    });
    const pagosLegacy = pagosRaw.map((p) => {
      // El interés de tarjeta (recargo) también es dinero que entró.
      const pesos = p.tipo === 'devolucion' ? -desdeMilesArs(p.monto) : desdeMilesArs(p.monto) + desdeMilesArs(p.recargo);
      const md = p.metodoPago === 'efectivo' ? 'efectivo' : p.metodoPago === 'transferencia' ? 'transferencia' : 'otro';
      return { id: 'agenda_' + p.id, tipo: 'agenda', pacienteId: String(p.pacienteKey || '').replace(/^dni:/, ''), fechaCobro: p.fechaEfectiva, dinero: pesos, prestacionId: p.prestacionId || null, medios: { efectivo: 0, transferencia: 0, otro: 0, [md]: pesos }, concepto: 'Precio y pagos (sistema anterior)' };
    }).filter((p) => p.dinero);
    const prestacionesLegacy = prestRaw.map((p) => { const r = resPorId.get(p.reservaId || p.id); return { reservaId: p.reservaId || p.id, pacienteId: String(p.pacienteKey || '').replace(/^dni:/, ''), fecha: r ? r.fecha : null, servicio: r ? r.servicio : null, precioPesos: p.precioAcordado != null ? desdeMilesArs(p.precioAcordado) : 0, anulada: !!p.anulada, sinCargo: !!p.sinCargo }; });
    const pedidosKit = kitsRaw.map((p) => ({ id: p.id, pacienteId: String(p.dni || '').replace(/\D/g, '') || null, nombre: p.nombrePaciente || '', total: Math.round(Number(p.totalPedido) || 0), estado: /cancel|anulad/i.test(p.estado || '') ? 'cancelado' : p.estado || 'pendiente',
      entregadoFecha: p.estado === 'entregado' ? (F.fechaDeMs(F.msDe(p.entregadoAt)) || p.entregadoFecha || null) : null, productos: p.productos || (p.productosDetalle || []).map((d) => d.nombre) || [], pagos: Array.isArray(p.pagos) ? p.pagos : [] }));
    pedidosKit.forEach((p) => { if (p.pacienteId && p.nombre && !nombres.has(p.pacienteId)) nombres.set(p.pacienteId, p.nombre); });
    const acreditaciones = {}; acrs.forEach((a) => { acreditaciones[a.id] = a; });
    const realizacionesManual = {}; reals.forEach((a) => { realizacionesManual[a.id] = a; });
    const cierresM = {}; cierres.forEach((c) => { cierresM[c.id] = c; });
    const presM = {}; presupuestos.forEach((p) => { presM[p.id] = p.categorias || {}; });
    const servicios = [...new Set(reservas.map((r) => r.servicio).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const boxes = [...new Set(reservas.map((r) => r.box).filter(Boolean))].sort();
    S.base = { reservas, acuerdos, movimientos, pagosLegacy, prestacionesLegacy, pedidosKit, legacyGastos, gastos, pagosGasto, proveedores, insumos, consumos, transferencias, arqueos, acreditaciones, realizacionesManual, presupuestos: presM, cierres: cierresM, config, nombres, servicios, boxes };
    S.L = F.libro({ ...S.base, cuentas: config.cuentas, hoy: hoy() });
    await cargarHistorial();
    S.leidoMs = Date.now();
    S.error = '';
    return S.base;
  })();
  try { return await S.cargando; } finally { S.cargando = null; }
}
const nombrePac = (pid) => (pid && S.base?.nombres.get(pid)) || (pid ? 'Paciente ' + String(pid).slice(-3) : '—');
const cerrado = (fecha) => F.periodoCerrado(F.mesDe(fecha), S.base?.cierres);

// ── Escritura (con historial, sin borrar nunca) ───────────────────────────
async function guardar(col, id, datos, { accion, antes = null, motivo = '' } = {}) {
  const b = Fs().writeBatch(C.db);
  const { creadoEn, actualizadoEn, historial, ...resto } = datos; void creadoEn; void actualizadoEn; void historial;
  const limpio = JSON.parse(JSON.stringify(resto));
  if (limpio.fecha && F.esFecha(limpio.fecha)) limpio.periodo = F.mesDe(limpio.fecha);
  limpio.creadoPor = (antes && antes.creadoPor) || limpio.creadoPor || usuario();
  limpio.creadoEnMs = (antes && antes.creadoEnMs) || limpio.creadoEnMs || Date.now();
  b.set(ref(col, id), { ...limpio, actualizadoPor: usuario(), actualizadoEn: Fs().serverTimestamp(), actualizadoEnMs: Date.now() });
  const cambios = F.diferencias(antes, limpio, ['actualizadoEn', 'actualizadoPor', 'actualizadoEnMs', 'creadoEn', 'creadoEnMs', 'creadoPor', 'periodo']).slice(0, 40).map((x) => ({ campo: x.campo, antes: recorte(x.antes), despues: recorte(x.despues) }));
  b.set(ref(COL.hist, nuevoId('h')), { col, docId: id, accion: accion || (antes ? 'editar' : 'crear'), cambios, motivo: String(motivo || '').slice(0, 300), usuario: usuario(), en: Fs().serverTimestamp(), enMs: Date.now(), periodo: limpio.periodo || null, resumen: String(limpio.concepto || limpio.nombre || limpio.motivo || '').slice(0, 120) });
  await b.commit();
  S.leidoMs = 0;
}
const recorte = (v) => { const s = JSON.stringify(v ?? null); return s.length > 300 ? s.slice(0, 297) + '…' : JSON.parse(s); };
async function existe(col, id) { try { return (await Fs().getDoc(ref(col, id))).exists(); } catch (_) { return false; } }
function errorEscritura(e) {
  const m = String(e && (e.code || e.message) || '');
  if (/permission/i.test(m)) return 'Sin permiso para guardar. Revisá que las reglas de Firestore de Gastos estén publicadas (y que el período no esté cerrado).';
  return 'No se pudo guardar (' + m + '). Revisá la conexión y probá de nuevo.';
}

// ── Estilos (mismo lenguaje visual que Continuidad mensual y Pagos) ───────
const CSS = `
#fz-root{--fz-r:14px;color:var(--ink)}
.fz-head{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between;margin:0 0 6px}
.fz-head h3{margin:0;font-family:'Playfair Display',serif;font-size:1.45em;color:var(--ink)}
.fz-head p{margin:4px 0 0;color:var(--ink-soft);font-size:13.5px;max-width:720px;line-height:1.45}
.fz-head-d{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.fz-tabs{display:flex;gap:2px;overflow-x:auto;border-bottom:1px solid var(--border);margin:12px 0 16px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.fz-tabs::-webkit-scrollbar{display:none}
.fz-tabs button{flex:0 0 auto;padding:10px 13px;border:0;background:none;font:inherit;font-size:13.5px;font-weight:700;color:var(--ink-soft);cursor:pointer;border-bottom:2.5px solid transparent;margin-bottom:-1px;display:flex;align-items:center;gap:6px}
.fz-tabs button.on{color:var(--forest);border-bottom-color:var(--forest)}
.fz-tabs button:focus-visible{outline:2px solid var(--forest);outline-offset:-2px;border-radius:8px}
.fz-n{display:inline-block;min-width:18px;padding:1px 6px;border-radius:9px;background:#d32f2f;color:#fff;font-size:11px;font-weight:800;text-align:center}
.fz-per{display:flex;align-items:center;gap:4px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:4px}
.fz-per button{width:34px;height:34px;border-radius:9px;border:0;background:none;font-size:16px;cursor:pointer;color:var(--ink)}
.fz-per button:hover{background:var(--surface-2)}
.fz-per button:focus-visible{outline:2px solid var(--forest)}
.fz-per select{border:0;background:none;font:inherit;font-weight:800;font-size:14.5px;color:var(--ink);padding:6px 4px;cursor:pointer;max-width:170px}
.fz-seg{display:inline-flex;max-width:100%;overflow-x:auto;scrollbar-width:none;border:1px solid var(--border-strong);border-radius:10px;overflow:hidden;background:var(--surface)}
.fz-seg button{flex:0 0 auto;white-space:nowrap;border:0;background:none;padding:8px 12px;font:inherit;font-size:12.5px;font-weight:700;color:var(--ink-soft);cursor:pointer;min-height:36px}
.fz-seg button.on{background:var(--forest);color:#fff}
.fz-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:0 0 14px}
.fz-kpi{text-align:left;padding:11px 13px;border:1px solid var(--border);border-radius:12px;background:var(--surface);cursor:pointer;font:inherit;color:var(--ink);transition:border-color .15s,box-shadow .15s;position:relative;min-width:0}
.fz-kpi:hover{border-color:var(--forest)}
.fz-kpi:focus-visible{outline:2px solid var(--forest);outline-offset:2px}
.fz-kpi b{display:block;font-size:20px;line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.fz-kpi span{font-size:11.5px;color:var(--ink-soft);font-weight:600;line-height:1.3;display:block}
.fz-kpi small{display:block;font-size:11.5px;color:var(--ink-soft);margin-top:3px;font-variant-numeric:tabular-nums}
.fz-kpi.res{background:linear-gradient(135deg,#e9f5ee,#f7fbf8);border-color:#bfe0cc}
.fz-kpi.res.mal{background:linear-gradient(135deg,#fdeceb,#fff8f7);border-color:#f2c3bd}
.fz-kpi.alerta{border-left:4px solid #c0392b}
.fz-pos{color:#1e7a46}.fz-neg{color:#b3261e}
.fz-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:14px;margin:0 0 14px}
.fz-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--fz-r);padding:15px 16px;min-width:0}
.fz-card h4{margin:0 0 4px;font-size:14.5px;color:var(--ink);display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.fz-card .fz-ayuda{margin:0 0 10px;font-size:12px;color:var(--ink-soft);line-height:1.45}
.fz-er{width:100%;border-collapse:collapse;font-size:13.5px}
.fz-er td{padding:7px 4px;border-top:1px solid var(--border);vertical-align:middle}
.fz-er tr:first-child td{border-top:0}
.fz-er td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:700}
.fz-er td.p{text-align:right;color:var(--ink-soft);font-size:12px;width:64px;white-space:nowrap;font-variant-numeric:tabular-nums}
.fz-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}
.fz-card.ancha{grid-column:1/-1}
.fz-er tr.sub td{padding-left:18px;color:var(--ink-soft);font-size:12.5px}
.fz-er tr.sub td.n{font-weight:600;color:var(--ink)}
.fz-er tr.tot td{border-top:2px solid var(--border-strong);font-weight:800;font-size:14px;background:var(--surface-2)}
.fz-er tr.tot td:first-child{border-radius:8px 0 0 8px}.fz-er tr.tot td:last-child{border-radius:0 8px 8px 0}
.fz-er tr.fin td{font-size:15px}
.fz-lnk{all:unset;cursor:pointer;border-bottom:1px dashed var(--border-strong);border-radius:2px}
.fz-lnk:hover{color:var(--forest);border-bottom-color:var(--forest)}
.fz-lnk:focus-visible{outline:2px solid var(--forest);outline-offset:2px}
.fz-pq{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.fz-pq li{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;padding:9px 11px;border-radius:10px;background:var(--surface-2);font-size:13px;line-height:1.4}
.fz-pq li b{font-variant-numeric:tabular-nums;white-space:nowrap}
.fz-pq li.mas{box-shadow:inset 3px 0 0 #2e9e5b}.fz-pq li.menos{box-shadow:inset 3px 0 0 #d32f2f}
.fz-pq-r{font-size:14px;line-height:1.5;margin:0 0 10px}
.fz-pq-r p{margin:0 0 4px}
.fz-bars{display:flex;flex-direction:column;gap:7px}
.fz-bar{display:grid;grid-template-columns:minmax(90px,170px) 1fr auto;gap:10px;align-items:center;font-size:12.5px;cursor:pointer;border:0;background:none;padding:2px 0;font-family:inherit;color:var(--ink);text-align:left}
.fz-bar:hover span:first-child{color:var(--forest)}
.fz-bar:focus-visible{outline:2px solid var(--forest);border-radius:6px}
.fz-bar span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fz-bar .pista{height:12px;border-radius:5px;background:var(--surface-2);overflow:hidden}
.fz-bar .pista i{display:block;height:100%;background:var(--forest);border-radius:5px}
.fz-bar .pista i.exc{background:#c0392b}
.fz-bar em{font-style:normal;font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}
.fz-bar.pres{grid-template-columns:minmax(90px,170px) 1fr auto}
.fz-bar .pista.doble{position:relative}
.fz-bar .pista .marca{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--ink)}
.fz-saldos{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,190px),1fr));gap:8px}
.fz-saldo{all:unset;box-sizing:border-box;cursor:pointer;padding:10px 12px;border-radius:10px;background:var(--surface-2);display:block;min-width:0}
.fz-saldo:hover{box-shadow:inset 0 0 0 1.5px var(--forest)}
.fz-saldo:focus-visible{outline:2px solid var(--forest)}
.fz-saldo b{display:block;font-size:17px;font-variant-numeric:tabular-nums}
.fz-saldo span{font-size:11.5px;color:var(--ink-soft);line-height:1.3;display:block}
.fz-saldo small{display:block;font-size:11px;color:#b3261e;font-weight:700;margin-top:2px}
.fz-bar-acc{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}
.fz-q{flex:1 1 220px;min-width:170px;box-sizing:border-box;padding:9px 14px 9px 38px;border:1.5px solid var(--border-strong);border-radius:12px;font:inherit;font-size:14px;background:var(--surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%2367806f' stroke-width='1.8'%3E%3Ccircle cx='7' cy='7' r='5'/%3E%3Cpath d='m14.5 14.5-4-4' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 13px center;color:var(--ink);outline:none;min-height:40px}
.fz-q:focus,.fz-sel:focus,.fz-in:focus,.fz-ta:focus{border-color:var(--forest);box-shadow:0 0 0 3px rgba(47,90,71,.12);outline:none}
.fz-sel,.fz-in{padding:8px 10px;border:1.5px solid var(--border-strong);border-radius:10px;background:var(--surface);font:inherit;font-size:13px;color:var(--ink);min-height:38px;box-sizing:border-box;max-width:100%}
.fz-in.num{text-align:right;font-variant-numeric:tabular-nums}
.fz-in[aria-invalid="true"]{border-color:#c0392b;box-shadow:0 0 0 3px rgba(192,57,43,.12)}
.fz-ta{width:100%;box-sizing:border-box;min-height:70px;padding:10px 12px;border:1.5px solid var(--border-strong);border-radius:12px;font:inherit;font-size:13.5px;line-height:1.45;color:var(--ink);resize:vertical;background:var(--surface)}
.fz-filtros{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:0 0 10px}
.fz-filtros label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft);min-width:0}
.fz-filtros .fz-sel,.fz-filtros .fz-in{width:100%}
.fz-chips{display:flex;gap:6px;overflow-x:auto;padding:0 0 10px;scrollbar-width:thin}
.fz-f{flex:0 0 auto;padding:7px 12px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);font:inherit;font-size:12.5px;font-weight:700;color:var(--ink-soft);cursor:pointer;min-height:34px}
.fz-f.on{background:var(--forest);border-color:var(--forest);color:#fff}
.fz-f small{opacity:.8;margin-left:4px}
.fz-f:focus-visible{outline:2px solid var(--forest);outline-offset:2px}
.fz-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:8px 13px;border-radius:10px;border:1.5px solid var(--border-strong);background:var(--surface);font:inherit;font-size:13px;font-weight:700;color:var(--ink);cursor:pointer;min-height:38px;text-decoration:none;white-space:nowrap}
.fz-btn:hover{border-color:var(--forest)}
.fz-btn:focus-visible{outline:2px solid var(--forest);outline-offset:2px}
.fz-btn.pri{background:var(--forest);border-color:var(--forest);color:#fff}
.fz-btn.pri:hover{filter:brightness(1.08)}
.fz-btn.peligro{color:#b3261e;border-color:#efb7b0}
.fz-btn.mini{padding:5px 10px;min-height:32px;font-size:12.5px}
.fz-btn:disabled{opacity:.45;cursor:not-allowed}
.fz-lista{border:1px solid var(--border);border-radius:var(--fz-r);background:var(--surface);overflow-x:auto}
.fz-tabla{width:100%;border-collapse:collapse;font-size:13px}
.fz-tabla th{background:var(--surface-2);text-align:left;padding:9px 10px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft);white-space:nowrap;font-weight:800}
.fz-tabla th.n,.fz-tabla td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.fz-tabla td{padding:9px 10px;border-top:1px solid var(--border);vertical-align:middle}
.fz-tabla tbody tr:hover td{background:rgba(47,90,71,.035)}
.fz-tabla tr.anulado td{opacity:.55;text-decoration:line-through}
.fz-tabla tr.anulado td:last-child{text-decoration:none;opacity:1}
.fz-tabla tfoot td{background:var(--surface-2);font-weight:800;border-top:2px solid var(--border-strong)}
.fz-tabla td:last-child{white-space:nowrap}
.fz-tabla .fz-acc{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
.fz-t1{font-weight:700;color:var(--ink);line-height:1.3}
.fz-t2{display:block;font-size:11.5px;color:var(--ink-soft);margin-top:1px;line-height:1.35}
.fz-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:800;white-space:nowrap}
.fz-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.85}
.fz-verde{background:#e3f3ea;color:#256b48}.fz-rojo{background:#fde5e1;color:#a33b3b}.fz-amarillo{background:#fdf4cf;color:#7a5d00}
.fz-azul{background:#e3eefb;color:#245a9b}.fz-gris{background:#eceeed;color:#4a5550}.fz-violeta{background:#efe7fb;color:#6a3fa0}.fz-naranja{background:#fdebd8;color:#9a5200}
.fz-urg{background:#d32f2f;color:#fff}.fz-urg::before{background:#fff;opacity:1}
.fz-tag{display:inline-block;margin:3px 4px 0 0;padding:1px 7px;border-radius:6px;font-size:11px;font-weight:700;background:var(--surface-2);color:var(--ink-soft)}
.fz-vacio{padding:30px 18px;text-align:center;color:var(--ink-soft);font-size:13.5px}
.fz-vacio b{display:block;color:var(--ink);font-size:15px;margin-bottom:4px}
.fz-cargando{padding:40px;text-align:center;color:var(--ink-soft)}
.fz-cargando::before{content:"";display:block;width:28px;height:28px;margin:0 auto 10px;border-radius:50%;border:3px solid var(--forest-soft);border-top-color:var(--forest);animation:fzgiro .9s linear infinite}
@keyframes fzgiro{to{transform:rotate(360deg)}}
.fz-adv{padding:10px 13px;border-radius:10px;font-size:13px;line-height:1.5;margin:0 0 12px}
.fz-adv.warn{background:#fdf4cf;color:#6b5100}.fz-adv.err{background:#fde5e1;color:#7d2a2a}.fz-adv.ok{background:#e3f3ea;color:#1f5a3d}.fz-adv.info{background:var(--surface-2);color:var(--ink-soft)}
.fz-adv b{color:inherit}
.fz-adv .fz-btn{margin:6px 6px 0 0}
.fz-adv pre{white-space:pre-wrap;word-break:break-word;font-size:11.5px;background:rgba(255,255,255,.6);padding:8px;border-radius:8px;max-height:200px;overflow:auto;margin:8px 0 0}
.fz-modal-bg{position:fixed;inset:0;z-index:100000;background:rgba(16,30,22,.45);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:14px}
.fz-modal{width:min(760px,100%);max-height:calc(100vh - 28px);max-height:calc(100dvh - 28px);overflow:auto;background:var(--surface,#fff);border-radius:20px;box-shadow:0 30px 80px rgba(10,24,16,.3);padding:22px 22px 18px;color:var(--ink);box-sizing:border-box;overscroll-behavior:contain}
.fz-modal.chico{width:min(500px,100%)}
.fz-modal.ancho{width:min(980px,100%)}
.fz-modal h3{margin:0 0 2px;font-family:'Playfair Display',serif;font-size:1.3em;padding-right:34px}
.fz-modal .fz-msub{margin:0 0 14px;color:var(--ink-soft);font-size:13px;line-height:1.45}
.fz-modal .fz-x{position:sticky;top:0;float:right;margin:-8px -8px 0 0;width:36px;height:36px;border-radius:50%;border:0;background:var(--surface-2);font-size:18px;cursor:pointer;color:var(--ink);z-index:2}
.fz-modal .fz-x:focus-visible{outline:2px solid var(--forest)}
.fz-modal-pie{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin:16px -22px -18px;padding:12px 22px 16px;border-top:1px solid var(--border);position:sticky;bottom:-18px;background:var(--surface,#fff);z-index:2}
.fz-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px}
.fz-form .full{grid-column:1/-1}
.fz-form label.fz-l{display:flex;flex-direction:column;gap:5px;font-size:11.5px;font-weight:800;letter-spacing:.04em;color:var(--ink-soft);margin:9px 0 0;text-transform:uppercase;min-width:0}
.fz-form label.fz-l>span.h{font-weight:500;text-transform:none;letter-spacing:0;font-size:11.5px}
.fz-form .fz-in,.fz-form .fz-sel{width:100%}
.fz-form fieldset{grid-column:1/-1;border:1px solid var(--border);border-radius:12px;padding:8px 12px 12px;margin:12px 0 0;min-width:0}
.fz-form legend{font-size:11.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft);padding:0 6px}
.fz-sw{display:flex;gap:8px;align-items:center;font-size:13px;cursor:pointer;padding:6px 0;font-weight:600;color:var(--ink)}
.fz-sw input{width:18px;height:18px;accent-color:var(--forest)}
.fz-dist{display:grid;grid-template-columns:1fr 96px 110px 36px;gap:6px;align-items:center;margin:6px 0 0}
.fz-dist .fz-btn{width:36px;padding:0}
.fz-dist-t{font-size:12.5px;margin:8px 0 0;font-weight:700}
.fz-err{color:#b3261e;font-size:12.5px;font-weight:700;margin:10px 0 0;min-height:1em}
.fz-det{width:100%;border-collapse:collapse;font-size:12.5px}
.fz-det td,.fz-det th{padding:7px 6px;border-top:1px solid var(--border);text-align:left;vertical-align:top}
.fz-det th{font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--ink-soft);border-top:0}
.fz-det td.n,.fz-det th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.fz-det tfoot td{font-weight:800;border-top:2px solid var(--border-strong)}
.fz-tl{margin:0;padding:0 0 0 16px;border-left:2px solid var(--border);list-style:none}
.fz-tl li{position:relative;margin:0 0 10px;font-size:13px;line-height:1.4}
.fz-tl li::before{content:"";position:absolute;left:-22px;top:5px;width:10px;height:10px;border-radius:50%;background:var(--forest);box-shadow:0 0 0 3px var(--surface)}
.fz-tl li small{display:block;color:var(--ink-soft);font-size:11.5px}
.fz-tl code{font-size:11.5px;background:var(--surface-2);padding:1px 5px;border-radius:5px;word-break:break-word}
.fz-mini-kpi{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin:0 0 10px}
.fz-mini-kpi div{padding:8px 10px;border-radius:10px;background:var(--surface-2);min-width:0}
.fz-mini-kpi b{display:block;font-size:16px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.fz-mini-kpi span{font-size:11.5px;color:var(--ink-soft)}
.fz-prog{height:8px;border-radius:99px;background:var(--surface-2);overflow:hidden;margin:6px 0 0;min-width:80px}
.fz-prog i{display:block;height:100%;background:var(--forest);border-radius:99px}
.fz-anual td.n{min-width:96px}
.fz-anual tr.mes-cerrado td:first-child{box-shadow:inset 3px 0 0 var(--forest)}
.fz-pie-nota{font-size:11.5px;color:var(--ink-soft);margin:10px 2px 0;line-height:1.5}
@media (max-width:860px){
 .fz-head{align-items:stretch}
 .fz-head-d{width:100%}
 .fz-per{flex:1 1 auto;justify-content:space-between}
 .fz-lista{border:0;background:none;overflow:visible}
 .fz-tabla.cards thead{display:none}
 .fz-tabla.cards,.fz-tabla.cards tbody,.fz-tabla.cards tfoot,.fz-tabla.cards tr,.fz-tabla.cards td{display:block;width:100%;box-sizing:border-box}
 .fz-tabla.cards tr{background:var(--surface);border:1px solid var(--border);border-radius:14px;margin:0 0 10px;padding:8px 4px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 0}
 .fz-tabla.cards td[data-t="Concepto"],.fz-tabla.cards td[data-t="Proveedor"]:first-child,.fz-tabla.cards td[data-t="Insumo"]:first-child,.fz-tabla.cards td[data-t="Equipo"],.fz-tabla.cards td[data-t="Servicio"],.fz-tabla.cards td[data-t="Insumos"],.fz-tabla.cards td[data-t="Avance"],.fz-tabla.cards tbody td:first-child[data-t]:not([data-t="Fecha"]){grid-column:1/-1}
 .fz-tabla.cards td[data-t="Concepto"]{order:-1}
 .fz-tabla.cards td:last-child:not([data-t]),.fz-tabla.cards tfoot td:first-child{grid-column:1/-1}
 .fz-det td,.fz-det th{padding:7px 5px}
 .fz-det .fz-btn.mini{white-space:normal}
 .fz-tabla.cards td{border:0;padding:4px 10px;text-align:left!important}
 .fz-tabla.cards td[data-t]::before{content:attr(data-t);display:block;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-soft)}
 .fz-tabla.cards td:empty{display:none}
 .fz-tabla.cards tbody tr:hover td{background:none}
 .fz-tabla.cards tfoot tr{background:var(--surface-2)}
 .fz-tabla.cards tfoot td{border:0}
 .fz-tabla.cards .fz-acc{justify-content:flex-start;padding-top:4px}
 .fz-tabla.cards td:last-child{white-space:normal}
 .fz-lista.scroll{border:1px solid var(--border);background:var(--surface);overflow-x:auto;-webkit-overflow-scrolling:touch}
 .fz-form{grid-template-columns:1fr}
 .fz-dist{grid-template-columns:1fr 78px 92px 36px}
 .fz-modal{padding:18px 15px 14px;border-radius:18px}
 .fz-modal-bg{padding:8px;align-items:flex-end}
 .fz-modal-pie{margin:16px -15px -14px;padding:10px 15px 14px;bottom:-14px}
 .fz-modal-pie .fz-btn{flex:1 1 auto}
 .fz-bar{grid-template-columns:minmax(80px,120px) 1fr auto}
 .fz-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
 .fz-kpi b{font-size:17px}
 .fz-pq li{grid-template-columns:1fr}
 .fz-pq li b{justify-self:end}
}
@media (max-width:380px){.fz-kpis{grid-template-columns:1fr}.fz-filtros{grid-template-columns:1fr 1fr}}
@media (prefers-reduced-motion:reduce){.fz-cargando::before{animation:none}}
`;
function asegurarCss() { if (!document.getElementById('fz-css')) { const s = document.createElement('style'); s.id = 'fz-css'; s.textContent = CSS; document.head.appendChild(s); } }

// ── Modal propio (sin ventanas nativas) ───────────────────────────────────
function modal({ titulo, sub = '', cuerpo = '', pie = '', clase = '' }) {
  const previo = document.activeElement;
  const bg = document.createElement('div');
  bg.className = 'fz-modal-bg';
  bg.innerHTML = `<div class="fz-modal ${clase}" role="dialog" aria-modal="true" aria-labelledby="fz-mt"><button type="button" class="fz-x" data-cerrar aria-label="Cerrar">×</button><h3 id="fz-mt">${titulo}</h3>${sub ? `<p class="fz-msub">${sub}</p>` : ''}<div class="fz-mc">${cuerpo}</div>${pie ? `<div class="fz-modal-pie">${pie}</div>` : ''}</div>`;
  const cerrar = () => { document.removeEventListener('keydown', tecla, true); bg.remove(); try { previo && previo.focus && previo.focus(); } catch (_) {} };
  const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-cerrar]')) cerrar(); });
  document.addEventListener('keydown', tecla, true);
  document.body.appendChild(bg);
  setTimeout(() => { const f = bg.querySelector('input:not([type=hidden]):not([disabled]),select,textarea,.fz-btn.pri'); (f || bg.querySelector('.fz-x')).focus(); }, 30);
  return { el: bg.querySelector('.fz-modal'), cerrar };
}
async function confirmar(opts) {
  if (window.mimarConfirmar) return window.mimarConfirmar(opts);
  return new Promise((res) => {
    const m = modal({ titulo: esc(opts.titulo), sub: esc(opts.texto || ''), clase: 'chico', pie: `<button class="fz-btn" data-no>${esc(opts.no || 'Cancelar')}</button><button class="fz-btn pri" data-si>${esc(opts.si || 'Aceptar')}</button>` });
    m.el.querySelector('[data-no]').onclick = () => { m.cerrar(); res(false); };
    m.el.querySelector('[data-si]').onclick = () => { m.cerrar(); res(true); };
  });
}
// Pide un texto (motivo) con un cuadro propio.
function pedirTexto({ titulo, texto, etiqueta = 'Motivo', si = 'Confirmar', min = 4 }) {
  return new Promise((res) => {
    const m = modal({ titulo: esc(titulo), sub: esc(texto || ''), clase: 'chico', cuerpo: `<div class="fz-form"><label class="fz-l full">${esc(etiqueta)}<textarea class="fz-ta" id="fz-pt" maxlength="300"></textarea></label></div><div class="fz-err" id="fz-pte"></div>`,
      pie: `<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="fz-pts">${esc(si)}</button>` });
    let ok = false;
    m.el.querySelector('#fz-pts').onclick = () => { const v = m.el.querySelector('#fz-pt').value.trim(); if (v.length < min) { m.el.querySelector('#fz-pte').textContent = `Escribí el motivo (al menos ${min} letras).`; return; } ok = true; m.cerrar(); res(v); };
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!ok) res(null); } });
    obs.observe(document.body, { childList: true });
  });
}
// Botón que se deshabilita mientras guarda (evita el doble clic).
async function conBoton(btn, fn) {
  if (!btn || btn.disabled) return;
  const txt = btn.textContent; btn.disabled = true; btn.textContent = 'Guardando…';
  try { await fn(); } finally { if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = txt; } }
}
const leerPesos = (el, { cero = false } = {}) => {
  const r = parsearPesos(el.value);
  if (!r.ok || r.vacio || (!cero && r.pesos <= 0)) { el.setAttribute('aria-invalid', 'true'); return null; }
  el.removeAttribute('aria-invalid'); return r.pesos;
};
const optCat = (sel) => Object.entries(F.CATEGORIAS_GASTO).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(v.txt)}</option>`).join('');
const optCuentas = (sel, conVirtual) => F.cuentasDe({ cuentas: S.base.config.cuentas }).filter((c) => conVirtual || c.tipo !== 'virtual').map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('');
const optMedios = (sel) => Object.entries(F.MEDIOS_PAGO).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
const optLista = (lista, sel, vacio) => (vacio != null ? `<option value="">${esc(vacio)}</option>` : '') + lista.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`; }).join('');

// ── Raíz ──────────────────────────────────────────────────────────────────
const TABS = [['resumen', '📊 Balance'], ['gastos', '🧾 Gastos'], ['proveedores', '🏷️ Proveedores'], ['inventario', '📦 Inventario'], ['rentabilidad', '💡 Rentabilidad'], ['caja', '🏦 Caja y cuentas'], ['inversiones', '🛠️ Inversiones'], ['presupuesto', '🎯 Presupuesto'], ['anual', '📅 Anual y cierres'], ['historial', '🕘 Historial']];
function raiz() { return document.getElementById('fz-root'); }
export async function abrirGastos() {
  asegurarCss();
  const r = raiz(); if (!r) return;
  if (!S.per.ym) { S.per.ym = F.mesDe(hoy()); S.per.anio = +hoy().slice(0, 4); }
  if (!S.base) r.innerHTML = '<div class="fz-cargando">Leyendo gastos, cobros, turnos y kits…</div>';
  try { await cargar(); render(); }
  catch (e) { S.error = e.message || String(e); r.innerHTML = `<div class="fz-adv err"><b>No se pudo leer la información.</b> ${esc(S.error)}<br><button class="fz-btn" data-a="reintentar">Reintentar</button></div>`; }
}
async function recargar() { await cargar(true); render(); }

function contadores() {
  const fin = F.saldosAl(S.L, hoy());
  const recurrentes = F.generarRecurrencias(S.base.gastos, F.mesDe(hoy())).length;
  return { vencidos: fin.deudaItems.filter((x) => x.vencido > 0).length, recurrentes, pend: S.L.realizaciones.pendientes.filter((p) => !/Kit todavía|Faltan|cancelado/i.test(p.motivo)).length, fin };
}
function render() {
  const r = raiz(); if (!r || !S.base) return;
  const ct = contadores();
  const rg = rango();
  const per = S.per.tipo === 'anio'
    ? `<div class="fz-per"><button data-a="per" data-d="-1" aria-label="Año anterior">‹</button><select data-a="anio" aria-label="Año">${Array.from({ length: 8 }, (_, i) => +hoy().slice(0, 4) + 1 - i).map((a) => `<option${a === S.per.anio ? ' selected' : ''}>${a}</option>`).join('')}</select><button data-a="per" data-d="1" aria-label="Año siguiente">›</button></div>`
    : `<div class="fz-per"><button data-a="per" data-d="-1" aria-label="Mes anterior">‹</button><select data-a="mes" aria-label="Mes">${F.rangoMeses(F.sumarMeses(F.mesDe(hoy()), -36), F.sumarMeses(F.mesDe(hoy()), 12)).reverse().map((ym) => `<option value="${ym}"${ym === S.per.ym ? ' selected' : ''}>${etiquetaPer(ym)}${F.periodoCerrado(ym, S.base.cierres) ? ' 🔒' : ''}</option>`).join('')}</select><button data-a="per" data-d="1" aria-label="Mes siguiente">›</button></div>`;
  const faltan = S.faltanReglas.length ? `<div class="fz-adv warn"><b>Falta publicar las reglas de Firestore para Gastos.</b> Sin ellas no se puede leer ni guardar: ${S.faltanReglas.map(esc).join(', ')}. Pegá el bloque de reglas «Gastos y balance» en la consola de Firebase (Firestore → Reglas) y tocá «Actualizar».</div>` : '';
  r.innerHTML = `
  <div class="fz-head"><div><h3>Gastos y balance</h3><p>Todos los gastos de la estética y la rentabilidad real: lo ganado, lo cobrado, lo que te deben y lo que debés. Cada importe se abre hasta su movimiento original.</p></div>
    <div class="fz-head-d"><div class="fz-seg" role="group" aria-label="Período"><button data-a="tipoPer" data-v="mes" class="${S.per.tipo === 'mes' ? 'on' : ''}">Mes</button><button data-a="tipoPer" data-v="anio" class="${S.per.tipo === 'anio' ? 'on' : ''}">Año</button></div>${per}
    <button class="fz-btn pri" data-a="nuevoGasto">＋ Cargar gasto</button><button class="fz-btn" data-a="actualizar" title="Volver a leer todo">↻</button></div></div>
  <nav class="fz-tabs" role="tablist">${TABS.map(([k, t]) => `<button role="tab" aria-selected="${S.tab === k}" class="${S.tab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${t}${k === 'gastos' && ct.vencidos ? ` <span class="fz-n" title="Vencidos sin pagar">${ct.vencidos}</span>` : ''}${k === 'resumen' && ct.pend ? ` <span class="fz-n" title="Cobros con realización por confirmar">${ct.pend}</span>` : ''}</button>`).join('')}</nav>
  ${faltan}
  <div id="fz-body" data-rango="${rg.desde}|${rg.hasta}"></div>`;
  const b = $('#fz-body', r);
  const vistas = { resumen: vResumen, gastos: vGastos, proveedores: vProveedores, inventario: vInventario, rentabilidad: vRentabilidad, caja: vCaja, inversiones: vInversiones, presupuesto: vPresupuesto, anual: vAnual, historial: vHistorial };
  b.innerHTML = (vistas[S.tab] || vResumen)(ct);
}

// ── Balance (mes o año) ───────────────────────────────────────────────────
function vResumen(ct) {
  const rg = rango(), ra = rangoAnterior();
  const b = F.balance(S.L, rg.desde, rg.hasta), a = F.balance(S.L, ra.desde, ra.hasta);
  const s = b.saldosCierre;
  const pct = (n) => (b.ingresos.total ? F.fmtPct(F.pct(n, b.ingresos.total)) : '');
  const lk = (k, txt) => `<button class="fz-lnk" data-a="det" data-k="${k}">${txt}</button>`;
  const cerradoTxt = S.per.tipo === 'mes' && F.periodoCerrado(S.per.ym, S.base.cierres) ? `<div class="fz-adv ok">🔒 <b>${etiquetaPer(S.per.ym)} está cerrado.</b> Lo cargado en el mes no se puede modificar sin reabrirlo (Anual y cierres).${(() => { const d = F.diferenciasConCierre(S.base.cierres[S.per.ym].snapshot, F.balanceMes(S.L, S.per.ym)); return d.length ? ` <br>⚠️ Hay diferencias con la foto del cierre (${d.map((x) => esc(x.campo)).join(', ')}): provienen de datos de Pagos o turnos modificados después del cierre.` : ''; })()}</div>` : '';
  const pend = S.L.realizaciones.pendientes.filter((p) => !/Kit todavía|Faltan|cancelado/i.test(p.motivo));
  const pq = F.porQueCambio(a, b, { etiquetaA: ra.txt, etiquetaB: S.per.tipo === 'anio' ? 'este año' : 'este mes' });
  const kp = (k, txt, val, extra = '', cls = '') => `<button class="fz-kpi ${cls}" data-a="det" data-k="${k}"><span>${txt}</span><b class="${k === 'resultado' ? signo(val) : ''}">${fp(val)}</b>${extra ? `<small>${extra}</small>` : ''}</button>`;
  const dif = (x, y) => { const d = x - y; return d ? `<span class="${signo(d)}">${fpS(d)}</span> vs ${esc(ra.txt)}` : `igual que ${esc(ra.txt)}`; };
  const cats = b.gastosPorCategoria;
  const maxCat = Math.max(1, ...cats.map((c) => c.total));
  return `${cerradoTxt}
  ${pend.length ? `<div class="fz-adv warn"><b>${pend.length} ${pend.length === 1 ? 'cobro tiene' : 'cobros tienen'} la realización por confirmar.</b> Lo cobrado figura como anticipo hasta que indiques cuándo se hizo el trabajo. <button class="fz-btn mini" data-a="pendReal">Revisar</button></div>` : ''}
  <div class="fz-kpis">
    ${kp('ingresos', 'Ingreso por trabajo realizado', b.ingresos.total, dif(b.ingresos.total, a.ingresos.total))}
    ${kp('variables', 'Costos variables', b.costosVariables, pct(b.costosVariables) ? pct(b.costosVariables) + ' del ingreso' : '')}
    ${kp('contribucion', 'Margen de contribución', b.contribucion, b.margenPct != null ? 'Margen ' + F.fmtPct(b.margenPct) : '')}
    ${kp('estructura', 'Gastos de estructura', b.estructura.total + b.amortizaciones.total, b.amortizaciones.total ? `incluye ${fp(b.amortizaciones.total)} de amortización` : '')}
    ${kp('resultado', b.resultado >= 0 ? 'Ganancia del período' : 'Pérdida del período', b.resultado, dif(b.resultado, a.resultado), 'res' + (b.resultado < 0 ? ' mal' : ''))}
    ${kp('caja', 'Variación de caja', b.caja.variacion, `cobros ${fp(b.caja.cobros)} · pagos ${fp(b.caja.pagosGastos)}`)}
  </div>
  <div class="fz-grid2">
    <div class="fz-card"><h4>Estado de resultados · ${esc(rg.txt)} <span><button class="fz-btn mini" data-a="expBalance" data-f="pdf">PDF</button> <button class="fz-btn mini" data-a="expBalance" data-f="xlsx">Excel</button></span></h4>
      <p class="fz-ayuda">Lo ganado por el trabajo realizado en el período, cobrado o no. Tocá cualquier importe para ver sus movimientos.</p>
      <table class="fz-er">
        <tr><td>${lk('ingresos', 'Ingreso por trabajo realizado')}</td><td class="n">${fp(b.ingresos.total)}</td><td class="p">100 %</td></tr>
        <tr class="sub"><td>${lk('directos', '− Costo directo (insumos y consumos)')}</td><td class="n">${fp(-b.directos.total)}</td><td class="p">${pct(b.directos.total)}</td></tr>
        <tr class="sub"><td>${lk('comisiones', '− Comisiones de medios de pago')}</td><td class="n">${fp(-b.comisiones.total)}</td><td class="p">${pct(b.comisiones.total)}</td></tr>
        <tr class="sub"><td>${lk('mermas', '− Mermas y desperdicios')}</td><td class="n">${fp(-b.mermas.total)}</td><td class="p">${pct(b.mermas.total)}</td></tr>
        <tr class="tot"><td>Margen de contribución</td><td class="n">${fp(b.contribucion)}</td><td class="p">${b.margenPct != null ? F.fmtPct(b.margenPct) : ''}</td></tr>
        <tr class="sub"><td>${lk('estructura', '− Gastos de estructura')}</td><td class="n">${fp(-b.estructura.total)}</td><td class="p">${pct(b.estructura.total)}</td></tr>
        <tr class="sub"><td>${lk('amortizaciones', '− Amortización de equipos')}</td><td class="n">${fp(-b.amortizaciones.total)}</td><td class="p">${pct(b.amortizaciones.total)}</td></tr>
        <tr class="tot fin"><td>${b.resultado >= 0 ? 'Ganancia' : 'Pérdida'}</td><td class="n ${signo(b.resultado)}">${fp(b.resultado)}</td><td class="p">${b.resultadoPct != null ? F.fmtPct(b.resultadoPct) : ''}</td></tr>
      </table></div>
    <div class="fz-card"><h4>Caja: lo que entró y salió</h4>
      <p class="fz-ayuda">Dinero efectivamente cobrado y pagado en el período, por fecha real. Las transferencias entre cuentas propias no cambian el total.</p>
      <table class="fz-er">
        <tr><td>${lk('cobros', 'Cobros (neto de devoluciones)')}</td><td class="n">${fp(b.caja.cobros)}</td></tr>
        <tr class="sub"><td>Operaciones de cobro con dinero</td><td class="n">${b.caja.operacionesCobro}</td></tr>
        <tr class="sub"><td>${lk('sinDinero', 'Aplicaciones sin dinero (vouchers y saldo a favor)')}</td><td class="n">${fp(b.caja.aplicacionesSinDinero)}</td></tr>
        <tr class="sub"><td>Comisiones retenidas por medios de pago</td><td class="n">${fp(-b.caja.comisionesRetenidas)}</td></tr>
        <tr><td>${lk('pagos', 'Pagos de gastos')}</td><td class="n">${fp(b.caja.pagosGastos)}</td></tr>
        <tr class="sub"><td>Cobros todavía en tránsito (sin acreditar)</td><td class="n">${fp(-(s.pendienteAcreditacion - b.saldosInicio.pendienteAcreditacion))}</td></tr>
        <tr class="tot fin"><td>${lk('caja', 'Variación de caja')}</td><td class="n ${signo(b.caja.variacion)}">${fpS(b.caja.variacion)}</td></tr>
      </table></div>
  </div>
  <div class="fz-grid2">
    <div class="fz-card"><h4>¿Por qué cambió mi ganancia?</h4>
      <p class="fz-ayuda">Comparación con ${esc(ra.txt)}, calculada solo con los movimientos cargados. La suma de las explicaciones da exactamente la diferencia.</p>
      <div class="fz-pq-r">${pq.resumen.map((t) => `<p>${esc(t)}</p>`).join('')}</div>
      ${pq.items.length ? `<ul class="fz-pq">${pq.items.slice(0, 12).map((x) => `<li class="${x.monto >= 0 ? 'mas' : 'menos'}"><span>${esc(x.txt)}</span><b class="${signo(x.monto)}">${fpS(x.monto)}</b></li>`).join('')}</ul>${pq.items.length > 12 ? `<p class="fz-pie-nota">Y ${pq.items.length - 12} cambios menores más.</p>` : ''}` : ''}
      ${pq.cuadra ? '' : '<div class="fz-adv err" style="margin-top:8px">La explicación no cierra con la diferencia: revisá movimientos sin categoría.</div>'}</div>
    <div class="fz-card"><h4>De la ganancia a la caja</h4>
      <p class="fz-ayuda">Por qué la caja no coincide con el resultado: anticipos, deudas, inventario e inversiones.</p>
      <table class="fz-er">${b.puente.map((p) => `<tr class="${p.k === 'resultado' ? '' : 'sub'}${p.k === 'sinExplicar' ? ' tot' : ''}"><td>${esc(p.txt)}</td><td class="n ${p.k === 'sinExplicar' && p.monto ? 'fz-neg' : ''}">${p.k === 'resultado' ? fp(p.monto) : fpS(p.monto)}</td></tr>`).join('')}
      <tr class="tot fin"><td>Variación de caja</td><td class="n">${fpS(b.caja.variacion)}</td></tr></table></div>
  </div>
  <div class="fz-card" style="margin:0 0 14px"><h4>Saldos al ${fFecha(rg.hasta)}</h4>
    <div class="fz-saldos">
      <button class="fz-saldo" data-a="det" data-k="porCobrar"><span>Te deben (trabajo hecho sin cobrar)</span><b>${fp(s.porCobrar)}</b></button>
      <button class="fz-saldo" data-a="det" data-k="deuda"><span>Debés a proveedores</span><b>${fp(s.deudaProveedores)}</b>${s.deudaVencida ? `<small>${fp(s.deudaVencida)} vencido</small>` : ''}</button>
      <button class="fz-saldo" data-a="det" data-k="anticipos"><span>Anticipos pendientes de aplicar</span><b>${fp(s.anticipos)}</b></button>
      <button class="fz-saldo" data-a="det" data-k="adelantado"><span>Saldo a favor y vouchers sin usar</span><b>${fp(s.credito + s.vouchers)}</b></button>
      <button class="fz-saldo" data-a="det" data-k="acreditar"><span>Pendiente de acreditación</span><b>${fp(s.pendienteAcreditacion)}</b></button>
      <button class="fz-saldo" data-a="tab" data-v="inventario"><span>Inventario valorizado</span><b>${fp(s.stockValor)}</b></button>
      <button class="fz-saldo" data-a="tab" data-v="inversiones"><span>Equipos por amortizar</span><b>${fp(s.inversionesValor)}</b></button>
      <button class="fz-saldo" data-a="tab" data-v="caja"><span>Dinero en cuentas</span><b>${fp(s.cajaTotal)}</b></button>
    </div></div>
  <div class="fz-card"><h4>Gastos por categoría</h4>
    ${cats.length ? `<div class="fz-bars">${cats.map((c) => `<button class="fz-bar" data-a="det" data-k="cat" data-v="${esc(c.clave)}"><span>${esc(catTxt(c.clave))}</span><span class="pista"><i style="width:${Math.max(2, Math.round((c.total / maxCat) * 100))}%"></i></span><em>${fp(c.total)}</em></button>`).join('')}</div>` : '<div class="fz-vacio">Sin gastos en el período.</div>'}</div>`;
}

// Detalle hasta el movimiento original
function filaOrigen(x, { conCuenta } = {}) {
  const o = x.origen || {};
  const abrir = o.col === 'finGastos' ? `<button class="fz-btn mini" data-a="verGasto" data-id="${esc(o.id)}">Abrir gasto</button>`
    : o.col === 'finPagosGasto' && x.gastoId ? `<button class="fz-btn mini" data-a="verGasto" data-id="${esc(x.gastoId)}">Abrir gasto</button>`
    : o.col === 'finStock' ? '<button class="fz-btn mini" data-a="tab" data-v="inventario" data-cerrar>Inventario</button>'
    : (o.col === 'cuentasMovimientos' || o.col === 'cuentasAcuerdos' || o.col === 'finAcreditaciones' || o.col === 'pedidosKit') && x.pacienteId ? `<button class="fz-btn mini" data-a="pagosPac" data-id="${esc(x.pacienteId)}">Ver en Pagos</button>`
    : o.col === 'finTransferencias' ? '<button class="fz-btn mini" data-a="tab" data-v="caja" data-cerrar>Caja</button>' : '';
  const origenTxt = { finGastos: 'Gasto', finPagosGasto: 'Pago de gasto', finStock: 'Inventario', cuentasMovimientos: 'Cobro en Pagos', cuentasAcuerdos: 'Cuenta en Pagos', pedidosKit: 'Pedido de kit', pagos: 'Precio y pagos', prestaciones: 'Precio y pagos', finAcreditaciones: 'Acreditación', finTransferencias: 'Transferencia interna' }[o.col] || o.col || '';
  const quienTxt = x.pacienteId ? esc(nombrePac(x.pacienteId)) : x.proveedor ? esc(x.proveedor) : '';
  return `<tr><td>${fFecha(x.fecha)}</td><td><span class="fz-t1">${esc(x.concepto || x.linea || '')}</span><span class="fz-t2">${[quienTxt, esc(x.area || ''), esc(x.criterio || x.detalle || ''), conCuenta ? esc(nombreCuenta(x.cuenta)) : ''].filter(Boolean).join(' · ')}</span></td><td><span class="fz-tag">${esc(origenTxt)}</span></td><td class="n">${fp(x.monto)}</td><td>${abrir}</td></tr>`;
}
function modalDetalle(titulo, items, { sub = '', conCuenta = false, extra = '' } = {}) {
  const ord = [...items].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  const total = ord.reduce((t, x) => t + (x.monto || 0), 0);
  modal({ titulo: esc(titulo), sub, clase: 'ancho', cuerpo: `${extra}${ord.length ? `<div class="fz-scroll"><table class="fz-det"><thead><tr><th>Fecha</th><th>Movimiento</th><th>Origen</th><th class="n">Importe</th><th></th></tr></thead><tbody>${ord.map((x) => filaOrigen(x, { conCuenta })).join('')}</tbody><tfoot><tr><td colspan="3">Total (${ord.length})</td><td class="n">${fp(total)}</td><td></td></tr></tfoot></table></div>` : '<div class="fz-vacio">No hay movimientos.</div>'}` });
}
function detalle(k, v) {
  const rg = rango(), b = F.balance(S.L, rg.desde, rg.hasta), s = b.saldosCierre;
  const t = (x) => `${x} · ${rg.txt}`;
  const desdeContratos = (lista) => lista.map((x) => { const real = S.L.realizaciones.lista.find((r) => r.contrato === x.contrato) || S.L.realizaciones.pendientes.find((r) => 'ac:' + r.acuerdoId === x.contrato) || {}; return { fecha: real.fecha || '', concepto: real.concepto || x.contrato, pacienteId: real.pacienteId, monto: x.monto, detalle: `Realizado ${fp(x.realizado)} · aplicado ${fp(x.aplicado)}`, origen: { col: 'cuentasAcuerdos', id: x.contrato } }; });
  const M = {
    ingresos: () => modalDetalle(t('Ingreso por trabajo realizado'), b.ingresos.items, { sub: 'Cada renglón es una sesión o servicio realizado. El criterio de reconocimiento figura debajo del concepto.' }),
    variables: () => modalDetalle(t('Costos variables'), [...b.directos.items, ...b.comisiones.items, ...b.mermas.items]),
    directos: () => modalDetalle(t('Costo directo'), b.directos.items),
    comisiones: () => modalDetalle(t('Comisiones de medios de pago'), b.comisiones.items),
    mermas: () => modalDetalle(t('Mermas y desperdicios'), b.mermas.items),
    contribucion: () => modalDetalle(t('Margen de contribución: ingresos y costos variables'), [...b.ingresos.items, ...[...b.directos.items, ...b.comisiones.items, ...b.mermas.items].map((x) => ({ ...x, monto: -x.monto }))]),
    estructura: () => modalDetalle(t('Gastos de estructura y amortización'), [...b.estructura.items, ...b.amortizaciones.items]),
    amortizaciones: () => modalDetalle(t('Amortización de equipos'), b.amortizaciones.items),
    resultado: () => modalDetalle(t('Resultado: todos los movimientos'), [...b.ingresos.items, ...[...b.directos.items, ...b.comisiones.items, ...b.mermas.items, ...b.estructura.items, ...b.amortizaciones.items].map((x) => ({ ...x, monto: -x.monto }))]),
    cobros: () => modalDetalle(t('Cobros'), b.caja.cobrosItems, { conCuenta: true }),
    pagos: () => modalDetalle(t('Pagos de gastos'), b.caja.pagosItems, { conCuenta: true }),
    caja: () => modalDetalle(t('Movimientos de caja'), b.caja.items, { conCuenta: true, sub: 'Incluye transferencias internas (suman cero entre cuentas).' }),
    sinDinero: () => modalDetalle(t('Aplicaciones sin dinero'), S.L.D.movimientos.filter((m) => m.fechaCobro >= rg.desde && m.fechaCobro <= rg.hasta && m.tipo !== 'venta_voucher' && ((m.voucher && m.voucher.monto > 0) || m.creditoUsado > 0)).map((m) => ({ fecha: m.fechaCobro, concepto: [m.voucher && m.voucher.monto > 0 ? `Voucher ${m.voucher.id || ''} ${fp(m.voucher.monto)}` : '', m.creditoUsado > 0 ? `Saldo a favor ${fp(m.creditoUsado)}` : ''].filter(Boolean).join(' + '), pacienteId: m.pacienteId, monto: (m.voucher && m.voucher.monto > 0 ? m.voucher.monto : 0) + Math.max(0, m.creditoUsado || 0), origen: { col: 'cuentasMovimientos', id: m.id } }))),
    porCobrar: () => modalDetalle(`Te deben al ${fFecha(rg.hasta)}`, desdeContratos(s.porCobrarItems), { sub: 'Trabajo realizado que todavía no se cobró.' }),
    anticipos: () => modalDetalle(`Anticipos al ${fFecha(rg.hasta)}`, desdeContratos(s.anticipoItems), { sub: 'Cobrado y aplicado a una cuenta cuyo trabajo todavía no se realizó.' }),
    adelantado: () => modalDetalle(`Saldo a favor y vouchers al ${fFecha(rg.hasta)}`, [{ fecha: rg.hasta, concepto: 'Saldo a favor de pacientes', monto: s.credito, origen: { col: 'cuentasMovimientos' } }, { fecha: rg.hasta, concepto: 'Vouchers vendidos sin usar', monto: s.vouchers, origen: { col: 'cuentasMovimientos' } }]),
    deuda: () => modalDetalle(`Deuda con proveedores al ${fFecha(rg.hasta)}`, s.deudaItems.map((d) => ({ fecha: d.vence || '', concepto: d.concepto, proveedor: d.proveedor, monto: d.monto, detalle: `Importe ${fp(d.importe)} · pagado ${fp(d.pagado)}${d.vencido ? ' · VENCIDO ' + fp(d.vencido) : ''}`, origen: { col: 'finGastos', id: d.gastoId } })), { sub: 'Fecha = vencimiento.' }),
    acreditar: () => modalDetalle(`Pendiente de acreditación al ${fFecha(rg.hasta)}`, s.pendienteAcreditacionItems.map((x) => { const m = S.L.D.movimientos.find((y) => y.id === x.movimientoId) || {}; return { fecha: x.fechaCobro, concepto: 'Cobro sin acreditar' + (x.esperada ? ` (se acredita el ${fFecha(x.esperada)})` : ''), pacienteId: m.pacienteId, monto: x.monto, origen: { col: 'finAcreditaciones', id: x.movimientoId } }; })),
    cat: () => modalDetalle(t(catTxt(v)), b.gastosPorCategoria.find((c) => c.clave === v)?.items || []),
  };
  (M[k] || (() => {}))();
}

// Cobros con realización por confirmar
function modalPendReal() {
  const lista = S.L.realizaciones.pendientes;
  const m = modal({ titulo: 'Realización por confirmar', clase: 'ancho', sub: 'Cobros cuyo trabajo todavía no tiene fecha: mientras tanto figuran como anticipo. Indicá cuándo se realizó (o las fechas de cada sesión) y pasan al ingreso de ese período. No modifica Pagos.',
    cuerpo: lista.length ? `<div class="fz-scroll"><table class="fz-det"><thead><tr><th>Paciente</th><th>Concepto</th><th>Motivo</th><th class="n">Importe</th><th></th></tr></thead><tbody>${lista.map((p) => `<tr><td>${esc(nombrePac(p.pacienteId))}</td><td>${esc(p.concepto || CATEGORIAS_COBRO[p.categoria] || '')}</td><td>${esc(p.motivo)}</td><td class="n">${fp(p.monto)}</td><td>${p.acuerdoId && !/Kit/.test(p.motivo) ? `<button class="fz-btn mini" data-a="fechaReal" data-id="${esc(p.acuerdoId)}">Indicar fecha</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="fz-vacio">No hay cobros pendientes de realización.</div>' });
  m.el.addEventListener('click', (e) => { const x = e.target.closest('[data-a="fechaReal"]'); if (x) { m.cerrar(); modalFechaReal(x.dataset.id); } });
}
function modalFechaReal(acuerdoId) {
  const ac = S.base.acuerdos.find((a) => a.id === acuerdoId); if (!ac) return;
  const prev = S.base.realizacionesManual[acuerdoId];
  const fechas = prev ? (prev.eventos || [{ fecha: prev.fecha }]).map((e) => e.fecha) : [hoy()];
  const m = modal({ titulo: 'Fecha de realización', clase: 'chico', sub: `${esc(nombrePac(ac.pacienteId))} · ${esc(ac.concepto || '')}. Si el trabajo se hizo en varias sesiones, agregá una fecha por sesión: el importe se reparte en partes iguales.`,
    cuerpo: `<div id="fz-fr">${fechas.map((f) => `<div class="fz-dist" style="grid-template-columns:1fr 36px"><input type="date" class="fz-in" value="${esc(f)}"><button class="fz-btn" data-q aria-label="Quitar">×</button></div>`).join('')}</div><button class="fz-btn mini" id="fz-fr-mas" style="margin-top:8px">＋ Otra fecha</button><div class="fz-err" id="fz-fr-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="fz-fr-ok">Guardar</button>' });
  const cont = m.el.querySelector('#fz-fr');
  m.el.querySelector('#fz-fr-mas').onclick = () => cont.insertAdjacentHTML('beforeend', `<div class="fz-dist" style="grid-template-columns:1fr 36px"><input type="date" class="fz-in" value="${hoy()}"><button class="fz-btn" data-q aria-label="Quitar">×</button></div>`);
  cont.addEventListener('click', (e) => { if (e.target.closest('[data-q]') && cont.children.length > 1) e.target.closest('.fz-dist').remove(); });
  m.el.querySelector('#fz-fr-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const fs = [...cont.querySelectorAll('input')].map((i) => i.value).filter(F.esFecha).sort();
    if (!fs.length) { m.el.querySelector('#fz-fr-e').textContent = 'Indicá al menos una fecha válida.'; return; }
    const c = fs.map((f) => F.mesDe(f)).find((p) => F.periodoCerrado(p, S.base.cierres));
    if (c) { m.el.querySelector('#fz-fr-e').textContent = `${etiquetaPer(c)} está cerrado: reabrilo para cargar una realización en ese mes.`; return; }
    try { await guardar(COL.real, acuerdoId, { acuerdoId, eventos: fs.map((f) => ({ fecha: f, pct: 1 })), fecha: fs[0] }, { antes: prev || null, accion: prev ? 'editar' : 'crear' }); m.cerrar(); aviso('Realización guardada'); await recargar(); }
    catch (er) { m.el.querySelector('#fz-fr-e').textContent = errorEscritura(er); }
  });
}

// ── Gastos ────────────────────────────────────────────────────────────────
function filasFiltradas() {
  const f = S.fg;
  return F.filasGastos(S.base.gastos, S.base.pagosGasto, { ...f, verAnulados: f.estado === 'anulado' }, hoy()).filter((g) => (f.estado === 'anulado' ? g.anulado : true));
}
const ESTADO_PAGO = { pagado: ['Pagado', 'verde'], parcial: ['Pago parcial', 'amarillo'], pendiente: ['Pendiente', 'azul'], vencido: ['Vencido', 'urg'], anulado: ['Anulado', 'gris'] };
function vGastos() {
  const rg = rango();
  if (!S.fg.desde && !S.fg.hasta) { S.fg.desde = rg.desde; S.fg.hasta = rg.hasta; }
  const filas = filasFiltradas();
  const tot = F.totalesGastos(filas);
  const recurr = F.generarRecurrencias(S.base.gastos, F.mesDe(hoy()));
  const provs = S.base.proveedores.filter((p) => !p.archivado).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const legacyPend = S.base.legacyGastos.filter((g) => !g.anulado && !g.reemplazadoPorGastoId && g.modalidad !== 'porcentaje_estimado' && Number(g.montoFijo) > 0 && !S.base.gastos.some((x) => x.id === 'legacy_' + g.id));
  const pag = 60, desde = S.pagina * pag;
  return `${recurr.length ? `<div class="fz-adv info">🔁 <b>${recurr.length} ${recurr.length === 1 ? 'gasto recurrente' : 'gastos recurrentes'} para generar</b> hasta ${etiquetaPer(F.mesDe(hoy()))} (${[...new Set(recurr.map((r) => r.concepto))].slice(0, 4).map(esc).join(', ')}). Se crean una sola vez por mes, con el importe a confirmar. <button class="fz-btn mini pri" data-a="generarRec">Generar</button></div>` : ''}
  ${legacyPend.length ? `<div class="fz-adv info">📥 Hay <b>${legacyPend.length} ${legacyPend.length === 1 ? 'gasto' : 'gastos'} del Resumen mensual anterior</b> que todavía no ${legacyPend.length === 1 ? 'está' : 'están'} en este módulo. <button class="fz-btn mini" data-a="importarLegacy">Revisar e incorporar</button></div>` : ''}
  <div class="fz-filtros">
    <label>Desde<input type="date" class="fz-in" data-fg="desde" value="${esc(S.fg.desde)}"></label>
    <label>Hasta<input type="date" class="fz-in" data-fg="hasta" value="${esc(S.fg.hasta)}"></label>
    <label>Categoría<select class="fz-sel" data-fg="categoria"><option value="">Todas</option>${optCat(S.fg.categoria)}</select></label>
    <label>Tipo<select class="fz-sel" data-fg="tipo">${optLista([...Object.entries(F.TIPOS_GASTO), ['recurrente', 'Recurrente']], S.fg.tipo, 'Todos')}</select></label>
    <label>Estado<select class="fz-sel" data-fg="estado">${optLista([['adeudado', 'Con saldo a pagar'], ['pendiente', 'Pendiente'], ['parcial', 'Pago parcial'], ['vencido', 'Vencido'], ['pagado', 'Pagado'], ['anulado', 'Anulados']], S.fg.estado, 'Todos')}</select></label>
    <label>Proveedor<select class="fz-sel" data-fg="proveedor">${optLista(provs.map((p) => [p.id, p.nombre]), S.fg.proveedor, 'Todos')}</select></label>
    <label>Área<select class="fz-sel" data-fg="area">${optLista(S.base.config.areas, S.fg.area, 'Todas')}</select></label>
  </div>
  <div class="fz-bar-acc"><input type="search" class="fz-q" data-fg="texto" placeholder="Buscar concepto, proveedor, comprobante…" value="${esc(S.fg.texto)}" aria-label="Buscar gastos">
    <button class="fz-btn mini" data-a="limpiarFg">Limpiar filtros</button><button class="fz-btn mini" data-a="expGastos" data-f="pdf">PDF</button><button class="fz-btn mini" data-a="expGastos" data-f="xlsx">Excel</button></div>
  <div class="fz-mini-kpi"><div><b>${tot.cantidad}</b><span>gastos</span></div><div><b>${fp(tot.importe)}</b><span>importe</span></div><div><b>${fp(tot.pagado)}</b><span>pagado</span></div><div><b class="${tot.pendiente ? 'fz-neg' : ''}">${fp(tot.pendiente)}</b><span>por pagar</span></div></div>
  <div class="fz-lista">${filas.length ? `<table class="fz-tabla cards"><thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Proveedor</th><th class="n">Importe</th><th class="n">Pagado</th><th>Estado</th><th></th></tr></thead><tbody>
    ${filas.slice(desde, desde + pag).map((g) => `<tr class="${g.anulado ? 'anulado' : ''}"><td data-t="Fecha">${fFecha(g.fecha)}${cerrado(g.fecha) ? ' 🔒' : ''}</td>
      <td data-t="Concepto"><span class="fz-t1">${esc(g.concepto)}</span><span class="fz-t2">${esc(F.TIPOS_GASTO[g.tipo] || '')}${g.subcategoria ? ' · ' + esc(g.subcategoria) : ''}${g.distribucion && g.distribucion.length > 1 ? ' · ' + g.distribucion.map((d) => esc(d.area) + ' ' + d.pct + '%').join(' / ') : ''}${g.recurrencia ? ' · 🔁' : ''}${g.importeAConfirmar ? ' · <b>importe a confirmar</b>' : ''}${g.comprobante?.numero ? ' · Comp. ' + esc(g.comprobante.numero) : ''}${g.comprobante?.ruta ? ' · 📎' : ''}</span></td>
      <td data-t="Categoría">${esc(catTxt(g.categoria))}</td><td data-t="Proveedor">${esc(g.proveedorNombre || '—')}</td>
      <td data-t="Importe" class="n">${fp(g.importe)}</td><td data-t="Pagado" class="n">${fp(g.pagado)}</td>
      <td data-t="Estado"><span class="fz-chip fz-${ESTADO_PAGO[g.estadoPago][1]}">${ESTADO_PAGO[g.estadoPago][0]}</span>${g.pendiente > 0 && !g.anulado ? `<span class="fz-t2">Debe ${fp(g.pendiente)}${g.vence ? ' · vence ' + fFecha(g.vence) : ''}</span>` : ''}</td>
      <td><div class="fz-acc">${!g.anulado && g.pendiente > 0 ? `<button class="fz-btn mini pri" data-a="pagar" data-id="${esc(g.id)}">Pagar</button>` : ''}<button class="fz-btn mini" data-a="verGasto" data-id="${esc(g.id)}">Ver</button></div></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="4" data-t="">Total filtrado (${tot.cantidad})</td><td class="n" data-t="Importe">${fp(tot.importe)}</td><td class="n" data-t="Pagado">${fp(tot.pagado)}</td><td data-t="Por pagar">${fp(tot.pendiente)}</td><td></td></tr></tfoot></table>
    ${filas.length > pag ? `<div class="fz-bar-acc" style="justify-content:center;padding:10px"><button class="fz-btn mini" data-a="pag" data-d="-1" ${S.pagina ? '' : 'disabled'}>‹ Anteriores</button><span class="fz-t2">${desde + 1}–${Math.min(filas.length, desde + pag)} de ${filas.length}</span><button class="fz-btn mini" data-a="pag" data-d="1" ${desde + pag < filas.length ? '' : 'disabled'}>Siguientes ›</button></div>` : ''}`
    : `<div class="fz-vacio"><b>No hay gastos con estos filtros.</b>Cargá el primero con «＋ Cargar gasto».</div>`}</div>`;
}

function modalGasto(id, { tipo } = {}) {
  const g0 = id ? S.base.gastos.find((g) => g.id === id) : null;
  const g = g0 || { id: nuevoId('g'), tipo: tipo || 'variable', fecha: hoy(), categoria: 'insumos', concepto: '', importe: null, distribucion: [{ area: 'General', pct: 100 }], medioPago: 'transferencia', cuenta: 'banco', responsable: quien(usuario()) };
  const bloqueado = g0 && (cerrado(g0.fecha) || g0.anulado);
  const pagos = S.base.pagosGasto.filter((p) => p.gastoId === g.id && !p.anulado);
  const pagado = pagos.reduce((t, p) => t + p.monto, 0);
  const provs = S.base.proveedores.filter((p) => !p.archivado || p.id === g.proveedorId).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const insumos = S.base.insumos.filter((x) => !x.archivado);
  const subs = (c) => (F.CATEGORIAS_GASTO[c]?.subs || []).map((s) => `<option${s === g.subcategoria ? ' selected' : ''}>${esc(s)}</option>`).join('');
  const dist = (g.distribucion && g.distribucion.length ? g.distribucion : [{ area: 'General', pct: 100 }]);
  const filaDist = (d) => `<div class="fz-dist"><select class="fz-sel" data-d="area">${optLista(S.base.config.areas, d.area)}</select><input class="fz-in num" data-d="pct" inputmode="decimal" value="${esc(d.pct)}" aria-label="Porcentaje"><span class="fz-t2" data-d="monto"></span><button class="fz-btn" data-q aria-label="Quitar área">×</button></div>`;
  const historial = g0 ? S.base.historial?.filter((h) => h.docId === g.id) : null;
  const m = modal({ titulo: g0 ? (bloqueado ? 'Gasto' : 'Editar gasto') : 'Cargar gasto', clase: 'ancho',
    sub: g0 ? `${esc(F.TIPOS_GASTO[g.tipo])} · cargado por ${esc(quien(g.creadoPor))}${bloqueado ? (g0.anulado ? ' · ANULADO: ' + esc(g0.anuladoMotivo || '') : ' · 🔒 período cerrado: solo lectura') : ''}` : 'Cargalo una sola vez: el balance, la caja y la deuda se calculan solos.',
    cuerpo: `<fieldset ${bloqueado ? 'disabled' : ''} style="border:0;padding:0;margin:0;min-width:0"><div class="fz-form">
      <label class="fz-l">Tipo<select class="fz-sel" id="g-tipo">${Object.entries(F.TIPOS_GASTO).map(([k, v]) => `<option value="${k}"${k === g.tipo ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="fz-l">Fecha del gasto (devengado)<input type="date" class="fz-in" id="g-fecha" value="${esc(g.fecha)}"></label>
      <label class="fz-l">Categoría<select class="fz-sel" id="g-cat">${optCat(g.categoria)}</select></label>
      <label class="fz-l">Subcategoría<select class="fz-sel" id="g-sub"><option value="">—</option>${subs(g.categoria)}</select></label>
      <label class="fz-l full">Concepto<input class="fz-in" id="g-conc" maxlength="140" value="${esc(g.concepto)}" placeholder="Ej.: Ampollas de ácido hialurónico"></label>
      <label class="fz-l">Proveedor<select class="fz-sel" id="g-prov">${optLista(provs.map((p) => [p.id, p.nombre]), g.proveedorId || '', 'Sin proveedor')}<option value="__nuevo">＋ Nuevo proveedor…</option></select></label>
      <label class="fz-l">Responsable<input class="fz-in" id="g-resp" maxlength="60" value="${esc(g.responsable || '')}"></label>
      <label class="fz-l">Cantidad<input class="fz-in num" id="g-cant" inputmode="decimal" value="${esc(g.cantidad ?? '')}" placeholder="Opcional"></label>
      <label class="fz-l">Costo unitario<input class="fz-in num" id="g-unit" inputmode="numeric" value="${g.costoUnitario != null ? esc(g.costoUnitario) : ''}" placeholder="Opcional"></label>
      <label class="fz-l">Importe total (pesos)<input class="fz-in num" id="g-imp" inputmode="numeric" value="${g.importe != null ? esc(g.importe) : ''}" placeholder="Ej.: 45000"></label>
      <label class="fz-l">Vencimiento<input type="date" class="fz-in" id="g-vence" value="${esc(g.vence || '')}"></label>
      <label class="fz-sw full" title="Se carga como costo del trabajo (margen de contribución)"><input type="checkbox" id="g-dir" ${g.directo || (!g0 && F.CATEGORIAS_GASTO[g.categoria]?.directo) ? 'checked' : ''}> Es costo directo del trabajo (insumo, comisión de un servicio) — resta del margen de contribución</label>
      <fieldset id="g-fs-vinc"><legend>Vincular con</legend><div class="fz-form">
        <label class="fz-l">Tratamiento / servicio<select class="fz-sel" id="g-vserv">${optLista(S.base.servicios, g.vinculo?.servicio || '', '—')}</select></label>
        <label class="fz-l">Box<select class="fz-sel" id="g-vbox">${optLista(S.base.boxes, g.vinculo?.box || '', '—')}</select></label>
        <label class="fz-l">Profesional<input class="fz-in" id="g-vprof" maxlength="60" value="${esc(g.vinculo?.profesional || '')}" list="fz-profs"><datalist id="fz-profs">${[...new Set(Object.values(S.base.config.profesionalPorServicio))].map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
        <label class="fz-l">Jornada<select class="fz-sel" id="g-vjor">${optLista(['Jornada Crio', 'Jornada Detox', 'Jornada Radiofrecuencia', 'Jornada con la Dra.'], g.vinculo?.jornada || '', '—')}</select></label></div></fieldset>
      <fieldset id="g-fs-stock"><legend>Inventario</legend><div class="fz-form">
        <label class="fz-l">Insumo<select class="fz-sel" id="g-sitem">${optLista(insumos.map((x) => [x.id, x.nombre]), g.stock?.itemId || '', 'Elegí el insumo')}<option value="__nuevo">＋ Nuevo insumo…</option></select></label>
        <label class="fz-l">Unidades que ingresan<input class="fz-in num" id="g-scant" inputmode="decimal" value="${esc(g.stock?.cantidad ?? g.cantidad ?? '')}"></label></div>
        <p class="fz-pie-nota">No es gasto del mes: entra al inventario y pasa a costo recién cuando se consume o se descarta (Inventario).</p></fieldset>
      <fieldset id="g-fs-inv"><legend>Inversión en equipo</legend><div class="fz-form">
        <label class="fz-l">Meses de amortización<input class="fz-in num" id="g-imeses" inputmode="numeric" value="${esc(g.inversion?.meses ?? 36)}"></label>
        <label class="fz-l">Desde el mes<input type="month" class="fz-in" id="g-idesde" value="${esc(g.inversion?.desde || F.mesDe(g.fecha))}"></label></div>
        <p class="fz-pie-nota">El pago sale de caja cuando se paga; al resultado entra una cuota por mes.</p></fieldset>
      <fieldset><legend>Distribución entre áreas</legend><div id="g-dist">${dist.map(filaDist).join('')}</div>
        <div class="fz-bar-acc" style="margin:8px 0 0"><button class="fz-btn mini" id="g-dist-mas">＋ Área</button><span class="fz-dist-t" id="g-dist-t"></span></div></fieldset>
      <fieldset><legend>Comprobante</legend><div class="fz-form">
        <label class="fz-l">Tipo<select class="fz-sel" id="g-ctipo">${optLista(['Factura A', 'Factura B', 'Factura C', 'Ticket', 'Recibo', 'Sin comprobante'], g.comprobante?.tipo || '', '—')}</select></label>
        <label class="fz-l">Número<input class="fz-in" id="g-cnum" maxlength="40" value="${esc(g.comprobante?.numero || '')}"></label>
        <label class="fz-l full">Archivo (PDF o foto, hasta 8 MB)<input type="file" class="fz-in" id="g-cfile" accept="application/pdf,image/jpeg,image/png">${g.comprobante?.ruta ? `<span class="h"><button type="button" class="fz-btn mini" data-a="verComp" data-v="${esc(g.comprobante.ruta)}">📎 Ver ${esc(g.comprobante.nombre || 'comprobante')}</button></span>` : ''}</label></div></fieldset>
      <fieldset><legend>Pago y cuotas</legend><div class="fz-form">
        ${g0 ? `<p class="full fz-t2" style="margin:6px 0">Pagado ${fp(pagado)} de ${fp(g.importe)}.${pagos.length ? ' ' + pagos.map((p) => `${fFecha(p.fecha)} ${fp(p.monto)} (${esc(nombreCuenta(p.cuenta))})`).join(' · ') : ''}</p>` : `
        <label class="fz-l">¿Se pagó ahora?<select class="fz-sel" id="g-pagar"><option value="no">No, queda pendiente</option><option value="total">Sí, todo</option><option value="parcial">Sí, una parte</option></select></label>
        <label class="fz-l">Monto pagado<input class="fz-in num" id="g-pmonto" inputmode="numeric" disabled></label>
        <label class="fz-l">Medio de pago<select class="fz-sel" id="g-medio">${optMedios(g.medioPago)}</select></label>
        <label class="fz-l">Cuenta de la que sale<select class="fz-sel" id="g-cuenta">${optCuentas(g.cuenta)}</select></label>`}
        <label class="fz-l full">Cuotas (opcional)<span class="h">Una por renglón: importe y vencimiento, por ejemplo «30000 2027-02-10». Deben sumar el importe total.</span><textarea class="fz-ta" id="g-cuotas" placeholder="30000 2027-02-10&#10;70000 2027-03-10">${(g.cuotas || []).map((c) => `${c.monto} ${c.vence || ''}`.trim()).join('\n')}</textarea></label></div></fieldset>
      <label class="fz-sw full"><input type="checkbox" id="g-rec" ${g.recurrencia && !g.recurrencia.origenId ? 'checked' : ''} ${g.recurrencia?.origenId ? 'disabled' : ''}> Se repite todos los meses ${g.recurrencia?.origenId ? '(generado por una recurrencia)' : ''}</label>
      <label class="fz-l full">Observaciones<textarea class="fz-ta" id="g-obs" maxlength="600">${esc(g.observaciones || '')}</textarea></label>
    </div></fieldset>
    <div class="fz-err" id="g-err" role="alert"></div>
    ${historial && historial.length ? `<details style="margin-top:12px"><summary class="fz-t1" style="cursor:pointer">Historial (${historial.length})</summary><ul class="fz-tl" style="margin-top:10px">${historial.map(itemHist).join('')}</ul></details>` : ''}`,
    pie: `${g0 && !g0.anulado ? `<button class="fz-btn peligro" id="g-anular" ${bloqueado ? 'disabled' : ''}>Anular</button>` : ''}${g0 && !g0.anulado && pagado < g0.importe ? `<button class="fz-btn" id="g-pagar-btn">Registrar pago</button>` : ''}<button class="fz-btn" data-cerrar>${bloqueado ? 'Cerrar' : 'Cancelar'}</button>${bloqueado ? '' : `<button class="fz-btn pri" id="g-ok">${g0 ? 'Guardar cambios' : 'Guardar gasto'}</button>`}` });
  const el = m.el, q = (s) => el.querySelector(s);
  const actTipo = () => { const t = q('#g-tipo').value; q('#g-fs-stock').style.display = t === 'compra_stock' ? '' : 'none'; q('#g-fs-inv').style.display = t === 'inversion' ? '' : 'none'; q('#g-dir').closest('label').style.display = t === 'compra_stock' || t === 'inversion' ? 'none' : ''; };
  const actDist = () => {
    const imp = parsearPesos(q('#g-imp').value).pesos || 0;
    const filas = [...q('#g-dist').children];
    const pcts = filas.map((f) => Number(String(f.querySelector('[data-d=pct]').value).replace(',', '.')) || 0);
    const montos = F.repartir(imp, pcts);
    filas.forEach((f, i) => { f.querySelector('[data-d=monto]').textContent = fp(montos[i]); });
    const t = Math.round(pcts.reduce((a, b) => a + b, 0) * 100) / 100;
    q('#g-dist-t').innerHTML = t === 100 ? '<span class="fz-pos">Suma 100 % ✓</span>' : `<span class="fz-neg">Suma ${t.toLocaleString('es-AR')} %: tiene que dar 100 %</span>`;
  };
  q('#g-tipo').onchange = actTipo; actTipo();
  q('#g-cat').onchange = () => { q('#g-sub').innerHTML = '<option value="">—</option>' + (F.CATEGORIAS_GASTO[q('#g-cat').value]?.subs || []).map((s) => `<option>${esc(s)}</option>`).join(''); if (!g0) q('#g-dir').checked = !!F.CATEGORIAS_GASTO[q('#g-cat').value]?.directo; };
  const calcImp = () => { const c = Number(String(q('#g-cant').value).replace(',', '.')), u = parsearPesos(q('#g-unit').value); if (c > 0 && u.ok && !u.vacio) { q('#g-imp').value = Math.round(c * u.pesos); actDist(); } if (c > 0 && !q('#g-scant').value) q('#g-scant').value = c; };
  q('#g-cant').oninput = calcImp; q('#g-unit').oninput = calcImp; q('#g-imp').oninput = actDist;
  q('#g-dist').addEventListener('input', actDist);
  q('#g-dist').addEventListener('click', (e) => { if (e.target.closest('[data-q]') && q('#g-dist').children.length > 1) { e.target.closest('.fz-dist').remove(); actDist(); } });
  q('#g-dist-mas').onclick = () => { q('#g-dist').insertAdjacentHTML('beforeend', filaDist({ area: S.base.config.areas.find((a) => ![...q('#g-dist').querySelectorAll('[data-d=area]')].some((s) => s.value === a)) || 'General', pct: 0 })); actDist(); };
  actDist();
  if (q('#g-pagar')) {
    q('#g-pagar').onchange = () => { const v = q('#g-pagar').value; q('#g-pmonto').disabled = v !== 'parcial'; if (v === 'total') q('#g-pmonto').value = q('#g-imp').value; if (v === 'no') q('#g-pmonto').value = ''; };
    q('#g-medio').onchange = () => { q('#g-cuenta').value = F.CUENTA_POR_MEDIO[q('#g-medio').value] || 'banco'; };
  }
  q('#g-prov').onchange = async () => { if (q('#g-prov').value === '__nuevo') { q('#g-prov').value = ''; const p = await modalProveedor(null, true); if (p) { q('#g-prov').insertAdjacentHTML('afterbegin', `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`); q('#g-prov').value = p.id; } } };
  q('#g-sitem').onchange = async () => { if (q('#g-sitem').value === '__nuevo') { q('#g-sitem').value = ''; const it = await modalInsumo(null, true); if (it) { q('#g-sitem').insertAdjacentHTML('afterbegin', `<option value="${esc(it.id)}">${esc(it.nombre)}</option>`); q('#g-sitem').value = it.id; } } };
  if (q('#g-pagar-btn')) q('#g-pagar-btn').onclick = () => { m.cerrar(); modalPago(g.id); };
  if (q('#g-anular')) q('#g-anular').onclick = async () => {
    if (pagado > 0) { q('#g-err').textContent = 'Este gasto tiene pagos registrados: anulá primero los pagos (Caja y cuentas → Pagos de gastos) o registrá una nota de crédito como otro gasto.'; return; }
    const motivo = await pedirTexto({ titulo: 'Anular gasto', texto: 'El gasto deja de contar en el balance pero queda en el historial. No se borra.', si: 'Anular' });
    if (!motivo) return;
    try { await guardar(COL.g, g.id, { ...g0, anulado: true, anuladoMotivo: motivo }, { antes: g0, accion: 'anular', motivo }); m.cerrar(); aviso('Gasto anulado'); await recargar(); } catch (e) { q('#g-err').textContent = errorEscritura(e); }
  };
  if (q('#g-ok')) q('#g-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const err = (t) => { q('#g-err').textContent = t; };
    const imp = leerPesos(q('#g-imp'));
    if (imp == null) return err('Escribí el importe total en pesos enteros (por ejemplo 45000).');
    const tipoV = q('#g-tipo').value;
    const unit = parsearPesos(q('#g-unit').value);
    const cuotas = q('#g-cuotas').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [mm, v] = l.split(/\s+/); const p = parsearPesos(mm); return { monto: p.ok ? p.pesos : NaN, vence: v || null }; });
    const provId = q('#g-prov').value || null;
    const prov = provId ? S.base.proveedores.find((p) => p.id === provId) || { nombre: q('#g-prov').selectedOptions[0]?.textContent } : null;
    const vinc = { servicio: q('#g-vserv').value || null, box: q('#g-vbox').value || null, profesional: q('#g-vprof').value.trim() || null, jornada: q('#g-vjor').value || null };
    const datos = {
      ...(g0 || {}), id: g.id, tipo: tipoV, fecha: q('#g-fecha').value, categoria: q('#g-cat').value, subcategoria: q('#g-sub').value || null, concepto: q('#g-conc').value.trim(),
      proveedorId: provId, proveedorNombre: prov ? prov.nombre : null, importe: imp,
      cantidad: q('#g-cant').value ? Number(String(q('#g-cant').value).replace(',', '.')) : null, costoUnitario: unit.ok && !unit.vacio ? unit.pesos : null,
      vence: q('#g-vence').value || null, directo: tipoV !== 'compra_stock' && tipoV !== 'inversion' && q('#g-dir').checked,
      vinculo: Object.values(vinc).some(Boolean) ? vinc : null,
      distribucion: [...q('#g-dist').children].map((f) => ({ area: f.querySelector('[data-d=area]').value, pct: Number(String(f.querySelector('[data-d=pct]').value).replace(',', '.')) || 0 })),
      cuotas: cuotas.length ? cuotas : [],
      comprobante: { ...(g.comprobante || {}), tipo: q('#g-ctipo').value || null, numero: q('#g-cnum').value.trim() || null },
      responsable: q('#g-resp').value.trim() || null, observaciones: q('#g-obs').value.trim() || null,
      recurrencia: g.recurrencia?.origenId ? g.recurrencia : (q('#g-rec').checked ? { cadaMeses: 1, activa: true } : null),
      stock: tipoV === 'compra_stock' ? { itemId: q('#g-sitem').value || null, cantidad: Number(String(q('#g-scant').value).replace(',', '.')) || 0 } : null,
      inversion: tipoV === 'inversion' ? { meses: parseInt(q('#g-imeses').value, 10), desde: q('#g-idesde').value || F.mesDe(q('#g-fecha').value) } : null,
      importeAConfirmar: false, anulado: false,
    };
    if (datos.distribucion.length === 1 && datos.distribucion[0].pct === 0) datos.distribucion[0].pct = 100;
    const v = F.validarGasto(datos); if (v) return err(v);
    const bl = F.validarCambioEnPeriodo({ antes: g0, despues: datos, cierres: S.base.cierres }); if (bl) return err(bl);
    if (datos.tipo === 'inversion' && F.periodoCerrado(datos.inversion.desde, S.base.cierres)) return err('La amortización empezaría en un mes cerrado.');
    if (g0 && pagado > imp) return err(`Ya se pagó ${fp(pagado)}: el importe no puede ser menor.`);
    if (g0 && g0.tipo === 'compra_stock' && (g0.stock?.itemId !== datos.stock?.itemId || g0.stock?.cantidad !== datos.stock?.cantidad || g0.importe !== datos.importe) && S.base.consumos.some((c) => c.itemId === g0.stock?.itemId && !c.anulado && c.fecha >= g0.fecha)) return err('Esta compra ya tiene consumos posteriores con su costo fijado: corregí con un ajuste de inventario en lugar de editar la compra.');
    let pago = null;
    if (!g0) {
      const modo = q('#g-pagar').value;
      if (modo !== 'no') {
        const pm = modo === 'total' ? imp : leerPesos(q('#g-pmonto'));
        if (pm == null) return err('Escribí el monto pagado.');
        pago = { id: 'pg_' + g.id + '_1', gastoId: g.id, fecha: datos.fecha, monto: pm, medio: q('#g-medio').value, cuenta: q('#g-cuenta').value };
        const vp = F.validarPagoGasto(pago, datos, []); if (vp) return err(vp);
        datos.medioPago = pago.medio; datos.cuenta = pago.cuenta;
      }
    }
    const file = q('#g-cfile').files[0];
    if (file && file.size > 8 * 1024 * 1024) return err('El archivo supera los 8 MB.');
    if (file && !/^(application\/pdf|image\/jpeg|image\/png)$/.test(file.type)) return err('El comprobante tiene que ser PDF, JPG o PNG.');
    if (!g0 && await existe(COL.g, g.id)) return err('Este gasto ya se guardó (doble clic). Cerrá y actualizá.');
    try {
      if (file) {
        try { datos.comprobante = { ...datos.comprobante, ...(await C.subir(`comprobantesGastos/${g.id}/${Date.now()}_${file.name.replace(/[^\w.\-]/g, '_').slice(-60)}`, file)), nombre: file.name.slice(0, 80) }; }
        catch (e2) { err('No se pudo subir el archivo (' + (e2.code || e2.message) + '). Revisá que las reglas de Storage para comprobantes estén publicadas. El gasto no se guardó.'); return; }
      }
      await guardar(COL.g, g.id, datos, { antes: g0 });
      if (pago) await guardar(COL.pg, pago.id, pago, { accion: 'pago' });
      m.cerrar(); aviso(g0 ? 'Cambios guardados' : 'Gasto guardado'); await recargar();
    } catch (e3) { err(errorEscritura(e3)); }
  });
}
function modalPago(gastoId) {
  const g = S.base.gastos.find((x) => x.id === gastoId); if (!g) return;
  const pagos = S.base.pagosGasto.filter((p) => p.gastoId === g.id && !p.anulado);
  const resta = g.importe - pagos.reduce((t, p) => t + p.monto, 0);
  const id = 'pg_' + g.id + '_' + (S.base.pagosGasto.filter((p) => p.gastoId === g.id).length + 1);
  const m = modal({ titulo: 'Registrar pago', clase: 'chico', sub: `${esc(g.concepto)} · ${esc(g.proveedorNombre || 'sin proveedor')}. Importe ${fp(g.importe)}, queda por pagar <b>${fp(resta)}</b>.`,
    cuerpo: `<div class="fz-form"><label class="fz-l">Fecha del pago<input type="date" class="fz-in" id="p-f" value="${hoy()}"></label><label class="fz-l">Monto<input class="fz-in num" id="p-m" inputmode="numeric" value="${resta}"></label>
      <label class="fz-l">Medio<select class="fz-sel" id="p-medio">${optMedios(g.medioPago || 'transferencia')}</select></label><label class="fz-l">Cuenta<select class="fz-sel" id="p-c">${optCuentas(g.cuenta || 'banco')}</select></label>
      <label class="fz-l full">Nota<input class="fz-in" id="p-n" maxlength="120" placeholder="Opcional"></label></div><div class="fz-err" id="p-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="p-ok">Registrar pago</button>' });
  const q = (s) => m.el.querySelector(s);
  q('#p-medio').onchange = () => { q('#p-c').value = F.CUENTA_POR_MEDIO[q('#p-medio').value] || 'banco'; };
  q('#p-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const monto = leerPesos(q('#p-m'));
    const p = { id, gastoId: g.id, fecha: q('#p-f').value, monto, medio: q('#p-medio').value, cuenta: q('#p-c').value, nota: q('#p-n').value.trim() || null, concepto: g.concepto };
    if (monto == null) { q('#p-e').textContent = 'Escribí el monto.'; return; }
    const v = F.validarPagoGasto(p, g, S.base.pagosGasto) || F.validarCambioEnPeriodo({ despues: p, cierres: S.base.cierres });
    if (v) { q('#p-e').textContent = v; return; }
    if (await existe(COL.pg, id)) { q('#p-e').textContent = 'Este pago ya se registró. Actualizá la pantalla.'; return; }
    try { await guardar(COL.pg, id, p, { accion: 'pago' }); m.cerrar(); aviso('Pago registrado'); await recargar(); } catch (er) { q('#p-e').textContent = errorEscritura(er); }
  });
}
async function generarRecurrentes(btn) {
  const nuevos = F.generarRecurrencias(S.base.gastos, F.mesDe(hoy())).filter((g) => !F.periodoCerrado(F.mesDe(g.fecha), S.base.cierres));
  if (!nuevos.length) return aviso('No hay recurrencias pendientes en meses abiertos');
  if (!(await confirmar({ titulo: `¿Generar ${nuevos.length} gastos recurrentes?`, texto: nuevos.map((g) => `${etiquetaPer(F.mesDe(g.fecha))}: ${g.concepto} ${fp(g.importe)}`).slice(0, 8).join(' · ') + '. Quedan como pendientes de pago y con el importe a confirmar.', si: 'Generar' }))) return;
  await conBoton(btn, async () => {
    let n = 0;
    for (const g of nuevos) { if (await existe(COL.g, g.id)) continue; await guardar(COL.g, g.id, g, { accion: 'recurrencia' }); n++; }
    aviso(`${n} gastos generados`); await recargar();
  }).catch((e) => aviso(errorEscritura(e)));
}
function modalImportarLegacy() {
  const lista = S.base.legacyGastos.filter((g) => !g.anulado && !g.reemplazadoPorGastoId && g.modalidad !== 'porcentaje_estimado' && Number(g.montoFijo) > 0 && !S.base.gastos.some((x) => x.id === 'legacy_' + g.id));
  const MAP = { insumos: 'insumos', alquiler: 'alquiler', sueldos: 'personal', personal: 'personal', servicios: 'servicios', marketing: 'marketing', publicidad: 'marketing', impuestos: 'impuestos', mantenimiento: 'aparatologia', aparatologia: 'aparatologia' };
  const conv = (g) => { const f = F.esFecha(g.fecha) ? g.fecha : F.esFecha(g.fechaPagoEfectiva) ? g.fechaPagoEfectiva : null; return { id: 'legacy_' + g.id, tipo: 'variable', fecha: f, categoria: MAP[String(g.categoria || '').toLowerCase()] || 'otros', concepto: String(g.concepto || 'Gasto anterior').slice(0, 140), importe: desdeMilesArs(g.montoFijo), distribucion: [], vinculo: g.servicioVinculado ? { servicio: g.servicioVinculado } : null, observaciones: 'Incorporado desde Resumen mensual (importe en miles convertido a pesos).', legacyId: g.id, _pagado: g.estado === 'pagado' ? (g.fechaPagoEfectiva || f) : null }; };
  const filas = lista.map(conv);
  const m = modal({ titulo: 'Gastos del Resumen mensual', clase: 'ancho', sub: 'Estos gastos se cargaron antes en «Resumen mensual» (en miles de pesos). Al incorporarlos se copian una sola vez a este módulo, convertidos a pesos; el registro original no se modifica. Los estimados por porcentaje no se incorporan.',
    cuerpo: `<div class="fz-scroll"><table class="fz-det"><thead><tr><th><input type="checkbox" id="lg-todos" checked aria-label="Todos"></th><th>Fecha</th><th>Concepto</th><th>Categoría</th><th class="n">Importe</th><th>Estado</th></tr></thead><tbody>${filas.map((g, i) => `<tr><td><input type="checkbox" data-i="${i}" ${g.fecha && !F.periodoCerrado(F.mesDe(g.fecha), S.base.cierres) ? 'checked' : 'disabled'}></td><td>${g.fecha ? fFecha(g.fecha) : '<span class="fz-neg">sin fecha</span>'}</td><td>${esc(g.concepto)}</td><td>${esc(catTxt(g.categoria))}</td><td class="n">${fp(g.importe)}</td><td>${g._pagado ? 'Pagado' : 'Pendiente'}</td></tr>`).join('')}</tbody></table></div><div class="fz-err" id="lg-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="lg-ok">Incorporar seleccionados</button>' });
  m.el.querySelector('#lg-todos').onchange = (e) => m.el.querySelectorAll('[data-i]:not([disabled])').forEach((c) => { c.checked = e.target.checked; });
  m.el.querySelector('#lg-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const sel = [...m.el.querySelectorAll('[data-i]:checked')].map((c) => filas[+c.dataset.i]);
    let n = 0;
    try {
      for (const g of sel) {
        if (await existe(COL.g, g.id)) continue;
        const { _pagado, ...datos } = g;
        if (F.validarGasto(datos)) continue;
        await guardar(COL.g, g.id, datos, { accion: 'importar' });
        if (_pagado) await guardar(COL.pg, 'pg_' + g.id + '_1', { id: 'pg_' + g.id + '_1', gastoId: g.id, fecha: _pagado, monto: g.importe, cuenta: 'sin_consignar', medio: null, nota: 'Pagado según Resumen mensual (cuenta no registrada)' }, { accion: 'importar' });
        n++;
      }
      m.cerrar(); aviso(`${n} gastos incorporados`); await recargar();
    } catch (er) { m.el.querySelector('#lg-e').textContent = errorEscritura(er); }
  });
}

// ── Proveedores ───────────────────────────────────────────────────────────
function vProveedores() {
  const fin = F.saldosAl(S.L, hoy());
  const provs = [...S.base.proveedores].sort((a, b) => (a.archivado ? 1 : 0) - (b.archivado ? 1 : 0) || a.nombre.localeCompare(b.nombre, 'es'));
  const anio = String(S.per.tipo === 'anio' ? S.per.anio : S.per.ym.slice(0, 4));
  const fila = (p) => {
    const gs = S.base.gastos.filter((g) => g.proveedorId === p.id && !g.anulado);
    const comprado = gs.filter((g) => g.fecha.startsWith(anio)).reduce((t, g) => t + g.importe, 0);
    const deuda = fin.deudaItems.filter((d) => gs.some((g) => g.id === d.gastoId));
    const debe = deuda.reduce((t, d) => t + d.monto, 0), venc = deuda.reduce((t, d) => t + d.vencido, 0);
    return `<tr class="${p.archivado ? 'anulado' : ''}"><td data-t="Proveedor"><span class="fz-t1">${esc(p.nombre)}</span><span class="fz-t2">${[p.cuit ? 'CUIT ' + esc(p.cuit) : '', esc(p.rubro || ''), esc(p.contacto || '')].filter(Boolean).join(' · ')}</span></td>
      <td data-t="Comprado ${anio}" class="n">${fp(comprado)}</td><td data-t="Gastos" class="n">${gs.length}</td><td data-t="Deuda" class="n ${debe ? 'fz-neg' : ''}">${fp(debe)}</td><td data-t="Vencido" class="n">${venc ? `<span class="fz-chip fz-urg">${fp(venc)}</span>` : '—'}</td>
      <td><div class="fz-acc"><button class="fz-btn mini" data-a="verProvGastos" data-id="${esc(p.id)}">Gastos</button><button class="fz-btn mini" data-a="editProv" data-id="${esc(p.id)}">Editar</button></div></td></tr>`;
  };
  return `<div class="fz-bar-acc"><button class="fz-btn pri" data-a="nuevoProv">＋ Nuevo proveedor</button><span class="fz-t2">Deuda total con proveedores hoy: <b>${fp(fin.deudaProveedores)}</b>${fin.deudaVencida ? ` · <span class="fz-neg">${fp(fin.deudaVencida)} vencido</span>` : ''}</span></div>
  <div class="fz-lista">${provs.length ? `<table class="fz-tabla cards"><thead><tr><th>Proveedor</th><th class="n">Comprado ${anio}</th><th class="n">Gastos</th><th class="n">Deuda</th><th class="n">Vencido</th><th></th></tr></thead><tbody>${provs.map(fila).join('')}</tbody></table>` : '<div class="fz-vacio"><b>Todavía no hay proveedores.</b>Agregalos acá o desde el formulario de un gasto.</div>'}</div>`;
}
function modalProveedor(id, devolver) {
  return new Promise((res) => {
    const p0 = id ? S.base.proveedores.find((p) => p.id === id) : null;
    const p = p0 || { id: nuevoId('prov'), nombre: '' };
    const m = modal({ titulo: p0 ? 'Editar proveedor' : 'Nuevo proveedor', clase: 'chico',
      cuerpo: `<div class="fz-form"><label class="fz-l full">Nombre o razón social<input class="fz-in" id="v-n" maxlength="80" value="${esc(p.nombre)}"></label><label class="fz-l">CUIT<input class="fz-in" id="v-c" maxlength="15" value="${esc(p.cuit || '')}"></label><label class="fz-l">Rubro<input class="fz-in" id="v-r" maxlength="60" value="${esc(p.rubro || '')}"></label><label class="fz-l full">Contacto<input class="fz-in" id="v-t" maxlength="100" value="${esc(p.contacto || '')}" placeholder="Teléfono, mail o vendedor"></label><label class="fz-l full">Condición de pago<input class="fz-in" id="v-cp" maxlength="80" value="${esc(p.condicion || '')}" placeholder="Ej.: 30 días"></label>${p0 ? `<label class="fz-sw full"><input type="checkbox" id="v-a" ${p.archivado ? 'checked' : ''}> Archivado (no aparece al cargar gastos)</label>` : ''}</div><div class="fz-err" id="v-e"></div>`,
      pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="v-ok">Guardar</button>' });
    let hecho = null;
    const q = (s) => m.el.querySelector(s);
    q('#v-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
      const nombre = q('#v-n').value.trim();
      if (nombre.length < 2) { q('#v-e').textContent = 'Escribí el nombre.'; return; }
      if (S.base.proveedores.some((x) => x.id !== p.id && x.nombre.trim().toLowerCase() === nombre.toLowerCase())) { q('#v-e').textContent = 'Ya existe un proveedor con ese nombre.'; return; }
      const datos = { ...(p0 || {}), id: p.id, nombre, cuit: q('#v-c').value.trim() || null, rubro: q('#v-r').value.trim() || null, contacto: q('#v-t').value.trim() || null, condicion: q('#v-cp').value.trim() || null, archivado: q('#v-a') ? q('#v-a').checked : false };
      try { await guardar(COL.prov, p.id, datos, { antes: p0 }); S.base.proveedores = [...S.base.proveedores.filter((x) => x.id !== p.id), datos]; hecho = datos; m.cerrar(); aviso('Proveedor guardado'); if (!devolver) await recargar(); }
      catch (er) { q('#v-e').textContent = errorEscritura(er); }
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); res(hecho); } });
    obs.observe(document.body, { childList: true });
  });
}

// ── Inventario ────────────────────────────────────────────────────────────
function vInventario() {
  const movs = F.movimientosStock(S.base.gastos, S.base.consumos);
  const rg = rango();
  const items = S.base.insumos.map((it) => ({ ...it, ...F.existencias(movs, it.id) })).sort((a, b) => (a.archivado ? 1 : 0) - (b.archivado ? 1 : 0) || a.nombre.localeCompare(b.nombre, 'es'));
  const total = items.reduce((t, x) => t + x.valor, 0);
  const delPer = movs.filter((x) => x.fecha >= rg.desde && x.fecha <= rg.hasta);
  const consumoPer = delPer.filter((x) => x.tipo === 'consumo').reduce((t, x) => t + x.costoTotal, 0);
  const mermaPer = delPer.filter((x) => x.tipo === 'merma').reduce((t, x) => t + x.costoTotal, 0);
  const kitsSinCosto = S.base.pedidosKit.filter((p) => p.entregadoFecha && p.entregadoFecha >= F.KIT_DESDE && p.estado !== 'cancelado' && !S.base.consumos.some((c) => c.id === 'kit_' + p.id && !c.anulado));
  const recetas = S.base.config.recetas || {};
  const sesionesSinConsumo = Object.keys(recetas).length ? S.base.reservas.filter((r) => r.realizada && r.fecha >= rg.desde && r.fecha <= rg.hasta && recetas[r.servicio] && recetas[r.servicio].length && !recetas[r.servicio].every((x) => S.base.consumos.some((c) => c.id === `ses_${r.id}_${x.itemId}`))).length : 0;
  const nom = new Map(S.base.insumos.map((x) => [x.id, x.nombre]));
  return `<div class="fz-mini-kpi"><div><b>${fp(total)}</b><span>inventario valorizado hoy</span></div><div><b>${fp(consumoPer)}</b><span>consumido · ${esc(rg.txt)}</span></div><div><b class="${mermaPer ? 'fz-neg' : ''}">${fp(mermaPer)}</b><span>mermas · ${esc(rg.txt)}</span></div><div><b>${items.filter((x) => !x.archivado && x.minimo && x.cantidad <= x.minimo).length}</b><span>bajo el mínimo</span></div></div>
  ${kitsSinCosto.length ? `<div class="fz-adv warn">🎁 <b>${kitsSinCosto.length} ${kitsSinCosto.length === 1 ? 'kit entregado' : 'kits entregados'} sin costo registrado.</b> Sin el costo, la contribución del kit queda sobrestimada. <button class="fz-btn mini" data-a="kitsCosto">Registrar costos</button></div>` : ''}
  ${sesionesSinConsumo ? `<div class="fz-adv info">💆 <b>${sesionesSinConsumo} sesiones realizadas en ${esc(rg.txt)}</b> tienen receta de insumos sin consumo registrado. <button class="fz-btn mini pri" data-a="consumoRecetas">Registrar consumos</button></div>` : ''}
  <div class="fz-bar-acc"><div class="fz-seg"><button data-a="invVer" data-v="items" class="${S.invVer === 'items' ? 'on' : ''}">Insumos</button><button data-a="invVer" data-v="movs" class="${S.invVer === 'movs' ? 'on' : ''}">Movimientos</button><button data-a="invVer" data-v="recetas" class="${S.invVer === 'recetas' ? 'on' : ''}">Recetas por servicio</button></div>
    <button class="fz-btn pri" data-a="nuevoInsumo">＋ Insumo</button><button class="fz-btn" data-a="compraStock">＋ Compra</button><button class="fz-btn" data-a="movStock" data-v="consumo">Consumo</button><button class="fz-btn" data-a="movStock" data-v="merma">Merma</button><button class="fz-btn" data-a="movStock" data-v="ajuste">Ajuste</button></div>
  ${S.invVer === 'items' ? `<div class="fz-lista">${items.length ? `<table class="fz-tabla cards"><thead><tr><th>Insumo</th><th class="n">Existencia</th><th class="n">Costo promedio</th><th class="n">Valor</th><th></th></tr></thead><tbody>${items.map((x) => `<tr class="${x.archivado ? 'anulado' : ''}"><td data-t="Insumo"><span class="fz-t1">${esc(x.nombre)}</span><span class="fz-t2">${esc(x.categoria || '')}${x.minimo ? ' · mínimo ' + x.minimo : ''}${x.minimo && x.cantidad <= x.minimo ? ' · <b class="fz-neg">reponer</b>' : ''}</span></td><td data-t="Existencia" class="n">${x.cantidad.toLocaleString('es-AR')} ${esc(x.unidad || 'u')}</td><td data-t="Costo promedio" class="n">${fp(Math.round(x.unitario))}</td><td data-t="Valor" class="n">${fp(x.valor)}</td><td><div class="fz-acc"><button class="fz-btn mini" data-a="movStock" data-v="consumo" data-id="${esc(x.id)}">Consumo</button><button class="fz-btn mini" data-a="editInsumo" data-id="${esc(x.id)}">Editar</button></div></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="n">${fp(total)}</td><td></td></tr></tfoot></table>` : '<div class="fz-vacio"><b>Sin insumos.</b>Creá un insumo y cargá su compra como «Compra para inventario».</div>'}</div>` : ''}
  ${S.invVer === 'movs' ? `<div class="fz-lista">${delPer.length ? `<table class="fz-tabla cards"><thead><tr><th>Fecha</th><th>Tipo</th><th>Insumo</th><th class="n">Cantidad</th><th class="n">Costo</th><th>Destino</th><th></th></tr></thead><tbody>${[...delPer].reverse().map((x) => `<tr><td data-t="Fecha">${fFecha(x.fecha)}</td><td data-t="Tipo"><span class="fz-chip fz-${x.tipo === 'compra' ? 'verde' : x.tipo === 'merma' ? 'rojo' : x.tipo === 'ajuste' ? 'violeta' : 'azul'}">${{ compra: 'Compra', consumo: 'Consumo', merma: 'Merma', ajuste: 'Ajuste' }[x.tipo]}</span></td><td data-t="Insumo">${esc(nom.get(x.itemId) || (x.itemId ? x.itemId : 'Costo directo'))}</td><td data-t="Cantidad" class="n">${x.tipo === 'compra' || x.cantidad > 0 && x.tipo === 'ajuste' ? '+' : '−'}${Math.abs(x.cantidad).toLocaleString('es-AR')}</td><td data-t="Costo" class="n">${fp(x.costoTotal)}</td><td data-t="Destino">${esc(x.destino?.servicio || (x.destino?.kitPedidoId ? 'Kit' : '') || x.motivo || x.concepto || '')}</td><td>${x.tipo === 'compra' ? `<button class="fz-btn mini" data-a="verGasto" data-id="${esc(x.gastoId)}">Gasto</button>` : !x.anulado && !cerrado(x.fecha) ? `<button class="fz-btn mini" data-a="anularStock" data-id="${esc(x.id)}">Anular</button>` : ''}</td></tr>`).join('')}</tbody></table>` : `<div class="fz-vacio">Sin movimientos en ${esc(rg.txt)}.</div>`}</div>` : ''}
  ${S.invVer === 'recetas' ? vRecetas() : ''}`;
}
function vRecetas() {
  const rec = S.base.config.recetas || {};
  const nom = new Map(S.base.insumos.map((x) => [x.id, x.nombre]));
  return `<div class="fz-card"><h4>Recetas por servicio</h4><p class="fz-ayuda">Qué insumos usa cada sesión. Con la receta cargada, «Registrar consumos» descuenta el stock de cada sesión realizada (una sola vez por sesión) con el costo vigente a esa fecha.</p>
  <div class="fz-lista"><table class="fz-tabla cards"><thead><tr><th>Servicio</th><th>Insumos por sesión</th><th></th></tr></thead><tbody>${S.base.servicios.map((s) => `<tr><td data-t="Servicio">${esc(s)}</td><td data-t="Insumos">${(rec[s] || []).map((x) => `<span class="fz-tag">${esc(nom.get(x.itemId) || x.itemId)} × ${x.cantidad}</span>`).join('') || '<span class="fz-t2">—</span>'}</td><td><button class="fz-btn mini" data-a="editReceta" data-v="${esc(s)}">Editar</button></td></tr>`).join('') || '<tr><td colspan="3">Sin servicios en la agenda.</td></tr>'}</tbody></table></div></div>`;
}
function modalInsumo(id, devolver) {
  return new Promise((res) => {
    const i0 = id ? S.base.insumos.find((x) => x.id === id) : null;
    const it = i0 || { id: nuevoId('ins'), nombre: '', unidad: 'u' };
    const m = modal({ titulo: i0 ? 'Editar insumo' : 'Nuevo insumo', clase: 'chico',
      cuerpo: `<div class="fz-form"><label class="fz-l full">Nombre<input class="fz-in" id="i-n" maxlength="80" value="${esc(it.nombre)}"></label><label class="fz-l">Unidad<input class="fz-in" id="i-u" maxlength="12" value="${esc(it.unidad || 'u')}" placeholder="u, ml, g"></label><label class="fz-l">Stock mínimo<input class="fz-in num" id="i-m" inputmode="decimal" value="${esc(it.minimo ?? '')}"></label><label class="fz-l full">Categoría<input class="fz-in" id="i-c" maxlength="60" value="${esc(it.categoria || '')}" placeholder="Ej.: Activos, Descartables, Kits"></label>${i0 ? `<label class="fz-sw full"><input type="checkbox" id="i-a" ${it.archivado ? 'checked' : ''}> Archivado</label>` : ''}</div><div class="fz-err" id="i-e"></div>`,
      pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="i-ok">Guardar</button>' });
    let hecho = null;
    const q = (s) => m.el.querySelector(s);
    q('#i-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
      const nombre = q('#i-n').value.trim();
      if (nombre.length < 2) { q('#i-e').textContent = 'Escribí el nombre.'; return; }
      const datos = { ...(i0 || {}), id: it.id, nombre, unidad: q('#i-u').value.trim() || 'u', minimo: Number(String(q('#i-m').value).replace(',', '.')) || null, categoria: q('#i-c').value.trim() || null, archivado: q('#i-a') ? q('#i-a').checked : false };
      try { await guardar(COL.ins, it.id, datos, { antes: i0 }); S.base.insumos = [...S.base.insumos.filter((x) => x.id !== it.id), datos]; hecho = datos; m.cerrar(); aviso('Insumo guardado'); if (!devolver) await recargar(); }
      catch (er) { q('#i-e').textContent = errorEscritura(er); }
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); res(hecho); } });
    obs.observe(document.body, { childList: true });
  });
}
function modalMovStock(tipo, itemId) {
  const id = nuevoId('st');
  const ins = S.base.insumos.filter((x) => !x.archivado);
  if (!ins.length) return aviso('Primero creá un insumo');
  const reservasMes = S.base.reservas.filter((r) => r.realizada && r.fecha <= hoy() && r.fecha >= F.sumarMeses(F.mesDe(hoy()), -1) + '-01').slice(-200).reverse();
  const m = modal({ titulo: { consumo: 'Registrar consumo', merma: 'Registrar merma o desperdicio', ajuste: 'Ajuste de inventario' }[tipo], clase: 'chico',
    sub: { consumo: 'El costo queda fijado con el promedio a esa fecha: una compra posterior a otro precio no cambia este registro.', merma: 'Productos vencidos, rotos o descartados. Resta del resultado como merma.', ajuste: 'Para corregir diferencias de conteo. Un ajuste positivo suma unidades al costo indicado.' }[tipo],
    cuerpo: `<div class="fz-form"><label class="fz-l full">Insumo<select class="fz-sel" id="s-i">${optLista(ins.map((x) => [x.id, x.nombre]), itemId || ins[0].id)}</select><span class="h" id="s-ex"></span></label>
      <label class="fz-l">Fecha<input type="date" class="fz-in" id="s-f" value="${hoy()}"></label><label class="fz-l">Cantidad${tipo === 'ajuste' ? ' (+ suma, − resta)' : ''}<input class="fz-in num" id="s-c" inputmode="decimal" value="1"></label>
      ${tipo === 'consumo' ? `<label class="fz-l full">Sesión (opcional)<select class="fz-sel" id="s-r"><option value="">— Sin sesión puntual —</option>${reservasMes.map((r) => `<option value="${esc(r.id)}">${fFecha(r.fecha)} ${esc(r.hora)} · ${esc(r.servicio || '')} · ${esc(nombrePac(r.pacienteId))}</option>`).join('')}</select></label>
      <label class="fz-l">Tratamiento<select class="fz-sel" id="s-sv">${optLista(S.base.servicios, '', '—')}</select></label><label class="fz-l">Área<select class="fz-sel" id="s-a">${optLista(S.base.config.areas, '', '—')}</select></label>` : ''}
      ${tipo === 'ajuste' ? '<label class="fz-l full">Costo total del ajuste positivo<input class="fz-in num" id="s-v" inputmode="numeric" placeholder="Solo si suma unidades"></label>' : ''}
      <label class="fz-l full">${tipo === 'consumo' ? 'Nota' : 'Motivo'}<input class="fz-in" id="s-m" maxlength="120" placeholder="${tipo === 'merma' ? 'Ej.: vencido' : ''}"></label>
      <p class="full fz-t2" id="s-costo" style="margin:8px 0 0"></p></div><div class="fz-err" id="s-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="s-ok">Registrar</button>' });
  const q = (s) => m.el.querySelector(s);
  const movs = F.movimientosStock(S.base.gastos, S.base.consumos);
  const act = () => {
    const ex = F.existencias(movs, q('#s-i').value, q('#s-f').value);
    q('#s-ex').textContent = `Existencia al ${fFecha(q('#s-f').value)}: ${ex.cantidad.toLocaleString('es-AR')} · costo promedio ${fp(Math.round(ex.unitario))}`;
    const c = Number(String(q('#s-c').value).replace(',', '.'));
    if (tipo !== 'ajuste' || c < 0) { const r = F.costoConsumo(movs, q('#s-i').value, q('#s-f').value, Math.abs(c)); q('#s-costo').innerHTML = r.error ? `<span class="fz-neg">${esc(r.error)}</span>` : `Costo a registrar: <b>${fp(r.costoTotal)}</b>`; }
    else q('#s-costo').textContent = '';
  };
  ['#s-i', '#s-f', '#s-c'].forEach((s) => q(s).addEventListener('input', act)); act();
  if (q('#s-r')) q('#s-r').onchange = () => { const r = S.base.reservas.find((x) => x.id === q('#s-r').value); if (r) { q('#s-f').value = r.fecha; if (r.servicio) q('#s-sv').value = r.servicio; act(); } };
  q('#s-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const err = (t) => { q('#s-e').textContent = t; };
    const c = Number(String(q('#s-c').value).replace(',', '.'));
    const fecha = q('#s-f').value;
    if (!F.esFecha(fecha)) return err('Fecha inválida.');
    if (!c || (tipo !== 'ajuste' && c < 0)) return err('Cantidad inválida.');
    const bl = F.validarCambioEnPeriodo({ despues: { fecha }, cierres: S.base.cierres }); if (bl) return err(bl);
    let costoTotal;
    if (tipo === 'ajuste' && c > 0) { const v = leerPesos(q('#s-v'), { cero: true }); if (v == null) return err('Indicá el costo total de las unidades que se suman (puede ser 0).'); costoTotal = v; }
    else { const r = F.costoConsumo(movs, q('#s-i').value, fecha, Math.abs(c)); if (r.error) return err(r.error); costoTotal = r.costoTotal; }
    const datos = { id, tipo, itemId: q('#s-i').value, fecha, cantidad: tipo === 'ajuste' ? c : Math.abs(c), costoTotal, motivo: q('#s-m').value.trim() || null,
      destino: tipo === 'consumo' ? { reservaId: q('#s-r').value || null, servicio: q('#s-sv').value || null, area: q('#s-a').value || null } : null };
    if (tipo === 'ajuste' && c < 0) datos.tipo = 'merma', datos.motivo = 'Ajuste de inventario: ' + (datos.motivo || 'diferencia de conteo'), datos.cantidad = Math.abs(c);
    try { await guardar(COL.st, id, datos, { accion: tipo }); m.cerrar(); aviso('Movimiento registrado'); await recargar(); } catch (er) { err(errorEscritura(er)); }
  });
}
function modalReceta(servicio) {
  const rec = (S.base.config.recetas || {})[servicio] || [];
  const ins = S.base.insumos.filter((x) => !x.archivado);
  if (!ins.length) return aviso('Primero creá los insumos');
  const fila = (x) => `<div class="fz-dist" style="grid-template-columns:1fr 100px 36px"><select class="fz-sel">${optLista(ins.map((i) => [i.id, i.nombre]), x.itemId)}</select><input class="fz-in num" inputmode="decimal" value="${esc(x.cantidad)}" aria-label="Cantidad"><button class="fz-btn" data-q aria-label="Quitar">×</button></div>`;
  const m = modal({ titulo: 'Receta: ' + esc(servicio), clase: 'chico', sub: 'Insumos y cantidad que usa una sesión.', cuerpo: `<div id="r-l">${(rec.length ? rec : [{ itemId: ins[0].id, cantidad: 1 }]).map(fila).join('')}</div><button class="fz-btn mini" id="r-mas" style="margin-top:8px">＋ Insumo</button><div class="fz-err" id="r-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="r-ok">Guardar receta</button>' });
  const l = m.el.querySelector('#r-l');
  m.el.querySelector('#r-mas').onclick = () => l.insertAdjacentHTML('beforeend', fila({ itemId: ins[0].id, cantidad: 1 }));
  l.addEventListener('click', (e) => { if (e.target.closest('[data-q]')) e.target.closest('.fz-dist').remove(); });
  m.el.querySelector('#r-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const items = [...l.children].map((f) => ({ itemId: f.querySelector('select').value, cantidad: Number(String(f.querySelector('input').value).replace(',', '.')) })).filter((x) => x.cantidad > 0);
    const recetas = { ...(S.base.config.recetas || {}) }; if (items.length) recetas[servicio] = items; else delete recetas[servicio];
    await guardarConfig({ recetas }, m, '#r-e');
  });
}
async function guardarConfig(parcial, m, errSel) {
  const antes = { ...S.base.config };
  const datos = { ...antes, ...parcial };
  delete datos.nombres;
  try { await guardar(COL.cfg, 'general', datos, { antes, accion: 'configuracion' }); if (m) m.cerrar(); aviso('Configuración guardada'); await recargar(); }
  catch (er) { if (m && errSel) m.el.querySelector(errSel).textContent = errorEscritura(er); else aviso(errorEscritura(er)); }
}
async function consumirRecetas(btn) {
  const rg = rango();
  const recetas = S.base.config.recetas || {};
  const sesiones = S.base.reservas.filter((r) => r.realizada && r.fecha >= rg.desde && r.fecha <= rg.hasta && recetas[r.servicio] && !F.periodoCerrado(F.mesDe(r.fecha), S.base.cierres)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  let movs = F.movimientosStock(S.base.gastos, S.base.consumos);
  const nuevos = [], faltan = [];
  sesiones.forEach((r) => recetas[r.servicio].forEach((x) => {
    const id = `ses_${r.id}_${x.itemId}`;
    if (S.base.consumos.some((c) => c.id === id) || nuevos.some((c) => c.id === id)) return;
    const c = F.costoConsumo(movs, x.itemId, r.fecha, x.cantidad);
    if (c.error) { faltan.push(`${fFecha(r.fecha)} ${r.servicio}`); return; }
    const mov = { id, tipo: 'consumo', itemId: x.itemId, fecha: r.fecha, cantidad: x.cantidad, costoTotal: c.costoTotal, destino: { reservaId: r.id, servicio: r.servicio }, motivo: 'Receta del servicio' };
    nuevos.push(mov); movs = F.movimientosStock(S.base.gastos, [...S.base.consumos, ...nuevos]);
  }));
  if (!nuevos.length) return aviso(faltan.length ? `No alcanza el stock para ${faltan.length} consumos` : 'No hay consumos por registrar');
  const total = nuevos.reduce((t, x) => t + x.costoTotal, 0);
  if (!(await confirmar({ titulo: `¿Registrar ${nuevos.length} consumos?`, texto: `Costo total ${fp(total)} en ${esc(rg.txt)}.${faltan.length ? ` ${faltan.length} quedan sin registrar por falta de stock.` : ''} Cada sesión se descuenta una sola vez.`, si: 'Registrar' }))) return;
  await conBoton(btn, async () => { for (const c of nuevos) { if (!(await existe(COL.st, c.id))) await guardar(COL.st, c.id, c, { accion: 'consumo' }); } aviso(`${nuevos.length} consumos registrados`); await recargar(); }).catch((e) => aviso(errorEscritura(e)));
}
function modalKitsCosto() {
  const kits = S.base.pedidosKit.filter((p) => p.entregadoFecha && p.entregadoFecha >= F.KIT_DESDE && p.estado !== 'cancelado' && !S.base.consumos.some((c) => c.id === 'kit_' + p.id && !c.anulado));
  const ins = S.base.insumos.filter((x) => !x.archivado);
  const m = modal({ titulo: 'Costo de kits entregados', clase: 'ancho', sub: 'Un único registro de costo por kit (no se duplica aunque lo intentes dos veces). Elegí el insumo del inventario o escribí el costo directo.',
    cuerpo: `<div class="fz-scroll"><table class="fz-det"><thead><tr><th>Entregado</th><th>Kit</th><th class="n">Precio</th><th>Insumo (opcional)</th><th>Costo directo</th></tr></thead><tbody>${kits.map((p) => `<tr data-k="${esc(p.id)}"><td>${fFecha(p.entregadoFecha)}${cerrado(p.entregadoFecha) ? ' 🔒' : ''}</td><td>${esc(nombrePac(p.pacienteId) || p.nombre)}<span class="fz-t2">${esc((p.productos || []).slice(0, 3).join(', '))}</span></td><td class="n">${fp(p.total)}</td><td><select class="fz-sel" data-i ${cerrado(p.entregadoFecha) ? 'disabled' : ''}>${optLista(ins.map((x) => [x.id, x.nombre]), '', 'Sin inventario')}</select></td><td><input class="fz-in num" data-c inputmode="numeric" placeholder="$" style="width:110px" ${cerrado(p.entregadoFecha) ? 'disabled' : ''}></td></tr>`).join('')}</tbody></table></div><div class="fz-err" id="k-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="k-ok">Guardar costos</button>' });
  m.el.querySelector('#k-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const movs = F.movimientosStock(S.base.gastos, S.base.consumos);
    const out = [];
    for (const tr of m.el.querySelectorAll('tr[data-k]')) {
      const p = kits.find((k) => k.id === tr.dataset.k); const itemId = tr.querySelector('[data-i]').value; const cv = tr.querySelector('[data-c]').value.trim();
      if (!itemId && !cv) continue;
      let costoTotal;
      if (itemId) { const r = F.costoConsumo(movs, itemId, p.entregadoFecha, 1); if (r.error) { m.el.querySelector('#k-e').textContent = `${nombrePac(p.pacienteId)}: ${r.error}`; return; } costoTotal = r.costoTotal; }
      else { const pr = parsearPesos(cv); if (!pr.ok || pr.vacio) { m.el.querySelector('#k-e').textContent = 'Revisá los importes.'; return; } costoTotal = pr.pesos; }
      out.push({ id: 'kit_' + p.id, tipo: 'consumo', itemId: itemId || null, fecha: p.entregadoFecha, cantidad: 1, costoTotal, destino: { kitPedidoId: p.id }, motivo: 'Costo del kit entregado' });
    }
    if (!out.length) { m.el.querySelector('#k-e').textContent = 'Completá al menos un kit.'; return; }
    try { for (const c of out) { if (!(await existe(COL.st, c.id))) await guardar(COL.st, c.id, c, { accion: 'costo_kit' }); } m.cerrar(); aviso('Costos registrados'); await recargar(); }
    catch (er) { m.el.querySelector('#k-e').textContent = errorEscritura(er); }
  });
}

// ── Rentabilidad ──────────────────────────────────────────────────────────
const DIMS = [['linea', 'Tratamiento'], ['profesional', 'Profesional'], ['box', 'Box'], ['jornada', 'Jornada'], ['area', 'Área']];
function filasRent() {
  const rg = rango();
  const b = F.balance(S.L, rg.desde, rg.hasta);
  return { b, filas: F.rentabilidad(b, S.rentDim) };
}
function vRentabilidad() {
  const rg = rango();
  const { b, filas } = filasRent();
  const sinProf = S.rentDim === 'profesional' && S.base.servicios.some((s) => !S.base.config.profesionalPorServicio[s]);
  const boxTxt = (k) => (/^b\d$/.test(k) ? 'Box ' + k.slice(1) : k);
  return `<div class="fz-bar-acc"><div class="fz-seg" role="group" aria-label="Agrupar por">${DIMS.map(([k, t]) => `<button data-a="rentDim" data-v="${k}" class="${S.rentDim === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <button class="fz-btn mini" data-a="expRent" data-f="pdf">PDF</button><button class="fz-btn mini" data-a="expRent" data-f="xlsx">Excel</button>${S.rentDim === 'profesional' ? '<button class="fz-btn mini" data-a="profServ">Profesional por servicio</button>' : ''}</div>
  ${sinProf ? '<div class="fz-adv info">Para ver la rentabilidad por profesional, indicá quién realiza cada servicio («Profesional por servicio»). Los servicios sin asignar figuran como «Sin asignar».</div>' : ''}
  <p class="fz-pie-nota" style="margin:0 0 10px">${esc(rg.txt)} · Contribución = ingreso realizado − costos variables vinculados (insumos, consumos, comisiones y mermas). Los gastos de estructura no se reparten: figuran en el balance. Las horas salen de la duración de cada turno.</p>
  <div class="fz-lista">${filas.length ? `<table class="fz-tabla cards"><thead><tr><th>${DIMS.find((d) => d[0] === S.rentDim)[1]}</th><th class="n">Sesiones</th><th class="n">Horas</th><th class="n">Ingreso</th><th class="n">Costo variable</th><th class="n">Contribución</th><th class="n">Margen</th><th class="n">Por sesión</th><th class="n">Por hora</th></tr></thead><tbody>
    ${filas.map((f) => `<tr><td data-t="${DIMS.find((d) => d[0] === S.rentDim)[1]}"><button class="fz-lnk fz-t1" data-a="detRent" data-v="${esc(f.clave)}">${esc(S.rentDim === 'box' ? boxTxt(f.clave) : f.clave)}</button></td><td data-t="Sesiones" class="n">${f.sesiones || '—'}</td><td data-t="Horas" class="n">${f.horas ? f.horas.toLocaleString('es-AR') : '—'}</td><td data-t="Ingreso" class="n">${fp(f.ingreso)}</td><td data-t="Costo variable" class="n">${fp(f.costo)}</td><td data-t="Contribución" class="n ${signo(f.contribucion)}"><b>${fp(f.contribucion)}</b></td><td data-t="Margen" class="n">${F.fmtPct(f.margenPct)}</td><td data-t="Por sesión" class="n">${f.porSesion != null ? fp(f.porSesion) : '—'}</td><td data-t="Por hora" class="n">${f.porHora != null ? fp(f.porHora) : '—'}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td class="n" data-t="Sesiones">${filas.reduce((t, f) => t + f.sesiones, 0)}</td><td class="n" data-t="Horas">${(Math.round(filas.reduce((t, f) => t + f.horas, 0) * 100) / 100).toLocaleString('es-AR')}</td><td class="n" data-t="Ingreso">${fp(b.ingresos.total)}</td><td class="n" data-t="Costo variable">${fp(b.costosVariables)}</td><td class="n" data-t="Contribución">${fp(b.contribucion)}</td><td class="n" data-t="Margen">${F.fmtPct(b.margenPct)}</td><td></td><td></td></tr></tfoot></table>` : `<div class="fz-vacio">Sin ingresos ni costos en ${esc(rg.txt)}.</div>`}</div>`;
}
function modalProfServ() {
  const map = S.base.config.profesionalPorServicio || {};
  const profs = [...new Set(Object.values(map))];
  const m = modal({ titulo: 'Profesional por servicio', clase: 'chico', sub: 'Quién realiza cada servicio. Se usa para la rentabilidad por profesional (los turnos no registran profesional).',
    cuerpo: `<datalist id="fz-pl">${profs.map((p) => `<option value="${esc(p)}">`).join('')}</datalist><div class="fz-form">${S.base.servicios.map((s, i) => `<label class="fz-l full">${esc(s)}<input class="fz-in" data-s="${i}" list="fz-pl" maxlength="60" value="${esc(map[s] || '')}"></label>`).join('')}</div><div class="fz-err" id="ps-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="ps-ok">Guardar</button>' });
  m.el.querySelector('#ps-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const nuevo = {}; m.el.querySelectorAll('[data-s]').forEach((i) => { const v = i.value.trim(); if (v) nuevo[S.base.servicios[+i.dataset.s]] = v; });
    await guardarConfig({ profesionalPorServicio: nuevo }, m, '#ps-e');
  });
}

// ── Caja y cuentas ────────────────────────────────────────────────────────
function vCaja() {
  const rg = rango();
  const b = F.balance(S.L, rg.desde, rg.hasta);
  const s = b.saldosCierre;
  const dia = F.cajaPorDia(b, { medio: S.cajaMedio || null });
  const conc = F.cajaPorConcepto(b);
  const transf = S.base.transferencias.filter((t) => t.fecha >= rg.desde && t.fecha <= rg.hasta && !t.anulado);
  const arq = S.base.arqueos.filter((a) => a.fecha >= rg.desde && a.fecha <= rg.hasta).sort((a, b2) => b2.fecha.localeCompare(a.fecha));
  const paraAcreditar = S.L.D.movimientos.filter((m) => m.fechaCobro >= rg.desde && m.fechaCobro <= rg.hasta && (m.dinero || 0) > 0 && !(m.medios?.efectivo > 0) && !m.medioDesconocido && !m.esEdicion);
  const pagos = S.base.pagosGasto.filter((p) => p.fecha >= rg.desde && p.fecha <= rg.hasta).sort((a, b2) => b2.fecha.localeCompare(a.fecha));
  const gNom = new Map(S.base.gastos.map((g) => [g.id, g]));
  return `<div class="fz-card" style="margin:0 0 14px"><h4>Saldos al ${fFecha(rg.hasta)} <span><button class="fz-btn mini" data-a="cuentas">Cuentas y saldos iniciales</button> <button class="fz-btn mini pri" data-a="transf">⇄ Transferencia interna</button> <button class="fz-btn mini" data-a="arqueo">Arqueo</button></span></h4>
    <p class="fz-ayuda">Saldo = saldo inicial cargado + cobros − pagos ± transferencias. «Medio sin consignar» reúne cobros cuyo medio no quedó registrado.</p>
    <div class="fz-saldos">${s.cuentas.map((c) => `<div class="fz-saldo" style="cursor:default"><span>${esc(c.nombre)}${c.saldoInicial != null && c.fechaSaldoInicial ? ` · desde ${fFecha(c.fechaSaldoInicial)}` : ''}</span><b class="${c.saldo < 0 ? 'fz-neg' : ''}">${fp(c.saldo)}</b></div>`).join('')}<div class="fz-saldo" style="cursor:default"><span>Pendiente de acreditación</span><b>${fp(s.pendienteAcreditacion)}</b></div></div></div>
  <div class="fz-card" style="margin:0 0 14px"><h4>Cobros por día <span><button class="fz-btn mini" data-a="expCaja" data-f="pdf">PDF</button> <button class="fz-btn mini" data-a="expCaja" data-f="xlsx">Excel</button></span></h4>
    <div class="fz-chips">${[['', 'Todos los medios'], ['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['otro', 'Otros medios'], ['sin_consignar', 'Medio sin consignar']].map(([k, t]) => `<button class="fz-f ${S.cajaMedio === k ? 'on' : ''}" data-a="cajaMedio" data-v="${k}">${t}</button>`).join('')}</div>
    <div class="fz-lista scroll"><table class="fz-tabla"><thead><tr><th>Fecha</th><th class="n">Efectivo</th><th class="n">Transferencia</th><th class="n">Otros medios</th><th class="n">Sin consignar</th><th class="n">Devoluciones</th><th class="n">Neto</th></tr></thead><tbody>
    ${dia.filas.map((f) => `<tr><td><button class="fz-lnk" data-a="detDia" data-v="${f.fecha}">${fFecha(f.fecha)}</button></td><td class="n">${fp(f.efectivo)}</td><td class="n">${fp(f.transferencia)}</td><td class="n">${fp(f.otro)}</td><td class="n">${fp(f.sinConsignar)}</td><td class="n">${fp(f.devoluciones)}</td><td class="n"><b>${fp(f.neto)}</b></td></tr>`).join('') || '<tr><td colspan="7" class="fz-vacio">Sin cobros con este filtro.</td></tr>'}
    </tbody>${dia.filas.length ? `<tfoot><tr><td>Total</td><td class="n">${fp(dia.total.efectivo)}</td><td class="n">${fp(dia.total.transferencia)}</td><td class="n">${fp(dia.total.otro)}</td><td class="n">${fp(dia.total.sinConsignar)}</td><td class="n">${fp(dia.total.devoluciones)}</td><td class="n">${fp(dia.total.neto)}</td></tr></tfoot>` : ''}</table></div></div>
  <div class="fz-grid2">
    <div class="fz-card"><h4>Cobros por concepto</h4><table class="fz-er">${conc.map((c) => `<tr><td><button class="fz-lnk" data-a="detConc" data-v="${esc(c.clave)}">${esc(c.txt)}</button> <span class="fz-t2" style="display:inline">(${c.items.length})</span></td><td class="n">${fp(c.neto)}</td></tr>`).join('')}<tr class="tot"><td>Neto</td><td class="n">${fp(conc.reduce((t, c) => t + c.neto, 0))}</td></tr></table></div>
    <div class="fz-card"><h4>Comisiones y acreditaciones</h4><p class="fz-ayuda">Para cobros por transferencia u otros medios con comisión (Mercado Pago, tarjeta, posnet): registrá la comisión y cuándo se acreditó. El ingreso queda bruto, la comisión pasa a costo y el banco recibe el neto. Una sola vez por cobro.</p>
      ${paraAcreditar.length ? `<div class="fz-scroll"><table class="fz-det"><tbody>${paraAcreditar.map((mv) => { const a = S.base.acreditaciones[mv.id]; return `<tr><td>${fFecha(mv.fechaCobro)}</td><td>${esc(nombrePac(mv.pacienteId))}</td><td class="n">${fp(mv.dinero)}</td><td>${a ? `<span class="fz-chip fz-${a.fechaAcreditacion ? 'verde' : 'amarillo'}">${a.fechaAcreditacion ? 'Acreditado ' + fFecha(a.fechaAcreditacion) : 'En tránsito'}</span><span class="fz-t2">Comisión ${fp(a.comision || 0)}</span>` : ''}</td><td><button class="fz-btn mini" data-a="acred" data-id="${esc(mv.id)}">${a ? 'Editar' : 'Comisión'}</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="fz-vacio">Sin cobros por transferencia u otros medios en el período.</div>'}</div>
  </div>
  <div class="fz-grid2">
    <div class="fz-card"><h4>Transferencias internas</h4>${transf.length ? `<div class="fz-scroll"><table class="fz-det"><tbody>${transf.map((t) => `<tr><td>${fFecha(t.fecha)}</td><td>${esc(nombreCuenta(t.desde))} → ${esc(nombreCuenta(t.hacia))}<span class="fz-t2">${esc(t.nota || '')}</span></td><td class="n">${fp(t.monto)}</td><td>${cerrado(t.fecha) ? '' : `<button class="fz-btn mini" data-a="anularTransf" data-id="${esc(t.id)}">Anular</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="fz-vacio">Sin transferencias en el período.</div>'}</div>
    <div class="fz-card"><h4>Arqueos</h4>${arq.length ? `<div class="fz-scroll"><table class="fz-det"><tbody>${arq.map((a) => `<tr><td>${fFecha(a.fecha)}</td><td>${esc(nombreCuenta(a.cuenta))}<span class="fz-t2">Esperado ${fp(a.esperado)} · contado ${fp(a.contado)}${a.explicaciones?.length ? ' · ' + a.explicaciones.map((x) => esc(x.motivo) + ' ' + fp(x.monto)).join(', ') : ''}</span></td><td class="n">${a.diferencia ? `<span class="${signo(a.diferencia)}">${fpS(a.diferencia)}</span>` : '✓'}</td><td>${a.pendiente ? `<span class="fz-chip fz-rojo">${fp(a.pendiente)} sin explicar</span>` : '<span class="fz-chip fz-verde">Cerrado</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="fz-vacio">Sin arqueos en el período.</div>'}</div>
  </div>
  <div class="fz-card"><h4>Pagos de gastos</h4>${pagos.length ? `<div class="fz-scroll"><table class="fz-det"><tbody>${pagos.map((p) => `<tr class="${p.anulado ? 'anulado' : ''}"><td>${fFecha(p.fecha)}</td><td>${esc(gNom.get(p.gastoId)?.concepto || '')}<span class="fz-t2">${esc(nombreCuenta(p.cuenta))}${p.medio ? ' · ' + esc(F.MEDIOS_PAGO[p.medio] || p.medio) : ''}${p.anulado ? ' · ANULADO: ' + esc(p.anuladoMotivo || '') : ''}</span></td><td class="n">${fp(-p.monto)}</td><td>${p.anulado || cerrado(p.fecha) ? '' : `<button class="fz-btn mini" data-a="anularPago" data-id="${esc(p.id)}">Anular</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="fz-vacio">Sin pagos de gastos en el período.</div>'}</div>`;
}
function modalCuentas() {
  const cuentas = S.base.config.cuentas;
  const fila = (c) => `<div class="fz-dist" style="grid-template-columns:1fr 130px 150px 36px" data-id="${esc(c.id || '')}"><input class="fz-in" data-n maxlength="40" value="${esc(c.nombre)}" aria-label="Nombre"><input class="fz-in num" data-s inputmode="numeric" value="${c.saldoInicial ?? ''}" placeholder="Saldo inicial" aria-label="Saldo inicial"><input type="date" class="fz-in" data-f value="${esc(c.fechaSaldoInicial || '')}" aria-label="Fecha del saldo"><button class="fz-btn" data-q aria-label="Quitar" ${['caja', 'banco', 'otros'].includes(c.id) ? 'disabled' : ''}>×</button></div>`;
  const m = modal({ titulo: 'Cuentas', clase: 'chico', sub: 'Saldo inicial real a una fecha (por ejemplo, lo contado en caja y el saldo del banco el día que empezás a usar el módulo). Los movimientos anteriores a esa fecha no se suman.',
    cuerpo: `<div id="cu-l">${cuentas.map(fila).join('')}</div><button class="fz-btn mini" id="cu-mas" style="margin-top:8px">＋ Cuenta</button><div class="fz-err" id="cu-e"></div>`, pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="cu-ok">Guardar</button>' });
  const l = m.el.querySelector('#cu-l');
  m.el.querySelector('#cu-mas').onclick = () => l.insertAdjacentHTML('beforeend', fila({ id: '', nombre: '' }));
  l.addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b && !b.disabled) b.closest('.fz-dist').remove(); });
  m.el.querySelector('#cu-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const out = [];
    for (const f of l.children) {
      const nombre = f.querySelector('[data-n]').value.trim(); if (!nombre) continue;
      const sv = f.querySelector('[data-s]').value.trim(); const sp = sv ? parsearPesos(sv.replace(/^-/, '')) : { ok: true, vacio: true };
      if (!sp.ok) { m.el.querySelector('#cu-e').textContent = `Saldo inválido en «${nombre}».`; return; }
      const id = f.dataset.id || 'cta_' + nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').slice(0, 20);
      const fecha = f.querySelector('[data-f]').value || null;
      if (!sp.vacio && !fecha) { m.el.querySelector('#cu-e').textContent = `Indicá la fecha del saldo inicial de «${nombre}».`; return; }
      const prev = cuentas.find((c) => c.id === id) || F.CUENTAS_DEFECTO.find((c) => c.id === id) || { tipo: 'otro' };
      out.push({ id, nombre, tipo: prev.tipo, saldoInicial: sp.vacio ? null : (sv.startsWith('-') ? -sp.pesos : sp.pesos), fechaSaldoInicial: fecha });
    }
    await guardarConfig({ cuentas: out }, m, '#cu-e');
  });
}
function modalTransf() {
  const id = nuevoId('tr');
  const m = modal({ titulo: 'Transferencia interna', clase: 'chico', sub: 'Dinero que pasa de una cuenta propia a otra (por ejemplo, depositar efectivo en el banco). No es ingreso ni gasto: la caja consolidada no cambia.',
    cuerpo: `<div class="fz-form"><label class="fz-l">Desde<select class="fz-sel" id="t-d">${optCuentas('caja', true)}</select></label><label class="fz-l">Hacia<select class="fz-sel" id="t-h">${optCuentas('banco', true)}</select></label><label class="fz-l">Fecha<input type="date" class="fz-in" id="t-f" value="${hoy()}"></label><label class="fz-l">Importe<input class="fz-in num" id="t-m" inputmode="numeric"></label><label class="fz-l full">Nota<input class="fz-in" id="t-n" maxlength="120"></label></div><div class="fz-err" id="t-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="t-ok">Registrar</button>' });
  const q = (s) => m.el.querySelector(s);
  q('#t-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const t = { id, fecha: q('#t-f').value, desde: q('#t-d').value, hacia: q('#t-h').value, monto: leerPesos(q('#t-m')), nota: q('#t-n').value.trim() || null };
    const v = F.validarTransferencia(t) || F.validarCambioEnPeriodo({ despues: t, cierres: S.base.cierres }); if (v) { q('#t-e').textContent = v; return; }
    if (await existe(COL.tr, id)) { q('#t-e').textContent = 'Ya registrada.'; return; }
    try { await guardar(COL.tr, id, t, { accion: 'transferencia' }); m.cerrar(); aviso('Transferencia registrada'); await recargar(); } catch (er) { q('#t-e').textContent = errorEscritura(er); }
  });
}
function modalArqueo() {
  const id = nuevoId('arq');
  const m = modal({ titulo: 'Arqueo', clase: 'chico', sub: 'Compará lo que hay realmente con lo que dice el sistema. Si hay diferencia, explicala (o queda pendiente de explicar).',
    cuerpo: `<div class="fz-form"><label class="fz-l">Cuenta<select class="fz-sel" id="a-c">${optCuentas('caja')}</select></label><label class="fz-l">Fecha<input type="date" class="fz-in" id="a-f" value="${hoy()}"></label><label class="fz-l">Contado / saldo real<input class="fz-in num" id="a-m" inputmode="numeric"></label><p class="fz-t2" id="a-esp" style="margin:30px 0 0"></p>
      <label class="fz-l full">Explicaciones<span class="h">Una por renglón: importe (con signo) y motivo, por ejemplo «-1000 vuelto mal dado».</span><textarea class="fz-ta" id="a-x"></textarea></label><p class="full" id="a-r" style="margin:8px 0 0;font-weight:700"></p></div><div class="fz-err" id="a-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="a-ok">Guardar arqueo</button>' });
  const q = (s) => m.el.querySelector(s);
  const leerX = () => q('#a-x').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const mm = l.match(/^([−-]?)\s*\$?\s*([\d.]+)\s*(.*)$/); if (!mm) return null; const p = parsearPesos(mm[2]); return p.ok && !p.vacio ? { monto: (mm[1] ? -1 : 1) * p.pesos, motivo: mm[3].trim() || 'Sin detalle' } : null; });
  const calc = () => {
    const contado = parsearPesos(q('#a-m').value);
    const xs = leerX();
    const a = F.arqueo(S.L, { cuenta: q('#a-c').value, fecha: q('#a-f').value, contado: contado.ok && !contado.vacio ? contado.pesos : 0, explicaciones: xs.filter(Boolean) });
    q('#a-esp').innerHTML = `Según el sistema: <b>${fp(a.esperado)}</b>`;
    q('#a-r').innerHTML = contado.ok && !contado.vacio ? (a.diferencia ? `Diferencia ${fpS(a.diferencia)} · ${a.pendiente ? `<span class="fz-neg">pendiente de explicar ${fp(a.pendiente)}</span>` : '<span class="fz-pos">explicada ✓</span>'}` : '<span class="fz-pos">Sin diferencia ✓</span>') : '';
    return { a, xs };
  };
  ['#a-c', '#a-f', '#a-m', '#a-x'].forEach((s) => q(s).addEventListener('input', calc)); calc();
  q('#a-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    if (leerPesos(q('#a-m'), { cero: true }) == null) { q('#a-e').textContent = 'Escribí lo contado.'; return; }
    const { a, xs } = calc();
    if (xs.some((x) => !x)) { q('#a-e').textContent = 'Revisá las explicaciones: importe y motivo por renglón.'; return; }
    try { await guardar(COL.arq, id, { id, ...a, explicaciones: xs, motivo: 'Arqueo' }, { accion: 'arqueo' }); m.cerrar(); aviso('Arqueo guardado'); await recargar(); } catch (er) { q('#a-e').textContent = errorEscritura(er); }
  });
}
function modalAcred(movId) {
  const mv = S.L.D.movimientos.find((x) => x.id === movId); if (!mv) return;
  const a0 = S.base.acreditaciones[movId] || null;
  const m = modal({ titulo: 'Comisión y acreditación', clase: 'chico', sub: `Cobro del ${fFecha(mv.fechaCobro)} · ${esc(nombrePac(mv.pacienteId))} · <b>${fp(mv.dinero)}</b> bruto.`,
    cuerpo: `<div class="fz-form"><label class="fz-l">Medio<select class="fz-sel" id="ac-m">${optMedios(a0?.medio || 'mercadopago')}</select></label><label class="fz-l">Comisión retenida<input class="fz-in num" id="ac-c" inputmode="numeric" value="${a0?.comision ?? 0}"></label>
      <label class="fz-l">Fecha de acreditación<input type="date" class="fz-in" id="ac-f" value="${esc(a0?.fechaAcreditacion || mv.fechaCobro)}"><span class="h">Vacía = todavía en tránsito</span></label><label class="fz-l">Se acredita en<select class="fz-sel" id="ac-cu">${optCuentas(a0?.cuenta || 'banco')}</select></label>
      <p class="full" id="ac-n" style="margin:8px 0 0;font-weight:700"></p></div><div class="fz-err" id="ac-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="ac-ok">Guardar</button>' });
  const q = (s) => m.el.querySelector(s);
  const net = () => { const c = parsearPesos(q('#ac-c').value); q('#ac-n').textContent = c.ok ? `Neto acreditado: ${fp(mv.dinero - (c.pesos || 0))}` : ''; };
  q('#ac-c').oninput = net; net();
  q('#ac-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const com = leerPesos(q('#ac-c'), { cero: true });
    if (com == null || com >= mv.dinero) { q('#ac-e').textContent = 'La comisión tiene que ser menor al cobro.'; return; }
    const f = q('#ac-f').value || null;
    if (f && f < mv.fechaCobro) { q('#ac-e').textContent = 'La acreditación no puede ser anterior al cobro.'; return; }
    const bl = [mv.fechaCobro, f, a0?.fechaAcreditacion].filter(Boolean).map((x) => F.mesDe(x)).find((p) => F.periodoCerrado(p, S.base.cierres));
    if (bl) { q('#ac-e').textContent = `${etiquetaPer(bl)} está cerrado.`; return; }
    const d = { id: movId, movimientoId: movId, medio: q('#ac-m').value, bruto: mv.dinero, comision: com, fechaAcreditacion: f, cuenta: q('#ac-cu').value, fecha: mv.fechaCobro };
    try { await guardar(COL.acr, movId, d, { antes: a0, accion: a0 ? 'editar' : 'acreditacion' }); m.cerrar(); aviso('Guardado'); await recargar(); } catch (er) { q('#ac-e').textContent = errorEscritura(er); }
  });
}

// ── Inversiones ───────────────────────────────────────────────────────────
function vInversiones() {
  const invs = S.base.gastos.filter((g) => g.tipo === 'inversion' && !g.anulado).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const h = hoy();
  return `<div class="fz-bar-acc"><button class="fz-btn pri" data-a="nuevoGasto" data-v="inversion">＋ Nueva inversión</button><span class="fz-t2">Aparatología y equipos: el pago sale de caja cuando se paga; al resultado entra una cuota de amortización por mes.</span></div>
  <div class="fz-lista">${invs.length ? `<table class="fz-tabla cards"><thead><tr><th>Equipo</th><th>Compra</th><th class="n">Importe</th><th class="n">Amortizado</th><th class="n">Por amortizar</th><th class="n">Cuota mensual</th><th>Avance</th><th></th></tr></thead><tbody>${invs.map((g) => {
    const items = S.L.res.filter((x) => x.rubro === 'amortizacion' && x.origen.id === g.id);
    const am = items.filter((x) => x.fecha <= h).reduce((t, x) => t + x.monto, 0);
    const pagado = S.base.pagosGasto.filter((p) => p.gastoId === g.id && !p.anulado).reduce((t, p) => t + p.monto, 0);
    const pctA = Math.round((am / g.importe) * 100);
    return `<tr><td data-t="Equipo"><span class="fz-t1">${esc(g.concepto)}</span><span class="fz-t2">${esc(g.proveedorNombre || '')}${pagado < g.importe ? ` · debe ${fp(g.importe - pagado)}` : ' · pagado'}</span></td><td data-t="Compra">${fFecha(g.fecha)}</td><td data-t="Importe" class="n">${fp(g.importe)}</td><td data-t="Amortizado" class="n">${fp(am)}</td><td data-t="Por amortizar" class="n">${fp(g.importe - am)}</td><td data-t="Cuota mensual" class="n">${fp(Math.round(g.importe / g.inversion.meses))}</td><td data-t="Avance"><div class="fz-prog"><i style="width:${pctA}%"></i></div><span class="fz-t2">${pctA}% · ${g.inversion.meses} meses desde ${etiquetaPer(g.inversion.desde || F.mesDe(g.fecha))}</span></td><td><button class="fz-btn mini" data-a="verGasto" data-id="${esc(g.id)}">Ver</button></td></tr>`;
  }).join('')}</tbody></table>` : '<div class="fz-vacio"><b>Sin inversiones cargadas.</b>Cargá la compra de un equipo como «Inversión / aparatología».</div>'}</div>`;
}

// ── Presupuesto y proyección ──────────────────────────────────────────────
function vPresupuesto() {
  const ym = S.per.tipo === 'anio' ? F.mesDe(hoy()) : S.per.ym;
  const pres = S.base.presupuestos[ym] || {};
  const b = F.balanceMes(S.L, ym);
  const cmp = F.compararPresupuesto(b, pres);
  const tp = cmp.reduce((t, x) => t + x.presupuesto, 0), tr = cmp.reduce((t, x) => t + x.real, 0);
  const pr = F.proyectar(S.L, F.sumarMeses(F.mesDe(hoy()), 1), 3, { recurrentes: F.generarRecurrencias(S.base.gastos, F.sumarMeses(F.mesDe(hoy()), 3)) });
  const max = Math.max(1, ...cmp.map((x) => Math.max(x.presupuesto, x.real)));
  return `<div class="fz-grid2">
  <div class="fz-card"><h4>Presupuesto de ${etiquetaPer(ym)} <span><button class="fz-btn mini pri" data-a="editPres" data-v="${ym}">Editar</button></span></h4>
    <p class="fz-ayuda">Gastos reales (incluye costos variables y amortización) contra lo presupuestado por categoría. La línea negra marca el presupuesto.</p>
    <div class="fz-mini-kpi"><div><b>${fp(tp)}</b><span>presupuestado</span></div><div><b>${fp(tr)}</b><span>real</span></div><div><b class="${tr > tp && tp ? 'fz-neg' : 'fz-pos'}">${tp ? fpS(tr - tp) : '—'}</b><span>desvío</span></div></div>
    ${cmp.length ? `<div class="fz-bars">${cmp.map((x) => `<button class="fz-bar" data-a="det" data-k="cat" data-v="${esc(x.categoria)}" title="${esc(x.txt)}"><span>${esc(x.txt)}</span><span class="pista doble"><i class="${x.excedido ? 'exc' : ''}" style="width:${Math.max(1, Math.round((x.real / max) * 100))}%"></i>${x.presupuesto ? `<span class="marca" style="left:${Math.round((x.presupuesto / max) * 100)}%"></span>` : ''}</span><em class="${x.excedido ? 'fz-neg' : ''}">${fp(x.real)}${x.presupuesto ? ` / ${fp(x.presupuesto)}` : ''}</em></button>`).join('')}</div>` : '<div class="fz-vacio">Sin presupuesto ni gastos en el mes.</div>'}</div>
  <div class="fz-card ancha"><h4>Proyección de los próximos 3 meses</h4><p class="fz-ayuda">${esc(pr.metodo)} Es una estimación, no un dato registrado.</p>
    <div class="fz-scroll"><table class="fz-det"><thead><tr><th>Mes</th><th class="n">Ingreso</th><th class="n">Costos var.</th><th class="n">Estructura</th><th class="n">Resultado</th><th class="n">Deuda que vence</th><th class="n">Caja estimada</th></tr></thead><tbody>${pr.meses.map((x) => `<tr><td>${etiquetaPer(x.ym)}</td><td class="n">${fp(x.ingresos)}</td><td class="n">${fp(x.costosVariables)}</td><td class="n">${fp(x.estructura + x.amortizaciones)}</td><td class="n ${signo(x.resultado)}">${fp(x.resultado)}</td><td class="n">${fp(x.deudaQueVence)}</td><td class="n">${fp(x.cajaEstimada)}</td></tr>`).join('')}</tbody></table></div></div></div>`;
}
function modalPres(ym) {
  const pres = S.base.presupuestos[ym] || S.base.presupuestos[F.sumarMeses(ym, -1)] || {};
  const m = modal({ titulo: 'Presupuesto ' + etiquetaPer(ym), clase: 'chico', sub: S.base.presupuestos[ym] ? '' : (Object.keys(pres).length ? 'Precargado con el presupuesto del mes anterior.' : 'Indicá cuánto esperás gastar por categoría.'),
    cuerpo: `<div class="fz-form">${Object.entries(F.CATEGORIAS_GASTO).map(([k, v]) => `<label class="fz-l">${esc(v.txt)}<input class="fz-in num" data-k="${k}" inputmode="numeric" value="${pres[k] || ''}"></label>`).join('')}</div><div class="fz-err" id="pr-e"></div>`,
    pie: '<button class="fz-btn" data-cerrar>Cancelar</button><button class="fz-btn pri" id="pr-ok">Guardar</button>' });
  m.el.querySelector('#pr-ok').onclick = (e) => conBoton(e.currentTarget, async () => {
    const cat = {}; let mal = false;
    m.el.querySelectorAll('[data-k]').forEach((i) => { if (!i.value.trim()) return; const v = leerPesos(i, { cero: true }); if (v == null) mal = true; else if (v) cat[i.dataset.k] = v; });
    if (mal) { m.el.querySelector('#pr-e').textContent = 'Revisá los importes marcados.'; return; }
    const antes = S.base.presupuestos[ym] ? { categorias: S.base.presupuestos[ym] } : null;
    try { await guardar(COL.pres, ym, { periodoPres: ym, categorias: cat, concepto: 'Presupuesto ' + ym }, { antes, accion: 'presupuesto' }); m.cerrar(); aviso('Presupuesto guardado'); await recargar(); } catch (er) { m.el.querySelector('#pr-e').textContent = errorEscritura(er); }
  });
}

// ── Anual y cierres ───────────────────────────────────────────────────────
function vAnual() {
  const anio = S.per.tipo === 'anio' ? S.per.anio : +S.per.ym.slice(0, 4);
  const A = F.balanceAnual(S.L, anio);
  const t = A.total;
  const h = hoy();
  const fila = (txt, f, cls = '') => `<tr class="${cls}"><td>${txt}</td>${A.meses.map((m) => `<td class="n">${f(m.b)}</td>`).join('')}<td class="n"><b>${f(t)}</b></td></tr>`;
  const prev = F.balanceAnual(S.L, anio - 1).total;
  const pq = F.porQueCambio(prev, t, { etiquetaA: `${anio - 1}`, etiquetaB: `${anio}` });
  return `<div class="fz-bar-acc"><b style="font-size:15px">Balance anual ${anio}</b><button class="fz-btn mini" data-a="expAnual" data-f="pdf">PDF</button><button class="fz-btn mini" data-a="expAnual" data-f="xlsx">Excel</button></div>
  <div class="fz-lista scroll" style="margin:0 0 14px"><table class="fz-tabla fz-anual"><thead><tr><th>Concepto</th>${A.meses.map((m) => `<th class="n">${F.etiquetaMes(m.ym).slice(0, 3)}${F.periodoCerrado(m.ym, S.base.cierres) ? ' 🔒' : ''}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>
    ${fila('Ingreso realizado', (b) => fp(b.ingresos.total))}
    ${fila('Costos variables', (b) => fp(-b.costosVariables))}
    ${fila('<b>Contribución</b>', (b) => fp(b.contribucion), 'tot')}
    ${fila('Margen', (b) => F.fmtPct(b.margenPct))}
    ${fila('Estructura', (b) => fp(-b.estructura.total))}
    ${fila('Amortización', (b) => fp(-b.amortizaciones.total))}
    ${fila('<b>Resultado</b>', (b) => `<span class="${signo(b.resultado)}">${fp(b.resultado)}</span>`, 'tot')}
    ${fila('Cobros', (b) => fp(b.caja.cobros))}
    ${fila('Pagos de gastos', (b) => fp(b.caja.pagosGastos))}
    ${fila('<b>Variación de caja</b>', (b) => fp(b.caja.variacion), 'tot')}
  </tbody></table></div>
  <div class="fz-grid2">
  <div class="fz-card"><h4>¿Por qué cambió frente a ${anio - 1}?</h4><div class="fz-pq-r">${pq.resumen.map((x) => `<p>${esc(x)}</p>`).join('')}</div>${pq.items.length ? `<ul class="fz-pq">${pq.items.slice(0, 10).map((x) => `<li class="${x.monto >= 0 ? 'mas' : 'menos'}"><span>${esc(x.txt)}</span><b class="${signo(x.monto)}">${fpS(x.monto)}</b></li>`).join('')}</ul>` : ''}</div>
  <div class="fz-card"><h4>Cierres mensuales</h4><p class="fz-ayuda">Cerrar un mes guarda una foto de sus números y bloquea cambios en gastos, pagos, inventario y transferencias de ese mes. Para corregir, se reabre con un motivo que queda en el historial.</p>
    <div class="fz-scroll"><table class="fz-det"><tbody>${A.meses.filter((m) => m.ym <= F.mesDe(h)).reverse().map((m) => { const c = S.base.cierres[m.ym]; const est = c?.estado; return `<tr><td>${etiquetaPer(m.ym)}</td><td>${est === 'cerrado' ? `<span class="fz-chip fz-verde">Cerrado</span><span class="fz-t2">${esc(quien(c.cerradoPor))} · ${fMs(c.cerradoEnMs)}</span>` : est === 'reabierto' ? `<span class="fz-chip fz-amarillo">Reabierto</span><span class="fz-t2">${esc((c.reaperturas || []).slice(-1)[0]?.motivo || '')}</span>` : '<span class="fz-chip fz-gris">Abierto</span>'}</td><td class="n">${fp(m.b.resultado)}</td><td>${est === 'cerrado' ? `<button class="fz-btn mini" data-a="reabrir" data-v="${m.ym}">Reabrir</button>` : m.ym < F.mesDe(h) ? `<button class="fz-btn mini pri" data-a="cerrar" data-v="${m.ym}">Cerrar mes</button>` : '<span class="fz-t2">en curso</span>'}</td></tr>`; }).join('')}</tbody></table></div></div></div>`;
}
async function cerrarMes(ym, btn) {
  const b = F.balanceMes(S.L, ym);
  const pend = F.generarRecurrencias(S.base.gastos, ym).filter((g) => F.mesDe(g.fecha) === ym).length;
  const conf = S.base.gastos.filter((g) => !g.anulado && g.importeAConfirmar && F.mesDe(g.fecha) === ym).length;
  if (!(await confirmar({ titulo: `¿Cerrar ${etiquetaPer(ym)}?`, texto: `Resultado ${fp(b.resultado)}, variación de caja ${fpS(b.caja.variacion)}.${pend ? ` Hay ${pend} recurrentes sin generar.` : ''}${conf ? ` ${conf} gastos tienen el importe a confirmar.` : ''} Después no se podrá modificar sin reabrirlo.`, si: 'Cerrar mes' }))) return;
  const c0 = S.base.cierres[ym] || null;
  await conBoton(btn, async () => {
    await guardar(COL.cie, ym, { ...(c0 || {}), id: ym, estado: 'cerrado', snapshot: F.instantaneaCierre(b), cerradoPor: usuario(), cerradoEnMs: Date.now(), concepto: 'Cierre ' + ym, reaperturas: c0?.reaperturas || [] }, { antes: c0, accion: 'cerrar' });
    aviso(etiquetaPer(ym) + ' cerrado'); await recargar();
  }).catch((e) => aviso(errorEscritura(e)));
}
async function reabrirMes(ym) {
  const motivo = await pedirTexto({ titulo: `Reabrir ${etiquetaPer(ym)}`, texto: 'Explicá qué hay que corregir. Queda registrado en el historial junto con la foto del cierre anterior.', si: 'Reabrir' });
  if (!motivo) return;
  const c0 = S.base.cierres[ym];
  try { await guardar(COL.cie, ym, { ...c0, estado: 'reabierto', reaperturas: [...(c0.reaperturas || []), { motivo, por: usuario(), enMs: Date.now(), snapshotAnterior: c0.snapshot }] }, { antes: c0, accion: 'reabrir', motivo }); aviso('Mes reabierto'); await recargar(); }
  catch (e) { aviso(errorEscritura(e)); }
}

// ── Historial ─────────────────────────────────────────────────────────────
async function cargarHistorial() {
  try {
    const s = await Fs().getDocs(Fs().query(Fs().collection(C.db, COL.hist), Fs().orderBy('enMs', 'desc'), Fs().limit(400)));
    S.base.historial = s.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { S.base.historial = []; S.histError = e.code || e.message; }
}
const ACC = { crear: 'Creó', editar: 'Editó', anular: 'Anuló', pago: 'Registró un pago', recurrencia: 'Generó por recurrencia', importar: 'Incorporó', consumo: 'Registró consumo', merma: 'Registró merma', ajuste: 'Ajustó inventario', costo_kit: 'Registró costo de kit', transferencia: 'Transferencia interna', arqueo: 'Arqueo', acreditacion: 'Registró acreditación', presupuesto: 'Presupuesto', cerrar: 'Cerró el mes', reabrir: 'Reabrió el mes', configuracion: 'Configuración' };
const COLTXT = { finGastos: 'Gasto', finPagosGasto: 'Pago', finProveedores: 'Proveedor', finInsumos: 'Insumo', finStock: 'Inventario', finTransferencias: 'Transferencia', finArqueos: 'Arqueo', finAcreditaciones: 'Acreditación', finRealizaciones: 'Realización', finPresupuestos: 'Presupuesto', finCierres: 'Cierre', finConfig: 'Configuración' };
function itemHist(h) {
  return `<li><b>${esc(ACC[h.accion] || h.accion)}</b> · ${esc(COLTXT[h.col] || h.col)}${h.resumen ? ': ' + esc(h.resumen) : ''}<small>${fMs(h.enMs)} · ${esc(quien(h.usuario))}${h.motivo ? ' · Motivo: ' + esc(h.motivo) : ''}</small>${(h.cambios || []).filter((c) => !['periodo', 'id'].includes(c.campo)).slice(0, 6).map((c) => `<small><code>${esc(c.campo)}</code>: ${esc(JSON.stringify(c.antes))} → ${esc(JSON.stringify(c.despues))}</small>`).join('')}</li>`;
}
function vHistorial() {
  if (!S.base.historial) { cargarHistorial().then(render); return '<div class="fz-cargando">Leyendo historial…</div>'; }
  const q = S.histQ.toLowerCase();
  const l = S.base.historial.filter((h) => !q || JSON.stringify([h.resumen, h.usuario, h.motivo, h.accion, COLTXT[h.col]]).toLowerCase().includes(q));
  return `${S.histError ? `<div class="fz-adv err">No se pudo leer el historial (${esc(S.histError)}).</div>` : ''}<div class="fz-bar-acc"><input type="search" class="fz-q" id="fz-hq" placeholder="Buscar en el historial…" value="${esc(S.histQ)}"><span class="fz-t2">Últimos ${S.base.historial.length} cambios. Nada se borra: las anulaciones y reaperturas quedan acá.</span></div>
  <div class="fz-card">${l.length ? `<ul class="fz-tl">${l.slice(0, 200).map(itemHist).join('')}</ul>` : '<div class="fz-vacio">Sin cambios registrados.</div>'}</div>`;
}

// ── Exportaciones (mismas filas y filtros que la pantalla) ────────────────
const pie = () => `Espacio Mimar T · generado ${new Date().toLocaleString('es-AR')} por ${quien(usuario())}. Datos de pacientes abreviados.`;
function pdf(titulo, subtitulo, secciones, nombre) {
  const tools = C.pdf && C.pdf(); if (!tools) return;
  const { jsPDF, runAutoTable } = tools;
  const d = new jsPDF({ orientation: secciones.some((s) => s.cab.length > 7) ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const W = d.internal.pageSize.getWidth();
  d.setFont('helvetica', 'bold'); d.setFontSize(16); d.setTextColor(32, 56, 43); d.text(titulo, 40, 46);
  d.setFont('helvetica', 'normal'); d.setFontSize(10); d.setTextColor(90, 100, 95); d.text(subtitulo, 40, 62);
  let y = 78;
  secciones.forEach((s) => {
    if (s.titulo) { d.setFont('helvetica', 'bold'); d.setFontSize(11.5); d.setTextColor(32, 56, 43); d.text(s.titulo, 40, y + 12); y += 18; }
    runAutoTable(d, { startY: y, head: [s.cab], body: s.filas, foot: s.pie ? [s.pie] : undefined, theme: 'grid', margin: { left: 40, right: 40 },
      styles: { fontSize: 8.5, cellPadding: 4, textColor: [30, 40, 35], lineColor: [222, 228, 224] }, headStyles: { fillColor: [47, 90, 71], textColor: 255, fontStyle: 'bold' }, footStyles: { fillColor: [233, 242, 236], textColor: [30, 40, 35], fontStyle: 'bold' },
      columnStyles: Object.fromEntries((s.num || []).map((i) => [i, { halign: 'right' }])), didDrawPage: () => { d.setFontSize(8); d.setTextColor(140); d.text(pie(), 40, d.internal.pageSize.getHeight() - 20); d.text(String(d.internal.getNumberOfPages()), W - 50, d.internal.pageSize.getHeight() - 20); } });
    y = (d.lastAutoTable ? d.lastAutoTable.finalY : y) + 22;
  });
  d.save(nombre + '.pdf');
}
function expGastos(f) {
  const filas = filasFiltradas(), tot = F.totalesGastos(filas);
  const fl = S.fg;
  const filtrosTxt = [fl.desde || fl.hasta ? `${fFecha(fl.desde)} a ${fFecha(fl.hasta)}` : 'Todas las fechas', fl.categoria ? catTxt(fl.categoria) : '', fl.tipo ? (F.TIPOS_GASTO[fl.tipo] || 'Recurrentes') : '', fl.estado ? ({ adeudado: 'Con saldo a pagar' }[fl.estado] || ESTADO_PAGO[fl.estado]?.[0]) : '', fl.proveedor ? S.base.proveedores.find((p) => p.id === fl.proveedor)?.nombre : '', fl.area ? 'Área ' + fl.area : '', fl.texto ? `«${fl.texto}»` : ''].filter(Boolean).join(' · ');
  const nombre = `gastos_${fl.desde || 'todo'}_${fl.hasta || ''}`.replace(/_$/, '');
  if (f === 'xlsx') return descargar(crearXlsx([{ nombre: 'Gastos', titulo: 'Gastos — Espacio Mimar T', subtitulos: ['Filtros: ' + filtrosTxt, pie()],
    columnas: [{ t: 'Fecha', tipo: 'fecha', ancho: 11 }, { t: 'Tipo', ancho: 14 }, { t: 'Categoría', ancho: 22 }, { t: 'Subcategoría', ancho: 18 }, { t: 'Concepto', ancho: 34 }, { t: 'Proveedor', ancho: 22 }, { t: 'Cantidad', tipo: 'numero', ancho: 9 }, { t: 'Costo unitario', tipo: 'pesos', ancho: 13 }, { t: 'Importe', tipo: 'pesos', ancho: 13 }, { t: 'Pagado', tipo: 'pesos', ancho: 13 }, { t: 'Pendiente', tipo: 'pesos', ancho: 13 }, { t: 'Estado', ancho: 12 }, { t: 'Vence', tipo: 'fecha', ancho: 11 }, { t: 'Medio de pago', ancho: 14 }, { t: 'Cuenta', ancho: 14 }, { t: 'Áreas', ancho: 26 }, { t: 'Comprobante', ancho: 18 }, { t: 'Responsable', ancho: 14 }, { t: 'Observaciones', ancho: 30 }],
    filas: filas.map((g) => [g.fecha, F.TIPOS_GASTO[g.tipo], catTxt(g.categoria), g.subcategoria || '', g.concepto, g.proveedorNombre || '', g.cantidad ?? '', g.costoUnitario ?? '', g.importe, g.pagado, Math.max(0, g.pendiente), ESTADO_PAGO[g.estadoPago][0], g.vence || '', F.MEDIOS_PAGO[g.medioPago] || '', g.cuenta ? nombreCuenta(g.cuenta) : '', (g.distribucion || []).map((d) => `${d.area} ${d.pct}%`).join(' / '), [g.comprobante?.tipo, g.comprobante?.numero].filter(Boolean).join(' '), g.responsable || '', g.observaciones || '']),
    total: ['Total', '', '', '', `${tot.cantidad} gastos`, '', '', '', tot.importe, tot.pagado, tot.pendiente] }]), nombre + '.xlsx');
  pdf('Gastos', filtrosTxt, [{ cab: ['Fecha', 'Concepto', 'Categoría', 'Proveedor', 'Importe', 'Pagado', 'Pendiente', 'Estado'], num: [4, 5, 6], filas: filas.map((g) => [fFecha(g.fecha), g.concepto, catTxt(g.categoria), g.proveedorNombre || '', fp(g.importe), fp(g.pagado), fp(Math.max(0, g.pendiente)), ESTADO_PAGO[g.estadoPago][0]]), pie: ['Total', `${tot.cantidad} gastos`, '', '', fp(tot.importe), fp(tot.pagado), fp(tot.pendiente), ''] }], nombre);
}
function seccionesBalance(b, rg, a, ra) {
  const pq = F.porQueCambio(a, b, { etiquetaA: ra.txt, etiquetaB: rg.txt });
  return [
    { titulo: 'Estado de resultados', cab: ['Concepto', 'Importe', '% ingreso'], num: [1, 2], filas: [['Ingreso por trabajo realizado', b.ingresos.total, 100], ['Costo directo', -b.directos.total, F.pct(b.directos.total, b.ingresos.total)], ['Comisiones de medios de pago', -b.comisiones.total, F.pct(b.comisiones.total, b.ingresos.total)], ['Mermas', -b.mermas.total, F.pct(b.mermas.total, b.ingresos.total)], ['Margen de contribución', b.contribucion, b.margenPct], ['Gastos de estructura', -b.estructura.total, F.pct(b.estructura.total, b.ingresos.total)], ['Amortización', -b.amortizaciones.total, F.pct(b.amortizaciones.total, b.ingresos.total)], ['Resultado', b.resultado, b.resultadoPct]] },
    { titulo: 'Caja', cab: ['Concepto', 'Importe', ''], num: [1], filas: [['Cobros netos', b.caja.cobros, ''], ['Aplicaciones sin dinero', b.caja.aplicacionesSinDinero, ''], ['Pagos de gastos', b.caja.pagosGastos, ''], ['Variación de caja', b.caja.variacion, '']] },
    { titulo: 'De la ganancia a la caja', cab: ['Concepto', 'Importe', ''], num: [1], filas: b.puente.map((p) => [p.txt, p.monto, '']) },
    { titulo: `Saldos al ${fFecha(rg.hasta)}`, cab: ['Concepto', 'Importe', ''], num: [1], filas: [['Te deben', b.saldosCierre.porCobrar, ''], ['Deuda con proveedores', b.saldosCierre.deudaProveedores, ''], ['  de la cual vencida', b.saldosCierre.deudaVencida, ''], ['Anticipos pendientes de aplicar', b.saldosCierre.anticipos, ''], ['Saldo a favor y vouchers', b.saldosCierre.credito + b.saldosCierre.vouchers, ''], ['Pendiente de acreditación', b.saldosCierre.pendienteAcreditacion, ''], ['Inventario', b.saldosCierre.stockValor, ''], ['Equipos por amortizar', b.saldosCierre.inversionesValor, ''], ['Dinero en cuentas', b.saldosCierre.cajaTotal, '']] },
    { titulo: 'Gastos por categoría', cab: ['Categoría', 'Importe', ''], num: [1], filas: b.gastosPorCategoria.map((c) => [catTxt(c.clave), c.total, '']) },
    { titulo: `¿Por qué cambió la ganancia? (vs ${ra.txt})`, cab: ['Explicación', 'Importe', ''], num: [1], filas: [...pq.resumen.map((t) => [t, '', '']), ...pq.items.map((x) => [x.txt, x.monto, ''])] },
  ];
}
function expBalance(f) {
  const rg = rango(), ra = rangoAnterior();
  const b = F.balance(S.L, rg.desde, rg.hasta), a = F.balance(S.L, ra.desde, ra.hasta);
  const sec = seccionesBalance(b, rg, a, ra);
  const nombre = 'balance_' + (S.per.tipo === 'anio' ? S.per.anio : S.per.ym);
  if (f === 'xlsx') {
    const movs = [...b.ingresos.items.map((x) => ['Ingreso', x]), ...[...b.directos.items, ...b.comisiones.items, ...b.mermas.items].map((x) => ['Costo variable', x]), ...b.estructura.items.map((x) => ['Estructura', x]), ...b.amortizaciones.items.map((x) => ['Amortización', x])].sort((p, q) => p[1].fecha.localeCompare(q[1].fecha));
    return descargar(crearXlsx([
      ...sec.map((s, i) => ({ nombre: ['Resultados', 'Caja', 'Puente', 'Saldos', 'Categorías', 'Variaciones'][i], titulo: `${s.titulo} — ${rg.txt}`, subtitulos: [pie()], columnas: [{ t: s.cab[0], ancho: 70 }, { t: s.cab[1], tipo: 'pesos', ancho: 16 }, { t: s.cab[2], tipo: i === 0 ? 'pct' : 'texto', ancho: 11 }], filas: s.filas.map((r) => [r[0], r[1] === '' ? '' : r[1], r[2] === '' || r[2] == null ? '' : r[2]]) })),
      { nombre: 'Movimientos', titulo: `Movimientos del resultado — ${rg.txt}`, subtitulos: [pie()], columnas: [{ t: 'Fecha', tipo: 'fecha', ancho: 11 }, { t: 'Rubro', ancho: 14 }, { t: 'Concepto', ancho: 36 }, { t: 'Paciente / proveedor', ancho: 22 }, { t: 'Tratamiento', ancho: 22 }, { t: 'Box', ancho: 8 }, { t: 'Área', ancho: 18 }, { t: 'Origen', ancho: 18 }, { t: 'Importe', tipo: 'pesos', ancho: 13 }],
        filas: movs.map(([r, x]) => [x.fecha, r, x.concepto || '', x.pacienteId ? F.abreviarNombre(nombrePac(x.pacienteId)) : x.proveedor || '', x.servicio || x.linea || '', x.box || '', x.area || '', x.origen?.col || '', r === 'Ingreso' ? x.monto : -x.monto]) },
      { nombre: 'Caja', titulo: `Movimientos de caja — ${rg.txt}`, subtitulos: [pie()], columnas: [{ t: 'Fecha', tipo: 'fecha', ancho: 11 }, { t: 'Cuenta', ancho: 18 }, { t: 'Tipo', ancho: 14 }, { t: 'Concepto', ancho: 36 }, { t: 'Paciente / proveedor', ancho: 22 }, { t: 'Importe', tipo: 'pesos', ancho: 13 }],
        filas: b.caja.items.map((x) => [x.fecha, nombreCuenta(x.cuenta), x.tipo, x.concepto || '', x.pacienteId ? F.abreviarNombre(nombrePac(x.pacienteId)) : x.proveedor || '', x.monto]), total: ['Variación', '', '', '', '', b.caja.variacion] },
    ]), nombre + '.xlsx');
  }
  pdf('Balance · ' + rg.txt, `Del ${fFecha(rg.desde)} al ${fFecha(rg.hasta)} · comparado con ${ra.txt}`, sec.map((s) => ({ ...s, filas: s.filas.map((r) => [r[0], typeof r[1] === 'number' ? fp(r[1]) : r[1], typeof r[2] === 'number' ? F.fmtPct(r[2]) : r[2] || '']) })), nombre);
}
function expRent(f) {
  const rg = rango(); const { b, filas } = filasRent();
  const dim = DIMS.find((d) => d[0] === S.rentDim)[1];
  const nombre = `rentabilidad_${S.rentDim}_${S.per.tipo === 'anio' ? S.per.anio : S.per.ym}`;
  if (f === 'xlsx') return descargar(crearXlsx([{ nombre: 'Rentabilidad', titulo: `Rentabilidad por ${dim.toLowerCase()} — ${rg.txt}`, subtitulos: [pie()], columnas: [{ t: dim, ancho: 30 }, { t: 'Sesiones', tipo: 'numero', ancho: 10 }, { t: 'Horas', tipo: 'numero', ancho: 9 }, { t: 'Ingreso', tipo: 'pesos', ancho: 14 }, { t: 'Costo variable', tipo: 'pesos', ancho: 14 }, { t: 'Contribución', tipo: 'pesos', ancho: 14 }, { t: 'Margen', tipo: 'pct', ancho: 9 }, { t: 'Por sesión', tipo: 'pesos', ancho: 13 }, { t: 'Por hora', tipo: 'pesos', ancho: 13 }],
    filas: filas.map((x) => [x.clave, x.sesiones, x.horas, x.ingreso, x.costo, x.contribucion, x.margenPct ?? '', x.porSesion ?? '', x.porHora ?? '']), total: ['Total', '', '', b.ingresos.total, b.costosVariables, b.contribucion] }]), nombre + '.xlsx');
  pdf(`Rentabilidad por ${dim.toLowerCase()}`, rg.txt, [{ cab: [dim, 'Sesiones', 'Horas', 'Ingreso', 'Costo var.', 'Contribución', 'Margen', 'Por sesión', 'Por hora'], num: [1, 2, 3, 4, 5, 6, 7, 8], filas: filas.map((x) => [x.clave, x.sesiones, x.horas, fp(x.ingreso), fp(x.costo), fp(x.contribucion), F.fmtPct(x.margenPct), x.porSesion != null ? fp(x.porSesion) : '—', x.porHora != null ? fp(x.porHora) : '—']), pie: ['Total', '', '', fp(b.ingresos.total), fp(b.costosVariables), fp(b.contribucion), F.fmtPct(b.margenPct), '', ''] }], nombre);
}
function expCaja(f) {
  const rg = rango(); const b = F.balance(S.L, rg.desde, rg.hasta);
  const dia = F.cajaPorDia(b, { medio: S.cajaMedio || null });
  const medioTxt = { '': 'Todos los medios', efectivo: 'Efectivo', transferencia: 'Transferencia', otro: 'Otros medios', sin_consignar: 'Medio sin consignar' }[S.cajaMedio || ''];
  const nombre = `caja_${S.per.tipo === 'anio' ? S.per.anio : S.per.ym}${S.cajaMedio ? '_' + S.cajaMedio : ''}`;
  const cab = ['Fecha', 'Efectivo', 'Transferencia', 'Otros medios', 'Sin consignar', 'Devoluciones', 'Neto'];
  const fila = (x) => [x.efectivo, x.transferencia, x.otro, x.sinConsignar, x.devoluciones, x.neto];
  if (f === 'xlsx') return descargar(crearXlsx([{ nombre: 'Caja por día', titulo: `Cobros por día — ${rg.txt}`, subtitulos: ['Filtro: ' + medioTxt, pie()], columnas: cab.map((t, i) => ({ t, tipo: i ? 'pesos' : 'fecha', ancho: i ? 15 : 11 })), filas: dia.filas.map((x) => [x.fecha, ...fila(x)]), total: ['Total', ...fila(dia.total)] },
    { nombre: 'Detalle', titulo: `Detalle de cobros — ${medioTxt}`, subtitulos: [pie()], columnas: [{ t: 'Fecha', tipo: 'fecha', ancho: 11 }, { t: 'Paciente', ancho: 20 }, { t: 'Concepto', ancho: 30 }, { t: 'Medio', ancho: 18 }, { t: 'Importe', tipo: 'pesos', ancho: 13 }], filas: dia.filas.flatMap((x) => x.items.map((i) => [i.fecha, i.pacienteId ? F.abreviarNombre(nombrePac(i.pacienteId)) : '', i.concepto || '', i.cuenta === 'sin_consignar' ? 'Sin consignar' : i.medio || '', i.monto])), total: ['Total', '', '', '', dia.total.neto] }]), nombre + '.xlsx');
  pdf('Cobros por día · ' + rg.txt, medioTxt, [{ cab, num: [1, 2, 3, 4, 5, 6], filas: dia.filas.map((x) => [fFecha(x.fecha), ...fila(x).map(fp)]), pie: ['Total', ...fila(dia.total).map(fp)] }], nombre);
}
function expAnual(f) {
  const anio = S.per.tipo === 'anio' ? S.per.anio : +S.per.ym.slice(0, 4);
  const A = F.balanceAnual(S.L, anio);
  const filasDef = [['Ingreso realizado', (b) => b.ingresos.total], ['Costos variables', (b) => -b.costosVariables], ['Contribución', (b) => b.contribucion], ['Estructura', (b) => -b.estructura.total], ['Amortización', (b) => -b.amortizaciones.total], ['Resultado', (b) => b.resultado], ['Cobros', (b) => b.caja.cobros], ['Pagos de gastos', (b) => b.caja.pagosGastos], ['Variación de caja', (b) => b.caja.variacion]];
  const cab = ['Concepto', ...A.meses.map((m) => F.etiquetaMes(m.ym).slice(0, 3)), 'Total'];
  const filas = filasDef.map(([t, fn]) => [t, ...A.meses.map((m) => fn(m.b)), fn(A.total)]);
  if (f === 'xlsx') return descargar(crearXlsx([{ nombre: 'Balance ' + anio, titulo: `Balance anual ${anio} — Espacio Mimar T`, subtitulos: [pie()], columnas: cab.map((t, i) => ({ t, tipo: i ? 'pesos' : 'texto', ancho: i ? 13 : 22 })), filas }]), `balance_anual_${anio}.xlsx`);
  pdf(`Balance anual ${anio}`, 'Resultado (trabajo realizado) y caja (dinero cobrado y pagado) por mes', [{ cab, num: cab.map((_, i) => i).slice(1), filas: filas.map((r) => [r[0], ...r.slice(1).map(fp)]) }], `balance_anual_${anio}`);
}

// ── Eventos ───────────────────────────────────────────────────────────────
function onClick(e) {
  const t = e.target.closest('[data-a]'); if (!t || !raiz()) return;
  const a = t.dataset.a, v = t.dataset.v, id = t.dataset.id;
  const acciones = {
    reintentar: () => abrirGastos(), actualizar: () => recargar().then(() => aviso('Actualizado')).catch((er) => aviso(er.message)),
    tab: () => { S.tab = v; S.pagina = 0; render(); window.scrollTo?.({ top: raiz().offsetTop - 70, behavior: 'smooth' }); },
    tipoPer: () => { S.per.tipo = v; if (v === 'anio' && !S.per.anio) S.per.anio = +S.per.ym.slice(0, 4); S.fg.desde = S.fg.hasta = ''; render(); },
    per: () => { const d = +t.dataset.d; if (S.per.tipo === 'anio') S.per.anio += d; else S.per.ym = F.sumarMeses(S.per.ym, d); S.fg.desde = S.fg.hasta = ''; S.pagina = 0; render(); },
    nuevoGasto: () => modalGasto(null, { tipo: v }), verGasto: () => { document.querySelectorAll('.fz-modal-bg').forEach((x) => x.remove()); modalGasto(id); }, pagar: () => modalPago(id),
    det: () => detalle(t.dataset.k, v), pendReal: () => modalPendReal(),
    pagosPac: () => C.abrirPagos && C.abrirPagos(id),
    generarRec: () => generarRecurrentes(t), importarLegacy: () => modalImportarLegacy(),
    limpiarFg: () => { S.fg = { desde: '', hasta: '', categoria: '', tipo: '', estado: '', proveedor: '', area: '', texto: '' }; render(); },
    pag: () => { S.pagina = Math.max(0, S.pagina + +t.dataset.d); render(); },
    expGastos: () => expGastos(t.dataset.f), expBalance: () => expBalance(t.dataset.f), expRent: () => expRent(t.dataset.f), expCaja: () => expCaja(t.dataset.f), expAnual: () => expAnual(t.dataset.f),
    nuevoProv: () => modalProveedor(null), editProv: () => modalProveedor(id), verProvGastos: () => { S.fg = { desde: '', hasta: '', categoria: '', tipo: '', estado: '', proveedor: id, area: '', texto: '' }; S.fg.desde = '2000-01-01'; S.tab = 'gastos'; render(); },
    nuevoInsumo: () => modalInsumo(null), editInsumo: () => modalInsumo(id), movStock: () => modalMovStock(v, id), invVer: () => { S.invVer = v; render(); },
    compraStock: () => modalGasto(null, { tipo: 'compra_stock' }), editReceta: () => modalReceta(v), consumoRecetas: () => consumirRecetas(t), kitsCosto: () => modalKitsCosto(),
    anularStock: () => anularDoc(COL.st, S.base.consumos.find((x) => x.id === id), 'el movimiento de inventario'),
    rentDim: () => { S.rentDim = v; render(); }, detRent: () => { const { filas } = filasRent(); const f = filas.find((x) => x.clave === v); if (f) modalDetalle(`${v} · ${rango().txt}`, [...f.itemsIngreso, ...f.itemsCosto.map((x) => ({ ...x, monto: -x.monto }))], { sub: `Contribución ${fp(f.contribucion)}` }); },
    profServ: () => modalProfServ(),
    cajaMedio: () => { S.cajaMedio = v; render(); }, cuentas: () => modalCuentas(), transf: () => modalTransf(), arqueo: () => modalArqueo(), acred: () => modalAcred(id),
    detDia: () => { const rg = rango(); const b = F.balance(S.L, rg.desde, rg.hasta); const d = F.cajaPorDia(b, { medio: S.cajaMedio || null }).filas.find((x) => x.fecha === v); if (d) modalDetalle(`Cobros del ${fFecha(v)}`, d.items, { conCuenta: true }); },
    detConc: () => { const rg = rango(); const b = F.balance(S.L, rg.desde, rg.hasta); const c = F.cajaPorConcepto(b).find((x) => x.clave === v); if (c) modalDetalle(`${c.txt} · ${rg.txt}`, c.items, { conCuenta: true }); },
    anularTransf: () => anularDoc(COL.tr, S.base.transferencias.find((x) => x.id === id), 'la transferencia'),
    anularPago: () => anularDoc(COL.pg, S.base.pagosGasto.find((x) => x.id === id), 'el pago'),
    verComp: () => { const w = window.open('about:blank', '_blank'); C.verArchivo(v).then((u) => { if (w) { w.opener = null; w.location.href = u; } else window.location.href = u; }).catch((er) => { if (w) w.close(); aviso('No se pudo abrir el comprobante (' + (er.code || er.message) + ')'); }); },
    editPres: () => modalPres(v), cerrar: () => cerrarMes(v, t), reabrir: () => reabrirMes(v),
  };
  if (acciones[a]) { e.preventDefault(); acciones[a](); }
}
async function anularDoc(col, d, txt) {
  if (!d) return;
  if (cerrado(d.fecha)) return aviso('El período está cerrado');
  const motivo = await pedirTexto({ titulo: `Anular ${txt}`, texto: 'Deja de contar en el balance y la caja, pero queda registrado en el historial.', si: 'Anular' });
  if (!motivo) return;
  try { await guardar(col, d.id, { ...d, anulado: true, anuladoMotivo: motivo }, { antes: d, accion: 'anular', motivo }); aviso('Anulado'); await recargar(); } catch (e) { aviso(errorEscritura(e)); }
}
function onInput(e) {
  const t = e.target;
  if (t.dataset && t.dataset.fg != null) {
    S.fg[t.dataset.fg] = t.value; S.pagina = 0;
    if (t.dataset.fg === 'texto') { clearTimeout(S._tq); S._tq = setTimeout(() => { const pos = t.selectionStart; render(); const n = $('#fz-root [data-fg="texto"]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } }, 250); }
    else render();
    return;
  }
  if (t.dataset && t.dataset.a === 'mes') { S.per.ym = t.value; S.fg.desde = S.fg.hasta = ''; render(); }
  if (t.dataset && t.dataset.a === 'anio') { S.per.anio = +t.value; S.fg.desde = S.fg.hasta = ''; render(); }
  if (t.id === 'fz-hq') { S.histQ = t.value; clearTimeout(S._th); S._th = setTimeout(() => { render(); const n = $('#fz-hq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); }
}

export function initGastos(ctx) {
  C = ctx;
  asegurarCss();
  document.addEventListener('click', (e) => { if (e.target.closest('#fz-root') || e.target.closest('.fz-modal-bg')) onClick(e); });
  document.addEventListener('change', (e) => { if (e.target.closest('#fz-root') && !e.target.closest('.fz-modal-bg') && (e.target.tagName === 'SELECT' || e.target.type === 'date')) onInput(e); });
  document.addEventListener('input', (e) => { if (e.target.closest('#fz-root') && (e.target.type === 'search' || e.target.id === 'fz-hq')) onInput(e); });
  window.fzAbrir = abrirGastos;
}
