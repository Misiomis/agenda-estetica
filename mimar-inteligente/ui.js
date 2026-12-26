// ui.js — piezas de interfaz propias (sin alert/confirm/prompt del navegador):
// hojas modales apiladas, confirmaciones, menús de opciones, avisos breves y
// la «pila» de avisos fijos (actualización y confirmaciones de WhatsApp),
// que se apilan en columna y nunca se tapan entre sí.

export const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
export const ic = (id, extra = "") => `<svg class="icon ${extra}" aria-hidden="true"><use href="#${id}"/></svg>`;
export const icWA = () => `<svg class="icon icon-wa" viewBox="0 0 32 32" aria-hidden="true"><use href="#i-wa"/></svg>`;

// Reemplaza el contenido solo si cambió: evita reconstruir la pantalla (y
// perder foco, selección o desplazamiento) cuando los datos son iguales.
const ultimoHTML = new WeakMap();
export function setHTML(el, html) {
  if (!el) return false;
  if (ultimoHTML.get(el) === html) return false;
  ultimoHTML.set(el, html);
  el.innerHTML = html;
  return true;
}
export function invalidar(el) { if (el) ultimoHTML.delete(el); }

// ── Hojas modales ───────────────────────────────────────────────────────
const pilaModales = [];
export const hayModal = () => pilaModales.length > 0;
export function modalArriba() { return pilaModales[pilaModales.length - 1] || null; }

export function modal({ titulo = "", eyebrow = "", cuerpo = "", pie = "", chica = false, alCerrar = null, etiqueta = null, cerrable = true } = {}) {
  const raiz = document.getElementById("modales");
  const previo = document.activeElement;
  const el = document.createElement("div");
  el.className = "modal";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="modal-fondo" data-cerrar-modal></div>
    <div class="hoja ${chica ? "chica" : ""}">
      <div class="hoja-agarre" aria-hidden="true"></div>
      <div class="hoja-cab"><div>${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>` : ""}<h2 class="js-titulo">${esc(titulo)}</h2></div>
        ${cerrable ? `<button class="icon-btn" type="button" data-cerrar-modal aria-label="Cerrar">${ic("i-close")}</button>` : ""}</div>
      <div class="hoja-cuerpo">${cuerpo}</div>
      <div class="hoja-pie"${pie ? "" : " hidden"}>${pie}</div>
    </div>`;
  el.setAttribute("aria-label", etiqueta || titulo || "Ventana");
  raiz.appendChild(el);
  document.body.style.overflow = "hidden";
  const m = {
    el,
    cuerpo: el.querySelector(".hoja-cuerpo"),
    pieEl: el.querySelector(".hoja-pie"),
    abierto: true,
    datos: {},
    titulo(t) { el.querySelector(".js-titulo").textContent = t; },
    pie(html) { this.pieEl.innerHTML = html; this.pieEl.hidden = !html; },
    cerrar(motivo = "cerrar") {
      if (!m.abierto) return;
      if (m.antesDeCerrar && m.antesDeCerrar(motivo) === false) return;
      m.abierto = false;
      const i = pilaModales.indexOf(m);
      if (i >= 0) pilaModales.splice(i, 1);
      el.remove();
      if (!pilaModales.length) document.body.style.overflow = "";
      try { alCerrar && alCerrar(motivo); } catch (e) { console.warn(e); }
      try { (previo && document.contains(previo) ? previo : null)?.focus?.({ preventScroll: true }); } catch (_) {}
    },
  };
  el.addEventListener("click", (ev) => { if (cerrable && ev.target.closest("[data-cerrar-modal]")) m.cerrar("usuario"); });
  pilaModales.push(m);
  setTimeout(() => { const f = el.querySelector("[data-foco]") || el.querySelector(".hoja-cab button, .hoja-cuerpo button, .hoja-cuerpo input, .hoja-cuerpo textarea"); try { f?.focus({ preventScroll: true }); } catch (_) {} }, 30);
  return m;
}
export function cerrarModalArriba() {
  const m = modalArriba();
  if (m) { m.cerrar("atras"); return true; }
  return false;
}
export function cerrarTodos() { while (pilaModales.length) pilaModales[pilaModales.length - 1].cerrar("todos"); }
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && hayModal()) { ev.preventDefault(); cerrarModalArriba(); } });

export function confirmar({ titulo, texto = "", si = "Confirmar", no = "Cancelar", peligro = false }) {
  return new Promise((res) => {
    let r = false;
    const m = modal({ titulo, chica: true, eyebrow: "CONFIRMAR", cuerpo: texto ? `<p class="muted" style="color:var(--tinta-2)">${texto}</p>` : "", pie: `<button class="btn btn-sec" type="button" data-r="no">${esc(no)}</button><button class="btn ${peligro ? "btn-peligro" : "btn-pri"}" type="button" data-r="si" data-foco>${esc(si)}</button>`, alCerrar: () => res(r) });
    m.el.addEventListener("click", (ev) => { const b = ev.target.closest("[data-r]"); if (!b) return; r = b.dataset.r === "si"; m.cerrar("respuesta"); });
  });
}
export function elegir({ titulo, eyebrow = "", texto = "", opciones = [] }) {
  return new Promise((res) => {
    let r = null;
    const m = modal({ titulo, eyebrow, chica: true, cuerpo: `${texto ? `<p style="color:var(--tinta-2);margin-bottom:12px">${texto}</p>` : ""}<div class="opciones">${opciones.map((o, i) => `<button class="opcion ${o.peligro ? "peligro" : ""}" type="button" data-i="${i}">${o.icono ? `<span aria-hidden="true">${o.icono}</span>` : ""}<span>${esc(o.t)}${o.d ? `<small>${esc(o.d)}</small>` : ""}</span></button>`).join("")}</div>`, alCerrar: () => res(r) });
    m.el.addEventListener("click", (ev) => { const b = ev.target.closest("[data-i]"); if (!b) return; r = opciones[Number(b.dataset.i)].v; m.cerrar("respuesta"); });
  });
}

// ── Pila de avisos ──────────────────────────────────────────────────────
const ORDEN = { actualizacion: 0, envio: 1, deeplink: 2, toast: 9 };
function pila() { return document.getElementById("pila"); }
export function banda(id, html, { tipo = "envio", error = false } = {}) {
  const p = pila();
  let el = p.querySelector(`[data-banda="${id}"]`);
  if (!html) { el?.remove(); return null; }
  if (!el) {
    el = document.createElement("div");
    el.dataset.banda = id;
    el.dataset.orden = String(ORDEN[tipo] ?? 5);
    el.setAttribute("role", "status");
    const hermanos = [...p.children];
    const antes = hermanos.find((h) => Number(h.dataset.orden) > Number(el.dataset.orden));
    p.insertBefore(el, antes || null);
  }
  el.className = `banda ${error ? "error" : ""}`;
  if (el.innerHTML !== html) el.innerHTML = html;
  return el;
}
let toastTimer = null;
export function toast(msg, { accion = null, alAccion = null, ms = 3600 } = {}) {
  const p = pila();
  let el = p.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; el.dataset.orden = "9"; el.setAttribute("role", "status"); p.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span>${accion ? `<button type="button">${esc(accion)}</button>` : ""}`;
  if (accion) el.querySelector("button").onclick = () => { el.remove(); clearTimeout(toastTimer); alAccion && alAccion(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), accion ? Math.max(ms, 6500) : ms);
}

// ── Almacenamiento local seguro ─────────────────────────────────────────
export const local = {
  leer(k, def = null) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (_) { return def; } },
  guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  borrar(k) { try { localStorage.removeItem(k); } catch (_) {} },
  borrarPrefijo(p) { try { Object.keys(localStorage).filter((k) => k.startsWith(p)).forEach((k) => localStorage.removeItem(k)); } catch (_) {} },
};
export function idSeguro(s) {
  let h = 5381;
  const t = String(s);
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return t.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 90) + "_" + h.toString(36);
}
