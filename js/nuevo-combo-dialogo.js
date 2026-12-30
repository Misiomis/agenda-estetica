// Cuadro «Nuevo combo» de los paneles de depilación (reemplaza los prompt()
// nativos). Pide nombre, descripción y grupo en un solo paso.
// pedirNuevoCombo({ grupos: ['Para ellas', …], grupoFijo }) → { nombre, detalle, grupo } | null
const CSS = `
.nc-fondo{position:fixed;inset:0;z-index:100600;background:rgba(2,8,5,.66);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;animation:nc-in .15s ease-out}
.nc{width:min(460px,100%);background:#0d1f16;border:1px solid rgba(134,239,172,.28);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.6);color:rgba(220,244,228,.94);padding:22px 22px 18px;font-family:inherit;animation:nc-pop .18s ease-out}
.nc h3{margin:0 0 4px;font-size:18px;font-weight:800;letter-spacing:-.01em}
.nc p{margin:0 0 16px;font-size:12.8px;line-height:1.5;color:rgba(160,210,182,.82)}
.nc label{display:block;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(160,210,182,.82);margin:12px 0 6px}
.nc input,.nc select{width:100%;box-sizing:border-box;font:inherit;font-size:14px;font-weight:600;color:rgba(220,244,228,.94);background:rgba(0,0,0,.28);border:1px solid rgba(160,210,182,.34);border-radius:11px;padding:10px 12px;min-height:44px}
.nc select option{background:#0f2219;color:rgba(220,244,228,.94)}
.nc input:focus,.nc select:focus{outline:none;border-color:#86efac;box-shadow:0 0 0 3px rgba(134,239,172,.15)}
.nc input.err{border-color:#f87171;background:rgba(248,113,113,.1)}
.nc-err{min-height:18px;margin-top:6px;font-size:12.3px;font-weight:700;color:#fca5a5}
.nc-pie{display:flex;gap:10px;margin-top:14px}
.nc-pie button{flex:1;min-height:44px;border-radius:999px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;padding:9px 14px;transition:background .15s}
.nc-no{background:rgba(255,255,255,.04);border:1px solid rgba(160,210,182,.34);color:#86efac}
.nc-no:hover{background:rgba(30,122,78,.2)}
.nc-si{background:#1e7a4e;border:1px solid #1e7a4e;color:#fff}
.nc-si:hover{background:#166534}
.nc-pie button:focus-visible{outline:2px solid #86efac;outline-offset:2px}
@media (max-width:480px){.nc-fondo{align-items:flex-end;padding:0}.nc{border-radius:18px 18px 0 0;padding:20px 16px calc(16px + env(safe-area-inset-bottom))}.nc-pie{flex-direction:column-reverse}}
@keyframes nc-in{from{opacity:0}}@keyframes nc-pop{from{opacity:0;transform:translateY(10px) scale(.97)}}
@media (prefers-reduced-motion:reduce){.nc-fondo,.nc{animation:none}}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function pedirNuevoCombo({ grupos = [], grupoFijo = null } = {}) {
  if (!document.getElementById('nc-css')) { const st = document.createElement('style'); st.id = 'nc-css'; st.textContent = CSS; document.head.appendChild(st); }
  return new Promise((resolve) => {
    const previo = document.activeElement;
    const fondo = document.createElement('div'); fondo.className = 'nc-fondo';
    const opciones = grupos.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('') + '<option value="__nuevo">＋ Grupo nuevo…</option>';
    fondo.innerHTML = `<div class="nc" role="dialog" aria-modal="true" aria-labelledby="nc-t">
      <h3 id="nc-t">Nuevo combo</h3><p>${grupoFijo ? `Se agrega en <b>${esc(grupoFijo)}</b>. ` : ''}Después podés ajustar duración y precio. Se publica al tocar «Guardar todo».</p>
      <label for="nc-nombre">Nombre del combo</label><input id="nc-nombre" maxlength="60" autocomplete="off" placeholder="Ej: Pierna completa + Axilas">
      <label for="nc-detalle">Descripción (opcional)</label><input id="nc-detalle" maxlength="120" autocomplete="off" placeholder="Ej: Pierna entera + Axilas">
      ${grupoFijo ? '' : `<label for="nc-grupo">Grupo</label><select id="nc-grupo">${opciones}</select>
      <input id="nc-grupo-nuevo" maxlength="40" autocomplete="off" placeholder="Nombre del grupo nuevo" style="display:none;margin-top:8px">`}
      <div class="nc-err" aria-live="polite"></div>
      <div class="nc-pie"><button type="button" class="nc-no">Cancelar</button><button type="button" class="nc-si">Agregar combo</button></div></div>`;
    const $ = (s) => fondo.querySelector(s);
    const cerrar = (v) => { document.removeEventListener('keydown', tecla, true); fondo.remove(); if (previo && previo.focus) previo.focus(); resolve(v); };
    const aceptar = () => {
      const nombre = $('#nc-nombre').value.trim();
      let grupo = grupoFijo;
      if (!grupoFijo) grupo = $('#nc-grupo').value === '__nuevo' ? $('#nc-grupo-nuevo').value.trim() : $('#nc-grupo').value;
      if (!nombre) { $('#nc-nombre').classList.add('err'); $('.nc-err').textContent = 'Escribí el nombre del combo.'; $('#nc-nombre').focus(); return; }
      if (!grupo) { $('.nc-err').textContent = 'Escribí el nombre del grupo nuevo.'; $('#nc-grupo-nuevo').focus(); return; }
      cerrar({ nombre, detalle: $('#nc-detalle').value.trim(), grupo });
    };
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); cerrar(null); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); aceptar(); } };
    $('.nc-si').addEventListener('click', aceptar);
    $('.nc-no').addEventListener('click', () => cerrar(null));
    fondo.addEventListener('mousedown', (e) => { if (e.target === fondo) cerrar(null); });
    $('#nc-nombre').addEventListener('input', () => { $('#nc-nombre').classList.remove('err'); $('.nc-err').textContent = ''; });
    if (!grupoFijo) $('#nc-grupo').addEventListener('change', () => { const n = $('#nc-grupo').value === '__nuevo'; $('#nc-grupo-nuevo').style.display = n ? '' : 'none'; if (n) $('#nc-grupo-nuevo').focus(); });
    document.addEventListener('keydown', tecla, true);
    document.body.appendChild(fondo);
    $('#nc-nombre').focus();
  });
}
