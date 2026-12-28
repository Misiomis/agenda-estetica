// Planificación inteligente de sesiones — "Plan del mes" (lógica pura).
//
// Sin DOM ni Firestore: todo se prueba con datos ficticios en
// tests/plan-mes/run-tests.mjs. La pantalla vive en /js/plan-mes-ui.js.
//
// Un plan del mes se guarda en planesMensuales/{YYYY-MM}__{dni}. NO duplica
// datos financieros: el monto sale siempre del acuerdo de Pagos
// (cuentasAcuerdos) y acá solo se compara la cantidad de sesiones.
//
// Reutiliza las reglas que ya existen (no hay controles paralelos):
//   · /js/duplicar-mes.js  → bloqueos, ocupación de boxes, horario comercial,
//                            compatibilidad servicio↔box, restricciones de la
//                            planificación general del paciente.
//   · /js/control-sesiones.js → plazos de HIFU / Crio (solo habilitan la
//                            revisión profesional, nunca deciden solos).

import {
  evaluarOcurrencia, ocupacionDesdeReservas, diasDelMes, diaSemana, horaAMin, minAHora, normHora,
  fechaValida, sumarDias, diferenciaDias, inicioSemana, idReservaDe, categoriaServicio, PASO_MIN,
} from './duplicar-mes.js';

export const CATEGORIAS = ['corporal', 'facial', 'otros'];
export const ETIQUETA_CAT = { corporal: 'Corporales', facial: 'Faciales', otros: 'Otros' };
export const ETIQUETA_CAT_1 = { corporal: 'corporal', facial: 'facial', otros: 'otro tratamiento' };
export const TIPOS_HORARIO = { obligatorio: 'Obligatorio', preferido: 'Preferido', alternativo: 'Alternativo', prohibido: 'Prohibido' };
export const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
export const ETIQUETA_DIA = { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado', domingo: 'Domingo' };
const NOMBRES_DOW = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
export const FACIAL_MIN_DIAS = 15;
export const BOX_CRISTINA = 'b2'; // «Box 5» (depilación / Cristina)
export const CORTE_TARDE = 14 * 60;
export const ESTADOS = {
  sin_plan: { ico: '⚪', texto: 'Sin planificación', tono: 'gris' },
  faltan: { ico: '🔴', texto: 'Faltan agendar', tono: 'rojo' },
  revisar: { ico: '🟡', texto: 'Conflictos o revisión', tono: 'amarillo' },
  agendado: { ico: '🔵', texto: 'Todo agendado · quedan por realizar', tono: 'azul' },
  realizado: { ico: '🟢', texto: 'Todo realizado', tono: 'verde' },
};

// ── Utilidades ────────────────────────────────────────────────────────────
const ent = (v) => { const n = parseInt(String(v == null ? '' : v).trim(), 10); return Number.isFinite(n) && n >= 0 ? n : 0; };
const entOpt = (v) => { const s = String(v == null ? '' : v).trim(); if (s === '') return null; const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : null; };
const txt = (v, max = 400) => String(v == null ? '' : v).trim().slice(0, max);
const arr = (v) => (Array.isArray(v) ? v : []);
const uniq = (a) => [...new Set(a)];
export const periodoValido = (p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || ''));
export const idPlan = (periodo, dni) => `${periodo}__${String(dni || '').trim()}`;
export function periodoSiguiente(p) { const [y, m] = p.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; }
export function periodoAnterior(p) { const [y, m] = p.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; }
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function nombrePeriodo(p) { if (!periodoValido(p)) return p || ''; const [y, m] = p.split('-').map(Number); return `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${y}`; }
export function primerNombre(n) { const s = txt(n).split(/\s+/)[0] || 'La paciente'; return s[0] ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s; }

// Categoría del plan para un servicio: relax y similares van a «otros».
export function categoriaPlan(servicio, info) {
  const c = categoriaServicio(servicio, info);
  return c === 'facial' ? 'facial' : c === 'corporal' ? 'corporal' : 'otros';
}
export const esHifu = (s) => /hi-?fu/i.test(String(s || ''));

// ── Forma del plan ────────────────────────────────────────────────────────
export function planVacio(periodo, dni) {
  return {
    version: 1, periodo: periodo || '', dni: String(dni || ''), estado: 'borrador', modo: 'asistido',
    sesiones: { corporal: 0, facial: 0, otros: 0 }, sesionesDobles: 0, horasContratadas: null,
    servicios: [], frecuenciaSemanal: null, separacionMinDias: null, profesional: '',
    boxes: { permitidos: [], prohibidos: [], preferidos: [] },
    horarios: [], ausencias: [], observaciones: '', continuidadAutomatica: false,
    tratamientosAConsiderar: [],
    hifu: { requiere: 'no', zona: '', duracion: null, ultima: '', indicacion: '', incluido: 'incluido' },
    autorizacionAutomatica: null, origen: 'manual',
  };
}

const normHorario = (h) => ({
  dias: uniq(arr(h && h.dias).filter((d) => DIAS.includes(d))),
  desde: normHora(h && h.desde), hasta: normHora(h && h.hasta),
  tipo: Object.prototype.hasOwnProperty.call(TIPOS_HORARIO, h && h.tipo) ? h.tipo : 'preferido',
  confirmado: !(h && h.confirmado === false), origen: txt(h && h.origen, 40) || 'manual',
});

export function normalizarPlan(raw, periodo, dni) {
  const b = planVacio(periodo || (raw && raw.periodo), dni || (raw && raw.dni));
  if (!raw || typeof raw !== 'object') return b;
  const s = raw.sesiones || {};
  const bx = raw.boxes || {};
  const hf = raw.hifu || {};
  return {
    ...b,
    estado: raw.estado === 'confirmado' ? 'confirmado' : 'borrador',
    modo: raw.modo === 'automatico' ? 'automatico' : 'asistido',
    sesiones: { corporal: ent(s.corporal), facial: ent(s.facial), otros: ent(s.otros) },
    sesionesDobles: ent(raw.sesionesDobles),
    horasContratadas: entOpt(raw.horasContratadas),
    servicios: arr(raw.servicios).map((x) => ({ categoria: CATEGORIAS.includes(x && x.categoria) ? x.categoria : 'corporal', servicio: txt(x && x.servicio, 80), duracion: ent(x && x.duracion) || null, cantidad: ent(x && x.cantidad) })).filter((x) => x.servicio),
    frecuenciaSemanal: entOpt(raw.frecuenciaSemanal) || null,
    separacionMinDias: entOpt(raw.separacionMinDias),
    profesional: txt(raw.profesional, 80),
    boxes: { permitidos: uniq(arr(bx.permitidos).map(String)), prohibidos: uniq(arr(bx.prohibidos).map(String)), preferidos: uniq(arr(bx.preferidos).map(String)) },
    horarios: arr(raw.horarios).map(normHorario),
    ausencias: arr(raw.ausencias).map((a) => ({ desde: fechaValida(a && a.desde) ? a.desde : '', hasta: fechaValida(a && a.hasta) ? a.hasta : '', nota: txt(a && a.nota, 120) })),
    observaciones: txt(raw.observaciones, 1200),
    continuidadAutomatica: raw.continuidadAutomatica === true,
    tratamientosAConsiderar: uniq(arr(raw.tratamientosAConsiderar).map((x) => txt(x, 60)).filter(Boolean)),
    hifu: {
      requiere: ['si', 'no', 'evaluar'].includes(hf.requiere) ? hf.requiere : 'no',
      zona: ['facial', 'corporal'].includes(hf.zona) ? hf.zona : '',
      duracion: ent(hf.duracion) || null, ultima: fechaValida(hf.ultima) ? hf.ultima : '',
      indicacion: txt(hf.indicacion, 300), incluido: hf.incluido === 'adicional' ? 'adicional' : 'incluido',
    },
    autorizacionAutomatica: raw.autorizacionAutomatica && raw.autorizacionAutomatica.por ? { por: txt(raw.autorizacionAutomatica.por, 120), en: txt(raw.autorizacionAutomatica.en, 40) } : null,
    origen: txt(raw.origen, 40) || 'manual',
  };
}

export const totalSesiones = (p) => p.sesiones.corporal + p.sesiones.facial + p.sesiones.otros;
export const visitasPrevistas = (p) => Math.max(0, totalSesiones(p) - p.sesionesDobles);
// Servicio y duración del plan para una categoría (el primero cargado).
export function servicioDe(plan, cat) { return plan.servicios.find((s) => s.categoria === cat) || null; }

// Total contratado en un acuerdo de Pagos (sin tocar dinero).
export function sesionesAcuerdo(a) {
  if (!a) return null;
  const c = entOpt(a.sesionesCorporales), f = entOpt(a.sesionesFaciales);
  if (c == null && f == null) { const t = entOpt(a.sesiones != null ? a.sesiones : a.cantidadSesiones); return t == null ? null : { total: t, corporal: null, facial: null }; }
  return { total: (c || 0) + (f || 0), corporal: c, facial: f };
}

// Compara el plan con el acuerdo de Pagos. Una diferencia NO se corrige sola:
// queda como inconsistencia para revisar.
export function compararConAcuerdo(plan, acuerdo) {
  const out = [];
  const s = sesionesAcuerdo(acuerdo);
  if (!s) return out;
  const total = totalSesiones(plan);
  if (total === s.total) {
    if (s.corporal != null && s.corporal !== plan.sesiones.corporal) out.push({ codigo: 'acuerdo_corporal', texto: `Pagos indica ${s.corporal} sesiones corporales y el plan ${plan.sesiones.corporal}.` });
    if (s.facial != null && s.facial !== plan.sesiones.facial) out.push({ codigo: 'acuerdo_facial', texto: `Pagos indica ${s.facial} sesiones faciales y el plan ${plan.sesiones.facial}.` });
    return out;
  }
  if (plan.sesionesDobles > 0 && visitasPrevistas(plan) === s.total) return out; // p. ej. 8 sesiones en 7 visitas (1 doble)
  out.push({ codigo: 'acuerdo_total', texto: `El plan suma ${total} sesiones${plan.sesionesDobles ? ` (${visitasPrevistas(plan)} visitas)` : ''} y el acuerdo de Pagos ${s.total}. Revisá cuál es el correcto o indicá una sesión doble.` });
  return out;
}

const franjaMin = (h) => { const a = horaAMin(h.desde), b = horaAMin(h.hasta); return a != null && b != null && b > a ? { a, b } : null; };
export const horariosUtiles = (plan) => plan.horarios.filter((h) => h.tipo !== 'prohibido' && h.confirmado && h.dias.length && franjaMin(h));

// Validación. Un borrador se puede guardar siempre que no tenga errores; para
// automatizar hace falta además estar confirmado y completo.
export function validarPlan(raw, { acuerdo = null } = {}) {
  const plan = normalizarPlan(raw);
  const errores = [], advertencias = [], pendientes = [];
  const total = totalSesiones(plan);
  if (!total) pendientes.push({ campo: 'sesiones', mensaje: 'Cargá cuántas sesiones tiene contratadas en el mes.' });
  CATEGORIAS.forEach((c) => {
    if (!plan.sesiones[c]) return;
    const sv = servicioDe(plan, c);
    if (!sv) pendientes.push({ campo: `servicio_${c}`, mensaje: `Falta indicar el servicio de las sesiones ${ETIQUETA_CAT[c].toLowerCase()}.` });
    else if (!sv.duracion) pendientes.push({ campo: `duracion_${c}`, mensaje: `Falta la duración de «${sv.servicio}».` });
  });
  plan.servicios.forEach((s) => { if (!plan.sesiones[s.categoria]) advertencias.push({ campo: 'servicios', mensaje: `«${s.servicio}» está cargado pero no hay sesiones ${ETIQUETA_CAT[s.categoria].toLowerCase()} contratadas.` }); });
  plan.horarios.forEach((h, i) => {
    if (!h.dias.length || !h.desde || !h.hasta) errores.push({ campo: `horario_${i}`, mensaje: `Horario ${i + 1}: completá días, desde y hasta.` });
    else if (!franjaMin(h)) errores.push({ campo: `horario_${i}`, mensaje: `Horario ${i + 1}: «hasta» tiene que ser posterior a «desde».` });
    if (!h.confirmado) pendientes.push({ campo: `horario_${i}`, mensaje: `Horario ${i + 1} viene de una preferencia histórica: confirmalo antes de usarlo como obligación.` });
  });
  if (!horariosUtiles(plan).length) pendientes.push({ campo: 'horarios', mensaje: 'Falta al menos un día y horario disponible confirmado.' });
  const pro = new Set(plan.boxes.prohibidos);
  plan.boxes.preferidos.filter((b) => pro.has(b)).forEach((b) => advertencias.push({ campo: 'boxes', mensaje: `El box ${b} figura como preferido y prohibido: manda la prohibición.` }));
  plan.boxes.permitidos.filter((b) => pro.has(b)).forEach((b) => errores.push({ campo: 'boxes', mensaje: `El box ${b} no puede estar permitido y prohibido a la vez.` }));
  if (plan.boxes.permitidos.length && plan.boxes.permitidos.every((b) => pro.has(b))) errores.push({ campo: 'boxes', mensaje: 'No queda ningún box permitido.' });
  plan.ausencias.forEach((a, i) => { if (!a.desde || !a.hasta || a.hasta < a.desde) errores.push({ campo: `ausencia_${i}`, mensaje: `Ausencia ${i + 1}: revisá las fechas.` }); });
  // Sesión doble: tiene que entrar completa (corporal + facial seguidas) en algún horario.
  if (plan.sesionesDobles) {
    if (plan.sesionesDobles > Math.min(plan.sesiones.corporal + plan.sesiones.otros, plan.sesiones.facial) && plan.sesionesDobles * 2 > total) errores.push({ campo: 'dobles', mensaje: 'Hay más sesiones dobles que sesiones para combinar.' });
    const dc = (servicioDe(plan, 'corporal') || {}).duracion || 0, df = (servicioDe(plan, 'facial') || {}).duracion || 0;
    const largo = dc + df;
    if (largo && horariosUtiles(plan).length && !horariosUtiles(plan).some((h) => { const f = franjaMin(h); return f.b - f.a >= largo; })) errores.push({ campo: 'dobles', mensaje: `Una sesión doble dura ${largo} min y no entra en ningún horario cargado.` });
  }
  if (plan.hifu.requiere === 'si' && !plan.hifu.zona) pendientes.push({ campo: 'hifu', mensaje: 'Indicá si el HIFU es facial o corporal.' });
  if (plan.hifu.requiere === 'evaluar') advertencias.push({ campo: 'hifu', mensaje: 'HIFU «a evaluar»: lo decide la profesional, no se agenda solo.' });
  const inconsistencias = compararConAcuerdo(plan, acuerdo);
  inconsistencias.forEach((x) => advertencias.push({ campo: 'acuerdo', mensaje: x.texto }));
  const aptoAutomatizar = plan.estado === 'confirmado' && total > 0 && !errores.length && !pendientes.length && !inconsistencias.length;
  return { plan, errores, advertencias, pendientes, inconsistencias, aptoAutomatizar };
}

// Importa la planificación general (preferencias históricas) como BORRADOR:
// los horarios quedan como «preferido» y sin confirmar.
export function borradorDesdePreferencias(planificacion, periodo, dni) {
  const p = planVacio(periodo, dni);
  p.origen = 'preferencias';
  const pl = planificacion || {};
  const disp = (pl.disponibilidad && pl.disponibilidad.dias) || {};
  Object.entries(disp).forEach(([dia, ints]) => arr(ints).forEach((i) => { if (DIAS.includes(dia) && i && i.desde && i.hasta) p.horarios.push({ dias: [dia], desde: normHora(i.desde), hasta: normHora(i.hasta), tipo: pl.disponibilidad.modo === 'estricta' ? 'obligatorio' : 'preferido', confirmado: false, origen: 'planificación' }); }));
  const pref = pl.preferencias || {};
  [...arr(pref.tratamientos).flatMap((t) => arr(t.franjas)), ...arr(pref.franjasGenerales)].forEach((f) => {
    const dias = arr(f.dias).filter((d) => DIAS.includes(d));
    const a = normHora(f.desde) || normHora(f.horaPreferida), b = normHora(f.hasta);
    if (dias.length && a && b) p.horarios.push({ dias, desde: a, hasta: b, tipo: 'preferido', confirmado: false, origen: 'preferencias' });
  });
  arr(pref.tratamientos).filter((t) => t.estado === 'a_considerar').forEach((t) => p.tratamientosAConsiderar.push(t.tratamiento));
  arr(pref.ausencias).forEach((a) => { if (fechaValida(a.desde) && fechaValida(a.hasta)) p.ausencias.push({ desde: a.desde, hasta: a.hasta, nota: txt(a.nota, 120) }); });
  p.observaciones = txt(pref.observaciones, 1200);
  const vistos = new Set();
  p.horarios = p.horarios.filter((h) => { const k = `${h.dias.join(',')}|${h.desde}|${h.hasta}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
  return p;
}

// Copia al mes siguiente: misma configuración, mes nuevo, en borrador. No toca
// el mes de origen ni los anteriores.
export function copiarAlMes(raw, periodoDestino) {
  const p = normalizarPlan(raw);
  return { ...p, periodo: periodoDestino, estado: 'borrador', autorizacionAutomatica: null, origen: `copia_${p.periodo}`, ausencias: p.ausencias.filter((a) => a.hasta >= `${periodoDestino}-01`) };
}

// ── Control del mes ───────────────────────────────────────────────────────
// asistencia en la reserva: 'ausente' → pendiente de revisión; 'ausente_recupera'
// → no cuenta (el cupo vuelve); 'ausente_cuenta' → cuenta como realizada.
// ctx: { reservas, periodo, dni?, clave?(r)→bool, yaPaso(r), esActiva(r), servicioInfo(n), noCuenta(r), durDe(r) }
export function sesionesDelMes(ctx) {
  const mes = ctx.periodo;
  const vistos = new Set();
  return (ctx.reservas || []).filter((r) => {
    if (!r || !String(r.fecha || '').startsWith(mes + '-')) return false;
    if (ctx.esDelPaciente && !ctx.esDelPaciente(r)) return false;
    if (ctx.noCuenta && ctx.noCuenta(r)) return false;
    if (r.id && vistos.has(r.id)) return false;
    if (r.id) vistos.add(r.id);
    return true;
  });
}

export function controlMes(planRaw, ctx) {
  const plan = planRaw ? normalizarPlan(planRaw) : null;
  const filas = sesionesDelMes(ctx);
  const info = (n) => (ctx.servicioInfo ? ctx.servicioInfo(n) : null);
  const dur = (r) => (ctx.durDe ? ctx.durDe(r) : (Number(r.duracionMinutos) || 30));
  const por = {};
  CATEGORIAS.forEach((c) => { por[c] = { contratadas: plan ? plan.sesiones[c] : 0, realizadas: 0, agendadas: 0, canceladas: 0, revision: 0, pendientes: 0, excedidas: 0, adicionales: 0, minRealizados: 0, minAgendados: 0, lista: [] }; });
  filas.forEach((r) => {
    const c = categoriaPlan(r.servicio, info(r.servicio));
    const k = por[c];
    const activa = ctx.esActiva(r);
    const item = { id: r.id, fecha: r.fecha, hora: normHora(r.hora), servicio: r.servicio || '', boxId: ctx.boxDe ? ctx.boxDe(r) : (r.box || null), estado: '', adicional: !!(r.planAdicional && r.planAdicional.autorizado), asistencia: r.asistencia || '' };
    if (!activa) { k.canceladas++; item.estado = 'cancelada'; }
    else if (ctx.yaPaso(r)) {
      if (r.asistencia === 'ausente') { k.revision++; item.estado = 'revision'; }
      else if (r.asistencia === 'ausente_recupera') { item.estado = 'ausente_recuperada'; }
      else { k.realizadas++; k.minRealizados += dur(r); item.estado = 'realizada'; }
    } else { k.agendadas++; k.minAgendados += dur(r); item.estado = 'agendada'; }
    if (item.adicional && (item.estado === 'realizada' || item.estado === 'agendada')) k.adicionales++;
    k.lista.push(item);
  });
  let pendientes = 0, excedidas = 0, revision = 0, contratadas = 0, realizadas = 0, agendadas = 0, canceladas = 0;
  CATEGORIAS.forEach((c) => {
    const k = por[c];
    const usadas = k.realizadas + k.agendadas - k.adicionales;
    k.pendientes = Math.max(0, k.contratadas - usadas - k.revision);
    k.excedidas = plan ? Math.max(0, usadas - k.contratadas) : 0;
    k.lista.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
    pendientes += k.pendientes; excedidas += k.excedidas; revision += k.revision; contratadas += k.contratadas; realizadas += k.realizadas; agendadas += k.agendadas; canceladas += k.canceladas;
  });
  const minR = CATEGORIAS.reduce((s, c) => s + por[c].minRealizados, 0), minA = CATEGORIAS.reduce((s, c) => s + por[c].minAgendados, 0);
  const horas = plan && plan.horasContratadas != null ? { contratadas: plan.horasContratadas, realizadas: +(minR / 60).toFixed(2), agendadas: +(minA / 60).toFixed(2), pendientes: Math.max(0, +(plan.horasContratadas - (minR + minA) / 60).toFixed(2)) } : { contratadas: null, realizadas: +(minR / 60).toFixed(2), agendadas: +(minA / 60).toFixed(2), pendientes: null };
  const conflictos = [];
  if (excedidas) conflictos.push({ codigo: 'excedidas', texto: `${excedidas} sesión${excedidas === 1 ? '' : 'es'} por encima de lo contratado.` });
  if (revision) conflictos.push({ codigo: 'revision', texto: `${revision} sesión${revision === 1 ? '' : 'es'} pasada${revision === 1 ? '' : 's'} sin asistencia: revisar.` });
  (ctx.inconsistencias || []).forEach((x) => conflictos.push(x));
  const sinReprogramar = canceladas > 0 && pendientes > 0 ? canceladas : 0;
  let estado;
  if (!plan || !contratadas) estado = 'sin_plan';
  else if (pendientes > 0) estado = 'faltan';
  else if (conflictos.length) estado = 'revisar';
  else if (agendadas > 0) estado = 'agendado';
  else estado = 'realizado';
  return { plan, por, totales: { contratadas, realizadas, agendadas, pendientes, excedidas, revision, canceladas, sinReprogramar }, horas, conflictos, estado, ...ESTADOS[estado] };
}

export function textoResumenControl(c) {
  if (c.estado === 'sin_plan') return 'Sin planificación cargada para este mes.';
  const t = c.totales;
  return `${t.realizadas} realizada${t.realizadas === 1 ? '' : 's'} · ${t.agendadas} agendada${t.agendadas === 1 ? '' : 's'} · ${t.pendientes} pendiente${t.pendientes === 1 ? '' : 's'} de agendar (de ${t.contratadas})`;
}

// ── Boxes y Cristina ──────────────────────────────────────────────────────
// cristina: { manana: bool, tarde: bool } del día (menú ⋮ Cristina de la Grilla).
export function choqueCristina(cristina, boxId, ini, fin) {
  if (!cristina || boxId !== BOX_CRISTINA) return null;
  const m = cristina.manana && ini < CORTE_TARDE;
  const t = cristina.tarde && fin > CORTE_TARDE;
  if (!m && !t) return null;
  return { codigo: 'cristina_box5', texto: `Cristina atiende en el Box 5 ${m && t ? 'todo el día' : m ? 'a la mañana' : 'a la tarde'}: el turno se superpone${(m && fin > CORTE_TARDE && !t) || (t && ini < CORTE_TARDE && !m) ? ' en parte' : ''}.` };
}

// Boxes donde la paciente puede atenderse para un servicio (orden: preferidos,
// después rotación por uso en el mes, después el orden de la Grilla).
export function boxesCandidatos(plan, servicio, { boxes, servicioInfo, usoMes = {} }) {
  const info = servicioInfo ? servicioInfo(servicio) : null;
  const ids = (boxes || []).map((b) => b.id);
  const compat = info && arr(info.boxes).length ? ids.filter((id) => info.boxes.includes(id)) : ids;
  const pro = new Set(plan ? plan.boxes.prohibidos : []);
  const perm = plan && plan.boxes.permitidos.length ? new Set(plan.boxes.permitidos) : null;
  const pref = plan ? plan.boxes.preferidos.filter((b) => !pro.has(b)) : [];
  return compat.filter((id) => !pro.has(id) && (!perm || perm.has(id))).sort((a, b) => {
    const pa = pref.includes(a) ? 0 : 1, pb = pref.includes(b) ? 0 : 1;
    return pa - pb || (usoMes[a] || 0) - (usoMes[b] || 0) || ids.indexOf(a) - ids.indexOf(b);
  });
}

// Inconsistencias del catálogo: un box cuyo rótulo dice que ahí se hace algo
// (p. ej. «CRIO Y HIFU») pero los servicios de eso no están habilitados en ese
// box. Solo se informa: nunca se modifica la configuración.
const PALABRAS = [
  { re: /hi-?fu/i, nombre: 'HIFU' }, { re: /crio/i, nombre: 'Crio' }, { re: /drenaje/i, nombre: 'Drenaje' },
  { re: /facial/i, nombre: 'Facial' }, { re: /depila/i, nombre: 'Depilación' }, { re: /mio\s*-?up/i, nombre: 'Mio Up' },
  { re: /radiofrec/i, nombre: 'Radiofrecuencia' }, { re: /cavita/i, nombre: 'Ultracavitación' }, { re: /corporal/i, nombre: 'Corporal' },
];
export function inconsistenciasCatalogo({ boxes, servicios, boxesPorServicio }) {
  const out = [];
  const asig = (n) => { const v = boxesPorServicio && (boxesPorServicio.get ? boxesPorServicio.get(n) : boxesPorServicio[n]); return arr(Array.isArray(v) ? v : v ? [v] : []); };
  (boxes || []).forEach((b) => {
    const rotulo = `${b.title || b.label || ''} ${b.sub || ''}`;
    PALABRAS.filter((p) => p.re.test(rotulo)).forEach((p) => {
      (servicios || []).filter((s) => p.re.test(s)).forEach((s) => {
        const a = asig(s);
        if (a.length && !a.includes(b.id)) out.push({ boxId: b.id, box: b.title || b.label || b.id, servicio: s, palabra: p.nombre, texto: `${b.title || b.id} dice «${(b.sub || '').trim()}» pero «${s}» no está habilitado en ese box.` });
      });
    });
  });
  const vistos = new Set();
  return out.filter((x) => { const k = `${x.boxId}|${x.servicio}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
}

// ── Alertas antes de agendar / mover / duplicar ───────────────────────────
// prop: { dni, nombre, fecha, hora, servicio, boxId, dur, ignorarId, accion }
// ctx: { plan, control, boxes, servicioInfo, cristina, ocupacion, bloqueos, desbloqueos, pacientes, reservasPaciente }
// Devuelve { bloqueos:[...], alertas:[...], otrasPendientes:[...], boxesLibres:[...] }
export function evaluarAgenda(prop, ctx) {
  const bloqueos = [], alertas = [];
  const plan = ctx.plan ? normalizarPlan(ctx.plan) : null;
  const nombre = primerNombre(prop.nombre);
  const ini = horaAMin(prop.hora), dur = prop.dur > 0 ? prop.dur : 30, fin = ini + dur;
  const cat = categoriaPlan(prop.servicio, ctx.servicioInfo ? ctx.servicioInfo(prop.servicio) : null);
  const boxNombre = (id) => { const b = (ctx.boxes || []).find((x) => x.id === id); return b ? (b.title || b.label || id) : id; };
  const otrasPendientes = [];
  const ctrl = ctx.control;
  if (plan && ctrl && ctrl.estado !== 'sin_plan') {
    const k = ctrl.por[cat];
    // si se está moviendo un turno que ya cuenta en este mes, no se cuenta dos veces
    const yaCuenta = prop.ignorarId && k.lista.some((x) => x.id === prop.ignorarId && (x.estado === 'agendada' || x.estado === 'realizada'));
    const libres = k.pendientes + (yaCuenta ? 1 : 0);
    CATEGORIAS.filter((c) => c !== cat && ctrl.por[c].pendientes > 0).forEach((c) => otrasPendientes.push({ categoria: c, cantidad: ctrl.por[c].pendientes }));
    const resto = otrasPendientes.map((o) => `${o.cantidad} sesi${o.cantidad === 1 ? 'ón' : 'ones'} ${o.categoria === 'otros' ? 'de otros tratamientos' : (o.cantidad === 1 ? ETIQUETA_CAT_1[o.categoria] : ETIQUETA_CAT[o.categoria].toLowerCase())}`).join(' y ');
    if (k.contratadas === 0) {
      alertas.push({ codigo: 'no_contratada', texto: `⚠️ ${nombre} no tiene ${cat === 'otros' ? 'otros tratamientos' : `sesiones ${ETIQUETA_CAT[cat].toLowerCase()}`} en su plan de ${nombrePeriodo(ctrl.plan.periodo)}.${resto ? ` Todavía necesita agendar ${resto}.` : ''}` });
    } else if (libres <= 0) {
      alertas.push({ codigo: 'cubierta', texto: `⚠️ ${nombre} ya tiene ${k.contratadas === 1 ? `cubierta su sesión ${ETIQUETA_CAT_1[cat]}` : `cubiertas sus ${k.contratadas} sesiones ${ETIQUETA_CAT[cat].toLowerCase()}`}.${resto ? ` Todavía necesita agendar ${resto}.` : ''}` });
    }
  }
  if (plan) {
    if (plan.boxes.prohibidos.includes(prop.boxId)) bloqueos.push({ codigo: 'box_prohibido', texto: `🚫 ${nombre} no puede utilizar el ${boxNombre(prop.boxId)} según su planificación.` });
    else if (plan.boxes.permitidos.length && !plan.boxes.permitidos.includes(prop.boxId)) bloqueos.push({ codigo: 'box_no_permitido', texto: `🚫 El ${boxNombre(prop.boxId)} no está entre los boxes permitidos de ${nombre}.` });
    const dow = NOMBRES_DOW[diaSemana(prop.fecha)];
    const enFranja = (h) => { const f = franjaMin(h); return f && h.dias.includes(dow) && ini < f.b && f.a < fin; };
    const dentro = (h) => { const f = franjaMin(h); return f && h.dias.includes(dow) && ini >= f.a && fin <= f.b; };
    plan.horarios.filter((h) => h.tipo === 'prohibido' && enFranja(h)).forEach((h) => bloqueos.push({ codigo: 'horario_prohibido', texto: `🚫 ${nombre} no puede ${ETIQUETA_DIA[dow].toLowerCase()} de ${h.desde} a ${h.hasta} (horario prohibido en su plan).` }));
    const oblig = plan.horarios.filter((h) => h.tipo === 'obligatorio' && h.confirmado);
    if (oblig.length && !oblig.some(dentro)) alertas.push({ codigo: 'fuera_obligatorio', texto: `⚠️ Queda fuera de los horarios obligatorios de ${nombre}.` });
    else if (!oblig.length) { const ut = horariosUtiles(plan); if (ut.length && !ut.some(dentro)) alertas.push({ codigo: 'fuera_preferido', texto: `ℹ️ Queda fuera de los días y horarios que prefiere ${nombre} (es una preferencia).` }); }
    plan.ausencias.forEach((a) => { if (a.desde && a.hasta && prop.fecha >= a.desde && prop.fecha <= a.hasta) alertas.push({ codigo: 'ausente', texto: `⚠️ ${nombre} avisó que está ausente del ${a.desde.slice(8)}/${a.desde.slice(5, 7)} al ${a.hasta.slice(8)}/${a.hasta.slice(5, 7)}${a.nota ? ` (${a.nota})` : ''}.` }); });
    const sep = plan.separacionMinDias;
    const otras = (ctx.reservasPaciente || []).filter((r) => r.id !== prop.ignorarId);
    if (sep) { const cerca = otras.find((r) => Math.abs(diferenciaDias(r.fecha, prop.fecha)) < sep && r.fecha !== prop.fecha); if (cerca) alertas.push({ codigo: 'separacion', texto: `⚠️ Su plan pide al menos ${sep} día${sep === 1 ? '' : 's'} entre sesiones y tiene otra el ${cerca.fecha.slice(8)}/${cerca.fecha.slice(5, 7)}.` }); }
  }
  if (cat === 'facial') {
    const fac = (ctx.reservasPaciente || []).filter((r) => r.id !== prop.ignorarId && r.categoria === 'facial' && r.fecha !== prop.fecha).find((r) => Math.abs(diferenciaDias(r.fecha, prop.fecha)) < FACIAL_MIN_DIAS);
    if (fac) alertas.push({ codigo: 'facial15', texto: `⚠️ Tiene otro facial el ${fac.fecha.slice(8)}/${fac.fecha.slice(5, 7)}: entre faciales se recomiendan ${FACIAL_MIN_DIAS} días como mínimo.` });
  }
  const cr = choqueCristina(ctx.cristina, prop.boxId, ini, fin);
  if (cr) bloqueos.push(cr);
  const info = ctx.servicioInfo ? ctx.servicioInfo(prop.servicio) : null;
  if (info && arr(info.boxes).length && !info.boxes.includes(prop.boxId)) alertas.push({ codigo: 'box_incompatible', texto: `⚠️ «${prop.servicio}» no está habilitado en el ${boxNombre(prop.boxId)} (Servicios y boxes).` });
  if (prop.servicioAntes && prop.servicioAntes !== prop.servicio) alertas.push({ codigo: 'cambia_servicio', texto: `ℹ️ Al pasar al ${boxNombre(prop.boxId)} el servicio cambia de «${prop.servicioAntes}» a «${prop.servicio}».` });
  // boxes compatibles y libres en ese mismo horario
  let boxesLibres = [];
  if (bloqueos.length || alertas.some((a) => a.codigo === 'box_incompatible')) {
    boxesLibres = boxesCandidatos(plan, prop.servicio, { boxes: ctx.boxes, servicioInfo: ctx.servicioInfo }).filter((id) => {
      if (id === prop.boxId) return false;
      if (choqueCristina(ctx.cristina, id, ini, fin)) return false;
      const ev = evaluarOcurrencia({ ocupacion: ctx.ocupacion || [], bloqueos: ctx.bloqueos || [], desbloqueos: ctx.desbloqueos || [], servicios: {}, boxes: ctx.boxes }, { fecha: prop.fecha, hora: prop.hora, dur, boxId: id, dni: '', servicio: prop.servicio, categoria: cat, ignorarId: prop.ignorarId });
      return !ev.motivos.length;
    }).map((id) => ({ id, nombre: boxNombre(id) }));
  }
  return { categoria: cat, bloqueos, alertas, otrasPendientes, boxesLibres, hayAlgo: bloqueos.length + alertas.length > 0 };
}

// ── Completar mes según planificación ─────────────────────────────────────
// ctx: {
//   periodo, hoy, planes: [{ plan, paciente:{dni, fullName, planificacion?, phone?}, acuerdo? }],
//   reservas (todas las del mes y vecinas, crudas con id), esActiva, yaPaso, boxDe, durDe, noCuenta,
//   boxes:[{id,title}], servicioInfo(n) → {duracionMin, boxes:[ids]}, bloqueos, desbloqueos,
//   cristina: { [fecha]: {manana,tarde} }, suspendidos: Set(dni), clavePaciente(r)→dni,
//   soloDnis?: [dni], fijadas?: [{...propuesta}], excluidas?: Set(clave)
// }
export function claveSesion(periodo, dni, categoria, fecha, hora) { return `${periodo}|${dni}|${categoria}|${fecha}|${normHora(hora)}`; }
export const idReservaPlan = (clave) => `pm_${idReservaDe(clave).slice(3)}`;
export function locksDe(p) {
  const out = []; const ini = horaAMin(p.hora);
  for (let m = ini; m < ini + p.dur; m += PASO_MIN) out.push(`pm_${p.fecha}_${minAHora(m).replace(':', '')}_${p.boxId}`);
  return out;
}

// Alternativas útiles: primero un horario por día distinto (no cinco opciones
// del mismo día separadas 15 minutos), después el resto.
function alternativasVariadas(ops, fechaElegida, max) {
  const dias = new Set([fechaElegida]); const out = [];
  ops.forEach((x) => { if (out.length < max && !dias.has(x.fecha)) { dias.add(x.fecha); out.push(x); } });
  ops.forEach((x) => { if (out.length < max && !out.includes(x) && x.fecha !== fechaElegida) out.push(x); });
  return out.map((x) => ({ fecha: x.fecha, hora: x.hora, boxId: x.boxId }));
}

export function completarMes(ctx) {
  const periodo = ctx.periodo;
  const [anio, mes] = periodo.split('-').map(Number);
  const desde = ctx.hoy && ctx.hoy >= `${periodo}-01` ? sumarDias(ctx.hoy, 1) : `${periodo}-01`;
  const dias = diasDelMes(anio, mes).filter((f) => f >= desde);
  const ocupacion = ocupacionDesdeReservas(ctx.reservas || [], { esActiva: ctx.esActiva, boxDe: ctx.boxDe, duracionDe: ctx.durDe });
  const propuestas = [], noUbicadas = [], omitidas = [];
  const pacientesMap = {};
  const trabajos = [];
  const excluidas = ctx.excluidas || new Set();

  (ctx.planes || []).forEach(({ plan: raw, paciente, acuerdo }) => {
    const dni = String(paciente && paciente.dni || (raw && raw.dni) || '').trim();
    if (!dni || (ctx.soloDnis && !ctx.soloDnis.includes(dni))) return;
    const nombre = (paciente && (paciente.fullName || paciente.nombre)) || dni;
    pacientesMap[dni] = paciente && paciente.planificacion ? { planificacion: paciente.planificacion } : {};
    if (ctx.suspendidos && ctx.suspendidos.has(dni)) { omitidas.push({ dni, paciente: nombre, motivo: 'En lista de suspensión: no se crean reservas automáticas (su historial queda intacto).' }); return; }
    const v = validarPlan(raw, { acuerdo });
    if (!v.aptoAutomatizar) { omitidas.push({ dni, paciente: nombre, motivo: `Planificación no apta para automatizar: ${[...v.errores, ...v.pendientes].map((x) => x.mensaje).concat(v.inconsistencias.map((x) => x.texto)).concat(v.plan.estado !== 'confirmado' ? ['está en borrador (confirmala primero)'] : []).slice(0, 3).join(' · ') || 'revisá el plan'}` }); return; }
    const plan = v.plan;
    const kDni = ctx.claveDni ? ctx.claveDni(dni) : dni;
    const esDel = (r) => (ctx.clavePaciente ? ctx.clavePaciente(r) : String(r.dni || '').trim()) === kDni;
    const control = controlMes(plan, { reservas: ctx.reservas, periodo, esDelPaciente: esDel, yaPaso: ctx.yaPaso, esActiva: ctx.esActiva, servicioInfo: ctx.servicioInfo, noCuenta: ctx.noCuenta, durDe: ctx.durDe, boxDe: ctx.boxDe });
    const propias = (ctx.reservas || []).filter((r) => esDel(r) && ctx.esActiva(r) && fechaValida(r.fecha)).map((r) => ({ id: r.id, fecha: r.fecha, categoria: categoriaPlan(r.servicio, ctx.servicioInfo ? ctx.servicioInfo(r.servicio) : null), boxId: ctx.boxDe(r) }));
    const usoMes = {};
    propias.filter((r) => r.fecha.startsWith(periodo)).forEach((r) => { usoMes[r.boxId] = (usoMes[r.boxId] || 0) + 1; });
    CATEGORIAS.forEach((cat) => {
      const n = control.por[cat].pendientes;
      if (!n) return;
      const sv = servicioDe(plan, cat);
      for (let i = 0; i < n; i++) trabajos.push({ dni, nombre, plan, cat, servicio: sv.servicio, dur: sv.duracion, i, n, propias, usoMes });
    });
  });

  const franjasDe = (plan) => {
    const ut = horariosUtiles(plan);
    const ob = ut.filter((h) => h.tipo === 'obligatorio');
    return (ob.length ? ob : ut).map((h) => ({ ...h, ...franjaMin(h), nivel: h.tipo === 'alternativo' ? 2 : 0 }));
  };
  const prohibidoEn = (plan, dow, a, b) => plan.horarios.some((h) => h.tipo === 'prohibido' && h.dias.includes(dow) && franjaMin(h) && a < franjaMin(h).b && franjaMin(h).a < b);
  const semanaCount = (t, fecha) => { const s = inicioSemana(fecha); return t.propias.filter((r) => inicioSemana(r.fecha) === s).length + propuestas.filter((p) => p.dni === t.dni && inicioSemana(p.fecha) === s).length; };

  const opciones = (t, { contarSolo = false } = {}) => {
    const out = [];
    const franjas = franjasDe(t.plan);
    const boxesOk = boxesCandidatos(t.plan, t.servicio, { boxes: ctx.boxes, servicioInfo: ctx.servicioInfo, usoMes: t.usoMes });
    const sep = t.plan.separacionMinDias || 0;
    const objetivo = dias.length ? Math.min(dias.length - 1, Math.round(((t.i + 0.5) * dias.length) / t.n)) : 0;
    dias.forEach((f, idxDia) => {
      const dow = NOMBRES_DOW[diaSemana(f)];
      if (t.plan.ausencias.some((a) => a.desde && f >= a.desde && f <= a.hasta)) return;
      const delPaciente = [...t.propias, ...propuestas.filter((p) => p.dni === t.dni)];
      if (delPaciente.some((r) => r.fecha === f)) return; // una sesión por día (las dobles se agendan a mano)
      if (sep && delPaciente.some((r) => Math.abs(diferenciaDias(r.fecha, f)) < sep)) return;
      if (t.cat === 'facial' && delPaciente.some((r) => r.categoria === 'facial' && Math.abs(diferenciaDias(r.fecha, f)) < FACIAL_MIN_DIAS)) return;
      if (t.plan.frecuenciaSemanal && semanaCount(t, f) >= t.plan.frecuenciaSemanal) return;
      franjas.filter((h) => h.dias.includes(dow)).forEach((h) => {
        for (let m = h.a; m + t.dur <= h.b; m += PASO_MIN) {
          if (prohibidoEn(t.plan, dow, m, m + t.dur)) continue;
          for (const boxId of boxesOk) {
            if (choqueCristina((ctx.cristina || {})[f], boxId, m, m + t.dur)) continue;
            const ev = evaluarOcurrencia({ ocupacion, bloqueos: ctx.bloqueos || [], desbloqueos: ctx.desbloqueos || [], servicios: {}, pacientes: pacientesMap, boxes: ctx.boxes }, { fecha: f, hora: minAHora(m), dur: t.dur, boxId, dni: t.dni, servicio: t.servicio, categoria: t.cat === 'otros' ? 'relax' : t.cat });
            if (ev.motivos.length) continue;
            if (contarSolo) { out.push(1); continue; }
            const pref = t.plan.boxes.preferidos.includes(boxId) ? 0 : 1;
            out.push({ fecha: f, hora: minAHora(m), boxId, nivel: h.nivel, tipo: h.tipo, puntaje: Math.abs(idxDia - objetivo) * 10 + h.nivel * 15 + pref * 2 + (m - h.a) / 60, advertencias: ev.advertencias });
          }
        }
      });
    });
    return out;
  };

  // Primero las sesiones más restringidas (menos lugares posibles).
  trabajos.forEach((t) => { t.libertad = opciones(t, { contarSolo: true }).length; });
  trabajos.sort((a, b) => a.libertad - b.libertad || a.dni.localeCompare(b.dni) || a.i - b.i);

  (ctx.fijadas || []).forEach((p) => { propuestas.push({ ...p, fijada: true }); ocupacion.push({ id: p.idReserva, fecha: p.fecha, ini: horaAMin(p.hora), dur: p.dur, boxId: p.boxId, dni: p.dni, nombre: p.paciente, servicio: p.servicio }); });

  trabajos.forEach((t) => {
    if ((ctx.fijadas || []).some((p) => p.dni === t.dni && p.categoria === t.cat && p.ordinal === t.i)) return;
    const ops = opciones(t).filter((o) => !excluidas.has(claveSesion(periodo, t.dni, t.cat, o.fecha, o.hora)));
    if (!ops.length) { noUbicadas.push({ dni: t.dni, paciente: t.nombre, categoria: t.cat, servicio: t.servicio, motivo: t.libertad ? 'Los horarios compatibles ya se usaron para otras sesiones.' : 'No hay ningún horario compatible con su disponibilidad, boxes y bloqueos en lo que queda del mes.' }); return; }
    ops.sort((a, b) => a.puntaje - b.puntaje);
    const o = ops[0];
    const clave = claveSesion(periodo, t.dni, t.cat, o.fecha, o.hora);
    const p = { clave, idReserva: idReservaPlan(clave), dni: t.dni, paciente: t.nombre, categoria: t.cat, ordinal: t.i, servicio: t.servicio, dur: t.dur, fecha: o.fecha, hora: o.hora, boxId: o.boxId,
      motivo: `${ETIQUETA_CAT[t.cat]}: falta${t.n === 1 ? '' : 'n'} ${t.n} · horario ${TIPOS_HORARIO[o.tipo].toLowerCase()}${t.plan.boxes.preferidos.includes(o.boxId) ? ' · box preferido' : ''}`,
      estado: 'compatible', conflictos: [], advertencias: o.advertencias.map((a) => a.texto), alternativas: alternativasVariadas(ops.slice(1), o.fecha, 5) };
    propuestas.push(p);
    ocupacion.push({ id: p.idReserva, fecha: p.fecha, ini: horaAMin(p.hora), dur: p.dur, boxId: p.boxId, dni: p.dni, nombre: p.paciente, servicio: p.servicio });
    t.usoMes[p.boxId] = (t.usoMes[p.boxId] || 0) + 1;
  });
  propuestas.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora) || a.paciente.localeCompare(b.paciente));
  const n = propuestas.length, q = noUbicadas.length;
  return {
    propuestas, noUbicadas, omitidas,
    resumen: { compatibles: n, pendientes: q, omitidas: omitidas.length, texto: `Se encontraron ${n} horario${n === 1 ? '' : 's'} compatible${n === 1 ? '' : 's'}.${q ? ` Queda${q === 1 ? '' : 'n'} ${q} sesi${q === 1 ? 'ón' : 'ones'} pendiente${q === 1 ? '' : 's'} de ubicación.` : ''}` },
  };
}

// Revalida una propuesta contra datos frescos (antes de guardar).
export function revalidarPropuesta(p, ctx) {
  const ocupacion = ocupacionDesdeReservas(ctx.reservas || [], { esActiva: ctx.esActiva, boxDe: ctx.boxDe, duracionDe: ctx.durDe });
  const ev = evaluarOcurrencia({ ocupacion, bloqueos: ctx.bloqueos || [], desbloqueos: ctx.desbloqueos || [], servicios: {}, boxes: ctx.boxes }, { fecha: p.fecha, hora: p.hora, dur: p.dur, boxId: p.boxId, dni: p.dni, servicio: p.servicio, categoria: p.categoria, ignorarId: p.idReserva });
  const conf = ev.motivos.map((m) => m.texto);
  const cr = choqueCristina((ctx.cristina || {})[p.fecha], p.boxId, horaAMin(p.hora), horaAMin(p.hora) + p.dur);
  if (cr) conf.push(cr.texto);
  if (ctx.plan && normalizarPlan(ctx.plan).boxes.prohibidos.includes(p.boxId)) conf.push('Box prohibido en su planificación.');
  return conf;
}

// Escritura con transacción y candados por franja de 15 min del box: dos
// operadores que confirman el mismo horario → solo uno gana. Idempotente: el
// id de la reserva es determinístico (doble clic o recarga no duplican).
// tx: { get(ref) → {exists(), data()}, set(ref, data) } · refs(tipo, id) → ref
// extras: [{ col, id, data }] que se crean solo si no existen (p. ej. los
// bloqueos de horario que acompañan a cada reserva, igual que el alta manual).
// opts.forzar: la administradora decidió agendar igual → no se rechaza por box ocupado,
// pero nunca se pisan los candados de otra reserva.
export async function reservarEnTransaccion(tx, refs, p, datosReserva, extras = [], opts = {}) {
  const forzar = !!(opts && opts.forzar);
  const lockLibre = [];
  const rRef = refs('reservas', p.idReserva);
  const lockIds = locksDe(p);
  const rSnap = await tx.get(rRef);
  const lockSnaps = [];
  for (const id of lockIds) lockSnaps.push(await tx.get(refs('reservas_slots', id)));
  const extraSnaps = [];
  for (const x of extras) extraSnaps.push(await tx.get(refs(x.col, x.id)));
  if (rSnap.exists()) return { resultado: 'ya_existia' };
  // un candado tomado por otra reserva todavía activa = ocupado
  for (let i = 0; i < lockSnaps.length; i++) {
    const s = lockSnaps[i];
    if (!s.exists()) { lockLibre[i] = true; continue; }
    const d = s.data() || {};
    if (!d.reservaId || d.reservaId === p.idReserva) { lockLibre[i] = true; continue; }
    const otra = await tx.get(refs('reservas', d.reservaId));
    const od = otra.exists() ? (otra.data() || {}) : null;
    const activa = od && ![od.estado, od.status].map((x) => String(x || '').toLowerCase()).some((e) => e === 'cancelado' || e === 'cancelada');
    if (activa && od.fecha === p.fecha && (od.box || null) === p.boxId) { if (!forzar) return { resultado: 'ocupado', por: d.reservaId }; continue; }
    lockLibre[i] = true;
  }
  tx.set(rRef, datosReserva);
  extras.forEach((x, i) => { if (!extraSnaps[i].exists()) tx.set(refs(x.col, x.id), x.data); });
  lockIds.forEach((id, i) => { if (lockLibre[i]) tx.set(refs('reservas_slots', id), { reservaId: p.idReserva, fecha: p.fecha, boxId: p.boxId, origen: 'plan_mes' }); });
  return { resultado: 'creada', forzada: forzar };
}

// ── Estado del mes (todas las pacientes) ──────────────────────────────────
// filas: [{ dni, nombre, control }] → tarjetas con su lista de pacientes.
export function estadoDelMes(filas) {
  const t = { activos: [], completos: [], sinPlan: [], faltan: [], conflictos: [], corpPend: [], facPend: [], cancelSinReprog: [], excedidas: [], revision: [] };
  const sum = { contratadas: 0, realizadas: 0, agendadas: 0, pendientes: 0, corporalesPend: 0, facialesPend: 0 };
  filas.forEach((f) => {
    const c = f.control;
    t.activos.push(f.dni);
    if (c.estado === 'sin_plan') { t.sinPlan.push(f.dni); return; }
    sum.contratadas += c.totales.contratadas; sum.realizadas += c.totales.realizadas; sum.agendadas += c.totales.agendadas; sum.pendientes += c.totales.pendientes;
    sum.corporalesPend += c.por.corporal.pendientes; sum.facialesPend += c.por.facial.pendientes;
    if (c.totales.pendientes === 0 && !c.conflictos.length) t.completos.push(f.dni);
    if (c.totales.pendientes > 0) t.faltan.push(f.dni);
    if (c.conflictos.length) t.conflictos.push(f.dni);
    if (c.por.corporal.pendientes) t.corpPend.push(f.dni);
    if (c.por.facial.pendientes) t.facPend.push(f.dni);
    if (c.totales.sinReprogramar) t.cancelSinReprog.push(f.dni);
    if (c.totales.excedidas) t.excedidas.push(f.dni);
    if (c.totales.revision) t.revision.push(f.dni);
  });
  return { listas: t, sumas: sum };
}

// ── HIFU / Crio: lee la fila de Control de sesiones (no la recalcula) ─────
export function textoHifu(plan, filasControl) {
  const p = plan ? normalizarPlan(plan) : null;
  const fd = (x) => (x ? String(x).split('-').reverse().join('/') : '—');
  const filas = filasControl || [];
  const lineas = filas.map((f) => `${f.icono || ''} ${f.etiqueta}: última ${fd(f.fechaUltima)} · ${f.estado === 'cumplido' ? `plazo de ${f.plazo} días cumplido el ${fd(f.fechaCumplimiento)}: habilitada la revisión profesional (no se agenda sola)` : f.estado === 'espera' ? `próxima habilitada desde ${fd(f.fechaCumplimiento)} (faltan ${f.faltan} días)` : 'sin sesión registrada'}${f.proxima ? ` · próximo turno ${fd(f.proxima.fecha)}` : ''}`.trim());
  const req = p ? ({ si: 'Requiere HIFU', no: 'No requiere HIFU', evaluar: 'HIFU a evaluar por la profesional' })[p.hifu.requiere] : '';
  return { requiere: req, detalle: p && p.hifu.requiere !== 'no' ? [p.hifu.zona && `zona ${p.hifu.zona}`, p.hifu.duracion && `${p.hifu.duracion} min`, p.hifu.incluido === 'adicional' ? 'adicional al plan' : 'incluido en el plan', p.hifu.indicacion && `indicación: ${p.hifu.indicacion}`].filter(Boolean).join(' · ') : '', lineas };
}
