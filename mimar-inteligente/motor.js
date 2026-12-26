// motor.js — Mimar T Inteligente 2.0
// Reglas determinísticas, sin DOM ni Firestore: reciben datos ya leídos y
// devuelven lo que la pantalla tiene que mostrar. Todo se prueba con datos
// ficticios en tests/mimar-inteligente/run-tests.mjs.
//
// Principios (pedido «Mimar T Inteligente 2.0»):
//  · Nunca se da por realizada una sesión solo porque pasó su horario.
//  · Asistencia, atención, pago, entrega y comunicación son estados aparte.
//  · No se inventan datos: lo que falta se muestra como faltante.
import {
  ZONA_HORARIA, fechaISOEnZona, sumarDiasISO, esActiva, resolverTelefonoConFallback,
  pacienteMatchKey, encadenarSesiones, formatearARS,
} from "./mimar-inteligente-logic.js";
import { franjasDelDia, aMin, aHora } from "./grilla-tiempo.js";
import { boxesParaFecha, nombreCorto } from "./boxes-grilla.js";

export const MIN = 60000;
export const HORA = 60 * MIN;
export const DIA = 24 * HORA;
export const PROFESIONALES = ["Gimena", "Cristina"];

// ── Fechas y horas ──────────────────────────────────────────────────────
export function fechaValida(f) {
  const s = String(f || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 2020 && y <= 2100;
}
export function horaValida(h) {
  return /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(h || "").trim());
}
export const normalizarHora = (h) => (horaValida(h) ? String(h).trim().padStart(5, "0") : null);
// Instante (ms) de una fecha+hora de Argentina (UTC−3 fijo, sin horario de verano).
export function instanteAR(fecha, hora) {
  if (!fechaValida(fecha) || !horaValida(hora)) return null;
  return new Date(`${fecha}T${normalizarHora(hora)}:00-03:00`).getTime();
}
export function horaDeMs(ms) {
  if (ms == null) return "—";
  return new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA_HORARIA }).format(ms);
}
export function minutosDelDia(ms) {
  const p = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA_HORARIA }).formatToParts(ms);
  const h = Number(p.find((x) => x.type === "hour").value) % 24;
  return h * 60 + Number(p.find((x) => x.type === "minute").value);
}
export function diaSemanaISO(fechaISO) {
  const [y, m, d] = fechaISO.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export function fechaLarga(fechaISO) {
  if (!fechaValida(fechaISO)) return "Fecha sin registrar";
  const [, m, d] = fechaISO.split("-").map(Number);
  return `${DIAS[diaSemanaISO(fechaISO)]} ${d} de ${MESES[m - 1]}`;
}
export function fechaCorta(fechaISO) {
  if (!fechaValida(fechaISO)) return "—";
  const [, m, d] = fechaISO.split("-");
  return `${d}/${m}`;
}
export function etiquetaDia(fechaISO, hoyISO) {
  if (fechaISO === hoyISO) return "Hoy";
  if (fechaISO === sumarDiasISO(hoyISO, 1)) return "Mañana";
  if (fechaISO === sumarDiasISO(hoyISO, -1)) return "Ayer";
  const t = fechaLarga(fechaISO);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function duracionTexto(ms) {
  if (ms == null) return "—";
  const neg = ms < 0;
  const total = Math.round(Math.abs(ms) / MIN);
  const h = Math.floor(total / 60), m = total % 60;
  const t = h ? `${h} h${m ? ` ${String(m).padStart(2, "0")} min` : ""}` : `${m} min`;
  return neg ? `hace ${t}` : t;
}
const msDe = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  const n = Date.parse(v);
  return Number.isNaN(n) ? null : n;
};
export { msDe };

// ── Servicios que NO son sesión de tratamiento (mismo criterio que admin) ─
export const NO_CUENTA_RE = /jornada\s*doc|\bdoc\b|doctora|\bdra\b|consulta\s*inicial|bronce|radiante|depila|maquillaje|perfilado/i;

// ── Bloqueos de admin guardados como reservas (mismo criterio que admin) ─
export function esBloqueoAdmin(d = {}) {
  const textos = [d.nombreLimpio, d.clienteNombre, d.nombre, d.cliente, d.displayName, d.title, d.servicio]
    .map((v) => (v || "").toString().trim().toLowerCase()).filter(Boolean);
  const tel = String(d.phone ?? d.telefono ?? "").replace(/\D/g, "");
  const dni = String(d.dni ?? d.clienteDni ?? d.documento ?? "").replace(/\D/g, "");
  const menciona = textos.some((t) => /bloquead[oa].*admin|admin.*bloquead[oa]/i.test(t));
  return menciona || (textos.includes("no disponible") && !tel && !dni);
}

// ── Boxes: nombres reales de la Grilla (configuracion/boxesGrilla) ───────
export function nombreBox(boxId, fecha, configBoxes) {
  if (!boxId) return null;
  try {
    const b = boxesParaFecha(configBoxes || null, fechaValida(fecha) ? fecha : "9999-12-31").find((x) => x.id === boxId);
    if (b) return b.title || nombreCorto(b) || boxId;
  } catch (_) { /* config rara: se muestra el id */ }
  return boxId;
}
export function boxesDelDia(fecha, configBoxes) {
  try { return boxesParaFecha(configBoxes || null, fecha).map((b) => ({ id: b.id, nombre: b.title || nombreCorto(b) })); }
  catch (_) { return []; }
}

// ── Turno unificado (reservas, consultas iniciales y depilación) ────────
// recepcion = { llegadaMs, inicioMs, finMs, ausenteMs, confirmadaMs, por }
// es el único campo nuevo que escribe la app en el turno: estado de
// asistencia y atención, separado del estado del turno (activo/cancelado),
// del pago y de la comunicación.
export function turnoDesde(coleccion, id, data, ctx = {}) {
  const d = data || {};
  const esDepi = coleccion === "reservasDepi";
  const esConsulta = coleccion === "consultas";
  const nombre = (d.nombreLimpio || d.nombre || d.paciente || d.clienteNombre || d.cliente || "").toString().trim() || null;
  const dni = (d.dni || d.clienteDni || d.documento || "").toString().replace(/\D/g, "") || null;
  const telPropio = d.phone || d.telefono || d.whatsapp || null;
  const telefono = resolverTelefonoConFallback(telPropio, dni, ctx.clientesPorDni || null);
  const fecha = fechaValida(d.fecha) ? d.fecha : null;
  const horaCruda = (d.hora || "").toString().trim();
  const hora = normalizarHora(horaCruda);
  const problemas = [];
  if (!d.fecha) problemas.push("sin fecha");
  else if (!fecha) problemas.push(`fecha inválida (${String(d.fecha).slice(0, 20)})`);
  if (!horaCruda) problemas.push("sin hora");
  else if (!hora) problemas.push(`hora inválida (${horaCruda.slice(0, 10)})`);
  const durCruda = d.duracionMinutos !== undefined ? d.duracionMinutos : d.duracion;
  const durReg = Number(durCruda) > 0 && Number(durCruda) <= 600 ? Math.round(Number(durCruda)) : null;
  const duracion = durReg || (esDepi ? 30 : 60);
  const inicioMs = instanteAR(fecha, hora);
  const finMs = inicioMs != null ? inicioMs + duracion * MIN : null;
  const estadoBruto = d.estado || d.status || (esConsulta ? "pendiente" : "");
  const activa = esActiva(coleccion, estadoBruto);
  const rec = d.recepcion && typeof d.recepcion === "object" ? d.recepcion : {};
  const servicio = (d.servicio || d.combo || (esConsulta ? "Consulta inicial" : "") || "").toString().trim() || null;
  const boxId = d.box || null;
  return {
    key: `${coleccion}::${id}`,
    coleccion, id, nombre, dni, telefono,
    telefonoDeFicha: !String(telPropio || "").trim() && !!telefono,
    pacienteKey: pacienteMatchKey({ dni, nombre }),
    servicio,
    cuentaComoSesion: !esDepi && !esConsulta && !NO_CUENTA_RE.test(servicio || ""),
    boxId, box: nombreBox(boxId, fecha, ctx.configBoxes),
    profesional: d.atendidoPor || (esDepi ? null : null),
    fecha, hora, inicioMs, finMs, duracion, duracionEstimada: !durReg,
    problemas, valida: !problemas.length,
    estadoBruto, activa,
    esDepi, esConsulta,
    duo: d.duo === true, duoNombre2: d.duoNombre2 || null,
    detalle: (d.detalleSesion || "").toString(),
    detalle2: (d.detalleSesion2 || "").toString(),
    tieneDetalle: !!String(d.detalleSesion || "").trim() && (!(d.duo === true) || !!String(d.detalleSesion2 || "").trim()),
    recepcion: {
      llegadaMs: msDe(rec.llegadaMs), inicioMs: msDe(rec.inicioMs), finMs: msDe(rec.finMs),
      ausenteMs: msDe(rec.ausenteMs), confirmadaMs: msDe(rec.confirmadaMs), por: rec.por || null,
    },
    creadoMs: msDe(d.createdAt) ?? msDe(d.timestamp) ?? null,
    bloqueo: esBloqueoAdmin(d),
  };
}

// ── Estado de asistencia/atención (nunca «realizada» solo por la hora) ──
export const ESTADOS = {
  cancelado: { txt: "Cancelado", tono: "gris" },
  ausente: { txt: "No asistió", tono: "rojo" },
  finalizada: { txt: "Atención finalizada", tono: "verde" },
  en_atencion: { txt: "En atención", tono: "verde" },
  llego: { txt: "Llegó · esperando", tono: "azul" },
  en_horario: { txt: "En horario · sin llegada registrada", tono: "ambar" },
  por_llegar: { txt: "Por llegar", tono: "neutro" },
  sin_registro: { txt: "Horario terminado · sin registro", tono: "ambar" },
  sin_fecha: { txt: "Fecha u hora inválida", tono: "rojo" },
};
export function estadoTurno(t, ahora) {
  if (!t.activa) return "cancelado";
  const r = t.recepcion || {};
  if (r.ausenteMs) return "ausente";
  if (r.finMs) return "finalizada";
  if (r.inicioMs) return "en_atencion";
  if (r.llegadaMs) return "llego";
  if (t.inicioMs == null) return "sin_fecha";
  if (ahora < t.inicioMs) return "por_llegar";
  if (ahora < t.finMs) return "en_horario";
  return "sin_registro";
}

// ── Visitas: tramos encadenados de una paciente (cambio de box) ─────────
export function visitasDe(turnos) {
  const porPac = new Map();
  for (const t of turnos) {
    if (t.bloqueo) continue;
    const k = `${t.fecha || "?"}|${t.pacienteKey}`;
    if (!porPac.has(k)) porPac.set(k, []);
    porPac.get(k).push(t);
  }
  const visitas = [];
  for (const tramos of porPac.values()) {
    const conHora = tramos.filter((t) => t.inicioMs != null);
    const sinHora = tramos.filter((t) => t.inicioMs == null);
    const activos = conHora.filter((t) => t.activa);
    const cancelados = conHora.filter((t) => !t.activa);
    for (const cadena of encadenarSesiones(activos)) visitas.push(armarVisita(cadena));
    for (const t of cancelados) visitas.push(armarVisita([t]));
    for (const t of sinHora) visitas.push(armarVisita([t]));
  }
  return visitas.sort((a, b) => (a.inicioMs ?? Infinity) - (b.inicioMs ?? Infinity) || String(a.nombre).localeCompare(String(b.nombre), "es"));
}
function armarVisita(tramos) {
  const t0 = tramos[0];
  const ult = tramos[tramos.length - 1];
  const rec = { llegadaMs: null, inicioMs: null, finMs: null, ausenteMs: null, confirmadaMs: null, por: null };
  for (const t of tramos) for (const k of Object.keys(rec)) if (rec[k] == null && t.recepcion[k] != null) rec[k] = t.recepcion[k];
  const servicios = [...new Set(tramos.map((t) => t.servicio).filter(Boolean))];
  const boxes = [...new Set(tramos.map((t) => t.box).filter(Boolean))];
  const prof = tramos.map((t) => t.profesional).find(Boolean) || null;
  return {
    key: t0.key, tramos, principal: t0,
    coleccion: t0.coleccion, id: t0.id,
    nombre: t0.nombre, dni: t0.dni, telefono: tramos.map((t) => t.telefono).find(Boolean) || null,
    pacienteKey: t0.pacienteKey,
    servicio: servicios.join(" + ") || null, servicios, boxes, box: boxes.join(" → ") || null,
    boxIds: [...new Set(tramos.map((t) => t.boxId).filter(Boolean))],
    profesional: prof,
    fecha: t0.fecha, hora: t0.hora, inicioMs: t0.inicioMs, finMs: ult.finMs,
    activa: t0.activa, valida: tramos.every((t) => t.valida), problemas: [...new Set(tramos.flatMap((t) => t.problemas))],
    esDepi: t0.esDepi, esConsulta: t0.esConsulta,
    cuentaComoSesion: tramos.some((t) => t.cuentaComoSesion),
    duo: tramos.some((t) => t.duo),
    tieneDetalle: tramos.every((t) => t.tieneDetalle || t.esDepi),
    sinDetalle: tramos.filter((t) => !t.esDepi && !t.tieneDetalle),
    recepcion: rec,
  };
}

// ── «Ahora» y «Próxima llegada» ─────────────────────────────────────────
// Ahora: quienes están dentro de su horario o con atención iniciada y sin
// finalizar. Próxima llegada: la próxima persona que todavía no llegó,
// aunque haya sesiones en curso (el turno en curso nunca la tapa).
export function seccionAhora(visitas, ahora) {
  return visitas.filter((v) => {
    if (!v.activa || v.recepcion.ausenteMs || v.recepcion.finMs) return false;
    if (v.recepcion.inicioMs) return true;
    return v.inicioMs != null && v.inicioMs <= ahora && ahora < v.finMs;
  }).map((v) => ({ ...v, estado: estadoTurno({ ...v.principal, recepcion: v.recepcion, activa: v.activa, inicioMs: v.inicioMs, finMs: v.finMs }, ahora), restanteMs: v.finMs != null ? v.finMs - ahora : null }));
}
export function proximaLlegada(visitas, ahora) {
  const futuras = visitas.filter((v) => v.activa && v.inicioMs != null && v.inicioMs > ahora && !v.recepcion.llegadaMs && !v.recepcion.ausenteMs);
  if (!futuras.length) return null;
  const primero = Math.min(...futuras.map((v) => v.inicioMs));
  const grupo = futuras.filter((v) => v.inicioMs === primero);
  return { inicioMs: primero, faltaMs: primero - ahora, visitas: grupo };
}
export const UMBRALES_DEFECTO = [30, 15, 5];
export function nivelAlerta(faltaMs, umbrales = UMBRALES_DEFECTO) {
  const [a, b, c] = [...umbrales].map(Number).sort((x, y) => y - x);
  const m = faltaMs / MIN;
  if (m <= 0) return "ahora";
  if (m <= c) return "u5";
  if (m <= b) return "u15";
  if (m <= a) return "u30";
  return "tranquilo";
}

// ── Superposiciones (misma box, dos pacientes distintas, mismo horario) ─
export function superposiciones(turnos) {
  const activos = turnos.filter((t) => t.activa && !t.bloqueo && t.boxId && t.inicioMs != null && !t.recepcion.ausenteMs);
  const out = [];
  const vistos = new Set();
  for (let i = 0; i < activos.length; i++) {
    for (let j = i + 1; j < activos.length; j++) {
      const a = activos[i], b = activos[j];
      if (a.boxId !== b.boxId || a.fecha !== b.fecha || a.pacienteKey === b.pacienteKey) continue;
      if (a.duo || b.duo) continue;
      if (a.inicioMs < b.finMs && b.inicioMs < a.finMs) {
        const id = [a.key, b.key].sort().join("|");
        if (vistos.has(id)) continue;
        vistos.add(id);
        out.push({ id, a, b, box: a.box, fecha: a.fecha, desdeMs: Math.max(a.inicioMs, b.inicioMs) });
      }
    }
  }
  return out;
}

// ── Kits: etapas, importes y controles ──────────────────────────────────
export const ETAPAS_KIT = {
  nuevo: { txt: "Nuevo", tono: "violeta", orden: 0 },
  revision: { txt: "Pendiente de revisión", tono: "ambar", orden: 1 },
  preparacion: { txt: "En preparación", tono: "azul", orden: 2 },
  listo: { txt: "Listo para entregar", tono: "verde", orden: 3 },
  avisada: { txt: "Paciente avisada", tono: "verde", orden: 4 },
  entregado: { txt: "Entregado", tono: "gris", orden: 5 },
  cancelado: { txt: "Cancelado", tono: "rojo", orden: 6 },
};
// Compatibilidad con el panel: estado sigue siendo pendiente/listo/entregado
// (+ cancelado); la etapa fina vive en «etapa».
export const ESTADO_PANEL_DE_ETAPA = { nuevo: "pendiente", revision: "pendiente", preparacion: "pendiente", listo: "listo", avisada: "listo", entregado: "entregado", cancelado: "cancelado" };
export function etapaKit(d, ahora) {
  const est = String(d.estado || "pendiente").toLowerCase();
  if (/cancel|anulad/.test(est)) return "cancelado";
  if (est === "entregado") return "entregado";
  const etapa = d.etapa && ETAPAS_KIT[d.etapa] ? d.etapa : null;
  if (est === "listo") return etapa === "avisada" ? "avisada" : "listo";
  if (etapa && ["nuevo", "revision", "preparacion"].includes(etapa)) return etapa;
  const creado = msDe(d.fecha) ?? msDe(d.createdAt);
  return creado != null && ahora - creado < 6 * HORA ? "nuevo" : "revision";
}
export function kitDesde(id, data, ahora, ctx = {}) {
  const d = data || {};
  const det = Array.isArray(d.productosDetalle) ? d.productosDetalle : [];
  const lineas = new Map();
  for (const p of det) {
    const nombre = String(p?.nombre || "Producto sin nombre").trim();
    const precio = p?.precio != null && p?.precio !== "" && Number.isFinite(Number(p.precio)) ? Number(p.precio) : null;
    const n = Math.floor(Number(p?.cantidad));
    const cant = Number.isFinite(n) && n >= 1 ? n : 1;
    const k = `${nombre}::${precio ?? "?"}`;
    if (!lineas.has(k)) lineas.set(k, { nombre, precioUnitario: precio, cantidad: 0, subtotal: 0, sinPrecio: precio == null });
    const l = lineas.get(k);
    l.cantidad += cant;
    if (precio != null) l.subtotal += precio * cant;
  }
  const items = [...lineas.values()];
  if (!items.length && Array.isArray(d.productos)) for (const nombre of d.productos.filter(Boolean)) items.push({ nombre: String(nombre), precioUnitario: null, cantidad: 1, subtotal: 0, sinPrecio: true });
  const totalReg = typeof d.totalPedido === "number" && Number.isFinite(d.totalPedido) ? d.totalPedido : null;
  const suma = items.length && items.every((l) => !l.sinPrecio) ? items.reduce((t, l) => t + l.subtotal, 0) : null;
  const descuento = typeof d.descuento === "number" && d.descuento > 0 ? d.descuento : 0;
  const total = totalReg ?? (suma != null ? suma - descuento : null);
  const pagos = Array.isArray(d.pagos) ? d.pagos.filter((p) => Number(p?.monto) > 0) : [];
  const abonado = pagos.reduce((t, p) => t + Math.round(Number(p.monto) || 0), 0);
  const saldo = total != null ? Math.round(total - abonado) : null;
  const telefono = resolverTelefonoConFallback(d.phone || d.telefono, String(d.dni || "").replace(/\D/g, ""), ctx.clientesPorDni || null);
  const telDig = String(telefono || "").replace(/\D/g, "");
  const creadoMs = msDe(d.fecha) ?? msDe(d.createdAt);
  const etapa = etapaKit(d, ahora);
  const historial = (Array.isArray(d.etapas) ? d.etapas : []).map((e) => ({ etapa: e.etapa, ms: msDe(e.ms), por: e.por || null })).filter((e) => e.ms).sort((a, b) => b.ms - a.ms);
  return {
    id, key: `pedidosKit::${id}`, coleccion: "pedidosKit",
    nombre: String(d.nombrePaciente || d.nombre || "").trim() || "Paciente sin nombre",
    dni: String(d.dni || "").replace(/\D/g, "") || null,
    telefono, telefonoValido: telDig.length >= 10,
    items, cantidad: items.reduce((t, l) => t + l.cantidad, 0),
    totalRegistrado: totalReg, sumaProductos: suma, descuento,
    diferencia: totalReg != null && suma != null && Math.round(totalReg) !== Math.round(suma - descuento) && Math.round(totalReg) !== Math.round(suma) ? { registrado: totalReg, calculado: suma - descuento } : null,
    total, totalTexto: total != null ? formatearARS(total) : "Sin total",
    abonado, abonadoTexto: formatearARS(abonado), saldo, saldoTexto: saldo != null ? formatearARS(Math.max(0, saldo)) : "—",
    pagos: pagos.map((p) => ({ monto: Math.round(Number(p.monto)), fecha: p.fecha || null })),
    estadoPanel: String(d.estado || "pendiente"), etapa, etapaTxt: ETAPAS_KIT[etapa].txt,
    creadoMs, entregadoMs: msDe(d.entregadoAt) ?? (etapa === "entregado" ? msDe(d.updatedAt) : null),
    entrega: d.entrega || d.lugarEntrega || null,
    observaciones: d.observaciones || d.notas || null,
    historial,
    firma: `${String(d.dni || telDig || "").trim()}|${items.map((l) => `${l.nombre}x${l.cantidad}`).sort().join(",")}`,
  };
}
export function controlesKit(k, kits, ahora) {
  const out = [];
  const abierto = !["entregado", "cancelado"].includes(k.etapa);
  if (k.items.some((l) => l.sinPrecio)) out.push({ tipo: "sin_precio", txt: "Hay productos sin precio" });
  if (k.diferencia) out.push({ tipo: "diferencia", txt: `El total guardado (${formatearARS(k.diferencia.registrado)}) no coincide con la suma de productos (${formatearARS(k.diferencia.calculado)})` });
  if (abierto && k.creadoMs && ahora - k.creadoMs > 7 * DIA) out.push({ tipo: "antiguo", txt: `Pedido abierto hace ${Math.floor((ahora - k.creadoMs) / DIA)} días` });
  if (k.etapa === "entregado" && k.saldo > 0) out.push({ tipo: "saldo", txt: `Entregado con saldo pendiente de ${formatearARS(k.saldo)}` });
  if (abierto && !k.telefonoValido) out.push({ tipo: "sin_tel", txt: "Sin teléfono válido para avisarle" });
  if (abierto && k.firma.length > 3) {
    const dup = kits.find((o) => o.id !== k.id && o.firma === k.firma && o.etapa !== "cancelado" && Math.abs((o.creadoMs || 0) - (k.creadoMs || 0)) < 3 * DIA);
    if (dup) out.push({ tipo: "duplicado", txt: `Posible pedido duplicado (mismo contenido que el de ${dup.creadoMs ? fechaCorta(fechaISOEnZona(dup.creadoMs)) : "otra fecha"})`, otroId: dup.id });
  }
  return out;
}

// ── Motor de prioridades: «¿Qué tengo que resolver ahora?» ───────────────
export const NIVELES = {
  urgente: { txt: "Urgente", icono: "🔴", orden: 0 },
  hoy: { txt: "Resolver hoy", icono: "🟠", orden: 1 },
  proximo: { txt: "Próximamente", icono: "🟡", orden: 2 },
  resuelto: { txt: "Resuelto", icono: "🟢", orden: 3 },
};
// estadosPend: { [id]: { estado: 'pospuesto'|'revisar'|'resuelto', hastaMs, responsable, por, ms } }
export function prioridades({ hoyISO, ahora, visitasHoy = [], visitasAnteriores = [], visitasManana = [], turnosHoy = [], kits = [], enviosPendientes = [], contactos = {}, estadosPend = {}, config = {} }) {
  const lista = [];
  const add = (p) => lista.push(p);
  const toleranciaLlegada = (Number(config.toleranciaLlegadaMin) || 10) * MIN;

  for (const v of visitasHoy) {
    if (!v.activa) continue;
    const r = v.recepcion;
    if (!v.valida) add({ id: `invalido:${v.key}`, nivel: "hoy", tipo: "dato", titulo: `Revisar fecha u hora de ${v.nombre || "un turno"}`, porque: `El turno tiene ${v.problemas.join(" y ")}. Así no puede ubicarse en la agenda.`, ref: v.key, acciones: ["abrir"] });
    if (v.inicioMs != null && !r.llegadaMs && !r.ausenteMs && !r.inicioMs && !r.finMs && ahora - v.inicioMs > toleranciaLlegada && ahora < v.finMs + 2 * HORA) {
      add({ id: `llegada:${v.key}`, nivel: "urgente", tipo: "llegada", titulo: `¿Llegó ${v.nombre || "la paciente"}?`, porque: `Su turno empezó a las ${v.hora} y no hay llegada registrada.`, ref: v.key, acciones: ["llegada", "ausente", "abrir"] });
    }
    if (!v.esDepi && !v.profesional && v.inicioMs != null && v.inicioMs - ahora < 2 * HORA && !r.ausenteMs) {
      add({ id: `prof:${v.key}`, nivel: v.inicioMs <= ahora ? "hoy" : "proximo", tipo: "profesional", titulo: `${v.nombre || "Paciente"} sin profesional asignada`, porque: `Turno de las ${v.hora}${v.servicio ? ` · ${v.servicio}` : ""}. Nadie figura como responsable.`, ref: v.key, acciones: ["asignar", "abrir"] });
    }
  }
  const sinDetalle = (v, nivel) => {
    for (const t of v.sinDetalle) {
      const terminado = v.recepcion.finMs || (t.finMs != null && t.finMs <= ahora);
      if (!terminado || v.recepcion.ausenteMs || !v.activa) continue;
      add({ id: `detalle:${t.key}`, nivel, tipo: "detalle", titulo: `Cargar detalle de ${t.nombre || "la sesión"}`, porque: `${t.fecha === hoyISO ? "Hoy" : fechaCorta(t.fecha)} ${t.hora} · ${t.servicio || "sesión"}${t.box ? ` · ${t.box}` : ""}. La sesión terminó y no tiene detalle cargado.`, ref: t.key, acciones: ["detalle", "abrir"] });
    }
  };
  visitasHoy.forEach((v) => sinDetalle(v, "hoy"));
  visitasAnteriores.forEach((v) => sinDetalle(v, "urgente"));

  for (const s of superposiciones(turnosHoy)) {
    add({ id: `super:${s.id}`, nivel: "urgente", tipo: "superposicion", titulo: `Posible superposición en ${s.box || "un box"}`, porque: `${s.a.nombre || "Paciente"} (${s.a.hora}) y ${s.b.nombre || "Paciente"} (${s.b.hora}) comparten el box en el mismo horario.`, ref: s.a.key, ref2: s.b.key, acciones: ["abrir"] });
  }

  const minutoAhora = minutosDelDia(ahora);
  for (const v of visitasManana) {
    if (!v.activa || v.esConsulta && !v.valida) continue;
    if (v.recepcion.confirmadaMs) continue;
    const c = contactos[`${v.coleccion}_${v.id}__${v.fecha}_${v.hora}_confirmacion`];
    const enviado = c && c.estado === "enviado";
    add({ id: `confirmar:${v.key}:${v.fecha}_${v.hora}`, nivel: minutoAhora >= 17 * 60 ? "urgente" : "hoy", tipo: "confirmacion", titulo: `Confirmar turno de mañana: ${v.nombre || "Paciente"}`, porque: enviado ? `Se le escribió y todavía no se registró su confirmación (${v.hora}).` : `Turno de mañana ${v.hora}${v.servicio ? ` · ${v.servicio}` : ""}. Todavía no está confirmado.`, ref: v.key, acciones: v.telefono ? ["whatsapp", "confirmada", "abrir"] : ["confirmada", "abrir"] });
  }

  for (const k of kits) {
    const cs = controlesKit(k, kits, ahora);
    if (["entregado", "cancelado"].includes(k.etapa) && !cs.some((c) => c.tipo === "saldo")) continue;
    if (k.etapa === "nuevo" || k.etapa === "revision") add({ id: `kit:${k.id}:${k.etapa}`, nivel: cs.some((c) => c.tipo === "antiguo") ? "urgente" : "hoy", tipo: "kit", titulo: `Revisar pedido de kit de ${k.nombre}`, porque: `${k.etapaTxt} · ${k.cantidad} producto${k.cantidad === 1 ? "" : "s"} · ${k.totalTexto}.`, ref: k.key, acciones: ["kit", "abrir"] });
    else if (k.etapa === "preparacion") add({ id: `kit:${k.id}:preparacion`, nivel: "hoy", tipo: "kit", titulo: `Terminar de preparar el kit de ${k.nombre}`, porque: "Está en preparación.", ref: k.key, acciones: ["kit", "abrir"] });
    else if (k.etapa === "listo") add({ id: `kit:${k.id}:listo`, nivel: "hoy", tipo: "kit", titulo: `Avisar a ${k.nombre} que su kit está listo`, porque: k.telefonoValido ? "El kit está listo para entregar y la paciente todavía no fue avisada." : "El kit está listo, pero no hay teléfono válido.", ref: k.key, acciones: k.telefonoValido ? ["whatsapp", "kit", "abrir"] : ["kit", "abrir"] });
    for (const c of cs) {
      if (["sin_precio", "diferencia", "saldo", "duplicado"].includes(c.tipo)) add({ id: `kitctl:${k.id}:${c.tipo}`, nivel: c.tipo === "saldo" || c.tipo === "duplicado" ? "hoy" : "proximo", tipo: "kit_control", titulo: `${k.nombre}: ${c.txt.charAt(0).toLowerCase()}${c.txt.slice(1)}`, porque: "Control automático del pedido de kit.", ref: k.key, acciones: ["abrir"] });
    }
  }

  for (const e of enviosPendientes) {
    add({ id: `envio:${e.idContacto}`, nivel: "urgente", tipo: "envio", titulo: `¿Enviaste el mensaje a ${e.nombre || "la paciente"}?`, porque: `Se abrió WhatsApp ${duracionTexto(e.creadoMs - ahora)} y todavía no se confirmó si salió.${e.error ? " El último intento de guardar falló." : ""}`, ref: e.ref || null, envio: e.idContacto, acciones: ["envio_si", "envio_no"] });
  }

  // Estados manuales (posponer / revisar más tarde / responsable / resuelto)
  const vistos = new Set();
  const out = [];
  for (const p of lista) {
    if (vistos.has(p.id)) continue;
    vistos.add(p.id);
    const est = estadosPend[p.id];
    const q = { ...p, responsable: est?.responsable || null };
    if (est?.estado === "resuelto") { q.nivel = "resuelto"; q.resueltoPor = est.por || null; q.resueltoMs = est.ms || null; }
    else if (est?.estado === "pospuesto" && est.hastaMs > ahora) continue;
    else if (est?.estado === "revisar") { q.nivel = "proximo"; q.revisar = true; }
    out.push(q);
  }
  // Resueltos de hoy guardados a mano que ya no aparecen como pendiente
  for (const [id, est] of Object.entries(estadosPend)) {
    if (est?.estado === "resuelto" && !vistos.has(id) && est.ms && fechaISOEnZona(est.ms) === hoyISO && est.titulo) {
      out.push({ id, nivel: "resuelto", tipo: est.tipo || "manual", titulo: est.titulo, porque: "Marcado como resuelto.", resueltoPor: est.por || null, resueltoMs: est.ms, acciones: [], ref: est.ref || null });
    }
  }
  return out.sort((a, b) => NIVELES[a.nivel].orden - NIVELES[b.nivel].orden || String(a.titulo).localeCompare(String(b.titulo), "es"));
}
export function contarNiveles(lista) {
  const c = { urgente: 0, hoy: 0, proximo: 0, resuelto: 0 };
  lista.forEach((p) => { c[p.nivel]++; });
  return c;
}

// ── Preparar mi día ─────────────────────────────────────────────────────
export function prepararDia({ fecha, visitas, turnos, kits = [], horarioConfig = null, configBoxes = null, cristina = null, ahora }) {
  const activas = visitas.filter((v) => v.activa && !v.esConsulta || v.activa && v.esConsulta);
  const vigentes = activas.filter((v) => v.activa && v.inicioMs != null);
  const tratamientos = new Map();
  vigentes.forEach((v) => v.servicios.forEach((s) => tratamientos.set(s, (tratamientos.get(s) || 0) + 1)));
  const profes = new Map();
  vigentes.forEach((v) => { const p = v.profesional || (v.esDepi ? "Depilación" : "Sin asignar"); profes.set(p, (profes.get(p) || 0) + 1); });
  const franjas = franjasDelDia(horarioConfig, diaSemanaISO(fecha));
  const boxes = boxesDelDia(fecha, configBoxes);
  const usadosIds = new Set(turnos.filter((t) => t.activa && !t.bloqueo && t.boxId).map((t) => t.boxId));
  const extras = [...usadosIds].filter((id) => !boxes.some((b) => b.id === id)).map((id) => ({ id, nombre: nombreBox(id, fecha, configBoxes) }));
  const filasBox = [...boxes, ...extras].map((b) => {
    const bloques = turnos.filter((t) => t.activa && !t.bloqueo && t.boxId === b.id && t.inicioMs != null)
      .map((t) => ({ key: t.key, nombre: t.nombre, servicio: t.servicio, desde: minutosDelDia(t.inicioMs), hasta: minutosDelDia(t.inicioMs) + t.duracion, profesional: t.profesional, estado: estadoTurno(t, ahora) }))
      .sort((x, y) => x.desde - y.desde);
    const ocupado = unirIntervalos(bloques.map((x) => [x.desde, x.hasta]));
    const libres = [];
    for (const f of franjas) {
      let cursor = f.desde;
      for (const [a, z] of ocupado) {
        if (z <= cursor || a >= f.hasta) continue;
        if (a > cursor && a - cursor >= 30) libres.push([cursor, Math.min(a, f.hasta)]);
        cursor = Math.max(cursor, z);
      }
      if (f.hasta - cursor >= 30) libres.push([cursor, f.hasta]);
    }
    const minOcupados = ocupado.reduce((t, [a, z]) => t + (z - a), 0);
    return { id: b.id, nombre: b.nombre, bloques, libres, minOcupados, usado: bloques.length > 0 };
  });
  const filasProf = [...new Set(vigentes.map((v) => v.profesional || (v.esDepi ? "Depilación" : "Sin asignar")))].map((p) => ({
    nombre: p,
    bloques: vigentes.filter((v) => (v.profesional || (v.esDepi ? "Depilación" : "Sin asignar")) === p)
      .map((v) => ({ key: v.key, nombre: v.nombre, servicio: v.servicio, desde: minutosDelDia(v.inicioMs), hasta: minutosDelDia(v.finMs), estado: estadoTurno({ ...v.principal, recepcion: v.recepcion, inicioMs: v.inicioMs, finMs: v.finMs }, ahora) })),
  }));
  const inicioDia = franjas.length ? Math.min(...franjas.map((f) => f.desde)) : 8 * 60;
  const finDia = franjas.length ? Math.max(...franjas.map((f) => f.hasta)) : 21 * 60;
  const rangoMin = Math.min(inicioDia, ...filasBox.flatMap((f) => f.bloques.map((x) => x.desde)));
  const rangoMax = Math.max(finDia, ...filasBox.flatMap((f) => f.bloques.map((x) => x.hasta)));
  const conflictos = superposiciones(turnos);
  const sinConfirmar = vigentes.filter((v) => !v.recepcion.confirmadaMs && (v.inicioMs > ahora));
  const kitsPreparar = kits.filter((k) => ["nuevo", "revision", "preparacion"].includes(k.etapa));
  const kitsEntregar = kits.filter((k) => ["listo", "avisada"].includes(k.etapa));
  const alertas = [];
  if (conflictos.length) alertas.push(`${conflictos.length} posible${conflictos.length === 1 ? "" : "s"} superposición${conflictos.length === 1 ? "" : "es"} de box.`);
  const sinProf = vigentes.filter((v) => !v.esDepi && !v.profesional).length;
  if (sinProf) alertas.push(`${sinProf} turno${sinProf === 1 ? "" : "s"} sin profesional asignada.`);
  const invalidos = visitas.filter((v) => !v.valida).length;
  if (invalidos) alertas.push(`${invalidos} turno${invalidos === 1 ? "" : "s"} con fecha u hora inválida.`);
  const sinTel = sinConfirmar.filter((v) => !v.telefono).length;
  if (sinTel) alertas.push(`${sinTel} paciente${sinTel === 1 ? "" : "s"} sin teléfono para confirmar.`);
  if (cristina && (cristina.manana || cristina.tarde)) alertas.push(`Viene Cristina ${cristina.manana && cristina.tarde ? "mañana y tarde" : cristina.manana ? "a la mañana" : "a la tarde"}.`);
  return {
    fecha,
    total: vigentes.length,
    pacientes: new Set(vigentes.map((v) => v.pacienteKey)).size,
    canceladas: visitas.filter((v) => !v.activa).length,
    primera: vigentes.length ? vigentes[0].hora : null,
    ultima: vigentes.length ? horaDeMs(Math.max(...vigentes.map((v) => v.finMs))) : null,
    franjas: franjas.map((f) => `${aHora(f.desde)} a ${aHora(f.hasta)}`),
    tratamientos: [...tratamientos.entries()].sort((a, b) => b[1] - a[1]),
    profesionales: [...profes.entries()].sort((a, b) => b[1] - a[1]),
    filasBox, filasProf, rangoMin, rangoMax,
    conflictos, sinConfirmar, kitsPreparar, kitsEntregar, alertas,
  };
}
export function unirIntervalos(ints) {
  const s = ints.filter(([a, z]) => z > a).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, z] of s) {
    const u = out[out.length - 1];
    if (u && a <= u[1]) u[1] = Math.max(u[1], z);
    else out.push([a, z]);
  }
  return out;
}

// ── Resumen operativo de la paciente ────────────────────────────────────
export function resumenPaciente({ turnos = [], kits = [], ahora }) {
  const activos = turnos.filter((t) => t.activa && !t.bloqueo && t.inicioMs != null);
  const pasados = activos.filter((t) => t.finMs <= ahora || t.recepcion.finMs).filter((t) => !t.recepcion.ausenteMs);
  const sesiones = encadenarSesiones(pasados.filter((t) => t.cuentaComoSesion));
  const realizadas = sesiones.filter((s) => s.some((t) => t.tieneDetalle || t.recepcion.finMs || t.recepcion.inicioMs || t.recepcion.llegadaMs));
  const ultima = sesiones.length ? sesiones[sesiones.length - 1] : null;
  const futuros = activos.filter((t) => t.inicioMs > ahora && !t.recepcion.llegadaMs).sort((a, b) => a.inicioMs - b.inicioMs);
  const futurasSesiones = encadenarSesiones(futuros);
  const conDetalle = pasados.filter((t) => t.detalle.trim()).sort((a, b) => b.inicioMs - a.inicioMs).slice(0, 3);
  return {
    sesionesPasadas: sesiones.length,
    sesionesConRegistro: realizadas.length,
    ultima: ultima ? { fecha: ultima[0].fecha, hora: ultima[0].hora, servicio: [...new Set(ultima.map((t) => t.servicio).filter(Boolean))].join(" + "), profesional: ultima.map((t) => t.profesional).find(Boolean) || null, registrada: realizadas.includes(ultima) } : null,
    proxima: futurasSesiones.length ? { fecha: futurasSesiones[0][0].fecha, hora: futurasSesiones[0][0].hora, servicio: futurasSesiones[0].map((t) => t.servicio).filter(Boolean).join(" + "), key: futurasSesiones[0][0].key } : null,
    proximos: futurasSesiones.slice(0, 6).map((s) => ({ fecha: s[0].fecha, hora: s[0].hora, servicio: s.map((t) => t.servicio).filter(Boolean).join(" + "), key: s[0].key, box: s.map((t) => t.box).filter(Boolean).join(" → ") })),
    pendientesAgendadas: futurasSesiones.filter((s) => s.some((t) => t.cuentaComoSesion)).length,
    tratamientoActual: ultima ? [...new Set(ultima.map((t) => t.servicio).filter(Boolean))].join(" + ") : (futuros[0]?.servicio || null),
    detallesAnteriores: conDetalle.map((t) => ({ fecha: t.fecha, servicio: t.servicio, texto: t.detalle.trim(), profesional: t.profesional })),
    kits: kits.slice().sort((a, b) => (b.creadoMs || 0) - (a.creadoMs || 0)).slice(0, 3),
  };
}

// ── Cierre del día ──────────────────────────────────────────────────────
export function informeCierre({ fecha, ahora, visitas, turnos, kitsAbiertos = [], kitsDelDia = [], contactosDelDia = [], prioridadesAbiertas = [], manana = null, finanzas = null }) {
  const vigentes = visitas.filter((v) => v.activa && v.inicioMs != null);
  const atendidas = vigentes.filter((v) => v.recepcion.finMs || v.recepcion.inicioMs || v.tieneDetalle && !v.recepcion.ausenteMs);
  const ausencias = vigentes.filter((v) => v.recepcion.ausenteMs);
  const sinRegistro = vigentes.filter((v) => !atendidas.includes(v) && !ausencias.includes(v) && v.finMs <= ahora);
  const canceladas = visitas.filter((v) => !v.activa);
  const reprogramadas = turnos.filter((t) => t.reprogramadoHoy);
  const porProf = new Map();
  atendidas.forEach((v) => { const p = v.profesional || (v.esDepi ? "Depilación" : "Sin asignar"); porProf.set(p, (porProf.get(p) || 0) + 1); });
  const trat = new Map();
  atendidas.forEach((v) => v.servicios.forEach((s) => trat.set(s, (trat.get(s) || 0) + 1)));
  const porBox = new Map();
  turnos.filter((t) => t.activa && !t.bloqueo && t.box && !t.recepcion.ausenteMs).forEach((t) => porBox.set(t.box, (porBox.get(t.box) || 0) + t.duracion));
  const sinDetalle = vigentes.flatMap((v) => v.sinDetalle.filter((t) => !v.recepcion.ausenteMs && (t.finMs <= ahora || v.recepcion.finMs)));
  const kitsEntregados = kitsDelDia.filter((k) => k.etapa === "entregado");
  const kitsSolicitados = kitsDelDia.filter((k) => k.creadoMs && fechaISOEnZona(k.creadoMs) === fecha);
  const kitsPreparados = kitsAbiertos.filter((k) => ["listo", "avisada"].includes(k.etapa));
  const kitsPendientes = kitsAbiertos.filter((k) => ["nuevo", "revision", "preparacion"].includes(k.etapa));
  const confirmados = contactosDelDia.filter((c) => c.estado === "enviado");
  const problemas = prioridadesAbiertas.filter((p) => p.nivel === "urgente");
  return {
    fecha,
    programadas: { n: vigentes.length + canceladas.length, items: [...vigentes, ...canceladas] },
    atendidas: { n: atendidas.length, items: atendidas },
    sinRegistro: { n: sinRegistro.length, items: sinRegistro },
    canceladas: { n: canceladas.length, items: canceladas },
    ausencias: { n: ausencias.length, items: ausencias },
    reprogramadas: { n: reprogramadas.length, items: reprogramadas },
    tratamientos: [...trat.entries()].sort((a, b) => b[1] - a[1]),
    porProfesional: [...porProf.entries()].sort((a, b) => b[1] - a[1]),
    porBox: [...porBox.entries()].sort((a, b) => b[1] - a[1]),
    sinDetalle: { n: sinDetalle.length, items: sinDetalle },
    kits: {
      solicitados: { n: kitsSolicitados.length, items: kitsSolicitados },
      preparados: { n: kitsPreparados.length, items: kitsPreparados },
      entregados: { n: kitsEntregados.length, items: kitsEntregados },
      pendientes: { n: kitsPendientes.length, items: kitsPendientes },
    },
    mensajes: { n: confirmados.length, items: confirmados },
    pendientes: { n: prioridadesAbiertas.length, items: prioridadesAbiertas },
    problemas: { n: problemas.length, items: problemas },
    manana,
    finanzas,
  };
}
export function textoResumenGimena(inf) {
  const p = (n, s, pl) => `${n} ${n === 1 ? s : pl}`;
  const partes = [];
  partes.push(`Hoy se atendieron ${p(inf.atendidas.n, "paciente", "pacientes")}`);
  const extra = [];
  if (inf.canceladas.n) extra.push(p(inf.canceladas.n, "cancelación", "cancelaciones"));
  if (inf.ausencias.n) extra.push(p(inf.ausencias.n, "ausencia", "ausencias"));
  let t = partes[0] + (extra.length ? `, hubo ${extra.join(" y ")}` : "");
  if (inf.sinDetalle.n) t += ` y quedaron ${p(inf.sinDetalle.n, "sesión sin detalle", "sesiones sin detalle")}`;
  t += ".";
  const k = inf.kits;
  if (k.entregados.n || k.pendientes.n || k.preparados.n) {
    const ks = [];
    if (k.entregados.n) ks.push(`Se ${k.entregados.n === 1 ? "entregó" : "entregaron"} ${p(k.entregados.n, "kit", "kits")}`);
    const quedan = k.pendientes.n + k.preparados.n;
    if (quedan) ks.push(`${ks.length ? "quedan" : "Quedan"} ${quedan} pendiente${quedan === 1 ? "" : "s"}`);
    t += ` ${ks.join(" y ")}.`;
  }
  if (inf.sinRegistro.n) t += ` ${p(inf.sinRegistro.n, "turno quedó", "turnos quedaron")} sin registro de asistencia.`;
  if (inf.manana) t += ` Mañana hay ${p(inf.manana.total, "turno", "turnos")}${inf.manana.sinConfirmar ? `, de los cuales ${inf.manana.sinConfirmar} todavía ${inf.manana.sinConfirmar === 1 ? "requiere" : "requieren"} confirmación` : ""}.`;
  if (inf.pendientes.n) t += ` Quedan ${p(inf.pendientes.n, "tarea pendiente", "tareas pendientes")}.`;
  return t;
}

// ── Estadísticas ────────────────────────────────────────────────────────
export function rangoPeriodo(tipo, hoyISO) {
  const [y, m] = hoyISO.split("-").map(Number);
  if (tipo === "dia") return { desde: hoyISO, hasta: hoyISO, anterior: { desde: sumarDiasISO(hoyISO, -7), hasta: sumarDiasISO(hoyISO, -7) }, etiqueta: "Hoy", etiquetaAnt: "el mismo día de la semana pasada" };
  if (tipo === "semana") {
    const dow = (diaSemanaISO(hoyISO) + 6) % 7; // lunes = 0
    const desde = sumarDiasISO(hoyISO, -dow);
    return { desde, hasta: sumarDiasISO(desde, 6), anterior: { desde: sumarDiasISO(desde, -7), hasta: sumarDiasISO(desde, -1) }, etiqueta: "Esta semana", etiquetaAnt: "la semana anterior" };
  }
  if (tipo === "mes") {
    const desde = `${y}-${String(m).padStart(2, "0")}-01`;
    const fin = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
    const finAnt = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return { desde, hasta: `${y}-${String(m).padStart(2, "0")}-${fin}`, anterior: { desde: `${py}-${String(pm).padStart(2, "0")}-01`, hasta: `${py}-${String(pm).padStart(2, "0")}-${finAnt}` }, etiqueta: `${MESES[m - 1]} ${y}`, etiquetaAnt: "el mes anterior" };
  }
  return { desde: `${y}-01-01`, hasta: `${y}-12-31`, anterior: { desde: `${y - 1}-01-01`, hasta: `${y - 1}-12-31` }, etiqueta: `Año ${y}`, etiquetaAnt: `el año ${y - 1}` };
}
export function estadisticas({ turnos, hasta, ahora, kitsEntregados = 0, pendientesResueltos = 0, horarioConfig = null, configBoxes = null, desde }) {
  const reales = turnos.filter((t) => !t.bloqueo && t.fecha && t.fecha >= desde && t.fecha <= hasta);
  const visitas = visitasDe(reales);
  const pasadas = visitas.filter((v) => v.activa && v.inicioMs != null && v.finMs <= ahora);
  const atendidas = pasadas.filter((v) => !v.recepcion.ausenteMs);
  const conRegistro = atendidas.filter((v) => v.recepcion.llegadaMs || v.recepcion.inicioMs || v.recepcion.finMs || v.tieneDetalle);
  const canceladas = visitas.filter((v) => !v.activa);
  const ausencias = visitas.filter((v) => v.activa && v.recepcion.ausenteMs);
  const trat = new Map(), hora = new Map(), dia = new Map(), box = new Map(), durTrat = new Map();
  atendidas.forEach((v) => {
    v.servicios.forEach((s) => trat.set(s, (trat.get(s) || 0) + 1));
    const h = v.hora ? v.hora.slice(0, 2) : null;
    if (h) hora.set(h, (hora.get(h) || 0) + 1);
    const dw = diaSemanaISO(v.fecha);
    dia.set(dw, (dia.get(dw) || 0) + 1);
    if (v.recepcion.inicioMs && v.recepcion.finMs && v.recepcion.finMs > v.recepcion.inicioMs) {
      const s = v.servicios[0] || "Sin servicio";
      const a = durTrat.get(s) || [];
      a.push((v.recepcion.finMs - v.recepcion.inicioMs) / MIN);
      durTrat.set(s, a);
    }
  });
  reales.filter((t) => t.activa && t.boxId && t.inicioMs != null && t.finMs <= ahora && !t.recepcion.ausenteMs).forEach((t) => box.set(t.box || t.boxId, (box.get(t.box || t.boxId) || 0) + t.duracion));
  const canceladasPorFranja = new Map();
  canceladas.forEach((v) => {
    if (!v.fecha) return;
    const fr = v.hora && v.hora < "13:00" ? "mañana" : "tarde";
    const k = `${diaSemanaISO(v.fecha)}|${fr}`;
    canceladasPorFranja.set(k, (canceladasPorFranja.get(k) || 0) + 1);
  });
  // Tiempo disponible: boxes × horario de atención, solo días ya transcurridos
  let disponibles = 0;
  for (let f = desde; f <= hasta; f = sumarDiasISO(f, 1)) {
    const finDia = instanteAR(f, "23:59");
    if (finDia == null || finDia > ahora + DIA) break;
    const fr = franjasDelDia(horarioConfig, diaSemanaISO(f)).reduce((t, x) => t + (x.hasta - x.desde), 0);
    const nb = boxesDelDia(f, configBoxes).length || 4;
    if (reales.some((t) => t.fecha === f)) disponibles += fr * nb;
  }
  const ocupados = [...box.values()].reduce((t, x) => t + x, 0);
  return {
    turnos: visitas.length,
    atendidas: atendidas.length, conRegistro: conRegistro.length,
    canceladas: canceladas.length, ausencias: ausencias.length,
    tratamientos: [...trat.entries()].sort((a, b) => b[1] - a[1]),
    horas: [...hora.entries()].sort((a, b) => b[1] - a[1]),
    dias: [...dia.entries()].sort((a, b) => b[1] - a[1]).map(([d, n]) => [DIAS[d], n]),
    boxes: [...box.entries()].sort((a, b) => b[1] - a[1]),
    minOcupados: ocupados, minDisponibles: disponibles,
    duracionPromedio: [...durTrat.entries()].filter(([, a]) => a.length >= 3).map(([s, a]) => [s, Math.round(a.reduce((t, x) => t + x, 0) / a.length), a.length]),
    canceladasPorFranja: [...canceladasPorFranja.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => { const [d, fr] = k.split("|"); return [`los ${DIAS[Number(d)]} a la ${fr}`, n]; }),
    kitsEntregados, pendientesResueltos,
  };
}
export function variacion(actual, anterior) {
  if (!anterior) return actual ? null : 0;
  return Math.round(((actual - anterior) / anterior) * 100);
}
// Conclusiones solo con datos suficientes y cambios reales.
export function conclusiones(act, ant, etiqueta, etiquetaAnt) {
  const out = [];
  const MIN_MUESTRA = 10;
  const comparar = (campo, nombre, umbral = 10) => {
    const a = act[campo], b = ant[campo];
    if (a + b < MIN_MUESTRA || !b) return;
    const v = variacion(a, b);
    if (v == null || Math.abs(v) < umbral) return;
    out.push(`${etiqueta} hubo un ${Math.abs(v)} % ${v > 0 ? "más" : "menos"} de ${nombre} que ${etiquetaAnt} (${a} contra ${b}).`);
  };
  comparar("atendidas", "pacientes atendidas");
  comparar("canceladas", "cancelaciones");
  comparar("ausencias", "ausencias");
  if (act.canceladas >= 5 && act.canceladasPorFranja.length) {
    const [donde, n] = act.canceladasPorFranja[0];
    if (n / act.canceladas >= 0.35 && n >= 3) out.push(`La mayor concentración de cancelaciones fue ${donde} (${n} de ${act.canceladas}).`);
  }
  if (act.atendidas >= MIN_MUESTRA && act.tratamientos.length) {
    const [s, n] = act.tratamientos[0];
    out.push(`El tratamiento más realizado fue ${s} (${n} de ${act.atendidas}).`);
  }
  if (act.atendidas >= MIN_MUESTRA && act.horas.length) out.push(`El horario con más demanda fue a las ${act.horas[0][0]} h (${act.horas[0][1]} turnos).`);
  if (act.atendidas && act.conRegistro / act.atendidas < 0.5) out.push(`Solo ${act.conRegistro} de ${act.atendidas} turnos pasados tienen asistencia o detalle registrado: el resto figura como previsto, sin confirmar que se realizó.`);
  if (!out.length) out.push("Todavía no hay datos suficientes para sacar conclusiones confiables de este período.");
  return out;
}

// ── Relevo ──────────────────────────────────────────────────────────────
export const PRIORIDADES_NOTA = { alta: { txt: "Alta", tono: "rojo" }, media: { txt: "Media", tono: "ambar" }, baja: { txt: "Baja", tono: "neutro" } };
export function validarNota({ texto, prioridad, para }) {
  const t = String(texto || "").replace(/\s+/g, " ").trim();
  if (t.length < 3) return { ok: false, error: "Escribí la nota (al menos 3 letras)." };
  if (t.length > 600) return { ok: false, error: "La nota puede tener hasta 600 caracteres." };
  if (!PRIORIDADES_NOTA[prioridad]) return { ok: false, error: "Elegí la prioridad." };
  if (!["Gimena", "Cristina", "Ambas"].includes(para)) return { ok: false, error: "Elegí para quién es." };
  return { ok: true, texto: t };
}

// ── Notificaciones locales: qué avisos de llegada corresponde programar ─
export function avisosLlegada(visitas, ahora, { anticipacionMin = 15, silencio = null } = {}) {
  const out = [];
  for (const v of visitas) {
    if (!v.activa || v.inicioMs == null || v.recepcion.llegadaMs || v.recepcion.ausenteMs) continue;
    const cuando = v.inicioMs - anticipacionMin * MIN;
    if (cuando <= ahora || cuando - ahora > 18 * HORA) continue;
    if (silencio && enSilencio(cuando, silencio)) continue;
    out.push({ id: `llegada_${v.coleccion}_${v.id}`, cuandoMs: cuando, titulo: "Próxima llegada", texto: `En ${anticipacionMin} min: turno de las ${v.hora}` });
  }
  return out;
}
export function enSilencio(ms, { desde, hasta } = {}) {
  if (!horaValida(desde) || !horaValida(hasta)) return false;
  const m = minutosDelDia(ms), a = aMin(desde), z = aMin(hasta);
  return a <= z ? m >= a && m < z : m >= a || m < z;
}

// ── Búsqueda global ─────────────────────────────────────────────────────
export const sinTildes = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export function buscar(q, { visitas = [], kits = [] }) {
  const t = sinTildes(q).trim();
  if (t.length < 2) return [];
  const dig = t.replace(/\D/g, "");
  const coincide = (nombre, tel, extra) => sinTildes(`${nombre} ${extra || ""}`).includes(t) || (dig.length >= 4 && String(tel || "").replace(/\D/g, "").includes(dig));
  const a = visitas.filter((v) => coincide(v.nombre, v.telefono, v.servicio)).map((v) => ({ tipo: "turno", key: v.key, titulo: v.nombre || "Sin nombre", sub: `${v.fecha ? fechaCorta(v.fecha) : "—"} ${v.hora || ""} · ${v.servicio || "Turno"}`, ms: v.inicioMs }));
  const b = kits.filter((k) => coincide(k.nombre, k.telefono, k.items.map((l) => l.nombre).join(" "))).map((k) => ({ tipo: "kit", key: k.key, titulo: k.nombre, sub: `Kit · ${k.etapaTxt} · ${k.totalTexto}`, ms: k.creadoMs }));
  return [...a, ...b].slice(0, 30);
}

// ── Plantillas de WhatsApp ──────────────────────────────────────────────
const pila = (n) => { const w = String(n || "").trim().split(/\s+/)[0] || ""; return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ""; };
export const PLANTILLAS = {
  confirmacion: { txt: "Confirmación de turno", armar: (x) => `Hola ${pila(x.nombre) || ""} 🤍\n\nTe escribimos de Espacio Mimar T para confirmar tu turno${x.servicio ? ` de *${x.servicio}*` : ""} el *${fechaLarga(x.fecha)} a las ${x.hora} hs*.\n\n¿Nos confirmás si venís? ¡Gracias!\n\n*Espacio Mimar T*` },
  recordatorio: { txt: "Recordatorio", armar: (x) => `Hola ${pila(x.nombre) || ""} 🤍\n\nTe recordamos tu turno${x.servicio ? ` de *${x.servicio}*` : ""} el *${fechaLarga(x.fecha)} a las ${x.hora} hs* en Espacio Mimar T.\n\n¡Te esperamos!\n\n*Espacio Mimar T*` },
  reprogramacion: { txt: "Reprogramación", armar: (x) => `Hola ${pila(x.nombre) || ""} 🤍\n\nTe escribimos de Espacio Mimar T por tu turno${x.servicio ? ` de *${x.servicio}*` : ""} del *${fechaLarga(x.fecha)} a las ${x.hora} hs*. Necesitamos reprogramarlo: ¿qué día y horario te quedan cómodos?\n\nDisculpá las molestias.\n\n*Espacio Mimar T*` },
  seguimiento: { txt: "Seguimiento posterior", armar: (x) => `Hola ${pila(x.nombre) || ""} 🤍\n\n¿Cómo te sentiste después de tu sesión${x.servicio ? ` de *${x.servicio}*` : ""}? Cualquier duda o molestia, escribinos por acá.\n\n*Espacio Mimar T*` },
  kit_recibido: { txt: "Kit recibido", armar: (x) => `Hola ${pila(x.nombre) || ""} 🤍\n\nRecibimos tu pedido de kit. Te avisamos por acá apenas esté listo para retirar.\n\n*Espacio Mimar T*` },
  kit_listo: { txt: "Kit listo para retirar", armar: (x) => `Hola ${pila(x.nombre) || ""} 🤍\n\nTu kit ya está listo para retirar en Farmacia Central, de 08:00 a 12:00 y de 16:00 a 20:00.\n\nSi tenés envases vacíos de productos anteriores, te agradecemos que los traigas para reciclarlos. 💚\n\n*Espacio Mimar T*` },
};
export const plantillasPara = (item) => (item.coleccion === "pedidosKit" ? ["kit_listo", "kit_recibido"] : ["confirmacion", "recordatorio", "reprogramacion", "seguimiento"]);
// Id del registro de contacto (contactosWhatsApp) por ocurrencia del turno.
export function idContactoPara(item, tipo) {
  const base = ["confirmacion", "recordatorio", "reprogramacion"].includes(tipo) && item.fecha && item.hora ? `${item.id}__${item.fecha}_${item.hora}` : item.id;
  return { docId: base, id: `${item.coleccion}_${base}_${tipo}` };
}
// Comparación antes de abrir WhatsApp: ¿sigue siendo la misma información?
export function cambiosParaWhatsApp(visto, actual) {
  const c = [];
  if (!actual) return ["El registro ya no existe."];
  if (String(visto.telefono || "").replace(/\D/g, "") !== String(actual.telefono || "").replace(/\D/g, "")) c.push("cambió el teléfono");
  if ((visto.nombre || "") !== (actual.nombre || "")) c.push("cambió el nombre");
  if ((visto.fecha || "") !== (actual.fecha || "") || (visto.hora || "") !== (actual.hora || "")) c.push("cambió la fecha u hora");
  if (visto.activa !== undefined && actual.activa !== undefined && visto.activa !== actual.activa) c.push(actual.activa ? "se reactivó" : "se canceló");
  if (visto.etapa && actual.etapa && visto.etapa !== actual.etapa) c.push("cambió el estado del pedido");
  return c;
}
