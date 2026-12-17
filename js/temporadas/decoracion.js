// Ambientación por temporadas: lee configuracion/temporadas, decide con el
// motor qué temática corresponde (hora de Argentina) y la dibuja en la página.
//
// Reglas de oro: todo lo que se agrega es decorativo (aria-hidden,
// pointer-events:none), queda DEBAJO del contenido, nunca tapa la foto de
// Gimena ni los botones/formularios, respeta «reducir movimiento» y se puede
// ocultar con el botón del visitante. Si algo falla, la web queda como siempre.
//
// Vista previa (panel admin): ?tm_preview=1&tm_fecha=AAAA-MM-DDTHH:MM&tm_tema=…
// y el panel manda la configuración borrador por postMessage.

import { configEfectiva, resolver, instanteDesdeMs, msDesdeInstante, claveResultado } from './motor.js';
import * as A from './arte.js';

const P = new URLSearchParams(location.search);
const PREVIEW = P.get('tm_preview') === '1';
const FECHA_FIJA = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(P.get('tm_fecha') || '') ? (P.get('tm_fecha').length === 10 ? P.get('tm_fecha') + 'T12:00' : P.get('tm_fecha')) : null;
const CACHE = 'mimar_temporadas_cfg';
const OCULTO = 'mimar_tm_oculto';
const CSS_URL = new URL('./temporadas.css?v=20261217c', import.meta.url).href;

function paginaActual() {
  const forz = P.get('tm_pagina') || document.documentElement.dataset.tmPagina;
  if (forz) return forz;
  const f = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  if (f === '' || f === 'index.html') return 'inicio';
  if (f.startsWith('servicios')) return 'servicios';
  if (f.startsWith('depilacion') || f === 'index-depi.html') return 'depilacion';
  if (f.startsWith('kit')) return 'kit';
  if (f.startsWith('curso')) return 'curso';
  if (f.startsWith('fecha') || f.startsWith('confirmar') || f.startsWith('jornada')) return 'reservas';
  if (f.startsWith('admin') || f === 'pagos.html') return 'admin';
  return 'otras';
}

const E = {
  pagina: paginaActual(),
  guardada: null,
  offset: 0,
  clave: '',
  r: null,
  cfg: null,
  forzado: PREVIEW ? { tema: P.get('tm_tema') || null, etapa: P.get('tm_etapa') || null, instante: FECHA_FIJA } : { tema: null, etapa: null, instante: FECHA_FIJA },
};
window.__temporadas = E;

// ── Hora ────────────────────────────────────────────────────────────────
const ahora = () => E.forzado.instante || instanteDesdeMs(Date.now() + E.offset);
async function sincronizarHora() {
  // La hora del servidor (cabecera Date) corrige relojes de PC/celular mal puestos.
  try {
    const t0 = Date.now();
    const res = await fetch(location.origin + '/?tm=' + t0, { method: 'HEAD', cache: 'no-store' });
    const t1 = Date.now(), fecha = Date.parse(res.headers.get('date') || '');
    if (!isNaN(fecha)) { const dif = fecha - (t0 + t1) / 2; if (Math.abs(dif) > 90000) { E.offset = dif; evaluar(true); } }
  } catch (e) { /* sin red: se usa el reloj del dispositivo */ }
}

// ── Utilidades DOM ──────────────────────────────────────────────────────
const esCelu = () => matchMedia('(max-width: 700px)').matches;
const quitarTodo = () => { clearTimeout(E.timerVuelo); document.querySelectorAll('[data-tm]').forEach((n) => n.remove()); };
function nodo(html, clase, extra = {}) {
  const d = document.createElement('div');
  d.className = clase; d.setAttribute('data-tm', ''); d.setAttribute('aria-hidden', 'true');
  if (html) d.innerHTML = html;
  Object.assign(d.style, extra);
  return d;
}
function asegurarEstilos() {
  if (!document.getElementById('tm-css')) {
    const l = document.createElement('link'); l.id = 'tm-css'; l.rel = 'stylesheet'; l.href = CSS_URL; document.head.appendChild(l);
  }
  if (!document.getElementById('tm-simbolos')) {
    const s = document.createElement('div'); s.id = 'tm-simbolos'; s.setAttribute('aria-hidden', 'true'); s.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    s.innerHTML = A.SIMBOLOS; document.body.appendChild(s);
  }
}
const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
function encabezado() {
  for (const sel of ['.nav-wrapper', '.kf-top', 'body > header:not(.hero)', '.header', 'nav.navbar']) {
    const el = [...document.querySelectorAll(sel)].find(visible); if (el) return el;
  }
  return null;
}
function heroDe() {
  for (const sel of ['section.hero', 'header.hero', '.hero']) { const el = document.querySelector(sel); if (visible(el)) return el; }
  return null;
}
function posicionar(el) { if (getComputedStyle(el).position === 'static') el.style.position = 'relative'; }

// ── Partículas ──────────────────────────────────────────────────────────
// tipos: [[simbolo, modo, colores, tamaño]] · modo: caer | subir | flotar
function particulas(cont, tipos, cantidad, semilla) {
  const r = A.azar(semilla), capa = nodo('', 'tm-particulas');
  let h = '';
  for (let i = 0; i < cantidad; i++) {
    const [sim, modo, cols, tam] = tipos[i % tipos.length];
    const s = tam[0] + r() * (tam[1] - tam[0]);
    const dur = modo === 'flotar' ? 2.6 + r() * 3 : (modo === 'subir' ? 9 : 11) + r() * 9;
    h += `<svg class="tm-p tm-p-${modo}" style="left:${(r() * 100).toFixed(1)}%;${modo === 'flotar' ? `top:${(8 + r() * 80).toFixed(1)}%;` : ''}width:${s.toFixed(1)}px;height:${s.toFixed(1)}px;color:${cols[i % cols.length]};--dur:${dur.toFixed(1)}s;--del:${(-r() * dur).toFixed(1)}s;--rot:${Math.round(r() * 360)}deg;--der:${Math.round((r() - 0.5) * 120)}px" aria-hidden="true" focusable="false"><use href="#tm-s-${sim}"/></svg>`;
  }
  capa.innerHTML = h; cont.appendChild(capa);
}

// ── Mensaje ─────────────────────────────────────────────────────────────
function textoMensaje(T, r, inst) {
  const anio = Number(inst.slice(0, 4));
  const de = (t) => { const m = t && t.mensajes; return Array.isArray(m) ? m.filter(Boolean) : (m ? [String(m)] : []); };
  let lista = [];
  for (const c of r.complementos) { const Tc = E.cfg.temas[c.tema]; if (Tc && Tc.elementos && Tc.elementos.mensaje !== false && de(Tc).length) { lista = de(Tc); break; } }
  const ev = r.principal.eventoId && E.cfg.eventos.find((x) => x.id === r.principal.eventoId);
  if (!lista.length && ev && ev.mensaje && T.elementos.mensaje !== false) lista = [String(ev.mensaje)];
  if (!lista.length && T.elementos.mensaje) lista = de(T);
  if (!lista.length) return '';
  const etapa = r.principal.etapa;
  const i = etapa === 'nochebuena' ? lista.length - 1 : Number(inst.slice(8, 10)) % lista.length;
  return lista[i].replace(/\{anio\}/g, anio).replace(/\{proximo\}/g, anio + 1);
}
function cuentaRegresiva(inst) {
  const y = Number(inst.slice(0, 4)), meta = msDesdeInstante(`${y + 1}-01-01T00:00`), ms = meta - msDesdeInstante(inst);
  if (ms <= 0 || ms > 7 * 86400000) return '';
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000);
  return d ? `Faltan ${d} día${d > 1 ? 's' : ''} para el ${y + 1}` : `Faltan ${h} hora${h !== 1 ? 's' : ''} para el ${y + 1}`;
}

// ── Escenas ─────────────────────────────────────────────────────────────
const NAV_LUCES = ['#F6D27A', '#E0525A', '#4FBF7F', '#FFE3A3', '#F6D27A', '#E0525A'];
const FIN_LUCES = ['#F6D27A', '#FFF4DD', '#D8B76A', '#FFE3A3'];

function escenaNavidad(esc, T, etapa, nivel, cant) {
  const pal = T.paleta, el = T.elementos, celu = esCelu();
  const completa = nivel === 'completa', inicial = etapa === 'inicial';
  if (el.ramas !== false) {
    esc.appendChild(nodo(A.ramaPino(celu ? 230 : 340, { semilla: 3, conEsferas: el.esferas === false ? [] : [[0.34, pal.b, 9], [0.62, pal.a, 7], [0.86, '#2C7A55', 8]] }), 'tm-pieza tm-rama tm-rama-izq'));
  }
  if (completa && el.esferas !== false && !celu) {
    [[pal.b, 70, '#FFD9D9'], [pal.a, 110, '#FFF4DD'], ['#2C7A55', 52, '#D9F5E4']].forEach(([c, l, b], i) => esc.appendChild(nodo(A.esfera(c, b, l), `tm-pieza tm-esfera tm-esfera-${i + 1}`)));
  }
  if (completa && !inicial && el.arboles !== false) {
    esc.appendChild(nodo(A.arbol(), 'tm-pieza tm-arbol tm-arbol-1'));
    if (!celu) esc.appendChild(nodo(A.arbol({ verde: '#1A5A3D', verde2: '#277A52' }), 'tm-pieza tm-arbol tm-arbol-2'));
  }
  if (completa && !inicial && el.regalos !== false && !celu) {
    esc.appendChild(nodo(A.regalo(pal.b, pal.a), 'tm-pieza tm-regalo tm-regalo-1'));
    esc.appendChild(nodo(A.regalo('#1F6A47', '#F4D995', 46, 36), 'tm-pieza tm-regalo tm-regalo-2'));
  }
  if (completa && !inicial && el.papaNoel !== false) esc.appendChild(nodo(A.papaNoel(), 'tm-pieza tm-papa'));
  if (el.particulas !== false) {
    const extra = { inicial: 0.6, completa: 1, intensa: 1.35, nochebuena: 1.5 }[etapa] || 1;
    particulas(esc, [['polvo', 'caer', [pal.c, pal.a], [5, 11]], ['estrella', 'flotar', [pal.c, '#fff'], [8, 14]], ['polvo', 'caer', [pal.a], [4, 8]]], Math.round(cant * extra), 11);
  }
}
function escenaFinAnio(esc, T, nivel, cant, inst) {
  const pal = T.paleta, el = T.elementos, celu = esCelu(), completa = nivel === 'completa';
  if (el.fuegos !== false) {
    (completa ? (celu ? [1, 2] : [1, 2, 3, 4]) : [1]).forEach((i) => esc.appendChild(nodo(A.fuego(i % 2 ? pal.a : '#F6D27A', i % 2 ? '#FFF4DD' : pal.a, i), `tm-pieza tm-fuego tm-fuego-${i}`)));
  }
  if (completa) esc.appendChild(nodo(`<span>${Number(inst.slice(0, 4)) + 1}</span>`, 'tm-pieza tm-anio'));
  if (completa && el.brindis !== false && !celu) esc.appendChild(nodo(A.copas(pal.a, pal.c), 'tm-pieza tm-copas'));
  if (el.particulas !== false || el.confeti !== false) {
    const tipos = [['polvo', 'caer', [pal.c, pal.a], [4, 9]]];
    if (el.confeti !== false) tipos.push(['confeti', 'caer', [pal.a, '#FFF4DD', '#F6D27A', '#E9C2A6'], [6, 10]], ['serpentina', 'caer', [pal.a, '#FFF4DD'], [12, 18]]);
    if (el.estrellas !== false) tipos.push(['estrella', 'flotar', ['#FFF4DD', pal.a], [7, 13]]);
    particulas(esc, tipos, Math.round(cant * 1.2), 21);
  }
}
function escenaVerano(esc, T, nivel, cant) {
  const pal = T.paleta, el = T.elementos, celu = esCelu(), completa = nivel === 'completa';
  if (el.sol !== false && completa) esc.appendChild(nodo(A.sol(pal.b, pal.c), 'tm-pieza tm-sol'));
  if (el.hojas !== false) {
    esc.appendChild(nodo(A.hojaPalmera(celu ? 200 : 300, { semilla: 5 }), 'tm-pieza tm-palmera tm-palmera-1'));
    if (completa && !celu) esc.appendChild(nodo(A.hojaPalmera(240, { semilla: 12, color: '#34A876', color2: '#22805A', curva: 55 }), 'tm-pieza tm-palmera tm-palmera-2'));
    if (completa) esc.appendChild(nodo(A.hojaMonstera(), 'tm-pieza tm-monstera'));
  }
  if (el.agua !== false && completa) esc.appendChild(nodo(A.olas(pal.a, '#9FE7DF'), 'tm-pieza tm-agua'));
  const tipos = [];
  if (el.burbujas !== false) tipos.push(['burbuja', 'subir', ['#BFF3EE', pal.a], [8, 18]]);
  if (el.particulas !== false) tipos.push(['polvo', 'flotar', [pal.c, pal.b], [5, 10]]);
  if (tipos.length) particulas(esc, tipos, cant, 31);
}
function escenaGenerica(esc, T, nivel, cant) {
  const pal = T.paleta, el = T.elementos, celu = esCelu(), completa = nivel === 'completa';
  if (el.flores && T.id !== 'diamadre') esc.appendChild(nodo(A.ramaFlores(celu ? 200 : 300, { flor: pal.a, flor2: pal.c }), 'tm-pieza tm-rama tm-rama-izq tm-rama-flor'));
  if (T.id === 'diamadre' && el.flores !== false) esc.appendChild(nodo(A.ramoFlores(pal.a, pal.b), 'tm-pieza tm-ramo'));
  if (T.id === 'tropical' && el.hojas !== false) { esc.appendChild(nodo(A.hojaPalmera(celu ? 200 : 280, { semilla: 7 }), 'tm-pieza tm-palmera tm-palmera-1')); if (completa) esc.appendChild(nodo(A.hojaMonstera(pal.a, '#1F6A47'), 'tm-pieza tm-monstera')); }
  if (el.agua && completa) esc.appendChild(nodo(A.olas(pal.a, '#9FE7DF'), 'tm-pieza tm-agua'));
  if (el.huevos && completa) [[pal.a, pal.c], [pal.b, pal.a], ['#E9D5B7', pal.b]].forEach(([a, b], i) => esc.appendChild(nodo(A.huevo(a, b), `tm-pieza tm-huevo tm-huevo-${i + 1}`)));
  if (el.mascaras && completa && !celu) esc.appendChild(nodo(A.mascara(pal.a, pal.b), 'tm-pieza tm-mascara'));
  if (el.neblina) esc.appendChild(nodo('', 'tm-pieza tm-neblina'));
  if (el.vapor && completa) esc.appendChild(nodo('<i></i><i></i><i></i>', 'tm-pieza tm-vapor'));
  const tipos = [];
  if (el.hojas && T.id !== 'tropical') tipos.push(['hoja', 'caer', [pal.a, pal.b, pal.c], [10, 18]]);
  if (el.petalos) tipos.push(['petalo', 'caer', [pal.a, pal.c], [8, 14]]);
  if (el.corazones) tipos.push(['corazon', 'caer', [pal.a, pal.c, pal.b], [8, 15]]);
  if (el.mariposas) tipos.push(['mariposa', 'flotar', [pal.b, pal.a], [14, 22]]);
  if (el.confeti) tipos.push(['confeti', 'caer', [pal.a, pal.b, pal.c], [6, 10]]);
  if (el.cintas) tipos.push(['serpentina', 'caer', [pal.a, pal.b], [12, 18]]);
  if (el.copos) tipos.push(['copo', 'caer', ['#fff', pal.c], [8, 13]]);
  if (el.gotas) tipos.push(['gota', 'caer', [pal.c], [5, 8]]);
  if (el.estrellas) tipos.push(['estrella', 'flotar', [pal.c, pal.a], [7, 12]]);
  if (el.particulas && !tipos.length) tipos.push(['polvo', 'flotar', [pal.c, pal.a], [5, 10]]);
  if (tipos.length) particulas(esc, tipos, cant, 41);
}
function complementos(esc, r, nivel) {
  if (nivel !== 'completa' && nivel !== 'moderada') return;
  r.complementos.forEach((c, i) => {
    const T = E.cfg.temas[c.tema]; if (!T) return; const el = T.elementos || {};
    const ins = el.escarapela ? A.escarapela() : el.coronas ? A.corona(T.paleta.a) : el.lazo ? A.lazoRosa() : '';
    if (ins) { const n = nodo(ins, 'tm-pieza tm-insignia'); n.style.setProperty('--tm-ins', String(i)); esc.appendChild(n); }
    if (el.estrellas && nivel === 'completa') particulas(esc, [['estrella', 'flotar', [T.paleta.c, T.paleta.a], [7, 12]]], 8, 51 + i);
  });
}

// ── Ambiente de toda la pantalla: nieve / destellos y Papá Noel en trineo ─
const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function fondoClaro() {
  const c = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
  if (!c || (c[3] !== undefined && Number(c[3]) === 0)) return false;
  return (Number(c[0]) * 299 + Number(c[1]) * 587 + Number(c[2]) * 114) / 1000 > 170;
}
function ambiente(T, tema, int) {
  const el = T.elementos || {};
  const claro = fondoClaro();
  if ((el.nieve || el.destellos) && !sinMovimiento()) {
    const capa = nodo('', 'tm-ambiente' + (claro ? ' tm-claro' : '') + (el.destellos && !el.nieve ? ' tm-dorado' : ''));
    const r = A.azar(77), n = Math.round((esCelu() ? 18 : 34) * (0.5 + int * 0.7));
    let h = '';
    for (let i = 0; i < n; i++) {
      const tam = 2 + r() * 4.5, dur = 12 + r() * 14;
      h += `<i style="left:${(r() * 100).toFixed(1)}%;width:${tam.toFixed(1)}px;height:${tam.toFixed(1)}px;--dur:${dur.toFixed(1)}s;--del:${(-r() * dur).toFixed(1)}s;--der:${Math.round((r() - 0.5) * 80)}px;--op:${(0.35 + r() * 0.5).toFixed(2)}${tam < 3.2 ? ';filter:blur(.4px)' : ''}"></i>`;
    }
    capa.innerHTML = h; document.body.appendChild(capa);
  }
  if (el.santaVuela && !sinMovimiento()) programarVuelo(PREVIEW ? 1500 : 5000 + Math.random() * 7000);
}
function programarVuelo(ms) {
  clearTimeout(E.timerVuelo);
  E.timerVuelo = setTimeout(() => {
    if (!document.hidden) {
      const v = nodo(A.trineo(), 'tm-vuelo' + (Math.random() < 0.5 ? ' tm-vuelo-b' : ''));
      v.style.top = (6 + Math.random() * (esCelu() ? 22 : 30)).toFixed(1) + 'vh';
      v.addEventListener('animationend', (e) => { if (e.target === v) v.remove(); });
      document.body.appendChild(v);
      setTimeout(() => v.remove(), 30000);
    }
    programarVuelo(PREVIEW ? 22000 : 70000 + Math.random() * 80000);
  }, ms);
}

// ── Dibujo ──────────────────────────────────────────────────────────────
let ultimoAncho = 0;
function dibujar() {
  const r = E.r, html = document.documentElement;
  quitarTodo();
  ['temporada', 'temporadaEtapa', 'tmNivel', 'tmEn'].forEach((k) => delete html.dataset[k]);
  const tema = r.principal.tema, T = E.cfg.temas[tema];
  const aj = E.cfg.ajustes, nivel = (aj.paginas || {})[E.pagina] || 'minima';
  const oculto = !PREVIEW && localStorage.getItem(OCULTO) === '1';
  if (!T || tema === 'original' || tema === 'sobrio' || nivel === 'ninguna') return;
  asegurarEstilos();
  const conBoton = E.pagina !== 'admin' && nivel !== 'minima' && !PREVIEW;
  if (oculto) { html.dataset.temporada = 'oculta'; if (conBoton) botonVisitante(true, null); return; }

  const pal = T.paleta, el = T.elementos || {}, etapa = r.principal.etapa || '';
  const int = Math.max(0, Math.min(100, Number((aj.intensidad || {})[esCelu() ? 'cel' : 'pc']) || 0)) / 100;
  html.dataset.tmEn = E.pagina; html.dataset.temporada = tema; if (etapa) html.dataset.temporadaEtapa = etapa; html.dataset.tmNivel = nivel;
  [['a', pal.a], ['b', pal.b], ['c', pal.c], ['d', pal.d]].forEach(([k, v]) => html.style.setProperty('--tm-' + k, v));
  html.style.setProperty('--tm-int', String(0.45 + int * 0.55));

  // 1) Encabezado: guirnalda de luces o línea de acento.
  const hero = heroDe();
  let cab = encabezado() || hero;
  // Paneles sin encabezado (Admin Depilación): arriba del contenido principal.
  if (!cab && E.pagina === 'admin') cab = [...document.querySelectorAll('.main-content, main')].find(visible) || null;
  // El panel admin muestra el encabezado recién después de iniciar sesión: reintenta.
  clearTimeout(E.reintento);
  if (!cab && (E.intentos = (E.intentos || 0) + 1) < 40) E.reintento = setTimeout(dibujar, 1500);
  if (cab) {
    posicionar(cab);
    // Las luces van DETRÁS de los textos y botones: en el encabezado, capa
    // aislada con z-index -1; en el hero, justo encima del fondo (z 1 < contenido).
    const enHero = cab === hero;
    if (!enHero) cab.style.isolation = 'isolate';
    const ubicar = (n) => { if (!enHero) return cab.appendChild(n); const fondo = [...cab.querySelectorAll(':scope > .hero-bg, :scope > .hero-glass-overlay, :scope > .hero-img-bg')].pop(); if (fondo) fondo.after(n); else cab.prepend(n); };
    const chica = nivel === 'minima' || E.pagina === 'admin' || innerWidth < 1100; // en celu/tablet: fina, pegada al borde inferior
    if (el.luces) {
      const g = nodo('', 'tm-guirnalda' + (chica ? ' tm-chica' : '') + (enHero || cab.matches('.main-content, main') ? ' tm-arriba' : '') + (enHero ? ' tm-en-hero' : ' tm-detras'));
      ultimoAncho = cab.clientWidth || innerWidth;
      g.innerHTML = A.guirnalda(ultimoAncho, { colores: tema === 'finanio' ? FIN_LUCES : NAV_LUCES, paso: chica ? 64 : 86, alto: chica ? 14 : 22 });
      ubicar(g);
    } else ubicar(nodo('', 'tm-acento' + (enHero || cab.matches('.main-content, main') ? ' tm-arriba' : '') + (enHero ? ' tm-en-hero' : ' tm-detras')));
  }
  ambiente(T, tema, int);
  if (nivel === 'minima') return;

  // 2) Escena dentro del hero (siempre por debajo del contenido).
  if (hero) {
    posicionar(hero);
    const esc = nodo('', `tm-escena tm-nivel-${nivel}`);
    const nav = encabezado();
    const tope = nav && getComputedStyle(nav).position === 'fixed' && hero.getBoundingClientRect().top + scrollY < 5 ? Math.round(nav.getBoundingClientRect().height) : 0;
    esc.style.setProperty('--tm-top', tope + 'px');
    const base = { completa: esCelu() ? 14 : 24, moderada: esCelu() ? 6 : 10, discreta: 0 }[nivel] || 0;
    const cant = Math.round(base * int);
    if (tema === 'navidad') escenaNavidad(esc, T, etapa, nivel, cant);
    else if (tema === 'finanio') escenaFinAnio(esc, T, nivel, cant, ahora());
    else if (tema === 'verano') escenaVerano(esc, T, nivel, cant);
    else escenaGenerica(esc, T, nivel, cant);
    complementos(esc, r, nivel);
    // Va justo después del fondo: queda debajo del texto, los botones y la foto.
    const fondo = hero.querySelector(':scope > .hero-bg, :scope > .hero-glass-overlay, :scope > .hero-img-bg');
    if (fondo) fondo.after(esc); else hero.prepend(esc);
  }

  // 3) Mensaje de temporada debajo del hero.
  if ((nivel === 'completa' || nivel === 'moderada') && aj.mensajeVisible !== false) {
    let txt = textoMensaje(T, r, ahora());
    if (tema === 'finanio' && el.cuentaRegresiva) { const c = cuentaRegresiva(ahora()); if (c) txt = txt ? `${txt} · ${c}` : c; }
    if (txt) {
      const m = document.createElement('div');
      m.className = 'tm-mensaje'; m.setAttribute('data-tm', ''); m.setAttribute('role', 'note');
      const icono = tema === 'finanio' ? A.copas(pal.a, pal.c) : `<svg viewBox="0 0 24 24"><use href="#tm-s-${tema === 'navidad' || tema === 'finanio' ? 'estrella' : (el.flores || el.petalos ? 'flor' : el.corazones ? 'corazon' : el.hojas ? 'hoja' : 'estrella')}"/></svg>`;
      m.innerHTML = `<span class="tm-mensaje-ico" aria-hidden="true">${icono}</span><span class="tm-mensaje-txt"></span><span class="tm-mensaje-ico tm-espejo" aria-hidden="true">${icono}</span>`;
      m.querySelector('.tm-mensaje-txt').textContent = txt;
      if (hero && hero.parentNode) { hero.after(m); if (conBoton) botonVisitante(false, m); }
    }
  }

  // 4) Pie de página.
  if (nivel === 'completa' && el.pie !== false) {
    const pie = document.querySelector('footer');
    if (pie) {
      posicionar(pie);
      if (el.luces) { const g = nodo(A.guirnalda(pie.clientWidth || innerWidth, { colores: tema === 'finanio' ? FIN_LUCES : NAV_LUCES, semilla: 13 }), 'tm-guirnalda tm-arriba tm-pie'); pie.appendChild(g); }
      else pie.appendChild(nodo('', 'tm-acento tm-arriba'));
    }
  }
}

// Botón para que cada visitante oculte (o vuelva a mostrar) la decoración.
// Visible: dentro de la franja del mensaje. Oculta: un enlace discreto al pie.
function botonVisitante(oculto, franja) {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('data-tm', '');
  const t = oculto ? 'Mostrar la decoración de temporada' : 'Ocultar la decoración de temporada';
  b.title = t;
  b.addEventListener('click', () => { if (oculto) localStorage.removeItem(OCULTO); else localStorage.setItem(OCULTO, '1'); dibujar(); const nb = document.querySelector('.tm-visitante, .tm-mostrar'); if (nb) nb.focus({ preventScroll: true }); });
  if (oculto) {
    b.className = 'tm-mostrar'; b.textContent = '✦ ' + t;
    const pie = document.querySelector('footer');
    if (pie) { const w = document.createElement('div'); w.className = 'tm-mostrar-wrap'; w.setAttribute('data-tm', ''); w.appendChild(b); pie.appendChild(w); }
    return;
  }
  if (!franja) return;
  b.className = 'tm-visitante'; b.setAttribute('aria-label', t);
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  franja.appendChild(b);
}

// ── Evaluación ──────────────────────────────────────────────────────────
function evaluar(forzar) {
  try {
    const cfg = configEfectiva(E.guardada);
    if (E.forzado.tema) { cfg.ajustes.modo = 'manual'; cfg.ajustes.emergencia = false; cfg.ajustes.manual = { tema: E.forzado.tema, etapa: E.forzado.etapa || undefined }; }
    E.cfg = cfg;
    const r = resolver(cfg, ahora());
    const k = claveResultado(r) + '|' + JSON.stringify(cfg.ajustes.paginas) + JSON.stringify(cfg.ajustes.intensidad) + cfg.ajustes.mensajeVisible + JSON.stringify(cfg.temas[r.principal.tema] || {});
    E.r = r;
    if (forzar || k !== E.clave) { E.clave = k; dibujar(); }
  } catch (e) { console.warn('[temporadas]', e); quitarTodo(); }
}

function iniciar() {
  if (!PREVIEW) { try { const c = localStorage.getItem(CACHE); if (c) E.guardada = JSON.parse(c); } catch (e) { /* caché dañada */ } }
  evaluar(true);
  if (PREVIEW) {
    window.addEventListener('message', (ev) => {
      if (ev.origin !== location.origin || !ev.data || ev.data.tipo !== 'tm-config') return;
      E.guardada = ev.data.guardada || null;
      if ('instante' in ev.data) E.forzado.instante = ev.data.instante || FECHA_FIJA;
      if ('tema' in ev.data) { E.forzado.tema = ev.data.tema || null; E.forzado.etapa = ev.data.etapa || null; }
      evaluar(true);
    });
    try { parent.postMessage({ tipo: 'tm-listo' }, location.origin); } catch (e) { /* sin panel */ }
  } else {
    import('/js/firebase-web.js').then(({ db, doc, onSnapshot }) => {
      onSnapshot(doc(db, 'configuracion', 'temporadas'), (snap) => {
        E.guardada = typeof snap.exists === 'function' && snap.exists() ? snap.data() : null;
        try { localStorage.setItem(CACHE, JSON.stringify(E.guardada)); } catch (e) { /* sin espacio */ }
        evaluar(true);
      }, (e) => console.warn('[temporadas] config:', e && (e.code || e.message)));
    }).catch((e) => console.warn('[temporadas] firebase:', e && e.message));
    sincronizarHora();
  }
  setInterval(() => { if (!document.hidden) evaluar(false); }, 60000);
  document.addEventListener('visibilitychange', () => {
    document.documentElement.classList.toggle('tm-pausa', document.hidden);
    if (!document.hidden) evaluar(false);
  });
  let to = 0, celu = esCelu();
  window.addEventListener('resize', () => {
    clearTimeout(to);
    to = setTimeout(() => { const g = document.querySelector('.tm-guirnalda'); const cab = g && g.parentElement; if (esCelu() !== celu || (cab && Math.abs(cab.clientWidth - ultimoAncho) > 40)) { celu = esCelu(); dibujar(); } }, 250);
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
