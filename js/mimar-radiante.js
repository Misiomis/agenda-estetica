// Mimar Radiante — agenda aparte del panel (una sola columna, 08:00 a 21:00
// cada 30 minutos). NO se mezcla con las reservas de los boxes: se guarda en
// su propia colección privada "turnosMimarRadiante" (solo admin, ver
// firestore.rules), así que no aparece en la Grilla central, la Agenda, la
// Ficha 360, los recordatorios ni en "pacientes activos".
//
// Cada turno tiene acciones directas: confirmar por WhatsApp (y marcar que
// confirmó), enviar recomendaciones (antes / después), mover (arrastrando en
// la compu o con «Mover» + tocar el horario nuevo en el celular, también a
// otro día), nota rápida y eliminar. Muestra la última sesión de drenaje de
// la paciente (de la agenda de boxes) y su última sesión de Radiante.

import { construirRecomendacion } from './recomendaciones-post-sesion.js';

// Las funciones de Firestore las pasa el panel (fb) — así el módulo no
// carga Firebase por su cuenta.

const COLECCION = 'turnosMimarRadiante';
export const INICIO_MIN = 8 * 60;
export const FIN_MIN = 21 * 60;
export const PASO = 30;
export const DURACIONES = [30, 60, 90, 120];
const ETIQ_DUR = { 30: '30 min', 60: '1 h', 90: '1 h 30 min', 120: '2 h' };

// Servicios de bronceado: se toman de «Servicios» del panel (nombre con
// bronceado / radiante / tan). Si no hay ninguno cargado, estos dos.
export const SERVICIOS_DEFECTO = [
  { id: 'full', nombre: 'Bronceado Full Body', duracion: 60, detalle: 'Cuerpo completo' },
  { id: 'zonas', nombre: 'Bronceado Zonas visibles', duracion: 30, detalle: 'Rostro, escote, brazos y piernas' },
];
export function serviciosDeBronceado(docs) {
  const out = (docs || []).filter((x) => x && x.nombre && x.activo !== false && /bronce|radiante|\btan\b|autobronc/i.test(x.nombre))
    .map((x) => ({ id: x.id, nombre: String(x.nombre).trim(), duracion: DURACIONES.includes(Number(x.duracion)) ? Number(x.duracion) : (/zona|visible|rostro|facial/i.test(x.nombre) ? 30 : 60),
      detalle: /zona|visible/i.test(x.nombre) ? 'Solo zonas visibles' : /full|complet|cuerpo/i.test(x.nombre) ? 'Cuerpo completo' : '' }));
  out.sort((a, b) => b.duracion - a.duracion || a.nombre.localeCompare(b.nombre));
  return out.length ? out : SERVICIOS_DEFECTO;
}

export const aMin = (h) => { const [a, b] = String(h || '0:0').split(':').map(Number); return a * 60 + (b || 0); };
export const aHora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const horarios = () => { const out = []; for (let m = INICIO_MIN; m < FIN_MIN; m += PASO) out.push(aHora(m)); return out; };

// ¿El turno nuevo se pisa con alguno del día? (excluye el que se edita)
export function seSuperpone(turnos, hora, dur, excluirId) {
  const i = aMin(hora), f = i + Number(dur);
  return turnos.find((t) => t.id !== excluirId && i < aMin(t.hora) + Number(t.duracionMinutos || 30) && aMin(t.hora) < f) || null;
}

export function validarTurno(t, turnos, excluirId) {
  if (!String(t.nombre || '').trim()) return 'Escribí el nombre de la paciente.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.fecha || '')) return 'Fecha inválida.';
  const i = aMin(t.hora);
  if (i < INICIO_MIN || i >= FIN_MIN || (i - INICIO_MIN) % PASO) return 'Elegí un horario de la grilla.';
  if (!DURACIONES.includes(Number(t.duracionMinutos))) return 'Elegí la duración.';
  if (i + Number(t.duracionMinutos) > FIN_MIN) return 'El turno termina después de las 21:00.';
  const otro = seSuperpone(turnos, t.hora, t.duracionMinutos, excluirId);
  if (otro) return `Se superpone con ${otro.nombre} (${otro.hora}).`;
  return null;
}

export function mensajeConfirmacion(t, fechaLarga) {
  const pila = String(t.nombre || '').trim().split(/\s+/)[0] || '';
  return `¡Hola${pila ? ', ' + pila : ''}! ☀️ Te esperamos el ${fechaLarga} a las ${t.hora} hs en Espacio MimarT · *Mimar Radiante*${t.tratamiento ? ' para tu ' + t.tratamiento : ''}.\n\n🧤 Un día o dos antes, pasá el *guante exfoliante* por todo el cuerpo. Ese día vení con la piel limpia, sin cremas ni perfumes.

¿Nos confirmás tu asistencia? 💛\nSi necesitás reprogramar, avisanos por este medio. ¡Gracias!`;
}

// Días entre dos fechas ISO (b - a).
export const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export function textoHace(fechaISO, hoy) {
  const d = diasEntre(fechaISO, hoy);
  if (d <= 0) return 'hoy';
  if (d === 1) return 'ayer';
  if (d < 14) return `hace ${d} días`;
  if (d < 60) return `hace ${Math.round(d / 7)} semanas`;
  return `hace ${Math.round(d / 30)} meses`;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fechaLarga = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fechaCorta = (iso) => { const [y, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${y.slice(2)}` : '—'; };
const conMayus = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Dorado Mimar Radiante: evolución de #C49A45 (champagne → oro → bronce).
const CSS = `
.mr-wrap{--g50:#FCF8EF;--g100:#F7EDD6;--g200:#EEDDB3;--g300:#E2C47F;--g400:#D4AF5F;--g500:#C49A45;--g600:#A9812F;--g700:#86641F;--g800:#5E4514;--g900:#3B2B0C;
  --oro:linear-gradient(135deg,#F3DFA6 0%,#D9B866 28%,#C49A45 55%,#A07A2C 82%,#C9A24E 100%);max-width:980px;color:var(--g900)}
.mr-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:14px;padding:14px 16px;border-radius:18px;background:linear-gradient(135deg,#fffdf8,#fbf3e1);border:1px solid var(--g200);box-shadow:0 1px 0 #fff inset,0 10px 30px -18px rgba(134,100,31,.45)}
.mr-marca{display:flex;align-items:center;gap:12px}
.mr-marca b{font-family:'Cormorant Garamond','Playfair Display',Georgia,serif;font-style:italic;font-size:30px;font-weight:600;line-height:1;background:var(--oro);-webkit-background-clip:text;background-clip:text;color:transparent}
.mr-marca small{display:block;font-size:10.5px;letter-spacing:.26em;color:var(--g600);font-weight:800;margin-top:4px}
.mr-sol{width:42px;height:42px;border-radius:50%;background:radial-gradient(circle at 32% 30%,#FFF6D8 0%,#F0D58C 30%,#C49A45 70%,#8E6A24 100%);box-shadow:0 0 0 4px rgba(196,154,69,.16),0 0 22px rgba(212,175,95,.55)}
.mr-nav{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap}
.mr-nav .mr-fecha{font-weight:800;min-width:200px;text-align:center;color:var(--g800);font-size:15px}
.mr-nav button,.mr-nav input{min-height:40px;border:1px solid var(--g200);border-radius:12px;background:#fff;color:var(--g800);font:700 13px inherit;padding:8px 14px;cursor:pointer}
.mr-nav button:hover{border-color:var(--g400);background:var(--g50)}
.mr-kpis{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.mr-kpi{display:flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;background:#fff;border:1px solid var(--g200);font-size:12.5px;font-weight:700;color:var(--g800)}
.mr-kpi b{font-size:14px;color:var(--g700)}
.mr-aviso{background:#fff4e5;border:1px solid #f0c27a;color:#7a4b12;border-radius:12px;padding:12px 14px;font-size:13px;line-height:1.5;margin-bottom:12px}
.mr-aviso code{background:#fff;border:1px solid #f0d9b0;border-radius:6px;padding:1px 5px;font-size:12px}
.mr-mover{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--oro);color:#2e2108;border-radius:14px;padding:10px 14px;margin-bottom:12px;font-weight:700;font-size:13.5px;box-shadow:0 8px 24px -12px rgba(134,100,31,.7)}
.mr-mover button{margin-left:auto;border:0;border-radius:10px;background:rgba(255,255,255,.85);color:var(--g900);font:800 13px inherit;padding:8px 12px;cursor:pointer}
.mr-grid{border-radius:18px;overflow:hidden;background:#fff;border:1px solid var(--g200);box-shadow:0 18px 40px -28px rgba(94,69,20,.45)}
.mr-tabla{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px}
.mr-tabla td,.mr-tabla th{border-bottom:1px solid #F1E7D2}
.mr-tabla thead th{background:var(--oro);color:#2e2108;padding:11px 12px;font-weight:800;letter-spacing:.06em;font-size:12px;text-transform:uppercase;border:0}
.mr-tabla .mr-h{width:76px;text-align:center;font-weight:800;color:var(--g700);background:var(--g50);font-variant-numeric:tabular-nums;border-right:1px solid #F1E7D2}
.mr-libre{height:44px;padding:0}
.mr-libre button{width:100%;height:100%;min-height:44px;border:0;background:transparent;color:transparent;cursor:pointer;font:700 12px inherit;transition:background .15s}
.mr-libre button:hover,.mr-libre button:focus-visible{background:rgba(196,154,69,.10);color:var(--g600);outline:none}
.mr-libre.mr-drop button,.mr-moviendo .mr-libre button{background:repeating-linear-gradient(135deg,rgba(196,154,69,.10) 0 8px,rgba(196,154,69,.04) 8px 16px);color:var(--g700)}
.mr-libre.mr-drop button{outline:2px dashed var(--g500);outline-offset:-4px}
.mr-turno{padding:5px 8px;vertical-align:top}
.mr-card{position:relative;height:100%;min-height:40px;border-radius:14px;padding:10px 12px 10px 16px;background:linear-gradient(135deg,#FFFDF7 0%,#FBF1DA 100%);border:1px solid var(--g200);box-shadow:0 1px 0 #fff inset,0 6px 18px -10px rgba(134,100,31,.55);color:var(--g900);cursor:grab;box-sizing:border-box}
.mr-card::before{content:'';position:absolute;left:0;top:8px;bottom:8px;width:5px;border-radius:0 6px 6px 0;background:var(--oro)}
.mr-card.ok{background:linear-gradient(135deg,#FFFEFA 0%,#F4EBD3 100%)}
.mr-card.arrastrando{opacity:.45}
.mr-card .mr-top{display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap}
.mr-card .mr-nom{font-weight:800;font-size:14.5px;letter-spacing:.01em;background:none;border:0;padding:0;color:var(--g900);cursor:pointer;text-align:left;font-family:inherit}
.mr-card .mr-nom:hover{text-decoration:underline;text-decoration-color:var(--g400)}
.mr-card .mr-hs{font-size:12px;font-weight:700;color:var(--g700);font-variant-numeric:tabular-nums}
.mr-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.02em;white-space:nowrap}
.mr-chip.oro{background:var(--g100);color:var(--g800);border:1px solid var(--g200)}
.mr-chip.verde{background:#E6F4EA;color:#1E6B3A;border:1px solid #BFE3CB}
.mr-chip.gris{background:#F3F1EC;color:#6B6557;border:1px solid #E4DFD3}
.mr-chips{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.mr-info{display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:6px;font-size:12px;color:var(--g800)}
.mr-info span{display:inline-flex;align-items:center;gap:4px}
.mr-nota{margin-top:6px;font-size:12.5px;line-height:1.4;color:#4A3A1C;background:rgba(255,255,255,.7);border:1px dashed var(--g300);border-radius:10px;padding:6px 9px;white-space:pre-wrap}
.mr-bar{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.mr-bar button,.mr-bar a{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:5px 10px;border-radius:10px;border:1px solid var(--g200);background:#fff;color:var(--g800);font:700 12px inherit;cursor:pointer;text-decoration:none;transition:all .15s}
.mr-bar button:hover,.mr-bar a:hover{border-color:var(--g500);background:var(--g50);color:var(--g900)}
.mr-bar .wa{background:#25D366;border-color:#25D366;color:#fff}
.mr-bar .wa:hover{background:#1EBE5A;color:#fff}
.mr-bar .del{color:#A8433A;border-color:rgba(168,67,58,.3)}
.mr-bar .del:hover{background:#FBEDEB;color:#8E2F26;border-color:#A8433A}
.mr-ov{position:fixed;inset:0;z-index:10050;background:rgba(40,28,8,.5);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(2px)}
.mr-modal{background:#fff;border-radius:20px;width:min(460px,100%);max-height:92vh;overflow:auto;padding:0 0 18px;box-shadow:0 30px 70px rgba(30,20,5,.35);border:1px solid var(--g200,#EEDDB3)}
.mr-modal .mr-mh{background:linear-gradient(135deg,#F3DFA6 0%,#D9B866 30%,#C49A45 60%,#A07A2C 100%);padding:16px 18px;margin-bottom:14px}
.mr-modal h3{margin:0;font-size:18px;color:#2e2108}
.mr-modal p.mr-sub{margin:3px 0 0;font-size:13px;color:#3B2B0C;opacity:.85}
.mr-modal .mr-mb{padding:0 18px}
.mr-modal label{display:block;font-size:12.5px;font-weight:700;margin:0 0 4px;color:#5E4514}
.mr-modal input,.mr-modal select,.mr-modal textarea{width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border:1.5px solid #EEDDB3;border-radius:12px;font:15px inherit;margin-bottom:10px;background:#fff;color:#2b1d12}
.mr-modal input:focus,.mr-modal select:focus,.mr-modal textarea:focus{outline:none;border-color:#C49A45;box-shadow:0 0 0 3px rgba(196,154,69,.18)}
.mr-modal textarea{min-height:80px;resize:vertical}
.mr-fila2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.mr-ov{--g50:#FCF8EF;--g100:#F7EDD6;--g200:#EEDDB3;--g300:#E2C47F;--g400:#D4AF5F;--g500:#C49A45;--g600:#A9812F;--g700:#86641F;--g800:#5E4514;--g900:#3B2B0C}
.mr-servs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px}
.mr-serv{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;padding:10px 12px;border-radius:12px;border:1px solid var(--g200);background:#fffdf8;color:var(--g900);cursor:pointer;font:inherit;transition:border-color .15s,box-shadow .15s,background .15s}
.mr-serv b{font-size:.9rem}
.mr-serv span{font-size:.75rem;color:var(--g700)}
.mr-serv:hover{border-color:var(--g400)}
.mr-serv.on{background:linear-gradient(135deg,#FFF8E6,#F6E7BE);border-color:var(--g500);box-shadow:0 0 0 2px rgba(196,154,69,.28)}
.mr-serv:focus-visible{outline:2px solid var(--g600);outline-offset:2px}
@media (max-width:420px){.mr-servs{grid-template-columns:1fr}}
.mr-err{color:#a8433a;font-size:13px;font-weight:600;min-height:18px;margin:0 0 8px}
.mr-acc{display:flex;gap:8px;flex-wrap:wrap}
.mr-acc button,.mr-acc a{flex:1 1 120px;min-height:46px;border-radius:12px;font:800 14px inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:10px 12px;gap:6px}
.mr-ok{background:linear-gradient(135deg,#D9B866,#C49A45 50%,#A07A2C);color:#fff;border:0;text-shadow:0 1px 1px rgba(60,40,5,.35);box-shadow:0 8px 20px -10px rgba(134,100,31,.8)}
.mr-ok:hover{filter:brightness(1.05)}
.mr-sec{background:#fff;color:#5E4514;border:1.5px solid #EEDDB3}
.mr-wa{background:#25d366;color:#fff;border:0}
.mr-del{background:#fff;color:#a8433a;border:1.5px solid rgba(168,67,58,.35)}
.mr-opc{display:flex;flex-direction:column;gap:8px}
.mr-turno .mr-card+.mr-card{margin-top:8px}
.mr-opc a{display:block;padding:12px 14px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;color:#fff;text-align:center}
@media (max-width:640px){.mr-nav{margin-left:0;width:100%}.mr-nav .mr-fecha{flex:1;min-width:0}.mr-tabla .mr-h{width:56px}.mr-bar button,.mr-bar a{flex:1 1 auto;justify-content:center}.mr-chips{margin-left:0}}
`;

// Turno de la Grilla que corresponde a Mimar Radiante (servicio de bronceado
// o creado desde acá).
export const esReservaRadiante = (r) => !!r && (!!r.radianteId || /bronce|radiante|\btan\b|autobronc/i.test(String(r.servicio || '')));
// Id del turno de Radiante espejo de una reserva de la Grilla.
export const idRadianteDeReserva = (r) => r.radianteId || 'res_' + r.id;

// grilla (opcional): conexión con la Grilla de boxes. Cada turno de Radiante
// es también una reserva en la Grilla (Box 1) y viceversa:
//   reservasDelDia(fecha) → reservas activas del día
//   estado(reservaId)     → { existe, activa, fecha, hora, ... } | null
//   crear(turno)          → id de la reserva creada en Box 1
//   actualizar(reservaId, cambios) / borrar(reservaId)
export function iniciarMimarRadiante({ fb, contenedor, aviso = (m) => (window.mimarAviso ? window.mimarAviso(m) : console.warn(m)), pacientes = () => [], numeroWhatsApp = (t) => String(t || '').replace(/\D/g, ''), ultimoDrenaje = () => null, grilla = null }) {
  const { db, collection, getDocs, query, where, addDoc, updateDoc, deleteDoc, doc, serverTimestamp, setDoc } = fb;
  if (!document.getElementById('mrCss')) { const st = document.createElement('style'); st.id = 'mrCss'; st.textContent = CSS; document.head.appendChild(st); }
  else document.getElementById('mrCss').textContent = CSS;
  let fecha = hoyAR();
  let turnos = [];
  let sinPermiso = false;
  let moviendo = null; // turno que se está moviendo (modo celular / a otro día)
  const previas = new Map(); // clave paciente → última sesión de Radiante anterior
  let servicios = SERVICIOS_DEFECTO;
  const cargarServicios = (async () => { try { const s = await getDocs(collection(db, 'services')); const d = []; s.forEach((x) => d.push({ id: x.id, ...x.data() })); servicios = serviciosDeBronceado(d); } catch (_) { /* quedan los de defecto */ } })();

  contenedor.innerHTML = `<div class="mr-wrap">
    <div class="mr-head">
      <div class="mr-marca"><span class="mr-sol" aria-hidden="true"></span><div><b>Mimar Radiante</b><small>AGENDA DE BRONCEADO</small></div></div>
      <div class="mr-nav">
        <button data-mr="prev" aria-label="Día anterior">←</button>
        <span class="mr-fecha" id="mrFecha">—</span>
        <button data-mr="next" aria-label="Día siguiente">→</button>
        <button data-mr="hoy">Hoy</button>
        <input type="date" id="mrIrFecha" aria-label="Ir a una fecha">
      </div>
    </div>
    <div id="mrAviso"></div>
    <div id="mrMover"></div>
    <div class="mr-kpis" id="mrRes" aria-live="polite"></div>
    <div class="mr-grid"><table class="mr-tabla"><thead><tr><th class="mr-h">Hora</th><th>✨ Turnos del día</th></tr></thead><tbody id="mrBody"><tr><td colspan="2" style="padding:30px;text-align:center;opacity:.6">Cargando…</td></tr></tbody></table></div>
  </div>`;
  const $ = (id) => contenedor.querySelector('#' + id);

  const avisoPermiso = () => {
    $('mrAviso').innerHTML = sinPermiso ? `<div class="mr-aviso"><b>Falta activar Mimar Radiante en Firebase.</b><br>En la consola de Firebase → Firestore → <b>Reglas</b>, agregá este bloque (está en <code>firestore.rules</code> del proyecto) y tocá <b>Publicar</b>:<br><code>match /${COLECCION}/{id} { allow read, write: if esAdmin(); }</code></div>` : '';
  };
  const esPermiso = (e) => e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));

  const pacienteDe = (t) => {
    const lista = pacientes() || [];
    if (t.dni) { const p = lista.find((x) => String(x.dni || x.id || '') === String(t.dni)); if (p) return p; }
    return lista.find((x) => norm(x.fullName) === norm(t.nombre)) || null;
  };
  const telDe = (t) => { const p = pacienteDe(t); return numeroWhatsApp(t.telefono || (p && (p.phone || p.telefono)) || ''); };
  const clavePac = (t) => (t.dni ? 'dni:' + t.dni : 'nom:' + norm(t.nombre));

  // Última sesión de Radiante ANTERIOR a este día (misma paciente).
  async function cargarPrevias() {
    const pend = turnos.filter((t) => !previas.has(clavePac(t) + '|' + fecha));
    await Promise.all(pend.map(async (t) => {
      const k = clavePac(t) + '|' + fecha;
      try {
        const s = await getDocs(query(collection(db, COLECCION), t.dni ? where('dni', '==', String(t.dni)) : where('nombre', '==', t.nombre)));
        let ult = null;
        s.forEach((d) => { const x = d.data(); if (x.fecha < fecha && (!ult || x.fecha > ult.fecha)) ult = x; });
        previas.set(k, ult);
      } catch (_) { previas.set(k, null); }
    }));
  }

  // Une los dos lugares. La Grilla manda en fecha, hora y cancelación:
  // • reserva de bronceado sin turno acá → se crea el turno (mismo id siempre).
  // • turno acá cuya reserva se movió o se canceló → se actualiza o se quita.
  // • turno acá sin reserva (de antes de unir, de hoy en adelante) → se crea en Box 1.
  // Si algo falla, la agenda se sigue viendo igual.
  async function sincronizarConGrilla() {
    if (!grilla || !setDoc) return;
    try {
      const delDia = (await grilla.reservasDelDia(fecha)).filter(esReservaRadiante);
      const vistas = new Set();
      for (const r of delDia) {
        const id = idRadianteDeReserva(r);
        vistas.add(r.id);
        const espejo = {
          fecha: r.fecha, hora: String(r.hora || '').slice(0, 5), duracionMinutos: Number(r.duracionMinutos) > 0 ? Number(r.duracionMinutos) : 30,
          nombre: String(r.nombre || r.cliente || r.clienteNombre || '').trim() || 'Sin nombre', reservaId: r.id,
          ...(r.dni ? { dni: String(r.dni) } : {}), ...((r.telefono || r.phone) ? { telefono: String(r.telefono || r.phone) } : {}),
        };
        const t = turnos.find((x) => x.id === id || x.reservaId === r.id);
        if (!t) {
          const nuevo = { ...espejo, tratamiento: r.servicio || '', origen: 'grilla' };
          await setDoc(doc(db, COLECCION, id), { ...nuevo, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true });
          turnos.push({ id, ...nuevo });
        } else {
          const cambios = {};
          for (const k of ['fecha', 'hora', 'duracionMinutos', 'nombre', 'reservaId']) if (espejo[k] !== t[k]) cambios[k] = espejo[k];
          if (Object.keys(cambios).length) { await updateDoc(doc(db, COLECCION, t.id), { ...cambios, updatedAt: serverTimestamp() }); Object.assign(t, cambios); }
        }
      }
      for (const t of [...turnos]) {
        if (t.reservaId) {
          if (vistas.has(t.reservaId)) continue;
          const r = await grilla.estado(t.reservaId);
          if (!r || !r.existe || !r.activa) {
            await deleteDoc(doc(db, COLECCION, t.id));
            turnos = turnos.filter((x) => x !== t);
          } else if (r.fecha && r.fecha !== fecha) {
            await updateDoc(doc(db, COLECCION, t.id), { fecha: r.fecha, hora: String(r.hora || t.hora).slice(0, 5), updatedAt: serverTimestamp() });
            turnos = turnos.filter((x) => x !== t);
          }
        } else if (t.fecha >= hoyAR()) {
          const reservaId = await grilla.crear(t);
          if (reservaId) { await updateDoc(doc(db, COLECCION, t.id), { reservaId }); t.reservaId = reservaId; }
        }
      }
    } catch (e) { console.warn('Mimar Radiante ↔ Grilla:', e); }
  }

  async function cargar() {
    try {
      const s = await getDocs(query(collection(db, COLECCION), where('fecha', '==', fecha)));
      turnos = []; s.forEach((d) => turnos.push({ id: d.id, ...d.data() }));
      sinPermiso = false;
      await sincronizarConGrilla();
      turnos.sort((a, b) => aMin(a.hora) - aMin(b.hora));
    } catch (e) {
      console.error('Mimar Radiante:', e);
      turnos = [];
      sinPermiso = esPermiso(e);
      if (!sinPermiso) aviso('No se pudieron cargar los turnos de Mimar Radiante');
    }
    avisoPermiso();
    pintar();
    if (turnos.length) { await cargarPrevias(); pintar(); }
  }

  function cardHtml(t, fin) {
    const tel = telDe(t);
    const dren = ultimoDrenaje({ dni: t.dni || (pacienteDe(t) || {}).dni || '', nombre: t.nombre, antesDe: fecha });
    const prev = previas.get(clavePac(t) + '|' + fecha);
    const conf = t.confirmado ? '<span class="mr-chip verde">✓ Confirmó</span>' : t.confirmacionEnviada ? '<span class="mr-chip oro">⏳ Confirmación enviada</span>' : '<span class="mr-chip gris">Sin confirmar</span>';
    return `<div class="mr-card${t.confirmado ? ' ok' : ''}" draggable="true" data-id="${esc(t.id)}">
      <div class="mr-top"><div><button type="button" class="mr-nom" data-editar="${esc(t.id)}" title="Editar turno">${esc(t.nombre)}</button><div class="mr-hs">${esc(t.hora)} – ${fin} · ${ETIQ_DUR[t.duracionMinutos] || t.duracionMinutos + ' min'}</div></div>
        <div class="mr-chips">${t.tratamiento ? `<span class="mr-chip oro">${esc(t.tratamiento)}</span>` : ''}${conf}${t.recomendacionesEnviadas ? '<span class="mr-chip verde">✓ Recomendaciones</span>' : ''}</div></div>
      <div class="mr-info">
        <span title="Última sesión de drenaje en la agenda de boxes">💧 Drenaje: <b>${dren ? `${fechaCorta(dren.fecha)} (${textoHace(dren.fecha, fecha)})` : 'sin registro'}</b></span>
        <span title="Sesión anterior de Mimar Radiante">☀️ Radiante anterior: <b>${prev ? `${fechaCorta(prev.fecha)} (${textoHace(prev.fecha, fecha)})` : previas.has(clavePac(t) + '|' + fecha) ? 'primera vez' : '…'}</b></span>
        ${tel ? '' : '<span style="color:#A8433A">⚠️ Sin WhatsApp</span>'}
      </div>
      ${t.nota ? `<div class="mr-nota">📝 ${esc(t.nota)}</div>` : ''}
      <div class="mr-bar">
        ${tel ? `<button type="button" class="wa" data-acc="confirmar" data-id="${esc(t.id)}">💬 Confirmar</button>` : ''}
        ${tel && t.confirmacionEnviada && !t.confirmado ? `<button type="button" data-acc="confirmo" data-id="${esc(t.id)}">✓ Confirmó</button>` : ''}
        ${tel ? `<button type="button" data-acc="recos" data-id="${esc(t.id)}">📋 Recomendaciones</button>` : ''}
        <button type="button" data-acc="mover" data-id="${esc(t.id)}">⇅ Mover</button>
        <button type="button" data-acc="nota" data-id="${esc(t.id)}">📝 Nota</button>
        <button type="button" data-editar="${esc(t.id)}">✏️ Editar</button>
        <button type="button" class="del" data-acc="borrar" data-id="${esc(t.id)}">🗑 Eliminar</button>
      </div></div>`;
  }

  function pintar() {
    $('mrFecha').textContent = conMayus(fechaLarga(fecha)) + (fecha === hoyAR() ? ' · hoy' : '');
    $('mrIrFecha').value = fecha;
    const min = turnos.reduce((s, t) => s + Number(t.duracionMinutos || 30), 0);
    const conf = turnos.filter((t) => t.confirmado).length;
    $('mrRes').innerHTML = turnos.length
      ? `<span class="mr-kpi">☀️ <b>${turnos.length}</b> turno${turnos.length === 1 ? '' : 's'}</span><span class="mr-kpi">⏱ <b>${Math.floor(min / 60)} h${min % 60 ? ' ' + (min % 60) + ' min' : ''}</b> agendadas</span><span class="mr-kpi">✓ <b>${conf}/${turnos.length}</b> confirmaron</span>`
      : '<span class="mr-kpi">Sin turnos este día · tocá un horario para agendar</span>';
    $('mrMover').innerHTML = moviendo ? `<div class="mr-mover">⇅ Moviendo a <b>${esc(moviendo.nombre)}</b> (${esc(moviendo.fecha === fecha ? moviendo.hora : fechaCorta(moviendo.fecha) + ' ' + moviendo.hora)}). Tocá el horario nuevo — podés cambiar de día con las flechas. <button type="button" data-mr="cancelar-mover">Cancelar</button></div>` : '';
    contenedor.querySelector('.mr-wrap').classList.toggle('mr-moviendo', !!moviendo);
    // Grupos por franja de 30 min. Los turnos que vienen de la Grilla pueden
    // empezar a cualquier hora (09:05) o pisarse: van en la franja que los
    // contiene y, si se superponen, comparten la misma celda (nunca se pierden).
    const grupos = new Map();
    let abierto = null;
    for (const t of [...turnos].sort((a, b) => aMin(a.hora) - aMin(b.hora))) {
      const ini = Math.min(Math.max(aMin(t.hora), INICIO_MIN), FIN_MIN - PASO);
      const slot = INICIO_MIN + Math.floor((ini - INICIO_MIN) / PASO) * PASO;
      const fin = Math.min(FIN_MIN, Math.max(slot + PASO, Math.ceil((aMin(t.hora) + Number(t.duracionMinutos || 30) - INICIO_MIN) / PASO) * PASO + INICIO_MIN));
      if (abierto && slot < abierto.hasta) { abierto.lista.push(t); abierto.hasta = Math.max(abierto.hasta, fin); }
      else { abierto = { desde: slot, hasta: fin, lista: [t] }; grupos.set(slot, abierto); }
    }
    let ocupadoHasta = 0;
    const filas = horarios().map((h) => {
      const m = aMin(h);
      let celda = '';
      if (m < ocupadoHasta) celda = '';
      else if (grupos.has(m)) {
        const g = grupos.get(m);
        ocupadoHasta = g.hasta;
        celda = `<td class="mr-turno" rowspan="${Math.max(1, (g.hasta - g.desde) / PASO)}">${g.lista.map((t) => cardHtml(t, aHora(aMin(t.hora) + Number(t.duracionMinutos || 30)))).join('')}</td>`;
      } else celda = `<td class="mr-libre" data-slot="${h}"><button type="button" data-nuevo="${h}" aria-label="${moviendo ? 'Mover' : 'Agendar'} a las ${h}">${moviendo ? '⇅ Mover acá · ' : '+ '}${h}</button></td>`;
      return `<tr><th class="mr-h" scope="row">${h}</th>${celda}</tr>`;
    });
    $('mrBody').innerHTML = filas.join('');
  }

  // Mover un turno (a otra hora y/o a otro día). Valida superposición con
  // los turnos del día destino.
  async function moverA(t, nuevaFecha, nuevaHora) {
    let delDia = turnos;
    if (nuevaFecha !== fecha) {
      const s = await getDocs(query(collection(db, COLECCION), where('fecha', '==', nuevaFecha)));
      delDia = []; s.forEach((d) => delDia.push({ id: d.id, ...d.data() }));
    }
    const datos = { ...t, fecha: nuevaFecha, hora: nuevaHora };
    const err = validarTurno(datos, delDia, t.id);
    if (err) { aviso(err); return false; }
    try {
      const cambio = { fecha: nuevaFecha, hora: nuevaHora, updatedAt: serverTimestamp() };
      // Si cambió el horario, la confirmación anterior ya no vale.
      if (t.confirmacionEnviada || t.confirmado) Object.assign(cambio, { confirmacionEnviada: false, confirmado: false });
      await updateDoc(doc(db, COLECCION, t.id), cambio);
      if (grilla && t.reservaId) { try { await grilla.actualizar(t.reservaId, { fecha: nuevaFecha, hora: nuevaHora }); } catch (eG) { console.warn(eG); aviso('Se movió acá, pero no en la Grilla. Revisalo en la Grilla.'); } }
      aviso(`Turno de ${t.nombre} movido a ${nuevaFecha === t.fecha ? '' : fechaCorta(nuevaFecha) + ' '}${nuevaHora} ✓${t.confirmacionEnviada ? ' · reenviá la confirmación' : ''}`);
      moviendo = null;
      await cargar();
      return true;
    } catch (e) { console.error(e); aviso(esPermiso(e) ? 'Falta activar Mimar Radiante en Firebase.' : 'No se pudo mover. Probá de nuevo.'); return false; }
  }

  async function marcar(t, campos, msj) {
    try { await updateDoc(doc(db, COLECCION, t.id), { ...campos, updatedAt: serverTimestamp() }); Object.assign(t, campos); pintar(); if (msj) aviso(msj); }
    catch (e) { console.error(e); aviso('No se pudo guardar. Probá de nuevo.'); }
  }

  function overlay(html) {
    const ov = document.createElement('div');
    ov.className = 'mr-ov';
    ov.innerHTML = `<div class="mr-modal" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(ov);
    const cerrar = () => { ov.remove(); document.removeEventListener('keydown', k); };
    const k = (e) => { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('keydown', k);
    ov.addEventListener('click', (e) => { if (e.target === ov) cerrar(); });
    return { ov, cerrar, q: (id) => ov.querySelector('#' + id) };
  }

  function modalRecos(t) {
    const tel = telDe(t);
    const msgA = encodeURIComponent(construirRecomendacion('radiante_antes', t.nombre));
    const msgD = encodeURIComponent(construirRecomendacion('radiante_despues', t.nombre));
    const { ov, cerrar } = overlay(`<div class="mr-mh"><h3>📋 Recomendaciones</h3><p class="mr-sub">${esc(t.nombre)} · Mimar Radiante</p></div>
      <div class="mr-mb"><div class="mr-opc">
        <a target="_blank" rel="noopener noreferrer" data-reco="antes" href="https://wa.me/${tel}?text=${msgA}" style="background:linear-gradient(135deg,#D9B866,#C49A45 50%,#A07A2C)">☀️ Cuidados previos (antes de la sesión)</a>
        <a target="_blank" rel="noopener noreferrer" data-reco="despues" href="https://wa.me/${tel}?text=${msgD}" style="background:linear-gradient(135deg,#6E8B45,#4E6A2C)">🌿 Cuidados posteriores (después de la sesión)</a>
      </div><div class="mr-acc" style="margin-top:12px"><button type="button" class="mr-sec" data-a="cerrar">Cerrar</button></div></div>`);
    ov.querySelector('[data-a="cerrar"]').onclick = cerrar;
    ov.querySelectorAll('[data-reco]').forEach((a) => a.addEventListener('click', () => {
      marcar(t, { recomendacionesEnviadas: true, recomendacionUltima: a.dataset.reco }, null);
      setTimeout(cerrar, 150);
    }));
  }

  function modalNota(t) {
    const { ov, cerrar, q } = overlay(`<div class="mr-mh"><h3>📝 Nota</h3><p class="mr-sub">${esc(t.nombre)} · ${esc(t.hora)}</p></div>
      <div class="mr-mb"><label for="mrNotaR">Nota del turno</label><textarea id="mrNotaR" placeholder="Ej: viene con la hija, piel sensible, abonó seña…">${esc(t.nota || '')}</textarea>
      <div class="mr-acc"><button type="button" class="mr-sec" data-a="cerrar">Cancelar</button><button type="button" class="mr-ok" data-a="ok">Guardar nota</button></div></div>`);
    ov.querySelector('[data-a="cerrar"]').onclick = cerrar;
    ov.querySelector('[data-a="ok"]').onclick = async () => { await marcar(t, { nota: q('mrNotaR').value.trim() }, 'Nota guardada ✓'); cerrar(); };
    q('mrNotaR').focus();
  }

  async function borrar(t) {
    if (!(await (window.mimarConfirmar ? window.mimarConfirmar({ titulo: '¿Eliminar este turno?', texto: `${t.nombre} · ${t.hora} hs`, si: 'Sí, eliminar', tono: 'peligro' }) : Promise.resolve(false)))) return;
    try {
      if (grilla && t.reservaId) await grilla.borrar(t.reservaId);
      await deleteDoc(doc(db, COLECCION, t.id)); aviso(grilla && t.reservaId ? 'Turno eliminado (también de la Grilla)' : 'Turno eliminado'); await cargar();
    }
    catch (e) { console.error(e); aviso('No se pudo eliminar.'); }
  }

  async function abrirModal(t) {
    const nuevo = !t.id;
    await cargarServicios;
    const sinTrat = !String(t.tratamiento || '').trim();
    let elegido = servicios.find((x) => x.nombre.toLowerCase() === String(t.tratamiento || '').trim().toLowerCase()) || (sinTrat && nuevo ? servicios[0] : null);
    if (elegido && nuevo) t = { ...t, duracionMinutos: elegido.duracion };
    const otroTxt = !elegido && !sinTrat ? t.tratamiento : '';
    const opcServ = servicios.map((x) => `<button type="button" class="mr-serv${elegido && elegido.id === x.id ? ' on' : ''}" data-serv="${esc(x.id)}" aria-pressed="${elegido && elegido.id === x.id}"><b>${esc(x.nombre)}</b><span>${esc(ETIQ_DUR[x.duracion] || x.duracion + ' min')}${x.detalle ? ' · ' + esc(x.detalle) : ''}</span></button>`).join('');
    const opcHora = horarios().map((h) => `<option${h === t.hora ? ' selected' : ''}>${h}</option>`).join('');
    const opcDur = DURACIONES.map((d) => `<option value="${d}"${d === Number(t.duracionMinutos || 60) ? ' selected' : ''}>${ETIQ_DUR[d]}</option>`).join('');
    const lista = (pacientes() || []).filter((p) => p && p.fullName).slice(0, 2000);
    const { ov, cerrar, q } = overlay(`<div class="mr-mh"><h3 id="mrMT">${nuevo ? 'Nuevo turno' : 'Editar turno'} · Mimar Radiante</h3><p class="mr-sub">${esc(conMayus(fechaLarga(t.fecha)))}</p></div>
      <div class="mr-mb">
      <label for="mrNom">Paciente</label>
      <input id="mrNom" list="mrPacs" autocomplete="off" placeholder="Nombre y apellido" value="${esc(t.nombre || '')}">
      <datalist id="mrPacs">${lista.map((p) => `<option value="${esc(p.fullName)}">`).join('')}</datalist>
      <label for="mrTel">WhatsApp</label>
      <input id="mrTel" type="tel" inputmode="tel" placeholder="Opcional" value="${esc(t.telefono || '')}">
      <div class="mr-fila2">
        <div><label for="mrFechaT">Fecha</label><input id="mrFechaT" type="date" value="${esc(t.fecha)}"></div>
        <div><label for="mrHora">Hora</label><select id="mrHora">${opcHora}</select></div>
      </div>
      <div class="mr-fila2">
      </div>
      <label>Servicio</label>
      <div class="mr-servs" role="group" aria-label="Servicio de bronceado">${opcServ}</div>
      <div class="mr-fila2">
        <div><label for="mrDur">Duración</label><select id="mrDur">${opcDur}</select></div>
        <div><label for="mrTrat">Otro servicio</label><input id="mrTrat" placeholder="Opcional" value="${esc(otroTxt)}"></div>
      </div>
      <label for="mrNota">Nota</label>
      <textarea id="mrNota" placeholder="Opcional">${esc(t.nota || '')}</textarea>
      <p class="mr-err" id="mrErr" role="alert"></p>
      <div class="mr-acc">
        <button type="button" class="mr-sec" data-a="cerrar">Cancelar</button>
        <button type="button" class="mr-ok" data-a="guardar">${nuevo ? 'Agendar' : 'Guardar cambios'}</button>
      </div>
      ${nuevo ? '' : '<div class="mr-acc" style="margin-top:8px;"><button type="button" class="mr-del" data-a="borrar">🗑 Eliminar turno</button></div>'}
      </div>`);
    q('mrNom').addEventListener('change', () => {
      const p = lista.find((x) => x.fullName === q('mrNom').value);
      if (p && !q('mrTel').value) q('mrTel').value = p.phone || p.telefono || '';
    });
    ov.querySelectorAll('[data-serv]').forEach((b) => { b.onclick = () => {
      elegido = servicios.find((x) => x.id === b.dataset.serv) || null;
      ov.querySelectorAll('[data-serv]').forEach((o) => { const on = o === b; o.classList.toggle('on', on); o.setAttribute('aria-pressed', String(on)); });
      if (elegido) { q('mrDur').value = String(elegido.duracion); q('mrTrat').value = ''; }
    }; });
    q('mrTrat').addEventListener('input', () => { if (q('mrTrat').value.trim()) { elegido = null; ov.querySelectorAll('[data-serv]').forEach((o) => { o.classList.remove('on'); o.setAttribute('aria-pressed', 'false'); }); } });
    ov.querySelector('[data-a="cerrar"]').onclick = cerrar;
    ov.querySelector('[data-a="guardar"]').onclick = async (ev) => {
      const btn = ev.currentTarget;
      const datos = {
        fecha: q('mrFechaT').value || t.fecha,
        hora: q('mrHora').value,
        duracionMinutos: Number(q('mrDur').value),
        nombre: q('mrNom').value.trim().replace(/\s+/g, ' '),
        telefono: q('mrTel').value.trim(),
        tratamiento: q('mrTrat').value.trim() || (elegido ? elegido.nombre : ''),
        nota: q('mrNota').value.trim(),
      };
      let delDia = turnos;
      if (datos.fecha !== fecha) {
        try { const s = await getDocs(query(collection(db, COLECCION), where('fecha', '==', datos.fecha))); delDia = []; s.forEach((d) => delDia.push({ id: d.id, ...d.data() })); }
        catch (_) { delDia = []; }
      }
      const err = validarTurno(datos, delDia, t.id);
      if (err) { q('mrErr').textContent = err; return; }
      const p = lista.find((x) => x.fullName === datos.nombre);
      if (p && p.dni) datos.dni = String(p.dni);
      if (!nuevo && (datos.fecha !== t.fecha || datos.hora !== t.hora) && (t.confirmacionEnviada || t.confirmado)) Object.assign(datos, { confirmacionEnviada: false, confirmado: false });
      btn.disabled = true;
      try {
        let avisoGrilla = '';
        if (nuevo) {
          const ref = await addDoc(collection(db, COLECCION), { ...datos, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          if (grilla) {
            try { const reservaId = await grilla.crear({ id: ref.id, ...datos }); if (reservaId) { await updateDoc(doc(db, COLECCION, ref.id), { reservaId }); avisoGrilla = ' · también en la Grilla (Box 1)'; } }
            catch (eG) { console.warn(eG); avisoGrilla = ' · no se pudo pasar a la Grilla, se reintenta solo'; }
          }
        } else {
          await updateDoc(doc(db, COLECCION, t.id), { ...datos, updatedAt: serverTimestamp() });
          if (grilla && t.reservaId) {
            try { await grilla.actualizar(t.reservaId, { fecha: datos.fecha, hora: datos.hora, duracionMinutos: datos.duracionMinutos, nombre: datos.nombre, telefono: datos.telefono, servicio: datos.tratamiento, ...(datos.dni ? { dni: datos.dni } : {}) }); }
            catch (eG) { console.warn(eG); avisoGrilla = ' · revisá la Grilla, no se pudo actualizar'; }
          }
        }
        cerrar();
        aviso((nuevo ? 'Turno agendado en Mimar Radiante ✓' : 'Turno actualizado ✓') + avisoGrilla);
        if (datos.fecha !== fecha) fecha = datos.fecha;
        await cargar();
      } catch (e) {
        console.error(e);
        btn.disabled = false;
        if (esPermiso(e)) { sinPermiso = true; avisoPermiso(); q('mrErr').textContent = 'Falta activar Mimar Radiante en Firebase (mirá el aviso arriba de la grilla).'; }
        else q('mrErr').textContent = 'No se pudo guardar. Probá de nuevo.';
      }
    };
    const bBorrar = ov.querySelector('[data-a="borrar"]');
    if (bBorrar) bBorrar.onclick = async () => { cerrar(); await borrar(t); };
    (nuevo ? q('mrNom') : ov.querySelector('[data-a="guardar"]')).focus();
  }

  const turnoPorId = (id) => turnos.find((x) => x.id === id);
  contenedor.addEventListener('click', (e) => {
    const b = e.target.closest('button, [data-mr]');
    if (!b) return;
    const a = b.getAttribute('data-mr');
    if (a === 'prev') { fecha = sumarDias(fecha, -1); cargar(); return; }
    if (a === 'next') { fecha = sumarDias(fecha, 1); cargar(); return; }
    if (a === 'hoy') { fecha = hoyAR(); cargar(); return; }
    if (a === 'cancelar-mover') { moviendo = null; pintar(); return; }
    if (b.dataset.nuevo) {
      if (moviendo) { moverA(moviendo, fecha, b.dataset.nuevo); return; }
      abrirModal({ fecha, hora: b.dataset.nuevo, duracionMinutos: 60 }); return;
    }
    if (b.dataset.editar) { const t = turnoPorId(b.dataset.editar); if (t) abrirModal(t); return; }
    const t = b.dataset.id ? turnoPorId(b.dataset.id) : null;
    if (!t) return;
    const acc = b.dataset.acc;
    if (acc === 'confirmar') {
      const url = `https://wa.me/${telDe(t)}?text=${encodeURIComponent(mensajeConfirmacion(t, fechaLarga(t.fecha)))}`;
      window.open(url, '_blank', 'noopener');
      if (!t.confirmacionEnviada) marcar(t, { confirmacionEnviada: true }, null);
    }
    if (acc === 'confirmo') marcar(t, { confirmado: true }, `${t.nombre} confirmó ✓`);
    if (acc === 'recos') modalRecos(t);
    if (acc === 'nota') modalNota(t);
    if (acc === 'borrar') borrar(t);
    if (acc === 'mover') { moviendo = { ...t }; pintar(); contenedor.querySelector('.mr-mover')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  });
  // Arrastrar y soltar (compu): se suelta sobre un horario libre.
  contenedor.addEventListener('dragstart', (e) => {
    const c = e.target.closest && e.target.closest('.mr-card'); if (!c) return;
    e.dataTransfer.setData('text/plain', c.dataset.id); e.dataTransfer.effectAllowed = 'move';
    c.classList.add('arrastrando');
  });
  contenedor.addEventListener('dragend', (e) => { const c = e.target.closest && e.target.closest('.mr-card'); if (c) c.classList.remove('arrastrando'); contenedor.querySelectorAll('.mr-drop').forEach((x) => x.classList.remove('mr-drop')); });
  contenedor.addEventListener('dragover', (e) => { const s = e.target.closest && e.target.closest('[data-slot]'); if (!s) return; e.preventDefault(); contenedor.querySelectorAll('.mr-drop').forEach((x) => x !== s && x.classList.remove('mr-drop')); s.classList.add('mr-drop'); });
  contenedor.addEventListener('drop', (e) => {
    const s = e.target.closest && e.target.closest('[data-slot]'); if (!s) return;
    e.preventDefault(); s.classList.remove('mr-drop');
    const t = turnoPorId(e.dataTransfer.getData('text/plain'));
    if (t && s.dataset.slot !== t.hora) moverA(t, fecha, s.dataset.slot);
  });
  $('mrIrFecha').addEventListener('change', (e) => { if (e.target.value) { fecha = e.target.value; cargar(); } });

  return { abrir: cargar };
}
