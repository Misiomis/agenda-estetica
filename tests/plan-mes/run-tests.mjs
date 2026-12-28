// Pruebas del Plan del mes (js/plan-mes.js) — SOLO datos ficticios.
// node tests/plan-mes/run-tests.mjs
import {
  planVacio, normalizarPlan, validarPlan, controlMes, evaluarAgenda, completarMes, reservarEnTransaccion,
  estadoDelMes, inconsistenciasCatalogo, choqueCristina, copiarAlMes, borradorDesdePreferencias, locksDe, idReservaPlan, claveSesion,
} from '../../js/plan-mes.js';
import { validarPlanificacion } from '../../js/planificacion-paciente.js';
import { ocupacionDesdeReservas } from '../../js/duplicar-mes.js';

let ok = 0, mal = 0;
const t = (nombre, cond, extra) => { if (cond) { ok++; console.log('  ✓', nombre); } else { mal++; console.log('  ✗', nombre, extra !== undefined ? JSON.stringify(extra) : ''); } };
const seccion = (s) => console.log('\n' + s);

const HOY = '2026-12-10';
const BOXES = [{ id: 'b6', title: 'Box 1', sub: 'CRIO Y HIFU · Ultracavitación y radiofrecuencia corporal' }, { id: 'b4', title: 'Box 2', sub: 'SOLO DRENAJE' }, { id: 'b3', title: 'Box 3', sub: 'FACIAL' }, { id: 'b1', title: 'Box 4', sub: 'MIO UP' }, { id: 'b2', title: 'Box 5', sub: 'DEPILACIÓN Y VELA' }];
const SERV = { 'Corporal Ficticio': { duracionMin: 60, boxes: ['b6', 'b4', 'b1'] }, 'Facial Ficticio': { duracionMin: 45, boxes: ['b3'] }, 'Drenaje Ficticio': { duracionMin: 60, boxes: ['b4'] } };
const servicioInfo = (n) => SERV[n] || null;
const esActiva = (r) => !['cancelado', 'cancelada'].includes(String(r.estado || '').toLowerCase());
const yaPaso = (r) => r.fecha < HOY;
const boxDe = (r) => r.box || null;
const durDe = (r) => Number(r.duracionMinutos) || 30;
const base = { periodo: '2026-12', esActiva, yaPaso, servicioInfo, boxDe, durDe };

const planOk = (extra = {}) => normalizarPlan({
  ...planVacio('2026-12', '90000001'), estado: 'confirmado',
  sesiones: { corporal: 5, facial: 3, otros: 0 },
  servicios: [{ categoria: 'corporal', servicio: 'Corporal Ficticio', duracion: 60 }, { categoria: 'facial', servicio: 'Facial Ficticio', duracion: 45 }],
  horarios: [{ dias: ['lunes', 'miercoles', 'viernes'], desde: '09:00', hasta: '12:00', tipo: 'preferido' }],
  ...extra,
});
const res = (id, fecha, hora, servicio, box, extra = {}) => ({ id, dni: '90000001', nombre: 'Paciente Prueba Uno', fecha, hora, servicio, box, duracionMinutos: (SERV[servicio] || {}).duracionMin || 60, estado: 'confirmado', ...extra });

// ── Caso 1 ───────────────────────────────────────────────────────────────
seccion('Caso 1 · 5 corporales + 3 faciales = 8; acuerdo de 7');
{
  const p = planOk();
  const v = validarPlan(p, { acuerdo: { sesionesCorporales: 4, sesionesFaciales: 3 } });
  t('el plan suma 8 sesiones', p.sesiones.corporal + p.sesiones.facial === 8);
  t('acuerdo de 7 → inconsistencia', v.inconsistencias.some((x) => x.codigo === 'acuerdo_total'), v.inconsistencias);
  t('con inconsistencia no es apto para automatizar', !v.aptoAutomatizar);
  const v2 = validarPlan({ ...p, sesionesDobles: 1 }, { acuerdo: { sesionesCorporales: 4, sesionesFaciales: 3 } });
  t('sesión doble explícita (8 sesiones en 7 visitas) → coincide', v2.inconsistencias.length === 0, v2.inconsistencias);
  t('con la doble y horario de 3 h, apto', v2.aptoAutomatizar, [...v2.errores, ...v2.pendientes]);
  const v3 = validarPlan({ ...p, sesionesDobles: 1, horarios: [{ dias: ['lunes'], desde: '09:00', hasta: '10:30', tipo: 'preferido' }] }, { acuerdo: { sesionesCorporales: 4, sesionesFaciales: 3 } });
  t('doble de 105 min en franja de 90 → error de duración', v3.errores.some((e) => e.campo === 'dobles'), v3.errores);
  const v4 = validarPlan(p, { acuerdo: { sesionesCorporales: 5, sesionesFaciales: 3 } });
  t('acuerdo igual (5+3) → sin inconsistencias', v4.inconsistencias.length === 0 && v4.aptoAutomatizar);
}

// ── Caso 2 ───────────────────────────────────────────────────────────────
seccion('Caso 2 · una 6.ª corporal → alerta');
{
  const p = planOk();
  const reservas = [res('r1', '2026-12-02', '09:00', 'Corporal Ficticio', 'b6'), res('r2', '2026-12-04', '09:00', 'Corporal Ficticio', 'b6'), res('r3', '2026-12-07', '09:00', 'Corporal Ficticio', 'b6'), res('r4', '2026-12-14', '09:00', 'Corporal Ficticio', 'b6'), res('r5', '2026-12-16', '09:00', 'Corporal Ficticio', 'b6'), res('f1', '2026-12-11', '10:00', 'Facial Ficticio', 'b3')];
  const control = controlMes(p, { ...base, reservas });
  t('corporales: 3 realizadas + 2 agendadas, 0 pendientes', control.por.corporal.realizadas === 3 && control.por.corporal.agendadas === 2 && control.por.corporal.pendientes === 0, control.por.corporal);
  t('faciales: 2 pendientes', control.por.facial.pendientes === 2);
  t('estado 🔴 faltan agendar', control.estado === 'faltan' && control.ico === '🔴');
  const ev = evaluarAgenda({ dni: '90000001', nombre: 'Miriam Ficticia', fecha: '2026-12-18', hora: '09:00', servicio: 'Corporal Ficticio', boxId: 'b6', dur: 60 }, { plan: p, control, boxes: BOXES, servicioInfo });
  const a = ev.alertas.find((x) => x.codigo === 'cubierta');
  t('alerta «ya tiene cubiertas sus 5 sesiones corporales»', a && /Miriam ya tiene cubiertas sus 5 sesiones corporales/.test(a.texto), ev.alertas);
  t('… y «Todavía necesita agendar 2 sesiones faciales»', a && /Todavía necesita agendar 2 sesiones faciales/.test(a.texto), a && a.texto);
  const ev2 = evaluarAgenda({ dni: '90000001', nombre: 'Miriam', fecha: '2026-12-16', hora: '10:00', servicio: 'Corporal Ficticio', boxId: 'b6', dur: 60, ignorarId: 'r5' }, { plan: p, control, boxes: BOXES, servicioInfo });
  t('mover una corporal ya agendada no dispara la alerta', !ev2.alertas.some((x) => x.codigo === 'cubierta'), ev2.alertas);
  const control2 = controlMes(p, { ...base, reservas: [...reservas, res('r6', '2026-12-18', '09:00', 'Corporal Ficticio', 'b6', { planAdicional: { autorizado: true } })] });
  t('sesión adicional autorizada: no cuenta como excedida', control2.por.corporal.excedidas === 0 && control2.por.corporal.adicionales === 1, control2.por.corporal);
  const control3 = controlMes(p, { ...base, reservas: [...reservas, res('r6', '2026-12-18', '09:00', 'Corporal Ficticio', 'b6')] });
  t('sin autorizar: queda 1 excedida y conflicto', control3.por.corporal.excedidas === 1 && control3.conflictos.some((c) => c.codigo === 'excedidas'));
}

// ── Caso 3 ───────────────────────────────────────────────────────────────
seccion('Caso 3 · Box 2 prohibido → bloqueado');
{
  const p = planOk({ boxes: { permitidos: [], prohibidos: ['b4'], preferidos: [] } });
  const control = controlMes(p, { ...base, reservas: [] });
  const ev = evaluarAgenda({ dni: '90000001', nombre: 'Miriam', fecha: '2026-12-14', hora: '09:00', servicio: 'Corporal Ficticio', boxId: 'b4', dur: 60 }, { plan: p, control, boxes: BOXES, servicioInfo, ocupacion: [] });
  t('bloqueo «🚫 Miriam no puede utilizar el Box 2 según su planificación.»', ev.bloqueos.some((b) => b.texto === '🚫 Miriam no puede utilizar el Box 2 según su planificación.'), ev.bloqueos);
  t('ofrece boxes compatibles libres (sin el Box 2)', ev.boxesLibres.length > 0 && !ev.boxesLibres.some((b) => b.id === 'b4'), ev.boxesLibres);
  const r = completarMes({ ...base, hoy: HOY, planes: [{ plan: p, paciente: { dni: '90000001', fullName: 'Miriam' } }], reservas: [], boxes: BOXES, bloqueos: [], cristina: {} });
  t('el completado automático nunca usa el Box 2', r.propuestas.length > 0 && r.propuestas.every((x) => x.boxId !== 'b4'));
  const pp = planOk({ boxes: { permitidos: [], prohibidos: ['b4'], preferidos: ['b4'] } });
  t('prohibido gana sobre preferido (advertencia)', validarPlan(pp).advertencias.some((a) => a.campo === 'boxes'));
  const inc = inconsistenciasCatalogo({ boxes: BOXES, servicios: ['Hi-Fu Corporal', 'Tratamientos Corporales', 'Facial Ficticio'], boxesPorServicio: new Map([['Hi-Fu Corporal', ['b1']], ['Tratamientos Corporales', ['b4']], ['Facial Ficticio', ['b3']]]) });
  t('catálogo: Box 1 «CRIO Y HIFU» sin Hi-Fu Corporal → se informa', inc.some((x) => x.boxId === 'b6' && x.servicio === 'Hi-Fu Corporal'), inc);
  t('catálogo: Box 1 sin Tratamientos Corporales → se informa', inc.some((x) => x.boxId === 'b6' && x.servicio === 'Tratamientos Corporales'));
}

// ── Caso 4 ───────────────────────────────────────────────────────────────
seccion('Caso 4 · Cristina en el Box 5 → sin superposición');
{
  t('mañana con Cristina: 10:00 en Box 5 choca', !!choqueCristina({ manana: true }, 'b2', 600, 660));
  t('superposición parcial 13:30–14:30 con Cristina a la mañana', !!choqueCristina({ manana: true, tarde: false }, 'b2', 810, 870));
  t('tarde sin Cristina: 15:00 libre', !choqueCristina({ manana: true, tarde: false }, 'b2', 900, 960));
  t('otro box no se ve afectado', !choqueCristina({ manana: true, tarde: true }, 'b3', 600, 660));
  const p = planOk({ servicios: [{ categoria: 'corporal', servicio: 'Depi Ficticio', duracion: 60 }, { categoria: 'facial', servicio: 'Facial Ficticio', duracion: 45 }] });
  const ev = evaluarAgenda({ dni: '90000001', nombre: 'Ana', fecha: '2026-12-14', hora: '10:00', servicio: 'Depi Ficticio', boxId: 'b2', dur: 60 }, { plan: p, control: null, boxes: BOXES, servicioInfo, cristina: { manana: true } });
  t('al agendar: bloqueo con texto de Cristina', ev.bloqueos.some((b) => b.codigo === 'cristina_box5'), ev.bloqueos);
  const cris = {}; ['2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18', '2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30'].forEach((f) => { cris[f] = { manana: true, tarde: true }; });
  const r = completarMes({ ...base, hoy: HOY, planes: [{ plan: planOk({ servicios: [{ categoria: 'corporal', servicio: 'Box5 Ficticio', duracion: 60 }, { categoria: 'facial', servicio: 'Facial Ficticio', duracion: 45 }] }), paciente: { dni: '90000001' } }], reservas: [], boxes: BOXES, servicioInfo: (n) => (n === 'Box5 Ficticio' ? { duracionMin: 60, boxes: ['b2'] } : servicioInfo(n)), bloqueos: [], cristina: cris });
  t('completar mes: ninguna sesión en el Box 5 con Cristina', r.propuestas.filter((x) => x.boxId === 'b2').every((x) => !cris[x.fecha]), r.propuestas.map((x) => x.fecha + ' ' + x.boxId));
}

// ── Caso 5 ───────────────────────────────────────────────────────────────
seccion('Caso 5 · cancelar → se recupera el cupo');
{
  const p = planOk();
  const rs = [res('c1', '2026-12-14', '09:00', 'Corporal Ficticio', 'b6'), res('c2', '2026-12-16', '09:00', 'Corporal Ficticio', 'b6')];
  const antes = controlMes(p, { ...base, reservas: rs });
  const despues = controlMes(p, { ...base, reservas: [rs[0], { ...rs[1], estado: 'cancelado' }] });
  t('antes: 3 corporales pendientes', antes.por.corporal.pendientes === 3);
  t('después de cancelar: 4 pendientes (cupo recuperado)', despues.por.corporal.pendientes === 4 && despues.por.corporal.canceladas === 1);
  t('cancelación sin reprogramar contada', despues.totales.sinReprogramar === 1);
  const aus = controlMes(p, { ...base, reservas: [res('a1', '2026-12-02', '09:00', 'Corporal Ficticio', 'b6', { asistencia: 'ausente' })] });
  t('sesión pasada marcada «no asistió» → pendiente de revisión', aus.por.corporal.revision === 1 && aus.conflictos.some((c) => c.codigo === 'revision'));
}

// ── Caso 6 ───────────────────────────────────────────────────────────────
seccion('Caso 6 · reprogramar al mes siguiente → se recalculan ambos meses');
{
  const p12 = planOk(), p01 = { ...copiarAlMes(p12, '2027-01'), estado: 'confirmado' };
  const r = res('m1', '2026-12-21', '09:00', 'Corporal Ficticio', 'b6');
  const dic1 = controlMes(p12, { ...base, reservas: [r] }), ene1 = controlMes(p01, { ...base, periodo: '2027-01', reservas: [r] });
  const movida = { ...r, fecha: '2027-01-04' };
  const dic2 = controlMes(p12, { ...base, reservas: [movida] }), ene2 = controlMes(p01, { ...base, periodo: '2027-01', reservas: [movida] });
  t('diciembre pasa de 4 a 5 pendientes', dic1.por.corporal.pendientes === 4 && dic2.por.corporal.pendientes === 5);
  t('enero pasa de 5 a 4 pendientes', ene1.por.corporal.pendientes === 5 && ene2.por.corporal.pendientes === 4);
  const dup = controlMes(p12, { ...base, reservas: [r, r] });
  t('el mismo turno dos veces no se cuenta doble', dup.por.corporal.agendadas === 1);
  t('copiar a enero no toca diciembre', p12.periodo === '2026-12' && p01.periodo === '2027-01');
}

// ── Caso 7 ───────────────────────────────────────────────────────────────
seccion('Caso 7 · dos operadores, mismo horario → solo uno');
{
  const store = new Map();
  const refs = (col, id) => `${col}/${id}`;
  const tx = () => {
    const escritos = [];
    return { get: async (ref) => ({ exists: () => store.has(ref), data: () => store.get(ref) }), set: (ref, d) => escritos.push([ref, d]), commit: () => escritos.forEach(([r, d]) => store.set(r, d)) };
  };
  const pA = { idReserva: idReservaPlan(claveSesion('2026-12', 'A', 'corporal', '2026-12-14', '09:00')), fecha: '2026-12-14', hora: '09:00', dur: 60, boxId: 'b6' };
  const pB = { idReserva: idReservaPlan(claveSesion('2026-12', 'B', 'corporal', '2026-12-14', '09:30')), fecha: '2026-12-14', hora: '09:30', dur: 60, boxId: 'b6' };
  const t1 = tx(); const r1 = await reservarEnTransaccion(t1, refs, pA, { fecha: pA.fecha, box: 'b6', estado: 'confirmado' }); t1.commit();
  const t2 = tx(); const r2 = await reservarEnTransaccion(t2, refs, pB, { fecha: pB.fecha, box: 'b6', estado: 'confirmado' }); t2.commit();
  t('el primero se crea', r1.resultado === 'creada');
  t('el segundo (se pisa 09:30–10:00) queda rechazado', r2.resultado === 'ocupado', r2);
  const t3 = tx(); const r3 = await reservarEnTransaccion(t3, refs, pA, {}); t3.commit();
  t('doble clic / recarga: «ya existía», no duplica', r3.resultado === 'ya_existia');
  store.set(`reservas/${pA.idReserva}`, { ...store.get(`reservas/${pA.idReserva}`), estado: 'cancelado' });
  const t4 = tx(); const r4 = await reservarEnTransaccion(t4, refs, pB, { fecha: pB.fecha, box: 'b6', estado: 'confirmado' }); t4.commit();
  t('si la primera se cancela, el horario se libera', r4.resultado === 'creada', r4);
  t('candados cada 15 min del box', locksDe(pA).length === 4 && locksDe(pA)[0] === 'pm_2026-12-14_0900_b6');
  // «Agendar igual»: la administradora decide; se crea, pero sin pisar candados ajenos
  const pC = { idReserva: idReservaPlan(claveSesion('2026-12', 'C', 'corporal', '2026-12-14', '09:45')), fecha: '2026-12-14', hora: '09:45', dur: 60, boxId: 'b6' };
  const t5 = tx(); const r5 = await reservarEnTransaccion(t5, refs, pC, { fecha: pC.fecha, box: 'b6', estado: 'confirmado' }); t5.commit();
  t('sin forzar, superpuesto → ocupado', r5.resultado === 'ocupado', r5);
  const t6 = tx(); const r6 = await reservarEnTransaccion(t6, refs, pC, { fecha: pC.fecha, box: 'b6', estado: 'confirmado' }, [], { forzar: true }); t6.commit();
  t('forzado («lo decido yo») → se crea', r6.resultado === 'creada' && r6.forzada === true, r6);
  t('forzado no pisa los candados de la otra reserva', store.get('reservas_slots/pm_2026-12-14_1000_b6').reservaId === pB.idReserva && store.get('reservas_slots/pm_2026-12-14_1030_b6').reservaId === pC.idReserva);
  const t7 = tx(); const r7 = await reservarEnTransaccion(t7, refs, pC, {}, [], { forzar: true }); t7.commit();
  t('forzado dos veces no duplica', r7.resultado === 'ya_existia');
}

// ── Caso 8 ───────────────────────────────────────────────────────────────
seccion('Caso 8 · 8 pendientes y 4 lugares → propone 4 e informa 4');
{
  const p = planOk({ horarios: [{ dias: ['lunes'], desde: '09:00', hasta: '10:00', tipo: 'obligatorio' }], servicios: [{ categoria: 'corporal', servicio: 'Corporal Ficticio', duracion: 60 }, { categoria: 'facial', servicio: 'Facial Ficticio', duracion: 45 }] });
  // lunes que quedan desde el 11/12: 14, 21, 28 → 3 lugares; agrego el viernes 11 como 4.º
  const p2 = { ...p, horarios: [...p.horarios, { dias: ['viernes'], desde: '09:00', hasta: '10:00', tipo: 'obligatorio' }] };
  const r = completarMes({ ...base, hoy: HOY, planes: [{ plan: p2, paciente: { dni: '90000001', fullName: 'Paciente Ocho' } }], reservas: [], boxes: BOXES, servicioInfo, bloqueos: [], cristina: {} });
  const lugares = new Set(r.propuestas.map((x) => x.fecha)).size;
  t('8 pendientes en total', r.propuestas.length + r.noUbicadas.length === 8, r.resumen);
  t('propone solo lugares reales (1 por día disponible)', r.propuestas.length === lugares && lugares <= 7, r.propuestas.map((x) => x.fecha));
  t('informa las que no entran', r.noUbicadas.length === 8 - r.propuestas.length && /Queda/.test(r.resumen.texto), r.resumen.texto);
  // Escenario exacto 4/4: 4 viernes/lunes posibles (11, 14, 18, 21) y el resto bloqueado por cierres
  const cierres = ['2026-12-25', '2026-12-28'].map((f) => ({ id: 'x' + f, tipo: 'cierre_dia', fecha: f, desde: 0, hasta: 1440, motivo: 'Cierre ficticio' }));
  const r2 = completarMes({ ...base, hoy: HOY, planes: [{ plan: p2, paciente: { dni: '90000001', fullName: 'Paciente Ocho' } }], reservas: [], boxes: BOXES, servicioInfo, bloqueos: cierres, cristina: {} });
  t('con 4 días hábiles: «Se encontraron 4 horarios compatibles. Quedan 4 sesiones pendientes de ubicación.»', r2.resumen.texto === 'Se encontraron 4 horarios compatibles. Quedan 4 sesiones pendientes de ubicación.', r2.resumen.texto);
  t('nunca inventa: ninguna propuesta en días cerrados', r2.propuestas.every((x) => !['2026-12-25', '2026-12-28'].includes(x.fecha)));
  t('ninguna propuesta se superpone con otra', (() => { const o = ocupacionDesdeReservas(r2.propuestas.map((x) => ({ id: x.idReserva, fecha: x.fecha, hora: x.hora, box: x.boxId, duracionMinutos: x.dur, dni: x.dni })), { esActiva: () => true, boxDe: (x) => x.box, duracionDe: (x) => x.duracionMinutos }); return o.every((a) => !o.some((b) => b !== a && b.fecha === a.fecha && b.boxId === a.boxId && a.ini < b.ini + b.dur && b.ini < a.ini + a.dur)); })());
  t('faciales separados 15 días o más', (() => { const f = r2.propuestas.filter((x) => x.categoria === 'facial').map((x) => x.fecha).sort(); return f.every((d, i) => !i || (new Date(d) - new Date(f[i - 1])) / 864e5 >= 15); })());
  const ocupado = completarMes({ ...base, hoy: HOY, planes: [{ plan: p2, paciente: { dni: '90000001' } }], reservas: [{ id: 'otra', dni: '90000099', fecha: '2026-12-14', hora: '09:00', servicio: 'Corporal Ficticio', box: 'b6', duracionMinutos: 60, estado: 'confirmado' }], boxes: [BOXES[0], BOXES[2]], servicioInfo, bloqueos: [], cristina: {} });
  t('respeta turnos de otras pacientes (no pisa el Box 1 ocupado)', ocupado.propuestas.every((x) => !(x.fecha === '2026-12-14' && x.boxId === 'b6')));
}

// ── Caso 9 ───────────────────────────────────────────────────────────────
seccion('Caso 9 · paciente suspendida → sin reservas automáticas');
{
  const rs = [res('h1', '2026-11-03', '09:00', 'Corporal Ficticio', 'b6')];
  const copia = JSON.stringify(rs);
  const r = completarMes({ ...base, hoy: HOY, planes: [{ plan: planOk(), paciente: { dni: '90000001', fullName: 'Suspendida Ficticia' } }], reservas: rs, boxes: BOXES, servicioInfo, bloqueos: [], cristina: {}, suspendidos: new Set(['90000001']) });
  t('no propone ninguna reserva', r.propuestas.length === 0);
  t('figura como omitida con el motivo', r.omitidas.length === 1 && /suspensión/.test(r.omitidas[0].motivo));
  t('el historial queda intacto', JSON.stringify(rs) === copia);
}

// ── Caso 10 ──────────────────────────────────────────────────────────────
seccion('Caso 10 · planificación vacía nunca es apta para automatizar');
{
  const v = validarPlan(planVacio('2026-12', '90000001'));
  t('plan vacío: no apto', !v.aptoAutomatizar && v.pendientes.length > 0);
  const v2 = validarPlan({ ...planVacio('2026-12', '90000001'), estado: 'confirmado' });
  t('vacío y confirmado: igual no apto', !v2.aptoAutomatizar);
  const v3 = validarPlan({ ...planOk(), estado: 'borrador' });
  t('completo pero en borrador: no apto', !v3.aptoAutomatizar);
  const r = completarMes({ ...base, hoy: HOY, planes: [{ plan: planVacio('2026-12', '90000001'), paciente: { dni: '90000001' } }], reservas: [], boxes: BOXES, servicioInfo, bloqueos: [], cristina: {} });
  t('completar mes con plan vacío: 0 propuestas, omitida', r.propuestas.length === 0 && r.omitidas.length === 1);
  const sinConfirmar = validarPlan({ ...planOk(), horarios: [{ dias: ['lunes'], desde: '09:00', hasta: '12:00', tipo: 'preferido', confirmado: false }] });
  t('horario histórico sin confirmar: no apto', !sinConfirmar.aptoAutomatizar && sinConfirmar.pendientes.some((x) => /confirmalo/.test(x.mensaje)));
  const b = borradorDesdePreferencias({ disponibilidad: { modo: 'preferida', dias: { martes: [{ desde: '15:00', hasta: '18:00' }] } }, preferencias: { tratamientos: [{ tratamiento: 'facial', estado: 'a_considerar', franjas: [] }] } }, '2026-12', '90000001');
  t('importar preferencias → borrador con horarios sin confirmar', b.estado === 'borrador' && b.horarios.length === 1 && b.horarios[0].confirmado === false);
  t('tratamiento «a considerar» no se vuelve contratado', b.sesiones.facial === 0 && b.tratamientosAConsiderar.includes('facial'));
}

// ── Corrección del error de validación ───────────────────────────────────
seccion('Planificación general · tratamiento vacío ya no da «Todo completo»');
{
  const v = validarPlanificacion({ tratamiento: 'corporal', disponibilidad: { modo: 'preferida', dias: {} }, preferencias: { tratamientos: [{ tratamiento: 'facial', estado: 'activo', franjas: [], frecuencia: {} }] } });
  t('tratamiento sin días ni horarios → queda como pendiente', v.pendientes.length > 0, v.pendientes);
  t('… y sigue pidiendo la disponibilidad', v.pendientes.some((x) => x.campo === 'disponibilidad'));
  const v2 = validarPlanificacion({ tratamiento: 'corporal', disponibilidad: { modo: 'preferida', dias: {} }, preferencias: { tratamientos: [{ tratamiento: 'facial', estado: 'activo', franjas: [{ dias: ['lunes'], desde: '09:00', hasta: '12:00' }], frecuencia: {} }] } });
  t('con días y horarios del tratamiento: sin ese pendiente', !v2.pendientes.some((x) => x.campo === 'pref:trat_sin_horario' || x.campo === 'disponibilidad'), v2.pendientes);
}

seccion('Estado del mes');
{
  const filas = [
    { dni: 'a', control: controlMes(planOk(), { ...base, reservas: [] }) },
    { dni: 'b', control: controlMes(null, { ...base, reservas: [] }) },
  ];
  const e = estadoDelMes(filas);
  t('tarjetas: 2 activos, 1 sin plan, 1 con pendientes', e.listas.activos.length === 2 && e.listas.sinPlan.length === 1 && e.listas.faltan.length === 1);
  t('sumas: 8 contratadas, 5 corporales y 3 faciales pendientes', e.sumas.contratadas === 8 && e.sumas.corporalesPend === 5 && e.sumas.facialesPend === 3);
}

console.log(`\n${'='.repeat(60)}\n${mal ? `FALLARON ${mal} de ${ok + mal}` : `TODAS LAS PRUEBAS DEL PLAN DEL MES OK (${ok})`}`);
process.exit(mal ? 1 : 0);
