// Cuadro «Bloquear horarios» de la agenda de depilación (sistema anterior):
// elegir mañana / tarde / horario personalizado y a qué días aplicarlo.
// pedirBloqueoHorarios({ fecha:'2027-01-08', horarios:['07:30',…] })
//   → { modo:'bloquear'|'desbloquear', horas:['07:30',…], fechas:['2027-01-08',…], desde, hasta } | null
// No escribe nada: solo devuelve la elección (la escritura la hace el panel).
const CSS = `
.bh-fondo{position:fixed;inset:0;z-index:100600;background:rgba(2,8,5,.66);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;animation:bh-in .15s ease-out}
.bh{width:min(520px,100%);max-height:94vh;max-height:94dvh;overflow-y:auto;background:#0d1f16;border:1px solid rgba(134,239,172,.28);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.6);color:rgba(220,244,228,.94);padding:22px 22px 18px;font-family:inherit;animation:bh-pop .18s ease-out;box-sizing:border-box}
.bh h3{margin:0 0 4px;font-size:18px;font-weight:800;letter-spacing:-.01em}
.bh>p{margin:0 0 14px;font-size:12.8px;line-height:1.5;color:rgba(160,210,182,.82)}
.bh-l{display:block;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(160,210,182,.82);margin:14px 0 7px}
.bh-seg{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:6px;background:rgba(0,0,0,.22);border:1px solid rgba(160,210,182,.2);border-radius:13px;padding:4px}
.bh-seg button{font:inherit;font-size:13px;font-weight:700;min-height:40px;border-radius:9px;border:1px solid transparent;background:transparent;color:rgba(160,210,182,.9);cursor:pointer;padding:6px 8px;line-height:1.15}
.bh-seg button small{display:block;font-size:10.5px;font-weight:600;opacity:.75;margin-top:2px}
.bh-seg button:hover{background:rgba(30,122,78,.16)}
.bh-seg button[aria-pressed="true"]{background:#1e7a4e;color:#fff;border-color:#1e7a4e}
.bh-seg.peligro button[aria-pressed="true"]{background:#9f2d2d;border-color:#9f2d2d}
.bh-rango{display:flex;align-items:center;gap:10px;margin-top:10px}
.bh-rango span{font-size:12.5px;font-weight:700;color:rgba(160,210,182,.82)}
.bh select{flex:1;box-sizing:border-box;font:inherit;font-size:14px;font-weight:600;color:rgba(220,244,228,.94);background:rgba(0,0,0,.28);border:1px solid rgba(160,210,182,.34);border-radius:11px;padding:9px 12px;min-height:44px;cursor:pointer}
.bh select option{background:#0f2219;color:rgba(220,244,228,.94)}
.bh select:focus{outline:none;border-color:#86efac;box-shadow:0 0 0 3px rgba(134,239,172,.15)}
.bh-alc{display:flex;flex-direction:column;gap:6px}
.bh-alc label{display:flex;align-items:center;gap:10px;font-size:13.5px;font-weight:600;padding:9px 12px;border:1px solid rgba(160,210,182,.2);border-radius:11px;cursor:pointer;background:rgba(0,0,0,.14)}
.bh-alc label:has(input:checked){border-color:#86efac;background:rgba(30,122,78,.18)}
.bh-alc input{width:17px;height:17px;accent-color:#1e7a4e;margin:0}
.bh-alc small{margin-left:auto;font-size:11.5px;color:rgba(160,210,182,.75);font-weight:600}
.bh-res{margin-top:14px;font-size:13px;line-height:1.5;background:rgba(30,122,78,.12);border:1px dashed rgba(160,210,182,.38);border-radius:11px;padding:10px 12px}
.bh-res.peligro{background:rgba(248,113,113,.08);border-color:rgba(248,113,113,.4)}
.bh-err{min-height:18px;margin-top:6px;font-size:12.3px;font-weight:700;color:#fca5a5}
.bh-pie{display:flex;gap:10px;margin-top:12px}
.bh-pie button{flex:1;min-height:44px;border-radius:999px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;padding:9px 14px;transition:background .15s}
.bh-no{background:rgba(255,255,255,.04);border:1px solid rgba(160,210,182,.34);color:#86efac}
.bh-no:hover{background:rgba(30,122,78,.2)}
.bh-si{background:#1e7a4e;border:1px solid #1e7a4e;color:#fff}.bh-si:hover{background:#166534}
.bh-si.peligro{background:#9f2d2d;border-color:#9f2d2d}.bh-si.peligro:hover{background:#7f1d1d}
.bh-si[disabled]{opacity:.5;cursor:not-allowed}
.bh button:focus-visible,.bh input:focus-visible{outline:2px solid #86efac;outline-offset:2px}
@media (max-width:480px){.bh-fondo{align-items:flex-end;padding:0}.bh{border-radius:18px 18px 0 0;padding:20px 16px calc(16px + env(safe-area-inset-bottom))}.bh-pie{flex-direction:column-reverse}.bh-alc small{display:none}.bh-seg[data-g="preset"]{grid-template-columns:1fr 1fr}}
@keyframes bh-in{from{opacity:0}}@keyframes bh-pop{from{opacity:0;transform:translateY(10px) scale(.97)}}
@media (prefers-reduced-motion:reduce){.bh-fondo,.bh{animation:none}}`;

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad = (n) => String(n).padStart(2, '0');
const aStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const deStr = (s) => new Date(s + 'T12:00:00');
const corto = (s) => { const d = deStr(s); return `${DIAS[d.getDay()].slice(0, 3)} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
const min = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const hhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

// Días a los que se aplica (lógica pura, exportada para pruebas).
export function fechasDeAlcance(fecha, alcance) {
  const ref = deStr(fecha); const dow = ref.getDay();
  const out = [];
  if (alcance === 'dia') return [fecha];
  if (alcance === 'semana' || alcance === 'habiles') {
    for (let i = -dow; i <= 6 - dow; i++) { const d = new Date(ref.getTime() + i * 86400000); if (alcance === 'semana' || (d.getDay() >= 1 && d.getDay() <= 5)) out.push(aStr(d)); }
    return out;
  }
  if (alcance === 'mismoDia') {
    const d = new Date(ref.getFullYear(), ref.getMonth(), 1, 12);
    while (d.getMonth() === ref.getMonth()) { if (d.getDay() === dow && aStr(d) >= fecha) out.push(aStr(d)); d.setDate(d.getDate() + 1); }
    return out;
  }
  return [fecha];
}
// Horarios de turno que caen en [desde, hasta).
export const horasEnRango = (horarios, desde, hasta) => horarios.filter((h) => min(h) >= min(desde) && min(h) < min(hasta));

export function pedirBloqueoHorarios({ fecha, horarios }) {
  if (!document.getElementById('bh-css')) { const st = document.createElement('style'); st.id = 'bh-css'; st.textContent = CSS; document.head.appendChild(st); }
  const paso = 30;
  const inicio = horarios[0], finDia = hhmm(min(horarios[horarios.length - 1]) + paso);
  const MEDIODIA = '13:00';
  const PRESETS = { manana: [inicio, MEDIODIA], tarde: [MEDIODIA, finDia], todo: [inicio, finDia] };
  const ref = deStr(fecha);
  const nomDia = DIAS[ref.getDay()];
  const desdeOpc = horarios;
  const hastaOpc = horarios.map((h) => hhmm(min(h) + paso));
  return new Promise((resolve) => {
    const previo = document.activeElement;
    const S = { modo: 'bloquear', preset: 'manana', desde: PRESETS.manana[0], hasta: PRESETS.manana[1], alcance: 'dia' };
    const fondo = document.createElement('div'); fondo.className = 'bh-fondo';
    const sem = fechasDeAlcance(fecha, 'semana');
    const alcances = [
      ['dia', `Solo este día`, `${nomDia} ${pad(ref.getDate())}/${pad(ref.getMonth() + 1)}`],
      ['habiles', 'Lunes a viernes de esta semana', `${corto(fechasDeAlcance(fecha, 'habiles')[0])} a ${corto(fechasDeAlcance(fecha, 'habiles')[4])}`],
      ['semana', 'Toda la semana', `${corto(sem[0])} a ${corto(sem[6])}`],
      ['mismoDia', `Todos los ${nomDia}${/s$/.test(nomDia) ? '' : 's'} de ${MESES[ref.getMonth()]}`, `desde el ${pad(ref.getDate())}`],
    ];
    fondo.innerHTML = `<div class="bh" role="dialog" aria-modal="true" aria-labelledby="bh-t">
      <h3 id="bh-t">⏱ Bloquear horarios</h3>
      <p>Elegí qué horarios cerrar para las reservas desde la web. Los turnos que ya están cargados no se tocan.</p>
      <span class="bh-l">Acción</span>
      <div class="bh-seg" data-g="modo"><button type="button" data-v="bloquear">🔒 Bloquear</button><button type="button" data-v="desbloquear">🔓 Desbloquear</button></div>
      <span class="bh-l">Horario</span>
      <div class="bh-seg" data-g="preset">
        <button type="button" data-v="manana">Mañana<small>${PRESETS.manana[0]} a ${PRESETS.manana[1]}</small></button>
        <button type="button" data-v="tarde">Tarde<small>${PRESETS.tarde[0]} a ${PRESETS.tarde[1]}</small></button>
        <button type="button" data-v="todo">Todo el día<small>${PRESETS.todo[0]} a ${PRESETS.todo[1]}</small></button>
        <button type="button" data-v="otro">Otro<small>elegís vos</small></button>
      </div>
      <div class="bh-rango"><span>De</span><select id="bh-desde" aria-label="Desde">${desdeOpc.map((h) => `<option>${h}</option>`).join('')}</select><span>a</span><select id="bh-hasta" aria-label="Hasta">${hastaOpc.map((h) => `<option>${h}</option>`).join('')}</select></div>
      <span class="bh-l">¿Qué días?</span>
      <div class="bh-alc">${alcances.map(([v, t, s]) => `<label><input type="radio" name="bh-alc" value="${v}" ${v === 'dia' ? 'checked' : ''}>${t}<small>${s}</small></label>`).join('')}</div>
      <div class="bh-res" aria-live="polite"></div>
      <div class="bh-err" aria-live="polite"></div>
      <div class="bh-pie"><button type="button" class="bh-no">Cancelar</button><button type="button" class="bh-si">Bloquear</button></div></div>`;
    const $ = (s) => fondo.querySelector(s);
    const pintar = () => {
      fondo.querySelectorAll('.bh-seg[data-g="modo"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === S.modo)));
      fondo.querySelectorAll('.bh-seg[data-g="preset"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === S.preset)));
      $('.bh-seg[data-g="modo"]').classList.toggle('peligro', S.modo === 'bloquear');
      $('#bh-desde').value = S.desde; $('#bh-hasta').value = S.hasta;
      const horas = horasEnRango(horarios, S.desde, S.hasta);
      const fechas = fechasDeAlcance(fecha, S.alcance);
      const ok = horas.length > 0 && fechas.length > 0;
      $('.bh-err').textContent = horas.length ? '' : 'El horario de fin tiene que ser posterior al de inicio.';
      const verbo = S.modo === 'bloquear' ? 'Se bloquean' : 'Se desbloquean';
      $('.bh-res').className = 'bh-res' + (S.modo === 'bloquear' ? ' peligro' : '');
      $('.bh-res').innerHTML = ok ? `${verbo} <b>${horas.length} horario${horas.length === 1 ? '' : 's'}</b> (de ${S.desde} a ${S.hasta}) en <b>${fechas.length} día${fechas.length === 1 ? '' : 's'}</b>${fechas.length > 1 ? `: ${fechas.map(corto).join(', ')}` : ''}.` : '';
      const si = $('.bh-si'); si.disabled = !ok; si.textContent = S.modo === 'bloquear' ? '🔒 Bloquear' : '🔓 Desbloquear'; si.classList.toggle('peligro', S.modo === 'bloquear');
      $('#bh-t').textContent = S.modo === 'bloquear' ? '⏱ Bloquear horarios' : '⏱ Desbloquear horarios';
    };
    const cerrar = (v) => { document.removeEventListener('keydown', tecla, true); fondo.remove(); if (previo && previo.focus) previo.focus(); resolve(v); };
    const aceptar = () => {
      const horas = horasEnRango(horarios, S.desde, S.hasta); const fechas = fechasDeAlcance(fecha, S.alcance);
      if (!horas.length || !fechas.length) return;
      cerrar({ modo: S.modo, horas, fechas, desde: S.desde, hasta: S.hasta });
    };
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); cerrar(null); } };
    fondo.addEventListener('click', (e) => {
      const b = e.target.closest('.bh-seg button'); if (!b) return;
      const g = b.parentElement.dataset.g;
      if (g === 'modo') S.modo = b.dataset.v;
      if (g === 'preset') { S.preset = b.dataset.v; if (PRESETS[S.preset]) [S.desde, S.hasta] = PRESETS[S.preset]; else setTimeout(() => $('#bh-desde').focus(), 0); }
      pintar();
    });
    const alSelect = () => { S.desde = $('#bh-desde').value; S.hasta = $('#bh-hasta').value; const p = Object.entries(PRESETS).find(([, r]) => r[0] === S.desde && r[1] === S.hasta); S.preset = p ? p[0] : 'otro'; pintar(); };
    $('#bh-desde').addEventListener('change', alSelect); $('#bh-hasta').addEventListener('change', alSelect);
    fondo.querySelectorAll('input[name="bh-alc"]').forEach((r) => r.addEventListener('change', () => { S.alcance = r.value; pintar(); }));
    $('.bh-si').addEventListener('click', aceptar);
    $('.bh-no').addEventListener('click', () => cerrar(null));
    fondo.addEventListener('mousedown', (e) => { if (e.target === fondo) cerrar(null); });
    document.addEventListener('keydown', tecla, true);
    document.body.appendChild(fondo);
    pintar();
    fondo.querySelector('.bh-seg[data-g="preset"] button[aria-pressed="true"]')?.focus();
  });
}
