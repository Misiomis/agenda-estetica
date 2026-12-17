// Motor de temporadas de Espacio Mimar T.
// Lógica pura (sin DOM ni Firestore): decide qué ambientación se ve en cada
// instante, con la hora de Argentina. Se prueba sola en tests/temporadas.
//
// Instantes: texto 'AAAA-MM-DDTHH:MM' en hora argentina (UTC−3 fijo, sin
// horario de verano). Se comparan como texto. Los rangos son [inicio, fin):
// un día «hasta el 25 inclusive» termina el 26 a las 00:00.
//
// Configuración guardada (configuracion/temporadas):
//   { ajustes, eventos: { id: cambios }, eventosPropios: [ ... ], temas: { id: cambios } }
// Lo que no está guardado sale de los valores predeterminados de este archivo.

export const ZONA = 'America/Argentina/Buenos_Aires';
const OFFSET_MIN = -180; // Argentina: UTC−3 todo el año

// ── Fechas ────────────────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
export function instanteDesdeMs(ms) {
  const d = new Date(ms + OFFSET_MIN * 60000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export function msDesdeInstante(inst) {
  const [f, h = '00:00'] = String(inst).split('T');
  const [y, m, d] = f.split('-').map(Number), [hh, mm] = h.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) - OFFSET_MIN * 60000;
}
const diaDe = (inst) => String(inst).slice(0, 10);
const esBisiesto = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const diasDelMes = (y, m) => [31, esBisiesto(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
export function sumarDias(fecha, n) {
  const [y, m, d] = fecha.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
// «MM-DD» de un año; si el día no existe (29/02 en año común) usa el último del mes.
function fechaMD(y, md) {
  const [m, d] = md.split('-').map(Number);
  return `${y}-${pad(m)}-${pad(Math.min(d, diasDelMes(y, m)))}`;
}
// Domingo de Pascua (algoritmo de Meeus/Jones/Butcher, calendario gregoriano).
export function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${pad(mes)}-${pad(dia)}`;
}
// n-ésimo domingo de un mes (n = 1…5).
export function enesimoDomingo(y, mes, n) {
  const dow1 = new Date(Date.UTC(y, mes - 1, 1)).getUTCDay();
  return `${y}-${pad(mes)}-${pad(1 + ((7 - dow1) % 7) + (n - 1) * 7)}`;
}
// Carnaval en Argentina: lunes y martes 48 y 47 días antes de Pascua.
export const carnaval = (y) => [sumarDias(pascua(y), -48), sumarDias(pascua(y), -47)];

// ── Catálogo de temáticas (lo visual lo dibuja decoracion.js) ────────────
// paleta: a = acento principal, b = secundario, c = luz, d = profundo.
// elementos: qué se puede mostrar (cada uno se apaga desde el panel).
export const TEMAS = {
  original:   { nombre: 'Original', descripcion: 'El diseño de siempre, sin decoración.', paleta: { a: '#3CB371', b: '#4ADE80', c: '#D9B866', d: '#0E1A14' }, elementos: {} },
  sobrio:     { nombre: 'Sobrio (fecha conmemorativa)', descripcion: 'Presentación respetuosa, sin decoración festiva ni campañas.', paleta: { a: '#9DB3A8', b: '#C9D6CD', c: '#E8EEE9', d: '#0E1A14' }, elementos: {} },
  navidad:    { nombre: 'Navidad', descripcion: 'Navidad de verano: luces cálidas, arbolitos, Papá Noel y detalles dorados.', paleta: { a: '#D8B76A', b: '#B6353B', c: '#F4D995', d: '#102D22' },
                elementos: { luces: true, nieve: true, santaVuela: false, papaNoel: true, arboles: true, regalos: true, esferas: true, ramas: true, estrellas: true, particulas: true, separadores: true, pie: true, mensaje: true },
                mensajes: ['En estas Fiestas, regalate un momento para vos.', 'Que estas Fiestas te encuentren disfrutando de lo que te hace bien.', 'Desde Espacio Mimar T te deseamos una hermosa Navidad.'] },
  finanio:    { nombre: 'Fin de Año', descripcion: 'Dorado champagne, destellos, confeti fino y fuegos artificiales discretos.', paleta: { a: '#D8B76A', b: '#F4D995', c: '#FFF4DD', d: '#0F1F19' },
                elementos: { luces: true, destellos: true, fuegos: true, confeti: true, brindis: true, estrellas: true, particulas: true, separadores: true, pie: true, mensaje: true, cuentaRegresiva: false },
                mensajes: ['Gracias por acompañarnos durante este año. Que el {proximo} llegue lleno de bienestar y momentos para vos.'] },
  anionuevo:  { nombre: 'Año Nuevo', descripcion: 'Pequeño saludo de Año Nuevo en los primeros días de enero.', complemento: true, paleta: { a: '#D8B76A', b: '#F4D995', c: '#FFF4DD', d: '#0F1F19' }, elementos: { mensaje: true, estrellas: true },
                mensajes: ['¡Feliz {anio}! Que sea un año lleno de bienestar.'] },
  reyes:      { nombre: 'Reyes Magos', descripcion: 'Estrellas y coronas doradas discretas.', complemento: true, paleta: { a: '#D8B76A', b: '#F4D995', c: '#FFF4DD', d: '#102D22' }, elementos: { estrellas: true, coronas: true } },
  verano:     { nombre: 'Verano', descripcion: 'Verano misionero: hojas tropicales, reflejos de agua y destellos de sol.', paleta: { a: '#2EC4B6', b: '#F6C15B', c: '#FFE8B0', d: '#0B2A26' },
                elementos: { hojas: true, agua: true, sol: true, burbujas: true, particulas: true, separadores: true, pie: true, mensaje: true }, mensajes: ['Este verano, hacete un tiempo para vos.'] },
  sanvalentin:{ nombre: 'San Valentín', descripcion: 'Amor propio: corazones delicados, pétalos y rosa empolvado.', paleta: { a: '#D98CA0', b: '#8B2635', c: '#F6D6DD', d: '#1E1418' },
                elementos: { corazones: true, petalos: true, particulas: true, separadores: true, mensaje: true }, mensajes: ['El amor también empieza por vos.'] },
  carnaval:   { nombre: 'Carnaval', descripcion: 'Máscaras elegantes, cintas y confeti tropical.', paleta: { a: '#F2A541', b: '#2EC4B6', c: '#FFE8B0', d: '#12201C' },
                elementos: { mascaras: true, confeti: true, cintas: true, particulas: true, separadores: true, mensaje: false } },
  rutina:     { nombre: 'Vuelta a la rutina', descripcion: 'Renovación y organización, verde natural y luz de verano suave.', paleta: { a: '#58B98A', b: '#B8D8A0', c: '#EAF6E4', d: '#0E1A14' },
                elementos: { hojas: true, particulas: true, separadores: true, mensaje: true }, mensajes: ['Volvé a la rutina sin olvidarte de vos.'] },
  otono:      { nombre: 'Otoño', descripcion: 'Hojas cobrizas, tonos tierra y luz dorada.', paleta: { a: '#C9773B', b: '#9C5B2E', c: '#F2C48D', d: '#1A140E' },
                elementos: { hojas: true, particulas: true, separadores: true, pie: true, mensaje: true }, mensajes: ['El otoño invita a bajar el ritmo y cuidarte.'] },
  pascuas:    { nombre: 'Pascuas', descripcion: 'Huevos de Pascua sofisticados, ramas y flores.', paleta: { a: '#D8B76A', b: '#8C5A3C', c: '#F3E3C3', d: '#17140F' },
                elementos: { huevos: true, flores: true, particulas: true, separadores: true, mensaje: true }, mensajes: ['Felices Pascuas.'] },
  mujer:      { nombre: 'Día Internacional de la Mujer', descripcion: 'Detalle institucional y respetuoso.', complemento: true, paleta: { a: '#9B7BB8', b: '#D8B76A', c: '#EFE6F5', d: '#151218' }, elementos: { mensaje: true },
                mensajes: ['8 de marzo · Día Internacional de la Mujer.'] },
  patrio:     { nombre: 'Fecha patria', descripcion: 'Cintas celestes y blancas, escarapela estilizada.', complemento: true, paleta: { a: '#74ACDF', b: '#FFFFFF', c: '#F6B40E', d: '#0E1A14' }, elementos: { escarapela: true, cintas: true } },
  invierno:   { nombre: 'Invierno', descripcion: 'Refugio y calidez: azul petróleo, luz cálida, vapor y neblina suave.', paleta: { a: '#5E8C99', b: '#D9B866', c: '#E3ECEE', d: '#0C1A1E' },
                elementos: { neblina: true, vapor: true, gotas: true, particulas: true, copos: false, separadores: true, pie: true, mensaje: true }, mensajes: ['En invierno, regalate un refugio de bienestar.'] },
  diapadre:   { nombre: 'Día del Padre', descripcion: 'Detalle sobrio y cálido para el Día del Padre.', paleta: { a: '#5E8C99', b: '#D9B866', c: '#E3ECEE', d: '#0C1A1E' }, elementos: { estrellas: true, mensaje: true, separadores: true },
                mensajes: ['Feliz día a todos los papás.'] },
  vacinvierno:{ nombre: 'Vacaciones de invierno', descripcion: 'Detalle de vacaciones (fechas oficiales de Misiones a confirmar cada año).', complemento: true, paleta: { a: '#5E8C99', b: '#D9B866', c: '#E3ECEE', d: '#0C1A1E' }, elementos: { mensaje: true } },
  diaamigo:   { nombre: 'Día del Amigo', descripcion: 'Detalle cálido sobre compartir.', complemento: true, paleta: { a: '#D9B866', b: '#58B98A', c: '#FFF4DD', d: '#0E1A14' }, elementos: { mensaje: true },
                mensajes: ['Feliz Día del Amigo: compartí un momento de bienestar.'] },
  primavera:  { nombre: 'Primavera', descripcion: 'Lapachos rosados, flores, mariposas y pétalos.', paleta: { a: '#E58FB0', b: '#B9A3E3', c: '#FDE7EF', d: '#15161A' },
                elementos: { flores: true, mariposas: true, petalos: true, particulas: true, separadores: true, pie: true, mensaje: true }, mensajes: ['Florecé a tu manera.'] },
  diamadre:   { nombre: 'Día de la Madre', descripcion: 'Ramos de flores, pétalos y cintas en rosa champagne.', paleta: { a: '#E7B3A3', b: '#D8B76A', c: '#FBE9E2', d: '#16130F' },
                elementos: { flores: true, petalos: true, cintas: true, particulas: true, separadores: true, mensaje: true }, mensajes: ['Feliz día a todas las mamás.'] },
  octubrerosa:{ nombre: 'Octubre Rosa', descripcion: 'Concientización, respetuosa y voluntaria.', complemento: true, paleta: { a: '#E58FB0', b: '#FFFFFF', c: '#FDE7EF', d: '#15161A' }, elementos: { lazo: true, mensaje: true },
                mensajes: ['Octubre Rosa · Concientización sobre el cáncer de mama.'] },
  halloween:  { nombre: 'Halloween', descripcion: 'Elegante, tonos oscuros, cobre y naranja suave.', paleta: { a: '#D9822B', b: '#8C5A3C', c: '#F6C89F', d: '#120E0B' }, elementos: { hojas: true, particulas: true, separadores: true } },
  tropical:   { nombre: 'Primavera tropical', descripcion: 'Preverano: vegetación exuberante, flores y reflejos de agua.', paleta: { a: '#3FB98A', b: '#F2A541', c: '#E5F7E9', d: '#0B2219' },
                elementos: { hojas: true, flores: true, agua: true, particulas: true, separadores: true, pie: true, mensaje: false } },
  mate:       { nombre: 'Día Nacional del Mate', descripcion: 'Identidad regional misionera.', complemento: true, paleta: { a: '#7FA650', b: '#D9B866', c: '#EFF5E4', d: '#0E1A14' }, elementos: { mensaje: true },
                mensajes: ['30 de noviembre · Día Nacional del Mate, orgullo misionero.'] },
  comercial:  { nombre: 'Campaña comercial', descripcion: 'Solo si la habilitás y confirmás sus fechas. Nunca cambia precios.', paleta: { a: '#D8B76A', b: '#3CB371', c: '#FFF4DD', d: '#0E1A14' }, elementos: { estrellas: true, mensaje: true } },
  personalizado: { nombre: 'Personalizada', descripcion: 'Base para campañas propias.', paleta: { a: '#D8B76A', b: '#3CB371', c: '#FFF4DD', d: '#0E1A14' }, elementos: { estrellas: true, particulas: true, mensaje: true } },
};

export const CATEGORIAS = { estacion: 'Estación', mes: 'Mes', navidad: 'Navidad y Fin de Año', festividad: 'Festividad', comercial: 'Campaña comercial', personalizado: 'Personalizada' };

// ── Calendario predeterminado ────────────────────────────────────────────
// regla: fija (MM-DD, inclusive; si hasta < desde cruza de año) · pascua
// (días desde el domingo de Pascua) · domingo (n-ésimo domingo de un mes,
// con días antes/después) · fechas (por año, hay que confirmarlas) ·
// unica (AAAA-MM-DD inclusive).
const E = (id, nombre, tema, categoria, prioridad, regla, extra = {}) => ({ id, nombre, tema, categoria, prioridad, regla, rol: 'principal', activo: true, ...extra });
const C = (id, nombre, tema, prioridad, regla, extra = {}) => E(id, nombre, tema, 'festividad', prioridad, regla, { rol: 'complemento', ...extra });
export const EVENTOS = [
  E('est-verano', 'Verano', 'verano', 'estacion', 100, { tipo: 'fija', desde: '12-21', hasta: '03-20' }),
  E('est-otono', 'Otoño', 'otono', 'estacion', 100, { tipo: 'fija', desde: '03-21', hasta: '06-20' }),
  E('est-invierno', 'Invierno', 'invierno', 'estacion', 100, { tipo: 'fija', desde: '06-21', hasta: '09-20' }),
  E('est-primavera', 'Primavera', 'primavera', 'estacion', 100, { tipo: 'fija', desde: '09-21', hasta: '12-20' }),
  E('mes-enero', 'Enero · Verano y vacaciones', 'verano', 'mes', 300, { tipo: 'fija', desde: '01-01', hasta: '01-31' }),
  E('mes-febrero', 'Febrero · Verano', 'verano', 'mes', 300, { tipo: 'fija', desde: '02-01', hasta: '02-29' }),
  E('mes-marzo', 'Marzo · Vuelta a la rutina', 'rutina', 'mes', 300, { tipo: 'fija', desde: '03-01', hasta: '03-20' }),
  E('mes-mayo', 'Mayo · Otoño profundo', 'otono', 'mes', 300, { tipo: 'fija', desde: '05-01', hasta: '05-31' }, { etapa: 'profundo' }),
  E('mes-julio', 'Julio · Invierno pleno', 'invierno', 'mes', 300, { tipo: 'fija', desde: '07-01', hasta: '07-31' }, { etapa: 'pleno' }),
  E('mes-agosto', 'Agosto · Invierno en transición', 'invierno', 'mes', 300, { tipo: 'fija', desde: '08-16', hasta: '08-31' }, { etapa: 'transicion' }),
  E('mes-noviembre', 'Noviembre · Primavera tropical', 'tropical', 'mes', 300, { tipo: 'fija', desde: '11-01', hasta: '11-30' }),
  E('nav-inicial', 'Navidad · inicio', 'navidad', 'navidad', 700, { tipo: 'fija', desde: '12-01', hasta: '12-07' }, { etapa: 'inicial' }),
  E('nav-completa', 'Navidad completa', 'navidad', 'navidad', 700, { tipo: 'fija', desde: '12-08', hasta: '12-20' }, { etapa: 'completa' }),
  E('nav-intensa', 'Navidad · últimos días', 'navidad', 'navidad', 700, { tipo: 'fija', desde: '12-21', hasta: '12-23' }, { etapa: 'intensa' }),
  E('nav-nochebuena', 'Nochebuena y Navidad', 'navidad', 'navidad', 700, { tipo: 'fija', desde: '12-24', hasta: '12-25' }, { etapa: 'nochebuena' }),
  E('fin-anio', 'Fin de Año', 'finanio', 'navidad', 700, { tipo: 'fija', desde: '12-26', hasta: '12-31' }),
  C('anio-nuevo', 'Saludo de Año Nuevo', 'anionuevo', 650, { tipo: 'fija', desde: '01-01', hasta: '01-03' }),
  C('reyes', 'Reyes Magos', 'reyes', 640, { tipo: 'fija', desde: '01-04', hasta: '01-06' }),
  E('san-valentin', 'San Valentín', 'sanvalentin', 'festividad', 600, { tipo: 'fija', desde: '02-10', hasta: '02-14' }),
  E('carnaval', 'Carnaval', 'carnaval', 'festividad', 590, { tipo: 'pascua', desde: -50, hasta: -47 }),
  C('dia-mujer', 'Día Internacional de la Mujer', 'mujer', 610, { tipo: 'fija', desde: '03-08', hasta: '03-08' }),
  E('memoria', '24 de marzo · Día de la Memoria', 'sobrio', 'festividad', 650, { tipo: 'fija', desde: '03-24', hasta: '03-24' }),
  E('malvinas', '2 de abril · Malvinas', 'sobrio', 'festividad', 650, { tipo: 'fija', desde: '04-02', hasta: '04-02' }),
  E('pascuas', 'Semana Santa y Pascuas', 'pascuas', 'festividad', 600, { tipo: 'pascua', desde: -3, hasta: 0 }),
  C('patrio-mayo', '25 de Mayo', 'patrio', 620, { tipo: 'fija', desde: '05-22', hasta: '05-25' }),
  E('dia-padre', 'Día del Padre', 'diapadre', 'festividad', 600, { tipo: 'domingo', mes: 6, n: 3, antes: 5, despues: 0 }),
  C('patrio-bandera', 'Día de la Bandera', 'patrio', 620, { tipo: 'fija', desde: '06-20', hasta: '06-20' }),
  C('patrio-julio', '9 de Julio', 'patrio', 620, { tipo: 'fija', desde: '07-07', hasta: '07-09' }),
  C('vac-invierno', 'Vacaciones de invierno (Misiones)', 'vacinvierno', 560, { tipo: 'fechas', porAnio: {} }, { requiereConfirmacion: true }),
  C('dia-amigo', 'Día del Amigo', 'diaamigo', 600, { tipo: 'fija', desde: '07-18', hasta: '07-20' }),
  C('infancias', 'Día de las Infancias', 'personalizado', 580, { tipo: 'domingo', mes: 8, n: 3, antes: 2, despues: 0 }, { activo: false }),
  C('octubre-rosa', 'Octubre Rosa', 'octubrerosa', 520, { tipo: 'fija', desde: '10-01', hasta: '10-31' }, { activo: false }),
  E('dia-madre', 'Día de la Madre', 'diamadre', 'festividad', 600, { tipo: 'domingo', mes: 10, n: 3, antes: 7, despues: 0 }),
  E('halloween', 'Halloween', 'halloween', 'festividad', 600, { tipo: 'fija', desde: '10-31', hasta: '10-31' }, { activo: false }),
  C('dia-mate', 'Día Nacional del Mate', 'mate', 600, { tipo: 'fija', desde: '11-30', hasta: '11-30' }, { activo: false }),
  C('adelanto-navidad', 'Adelanto navideño', 'navidad', 540, { tipo: 'fija', desde: '11-25', hasta: '11-30' }, { activo: false, etapa: 'inicial' }),
  E('hot-sale', 'Hot Sale', 'comercial', 'comercial', 500, { tipo: 'fechas', porAnio: {} }, { activo: false, requiereConfirmacion: true }),
  E('cyber-monday', 'Cyber Monday', 'comercial', 'comercial', 500, { tipo: 'fechas', porAnio: {} }, { activo: false, requiereConfirmacion: true }),
  E('black-friday', 'Black Friday', 'comercial', 'comercial', 500, { tipo: 'fechas', porAnio: {} }, { activo: false, requiereConfirmacion: true }),
];

export const AJUSTES = {
  modo: 'auto',            // auto | manual | original
  emergencia: false,       // apaga todo (prioridad 1000)
  manual: null,            // { tema, etapa?, hasta? } modo manual (hasta: instante exclusivo o null)
  mantener: null,          // { tema, etapa?, eventoId?, nombre?, hasta } congela hasta ese instante
  intensidad: { pc: 75, cel: 55 },
  paginas: { inicio: 'completa', servicios: 'moderada', depilacion: 'discreta', kit: 'moderada', curso: 'moderada', reservas: 'minima', admin: 'minima', otras: 'minima' },
  mensajeVisible: true,
  maxComplementos: 2,
};

// ── Configuración efectiva ──────────────────────────────────────────────
const clon = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
export function configEfectiva(guardada) {
  const g = guardada || {};
  const eventos = EVENTOS.map((e) => ({ ...clon(e), ...(clon((g.eventos || {})[e.id]) || {}), id: e.id, base: true }));
  (g.eventosPropios || []).forEach((e) => { if (e && e.id && !eventos.some((x) => x.id === e.id)) eventos.push({ categoria: 'personalizado', rol: 'principal', prioridad: 800, activo: true, ...clon(e), base: false }); });
  const temas = {};
  Object.keys(TEMAS).forEach((id) => { const o = (g.temas || {})[id] || {}; temas[id] = { ...clon(TEMAS[id]), ...clon(o), paleta: { ...TEMAS[id].paleta, ...(o.paleta || {}) }, elementos: { ...TEMAS[id].elementos, ...(o.elementos || {}) }, id }; });
  Object.keys(g.temas || {}).forEach((id) => { if (!temas[id]) { const o = g.temas[id]; temas[id] = { ...clon(TEMAS.personalizado), ...clon(o), paleta: { ...TEMAS.personalizado.paleta, ...(o.paleta || {}) }, elementos: { ...TEMAS.personalizado.elementos, ...(o.elementos || {}) }, id }; } });
  const ajustes = { ...clon(AJUSTES), ...(clon(g.ajustes) || {}) };
  ajustes.intensidad = { ...AJUSTES.intensidad, ...((g.ajustes || {}).intensidad || {}) };
  ajustes.paginas = { ...AJUSTES.paginas, ...((g.ajustes || {}).paginas || {}) };
  return { eventos, temas, ajustes };
}

// ── Ocurrencias de un evento ────────────────────────────────────────────
// Devuelve [{ inicio, fin, anio }] de las ocurrencias que empiezan en «anio».
export function ocurrencia(ev, anio) {
  const r = ev.regla || {};
  let desde = null, hasta = null; // días inclusive
  if (r.tipo === 'fija') {
    desde = fechaMD(anio, r.desde); hasta = fechaMD(r.hasta < r.desde ? anio + 1 : anio, r.hasta);
  } else if (r.tipo === 'pascua') {
    const p = pascua(anio); desde = sumarDias(p, Number(r.desde) || 0); hasta = sumarDias(p, Number(r.hasta) || 0);
  } else if (r.tipo === 'domingo') {
    const dom = enesimoDomingo(anio, r.mes, r.n || 1); desde = sumarDias(dom, -(Number(r.antes) || 0)); hasta = sumarDias(dom, Number(r.despues) || 0);
  } else if (r.tipo === 'fechas') {
    const f = (r.porAnio || {})[anio]; if (!f || !f.desde || !f.hasta) return null; desde = f.desde; hasta = f.hasta;
  } else if (r.tipo === 'unica') {
    if (!r.desde || Number(r.desde.slice(0, 4)) !== anio) return null; desde = r.desde.slice(0, 10); hasta = (r.hasta || r.desde).slice(0, 10);
  } else return null;
  let inicio = desde + 'T00:00', fin = sumarDias(hasta, 1) + 'T00:00';
  // Excepciones de este año (solo esta ocasión): mover, extender o quitar.
  const x = (ev.excepciones || {})[anio];
  if (x) { if (x.omitir) return null; if (x.desde) inicio = x.desde.length === 10 ? x.desde + 'T00:00' : x.desde; if (x.hasta) fin = x.hasta.length === 10 ? sumarDias(x.hasta, 1) + 'T00:00' : x.hasta; }
  if (fin <= inicio) return null;
  return { inicio, fin, anio };
}
// Ocurrencias de un evento que tocan un instante (mira el año anterior por los que cruzan enero).
export function ocurrenciaEn(ev, inst) {
  const y = Number(inst.slice(0, 4));
  for (const a of [y, y - 1]) { const o = ocurrencia(ev, a); if (o && o.inicio <= inst && inst < o.fin) return o; }
  return null;
}

// ── Resolución ──────────────────────────────────────────────────────────
const vigente = (o, inst) => o && (!o.hasta || inst < o.hasta) && (!o.desde || o.desde <= inst);
export function resolver(cfgEf, inst) {
  const { eventos, temas, ajustes } = cfgEf;
  const sal = (tema, extra) => ({ tema, nombre: (temas[tema] || {}).nombre || tema, ...extra });
  if (ajustes.emergencia) return { modo: 'emergencia', principal: sal('original', { motivo: 'Decoraciones desactivadas (emergencia)', prioridad: 1000 }), complementos: [], desplazados: [], conflictos: [] };
  if (ajustes.modo === 'original') return { modo: 'original', principal: sal('original', { motivo: 'Modo original: sin decoraciones', prioridad: 1000 }), complementos: [], desplazados: [], conflictos: [] };
  const activos = [];
  eventos.forEach((ev) => { if (!ev.activo || !temas[ev.tema]) return; const o = ocurrenciaEn(ev, inst); if (o) activos.push({ ev, o }); });
  const principales = activos.filter((x) => x.ev.rol !== 'complemento').sort((a, b) => b.ev.prioridad - a.ev.prioridad || a.ev.id.localeCompare(b.ev.id));
  let principal = null, modo = 'auto';
  if (ajustes.modo === 'manual' && ajustes.manual && vigente(ajustes.manual, inst) && temas[ajustes.manual.tema]) {
    principal = sal(ajustes.manual.tema, { etapa: ajustes.manual.etapa, motivo: 'Elegida a mano', prioridad: 900, fin: ajustes.manual.hasta || null, manual: true }); modo = 'manual';
  } else if (ajustes.mantener && vigente(ajustes.mantener, inst) && temas[ajustes.mantener.tema]) {
    principal = sal(ajustes.mantener.tema, { etapa: ajustes.mantener.etapa, eventoId: ajustes.mantener.eventoId, motivo: `Se mantiene ${ajustes.mantener.nombre || (temas[ajustes.mantener.tema] || {}).nombre} hasta la fecha elegida`, prioridad: 900, fin: ajustes.mantener.hasta, manual: true }); modo = 'mantener';
  }
  const conflictos = [];
  if (!principal && principales.length) {
    const p = principales[0];
    const empate = principales.filter((x) => x.ev.prioridad === p.ev.prioridad && x.ev.tema !== p.ev.tema);
    if (empate.length) conflictos.push({ fecha: diaDe(inst), eventos: [p.ev.id, ...empate.map((x) => x.ev.id)], prioridad: p.ev.prioridad });
    principal = sal(p.ev.tema, { eventoId: p.ev.id, evento: p.ev.nombre, etapa: p.ev.etapa, categoria: p.ev.categoria, prioridad: p.ev.prioridad, inicio: p.o.inicio, fin: p.o.fin, motivo: `${CATEGORIAS[p.ev.categoria] || 'Calendario'}: ${p.ev.nombre}` });
  }
  if (!principal) principal = sal('original', { motivo: 'Sin temática para esta fecha', prioridad: 0 });
  const desplazados = principales.filter((x) => x.ev.id !== principal.eventoId).map((x) => ({ id: x.ev.id, nombre: x.ev.nombre, prioridad: x.ev.prioridad }));
  const sinDeco = principal.tema === 'sobrio' || principal.tema === 'original';
  const complementos = sinDeco ? [] : activos.filter((x) => x.ev.rol === 'complemento' && x.ev.tema !== principal.tema)
    .sort((a, b) => b.ev.prioridad - a.ev.prioridad || a.ev.id.localeCompare(b.ev.id)).slice(0, ajustes.maxComplementos || 2)
    .map((x) => sal(x.ev.tema, { eventoId: x.ev.id, evento: x.ev.nombre, prioridad: x.ev.prioridad, inicio: x.o.inicio, fin: x.o.fin }));
  return { modo, principal, complementos, desplazados, conflictos };
}
// Clave estable de lo que se ve (para detectar cambios).
export const claveResultado = (r) => [r.principal.tema, r.principal.etapa || '', ...r.complementos.map((c) => c.tema)].join('|');

// ── Próximo cambio ──────────────────────────────────────────────────────
// Recorre los bordes (inicios y fines) de los próximos «dias» y devuelve el
// primer instante en que cambia lo que se ve.
export function bordes(cfgEf, desde, dias = 400) {
  const hasta = instanteDesdeMs(msDesdeInstante(desde) + dias * 86400000);
  const y0 = Number(desde.slice(0, 4)) - 1, y1 = Number(hasta.slice(0, 4));
  const set = new Set();
  cfgEf.eventos.forEach((ev) => { if (!ev.activo) return; for (let a = y0; a <= y1; a++) { const o = ocurrencia(ev, a); if (o) { set.add(o.inicio); set.add(o.fin); } } });
  const aj = cfgEf.ajustes;
  [aj.manual && aj.manual.hasta, aj.mantener && aj.mantener.hasta].forEach((x) => x && set.add(x));
  return [...set].filter((x) => x > desde && x <= hasta).sort();
}
export function proximoCambio(cfgEf, inst, dias = 400) {
  const actual = resolver(cfgEf, inst), k = claveResultado(actual);
  for (const b of bordes(cfgEf, inst, dias)) { const r = resolver(cfgEf, b); if (claveResultado(r) !== k) return { instante: b, resultado: r }; }
  return null;
}
// Lo que gana cada día (a las 12:00) entre dos fechas: para el calendario.
export function simular(cfgEf, desdeDia, dias) {
  const out = [];
  for (let i = 0; i < dias; i++) { const f = sumarDias(desdeDia, i); const r = resolver(cfgEf, f + 'T12:00'); out.push({ fecha: f, tema: r.principal.tema, etapa: r.principal.etapa || null, eventoId: r.principal.eventoId || null, complementos: r.complementos.map((c) => c.tema), conflictos: r.conflictos }); }
  return out;
}

// ── Avisos para el panel ────────────────────────────────────────────────
export function avisos(cfgEf, inst) {
  const out = [], y = Number(inst.slice(0, 4));
  const pc = proximoCambio(cfgEf, inst, 60);
  if (pc && msDesdeInstante(pc.instante) - msDesdeInstante(inst) <= 86400000) out.push({ tipo: 'info', texto: `En menos de 24 horas cambia la ambientación a «${pc.resultado.principal.nombre}».` });
  cfgEf.eventos.forEach((ev) => {
    if (ev.activo && ev.regla && ev.regla.tipo === 'fechas') [y, y + 1].filter((a) => a > y || Number(inst.slice(5, 7)) <= 7).forEach((a) => { if (!((ev.regla.porAnio || {})[a])) out.push({ tipo: 'warn', texto: `«${ev.nombre}» ${a}: faltan las fechas confirmadas. Mientras tanto se ve la temática de la estación.` }); });
  });
  const vistos = new Set();
  simular(cfgEf, inst.slice(0, 10), 370).forEach((d) => d.conflictos.forEach((c) => { const k = c.eventos.sort().join(','); if (!vistos.has(k)) { vistos.add(k); const n = c.eventos.map((id) => (cfgEf.eventos.find((e) => e.id === id) || {}).nombre || id); out.push({ tipo: 'err', texto: `Conflicto el ${d.fecha.split('-').reverse().join('/')}: ${n.join(' y ')} tienen la misma prioridad (${c.prioridad}). Cambiá la prioridad de uno.` }); } }));
  const aj = cfgEf.ajustes;
  if (aj.emergencia) out.push({ tipo: 'err', texto: 'Todas las decoraciones están apagadas (desactivación general).' });
  else if (aj.modo === 'original') out.push({ tipo: 'warn', texto: 'Modo original: la web se ve sin decoraciones.' });
  if (aj.modo === 'manual' && aj.manual) out.push({ tipo: 'warn', texto: `Intervención manual activa: «${(cfgEf.temas[aj.manual.tema] || {}).nombre}»${aj.manual.hasta ? ' hasta ' + formatoInstante(aj.manual.hasta) : ' sin fecha de fin'}.` });
  if (aj.mantener && vigente(aj.mantener, inst)) out.push({ tipo: 'warn', texto: `Se mantiene «${aj.mantener.nombre || (cfgEf.temas[aj.mantener.tema] || {}).nombre}» hasta ${formatoInstante(aj.mantener.hasta)}.` });
  return out;
}
export function formatoInstante(inst) {
  if (!inst) return '';
  const [f, h] = inst.split('T');
  return `${f.split('-').reverse().join('/')}${h && h !== '00:00' ? ' ' + h : ' a las 00:00'}`;
}
// «hasta el 25/12 inclusive» a partir de un fin exclusivo a las 00:00.
export function finInclusivo(fin) {
  if (!fin) return '';
  return fin.endsWith('T00:00') ? sumarDias(fin.slice(0, 10), -1).split('-').reverse().join('/') + ' inclusive' : formatoInstante(fin);
}
