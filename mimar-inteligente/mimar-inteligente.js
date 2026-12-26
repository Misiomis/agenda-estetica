// Mimar T Inteligente 2.0 — asistente de recepción de Espacio Mimar T.
// Pantallas: Inicio (Ahora, Próxima llegada, ¿Qué tengo que resolver?),
// Agenda (Preparar mi día + línea de tiempo), Pendientes, Kits y Más
// (Relevo, Cierre de jornada, Estadísticas, Notificaciones y ajustes).
//
// Reglas de estabilidad: una sola suscripción por fuente (con número de
// generación para descartar respuestas viejas), la pantalla solo se
// redibuja cuando cambian los datos (el reloj actualiza textos sueltos),
// cada ventana de detalle tiene su propio «token» para que nada de una
// paciente aparezca en otra, y los borradores se guardan en el dispositivo.
import {
  db, auth, collection, query, where, onSnapshot, doc, getDoc, getDocs, getDocFromServer,
  setDoc, updateDoc, addDoc, deleteDoc, serverTimestamp, writeBatch, runTransaction, arrayUnion, Timestamp,
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from "./firebase-web.js";
import {
  ZONA_HORARIA, fechaISOEnZona, sumarDiasISO, normalizarTelefonoWA, validarYNormalizarTelefonoAR, formatearARS,
  TIPO_MENSAJE_AVISO_DUENA, idAvisoDuena, docIdVersionadoParaAviso, construirTextoAvisoDuenaKit, estadoContacto,
} from "./mimar-inteligente-logic.js";
import * as M from "./motor.js";
import { registrarContactoPreparado, registrarContactoEstado, registrarContactoManual } from "./contact-tracking.js";
import { verificarActualizacion } from "./update-check.js";
import { esc, $, $$, ic, icWA, setHTML, invalidar, modal, confirmar, elegir, banda, toast, local, idSeguro, hayModal, cerrarModalArriba, cerrarTodos, modalArriba } from "./ui.js";

const VERSION_WEB = "2.0";
const ADMIN_EMAILS = ["espaciomimart36@gmail.com"];
const esAdminToken = (t) => t?.claims?.admin === true || ADMIN_EMAILS.includes(String(t?.claims?.email || "").toLowerCase());
const nativo = !!(window.Capacitor?.isNativePlatform?.());
const P = () => window.Capacitor?.Plugins || {};
const VENTANA_ATRAS = 7;

// ── Estado ──────────────────────────────────────────────────────────────
const S = {
  uid: null, email: null, gen: 0,
  operadora: local.leer("mi.operadora", null),
  vista: "inicio", scroll: {},
  hoy: fechaISOEnZona(), ahora: Date.now(),
  raw: { reservas: new Map(), consultas: new Map(), reservasDepi: new Map(), pedidosKit: new Map() },
  fuentes: {},
  contactos: {}, estadosPend: {}, relevo: [], config: {}, configBoxes: null, horario: null, cristina: {},
  clientes: new Map(),
  version: 0, unsub: [],
  agendaFecha: null, agendaModo: "box", extra: new Map(),
  filtroPend: "todos", filtroTipo: "todos", filtroKits: "abiertos", kitsCerrados: null,
  relevoFiltro: "abiertas",
  cierre: null, stats: { tipo: "semana", cache: new Map(), estado: null },
  prefs: Object.assign({ kits: true, reservas: true, depi: true, llegadas: true, cambios: true, tareas: true, cierre: true, anticipacion: 15, horaCierre: "20:30", silencioDesde: "22:00", silencioHasta: "07:30" }, local.leer("mi.notif", {})),
  envios: local.leer("mi.envios", []),
};
const FUENTES = { reservas: "Turnos", consultas: "Consultas iniciales", reservasDepi: "Depilación", pedidosKit: "Kits", contactos: "WhatsApp", pendientes: "Pendientes", relevo: "Relevo", config: "Configuración" };
const puedeFinanzas = () => S.operadora !== "Cristina";
const quien = () => S.operadora || (S.email ? S.email.split("@")[0] : "—");

// ── Derivados (memoizados por versión de datos y tramo de 15 s) ─────────
let D = null, Dclave = "";
function derivar() {
  const clave = `${S.version}|${Math.floor(S.ahora / 15000)}|${S.hoy}`;
  if (D && clave === Dclave) return D;
  const ctx = { clientesPorDni: Object.fromEntries([...S.clientes].filter(([, v]) => v)), configBoxes: S.configBoxes };
  const turnos = [];
  for (const col of ["reservas", "consultas", "reservasDepi"]) for (const [id, d] of S.raw[col]) turnos.push(M.turnoDesde(col, id, d, ctx));
  const visitas = M.visitasDe(turnos);
  const man = sumarDiasISO(S.hoy, 1);
  const kits = [...S.raw.pedidosKit].map(([id, d]) => M.kitDesde(id, d, S.ahora, ctx));
  const visitasHoy = visitas.filter((v) => v.fecha === S.hoy || (!v.fecha && !v.valida));
  const visitasManana = visitas.filter((v) => v.fecha === man);
  const visitasAnteriores = visitas.filter((v) => v.fecha && v.fecha < S.hoy && v.fecha >= sumarDiasISO(S.hoy, -VENTANA_ATRAS));
  const turnosHoy = turnos.filter((t) => t.fecha === S.hoy);
  const enviosP = S.envios.map((e) => ({ ...e }));
  const pr = M.prioridades({ hoyISO: S.hoy, ahora: S.ahora, visitasHoy, visitasAnteriores, visitasManana, turnosHoy, kits, enviosPendientes: enviosP, contactos: S.contactos, estadosPend: S.estadosPend, config: S.config });
  D = {
    turnos, visitas, visitasHoy, visitasManana, visitasAnteriores, turnosHoy, kits, prioridades: pr,
    niveles: M.contarNiveles(pr),
    ahoraSec: M.seccionAhora(visitasHoy, S.ahora),
    proxima: M.proximaLlegada(visitas.filter((v) => v.fecha === S.hoy || v.fecha === man), S.ahora),
    porKey: new Map([...visitas.map((v) => [v.key, v]), ...turnos.map((t) => [t.key, t])]),
    kitPorKey: new Map(kits.map((k) => [k.key, k])),
  };
  Dclave = clave;
  return D;
}
const tocar = () => { S.version++; programar(); };

// ── Render programado ───────────────────────────────────────────────────
let pendienteRender = false;
function programar() {
  if (pendienteRender) return;
  pendienteRender = true;
  requestAnimationFrame(() => { pendienteRender = false; render(); });
}
const VISTAS = { inicio: vInicio, agenda: vAgenda, pendientes: vPendientes, kits: vKits, mas: vMas, relevo: vRelevo, cierre: vCierre, stats: vStats, notif: vNotif };
function render() {
  if (!S.uid) return;
  const d = derivar();
  const el = document.getElementById("v-" + S.vista);
  try { setHTML(el, VISTAS[S.vista](d)); } catch (e) { console.error(e); setHTML(el, `<div class="aviso error">No se pudo mostrar esta pantalla (${esc(e.message)}). Probá volver a Inicio.</div>`); }
  renderConexion();
  const urg = d.niveles.urgente;
  const bp = $("#badge-pend"); bp.hidden = !urg; bp.textContent = urg > 99 ? "99+" : String(urg);
  const kitsAb = d.kits.filter((k) => ["nuevo", "revision", "preparacion", "listo"].includes(k.etapa)).length;
  const bk = $("#badge-kits"); bk.hidden = !kitsAb; bk.textContent = String(kitsAb);
  $("#operadora-ini").textContent = S.operadora ? S.operadora[0] : "?";
  renderEnvios();
  tickTextos();
}

// Textos que cambian con el reloj, sin redibujar nada más.
function tickTextos() {
  const ahora = Date.now();
  const p = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA_HORARIA, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).formatToParts(ahora).reduce((a, x) => ((a[x.type] = x.value), a), {});
  $$("[data-reloj]").forEach((el) => { const t = `${p.hour}:${p.minute}<small>${p.second}</small>`; if (el.innerHTML !== t) el.innerHTML = t; });
  $$("[data-hasta]").forEach((el) => {
    const ms = Number(el.dataset.hasta) - ahora;
    const t = ms <= 0 ? (el.dataset.cero || "Ahora") : M.duracionTexto(ms);
    if (el.textContent !== t) el.textContent = t;
  });
  $$("[data-prog]").forEach((el) => {
    const [a, z] = el.dataset.prog.split(",").map(Number);
    const pc = Math.max(0, Math.min(100, ((ahora - a) / (z - a)) * 100));
    el.style.width = pc.toFixed(1) + "%";
  });
  $$("[data-ahora-lt]").forEach((el) => {
    const [ini, fin] = el.dataset.ahoraLt.split(",").map(Number);
    const m = M.minutosDelDia(ahora);
    el.hidden = m < ini || m > fin;
    el.style.left = (((m - ini) / (fin - ini)) * 100).toFixed(2) + "%";
  });
}
function tick() {
  S.ahora = Date.now();
  const hoy = fechaISOEnZona(S.ahora);
  if (hoy !== S.hoy) { // cambio de día a medianoche (hora argentina)
    S.hoy = hoy;
    if (!S.agendaFecha || S.agendaFecha < hoy) S.agendaFecha = hoy;
    S.extra.clear();
    if (S.uid) suscribir();
    return;
  }
  const clave = `${S.version}|${Math.floor(S.ahora / 15000)}|${S.hoy}`;
  if (clave !== Dclave) programar();
  else tickTextos();
}
setInterval(tick, 1000);

// ── Conexión ────────────────────────────────────────────────────────────
function renderConexion() {
  const f = S.fuentes;
  const nucleo = ["reservas", "consultas", "reservasDepi", "pedidosKit"];
  const errores = Object.entries(f).filter(([, x]) => x.estado === "error");
  let estado = "ok", txt = "Al día";
  if (navigator.onLine === false) { estado = "offline"; txt = "Sin conexión"; }
  else if (nucleo.some((k) => !f[k] || f[k].estado === "cargando")) { estado = "cargando"; txt = "Sincronizando"; }
  else if (errores.some(([k]) => nucleo.includes(k))) { estado = "error"; txt = "Datos parciales"; }
  else if (errores.length) { estado = "parcial"; txt = "Parcial"; }
  else if (nucleo.some((k) => f[k]?.cache)) { estado = "cache"; txt = "Verificando"; }
  const b = $("#btn-conexion");
  b.dataset.estado = estado;
  $("#conexion-txt").textContent = txt;
  const av = $("#avisos-fuentes");
  if (errores.length) {
    av.hidden = false;
    const html = `<b>Algunos datos no se pudieron cargar:</b> ${errores.map(([k, x]) => `${esc(FUENTES[k] || k)} (${esc(textoError(x.error))})`).join(" · ")}. Lo demás está al día.`;
    if (av.innerHTML !== html) av.innerHTML = html;
  } else av.hidden = true;
}
const textoError = (e) => (/permission/i.test(e) ? "faltan permisos: pegá las reglas nuevas en Firebase" : /unavailable|network|offline/i.test(e) ? "sin conexión" : e || "error");
function detalleConexion() {
  const filas = Object.entries(FUENTES).map(([k, n]) => {
    const x = S.fuentes[k];
    const e = !x ? ["Sin iniciar", "gris"] : x.estado === "error" ? [textoError(x.error), "rojo"] : x.estado === "cargando" ? ["Cargando…", "ambar"] : x.cache ? ["Datos guardados, verificando", "ambar"] : ["Al día", "verde"];
    return `<div class="fila"><span>${esc(n)}</span><span class="chip t-${e[1]}">${esc(e[0])}</span></div>`;
  }).join("");
  modal({ titulo: "Estado de los datos", eyebrow: "SINCRONIZACIÓN", chica: true, cuerpo: `<div class="filas">${filas}</div><p class="pie">${S.fuentes._ultima ? `Última confirmación del servidor: ${M.horaDeMs(S.fuentes._ultima)}` : "Todavía sin confirmar con el servidor"}<br>${navigator.onLine === false ? "El dispositivo está sin conexión: se muestran los últimos datos guardados." : ""}</p>`, pie: `<button class="btn btn-sec" type="button" data-acc="resuscribir">Volver a conectar</button>` });
}

// ── Suscripciones (una por fuente, con generación) ──────────────────────
function detener() {
  S.gen++;
  S.unsub.forEach((u) => { try { u(); } catch (_) {} });
  S.unsub = [];
}
function fuente(k, estado, extra = {}) { S.fuentes[k] = { ...(S.fuentes[k] || {}), estado, ...extra }; }
function escuchar(k, q, alDato) {
  const g = S.gen;
  fuente(k, "cargando");
  const u = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    if (g !== S.gen) return;
    alDato(snap);
    fuente(k, "ok", { cache: snap.metadata.fromCache, error: null });
    if (!snap.metadata.fromCache) S.fuentes._ultima = Date.now();
    tocar();
  }, (err) => {
    if (g !== S.gen) return;
    console.warn(k, err?.code || err);
    fuente(k, "error", { error: err?.code || err?.message || "error" });
    tocar();
  });
  S.unsub.push(u);
}
function aMapa(mapa, snap) {
  snap.docChanges().forEach((c) => { if (c.type === "removed") mapa.delete(c.doc.id); else mapa.set(c.doc.id, c.doc.data()); });
}
let notifInicial = new Set();
function suscribir() {
  detener();
  const g = S.gen;
  for (const k of Object.keys(S.raw)) S.raw[k].clear();
  S.contactos = {}; S.estadosPend = {}; S.relevo = [];
  notifInicial = new Set(["reservas", "consultas", "reservasDepi", "pedidosKit"]);
  const desde = sumarDiasISO(S.hoy, -VENTANA_ATRAS);
  for (const col of ["reservas", "consultas", "reservasDepi"]) {
    escuchar(col, query(collection(db, col), where("fecha", ">=", desde)), (snap) => {
      avisosEnVivo(col, snap);
      aMapa(S.raw[col], snap);
      pedirClientes();
    });
  }
  escuchar("pedidosKit", query(collection(db, "pedidosKit"), where("estado", "in", ["pendiente", "listo"])), (snap) => { avisosEnVivo("pedidosKit", snap); aMapa(S.raw.pedidosKit, snap); });
  escuchar("contactos", query(collection(db, "contactosWhatsApp"), where("updatedAt", ">=", Timestamp.fromMillis(Date.now() - 21 * M.DIA))), (snap) => {
    snap.docChanges().forEach((c) => { if (c.type === "removed") delete S.contactos[c.doc.id]; else S.contactos[c.doc.id] = c.doc.data(); });
  });
  escuchar("pendientes", query(collection(db, "inteligentePendientes"), where("ms", ">=", Date.now() - 10 * M.DIA)), (snap) => {
    snap.docChanges().forEach((c) => { const d = c.doc.data(); if (c.type === "removed") delete S.estadosPend[d.pid]; else if (d.pid) S.estadosPend[d.pid] = d; });
  });
  escuchar("relevo", query(collection(db, "inteligenteRelevo"), where("creadoMs", ">=", Date.now() - 21 * M.DIA)), (snap) => {
    S.relevo = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.creadoMs || 0) - (a.creadoMs || 0));
  });
  escuchar("config", doc(db, "configuracion", "mimarInteligente"), (snap) => { S.config = snap.exists() ? snap.data() : {}; });
  // Lecturas únicas por sesión (cambian muy poco)
  getDoc(doc(db, "configuracion", "boxesGrilla")).then((s) => { if (g === S.gen) { S.configBoxes = s.exists() ? s.data() : null; tocar(); } }).catch(() => {});
  getDoc(doc(db, "configuracion", "horarioGrilla")).then((s) => { if (g === S.gen) { S.horario = s.exists() ? s.data() : null; tocar(); } }).catch(() => {});
  cargarCristina(g);
}
async function cargarCristina(g) {
  try {
    const fechas = [S.hoy, sumarDiasISO(S.hoy, 1)];
    const snap = await getDocs(query(collection(db, "calendarExceptions"), where("fecha", "in", fechas)));
    if (g !== S.gen) return;
    S.cristina = {};
    snap.forEach((d) => { const x = d.data(); if (x.tipo === "viene_cristina") S.cristina[x.fecha] = { manana: x.manana === true, tarde: x.tarde === true }; });
    tocar();
  } catch (_) { /* aviso informativo: si falla no bloquea nada */ }
}
// Teléfono desde la ficha solo para los turnos que lo necesitan (antes se
// leían todas las fichas en cada inicio de sesión).
let pidiendoClientes = false;
function pedirClientes() {
  if (pidiendoClientes) return;
  const faltan = new Set();
  for (const col of ["reservas", "consultas", "reservasDepi"]) for (const [, d] of S.raw[col]) {
    const dni = String(d.dni || d.clienteDni || "").replace(/\D/g, "");
    if (dni && !String(d.phone || d.telefono || "").trim() && !S.clientes.has(dni) && d.fecha >= S.hoy) faltan.add(dni);
  }
  for (const [, d] of S.raw.pedidosKit) { const dni = String(d.dni || "").replace(/\D/g, ""); if (dni && !String(d.phone || d.telefono || "").trim() && !S.clientes.has(dni)) faltan.add(dni); }
  const lote = [...faltan].slice(0, 25);
  if (!lote.length) return;
  pidiendoClientes = true;
  const g = S.gen;
  Promise.all(lote.map((dni) => getDoc(doc(db, "clients", dni)).then((s) => S.clientes.set(dni, s.exists() ? s.data() : null)).catch(() => S.clientes.set(dni, null))))
    .finally(() => { pidiendoClientes = false; if (g === S.gen) { tocar(); if (faltan.size > lote.length) setTimeout(pedirClientes, 50); } });
}
// Avisos de cambios mientras la app está abierta (nuevas reservas, cambios,
// cancelaciones, kits nuevos), sin repetir lo que ya estaba al abrir.
function avisosEnVivo(col, snap) {
  if (notifInicial.has(col)) { if (!snap.metadata.fromCache) notifInicial.delete(col); return; }
  if (snap.metadata.hasPendingWrites) return;
  const cerca = (d) => d && (d.fecha === S.hoy || d.fecha === sumarDiasISO(S.hoy, 1));
  for (const c of snap.docChanges()) {
    const d = c.doc.data();
    if (col === "pedidosKit") { if (c.type === "added" && S.prefs.kits) aviso(`Nuevo pedido de kit`, "kit"); continue; }
    if (!cerca(d) || M.esBloqueoAdmin(d)) continue;
    if (c.type === "added" && (col === "reservasDepi" ? S.prefs.depi : S.prefs.reservas)) aviso(`Nuevo turno ${d.fecha === S.hoy ? "hoy" : "mañana"} a las ${d.hora || "—"}`, "reserva");
    else if (c.type === "modified" && S.prefs.cambios) {
      const antes = S.raw[col].get(c.doc.id);
      if (!antes) continue;
      if (antes.estado !== d.estado && /cancel/i.test(d.estado || "")) aviso(`Se canceló un turno de ${d.fecha === S.hoy ? "hoy" : "mañana"} (${d.hora || "—"})`, "cambio");
      else if (antes.fecha !== d.fecha || antes.hora !== d.hora) aviso(`Se reprogramó un turno (${antes.hora || "—"} → ${d.fecha === antes.fecha ? "" : M.fechaCorta(d.fecha) + " "}${d.hora || "—"})`, "cambio");
    } else if (c.type === "removed" && S.prefs.cambios) aviso("Se eliminó un turno de la agenda", "cambio");
  }
}
function aviso(txt) {
  if (M.enSilencio(Date.now(), { desde: S.prefs.silencioDesde, hasta: S.prefs.silencioHasta })) return;
  toast(txt);
}

// ── Ingreso y salida ────────────────────────────────────────────────────
$("#login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("#login-email").value.trim(), pass = $("#login-password").value;
  if (!email || !pass) { $("#login-error").textContent = "Ingresá tu correo y tu contraseña."; return; }
  $("#login-error").textContent = "";
  $("#login-submit").disabled = true;
  $("#acceso-msg").textContent = "Verificando…";
  try { await signInWithEmailAndPassword(auth, email, pass); }
  catch (e) {
    $("#login-submit").disabled = false;
    $("#acceso-msg").textContent = "Ingresá con la cuenta de la agenda.";
    $("#login-error").textContent = { "auth/invalid-credential": "Correo o contraseña incorrectos.", "auth/wrong-password": "Correo o contraseña incorrectos.", "auth/user-not-found": "Correo o contraseña incorrectos.", "auth/too-many-requests": "Demasiados intentos. Probá en unos minutos.", "auth/network-request-failed": "Sin conexión. Revisá internet." }[e?.code] || "No se pudo ingresar. Intentá de nuevo.";
  }
});
function mostrarAcceso(msg, conForm = true) {
  $("#acceso").hidden = false; $("#app").hidden = true; $("#nav").hidden = true; $("#top-actions").hidden = true;
  $("#login-form").hidden = !conForm; $("#login-submit").disabled = false;
  $("#acceso-msg").textContent = msg;
}
function limpiarTodo() {
  detener();
  cerrarTodos();
  for (const k of Object.keys(S.raw)) S.raw[k].clear();
  Object.assign(S, { uid: null, email: null, contactos: {}, estadosPend: {}, relevo: [], config: {}, configBoxes: null, horario: null, cristina: {}, fuentes: {}, cierre: null, kitsCerrados: null, envios: [] });
  S.clientes.clear(); S.extra.clear(); S.stats.cache.clear();
  D = null; Dclave = "";
  local.borrar("mi.envios"); local.borrarPrefijo("mi.borrador.");
  $$("#pila > *").forEach((e) => e.remove());
  $$(".vista").forEach((v) => { invalidar(v); v.innerHTML = ""; });
}
onAuthStateChanged(auth, async (user) => {
  if (!user) { limpiarTodo(); mostrarAcceso("Usá la misma cuenta con la que administrás la agenda."); return; }
  $("#acceso-msg").textContent = "Verificando tu acceso…";
  try {
    const tok = await user.getIdTokenResult(false);
    if (!esAdminToken(tok)) { await signOut(auth); mostrarAcceso("Esta cuenta no tiene acceso. Ingresá con la cuenta administradora de la agenda."); return; }
  } catch (_) { mostrarAcceso("No pudimos verificar la sesión. Revisá la conexión e ingresá de nuevo."); try { await signOut(auth); } catch (_) {} return; }
  const nuevo = S.uid !== user.uid;
  S.uid = user.uid; S.email = user.email;
  $("#acceso").hidden = true; $("#app").hidden = false; $("#nav").hidden = false; $("#top-actions").hidden = false;
  if (!S.agendaFecha) S.agendaFecha = S.hoy;
  if (nuevo) { suscribir(); registrarToken(); buscarActualizacion(); }
  ir(S.vista || "inicio", { sinScroll: true });
  if (!S.operadora) setTimeout(elegirOperadora, 400);
  consumirDeepLink();
  programarAvisosLocales();
});
async function salir() {
  if (!(await confirmar({ titulo: "¿Cerrar sesión?", texto: "Se borran de este dispositivo los datos cargados, los borradores y las confirmaciones pendientes. Las notificaciones dejan de llegar a este teléfono.", si: "Cerrar sesión", peligro: true }))) return;
  try { await desvincularDispositivo(); } catch (_) {}
  try { await signOut(auth); toast("Sesión cerrada."); } catch (_) { toast("No se pudo cerrar la sesión."); }
}

// ── Navegación ──────────────────────────────────────────────────────────
const PRINCIPALES = ["inicio", "agenda", "pendientes", "kits", "mas"];
function ir(vista, { sinScroll = false } = {}) {
  if (!VISTAS[vista]) vista = "inicio";
  S.scroll[S.vista] = window.scrollY;
  S.vista = vista;
  $$(".vista").forEach((v) => { v.hidden = v.dataset.vista !== vista; });
  const base = PRINCIPALES.includes(vista) ? vista : "mas";
  $$("#nav [data-ir]").forEach((b) => { if (b.dataset.ir === base) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  render();
  if (!sinScroll) requestAnimationFrame(() => window.scrollTo(0, S.scroll[vista] || 0));
  if (vista === "notif") refrescarPermisoNotif();
  if (vista === "stats" && !S.stats.cache.has(S.stats.tipo)) cargarStats();
}
$$("#nav [data-ir]").forEach((b) => b.addEventListener("click", () => { if (S.vista === b.dataset.ir) window.scrollTo({ top: 0, behavior: "smooth" }); else ir(b.dataset.ir); }));
$("#btn-conexion").addEventListener("click", detalleConexion);
$("#btn-buscar").addEventListener("click", abrirBuscar);
$("#btn-operadora").addEventListener("click", elegirOperadora);
window.addEventListener("online", () => programar());
window.addEventListener("offline", () => programar());

// ── Piezas visuales ─────────────────────────────────────────────────────
const chip = (txt, tono, extra = "") => `<span class="chip t-${tono} ${extra}">${esc(txt)}</span>`;
const estadoV = (v) => M.estadoTurno({ ...v.principal, recepcion: v.recepcion, activa: v.activa, inicioMs: v.inicioMs, finMs: v.finMs }, S.ahora);
const TONO_BORDE = { en_atencion: "verde", llego: "azul", en_horario: "ambar", sin_registro: "ambar", ausente: "rojo", finalizada: "verde" };
function chipsVisita(v, est) {
  const e = M.ESTADOS[est];
  const c = [chip(e.txt, e.tono)];
  if (v.esDepi) c.push(chip("Depilación", "violeta"));
  if (v.esConsulta) c.push(chip("Consulta inicial", "oro"));
  if (v.duo) c.push(chip("Duo", "azul", "sin-punto"));
  if (v.activa && !v.esDepi) c.push(v.profesional ? chip(v.profesional, "neutro", "sin-punto") : chip("Sin profesional", "ambar"));
  if (v.activa && v.inicioMs > S.ahora) c.push(v.recepcion.confirmadaMs ? chip("Confirmó", "verde") : chip("Sin confirmar", "neutro"));
  if (!v.valida && est !== "sin_fecha") c.push(chip("Fecha u hora inválida", "rojo"));
  if (v.activa && v.sinDetalle.length && (v.finMs <= S.ahora || v.recepcion.finMs) && !v.recepcion.ausenteMs) c.push(chip("Sin detalle", "ambar"));
  return c.join("");
}
function tarjetaVisita(v, { acciones = true, progreso = false } = {}) {
  const est = estadoV(v);
  const bordes = TONO_BORDE[est] ? `borde-${TONO_BORDE[est]}` : "";
  const r = v.recepcion;
  const quick = [];
  if (acciones && v.activa && v.valida) {
    if (est === "por_llegar" || est === "en_horario") quick.push(`<button class="btn btn-sec btn-mini" type="button" data-acc="rec" data-campo="llegadaMs" data-k="${esc(v.key)}">Registrar llegada</button>`);
    if (est === "llego" || est === "en_horario") quick.push(`<button class="btn btn-pri btn-mini" type="button" data-acc="rec" data-campo="inicioMs" data-k="${esc(v.key)}">Iniciar atención</button>`);
    if (est === "en_atencion") quick.push(`<button class="btn btn-pri btn-mini" type="button" data-acc="rec" data-campo="finMs" data-k="${esc(v.key)}">Finalizar atención</button>`);
    if (est === "finalizada" && v.sinDetalle.length) quick.push(`<button class="btn btn-oro btn-mini" type="button" data-acc="abrir" data-k="${esc(v.key)}" data-sec="detalle">Cargar detalle</button>`);
  }
  const finTxt = v.finMs ? M.horaDeMs(v.finMs) : "—";
  return `<article class="tarjeta turno ${v.activa ? "" : "cancelado"} ${bordes}">
    <div class="turno-hora">${esc(v.hora || "—")}<small>a ${esc(finTxt)}</small></div>
    <div class="turno-cuerpo">
      <div class="turno-nom">${esc(v.nombre || "Sin nombre registrado")}</div>
      <div class="turno-serv">${esc(v.servicio || "Sin servicio")}${v.box ? ` · ${esc(v.box)}` : v.esDepi ? "" : " · Box sin asignar"}</div>
      ${progreso && est === "en_atencion" || progreso && est === "en_horario" ? `<div class="meta"><span>${ic("i-clock")} Termina en <b class="tiempo-rest" data-hasta="${v.finMs}" data-cero="Terminó">${M.duracionTexto(v.finMs - S.ahora)}</b></span>${r.inicioMs ? `<span>Inició ${M.horaDeMs(r.inicioMs)}</span>` : ""}</div>` : ""}
      <div class="chips">${chipsVisita(v, est)}</div>
    </div>
    ${progreso && v.inicioMs && v.finMs ? `<div class="barra-prog"><span data-prog="${r.inicioMs || v.inicioMs},${v.finMs}" style="width:0"></span></div>` : ""}
    <div class="turno-acc">${quick.join("")}<button class="btn btn-sec btn-mini" type="button" data-acc="abrir" data-k="${esc(v.key)}">Ver turno</button></div>
  </article>`;
}
const vacio = (t, d = "") => `<div class="vacio"><b>${esc(t)}</b>${esc(d)}</div>`;
const iconoNivel = (n) => M.NIVELES[n].icono;
function tarjetaTarea(p, { compacta = false } = {}) {
  const A = {
    llegada: `<button class="btn btn-pri btn-mini" type="button" data-acc="tarea-rec" data-campo="llegadaMs" data-k="${esc(p.ref)}">Llegó</button>`,
    ausente: `<button class="btn btn-sec btn-mini" type="button" data-acc="tarea-rec" data-campo="ausenteMs" data-k="${esc(p.ref)}">No vino</button>`,
    asignar: `<button class="btn btn-sec btn-mini" type="button" data-acc="asignar" data-k="${esc(p.ref)}">Asignar profesional</button>`,
    detalle: `<button class="btn btn-oro btn-mini" type="button" data-acc="abrir" data-k="${esc(p.ref)}" data-sec="detalle">Cargar detalle</button>`,
    whatsapp: `<button class="btn btn-wa btn-mini" type="button" data-acc="wa" data-k="${esc(p.ref)}" data-tipo="${p.tipo === "confirmacion" ? "confirmacion" : "kit_listo"}">${icWA()} WhatsApp</button>`,
    confirmada: `<button class="btn btn-sec btn-mini" type="button" data-acc="rec" data-campo="confirmadaMs" data-k="${esc(p.ref)}">Confirmó</button>`,
    kit: `<button class="btn btn-sec btn-mini" type="button" data-acc="abrir" data-k="${esc(p.ref)}">Ver pedido</button>`,
    abrir: `<button class="btn btn-sec btn-mini" type="button" data-acc="abrir" data-k="${esc(p.ref)}">Ver origen</button>`,
    envio_si: `<button class="btn btn-pri btn-mini" type="button" data-acc="envio" data-r="enviado" data-id="${esc(p.envio)}">Sí, se envió</button>`,
    envio_no: `<button class="btn btn-sec btn-mini" type="button" data-acc="envio" data-r="no_enviado" data-id="${esc(p.envio)}">No lo envié</button>`,
  };
  const acc = p.nivel === "resuelto" ? "" : (p.acciones || []).filter((a, _i, arr) => (p.ref || a.startsWith("envio")) && !(a === "abrir" && arr.includes("kit"))).map((a) => A[a] || "").join("");
  return `<article class="tarjeta tarea n-${p.nivel}">
    <div class="tarea-ic" aria-hidden="true">${iconoNivel(p.nivel)}</div>
    <div class="tarea-c">
      <div class="tarea-t">${esc(p.titulo)}</div>
      ${compacta ? "" : `<div class="tarea-p">${esc(p.porque)}</div>`}
      ${p.responsable || p.revisar || p.resueltoPor ? `<div class="chips" style="margin-top:6px">${p.responsable ? chip(`Responsable: ${p.responsable}`, "oro", "sin-punto") : ""}${p.revisar ? chip("Revisar más tarde", "ambar") : ""}${p.resueltoPor ? chip(`Resuelto por ${p.resueltoPor}${p.resueltoMs ? " · " + M.horaDeMs(p.resueltoMs) : ""}`, "verde") : ""}</div>` : ""}
      ${compacta ? "" : `<div class="tarea-acc">${acc}${p.nivel !== "resuelto" && !String(p.id).startsWith("envio:") ? `<button class="btn btn-sec btn-mini" type="button" data-acc="tarea-menu" data-id="${esc(p.id)}" aria-label="Más opciones">${ic("i-more")}</button>` : ""}${p.nivel === "resuelto" && S.estadosPend[p.id] ? `<button class="btn btn-link" type="button" data-acc="tarea-reabrir" data-id="${esc(p.id)}">Reabrir</button>` : ""}</div>`}
    </div>
  </article>`;
}

// ── Vista: Inicio ───────────────────────────────────────────────────────
function vInicio(d) {
  const prox = d.proxima;
  const nivel = prox ? M.nivelAlerta(prox.faltaMs, S.config.alertas || M.UMBRALES_DEFECTO) : "tranquilo";
  const cargando = ["reservas", "consultas", "reservasDepi"].some((k) => !S.fuentes[k] || S.fuentes[k].estado === "cargando") && !d.turnos.length;
  const top = d.prioridades.filter((p) => p.nivel !== "resuelto").slice(0, 4);
  const enAtencion = d.ahoraSec.filter((v) => v.estado === "en_atencion").length;
  const llegadaHtml = cargando ? `<div class="esqueleto"></div>` : !prox ? `<section class="llegada" aria-label="Próxima llegada"><span class="eyebrow">Próxima llegada</span><p style="margin-top:6px;font:500 1.1rem/1.3 var(--serif)">No hay más llegadas previstas para hoy ni mañana temprano.</p></section>` : `
    <section class="llegada" data-nivel="${nivel}" aria-label="Próxima llegada">
      <div class="llegada-cab">
        <div><span class="eyebrow">Próxima llegada${prox.visitas.length > 1 ? ` · ${prox.visitas.length} a la misma hora` : ""}</span>
          <div style="font:600 1rem var(--sans);margin-top:4px">${esc(M.etiquetaDia(prox.visitas[0].fecha, S.hoy))} · ${esc(prox.visitas[0].hora)} hs</div></div>
        <div class="cuenta-regresiva"><b data-hasta="${prox.inicioMs}" data-cero="Ahora">${M.duracionTexto(prox.faltaMs)}</b><span>${nivel === "u5" ? "¡Ya llega!" : nivel === "u15" ? "Preparate" : nivel === "u30" ? "Falta poco" : "para la llegada"}</span></div>
      </div>
      ${prox.visitas.map((v) => `<div class="llegada-persona">
        <div class="persona-nom">${esc(v.nombre || "Sin nombre registrado")}</div>
        <div class="meta"><span>${esc(v.servicio || "Sin servicio")}</span><span>${esc(v.box || (v.esDepi ? "Depilación" : "Box sin asignar"))}</span><span>${esc(v.profesional || (v.esDepi ? "" : "Sin profesional"))}</span></div>
        <div class="chips" style="margin-top:8px">${v.recepcion.confirmadaMs ? chip("Confirmó asistencia", "verde") : chip("Sin confirmar", "ambar")}${v.esConsulta ? chip("Primera consulta", "oro") : ""}${v.duo ? chip(`Duo${v.principal.duoNombre2 ? " con " + v.principal.duoNombre2 : ""}`, "azul", "sin-punto") : ""}${!v.telefono ? chip("Sin teléfono", "neutro") : ""}</div>
        <div class="btns" style="margin-top:10px"><button class="btn btn-sec btn-mini" type="button" data-acc="rec" data-campo="llegadaMs" data-k="${esc(v.key)}">Llegó</button><button class="btn btn-pri btn-mini" type="button" data-acc="abrir" data-k="${esc(v.key)}">Abrir turno</button></div>
      </div>`).join("")}
    </section>`;
  return `
  <section class="heroe" aria-label="Resumen de hoy">
    <div class="heroe-fila"><div><span class="eyebrow">Hoy</span><div class="reloj" data-reloj aria-label="Hora en Argentina">--:--</div><div class="heroe-fecha">${esc(M.fechaLarga(S.hoy))}${S.operadora ? ` · ${esc(S.operadora)}` : ""}</div></div></div>
    <div class="heroe-kpis">
      <button class="kpi-h" type="button" data-acc="scroll" data-a="sec-ahora"><b>${d.ahoraSec.length}</b><span>${!enAtencion ? "en horario ahora" : enAtencion === d.ahoraSec.length ? "en atención" : `en horario · ${enAtencion} en atención`}</span></button>
      <button class="kpi-h" type="button" data-acc="ir" data-v="agenda"><b>${d.visitasHoy.filter((v) => v.activa && v.inicioMs).length}</b><span>turnos hoy</span></button>
      <button class="kpi-h ${d.niveles.urgente ? "alerta" : ""}" type="button" data-acc="ir-pend" data-n="urgente"><b>${d.niveles.urgente}</b><span>urgentes</span></button>
    </div>
  </section>
  ${llegadaHtml}
  <section class="bloque" id="sec-ahora"><div class="bloque-tit"><h2>Ahora <span class="cuenta">${d.ahoraSec.length}</span></h2></div>
    ${cargando ? '<div class="esqueleto"></div>' : d.ahoraSec.length ? `<div class="lista">${d.ahoraSec.map((v) => tarjetaVisita(v, { progreso: true })).join("")}</div>` : vacio("Nadie en atención en este momento", "Cuando empiece un turno o registres el inicio, aparece acá.")}
  </section>
  <section class="bloque"><div class="bloque-tit"><h2>¿Qué tengo que resolver ahora?</h2><button class="btn-link" type="button" data-acc="ir" data-v="pendientes">Ver todo</button></div>
    <div class="niveles">${["urgente", "hoy", "proximo", "resuelto"].map((n) => `<button class="nivel n-${n}" type="button" data-acc="ir-pend" data-n="${n}"><b>${d.niveles[n]}</b><span>${M.NIVELES[n].icono} ${M.NIVELES[n].txt}</span></button>`).join("")}</div>
    ${top.length ? `<div class="lista">${top.map((p) => tarjetaTarea(p)).join("")}</div>` : vacio("Todo en orden", "No hay tareas pendientes por resolver.")}
  </section>
  <section class="bloque"><button class="tarjeta menu-item" type="button" data-acc="ir" data-v="agenda" style="border-radius:var(--r)"><span class="menu-ic">${ic("i-calendar")}</span><span class="menu-tx"><b>Preparar mi día</b><span>Agenda, boxes, horarios libres y alertas de planificación</span></span>${ic("i-chev")}</button></section>
  <p class="pie">${S.fuentes._ultima ? `Datos confirmados con el servidor a las ${M.horaDeMs(S.fuentes._ultima)}` : "Conectando con el servidor…"}<br>Mimar T Inteligente ${VERSION_WEB}</p>`;
}

// ── Vista: Agenda / Preparar mi día ─────────────────────────────────────
function turnosDeFecha(fecha) {
  if (fecha >= sumarDiasISO(S.hoy, -VENTANA_ATRAS)) return { estado: "ok", turnos: derivar().turnos.filter((t) => t.fecha === fecha) };
  const x = S.extra.get(fecha);
  if (!x) { cargarFecha(fecha); return { estado: "cargando", turnos: [] }; }
  return x;
}
async function cargarFecha(fecha) {
  if (S.extra.has(fecha)) return;
  S.extra.set(fecha, { estado: "cargando", turnos: [] });
  const g = S.gen;
  try {
    const ctx = { clientesPorDni: Object.fromEntries([...S.clientes].filter(([, v]) => v)), configBoxes: S.configBoxes };
    const partes = await Promise.all(["reservas", "consultas", "reservasDepi"].map((c) => getDocs(query(collection(db, c), where("fecha", "==", fecha))).then((s) => s.docs.map((d) => M.turnoDesde(c, d.id, d.data(), ctx)))));
    if (g !== S.gen) return;
    S.extra.set(fecha, { estado: "ok", turnos: partes.flat() });
  } catch (e) { S.extra.set(fecha, { estado: "error", turnos: [], error: e?.code || e?.message }); }
  tocar();
}
function vAgenda(d) {
  const f = S.agendaFecha || S.hoy;
  const { estado, turnos, error } = turnosDeFecha(f);
  const visitas = M.visitasDe(turnos);
  const kitsAb = f === S.hoy ? d.kits : [];
  const pd = M.prepararDia({ fecha: f, visitas, turnos, kits: kitsAb, horarioConfig: S.horario, configBoxes: S.configBoxes, cristina: S.cristina[f], ahora: S.ahora });
  const nav = `<div class="fecha-nav">
    <div class="seg" role="group" aria-label="Día"><button type="button" class="${f === S.hoy ? "on" : ""}" data-acc="fecha" data-f="${S.hoy}">Hoy</button><button type="button" class="${f === sumarDiasISO(S.hoy, 1) ? "on" : ""}" data-acc="fecha" data-f="${sumarDiasISO(S.hoy, 1)}">Mañana</button></div>
    <button class="icon-btn" type="button" data-acc="fecha" data-f="${sumarDiasISO(f, -1)}" aria-label="Día anterior">${ic("i-back")}</button>
    <input type="date" id="agenda-fecha" value="${f}" aria-label="Elegir fecha">
    <button class="icon-btn" type="button" data-acc="fecha" data-f="${sumarDiasISO(f, 1)}" aria-label="Día siguiente">${ic("i-arrow")}</button></div>`;
  const cab = `<div class="cab"><div><span class="eyebrow">Preparar mi día</span><h1>${esc(M.etiquetaDia(f, S.hoy))}</h1><div class="sub">${esc(M.fechaLarga(f))}</div></div></div>`;
  if (estado === "cargando") return cab + nav + `<div class="cargando">Cargando la agenda de ese día…</div>`;
  if (estado === "error") return cab + nav + `<div class="aviso error">No se pudo cargar la agenda (${esc(textoError(error))}). <button class="btn btn-sec btn-mini" type="button" data-acc="recargar-fecha" data-f="${f}">Reintentar</button></div>`;
  const ini = Math.floor(pd.rangoMin / 60) * 60, fin = Math.ceil(pd.rangoMax / 60) * 60;
  const ancho = fin - ini || 60;
  const pos = (m) => (((m - ini) / ancho) * 100).toFixed(2) + "%";
  const filas = (S.agendaModo === "box" ? pd.filasBox : pd.filasProf.map((p) => ({ nombre: p.nombre, bloques: p.bloques, libres: [] })));
  const horas = [];
  for (let h = ini; h <= fin; h += 60) horas.push(`<span style="left:${pos(h)}">${String(h / 60).padStart(2, "0")}</span>`);
  const lt = filas.length ? `<div class="tarjeta linea-t"><div class="lt" style="--h:calc(100% / ${ancho / 60});min-width:${Math.max(600, 110 + (ancho / 60) * 64)}px">
      <div class="lt-horas">${horas.join("")}</div>
      ${filas.map((fl) => `<div class="lt-fila"><div class="lt-et" title="${esc(fl.nombre)}">${esc(fl.nombre)}</div><div class="lt-pista">
        ${(fl.libres || []).map(([a, z]) => `<span class="lt-libre" style="left:${pos(a)};width:calc(${pos(z)} - ${pos(a)})" title="Libre ${M.horaDeMs ? `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}` : ""}"></span>`).join("")}
        ${fl.bloques.map((b) => `<button type="button" class="lt-b e-${b.estado}" style="left:${pos(b.desde)};width:calc(${pos(b.hasta)} - ${pos(b.desde)})" data-acc="abrir" data-k="${esc(b.key)}" title="${esc(`${b.nombre || ""} · ${b.servicio || ""}`)}">${esc((b.nombre || "").split(" ")[0])}</button>`).join("")}
        ${f === S.hoy ? `<span class="lt-ahora" data-ahora-lt="${ini},${fin}" hidden></span>` : ""}
      </div></div>`).join("")}
    </div><div class="leyenda"><span><i style="background:#5d8f7b"></i>Por llegar</span><span><i style="background:#1f7a52"></i>Llegó / en atención</span><span><i style="background:#b07a1e"></i>En horario sin registro</span><span><i style="background:#7a8a80"></i>Finalizada</span>${S.agendaModo === "box" ? '<span><i style="border:1.5px dashed var(--verde-ln)"></i>Libre (30 min o más)</span>' : ""}</div></div>` : "";
  const manana = visitas.filter((v) => v.hora && v.hora < "13:00");
  const tarde = visitas.filter((v) => !v.hora || v.hora >= "13:00");
  const libresTxt = pd.filasBox.filter((b) => b.libres.length).map((b) => `${b.nombre}: ${b.libres.slice(0, 2).map(([a, z]) => `${hhmm(a)}–${hhmm(z)}`).join(", ")}${b.libres.length > 2 ? ` y ${b.libres.length - 2} más` : ""}`);
  return cab + nav + `
  <section class="bloque">
    <div class="tarjeta resumen-dia">
      <div class="dato"><b>${pd.total}</b><span>turnos</span></div>
      <div class="dato"><b>${pd.pacientes}</b><span>pacientes</span></div>
      <div class="dato"><b>${pd.primera || "—"}</b><span>primera${pd.ultima ? ` · última termina ${pd.ultima}` : ""}</span></div>
      <div class="dato"><b>${pd.sinConfirmar.length}</b><span>sin confirmar</span></div>
      <div class="dato"><b>${pd.kitsPreparar.length}</b><span>kits por preparar</span></div>
      <div class="dato"><b>${pd.canceladas}</b><span>canceladas</span></div>
    </div>
    ${pd.alertas.length ? `<div class="alertas">${pd.alertas.map((a) => `<div class="alerta-l">⚠️ <span>${esc(a)}</span></div>`).join("")}</div>` : ""}
  </section>
  <section class="bloque"><div class="bloque-tit"><h2>Línea de tiempo</h2><div class="seg" role="group" aria-label="Agrupar"><button type="button" class="${S.agendaModo === "box" ? "on" : ""}" data-acc="modo-lt" data-m="box">Por box</button><button type="button" class="${S.agendaModo === "prof" ? "on" : ""}" data-acc="modo-lt" data-m="prof">Por profesional</button></div></div>
    ${lt || vacio("Sin turnos para mostrar")}
  </section>
  ${pd.tratamientos.length || pd.profesionales.length ? `<section class="bloque"><div class="tarjeta" style="padding:4px 0">
    <div class="filas" style="border:0">
      <div class="fila"><span>Horario de atención</span><span>${esc(pd.franjas.join(" y ") || "—")}</span></div>
      <div class="fila"><span>Tratamientos</span><span>${esc(pd.tratamientos.slice(0, 6).map(([s, n]) => `${s} (${n})`).join(", ") || "—")}</span></div>
      <div class="fila"><span>Profesionales</span><span>${esc(pd.profesionales.map(([s, n]) => `${s} (${n})`).join(", ") || "—")}</span></div>
      <div class="fila"><span>Boxes usados</span><span>${esc(pd.filasBox.filter((b) => b.usado).map((b) => `${b.nombre} (${Math.round(b.minOcupados / 6) / 10} h)`).join(", ") || "—")}</span></div>
      ${libresTxt.length ? `<div class="fila"><span>Horarios libres</span><span>${esc(libresTxt.join(" · "))}</span></div>` : ""}
      ${pd.kitsEntregar.length ? `<div class="fila"><span>Kits para entregar</span><span>${pd.kitsEntregar.length}</span></div>` : ""}
      <div class="fila"><span>Materiales e insumos</span><span class="muted" style="font-weight:500">Sin información de insumos por tratamiento cargada</span></div>
    </div></div></section>` : ""}
  ${visitas.length ? `${manana.length ? `<div class="franja-tit">Turno mañana · ${manana.filter((v) => v.activa).length}</div><div class="lista">${manana.map((v) => tarjetaVisita(v)).join("")}</div>` : ""}
    ${tarde.length ? `<div class="franja-tit">Turno tarde · ${tarde.filter((v) => v.activa).length}</div><div class="lista">${tarde.map((v) => tarjetaVisita(v)).join("")}</div>` : ""}` : vacio("No hay turnos ese día")}`;
}
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
document.addEventListener("change", (ev) => {
  if (ev.target.id === "agenda-fecha" && M.fechaValida(ev.target.value)) { S.agendaFecha = ev.target.value; programar(); }
});

// ── Vista: Pendientes ───────────────────────────────────────────────────
const TIPOS_TAREA = { llegada: "Llegadas", detalle: "Detalles de sesión", confirmacion: "Confirmaciones", kit: "Kits", kit_control: "Controles de kit", envio: "WhatsApp", superposicion: "Superposiciones", profesional: "Profesional", dato: "Datos inválidos" };
function vPendientes(d) {
  const nf = S.filtroPend;
  const lista = d.prioridades.filter((p) => (nf === "todos" ? p.nivel !== "resuelto" : p.nivel === nf) && (S.filtroTipo === "todos" || p.tipo === S.filtroTipo));
  const tiposPresentes = [...new Set(d.prioridades.filter((p) => p.nivel !== "resuelto").map((p) => p.tipo))];
  const sinPermiso = S.fuentes.pendientes?.estado === "error";
  return `<div class="cab"><div><span class="eyebrow">Bandeja inteligente</span><h1>¿Qué tengo que resolver?</h1><div class="sub">Se arma sola con la agenda, los kits y los mensajes. Cada tarea dice por qué aparece.</div></div></div>
  <div class="niveles">${["urgente", "hoy", "proximo", "resuelto"].map((n) => `<button class="nivel n-${n} ${nf === n ? "on" : ""}" type="button" data-acc="filtro-pend" data-n="${nf === n ? "todos" : n}" aria-pressed="${nf === n}"><b>${d.niveles[n]}</b><span>${M.NIVELES[n].icono} ${M.NIVELES[n].txt}</span></button>`).join("")}</div>
  <div class="filtros" role="group" aria-label="Tipo"><button class="f ${S.filtroTipo === "todos" ? "on" : ""}" type="button" data-acc="filtro-tipo" data-t="todos">Todas</button>${tiposPresentes.map((t) => `<button class="f ${S.filtroTipo === t ? "on" : ""}" type="button" data-acc="filtro-tipo" data-t="${t}">${esc(TIPOS_TAREA[t] || t)}<small>${d.prioridades.filter((p) => p.tipo === t && p.nivel !== "resuelto").length}</small></button>`).join("")}</div>
  ${sinPermiso ? `<div class="aviso warn" style="margin-bottom:10px">Para posponer, asignar o marcar tareas como resueltas falta pegar las reglas nuevas de Firebase. Las tareas igual se muestran y se resuelven solas cuando se completa lo que piden.</div>` : ""}
  ${lista.length ? `<div class="lista">${lista.map((p) => tarjetaTarea(p)).join("")}</div>` : vacio(nf === "resuelto" ? "Todavía no hay tareas resueltas hoy" : "No hay tareas en esta categoría", "")}`;
}

// ── Vista: Kits ─────────────────────────────────────────────────────────
const FILTROS_KIT = {
  abiertos: { t: "Abiertos", fn: (k) => !["entregado", "cancelado"].includes(k.etapa) },
  nuevo: { t: "Nuevos", fn: (k) => k.etapa === "nuevo" },
  revision: { t: "Revisión", fn: (k) => k.etapa === "revision" },
  preparacion: { t: "En preparación", fn: (k) => k.etapa === "preparacion" },
  listo: { t: "Listos", fn: (k) => k.etapa === "listo" },
  avisada: { t: "Avisadas", fn: (k) => k.etapa === "avisada" },
  alertas: { t: "Con alertas", fn: (k, todos) => M.controlesKit(k, todos, S.ahora).length > 0 },
  cerrados: { t: "Entregados y cancelados", fn: (k) => ["entregado", "cancelado"].includes(k.etapa) },
};
function pasosKit(k) {
  const orden = ["nuevo", "revision", "preparacion", "listo", "avisada", "entregado"];
  const i = orden.indexOf(k.etapa);
  return `<div class="pasos ${k.etapa === "cancelado" ? "cancelado" : ""}" aria-hidden="true">${orden.map((_, j) => `<span class="${j <= i ? "on" : ""}"></span>`).join("")}</div>`;
}
const SIGUIENTE_KIT = { nuevo: ["revision", "Marcar revisado"], revision: ["preparacion", "Empezar a preparar"], preparacion: ["listo", "Marcar listo"], listo: ["avisada", "Marcar avisada"], avisada: ["entregado", "Registrar entrega"] };
function tarjetaKit(k, todos) {
  const cs = M.controlesKit(k, todos, S.ahora);
  const sig = SIGUIENTE_KIT[k.etapa];
  const tono = M.ETAPAS_KIT[k.etapa].tono;
  return `<article class="tarjeta kit">
    <div class="kit-cab"><div style="min-width:0"><div class="kit-nom">${esc(k.nombre)}</div><div class="kit-prod">${esc(k.items.map((l) => `${l.cantidad}× ${l.nombre}`).join(", ") || "Sin productos registrados")}</div></div>${chip(k.etapaTxt, tono)}</div>
    ${pasosKit(k)}
    ${puedeFinanzas() ? `<div class="importes"><div><span>Total</span><b>${esc(k.totalTexto)}</b></div><div><span>Abonado</span><b>${esc(k.abonadoTexto)}</b></div><div class="${k.saldo > 0 ? "debe" : ""}"><span>Saldo</span><b>${esc(k.saldoTexto)}</b></div></div>` : ""}
    ${cs.length ? `<div class="controles">${cs.map((c) => `<div class="control">⚠️ ${esc(c.txt)}</div>`).join("")}</div>` : ""}
    <div class="meta" style="margin-top:8px"><span>Pedido ${k.creadoMs ? `${M.etiquetaDia(fechaISOEnZona(k.creadoMs), S.hoy).toLowerCase()} ${M.horaDeMs(k.creadoMs)}` : "sin fecha"}</span>${k.historial[0] ? `<span>Último cambio: ${esc(M.ETAPAS_KIT[k.historial[0].etapa]?.txt || k.historial[0].etapa)} por ${esc(k.historial[0].por || "—")}</span>` : ""}</div>
    <div class="turno-acc">
      ${sig ? `<button class="btn btn-pri btn-mini" type="button" data-acc="kit-etapa" data-id="${esc(k.id)}" data-e="${sig[0]}">${esc(sig[1])}</button>` : ""}
      ${k.telefonoValido && ["listo", "avisada", "nuevo", "revision"].includes(k.etapa) ? `<button class="btn btn-wa btn-mini" type="button" data-acc="wa" data-k="${esc(k.key)}" data-tipo="${["listo", "avisada"].includes(k.etapa) ? "kit_listo" : "kit_recibido"}">${icWA()} WhatsApp</button>` : ""}
      <button class="btn btn-sec btn-mini" type="button" data-acc="abrir" data-k="${esc(k.key)}">Ver pedido</button>
    </div>
  </article>`;
}
function vKits(d) {
  const cerrados = S.filtroKits === "cerrados";
  if (cerrados && !S.kitsCerrados) cargarKitsCerrados();
  const base = cerrados ? (S.kitsCerrados?.items || []) : d.kits;
  const fl = FILTROS_KIT[S.filtroKits] || FILTROS_KIT.abiertos;
  const lista = base.filter((k) => fl.fn(k, base)).sort((a, b) => M.ETAPAS_KIT[a.etapa].orden - M.ETAPAS_KIT[b.etapa].orden || (b.creadoMs || 0) - (a.creadoMs || 0));
  const err = S.fuentes.pedidosKit?.estado === "error";
  return `<div class="cab"><div><span class="eyebrow">Pedidos de kit facial</span><h1>Kits</h1><div class="sub">Del pedido a la entrega, con importes y controles automáticos.</div></div></div>
  <div class="filtros" role="group" aria-label="Estado del pedido">${Object.entries(FILTROS_KIT).map(([k, f]) => `<button class="f ${S.filtroKits === k ? "on" : ""}" type="button" data-acc="filtro-kit" data-f="${k}">${esc(f.t)}${k !== "cerrados" ? `<small>${d.kits.filter((x) => f.fn(x, d.kits)).length}</small>` : ""}</button>`).join("")}</div>
  ${err ? `<div class="aviso error">No se pudieron leer los pedidos (${esc(textoError(S.fuentes.pedidosKit.error))}).</div>` : ""}
  ${cerrados && (!S.kitsCerrados || S.kitsCerrados.estado === "cargando") ? '<div class="cargando">Cargando entregados y cancelados de los últimos 60 días…</div>' : lista.length ? `<div class="lista">${lista.map((k) => tarjetaKit(k, base)).join("")}</div>` : vacio("No hay pedidos en esta categoría")}`;
}
async function cargarKitsCerrados() {
  if (S.kitsCerrados) return;
  S.kitsCerrados = { estado: "cargando", items: [] };
  try {
    const desde = Date.now() - 60 * M.DIA;
    const snaps = await Promise.all([getDocs(query(collection(db, "pedidosKit"), where("estado", "==", "entregado"))), getDocs(query(collection(db, "pedidosKit"), where("estado", "==", "cancelado")))]);
    const items = snaps.flatMap((s) => s.docs.map((d) => M.kitDesde(d.id, d.data(), Date.now()))).filter((k) => (k.entregadoMs || k.creadoMs || 0) >= desde);
    S.kitsCerrados = { estado: "ok", items };
  } catch (e) { S.kitsCerrados = { estado: "ok", items: [], error: e?.code }; toast("No se pudieron cargar los pedidos cerrados."); }
  tocar();
}

// ── Vista: Más ──────────────────────────────────────────────────────────
function vMas() {
  const item = (acc, icono, t, s, extra = "") => `<button class="menu-item" type="button" data-acc="${acc}" ${extra}><span class="menu-ic">${ic(icono)}</span><span class="menu-tx"><b>${esc(t)}</b><span>${esc(s)}</span></span>${ic("i-chev")}</button>`;
  const tema = local.leer("mi.tema", "auto");
  return `<div class="cab"><div><span class="eyebrow">Herramientas</span><h1>Más</h1></div></div>
  <section class="bloque tarjeta menu-lista">
    ${item("ir", "i-swap", "Relevo de jornada", "Qué se hizo, qué quedó y notas entre Gimena y Cristina", 'data-v="relevo"')}
    ${item("ir", "i-flag", "Cerrar jornada", "Informe del día, PDF y resumen para Gimena", 'data-v="cierre"')}
    ${item("ir", "i-chart", "Estadísticas", "Día, semana, mes y año con conclusiones", 'data-v="stats"')}
    ${item("ir", "i-bell", "Notificaciones", "Qué avisos recibir, anticipación y silencio", 'data-v="notif"')}
  </section>
  <section class="bloque tarjeta menu-lista">
    ${item("operadora", "i-user", `Quién usa la app: ${S.operadora || "sin elegir"}`, "Se registra como responsable de cada acción")}
    ${item("tema", "i-moon", `Apariencia: ${{ auto: "automática", claro: "clara", oscuro: "oscura" }[tema]}`, "Modo claro, oscuro o según el teléfono")}
    ${item("duena", "i-phone", "Responsable del negocio", S.config.duenaTelefono ? `${S.config.duenaNombre || "Gimena"} · avisos internos por WhatsApp` : "Sin configurar: los avisos a Gimena se comparten o copian")}
    ${nativo ? item("actualizar", "i-download", "Buscar actualizaciones", "Descarga la última versión de la app") : ""}
    ${item("salir", "i-logout", "Cerrar sesión", "Borra los datos de este dispositivo")}
  </section>
  <p class="pie">Mimar T Inteligente ${VERSION_WEB}${S.versionNativa ? ` · app ${esc(S.versionNativa)}` : nativo ? "" : " · versión web"}<br>Los mensajes de WhatsApp siempre se envían a mano: abrir el chat no cuenta como enviado.</p>`;
}
const volver = (a = "mas") => `<button class="volver" type="button" data-acc="ir" data-v="${a}">${ic("i-back")} Volver</button>`;

// ── Vista: Relevo ───────────────────────────────────────────────────────
function vRelevo(d) {
  const atendidas = d.visitasHoy.filter((v) => v.activa && (v.recepcion.finMs || v.recepcion.inicioMs || v.tieneDetalle));
  const porProf = new Map();
  atendidas.forEach((v) => { const p = v.profesional || (v.esDepi ? "Depilación" : "Sin asignar"); if (!porProf.has(p)) porProf.set(p, []); porProf.get(p).push(v); });
  const abiertas = d.prioridades.filter((p) => p.nivel !== "resuelto");
  const kitsFalta = d.kits.filter((k) => ["nuevo", "revision", "preparacion"].includes(k.etapa));
  const kitsEntregar = d.kits.filter((k) => ["listo", "avisada"].includes(k.etapa));
  const notas = S.relevo.filter((n) => (S.relevoFiltro === "abiertas" ? n.estado !== "resuelta" : n.estado === "resuelta"));
  const paraGimena = S.relevo.filter((n) => n.estado !== "resuelta" && (n.para === "Gimena" || n.para === "Ambas") && n.prioridad === "alta");
  const sinPermiso = S.fuentes.relevo?.estado === "error";
  const lineaV = (v) => `<div class="fila"><span>${esc(v.hora || "—")} · ${esc(v.nombre || "—")}</span><span style="font-weight:600">${esc(v.servicio || "")}</span></div>`;
  return `${volver()}<div class="cab"><div><span class="eyebrow">Entre Gimena y Cristina</span><h1>Relevo de jornada</h1><div class="sub">${esc(M.fechaLarga(S.hoy))}</div></div></div>
  ${paraGimena.length || d.niveles.urgente ? `<section class="bloque"><div class="aviso error"><b>Requiere intervención de Gimena:</b> ${paraGimena.length ? `${paraGimena.length} nota${paraGimena.length === 1 ? "" : "s"} de prioridad alta` : ""}${paraGimena.length && d.niveles.urgente ? " y " : ""}${d.niveles.urgente ? `${d.niveles.urgente} tarea${d.niveles.urgente === 1 ? "" : "s"} urgente${d.niveles.urgente === 1 ? "" : "s"}` : ""}.</div></section>` : ""}
  <section class="bloque"><div class="bloque-tit"><h2>Notas internas</h2><button class="btn btn-pri btn-mini" type="button" data-acc="nota-nueva">+ Nueva nota</button></div>
    ${sinPermiso ? `<div class="aviso warn">Para guardar notas de relevo falta pegar las reglas nuevas en Firebase.</div>` : `
    <div class="filtros"><button class="f ${S.relevoFiltro === "abiertas" ? "on" : ""}" type="button" data-acc="relevo-filtro" data-f="abiertas">Abiertas<small>${S.relevo.filter((n) => n.estado !== "resuelta").length}</small></button><button class="f ${S.relevoFiltro === "resueltas" ? "on" : ""}" type="button" data-acc="relevo-filtro" data-f="resueltas">Resueltas</button></div>
    ${notas.length ? `<div class="lista">${notas.map((n) => `<article class="tarjeta tarea n-${n.estado === "resuelta" ? "resuelto" : n.prioridad === "alta" ? "urgente" : n.prioridad === "media" ? "hoy" : "proximo"}"><div class="tarea-c">
      <div class="chips">${chip(`Prioridad ${M.PRIORIDADES_NOTA[n.prioridad]?.txt || "—"}`, M.PRIORIDADES_NOTA[n.prioridad]?.tono || "neutro")}${chip(`Para ${n.para}`, "oro", "sin-punto")}</div>
      <div class="tarea-t" style="margin-top:6px;font-weight:600">${esc(n.texto)}</div>
      <div class="tarea-p">${esc(n.autor || "—")} · ${esc(M.etiquetaDia(fechaISOEnZona(n.creadoMs), S.hoy))} ${M.horaDeMs(n.creadoMs)}${n.estado === "resuelta" ? ` · resuelta por ${esc(n.resueltaPor || "—")} ${n.resueltaMs ? M.horaDeMs(n.resueltaMs) : ""}` : ""}</div>
      <div class="tarea-acc">${n.estado === "resuelta" ? `<button class="btn btn-link" type="button" data-acc="nota-estado" data-id="${esc(n.id)}" data-e="abierta">Reabrir</button>` : `<button class="btn btn-sec btn-mini" type="button" data-acc="nota-estado" data-id="${esc(n.id)}" data-e="resuelta">Marcar resuelta</button>`}</div>
    </div></article>`).join("")}</div>` : vacio(S.relevoFiltro === "abiertas" ? "No hay notas abiertas" : "No hay notas resueltas", "")}`}
  </section>
  <section class="bloque"><div class="bloque-tit"><h2>Atendidas hoy <span class="cuenta">${atendidas.length}</span></h2></div>
    ${atendidas.length ? [...porProf].map(([p, vs]) => `<div class="franja-tit">${esc(p)} · ${vs.length}</div><div class="filas">${vs.map(lineaV).join("")}</div>`).join("") : vacio("Todavía no hay atenciones registradas hoy", "Se cuentan las que tienen inicio, fin o detalle registrado.")}
  </section>
  <section class="bloque"><div class="bloque-tit"><h2>Qué quedó pendiente</h2></div>
    <div class="filas">
      <button class="fila" type="button" data-acc="ir" data-v="pendientes" style="width:100%;background:none;border:0;border-bottom:1px solid var(--linea)"><span>Tareas abiertas</span><b>${abiertas.length}</b></button>
      <button class="fila" type="button" data-acc="ir-kits" data-f="abiertos" style="width:100%;background:none;border:0;border-bottom:1px solid var(--linea)"><span>Kits por preparar</span><b>${kitsFalta.length}</b></button>
      <button class="fila" type="button" data-acc="ir-kits" data-f="listo" style="width:100%;background:none;border:0;border-bottom:1px solid var(--linea)"><span>Kits por entregar</span><b>${kitsEntregar.length}</b></button>
      <button class="fila" type="button" data-acc="ir-pend-tipo" data-t="envio" style="width:100%;background:none;border:0"><span>Mensajes por confirmar</span><b>${S.envios.length}</b></button>
    </div>
  </section>`;
}

// ── Vista: Cierre de jornada ────────────────────────────────────────────
function vCierre(d) {
  const c = S.cierre;
  const f = c?.fecha || S.hoy;
  const n = (k, t, val, alerta = false) => `<button class="inf-n ${alerta && val.n ? "alerta" : ""}" type="button" data-acc="inf-lista" data-k="${k}"><b>${val.n}</b><span>${esc(t)}</span></button>`;
  let cuerpo = "";
  if (!c) cuerpo = `<div class="vacio"><b>Generá el informe del día</b>Junta la agenda, los kits, los mensajes y lo que quedó pendiente.</div>`;
  else if (c.estado === "cargando") cuerpo = '<div class="cargando">Armando el informe…</div>';
  else if (c.estado === "error") cuerpo = `<div class="aviso error">No se pudo armar el informe (${esc(c.error)}).</div>`;
  else {
    const i = c.inf;
    cuerpo = `
    <section class="bloque"><div class="bloque-tit"><h2>Pacientes</h2></div><div class="inf-grid">
      ${n("programadas", "Programadas", i.programadas)}${n("atendidas", "Atendidas (con registro)", i.atendidas)}
      ${n("sinRegistro", "Sin registro de asistencia", i.sinRegistro, true)}${n("canceladas", "Cancelaciones", i.canceladas)}
      ${n("ausencias", "Ausencias", i.ausencias, true)}${n("sinDetalle", "Sesiones sin detalle", i.sinDetalle, true)}
    </div></section>
    <section class="bloque"><div class="tarjeta filas" style="border:0">
      <div class="fila"><span>Tratamientos realizados</span><span>${esc(i.tratamientos.map(([s, x]) => `${s} (${x})`).join(", ") || "—")}</span></div>
      <div class="fila"><span>Sesiones por profesional</span><span>${esc(i.porProfesional.map(([s, x]) => `${s}: ${x}`).join(" · ") || "—")}</span></div>
      <div class="fila"><span>Uso de boxes</span><span>${esc(i.porBox.map(([s, x]) => `${s}: ${Math.round(x / 6) / 10} h`).join(" · ") || "—")}</span></div>
    </div></section>
    <section class="bloque"><div class="bloque-tit"><h2>Kits y mensajes</h2></div><div class="inf-grid">
      ${n("kits.solicitados", "Kits solicitados hoy", i.kits.solicitados)}${n("kits.preparados", "Kits listos para entregar", i.kits.preparados)}
      ${n("kits.entregados", "Kits entregados hoy", i.kits.entregados)}${n("kits.pendientes", "Kits pendientes", i.kits.pendientes, true)}
      ${n("mensajes", "Mensajes confirmados", i.mensajes)}${n("pendientes", "Tareas pendientes", i.pendientes, true)}
    </div></section>
    ${i.problemas.n ? `<section class="bloque"><div class="bloque-tit"><h2>Problemas detectados</h2></div><div class="lista">${i.problemas.items.slice(0, 8).map((p) => tarjetaTarea(p, { compacta: true })).join("")}</div></section>` : ""}
    ${i.manana ? `<section class="bloque"><div class="bloque-tit"><h2>Mañana</h2><button class="btn-link" type="button" data-acc="fecha-ir" data-f="${sumarDiasISO(f, 1)}">Ver agenda</button></div><div class="tarjeta resumen-dia"><div class="dato"><b>${i.manana.total}</b><span>turnos</span></div><div class="dato"><b>${i.manana.sinConfirmar}</b><span>sin confirmar</span></div><div class="dato"><b>${i.manana.primera || "—"}</b><span>primera llegada</span></div></div>${i.manana.alertas.length ? `<div class="alertas">${i.manana.alertas.map((a) => `<div class="alerta-l">⚠️ ${esc(a)}</div>`).join("")}</div>` : ""}</section>` : ""}
    ${i.finanzas ? `<section class="bloque"><div class="bloque-tit"><h2>Resumen financiero</h2></div>${i.finanzas.error ? `<div class="aviso warn">No se pudieron leer los módulos de Pagos (${esc(i.finanzas.error)}).</div>` : `<div class="tarjeta filas" style="border:0">
      <div class="fila"><span>Cobros reales del día</span><b>${esc(formatearARS(i.finanzas.cobros))}</b></div>
      <div class="fila"><span>Efectivo · Transferencia · Otros</span><span>${esc(`${formatearARS(i.finanzas.efectivo)} · ${formatearARS(i.finanzas.transferencia)} · ${formatearARS(i.finanzas.otro)}`)}</span></div>
      <div class="fila"><span>Operaciones de cobro</span><span>${i.finanzas.operaciones}</span></div>
      <div class="fila"><span>Gastos registrados con fecha de hoy</span><b>${esc(formatearARS(i.finanzas.gastos))}</b></div>
      <div class="fila"><span>Saldo pendiente de kits abiertos</span><span>${esc(formatearARS(i.finanzas.saldoKits))}</span></div>
    </div><p class="pie" style="padding-top:8px">Datos tomados de Pagos y Gastos tal como están registrados. No se recalcula nada.</p>`}</section>` : ""}
    <p class="pie">Informe generado ${c.generadoMs ? `a las ${M.horaDeMs(c.generadoMs)}` : ""} por ${esc(c.por || "—")}${c.guardadoMs ? ` · guardado ${M.horaDeMs(c.guardadoMs)}` : ""}</p>`;
  }
  return `${volver()}<div class="cab"><div><span class="eyebrow">Cierre inteligente</span><h1>Cerrar jornada</h1><div class="sub">${esc(M.fechaLarga(f))}</div></div></div>
  <div class="btns" style="margin-bottom:16px">
    <button class="btn btn-pri" type="button" data-acc="cierre-generar">${c && c.estado === "ok" ? "Actualizar informe" : "Generar informe"}</button>
    ${c && c.estado === "ok" ? `<button class="btn btn-sec" type="button" data-acc="cierre-guardar">Guardar</button><button class="btn btn-sec" type="button" data-acc="cierre-pdf">${ic("i-download")} PDF</button><button class="btn btn-oro" type="button" data-acc="cierre-gimena">Preparar resumen para Gimena</button>` : ""}
  </div>
  ${cuerpo}`;
}
async function generarCierre(fecha = S.hoy) {
  S.cierre = { estado: "cargando", fecha };
  programar();
  try {
    const d = derivar();
    const { turnos } = fecha >= sumarDiasISO(S.hoy, -VENTANA_ATRAS) ? { turnos: d.turnos.filter((t) => t.fecha === fecha) } : await (async () => { await cargarFecha(fecha); return S.extra.get(fecha); })();
    const visitas = M.visitasDe(turnos);
    const man = sumarDiasISO(fecha, 1);
    const tMan = d.turnos.filter((t) => t.fecha === man);
    const pdMan = M.prepararDia({ fecha: man, visitas: M.visitasDe(tMan), turnos: tMan, kits: [], horarioConfig: S.horario, configBoxes: S.configBoxes, cristina: S.cristina[man], ahora: S.ahora });
    let kitsDelDia = [];
    try {
      const s = await getDocs(query(collection(db, "pedidosKit"), where("estado", "==", "entregado")));
      kitsDelDia = s.docs.map((x) => M.kitDesde(x.id, x.data(), S.ahora)).filter((k) => k.entregadoMs && fechaISOEnZona(k.entregadoMs) === fecha);
    } catch (_) {}
    kitsDelDia = kitsDelDia.concat(d.kits.filter((k) => k.creadoMs && fechaISOEnZona(k.creadoMs) === fecha));
    const contactosDelDia = Object.values(S.contactos).filter((c) => { const ms = M.msDe(c.enviadoAt); return ms && fechaISOEnZona(ms) === fecha; });
    let finanzas = null;
    if (puedeFinanzas()) {
      try {
        const [mov, gas] = await Promise.all([getDocs(query(collection(db, "cuentasMovimientos"), where("fechaCobro", "==", fecha))), getDocs(query(collection(db, "gastos"), where("fechaPagoEfectiva", "==", fecha))).catch(() => null)]);
        const f = { cobros: 0, efectivo: 0, transferencia: 0, otro: 0, operaciones: 0, gastos: 0, saldoKits: d.kits.reduce((t, k) => t + Math.max(0, k.saldo || 0), 0) };
        mov.forEach((x) => { const m = x.data(); const din = Number(m.dinero) || 0; f.cobros += din; f.efectivo += Number(m.medios?.efectivo) || 0; f.transferencia += Number(m.medios?.transferencia) || 0; f.otro += Number(m.medios?.otro) || 0; if (din > 0 && m.tipo !== "reversion") f.operaciones++; });
        gas?.forEach((x) => { const g = x.data(); if (g.anulado) return; f.gastos += Number(g.montoFijo ?? g.monto ?? 0) || 0; });
        finanzas = f;
      } catch (e) { finanzas = { error: textoError(e?.code || e?.message) }; }
    }
    const inf = M.informeCierre({ fecha, ahora: S.ahora, visitas, turnos, kitsAbiertos: d.kits, kitsDelDia, contactosDelDia, prioridadesAbiertas: fecha === S.hoy ? d.prioridades.filter((p) => p.nivel !== "resuelto") : [], manana: { total: pdMan.total, sinConfirmar: pdMan.sinConfirmar.length, primera: pdMan.primera, alertas: pdMan.alertas }, finanzas });
    S.cierre = { estado: "ok", fecha, inf, generadoMs: Date.now(), por: quien() };
  } catch (e) { console.error(e); S.cierre = { estado: "error", fecha, error: e?.message || "error" }; }
  invalidar($("#v-cierre"));
  programar();
}
function itemsInforme(k) {
  const i = S.cierre?.inf; if (!i) return null;
  const v = k.split(".").reduce((o, p) => o?.[p], i);
  return v;
}
const TIT_INF = { programadas: "Turnos programados", atendidas: "Atendidas con registro", sinRegistro: "Sin registro de asistencia", canceladas: "Cancelaciones", ausencias: "Ausencias", sinDetalle: "Sesiones sin detalle", "kits.solicitados": "Kits solicitados hoy", "kits.preparados": "Kits listos para entregar", "kits.entregados": "Kits entregados hoy", "kits.pendientes": "Kits pendientes", mensajes: "Mensajes confirmados", pendientes: "Tareas pendientes" };
function listaRegistros(k) {
  const v = itemsInforme(k);
  if (!v) return;
  const filas = v.items.map((x) => {
    if (x.coleccion === "pedidosKit" || x.etapa) return `<button class="res-busq" type="button" data-acc="abrir" data-k="${esc(x.key)}"><span><b>${esc(x.nombre)}</b><small>${esc(x.etapaTxt)} · ${esc(x.totalTexto)}</small></span></button>`;
    if (x.titulo) return `<div class="res-busq"><span><b>${esc(x.titulo)}</b><small>${esc(x.porque || "")}</small></span></div>`;
    if (x.tipoMensaje) return `<div class="res-busq"><span><b>${esc(x.tipoMensaje)}</b><small>${esc(x.coleccion)} · ${x.enviadoAt ? M.horaDeMs(M.msDe(x.enviadoAt)) : ""}</small></span></div>`;
    return `<button class="res-busq" type="button" data-acc="abrir" data-k="${esc(x.key)}"><span><b>${esc(x.hora || "—")} · ${esc(x.nombre || "Sin nombre")}</b><small>${esc(x.servicio || "")}${x.box ? " · " + esc(x.box) : ""}</small></span></button>`;
  }).join("");
  modal({ titulo: TIT_INF[k] || "Registros", eyebrow: `${v.n} REGISTRO${v.n === 1 ? "" : "S"}`, cuerpo: filas || vacio("Sin registros") });
}

// ── Vista: Estadísticas ─────────────────────────────────────────────────
function vStats() {
  const t = S.stats.tipo;
  const x = S.stats.cache.get(t);
  const seg = `<div class="seg" role="group" aria-label="Período" style="margin-bottom:14px">${[["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"], ["anio", "Año"]].map(([k, n]) => `<button type="button" class="${t === k ? "on" : ""}" data-acc="stats-tipo" data-t="${k}">${n}</button>`).join("")}</div>`;
  const cab = `${volver()}<div class="cab"><div><span class="eyebrow">Productividad</span><h1>Estadísticas</h1>${x?.r ? `<div class="sub">${esc(x.r.etiqueta)} · comparado con ${esc(x.r.etiquetaAnt)}</div>` : ""}</div></div>${seg}`;
  if (!x || x.estado === "cargando") return cab + '<div class="cargando">Calculando con los datos reales…</div>';
  if (x.estado === "error") return cab + `<div class="aviso error">No se pudieron calcular (${esc(x.error)}). <button class="btn btn-sec btn-mini" type="button" data-acc="stats-recargar">Reintentar</button></div>`;
  const a = x.act, b = x.ant;
  const delta = (va, vb, inverso = false) => { const v = M.variacion(va, vb); if (v == null) return `<span class="delta igual">nuevo</span>`; return `<span class="delta ${inverso ? "inv " : ""}${v > 0 ? "sube" : v < 0 ? "baja" : "igual"}">${v > 0 ? "+" : ""}${v} %</span>`; };
  const kpi = (val, txt, vb, inv) => `<div class="tarjeta kpi"><b>${val}</b><span>${esc(txt)}</span><br>${delta(typeof val === "number" ? val : 0, vb, inv)}</div>`;
  const barras = (lista, fmt = (n) => n) => { const max = Math.max(1, ...lista.map(([, n]) => n)); return lista.length ? `<div class="tarjeta barras">${lista.slice(0, 8).map(([s, n]) => `<div class="barra-f" style="--p:${((n / max) * 100).toFixed(1)}%"><span>${esc(s)}</span><b>${esc(fmt(n))}</b><i></i></div>`).join("")}</div>` : vacio("Sin datos en este período"); };
  const ocup = a.minDisponibles ? Math.round((a.minOcupados / a.minDisponibles) * 100) : null;
  return cab + `
  <section class="bloque"><div class="kpis">
    ${kpi(a.atendidas, "Pacientes atendidas", b.atendidas)}${kpi(a.canceladas, "Cancelaciones", b.canceladas, true)}
    ${kpi(a.ausencias, "Ausencias registradas", b.ausencias, true)}${kpi(a.kitsEntregados, "Kits entregados", b.kitsEntregados)}
    ${kpi(a.pendientesResueltos, "Pendientes resueltos", b.pendientesResueltos)}<div class="tarjeta kpi"><b>${ocup == null ? "—" : ocup + " %"}</b><span>Ocupación de boxes</span><br><span class="delta igual">${Math.round(a.minOcupados / 60)} h de ${Math.round(a.minDisponibles / 60)} h</span></div>
  </div></section>
  <section class="bloque"><div class="bloque-tit"><h2>Conclusiones</h2></div><div class="tarjeta">${x.conc.map((c) => `<div class="conclusion"><span aria-hidden="true">💡</span><span>${esc(c)}</span></div>`).join("")}</div></section>
  <section class="bloque"><div class="bloque-tit"><h2>Tratamientos más realizados</h2></div>${barras(a.tratamientos)}</section>
  <section class="bloque"><div class="bloque-tit"><h2>Horarios con más demanda</h2></div>${barras(a.horas.map(([h, n]) => [`${h}:00 h`, n]))}</section>
  <section class="bloque"><div class="bloque-tit"><h2>Días con más turnos</h2></div>${barras(a.dias)}</section>
  <section class="bloque"><div class="bloque-tit"><h2>Boxes más utilizados</h2></div>${barras(a.boxes, (m) => `${Math.round(m / 6) / 10} h`)}</section>
  <section class="bloque"><div class="bloque-tit"><h2>Duración real por tratamiento</h2></div>${a.duracionPromedio.length ? barras(a.duracionPromedio.map(([s, m, n]) => [`${s} (${n} registros)`, m]), (m) => `${m} min`) : vacio("Sin datos suficientes", "Se calcula con al menos 3 atenciones con inicio y fin registrados en la app.")}</section>
  <p class="pie">Cuentan los turnos no cancelados cuyo horario ya pasó. ${a.conRegistro} de ${a.atendidas} tienen llegada, atención o detalle registrado.</p>`;
}
async function cargarStats(forzar = false) {
  const tipo = S.stats.tipo;
  if (!forzar && S.stats.cache.get(tipo)?.estado === "ok") return;
  S.stats.cache.set(tipo, { estado: "cargando" });
  programar();
  try {
    const r = M.rangoPeriodo(tipo, S.hoy);
    const desde = r.anterior.desde, hasta = r.hasta;
    const ctx = { configBoxes: S.configBoxes };
    const partes = await Promise.all(["reservas", "consultas", "reservasDepi"].map((c) => getDocs(query(collection(db, c), where("fecha", ">=", desde), where("fecha", "<=", hasta))).then((s) => s.docs.map((d) => M.turnoDesde(c, d.id, d.data(), ctx)))));
    const turnos = partes.flat();
    let entregados = [];
    try { entregados = (await getDocs(query(collection(db, "pedidosKit"), where("estado", "==", "entregado")))).docs.map((d) => M.kitDesde(d.id, d.data(), Date.now())); } catch (_) {}
    let resueltos = [];
    try { resueltos = (await getDocs(query(collection(db, "inteligentePendientes"), where("ms", ">=", M.instanteAR(desde, "00:00"))))).docs.map((d) => d.data()).filter((x) => x.estado === "resuelto"); } catch (_) {}
    const enRango = (ms, a, z) => ms && fechaISOEnZona(ms) >= a && fechaISOEnZona(ms) <= z;
    const calc = (a, z) => M.estadisticas({ turnos, desde: a, hasta: z, ahora: Date.now(), horarioConfig: S.horario, configBoxes: S.configBoxes, kitsEntregados: entregados.filter((k) => enRango(k.entregadoMs, a, z)).length, pendientesResueltos: resueltos.filter((x) => enRango(x.ms, a, z)).length });
    const act = calc(r.desde, r.hasta), ant = calc(r.anterior.desde, r.anterior.hasta);
    S.stats.cache.set(tipo, { estado: "ok", r, act, ant, conc: M.conclusiones(act, ant, r.etiqueta.charAt(0).toUpperCase() + r.etiqueta.slice(1), r.etiquetaAnt) });
  } catch (e) { S.stats.cache.set(tipo, { estado: "error", error: textoError(e?.code || e?.message) }); }
  programar();
}

// ── Vista: Notificaciones ───────────────────────────────────────────────
function vNotif() {
  const p = S.prefs;
  const sw = (k, t, s) => `<div class="ajuste"><div><b>${esc(t)}</b><span>${esc(s)}</span></div><label class="interruptor"><input type="checkbox" data-pref="${k}" ${p[k] ? "checked" : ""} aria-label="${esc(t)}"><span></span></label></div>`;
  return `${volver()}<div class="cab"><div><span class="eyebrow">Centro de avisos</span><h1>Notificaciones</h1></div></div>
  <section class="bloque"><div class="tarjeta" style="padding:14px"><div id="estado-permiso" class="aviso info">${esc(S.permisoTxt || "Verificando el permiso de notificaciones…")}</div>
    <div class="btns" style="margin-top:10px">${nativo ? `<button class="btn btn-pri btn-mini" type="button" data-acc="notif-permiso">Activar notificaciones</button><button class="btn btn-sec btn-mini" type="button" data-acc="notif-ajustes">Sonido y vibración (Android)</button>` : ""}</div></div></section>
  <section class="bloque"><div class="bloque-tit"><h2>Qué avisar</h2></div><div class="tarjeta">
    ${sw("kits", "Nuevos pedidos de kit", "Con la app cerrada también (aviso del servidor)")}
    ${sw("depi", "Turnos de depilación", "Con la app cerrada también (aviso del servidor)")}
    ${sw("reservas", "Nuevas reservas de hoy y mañana", "Mientras la app está abierta")}
    ${sw("cambios", "Cambios y cancelaciones", "Mientras la app está abierta")}
    ${sw("llegadas", "Próximas llegadas", "Aviso programado en el teléfono, sin nombres")}
    ${sw("tareas", "Tareas importantes", "Mensajes sin confirmar y urgencias, al volver a la app")}
    ${sw("cierre", "Recordatorio de cierre de jornada", "Aviso programado en el teléfono")}
  </div></section>
  <section class="bloque"><div class="bloque-tit"><h2>Tiempos</h2></div><div class="tarjeta">
    <div class="ajuste"><div><b>Anticipación de llegadas</b><span>Minutos antes del turno</span></div><input type="number" min="5" max="120" step="5" value="${p.anticipacion}" data-pref-num="anticipacion" aria-label="Minutos de anticipación"></div>
    <div class="ajuste"><div><b>Recordatorio de cierre</b><span>Hora del aviso</span></div><input type="time" value="${esc(p.horaCierre)}" data-pref-txt="horaCierre" aria-label="Hora del recordatorio de cierre"></div>
    <div class="ajuste"><div><b>Silencio desde</b><span>Sin avisos en este horario</span></div><input type="time" value="${esc(p.silencioDesde)}" data-pref-txt="silencioDesde" aria-label="Silencio desde"></div>
    <div class="ajuste"><div><b>Silencio hasta</b><span></span></div><input type="time" value="${esc(p.silencioHasta)}" data-pref-txt="silencioHasta" aria-label="Silencio hasta"></div>
  </div></section>
  <section class="bloque"><div class="bloque-tit"><h2>Alertas de llegada en pantalla</h2></div><div class="tarjeta">
    <div class="ajuste"><div><b>Umbrales (minutos)</b><span>Avisos visuales progresivos. Se comparten entre dispositivos.</span></div><input type="text" inputmode="numeric" value="${esc((S.config.alertas || M.UMBRALES_DEFECTO).join(", "))}" data-umbrales aria-label="Umbrales de alerta" style="width:120px"></div>
  </div></section>
  <p class="pie">En la pantalla bloqueada los avisos no muestran nombres ni datos de pacientes.${!nativo ? "<br>Las notificaciones del teléfono funcionan en la app de Android." : ""}</p>`;
}
document.addEventListener("change", async (ev) => {
  const t = ev.target;
  if (t.dataset.pref) { S.prefs[t.dataset.pref] = t.checked; guardarPrefs(); }
  else if (t.dataset.prefNum) { const n = Math.max(5, Math.min(120, Math.round(Number(t.value) || 15))); S.prefs[t.dataset.prefNum] = n; t.value = n; guardarPrefs(); }
  else if (t.dataset.prefTxt) { if (M.horaValida(t.value)) { S.prefs[t.dataset.prefTxt] = t.value; guardarPrefs(); } }
  else if (t.hasAttribute("data-umbrales")) {
    const nums = t.value.split(/[^\d]+/).map(Number).filter((n) => n > 0 && n <= 180);
    if (nums.length !== 3) { toast("Escribí tres números, por ejemplo: 30, 15, 5"); t.value = (S.config.alertas || M.UMBRALES_DEFECTO).join(", "); return; }
    try { await setDoc(doc(db, "configuracion", "mimarInteligente"), { alertas: nums.sort((a, b) => b - a), actualizadoPor: quien(), updatedAt: serverTimestamp() }, { merge: true }); toast("Umbrales guardados"); }
    catch (e) { toast("No se pudo guardar: " + textoError(e?.code)); t.value = (S.config.alertas || M.UMBRALES_DEFECTO).join(", "); }
  }
});
function guardarPrefs() {
  local.guardar("mi.notif", S.prefs);
  programarAvisosLocales();
  if (S.tokenDocId) setDoc(doc(db, "deviceTokens", S.tokenDocId), { prefs: S.prefs, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
  toast("Preferencias guardadas");
}

// ── Acciones (delegación) ───────────────────────────────────────────────
document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-acc]");
  if (!b || b.disabled) return;
  const a = b.dataset.acc, k = b.dataset.k;
  switch (a) {
    case "ir": ir(b.dataset.v); break;
    case "ir-pend": S.filtroPend = b.dataset.n === "todos" ? "todos" : b.dataset.n; S.filtroTipo = "todos"; ir("pendientes"); break;
    case "ir-pend-tipo": S.filtroPend = "todos"; S.filtroTipo = b.dataset.t; ir("pendientes"); break;
    case "ir-kits": S.filtroKits = b.dataset.f; ir("kits"); break;
    case "scroll": document.getElementById(b.dataset.a)?.scrollIntoView({ behavior: "smooth", block: "start" }); break;
    case "filtro-pend": S.filtroPend = b.dataset.n; programar(); break;
    case "filtro-tipo": S.filtroTipo = b.dataset.t; programar(); break;
    case "filtro-kit": S.filtroKits = b.dataset.f; if (b.dataset.f === "cerrados") S.kitsCerrados = null; programar(); break;
    case "fecha": S.agendaFecha = b.dataset.f; programar(); break;
    case "fecha-ir": S.agendaFecha = b.dataset.f; ir("agenda"); break;
    case "recargar-fecha": S.extra.delete(b.dataset.f); programar(); break;
    case "modo-lt": S.agendaModo = b.dataset.m; programar(); break;
    case "abrir": abrir(k, b.dataset.sec); break;
    case "rec": await registrarRecepcion(k, b.dataset.campo); break;
    case "tarea-rec": await registrarRecepcion(k, b.dataset.campo); break;
    case "asignar": await asignarDesdeTarea(k); break;
    case "wa": abrirWhatsApp(k, b.dataset.tipo); break;
    case "envio": await responderEnvio(b.dataset.id, b.dataset.r); break;
    case "envio-mas": ir("pendientes"); S.filtroTipo = "envio"; programar(); break;
    case "tarea-menu": await menuTarea(b.dataset.id); break;
    case "tarea-reabrir": await estadoTarea(b.dataset.id, null); break;
    case "kit-etapa": await cambiarEtapaKit(b.dataset.id, b.dataset.e); break;
    case "nota-nueva": nuevaNota(); break;
    case "nota-estado": await estadoNota(b.dataset.id, b.dataset.e); break;
    case "relevo-filtro": S.relevoFiltro = b.dataset.f; programar(); break;
    case "cierre-generar": await generarCierre(); break;
    case "cierre-guardar": await guardarCierre(b); break;
    case "cierre-pdf": await exportarPDF(b); break;
    case "cierre-gimena": resumenGimena(); break;
    case "inf-lista": listaRegistros(k); break;
    case "stats-tipo": S.stats.tipo = b.dataset.t; cargarStats(); programar(); break;
    case "stats-recargar": cargarStats(true); break;
    case "notif-permiso": await pedirPermisoNotif(); break;
    case "notif-ajustes": P().FcmPlugin?.openNotificationSettings?.(); break;
    case "operadora": elegirOperadora(); break;
    case "tema": elegirTema(); break;
    case "duena": configurarDuena(); break;
    case "actualizar": buscarActualizacion({ manual: true }); break;
    case "salir": salir(); break;
    case "resuscribir": cerrarTodos(); suscribir(); toast("Reconectando…"); break;
    case "update-instalar": instalarActualizacion(b); break;
    case "update-luego": banda("actualizacion", null); break;
    default: break;
  }
});

// ── Quién usa la app / tema ─────────────────────────────────────────────
async function elegirOperadora() {
  const v = await elegir({ titulo: "¿Quién está usando la app?", eyebrow: "RESPONSABLE", texto: "Se guarda como responsable de cada acción (llegadas, detalles, kits, notas). Podés cambiarlo cuando quieras tocando el círculo de arriba.", opciones: M.PROFESIONALES.map((p) => ({ v: p, t: p, d: p === "Gimena" ? "Ve también los datos de pagos" : "Sin datos financieros", icono: "👤" })) });
  if (!v) return;
  S.operadora = v; local.guardar("mi.operadora", v);
  invalidar($("#v-" + S.vista)); tocar();
  toast(`Ahora usa la app: ${v}`);
}
async function elegirTema() {
  const v = await elegir({ titulo: "Apariencia", opciones: [{ v: "auto", t: "Automática", d: "Según el teléfono", icono: "📱" }, { v: "claro", t: "Clara", icono: "☀️" }, { v: "oscuro", t: "Oscura", icono: "🌙" }] });
  if (!v) return;
  local.guardar("mi.tema", v);
  aplicarTema();
  invalidar($("#v-mas")); programar();
}
function aplicarTema() {
  const t = local.leer("mi.tema", "auto");
  const o = t === "oscuro" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.tema = o ? "oscuro" : "claro";
  document.querySelector('meta[name="theme-color"]').content = o ? "#0f1714" : "#173e33";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", aplicarTema);
aplicarTema();

// ── Abrir registro (turno o kit) ────────────────────────────────────────
function abrir(key, seccion) {
  if (!key) return;
  if (key.startsWith("pedidosKit::")) return abrirKit(key.split("::")[1]);
  return abrirTurno(key, seccion);
}
// Busca la visita a la que pertenece un turno (para mostrar todos sus tramos).
function visitaDeKey(key) {
  const d = derivar();
  let v = d.visitas.find((x) => x.key === key || x.tramos.some((t) => t.key === key));
  if (!v) for (const [, x] of S.extra) { const vs = M.visitasDe(x.turnos || []); v = vs.find((y) => y.key === key || y.tramos.some((t) => t.key === key)); if (v) break; }
  return v || null;
}
async function abrirTurno(key, seccion) {
  let v = visitaDeKey(key);
  if (!v) {
    const [col, id] = key.split("::");
    const m0 = modal({ titulo: "Abriendo turno…", eyebrow: "TURNO", cuerpo: '<div class="cargando">Buscando el registro…</div>' });
    try {
      const s = await getDoc(doc(db, col, id));
      if (!m0.abierto) return;
      m0.cerrar("reemplazo");
      if (!s.exists()) { modal({ titulo: "Registro eliminado", eyebrow: "TURNO", cuerpo: `<div class="aviso warn">Este turno ya no existe en la agenda. Puede haber sido eliminado.</div><div class="sec"><div class="sec-t">Historial</div><div data-hist></div></div>` }); cargarHistorial(col, id, modalArriba()); return; }
      v = M.visitasDe([M.turnoDesde(col, id, s.data(), { configBoxes: S.configBoxes })])[0];
    } catch (e) { m0.cuerpo.innerHTML = `<div class="aviso error">No se pudo abrir (${esc(textoError(e?.code))}).</div>`; return; }
  }
  const m = modal({ titulo: v.nombre || "Sin nombre registrado", eyebrow: `${v.esDepi ? "DEPILACIÓN" : v.esConsulta ? "CONSULTA INICIAL" : "TURNO"} · ${M.etiquetaDia(v.fecha, S.hoy).toUpperCase()} ${v.hora || ""}`, cuerpo: '<div class="cargando"></div>' });
  m.datos = { key: v.key, visto: v, token: Symbol("detalle") };
  pintarTurno(m, v);
  cargarResumenPaciente(m, v);
  cargarHistorial(v.coleccion, v.id, m);
  if (seccion === "detalle") setTimeout(() => m.el.querySelector("[data-det]")?.focus(), 120);
  // Si el turno cambia en otro dispositivo mientras está abierto, se avisa
  // sin pisar lo que se está escribiendo.
  const verCambios = () => {
    if (!m.abierto) return;
    const nv = visitaDeKey(v.key);
    if (!nv) return;
    const firma = (x) => JSON.stringify([x.recepcion, x.profesional, x.activa, x.fecha, x.hora, x.tramos.map((t) => [t.detalle, t.detalle2])]);
    if (firma(nv) !== firma(m.datos.visto)) {
      const escribiendo = m.el.querySelector("textarea:focus");
      if (!escribiendo) { m.datos.visto = nv; pintarTurno(m, nv, true); }
      else m.el.querySelector("[data-cambio]")?.removeAttribute("hidden");
    }
  };
  m.datos.intervalo = setInterval(verCambios, 1500);
  const cerrar0 = m.cerrar.bind(m);
  m.cerrar = (motivo) => { clearInterval(m.datos.intervalo); cerrar0(motivo); };
}
function pintarTurno(m, v, conservarDinamicos = false) {
  const est = estadoV(v);
  const e = M.ESTADOS[est];
  const r = v.recepcion;
  const rec = [];
  if (v.activa && v.valida) {
    if (!r.llegadaMs && !r.ausenteMs) rec.push(`<button class="btn btn-sec" type="button" data-acc="rec" data-campo="llegadaMs" data-k="${esc(v.key)}">Registrar llegada</button>`);
    if (!r.inicioMs && !r.ausenteMs) rec.push(`<button class="btn btn-pri" type="button" data-acc="rec" data-campo="inicioMs" data-k="${esc(v.key)}">Iniciar atención</button>`);
    if (r.inicioMs && !r.finMs) rec.push(`<button class="btn btn-pri" type="button" data-acc="rec" data-campo="finMs" data-k="${esc(v.key)}">Finalizar atención</button>`);
    if (!r.llegadaMs && !r.ausenteMs && v.inicioMs <= S.ahora + M.HORA) rec.push(`<button class="btn btn-sec" type="button" data-acc="rec" data-campo="ausenteMs" data-k="${esc(v.key)}">No asistió</button>`);
    if (!r.confirmadaMs && v.inicioMs > S.ahora) rec.push(`<button class="btn btn-sec" type="button" data-acc="rec" data-campo="confirmadaMs" data-k="${esc(v.key)}">Paciente confirmó</button>`);
  }
  const marcas = [["confirmadaMs", "Confirmó"], ["llegadaMs", "Llegó"], ["inicioMs", "Inició atención"], ["finMs", "Finalizó"], ["ausenteMs", "No asistió"]].filter(([c]) => r[c]).map(([c, t]) => `<span class="chip t-${c === "ausenteMs" ? "rojo" : "verde"}">${t} ${M.horaDeMs(r[c])}</span>`).join("");
  const det = v.tramos.filter((t) => !t.esDepi).map((t) => campoDetalle(t)).join("");
  const htmlRes = conservarDinamicos ? m.el.querySelector("[data-resumen]")?.innerHTML : null;
  const htmlHist = conservarDinamicos ? m.el.querySelector("[data-hist]")?.innerHTML : null;
  m.cuerpo.innerHTML = `
    <div class="aviso warn" data-cambio hidden>Este turno se actualizó en otro dispositivo. <button class="btn btn-sec btn-mini" type="button" data-recargar-det>Ver lo nuevo</button></div>
    <div class="sec"><div class="chips">${chip(e.txt, e.tono)}${marcas}</div>${r.por ? `<p class="pie" style="text-align:left;padding:6px 0 0">Último registro: ${esc(r.por)}</p>` : ""}</div>
    ${rec.length ? `<div class="sec"><div class="sec-t">Asistencia y atención</div><div class="acciones-rec">${rec.join("")}</div></div>` : ""}
    ${!v.valida ? `<div class="sec aviso error">Este turno tiene ${esc(v.problemas.join(" y "))}. Corregilo desde la agenda del panel para que se ubique bien.</div>` : ""}
    <div class="sec"><div class="sec-t">Datos del turno</div><div class="filas">
      <div class="fila"><span>Fecha</span><span>${esc(M.fechaLarga(v.fecha))}</span></div>
      <div class="fila"><span>Horario</span><span>${esc(v.hora || "—")} a ${esc(v.finMs ? M.horaDeMs(v.finMs) : "—")}${v.tramos.some((t) => t.duracionEstimada) ? " (duración estimada)" : ""}</span></div>
      <div class="fila"><span>Tratamiento</span><span>${esc(v.servicio || "Sin registrar")}</span></div>
      <div class="fila"><span>Box</span><span>${esc(v.box || "Sin asignar")}</span></div>
      ${v.esDepi ? "" : `<div class="fila"><span>Profesional</span><select data-prof="${esc(v.key)}" aria-label="Profesional responsable"><option value="">Sin asignar</option>${M.PROFESIONALES.map((p) => `<option ${v.profesional === p ? "selected" : ""}>${p}</option>`).join("")}</select></div>`}
      <div class="fila"><span>Teléfono</span><span>${v.telefono ? esc(v.telefono) + (v.principal.telefonoDeFicha ? " (de la ficha)" : "") : "Sin registrar"}</span></div>
      <div class="fila"><span>Estado del turno</span><span>${v.activa ? "Activo" : "Cancelado"}</span></div>
    </div></div>
    <div class="sec"><div class="sec-t">Resumen de la paciente</div><div data-resumen>${htmlRes || '<div class="esqueleto" style="height:120px"></div>'}</div></div>
    ${det ? `<div class="sec"><div class="sec-t">Detalle de la sesión</div>${det}</div>` : ""}
    <div class="sec"><div class="sec-t">Historial del registro</div><div data-hist>${htmlHist || '<div class="cargando"></div>'}</div></div>`;
  m.pie(`${v.telefono ? `<button class="btn btn-wa" type="button" data-acc="wa" data-k="${esc(v.key)}">${icWA()} Preparar WhatsApp</button>` : ""}<button class="btn btn-sec" type="button" data-aviso-gimena>Avisar a Gimena</button>`);
  m.el.querySelector("[data-recargar-det]")?.addEventListener("click", () => { const nv = visitaDeKey(v.key); if (nv) { m.datos.visto = nv; pintarTurno(m, nv, true); } });
  m.el.querySelector("[data-aviso-gimena]").onclick = () => abrirAvisoGimena({ coleccion: v.coleccion, docId: v.id, ocurrencia: { fecha: v.fecha, hora: v.hora }, nombreEvento: v.nombre, texto: `Aviso de Mimar T Inteligente:\n\n${v.nombre || "Paciente"} · ${M.etiquetaDia(v.fecha, S.hoy)} ${v.hora} hs${v.servicio ? ` · ${v.servicio}` : ""}${v.box ? ` · ${v.box}` : ""}.\nEstado: ${e.txt}.\n\n` });
  m.el.querySelector("[data-prof]")?.addEventListener("change", (ev) => asignarProfesional(v, ev.target.value || null, ev.target));
  enlazarDetalles(m, v);
}
// ── Detalle de sesión con borrador y control de cambios simultáneos ─────
const claveBorrador = (t, campo) => `mi.borrador.${t.coleccion}.${t.id}.${campo}`;
function campoDetalle(t) {
  const campos = [["detalleSesion", t.detalle, t.duo ? `Paciente 1 · ${t.nombre || ""}` : ""]];
  if (t.duo) campos.push(["detalleSesion2", t.detalle2, `Paciente 2 · ${t.duoNombre2 || ""}`]);
  return campos.map(([campo, valor, et]) => {
    const b = local.leer(claveBorrador(t, campo));
    const conBorrador = b && b.texto !== valor;
    return `<div style="margin-bottom:12px" data-campo-det="${esc(t.key)}|${campo}">
      ${t.servicio || et ? `<div class="lbl" style="margin-top:4px">${esc([t.hora, t.servicio, t.box, et].filter(Boolean).join(" · "))}</div>` : ""}
      ${conBorrador ? `<div class="borrador"><span>📝 Borrador sin guardar recuperado</span><button class="btn-link" type="button" data-descartar>Descartar</button></div>` : ""}
      <textarea data-det rows="4" placeholder="Qué se hizo en la sesión…" data-base="${esc(valor)}">${esc(conBorrador ? b.texto : valor)}</textarea>
      <div class="btns" style="margin-top:8px"><button class="btn btn-pri btn-mini" type="button" data-guardar-det>Guardar detalle</button></div>
    </div>`;
  }).join("");
}
function enlazarDetalles(m, v) {
  m.el.querySelectorAll("[data-campo-det]").forEach((box) => {
    const [key, campo] = box.dataset.campoDet.split("|");
    const t = v.tramos.find((x) => x.key === key);
    const ta = box.querySelector("textarea");
    let tmr = null;
    ta.addEventListener("input", () => { clearTimeout(tmr); tmr = setTimeout(() => { if (ta.value !== ta.dataset.base) local.guardar(claveBorrador(t, campo), { texto: ta.value, ms: Date.now() }); else local.borrar(claveBorrador(t, campo)); }, 250); });
    box.querySelector("[data-descartar]")?.addEventListener("click", () => { local.borrar(claveBorrador(t, campo)); ta.value = ta.dataset.base; box.querySelector(".borrador")?.remove(); });
    box.querySelector("[data-guardar-det]").addEventListener("click", (ev) => guardarDetalle(t, campo, ta, ev.currentTarget));
  });
}
async function guardarDetalle(t, campo, ta, btn) {
  const texto = ta.value.trim();
  const base = ta.dataset.base;
  btn.disabled = true; btn.textContent = "Guardando…";
  try {
    const ref = doc(db, t.coleccion, t.id);
    const r = await runTransaction(db, async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists()) return { error: "El turno ya no existe." };
      const actual = String(s.data()[campo] || "");
      if (actual !== base && actual.trim() !== texto) return { conflicto: actual };
      tx.update(ref, { [campo]: texto, detalleActualizadoPor: quien(), detalleActualizadoMs: Date.now() });
      return { ok: true };
    });
    if (r.error) throw new Error(r.error);
    if (r.conflicto !== undefined) {
      const v = await elegir({ titulo: "Otra persona cambió este detalle", eyebrow: "CAMBIOS SIMULTÁNEOS", texto: `Mientras escribías se guardó otra versión:\n«${r.conflicto.slice(0, 300)}${r.conflicto.length > 300 ? "…" : ""}»`, opciones: [{ v: "unir", t: "Unir los dos textos", d: "Queda lo guardado y abajo lo tuyo" }, { v: "mio", t: "Guardar el mío", d: "Reemplaza lo que guardó la otra persona", peligro: true }, { v: "suyo", t: "Quedarme con el guardado", d: "Tu texto queda como borrador" }] });
      if (v === "unir" || v === "mio") { ta.dataset.base = r.conflicto; if (v === "unir") ta.value = `${r.conflicto.trim()}\n\n${texto}`; btn.disabled = false; btn.textContent = "Guardar detalle"; return guardarDetalle(t, campo, ta, btn); }
      if (v === "suyo") { local.guardar(claveBorrador(t, campo), { texto, ms: Date.now() }); ta.value = r.conflicto; ta.dataset.base = r.conflicto; }
      return;
    }
    local.borrar(claveBorrador(t, campo));
    ta.dataset.base = texto;
    ta.closest("[data-campo-det]")?.querySelector(".borrador")?.remove();
    toast("Detalle guardado. Ya se ve en la agenda del panel.");
  } catch (e) {
    toast(`No se pudo guardar: ${textoError(e?.code || e?.message)}. Tu texto quedó guardado como borrador.`);
    local.guardar(claveBorrador(t, campo), { texto: ta.value, ms: Date.now() });
  } finally { btn.disabled = false; btn.textContent = "Guardar detalle"; }
}
async function cargarResumenPaciente(m, v) {
  const tok = m.datos.token;
  const el = () => (m.abierto && m.datos.token === tok ? m.el.querySelector("[data-resumen]") : null);
  try {
    const qs = [];
    for (const col of ["reservas", "consultas"]) {
      if (v.dni) qs.push(getDocs(query(collection(db, col), where("dni", "==", v.dni))).then((s) => s.docs.map((d) => M.turnoDesde(col, d.id, d.data(), { configBoxes: S.configBoxes }))));
      else if (v.nombre) qs.push(getDocs(query(collection(db, col), where("nombre", "==", v.nombre))).then((s) => s.docs.map((d) => M.turnoDesde(col, d.id, d.data(), { configBoxes: S.configBoxes }))));
    }
    const turnos = (await Promise.all(qs)).flat().filter((t) => t.pacienteKey === v.pacienteKey);
    const kits = derivar().kits.filter((k) => (v.dni && k.dni === v.dni) || (!v.dni && k.nombre === v.nombre));
    const r = M.resumenPaciente({ turnos, kits, ahora: S.ahora });
    const x = el(); if (!x) return;
    x.innerHTML = `<div class="filas">
      <div class="fila"><span>Última sesión</span><span>${r.ultima ? `${esc(M.fechaCorta(r.ultima.fecha))} · ${esc(r.ultima.servicio || "—")}${r.ultima.profesional ? ` · ${esc(r.ultima.profesional)}` : ""}${r.ultima.registrada ? "" : " (sin registro de asistencia)"}` : "Sin sesiones anteriores"}</span></div>
      <div class="fila"><span>Próxima sesión</span><span>${r.proxima ? `${esc(M.etiquetaDia(r.proxima.fecha, S.hoy))} ${esc(r.proxima.hora)} · ${esc(r.proxima.servicio || "")}` : "Sin turnos futuros"}</span></div>
      <div class="fila"><span>Sesiones de tratamiento</span><span>${r.sesionesPasadas} pasadas · ${r.sesionesConRegistro} con registro</span></div>
      <div class="fila"><span>Sesiones agendadas</span><span>${r.pendientesAgendadas}</span></div>
      <div class="fila"><span>Tratamiento actual</span><span>${esc(r.tratamientoActual || "—")}</span></div>
      ${r.kits.length ? `<div class="fila"><span>Kit</span><span>${esc(r.kits[0].etapaTxt)} · ${esc(r.kits[0].items.map((l) => l.nombre).join(", ").slice(0, 60))}${puedeFinanzas() && r.kits[0].saldo > 0 ? ` · debe ${esc(r.kits[0].saldoTexto)}` : ""}</span></div>` : ""}
    </div>
    ${r.detallesAnteriores.length ? `<div class="lbl">Detalles anteriores</div>${r.detallesAnteriores.map((dd) => `<div class="texto-largo" style="margin-bottom:6px"><small class="muted">${esc(M.fechaCorta(dd.fecha))} · ${esc(dd.servicio || "")}${dd.profesional ? ` · ${esc(dd.profesional)}` : ""}</small>\n${esc(dd.texto.slice(0, 400))}</div>`).join("")}` : ""}
    ${r.proximos.length > 1 ? `<div class="lbl">Próximos turnos</div><div class="filas">${r.proximos.map((p) => `<div class="fila"><span>${esc(M.etiquetaDia(p.fecha, S.hoy))} ${esc(p.hora)}</span><span>${esc(p.servicio || "")}</span></div>`).join("")}</div>` : ""}
    ${v.dni ? `<div class="btns" style="margin-top:10px"><a class="btn btn-sec btn-mini" href="https://espaciomimart.com/admin.html?ficha=${encodeURIComponent("dni:" + v.dni)}" target="_blank" rel="noopener">Ver ficha completa en el panel</a></div>` : ""}`;
  } catch (e) { const x = el(); if (x) x.innerHTML = `<div class="aviso warn">No se pudo armar el resumen (${esc(textoError(e?.code))}).</div>`; }
}
async function cargarHistorial(col, id, m) {
  const tok = m?.datos?.token;
  try {
    const s = await getDocs(query(collection(db, "activityLog"), where("coleccion", "==", col), where("docId", "==", id)));
    if (!m || !m.abierto || m.datos.token !== tok) return;
    const ev = s.docs.map((d) => { const x = d.data(); return { ...x, ms: M.msDe(x.timestamp) }; }).sort((a, b) => (b.ms || 0) - (a.ms || 0));
    const el = m.el.querySelector("[data-hist]");
    if (el) el.innerHTML = ev.length ? `<div class="historial">${ev.slice(0, 15).map((x) => `<div class="hito">${esc(x.resumen || x.tipo || "Cambio")}<small>${x.ms ? `${M.fechaCorta(fechaISOEnZona(x.ms))} ${M.horaDeMs(x.ms)}` : "sin fecha"}</small></div>`).join("")}</div>` : '<p class="muted" style="font-size:.88rem">Sin cambios registrados todavía.</p>';
  } catch (e) { const el = m?.abierto && m.datos.token === tok ? m.el.querySelector("[data-hist]") : null; if (el) el.innerHTML = `<p class="muted" style="font-size:.88rem">No se pudo cargar el historial (${esc(textoError(e?.code))}).</p>`; }
}

// ── Asistencia y atención (campo «recepcion» en el mismo turno) ─────────
const TXT_REC = { llegadaMs: "Llegada registrada", inicioMs: "Atención iniciada", finMs: "Atención finalizada", ausenteMs: "Marcada como ausente", confirmadaMs: "Asistencia confirmada" };
async function registrarRecepcion(key, campo) {
  const v = visitaDeKey(key);
  if (!v) { toast("No se encontró el turno."); return; }
  if (campo === "ausenteMs" && !(await confirmar({ titulo: `¿${v.nombre || "La paciente"} no asistió?`, texto: "Queda registrado como ausencia. Podés deshacerlo enseguida.", si: "Sí, no vino" }))) return;
  const ahora = Date.now();
  const cambios = { [`recepcion.${campo}`]: ahora, "recepcion.por": quien(), "recepcion.actualizadoMs": ahora };
  if (campo === "inicioMs" && !v.recepcion.llegadaMs) cambios["recepcion.llegadaMs"] = ahora;
  if (campo === "finMs" && !v.recepcion.inicioMs) cambios["recepcion.inicioMs"] = v.inicioMs && v.inicioMs < ahora ? v.inicioMs : ahora;
  const previos = v.tramos.map((t) => ({ t, rec: { ...t.recepcion } }));
  try {
    const b = writeBatch(db);
    v.tramos.forEach((t) => b.update(doc(db, t.coleccion, t.id), cambios));
    await b.commit();
    toast(`${TXT_REC[campo]} · ${v.nombre?.split(" ")[0] || ""}`, { accion: "Deshacer", alAccion: () => deshacerRecepcion(previos) });
    if (campo === "finMs" && v.sinDetalle.length) setTimeout(() => abrirTurno(v.key, "detalle"), 400);
  } catch (e) { toast(`No se pudo guardar: ${textoError(e?.code)}`); }
}
async function deshacerRecepcion(previos) {
  try {
    const b = writeBatch(db);
    previos.forEach(({ t, rec }) => b.update(doc(db, t.coleccion, t.id), { recepcion: { ...rec, por: quien(), actualizadoMs: Date.now() } }));
    await b.commit();
    toast("Se deshizo el registro");
  } catch (e) { toast("No se pudo deshacer: " + textoError(e?.code)); }
}
async function asignarProfesional(v, nombre, select) {
  const antes = v.profesional || "";
  try {
    const b = writeBatch(db);
    v.tramos.forEach((t) => b.update(doc(db, t.coleccion, t.id), { atendidoPor: nombre }));
    await b.commit();
    toast(nombre ? `Profesional: ${nombre}` : "Se quitó la profesional");
  } catch (e) { if (select) select.value = antes; toast(`No se pudo guardar: ${textoError(e?.code)}. Se dejó el valor anterior.`); }
}
async function asignarDesdeTarea(key) {
  const v = visitaDeKey(key);
  if (!v) return;
  const n = await elegir({ titulo: "¿Quién la atiende?", eyebrow: v.nombre || "", opciones: M.PROFESIONALES.map((p) => ({ v: p, t: p, icono: "👤" })) });
  if (n) asignarProfesional(v, n);
}

// ── Menú de una tarea ───────────────────────────────────────────────────
async function menuTarea(id) {
  const p = derivar().prioridades.find((x) => x.id === id);
  if (!p) return;
  const op = await elegir({ titulo: p.titulo, eyebrow: `${M.NIVELES[p.nivel].icono} ${M.NIVELES[p.nivel].txt.toUpperCase()}`, texto: p.porque, opciones: [
    { v: "resolver", t: "Marcar como resuelto", icono: "✅" },
    { v: "posponer", t: "Posponer", d: "1 hora, 3 horas o hasta mañana", icono: "⏰" },
    { v: "revisar", t: "Revisar más tarde", d: "Pasa a «Próximamente»", icono: "🔖" },
    { v: "responsable", t: "Asignar responsable", d: p.responsable ? `Ahora: ${p.responsable}` : "", icono: "👤" },
    ...(p.ref ? [{ v: "origen", t: "Ver origen", icono: "🔎" }, { v: "historial", t: "Consultar historial", icono: "🕑" }] : []),
  ] });
  if (!op) return;
  if (op === "origen" || op === "historial") return abrir(p.ref, op === "historial" ? "historial" : null);
  if (op === "resolver") return estadoTarea(id, { estado: "resuelto" }, p);
  if (op === "revisar") return estadoTarea(id, { estado: "revisar" }, p);
  if (op === "posponer") {
    const ma = M.instanteAR(sumarDiasISO(S.hoy, 1), "09:00");
    const h = await elegir({ titulo: "Posponer hasta…", opciones: [{ v: Date.now() + M.HORA, t: "Dentro de 1 hora" }, { v: Date.now() + 3 * M.HORA, t: "Dentro de 3 horas" }, { v: ma, t: "Mañana a las 9:00" }] });
    if (h) return estadoTarea(id, { estado: "pospuesto", hastaMs: h }, p);
  }
  if (op === "responsable") {
    const r = await elegir({ titulo: "Responsable", opciones: [...M.PROFESIONALES.map((x) => ({ v: x, t: x, icono: "👤" })), { v: "__quitar", t: "Sin responsable" }] });
    if (r) return estadoTarea(id, { responsable: r === "__quitar" ? null : r, estado: S.estadosPend[id]?.estado || "abierto" }, p);
  }
}
async function estadoTarea(pid, cambios, p = null) {
  const ref = doc(db, "inteligentePendientes", idSeguro(pid));
  try {
    if (!cambios) await setDoc(ref, { pid, estado: "abierto", hastaMs: null, por: quien(), ms: Date.now() }, { merge: true });
    else await setDoc(ref, { pid, ...cambios, por: quien(), ms: Date.now(), titulo: p?.titulo || S.estadosPend[pid]?.titulo || "", tipo: p?.tipo || "", ref: p?.ref || null }, { merge: true });
    toast(!cambios ? "Tarea reabierta" : cambios.estado === "resuelto" ? "Marcada como resuelta" : cambios.estado === "pospuesto" ? `Pospuesta hasta las ${M.horaDeMs(cambios.hastaMs)}` : cambios.estado === "revisar" ? "Para revisar más tarde" : "Responsable guardado");
  } catch (e) { toast(`No se pudo guardar: ${textoError(e?.code)}`); }
}

// ── Kits ────────────────────────────────────────────────────────────────
function kitPorId(id) { return derivar().kits.find((k) => k.id === id) || S.kitsCerrados?.items.find((k) => k.id === id) || null; }
async function abrirKit(id) {
  let k = kitPorId(id);
  if (!k) {
    try { const s = await getDoc(doc(db, "pedidosKit", id)); if (!s.exists()) { modal({ titulo: "Pedido eliminado", eyebrow: "KIT", cuerpo: '<div class="aviso warn">Este pedido ya no existe.</div>' }); return; } k = M.kitDesde(id, s.data(), Date.now()); }
    catch (e) { toast("No se pudo abrir el pedido: " + textoError(e?.code)); return; }
  }
  const m = modal({ titulo: k.nombre, eyebrow: `PEDIDO DE KIT · ${k.etapaTxt.toUpperCase()}`, cuerpo: "" });
  m.datos = { token: Symbol("kit"), visto: k };
  const pintar = (kk) => {
    const cs = M.controlesKit(kk, derivar().kits, S.ahora);
    const sig = SIGUIENTE_KIT[kk.etapa];
    m.cuerpo.innerHTML = `
      ${pasosKit(kk)}
      <div class="sec"><div class="chips">${chip(kk.etapaTxt, M.ETAPAS_KIT[kk.etapa].tono)}${kk.telefonoValido ? "" : chip("Sin teléfono válido", "rojo")}</div></div>
      ${cs.length ? `<div class="sec">${cs.map((c) => `<div class="aviso warn">⚠️ ${esc(c.txt)}${c.otroId ? ` <button class="btn btn-sec btn-mini" type="button" data-acc="abrir" data-k="pedidosKit::${esc(c.otroId)}">Ver el otro</button>` : ""}</div>`).join("")}</div>` : ""}
      <div class="sec"><div class="sec-t">Productos</div><div class="filas">${kk.items.map((l) => `<div class="fila"><span>${l.cantidad}× ${esc(l.nombre)}${l.precioUnitario != null ? ` <small class="muted">(${esc(formatearARS(l.precioUnitario))} c/u)</small>` : ""}</span><span>${l.sinPrecio ? '<span class="chip t-ambar">Sin precio</span>' : esc(formatearARS(l.subtotal))}</span></div>`).join("") || '<div class="fila"><span>Sin productos registrados</span></div>'}
        ${kk.descuento ? `<div class="fila"><span>Descuento</span><span>− ${esc(formatearARS(kk.descuento))}</span></div>` : ""}</div></div>
      ${puedeFinanzas() ? `<div class="sec"><div class="sec-t">Pago</div><div class="importes"><div><span>Total</span><b>${esc(kk.totalTexto)}</b></div><div><span>Abonado</span><b>${esc(kk.abonadoTexto)}</b></div><div class="${kk.saldo > 0 ? "debe" : ""}"><span>Saldo</span><b>${esc(kk.saldoTexto)}</b></div></div>${kk.pagos.length ? `<div class="filas" style="margin-top:8px">${kk.pagos.map((p) => `<div class="fila"><span>${esc(p.fecha ? M.fechaCorta(p.fecha) : "Sin fecha")}</span><span>${esc(formatearARS(p.monto))}</span></div>`).join("")}</div>` : ""}<p class="pie" style="text-align:left;padding:6px 0 0">Los pagos se cargan desde «Pedidos de kit» del panel y se sincronizan con Pagos.</p></div>` : ""}
      <div class="sec"><div class="sec-t">Datos</div><div class="filas">
        <div class="fila"><span>Pedido</span><span>${kk.creadoMs ? `${esc(M.fechaCorta(fechaISOEnZona(kk.creadoMs)))} ${M.horaDeMs(kk.creadoMs)}` : "Sin fecha"}</span></div>
        <div class="fila"><span>Teléfono</span><span>${esc(kk.telefono || "Sin registrar")}</span></div>
        ${kk.entrega ? `<div class="fila"><span>Entrega</span><span>${esc(kk.entrega)}</span></div>` : ""}
        ${kk.observaciones ? `<div class="fila"><span>Observaciones</span><span>${esc(kk.observaciones)}</span></div>` : ""}
      </div></div>
      <div class="sec"><div class="sec-t">Cambiar estado</div><div class="btns">${sig ? `<button class="btn btn-pri" type="button" data-acc="kit-etapa" data-id="${esc(kk.id)}" data-e="${sig[0]}">${esc(sig[1])}</button>` : ""}<button class="btn btn-sec" type="button" data-kit-otro>Otro estado…</button></div></div>
      <div class="sec"><div class="sec-t">Historial de cambios</div><div class="historial">${kk.historial.map((h) => `<div class="hito">${esc(M.ETAPAS_KIT[h.etapa]?.txt || h.etapa)}<small>${esc(M.fechaCorta(fechaISOEnZona(h.ms)))} ${M.horaDeMs(h.ms)} · ${esc(h.por || "—")}</small></div>`).join("") || ""}</div><div data-hist><div class="cargando"></div></div></div>`;
    m.pie(`${kk.telefonoValido ? `<button class="btn btn-wa" type="button" data-acc="wa" data-k="${esc(kk.key)}" data-tipo="${["listo", "avisada"].includes(kk.etapa) ? "kit_listo" : "kit_recibido"}">${icWA()} Preparar WhatsApp</button>` : ""}<button class="btn btn-sec" type="button" data-aviso-gimena>Avisar a Gimena</button>`);
    m.el.querySelector("[data-aviso-gimena]").onclick = () => abrirAvisoGimena({ coleccion: "pedidosKit", docId: kk.id, ocurrencia: null, nombreEvento: kk.nombre, texto: construirTextoAvisoDuenaKit({ nombre: kk.nombre, items: kk.items.map((l) => ({ ...l, subtotalCompleto: !l.sinPrecio })), totalTexto: kk.totalTexto, telefono: kk.telefono, fechaPedido: kk.creadoMs ? `${M.fechaCorta(fechaISOEnZona(kk.creadoMs))} ${M.horaDeMs(kk.creadoMs)}` : null, cantidadTotal: kk.cantidad }) });
    m.el.querySelector("[data-kit-otro]").onclick = async () => {
      const e = await elegir({ titulo: "Estado del pedido", opciones: Object.entries(M.ETAPAS_KIT).filter(([x]) => x !== kk.etapa).map(([x, y]) => ({ v: x, t: y.txt, peligro: x === "cancelado" })) });
      if (e) cambiarEtapaKit(kk.id, e);
    };
    cargarHistorial("pedidosKit", kk.id, m);
  };
  pintar(k);
  m.datos.intervalo = setInterval(() => { if (!m.abierto) return; const nk = kitPorId(id); if (nk && JSON.stringify([nk.etapa, nk.pagos, nk.historial.length, nk.totalRegistrado]) !== JSON.stringify([m.datos.visto.etapa, m.datos.visto.pagos, m.datos.visto.historial.length, m.datos.visto.totalRegistrado])) { m.datos.visto = nk; pintar(nk); } }, 1500);
  const c0 = m.cerrar.bind(m); m.cerrar = (x) => { clearInterval(m.datos.intervalo); c0(x); };
}
async function cambiarEtapaKit(id, etapa) {
  const k = kitPorId(id);
  if (!k || !M.ETAPAS_KIT[etapa]) return;
  if (etapa === "cancelado" && !(await confirmar({ titulo: "¿Cancelar el pedido?", texto: `El pedido de ${esc(k.nombre)} queda cancelado. No se borra: sigue en el historial. Si hubo pagos, la devolución se registra desde Pagos.`, si: "Cancelar pedido", peligro: true }))) return;
  if (etapa === "entregado" && k.saldo > 0 && puedeFinanzas() && !(await confirmar({ titulo: "Tiene saldo pendiente", texto: `Queda un saldo de ${esc(k.saldoTexto)}. ¿Registrar la entrega igual? El saldo sigue pendiente en el pedido.`, si: "Registrar entrega" }))) return;
  const ahora = Date.now();
  const cambios = { etapa, estado: M.ESTADO_PANEL_DE_ETAPA[etapa], etapas: arrayUnion({ etapa, ms: ahora, por: quien() }), etapaActualizadaMs: ahora };
  if (etapa === "entregado") cambios.entregadoAt = serverTimestamp();
  try { await updateDoc(doc(db, "pedidosKit", id), cambios); toast(`${k.nombre.split(" ")[0]}: ${M.ETAPAS_KIT[etapa].txt}`); if (["entregado", "cancelado"].includes(etapa)) S.kitsCerrados = null; }
  catch (e) { toast(`No se pudo cambiar el estado: ${textoError(e?.code)}`); }
}

// ── WhatsApp: preparar, verificar, abrir y confirmar ────────────────────
function itemParaWA(key) {
  if (key.startsWith("pedidosKit::")) { const k = kitPorId(key.split("::")[1]); return k ? { tipo: "kit", coleccion: "pedidosKit", id: k.id, key: k.key, nombre: k.nombre, telefono: k.telefono, etapa: k.etapa } : null; }
  const v = visitaDeKey(key);
  return v ? { tipo: "turno", coleccion: v.coleccion, id: v.id, key: v.key, nombre: v.nombre, telefono: v.telefono, fecha: v.fecha, hora: v.hora, servicio: v.servicio, activa: v.activa } : null;
}
function abrirWhatsApp(key, tipoInicial) {
  const it = itemParaWA(key);
  if (!it) { toast("No se encontró el registro."); return; }
  if (!it.telefono) { toast("No hay teléfono registrado."); return; }
  const tipos = M.plantillasPara(it);
  let tipo = tipos.includes(tipoInicial) ? tipoInicial : tipos[0];
  if (!tipoInicial && it.tipo === "turno" && it.fecha && it.fecha < S.hoy) tipo = "seguimiento";
  const snap = { ...it };
  const kb = () => `mi.borrador.wa.${it.coleccion}.${it.id}.${tipo}`;
  const m = modal({ titulo: it.nombre || "Paciente", eyebrow: "PREPARAR WHATSAPP", cuerpo: "" });
  const pintar = () => {
    const b = local.leer(kb());
    const texto = b?.texto || M.PLANTILLAS[tipo].armar(it);
    m.cuerpo.innerHTML = `<div class="sec"><div class="sec-t">Tipo de mensaje</div><div class="pl">${tipos.map((t) => `<button class="f ${t === tipo ? "on" : ""}" type="button" data-pl="${t}">${esc(M.PLANTILLAS[t].txt)}</button>`).join("")}</div></div>
      <div class="sec"><div class="sec-t">Para</div><div class="filas"><div class="fila"><span>${esc(it.nombre || "")}</span><span>${esc(it.telefono)}</span></div></div></div>
      <div class="sec"><div class="sec-t">Mensaje <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:600">podés editarlo</span></div>${b ? '<div class="borrador"><span>📝 Borrador recuperado</span><button class="btn-link" type="button" data-restaurar>Volver al texto original</button></div>' : ""}<textarea rows="8" data-wa-txt>${esc(texto)}</textarea></div>
      <div class="sec" data-wa-estado></div>`;
    m.cuerpo.querySelectorAll("[data-pl]").forEach((x) => x.onclick = () => { tipo = x.dataset.pl; pintar(); });
    m.cuerpo.querySelector("[data-restaurar]")?.addEventListener("click", () => { local.borrar(kb()); pintar(); });
    const ta = m.cuerpo.querySelector("[data-wa-txt]");
    ta.addEventListener("input", () => { if (ta.value !== M.PLANTILLAS[tipo].armar(it)) local.guardar(kb(), { texto: ta.value, ms: Date.now() }); else local.borrar(kb()); });
  };
  pintar();
  m.pie(`<button class="btn btn-sec" type="button" data-cerrar-modal>Cancelar</button><button class="btn btn-wa" type="button" data-abrir-wa>${icWA()} Verificar y abrir WhatsApp</button>`);
  m.el.querySelector("[data-abrir-wa]").onclick = async (ev) => {
    const btn = ev.currentTarget;
    const texto = m.cuerpo.querySelector("[data-wa-txt]").value.trim();
    if (!texto) { toast("Escribí el mensaje."); return; }
    const est = m.cuerpo.querySelector("[data-wa-estado]");
    btn.disabled = true; btn.textContent = "Verificando con el servidor…";
    let actual = null;
    try {
      const s = await getDocFromServer(doc(db, it.coleccion, it.id));
      if (s.exists()) actual = it.coleccion === "pedidosKit" ? (() => { const k = M.kitDesde(it.id, s.data(), Date.now(), { clientesPorDni: Object.fromEntries([...S.clientes].filter(([, v]) => v)) }); return { nombre: k.nombre, telefono: k.telefono, etapa: k.etapa }; })() : (() => { const t = M.turnoDesde(it.coleccion, it.id, s.data(), { clientesPorDni: Object.fromEntries([...S.clientes].filter(([, v]) => v)) }); return { nombre: t.nombre, telefono: t.telefono, fecha: t.fecha, hora: t.hora, activa: t.activa }; })();
    } catch (e) {
      btn.disabled = false; btn.innerHTML = `${icWA()} Reintentar verificación`;
      est.innerHTML = `<div class="aviso error">No se pudo verificar con el servidor (${esc(textoError(e?.code))}). No se abrió WhatsApp. Tu mensaje está guardado.</div>`;
      local.guardar(kb(), { texto, ms: Date.now() });
      return;
    }
    if (!m.abierto) return;
    const cambios = M.cambiosParaWhatsApp(snap, actual);
    if (cambios.length && !m.datos.aceptoCambios) {
      btn.disabled = false; btn.innerHTML = `${icWA()} Abrir igual`;
      m.datos.aceptoCambios = true;
      est.innerHTML = `<div class="aviso warn"><b>Atención:</b> desde que abriste esta ventana ${esc(cambios.join(", "))}. Revisá el mensaje antes de enviarlo.${actual ? ` Teléfono actual: ${esc(actual.telefono || "sin teléfono")}.` : ""}</div>`;
      if (actual) Object.assign(it, actual);
      return;
    }
    if (!actual || !actual.telefono) { est.innerHTML = `<div class="aviso error">El registro ya no tiene teléfono. No se abrió WhatsApp.</div>`; btn.disabled = false; btn.innerHTML = `${icWA()} Verificar y abrir WhatsApp`; return; }
    const numero = normalizarTelefonoWA(actual.telefono);
    const { docId, id: idContacto } = M.idContactoPara(it, tipo);
    try { await registrarContactoPreparado({ setDoc, doc, serverTimestamp, db, coleccion: it.coleccion, docId, tipoMensaje: tipo, operador: { uid: S.uid, email: S.email, nombre: quien() } }); } catch (e) { console.warn("contacto preparado:", e); }
    agregarEnvio({ idContacto, coleccion: it.coleccion, docId, tipoMensaje: tipo, nombre: it.nombre, ref: it.key, creadoMs: Date.now(), kitId: it.coleccion === "pedidosKit" ? it.id : null });
    local.borrar(kb());
    m.cerrar("enviado");
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  };
}
// Varias confirmaciones pendientes a la vez, independientes y guardadas.
function agregarEnvio(e) {
  S.envios = S.envios.filter((x) => x.idContacto !== e.idContacto).concat([e]);
  local.guardar("mi.envios", S.envios);
  tocar();
}
function renderEnvios() {
  const e = S.envios[0];
  if (!e || !S.uid) { banda("envios", null); return; }
  const mas = S.envios.length - 1;
  banda("envios", `<p>¿Enviaste el mensaje a <b>${esc(e.nombre || "la paciente")}</b>?</p><small>${esc(M.PLANTILLAS[e.tipoMensaje]?.txt || e.tipoMensaje)}${e.error ? " · el último intento de guardar falló" : ""}${mas ? ` · y ${mas} más por confirmar` : ""}</small>
    <div class="btns"><button class="btn btn-pri" type="button" data-acc="envio" data-r="enviado" data-id="${esc(e.idContacto)}">Sí, registrar envío</button><button class="btn btn-sec" type="button" data-acc="envio" data-r="no_enviado" data-id="${esc(e.idContacto)}">No lo envié</button><button class="btn btn-sec" type="button" data-acc="envio" data-r="mas_tarde" data-id="${esc(e.idContacto)}">Más tarde</button></div>`, { tipo: "envio", error: !!e.error });
}
async function responderEnvio(idContacto, r) {
  const e = S.envios.find((x) => x.idContacto === idContacto);
  if (!e) return;
  if (r === "mas_tarde") { S.envios = S.envios.filter((x) => x !== e).concat([e]); local.guardar("mi.envios", S.envios); if (S.envios.length === 1) { banda("envios", null); S.ocultarEnvioHasta = Date.now(); } tocar(); toast("Queda en Pendientes para confirmar después"); return; }
  try {
    await registrarContactoEstado({ setDoc, doc, serverTimestamp, db, coleccion: e.coleccion, docId: e.docId, tipoMensaje: e.tipoMensaje, estado: r, operador: { uid: S.uid, email: S.email, nombre: quien() } });
    if (r === "enviado" && e.kitId && e.tipoMensaje === "kit_listo") {
      const k = kitPorId(e.kitId);
      if (k && k.etapa === "listo") await cambiarEtapaKit(e.kitId, "avisada");
    }
    S.envios = S.envios.filter((x) => x.idContacto !== idContacto);
    local.guardar("mi.envios", S.envios);
    toast(r === "enviado" ? `Envío registrado · ${e.nombre?.split(" ")[0] || ""}` : "Registrado: no se envió");
  } catch (err) {
    e.error = true; local.guardar("mi.envios", S.envios);
    toast(`No se pudo guardar (${textoError(err?.code)}). Quedó pendiente para reintentar.`);
  }
  tocar();
}
// Al volver a la app (después de WhatsApp) se muestra la confirmación.
function alVolver() {
  S.ahora = Date.now();
  if (S.uid) { invalidar($("#v-" + S.vista)); tocar(); }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") alVolver(); });

// ── Aviso interno a Gimena ──────────────────────────────────────────────
function abrirAvisoGimena({ coleccion, docId, ocurrencia, nombreEvento, texto }) {
  const idAviso = idAvisoDuena(coleccion, docId, ocurrencia);
  const ya = estadoContacto(S.contactos[idAviso]) === "enviado";
  const tel = S.config.duenaTelefono;
  const m = modal({ titulo: nombreEvento || "Aviso a Gimena", eyebrow: "AVISO INTERNO A GIMENA", cuerpo: `${ya ? '<div class="aviso ok">Ya se le avisó a Gimena por este registro. Podés volver a avisarle.</div>' : ""}<div class="sec"><div class="sec-t">Mensaje</div><textarea rows="7" data-av>${esc(texto)}</textarea></div><div data-av-est></div>`,
    pie: `${tel ? `<button class="btn btn-wa" type="button" data-av-wa>${icWA()} WhatsApp a ${esc(S.config.duenaNombre || "Gimena")}</button>` : ""}<button class="btn btn-sec" type="button" data-av-comp>Compartir</button><button class="btn btn-sec" type="button" data-av-cop>Copiar</button><button class="btn btn-oro" type="button" data-av-ok>Ya le avisé</button>` });
  const txt = () => m.el.querySelector("[data-av]").value;
  const docIdAviso = docIdVersionadoParaAviso(docId, ocurrencia);
  const preparado = () => registrarContactoPreparado({ setDoc, doc, serverTimestamp, db, coleccion, docId: docIdAviso, tipoMensaje: TIPO_MENSAJE_AVISO_DUENA, operador: { uid: S.uid, email: S.email, nombre: quien() } }).catch(() => {});
  m.el.querySelector("[data-av-wa]")?.addEventListener("click", async () => { await preparado(); agregarEnvio({ idContacto: idAviso, coleccion, docId: docIdAviso, tipoMensaje: TIPO_MENSAJE_AVISO_DUENA, nombre: S.config.duenaNombre || "Gimena", ref: null, creadoMs: Date.now() }); m.cerrar("wa"); window.open(`https://wa.me/${normalizarTelefonoWA(tel)}?text=${encodeURIComponent(txt())}`, "_blank", "noopener"); });
  m.el.querySelector("[data-av-comp]").onclick = async () => { await preparado(); const r = await compartirOCopiar(txt()); m.el.querySelector("[data-av-est]").innerHTML = r === "compartido" ? '<div class="aviso info">Elegí el chat en el selector.</div>' : r === "copiado" ? '<div class="aviso info">Mensaje copiado: pegalo en el chat que corresponda.</div>' : r === "cancelado" ? "" : '<div class="aviso error">No se pudo compartir ni copiar: seleccioná el texto a mano.</div>'; };
  m.el.querySelector("[data-av-cop]").onclick = async () => { try { await navigator.clipboard.writeText(txt()); toast("Mensaje copiado"); } catch (_) { m.el.querySelector("[data-av]").select(); toast("Seleccioná y copiá el texto a mano"); } };
  m.el.querySelector("[data-av-ok]").onclick = async () => { try { await registrarContactoManual({ setDoc, doc, serverTimestamp, db, coleccion, docId: docIdAviso, tipoMensaje: TIPO_MENSAJE_AVISO_DUENA, operador: { uid: S.uid, email: S.email, nombre: quien() }, nota: "Avisado a Gimena desde Mimar T Inteligente" }); toast("Registrado: ya le avisaste a Gimena"); m.cerrar("ok"); } catch (e) { toast("No se pudo registrar: " + textoError(e?.code)); } };
}
async function compartirOCopiar(texto) {
  if (navigator.share) { try { await navigator.share({ text: texto }); return "compartido"; } catch (e) { if (e?.name === "AbortError") return "cancelado"; } }
  try { await navigator.clipboard.writeText(texto); return "copiado"; } catch (_) { return null; }
}
async function configurarDuena() {
  const m = modal({ titulo: "Responsable del negocio", eyebrow: "AVISOS INTERNOS", chica: true, cuerpo: `<label class="lbl" for="d-nom">Nombre</label><input id="d-nom" type="text" value="${esc(S.config.duenaNombre || "Gimena")}"><label class="lbl" for="d-tel">Celular (cualquier formato)</label><input id="d-tel" type="tel" inputmode="tel" value="${esc(S.config.duenaTelefono || "")}" placeholder="376 4291807"><p class="error-txt" data-err></p>`, pie: `<button class="btn btn-sec" type="button" data-cerrar-modal>Cancelar</button><button class="btn btn-pri" type="button" data-ok>Guardar</button>` });
  m.el.querySelector("[data-ok]").onclick = async () => {
    const nombre = m.el.querySelector("#d-nom").value.trim(), raw = m.el.querySelector("#d-tel").value.trim();
    let tel = null;
    if (raw) { const v = validarYNormalizarTelefonoAR(raw); if (!v.ok) { m.el.querySelector("[data-err]").textContent = v.error; return; } tel = v.digitos; }
    try { await setDoc(doc(db, "configuracion", "mimarInteligente"), { duenaNombre: nombre || "Gimena", duenaTelefono: tel, actualizadoPor: quien(), updatedAt: serverTimestamp() }, { merge: true }); toast("Guardado"); m.cerrar("ok"); }
    catch (e) { m.el.querySelector("[data-err]").textContent = "No se pudo guardar: " + textoError(e?.code); }
  };
}

// ── Relevo: notas ───────────────────────────────────────────────────────
function nuevaNota() {
  const m = modal({ titulo: "Nueva nota de relevo", eyebrow: "RELEVO", chica: true, cuerpo: `<label class="lbl" for="n-txt">Nota</label><textarea id="n-txt" rows="4" maxlength="600" placeholder="Ej.: falta reponer gel en Box 3" data-foco>${esc(local.leer("mi.borrador.nota", ""))}</textarea>
    <div class="fila-campos"><div><label class="lbl" for="n-pri">Prioridad</label><select id="n-pri"><option value="alta">Alta</option><option value="media" selected>Media</option><option value="baja">Baja</option></select></div><div><label class="lbl" for="n-para">Para</label><select id="n-para"><option>Ambas</option><option>Gimena</option><option>Cristina</option></select></div></div><p class="error-txt" data-err></p>`, pie: `<button class="btn btn-sec" type="button" data-cerrar-modal>Cancelar</button><button class="btn btn-pri" type="button" data-ok>Guardar nota</button>` });
  const ta = m.el.querySelector("#n-txt");
  ta.addEventListener("input", () => local.guardar("mi.borrador.nota", ta.value));
  m.el.querySelector("[data-ok]").onclick = async (ev) => {
    const v = M.validarNota({ texto: ta.value, prioridad: m.el.querySelector("#n-pri").value, para: m.el.querySelector("#n-para").value });
    if (!v.ok) { m.el.querySelector("[data-err]").textContent = v.error; return; }
    ev.currentTarget.disabled = true;
    try { await addDoc(collection(db, "inteligenteRelevo"), { texto: v.texto, prioridad: m.el.querySelector("#n-pri").value, para: m.el.querySelector("#n-para").value, autor: quien(), estado: "abierta", fecha: S.hoy, creadoMs: Date.now(), creadoAt: serverTimestamp() }); local.borrar("mi.borrador.nota"); toast("Nota guardada"); m.cerrar("ok"); }
    catch (e) { ev.currentTarget.disabled = false; m.el.querySelector("[data-err]").textContent = "No se pudo guardar: " + textoError(e?.code); }
  };
}
async function estadoNota(id, estado) {
  try { await updateDoc(doc(db, "inteligenteRelevo", id), estado === "resuelta" ? { estado, resueltaPor: quien(), resueltaMs: Date.now() } : { estado, resueltaPor: null, resueltaMs: null }); toast(estado === "resuelta" ? "Nota resuelta" : "Nota reabierta"); }
  catch (e) { toast("No se pudo guardar: " + textoError(e?.code)); }
}

// ── Cierre: guardar, PDF y resumen para Gimena ──────────────────────────
function resumenTexto() { return `Resumen de la jornada · ${M.fechaLarga(S.cierre.fecha)}\n\n${M.textoResumenGimena(S.cierre.inf)}\n\n— ${quien()} · Mimar T Inteligente`; }
async function guardarCierre(btn) {
  const c = S.cierre; if (!c?.inf) return;
  btn.disabled = true;
  const i = c.inf;
  const plano = { fecha: c.fecha, generadoMs: c.generadoMs, por: quien(), texto: M.textoResumenGimena(i), numeros: { programadas: i.programadas.n, atendidas: i.atendidas.n, sinRegistro: i.sinRegistro.n, canceladas: i.canceladas.n, ausencias: i.ausencias.n, sinDetalle: i.sinDetalle.n, kitsSolicitados: i.kits.solicitados.n, kitsPreparados: i.kits.preparados.n, kitsEntregados: i.kits.entregados.n, kitsPendientes: i.kits.pendientes.n, mensajes: i.mensajes.n, pendientes: i.pendientes.n }, tratamientos: i.tratamientos.slice(0, 20), porProfesional: i.porProfesional, porBox: i.porBox, manana: i.manana ? { total: i.manana.total, sinConfirmar: i.manana.sinConfirmar } : null, conFinanzas: !!(i.finanzas && !i.finanzas.error), creadoAt: serverTimestamp() };
  if (i.finanzas && !i.finanzas.error) plano.finanzas = { cobros: i.finanzas.cobros, gastos: i.finanzas.gastos, operaciones: i.finanzas.operaciones };
  try { await setDoc(doc(db, "inteligenteCierres", `${c.fecha}__${Date.now()}`), plano); c.guardadoMs = Date.now(); toast("Informe guardado"); invalidar($("#v-cierre")); programar(); }
  catch (e) { toast("No se pudo guardar: " + textoError(e?.code)); }
  finally { btn.disabled = false; }
}
function cargarJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf);
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = "./vendor/jspdf.umd.min.js"; s.onload = () => res(window.jspdf); s.onerror = () => rej(new Error("No se pudo cargar el generador de PDF")); document.head.appendChild(s); });
}
async function exportarPDF(btn) {
  const c = S.cierre; if (!c?.inf) return;
  btn.disabled = true;
  try {
    const { jsPDF } = await cargarJsPDF();
    const pdf = new jsPDF({ unit: "mm", format: "a4" });
    const i = c.inf;
    let y = 18;
    const linea = (t, { tam = 10, neg = false, color = [31, 44, 37] } = {}) => {
      pdf.setFont("helvetica", neg ? "bold" : "normal"); pdf.setFontSize(tam); pdf.setTextColor(...color);
      const partes = pdf.splitTextToSize(String(t).replace(/[^\x00-\xFF]/g, ""), 178);
      for (const p of partes) { if (y > 282) { pdf.addPage(); y = 18; } pdf.text(p, 16, y); y += tam * 0.48; }
      y += 1.2;
    };
    pdf.setFillColor(27, 74, 60); pdf.rect(0, 0, 210, 6, "F");
    linea("Espacio Mimar T · Cierre de jornada", { tam: 16, neg: true });
    linea(`${M.fechaLarga(c.fecha)} · generado ${M.horaDeMs(c.generadoMs)} por ${quien()}`, { tam: 9, color: [100, 110, 104] });
    y += 3; linea("Resumen", { tam: 12, neg: true }); linea(M.textoResumenGimena(i));
    y += 2; linea("Pacientes", { tam: 12, neg: true });
    [["Programadas", i.programadas.n], ["Atendidas con registro", i.atendidas.n], ["Sin registro de asistencia", i.sinRegistro.n], ["Cancelaciones", i.canceladas.n], ["Ausencias", i.ausencias.n], ["Sesiones sin detalle", i.sinDetalle.n]].forEach(([t, n]) => linea(`${t}: ${n}`));
    linea(`Tratamientos: ${i.tratamientos.map(([s, n]) => `${s} (${n})`).join(", ") || "-"}`);
    linea(`Por profesional: ${i.porProfesional.map(([s, n]) => `${s}: ${n}`).join(" · ") || "-"}`);
    linea(`Uso de boxes: ${i.porBox.map(([s, n]) => `${s}: ${Math.round(n / 6) / 10} h`).join(" · ") || "-"}`);
    y += 2; linea("Kits y mensajes", { tam: 12, neg: true });
    linea(`Solicitados: ${i.kits.solicitados.n} · Listos: ${i.kits.preparados.n} · Entregados: ${i.kits.entregados.n} · Pendientes: ${i.kits.pendientes.n}`);
    linea(`Mensajes confirmados: ${i.mensajes.n} · Tareas pendientes: ${i.pendientes.n}`);
    if (i.problemas.n) { y += 2; linea("Problemas detectados", { tam: 12, neg: true }); i.problemas.items.slice(0, 15).forEach((p) => linea(`• ${p.titulo}`)); }
    if (i.manana) { y += 2; linea("Mañana", { tam: 12, neg: true }); linea(`${i.manana.total} turnos · ${i.manana.sinConfirmar} sin confirmar${i.manana.primera ? ` · primera llegada ${i.manana.primera}` : ""}`); i.manana.alertas.forEach((a) => linea(`• ${a}`)); }
    if (i.finanzas && !i.finanzas.error) { y += 2; linea("Resumen financiero (según Pagos)", { tam: 12, neg: true }); linea(`Cobros: ${formatearARS(i.finanzas.cobros)} (${i.finanzas.operaciones} operaciones) · Gastos: ${formatearARS(i.finanzas.gastos)} · Saldo de kits abiertos: ${formatearARS(i.finanzas.saldoKits)}`); }
    const nombre = `cierre-${c.fecha}.pdf`;
    const FP = P().FcmPlugin;
    if (nativo && FP?.compartirArchivo) {
      const b64 = pdf.output("datauristring").split(",")[1];
      await FP.compartirArchivo({ nombre, base64: b64, mime: "application/pdf" });
    } else if (nativo) {
      toast("Esta versión de la app no puede guardar archivos. Actualizá la app o usá la versión web.");
    } else { pdf.save(nombre); toast("PDF descargado"); }
  } catch (e) { toast("No se pudo generar el PDF: " + (e?.message || e)); }
  finally { btn.disabled = false; }
}
function resumenGimena() {
  if (!S.cierre?.inf) return;
  abrirAvisoGimena({ coleccion: "cierres", docId: S.cierre.fecha, ocurrencia: null, nombreEvento: "Resumen de la jornada", texto: resumenTexto() });
}

// ── Búsqueda global ─────────────────────────────────────────────────────
function abrirBuscar() {
  const m = modal({ titulo: "Buscar", eyebrow: "PACIENTES Y KITS", cuerpo: `<input type="search" placeholder="Nombre o teléfono…" data-q data-foco autocomplete="off" aria-label="Buscar"><div data-res style="margin-top:10px"><p class="muted" style="font-size:.88rem">Busca en los turnos cargados (últimos 7 días y próximos) y en los kits abiertos.</p></div>` });
  const inp = m.el.querySelector("[data-q]");
  inp.addEventListener("input", () => {
    const d = derivar();
    const r = M.buscar(inp.value, { visitas: d.visitas, kits: d.kits });
    m.el.querySelector("[data-res]").innerHTML = inp.value.trim().length < 2 ? "" : r.length ? r.map((x) => `<button class="res-busq" type="button" data-acc="abrir" data-k="${esc(x.key)}"><span class="menu-ic">${ic(x.tipo === "kit" ? "i-gift" : "i-calendar")}</span><span><b>${esc(x.titulo)}</b><small>${esc(x.sub)}</small></span></button>`).join("") : vacio("Sin resultados", "");
  });
}

// ── Notificaciones (permiso, token, avisos locales) ─────────────────────
async function refrescarPermisoNotif() {
  const FP = P().FcmPlugin;
  if (!nativo || !FP?.getPermissionStatus) { S.permisoTxt = "Estás en la versión web: las notificaciones del teléfono funcionan en la app de Android."; }
  else { try { const { notifications } = await FP.getPermissionStatus(); S.permisoTxt = notifications === "granted" ? "Notificaciones activadas en este teléfono." : "Notificaciones desactivadas: no vas a recibir avisos con la app cerrada."; } catch (_) { S.permisoTxt = "No se pudo verificar el permiso."; } }
  const el = $("#estado-permiso"); if (el) el.textContent = S.permisoTxt;
}
async function pedirPermisoNotif() { const FP = P().FcmPlugin; if (!FP?.requestNotificationPermission) return; await FP.requestNotificationPermission(); await refrescarPermisoNotif(); registrarToken(); }
function installId() { let id = local.leer("mi.install"); if (!id) { id = "inst_" + Math.random().toString(36).slice(2) + Date.now().toString(36); local.guardar("mi.install", id); } return id; }
async function registrarToken() {
  const FP = P().FcmPlugin;
  if (!nativo || !FP?.getToken || !S.uid) return;
  try {
    const perm = await FP.getPermissionStatus?.();
    if (perm?.notifications !== "granted") { const r = await FP.requestNotificationPermission(); if (r?.notifications !== "granted") return; }
    const { token } = await FP.getToken();
    if (!token) return;
    S.tokenDocId = `${S.uid}_inteligente_${installId()}`;
    if (local.leer("mi.token") === token && local.leer("mi.tokenDoc") === S.tokenDocId) return;
    await setDoc(doc(db, "deviceTokens", S.tokenDocId), { uid: S.uid, appId: "inteligente", token, platform: "android", prefs: S.prefs, updatedAt: serverTimestamp() }, { merge: true });
    local.guardar("mi.token", token); local.guardar("mi.tokenDoc", S.tokenDocId);
  } catch (e) { console.warn("token FCM:", e); }
}
async function desvincularDispositivo() {
  const FP = P().FcmPlugin;
  const id = local.leer("mi.tokenDoc") || (S.uid ? `${S.uid}_inteligente_${installId()}` : null);
  if (id) { try { await deleteDoc(doc(db, "deviceTokens", id)); } catch (_) {} }
  try { await FP?.deleteToken?.(); } catch (_) {}
  try { await FP?.cancelarAvisos?.(); } catch (_) {}
  local.borrar("mi.token"); local.borrar("mi.tokenDoc");
}
// Avisos programados en el teléfono (llegadas y cierre), sin nombres.
let ultimoPlan = "";
function programarAvisosLocales() {
  const FP = P().FcmPlugin;
  if (!nativo || !FP?.programarAvisos || !S.uid) return;
  const d = D;
  if (!d) return;
  const avisos = [];
  const sil = { desde: S.prefs.silencioDesde, hasta: S.prefs.silencioHasta };
  if (S.prefs.llegadas) avisos.push(...M.avisosLlegada(d.visitas.filter((v) => v.fecha >= S.hoy), Date.now(), { anticipacionMin: S.prefs.anticipacion, silencio: sil }));
  if (S.prefs.cierre && M.horaValida(S.prefs.horaCierre)) { const ms = M.instanteAR(S.hoy, S.prefs.horaCierre); if (ms > Date.now() && !M.enSilencio(ms, sil)) avisos.push({ id: `cierre_${S.hoy}`, cuandoMs: ms, titulo: "Cierre de jornada", texto: "Es hora de revisar el día y preparar el resumen." }); }
  const plan = JSON.stringify(avisos);
  if (plan === ultimoPlan) return;
  ultimoPlan = plan;
  FP.programarAvisos({ avisos }).catch?.(() => {});
}
setInterval(() => { if (S.uid) programarAvisosLocales(); }, 60000);

// ── Deep links desde notificaciones ─────────────────────────────────────
async function consumirDeepLink() {
  const FP = P().FcmPlugin;
  if (!nativo || !FP?.consumePendingDeepLink) return;
  try { const { coleccion, docId } = await FP.consumePendingDeepLink(); if (coleccion) abrirDeepLink(coleccion, docId); } catch (_) {}
}
window.addEventListener("mimarDeepLink", (ev) => { const { coleccion, docId } = ev.detail || {}; abrirDeepLink(coleccion, docId); });
function abrirDeepLink(coleccion, docId) {
  if (!coleccion) return;
  if (coleccion === "pendientes_resumen") { ir("pendientes"); return; }
  if (!docId) return;
  banda("deeplink", `<p>Abriendo el registro de la notificación…</p><div class="btns"><button class="btn btn-sec" type="button" data-dl-cancel>Cancelar</button></div>`, { tipo: "deeplink" });
  let intentos = 0;
  const key = `${coleccion}::${docId}`;
  const listo = () => (coleccion === "pedidosKit" ? !!kitPorId(docId) : !!visitaDeKey(key));
  const iv = setInterval(() => {
    intentos++;
    if (listo() || intentos > 16) {
      clearInterval(iv);
      if (listo() || intentos > 16) {
        banda("deeplink", null);
        if (listo()) abrir(key);
        else banda("deeplink", `<p>El registro tarda en cargar.</p><small>Puede ser la conexión.</small><div class="btns"><button class="btn btn-pri" type="button" data-dl-retry>Reintentar</button><button class="btn btn-sec" type="button" data-dl-cancel>Cerrar</button></div>`, { tipo: "deeplink" });
      }
    }
  }, 500);
  setTimeout(() => {
    const el = document.querySelector('[data-banda="deeplink"]');
    el?.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-dl-cancel]")) { clearInterval(iv); banda("deeplink", null); }
      if (ev.target.closest("[data-dl-retry]")) { banda("deeplink", null); abrir(key); }
    });
  }, 0);
}

// ── Actualización de la app Android ─────────────────────────────────────
let manifiesto = null;
async function buscarActualizacion({ manual = false } = {}) {
  try {
    const r = await verificarActualizacion();
    if (!r) { if (manual) toast("La actualización se busca desde la app de Android."); return; }
    try { const info = await P().App?.getInfo?.(); if (info?.version) S.versionNativa = `${info.version} (${info.build})`; } catch (_) {}
    if (r.hayActualizacion) {
      manifiesto = r.manifest;
      banda("actualizacion", `<p><b>Nueva versión disponible</b> (v${esc(r.manifest.versionName || r.versionRemota)})</p>${r.manifest.notas ? `<small>${esc(r.manifest.notas)}</small>` : ""}<div class="btns"><button class="btn btn-pri" type="button" data-acc="update-instalar">Actualizar</button><button class="btn btn-sec" type="button" data-acc="update-luego">Más tarde</button></div>`, { tipo: "actualizacion" });
    } else if (manual) toast("Ya tenés la última versión.");
  } catch (e) { if (manual) toast("No se pudo buscar: " + (e.message || "sin conexión")); }
}
async function instalarActualizacion(btn) {
  const UP = P().UpdatePlugin;
  if (!UP || !manifiesto) return;
  btn.disabled = true; btn.textContent = "Descargando…";
  try { await UP.downloadAndInstall({ apkUrl: manifiesto.apkUrl, sha256: manifiesto.sha256 || "" }); banda("actualizacion", null); }
  catch (e) { toast("No se pudo descargar: " + (e.message || e)); btn.disabled = false; btn.textContent = "Actualizar"; }
}

// ── Botón Atrás de Android y vuelta del segundo plano ───────────────────
if (nativo && P().App?.addListener) {
  let ultimo = 0;
  P().App.addListener("backButton", () => {
    if (hayModal()) { cerrarModalArriba(); return; } // los borradores ya quedaron guardados
    if (S.vista !== "inicio") { ir(PRINCIPALES.includes(S.vista) ? "inicio" : "mas"); return; }
    if (Date.now() - ultimo < 2200) { P().App.exitApp(); return; }
    ultimo = Date.now();
    toast("Tocá Atrás otra vez para salir");
  });
  P().App.addListener("appStateChange", ({ isActive }) => {
    if (!isActive) return;
    alVolver();
    consumirDeepLink();
    if (S.vista === "notif") refrescarPermisoNotif();
    registrarToken();
  });
}
