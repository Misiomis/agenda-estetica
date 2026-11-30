// Mimar Radiante — agenda aparte del panel (una sola columna, 08:00 a 21:00
// cada 30 minutos). NO se mezcla con las reservas de los boxes: se guarda en
// su propia colección privada "turnosMimarRadiante" (solo admin, ver
// firestore.rules), así que no aparece en la Grilla central, la Agenda, la
// Ficha 360, los recordatorios ni en "pacientes activos".

// Las funciones de Firestore las pasa el panel (fb) — así el módulo no
// carga Firebase por su cuenta.

const COLECCION = 'turnosMimarRadiante';
export const INICIO_MIN = 8 * 60;
export const FIN_MIN = 21 * 60;
export const PASO = 30;
export const DURACIONES = [30, 60, 90, 120];
const ETIQ_DUR = { 30: '30 min', 60: '1 h', 90: '1 h 30 min', 120: '2 h' };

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
  return `¡Hola${pila ? ', ' + pila : ''}! Te esperamos el ${fechaLarga} a las ${t.hora} hs en Espacio MimarT · Mimar Radiante${t.tratamiento ? ' para tu ' + t.tratamiento : ''}.\n\nSi necesitás reprogramar, avisanos por este medio. ¡Gracias!`;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fechaLarga = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const conMayus = (t) => t.charAt(0).toUpperCase() + t.slice(1);

const CSS = `
.mr-wrap{max-width:860px}
.mr-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.mr-marca{display:flex;align-items:center;gap:10px}
.mr-marca b{font-family:'Cormorant Garamond',Georgia,serif;font-style:italic;font-size:26px;font-weight:600;color:#7a4b2a;line-height:1}
.mr-marca small{display:block;font-size:11px;letter-spacing:.14em;color:#a07a4a;font-weight:700;margin-top:3px}
.mr-sol{width:38px;height:38px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#fff3cf,#f2c86b 55%,#d99a3c);box-shadow:0 0 0 4px rgba(242,200,107,.25),0 0 18px rgba(242,180,80,.45)}
.mr-nav{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap}
.mr-nav .mr-fecha{font-weight:700;min-width:190px;text-align:center}
.mr-res{font-size:13px;color:var(--text-muted,#5b6b62);margin:0 0 10px}
.mr-aviso{background:#fff4e5;border:1px solid #f0c27a;color:#7a4b12;border-radius:12px;padding:12px 14px;font-size:13px;line-height:1.5;margin-bottom:12px}
.mr-aviso code{background:#fff;border:1px solid #f0d9b0;border-radius:6px;padding:1px 5px;font-size:12px}
.mr-tabla{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;background:var(--surface,#fff);border-radius:12px;overflow:hidden}
.mr-tabla th,.mr-tabla td{border:1px solid var(--border,#e2e8e4)}
.mr-tabla thead th{background:linear-gradient(135deg,#fbefe0,#f6e2c8);color:#7a4b2a;padding:10px;font-weight:800;letter-spacing:.02em}
.mr-tabla .mr-h{width:70px;text-align:center;font-weight:700;color:#8a6a4a;background:rgba(246,226,200,.25);font-variant-numeric:tabular-nums}
.mr-libre{height:40px;padding:0}
.mr-libre button{width:100%;height:100%;min-height:40px;border:0;background:transparent;color:transparent;cursor:pointer;font:700 12px inherit}
.mr-libre button:hover,.mr-libre button:focus-visible{background:rgba(242,200,107,.14);color:#a07a4a;outline:none}
.mr-turno{padding:4px;vertical-align:top}
.mr-turno button{width:100%;height:100%;min-height:36px;text-align:left;border:0;border-left:4px solid #d99a3c;border-radius:10px;background:linear-gradient(135deg,#fff6e8,#fde9cf);padding:8px 10px;cursor:pointer;color:#4a2f1a;font:inherit;box-shadow:0 1px 2px rgba(122,75,42,.12)}
.mr-turno button:hover{filter:brightness(.98)}
.mr-turno b{display:block;font-size:13.5px}
.mr-turno span{display:block;font-size:12px;opacity:.85}
.mr-turno em{display:block;font-style:normal;font-size:11.5px;opacity:.7;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mr-ov{position:fixed;inset:0;z-index:10050;background:rgba(40,25,10,.45);display:flex;align-items:center;justify-content:center;padding:16px}
.mr-modal{background:#fff;border-radius:18px;width:min(440px,100%);max-height:92vh;overflow:auto;padding:18px;box-shadow:0 24px 60px rgba(0,0,0,.25)}
.mr-modal h3{margin:0 0 2px;font-size:18px;color:#4a2f1a}
.mr-modal p.mr-sub{margin:0 0 12px;font-size:13px;color:#8a6a4a}
.mr-modal label{display:block;font-size:12.5px;font-weight:700;margin:0 0 4px;color:#4a2f1a}
.mr-modal input,.mr-modal select,.mr-modal textarea{width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border:1.5px solid #e7d6bf;border-radius:10px;font:15px inherit;margin-bottom:10px;background:#fff;color:#2b1d12}
.mr-modal textarea{min-height:70px;resize:vertical}
.mr-fila2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.mr-err{color:#a8433a;font-size:13px;font-weight:600;min-height:18px;margin:0 0 8px}
.mr-acc{display:flex;gap:8px;flex-wrap:wrap}
.mr-acc button,.mr-acc a{flex:1 1 120px;min-height:44px;border-radius:10px;font:700 14px inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:10px 12px}
.mr-ok{background:#c9852f;color:#fff;border:0}
.mr-ok:hover{background:#b3741f}
.mr-sec{background:#fff;color:#7a4b2a;border:1.5px solid #e2c9a6}
.mr-wa{background:#25d366;color:#fff;border:0}
.mr-del{background:#fff;color:#a8433a;border:1.5px solid rgba(168,67,58,.35)}
@media (max-width:560px){.mr-nav{margin-left:0;width:100%}.mr-nav .mr-fecha{flex:1;min-width:0}.mr-tabla .mr-h{width:56px}}
`;

export function iniciarMimarRadiante({ fb, contenedor, aviso = (m) => alert(m), pacientes = () => [], numeroWhatsApp = (t) => String(t || '').replace(/\D/g, '') }) {
  const { db, collection, getDocs, query, where, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } = fb;
  if (!document.getElementById('mrCss')) { const st = document.createElement('style'); st.id = 'mrCss'; st.textContent = CSS; document.head.appendChild(st); }
  let fecha = hoyAR();
  let turnos = [];
  let sinPermiso = false;

  contenedor.innerHTML = `<div class="mr-wrap">
    <div class="mr-head">
      <div class="mr-marca"><span class="mr-sol" aria-hidden="true"></span><div><b>Mimar Radiante</b><small>AGENDA</small></div></div>
      <div class="mr-nav">
        <button class="btn-mini" data-mr="prev" aria-label="Día anterior" style="padding:9px 14px;">←</button>
        <span class="mr-fecha" id="mrFecha">—</span>
        <button class="btn-mini" data-mr="next" aria-label="Día siguiente" style="padding:9px 14px;">→</button>
        <button class="btn-mini" data-mr="hoy">Hoy</button>
        <input type="date" id="mrIrFecha" aria-label="Ir a una fecha" style="min-height:38px;border:1px solid var(--border,#ddd);border-radius:10px;padding:6px 8px;">
      </div>
    </div>
    <div id="mrAviso"></div>
    <p class="mr-res" id="mrRes" aria-live="polite"></p>
    <table class="mr-tabla"><thead><tr><th class="mr-h">Hora</th><th>✨ Mimar Radiante</th></tr></thead><tbody id="mrBody"><tr><td colspan="2" style="padding:30px;text-align:center;opacity:.6">Cargando…</td></tr></tbody></table>
  </div>`;
  const $ = (id) => contenedor.querySelector('#' + id);

  const avisoPermiso = () => {
    $('mrAviso').innerHTML = sinPermiso ? `<div class="mr-aviso"><b>Falta activar Mimar Radiante en Firebase.</b><br>En la consola de Firebase → Firestore → <b>Reglas</b>, agregá este bloque (está en <code>firestore.rules</code> del proyecto) y tocá <b>Publicar</b>:<br><code>match /${COLECCION}/{id} { allow read, write: if esAdmin(); }</code></div>` : '';
  };

  async function cargar() {
    try {
      const s = await getDocs(query(collection(db, COLECCION), where('fecha', '==', fecha)));
      turnos = []; s.forEach((d) => turnos.push({ id: d.id, ...d.data() }));
      turnos.sort((a, b) => aMin(a.hora) - aMin(b.hora));
      sinPermiso = false;
    } catch (e) {
      console.error('Mimar Radiante:', e);
      turnos = [];
      sinPermiso = e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));
      if (!sinPermiso) aviso('No se pudieron cargar los turnos de Mimar Radiante');
    }
    avisoPermiso();
    pintar();
  }

  function pintar() {
    $('mrFecha').textContent = conMayus(fechaLarga(fecha)) + (fecha === hoyAR() ? ' · hoy' : '');
    $('mrIrFecha').value = fecha;
    const min = turnos.reduce((s, t) => s + Number(t.duracionMinutos || 30), 0);
    $('mrRes').textContent = turnos.length ? `${turnos.length} turno${turnos.length === 1 ? '' : 's'} · ${Math.floor(min / 60)} h${min % 60 ? ' ' + (min % 60) + ' min' : ''} agendadas` : 'Sin turnos este día. Tocá un horario para agendar.';
    const porInicio = new Map(turnos.map((t) => [t.hora, t]));
    let ocupadoHasta = 0;
    const filas = horarios().map((h) => {
      const m = aMin(h);
      let celda = '';
      if (m < ocupadoHasta) celda = '';
      else if (porInicio.has(h)) {
        const t = porInicio.get(h);
        const filasT = Math.max(1, Math.round(Number(t.duracionMinutos || 30) / PASO));
        ocupadoHasta = m + filasT * PASO;
        celda = `<td class="mr-turno" rowspan="${filasT}"><button type="button" data-editar="${esc(t.id)}"><b>${esc(t.nombre)}</b><span>${esc(t.hora)}–${aHora(ocupadoHasta)}${t.tratamiento ? ' · ' + esc(t.tratamiento) : ''}</span>${t.nota ? `<em>${esc(t.nota)}</em>` : ''}</button></td>`;
      } else celda = `<td class="mr-libre"><button type="button" data-nuevo="${h}" aria-label="Agendar a las ${h}">+ ${h}</button></td>`;
      return `<tr><th class="mr-h" scope="row">${h}</th>${celda}</tr>`;
    });
    $('mrBody').innerHTML = filas.join('');
  }

  function abrirModal(t) {
    const nuevo = !t.id;
    const ov = document.createElement('div');
    ov.className = 'mr-ov';
    const opcHora = horarios().map((h) => `<option${h === t.hora ? ' selected' : ''}>${h}</option>`).join('');
    const opcDur = DURACIONES.map((d) => `<option value="${d}"${d === Number(t.duracionMinutos || 60) ? ' selected' : ''}>${ETIQ_DUR[d]}</option>`).join('');
    const lista = (pacientes() || []).filter((p) => p && p.fullName).slice(0, 2000);
    const tel = numeroWhatsApp(t.telefono || '');
    ov.innerHTML = `<div class="mr-modal" role="dialog" aria-modal="true" aria-labelledby="mrMT">
      <h3 id="mrMT">${nuevo ? 'Nuevo turno' : 'Turno'} · Mimar Radiante</h3>
      <p class="mr-sub">${esc(conMayus(fechaLarga(t.fecha)))}</p>
      <label for="mrNom">Paciente</label>
      <input id="mrNom" list="mrPacs" autocomplete="off" placeholder="Nombre y apellido" value="${esc(t.nombre || '')}">
      <datalist id="mrPacs">${lista.map((p) => `<option value="${esc(p.fullName)}">`).join('')}</datalist>
      <label for="mrTel">WhatsApp</label>
      <input id="mrTel" type="tel" inputmode="tel" placeholder="Opcional" value="${esc(t.telefono || '')}">
      <div class="mr-fila2">
        <div><label for="mrHora">Hora</label><select id="mrHora">${opcHora}</select></div>
        <div><label for="mrDur">Duración</label><select id="mrDur">${opcDur}</select></div>
      </div>
      <label for="mrTrat">Tratamiento</label>
      <input id="mrTrat" placeholder="Opcional" value="${esc(t.tratamiento || '')}">
      <label for="mrNota">Nota</label>
      <textarea id="mrNota" placeholder="Opcional">${esc(t.nota || '')}</textarea>
      <p class="mr-err" id="mrErr" role="alert"></p>
      <div class="mr-acc">
        <button type="button" class="mr-sec" data-a="cerrar">Cancelar</button>
        <button type="button" class="mr-ok" data-a="guardar">${nuevo ? 'Agendar' : 'Guardar cambios'}</button>
      </div>
      ${nuevo ? '' : `<div class="mr-acc" style="margin-top:8px;">
        ${tel && tel.length >= 8 ? `<a class="mr-wa" target="_blank" rel="noopener noreferrer" href="https://wa.me/${tel}?text=${encodeURIComponent(mensajeConfirmacion(t, fechaLarga(t.fecha)))}">WhatsApp: confirmar turno</a>` : ''}
        <button type="button" class="mr-del" data-a="borrar">Borrar turno</button>
      </div>`}
    </div>`;
    document.body.appendChild(ov);
    const q = (id) => ov.querySelector('#' + id);
    const cerrar = () => { ov.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = (e) => { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('keydown', esc_);
    ov.addEventListener('click', (e) => { if (e.target === ov) cerrar(); });
    q('mrNom').addEventListener('change', () => {
      const p = lista.find((x) => x.fullName === q('mrNom').value);
      if (p && !q('mrTel').value) q('mrTel').value = p.phone || p.telefono || '';
    });
    ov.querySelector('[data-a="cerrar"]').onclick = cerrar;
    ov.querySelector('[data-a="guardar"]').onclick = async (ev) => {
      const btn = ev.currentTarget;
      const datos = {
        fecha: t.fecha,
        hora: q('mrHora').value,
        duracionMinutos: Number(q('mrDur').value),
        nombre: q('mrNom').value.trim().replace(/\s+/g, ' '),
        telefono: q('mrTel').value.trim(),
        tratamiento: q('mrTrat').value.trim(),
        nota: q('mrNota').value.trim(),
      };
      const err = validarTurno(datos, turnos, t.id);
      if (err) { q('mrErr').textContent = err; return; }
      const p = lista.find((x) => x.fullName === datos.nombre);
      if (p && p.dni) datos.dni = String(p.dni);
      btn.disabled = true;
      try {
        if (nuevo) await addDoc(collection(db, COLECCION), { ...datos, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        else await updateDoc(doc(db, COLECCION, t.id), { ...datos, updatedAt: serverTimestamp() });
        cerrar();
        aviso(nuevo ? 'Turno agendado en Mimar Radiante ✓' : 'Turno actualizado ✓');
        await cargar();
      } catch (e) {
        console.error(e);
        btn.disabled = false;
        if (e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''))) { sinPermiso = true; avisoPermiso(); q('mrErr').textContent = 'Falta activar Mimar Radiante en Firebase (mirá el aviso arriba de la grilla).'; }
        else q('mrErr').textContent = 'No se pudo guardar. Probá de nuevo.';
      }
    };
    const bBorrar = ov.querySelector('[data-a="borrar"]');
    if (bBorrar) bBorrar.onclick = async () => {
      if (!confirm(`¿Borrar el turno de ${t.nombre} (${t.hora})?`)) return;
      try { await deleteDoc(doc(db, COLECCION, t.id)); cerrar(); aviso('Turno borrado'); await cargar(); }
      catch (e) { console.error(e); q('mrErr').textContent = 'No se pudo borrar.'; }
    };
    (nuevo ? q('mrNom') : ov.querySelector('[data-a="guardar"]')).focus();
  }

  contenedor.addEventListener('click', (e) => {
    const b = e.target.closest('button, [data-mr]');
    if (!b) return;
    const a = b.getAttribute('data-mr');
    if (a === 'prev') { fecha = sumarDias(fecha, -1); cargar(); return; }
    if (a === 'next') { fecha = sumarDias(fecha, 1); cargar(); return; }
    if (a === 'hoy') { fecha = hoyAR(); cargar(); return; }
    if (b.dataset.nuevo) { abrirModal({ fecha, hora: b.dataset.nuevo, duracionMinutos: 60 }); return; }
    if (b.dataset.editar) { const t = turnos.find((x) => x.id === b.dataset.editar); if (t) abrirModal(t); }
  });
  $('mrIrFecha').addEventListener('change', (e) => { if (e.target.value) { fecha = e.target.value; cargar(); } });

  return { abrir: cargar };
}
