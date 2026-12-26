// Pruebas del motor de Mimar T Inteligente 2.0 — solo datos ficticios.
import * as M from '../../mimar-inteligente/motor.js';

let fallas = 0, total = 0;
const ok = (c, msg) => { total++; if (c) console.log('ok -', msg); else { fallas++; console.log('FALLA -', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (${JSON.stringify(a)})`);

const HOY = '2026-12-28';
const at = (h, f = HOY) => M.instanteAR(f, h);
const ahora = at('10:20');
const T = (id, x, col = 'reservas') => M.turnoDesde(col, id, { estado: 'confirmado', duracionMinutos: 60, ...x });

// ── fechas y horas
ok(M.fechaValida('2026-02-28') && !M.fechaValida('2026-02-31') && !M.fechaValida('28/12/2026'), 'valida fechas reales');
ok(M.horaValida('9:30') && M.horaValida('21:00') && !M.horaValida('25:00') && !M.horaValida('9.30'), 'valida horas');
eq(M.horaDeMs(at('09:05')), '09:05', 'instante AR ida y vuelta');
const malo = T('m1', { nombre: 'Ana Falsa', fecha: '2026-13-40', hora: '99:99' });
ok(!malo.valida && malo.problemas.length === 2 && malo.inicioMs === null, 'turno con fecha y hora inválidas queda marcado, sin inventar hora');

// ── agenda ficticia del día
const turnos = [
  T('a1', { nombre: 'Ana Ficticia', dni: '11111111', fecha: HOY, hora: '09:30', box: 'b1', servicio: 'Criolipolisis', atendidoPor: 'Gimena', recepcion: { llegadaMs: at('09:28'), inicioMs: at('09:32') } }),
  T('a2', { nombre: 'Ana Ficticia', dni: '11111111', fecha: HOY, hora: '10:30', box: 'b3', servicio: 'Facial', duracionMinutos: 30 }),
  T('b1', { nombre: 'Bea Prueba', dni: '22222222', fecha: HOY, hora: '10:00', box: 'b4', servicio: 'Drenaje' }),
  T('c1', { nombre: 'Caro Ejemplo', dni: '33333333', fecha: HOY, hora: '10:45', box: 'b2', servicio: 'Mio Up', atendidoPor: 'Cristina' }),
  T('d1', { nombre: 'Dani Demo', dni: '44444444', fecha: HOY, hora: '10:45', box: 'b6', servicio: 'HIFU' }),
  T('e1', { nombre: 'Eli Test', dni: '55555555', fecha: HOY, hora: '08:00', box: 'b1', servicio: 'Presoterapia', atendidoPor: 'Gimena' }),
  T('f1', { nombre: 'Fer Cancel', fecha: HOY, hora: '11:00', box: 'b1', estado: 'cancelado' }),
  T('g1', { nombre: 'Bloqueado admin', servicio: 'No disponible', fecha: HOY, hora: '12:00', box: 'b1' }),
  T('h1', { nombre: 'Hilda Choque', dni: '66666666', fecha: HOY, hora: '10:15', box: 'b4', servicio: 'Drenaje', atendidoPor: 'Gimena' }),
];
const visitas = M.visitasDe(turnos);
ok(!visitas.some((v) => v.nombre === 'Bloqueado admin'), 'los bloqueos de admin no se muestran como pacientes');
const ana = visitas.find((v) => v.dni === '11111111');
ok(ana && ana.tramos.length === 2 && ana.box.includes('→'), 'una paciente que cambia de box es una sola visita');
eq(M.estadoTurno({ ...ana.principal, recepcion: ana.recepcion }, ahora), 'en_atencion', 'estado en atención por inicio registrado');

const ahoraSec = M.seccionAhora(visitas, ahora);
ok(ahoraSec.some((v) => v.dni === '11111111') && ahoraSec.some((v) => v.dni === '22222222'), '«Ahora» muestra a quienes están en atención o en horario');
const bea = ahoraSec.find((v) => v.dni === '22222222');
eq(bea.estado, 'en_horario', 'sesión prevista sin llegada se distingue de asistencia confirmada');

const prox = M.proximaLlegada(visitas, ahora);
ok(prox && prox.visitas.length === 2 && prox.visitas.every((v) => v.hora === '10:45'), 'próxima llegada muestra todas las del mismo horario aunque haya sesiones en curso');
eq(M.duracionTexto(prox.faltaMs), '25 min', 'cuenta regresiva');
eq([M.nivelAlerta(40 * M.MIN), M.nivelAlerta(25 * M.MIN), M.nivelAlerta(12 * M.MIN), M.nivelAlerta(3 * M.MIN), M.nivelAlerta(-1)], ['tranquilo', 'u30', 'u15', 'u5', 'ahora'], 'alertas progresivas 30/15/5');
eq(M.nivelAlerta(25 * M.MIN, [20, 10, 3]), 'tranquilo', 'umbrales configurables');

const sup = M.superposiciones(turnos);
ok(sup.length === 1 && sup[0].box, 'detecta la superposición de dos pacientes en el mismo box');

// ── prioridades
const manana = M.sumarDiasISO ? null : null;
const MAN = '2026-12-29';
const vManana = M.visitasDe([T('m2', { nombre: 'Mora Mañana', fecha: MAN, hora: '09:00', telefono: '3764000001' }), T('m3', { nombre: 'Nina Mañana', fecha: MAN, hora: '10:00', recepcion: { confirmadaMs: at('09:00') } })]);
const ayer = M.visitasDe([T('y1', { nombre: 'Yami Ayer', fecha: '2026-12-27', hora: '16:00' }), T('y2', { nombre: 'Zoe Ayer', fecha: '2026-12-27', hora: '17:00', detalleSesion: 'Se trabajó abdomen' })]);
const kitsRaw = [
  ['k1', { nombrePaciente: 'Kiara Kit', dni: '77777777', telefono: '3764111111', estado: 'pendiente', fecha: new Date(ahora - 2 * M.HORA).toISOString(), totalPedido: 30000, productosDetalle: [{ nombre: 'Sérum', precio: 10000, cantidad: 2 }, { nombre: 'Crema', precio: 10000 }], pagos: [{ monto: 10000, fecha: HOY }] }],
  ['k2', { nombrePaciente: 'Kiara Kit', dni: '77777777', telefono: '3764111111', estado: 'pendiente', fecha: new Date(ahora - 3 * M.HORA).toISOString(), totalPedido: 30000, productosDetalle: [{ nombre: 'Sérum', precio: 10000, cantidad: 2 }, { nombre: 'Crema', precio: 10000 }] }],
  ['k3', { nombrePaciente: 'Lola Lista', telefono: '', estado: 'listo', fecha: '2026-12-10T12:00:00.000Z', totalPedido: 25000, productosDetalle: [{ nombre: 'Gel', precio: 20000 }] }],
  ['k4', { nombrePaciente: 'Meli Entregado', estado: 'entregado', fecha: '2026-12-01T12:00:00.000Z', totalPedido: 15000, productosDetalle: [{ nombre: 'Tónico' }], pagos: [{ monto: 5000, fecha: '2026-12-01' }] }],
  ['k5', { nombrePaciente: 'Viejo Formato', estado: 'pendiente', fecha: '2026-12-20T12:00:00.000Z', totalPedido: 20000, productosDetalle: [{ nombre: 'A', precio: 10000 }, { nombre: 'A', precio: 10000 }] }],
];
const kits = kitsRaw.map(([id, d]) => M.kitDesde(id, d, ahora));
const k1 = kits[0];
ok(k1.cantidad === 3 && k1.sumaProductos === 30000 && !k1.diferencia, 'kit formato nuevo: cantidades y subtotales correctos');
ok(k1.abonado === 10000 && k1.saldo === 20000, 'kit: importe abonado y saldo salen de los pagos registrados en el pedido');
eq(kits[4].items.map((l) => [l.nombre, l.cantidad, l.subtotal]), [['A', 2, 20000]], 'kit formato antiguo (una entrada por unidad) se agrupa bien');
eq(k1.etapa, 'nuevo', 'kit recién pedido = Nuevo');
eq(kits[2].etapa, 'listo', 'estado «listo» del panel = Listo para entregar (ya no desaparece)');
const ctl3 = M.controlesKit(kits[2], kits, ahora);
ok(ctl3.some((c) => c.tipo === 'diferencia') && ctl3.some((c) => c.tipo === 'antiguo') && ctl3.some((c) => c.tipo === 'sin_tel'), 'kit: diferencia de total, antigüedad y teléfono inválido');
ok(M.controlesKit(k1, kits, ahora).some((c) => c.tipo === 'duplicado'), 'kit: posible duplicado');
ok(M.controlesKit(kits[3], kits, ahora).some((c) => c.tipo === 'sin_precio') && M.controlesKit(kits[3], kits, ahora).some((c) => c.tipo === 'saldo'), 'kit entregado con saldo y producto sin precio');
eq(M.ESTADO_PANEL_DE_ETAPA.avisada, 'listo', 'etapas compatibles con el estado que usa el panel');

const visHoy = visitas.filter((v) => v.fecha === HOY);
const envios = [{ idContacto: 'reservas_m2__2026-12-29_09:00_confirmacion', nombre: 'Mora Mañana', creadoMs: ahora - 20 * M.MIN }];
let pr = M.prioridades({ hoyISO: HOY, ahora, visitasHoy: visHoy, visitasAnteriores: ayer, visitasManana: vManana, turnosHoy: turnos, kits, enviosPendientes: envios, contactos: {} });
const tipos = (t) => pr.filter((p) => p.tipo === t);
ok(tipos('llegada').some((p) => p.titulo.includes('Bea')), 'urgente: turno empezado sin llegada registrada');
ok(tipos('detalle').some((p) => p.titulo.includes('Eli') && p.nivel === 'hoy'), 'sesión terminada hoy sin detalle');
ok(tipos('detalle').some((p) => p.titulo.includes('Yami') && p.nivel === 'urgente') && !tipos('detalle').some((p) => p.titulo.includes('Zoe')), 'sesión de días anteriores sin detalle es urgente; con detalle no aparece');
ok(!tipos('detalle').some((p) => p.titulo.includes('Ana')), 'no se da por realizada (ni se pide detalle) una sesión en curso');
ok(tipos('confirmacion').length === 1 && tipos('confirmacion')[0].titulo.includes('Mora'), 'turnos de mañana sin confirmar (la confirmada no aparece)');
ok(tipos('superposicion').length === 1, 'superposición como urgente');
ok(tipos('profesional').some((p) => p.titulo.includes('Bea') || p.titulo.includes('Dani')), 'paciente sin profesional asignada');
ok(tipos('envio').length === 1 && tipos('envio')[0].nivel === 'urgente', 'mensaje de WhatsApp sin confirmar');
ok(tipos('kit').length >= 2, 'pedidos de kit pendientes');
ok(new Set(pr.map((p) => p.id)).size === pr.length, 'sin duplicados');
const idB = tipos('llegada').find((p) => p.titulo.includes('Bea')).id;
pr = M.prioridades({ hoyISO: HOY, ahora, visitasHoy: visHoy, turnosHoy: turnos, estadosPend: { [idB]: { estado: 'pospuesto', hastaMs: ahora + M.HORA } } });
ok(!pr.some((p) => p.id === idB), 'posponer oculta hasta la hora elegida');
pr = M.prioridades({ hoyISO: HOY, ahora, visitasHoy: visHoy, turnosHoy: turnos, estadosPend: { [idB]: { estado: 'resuelto', por: 'Gimena', ms: ahora } } });
ok(pr.find((p) => p.id === idB).nivel === 'resuelto', 'resuelto pasa a 🟢');
pr = M.prioridades({ hoyISO: HOY, ahora, visitasHoy: visHoy, turnosHoy: turnos, estadosPend: { [idB]: { estado: 'revisar', responsable: 'Cristina' } } });
ok(pr.find((p) => p.id === idB).nivel === 'proximo' && pr.find((p) => p.id === idB).responsable === 'Cristina', 'revisar más tarde + responsable');
const beaLlego = M.visitasDe(turnos.map((t) => (t.id === 'b1' ? { ...t, recepcion: { ...t.recepcion, llegadaMs: at('10:02') } } : t)));
pr = M.prioridades({ hoyISO: HOY, ahora, visitasHoy: beaLlego, turnosHoy: turnos });
ok(!pr.some((p) => p.id === idB), 'lo resuelto desde otro lado (llegada registrada) desaparece solo');

// ── preparar el día
const dia = M.prepararDia({ fecha: HOY, visitas: visHoy, turnos, kits, ahora, cristina: { manana: true, tarde: false } });
ok(dia.total === 6 && dia.canceladas === 1, 'preparar mi día: total y canceladas');
ok(dia.filasBox.some((f) => f.usado && f.bloques.length) && dia.filasBox.every((f) => Array.isArray(f.libres)), 'línea de tiempo por box con horarios libres');
ok(dia.alertas.some((a) => a.includes('superposición')) && dia.alertas.some((a) => a.includes('Cristina')), 'alertas de planificación');
ok(dia.kitsPreparar.length >= 2, 'kits a preparar');

// ── resumen de paciente
const hist = [
  T('p1', { nombre: 'Ana Ficticia', dni: '11111111', fecha: '2026-12-10', hora: '09:00', servicio: 'Criolipolisis', detalleSesion: 'Abdomen', atendidoPor: 'Gimena' }),
  T('p2', { nombre: 'Ana Ficticia', dni: '11111111', fecha: '2026-12-17', hora: '09:00', servicio: 'Criolipolisis' }),
  T('p3', { nombre: 'Ana Ficticia', dni: '11111111', fecha: '2026-12-20', hora: '09:00', servicio: 'Consulta inicial' }),
  T('p4', { nombre: 'Ana Ficticia', dni: '11111111', fecha: '2027-01-05', hora: '09:00', servicio: 'Criolipolisis' }),
];
const rp = M.resumenPaciente({ turnos: hist, ahora });
ok(rp.sesionesPasadas === 2 && rp.sesionesConRegistro === 1, 'resumen: sesiones de tratamiento (consulta inicial no cuenta) y cuáles tienen registro');
ok(rp.proxima && rp.proxima.fecha === '2027-01-05' && rp.pendientesAgendadas === 1, 'resumen: próxima sesión y pendientes agendadas');
ok(rp.detallesAnteriores[0].texto === 'Abdomen', 'resumen: detalles anteriores');

// ── cierre
const inf = M.informeCierre({ fecha: HOY, ahora: at('20:00'), visitas: visHoy, turnos, kitsAbiertos: kits.filter((k) => !['entregado', 'cancelado'].includes(k.etapa)), kitsDelDia: [], manana: { total: 2, sinConfirmar: 1 }, prioridadesAbiertas: [] });
ok(inf.atendidas.n === 1 && inf.canceladas.n === 1, 'cierre: atendidas solo con registro real, canceladas aparte');
ok(inf.sinRegistro.n >= 3, 'cierre: turnos pasados sin registro de asistencia se informan aparte');
const txt = M.textoResumenGimena(inf);
ok(/Hoy se atendieron 1 paciente/.test(txt) && /Mañana hay 2 turnos, de los cuales 1 todavía requiere confirmación/.test(txt), 'resumen para Gimena: ' + txt);
ok(inf.programadas.items.length === inf.programadas.n && inf.atendidas.items.length === 1, 'cada número del cierre trae los registros que lo originan');

// ── estadísticas
const r = M.rangoPeriodo('semana', HOY);
eq([r.desde, r.hasta], ['2026-12-28', '2027-01-03'], 'rango semanal lunes a domingo');
eq(M.rangoPeriodo('mes', '2027-01-15').anterior, { desde: '2026-12-01', hasta: '2026-12-31' }, 'mes anterior cruza el año');
const est = M.estadisticas({ turnos: [...turnos, ...hist], desde: '2026-12-01', hasta: '2026-12-31', ahora: at('20:00') });
ok(est.canceladas === 1 && est.atendidas >= 5, 'estadísticas: atendidas y canceladas');
ok(est.duracionPromedio.length === 0, 'sin datos reales suficientes no se inventa la duración promedio');
const con = M.conclusiones(est, { ...est, atendidas: 0, canceladas: 0, ausencias: 0 }, 'Esta semana', 'la anterior');
ok(con.every((c) => !/NaN|undefined|Infinity/.test(c)), 'conclusiones sin valores inventados');
const pocas = M.conclusiones({ ...est, atendidas: 2, canceladas: 1, conRegistro: 2, tratamientos: [], horas: [], canceladasPorFranja: [] }, { ...est, atendidas: 1, canceladas: 0 }, 'Hoy', 'ayer');
ok(pocas[0].includes('no hay datos suficientes'), 'con pocos datos no se sacan conclusiones');
eq(M.variacion(118, 100), 18, 'variación porcentual');

// ── relevo, búsqueda, silencio, plantillas
ok(!M.validarNota({ texto: 'x', prioridad: 'alta', para: 'Gimena' }).ok && M.validarNota({ texto: 'Falta reponer gel', prioridad: 'media', para: 'Ambas' }).ok, 'validación de notas de relevo');
ok(M.buscar('kiara', { visitas, kits }).length === 2 && M.buscar('3764111', { visitas, kits }).length === 2, 'búsqueda global por nombre y teléfono');
ok(M.enSilencio(at('23:30'), { desde: '22:00', hasta: '07:00' }) && !M.enSilencio(at('12:00'), { desde: '22:00', hasta: '07:00' }), 'horario de silencio que cruza la medianoche');
const av = M.avisosLlegada(visitas, ahora, { anticipacionMin: 15 });
ok(av.length === 2 && av.every((a) => !/Dani|Caro/.test(a.texto)), 'avisos de llegada sin nombres (privacidad en pantalla bloqueada)');
const msj = M.PLANTILLAS.confirmacion.armar({ nombre: 'MORA mañana', fecha: MAN, hora: '09:00', servicio: 'Drenaje' });
ok(msj.startsWith('Hola Mora') && msj.includes('martes 29 de diciembre a las 09:00 hs'), 'plantilla de confirmación personalizada');
eq(M.idContactoPara({ coleccion: 'reservas', id: 'm2', fecha: MAN, hora: '09:00' }, 'confirmacion').id, 'reservas_m2__2026-12-29_09:00_confirmacion', 'id de contacto por ocurrencia (compatible con el existente)');
eq(M.cambiosParaWhatsApp({ telefono: '3764', nombre: 'A', fecha: HOY, hora: '10:00' }, { telefono: '3765', nombre: 'A', fecha: HOY, hora: '11:00' }), ['cambió el teléfono', 'cambió la fecha u hora'], 'verificación antes de abrir WhatsApp');

console.log(`\n${total - fallas}/${total} pruebas`);
if (fallas) { console.log('HAY FALLAS'); process.exit(1); }
console.log('TODAS LAS PRUEBAS DE MIMAR T INTELIGENTE OK');
