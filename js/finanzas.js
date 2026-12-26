// Gastos, rentabilidad y balance — lógica pura (sin DOM ni Firestore).
// Se prueba sola: tests/finanzas/run-tests.mjs.
//
// Principios:
//  • Un solo libro: cada importe sale de un registro original (gasto, pago
//    de gasto, consumo de stock, cobro de Pagos, acuerdo, kit) y conserva su
//    origen para poder abrirlo. Nada se copia: no hay forma de contar dos
//    veces al cambiar de mes o de año.
//  • Caja (lo cobrado y pagado) y resultado (lo ganado) son cuentas
//    distintas, y el «puente» explica la diferencia entre las dos.
//  • Pesos argentinos enteros. Los repartos usan resto mayor: las partes
//    suman exactamente el total.
import { formatearPesos, nombreMes, sumarMeses, rangoMeses, CATEGORIAS_COBRO } from './pagos-cuentas.js';

export { formatearPesos, nombreMes, sumarMeses, rangoMeses };
export const KIT_DESDE = '2026-12-01'; // mismo corte que Pagos para los cobros de kits

// ── Catálogos ─────────────────────────────────────────────────────────────
export const CATEGORIAS_GASTO = {
  insumos: { txt: 'Insumos y descartables', directo: true, subs: ['Cremas y activos', 'Descartables', 'Productos para kits', 'Otros insumos'] },
  personal: { txt: 'Personal y honorarios', subs: ['Sueldos', 'Honorarios profesionales', 'Comisiones a profesionales', 'Cargas sociales'] },
  alquiler: { txt: 'Alquiler y expensas', subs: ['Alquiler', 'Expensas'] },
  servicios: { txt: 'Servicios del local', subs: ['Luz', 'Agua', 'Gas', 'Internet y teléfono'] },
  aparatologia: { txt: 'Aparatología y mantenimiento', subs: ['Mantenimiento', 'Repuestos', 'Service técnico', 'Compra de equipo'] },
  marketing: { txt: 'Publicidad y marketing', subs: ['Redes sociales', 'Diseño e imprenta', 'Promociones'] },
  impuestos: { txt: 'Impuestos y tasas', subs: ['Monotributo / Ingresos Brutos', 'Tasas municipales', 'Otros impuestos'] },
  financieros: { txt: 'Comisiones y gastos bancarios', directo: true, subs: ['Comisión de medio de pago', 'Mantenimiento de cuenta', 'Intereses'] },
  limpieza: { txt: 'Limpieza y lavandería', subs: ['Productos de limpieza', 'Lavandería'] },
  capacitacion: { txt: 'Capacitación', subs: ['Cursos', 'Congresos'] },
  software: { txt: 'Software y suscripciones', subs: ['Sistemas', 'Suscripciones'] },
  otros: { txt: 'Otros gastos', subs: ['Varios'] },
};
export const TIPOS_GASTO = { fijo: 'Fijo', variable: 'Variable', inversion: 'Inversión / aparatología', compra_stock: 'Compra para inventario' };
export const MEDIOS_PAGO = { efectivo: 'Efectivo', transferencia: 'Transferencia', debito: 'Tarjeta de débito', credito: 'Tarjeta de crédito', mercadopago: 'Mercado Pago', otro: 'Otro' };
export const AREAS_DEFECTO = ['General', 'Tratamientos faciales', 'Tratamientos corporales', 'Depilación', 'Kits', 'Jornadas', 'Aparatología'];
export const CUENTAS_DEFECTO = [
  { id: 'caja', nombre: 'Caja (efectivo)', tipo: 'efectivo' },
  { id: 'banco', nombre: 'Banco', tipo: 'banco' },
  { id: 'otros', nombre: 'Otros medios', tipo: 'otro' },
];
export const CUENTA_SIN_CONSIGNAR = { id: 'sin_consignar', nombre: 'Medio sin consignar', tipo: 'virtual' };
export const CUENTA_POR_MEDIO = { efectivo: 'caja', transferencia: 'banco', otro: 'otros', debito: 'banco', credito: 'banco', mercadopago: 'otros' };
export const RUBROS = {
  ingreso: 'Ingreso por trabajo realizado', directo: 'Costo directo', comision: 'Comisiones de medios de pago', merma: 'Mermas y desperdicios',
  estructura: 'Gastos de estructura', amortizacion: 'Amortización de equipos',
};
export const RUBROS_VARIABLES = ['directo', 'comision', 'merma'];

// ── Fechas e importes ─────────────────────────────────────────────────────
export const esFecha = (f) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(f || ''));
export const esPeriodo = (ym) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || ''));
export const mesDe = (f) => String(f || '').slice(0, 7);
export function finDeMes(ym) { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)); return ym + '-' + String(d.getUTCDate()).padStart(2, '0'); }
export const etiquetaMes = (ym) => { const n = nombreMes(ym, { conAnio: false }); return n ? n[0].toUpperCase() + n.slice(1) : ym; };
const ent = (n) => Number.isSafeInteger(n);
const pos = (n) => ent(n) && n > 0;
const suma = (arr, f = (x) => x) => arr.reduce((t, x) => t + (f(x) || 0), 0);
export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
export function fechaDeMs(ms) {
  if (!ms) return '';
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export const msDe = (v) => (v == null ? null : typeof v === 'number' ? v : typeof v.toMillis === 'function' ? v.toMillis() : typeof v.seconds === 'number' ? v.seconds * 1000 : (Number.isNaN(Date.parse(v)) ? null : Date.parse(v)));

// Reparte un total entero en partes proporcionales que suman exactamente.
export function repartir(total, pesos) {
  const t = pesos.reduce((a, b) => a + b, 0);
  if (!t) return pesos.map(() => 0);
  const exactos = pesos.map((p) => (total * p) / t);
  const base = exactos.map((x) => Math.floor(x));
  let resto = total - base.reduce((a, b) => a + b, 0);
  exactos.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (resto > 0) { base[i]++; resto--; } });
  return base;
}
export function distribuir(importe, distribucion) {
  const d = (distribucion && distribucion.length ? distribucion : [{ area: 'General', pct: 100 }]);
  const montos = repartir(importe, d.map((x) => x.pct));
  return d.map((x, i) => ({ area: x.area, pct: x.pct, monto: montos[i] }));
}

// Nombre para exportaciones: nunca DNI ni teléfono, y el apellido abreviado.
export function abreviarNombre(nombre) {
  const p = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  return p.length === 1 ? p[0] : `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`;
}

// ── Validaciones ──────────────────────────────────────────────────────────
export function validarGasto(g) {
  if (!esFecha(g.fecha)) return 'Indicá la fecha del gasto.';
  if (!TIPOS_GASTO[g.tipo]) return 'Elegí el tipo de gasto.';
  if (!CATEGORIAS_GASTO[g.categoria]) return 'Elegí la categoría.';
  if (!String(g.concepto || '').trim()) return 'Escribí el concepto.';
  if (!pos(g.importe)) return 'El importe tiene que ser un número entero de pesos mayor a cero.';
  if (g.cantidad != null && g.cantidad !== '') {
    if (!(Number(g.cantidad) > 0)) return 'La cantidad tiene que ser mayor a cero.';
    if (g.costoUnitario != null && g.costoUnitario !== '' && Math.round(Number(g.cantidad) * Number(g.costoUnitario)) !== g.importe)
      return `Cantidad × costo unitario da ${formatearPesos(Math.round(Number(g.cantidad) * Number(g.costoUnitario)))}, distinto del importe (${formatearPesos(g.importe)}).`;
  }
  const dist = g.distribucion || [];
  if (dist.length) {
    const areas = new Set();
    for (const x of dist) {
      if (!String(x.area || '').trim()) return 'Cada parte del reparto necesita un área.';
      if (areas.has(x.area)) return `El área «${x.area}» aparece dos veces en el reparto.`;
      areas.add(x.area);
      if (!(Number(x.pct) > 0 && Number(x.pct) <= 100)) return 'Cada porcentaje del reparto va de 0 a 100.';
    }
    const t = Math.round(suma(dist, (x) => Number(x.pct)) * 100) / 100;
    if (t !== 100) return `El reparto entre áreas suma ${t.toLocaleString('es-AR')} %: tiene que sumar exactamente 100 %.`;
  }
  if (g.cuotas && g.cuotas.length) {
    if (g.cuotas.some((c) => !pos(c.monto) || (c.vence && !esFecha(c.vence)))) return 'Revisá las cuotas: importe y vencimiento.';
    if (suma(g.cuotas, (c) => c.monto) !== g.importe) return `Las cuotas suman ${formatearPesos(suma(g.cuotas, (c) => c.monto))} y el gasto es de ${formatearPesos(g.importe)}.`;
  }
  if (g.vence && !esFecha(g.vence)) return 'El vencimiento no es una fecha válida.';
  if (g.tipo === 'inversion' && !(ent(Number(g.inversion?.meses)) && g.inversion.meses >= 1 && g.inversion.meses <= 120)) return 'Indicá en cuántos meses se amortiza el equipo (1 a 120).';
  if (g.tipo === 'compra_stock' && !(g.stock && g.stock.itemId && Number(g.stock.cantidad) > 0)) return 'Elegí el insumo del inventario y la cantidad comprada.';
  if (g.recurrencia && g.recurrencia.cadaMeses != null && !(ent(Number(g.recurrencia.cadaMeses)) && g.recurrencia.cadaMeses >= 1 && g.recurrencia.cadaMeses <= 12)) return 'La recurrencia va de 1 a 12 meses.';
  return null;
}
export function validarPagoGasto(p, gasto, pagosPrevios = []) {
  if (!esFecha(p.fecha)) return 'Indicá la fecha del pago.';
  if (!pos(p.monto)) return 'El pago tiene que ser un número entero de pesos mayor a cero.';
  if (!p.cuenta) return 'Elegí de qué cuenta sale el dinero.';
  const previos = suma(pagosPrevios.filter((x) => x.gastoId === gasto.id && !x.anulado && x.id !== p.id), (x) => x.monto);
  if (previos + p.monto > gasto.importe) return `Con este pago se pagaría ${formatearPesos(previos + p.monto)} de un gasto de ${formatearPesos(gasto.importe)}. Queda por pagar ${formatearPesos(gasto.importe - previos)}.`;
  return null;
}
export function validarTransferencia(t) {
  if (!esFecha(t.fecha)) return 'Indicá la fecha.';
  if (!pos(t.monto)) return 'Indicá el importe transferido.';
  if (!t.desde || !t.hacia) return 'Elegí las dos cuentas.';
  if (t.desde === t.hacia) return 'La cuenta de origen y la de destino tienen que ser distintas.';
  return null;
}

// ── Recurrencias: una instancia por mes, nunca duplicada ──────────────────
export const idRecurrencia = (origenId, ym) => `${origenId}__${ym}`;
export function generarRecurrencias(gastos, hastaYm) {
  const nuevos = [];
  const existe = (origen, ym) => gastos.some((x) => x.id === idRecurrencia(origen.id, ym) || ((x.recurrencia?.origenId === origen.id || x.id === origen.id) && mesDe(x.fecha) === ym));
  gastos.forEach((g) => {
    if (g.anulado || !g.recurrencia || g.recurrencia.origenId || g.recurrencia.activa === false) return;
    const cada = Number(g.recurrencia.cadaMeses) || 1;
    const tope = [hastaYm, g.recurrencia.hasta].filter(Boolean).sort()[0];
    const dia = Number(g.fecha.slice(8, 10));
    for (let ym = sumarMeses(mesDe(g.fecha), cada), n = 0; ym <= tope && n < 60; ym = sumarMeses(ym, cada), n++) {
      if (existe(g, ym)) continue;
      const fd = finDeMes(ym);
      const fecha = `${ym}-${String(Math.min(dia, Number(fd.slice(8, 10)))).padStart(2, '0')}`;
      nuevos.push({
        id: idRecurrencia(g.id, ym), tipo: g.tipo, fecha, periodo: ym, categoria: g.categoria, subcategoria: g.subcategoria || null,
        concepto: g.concepto, proveedorId: g.proveedorId || null, proveedorNombre: g.proveedorNombre || null, importe: g.importe,
        cantidad: null, costoUnitario: null, distribucion: g.distribucion || [], directo: !!g.directo, vinculo: g.vinculo || null,
        vence: g.vence ? `${ym}-${String(Math.min(Number(g.vence.slice(8, 10)), Number(fd.slice(8, 10)))).padStart(2, '0')}` : null,
        cuotas: [], comprobante: null, responsable: g.responsable || null, observaciones: 'Generado automáticamente por la recurrencia. Confirmá el importe con la factura.',
        recurrencia: { origenId: g.id }, importeAConfirmar: true, anulado: false,
      });
    }
  });
  return nuevos;
}

// ── Inventario: costo promedio fijado en cada movimiento ──────────────────
// movs: compras (de gastos compra_stock) y consumos/mermas/ajustes guardados.
export function movimientosStock(gastos, consumos) {
  const out = [];
  gastos.filter((g) => !g.anulado && g.tipo === 'compra_stock' && g.stock).forEach((g) => out.push({ id: 'compra_' + g.id, tipo: 'compra', itemId: g.stock.itemId, fecha: g.fecha, cantidad: Number(g.stock.cantidad), costoTotal: g.importe, gastoId: g.id, concepto: g.concepto }));
  consumos.filter((c) => !c.anulado).forEach((c) => out.push({ ...c, cantidad: Number(c.cantidad), costoTotal: Number(c.costoTotal) || 0 }));
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === 'compra' ? -1 : 0) - (b.tipo === 'compra' ? -1 : 0) || String(a.id).localeCompare(String(b.id)));
}
export function existencias(movs, itemId, hasta = '9999-12-31') {
  let cantidad = 0, valor = 0;
  movs.filter((m) => m.itemId === itemId && m.fecha <= hasta).forEach((m) => {
    if (m.tipo === 'compra' || (m.tipo === 'ajuste' && m.cantidad > 0)) { cantidad += m.cantidad; valor += m.costoTotal; }
    else { cantidad -= Math.abs(m.cantidad); valor -= Math.abs(m.costoTotal); }
  });
  return { cantidad: Math.round(cantidad * 1000) / 1000, valor: Math.round(valor), unitario: cantidad > 0 ? valor / cantidad : 0 };
}
// Costo a fijar para un consumo nuevo (no cambia aunque después se compre más caro).
export function costoConsumo(movs, itemId, fecha, cantidad) {
  const ex = existencias(movs, itemId, fecha);
  if (!(cantidad > 0)) return { error: 'La cantidad tiene que ser mayor a cero.' };
  if (cantidad > ex.cantidad + 1e-9) return { error: `Hay ${ex.cantidad.toLocaleString('es-AR')} en stock a esa fecha: no alcanza para ${cantidad.toLocaleString('es-AR')}.` };
  const costo = Math.abs(cantidad - ex.cantidad) < 1e-9 ? ex.valor : Math.round(ex.unitario * cantidad);
  return { costoTotal: costo, unitario: ex.unitario };
}

// ── Ingreso por trabajo realizado (desde los acuerdos de Pagos) ───────────
// Cada realización: { contrato, pacienteId, fecha, monto, categoria, concepto, criterio, reservaId }
const NO_SESION_CATS = ['maquillaje', 'jornada', 'jornada_doctora', 'bronceado', 'otros'];
export function realizaciones({ acuerdos = [], movimientos = [], reservas = [], pedidosKit = [], manual = {}, prestacionesLegacy = [], hoy = '9999-12-31' }) {
  const out = [], pendientes = [];
  const resPorPac = new Map();
  reservas.filter((r) => r.activa !== false && r.realizada && r.cuentaSesion !== false).forEach((r) => { const k = String(r.pacienteId || ''); if (!resPorPac.has(k)) resPorPac.set(k, []); resPorPac.get(k).push(r); });
  resPorPac.forEach((l) => l.sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || ''))));
  const primerCobro = (aid) => movimientos.filter((m) => m.fechaCobro && (m.aplicaciones || []).some((x) => x.acuerdoId === aid && x.monto > 0)).map((m) => m.fechaCobro).sort()[0] || null;
  const kits = new Map(pedidosKit.map((p) => [p.id, p]));
  acuerdos.filter((a) => a.estado !== 'anulado').forEach((a) => {
    const cat = CATEGORIAS_COBRO[a.categoria] ? a.categoria : 'tratamiento';
    const base = { contrato: 'ac:' + a.id, acuerdoId: a.id, pacienteId: a.pacienteId, categoria: cat, concepto: a.concepto || '' };
    const cargos = a.cargos || [];
    cargos.filter((c) => c.tipo === 'sesion').forEach((c) => {
      const f = c.vence || a.fechaInicio || '';
      if (!esFecha(f)) { pendientes.push({ ...base, monto: c.monto, motivo: 'Sesión sin fecha' }); return; }
      if (f > hoy) return;
      out.push({ ...base, cargoId: c.id, fecha: f, monto: c.monto, criterio: 'Sesión cargada en Pagos (se reconoce el día de la sesión)' });
    });
    cargos.filter((c) => c.tipo === 'mes').forEach((c) => {
      const f = c.periodo + '-01';
      if (f > hoy) return;
      out.push({ ...base, cargoId: c.id, fecha: f, monto: c.monto, mesCompleto: c.periodo, criterio: 'Plan mensual (se reconoce en su mes)' });
    });
    const totales = cargos.filter((c) => c.tipo === 'total' || c.tipo === 'cuota');
    if (!totales.length) return;
    const total = suma(totales, (c) => c.monto);
    const m = manual[a.id];
    if (m && (m.eventos || m.fecha)) {
      const ev = m.eventos && m.eventos.length ? m.eventos : [{ fecha: m.fecha, pct: 100 }];
      const montos = repartir(total, ev.map((e) => e.pct || 100));
      ev.forEach((e, i) => { if (esFecha(e.fecha) && e.fecha <= hoy) out.push({ ...base, fecha: e.fecha, monto: montos[i], criterio: 'Fecha de realización indicada a mano' }); });
      return;
    }
    if (a.kitPedidoId) {
      const p = kits.get(a.kitPedidoId);
      const f = p && p.entregadoFecha;
      if (f && f <= hoy && p.estado !== 'cancelado') out.push({ ...base, fecha: f, monto: total, kitPedidoId: a.kitPedidoId, criterio: 'Kit: se reconoce al entregarlo' });
      else pendientes.push({ ...base, monto: total, motivo: p && p.estado === 'cancelado' ? 'Kit cancelado' : 'Kit todavía no entregado (lo cobrado es un anticipo)' });
      return;
    }
    if (NO_SESION_CATS.includes(cat)) {
      const f = primerCobro(a.id) || a.fechaInicio;
      if (esFecha(f) && f <= hoy) out.push({ ...base, fecha: f, monto: total, criterio: `${CATEGORIAS_COBRO[cat]}: se reconoce el día del servicio` });
      else pendientes.push({ ...base, monto: total, motivo: 'Sin fecha del servicio' });
      return;
    }
    const n = (Number(a.sesionesFaciales) || 0) + (Number(a.sesionesCorporales) || 0) || Number(a.sesiones) || 0;
    if (n > 0) {
      const desde = a.fechaInicio || '0000-00-00';
      const hechas = (resPorPac.get(String(a.pacienteId)) || []).filter((r) => r.fecha >= desde && r.fecha <= hoy).slice(0, n);
      const montos = repartir(total, Array(n).fill(1));
      hechas.forEach((r, i) => out.push({ ...base, fecha: r.fecha, monto: montos[i], reservaId: r.id, criterio: `Plan de ${n} sesiones: se reconoce cada sesión realizada` }));
      if (hechas.length < n) pendientes.push({ ...base, monto: suma(montos.slice(hechas.length)), motivo: `Faltan ${n - hechas.length} de ${n} sesiones por realizar` });
      return;
    }
    pendientes.push({ ...base, monto: total, motivo: 'Falta indicar cuándo se realiza el tratamiento' });
  });
  // Sistema anterior («Precio y pagos»): la prestación se reconoce el día del turno.
  // Si esa sesión ya tiene su cargo en Pagos, manda Pagos (nunca las dos).
  const yaEnPagos = new Set(out.map((x) => `${x.pacienteId}|${x.fecha}`));
  const resUsadas = new Set(out.map((x) => x.reservaId).filter(Boolean));
  prestacionesLegacy.filter((p) => !p.anulada && !p.sinCargo && p.precioPesos > 0 && esFecha(p.fecha) && p.fecha <= hoy && !yaEnPagos.has(`${p.pacienteId}|${p.fecha}`) && !resUsadas.has(p.reservaId)).forEach((p) => out.push({
    contrato: 'pr:' + p.reservaId, pacienteId: p.pacienteId, categoria: 'tratamiento', concepto: p.servicio || 'Sesión', fecha: p.fecha, monto: p.precioPesos, reservaId: p.reservaId, criterio: 'Precio y pagos (sistema anterior)',
  }));
  // Kit entregado que nunca pasó por Pagos: se reconoce por su total.
  const conAcuerdo = new Set(acuerdos.filter((a) => a.kitPedidoId && a.estado !== 'anulado').map((a) => a.kitPedidoId));
  pedidosKit.filter((p) => !conAcuerdo.has(p.id) && p.estado !== 'cancelado' && p.entregadoFecha && p.entregadoFecha >= KIT_DESDE && p.entregadoFecha <= hoy && p.total > 0).forEach((p) => out.push({
    contrato: 'kit:' + p.id, pacienteId: p.pacienteId || null, categoria: 'kit', concepto: 'Kit · ' + (p.productos || []).slice(0, 3).join(', '), fecha: p.entregadoFecha, monto: p.total, kitPedidoId: p.id, criterio: 'Kit entregado sin cuenta en Pagos',
  }));
  return { lista: out, pendientes };
}

// ── Libro: resultado y caja, con su origen ────────────────────────────────
// Re-importar o vincular dos veces no duplica: un registro por id.
export function unicos(lista) { const m = new Map(); lista.forEach((x) => { if (x && x.id != null && !m.has(x.id)) m.set(x.id, x); else if (x && x.id == null) m.set(Symbol(), x); }); return [...m.values()]; }
export function libro(D) {
  const cfg = D.config || {};
  const cuentaPorMedio = { ...CUENTA_POR_MEDIO, ...(cfg.cuentaPorMedio || {}) };
  const res = [], caja = [];
    const movimientos = unicos(D.movimientos || []);
  D = { ...D, movimientos, gastos: unicos(D.gastos || []), pagosGasto: unicos(D.pagosGasto || []), consumos: unicos(D.consumos || []), transferencias: unicos(D.transferencias || []), pagosLegacy: unicos(D.pagosLegacy || []) };
  const gastos = D.gastos.filter((g) => !g.anulado);
  const pagosG = D.pagosGasto.filter((p) => !p.anulado);
  const consumos = D.consumos.filter((c) => !c.anulado);
  const reservas = D.reservas || [];
  const resPorId = new Map(reservas.map((r) => [r.id, r]));
  const resPorPacDia = new Map();
  reservas.filter((r) => r.activa !== false && r.realizada).forEach((r) => { const k = `${r.pacienteId}|${r.fecha}`; if (!resPorPacDia.has(k)) resPorPacDia.set(k, []); resPorPacDia.get(k).push(r); });
  const resPorPacMes = new Map();
  reservas.filter((r) => r.activa !== false && r.realizada && r.cuentaSesion !== false).forEach((r) => { const k = `${r.pacienteId}|${mesDe(r.fecha)}`; if (!resPorPacMes.has(k)) resPorPacMes.set(k, []); resPorPacMes.get(k).push(r); });
  const dim = (r) => (r ? { servicio: r.servicio || null, box: r.box || null, profesional: r.profesional || null, horas: (Number(r.duracionMin) || 60) / 60, reservaId: r.id, fechaTurno: r.fecha } : {});

  // Ingresos
  const R = realizaciones({ acuerdos: D.acuerdos, movimientos, reservas, pedidosKit: D.pedidosKit, manual: D.realizacionesManual, prestacionesLegacy: D.prestacionesLegacy, hoy: D.hoy });
  R.lista.forEach((x, i) => {
    const linea = x.categoria === 'tratamiento' ? null : CATEGORIAS_COBRO[x.categoria];
    const jornada = x.categoria === 'jornada' || x.categoria === 'jornada_doctora' ? (x.concepto.split('·').pop() || '').trim() || CATEGORIAS_COBRO[x.categoria] : null;
    let partes = [{ monto: x.monto, r: x.reservaId ? resPorId.get(x.reservaId) : null }];
    if (!x.reservaId && !x.kitPedidoId) {
      const delDia = x.mesCompleto ? resPorPacMes.get(`${x.pacienteId}|${x.mesCompleto}`) : resPorPacDia.get(`${x.pacienteId}|${x.fecha}`);
      if (delDia && delDia.length) { const ms = repartir(x.monto, delDia.map(() => 1)); partes = delDia.map((r, j) => ({ monto: ms[j], r })); }
    }
    partes.forEach((pt, j) => {
      const d = dim(pt.r);
      res.push({ id: `ing_${i}_${j}`, fecha: x.fecha, rubro: 'ingreso', monto: pt.monto, linea: d.servicio || linea || x.concepto || 'Tratamientos', categoria: x.categoria, concepto: x.concepto, criterio: x.criterio,
        servicio: d.servicio || null, box: d.box || null, profesional: d.profesional || null, jornada, horas: pt.r ? d.horas * (pt.monto / x.monto || 0) : 0, sesion: pt.r ? 1 : 0, reservaId: d.reservaId || null,
        pacienteId: x.pacienteId, origen: { col: x.contrato.startsWith('ac:') ? 'cuentasAcuerdos' : x.contrato.startsWith('kit:') ? 'pedidosKit' : 'prestaciones', id: x.contrato.slice(x.contrato.indexOf(':') + 1) } });
    });
  });

  // Cobros (misma regla que la caja de Pagos) + acreditaciones con comisión
  const acr = D.acreditaciones || {};
  const cobros = [...movimientos, ...(D.pagosLegacy || [])];
  // Pagos de kits todavía no sincronizados con Pagos (nunca dos veces).
  const ids = new Set(movimientos.map((m) => m.id));
  (D.pedidosKit || []).forEach((p) => (p.pagos || []).forEach((x, i) => {
    const id = 'kitpago_' + p.id + '_' + i;
    const monto = Math.round(Number(x.monto) || 0);
    if (!ids.has(id) && monto > 0 && esFecha(x.fecha) && x.fecha >= KIT_DESDE) cobros.push({ id, tipo: 'cobro', fechaCobro: x.fecha, dinero: monto, medios: { efectivo: 0, transferencia: 0, otro: monto }, medioDesconocido: true, categoria: 'kit', kitPedidoId: p.id, aplicaciones: [], aCredito: 0, contratoKit: 'kit:' + p.id, concepto: 'Pago de kit (aún no sincronizado en Pagos)' });
  }));
  cobros.forEach((m) => {
    const f = m.fechaCobro, d = m.dinero || 0;
    if (!esFecha(f) || !d) return;
    const a = acr[m.id];
    const base = { fecha: f, tipo: d < 0 ? 'devolucion' : m.tipo === 'venta_voucher' ? 'venta_voucher' : 'cobro', origen: { col: m.tipo === 'agenda' ? 'pagos' : m.contratoKit ? 'pedidosKit' : 'cuentasMovimientos', id: m.contratoKit ? m.kitPedidoId : m.id }, categoria: m.categoria || 'tratamiento', concepto: m.concepto || (m.tipo === 'agenda' ? 'Turno de la agenda' : CATEGORIAS_COBRO[m.categoria] || 'Cobro'), pacienteId: m.pacienteId || null, movimientoId: m.id };
    if (a && d > 0) {
      caja.push({ ...base, cuenta: 'transito', monto: d, transito: true, medio: a.medio || 'otro' });
      if (a.comision > 0) {
        res.push({ id: 'com_' + m.id, fecha: f, rubro: 'comision', monto: a.comision, linea: 'Comisiones', categoria: 'financieros', concepto: `Comisión ${MEDIOS_PAGO[a.medio] || a.medio || ''}`.trim(), origen: { col: 'finAcreditaciones', id: m.id } });
        caja.push({ ...base, cuenta: 'transito', monto: -a.comision, transito: true, tipo: 'comision', concepto: 'Comisión retenida por el medio de pago' });
      }
      if (esFecha(a.fechaAcreditacion)) {
        caja.push({ ...base, fecha: a.fechaAcreditacion, cuenta: 'transito', monto: -(d - (a.comision || 0)), transito: true, tipo: 'acreditacion' });
        caja.push({ ...base, fecha: a.fechaAcreditacion, cuenta: a.cuenta || 'banco', monto: d - (a.comision || 0), tipo: 'acreditacion', concepto: 'Acreditación neta de comisión' });
      }
      return;
    }
    const md = m.medios || {};
    const partes = m.medioDesconocido ? [['sin_consignar', d]] : [['caja', md.efectivo || 0], [cuentaPorMedio.transferencia, md.transferencia || 0], [m.medioOtro ? cuentaPorMedio[m.medioOtro] || 'otros' : 'otros', md.otro || 0]];
    const resto = d - suma(partes, (p) => p[1]);
    if (resto) partes.push(['sin_consignar', resto]);
    partes.filter(([, x]) => x).forEach(([c, x]) => caja.push({ ...base, esEdicion: !!m.esEdicion, cuenta: c, monto: x, medio: c === 'caja' ? 'efectivo' : c === 'sin_consignar' ? 'sin_consignar' : c === cuentaPorMedio.transferencia ? 'transferencia' : 'otro', sinConsignar: c === 'sin_consignar' }));
  });

  // Gastos devengados
  gastos.forEach((g) => {
    const dis = distribuir(g.importe, g.distribucion);
    const v = g.vinculo || {};
    const comun = { categoria: g.categoria, subcategoria: g.subcategoria || null, concepto: g.concepto, proveedor: g.proveedorNombre || null, origen: { col: 'finGastos', id: g.id }, servicio: v.servicio || null, box: v.box || null, profesional: v.profesional || null, jornada: v.jornada || null };
    if (g.tipo === 'compra_stock') return;
    if (g.tipo === 'inversion') {
      const n = Number(g.inversion.meses);
      const desde = g.inversion.desde && esPeriodo(g.inversion.desde) ? g.inversion.desde : mesDe(g.fecha);
      const cuotas = repartir(g.importe, Array(n).fill(1));
      cuotas.forEach((monto, i) => { const ym = sumarMeses(desde, i); res.push({ ...comun, id: `amo_${g.id}_${i}`, fecha: ym + '-01', rubro: 'amortizacion', monto, linea: CATEGORIAS_GASTO[g.categoria]?.txt, area: dis.length === 1 ? dis[0].area : 'Varias', detalle: `Cuota ${i + 1} de ${n}` }); });
      return;
    }
    dis.forEach((x, i) => res.push({ ...comun, id: `gas_${g.id}_${i}`, fecha: g.fecha, rubro: g.directo ? 'directo' : 'estructura', monto: x.monto, area: x.area, pctArea: x.pct, linea: v.servicio || CATEGORIAS_GASTO[g.categoria]?.txt }));
  });
  // Consumos de stock y mermas (costo fijado al registrarlos)
  const items = new Map((D.insumos || []).map((x) => [x.id, x]));
  consumos.forEach((c) => {
    if (c.tipo === 'ajuste' && Number(c.cantidad) > 0) return;
    const d = c.destino || {};
    const r = d.reservaId ? resPorId.get(d.reservaId) : null;
    res.push({ id: 'con_' + c.id, fecha: c.fecha, rubro: c.tipo === 'merma' ? 'merma' : 'directo', monto: Math.abs(Number(c.costoTotal) || 0), categoria: 'insumos', concepto: `${c.tipo === 'merma' ? 'Merma' : 'Consumo'}: ${items.get(c.itemId)?.nombre || c.itemId} × ${Math.abs(c.cantidad)}`,
      servicio: d.servicio || r?.servicio || null, box: d.box || r?.box || null, profesional: d.profesional || r?.profesional || null, jornada: d.jornada || null, kitPedidoId: d.kitPedidoId || null,
      linea: d.servicio || r?.servicio || (d.kitPedidoId ? CATEGORIAS_COBRO.kit : 'Insumos sin asignar'), area: d.area || null, motivo: c.motivo || null, origen: { col: 'finStock', id: c.id } });
  });
  // Pagos de gastos
  const gastoPorId = new Map((D.gastos || []).map((g) => [g.id, g]));
  pagosG.forEach((p) => { const g = gastoPorId.get(p.gastoId); caja.push({ fecha: p.fecha, cuenta: p.cuenta, monto: -p.monto, tipo: 'pago_gasto', medio: p.medio || null, categoria: g?.categoria || null, concepto: g ? g.concepto : 'Pago de gasto', proveedor: g?.proveedorNombre || null, origen: { col: 'finPagosGasto', id: p.id }, gastoId: p.gastoId }); });
  // Transferencias internas (efecto consolidado cero)
  (D.transferencias || []).filter((t) => !t.anulado).forEach((t) => {
    caja.push({ fecha: t.fecha, cuenta: t.desde, monto: -t.monto, tipo: 'transferencia', concepto: 'Transferencia interna', origen: { col: 'finTransferencias', id: t.id } });
    caja.push({ fecha: t.fecha, cuenta: t.hacia, monto: t.monto, tipo: 'transferencia', concepto: 'Transferencia interna', origen: { col: 'finTransferencias', id: t.id } });
  });
  return { res, caja, realizaciones: R, D };
}

// ── Saldos a una fecha (lo que me deben, lo que debo, anticipos…) ─────────
export function saldosAl(L, fecha) {
  const D = L.D;
  const contratos = new Map();
  const c = (k) => { if (!contratos.has(k)) contratos.set(k, { realizado: 0, aplicado: 0, items: [] }); return contratos.get(k); };
  L.realizaciones.lista.forEach((x) => { if (x.fecha <= fecha) { c(x.contrato).realizado += x.monto; c(x.contrato).items.push(x); } });
  let credito = 0, vouchers = 0;
  (D.movimientos || []).forEach((m) => {
    const f = m.fechaCobro || '';
    if (f > fecha) return;
    (m.aplicaciones || []).forEach((a) => { c('ac:' + a.acuerdoId).aplicado += a.monto; });
    credito += (m.aCredito || 0) - (m.creditoUsado || 0);
    if (m.tipo === 'venta_voucher' || m.tipo === 'devolucion_voucher') vouchers += m.dinero || 0;
    else if (m.tipo === 'reversion' && (m.tipoOriginal === 'venta_voucher' || m.tipoOriginal === 'devolucion_voucher')) vouchers += m.dinero || 0;
    else vouchers -= m.voucher ? m.voucher.monto || 0 : 0;
  });
  (D.pagosLegacy || []).forEach((p) => { if ((p.fechaCobro || '') > fecha) return; if (p.prestacionId) c('pr:' + p.prestacionId).aplicado += p.dinero; else credito += p.dinero; });
  const conAcuerdo = new Set((D.acuerdos || []).filter((a) => a.kitPedidoId && a.estado !== 'anulado').map((a) => a.kitPedidoId));
  const idsMov = new Set((D.movimientos || []).map((m) => m.id));
  (D.pedidosKit || []).forEach((p) => {
    if (conAcuerdo.has(p.id)) return;
    (p.pagos || []).forEach((x, i) => { if (!idsMov.has('kitpago_' + p.id + '_' + i) && esFecha(x.fecha) && x.fecha >= KIT_DESDE && x.fecha <= fecha) c('kit:' + p.id).aplicado += Math.round(Number(x.monto) || 0); });
  });
  let porCobrar = 0, anticipos = 0;
  const porCobrarItems = [], anticipoItems = [];
  contratos.forEach((v, k) => {
    const d = v.realizado - v.aplicado;
    if (d > 0) { porCobrar += d; porCobrarItems.push({ contrato: k, monto: d, realizado: v.realizado, aplicado: v.aplicado }); }
    else if (d < 0) { anticipos -= d; anticipoItems.push({ contrato: k, monto: -d, realizado: v.realizado, aplicado: v.aplicado }); }
  });
  // Deuda con proveedores (incluye compras de stock e inversiones)
  const pagos = (D.pagosGasto || []).filter((p) => !p.anulado && p.fecha <= fecha);
  const deudaItems = [];
  (D.gastos || []).filter((g) => !g.anulado && g.fecha <= fecha).forEach((g) => {
    const pagado = suma(pagos.filter((p) => p.gastoId === g.id), (p) => p.monto);
    const debe = g.importe - pagado;
    if (debe > 0) {
      const vencido = (g.cuotas && g.cuotas.length) ? Math.max(0, suma(g.cuotas.filter((q) => q.vence && q.vence <= fecha), (q) => q.monto) - pagado) : (g.vence && g.vence <= fecha ? debe : 0);
      deudaItems.push({ gastoId: g.id, concepto: g.concepto, proveedor: g.proveedorNombre || '', monto: debe, pagado, importe: g.importe, vence: g.vence || (g.cuotas || []).find((q) => q.vence)?.vence || null, vencido });
    }
  });
  // Pendiente de acreditación
  const pendAcr = [];
  Object.entries(D.acreditaciones || {}).forEach(([op, a]) => {
    const m = (D.movimientos || []).find((x) => x.id === op);
    if (!m || !m.fechaCobro || m.fechaCobro > fecha) return;
    if (!esFecha(a.fechaAcreditacion) || a.fechaAcreditacion > fecha) pendAcr.push({ movimientoId: op, monto: (m.dinero || 0) - (a.comision || 0), fechaCobro: m.fechaCobro, esperada: a.fechaAcreditacion || null });
  });
  // Inventario e inversiones
  const movs = movimientosStock(D.gastos || [], D.consumos || []);
  const stock = (D.insumos || []).map((it) => ({ itemId: it.id, nombre: it.nombre, unidad: it.unidad || 'u', ...existencias(movs, it.id, fecha) }));
  const amortizado = suma(L.res.filter((x) => x.rubro === 'amortizacion' && x.fecha <= fecha), (x) => x.monto);
  const invertido = suma((D.gastos || []).filter((g) => !g.anulado && g.tipo === 'inversion' && g.fecha <= fecha), (g) => g.importe);
  // Cuentas
  const cuentas = cuentasDe(D);
  const porCuenta = cuentas.map((ct) => {
    const ini = ct.saldoInicial && (!ct.fechaSaldoInicial || ct.fechaSaldoInicial <= fecha) ? ct.saldoInicial : 0;
    const desde = ct.fechaSaldoInicial || '0000-00-00';
    const mov = suma(L.caja.filter((x) => x.cuenta === ct.id && x.fecha <= fecha && x.fecha >= desde), (x) => x.monto);
    return { ...ct, saldo: ini + mov };
  });
  return {
    fecha, porCobrar, porCobrarItems, anticipos, anticipoItems, credito, vouchers,
    deudaProveedores: suma(deudaItems, (x) => x.monto), deudaVencida: suma(deudaItems, (x) => x.vencido), deudaItems,
    pendienteAcreditacion: suma(pendAcr, (x) => x.monto), pendienteAcreditacionItems: pendAcr,
    stockValor: suma(stock, (x) => x.valor), stock, inversionesValor: invertido - amortizado,
    cuentas: porCuenta, cajaTotal: suma(porCuenta.filter((x) => x.id !== 'transito'), (x) => x.saldo),
    // Lo cobrado por adelantado: aplicado sin realizar + saldo a favor + vouchers sin usar
    cobradoPorAdelantado: anticipos + credito + vouchers,
  };
}
export function cuentasDe(D) {
  const base = (D.cuentas && D.cuentas.length ? D.cuentas : CUENTAS_DEFECTO).filter((c) => !c.anulada);
  const out = [...base];
  if (!out.some((c) => c.id === 'sin_consignar')) out.push(CUENTA_SIN_CONSIGNAR);
  return out;
}

// ── Balance de un rango (mes, año o fechas) ───────────────────────────────
export function balance(L, desde, hasta) {
  const enR = (f) => f >= desde && f <= hasta;
  const res = L.res.filter((x) => enR(x.fecha));
  const caja = L.caja.filter((x) => enR(x.fecha));
  const por = (r) => res.filter((x) => x.rubro === r);
  const ingresos = por('ingreso'), directos = por('directo'), comisiones = por('comision'), mermas = por('merma'), estructura = por('estructura'), amort = por('amortizacion');
  const I = suma(ingresos, (x) => x.monto);
  const CV = suma([...directos, ...comisiones, ...mermas], (x) => x.monto);
  const contribucion = I - CV;
  const E = suma(estructura, (x) => x.monto), A = suma(amort, (x) => x.monto);
  const resultado = contribucion - E - A;
  const real = caja.filter((x) => x.cuenta !== 'transito');
  const cobros = caja.filter((x) => (x.tipo === 'cobro' || x.tipo === 'venta_voucher' || x.tipo === 'devolucion') && (x.cuenta !== 'transito' || x.transito) && x.tipo !== 'acreditacion' && !(x.transito && x.monto < 0));
  const cobrosNetos = suma(cobros, (x) => x.monto);
  const pagosGastos = caja.filter((x) => x.tipo === 'pago_gasto');
  const variacionCaja = suma(real, (x) => x.monto);
  const ini = saldosAl(L, diaAnterior(desde)), fin = saldosAl(L, hasta);
  // Operaciones de cobro y aplicaciones sin dinero (igual que Pagos)
  const movs = (L.D.movimientos || []).filter((m) => esFecha(m.fechaCobro) && enR(m.fechaCobro));
  const sinDinero = suma(movs.filter((m) => m.tipo !== 'venta_voucher'), (m) => (m.voucher ? Math.max(0, m.voucher.monto || 0) : 0) + Math.max(0, m.creditoUsado || 0));
  const operacionesCobro = movs.filter((m) => (m.dinero || 0) > 0 && !m.esEdicion).length + (L.D.pagosLegacy || []).filter((p) => esFecha(p.fechaCobro) && enR(p.fechaCobro) && p.dinero > 0).length;
  // Puente entre resultado y caja
  const d = (k) => fin[k] - ini[k];
  const puente = [
    { k: 'resultado', txt: 'Resultado del período', monto: resultado },
    { k: 'adelantado', txt: 'Cobrado por adelantado (anticipos, saldos a favor y vouchers sin usar)', monto: d('cobradoPorAdelantado') },
    { k: 'porCobrar', txt: 'Trabajo realizado todavía sin cobrar', monto: -d('porCobrar') },
    { k: 'deuda', txt: 'Gastos devengados todavía sin pagar (deuda con proveedores)', monto: d('deudaProveedores') },
    { k: 'acreditacion', txt: 'Cobros pendientes de acreditación', monto: -d('pendienteAcreditacion') },
    { k: 'stock', txt: 'Compras que siguen en el inventario', monto: -d('stockValor') },
    { k: 'inversiones', txt: 'Equipos pagados que se amortizan en otros meses', monto: -d('inversionesValor') },
  ];
  const explicado = suma(puente, (x) => x.monto);
  puente.push({ k: 'sinExplicar', txt: 'Diferencia sin explicar', monto: variacionCaja - explicado });
  const porCat = agrupar([...estructura, ...directos, ...comisiones, ...mermas, ...amort], (x) => x.categoria || 'otros');
  return {
    desde, hasta, ingresos: { total: I, items: ingresos }, directos: { total: suma(directos, (x) => x.monto), items: directos },
    comisiones: { total: suma(comisiones, (x) => x.monto), items: comisiones }, mermas: { total: suma(mermas, (x) => x.monto), items: mermas },
    costosVariables: CV, contribucion, margenPct: pct(contribucion, I), estructura: { total: E, items: estructura }, amortizaciones: { total: A, items: amort },
    resultado, resultadoPct: pct(resultado, I), gastosPorCategoria: porCat,
    caja: { cobros: cobrosNetos, cobrosItems: cobros, operacionesCobro, aplicacionesSinDinero: sinDinero, pagosGastos: suma(pagosGastos, (x) => x.monto), pagosItems: pagosGastos, variacion: variacionCaja, items: real,
      transferencias: suma(caja.filter((x) => x.tipo === 'transferencia'), (x) => x.monto), comisionesRetenidas: suma(comisiones, (x) => x.monto) },
    saldosInicio: ini, saldosCierre: fin, puente,
  };
}
export function diaAnterior(f) { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
function agrupar(items, clave) {
  const m = new Map();
  items.forEach((x) => { const k = clave(x); if (!m.has(k)) m.set(k, { clave: k, total: 0, items: [] }); const g = m.get(k); g.total += x.monto; g.items.push(x); });
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export const balanceMes = (L, ym) => balance(L, ym + '-01', finDeMes(ym));
export function balanceAnual(L, anio) {
  const meses = rangoMeses(`${anio}-01`, `${anio}-12`).map((ym) => ({ ym, b: balanceMes(L, ym) }));
  return { anio, meses, total: balance(L, `${anio}-01-01`, `${anio}-12-31`) };
}

// ── Rentabilidad por dimensión ────────────────────────────────────────────
// dim: 'linea' (tratamiento), 'profesional', 'box', 'jornada', 'area'
export function rentabilidad(b, dimension) {
  const etiqueta = (x) => x[dimension] || 'Sin asignar';
  const m = new Map();
  const fila = (k) => { if (!m.has(k)) m.set(k, { clave: k, ingreso: 0, costo: 0, sesiones: 0, horas: 0, itemsIngreso: [], itemsCosto: [] }); return m.get(k); };
  b.ingresos.items.forEach((x) => { const f = fila(etiqueta(x)); f.ingreso += x.monto; f.sesiones += x.sesion || 0; f.horas += x.horas || 0; f.itemsIngreso.push(x); });
  [...b.directos.items, ...b.comisiones.items, ...b.mermas.items].forEach((x) => { const f = fila(etiqueta(x)); f.costo += x.monto; f.itemsCosto.push(x); });
  return [...m.values()].map((f) => ({ ...f, horas: Math.round(f.horas * 100) / 100, contribucion: f.ingreso - f.costo, margenPct: pct(f.ingreso - f.costo, f.ingreso),
    porSesion: f.sesiones ? Math.round((f.ingreso - f.costo) / f.sesiones) : null, porHora: f.horas ? Math.round((f.ingreso - f.costo) / f.horas) : null,
    costoPorSesion: f.sesiones ? Math.round(f.costo / f.sesiones) : null })).sort((a, b) => b.contribucion - a.contribucion);
}

// ── ¿Por qué cambió mi ganancia? ──────────────────────────────────────────
// Descompone la diferencia de resultado entre dos períodos. Por línea de
// tratamiento: volumen (sesiones de más o de menos al margen anterior),
// precio y costo por sesión; el resto por categoría de gasto. La suma de
// las explicaciones es exactamente la diferencia.
export function porQueCambio(bA, bB, { etiquetaA = 'el período anterior', etiquetaB = 'este período' } = {}) {
  const fp = formatearPesos;
  const delta = bB.resultado - bA.resultado;
  const items = [];
  const lA = new Map(rentabilidad(bA, 'linea').map((x) => [x.clave, x]));
  const lB = new Map(rentabilidad(bB, 'linea').map((x) => [x.clave, x]));
  const claves = [...new Set([...lA.keys(), ...lB.keys()])];
  claves.forEach((k) => {
    const a = lA.get(k) || { ingreso: 0, costo: 0, sesiones: 0, contribucion: 0, itemsCosto: [] };
    const b = lB.get(k) || { ingreso: 0, costo: 0, sesiones: 0, contribucion: 0, itemsCosto: [] };
    if (a.contribucion === b.contribucion && a.ingreso === b.ingreso) return;
    const qa = a.sesiones, qb = b.sesiones;
    if (qa > 0 && qb > 0) {
      const pa = a.ingreso / qa, pb = b.ingreso / qb, ca = a.costo / qa, cb = b.costo / qb;
      const vol = Math.round((qb - qa) * (pa - ca));
      const precio = Math.round(qb * (pb - pa));
      const costo = b.contribucion - a.contribucion - vol - precio; // cierra exacto
      if (vol) items.push({ tipo: 'volumen', linea: k, monto: vol, txt: `${qb > qa ? '+' : '−'}${Math.abs(qb - qa)} ${Math.abs(qb - qa) === 1 ? 'sesión' : 'sesiones'} de ${k} (${qa} → ${qb}) al margen anterior de ${fp(Math.round(pa - ca))} por sesión` });
      if (precio) items.push({ tipo: 'precio', linea: k, monto: precio, txt: `El precio promedio de ${k} pasó de ${fp(Math.round(pa))} a ${fp(Math.round(pb))} por sesión (${qb} sesiones)` });
      if (costo) {
        const cats = cambiosPorCategoria(a.itemsCosto, b.itemsCosto);
        items.push({ tipo: 'costo', linea: k, monto: costo, txt: `El costo variable por sesión de ${k} pasó de ${fp(Math.round(ca))} a ${fp(Math.round(cb))} en las ${qb} sesiones${cats ? ` (${cats})` : ''}` });
      }
    } else {
      // Línea sin sesiones identificadas (kits, jornadas, costos sin asignar…)
      const di = b.ingreso - a.ingreso, dc = b.costo - a.costo;
      if (di) items.push({ tipo: 'ingreso', linea: k, monto: di, txt: `${k}: el ingreso ${di > 0 ? 'subió' : 'bajó'} ${fp(Math.abs(di))} (${fp(a.ingreso)} → ${fp(b.ingreso)})` });
      if (dc) {
        const cats = cambiosPorCategoria(a.itemsCosto, b.itemsCosto);
        items.push({ tipo: 'costo', linea: k, monto: -dc, txt: `${k}: el costo variable ${dc > 0 ? 'aumentó' : 'bajó'} ${fp(Math.abs(dc))} (${fp(a.costo)} → ${fp(b.costo)})${cats ? ` — ${cats}` : ''}` });
      }
    }
  });
  const gA = new Map(agrupar([...bA.estructura.items, ...bA.amortizaciones.items], (x) => x.categoria || 'otros').map((g) => [g.clave, g.total]));
  const gB = new Map(agrupar([...bB.estructura.items, ...bB.amortizaciones.items], (x) => x.categoria || 'otros').map((g) => [g.clave, g.total]));
  [...new Set([...gA.keys(), ...gB.keys()])].forEach((k) => {
    const d = (gB.get(k) || 0) - (gA.get(k) || 0);
    if (d) items.push({ tipo: 'estructura', categoria: k, monto: -d, txt: `${CATEGORIAS_GASTO[k]?.txt || k}: ${d > 0 ? 'aumentó' : 'bajó'} ${fp(Math.abs(d))} (${fp(gA.get(k) || 0)} → ${fp(gB.get(k) || 0)})` });
  });
  items.sort((a, b) => Math.abs(b.monto) - Math.abs(a.monto));
  const cuadra = suma(items, (x) => x.monto) === delta;
  const resumen = [];
  if (!delta && !items.length) resumen.push(`El resultado no cambió entre ${etiquetaA} y ${etiquetaB}.`);
  else resumen.push(`El resultado ${delta > 0 ? 'mejoró' : delta < 0 ? 'bajó' : 'quedó igual'}${delta ? ` ${fp(Math.abs(delta))}` : ''}: de ${fp(bA.resultado)} en ${etiquetaA} a ${fp(bB.resultado)} en ${etiquetaB}.`);
  if (bA.margenPct != null && bB.margenPct != null && bA.margenPct !== bB.margenPct) {
    const pr = items.filter((x) => x.tipo === 'costo' || x.tipo === 'precio').sort((a, b) => Math.abs(b.monto) - Math.abs(a.monto))[0];
    resumen.push(`El margen de contribución ${bB.margenPct < bA.margenPct ? 'bajó' : 'subió'} del ${fmtPct(bA.margenPct)} al ${fmtPct(bB.margenPct)}${pr ? ` principalmente porque ${pr.tipo === 'costo' ? `el costo variable ${pr.monto < 0 ? 'aumentó' : 'bajó'} ${fp(Math.abs(pr.monto))}${pr.txt.includes('(') ? ' ' + pr.txt.slice(pr.txt.lastIndexOf('(')) : ''}` : `el precio ${pr.monto > 0 ? 'subió' : 'bajó'} ${fp(Math.abs(pr.monto))}`}` : ''}.`);
  }
  return { delta, items, cuadra, resumen, resultadoA: bA.resultado, resultadoB: bB.resultado };
}
export const fmtPct = (n) => (n == null ? '—' : `${String(n).replace('.', ',')} %`);
function cambiosPorCategoria(ia, ib) {
  const a = agrupar(ia, (x) => x.categoria || 'otros'), b = agrupar(ib, (x) => x.categoria || 'otros');
  const ma = new Map(a.map((x) => [x.clave, x.total])), mb = new Map(b.map((x) => [x.clave, x.total]));
  return [...new Set([...ma.keys(), ...mb.keys()])].map((k) => [k, (mb.get(k) || 0) - (ma.get(k) || 0)]).filter(([, d]) => d)
    .map(([k, d]) => `${(CATEGORIAS_GASTO[k]?.txt || k).toLowerCase()} ${d > 0 ? '+' : '−'}${formatearPesos(Math.abs(d)).replace('$ ', '$')}`).join(', ');
}

// ── Arqueo ────────────────────────────────────────────────────────────────
export function arqueo(L, { cuenta, fecha, contado, explicaciones = [] }) {
  const s = saldosAl(L, fecha).cuentas.find((c) => c.id === cuenta);
  const esperado = s ? s.saldo : 0;
  const diferencia = contado - esperado;
  const explicado = suma(explicaciones, (x) => x.monto);
  return { cuenta, fecha, esperado, contado, diferencia, explicado, pendiente: diferencia - explicado };
}

// ── Presupuesto y proyección ──────────────────────────────────────────────
export function compararPresupuesto(b, presupuesto = {}) {
  const real = new Map(b.gastosPorCategoria.map((g) => [g.clave, g.total]));
  return [...new Set([...Object.keys(presupuesto).filter((k) => presupuesto[k] > 0), ...real.keys()])].map((k) => {
    const p = Number(presupuesto[k]) || 0, r = real.get(k) || 0;
    return { categoria: k, txt: CATEGORIAS_GASTO[k]?.txt || k, presupuesto: p, real: r, desvio: r - p, usoPct: p ? pct(r, p) : null, excedido: p > 0 && r > p };
  }).sort((a, b) => b.real - a.real);
}
// Proyección simple y explicada: ingresos y costos variables al promedio de
// los últimos meses con datos; estructura según gastos ya cargados o
// recurrentes; caja según deudas que vencen.
export function proyectar(L, desdeYm, meses = 3, { mesesBase = 3, recurrentes = [] } = {}) {
  const base = [];
  for (let i = 1; i <= 12 && base.length < mesesBase; i++) { const ym = sumarMeses(desdeYm, -i); const b = balanceMes(L, ym); if (b.ingresos.total || b.estructura.total) base.push(b); }
  const prom = (f) => (base.length ? Math.round(suma(base, f) / base.length) : 0);
  const ing = prom((b) => b.ingresos.total), cv = prom((b) => b.costosVariables), estProm = prom((b) => b.estructura.total);
  const fin = saldosAl(L, diaAnterior(desdeYm + '-01'));
  let cajaAcum = fin.cajaTotal;
  const out = [];
  for (let i = 0; i < meses; i++) {
    const ym = sumarMeses(desdeYm, i);
    const cargados = suma(L.res.filter((x) => mesDe(x.fecha) === ym && x.rubro === 'estructura'), (x) => x.monto);
    const recur = suma(recurrentes.filter((g) => mesDe(g.fecha) === ym && !g.directo), (g) => g.importe);
    const estructura = Math.max(cargados + recur, estProm);
    const amort = suma(L.res.filter((x) => mesDe(x.fecha) === ym && x.rubro === 'amortizacion'), (x) => x.monto);
    const resultado = ing - cv - estructura - amort;
    const vencen = suma(fin.deudaItems.filter((x) => x.vence && mesDe(x.vence) === ym), (x) => x.monto);
    cajaAcum += ing - cv - estructura - vencen;
    out.push({ ym, ingresos: ing, costosVariables: cv, estructura, amortizaciones: amort, resultado, deudaQueVence: vencen, cajaEstimada: cajaAcum });
  }
  return { meses: out, base: base.map((b) => mesDe(b.desde)), metodo: base.length ? `Promedio de ${base.length} ${base.length === 1 ? 'mes' : 'meses'} anteriores con movimientos; gastos de estructura ya cargados o recurrentes si son mayores al promedio.` : 'Sin meses anteriores con datos: la proyección queda en cero.' };
}

// ── Cierres de período e historial ────────────────────────────────────────
export const periodoCerrado = (ym, cierres = {}) => cierres[ym]?.estado === 'cerrado';
export function validarCambioEnPeriodo({ antes = null, despues = null, cierres = {} }) {
  const ps = [antes && mesDe(antes.fecha), despues && mesDe(despues.fecha)].filter(Boolean);
  const cerrado = ps.find((p) => periodoCerrado(p, cierres));
  return cerrado ? `${etiquetaMes(cerrado)} ${cerrado.slice(0, 4)} está cerrado. Para corregirlo, reabrí el período indicando el motivo (queda en el historial).` : null;
}
export function instantaneaCierre(b) {
  return { ingresos: b.ingresos.total, costosVariables: b.costosVariables, contribucion: b.contribucion, estructura: b.estructura.total, amortizaciones: b.amortizaciones.total, resultado: b.resultado,
    cobros: b.caja.cobros, pagosGastos: b.caja.pagosGastos, variacionCaja: b.caja.variacion, deudaProveedores: b.saldosCierre.deudaProveedores, porCobrar: b.saldosCierre.porCobrar,
    cobradoPorAdelantado: b.saldosCierre.cobradoPorAdelantado, stockValor: b.saldosCierre.stockValor, cajaTotal: b.saldosCierre.cajaTotal };
}
export function diferenciasConCierre(snap, b) {
  const act = instantaneaCierre(b);
  return Object.keys(act).filter((k) => snap && snap[k] !== undefined && snap[k] !== act[k]).map((k) => ({ campo: k, cierre: snap[k], ahora: act[k], diferencia: act[k] - snap[k] }));
}
export function diferencias(antes, despues, ignorar = ['actualizadoEn', 'actualizadoPor', 'creadoEn']) {
  const out = [];
  const ks = new Set([...Object.keys(antes || {}), ...Object.keys(despues || {})]);
  ks.forEach((k) => { if (ignorar.includes(k)) return; const a = JSON.stringify(antes?.[k] ?? null), b = JSON.stringify(despues?.[k] ?? null); if (a !== b) out.push({ campo: k, antes: antes?.[k] ?? null, despues: despues?.[k] ?? null }); });
  return out;
}

// ── Detalle de caja por día y por medio (con «Medio sin consignar») ───────
export function cajaPorDia(b, { medio = null } = {}) {
  const filas = new Map();
  b.caja.items.filter((x) => x.tipo === 'cobro' || x.tipo === 'devolucion' || x.tipo === 'venta_voucher' || x.tipo === 'acreditacion').forEach((x) => {
    if (medio && (medio === 'sin_consignar' ? x.cuenta !== 'sin_consignar' : x.medio !== medio || x.cuenta === 'sin_consignar')) return;
    if (!filas.has(x.fecha)) filas.set(x.fecha, { fecha: x.fecha, efectivo: 0, transferencia: 0, otro: 0, sinConsignar: 0, devoluciones: 0, items: [] });
    const f = filas.get(x.fecha);
    if (x.monto < 0 && !x.esEdicion) f.devoluciones += x.monto;
    else if (x.cuenta === 'sin_consignar') f.sinConsignar += x.monto;
    else f[x.medio === 'efectivo' ? 'efectivo' : x.medio === 'transferencia' ? 'transferencia' : 'otro'] += x.monto;
    f.items.push(x);
  });
  const out = [...filas.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((f) => ({ ...f, neto: f.efectivo + f.transferencia + f.otro + f.sinConsignar + f.devoluciones }));
  const total = out.reduce((t, f) => { ['efectivo', 'transferencia', 'otro', 'sinConsignar', 'devoluciones', 'neto'].forEach((k) => { t[k] += f[k]; }); return t; }, { efectivo: 0, transferencia: 0, otro: 0, sinConsignar: 0, devoluciones: 0, neto: 0 });
  return { filas: out, total };
}
export function cajaPorConcepto(b) {
  const m = new Map();
  b.caja.items.filter((x) => x.tipo === 'cobro' || x.tipo === 'devolucion' || x.tipo === 'venta_voucher' || x.tipo === 'acreditacion').forEach((x) => {
    const k = x.tipo === 'venta_voucher' ? 'voucher' : x.categoria || 'tratamiento';
    if (!m.has(k)) m.set(k, { clave: k, txt: k === 'voucher' ? 'Venta de vouchers' : CATEGORIAS_COBRO[k] || k, neto: 0, items: [] });
    const g = m.get(k); g.neto += x.monto; g.items.push(x);
  });
  return [...m.values()].sort((a, b) => b.neto - a.neto);
}

// ── Exportación: las mismas filas que se ven en pantalla ──────────────────
export function filasGastos(gastos, pagosGasto, filtros = {}, hoy = '9999-12-31') {
  const q = String(filtros.texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return gastos.filter((g) => !g.anulado || filtros.verAnulados).map((g) => {
    const pagado = suma(pagosGasto.filter((p) => p.gastoId === g.id && !p.anulado), (p) => p.monto);
    const pendiente = g.importe - pagado;
    const vencido = pendiente > 0 && ((g.vence && g.vence < hoy) || (g.cuotas || []).some((c) => c.vence && c.vence < hoy && suma(g.cuotas.filter((x) => x.vence && x.vence <= c.vence), (x) => x.monto) > pagado));
    const estado = g.anulado ? 'anulado' : pendiente <= 0 ? 'pagado' : pagado > 0 ? 'parcial' : 'pendiente';
    return { ...g, pagado, pendiente, estadoPago: vencido && estado !== 'pagado' ? 'vencido' : estado };
  }).filter((g) => (!filtros.desde || g.fecha >= filtros.desde) && (!filtros.hasta || g.fecha <= filtros.hasta)
    && (!filtros.categoria || g.categoria === filtros.categoria) && (!filtros.tipo || (filtros.tipo === 'recurrente' ? !!g.recurrencia : g.tipo === filtros.tipo))
    && (!filtros.estado || g.estadoPago === filtros.estado || (filtros.estado === 'adeudado' && g.pendiente > 0 && !g.anulado))
    && (!filtros.proveedor || g.proveedorId === filtros.proveedor) && (!filtros.area || (g.distribucion && g.distribucion.length ? g.distribucion.some((d) => d.area === filtros.area) : filtros.area === 'General'))
    && (!q || [g.concepto, g.proveedorNombre, g.observaciones, g.comprobante?.numero, CATEGORIAS_GASTO[g.categoria]?.txt, g.subcategoria].join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q)))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.id).localeCompare(String(a.id)));
}
export function totalesGastos(filas) {
  return { importe: suma(filas, (g) => g.importe), pagado: suma(filas, (g) => g.pagado), pendiente: suma(filas, (g) => Math.max(0, g.pendiente)), cantidad: filas.length };
}
