// Disponibilidad de depilación + reserva del BOX de depilación (Box 5).
// Lógica pura: sin DOM ni Firestore, para probarla sola
// (tests/disponibilidad-depi/run-tests.mjs). La usan la página pública
// (depilacion.html), el panel de depilación (admin-depi*.html, sección
// «Disponibilidad») y la agenda central (admin.html, columna del Box 5).
//
// MODELO DE DATOS
//  · disponibilidadDepi/{AAAA-MM-DD}
//      { fecha,
//        franjas:  [{ desde:'08:00', hasta:'12:00' }]   ← JORNADA de depilación:
//                   el box de depilación queda reservado en estas franjas,
//                   haya o no clientas agendadas.
//        bloqueos: [{ desde, hasta, motivo, nota }]      ← bloqueos INTERNOS de
//                   turnos (descanso, equipo, etc.). No liberan el box.
//        slots:    { '08:00': true, … }                  ← derivado: inicios de
//                   30 min reservables (franjas − bloqueos). Lo usan las reglas
//                   de Firestore para validar una reserva pública.
//        boxId, version, actualizadoEn, actualizadoPor, ultimaOperacion }
//  · disponibilidadDepi/_config
//      { modeloDesde:'AAAA-MM-DD', boxId:'b2', … }
//      Desde `modeloDesde`, un día SIN documento no tiene jornada (cerrado).
//      Antes de esa fecha rige el sistema anterior (calendarExceptionsDepi).
//  · historialDisponibilidadDepi/{id}  — auditoría de cada operación.
//
// INTERVALOS: siempre semiabiertos [inicio, fin) en minutos desde 00:00.
// Dos intervalos se pisan si  inicioA < finB  y  finA > inicioB.
// Las fechas son siempre texto 'AAAA-MM-DD' en hora local del local (nunca
// se pasan por UTC): no hay corrimientos de un día.

export const PASO_MIN = 30;                 // los turnos de depilación van cada 30 min
export const HORA_MIN = 7 * 60;             // 07:00 — primer horario que se puede configurar
export const HORA_MAX = 23 * 60;            // 23:00 — último límite de una franja
export const BOX_DEPI_DEFECTO = 'b2';       // id real del «Box 5» (configuracion/boxesGrilla)

export const MOTIVOS = [
  ['mantenimiento', 'Mantenimiento'],
  ['ausencia', 'Ausencia del profesional'],
  ['feriado', 'Feriado'],
  ['equipo', 'Equipo fuera de servicio'],
  ['suspendida', 'Jornada suspendida'],
  ['descanso', 'Descanso'],
  ['otro', 'Otro motivo'],
];
export const MOTIVO_TXT = Object.fromEntries(MOTIVOS);

// ── Horas ──────────────────────────────────────────────────────────────────
export const aMin = (h) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(h == null ? '' : h).trim());
  if (!m) return NaN;
  const hh = Number(m[1]), mm = Number(m[2]);
  return hh <= 24 && mm < 60 ? hh * 60 + mm : NaN;
};
export const aHora = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const horaTxt = (min) => aHora(min);
export const rangoTxt = (iv) => `${aHora(iv.ini)} — ${aHora(iv.fin)}`;

// ── Fechas (texto local, sin UTC) ─────────────────────────────────────────
export const esFecha = (f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(new Date(f + 'T12:00:00').getTime());
export const fechaDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const aFechaLocal = (f) => { const [y, m, d] = f.split('-').map(Number); return new Date(y, m - 1, d, 12, 0, 0); };
export const sumarDias = (f, n) => { const d = aFechaLocal(f); d.setDate(d.getDate() + n); return fechaDe(d); };
export const diaSemana = (f) => aFechaLocal(f).getDay(); // 0 = domingo
export const DIAS_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const DIAS_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function fechaLarga(f) { const d = aFechaLocal(f); return `${DIAS_LARGO[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`; }
export function fechaCorta(f) { const d = aFechaLocal(f); return `${DIAS_CORTO[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; }
// Días de un mes (AAAA-MM) como texto.
export function diasDelMes(ym) {
  const [y, m] = ym.split('-').map(Number); const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
}
export function rangoFechas(desde, hasta) {
  if (!esFecha(desde) || !esFecha(hasta)) return [];
  const [a, b] = desde <= hasta ? [desde, hasta] : [hasta, desde];
  const out = []; for (let f = a; f <= b && out.length < 800; f = sumarDias(f, 1)) out.push(f);
  return out;
}
// Lunes a domingo de la semana de `f`.
export function semanaDe(f) { const dow = (diaSemana(f) + 6) % 7; const lunes = sumarDias(f, -dow); return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)); }
export const delDiaDeSemana = (ym, dow) => diasDelMes(ym).filter((f) => diaSemana(f) === dow);

// ── Intervalos ────────────────────────────────────────────────────────────
// Normaliza: descarta inválidos, ordena y une los que se tocan o pisan.
export function normalizar(lista) {
  const ivs = (Array.isArray(lista) ? lista : [])
    .map((x) => (x && typeof x.ini === 'number' ? { ini: x.ini, fin: x.fin } : { ini: aMin(x && x.desde), fin: aMin(x && x.hasta) }))
    .filter((x) => Number.isFinite(x.ini) && Number.isFinite(x.fin) && x.fin > x.ini)
    .sort((a, b) => a.ini - b.ini);
  const out = [];
  for (const iv of ivs) {
    const u = out[out.length - 1];
    if (u && iv.ini <= u.fin) u.fin = Math.max(u.fin, iv.fin); else out.push({ ...iv });
  }
  return out;
}
export const unir = (a, b) => normalizar([...normalizar(a), ...normalizar(b)]);
export function restar(a, b) {
  let res = normalizar(a); const quitar = normalizar(b);
  for (const q of quitar) {
    const nuevo = [];
    for (const iv of res) {
      if (q.fin <= iv.ini || q.ini >= iv.fin) { nuevo.push(iv); continue; }
      if (q.ini > iv.ini) nuevo.push({ ini: iv.ini, fin: q.ini });
      if (q.fin < iv.fin) nuevo.push({ ini: q.fin, fin: iv.fin });
    }
    res = nuevo;
  }
  return res;
}
export function intersectar(a, b) {
  const A = normalizar(a), B = normalizar(b); const out = [];
  for (const x of A) for (const y of B) { const ini = Math.max(x.ini, y.ini), fin = Math.min(x.fin, y.fin); if (fin > ini) out.push({ ini, fin }); }
  return normalizar(out);
}
// Semiabierto: [a.ini, a.fin) y [b.ini, b.fin) se pisan si a.ini < b.fin y a.fin > b.ini.
export const seSolapan = (a, b) => a.ini < b.fin && a.fin > b.ini;
export const solapaAlguno = (iv, lista) => normalizar(lista).some((x) => seSolapan(iv, x));
export const contiene = (lista, iv) => normalizar(lista).some((x) => x.ini <= iv.ini && iv.fin <= x.fin);
export const totalMin = (lista) => normalizar(lista).reduce((t, x) => t + (x.fin - x.ini), 0);
export const aTexto = (lista) => normalizar(lista).map((x) => ({ desde: aHora(x.ini), hasta: aHora(x.fin) }));
export const textoFranjas = (lista) => { const n = normalizar(lista); return n.length ? n.map(rangoTxt).join(' y ') : '—'; };
export function horasTxt(min) { const h = Math.floor(min / 60), m = min % 60; return m ? `${h} h ${m} min` : `${h} h`; }

// Valida una franja escrita por la administradora.
export function validarFranja(desde, hasta) {
  const ini = aMin(desde), fin = aMin(hasta);
  if (!Number.isFinite(ini) || !Number.isFinite(fin)) return { ok: false, error: 'Elegí la hora de inicio y la de fin.' };
  if (fin <= ini) return { ok: false, error: 'La hora de fin tiene que ser posterior a la de inicio.' };
  if (ini % PASO_MIN || fin % PASO_MIN) return { ok: false, error: 'Los horarios de depilación van cada 30 minutos (ej. 08:00 o 08:30).' };
  if (ini < HORA_MIN || fin > HORA_MAX) return { ok: false, error: `El horario tiene que estar entre ${aHora(HORA_MIN)} y ${aHora(HORA_MAX)}.` };
  return { ok: true, iv: { ini, fin } };
}

// ── Bloqueos con motivo ───────────────────────────────────────────────────
// Lista de { ini, fin, motivo, nota }. Une tramos contiguos con el mismo motivo.
function normalizarBloqueos(lista) {
  const ivs = (Array.isArray(lista) ? lista : [])
    .map((x) => ({ ini: typeof x.ini === 'number' ? x.ini : aMin(x.desde), fin: typeof x.fin === 'number' ? x.fin : aMin(x.hasta), motivo: String(x.motivo || ''), nota: String(x.nota || '').slice(0, 160) }))
    .filter((x) => Number.isFinite(x.ini) && Number.isFinite(x.fin) && x.fin > x.ini)
    .sort((a, b) => a.ini - b.ini || a.fin - b.fin);
  const out = [];
  for (const iv0 of ivs) {
    const iv = { ...iv0 };
    const u = out[out.length - 1];
    if (u && iv.ini < u.fin) { // se pisan: el tramo que ya estaba conserva su motivo
      if (u.motivo === iv.motivo && u.nota === iv.nota) { u.fin = Math.max(u.fin, iv.fin); continue; }
      iv.ini = u.fin; if (iv.fin <= iv.ini) continue;
    }
    if (u && iv.ini === u.fin && u.motivo === iv.motivo && u.nota === iv.nota) { u.fin = iv.fin; continue; }
    out.push(iv);
  }
  return out;
}
function restarDeBloqueos(bloqueos, quitar) {
  const out = [];
  for (const b of normalizarBloqueos(bloqueos)) restar([b], quitar).forEach((p) => out.push({ ...p, motivo: b.motivo, nota: b.nota }));
  return normalizarBloqueos(out);
}
const bloqueosATexto = (l) => normalizarBloqueos(l).map((b) => ({ desde: aHora(b.ini), hasta: aHora(b.fin), motivo: b.motivo || '', nota: b.nota || '' }));

// ── Estado de un día ──────────────────────────────────────────────────────
// docDia: lo guardado en disponibilidadDepi/{fecha} (o null = sin jornada).
export function estadoDia(docDia) {
  const d = docDia || {};
  const franjas = normalizar(d.franjas);
  // Un bloqueo solo cuenta dentro de la jornada (fuera de ella ya no hay turnos).
  const bloqueos = normalizarBloqueos((d.bloqueos || []).flatMap((b) => intersectar([{ ini: aMin(b.desde), fin: aMin(b.hasta) }], franjas).map((p) => ({ ...p, motivo: b.motivo || '', nota: b.nota || '' }))));
  const libres = restar(franjas, bloqueos);
  return { franjas, bloqueos, libres, version: Number(d.version) || 0, existe: !!docDia };
}
// Inicios de 30 min reservables: [s, s+30) dentro de lo libre.
export function slotsReservables(libres, paso = PASO_MIN) {
  const out = [];
  for (const iv of normalizar(libres)) {
    let s = Math.ceil(iv.ini / paso) * paso;
    for (; s + paso <= iv.fin; s += paso) out.push(aHora(s));
  }
  return out;
}
export const mapaSlots = (libres) => Object.fromEntries(slotsReservables(libres).map((h) => [h, true]));

// Documento listo para guardar a partir de un estado.
export function docDesdeEstado(fecha, est, extra = {}) {
  const franjas = normalizar(est.franjas);
  const bloqueos = normalizarBloqueos(est.bloqueos).flatMap((b) => intersectar([b], franjas).map((p) => ({ ...p, motivo: b.motivo, nota: b.nota })));
  const libres = restar(franjas, bloqueos);
  return { fecha, franjas: aTexto(franjas), bloqueos: bloqueosATexto(bloqueos), slots: mapaSlots(libres), ...extra };
}

// ── Operaciones ───────────────────────────────────────────────────────────
// tipo:
//  'habilitar'  Desbloquear / habilitar: la franja queda disponible. Si no
//               había jornada, se crea (el box de depilación queda reservado);
//               si había un bloqueo, se quita solo en esa franja.
//  'bloquear'   Bloqueo interno: no se pueden reservar turnos en la franja,
//               pero el box sigue reservado para depilación.
//  'quitar'     Suspender / quitar jornada: la franja deja de ser de
//               depilación y el box se libera para otros tratamientos.
export const TIPOS_OP = {
  habilitar: { titulo: 'Desbloquear disponibilidad', verbo: 'Desbloquear', corto: 'Desbloquear' },
  bloquear: { titulo: 'Bloquear disponibilidad', verbo: 'Bloquear', corto: 'Bloquear' },
  quitar: { titulo: 'Quitar jornada y liberar el box', verbo: 'Quitar jornada', corto: 'Quitar jornada' },
};
export function aplicar(estAntes, tipo, franjasOp, { motivo = '', nota = '' } = {}) {
  const F = normalizar(franjasOp);
  const franjas = estAntes.franjas, bloqueos = estAntes.bloqueos;
  if (tipo === 'habilitar') return { franjas: unir(franjas, F), bloqueos: restarDeBloqueos(bloqueos, F) };
  if (tipo === 'bloquear') {
    const nuevos = intersectar(F, franjas).map((p) => ({ ...p, motivo, nota }));
    return { franjas, bloqueos: normalizarBloqueos([...restarDeBloqueos(bloqueos, F), ...nuevos]) };
  }
  if (tipo === 'quitar') return { franjas: restar(franjas, F), bloqueos: restarDeBloqueos(bloqueos, F) };
  throw new Error('Operación desconocida: ' + tipo);
}

// Turnos → intervalos. reserva: { hora, duracionMinutos }.
export function intervaloTurno(r, durDefecto = 60) {
  const ini = aMin(String(r && r.hora || '').slice(0, 5));
  const dur = Number(r && r.duracionMinutos) > 0 ? Number(r.duracionMinutos) : durDefecto;
  return Number.isFinite(ini) ? { ini, fin: ini + dur } : null;
}

// Planifica una operación sobre una fecha, con los conflictos y el ajuste
// que corresponde. Nunca toca turnos.
//  turnosDepi: turnos de depilación activos ese día [{ ini, fin, id, hora }]
//  turnosBox:  tratamientos normales activos en el box de depilación [{ ini, fin, id, … }]
//  opts.conConflictos: 'excluir' (no se aplica en esa fecha) | 'ajustar'
//                      (se aplica solo donde no hay conflicto)
//  opts.bloquearConTurnos: true = bloquear igual donde hay turnos (los turnos
//                      quedan; solo se impide reservar nuevos)
export function planificar({ fecha, docAntes, tipo, franjas, motivo = '', nota = '', turnosDepi = [], turnosBox = [], conConflictos = 'excluir', bloquearConTurnos = false }) {
  const antes = estadoDia(docAntes);
  let F = normalizar(franjas);
  const conflictos = [], avisos = [];
  if (!F.length) return { fecha, tipo, antes, despues: antes, cambia: false, conflictos, avisos: ['Sin horarios para esta fecha.'], excluida: true };

  if (tipo === 'habilitar') {
    // Partes nuevas de jornada que pisan un tratamiento normal en el box.
    const nuevas = restar(F, antes.franjas);
    const pisados = turnosBox.filter((t) => solapaAlguno(t, nuevas));
    if (pisados.length) {
      pisados.forEach((t) => conflictos.push({ tipo: 'box', ini: Math.max(t.ini, nuevas.find((n) => seSolapan(t, n)).ini), fin: t.fin, turno: t }));
      if (conConflictos === 'ajustar') { F = restar(F, pisados); avisos.push('Se habilitó solo donde el box está libre.'); } else {
        return { fecha, tipo, antes, despues: antes, cambia: false, conflictos, avisos, excluida: true };
      }
    }
  }
  if (tipo === 'bloquear') {
    const dentro = intersectar(F, antes.franjas);
    if (!dentro.length) avisos.push('No hay jornada en ese horario: no hay nada que bloquear.');
    const conTurno = turnosDepi.filter((t) => solapaAlguno(t, dentro));
    if (conTurno.length) {
      conTurno.forEach((t) => conflictos.push({ tipo: 'turnos', ini: t.ini, fin: t.fin, turno: t }));
      if (!bloquearConTurnos) {
        if (conConflictos === 'ajustar') { F = restar(F, conTurno); avisos.push('No se bloquearon los horarios que tienen turnos.'); } else {
          return { fecha, tipo, antes, despues: antes, cambia: false, conflictos, avisos, excluida: true };
        }
      } else avisos.push('Los turnos existentes se mantienen: solo se impide reservar nuevos.');
    }
  }
  if (tipo === 'quitar') {
    // La jornada nunca se quita donde hay turnos de depilación activos.
    const conTurno = turnosDepi.filter((t) => solapaAlguno(t, F));
    if (conTurno.length) {
      conTurno.forEach((t) => conflictos.push({ tipo: 'turnos', ini: t.ini, fin: t.fin, turno: t }));
      if (conConflictos === 'ajustar') { F = restar(F, conTurno); avisos.push('La jornada se mantiene en los horarios con turnos.'); } else {
        return { fecha, tipo, antes, despues: antes, cambia: false, conflictos, avisos, excluida: true };
      }
    }
  }
  const des = aplicar(antes, tipo, F, { motivo, nota });
  const despues = estadoDia({ franjas: aTexto(des.franjas), bloqueos: bloqueosATexto(des.bloqueos) });
  const cambia = JSON.stringify(aTexto(despues.franjas)) !== JSON.stringify(aTexto(antes.franjas)) || JSON.stringify(bloqueosATexto(despues.bloqueos)) !== JSON.stringify(bloqueosATexto(antes.bloqueos));
  return { fecha, tipo, antes, despues, cambia, conflictos, avisos, excluida: false, franjasAplicadas: F };
}

// Minutos que cambian de estado con un plan (lo que se habilita, bloquea o libera).
export function minutosModificados(p) {
  if (p.tipo === 'habilitar') return totalMin(restar(p.despues.libres, p.antes.libres));
  if (p.tipo === 'bloquear') return totalMin(restar(p.antes.libres, p.despues.libres));
  return totalMin(restar(p.antes.franjas, p.despues.franjas));
}
// Resumen de un conjunto de planes (para la barra inferior y la vista previa).
export function resumen(planes) {
  const aplic = planes.filter((p) => !p.excluida && p.cambia);
  const minutos = aplic.reduce((t, p) => t + minutosModificados(p), 0);
  return {
    fechas: aplic.length,
    franjas: aplic.reduce((t, p) => t + normalizar(p.franjasAplicadas).length, 0),
    minutos,
    conflictos: planes.reduce((t, p) => t + p.conflictos.length, 0),
    excluidas: planes.filter((p) => p.excluida).length,
    sinCambio: planes.filter((p) => !p.excluida && !p.cambia).length,
  };
}

// ── Box de depilación en la agenda central ────────────────────────────────
// Ocupación del box: jornada (reservada) + turnos (por si alguno quedó fuera
// de la jornada). Un tratamiento normal NO puede pisar ninguna de las dos.
export function ocupacionBox(docDia, turnosDepi = []) {
  const est = estadoDia(docDia);
  const turnos = turnosDepi.filter(Boolean);
  return { jornada: est.franjas, bloqueos: est.bloqueos, turnos, total: unir(est.franjas, turnos) };
}
// Conflicto de un tratamiento normal [ini, fin) en el box con la depilación.
export function conflictoTratamiento(ocupacion, ini, fin) {
  const iv = { ini, fin };
  const enJornada = ocupacion.jornada.filter((x) => seSolapan(iv, x));
  const enTurno = ocupacion.turnos.filter((x) => seSolapan(iv, x));
  if (!enJornada.length && !enTurno.length) return null;
  const tramos = unir(enJornada, enTurno);
  return { tramos, texto: `El box está reservado para depilación ${textoFranjas(tramos)}.` };
}

// ── Sistema anterior (calendarExceptionsDepi) → modelo nuevo ──────────────
// Calcula qué quedaba abierto en un día con el sistema anterior.
export const HORARIOS_ANTERIORES = ['07:30', '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00'];
export function estadoAnterior(excepciones, turnosDepi = []) {
  const bloqueadas = new Set(); let diaMarcado = false; const tardios = new Set();
  for (const e of excepciones || []) {
    if (!e) continue;
    if (e.tipo === 'dia') { diaMarcado = true; continue; }
    if (e.tipo === 'desbloq_tardio') { if (e.hora) tardios.add(String(e.hora).slice(0, 5)); continue; }
    if (e.active === false) continue;
    const esBloq = e.tipo === 'slot' || e.blocked === true || e.bloqueado === true || e.type === 'blocked';
    if (esBloq && e.hora && e.tipo !== 'reserva' && e.tipo !== 'extension') bloqueadas.add(String(e.hora).slice(0, 5));
  }
  const abiertos = HORARIOS_ANTERIORES.filter((h) => !bloqueadas.has(h)).map((h) => ({ ini: aMin(h), fin: aMin(h) + PASO_MIN }));
  const conTurnos = unir(abiertos, turnosDepi);
  return { abiertos: normalizar(abiertos), jornada: conTurnos, sinDocumentos: !(excepciones || []).length, diaMarcado, todoAbierto: bloqueadas.size === 0 };
}

// ── Historial ─────────────────────────────────────────────────────────────
export const snapshotEstado = (est) => ({ franjas: aTexto(est.franjas), bloqueos: bloqueosATexto(est.bloqueos) });
export const mismoEstado = (a, b) => JSON.stringify(snapshotEstado(estadoDia(a))) === JSON.stringify(snapshotEstado(estadoDia(b)));
