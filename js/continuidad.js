// Continuidad mensual, Reencuentro y Pacientes frecuentes — lógica pura (sin
// DOM ni Firestore) para poder probarla sola (tests/continuidad).
//
// Principios:
//  · Nada se inventa: todo se deriva de reservas, fichas y de los registros de
//    seguimiento que guarda el propio módulo.
//  · "Sesión realizada" = reserva activa, de tratamiento (no Jornada Doc,
//    consulta inicial, bronceado, depilación…) y cuyo horario ya pasó. Los
//    criterios de admin.html llegan inyectados (claveDe, esActiva, noCuenta…).
//  · Un paciente = una clave (dni:… o nom:…), nunca el nombre tal cual.
//  · Fechas en la zona del negocio (America/Argentina/Buenos_Aires).

export const ZONA = 'America/Argentina/Buenos_Aires';
const MS_DIA = 86400000;
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const DIAS = [['lun', 'Lunes'], ['mar', 'Martes'], ['mie', 'Miércoles'], ['jue', 'Jueves'], ['vie', 'Viernes'], ['sab', 'Sábado'], ['dom', 'Domingo']];
export const FRANJAS = [['manana', 'Mañana'], ['mediodia', 'Mediodía'], ['tarde', 'Tarde'], ['noche', 'Noche']];

// ── Fechas ──────────────────────────────────────────────────────────────
export function hoyAR(ahora = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ahora);
  const v = (t) => p.find((x) => x.type === t).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
}
export const esPeriodo = (ym) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || ''));
export const esFecha = (f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ''));
export function sumarMeses(ym, n) {
  let y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}
export const periodoDe = (iso) => String(iso || '').slice(0, 7);
export const periodoSiguiente = (hoyISO) => sumarMeses(periodoDe(hoyISO), 1);
export const nombreMes = (ym) => MESES[+ym.slice(5, 7) - 1] || '';
export const etiquetaPeriodo = (ym) => { const n = nombreMes(ym); return n ? n[0].toUpperCase() + n.slice(1) + ' ' + ym.slice(0, 4) : ym; };
export const inicioPeriodo = (ym) => ym + '-01';
export const finPeriodo = (ym) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)); return ym + '-' + String(d.getUTCDate()).padStart(2, '0'); };
export function diasEntre(a, b) {
  if (!esFecha(a) || !esFecha(b)) return null;
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / MS_DIA);
}
export function sumarDias(iso, n) {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}
// Fecha ISO de un instante (ms) en la zona del negocio.
export const isoDeMs = (ms) => (ms ? hoyAR(new Date(ms)) : '');
export const fechaCorta = (iso) => (esFecha(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—');
export function restarMesesISO(hoyISO, meses) {
  const [y, m, d] = hoyISO.split('-').map(Number);
  let md = m - meses, yd = y;
  while (md <= 0) { md += 12; yd -= 1; }
  const ult = new Date(yd, md, 0).getDate();
  return `${yd}-${String(md).padStart(2, '0')}-${String(Math.min(d, ult)).padStart(2, '0')}`;
}

// "Hace 2 meses", "Hace 6 meses y 12 días", "Hace más de un año".
export function textoInactividad(desdeISO, hoyISO) {
  const dias = diasEntre(desdeISO, hoyISO);
  if (dias == null) return 'Sin visitas registradas';
  if (dias <= 0) return 'Hoy';
  if (dias > 365) return 'Hace más de un año';
  if (dias < 30) return dias === 1 ? 'Hace 1 día' : `Hace ${dias} días`;
  // meses calendario completos + días restantes
  const [ya, ma, da] = desdeISO.split('-').map(Number);
  const [yb, mb, db] = hoyISO.split('-').map(Number);
  let meses = (yb - ya) * 12 + (mb - ma);
  if (db < da) meses -= 1;
  if (meses >= 12) return 'Hace un año';
  if (meses <= 0) return `Hace ${dias} días`;
  const diasRest = diasEntre(sumarMesesISO(desdeISO, meses), hoyISO);
  const m = meses === 1 ? 'Hace 1 mes' : `Hace ${meses} meses`;
  return diasRest > 0 ? `${m} y ${diasRest} ${diasRest === 1 ? 'día' : 'días'}` : m;
}
function sumarMesesISO(iso, n) {
  const ym = sumarMeses(iso.slice(0, 7), n);
  const ult = +finPeriodo(ym).slice(8, 10);
  return ym + '-' + String(Math.min(+iso.slice(8, 10), ult)).padStart(2, '0');
}
export function haceTexto(ms, ahoraMs) {
  if (!ms) return '';
  const min = Math.max(0, Math.round((ahoraMs - ms) / 60000));
  if (min < 60) return min <= 1 ? 'recién' : `hace ${min} min`;
  const hs = Math.round(min / 60);
  if (hs < 48) return `hace ${hs} h`;
  return `hace ${Math.round(hs / 24)} días`;
}

// ── Identificadores seguros para Firestore ─────────────────────────────
function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
export function idSeguro(clave) {
  const c = String(clave || '');
  const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 60);
  return base + '_' + hash(c);
}
export const idContinuidad = (periodo, clave) => periodo + '__' + idSeguro(clave);

// ── Nombres ────────────────────────────────────────────────────────────
const tc = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase());
export function partesNombre(nombreCompleto, saludo) {
  const limpio = String(nombreCompleto || '').replace(/\s+/g, ' ').trim();
  const t = limpio && limpio !== '—' ? limpio.split(' ') : [];
  const nombre = String(saludo || '').trim() ? tc(String(saludo).trim()) : (t.length ? tc(t[0]) : '');
  return { nombre, apellido: t.length > 1 ? tc(t.slice(1).join(' ')) : '', completo: tc(limpio === '—' ? '' : limpio) };
}

// ── Configuración y plantillas ─────────────────────────────────────────
export const CONFIG_DEFECTO = Object.freeze({
  diasInactividad: 60,          // Reencuentro: días sin asistir
  diasEntreReencuentros: 90,    // intervalo mínimo entre invitaciones
  horasEspera: 72,              // sin respuesta → alerta / recordatorio
  maxRecordatorios: 1,          // recordatorios manuales por consulta
  minSesionesFrecuentes: 5,
  ventanaRecuperacionDias: 90,  // sesión realizada dentro de N días del contacto = recuperado
  mesPredeterminado: 'siguiente', // 'siguiente' | 'actual'
  mesesActividad: 2,            // mismo criterio que la clasificación de pacientes del panel
  porPagina: 40,
});
export function normalizarConfig(raw) {
  const c = { ...CONFIG_DEFECTO };
  const ent = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null; };
  const r = raw && typeof raw === 'object' ? raw : {};
  [['diasInactividad', 7, 3650], ['diasEntreReencuentros', 1, 3650], ['horasEspera', 1, 720], ['maxRecordatorios', 0, 10], ['minSesionesFrecuentes', 1, 500], ['ventanaRecuperacionDias', 1, 730], ['mesesActividad', 1, 24], ['porPagina', 10, 200]]
    .forEach(([k, a, b]) => { const n = ent(r[k], a, b); if (n != null) c[k] = n; });
  if (r.mesPredeterminado === 'actual' || r.mesPredeterminado === 'siguiente') c.mesPredeterminado = r.mesPredeterminado;
  return c;
}

// Párrafos opcionales: [[clave]] … [[/clave]]. Interruptores: hifu, sin_hifu,
// disculpas, anio_nuevo. Variables: {nombre} {apellido} {nombre_completo} {mes} {año} {tratamiento}.
const T_CONT = `¡Hola, {nombre}! ¿Cómo estás? 🤩

Desde *Espacio Mimar T* estamos comenzando a organizar la agenda de {mes} y nos encantaría seguir recibiéndote y acompañándote en tu tratamiento[[anio_nuevo]] durante este nuevo año[[/anio_nuevo]]. 💚

[[hifu]]Recordá que durante la primera semana de {mes} tenemos previsto realizar tu sesión de *HIFU corporal*, por lo que nos sería de gran ayuda saber si vas a continuar con tu tratamiento y cuál sería tu disponibilidad para coordinar los próximos turnos.[[/hifu]][[sin_hifu]]Por eso, nos sería de gran ayuda saber si vas a continuar con tu tratamiento durante el mes de {mes} y cuál sería tu disponibilidad de días y horarios para poder coordinar tus próximos turnos.[[/sin_hifu]]

[[disculpas]]También queremos aprovechar para pedirte disculpas si en algún momento surgió algún inconveniente con los horarios o la organización de los turnos. Estamos trabajando para mejorar día a día y brindarte una atención cada vez más personalizada, organizada y acorde a tus necesidades.[[/disculpas]]

Cuando puedas, ¿nos confirmás? Nos encantaría seguir acompañándote y trabajando en tus objetivos. 🤩

*¡Gracias por tu confianza y por ser parte de Espacio Mimar T!* 💚`;

export const PLANTILLAS_DEFECTO = Object.freeze({
  continuidad: { id: 'continuidad', nombre: 'Continuidad mensual', tipo: 'continuidad', texto: T_CONT },
  continuidad_hifu: { id: 'continuidad_hifu', nombre: 'Continuidad con HIFU corporal', tipo: 'continuidad', texto: T_CONT },
  reencuentro: { id: 'reencuentro', nombre: 'Reencuentro con pacientes', tipo: 'reencuentro', texto: `¡Hola, {nombre}! ¿Cómo estás? 🤩

Hace un tiempito que no nos vemos por *Espacio Mimar T* y queríamos aprovechar para saludarte y saber cómo estás. 💚

Estamos comenzando a organizar nuestra agenda de {mes} y nos encantaría volver a recibirte, compartir nuevos momentos y seguir acompañándote en el cuidado de tu bienestar.

Durante este tiempo seguimos trabajando para mejorar, incorporando nuevas propuestas y buscando brindarte una experiencia cada vez más linda y personalizada.

Si en algún momento pensaste en retomar tus tratamientos o comenzar alguno nuevo, nos encantaría poder asesorarte y encontrar juntos la mejor opción para vos.

¿Te gustaría que te contemos un poquito más sobre nuestras propuestas y la disponibilidad de turnos? 🤩

*¡Las puertas de Espacio Mimar T siempre están abiertas para vos!* 💚` },
  frecuente: { id: 'frecuente', nombre: 'Pacientes frecuentes', tipo: 'reencuentro', texto: `¡Hola, {nombre}! ¿Cómo estás? 🤩

Hace un tiempito que no nos vemos y queríamos aprovechar para saludarte y saber cómo venís. 💚

Después de tantos momentos compartidos en *Espacio Mimar T*, nos encantaría volver a recibirte y seguir acompañándote en el cuidado de tu bienestar.

Estamos organizando nuestra agenda de {mes} y pensamos que sería una linda oportunidad para volver a encontrarnos.

Si tenés ganas de retomar tus tratamientos o conocer las propuestas que tenemos actualmente, nos encantaría poder asesorarte y encontrar un espacio que se adapte a tus tiempos y necesidades.

Cuando quieras, escribinos. ¡Nos daría mucha alegría volver a verte! 🤩

*Gracias por haber confiado en nosotros y por ser parte de la historia de Espacio Mimar T.* 💚` },
  recordatorio: { id: 'recordatorio', nombre: 'Recordatorio de continuidad', tipo: 'recordatorio', texto: `¡Hola, {nombre}! ¿Cómo estás? 🤩

Queríamos aprovechar para recordarte que estamos organizando los turnos de {mes} y nos encantaría poder contar con vos y seguir acompañándote en tu tratamiento. 💚

Sabemos que muchas veces, entre tantas actividades, los mensajes pueden quedar pendientes.

Cuando tengas un ratito, ¿nos confirmás si te gustaría continuar y cuál sería tu disponibilidad? Así podemos tenerte en cuenta al momento de organizar la agenda.

*¡Muchas gracias por tu tiempo y por confiar en Espacio Mimar T!* 💚` },
  seguimiento: { id: 'seguimiento', nombre: 'Seguimiento personalizado', tipo: 'seguimiento', texto: `¡Hola, {nombre}! ¿Cómo estás? 🤩

Te escribimos desde *Espacio Mimar T* para retomar lo que habíamos hablado sobre tus turnos de {mes}. 💚

Cuando puedas, contanos cómo te queda mejor y lo organizamos juntas.

*¡Gracias por tu confianza!* 💚` },
});
export const TIPOS_PLANTILLA = { continuidad: 'Continuidad', recordatorio: 'Recordatorio', reencuentro: 'Reencuentro', seguimiento: 'Seguimiento' };
export const VARIABLES = ['{nombre}', '{apellido}', '{nombre_completo}', '{mes}', '{año}', '{tratamiento}'];
export const OPCIONALES = { hifu: 'Recordatorio de HIFU corporal', disculpas: 'Párrafo de disculpas', anio_nuevo: 'Saludo de año nuevo (solo enero)' };

// Plantillas guardadas + predeterminadas (las guardadas ganan; se pueden crear nuevas).
export function mezclarPlantillas(guardadas) {
  const out = {};
  Object.values(PLANTILLAS_DEFECTO).forEach((p) => { out[p.id] = { ...p, version: 0, base: true }; });
  Object.values(guardadas && typeof guardadas === 'object' ? guardadas : {}).forEach((p) => {
    if (!p || !p.id || typeof p.texto !== 'string') return;
    out[p.id] = { ...(out[p.id] || {}), ...p, base: !!PLANTILLAS_DEFECTO[p.id] };
  });
  return out;
}

// Arma el mensaje final. vars: {nombre, apellido, nombre_completo, periodo, tratamiento}
// op: { hifu, disculpas, anio_nuevo } (anio_nuevo solo se aplica en enero).
export function armarMensaje(texto, vars, op = {}) {
  const periodo = vars.periodo || '';
  const enero = periodo.slice(5, 7) === '01';
  const activo = { hifu: !!op.hifu, sin_hifu: !op.hifu, disculpas: op.disculpas !== false, anio_nuevo: !!op.anio_nuevo && enero };
  let t = String(texto || '').replace(/\r\n/g, '\n');
  t = t.replace(/\[\[(\w+)\]\]([\s\S]*?)\[\[\/\1\]\]/g, (m, k, cuerpo) => (k in activo ? (activo[k] ? cuerpo : '') : cuerpo));
  const nombre = String(vars.nombre || '').trim();
  // Sin nombre: "¡Hola, {nombre}!" → "¡Hola!" (saludo genérico bien escrito).
  if (!nombre) t = t.replace(/,\s*\{nombre\}/g, '').replace(/\{nombre\}\s*,?\s*/g, '');
  const mapa = {
    '{nombre}': nombre, '{apellido}': vars.apellido || '', '{nombre_completo}': vars.nombre_completo || nombre,
    '{mes}': nombreMes(periodo), '{año}': periodo.slice(0, 4), '{anio}': periodo.slice(0, 4), '{tratamiento}': vars.tratamiento || 'tu tratamiento',
  };
  t = t.replace(/\{(nombre|apellido|nombre_completo|mes|año|anio|tratamiento)\}/g, (m) => mapa[m] ?? m);
  // Párrafos vacíos que dejó un opcional apagado → un solo salto doble.
  return t.split('\n').map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// ¿El mensaje menciona datos de tratamiento? (entonces no va en la URL)
export const mencionaTratamiento = (texto, tratamiento) => /hifu|tratamiento de|sesi[oó]n de \*/i.test(texto) || (!!tratamiento && texto.includes(tratamiento));

// ── Estados ────────────────────────────────────────────────────────────
export const ESTADOS_CONT = {
  pendiente: { txt: 'Pendiente de contactar', color: 'naranja' },
  esperando: { txt: 'Esperando respuesta', color: 'azul' },
  continua: { txt: 'Continúa', color: 'verde' },
  turnos: { txt: 'Turnos confirmados', color: 'violeta' },
  indeciso: { txt: 'Todavía no decidió', color: 'amarillo' },
  pausa: { txt: 'En pausa', color: 'amarillo' },
  recontactar: { txt: 'Volver a contactar', color: 'azul' },
  no_continua: { txt: 'No continúa', color: 'rojo' },
  no_contactar: { txt: 'No desea comunicaciones', color: 'gris' },
};
export const RESPUESTAS = {
  si: { txt: 'Sí, continúa', estado: 'continua' },
  no: { txt: 'No continúa', estado: 'no_continua' },
  indeciso: { txt: 'Todavía no decidió', estado: 'indeciso' },
  pausa: { txt: 'Pausa temporalmente', estado: 'pausa' },
  otro_mes: { txt: 'Retoma en otro mes', estado: 'pausa' },
  recontactar: { txt: 'Solicita que volvamos a contactar', estado: 'recontactar' },
  turnos: { txt: 'Ya tiene turnos confirmados', estado: 'turnos' },
  no_comunicaciones: { txt: 'No desea recibir más comunicaciones', estado: 'no_contactar' },
};
export const ESTADOS_REC = {
  pendiente: { txt: 'Pendiente de contactar', color: 'naranja' },
  enviado: { txt: 'Mensaje enviado', color: 'azul' },
  esperando: { txt: 'Esperando respuesta', color: 'azul' },
  interesado: { txt: 'Interesado en regresar', color: 'verde' },
  info: { txt: 'Solicita información', color: 'verde' },
  quiere_agendar: { txt: 'Quiere agendar', color: 'verde' },
  turno_agendado: { txt: 'Turno agendado', color: 'violeta' },
  mas_adelante: { txt: 'Consultar más adelante', color: 'amarillo' },
  sin_interes: { txt: 'Sin interés por el momento', color: 'rojo' },
  recuperado: { txt: 'Paciente recuperado', color: 'verde' },
  no_contactar: { txt: 'No desea comunicaciones', color: 'gris' },
};
const RESPONDIDOS = new Set(['continua', 'turnos', 'indeciso', 'pausa', 'recontactar', 'no_continua', 'no_contactar']);
export const esRespondido = (e) => RESPONDIDOS.has(e);

// ── Índice de sesiones por paciente ───────────────────────────────────
// op: { claveDe, nombreDe, esActiva, noCuenta, esBloqueo, yaPaso(r) }
export function indexarPacientes(reservas, op) {
  const idx = new Map();
  for (const r of reservas || []) {
    if (!r || !r.fecha || (op.esBloqueo && op.esBloqueo(r))) continue;
    const k = op.claveDe(r);
    if (!k || k === 'nom:') continue;
    if (!idx.has(k)) idx.set(k, { clave: k, nombre: '', telefono: '', realizadas: [], futuras: [], canceladas: [] });
    const e = idx.get(k);
    if (!e.nombre) e.nombre = op.nombreDe(r);
    if (!e.telefono && (r.phone || r.telefono)) e.telefono = String(r.phone || r.telefono);
    if (!op.esActiva(r)) { e.canceladas.push(r); continue; }
    if (op.noCuenta(r)) continue;
    if (op.yaPaso(r)) e.realizadas.push(r); else e.futuras.push(r);
  }
  const ord = (a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || ''));
  idx.forEach((e) => { e.realizadas.sort(ord); e.futuras.sort(ord); });
  return idx;
}
const ultimaDe = (e) => (e && e.realizadas.length ? e.realizadas[e.realizadas.length - 1] : null);

// Mismo criterio que la clasificación de pacientes del panel (2 meses
// calendario o turno futuro), pero solo con sesiones de tratamiento.
export function esActivo(e, hoyISO, meses = 2) {
  if (!e) return false;
  const lim = restarMesesISO(hoyISO, meses);
  return e.futuras.length > 0 || e.realizadas.some((r) => r.fecha >= lim && r.fecha <= hoyISO);
}

// Pacientes únicos: fichas (clients) + quienes solo figuran en reservas.
// fichas: [{ clave, nombre, telefono, estadoFormal, ausencias, archivado }]
export function unirPacientes(fichas, idx) {
  const out = new Map();
  (fichas || []).forEach((f) => { if (f && f.clave && !out.has(f.clave)) out.set(f.clave, { ...f }); });
  idx.forEach((e, k) => {
    if (!out.has(k)) out.set(k, { clave: k, nombre: e.nombre, telefono: e.telefono });
    else { const p = out.get(k); if (!p.telefono) p.telefono = e.telefono; if (!p.nombre) p.nombre = e.nombre; }
  });
  return out;
}

export const telefonoValido = (num) => /^\d{10,15}$/.test(String(num || ''));

// ── Continuidad mensual ───────────────────────────────────────────────
// docs: Map(clave → doc del período) · prefs: Map(clave → preferencias)
// pausas: Map(clave → 'YYYY-MM-DD' regreso más tardío pedido en períodos anteriores)
// excluidos: Set de claves (lista de suspensión) · incluidosPrevios: Set (foto del período)
export function filasContinuidad({ pacientes, idx, docs, prefs, pausas, excluidos, incluidosPrevios, periodo, hoy, config, numeroWA, tratamientoDe }) {
  const cfg = normalizarConfig(config);
  const ini = inicioPeriodo(periodo), fin = finPeriodo(periodo);
  const filas = [], fuera = [];
  pacientes.forEach((p) => {
    const e = idx.get(p.clave);
    const d = docs.get(p.clave) || null;
    const pref = prefs.get(p.clave) || null;
    const activo = esActivo(e, hoy, cfg.mesesActividad);
    const yaIncluido = !!(incluidosPrevios && incluidosPrevios.has(p.clave)) || !!d;
    if (!activo && !yaIncluido) return;
    let motivo = '';
    if (p.archivado) motivo = 'Ficha archivada o unificada';
    else if (excluidos && excluidos.has(p.clave)) motivo = 'Lista de suspensión';
    else if (p.estadoFormal === 'suspendido' || p.estadoFormal === 'finalizado') motivo = p.estadoFormal === 'suspendido' ? 'Suspendido (Centro de gestión)' : 'Tratamiento finalizado';
    else if (pref && pref.noContactar) motivo = 'No desea recibir comunicaciones';
    else if (pausas && pausas.get(p.clave) && pausas.get(p.clave) > fin) motivo = 'Pausa vigente (regresa ' + fechaCorta(pausas.get(p.clave)) + ')';
    else if ((p.ausencias || []).some((a) => a && a.desde <= ini && a.hasta >= fin)) motivo = 'Ausencia registrada todo el mes';
    if (motivo && !(d && d.estado && d.estado !== 'pendiente')) { fuera.push({ clave: p.clave, nombre: p.nombre, motivo }); return; }
    const ult = ultimaDe(e);
    const enMes = e ? e.futuras.concat(e.realizadas).filter((r) => r.fecha >= ini && r.fecha <= fin) : [];
    const prox = e && e.futuras.length ? e.futuras[0] : null;
    const num = numeroWA(p.telefono);
    const estado = d && ESTADOS_CONT[d.estado] ? d.estado : 'pendiente';
    const hifuMes = enMes.some((r) => /hi-?fu/i.test(String(r.servicio || '')) && r.fecha <= sumarDias(ini, 6));
    filas.push({
      clave: p.clave, nombre: p.nombre || '—', telefono: p.telefono || '', numero: telefonoValido(num) ? num : '',
      tratamiento: ult ? String(ult.servicio || '').trim() : '', grupo: ult && tratamientoDe ? tratamientoDe(ult.servicio) : '',
      ultima: ult ? ult.fecha : '', proximo: prox ? prox.fecha + (prox.hora ? ' ' + prox.hora : '') : '',
      turnosMes: enMes.length, hifuSugerido: hifuMes, estado, doc: d, activo, restringido: !!motivo,
      ultimoContacto: d && d.ultimoContactoEn ? d.ultimoContactoEn : 0,
      disponibilidad: d && d.disponibilidad ? d.disponibilidad : null, obs: d && d.obs ? d.obs : '',
      responsable: d && (d.actualizadoPor || d.enviadoPor) || '', revisar: !!(d && d.revisarLuego),
      proximoContacto: d && d.proximoContacto || '', recordatorios: d && d.recordatorios || 0,
      saludo: pref && pref.saludo || '',
    });
  });
  return { filas, fuera };
}

// Métricas del período. Cada paciente cuenta UNA vez por métrica.
export function metricasContinuidad(filas) {
  const set = (fn) => new Set(filas.filter(fn).map((f) => f.clave)).size;
  const total = set(() => true);
  const m = {
    total,
    pendientes: set((f) => f.estado === 'pendiente'),
    enviados: set((f) => f.doc && f.doc.enviadoEn), // acumulado: alguna vez se le envió en el período
    esperando: set((f) => f.estado === 'esperando'),
    continuan: set((f) => f.estado === 'continua'),
    indecisos: set((f) => f.estado === 'indeciso' || f.estado === 'recontactar'),
    pausa: set((f) => f.estado === 'pausa'),
    noContinuan: set((f) => f.estado === 'no_continua'),
    turnos: set((f) => f.estado === 'turnos'),
    sinTelefono: set((f) => !f.numero),
    respondidos: set((f) => esRespondido(f.estado)),
    contactados: set((f) => f.estado !== 'pendiente'),
  };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  m.pctContactados = pct(m.contactados, total);
  m.pctRespuestas = pct(m.respondidos, m.contactados);
  m.confirmados = m.continuan + m.turnos;
  m.pctContinuidad = pct(m.confirmados, total);          // confirmados / incluidos
  m.pctContinuidadRespondidos = pct(m.confirmados, m.respondidos); // confirmados / respondieron
  m.restantes = m.pendientes;
  return m;
}

export const FILTROS_CONT = {
  pendiente: { txt: 'Pendientes de contactar', fn: (f) => f.estado === 'pendiente' },
  esperando: { txt: 'Esperando respuesta', fn: (f) => f.estado === 'esperando' },
  continua: { txt: 'Continúan', fn: (f) => f.estado === 'continua' || f.estado === 'turnos' },
  indeciso: { txt: 'Indecisos', fn: (f) => f.estado === 'indeciso' || f.estado === 'recontactar' },
  pausa: { txt: 'En pausa', fn: (f) => f.estado === 'pausa' },
  no_continua: { txt: 'No continúan', fn: (f) => f.estado === 'no_continua' || f.estado === 'no_contactar' },
  seguimiento: { txt: 'Seguimiento pendiente', fn: (f) => !!f.proximoContacto || f.estado === 'recontactar' || f.revisar },
  todos: { txt: 'Todos', fn: () => true },
};

// ── Reencuentro y frecuentes ───────────────────────────────────────────
// docsRec: Map(clave → doc de reencuentroPacientes)
export function filasReencuentro({ pacientes, idx, docsRec, prefs, excluidos, hoy, ahoraMs, config, numeroWA, tratamientoDe }) {
  const cfg = normalizarConfig(config);
  const filas = [];
  pacientes.forEach((p) => {
    const e = idx.get(p.clave);
    if (!e || !e.realizadas.length) return;
    const d = docsRec.get(p.clave) || null;
    const pref = prefs.get(p.clave) || null;
    const ult = ultimaDe(e);
    const dias = diasEntre(ult.fecha, hoy);
    const activo = esActivo(e, hoy, cfg.mesesActividad);
    const contactoMs = d && d.contactadoEn ? d.contactadoEn : 0;
    const contactoISO = isoDeMs(contactoMs);
    // Estado derivado: una sesión REALIZADA después del contacto (dentro de la ventana) = recuperado.
    let estado = d && ESTADOS_REC[d.estado] ? d.estado : 'pendiente';
    let recuperadoEn = '';
    if (contactoISO) {
      const tope = sumarDias(contactoISO, cfg.ventanaRecuperacionDias);
      const vuelta = e.realizadas.find((r) => r.fecha >= contactoISO && r.fecha <= tope);
      if (vuelta) { estado = 'recuperado'; recuperadoEn = vuelta.fecha; }
      else if (e.futuras.some((r) => r.fecha >= contactoISO) && estado !== 'no_contactar') estado = 'turno_agendado';
    }
    const candidato = !activo && !e.futuras.length && dias >= cfg.diasInactividad;
    if (!candidato && !(d && contactoMs)) return; // ni candidato ni en seguimiento
    if (excluidos && excluidos.has(p.clave)) return;
    if (p.archivado) return;
    if (pref && pref.noContactar) estado = 'no_contactar';
    const ultimoMs = d && d.ultimoContactoEn ? d.ultimoContactoEn : 0;
    const habilitadoDesde = ultimoMs ? sumarDias(isoDeMs(ultimoMs), cfg.diasEntreReencuentros) : hoy;
    const pedido = d && d.proximoContacto ? d.proximoContacto : '';
    const proximaHabilitada = [habilitadoDesde, pedido].filter(Boolean).sort().pop();
    const primera = e.realizadas[0].fecha;
    const meses = Math.max(1, (diasEntre(primera, ult.fecha) || 0) / 30.44);
    const num = numeroWA(p.telefono);
    filas.push({
      clave: p.clave, nombre: p.nombre || e.nombre || '—', telefono: p.telefono || e.telefono || '', numero: telefonoValido(num) ? num : '',
      tratamiento: String(ult.servicio || '').trim(), grupo: tratamientoDe ? tratamientoDe(ult.servicio) : '',
      tratamientos: [...new Set(e.realizadas.map((r) => String(r.servicio || '').trim()).filter(Boolean))],
      ultima: ult.fecha, primera, dias, inactividad: textoInactividad(ult.fecha, hoy), sesiones: e.realizadas.length,
      antiguedadDias: diasEntre(primera, hoy), frecuenciaMes: Math.round((e.realizadas.length / meses) * 10) / 10,
      ultimoContacto: ultimoMs, ultimoTipo: d && d.ultimoTipo || '', intentos: d && d.intentos || 0,
      estado, recuperadoEn, doc: d, candidato, activo,
      proximaHabilitada, habilitado: estado !== 'no_contactar' && proximaHabilitada <= hoy,
      frecuente: e.realizadas.length >= cfg.minSesionesFrecuentes,
      proximoContacto: pedido, obs: d && d.obs || '', saludo: pref && pref.saludo || '',
      futuras: e.futuras.length, contactadoISO: contactoISO,
    });
  });
  void ahoraMs;
  return filas;
}

export const FILTROS_REC = {
  todos: { txt: 'Todos', fn: () => true },
  d30: { txt: '+30 días', fn: (f) => f.dias > 30 },
  d60: { txt: '+60 días', fn: (f) => f.dias > 60 },
  d90: { txt: '+90 días', fn: (f) => f.dias > 90 },
  m6: { txt: '+6 meses', fn: (f) => f.dias > 182 },
  a1: { txt: '+1 año', fn: (f) => f.dias > 365 },
  nunca: { txt: 'Nunca contactados', fn: (f) => !f.ultimoContacto },
  contactados: { txt: 'Contactados', fn: (f) => !!f.ultimoContacto },
  interesados: { txt: 'Interesados', fn: (f) => ['interesado', 'info', 'quiere_agendar'].includes(f.estado) },
  frecuentes: { txt: 'Frecuentes', fn: (f) => f.frecuente },
  recuperados: { txt: 'Recuperados', fn: (f) => f.estado === 'recuperado' },
};
export const RANGOS_FREC = {
  todos: { txt: 'Todos', fn: () => true },
  r5: { txt: '5 a 9', fn: (f) => f.sesiones >= 5 && f.sesiones <= 9 },
  r10: { txt: '10 a 19', fn: (f) => f.sesiones >= 10 && f.sesiones <= 19 },
  r20: { txt: '20 a 29', fn: (f) => f.sesiones >= 20 && f.sesiones <= 29 },
  r30: { txt: '30 o más', fn: (f) => f.sesiones >= 30 },
};

// ── Frecuencia de contacto ─────────────────────────────────────────────
// Continuidad: una consulta inicial por período + recordatorios (máx. configurable)
// recién pasadas las horas de espera, solo si no respondió.
export function puedeContactarContinuidad(fila, ahoraMs, config) {
  const cfg = normalizarConfig(config);
  if (fila.restringido || fila.estado === 'no_contactar') return { ok: false, tipo: null, motivo: 'No desea recibir comunicaciones o está restringido.' };
  const d = fila.doc || {};
  if (!d.enviadoEn) return { ok: true, tipo: 'continuidad', motivo: '' };
  if (esRespondido(fila.estado) && fila.estado !== 'recontactar') return { ok: false, tipo: null, motivo: 'Ya respondió en este período.', yaContactado: true };
  if (fila.estado === 'recontactar') return { ok: true, tipo: 'seguimiento', motivo: '', yaContactado: true };
  const recs = d.recordatorios || 0;
  if (recs >= cfg.maxRecordatorios) return { ok: false, tipo: null, motivo: `Ya se envió la consulta y ${recs} recordatorio${recs === 1 ? '' : 's'} (máximo ${cfg.maxRecordatorios}).`, yaContactado: true };
  const desde = d.ultimoContactoEn || d.enviadoEn;
  const faltaMs = desde + cfg.horasEspera * 3600000 - ahoraMs;
  if (faltaMs > 0) return { ok: false, tipo: 'recordatorio', motivo: `Se le escribió ${haceTexto(desde, ahoraMs)}; el recordatorio se habilita en ${Math.ceil(faltaMs / 3600000)} h.`, yaContactado: true, habilitaEn: desde + cfg.horasEspera * 3600000 };
  return { ok: true, tipo: 'recordatorio', motivo: '', yaContactado: true };
}

// ── Seguimientos programados ─────────────────────────────────────────
export function seguimientos({ filasCont, filasRec, hoy, ahoraMs, config }) {
  const cfg = normalizarConfig(config);
  const items = [];
  (filasCont || []).forEach((f) => {
    if (f.restringido || f.estado === 'no_contactar') return;
    if (f.proximoContacto && !['continua', 'turnos', 'no_continua'].includes(f.estado)) items.push({ origen: 'continuidad', clave: f.clave, nombre: f.nombre, fecha: f.proximoContacto, motivo: f.estado === 'recontactar' ? 'Pidió que la volvamos a contactar' : 'Contacto programado', fila: f });
    else if (f.estado === 'esperando' && f.doc && f.doc.ultimoContactoEn && ahoraMs - f.doc.ultimoContactoEn > cfg.horasEspera * 3600000) {
      items.push({ origen: 'continuidad', clave: f.clave, nombre: f.nombre, fecha: '', sinRespuesta: true, horas: Math.floor((ahoraMs - f.doc.ultimoContactoEn) / 3600000), motivo: 'Sin respuesta', puedeRecordar: (f.doc.recordatorios || 0) < cfg.maxRecordatorios, fila: f });
    }
  });
  (filasRec || []).forEach((f) => {
    if (f.estado === 'no_contactar' || f.estado === 'recuperado') return;
    if (f.proximoContacto) items.push({ origen: 'reencuentro', clave: f.clave, nombre: f.nombre, fecha: f.proximoContacto, motivo: f.estado === 'mas_adelante' ? 'Pidió que la contactemos más adelante' : 'Contacto programado', fila: f });
  });
  const b = { vencidos: [], hoy: [], semana: [], mes: [], despues: [], sinRespuesta: [] };
  items.forEach((it) => {
    if (it.sinRespuesta) return b.sinRespuesta.push(it);
    const d = diasEntre(hoy, it.fecha);
    if (d < 0) b.vencidos.push(it); else if (d === 0) b.hoy.push(it); else if (d <= 7) b.semana.push(it); else if (d <= 30) b.mes.push(it); else b.despues.push(it);
  });
  Object.values(b).forEach((l) => l.sort((x, y) => (x.fecha || '').localeCompare(y.fecha || '') || x.nombre.localeCompare(y.nombre, 'es')));
  return b;
}

// ── Estadísticas ───────────────────────────────────────────────────────
// docsCont: todos los docs de continuidadMensual · periodos: ['YYYY-MM'] del rango
// incluidosPorPeriodo: Map(periodo → cantidad de incluidos) · coms: historial
export function estadisticas({ docsCont, periodos, incluidosPorPeriodo, filasRec, coms, desdeISO, hastaISO }) {
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const porMes = periodos.map((p) => {
    const ds = docsCont.filter((d) => d.periodo === p);
    const c = (fn) => new Set(ds.filter(fn).map((d) => d.clave)).size;
    const incluidos = Math.max(incluidosPorPeriodo.get(p) || 0, ds.length);
    const contactados = c((d) => d.enviadoEn || (d.estado && d.estado !== 'pendiente'));
    const respondidos = c((d) => esRespondido(d.estado));
    const continuan = c((d) => d.estado === 'continua' || d.estado === 'turnos');
    const noContinuan = c((d) => d.estado === 'no_continua');
    const pausa = c((d) => d.estado === 'pausa');
    const indecisos = c((d) => d.estado === 'indeciso' || d.estado === 'recontactar');
    const tiempos = ds.filter((d) => d.enviadoEn && d.respondidoEn && d.respondidoEn >= d.enviadoEn).map((d) => (d.respondidoEn - d.enviadoEn) / 3600000);
    return {
      periodo: p, incluidos, contactados, pendientes: Math.max(0, incluidos - contactados), respondidos, continuan, noContinuan, pausa, indecisos,
      pctRespuesta: pct(respondidos, contactados), pctContinuidad: pct(continuan, incluidos), pctContinuidadRespondidos: pct(continuan, respondidos), pctDiscontinuidad: pct(noContinuan, incluidos),
      horasRespuesta: tiempos.length ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length) : null,
    };
  });
  const sum = (k) => porMes.reduce((t, m) => t + (m[k] || 0), 0);
  const tot = { incluidos: sum('incluidos'), contactados: sum('contactados'), pendientes: sum('pendientes'), respondidos: sum('respondidos'), continuan: sum('continuan'), noContinuan: sum('noContinuan'), pausa: sum('pausa'), indecisos: sum('indecisos') };
  tot.pctRespuesta = pct(tot.respondidos, tot.contactados); tot.pctContinuidad = pct(tot.continuan, tot.incluidos); tot.pctDiscontinuidad = pct(tot.noContinuan, tot.incluidos); tot.pctContinuidadRespondidos = pct(tot.continuan, tot.respondidos);
  // Motivos de pausa / discontinuidad (solo los que se cargaron)
  const motivos = {};
  docsCont.filter((d) => periodos.includes(d.periodo) && (d.estado === 'pausa' || d.estado === 'no_continua') && d.motivo).forEach((d) => { const k = String(d.motivo).trim().toLowerCase(); motivos[k] = (motivos[k] || 0) + 1; });
  // Reencuentro
  const enRango = (iso) => !!iso && iso >= desdeISO && iso <= hastaISO;
  const rec = filasRec || [];
  const contactadosRec = rec.filter((f) => enRango(f.contactadoISO));
  const recuperados = rec.filter((f) => f.estado === 'recuperado' && enRango(f.recuperadoEn));
  const dRet = recuperados.map((f) => diasEntre(f.contactadoISO, f.recuperadoEn)).filter((x) => x != null && x >= 0);
  const reenc = {
    detectados: rec.filter((f) => f.candidato).length,
    contactados: contactadosRec.length,
    interesados: contactadosRec.filter((f) => ['interesado', 'info', 'quiere_agendar', 'turno_agendado', 'recuperado'].includes(f.estado)).length,
    turnos: contactadosRec.filter((f) => f.estado === 'turno_agendado').length,
    recuperados: recuperados.length,
    pctRecuperacion: pct(recuperados.length, contactadosRec.length),
    diasPromedioRegreso: dRet.length ? Math.round(dRet.reduce((a, b) => a + b, 0) / dRet.length) : null,
    porMes: periodos.map((p) => ({ periodo: p, recuperados: recuperados.filter((f) => f.recuperadoEn.slice(0, 7) === p).length, contactados: contactadosRec.filter((f) => f.contactadoISO.slice(0, 7) === p).length })),
  };
  // Gestión (solo envíos confirmados y respuestas registradas)
  const cs = (coms || []).filter((c) => enRango(isoDeMs(c.en)));
  const envios = cs.filter((c) => c.accion === 'envio');
  const porDia = {}, porUsuario = {};
  envios.forEach((c) => { const d = isoDeMs(c.en); porDia[d] = (porDia[d] || 0) + 1; const u = c.usuario || '—'; porUsuario[u] = (porUsuario[u] || 0) + 1; });
  const dias = Math.max(1, (diasEntre(desdeISO, hastaISO) || 0) + 1);
  const gestion = { envios: envios.length, respuestas: cs.filter((c) => c.accion === 'respuesta').length, porDia, porUsuario, promedioDiario: Math.round((envios.length / dias) * 10) / 10 };
  return { porMes, tot, motivos, reenc, gestion };
}

// ── Exportación CSV (sin datos clínicos por defecto) ─────────────────
export function aCSV(filas, columnas) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '\ufeff' + [columnas.map((c) => esc(c.titulo)).join(';')].concat(filas.map((f) => columnas.map((c) => esc(c.valor(f))).join(';'))).join('\r\n');
}

// ── Disponibilidad ─────────────────────────────────────────────────────
export function normalizarDisponibilidad(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const dias = Array.isArray(r.dias) ? r.dias.filter((d) => DIAS.some(([k]) => k === d)) : [];
  const franjas = Array.isArray(r.franjas) ? r.franjas.filter((f) => FRANJAS.some(([k]) => k === f)) : [];
  const horarios = String(r.horarios || '').replace(/[<>]/g, '').trim().slice(0, 200);
  return { dias, franjas, horarios };
}
export function textoDisponibilidad(d) {
  if (!d) return '';
  const n = normalizarDisponibilidad(d);
  const dias = n.dias.map((k) => DIAS.find(([x]) => x === k)[1].slice(0, 3)).join(', ');
  const fr = n.franjas.map((k) => FRANJAS.find(([x]) => x === k)[1].toLowerCase()).join(', ');
  return [dias, fr, n.horarios].filter(Boolean).join(' · ');
}
export const limpiarTexto = (s, max = 1000) => String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+$/g, '').slice(0, max);

// Valida el formulario de respuesta. Devuelve { ok, errores[], datos }.
export function validarRespuesta(raw, hoy) {
  const errores = [];
  const resp = String(raw.respuesta || '');
  if (!RESPUESTAS[resp]) errores.push('Elegí una respuesta.');
  const regreso = String(raw.regreso || '');
  const proximo = String(raw.proximoContacto || '');
  if (regreso && !esFecha(regreso)) errores.push('La fecha de regreso no es válida.');
  if (proximo && !esFecha(proximo)) errores.push('La fecha de próximo contacto no es válida.');
  if (proximo && esFecha(proximo) && proximo < hoy) errores.push('El próximo contacto no puede ser una fecha pasada.');
  if ((resp === 'otro_mes' || resp === 'pausa') && regreso && regreso < hoy) errores.push('La fecha de regreso no puede ser pasada.');
  if (resp === 'recontactar' && !proximo) errores.push('Indicá cuándo volver a contactar.');
  return { ok: !errores.length, errores, datos: { respuesta: resp, estado: RESPUESTAS[resp] ? RESPUESTAS[resp].estado : '', regreso, proximoContacto: proximo, disponibilidad: normalizarDisponibilidad(raw.disponibilidad), obs: limpiarTexto(raw.obs, 1000), motivo: limpiarTexto(raw.motivo, 200) } };
}
