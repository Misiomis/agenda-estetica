// Acceso a datos de la disponibilidad de depilación (Firestore). Una sola
// fuente para la página pública, el panel de depilación y la agenda central:
// nadie calcula sus propias reglas. La lógica pura está en
// js/disponibilidad-depi.js.
//
// Escrituras: siempre en una transacción (todo o nada) que verifica que cada
// día no haya cambiado desde la vista previa (control de versión) — si otra
// persona lo modificó, no se guarda nada y se pide revisar de nuevo.
import * as D from './disponibilidad-depi.js?v=20261231';

export const COL_DIAS = 'disponibilidadDepi';
export const COL_HIST = 'historialDisponibilidadDepi';
export const COL_RES = 'reservasDepi';
export const COL_EX = 'calendarExceptionsDepi';
export const COL_CENTRAL = 'reservas';
export const ID_CONFIG = '_config';

// Turno activo (mismo criterio que la agenda central y la página pública).
export const turnoActivo = (r) => {
  if (!r || r.eliminado) return false;
  const est = [r.estado, r.status].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  return !est.some((e) => e.startsWith('cancelad'));
};

// Box de un tratamiento de la agenda central — mismo orden que
// _grilla_boxDeReserva de admin.html: el box guardado; si no tiene, el
// asignado al servicio en «Grilla de Servicios»; si no, por palabras clave.
const ORDEN_BOX = ['b1', 'b3', 'b2', 'b4'];
export function boxDeTratamiento(r, asignaciones) {
  if (r.box) return r.box;
  const srv = String(r.servicio || '').trim();
  const asig = asignaciones && asignaciones[srv];
  if (asig) {
    const ids = (Array.isArray(asig) ? asig : [asig]).filter(Boolean);
    const pref = ORDEN_BOX.find((b) => ids.includes(b)) || ids[0];
    if (pref) return pref;
  }
  const s = (srv + ' ' + (r.tipo || '')).toLowerCase();
  if (/doctor|dra\.|\bdra\b|dr\.|medic|médic/.test(s)) return null;
  if (/consulta|diagnostico|diagnóstico/.test(s)) return 'b1';
  if (/facial|fraxis|dermapen|peeling/.test(s)) return 'b3';
  if (/corporal|criolipolisis|crioli|cavitac|presot|mio up|remodel|ultrason|bio/.test(s)) return 'b2';
  if (/relax|masaj|relajante/.test(s)) return 'b4';
  return null;
}
// Turnos que la agenda central marca como bloqueo del admin (no son tratamientos).
const esBloqueoAdminCentral = (r) => {
  const t = [r.nombreLimpio, r.clienteNombre, r.nombre, r.cliente, r.displayName, r.title, r.servicio].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  return t.some((x) => /bloquead[oa].*admin|admin.*bloquead[oa]/i.test(x));
};

export function crearDatosDepi({ db, F, usuario = () => '' }) {
  const { doc, getDoc, getDocs, collection, query, where, onSnapshot, runTransaction, serverTimestamp } = F;
  let _config = null; let _asig = null;

  const leerConfig = async () => {
    try { const s = await getDoc(doc(db, COL_DIAS, ID_CONFIG)); _config = s.exists() ? s.data() : {}; }
    catch (e) { _config = { _error: e.code || e.message }; }
    return _config;
  };
  const escucharConfig = (cb) => onSnapshot(doc(db, COL_DIAS, ID_CONFIG), (s) => { _config = (s && typeof s.exists === 'function' && s.exists()) ? s.data() : {}; cb(_config); }, (e) => { _config = { _error: e.code || e.message }; cb(_config); });
  const boxId = (cfg = _config) => (cfg && typeof cfg.boxId === 'string' && cfg.boxId) || D.BOX_DEPI_DEFECTO;
  // ¿Esta fecha se rige por el sistema nuevo?
  const modeloActivo = (fecha, cfg = _config, existeDoc = false) => existeDoc || !!(cfg && D.esFecha(cfg.modeloDesde) && fecha >= cfg.modeloDesde);

  const leerAsignaciones = async () => {
    if (_asig) return _asig;
    try { const s = await getDoc(doc(db, 'configuracion', 'serviciosBox')); _asig = (s.exists() && s.data().assignments) || {}; } catch (_) { _asig = {}; }
    return _asig;
  };
  // Horario del establecimiento (Grilla) para mañana / tarde / jornada completa.
  let _horario = undefined;
  const leerHorario = async () => {
    if (_horario !== undefined) return _horario;
    try { const s = await getDoc(doc(db, 'configuracion', 'horarioGrilla')); _horario = s.exists() ? s.data() : null; } catch (_) { _horario = null; }
    return _horario;
  };

  const leerDia = async (fecha) => { const s = await getDoc(doc(db, COL_DIAS, fecha)); return s.exists() ? s.data() : null; };
  const leerRango = async (desde, hasta) => {
    const snap = await getDocs(query(collection(db, COL_DIAS), where('fecha', '>=', desde), where('fecha', '<=', hasta)));
    const m = new Map(); snap.forEach((d) => { const x = d.data(); if (x && x.fecha) m.set(x.fecha, x); }); return m;
  };
  const escucharRango = (desde, hasta, cb, onErr) => onSnapshot(query(collection(db, COL_DIAS), where('fecha', '>=', desde), where('fecha', '<=', hasta)), (snap) => {
    const m = new Map(); snap.forEach((d) => { const x = d.data(); if (x && x.fecha) m.set(x.fecha, x); }); cb(m);
  }, (e) => onErr && onErr(e));
  const escucharDia = (fecha, cb, onErr) => onSnapshot(doc(db, COL_DIAS, fecha), (s) => cb(s && typeof s.exists === 'function' && s.exists() ? s.data() : null), (e) => onErr && onErr(e));

  // Turnos de depilación activos de un día → intervalos (sin datos personales).
  const turnosDepiDia = async (fecha) => {
    const snap = await getDocs(query(collection(db, COL_RES), where('fecha', '==', fecha)));
    const out = []; snap.forEach((d) => { const r = d.data(); if (!turnoActivo(r)) return; const iv = D.intervaloTurno(r, 60); if (iv) out.push({ ...iv, id: d.id, hora: String(r.hora || '').slice(0, 5) }); });
    return out.sort((a, b) => a.ini - b.ini);
  };
  const turnosDepiRango = async (desde, hasta) => {
    const snap = await getDocs(query(collection(db, COL_RES), where('fecha', '>=', desde), where('fecha', '<=', hasta)));
    const m = new Map(); snap.forEach((d) => { const r = d.data(); if (!r.fecha || !turnoActivo(r)) return; const iv = D.intervaloTurno(r, 60); if (!iv) return; if (!m.has(r.fecha)) m.set(r.fecha, []); m.get(r.fecha).push({ ...iv, id: d.id, hora: String(r.hora || '').slice(0, 5) }); });
    return m;
  };
  // Tratamientos normales de la agenda central en el box de depilación.
  const turnosBoxRango = async (desde, hasta, box = boxId()) => {
    const asig = await leerAsignaciones();
    const snap = await getDocs(query(collection(db, COL_CENTRAL), where('fecha', '>=', desde), where('fecha', '<=', hasta)));
    const m = new Map();
    snap.forEach((d) => {
      const r = d.data(); if (!r.fecha || !turnoActivo(r) || esBloqueoAdminCentral(r)) return;
      if (boxDeTratamiento(r, asig) !== box) return;
      const iv = D.intervaloTurno(r, 30); if (!iv) return;
      if (!m.has(r.fecha)) m.set(r.fecha, []);
      m.get(r.fecha).push({ ...iv, id: d.id, servicio: String(r.servicio || 'Tratamiento') });
    });
    return m;
  };
  const excepcionesAnteriores = async (desde, hasta) => {
    const snap = await getDocs(query(collection(db, COL_EX), where('fecha', '>=', desde), where('fecha', '<=', hasta)));
    const m = new Map(); snap.forEach((d) => { const x = d.data(); if (!x.fecha) return; if (!m.has(x.fecha)) m.set(x.fecha, []); m.get(x.fecha).push(x); }); return m;
  };

  // Planifica una operación para varias fechas con datos frescos.
  //  items: [{ fecha, franjas }]
  const planificarOperacion = async ({ tipo, items, motivo = '', nota = '', conConflictos = 'excluir', bloquearConTurnos = false }) => {
    const fechas = items.map((x) => x.fecha).sort();
    if (!fechas.length) return [];
    const desde = fechas[0], hasta = fechas[fechas.length - 1];
    const [dias, depi, box] = await Promise.all([leerRango(desde, hasta), turnosDepiRango(desde, hasta), tipo === 'habilitar' ? turnosBoxRango(desde, hasta) : Promise.resolve(new Map())]);
    return items.map(({ fecha, franjas }) => {
      const docAntes = dias.get(fecha) || null;
      const p = D.planificar({ fecha, docAntes, tipo, franjas, motivo, nota, turnosDepi: depi.get(fecha) || [], turnosBox: box.get(fecha) || [], conConflictos, bloquearConTurnos });
      return { ...p, versionAntes: docAntes ? Number(docAntes.version) || 0 : 0, existiaDoc: !!docAntes };
    });
  };

  // Guarda un conjunto de planes en UNA transacción + su registro de historial.
  // Si algún día cambió desde la vista previa, no guarda nada.
  const confirmarPlanes = async (planes, { tipo, motivo = '', nota = '', etiqueta = '', deshacerDe = null } = {}) => {
    const aplic = planes.filter((p) => !p.excluida && p.cambia);
    if (!aplic.length) throw Object.assign(new Error('No hay cambios para guardar.'), { code: 'sin-cambios' });
    if (aplic.length > 200) throw Object.assign(new Error('Son demasiadas fechas para una sola operación (máximo 200).'), { code: 'demasiadas' });
    const quien = usuario() || null;
    const histRef = doc(collection(db, COL_HIST));
    const cfg = _config || await leerConfig();
    await runTransaction(db, async (tx) => {
      const refs = aplic.map((p) => doc(db, COL_DIAS, p.fecha));
      const snaps = [];
      for (const r of refs) snaps.push(await tx.get(r));
      snaps.forEach((s, i) => {
        const v = s.exists() ? Number(s.data().version) || 0 : 0;
        if (v !== aplic[i].versionAntes || s.exists() !== aplic[i].existiaDoc) {
          throw Object.assign(new Error(`El ${D.fechaLarga(aplic[i].fecha)} fue modificado por otra persona mientras revisabas. No se guardó nada: revisá de nuevo.`), { code: 'version' });
        }
      });
      aplic.forEach((p, i) => {
        const docNuevo = D.docDesdeEstado(p.fecha, p.despues, {
          boxId: boxId(cfg), version: p.versionAntes + 1, actualizadoEn: serverTimestamp(), actualizadoPor: quien,
          ultimaOperacion: { tipo, histId: histRef.id },
        });
        tx.set(refs[i], docNuevo);
      });
      tx.set(histRef, {
        en: serverTimestamp(), enISO: new Date().toISOString(), por: quien, tipo, etiqueta: etiqueta || D.TIPOS_OP[tipo]?.titulo || tipo,
        motivo: motivo || '', nota: nota || '', masiva: aplic.length > 1, deshacerDe: deshacerDe || null, deshecha: false,
        fechas: aplic.map((p) => p.fecha),
        mesClave: [...new Set(aplic.map((p) => p.fecha.slice(0, 7)))],
        cambios: aplic.map((p) => ({ fecha: p.fecha, antes: D.snapshotEstado(p.antes), despues: D.snapshotEstado(p.despues), versionDespues: p.versionAntes + 1, existiaDoc: p.existiaDoc })),
        resumen: D.resumen(aplic),
      });
      if (deshacerDe) tx.update(doc(db, COL_HIST, deshacerDe), { deshecha: true, deshechaEn: serverTimestamp(), deshechaPor: quien });
    });
    return { histId: histRef.id, fechas: aplic.length };
  };

  // Historial (más reciente primero). Filtros en memoria.
  const leerHistorial = async ({ mes = '' } = {}) => {
    const q = mes ? query(collection(db, COL_HIST), where('mesClave', 'array-contains', mes)) : collection(db, COL_HIST);
    const snap = await getDocs(q);
    const out = []; snap.forEach((d) => out.push({ id: d.id, ...d.data() }));
    return out.sort((a, b) => String(b.enISO || '').localeCompare(String(a.enISO || '')));
  };

  // Deshacer: vuelve cada día al estado anterior si nadie lo tocó después y
  // si no aparecieron turnos/tratamientos que lo impidan.
  const planificarDeshacer = async (hist) => {
    const cambios = Array.isArray(hist.cambios) ? hist.cambios : [];
    if (!cambios.length) return { planes: [], problemas: ['Esta operación no tiene cambios para deshacer.'] };
    const fechas = cambios.map((c) => c.fecha).sort();
    const [dias, depi, box] = await Promise.all([leerRango(fechas[0], fechas[fechas.length - 1]), turnosDepiRango(fechas[0], fechas[fechas.length - 1]), turnosBoxRango(fechas[0], fechas[fechas.length - 1])]);
    const problemas = []; const planes = [];
    for (const c of cambios) {
      const actual = dias.get(c.fecha) || null;
      const vAct = actual ? Number(actual.version) || 0 : 0;
      if (vAct !== c.versionDespues) { problemas.push(`${D.fechaLarga(c.fecha)}: se modificó después; no se puede deshacer automáticamente.`); continue; }
      const antes = D.estadoDia(actual), objetivo = D.estadoDia(c.antes);
      // Lo que vuelve a ser jornada no puede pisar tratamientos; lo que deja de ser jornada no puede tener turnos.
      const nuevaJornada = D.restar(objetivo.franjas, antes.franjas);
      const pisaBox = (box.get(c.fecha) || []).filter((t) => D.solapaAlguno(t, nuevaJornada));
      const pierde = D.restar(antes.franjas, objetivo.franjas);
      const turnosPerdidos = (depi.get(c.fecha) || []).filter((t) => D.solapaAlguno(t, pierde));
      if (pisaBox.length) { problemas.push(`${D.fechaLarga(c.fecha)}: hay ${pisaBox.length} tratamiento(s) en el box que se superponen.`); continue; }
      if (turnosPerdidos.length) { problemas.push(`${D.fechaLarga(c.fecha)}: tiene ${turnosPerdidos.length} turno(s) de depilación nuevos en ese horario.`); continue; }
      planes.push({ fecha: c.fecha, tipo: 'deshacer', antes, despues: objetivo, cambia: true, excluida: false, conflictos: [], avisos: [], versionAntes: vAct, existiaDoc: !!actual, franjasAplicadas: objetivo.franjas });
    }
    return { planes, problemas };
  };

  return {
    leerConfig, escucharConfig, boxId, modeloActivo, leerAsignaciones, leerHorario, leerDia, leerRango, escucharRango, escucharDia,
    turnosDepiDia, turnosDepiRango, turnosBoxRango, excepcionesAnteriores, planificarOperacion, confirmarPlanes, leerHistorial, planificarDeshacer,
    get config() { return _config; },
  };
}

// Presets de horario a partir de la configuración real del establecimiento
// (configuracion/horarioGrilla, mismo formato que js/grilla-tiempo.js).
export const HORARIO_ESTABLECIMIENTO_DEFECTO = [{ desde: '08:00', hasta: '13:30' }, { desde: '14:00', hasta: '21:00' }];
export function presetsDelDia(horarioCfg, dow) {
  const dias = horarioCfg && horarioCfg.dias;
  const lista = dias && Array.isArray(dias[String(dow)]) ? dias[String(dow)] : HORARIO_ESTABLECIMIENTO_DEFECTO;
  // Redondea a la grilla de 30 min de depilación (hacia adentro).
  const franjas = D.normalizar(lista).map((x) => ({ ini: Math.ceil(x.ini / 30) * 30, fin: Math.floor(x.fin / 30) * 30 })).filter((x) => x.fin > x.ini);
  const manana = franjas.filter((x) => x.ini < 14 * 60).map((x) => ({ ini: x.ini, fin: Math.min(x.fin, 14 * 60) }));
  const tarde = franjas.filter((x) => x.fin > 14 * 60).map((x) => ({ ini: Math.max(x.ini, 14 * 60), fin: x.fin }));
  return { completa: D.aTexto(franjas), manana: D.aTexto(manana), tarde: D.aTexto(tarde), cerrado: !franjas.length };
}
