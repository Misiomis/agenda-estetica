// Panel admin → «💲 Precios y tarjeta»: precios de depilación (efectivo o
// transferencia), recargo con tarjeta de crédito y la leyenda que se muestra
// en la página pública. Lógica pura en js/precios-depi.js.
//
// Escribe solo en config/comboPrecios (mismo formato de siempre, lo lee
// también admin-depi), config/preciosPago y config/comboPreciosAnterior
// (copia del estado anterior para «Deshacer»). No toca reservas ni cobros
// ya registrados: cada turno conserva el precio con el que se reservó.
import * as PD from './precios-depi.js?v=20261231';

const CSS = `
.pd-bg{position:fixed;inset:0;z-index:100500;background:rgba(20,40,30,.42);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px}
.pd-modal{width:min(940px,100%);max-height:94vh;max-height:94dvh;display:flex;flex-direction:column;background:var(--bg,#F6F4ED);border-radius:18px;border:1px solid var(--border-strong,#7C8D81);box-shadow:0 24px 70px rgba(22,61,50,.28);color:var(--ink,#20382B);overflow:hidden}
.pd-h{display:flex;align-items:flex-start;gap:12px;padding:16px 20px 12px;border-bottom:1px solid var(--border,#D8DFD7);background:var(--surface,#fff)}
.pd-h h2{margin:0;font-family:'Playfair Display',serif;font-size:21px;font-weight:600;color:var(--forest,#2D4A32)}
.pd-h p{margin:3px 0 0;font-size:12.5px;color:var(--ink-soft,#526358);line-height:1.45}
.pd-x{margin-left:auto;flex-shrink:0;width:38px;height:38px;border-radius:50%;border:1px solid var(--border-strong,#7C8D81);background:#fff;font-size:18px;cursor:pointer;color:var(--forest,#2D4A32)}
.pd-x:focus-visible,.pd-btn:focus-visible,.pd-in:focus-visible{outline:2px solid var(--forest,#2D4A32);outline-offset:2px}
.pd-b{flex:1;overflow-y:auto;padding:16px 20px 20px;display:flex;flex-direction:column;gap:14px}
.pd-b>*{flex-shrink:0}
.pd-card{background:var(--surface,#fff);border:1px solid var(--border,#D8DFD7);border-radius:14px;padding:14px 16px}
.pd-card-t{display:flex;align-items:center;gap:8px;font-size:14.5px;font-weight:800;color:var(--forest,#2D4A32);margin:0 0 4px}
.pd-card-s{font-size:12.5px;color:var(--ink-soft,#526358);margin:0 0 12px;line-height:1.45}
.pd-fila{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:flex-end}
.pd-l{display:flex;flex-direction:column;gap:5px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft,#526358)}
.pd-in{font:inherit;font-size:14px;font-weight:600;text-transform:none;letter-spacing:0;color:var(--ink,#20382B);background:#fff;border:1px solid var(--border-strong,#7C8D81);border-radius:10px;padding:9px 11px;min-height:40px;box-sizing:border-box}
.pd-in:focus{border-color:var(--forest,#2D4A32);box-shadow:0 0 0 3px rgba(45,74,50,.12);outline:none}
.pd-in.err{border-color:var(--danger,#AD2E2E);background:#FDF3F2}
.pd-pct{position:relative;display:inline-flex;align-self:flex-start}.pd-pct .pd-in{width:96px;padding-right:30px;text-align:right}
.pd-pct::after{content:'%';position:absolute;right:11px;top:50%;transform:translateY(-50%);font-weight:800;color:var(--ink-soft,#526358);pointer-events:none}
.pd-check{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--ink,#20382B);cursor:pointer;min-height:40px}
.pd-check input{width:18px;height:18px;accent-color:var(--forest,#2D4A32)}
textarea.pd-in{width:100%;min-height:62px;resize:vertical;font-weight:500;line-height:1.45}
.pd-prev{margin-top:10px;font-size:13px;line-height:1.5;background:var(--sage-soft,#EEF3EE);border:1px dashed var(--border-strong,#7C8D81);border-radius:10px;padding:9px 12px}
.pd-prev small{display:block;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-soft,#526358);margin-bottom:2px}
.pd-btn{font:inherit;font-size:13px;font-weight:700;min-height:40px;padding:8px 14px;border-radius:999px;border:1px solid var(--border-strong,#7C8D81);background:#fff;color:var(--forest,#2D4A32);cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.pd-btn:hover{background:var(--sage-soft,#EEF3EE)}
.pd-btn[disabled]{opacity:.5;cursor:not-allowed}
.pd-btn-p{background:var(--forest,#2D4A32);border-color:var(--forest,#2D4A32);color:#fff}.pd-btn-p:hover{background:var(--forest-deep,#223B28)}
.pd-btn-mini{min-height:32px;padding:5px 11px;font-size:12px}
.pd-tools{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;padding:12px;background:var(--sage-soft,#EEF3EE);border-radius:12px;margin-bottom:12px}
.pd-tools .pd-esp{flex:1}
.pd-grupo{font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-soft,#526358);margin:14px 0 6px;padding-bottom:5px;border-bottom:1px solid var(--border,#D8DFD7)}
.pd-grupo:first-of-type{margin-top:0}
.pd-tabla{width:100%;border-collapse:collapse;font-size:13px}
.pd-tabla th{font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-soft,#526358);text-align:left;padding:6px 8px;border-bottom:1px solid var(--border,#D8DFD7)}
.pd-tabla td{padding:7px 8px;border-bottom:1px solid var(--border,#EEF1EE);vertical-align:middle}
.pd-tabla tr.pd-mod td{background:#FFFBEF}
.pd-tabla .pd-num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.pd-tabla .pd-in{width:118px;text-align:right;min-height:36px;padding:6px 10px}
.pd-zona b{display:block;font-size:13.5px}.pd-zona small{color:var(--ink-soft,#526358);font-size:11.5px}
.pd-tarj{font-weight:700;color:var(--forest,#2D4A32)}
.pd-dif{font-size:11.5px;font-weight:800;border-radius:999px;padding:2px 8px;white-space:nowrap}
.pd-dif.up{background:#FFF4DC;color:#7A5300}.pd-dif.down{background:#E6F0F8;color:#2B5B84}
.pd-meta{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:12px;color:var(--ink-soft,#526358)}
.pd-f{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;align-items:center;padding:12px 20px;border-top:1px solid var(--border,#D8DFD7);background:var(--surface,#fff)}
.pd-f .pd-estado{margin-right:auto;font-size:12.5px;font-weight:700;color:var(--ink-soft,#526358)}
.pd-f .pd-estado.mod{color:#7A5300}
.pd-acc{display:flex;flex-wrap:wrap;gap:8px}
.pd-err{font-size:12.5px;font-weight:700;color:var(--danger,#AD2E2E);margin-top:6px}
.pd-ok{font-size:12.5px;font-weight:700;color:#7A5300;background:#FFF4DC;border:1px solid rgba(138,106,34,.3);border-radius:10px;padding:8px 11px;margin:-4px 0 12px}
.pd-hint{display:block;margin-top:-2px;text-transform:none;letter-spacing:0;font-weight:600;font-size:11.5px}
.pd-carga{padding:30px;text-align:center;color:var(--ink-soft,#526358)}
.pd-inline{display:flex;flex-direction:column;color:var(--ink,#20382B)}
.pd-inline .pd-b{padding:0;overflow:visible}
.pd-inline .pd-f{position:sticky;bottom:0;z-index:5;margin-top:14px;border:1px solid var(--border,#D8DFD7);border-radius:14px;box-shadow:0 -6px 18px rgba(0,0,0,.10)}
.pd-oscuro{--bg:transparent;--surface:#0f2219;--border:rgba(255,255,255,.10);--border-strong:rgba(160,210,182,.38);--ink:rgba(220,244,228,.94);--ink-soft:rgba(160,210,182,.82);--forest:#86efac;--sage-soft:rgba(30,122,78,.14);--danger:#f87171}
.pd-oscuro .pd-in{background:rgba(0,0,0,.22);color:var(--ink)}
.pd-oscuro .pd-in.err{background:rgba(248,113,113,.12)}
.pd-oscuro .pd-in:focus{box-shadow:0 0 0 3px rgba(134,239,172,.16)}
.pd-oscuro select.pd-in option{background:#0f2219;color:rgba(220,244,228,.94)}
.pd-oscuro .pd-btn{background:rgba(255,255,255,.04);color:var(--forest)}
.pd-oscuro .pd-btn:hover{background:rgba(30,122,78,.22)}
.pd-oscuro .pd-btn-p{background:#1e7a4e;border-color:#1e7a4e;color:#fff}.pd-oscuro .pd-btn-p:hover{background:#166534}
.pd-oscuro .pd-check input{accent-color:#1e7a4e}
.pd-oscuro .pd-tabla tr.pd-mod td{background:rgba(251,191,36,.08)}
.pd-oscuro .pd-dif.up,.pd-oscuro .pd-ok{background:rgba(251,191,36,.13);color:#fcd34d;border-color:rgba(251,191,36,.3)}
.pd-oscuro .pd-dif.down{background:rgba(96,165,250,.14);color:#93c5fd}
.pd-oscuro .pd-f .pd-estado.mod{color:#fcd34d}
.pd-oscuro .pd-prev{background:rgba(30,122,78,.10)}
.pd-card-th{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap}.pd-card-th>div{flex:1;min-width:240px}
.pd-grupo-h{display:flex;align-items:center;gap:10px;margin:18px 0 6px;padding-bottom:6px;border-bottom:1px solid var(--border,#D8DFD7)}
.pd-grupo-h:first-child{margin-top:2px}
.pd-grupo-h .pd-grupo{margin:0;padding:0;border:none;flex:1}
.pd-tabla-ed td{padding:9px 8px}
.pd-tabla .pd-zona-ed{min-width:240px}
.pd-tabla .pd-zona-ed .pd-in{display:block;width:100%;text-align:left;min-height:34px;padding:6px 10px}
.pd-zona-ed .pd-nom{font-weight:700;margin-bottom:5px}
.pd-zona-ed .pd-det{font-size:12.5px;font-weight:500}
.pd-tabla .pd-dur{width:108px;text-align:left;cursor:pointer}
.pd-antes{display:block;margin-top:4px;font-size:11px;font-weight:700;color:var(--ink-soft,#526358)}
.pd-antes:empty{display:none}
.pd-acc-f{white-space:nowrap;text-align:right;width:1%}
.pd-acc-f .pd-btn+.pd-btn{margin-left:6px}
.pd-fg{display:none}.pd-fg.visible{display:inline-flex}
.pd-fg.ok{background:transparent!important;color:var(--forest,#2D4A32)!important;border-color:var(--forest,#2D4A32)!important}
.pd-del{color:var(--danger,#AD2E2E)!important;border-color:rgba(173,46,46,.35)!important}
.pd-del:hover{background:rgba(248,113,113,.12)!important}
.pd-nuevo{display:inline-block;margin-top:6px;font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#7A5300;background:#FFF4DC;border-radius:999px;padding:2px 9px}
.pd-oscuro .pd-nuevo{background:rgba(251,191,36,.13);color:#fcd34d}
.pd-vacio{color:var(--ink-soft,#526358);font-size:12.5px;padding:14px 8px!important}
.pd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (max-width:760px){
 .pd-tabla-ed td.pd-zona-ed{display:block;min-width:0;padding-bottom:6px}
 .pd-tabla-ed td[data-l]{flex-wrap:wrap}
 .pd-tabla-ed .pd-antes{flex-basis:100%;text-align:right;margin-top:0}
 .pd-tabla-ed .pd-dur{width:140px}
 .pd-tabla-ed td.pd-acc-f{display:flex;justify-content:flex-end;gap:8px;width:100%;padding-top:8px}
 .pd-tabla-ed .pd-acc-f .pd-btn+.pd-btn{margin-left:0}
 .pd-tabla-ed .pd-acc-f .pd-btn{min-height:38px}
 .pd-grupo-h{flex-wrap:wrap}
 .pd-tabla tr.pd-mod td,.pd-oscuro .pd-tabla tr.pd-mod td{background:transparent}
 .pd-tabla tr.pd-mod{background:#FFFBEF;border-color:rgba(138,106,34,.45)}
 .pd-oscuro .pd-tabla tr.pd-mod{background:rgba(251,191,36,.07);border-color:rgba(251,191,36,.32)}
}
@media (max-width:760px){
 .pd-bg{align-items:flex-end;padding:0}
 .pd-modal{width:100%;max-height:96vh;max-height:96dvh;border-radius:20px 20px 0 0}
 .pd-h{padding:14px 16px 10px}.pd-b{padding:14px 14px 18px}.pd-f{padding:10px 14px;position:sticky;bottom:0}
 .pd-f .pd-estado{flex-basis:100%;margin:0}.pd-f .pd-btn{flex:1 1 auto;justify-content:center}
 .pd-tabla thead{display:none}
 .pd-tabla,.pd-tabla tbody,.pd-tabla tr,.pd-tabla td{display:block;width:100%;box-sizing:border-box}
 .pd-tabla tr{border:1px solid var(--border,#D8DFD7);border-radius:12px;padding:10px 12px;margin-bottom:8px;background:var(--surface,#fff)}
 .pd-inline .pd-f{border-radius:14px 14px 0 0;margin:14px -12px 0;bottom:var(--pd-abajo-cel,0px);flex-wrap:nowrap;flex-direction:column;align-items:stretch;gap:6px}
 .pd-inline .pd-f .pd-acc{width:100%}.pd-inline .pd-f .pd-btn{flex:1 1 0;justify-content:center}
 .pd-inline textarea.pd-in{min-height:96px}
 .pd-tabla td{border:none;padding:3px 0}
 .pd-tabla td[data-l]{display:flex;justify-content:space-between;align-items:center;gap:10px}
 .pd-tabla td[data-l]::before{content:attr(data-l);font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-soft,#526358)}
 .pd-tabla .pd-in{width:140px}
 .pd-tools .pd-esp{display:none}
}`;

export function initPreciosDepi(ctx) {
  const { db, F } = ctx;
  const E = ctx.escapeHtml || ((s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  if (!document.getElementById('pd-css')) { const st = document.createElement('style'); st.id = 'pd-css'; st.textContent = CSS; document.head.appendChild(st); }

  // Config de pago disponible para los cobros (interés de tarjeta sugerido).
  let CFG = PD.normalizarConfigPago(null);
  const publicar = () => { window.__mimarPreciosPago = CFG; document.dispatchEvent(new window.CustomEvent('mimar-precios-pago', { detail: CFG })); };
  publicar();
  F.getDoc(F.doc(db, 'config', 'preciosPago')).then((s) => { if (s.exists()) { CFG = PD.normalizarConfigPago(s.data()); publicar(); } }).catch(() => {});

  let S = null; // estado del panel abierto (modal o pestaña)
  let RAIZ = null; // elemento que contiene el panel
  let ED = false; // modo «todo en un lugar» (admin-depi): también nombre, descripción y duración
  const raiz = () => (RAIZ && RAIZ.isConnected ? RAIZ : null);

  // ── Tratamientos (modo ED): config/combosDepi y config/comboDuraciones ──
  const DUR_DEF = 60;
  const OPC_DUR = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240];
  const clon = (x) => JSON.parse(JSON.stringify(x));
  const durDe = (m, id) => { const n = Number(m && m[id]); return Number.isFinite(n) && n > 0 ? n : DUR_DEF; };
  const durTxt = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}`);
  const lista = () => (S && S.ed ? S.combosDraft : S ? S.combos : []);
  const buscar = (grupos, id) => { for (const g of grupos) { const c = (g.combos || []).find((x) => x && x.id === id); if (c) return { g, c }; } return null; };
  const filaTr = (id) => [...(raiz()?.querySelectorAll('#pd-tabla tr[data-id]') || [])].find((tr) => tr.dataset.id === id) || null;
  function filaCambios(id) {
    const g = buscar(S.combos, id)?.c, d = buscar(S.combosDraft, id)?.c;
    const nuevo = S.nuevos.has(id);
    const texto = !!d && (nuevo || !g || (d.nombre || '').trim() !== (g.nombre || '').trim() || (d.detalle || '').trim() !== (g.detalle || '').trim());
    const dur = durDe(S.durDraft, id) !== durDe(S.durG, id);
    const precio = S.draft[id] !== S.guardado[id];
    return { nuevo, texto, dur, precio, alguno: texto || dur || precio };
  }
  // Problemas que impiden guardar (nombre vacío o sin precio).
  function problemas() {
    if (!S || !S.ed) return [];
    const out = [];
    S.combosDraft.forEach((g) => g.combos.forEach((c) => {
      if (!(c.nombre || '').trim()) out.push('falta el nombre de un tratamiento');
      else if (S.draft[c.id] == null && !S.errores.has(c.id)) out.push(`falta el precio de «${c.nombre.trim()}»`);
    }));
    return out;
  }
  // Aplica nombre/descripción (y combos nuevos) de la edición sobre una lista de grupos.
  function aplicarTextos(grupos, ids) {
    ids.forEach((id) => {
      const d = buscar(S.combosDraft, id); if (!d) return;
      const nombre = (d.c.nombre || '').trim(), detalle = (d.c.detalle || '').trim();
      const ya = buscar(grupos, id);
      if (ya) { ya.c.nombre = nombre; ya.c.detalle = detalle; return; }
      let g = grupos.find((x) => x.grupo === d.g.grupo);
      if (!g) { g = { grupo: d.g.grupo, combos: [] }; grupos.push(g); }
      if (!Array.isArray(g.combos)) g.combos = [];
      g.combos.push({ id, nombre, detalle });
    });
    return grupos;
  }
  // Escribe en config/combosDepi partiendo de lo guardado (no pisa otros cambios).
  async function escribirCombos(ids) {
    const sc = await F.getDoc(F.doc(db, 'config', 'combosDepi'));
    const base = sc.exists() && Array.isArray(sc.data().grupos) && sc.data().grupos.length ? clon(sc.data().grupos) : clon(S.combos).map((g) => ({ grupo: g.grupo, combos: g.combos.map(({ id, nombre, detalle }) => ({ id, nombre, detalle })) }));
    await F.setDoc(F.doc(db, 'config', 'combosDepi'), { grupos: aplicarTextos(base, ids) });
    aplicarTextos(S.combos, ids);
    ids.forEach((id) => { S.nuevos.delete(id); const d = buscar(S.combosDraft, id); if (d) { d.c.nombre = (d.c.nombre || '').trim(); d.c.detalle = (d.c.detalle || '').trim(); } });
  }
  async function escribirDuraciones(ids) {
    const sd = await F.getDoc(F.doc(db, 'config', 'comboDuraciones'));
    const base = sd.exists() ? { ...sd.data() } : {};
    ids.forEach((id) => { base[id] = durDe(S.durDraft, id); });
    await F.setDoc(F.doc(db, 'config', 'comboDuraciones'), base);
    ids.forEach((id) => { S.durG[id] = durDe(S.durDraft, id); });
  }

  async function cargar() {
    const [sp, sc, sg, sa, sd] = await Promise.all([
      F.getDoc(F.doc(db, 'config', 'comboPrecios')), F.getDoc(F.doc(db, 'config', 'combosDepi')),
      F.getDoc(F.doc(db, 'config', 'preciosPago')), F.getDoc(F.doc(db, 'config', 'comboPreciosAnterior')),
      ED ? F.getDoc(F.doc(db, 'config', 'comboDuraciones')) : Promise.resolve(null),
    ]);
    const guardadoRaw = sp.exists() ? sp.data() : {};
    const combos = clon(PD.combosVigentes(sc.exists() ? sc.data().grupos : null));
    const guardado = PD.preciosEfectivos(guardadoRaw, combos);
    const cfg = PD.normalizarConfigPago(sg.exists() ? sg.data() : null);
    const meta = sg.exists() ? sg.data() : {};
    const durG = sd && sd.exists() ? { ...sd.data() } : {};
    return { ed: ED, combos, combosDraft: clon(combos), durG, durDraft: { ...durG }, nuevos: new Set(), guardadoRaw, guardado, draft: { ...guardado }, cfg, cfgDraft: { ...cfg }, anterior: sa.exists() ? sa.data() : null, metaPago: meta, metaPrecios: guardadoRaw.__actualizado || null, errores: new Set() };
  }

  const cambios = () => {
    if (!S) return { precios: 0, pago: false, combos: 0, durs: 0 };
    const precios = Object.keys(S.draft).filter((id) => S.draft[id] !== S.guardado[id]).length;
    const pago = S.cfgDraft.recargoCreditoPct !== S.cfg.recargoCreditoPct || S.cfgDraft.recargoDebito !== S.cfg.recargoDebito || S.cfgDraft.leyenda !== S.cfg.leyenda;
    let combos = 0, durs = 0;
    if (S.ed) S.combosDraft.forEach((g) => g.combos.forEach((c) => { const f = filaCambios(c.id); if (f.texto) combos++; if (f.dur) durs++; }));
    return { precios, pago, combos, durs };
  };
  const hayCambios = (c) => !!(c.precios || c.pago || c.combos || c.durs);

  function cerrar() { document.getElementById('pd-bg')?.remove(); document.removeEventListener('keydown', onKey, true); S = null; RAIZ = null; }
  async function pedirCierre() {
    const c = cambios();
    if (hayCambios(c) && !(await ctx.confirmar({ titulo: '¿Salir sin guardar?', texto: 'Hay cambios sin guardar en los precios o en el recargo de tarjeta.', si: 'Salir sin guardar', no: 'Seguir editando', tono: 'peligro' }))) return;
    cerrar();
  }
  function onKey(e) { if (e.key === 'Escape' && !document.querySelector('.mdlg-fondo')) { e.preventDefault(); pedirCierre(); } }

  async function abrir() {
    cerrar(); ED = false;
    const bg = document.createElement('div'); bg.id = 'pd-bg'; bg.className = 'pd-bg';
    bg.innerHTML = `<div class="pd-modal" role="dialog" aria-modal="true" aria-labelledby="pd-tit">
      <div class="pd-h"><div><h2 id="pd-tit">💲 Precios y tarjeta</h2><p>Precios de depilación y recargo con tarjeta de crédito. Lo que guardes acá se ve en la página de reservas y se usa en los cobros. Los turnos ya reservados conservan su precio.</p></div>
      <button type="button" class="pd-x" data-pd="cerrar" aria-label="Cerrar">✕</button></div>
      <div class="pd-b"><div class="pd-carga">Cargando precios…</div></div>
      <div class="pd-f"></div></div>`;
    document.body.appendChild(bg); RAIZ = bg;
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('click', onClick); bg.addEventListener('input', onInput); bg.addEventListener('change', onInput);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) pedirCierre(); });
    try { S = await cargar(); pintar(); }
    catch (e) { console.error('Precios: no se pudo cargar', e); bg.querySelector('.pd-b').innerHTML = `<div class="pd-card"><p class="pd-err">No se pudieron cargar los precios (${E(e.code || e.message || 'sin conexión')}). Reintentá en un momento.</p></div>`; }
  }

  const pctOk = (v) => PD.validarPct(v, { min: 0, max: 100 });
  function pintarPie() {
    const pie = raiz()?.querySelector('.pd-f'); if (!pie || !S) return;
    const c = cambios(); const hay = hayCambios(c); const probs = problemas(); const err = S.errores.size > 0 || probs.length > 0;
    const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`;
    const txtErr = S.errores.size ? '⚠️ Revisá los valores marcados en rojo' : probs.length ? `⚠️ Para guardar: ${probs[0]}${probs.length > 1 ? ` (y ${probs.length - 1} más)` : ''}` : '';
    pie.innerHTML = `<span class="pd-estado ${hay ? 'mod' : ''}" aria-live="polite">${err ? E(txtErr) : hay ? `✏️ Sin guardar: ${[c.combos ? pl(c.combos, 'tratamiento', 'tratamientos') : '', c.durs ? pl(c.durs, 'duración', 'duraciones') : '', c.precios ? pl(c.precios, 'precio', 'precios') : '', c.pago ? 'recargo / leyenda' : ''].filter(Boolean).join(' · ')}` : '✓ Todo guardado'}</span>
      <span class="pd-acc">${RAIZ && RAIZ.id === 'pd-bg' ? '<button type="button" class="pd-btn" data-pd="cerrar">Cerrar</button>' : '<button type="button" class="pd-btn" data-pd="restablecer" ' + (hay ? '' : 'disabled') + ' title="Descartar los cambios sin guardar">↺ Descartar</button>'}
      <button type="button" class="pd-btn pd-btn-p" data-pd="guardar" ${hay && !err ? '' : 'disabled'}>💾 Guardar cambios</button></span>`;
  }
  function filaHtml(c) {
    const g = S.guardado[c.id], d = S.draft[c.id];
    const pctRec = S.cfgDraft.recargoCreditoPct;
    const mod = d !== g;
    const dif = g > 0 && d != null && mod ? Math.round(((d - g) / g) * 1000) / 10 : null;
    return `<tr class="${mod ? 'pd-mod' : ''}" data-id="${E(c.id)}">
      <td class="pd-zona"><b>${E(c.nombre)}</b><small>${E(c.detalle)}</small></td>
      <td class="pd-num" data-l="Guardado">${g != null ? PD.formatPrecio(g) : '<span style="color:var(--danger)">Sin precio</span>'}</td>
      <td class="pd-num" data-l="Efectivo / transf."><input class="pd-in ${S.errores.has(c.id) ? 'err' : ''}" data-pd="precio" data-id="${E(c.id)}" inputmode="numeric" value="${d != null ? PD.formatPrecio(d) : ''}" aria-label="Precio de ${E(c.nombre)} en efectivo o transferencia"></td>
      <td class="pd-num pd-tarj" data-l="Tarjeta de crédito">${d != null ? PD.formatPrecio(PD.precioTarjeta(d, pctRec)) : '—'}</td>
      <td class="pd-num" data-l="Cambio">${dif != null ? `<span class="pd-dif ${dif > 0 ? 'up' : 'down'}">${dif > 0 ? '+' : ''}${String(dif).replace('.', ',')} %</span>` : ''}</td></tr>`;
  }
  // Fila editable (modo ED): nombre, descripción, duración, precio, tarjeta y acciones.
  function filaHtmlEd(c) {
    const id = c.id, g = S.guardado[id], d = S.draft[id], f = filaCambios(id);
    const dur = durDe(S.durDraft, id);
    const opcs = [...new Set([...OPC_DUR, dur])].sort((a, b) => a - b);
    const sinNom = !(c.nombre || '').trim();
    return `<tr class="${f.alguno ? 'pd-mod' : ''}" data-id="${E(id)}">
      <td class="pd-zona pd-zona-ed"><input class="pd-in pd-nom ${sinNom ? 'err' : ''}" data-pd="nom" data-id="${E(id)}" value="${E(c.nombre)}" maxlength="60" placeholder="Nombre" aria-label="Nombre del tratamiento"><input class="pd-in pd-det" data-pd="det" data-id="${E(id)}" value="${E(c.detalle)}" maxlength="160" placeholder="Descripción (ej: Rostro + Axilas)" aria-label="Descripción de ${E(c.nombre)}">${f.nuevo ? '<span class="pd-nuevo">Nuevo · sin guardar</span>' : ''}</td>
      <td class="pd-num" data-l="Duración"><select class="pd-in pd-dur" data-pd="dur" data-id="${E(id)}" aria-label="Duración de ${E(c.nombre)}">${opcs.map((m) => `<option value="${m}" ${m === dur ? 'selected' : ''}>${durTxt(m)}</option>`).join('')}</select></td>
      <td class="pd-num" data-l="Efectivo / transf."><input class="pd-in ${S.errores.has(id) || d == null ? 'err' : ''}" data-pd="precio" data-id="${E(id)}" inputmode="numeric" value="${d != null ? PD.formatPrecio(d) : ''}" placeholder="$0" aria-label="Precio de ${E(c.nombre)} en efectivo o transferencia"><small class="pd-antes">${antesTxt(id)}</small></td>
      <td class="pd-num pd-tarj" data-l="Tarjeta de crédito">${d != null ? PD.formatPrecio(PD.precioTarjeta(d, S.cfgDraft.recargoCreditoPct)) : '—'}</td>
      <td class="pd-acc-f"><button type="button" class="pd-btn pd-btn-mini pd-btn-p pd-fg ${f.alguno ? 'visible' : ''}" data-pd="fila-guardar" data-id="${E(id)}" title="Guardar solo este tratamiento (también con Enter)">💾 Guardar</button><button type="button" class="pd-btn pd-btn-mini pd-del" data-pd="fila-borrar" data-id="${E(id)}" title="Eliminar tratamiento" aria-label="Eliminar ${E(c.nombre)}">🗑</button></td></tr>`;
  }
  function antesTxt(id) {
    const g = S.guardado[id], d = S.draft[id];
    if (!(g > 0) || d == null || d === g) return '';
    const dif = Math.round(((d - g) / g) * 1000) / 10;
    return `antes ${PD.formatPrecio(g)} · ${dif > 0 ? '+' : ''}${String(dif).replace('.', ',')} %`;
  }
  // Actualiza el estado visual de una fila sin repintarla (no pierde el foco).
  function refrescarFila(id) {
    const tr = filaTr(id); if (!tr || !S || !S.ed) return;
    const f = filaCambios(id);
    tr.classList.toggle('pd-mod', f.alguno);
    const b = tr.querySelector('[data-pd="fila-guardar"]');
    if (b && !b.disabled) { b.classList.toggle('visible', f.alguno); b.classList.remove('ok'); b.textContent = '💾 Guardar'; }
    const a = tr.querySelector('.pd-antes'); if (a) a.textContent = antesTxt(id);
    const d = S.draft[id]; const td = tr.querySelector('.pd-tarj'); if (td) td.textContent = d != null ? PD.formatPrecio(PD.precioTarjeta(d, S.cfgDraft.recargoCreditoPct)) : '—';
  }
  function pintarTabla() {
    const t = document.getElementById('pd-tabla'); if (!t) return;
    if (S.ed) {
      t.innerHTML = S.combosDraft.map((g, gi) => `<div class="pd-grupo-h"><p class="pd-grupo">${E(g.grupo)}</p>${ctx.pedirNuevoCombo ? `<button type="button" class="pd-btn pd-btn-mini" data-pd="agregar" data-g="${gi}">＋ Agregar</button>` : ''}</div><table class="pd-tabla pd-tabla-ed"><thead><tr><th>Tratamiento</th><th class="pd-num">Duración</th><th class="pd-num">Efectivo / transferencia</th><th class="pd-num">Tarjeta de crédito (+${E(PD.pctTxt(S.cfgDraft.recargoCreditoPct))} %)</th><th><span class="pd-sr">Acciones</span></th></tr></thead><tbody>${g.combos.length ? g.combos.map(filaHtmlEd).join('') : '<tr><td colspan="5" class="pd-vacio">Todavía no hay tratamientos en este grupo.</td></tr>'}</tbody></table>`).join('');
      return;
    }
    t.innerHTML =S.combos.map((g) => `<p class="pd-grupo">${E(g.grupo)}</p><table class="pd-tabla"><thead><tr><th>Zona</th><th class="pd-num">Guardado</th><th class="pd-num">Efectivo / transferencia</th><th class="pd-num">Tarjeta de crédito (+${E(PD.pctTxt(S.cfgDraft.recargoCreditoPct))} %)</th><th class="pd-num">Cambio</th></tr></thead><tbody>${g.combos.map(filaHtml).join('')}</tbody></table>`).join('');
  }
  function pintarPrevLeyenda() {
    const p = document.getElementById('pd-prev'); if (!p) return;
    const ej = S.draft['mini-e'] != null ? S.draft['mini-e'] : 22000;
    p.innerHTML = `<small>Así se ve en la página</small>💵 ${E(PD.textoLeyenda(S.cfgDraft))}<br><span style="color:var(--ink-soft)">Ejemplo: ${PD.formatPrecio(ej)} en efectivo o transferencia → <b>${PD.formatPrecio(PD.precioTarjeta(ej, S.cfgDraft.recargoCreditoPct))}</b> con tarjeta de crédito.</span>`;
  }
  function pintar() {
    const b = raiz()?.querySelector('.pd-b'); if (!b || !S) return;
    const fmtF = (x) => { const ms = x && (x.toMillis ? x.toMillis() : x.seconds ? x.seconds * 1000 : null); return ms ? new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null; };
    const ultPago = fmtF(S.metaPago.actualizadoEn), ultPrec = S.metaPrecios && fmtF(S.metaPrecios.en);
    const secRec = `
      <section class="pd-card" aria-labelledby="pd-t1">
        <p class="pd-card-t" id="pd-t1">💳 Recargo con tarjeta</p>
        <p class="pd-card-s">Se suma sobre el precio de lista cuando pagan con tarjeta de crédito. En efectivo o transferencia se cobra el precio de lista. Al registrar un cobro con tarjeta, el interés viene sugerido con este porcentaje (se puede cambiar en el momento).</p>
        <div class="pd-fila">
          <label class="pd-l">Recargo tarjeta de crédito<span class="pd-pct"><input class="pd-in" id="pd-rec" data-pd="rec" inputmode="decimal" value="${E(PD.pctTxt(S.cfgDraft.recargoCreditoPct))}" aria-label="Porcentaje de recargo con tarjeta de crédito"></span></label>
          <label class="pd-check"><input type="checkbox" id="pd-deb" data-pd="deb" ${S.cfgDraft.recargoDebito ? 'checked' : ''}> También con tarjeta de débito</label>
        </div>
        <div class="pd-err" id="pd-rec-err" hidden></div>
        <label class="pd-l" style="margin-top:12px">Leyenda que se muestra junto a los precios <span class="pd-hint">Se ve en reservas, consulta y kit. El porcentaje no se muestra al público.</span>
          <textarea class="pd-in" id="pd-ley" data-pd="ley" maxlength="240">${E(S.cfgDraft.leyenda)}</textarea></label>
        <div class="pd-prev" id="pd-prev"></div>
        ${ultPago ? `<p class="pd-meta" style="margin-top:8px">Último cambio: ${E(ultPago)}${S.metaPago.actualizadoPor ? ' · ' + E(S.metaPago.actualizadoPor) : ''}</p>` : ''}
      </section>`;
    const cabPre = S.ed
      ? `<div class="pd-card-th"><div><p class="pd-card-t" id="pd-t2">✨ Tratamientos y precios</p>
        <p class="pd-card-s">Todo en un solo lugar: nombre, descripción, duración y precio de cada tratamiento. El precio que escribís es el de <b>efectivo o transferencia</b>; el de tarjeta se calcula solo. Guardá una fila con <b>💾 Guardar</b> (o Enter) o todo junto con «Guardar cambios».</p></div>
        ${ctx.pedirNuevoCombo ? '<button type="button" class="pd-btn pd-btn-p" data-pd="nuevo">➕ Nuevo tratamiento</button>' : ''}</div>`
      : `<p class="pd-card-t" id="pd-t2">✨ Precios de depilación</p>
        <p class="pd-card-s">El precio que escribís es el de <b>efectivo o transferencia</b>. El de tarjeta se calcula solo con el recargo. Podés cambiar uno por uno o subir/bajar todos por porcentaje: nada se guarda hasta tocar «Guardar cambios».</p>`;
    const secPre = `
      <section class="pd-card" aria-labelledby="pd-t2">
        ${cabPre}
        <div class="pd-tools">
          <label class="pd-l">Porcentaje<span class="pd-pct"><input class="pd-in" id="pd-aj" inputmode="decimal" value="10" aria-label="Porcentaje para subir o bajar todos los precios"></span></label>
          <label class="pd-l">Redondear a<select class="pd-in" id="pd-red" aria-label="Redondeo"><option value="100">$100</option><option value="500">$500</option><option value="1000">$1.000</option><option value="10">$10</option></select></label>
          <button type="button" class="pd-btn" data-pd="subir">⬆ Subir todos</button>
          <button type="button" class="pd-btn" data-pd="bajar">⬇ Bajar todos</button>
          <span class="pd-esp"></span>
          <button type="button" class="pd-btn pd-btn-mini" data-pd="restablecer">↺ Volver a lo guardado</button>
        </div>
        <div class="pd-err" id="pd-aj-err" hidden></div><div class="pd-ok" id="pd-aj-ok" role="status" hidden></div>
        <div id="pd-tabla"></div>
        <div class="pd-meta" style="margin-top:10px">
          ${ultPrec ? `<span>Último cambio de precios: ${E(ultPrec)}${S.metaPrecios.por ? ' · ' + E(S.metaPrecios.por) : ''}</span>` : '<span>Todavía no se guardaron precios desde el panel: rigen los precios de lista actuales.</span>'}
          ${S.anterior && S.anterior.precios ? '<button type="button" class="pd-btn pd-btn-mini" data-pd="deshacer">↩ Deshacer el último cambio guardado</button>' : ''}
          <button type="button" class="pd-btn pd-btn-mini" data-pd="copiar">📋 Copiar lista para WhatsApp</button>
        </div>
      </section>`;
    b.innerHTML = S.ed ? secPre + secRec : secRec + secPre;
    pintarTabla(); pintarPrevLeyenda(); pintarPie();
  }

  function onInput(e) {
    const el = e.target; if (!S || !el) return;
    const k = el.dataset && el.dataset.pd;
    if (k === 'precio') {
      const id = el.dataset.id; const v = PD.parsePrecio(el.value);
      if (v == null || v <= 0) { S.errores.add(id); el.classList.add('err'); }
      else { S.errores.delete(id); el.classList.remove('err'); S.draft[id] = v; }
      if (S.ed) { if (e.type === 'change' && v > 0) el.value = PD.formatPrecio(v); refrescarFila(id); pintarPie(); return; }
      if (e.type === 'change' && v > 0) { el.value = PD.formatPrecio(v); const tr = el.closest('tr'); if (tr) tr.outerHTML = filaHtml(S.combos.flatMap((g) => g.combos).find((c) => c.id === id)); }
      else { const tr = el.closest('tr'); if (tr && v > 0) { tr.classList.toggle('pd-mod', v !== S.guardado[id]); const td = tr.querySelector('.pd-tarj'); if (td) td.textContent = PD.formatPrecio(PD.precioTarjeta(v, S.cfgDraft.recargoCreditoPct)); } }
      pintarPie(); return;
    }
    if (k === 'rec') {
      const r = pctOk(el.value); const er = document.getElementById('pd-rec-err');
      if (!r.ok) { el.classList.add('err'); er.hidden = false; er.textContent = r.error; S.errores.add('__rec'); }
      else { el.classList.remove('err'); er.hidden = true; S.errores.delete('__rec'); S.cfgDraft.recargoCreditoPct = r.pct; if (e.type === 'change') pintarTabla(); else { document.querySelectorAll('#pd-tabla tr[data-id]').forEach((tr) => { const d = S.draft[tr.dataset.id]; const td = tr.querySelector('.pd-tarj'); if (td && d != null) td.textContent = PD.formatPrecio(PD.precioTarjeta(d, r.pct)); }); } }
      pintarPrevLeyenda(); pintarPie(); return;
    }
    if ((k === 'nom' || k === 'det') && S.ed) {
      const x = buscar(S.combosDraft, el.dataset.id); if (!x) return;
      if (k === 'nom') { x.c.nombre = el.value; el.classList.toggle('err', !el.value.trim()); } else x.c.detalle = el.value;
      refrescarFila(el.dataset.id); pintarPie(); return;
    }
    if (k === 'dur' && S.ed) { S.durDraft[el.dataset.id] = Number(el.value) || DUR_DEF; refrescarFila(el.dataset.id); pintarPie(); return; }
    if (k === 'deb') { S.cfgDraft.recargoDebito = el.checked; pintarPie(); return; }
    if (k === 'ley') { S.cfgDraft.leyenda = el.value.trim() || PD.CONFIG_PAGO_DEFAULT.leyenda; pintarPrevLeyenda(); pintarPie(); }
  }

  async function onClick(e) {
    const b = e.target.closest('[data-pd]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'TEXTAREA') return;
    const k = b.dataset.pd;
    if (k === 'cerrar') return pedirCierre();
    if (!S) return;
    if (k === 'subir' || k === 'bajar') {
      const r = PD.validarPct(document.getElementById('pd-aj').value, { min: 0, max: 300 }); const er = document.getElementById('pd-aj-err');
      if (!r.ok || !r.pct) { er.hidden = false; er.textContent = r.ok ? 'Escribí un porcentaje mayor a 0.' : r.error; return; }
      er.hidden = true;
      const paso = Number(document.getElementById('pd-red').value) || 100;
      const pct = k === 'subir' ? r.pct : -Math.min(r.pct, 90);
      S.draft = { ...S.draft, ...PD.ajustarPorcentaje(Object.fromEntries(Object.entries(S.draft).filter(([, v]) => v != null)), pct, paso) };
      S.errores = new Set([...S.errores].filter((x) => x.startsWith('__')));
      pintarTabla(); pintarPrevLeyenda(); pintarPie();
      const okEl = document.getElementById('pd-aj-ok'); if (okEl) { okEl.hidden = false; okEl.textContent = `${k === 'subir' ? '⬆ Subiste' : '⬇ Bajaste'} todos los precios un ${PD.pctTxt(Math.abs(pct))} % (redondeo a ${PD.formatPrecio(paso)}). Revisá la tabla y tocá «Guardar cambios».`; }
      return;
    }
    if (k === 'nuevo' || k === 'agregar') return agregarTratamiento(k === 'agregar' ? S.combosDraft[Number(b.dataset.g)]?.grupo : null);
    if (k === 'fila-guardar') return guardarFila(b.dataset.id);
    if (k === 'fila-borrar') return borrarFila(b.dataset.id);
    if (k === 'restablecer') {
      if (b.closest('.pd-f')) { S.draft = { ...S.guardado }; S.cfgDraft = { ...S.cfg }; S.errores = new Set(); if (S.ed) { S.combosDraft = clon(S.combos); S.durDraft = { ...S.durG }; S.nuevos = new Set(); } pintar(); return; }
      const okEl = document.getElementById('pd-aj-ok'); if (okEl) okEl.hidden = true; S.draft = { ...S.guardado }; S.errores = new Set([...S.errores].filter((x) => x.startsWith('__'))); pintarTabla(); pintarPie(); return;
    }
    if (k === 'copiar') {
      const txt = PD.textoLista(lista(), S.draft, S.cfgDraft);
      try { await navigator.clipboard.writeText(txt); ctx.aviso('Lista copiada: pegala en WhatsApp.'); }
      catch (_) { ctx.aviso('No se pudo copiar automáticamente en este dispositivo.'); }
      return;
    }
    if (k === 'deshacer') return deshacer();
    if (k === 'guardar') return guardar(b);
  }

  async function guardar(btn) {
    const c = cambios(); if (!hayCambios(c) || S.errores.size || problemas().length) return;
    const lineas = [];
    const idsTexto = [], idsDur = [];
    if (S.ed) S.combosDraft.forEach((g) => g.combos.forEach((x) => { const f = filaCambios(x.id); if (f.texto) idsTexto.push(x.id); if (f.dur) idsDur.push(x.id); }));
    if (idsTexto.length) { const n = idsTexto.filter((id) => S.nuevos.has(id)).length; lineas.push(`Tratamientos: ${idsTexto.length} con nombre o descripción ${n ? `(${n} nuevo${n === 1 ? '' : 's'})` : 'cambiados'}.`); }
    if (idsDur.length) lineas.push(`Duración: ${idsDur.length} tratamiento${idsDur.length === 1 ? '' : 's'}.`);
    if (c.precios) {
      const ej = Object.keys(S.draft).filter((id) => S.draft[id] !== S.guardado[id]).slice(0, 4).map((id) => { const x = lista().flatMap((g) => g.combos.map((cc) => ({ ...cc, g: g.grupo }))).find((cc) => cc.id === id); return `${x ? x.nombre + ' (' + x.g.replace('Para ', '') + ')' : id}: ${S.guardado[id] != null ? PD.formatPrecio(S.guardado[id]) + ' → ' : 'nuevo, '}${PD.formatPrecio(S.draft[id])}`; });
      lineas.push(`Se actualizan ${c.precios} precio${c.precios === 1 ? '' : 's'} de depilación. ${ej.join(' · ')}${c.precios > 4 ? ' …' : ''}`);
    }
    if (c.pago) lineas.push(`Recargo con tarjeta de crédito: ${PD.pctTxt(S.cfgDraft.recargoCreditoPct)} %${S.cfgDraft.recargoDebito ? ' (también débito)' : ''}.`);
    lineas.push('Se ve enseguida en la página de reservas. Los turnos ya reservados mantienen su precio.');
    if (!(await ctx.confirmar({ titulo: '¿Guardar los cambios?', texto: lineas.join('\n'), si: 'Sí, guardar', no: 'Volver' }))) return;
    btn.disabled = true; btn.textContent = 'Guardando…';
    const quien = ctx.usuario ? ctx.usuario() : '';
    try {
      // Copia del estado anterior (para «Deshacer») antes de escribir.
      if (c.precios || c.pago) await F.setDoc(F.doc(db, 'config', 'comboPreciosAnterior'), { precios: PD.aTexto(S.guardado), preciosPago: S.cfg, guardadoEn: F.serverTimestamp(), por: quien });
      if (c.precios) {
        const extra = Object.fromEntries(Object.entries(S.guardadoRaw).filter(([k]) => !(k in S.draft) && k !== '__actualizado'));
        await F.setDoc(F.doc(db, 'config', 'comboPrecios'), { ...extra, ...PD.aTexto(S.draft), __actualizado: { en: F.serverTimestamp(), por: quien } });
      }
      if (c.pago) await F.setDoc(F.doc(db, 'config', 'preciosPago'), { ...S.cfgDraft, actualizadoEn: F.serverTimestamp(), actualizadoPor: quien });
      // Primero el precio, después el tratamiento: un combo nuevo nunca queda publicado sin precio.
      if (idsDur.length) await escribirDuraciones(idsDur);
      if (idsTexto.length) await escribirCombos(idsTexto);
      CFG = { ...S.cfgDraft }; publicar(); if (ctx.onGuardado) try { ctx.onGuardado(); } catch (_) {}
      ctx.aviso(S.ed ? '✓ Cambios guardados. Ya se ven en la página de reservas y en el formulario de turnos.' : '✓ Precios guardados. Ya se ven en la página de reservas.');
      S = await cargar(); pintar();
    } catch (e) {
      console.error('Precios: guardar', e);
      ctx.aviso('No se pudo guardar: ' + (e.code || e.message || 'sin conexión') + '. Reintentá.');
      pintarPie();
    }
  }

  // ── Acciones por fila (modo ED) ──
  async function agregarTratamiento(grupoFijo) {
    if (!S || !S.ed || !ctx.pedirNuevoCombo) return;
    const r = await ctx.pedirNuevoCombo(grupoFijo ? { grupoFijo } : { grupos: S.combosDraft.map((g) => g.grupo) });
    if (!r || !S) return;
    const id = 'custom_' + Date.now();
    let g = S.combosDraft.find((x) => x.grupo === r.grupo);
    if (!g) { g = { grupo: r.grupo, combos: [] }; S.combosDraft.push(g); }
    g.combos.push({ id, nombre: String(r.nombre || '').trim(), detalle: String(r.detalle || '').trim() });
    S.nuevos.add(id);
    pintarTabla(); pintarPie();
    const tr = filaTr(id);
    if (tr) { tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => tr.querySelector('[data-pd="precio"]')?.focus({ preventScroll: true }), 250); }
  }

  let ocupadoFila = false;
  async function guardarFila(id) {
    if (!S || !S.ed || ocupadoFila) return;
    const x = buscar(S.combosDraft, id); if (!x) return;
    const tr = filaTr(id);
    const nombre = (x.c.nombre || '').trim();
    if (!nombre) { tr?.querySelector('[data-pd="nom"]')?.focus(); ctx.aviso('No se puede guardar: falta el nombre del tratamiento.'); return; }
    if (S.errores.has(id) || S.draft[id] == null) { tr?.querySelector('[data-pd="precio"]')?.focus(); ctx.aviso(`No se puede guardar: falta un precio válido para «${nombre}».`); return; }
    const f = filaCambios(id); if (!f.alguno) return;
    const btn = tr?.querySelector('[data-pd="fila-guardar"]');
    ocupadoFila = true; if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    const quien = ctx.usuario ? ctx.usuario() : '';
    try {
      if (f.precio) {
        await F.setDoc(F.doc(db, 'config', 'comboPreciosAnterior'), { precios: PD.aTexto(S.guardado), preciosPago: S.cfg, guardadoEn: F.serverTimestamp(), por: quien });
        const sp = await F.getDoc(F.doc(db, 'config', 'comboPrecios'));
        const base = sp.exists() ? { ...sp.data() } : PD.aTexto(S.guardado);
        await F.setDoc(F.doc(db, 'config', 'comboPrecios'), { ...base, [id]: PD.formatPrecio(S.draft[id]), __actualizado: { en: F.serverTimestamp(), por: quien } });
        S.anterior = { precios: PD.aTexto(S.guardado), preciosPago: S.cfg };
        S.guardado[id] = S.draft[id];
        S.guardadoRaw = { ...base, [id]: PD.formatPrecio(S.draft[id]) };
      }
      if (f.dur) await escribirDuraciones([id]);
      if (f.texto) await escribirCombos([id]);
      if (ctx.onGuardado) try { ctx.onGuardado(); } catch (_) {}
      const nuevoTr = filaTr(id);
      if (nuevoTr && f.nuevo) nuevoTr.querySelector('.pd-nuevo')?.remove();
      if (btn) btn.disabled = false;
      refrescarFila(id);
      const b2 = filaTr(id)?.querySelector('[data-pd="fila-guardar"]');
      if (b2) { b2.textContent = '✓ Guardado'; b2.classList.add('visible', 'ok'); setTimeout(() => { if (b2.classList.contains('ok')) { b2.classList.remove('ok'); refrescarFila(id); } }, 2200); }
      pintarPie();
    } catch (e) {
      console.error('Tratamientos: guardar fila', e);
      if (btn) { btn.disabled = false; btn.textContent = '💾 Guardar'; }
      ctx.aviso('No se pudo guardar: ' + (e.code || e.message || 'sin conexión') + '. Reintentá.');
    } finally { ocupadoFila = false; }
  }

  async function borrarFila(id) {
    if (!S || !S.ed) return;
    const x = buscar(S.combosDraft, id); if (!x) return;
    const nombre = (x.c.nombre || '').trim() || 'este tratamiento';
    const nuevo = S.nuevos.has(id);
    if (!(await ctx.confirmar(nuevo
      ? { titulo: '¿Quitar el tratamiento nuevo?', texto: `«${nombre}» todavía no se guardó.`, si: 'Sí, quitar', no: 'Volver', tono: 'peligro' }
      : { titulo: `¿Eliminar «${nombre}»?`, texto: 'Deja de mostrarse en la página de reservas y en el formulario de turnos. Los turnos ya agendados no cambian.', si: 'Sí, eliminar', no: 'Volver', tono: 'peligro' }))) return;
    if (!S) return;
    try {
      if (!nuevo) {
        const sc = await F.getDoc(F.doc(db, 'config', 'combosDepi'));
        const base = sc.exists() && Array.isArray(sc.data().grupos) && sc.data().grupos.length ? clon(sc.data().grupos) : clon(S.combos).map((g) => ({ grupo: g.grupo, combos: g.combos.map(({ id: i, nombre: n, detalle: d }) => ({ id: i, nombre: n, detalle: d })) }));
        base.forEach((g) => { g.combos = (g.combos || []).filter((c) => c && c.id !== id); });
        await F.setDoc(F.doc(db, 'config', 'combosDepi'), { grupos: base });
        S.combos.forEach((g) => { g.combos = g.combos.filter((c) => c.id !== id); });
      }
      S.combosDraft.forEach((g) => { g.combos = g.combos.filter((c) => c.id !== id); });
      S.nuevos.delete(id); S.errores.delete(id); delete S.draft[id]; delete S.guardado[id];
      if (!nuevo && ctx.onGuardado) try { ctx.onGuardado(); } catch (_) {}
      pintarTabla(); pintarPie();
    } catch (e) { console.error('Tratamientos: eliminar', e); ctx.aviso('No se pudo eliminar: ' + (e.code || e.message || 'sin conexión') + '. Reintentá.'); }
  }

  async function deshacer() {
    const a = S.anterior; if (!a || !a.precios) return;
    const ant = PD.preciosEfectivos(a.precios, S.combos);
    const n = Object.keys(ant).filter((id) => ant[id] !== S.guardado[id]).length;
    const cfgA = PD.normalizarConfigPago(a.preciosPago);
    const cambiaPago = cfgA.recargoCreditoPct !== S.cfg.recargoCreditoPct || cfgA.recargoDebito !== S.cfg.recargoDebito || cfgA.leyenda !== S.cfg.leyenda;
    if (!n && !cambiaPago) { ctx.aviso('Lo guardado ya es igual al estado anterior.'); return; }
    if (!(await ctx.confirmar({ titulo: '¿Deshacer el último cambio?', texto: `Vuelven ${n} precio${n === 1 ? '' : 's'} al valor anterior${cambiaPago ? ` y el recargo a ${PD.pctTxt(cfgA.recargoCreditoPct)} %` : ''}. Lo actual queda guardado como «anterior», así podés rehacerlo.`, si: 'Sí, deshacer', no: 'Volver' }))) return;
    const quien = ctx.usuario ? ctx.usuario() : '';
    try {
      await F.setDoc(F.doc(db, 'config', 'comboPreciosAnterior'), { precios: PD.aTexto(S.guardado), preciosPago: S.cfg, guardadoEn: F.serverTimestamp(), por: quien });
      const extra = Object.fromEntries(Object.entries(S.guardadoRaw).filter(([k]) => !(k in ant) && k !== '__actualizado'));
      await F.setDoc(F.doc(db, 'config', 'comboPrecios'), { ...extra, ...PD.aTexto(ant), __actualizado: { en: F.serverTimestamp(), por: quien, deshacer: true } });
      if (cambiaPago) await F.setDoc(F.doc(db, 'config', 'preciosPago'), { ...cfgA, actualizadoEn: F.serverTimestamp(), actualizadoPor: quien });
      CFG = cambiaPago ? cfgA : CFG; publicar(); if (ctx.onGuardado) try { ctx.onGuardado(); } catch (_) {}
      ctx.aviso('↩ Listo: volvieron los valores anteriores.');
      S = await cargar(); pintar();
    } catch (e) { console.error('Precios: deshacer', e); ctx.aviso('No se pudo deshacer: ' + (e.code || e.message || 'sin conexión')); }
  }

  // Mismo panel, dentro de una pestaña (admin-depi → Configuración → Precios).
  async function montar(cont, opts = {}) {
    if (!cont) return;
    if (RAIZ && RAIZ.id === 'pd-bg') cerrar();
    const previo = raiz() && cont.contains(raiz()) ? raiz() : null;
    const c = cambios();
    if (previo && S && hayCambios(c) && S.ed === !!opts.editarCombos) { pintar(); return; } // conserva lo que se estaba editando
    ED = !!opts.editarCombos;
    cont.innerHTML = '';
    const w = document.createElement('div'); w.className = 'pd-inline' + (opts.oscuro ? ' pd-oscuro' : '');
    w.innerHTML = '<div class="pd-b"><div class="pd-carga">Cargando precios…</div></div><div class="pd-f"></div>';
    if (opts.abajoCel) w.style.setProperty('--pd-abajo-cel', opts.abajoCel + 'px'); // barra fija inferior del celular
    cont.appendChild(w); RAIZ = w; S = null;
    w.addEventListener('click', onClick); w.addEventListener('input', onInput); w.addEventListener('change', onInput);
    w.addEventListener('keydown', (e) => { // Enter en una fila = guardar esa fila
      const el = e.target; if (e.key !== 'Enter' || !S || !S.ed || !el.matches || !el.matches('input[data-pd="nom"],input[data-pd="det"],input[data-pd="precio"]')) return;
      e.preventDefault(); if (el.dataset.pd === 'precio') onInput({ target: el, type: 'change' }); guardarFila(el.dataset.id);
    });
    try { S = await cargar(); if (RAIZ === w) pintar(); }
    catch (e) { console.error('Precios: no se pudo cargar', e); w.querySelector('.pd-b').innerHTML = `<div class="pd-card"><p class="pd-err">No se pudieron cargar los precios (${E(e.code || e.message || 'sin conexión')}). Reintentá en un momento.</p></div>`; }
  }
  const sinGuardar = () => !!(raiz() && hayCambios(cambios()));

  window.abrirPreciosDepi = abrir;
  window.montarPreciosDepi = montar;
  window.preciosDepiSinGuardar = sinGuardar;
}
