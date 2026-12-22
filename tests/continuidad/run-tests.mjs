// node tests/continuidad/run-tests.mjs — lógica de Continuidad mensual / Reencuentro (datos 100% ficticios).
import {
  hoyAR, periodoSiguiente, sumarMeses, nombreMes, etiquetaPeriodo, finPeriodo, textoInactividad, idSeguro, idContinuidad,
  partesNombre, armarMensaje, PLANTILLAS_DEFECTO, mezclarPlantillas, indexarPacientes, unirPacientes, filasContinuidad,
  metricasContinuidad, filasReencuentro, puedeContactarContinuidad, seguimientos, estadisticas, aCSV, validarRespuesta,
  normalizarConfig, textoDisponibilidad, FILTROS_CONT, FILTROS_REC, RANGOS_FREC,
} from '../../js/continuidad.js';

let fallas = 0;
const check = (d, c, extra) => { console.log((c ? '  OK  ' : '  FAIL ') + d + (c || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!c) fallas++; };

// ── Fechas y períodos ──
check('hoy en Argentina (UTC-3): 01/01 02:00 UTC sigue siendo 31/12', hoyAR(new Date('2027-01-01T02:00:00Z')) === '2026-12-31');
check('período siguiente a diciembre 2026 = enero 2027', periodoSiguiente('2026-12-21') === '2027-01');
check('sumar meses cruza el año hacia atrás', sumarMeses('2027-01', -1) === '2026-12' && sumarMeses('2026-12', 13) === '2028-01');
check('mes en español y minúsculas', nombreMes('2027-01') === 'enero' && etiquetaPeriodo('2027-02') === 'Febrero 2027');
check('fin de febrero bisiesto', finPeriodo('2028-02') === '2028-02-29');
check('inactividad: 2 meses justos', textoInactividad('2026-10-21', '2026-12-21') === 'Hace 2 meses', textoInactividad('2026-10-21', '2026-12-21'));
check('inactividad: 6 meses y 12 días', textoInactividad('2026-06-09', '2026-12-21') === 'Hace 6 meses y 12 días', textoInactividad('2026-06-09', '2026-12-21'));
check('inactividad: más de un año', textoInactividad('2025-10-01', '2026-12-21') === 'Hace más de un año');
check('ids seguros y únicos (mismo nombre con/sin tilde distintos)', idSeguro('nom:maría pérez') !== idSeguro('nom:maria perez') && /^[\w]+$/.test(idSeguro('nom:maría pérez')));
check('id de continuidad incluye el período (registro único por paciente y mes)', idContinuidad('2027-01', 'dni:30111222').startsWith('2027-01__'));

// ── Nombres y plantillas ──
check('primer nombre en formato título', partesNombre('CLAUDIA MARÍA prueba').nombre === 'Claudia');
check('nombre habitual (saludo) tiene prioridad', partesNombre('Ana Ficticia', 'anita').nombre === 'Anita');
const base = PLANTILLAS_DEFECTO.continuidad.texto;
const vars = { nombre: 'Lucía', apellido: 'Prueba', nombre_completo: 'Lucía Prueba', periodo: '2027-01', tratamiento: 'Tratamiento Facial' };
const m1 = armarMensaje(base, vars, { hifu: false, disculpas: true, anio_nuevo: true });
check('personaliza nombre y mes', m1.startsWith('¡Hola, Lucía! ¿Cómo estás? 🤩') && m1.includes('agenda de enero'));
check('sin HIFU usa el párrafo alternativo con el mes', !/HIFU/.test(m1) && m1.includes('durante el mes de enero y cuál sería tu disponibilidad'));
check('saludo de año nuevo solo en enero', m1.includes('durante este nuevo año') && !armarMensaje(base, { ...vars, periodo: '2027-03' }, { anio_nuevo: true }).includes('nuevo año'));
const m2 = armarMensaje(base, vars, { hifu: true, disculpas: false });
check('con HIFU incluye el recordatorio y saca el alternativo', m2.includes('*HIFU corporal*') && !m2.includes('durante el mes de enero y cuál'));
check('sin disculpas no quedan párrafos vacíos', !m2.includes('disculpas') && !/\n{3,}/.test(m2));
check('conserva emojis, saltos de línea y negritas', m1.includes('💚') && m1.includes('\n\n') && m1.includes('*Espacio Mimar T*'));
check('sin nombre: saludo genérico correcto', armarMensaje(base, { ...vars, nombre: '' }, {}).startsWith('¡Hola! ¿Cómo estás?'));
check('variables {año} y {apellido}', armarMensaje('{apellido} {año}', vars) === 'Prueba 2027');
const mez = mezclarPlantillas({ reencuentro: { id: 'reencuentro', texto: 'Editada {nombre}', version: 3 }, propia: { id: 'propia', nombre: 'Mía', tipo: 'seguimiento', texto: 'x' } });
check('plantilla editada reemplaza a la predeterminada y se suman nuevas', mez.reencuentro.texto === 'Editada {nombre}' && mez.reencuentro.base && mez.propia && !mez.propia.base && mez.frecuente);
check('mensaje de reencuentro sin datos clínicos', !/HIFU|\{tratamiento\}/.test(PLANTILLAS_DEFECTO.reencuentro.texto + PLANTILLAS_DEFECTO.frecuente.texto));

// ── Datos ficticios ──
const HOY = '2026-12-21';
const R = (id, dni, fecha, servicio, extra = {}) => ({ id, dni, nombre: 'Paciente ' + dni, phone: '3757 15' + dni.slice(-6), fecha, hora: '10:00', servicio, estado: 'confirmado', ...extra });
const reservas = [
  R('a1', '1001', '2026-12-02', 'Tratamientos Corporales'), R('a2', '1001', '2027-01-05', 'Hi-Fu Corporal'),                 // activa con HIFU 1a semana de enero
  R('b1', '1002', '2026-11-20', 'Tratamiento Facial'),                                                                        // activa (reciente)
  R('c1', '1003', '2026-12-10', 'Jornada Doc'),                                                                               // solo Doc → no activa para continuidad
  R('d1', '1004', '2026-08-01', 'Tratamiento Facial'), R('d2', '1004', '2026-08-15', 'Tratamiento Facial'),                   // antigua: reencuentro
  ...Array.from({ length: 6 }, (_, i) => R('e' + i, '1005', `2026-0${3 + i}-10`, 'Tratamientos Corporales')),                  // frecuente que dejó de venir
  R('f1', '1006', '2026-12-01', 'Tratamiento Facial'),                                                                         // en lista de suspensión
  R('g1', '1007', '2026-12-05', 'Tratamiento Facial'),                                                                         // no quiere comunicaciones
  R('h1', '1008', '2026-12-06', 'Tratamiento Facial', { estado: 'cancelado' }), R('h2', '1008', '2026-07-01', 'Tratamiento Facial'), // cancelada no cuenta como asistencia
  R('i1', '1009', '2026-12-07', 'Bronceo Radiante-Full Body'),                                                                // bronceado no cuenta
  R('j1', '1010', '2026-12-08', 'Tratamiento Facial'),                                                                         // pausa vigente hasta marzo
];
const noCuenta = (r) => /jornada\s*doc|consulta\s*inicial|bronce|radiante|depila/i.test(r.servicio);
const op = { claveDe: (r) => 'dni:' + r.dni, nombreDe: (r) => r.nombre, esActiva: (r) => r.estado !== 'cancelado', noCuenta, esBloqueo: () => false, yaPaso: (r) => r.fecha <= HOY };
const idx = indexarPacientes(reservas, op);
check('cancelada no cuenta como realizada', idx.get('dni:1008').realizadas.length === 1 && idx.get('dni:1008').canceladas.length === 1);
check('Jornada Doc y bronceado no son sesión', idx.get('dni:1003').realizadas.length === 0 && idx.get('dni:1009').realizadas.length === 0);
const fichas = [{ clave: 'dni:1001', nombre: 'Uno Ficticia', telefono: '3757 15 400100' }, { clave: 'dni:1011', nombre: 'Nueva Sin Turnos', telefono: '' }, { clave: 'dni:1012', nombre: 'Archivada', archivado: true }];
const pacientes = unirPacientes(fichas, idx);
check('pacientes únicos (ficha + solo reservas), sin duplicar', pacientes.size === 12 && pacientes.get('dni:1001').nombre === 'Uno Ficticia');
const numeroWA = (t) => { const d = String(t || '').replace(/\D/g, ''); return d ? '549' + d.replace(/^0/, '').replace(/^(\d{4})15/, '$1') : ''; };
const prefs = new Map([['dni:1007', { noContactar: true }]]);
const pausas = new Map([['dni:1010', '2027-03-01']]);
const ctx = { pacientes, idx, docs: new Map(), prefs, pausas, excluidos: new Set(['dni:1006']), incluidosPrevios: new Set(), periodo: '2027-01', hoy: HOY, config: {}, numeroWA, tratamientoDe: () => 'x' };
let { filas, fuera } = filasContinuidad(ctx);
const claves = filas.map((f) => f.clave).sort();
check('incluye activos (1001, 1002)', claves.includes('dni:1001') && claves.includes('dni:1002'), claves);
check('excluye: solo Doc, antiguas, suspendidos, sin comunicaciones, pausa vigente, bronceado', !claves.some((k) => ['dni:1003', 'dni:1004', 'dni:1005', 'dni:1006', 'dni:1007', 'dni:1009', 'dni:1010'].includes(k)), claves);
check('excluidos explicados', fuera.some((x) => x.clave === 'dni:1006' && /suspensi/i.test(x.motivo)) && fuera.some((x) => x.clave === 'dni:1007') && fuera.some((x) => x.clave === 'dni:1010' && /Pausa/.test(x.motivo)));
const f1 = filas.find((f) => f.clave === 'dni:1001');
check('detecta turnos en el mes y HIFU en la primera semana', f1.turnosMes === 1 && f1.hifuSugerido === true && f1.proximo.startsWith('2027-01-05'));
check('sin HIFU planificado → no sugerido', filas.find((f) => f.clave === 'dni:1002').hifuSugerido === false);
let m = metricasContinuidad(filas);
check('métricas iniciales: todo pendiente', m.total === filas.length && m.pendientes === filas.length && m.enviados === 0);

// Envío confirmado → esperando
const ahora = Date.parse('2026-12-21T15:00:00Z');
const docs = new Map([['dni:1001', { clave: 'dni:1001', periodo: '2027-01', estado: 'esperando', enviadoEn: ahora - 80 * 3600000, ultimoContactoEn: ahora - 80 * 3600000, recordatorios: 0 }]]);
({ filas } = filasContinuidad({ ...ctx, docs }));
m = metricasContinuidad(filas);
check('confirmar envío saca de pendientes y suma enviados', m.pendientes === filas.length - 1 && m.enviados === 1 && m.esperando === 1);
check('filtro por defecto (pendientes) no lo muestra', !filas.filter(FILTROS_CONT.pendiente.fn).some((f) => f.clave === 'dni:1001'));
const pc = puedeContactarContinuidad(filas.find((f) => f.clave === 'dni:1001'), ahora, { horasEspera: 72, maxRecordatorios: 1 });
check('pasadas 72 h se habilita UN recordatorio', pc.ok && pc.tipo === 'recordatorio' && pc.yaContactado);
const pc2 = puedeContactarContinuidad({ doc: { enviadoEn: ahora - 3600000, ultimoContactoEn: ahora - 3600000 }, estado: 'esperando' }, ahora, {});
check('antes de las 72 h no se puede reenviar (advierte duplicado)', !pc2.ok && pc2.yaContactado && /recordatorio se habilita/.test(pc2.motivo));
const pc3 = puedeContactarContinuidad({ doc: { enviadoEn: 1, ultimoContactoEn: 1, recordatorios: 1 }, estado: 'esperando' }, ahora, { maxRecordatorios: 1 });
check('límite de recordatorios respetado', !pc3.ok);
check('respondió → no se le vuelve a escribir', !puedeContactarContinuidad({ doc: { enviadoEn: 1 }, estado: 'continua' }, ahora, {}).ok);
const seg = seguimientos({ filasCont: filas, filasRec: [], hoy: HOY, ahoraMs: ahora, config: {} });
check('más de 72 h sin responder → alerta de seguimiento', seg.sinRespuesta.length === 1 && seg.sinRespuesta[0].puedeRecordar);

// Respuesta "no continúa" no da de baja ni borra
docs.set('dni:1002', { clave: 'dni:1002', periodo: '2027-01', estado: 'no_continua', enviadoEn: ahora, respondidoEn: ahora });
({ filas } = filasContinuidad({ ...ctx, docs }));
check('"No continúa" sigue en el listado del período (no se elimina)', filas.some((f) => f.clave === 'dni:1002' && f.estado === 'no_continua'));
// Renovación: el período siguiente arranca limpio y el anterior se conserva
const feb = filasContinuidad({ ...ctx, docs: new Map(), periodo: '2027-02' });
check('el mes siguiente arranca pendiente (registros independientes)', feb.filas.find((f) => f.clave === 'dni:1002').estado === 'pendiente');
check('paciente con turnos en el mes muestra indicador', filas.find((f) => f.clave === 'dni:1001').turnosMes > 0);

// ── Reencuentro ──
const rec = filasReencuentro({ pacientes, idx, docsRec: new Map(), prefs, excluidos: new Set(['dni:1006']), hoy: HOY, ahoraMs: ahora, config: {}, numeroWA, tratamientoDe: () => 'x' });
const rk = rec.map((f) => f.clave);
check('detecta antiguas (≥60 días, sin turnos futuros)', rk.includes('dni:1004') && rk.includes('dni:1005') && rk.includes('dni:1008'), rk);
check('no incluye activas ni sin sesiones realizadas', !rk.includes('dni:1001') && !rk.includes('dni:1003') && !rk.includes('dni:1009'));
check('última asistencia ignora cancelada', rec.find((f) => f.clave === 'dni:1008').ultima === '2026-07-01');
check('frecuentes: mínimo 5 sesiones', rec.filter((f) => f.frecuente).map((f) => f.clave).join() === 'dni:1005' && RANGOS_FREC.r5.fn(rec.find((f) => f.frecuente)));
check('filtros rápidos de antigüedad', rec.filter(FILTROS_REC.d90.fn).length >= 1 && rec.filter(FILTROS_REC.m6.fn).length === 0 && rec.filter(FILTROS_REC.nunca.fn).length === rec.length);
// Contactada hace 10 días → no vuelve a estar habilitada (90 días)
const hace10 = ahora - 10 * 86400000;
const docsRec = new Map([['dni:1004', { clave: 'dni:1004', estado: 'esperando', contactadoEn: hace10, ultimoContactoEn: hace10, intentos: 1 }]]);
let rec2 = filasReencuentro({ pacientes, idx, docsRec, prefs, excluidos: new Set(), hoy: HOY, ahoraMs: ahora, config: {}, numeroWA });
const r4 = rec2.find((f) => f.clave === 'dni:1004');
check('intervalo mínimo de 90 días entre invitaciones', !r4.habilitado && r4.proximaHabilitada > HOY, r4.proximaHabilitada);
// Reserva futura después del contacto → turno agendado (no recuperado)
const idx2 = indexarPacientes([...reservas, R('d3', '1004', '2026-12-28', 'Tratamiento Facial')], op);
rec2 = filasReencuentro({ pacientes, idx: idx2, docsRec, prefs, excluidos: new Set(), hoy: HOY, ahoraMs: ahora, config: {}, numeroWA });
check('una reserva NO es recuperación: queda "Turno agendado"', rec2.find((f) => f.clave === 'dni:1004').estado === 'turno_agendado');
// Cancelada → sigue en seguimiento, no recuperada
const idx3 = indexarPacientes([...reservas, R('d3', '1004', '2026-12-15', 'Tratamiento Facial', { estado: 'cancelado' })], op);
rec2 = filasReencuentro({ pacientes, idx: idx3, docsRec, prefs, excluidos: new Set(), hoy: HOY, ahoraMs: ahora, config: {}, numeroWA });
check('si cancela, conserva el seguimiento sin contarla recuperada', rec2.find((f) => f.clave === 'dni:1004').estado === 'esperando');
// Sesión realizada después del contacto → recuperada
const idx4 = indexarPacientes([...reservas, R('d3', '1004', '2026-12-18', 'Tratamiento Facial')], op);
rec2 = filasReencuentro({ pacientes, idx: idx4, docsRec, prefs, excluidos: new Set(), hoy: HOY, ahoraMs: ahora, config: {}, numeroWA });
const rr = rec2.find((f) => f.clave === 'dni:1004');
check('sesión realizada después del contacto → Paciente recuperado', rr && rr.estado === 'recuperado' && rr.recuperadoEn === '2026-12-18');
check('no desea comunicaciones se respeta en Reencuentro', filasReencuentro({ pacientes, idx, docsRec: new Map(), prefs: new Map([['dni:1004', { noContactar: true }]]), excluidos: new Set(), hoy: HOY, ahoraMs: ahora, config: {}, numeroWA }).find((f) => f.clave === 'dni:1004').habilitado === false);

// ── Estadísticas ──
const est = estadisticas({ docsCont: [...docs.values()], periodos: ['2027-01'], incluidosPorPeriodo: new Map([['2027-01', 4]]), filasRec: rec2, coms: [{ accion: 'envio', en: ahora, usuario: 'a@x' }, { accion: 'respuesta', en: ahora }], desdeISO: '2026-12-01', hastaISO: '2027-01-31' });
check('estadísticas: incluidos, contactados y discontinuidad', est.porMes[0].incluidos === 4 && est.porMes[0].contactados === 2 && est.porMes[0].noContinuan === 1 && est.porMes[0].pctDiscontinuidad === 25);
check('continuidad distingue confirmados de no respondidos', est.porMes[0].pctContinuidad === 0 && est.porMes[0].pctRespuesta === 50);
check('recuperación: 1 de 1 contactado', est.reenc.recuperados === 1 && est.reenc.pctRecuperacion === 100 && est.reenc.diasPromedioRegreso === 7);
check('gestión: envíos por usuario', est.gestion.envios === 1 && est.gestion.porUsuario['a@x'] === 1);
check('sin datos no inventa porcentajes', estadisticas({ docsCont: [], periodos: ['2027-05'], incluidosPorPeriodo: new Map(), filasRec: [], coms: [], desdeISO: '2027-05-01', hastaISO: '2027-05-31' }).porMes[0].pctRespuesta === null);

// ── Varios ──
const csv = aCSV([{ n: 'Ana; "Ficticia"' }], [{ titulo: 'Nombre', valor: (f) => f.n }]);
check('CSV escapa separadores y comillas', csv.includes('"Ana; ""Ficticia"""'));
const v = validarRespuesta({ respuesta: 'recontactar', proximoContacto: '' }, HOY);
check('validación: recontactar exige fecha', !v.ok);
const v2 = validarRespuesta({ respuesta: 'si', disponibilidad: { dias: ['lun', 'xxx'], franjas: ['tarde'], horarios: '<b>17 a 19</b>' }, obs: '<script>x' }, HOY);
check('validación y sanitización de disponibilidad y observaciones', v2.ok && v2.datos.disponibilidad.dias.join() === 'lun' && !/[<>]/.test(v2.datos.obs + v2.datos.disponibilidad.horarios));
check('texto de disponibilidad', textoDisponibilidad(v2.datos.disponibilidad) === 'Lun · tarde · b17 a 19/b');
check('config: valores fuera de rango se corrigen', normalizarConfig({ diasInactividad: -5, horasEspera: 'abc' }).diasInactividad === 7 && normalizarConfig({ horasEspera: 'abc' }).horasEspera === 72);

console.log('\n' + '='.repeat(60));
if (fallas) { console.log(`FALLARON ${fallas} PRUEBAS DE CONTINUIDAD`); process.exit(1); }
console.log('TODAS LAS PRUEBAS DE CONTINUIDAD OK');
