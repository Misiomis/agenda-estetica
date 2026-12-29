// Pagos — lógica pura de cuentas, caja, vouchers e importación de planillas.
// Sin DOM ni Firestore: se prueba sola (tests/pagos-cuentas).
//
// UNIDAD: todo se guarda y se calcula en PESOS ARGENTINOS ENTEROS (ARS,
// unidad = 1 peso). La conversión desde lo que escribe la operadora (o desde
// una cifra abreviada "en miles" de una planilla) se hace UNA sola vez, al
// entrar el dato. Los cobros viejos de "Precio y pagos" (colección pagos,
// escala miles_ars) se convierten al leerlos con desdeMilesArs().
//
// MODELO (nombres reales de Firestore, todo privado):
//   cuentasAcuerdos/{id}     acuerdo: concepto, modalidad, cargos[]
//   cuentasMovimientos/{op}  operación inmutable (cobro, canje, histórico,
//                            venta de voucher, reversión). id = clave estable
//   cuentasPagos/{pacId}     estado para validar en la transacción
//   vouchersPagos/{codigo}   voucher (importe o servicio)
//   importacionesPagos/{id}  lote de importación (+ filas/{clave})

export const MONEDA = 'ARS';
export const UNIDAD = 'peso';
export const ZONA = 'America/Argentina/Buenos_Aires'; // Misiones: UTC-3, sin horario de verano

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_ABR = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };

// ── Importes ──────────────────────────────────────────────────────────────
// Acepta "70000", "70.000", "$ 70.000", "70.000,00". Devuelve pesos enteros.
export function parsearPesos(texto) {
  let t = (texto == null ? '' : String(texto)).replace(/\$/g, '').replace(/\s+/g, '').trim();
  if (t === '') return { ok: true, vacio: true, pesos: null };
  if (t.includes(',')) {
    const partes = t.split(',');
    if (partes.length !== 2 || !/^\d{1,2}$/.test(partes[1])) return { ok: false, error: 'Monto inválido. Escribilo en pesos, por ejemplo 70000 o 70.000.' };
    if (Number(partes[1]) !== 0) return { ok: false, error: 'Sin centavos: escribí el monto en pesos enteros.' };
    t = partes[0];
  }
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^\d+$/.test(t)) return { ok: false, error: 'Monto inválido. Escribilo en pesos, por ejemplo 70000 o 70.000.' };
  const pesos = Number(t);
  if (!Number.isSafeInteger(pesos)) return { ok: false, error: 'Monto demasiado grande.' };
  return { ok: true, vacio: false, pesos };
}
export function parsearPositivo(texto) {
  const r = parsearPesos(texto);
  if (!r.ok) return r;
  if (r.vacio || r.pesos <= 0) return { ok: false, error: 'Ingresá un importe mayor a cero.' };
  return r;
}
export function formatearPesos(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = Math.abs(Math.round(n)).toLocaleString('es-AR');
  return (n < 0 ? '−$ ' : '$ ') + s;
}
export const desdeMilesArs = (miles) => Math.round(Number(miles || 0) * 1000);

// ── Fechas (locales de Misiones) ──────────────────────────────────────────
export function hoyISO(ahora = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ahora);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export const mesDe = (iso) => (iso || '').slice(0, 7);
export function fechaAR(iso) {
  if (!iso) return 'Sin fecha';
  const [y, m, d] = iso.split('-');
  return d ? `${d}/${m}/${y}` : `${m}/${y}`;
}
export function nombreMes(ym, { conAnio = true } = {}) {
  const [y, m] = (ym || '').split('-').map(Number);
  if (!y || !m) return ym || '';
  return conAnio ? `${MESES[m - 1]} de ${y}` : MESES[m - 1];
}
export function sumarMeses(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export function rangoMeses(desde, hasta) {
  const out = [];
  if (!desde || !hasta || desde > hasta) return out;
  for (let m = desde; m <= hasta && out.length < 120; m = sumarMeses(m, 1)) out.push(m);
  return out;
}
// "2 meses · septiembre y octubre de 2026"
export function textoMeses(lista) {
  const ms = [...new Set(lista)].sort();
  if (!ms.length) return 'Ningún mes';
  const porAnio = new Map();
  ms.forEach((ym) => { const y = ym.slice(0, 4); if (!porAnio.has(y)) porAnio.set(y, []); porAnio.get(y).push(nombreMes(ym, { conAnio: false })); });
  const unir = (a) => a.length === 1 ? a[0] : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1];
  const partes = [...porAnio.entries()].map(([y, ns]) => `${unir(ns)} de ${y}`);
  return `${ms.length} ${ms.length === 1 ? 'mes' : 'meses'} · ${partes.join('; ')}`;
}

// ── Acuerdos y cargos ─────────────────────────────────────────────────────
// modalidad: 'mensual' (precio por mes, un cargo por mes),
//            'total'   (un total, entero o en cuotas con vencimiento),
//            'sesion'  (valor por sesión; los cargos se agregan por sesión).
// Un cargo { id, tipo:'mes'|'cuota'|'total'|'sesion', periodo, vence, monto }.
// Solo los cargos tipo 'mes' acreditan un mes.
export function generarCargos(a) {
  const cargos = [];
  if (a.modalidad === 'mensual') {
    rangoMeses(a.desde, a.hasta).forEach((ym) => cargos.push({ id: 'm' + ym, tipo: 'mes', periodo: ym, vence: null, monto: a.montoMensual }));
  } else if (a.modalidad === 'total') {
    const n = Math.max(1, Number(a.cuotas) || 1);
    if (n === 1) cargos.push({ id: 't1', tipo: 'total', periodo: null, vence: (a.vencimientos || [])[0] || null, monto: a.total });
    else {
      // Reparte el MISMO total: las cuotas suman exactamente el total.
      const base = Math.floor(a.total / n);
      for (let i = 0; i < n; i++) {
        const monto = i === n - 1 ? a.total - base * (n - 1) : base;
        cargos.push({ id: 'c' + (i + 1), tipo: 'cuota', periodo: null, vence: (a.vencimientos || [])[i] || null, monto, etiqueta: `Cuota ${i + 1} de ${n}` });
      }
    }
  } else if (a.modalidad === 'sesion') {
    for (let i = 0; i < (Number(a.sesionesCargadas) || 0); i++) cargos.push({ id: 's' + (i + 1), tipo: 'sesion', periodo: null, vence: null, monto: a.valorSesion, etiqueta: `Sesión ${i + 1}` });
  }
  return cargos;
}
export function validarAcuerdo(a) {
  if (!a.pacienteId) return 'Falta el paciente.';
  if (!(a.concepto || '').trim()) return 'Indicá el concepto, tratamiento o plan.';
  if (a.modalidad === 'mensual') {
    if (!(a.montoMensual > 0)) return 'Indicá el precio por mes.';
    if (!a.desde || !a.hasta || a.desde > a.hasta) return 'Revisá los meses de vigencia.';
    if (rangoMeses(a.desde, a.hasta).length > 36) return 'La vigencia no puede superar 36 meses.';
  } else if (a.modalidad === 'total') {
    if (!(a.total > 0)) return 'Indicá el total pactado.';
    const n = Number(a.cuotas) || 1;
    if (n < 1 || n > 36) return 'Las cuotas van de 1 a 36.';
  } else if (a.modalidad === 'sesion') {
    if (!(a.valorSesion > 0)) return 'Indicá el valor por sesión.';
  } else return 'Elegí cómo se pacta el precio.';
  return null;
}
export const etiquetaCargo = (c) => c.etiqueta || (c.tipo === 'mes' ? nombreMes(c.periodo) : c.tipo === 'total' ? 'Total' : c.tipo);

// ── Estado de la cuenta (todo se reconstruye desde los movimientos) ──────
// movimiento confirmado:
//  { id, tipo:'cobro'|'canje'|'historico'|'reversion'|'venta_voucher'|'devolucion_voucher',
//    pacienteId, fechaCobro (YYYY-MM-DD|null), medios:{efectivo,transferencia,otro},
//    dinero, voucher:{id,monto}|null, creditoUsado, creditoOrigen:[{op,monto}],
//    aplicaciones:[{acuerdoId,cargoId,monto}], aCredito, periodosDeclarados:[ym],
//    revierte: opId|null, motivo, operador, registradoEn }
// Una reversión lleva los mismos campos con signo negativo.
export function claveCargo(acuerdoId, cargoId) { return acuerdoId + '|' + cargoId; }

export function estadoCuenta({ acuerdos = [], movimientos = [], hoy = hoyISO() }) {
  const vigentes = acuerdos.filter((a) => a.estado !== 'anulado');
  const aplicado = new Map();
  const fuente = { dinero: 0, voucher: 0, credito: 0, historico: 0 };
  let credito = 0;
  const historicos = [];
  const revertidos = new Set(movimientos.filter((m) => m.revierte).map((m) => m.revierte));
  movimientos.forEach((m) => {
    (m.aplicaciones || []).forEach((ap) => {
      const k = claveCargo(ap.acuerdoId, ap.cargoId);
      aplicado.set(k, (aplicado.get(k) || 0) + ap.monto);
    });
    const apl = (m.aplicaciones || []).reduce((s, x) => s + x.monto, 0);
    const v = m.voucher ? m.voucher.monto : 0;
    const c = m.creditoUsado || 0;
    if (m.tipo === 'historico') {
      fuente.historico += m.dinero || 0;
      if (!revertidos.has(m.id)) historicos.push(m);
    } else if (m.tipo !== 'venta_voucher' && m.tipo !== 'devolucion_voucher') {
      fuente.voucher += v; fuente.credito += c; fuente.dinero += apl - v - c;
    }
    credito += (m.aCredito || 0) - c;
  });
  const cargos = [];
  vigentes.forEach((a) => (a.cargos || []).forEach((cg) => {
    const ap = aplicado.get(claveCargo(a.id, cg.id)) || 0;
    const pend = Math.max(0, cg.monto - ap);
    cargos.push({ ...cg, acuerdoId: a.id, concepto: a.concepto, aplicado: ap, pendiente: pend,
      estado: ap >= cg.monto ? 'cubierto' : ap > 0 ? 'parcial' : 'pendiente', exigible: !cg.vence || cg.vence <= hoy || (cg.periodo && cg.periodo <= mesDe(hoy)) });
  }));
  const montoAcordado = cargos.reduce((s, c) => s + c.monto, 0);
  const totalAplicadoCargos = cargos.reduce((s, c) => s + Math.min(c.aplicado, c.monto), 0);
  // Meses: un año-mes cuenta UNA vez aunque tenga cargos en varios planes.
  const porMes = new Map();
  cargos.filter((c) => c.tipo === 'mes').forEach((c) => {
    if (!porMes.has(c.periodo)) porMes.set(c.periodo, []);
    porMes.get(c.periodo).push(c);
  });
  const cubiertos = [], parciales = [], pendientes = [];
  porMes.forEach((cs, ym) => {
    if (cs.every((c) => c.estado === 'cubierto')) cubiertos.push(ym);
    else if (cs.some((c) => c.aplicado > 0)) parciales.push(ym);
    else pendientes.push(ym);
  });
  // Cobertura global: plan total liquidado con meses declarados, o pago
  // histórico validado que declara meses. Se muestra "Sin desglose mensual".
  const sinDesglose = new Set();
  vigentes.forEach((a) => {
    if (!(a.mesesCubiertos || []).length) return;
    const cs = cargos.filter((c) => c.acuerdoId === a.id);
    if (cs.length && cs.every((c) => c.estado === 'cubierto')) a.mesesCubiertos.forEach((m) => sinDesglose.add(m));
  });
  historicos.forEach((h) => { if (h.validado) (h.periodosDeclarados || []).forEach((m) => sinDesglose.add(m)); });
  cubiertos.forEach((m) => sinDesglose.delete(m));
  const mesesAbonados = [...new Set([...cubiertos, ...sinDesglose])].sort();
  return {
    cargos, montoAcordado, totalAplicado: fuente.dinero + fuente.voucher + fuente.credito, fuente,
    saldoPendiente: Math.max(0, montoAcordado - totalAplicadoCargos),
    credito, mesesAbonados, cubiertos: cubiertos.sort(), parciales: parciales.sort(), pendientes: pendientes.sort(),
    sinDesglose: [...sinDesglose].sort(), historicos, precioPorDefinir: vigentes.length === 0,
    revertidos,
  };
}

// Reparto sugerido: primero lo más viejo (mes / vencimiento), dentro del
// orden elegido. Lo que sobra queda como excedente (a favor si se confirma).
export function sugerirReparto(cargos, monto) {
  const orden = [...cargos].filter((c) => c.pendiente > 0).sort((a, b) =>
    (a.periodo || a.vence || '9999').localeCompare(b.periodo || b.vence || '9999') || a.acuerdoId.localeCompare(b.acuerdoId) || a.id.localeCompare(b.id, 'es', { numeric: true }));
  let resto = monto;
  const aplicaciones = [];
  for (const c of orden) {
    if (resto <= 0) break;
    const x = Math.min(resto, c.pendiente);
    aplicaciones.push({ acuerdoId: c.acuerdoId, cargoId: c.id, monto: x });
    resto -= x;
  }
  return { aplicaciones, excedente: resto };
}

// Valida una operación antes de enviarla (y otra vez dentro de la transacción
// contra los saldos releídos). estado = estadoCuenta(...) con datos frescos.
export function validarOperacion(op, estado, { voucherDisponible = null } = {}) {
  const ent = (n) => Number.isSafeInteger(n) && n >= 0;
  const m = op.medios || {};
  for (const k of ['efectivo', 'transferencia', 'otro']) if (m[k] != null && !ent(m[k])) return 'Los importes por medio tienen que ser pesos enteros positivos.';
  const dinero = (m.efectivo || 0) + (m.transferencia || 0) + (m.otro || 0);
  if (dinero !== (op.dinero || 0)) return 'Los importes por medio no suman el total cobrado.';
  const v = op.voucher ? op.voucher.monto : 0;
  const c = op.creditoUsado || 0;
  // Interés de tarjeta: dinero extra que entra a caja pero no paga deuda ni queda a favor.
  const rec = op.recargo || 0;
  if (!ent(v) || !ent(c) || !ent(op.aCredito || 0) || !ent(rec)) return 'Importes inválidos.';
  if (rec > (m.otro || 0)) return 'El interés de tarjeta solo puede salir de lo cobrado con tarjeta.';
  if (dinero + v + c <= 0) return 'No hay nada para registrar.';
  if ((op.aplicaciones || []).some((a) => !(Number.isSafeInteger(a.monto) && a.monto > 0))) return 'Cada aplicación tiene que ser un importe positivo.';
  const apl = (op.aplicaciones || []).reduce((s, a) => s + a.monto, 0);
  if (apl + (op.aCredito || 0) + rec !== dinero + v + c) return `El reparto (${formatearPesos(apl + (op.aCredito || 0))}) no coincide con lo recibido (${formatearPesos(dinero + v + c - rec)}).`;
  if ((op.aCredito || 0) > dinero - rec) return 'Solo el dinero recibido puede quedar a favor.';
  if (c > estado.credito) return `El crédito disponible es ${formatearPesos(estado.credito)}.`;
  if (v > 0 && voucherDisponible != null && v > voucherDisponible) return `El voucher tiene disponible ${formatearPesos(voucherDisponible)}.`;
  const vistos = new Set();
  for (const a of op.aplicaciones || []) {
    const k = claveCargo(a.acuerdoId, a.cargoId);
    if (vistos.has(k)) return 'Un mismo cargo aparece dos veces en el reparto.';
    vistos.add(k);
    const cg = estado.cargos.find((x) => x.acuerdoId === a.acuerdoId && x.id === a.cargoId);
    if (!cg) return 'Uno de los cargos ya no está vigente. Actualizá la cuenta.';
    if (a.monto > cg.pendiente) return `${etiquetaCargo(cg)} tiene pendiente ${formatearPesos(cg.pendiente)}: no se puede aplicar más.`;
  }
  return null;
}

// Consume el crédito a favor por orden de llegada y deja registrado su origen.
export function consumirCredito(movimientos, monto) {
  const entradas = [];
  movimientos.forEach((m) => { if ((m.aCredito || 0) > 0) entradas.push({ op: m.id, disp: m.aCredito }); });
  movimientos.forEach((m) => (m.creditoOrigen || []).forEach((u) => { const e = entradas.find((x) => x.op === u.op); if (e) e.disp -= u.monto; }));
  const origen = [];
  let resto = monto;
  for (const e of entradas) { if (resto <= 0) break; const x = Math.min(resto, e.disp); if (x > 0) { origen.push({ op: e.op, monto: x }); resto -= x; } }
  return resto > 0 ? null : origen;
}

// La reversión espeja la operación original con signo contrario.
export function construirReversion(orig, { id, motivo, operador, fecha }) {
  // 0 - n y no -n: -0 viaja a Firestore como decimal y no como entero.
  const neg = (n) => 0 - (n || 0);
  return {
    id, tipo: 'reversion', revierte: orig.id, tipoOriginal: orig.tipo, pacienteId: orig.pacienteId,
    fechaCobro: fecha, medios: { efectivo: neg(orig.medios?.efectivo), transferencia: neg(orig.medios?.transferencia), otro: neg(orig.medios?.otro) },
    dinero: neg(orig.dinero), voucher: orig.voucher ? { id: orig.voucher.id, monto: neg(orig.voucher.monto), unidades: neg(orig.voucher.unidades) } : null,
    voucherId: orig.voucher ? orig.voucher.id : null,
    creditoUsado: neg(orig.creditoUsado), creditoOrigen: (orig.creditoOrigen || []).map((x) => ({ op: x.op, monto: 0 - (x.monto || 0) })),
    aplicaciones: (orig.aplicaciones || []).map((a) => ({ ...a, monto: 0 - (a.monto || 0) })), aCredito: neg(orig.aCredito),
    ...(orig.recargo ? { recargo: neg(orig.recargo) } : {}), ...(orig.tarjeta ? { tarjeta: orig.tarjeta } : {}),
    periodosDeclarados: [], motivo, operador,
    categoria: orig.categoria || null, detalle: orig.detalle || null,
  };
}

// ── Cobros por concepto (maquillaje, jornadas, kit) ───────────────────────
export const CATEGORIAS_COBRO = {
  tratamiento: 'Tratamientos / planes', maquillaje: 'Maquillaje', jornada: 'Jornada única',
  jornada_doctora: 'Jornada con la Dra.', kit: 'Kit', bronceado: 'Bronceo radiante', otros: 'Otros',
};
export const JORNADAS = ['Jornada Crio', 'Jornada Detox', 'Jornada Radiofrecuencia'];
export const KITS = ['Kit facial post-tratamiento', 'Kit de rutina domiciliaria'];
export const categoriaDe = (m) => (m && m.categoria && CATEGORIAS_COBRO[m.categoria] ? m.categoria : 'tratamiento');
// Categoría de un cobro según los acuerdos a los que se aplica: si todos son
// de la misma categoría, esa; si no, «tratamiento».
export function categoriaPorAplicaciones(aplicaciones, acuerdos) {
  const cats = [...new Set((aplicaciones || []).map((a) => categoriaDe((acuerdos || []).find((x) => x.id === a.acuerdoId))))];
  return cats.length === 1 ? cats[0] : 'tratamiento';
}
// Caja por concepto: solo dinero, por fecha real de cobro, con el detalle.
export function cajaPorCategoria(movimientos, { desde, hasta } = {}) {
  const out = {};
  Object.keys(CATEGORIAS_COBRO).forEach((k) => { out[k] = { efectivo: 0, transferencia: 0, otro: 0, neto: 0, operaciones: 0, items: [] }; });
  movimientos.forEach((m) => {
    const f = m.fechaCobro; const d = m.dinero || 0;
    if (!f || !d || (desde && f < desde) || (hasta && f > hasta)) return;
    const r = out[categoriaDe(m)];
    const md = m.medios || {};
    r.efectivo += md.efectivo || 0; r.transferencia += md.transferencia || 0; r.otro += md.otro || 0; r.neto += d;
    if (m.tipo === 'reversion' && m.esEdicion) r.operaciones -= 1; // el cobro editado no cuenta dos veces
    else r.operaciones += d > 0 ? 1 : 0;
    r.items.push(m);
  });
  return out;
}

// Mensaje después de confirmar: «Registraste $70.000. Quedan $50.000 de noviembre de 2026».
export function mensajeConfirmacion(op, estadoDespues) {
  const recibido = (op.dinero || 0) + (op.voucher ? op.voucher.monto : 0) + (op.creditoUsado || 0);
  const partes = [`Registraste ${formatearPesos(recibido)}${op.recargo > 0 ? ` (incluye ${formatearPesos(op.recargo)} de interés de tarjeta)` : ''}.`];
  const tocados = (op.aplicaciones || []).map((a) => estadoDespues.cargos.find((c) => c.acuerdoId === a.acuerdoId && c.id === a.cargoId)).filter(Boolean);
  const conSaldo = tocados.filter((c) => c.pendiente > 0);
  if (conSaldo.length) partes.push(conSaldo.map((c) => `Quedan ${formatearPesos(c.pendiente)} de ${etiquetaCargo(c)}.`).join(' '));
  else if (tocados.length) partes.push(tocados.length === 1 ? `${etiquetaCargo(tocados[0])} quedó cubierto.` : 'Los períodos elegidos quedaron cubiertos.');
  if (op.aCredito > 0) partes.push(`${formatearPesos(op.aCredito)} quedan a favor.`);
  return partes.join(' ');
}

// ── Caja ──────────────────────────────────────────────────────────────────
// Por fecha real de cobro. Solo el dinero entra a caja (cobros, ventas de
// voucher, diferencias pagadas en un canje). Canjes y uso de crédito se
// listan aparte. Un histórico sin día queda fuera de los cierres diarios.
export function caja(movimientos, { desde, hasta, medio = null } = {}) {
  const dias = new Map();
  const aplicacionesSinDinero = [];
  const fila = (f) => { if (!dias.has(f)) dias.set(f, { fecha: f, efectivo: 0, transferencia: 0, otro: 0, sinConsignar: 0, devoluciones: 0, operaciones: 0 }); return dias.get(f); };
  movimientos.forEach((m) => {
    const f = m.fechaCobro;
    if (!f || (desde && f < desde) || (hasta && f > hasta)) return;
    if ((m.voucher && m.voucher.monto > 0 && m.tipo !== 'venta_voucher') || m.creditoUsado > 0) aplicacionesSinDinero.push(m);
    const d = m.dinero || 0;
    if (!d) return;
    const r = fila(f);
    r.operaciones += 1;
    const md = m.medios || {};
    // Una edición anula el cobro anterior en su mismo día y medio: la caja de
    // ese día queda con el importe corregido (no figura como devolución).
    if (d < 0 && m.esEdicion) {
      r.operaciones -= 2;
      if (!medio || medio === 'efectivo') r.efectivo += md.efectivo || 0;
      if (!medio || medio === 'transferencia') r.transferencia += md.transferencia || 0;
      if (!medio || medio === 'otro') r.otro += md.otro || 0;
      return;
    }
    if (d < 0) { r.devoluciones += d; return; }
    if (m.medioDesconocido) { r.sinConsignar += d; return; }
    if (!medio || medio === 'efectivo') r.efectivo += md.efectivo || 0;
    if (!medio || medio === 'transferencia') r.transferencia += md.transferencia || 0;
    if (!medio || medio === 'otro') r.otro += md.otro || 0;
  });
  const filas = [...dias.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((r) => ({ ...r, neto: r.efectivo + r.transferencia + r.otro + r.sinConsignar + r.devoluciones }));
  const total = filas.reduce((t, r) => { ['efectivo', 'transferencia', 'otro', 'sinConsignar', 'devoluciones', 'neto', 'operaciones'].forEach((k) => { t[k] += r[k]; }); return t; },
    { efectivo: 0, transferencia: 0, otro: 0, sinConsignar: 0, devoluciones: 0, neto: 0, operaciones: 0 });
  return { filas, total, aplicacionesSinDinero };
}

// ── Vouchers ──────────────────────────────────────────────────────────────
export function estadoVoucher(v, hoy = hoyISO()) {
  if (v.anulado) return 'anulado';
  const disp = v.tipo === 'servicio' ? v.unidadesDisponibles : v.saldo;
  const total = v.tipo === 'servicio' ? v.unidades : v.nominal;
  if (disp <= 0) return 'utilizado';
  if (v.vence && v.vence < hoy) return 'vencido';
  return disp < total ? 'parcial' : 'disponible';
}
export const ETIQUETA_VOUCHER = { disponible: 'Disponible', parcial: 'Parcial', utilizado: 'Utilizado', vencido: 'Vencido', anulado: 'Anulado', por_conciliar: 'Por conciliar' };
export function normalizarCodigo(c) { return (c || '').toString().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24); }

// ── Búsqueda / vinculación de pacientes ───────────────────────────────────
export const normalizarNombre = (s) => (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export function coincideBusqueda(p, q) {
  const qn = normalizarNombre(q);
  if (!qn) return false;
  if (/^\d{3,}$/.test(qn)) return String(p.id || '').includes(qn);
  const nw = normalizarNombre(p.nombre).split(' ');
  return qn.split(' ').every((w) => nw.some((x) => x.startsWith(w)));
}
// "Adriana S" → nombre + inicial: nunca es coincidencia clara.
// Devuelve { estado:'clara'|'probable'|'multiple'|'sin_encontrar', candidatos:[ids] }.
export function vincularPaciente(nombreLiteral, pacientes) {
  const lit = normalizarNombre(nombreLiteral);
  const ws = lit.split(' ').filter(Boolean);
  if (!ws.length) return { estado: 'sin_encontrar', candidatos: [] };
  const exactos = pacientes.filter((p) => { const n = normalizarNombre(p.nombre); return n === lit || n.split(' ').sort().join(' ') === [...ws].sort().join(' '); });
  if (exactos.length === 1) return { estado: 'clara', candidatos: [exactos[0].id] };
  if (exactos.length > 1) return { estado: 'multiple', candidatos: exactos.map((p) => p.id) };
  const conInicial = ws.some((w) => w.length === 1);
  const parecidos = pacientes.filter((p) => {
    const nw = normalizarNombre(p.nombre).split(' ');
    return ws.every((w) => nw.some((x) => (w.length === 1 ? x.startsWith(w) : x === w || (w.length >= 4 && x.startsWith(w)))));
  });
  if (!parecidos.length) return { estado: 'sin_encontrar', candidatos: [] };
  if (parecidos.length > 1) return { estado: 'multiple', candidatos: parecidos.slice(0, 8).map((p) => p.id) };
  return { estado: conInicial ? 'probable' : 'probable', candidatos: [parecidos[0].id] };
}

// ── Importación de la planilla (PDF) ──────────────────────────────────────
// Entrada: por página, los fragmentos de texto con su posición {str, x, y}
// (como los da pdf.js). Sin red ni almacenamiento: el PDF se lee en el
// navegador de quien importa.
export function hashTexto(s) { // FNV-1a 32 bits, estable entre navegadores
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
function agruparLineas(items, tol = 3) {
  const lineas = [];
  [...items].filter((i) => i.str && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x).forEach((it) => {
    const l = lineas.find((x) => Math.abs(x.y - it.y) <= tol);
    if (l) l.items.push(it); else lineas.push({ y: it.y, items: [it] });
  });
  lineas.forEach((l) => l.items.sort((a, b) => a.x - b.x));
  return lineas.sort((a, b) => b.y - a.y);
}
const textoLinea = (its) => its.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();

export function leerEncabezado(paginas) {
  const todo = paginas.map((p) => textoLinea(agruparLineas(p).flatMap((l) => l.items))).join(' ');
  const f = todo.match(/Planilla del (\d{2})\/(\d{2})\/(\d{4})/);
  const fecha = f ? `${f[3]}-${f[2]}-${f[1]}` : null;
  const centro = /Espacio Mimar ?T/i.test(todo) ? 'mimart' : 'desconocido';
  const tipo = /Pacientes activos/i.test(todo) ? 'pacientes-activos' : 'planilla';
  const total = (todo.match(/de (\d+)\s*$/m) || todo.match(/Renglones \d+ a \d+ de (\d+)/) || [])[1];
  return { fecha, centro, tipo, renglonesDeclarados: total ? Number(total) : null, docId: `${centro}_${tipo}_${fecha || 'sin-fecha'}`, mesPlanilla: fecha ? fecha.slice(0, 7) : null };
}

// Filas de las tablas "N.º · Paciente · Anotación transcripta · Lectura de origen".
export function leerFilas(paginas) {
  const filas = [];
  paginas.forEach((items, pi) => {
    const lineas = agruparLineas(items);
    const cab = lineas.find((l) => /Paciente/.test(textoLinea(l.items)) && /Anotaci/.test(textoLinea(l.items)));
    if (!cab) return;
    const xDe = (re) => (cab.items.find((i) => re.test(i.str)) || {}).x;
    const xPac = xDe(/Paciente/), xAno = xDe(/Anotaci/), xLec = xDe(/Lectura/);
    if (xPac == null || xAno == null || xLec == null) return;
    lineas.filter((l) => l.y < cab.y).forEach((l) => {
      const col = { n: [], pac: [], ano: [], lec: [] };
      l.items.forEach((i) => { const x = i.x + 0.5; (x < xPac ? col.n : x < xAno - 2 ? col.pac : x < xLec - 2 ? col.ano : col.lec).push(i); });
      const n = textoLinea(col.n);
      if (!/^\d{1,3}$/.test(n)) return;
      filas.push({ renglon: Number(n), nombre: textoLinea(col.pac), anotacion: textoLinea(col.ano), lectura: textoLinea(col.lec), pagina: pi + 1 });
    });
  });
  return filas.sort((a, b) => a.renglon - b.renglon);
}

// Notas "Al margen" / "Al pie": Referencia · Transcripción literal · Lectura.
export function leerNotas(paginas) {
  const notas = [];
  paginas.forEach((items, pi) => {
    const lineas = agruparLineas(items);
    let seccion = null, cols = null, actual = null;
    lineas.forEach((l) => {
      const t = textoLinea(l.items);
      if (/^Al margen$/i.test(t)) { seccion = 'margen'; cols = null; return; }
      if (/^Al pie$/i.test(t)) { seccion = 'pie'; cols = null; return; }
      if (!seccion) return;
      if (/Referencia/.test(t) && /Transcripci/.test(t)) {
        const xDe = (re) => (l.items.find((i) => re.test(i.str)) || {}).x;
        cols = { tr: xDe(/Transcripci/), lec: xDe(/^Lectura/) };
        return;
      }
      if (!cols || /^Para la carga inicial/i.test(t)) { if (/^Para la carga/i.test(t)) seccion = null; return; }
      const c = { ref: [], tr: [], lec: [] };
      l.items.forEach((i) => { const x = i.x + 0.5; (x < cols.tr - 2 ? c.ref : x < cols.lec - 2 ? c.tr : c.lec).push(i); });
      const ref = textoLinea(c.ref), tr = textoLinea(c.tr), lec = textoLinea(c.lec);
      if (ref) { actual = { seccion, referencia: ref, lineas: tr ? [tr] : [], lectura: lec, pagina: pi + 1 }; notas.push(actual); }
      else if (actual && tr) { actual.lineas.push(tr); if (lec && !actual.lectura) actual.lectura = lec; }
    });
  });
  return notas.map((n) => ({ ...n, texto: n.lineas.join('\n') }));
}

// Lectura de una cifra de la planilla. "185" → 185 (posible $185.000 en
// miles); "120.000" ya está completo. Nunca decide sola que el dinero se cobró.
export function cifras(texto) {
  const out = [];
  const t = (texto || '').replace(/\d+\s*sesi[oó]n(es)?/gi, ' ');
  const re = /\d{1,3}(?:\.\d{3})+|\d+/g;
  let m;
  while ((m = re.exec(t))) {
    const lit = m[0];
    const completo = lit.includes('.');
    const n = Number(lit.replace(/\./g, ''));
    out.push({ literal: lit, valor: n, completo, pesosPropuestos: completo ? n : n * 1000 });
  }
  return out;
}
export const INTERPRETACIONES = {
  monto_acordado: 'Monto acordado', pago_historico: 'Pago histórico', tarifa_sesion: 'Tarifa por sesión',
  voucher: 'Voucher', deuda_anotada: 'Deuda anotada', solo_observacion: 'Solo observación', sin_importe: 'Sin importe',
};
export function mesesMencionados(texto, mesPlanilla) {
  const y = Number((mesPlanilla || '').slice(0, 4)) || new Date().getFullYear();
  const mp = Number((mesPlanilla || '').slice(5, 7)) || 12;
  const out = [];
  const re = /\b(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-záéíóú]*\b/gi;
  let m;
  while ((m = re.exec(texto || ''))) {
    const mm = MESES_ABR[m[1].toLowerCase()];
    // Un mes posterior al de la planilla se lee como del mismo año
    // salvo que la planilla sea de fin de año y el mes sea de principio.
    const anio = mm > mp + 1 ? y - 1 : y;
    out.push(`${anio}-${String(mm).padStart(2, '0')}`);
  }
  return [...new Set(out)];
}
export function clasificarLiteral(t) {
  const s = (t || '').trim();
  if (!s || /^sin anotaci[oó]n$/i.test(s)) return 'blanco';
  if (/^[-–—]$/.test(s)) return 'guion';
  if (/^x$/i.test(s) || /^\[.*\]$/.test(s) || /^[•·]$/.test(s)) return 'marca';
  return 'texto';
}
export function interpretarAnotacion(anotacion, { mesPlanilla } = {}) {
  const t = (anotacion || '').trim();
  const clase = clasificarLiteral(t);
  const nums = cifras(t);
  const ses = t.match(/(\d+)\s*sesi[oó]n(es)?/i);
  const prop = { clase, cifras: nums, sesiones: ses ? Number(ses[1]) : null, periodos: [], faltantes: [], porRevisar: false, motivo: '' };
  if (clase !== 'texto') return { ...prop, interpretacion: 'sin_importe', importe: null, motivo: clase === 'blanco' ? 'Sin anotación' : clase === 'guion' ? 'Guion' : 'Marca sin importe' };
  const mencion = /\b(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)/i.test(t) ? mesesMencionados(t, mesPlanilla) : [];
  if (/vaucher|voucher|vale|gift/i.test(t)) {
    return { ...prop, interpretacion: 'voucher', importe: nums[0] ? nums[0].pesosPropuestos : null, porRevisar: true,
      motivo: nums.length > 1 ? `Tiene ${nums.length} componentes (${nums.map((n) => n.literal).join(' + ')}): revisá cuál es el voucher y qué es el resto.` : 'Voucher histórico: sin código, medio ni canje registrados.',
      faltantes: ['código', 'comprador', 'medio de compra', 'canje'] };
  }
  if (/pag[oó]|abon[oó]|entreg[oó]/i.test(t) && nums.length) {
    return { ...prop, interpretacion: 'pago_historico', importe: nums[0].pesosPropuestos, periodos: mencion, porRevisar: !nums[0].completo,
      faltantes: ['día del cobro', 'medio'], motivo: mencion.length ? `Declara ${mencion.length} ${mencion.length === 1 ? 'mes' : 'meses'} sin desglose.` : 'Pago sin período identificado.' };
  }
  if (/depende|c\/\s*sesi|por sesi/i.test(t) && nums.length) {
    return { ...prop, interpretacion: 'tarifa_sesion', importe: nums[0].pesosPropuestos, motivo: 'Valor por sesión: por sí solo no genera un cobro.' };
  }
  if (/debe/i.test(t)) return { ...prop, interpretacion: 'deuda_anotada', importe: nums[0] ? nums[0].pesosPropuestos : null, periodos: mencion, motivo: 'Deuda anotada.' };
  if (!nums.length) return { ...prop, interpretacion: 'solo_observacion', importe: null, motivo: 'Texto sin importe.' };
  const ambiguo = /\(|regal/i.test(t) || nums.length > 1 || mencion.length > 0;
  return { ...prop, interpretacion: /regal/i.test(t) ? 'voucher' : 'monto_acordado', importe: nums[0].pesosPropuestos, periodos: mencion,
    porRevisar: ambiguo, motivo: ambiguo ? 'Anotación con texto adicional: revisá qué representa.' : (nums[0].completo ? 'Importe completo.' : `Propuesta en miles: ${nums[0].literal} → ${formatearPesos(nums[0].pesosPropuestos)}.`) };
}
// Notas: una interpretación por línea (pago, entrega parcial, deuda, tachado).
export function interpretarNota(nota, { mesPlanilla } = {}) {
  return (nota.lineas || [nota.texto]).map((l) => {
    const tachado = /\[tachado\]/i.test(l);
    const periodos = mesesMencionados(l, mesPlanilla);
    const nums = cifras(l);
    let clase = 'observacion';
    if (/entreg/i.test(l)) clase = 'entrega_parcial';
    else if (/pag[oó]|pago/i.test(l)) clase = 'pago';
    else if (/debe/i.test(l)) clase = 'deuda';
    return { linea: l, tachado, clase, periodos, importe: nums[0] ? nums[0].pesosPropuestos : null, cifra: nums[0] || null };
  });
}
export function referenciaRenglones(ref) {
  const m = (ref || '').match(/N\.?º\s*(\d+)/i);
  if (m) return [Number(m[1])];
  const r = (ref || '').match(/renglones?\s+(\d+)\s*(?:y|a)\s*(\d+)/i);
  if (r) { const a = Number(r[1]), b = Number(r[2]); return /\ba\b/.test(ref) ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a, b]; }
  return [];
}
export function claveFila(docId, renglon) { return `${docId}_r${String(renglon).padStart(3, '0')}`; }
export function claveNota(docId, nota) { return `${docId}_n_${nota.seccion}_${hashTexto(normalizarNombre(nota.referencia))}`; }
export const hashFila = (f) => hashTexto([f.renglon, f.nombre, f.anotacion, f.lectura].join('|'));
export const hashNota = (n) => hashTexto([n.seccion, n.referencia, n.texto, n.lectura].join('|'));

// Compara lo leído con lo que ya había en el lote guardado.
export function compararReimportacion(leidas, guardadas) {
  const g = new Map(guardadas.map((x) => [x.clave, x]));
  return leidas.map((x) => {
    const prev = g.get(x.clave);
    return { ...x, situacion: !prev ? 'nuevo' : prev.hash === x.hash ? 'ya_importado' : 'modificado', previo: prev || null };
  });
}
export function resumenLote(items) {
  const r = { leidas: 0, notas: 0, vinculadas: 0, confirmadas: 0, pendientes: 0, omitidas: 0, importes: {} };
  items.forEach((x) => {
    if (x.tipo === 'nota') r.notas++; else r.leidas++;
    if (x.pacienteId) r.vinculadas++;
    if (x.estado === 'confirmada') { r.confirmadas++; if (x.importeConfirmado) r.importes[x.interpretacion] = (r.importes[x.interpretacion] || 0) + x.importeConfirmado; }
    else if (x.estado === 'omitida') r.omitidas++;
    else r.pendientes++;
  });
  return r;
}
