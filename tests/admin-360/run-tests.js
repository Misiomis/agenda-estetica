// node tests/admin-360/run-tests.js — integración de admin.html real en jsdom con Firebase simulado (datos 100% ficticios).
// Datos 100% ficticios. Recorre: Grilla enriquecida, Ficha 360°, mover turno,
// Recordatorios / retorno, Recomendación post-sesión y directorio.
import fs from 'fs';
import path from 'path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ESPEJO = path.join(__dirname, '..', '..');
let fails = 0;
const check = (d, c, extra) => { console.log((c ? '  OK  ' : '  FAIL ') + d); if (!c) { fails++; if (extra !== undefined) console.log('       →', String(extra).slice(0, 300)); } };

const html = fs.readFileSync(path.join(ESPEJO, 'admin.html'), 'utf8');
const vc = new VirtualConsole();
const errores = [];
vc.on('jsdomError', (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errores.push(e.message); });
vc.on('error', (...a) => errores.push(a.join(' ')));
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'http://localhost/admin.html', pretendToBeVisual: true, virtualConsole: vc });
const w = dom.window;
for (const k of ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'Node', 'getComputedStyle', 'requestAnimationFrame', 'CustomEvent', 'Event', 'KeyboardEvent', 'MutationObserver', 'ResizeObserver', 'location', 'history', 'Blob', 'URL'])
  try { Object.defineProperty(globalThis, k, { value: w[k] ?? globalThis[k], configurable: true, writable: true }); } catch (_) {}
globalThis.window = w; globalThis.document = w.document;
// Como en un navegador real: los identificadores sueltos (ej. recargarJornadaStatus()) se resuelven contra window.
try { Object.setPrototypeOf(globalThis, w); } catch (e) { console.log("no se pudo encadenar global→window", e.message); }
const abiertas = [];
w.open = (u) => { abiertas.push(u); return null; };
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
w.confirm = () => true; w.alert = () => {};
globalThis.confirm = w.confirm; globalThis.alert = w.alert;

let src = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
src = src.replace('from "/js/firebase-web.js"', `from "${pathToFileURL(path.join(__dirname, 'fake-firebase-admin.js')).href}"`)
         .replace(/from "\/js\/([\w-]+\.js)(?:\?[^"]*)?"/g, (_, f) => `from "${pathToFileURL(path.join(ESPEJO, 'js', f)).href}"`);
const gen = path.join(__dirname, '_admin.generated.mjs');
fs.writeFileSync(gen, src);
const fb = await import('./fake-firebase-admin.js');

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const HOY = dia(0);
const set = (p, d) => fb.calls.store.set(p, d);

set('clients/30111222', { fullName: 'Paula Gómez', phone: '3764111222', membershipActive: true, hoursBalance: 2.5, planificacion: null, disponibilidadTexto: 'Puede jueves a la mañana' });
// Laura: disponibilidad cargada solo en la planificación estructurada (sin texto libre)
set('clients/30999888', { fullName: 'Laura Ruiz', phone: '3764999888', membershipActive: false, hoursBalance: 0,
  planificacion: { version: 1, disponibilidad: { modo: 'preferida', dias: { martes: [{ desde: '16:00', hasta: '19:00' }] } } } });
set('clients/28777666', { fullName: 'Marta Sosa', phone: '3764777666', membershipActive: true, hoursBalance: 3, disponibilidadTexto: 'Todos los días por la tarde de 14 a 18' });
set('clients/27666555', { fullName: 'Ana Díaz', phone: '3764666555', membershipActive: false, hoursBalance: 0 });
set('clients/99000111', { fullName: 'GOMEZ   paula', phone: '', membershipActive: false, hoursBalance: 0, email: 'paula@ejemplo.test', notas: 'Ficha cargada dos veces' });
set('clients/26555444', { fullName: 'Rosa Paz', phone: '3764555444', membershipActive: false, hoursBalance: 0 });
const R = (id, d) => set('reservas/' + id, { estado: 'confirmado', ...d });
R('p-hoy', { dni: '30111222', nombre: 'Paula Gómez', fecha: HOY, hora: '10:00', servicio: 'Limpieza Facial Profunda', box: 'b3', duracionMinutos: 60, phone: '3764111222' });
// Turno futuro fijo: la prueba no depende de la hora en que corre.
R('p-fut', { dni: '30111222', nombre: 'Paula Gómez', fecha: dia(4), hora: '10:00', servicio: 'Limpieza Facial Profunda', box: 'b3', duracionMinutos: 60 });
R('p-prev', { dni: '30111222', nombre: 'Paula Gómez', fecha: dia(-21), hora: '15:00', servicio: 'Hi-Fu Facial', box: 'b3', duracionMinutos: 60, detalleSesion: 'Se trabajó óvalo facial y papada con 300 disparos. Piel con buena respuesta, leve eritema.' });
R('l-hoy', { dni: '30999888', nombre: 'Laura Ruiz', fecha: HOY, hora: '11:00', servicio: 'Criolipolisis', box: 'b2', duracionMinutos: 30, phone: '3764999888' });
R('l-man', { dni: '30999888', nombre: 'Laura Ruiz', fecha: dia(1), hora: '09:00', servicio: 'Criolipolisis', box: 'b2', duracionMinutos: 30, phone: '3764999888' });
R('dup1', { dni: '99000111', nombre: 'Paula Gomez', fecha: dia(-60), hora: '10:00', servicio: 'Limpieza Facial Profunda', box: 'b3', duracionMinutos: 60 });
set('prestaciones/y3', { precioAcordado: 50, sinCargo: false });
R('m-prev', { dni: '28777666', nombre: 'Marta Sosa', fecha: dia(-18), hora: '09:00', servicio: 'Drenaje linfático', box: 'b4', duracionMinutos: 60 });
R('a-prev', { dni: '27666555', nombre: 'Ana Díaz', fecha: dia(-20), hora: '12:00', servicio: 'Limpieza facial', box: 'b3', duracionMinutos: 60 });
R('r-prev', { dni: '26555444', nombre: 'Rosa Paz', fecha: dia(-17), hora: '12:00', servicio: 'Radiofrecuencia corporal', box: 'b2', duracionMinutos: 60 });
set('prestaciones/p-hoy', { precioAcordado: 45, sinCargo: false });
set('pagos/pg1', { prestacionId: 'p-hoy', monto: 20, tipo: 'cobro' });
set('historias/30111222', { nombre: 'Paula Gómez', alergias: 'Penicilina', medicacion: 'No', enfermedad: 'No', embarazo: 'No', zona: 'Rostro', objetivo: 'Mejorar textura' });
set('pedidosKit/k1', { dni: '30111222', nombrePaciente: 'Paula Gómez', productos: ['Leche de limpieza', 'Tónico calmante'], estado: 'pendiente', totalPedido: 30000, createdAt: new Date().toISOString() });
set('contactosWhatsApp/clients_27666555_retorno', { coleccion: 'clients', docId: '27666555', tipoMensaje: 'retorno', estado: 'enviado', enviadoAt: { seconds: Math.floor((Date.now() - 2 * 86400000) / 1000) } });
set('configuracion/serviciosBox', { assignments: { Criolipolisis: ['b2', 'b1'] }, defaults: {} });
// Yanina: sesiones realizadas en 3 meses distintos + 2 próximas (buscador de Sesiones)
const mesRel = (delta, d) => { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() + delta); x.setDate(d); return iso(x); };
const YM_HOY = HOY.slice(0, 7), YM_ANT = mesRel(-1, 5).slice(0, 7);
R('y1', { dni: '25444333', nombre: 'Yanina W', fecha: mesRel(-2, 7), hora: '19:00', servicio: 'Tratamientos Corporales', phone: '3764444333' });
R('y2', { dni: '25444333', nombre: 'Yanina W', fecha: mesRel(-1, 5), hora: '19:00', servicio: 'Reservar turno sin tratamiento específico', phone: '3764444333' });
R('y3', { dni: '25444333', nombre: 'Yanina W', fecha: mesRel(-1, 27), hora: '08:00', servicio: 'Hi-Fu Corporal', phone: '3764444333' });
R('y4', { dni: '25444333', nombre: 'Yanina W', fecha: dia(-1) < HOY.slice(0, 8) + '01' ? mesRel(0, 1) : dia(-1), hora: '18:00', servicio: 'Tratamiento Detox Drenante', phone: '3764444333' });
R('y5', { dni: '25444333', nombre: 'Yanina W', fecha: dia(2), hora: '18:15', servicio: 'Tratamientos Corporales', phone: '3764444333' });
R('y6', { dni: '25444333', nombre: 'Yanina W', fecha: dia(9), hora: '19:45', servicio: 'Hi-Fu Corporal', phone: '3764444333' });

await import(pathToFileURL(gen).href);
fs.unlinkSync(gen);
for (const k of Object.keys(w)) if (typeof w[k] === 'function' && !(k in globalThis)) globalThis[k] = w[k];
const $ = (id) => w.document.getElementById(id);
const tick = async (n = 15) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

await fb.calls.authCallback({ uid: 'u1', email: 'espaciomimart36@gmail.com', getIdTokenResult: async () => ({ claims: { email: 'espaciomimart36@gmail.com' } }) });
await tick(40);
await new Promise(r => setTimeout(r, 400)); await tick(40);

console.log('\n=== Grilla: barra de herramientas ===');
const tools = w.document.querySelector('.grilla-tools').textContent;
check('"Pendientes de reagendar" ya no está en la barra de la Grilla', !/Pendientes de reagendar/.test(tools));
check('siguen + Horario extra, Duplicar mes, Vista clásica y Cristina', /Horario extra/.test(tools) && /Duplicar mes/.test(tools) && /Vista clásica/.test(tools) && !!$('btn-grilla-cristina'));
check('hay "Hora actual" (sin selector de densidad)', !!$('btn-grilla-ahora') && !$('btn-grilla-densidad'));
check('"Pendientes de reagendar" tampoco aparece como botón en Agenda', ![...w.document.querySelectorAll('button')].some(b => /Pendientes de reagendar/.test(b.textContent)));

console.log('\n=== Grilla: disponibilidad y última sesión, sin datos financieros ===');
w.grillaIrHoy(); await tick(40); await new Promise(r => setTimeout(r, 300)); await tick(40);
const tb = $('grilla-tbody').innerHTML;
check('la Grilla muestra los turnos reales de hoy', tb.includes('Paula Gómez') && tb.includes('Laura Ruiz'), tb.slice(0, 200));
check('muestra el texto exacto de disponibilidad de la ficha (🗓️ Puede jueves a la mañana)', tb.includes('🗓️ Puede jueves a la mañana'));
check('muestra la disponibilidad estructurada de la planificación (Laura: martes 16 a 19)', /🗓️ Martes[^<]*16:00/.test(tb), tb.match(/gc-ctx-dispo[^<]*/g));
check('muestra la última sesión (Hi-Fu Facial, hace 21 d)', tb.includes('Hi-Fu Facial · hace 21 d'));
check('Laura sin sesiones previas → "Primera sesión"', tb.includes('Primera sesión'));
// ("No disp." es la etiqueta de horario bloqueado de siempre, no un saldo.)
// El acceso 💳 es solo un ícono (abre el modal); la celda no muestra montos ni saldos.
const tbSinCobro = tb.replace(/<button[^>]*class="gc-cobro-btn"[^>]*>💳<\/button>/g, '');
check('NO muestra pagos ni saldo de horas en la Grilla', !/💳|Señado|Pagado|Pendiente de pago|\$ ?\d|\d h disp\.|⭐|saldo/i.test(tbSinCobro + $('grilla-resumen-dia').innerHTML));
check('cada turno tiene el acceso discreto 💳 (sin montos)', /class="gc-cobro-btn"/.test(tb) && typeof w.grillaCobrarTurno === 'function');
{
  const tbody = $('grilla-tbody');
  const tarjetas = [...tbody.querySelectorAll('.grilla-celda-ocupada')];
  const tdHoy = tarjetas.find(c => c.textContent.includes('Paula Gómez'))?.closest('td');
  check('turno de 60 min = UNA celda con rowspan (sin segmentos de continuación)', tdHoy && Number(tdHoy.getAttribute('rowspan')) >= 2 && !tbody.querySelector('.gc-bloque-cont'), tdHoy && tdHoy.outerHTML.slice(0, 160));
  check('una sola tarjeta por turno en la Grilla', tarjetas.length === new Set(tarjetas.map(c => c.getAttribute('onclick'))).size);
  check('tarjeta en 2 bloques: datos arriba y pie con estado + acciones + última sesión', tarjetas.every(c => c.querySelector(':scope > .card-top-info') && c.querySelector(':scope > .card-bottom-footer .grilla-quick-actions')));
  check('los <td> no llevan fondo ni borde de color inline', [...tbody.querySelectorAll('td.grilla-td-box')].every(td => !/background|border-color/.test(td.getAttribute('style') || '')) && [...tbody.querySelectorAll('td.grilla-td-box')].every(td => /gr-box-b[1-4]/.test(td.className)));
  check('cada tarjeta muestra su horario (inicio–fin) en formato HH:MM', tarjetas.every(c => /^\d\d:\d\d–\d\d:\d\d$/.test(c.querySelector('.gc-horario')?.textContent || '')) && tarjetas.find(x => x.textContent.includes('Paula Gómez')).querySelector('.gc-horario').textContent === '10:00–11:00', tarjetas.map(c => c.querySelector('.gc-horario')?.textContent).join(' | '));
  {
    const filasG = [...tbody.querySelectorAll('tr[data-hora]')];
    const etq = filasG.slice(0, 5).map(tr => tr.querySelector('td.grilla-td-hora').textContent.trim()).join(',');
    check('filas cada 5 minutos desde las 08:00: 08:00, 08:05, 08:10, 08:15, 08:20', etq === '08:00,08:05,08:10,08:15,08:20', etq);
    check('07:00 a 08:00 queda oculto', !filasG.some(tr => tr.dataset.hora < '08:00'));
    check('turno de 60 min ocupa 12 filas de 5 min (rowspan 12)', Number(tdHoy.getAttribute('rowspan')) === 12, tdHoy.getAttribute('rowspan'));
    check('el cierre del día es la última fila (20:55) y el mediodía 13:30–14:00 no se muestra', filasG[filasG.length - 1].dataset.hora === '20:55' && !filasG.some(tr => tr.dataset.hora === '13:40'), filasG[filasG.length - 1].dataset.hora);
    check('el "+" agenda con la hora exacta de la celda', /grillaAbrirRegistro\('08:05','b1'\)/.test(tbody.innerHTML));
  }
  check('filas de hora en punto y media hora marcadas para las líneas guía', tbody.querySelectorAll('tr.gr-en-punto').length > 3 && tbody.querySelectorAll('tr.gr-y-media').length > 3 && [...tbody.querySelectorAll('tr.gr-en-punto')].every(tr => tr.dataset.hora.endsWith(':00')));
  check('todas las filas tienen la misma altura (la tarjeta no estira la fila)', /tr\[data-hora\] > td \{ height: var\(--gr-fila\) !important/.test(html) && /\.grilla-celda-ocupada \{\s*position: absolute !important;/.test(html));
  const sep = tbody.querySelector('tr.grilla-separador-row');
  check('banda "Fin turno mañana / Inicio turno tarde" que cruza las 5 columnas, justo antes de la tarde', sep && /Fin turno mañana/.test(sep.textContent) && /Inicio turno tarde/.test(sep.textContent) && sep.querySelector('td').getAttribute('colspan') === '5' && sep.nextElementSibling?.classList.contains('gr-corte-tarde'));
  await w.grillaMarcarCristina('tarde', true); await tick(20);
  const filasTarde = [...tbody.querySelectorAll('tr[data-hora]')].filter(tr => tr.dataset.hora >= '14:00');
  const filasManana = [...tbody.querySelectorAll('tr[data-hora]')].filter(tr => tr.dataset.hora < '14:00');
  check('viene Cristina a la tarde: TODO el turno tarde marcado (fila, hora y boxes)', filasTarde.length > 0 && filasTarde.every(tr => tr.classList.contains('turno-cristina') && tr.querySelector('td.grilla-td-hora.cristina-active') && [...tr.querySelectorAll('td.grilla-td-box')].every(td => td.classList.contains('cristina-active'))));
  check('… y la mañana queda neutra', filasManana.every(tr => !tr.classList.contains('turno-cristina') && !tr.querySelector('.cristina-active')));
  check('el amarillo del turno de Cristina está unificado (#fde047 + borde #eab308) para hora, libres y ocupadas', /tr\.turno-cristina td\.grilla-td-hora[\s\S]{0,200}#fde047[\s\S]{0,160}#eab308/.test(html) && /tr\.turno-cristina \.grilla-celda-libre[\s\S]{0,200}#fde047[\s\S]{0,80}#eab308/.test(html) && /tr\.turno-cristina td\.grilla-td-box[\s\S]{0,200}#fde047[\s\S]{0,80}#eab308/.test(html));
  check('ninguna celda ni tarjeta lleva el color del box por inline (sin violeta/azul atrás)', !/--box-accent:#/.test(tbody.innerHTML) && !/#844578|#315E95|#665096/i.test(tbody.innerHTML));
  await w.grillaMarcarCristina('tarde', false); await tick(20);
}
check('NO consulta prestaciones ni pagos al dibujar la Grilla', !fb.calls.lecturas.some(p => p === 'pagos' || p === 'prestaciones'), fb.calls.lecturas.join(','));
check('resumen del día solo con turnos, pacientes y boxes', /2<\/b> turnos/.test($('grilla-resumen-dia').innerHTML) && /Box 3: 1/.test($('grilla-resumen-dia').textContent), $('grilla-resumen-dia').textContent);
const filas15 = () => [...w.document.querySelectorAll('#grilla-tbody tr.grilla-row-15')];
check('la "Vista compacta · 30 min" ya no existe (botón, función y clase)', !$('btn-grilla-densidad') && typeof w.grillaToggleDensidad === 'undefined' && !$('grilla-table').classList.contains('grilla-compacta'));
check('la Grilla siempre muestra las filas de :15/:45', filas15().length > 0 && filas15().every(tr => w.getComputedStyle(tr).display !== 'none'));
check('encabezado sticky con z-index 10 en el CSS', /\.grilla-table thead th \{ z-index: 10; \}/.test(html));

console.log('\n=== Ficha 360° desde la Grilla ===');
w.grillaAbrirFichaTurno(null, 'p-hoy'); await tick(30);
check('se abre el drawer sin cambiar de sección', $('f360-drawer').classList.contains('visible') && $('sec-grilla').classList.contains('active'));
check('abre en "Historial de sesiones"', w.document.querySelector('#f360-tabs .activo')?.dataset.tab === 'historial');
const hist = $('f360-cuerpo').textContent;
check('historial con observación completa sin truncar', hist.includes('Piel con buena respuesta, leve eritema.'));
check('historial con box y próximos turnos', hist.includes('Box 3') && /Próximos turnos \([12]\)/.test(hist));
w.f360Tab('resumen'); await tick();
const res = $('f360-cuerpo').textContent;
// p-hoy cuenta como agendada solo si todavía no terminó → 1 h o 2 h agendadas
check('resumen: saldo de horas (2,5 h vigente, agendadas y libres)', res.includes('2,5 h') && res.includes('Ya agendadas')
  && ((res.includes('1 h') && res.includes('1,5 h')) || (res.includes('2 h') && res.includes('0,5 h'))), res.slice(0, 400));
check('resumen: estado de planificación', /Planificación y disponibilidad/.test(res));
check('resumen: alerta clínica visible (Alergias: Penicilina)', res.includes('Alergias: Penicilina'));
check('header con DNI, teléfono y WhatsApp directo', $('f360-datos').textContent.includes('30111222') && $('f360-acciones').innerHTML.includes('wa.me/5493764111222'));
w.f360Tab('clinica'); await tick();
check('historia clínica editable con campos reales', $('hc-alergias')?.value === 'Penicilina' && $('hc-objetivo')?.value === 'Mejorar textura');
$('hc-biotipoCutaneo').value = 'Mixta';
await w.f360GuardarHistoria('30111222'); await tick();
const hc = fb.calls.store.get('historias/30111222');
check('guardar historia: merge en historias/{dni} sin perder datos', hc.biotipoCutaneo === 'Mixta' && hc.alergias === 'Penicilina' && hc.nombre === 'Paula Gómez');
w.f360Tab('kit'); await tick(30); await new Promise(r => setTimeout(r, 50)); await tick(20);
const kit = $('f360-cuerpo').textContent;
check('kit: pedido de Kit Facial de la paciente con productos', kit.includes('Tónico calmante') && kit.includes('Pendiente'));
w.cerrarFicha360(); await tick();
check('la ficha se cierra', !$('f360-drawer').classList.contains('visible'));

console.log('\n=== Mover turno de box / horario ===');
w.grillaAbrirMover('l-hoy'); await tick();
const chips = [...w.document.querySelectorAll('.p360-box-chip')];
check('respeta boxesPorServicio: b1 y b2 habilitados, b3 y b4 no', !chips.find(c => c.dataset.box === 'b1').disabled && chips.find(c => c.dataset.box === 'b3').disabled && chips.find(c => c.dataset.box === 'b4').disabled);
check('mover turno muestra la disponibilidad de la paciente arriba', /Disponibilidad según su ficha/.test(w.document.querySelector('.p360-ctx-agendar')?.textContent || '') && /Martes/.test(w.document.querySelector('.p360-ctx-agendar')?.textContent || ''));
chips.find(c => c.dataset.box === 'b1').click(); await tick();
const sel = $('_mov_hora'); sel.value = '12:00'; sel.dispatchEvent(new w.Event('change')); await tick();
$('_mov_ok').click(); await tick(30);
const lr = fb.calls.store.get('reservas/l-hoy');
check('el turno se movió sin borrarlo (box b1, 12:00, mismo id)', lr.box === 'b1' && lr.hora === '12:00');
check('el modal se cierra', !$('_grilla_mover_ov'));

console.log('\n=== Recordatorios y retorno ===');
w.navegar('recordatorios'); await tick(30); await new Promise(r => setTimeout(r, 50)); await tick(20);
const rt = $('rec-turnos').textContent;
check('lista los turnos de hoy con tratamiento y box', rt.includes('Paula Gómez') && rt.includes('Laura Ruiz') && rt.includes('Box 3'));
check('sin aviso previo → "Pendiente de avisar"', rt.includes('Pendiente de avisar'));
w.recRecordar('p-hoy'); await tick(20);
const msgRec = abiertas.map(decodeURIComponent).find(u => u.includes('wa.me/5493764111222')) || '';
check('Recordar abre WhatsApp con fecha y hora y pide confirmar asistencia', msgRec.includes('10:00') && /para el .+ de .+ a las 10:00 hs\. ¿Nos confirmás tu asistencia\? ¡Te esperamos!/.test(msgRec), msgRec);
check('el recordatorio NO dice tratamiento ni box', !msgRec.includes('Limpieza') && !/Box \d/.test(msgRec), msgRec);
check('queda registrado en contactosWhatsApp (preparado)', fb.calls.store.get('contactosWhatsApp/reservas_p-hoy_recordatorio')?.estado === 'preparado');
check('la fila pasa a "Preparado"', $('rec-turnos').textContent.includes('Preparado'));
w.recSetDia(1); await tick();
check('pestaña Mañana (24 hs) muestra el turno de Laura', $('rec-turnos').textContent.includes('Laura Ruiz') && !$('rec-turnos').textContent.includes('Paula Gómez'));
const ret = $('rec-retorno').textContent;
check('retorno: Marta (18 días) aparece en la lista', ret.includes('Marta Sosa') && ret.includes('Hace 18 días'));
check('retorno: muestra qué días puede según la ficha (📌)', ret.includes('📌 Todos los días por la tarde de 14 a 18'));
check('retorno: sin saldo de horas ni membresía en la tabla', !/a favor|⭐/.test($('rec-retorno').innerHTML));
check('retorno: ciclo cumplido 15–25 días (Rosa, 17 días)', ret.includes('Rosa Paz') && ret.includes('Hace 17 días'));
check('retorno: Ana avisada hace 2 días queda oculta', !ret.includes('Ana Díaz'));
check('retorno: Paula (tiene turno futuro) no aparece', !ret.includes('Paula Gómez'));
$('ret-ocultar').checked = false; w.recRenderRetorno(); await tick();
check('desmarcando "Ocultar ya avisadas" aparece Ana con su aviso', $('rec-retorno').textContent.includes('Ana Díaz') && $('rec-retorno').textContent.includes('Avisado'));
$('ret-trat').value = 'radiofrecuencia'; w.recRenderRetorno(); await tick();
check('filtro por tratamiento (Radiofrecuencia) deja solo a Rosa', $('rec-retorno').textContent.includes('Rosa Paz') && !$('rec-retorno').textContent.includes('Ana Díaz'));
$('ret-trat').value = ''; $('ret-ocultar').checked = true;
w.recAvisarRetorno(encodeURIComponent('dni:26555444')); await tick(20);
check('Avisar retorno: WhatsApp personalizado + registro en contactosWhatsApp', abiertas.some(u => u.includes('wa.me/5493764555444') && decodeURIComponent(u).includes('17 días')) && fb.calls.store.get('contactosWhatsApp/clients_26555444_retorno')?.estado === 'preparado');
check('tras avisar, Rosa queda oculta (ya avisada)', !$('rec-retorno').textContent.includes('Rosa Paz'));

console.log('\n=== Recomendación post-sesión ===');
w.abrirRecomendacionPostSesion('p-hoy'); await tick(20);
check('preselecciona la plantilla según el servicio (Limpieza → limpieza_peeling)', $('_recps_sel').value === 'limpieza_peeling');
check('texto personalizado y editable', $('_recps_txt').value.startsWith('Recomendaciones para Paula Gómez') && !$('_recps_txt').readOnly);
$('_recps_sel').value = 'criolipolisis'; $('_recps_sel').dispatchEvent(new w.Event('change'));
check('cambiar plantilla actualiza el texto', /Criolipólisis/.test($('_recps_txt').value));
$('_recps_txt').value += '\n\nNota extra de Gimena.';
$('_recps_wa').click(); await tick(20);
check('abre WhatsApp con el texto ajustado', abiertas.some(u => decodeURIComponent(u).includes('Nota extra de Gimena.')));
check('deja asentado qué recomendación se envió', fb.calls.store.get('contactosWhatsApp/reservas_p-hoy_rec_criolipolisis')?.estado === 'preparado');
w.abrirFicha360Dni('30111222', 'kit'); await tick(30);
check('la ficha muestra la recomendación en el seguimiento', $('f360-cuerpo').textContent.includes('Recomendación · Criolipólisis'));
w.cerrarFicha360();

console.log('\n=== Sesiones: próximas y realizadas por mes ===');
w.navegar('buscador-sesiones'); await tick();
$('inpBuscadorSesiones').value = 'yanina';
w.buscarSesionesPorNombreInput(); await new Promise(r => setTimeout(r, 400)); await tick();
const ses = $('contenedorSesionesBuscadas').innerHTML;
check('buscador muestra a Yanina con botón de realizadas del mes actual y "Elegir meses"', /_sesMsgRealizadas\(/.test(ses) && /_sesElegirMeses\(/.test(ses), ses.slice(0, 300));
const ultimoMsg = () => w._sesMsgDB[w._sesMsgDB.length - 1].texto;
// jsdom no ejecuta onclick inline: se lee el mensaje que arma el buscador para ese botón.
check('pendientes por mes: "Elegir meses… (2 pendientes)" + envío del mes actual', /Elegir meses… \(2 pendientes\)/.test($('contenedorSesionesBuscadas').textContent) && /_sesElegirMeses\(\d+,(&quot;|")pendientes/.test(ses) && (/_sesMsgPendientes\(/.test(ses) || /Sin pendientes en /.test($('contenedorSesionesBuscadas').textContent)));
const pend = w._sesMsgDB.filter(d => d.titulo === 'Sesiones pendientes').pop().texto;
check('próximas: sin saludo, empieza con el nombre', pend.startsWith('Yanina W\n\nTe recuerdo tus próximas sesiones'), pend.slice(0, 80));
check('próximas: solo día y hora, sin tratamiento', /18:15 hs/.test(pend) && !/Tratamientos Corporales|Hi-Fu/.test(pend), pend);
check('próximas: total en negrita', /\*Total: 2 sesiones\*/.test(pend));
w.document.querySelectorAll('div[style*="position:fixed"]').forEach(x => x.remove());
const exportIdx = w._sesExportDB.length - 1;
{
  const g = w._sesExportDB[exportIdx];
  const ym = (g.pendientes[0].fecha || '').slice(0, 7);
  const enMes = g.pendientes.filter(r => (r.fecha || '').slice(0, 7) === ym).length;
  w._sesMsgPendientes(exportIdx, [ym]);
  const m = ultimoMsg();
  check('pendientes de un mes: solo ese mes y con el nombre del mes', new RegExp('próximas sesiones de ').test(m) && new RegExp('Total: ' + enMes + ' sesi').test(m), m.slice(0, 160));
  w.document.querySelectorAll('div[style*="position:fixed"]').forEach(x => x.remove());
}
w._sesElegirMeses(exportIdx); await tick();
const checksMes = [...w.document.querySelectorAll('.ses-mes-item input')];
check('selector lista los 3 meses con sesiones realizadas', checksMes.length === 3, checksMes.map(c => c.value));
check('por defecto viene marcado solo el mes actual', checksMes.filter(c => c.checked).map(c => c.value).join() === YM_HOY);
w.document.querySelector('[data-atajo="nada"]').click();
checksMes.find(c => c.value === YM_ANT).checked = true; checksMes.find(c => c.value === YM_ANT).dispatchEvent(new w.Event('change'));
w.document.querySelector('[data-accion="ver"]').click(); await tick();
const real = ultimoMsg();
check('realizadas del mes elegido: sin saludo y con el mes en el encabezado', real.startsWith('Yanina W\n\nEstas son tus sesiones realizadas en ') && !/^Hola/.test(real), real.slice(0, 90));
check('realizadas: incluye el tratamiento', real.includes('Hi-Fu Corporal'));
check('realizadas: "sin tratamiento específico" se muestra como "Sesión"', !/sin tratamiento/i.test(real) && /\nSesión\n/.test(real));
check('realizadas: solo ese mes (2 sesiones, no las de otros meses)', /\*Total: 2 sesiones\*/.test(real) && !real.includes('Tratamientos Corporales') && !real.includes('Detox'), real);
w.document.querySelectorAll('div[style*="position:fixed"]').forEach(x => x.remove());
w._sesMsgRealizadas(exportIdx, [YM_HOY]); await tick();
check('botón directo del mes actual: solo la sesión de este mes', /\*Total: 1 sesion\*/.test(ultimoMsg()) && ultimoMsg().includes('Detox'));
w.document.querySelectorAll('div[style*="position:fixed"]').forEach(x => x.remove());
w._sesMsgRealizadas(exportIdx, []); await tick();
check('"Todo": las 4 realizadas separadas por mes', /\*Total: 4 sesiones\*/.test(ultimoMsg()) && (ultimoMsg().match(/\n_[A-ZÁÉÍÓÚ][^_]+_\n/g) || []).length === 3, ultimoMsg());
w.document.querySelectorAll('div[style*="position:fixed"]').forEach(x => x.remove());

console.log('\n=== Directorio de pacientes ===');
w.navegar('clientes'); await tick(30);
$('inpBusPaciente').value = '3764999'; w.filtrarListadoClientes(); await tick();
check('busca por teléfono', $('contenedorClientes').textContent.includes('Laura Ruiz') && !$('contenedorClientes').textContent.includes('Paula Gómez'));
$('inpBusPaciente').value = 'radiofrec'; w.filtrarListadoClientes(); await tick();
check('busca por tratamiento habitual', $('contenedorClientes').textContent.includes('Rosa Paz'));
$('inpBusPaciente').value = 'gomez'; w.filtrarListadoClientes(); await tick();
const card = $('contenedorClientes').innerHTML;
check('busca sin tildes y muestra próximo turno, disponibilidad y última sesión', card.includes('Paula') && /Próximo turno/.test(card) && /class="dir-meta"/.test(card) && (card.match(/class="dir-badge/g) || []).length === (card.match(/class="detalle-dia-card"/g) || []).length && card.includes('🗓️ Puede jueves a la mañana') && /Última sesión: <b>/.test(card));
check('la tarjeta no muestra "Saldo bajo" (sin ruido de horas)', !/Saldo bajo/.test(card));
check('botón Ficha 360° en la tarjeta', card.includes('abrirFicha360Dni'));

console.log('\n=== Disponibilidad: editar en la ficha → Firestore, Grilla y directorio al instante ===');
w.navegar('grilla'); w.grillaIrHoy(); await tick(30);
w.abrirFicha360Dni('30111222', 'resumen'); await tick();
check('la ficha arranca con la disponibilidad editable arriba', $('f360-cuerpo').firstElementChild?.classList.contains('f360-dispo') && $('f360-dispo-txt')?.value === 'Puede jueves a la mañana');
$('f360-dispo-txt').value = 'Puede martes y jueves de 9 a 12';
await w.f360GuardarDispo('30111222'); await tick(20);
check('se guarda en clients/{dni}.disponibilidadTexto', fb.calls.store.get('clients/30111222').disponibilidadTexto === 'Puede martes y jueves de 9 a 12');
check('la Grilla se actualiza al instante', $('grilla-tbody').innerHTML.includes('🗓️ Puede martes y jueves de 9 a 12'));
w.cerrarFicha360();
w.navegar('clientes'); await tick(20);
$('inpBusPaciente').value = 'martes y jueves'; w.filtrarListadoClientes(); await tick();
check('el directorio busca por disponibilidad y la muestra en la tarjeta', $('contenedorClientes').textContent.includes('Paula Gómez') && $('contenedorClientes').textContent.includes('Puede martes y jueves de 9 a 12'));
$('inpBusPaciente').value = 'rosa'; w.filtrarListadoClientes(); await tick();
check('sin disponibilidad cargada → botón para agregarla con 1 clic', /Agregar días y horarios que puede/.test($('contenedorClientes').textContent));
w.editarDisponibilidad('26555444'); await tick();
$('_dispo_txt').value = 'Puede viernes por la tarde'; $('_dispo_ok').click(); await tick(20);
check('edición rápida guarda y refresca el directorio', fb.calls.store.get('clients/26555444').disponibilidadTexto === 'Puede viernes por la tarde' && $('contenedorClientes').textContent.includes('Puede viernes por la tarde'));
check('la tarjeta muestra última sesión con fecha, box y tratamiento (b2 = Box 5)', /Última sesión: .*Box 5.*Radiofrecuencia corporal/.test($('contenedorClientes').textContent));

console.log('\n=== Registrar turno: recuadro de disponibilidad y últimas sesiones ===');
const elPac = w.document.createElement('div');
Object.assign(elPac.dataset, { dni: '30111222', nombre: 'Paula Gómez', phone: '3764111222', notas: '' });
w.seleccionarPacienteRegistro(elPac); await tick();
const ctxReg = $('mreg-resultados').textContent;
check('al elegir la paciente se ve su disponibilidad', ctxReg.includes('Disponibilidad según su ficha') && ctxReg.includes('Puede martes y jueves de 9 a 12'));
check('y sus últimas sesiones con box y tratamiento', ctxReg.includes('Hi-Fu Facial') && ctxReg.includes('Box 3'));

console.log('\n=== Navegación en 5 bloques con pestañas internas ===');
check('el sidebar tiene los 5 bloques', ['jornada', 'pacientes', 'seguimiento', 'recursos', 'gestion'].every(g => $('btn-g-' + g)));
check('ninguna sección quedó sin acceso', ['grilla', 'agenda', 'preparar-jornada', 'clientes', 'buscador-sesiones', 'recordatorios', 'recomendaciones', 'consultas', 'control-consultas', 'servicios', 'pedidos-kit', 'cursos', 'export', 'acciones-urgentes', 'centro-gestion'].every(s => $('btn-' + s)));
check('Agenda CI, Calculadora e Historias ya no están (menú, celular, secciones ni pestañas)', ['historias', 'agenda-ci', 'calculadora'].every(s => !$('btn-' + s) && !$('sec-' + s) && !w.document.querySelector(`[onclick*="navegar('${s}')"]`)) && typeof w.cargarCalculadora === 'undefined' && typeof w.renderHistorias === 'undefined' && typeof w.consIIrHoy === 'undefined');
w.navegar('control-consultas'); await tick(20);
const bar = $('subtabs-bar');
check('la sección muestra las pestañas de su bloque', !bar.hidden && /Recordatorios y retorno/.test(bar.textContent) && /Consultas web/.test(bar.textContent) && bar.querySelector('.subtab.activo')?.textContent.includes('Control de consultas'));
check('el bloque activo queda desplegado en el sidebar', w.document.querySelector('.nav-grupo-wrap[data-grupo="seguimiento"]').classList.contains('abierto') && $('btn-control-consultas').classList.contains('active'));
w.navegarGrupo('jornada'); await tick();
check('volver a un bloque recuerda su última pantalla (Grilla)', $('sec-grilla').classList.contains('active'));
w.navegarGrupo('seguimiento'); await tick(20);
check('… y al volver a Seguimiento abre Control de consultas', $('sec-control-consultas').classList.contains('active'));
check('el menú inferior del celular marca el bloque activo', w.document.querySelector('.bni[data-grupo="seguimiento"]').classList.contains('active'));

console.log('\n=== Recomendaciones post-sesión (pestaña) ===');
w.navegar('recomendaciones'); await tick(30);
const rp = $('recpost-lista').textContent;
check('lista las sesiones del día con la plantilla sugerida', rp.includes('Paula Gómez') && rp.includes('Limpieza profunda / Peeling / Dermaplaning'));
check('marca la ya enviada (Criolipólisis a Paula)', /Preparado|Enviada/.test(rp));
check('la biblioteca agrupa por tipo de tratamiento', ['Facial', 'Radiofrecuencia / Tensado', 'HIFU / Lifting sin cirugía', 'Criolipólisis', 'Drenaje / Masajes / Detox', 'Kit domiciliario'].every(c => $('recpost-biblioteca').textContent.includes(c)));

console.log('\n=== Grilla: "Eliminar reserva" desde el menú ⋮ ===');
w.navegar('grilla'); w.grillaIrHoy(); await tick(30);
check('el turno de Laura está en la Grilla antes de eliminar', $('grilla-tbody').innerHTML.includes('Laura Ruiz'));
// Cancelar: no borra nada
let pendiente = w.grillaEliminarReserva('l-hoy'); await tick();
// (el modal escribe con innerText, que jsdom guarda como propiedad sin pasarlo a textContent)
check('pregunta qué hacer antes de quitar el turno (reprogramar / dejar pendiente / cancelar)', !!$('_brr_ov') && /Laura Ruiz/.test($('_brr_ov').textContent) && /Reprogramar/.test($('_brr_ov').textContent) && /Cancelar sin reprogramar/.test($('_brr_ov').textContent) && /Cancelar y dejar pendiente de reprogramar/.test($('_brr_ov').textContent));
w.cerrarModalBorradoReserva(false); await pendiente; await tick();
check('cancelar no borra la reserva', fb.calls.store.has('reservas/l-hoy') && $('grilla-tbody').innerHTML.includes('Laura Ruiz'));
// Confirmar: se borra de Firestore y desaparece de la Grilla
pendiente = w.grillaEliminarReserva('l-hoy'); await tick();
w.cerrarModalBorradoReserva(true); await pendiente; await tick(20);
check('confirmar borra el documento de Firestore (reservas/l-hoy)', !fb.calls.store.has('reservas/l-hoy'));
check('el turno desaparece de la Grilla al instante', !$('grilla-tbody').innerHTML.includes('Laura Ruiz'));

console.log('\n=== Buscador avanzado (servicio · período · estado) ===');
w.navegar('buscador-avanzado'); await tick(40); await new Promise(r => setTimeout(r, 100)); await tick(40);
check('Buscador avanzado y Resumen mensual retirados de los menús (la pantalla sigue respondiendo si se la llama)', $('sec-buscador-avanzado').classList.contains('active') && !/Buscador avanzado/.test($('subtabs-bar').textContent) && !$('btn-buscador-avanzado') && !$('btn-resumen-mensual') && ![...w.document.querySelectorAll('.bsh-item')].some(b => /Buscador avanzado|Resumen mensual/.test(b.textContent)));
check('lista los servicios existentes con su cantidad', /Hi-Fu Corporal/.test($('ba-svc-list').textContent) && /Criolipolisis/.test($('ba-svc-list').textContent));
check('muestra KPIs del mes en curso', /Sesiones en el período/.test($('ba-kpis').textContent) && /Pacientes únicos/.test($('ba-kpis').textContent));
// Hi-Fu Corporal, todo el historial hasta hoy
w.baLimpiarMeses(); $('ba-desde').value = '2000-01-01'; $('ba-hasta').value = '2100-12-31';
const tildar = (svc, on = true) => { const c = [...$('ba-svc-list').querySelectorAll('input')].find(i => i.dataset.svc === svc); c.checked = on; w.baToggleSvc(c); };
tildar('Hi-Fu Corporal'); await tick();
const kpiVal = (i) => $('ba-kpis').querySelectorAll('.ba-kpi-val')[i]?.textContent;
check('Hi-Fu Corporal realizado: 1 sesión (la futura no cuenta)', kpiVal(0) === '1', $('ba-kpis').textContent);
check('importe de la sesión con precio ($ 50 mil)', /\$ 50 mil/.test($('ba-kpis').textContent), $('ba-kpis').textContent);
w.baSetVista('sesiones'); await tick();
check('detalle por sesión sin mezclar servicios', /Yanina W/.test($('ba-resultados').textContent) && !/Tratamientos Corporales|Detox/.test($('ba-resultados').textContent));
$('ba-futuros').checked = true; w.baAplicar(); await tick();
check('con turnos futuros: 2 sesiones', kpiVal(0) === '2');
// Exclusivo: Criolipolisis → solo Laura
tildar('Hi-Fu Corporal', false); tildar('Criolipolisis');
w.document.querySelector('input[name="ba-modo"][value="exclusivo"]').checked = true; w.baAplicar(); await tick();
check('«Exclusivo» de Criolipolisis: solo Laura', /Reporte Exclusivo: Criolipolisis/.test($('ba-titulo').textContent) && /Laura Ruiz/.test($('ba-resultados').textContent) && !/Paula|Yanina/.test($('ba-resultados').textContent));
// PDF con jsPDF simulado
const pdfs = [];
w.jspdf = { jsPDF: class { constructor() { this.textos = []; this.tablas = []; this.lastAutoTable = { finalY: 40 }; this.pag = 1; pdfs.push(this); }
  setTextColor() {} setFont() {} setFontSize() {} setPage() {} getNumberOfPages() { return 1; }
  setFillColor() {} setDrawColor() {} setLineWidth() {} roundedRect() {}
  text(t) { this.textos.push([].concat(t).join(' ')); } splitTextToSize(t) { return [t]; }
  autoTable(o) { this.tablas.push(o); } save(n) { this.archivo = n; } } };
await w.baDescargarPdf(); await tick();
const pdf = pdfs[0];
check('PDF generado con el título exacto del filtro', pdf && pdf.textos[0] === 'Reporte Exclusivo: Criolipolisis' && /reporte_exclusivo_criolipolisis_/.test(pdf.archivo), pdf && pdf.textos[0]);
check('PDF compacto: solo números (mes a mes + servicio × mes), sin listados de pacientes ni detalle', pdf && pdf.tablas.length === 2 && !pdf.tablas.some(t => t.head[0].includes('Paciente')) && !pdf.textos.some(x => /Laura Ruiz/.test(x)));
check('PDF con recuadros de totales', pdf && pdf.textos.includes('SESIONES') && pdf.textos.includes('PACIENTES ÚNICOS'));
const porSvc = pdf ? pdf.tablas[1].body : [];
check('PDF no mezcla servicios (solo Criolipolisis, 1 sesión)', porSvc.length === 1 && porSvc[0][0] === 'Criolipolisis' && porSvc[0].includes('1'), JSON.stringify(porSvc));
// Exportar / Jornadas
w.navegar('export'); await tick(20);
const chks = [...w.document.querySelectorAll('#expDepiServicios input')];
chks.forEach(c => { c.checked = c.value === 'Hi-Fu Corporal'; });
$('expDepiDesde').value = '2000-01-01'; $('expDepiHasta').value = '2100-12-31';
check('Exportar tiene el botón Descargar Resumen en PDF', /Descargar Resumen en PDF/.test($('expResumenPdfBtn').textContent));
await w.expResumenPDF(); await tick();
const pdf2 = pdfs[1];
check('PDF de Exportar respeta servicios tildados y fechas', pdf2 && /Hi-Fu Corporal/.test(pdf2.textos[0]) && pdf2.tablas[1].body.length === 1 && pdf2.tablas[1].body[0][0] === 'Hi-Fu Corporal' && pdf2.tablas[0].body.reduce((a, f) => a + Number(f[1]), 0) === 2, pdf2 && JSON.stringify(pdf2.tablas.map(t => t.body)));

console.log('\n=== Directorio: fichas duplicadas ===');
w.navegar('clientes'); await tick(20);
w.dupToggle(); await tick();
const dp = $('dup-panel').textContent;
check('detecta "GOMEZ paula" como duplicado de "Paula Gómez"', /1 grupo/.test(dp) && /Gomez\s+Paula/i.test(dp) && /Paula Gómez/.test(dp), [/1 grupo/.test(dp), /Gomez Paula/i.test(dp), /Paula Gómez/.test(dp)].join());
check('muestra servicios y cantidad de turnos por ficha', /Limpieza Facial Profunda/.test(dp) && /Turnos/.test(dp));
w.dupUnificar(0, '30111222'); await tick();
const okBtn = $('_dup_ok');
check('pide confirmación antes de unificar', !!okBtn);
okBtn.onclick({ target: okBtn }); await tick(60);
check('el turno de la duplicada pasa a la principal', fb.calls.store.get('reservas/dup1')?.dni === '30111222' && fb.calls.store.get('reservas/dup1')?.unificadoDesdeDni === '99000111');
check('la duplicada queda como redirección (no se borra)', fb.calls.store.get('clients/99000111')?.redirigidoA === '30111222');
check('la principal recibe el email faltante y las notas', fb.calls.store.get('clients/30111222')?.email === 'paula@ejemplo.test' && /Unificado desde DNI 99000111/.test(fb.calls.store.get('clients/30111222')?.notas || ''));
check('la principal conserva su membresía', fb.calls.store.get('clients/30111222')?.membershipActive === true);
check('ya no quedan duplicados en el panel', /No se encontraron fichas duplicadas/.test($('dup-panel').textContent));

console.log('\n=== Control de sesiones (HIFU corporal 45 d · Crio 30 d) ===');
// Datos agregados recién acá para no alterar los escenarios anteriores.
R('cs-h45', { dni: '31000001', nombre: 'Carla Plazo', fecha: dia(-45), hora: '10:00', servicio: 'Hi-Fu Corporal', duracionMinutos: 60 });
R('cs-hfa', { dni: '31000001', nombre: 'Carla Plazo', fecha: dia(-3), hora: '10:00', servicio: 'Hi-Fu Facial', duracionMinutos: 60 });
R('cs-c29', { dni: '31000002', nombre: 'Dora Espera', fecha: dia(-29), hora: '10:00', servicio: 'Criolipolisis', duracionMinutos: 30 });
R('cs-cx', { dni: '31000002', nombre: 'Dora Espera', fecha: dia(-2), hora: '10:00', servicio: 'Criolipolisis', duracionMinutos: 30, estado: 'cancelado' });
R('cs-c31', { dni: '31000003', nombre: 'Elsa Ambos', fecha: dia(-31), hora: '10:00', servicio: 'Criolipolisis', duracionMinutos: 30 });
R('cs-h10', { dni: '31000003', nombre: 'Elsa Ambos', fecha: dia(-10), hora: '10:00', servicio: 'Hi-Fu Corporal', duracionMinutos: 60 });
w.navegar('control-sesiones'); await tick(20);
await w.csRecargar(); await tick(20);
check('el acceso está en Pacientes y Fichas (sidebar, pestañas y menú del celular)', !!$('btn-control-sesiones') && /Control de sesiones/.test($('subtabs-bar').textContent) && [...w.document.querySelectorAll('.bsh-item')].filter(b => /Control de sesiones/.test(b.textContent)).length === 1);
check('un solo botón en el sidebar (sin duplicados)', w.document.querySelectorAll('#btn-control-sesiones').length === 1);
const filasCs = () => [...$('cs-resultados').querySelectorAll('tbody tr')].map(tr => tr.textContent.replace(/\s+/g, ' '));
let fc = filasCs();
const filaDe = (nom, trat) => fc.find(t => t.includes(nom) && t.includes(trat)) || '';
check('HIFU corporal a los 45 días → Plazo cumplido (el HIFU facial no reinicia)', /Plazo cumplido/.test(filaDe('Carla Plazo', 'HIFU corporal')) && / 45 /.test(filaDe('Carla Plazo', 'HIFU corporal')), filaDe('Carla Plazo', 'HIFU corporal'));
check('Crio a los 29 días → Faltan 1 día (la cancelada no reinicia)', /Faltan 1 día/.test(filaDe('Dora Espera', 'Crio')), filaDe('Dora Espera', 'Crio'));
check('paciente con ambos: Crio cumplido y HIFU corporal faltan 35', /Plazo cumplido/.test(filaDe('Elsa Ambos', 'Crio')) && /Faltan 35 días/.test(filaDe('Elsa Ambos', 'HIFU corporal')));
check('turno solo futuro → Sin sesión registrada (Laura, Crio)', /Sin sesión registrada/.test(filaDe('Laura Ruiz', 'Crio')));
const orden = fc.map(t => /Plazo cumplido/.test(t) ? 0 : /Faltan/.test(t) ? 1 : 2);
check('orden: cumplidos → en espera → sin sesión', orden.every((v, i) => i === 0 || orden[i - 1] <= v), orden.join());
check('entre cumplidos, más días vencidos primero (Crio +1 d antes que HIFU +0 d)', fc.findIndex(t => t.includes('Elsa Ambos') && t.includes('Crio')) < fc.findIndex(t => t.includes('Carla Plazo')));
const nums = [...$('cs-contadores').querySelectorAll('.cs-contador-num')].map(n => n.textContent);
check('contadores visibles: HIFU corporal 1 · Crio 1', nums.join() === '1,1', nums.join());
w.csVerCumplidos('crio'); await tick();
fc = filasCs();
check('tocar el contador filtra Crio con plazo cumplido (coincide con el número)', fc.length === 1 && fc[0].includes('Elsa Ambos'), fc);
$('cs-trat').value = 'todos'; w.csSetEstado('todos'); $('cs-busq').value = 'dora'; w.csRender(); await tick();
fc = filasCs();
check('búsqueda por cliente', fc.length === 1 && fc[0].includes('Dora Espera'));
// Registrar una nueva sesión de Crio a Elsa (ayer) → su contador se reinicia
$('cs-busq').value = ''; R('cs-new', { dni: '31000003', nombre: 'Elsa Ambos', fecha: dia(-1), hora: '10:00', servicio: 'Criolipolisis', duracionMinutos: 30 });
await w.csRecargar(); await tick(20); fc = filasCs();
check('nueva sesión de Crio reinicia solo Crio (faltan 29) y HIFU sigue igual', /Faltan 29 días/.test(filaDe('Elsa Ambos', 'Crio')) && /Faltan 35 días/.test(filaDe('Elsa Ambos', 'HIFU corporal')));
check('acceso a la ficha / historial', /Historial/.test($('cs-resultados').textContent) && !!$('cs-resultados').querySelector('button[onclick*="abrirFicha360Enc"]'));
w.abrirFicha360Enc('dni:31000001', 'historial'); await tick(30);
check('abre la Ficha 360° del paciente (pestaña historial)', $('f360-drawer').classList.contains('visible'));
w.cerrarFicha360?.();

console.log('\n=== Cobro en 1 paso (💳 Precio y pagos) ===');
const pagosDe = (rid) => [...fb.calls.store.entries()].filter(([k, v]) => k.startsWith('pagos/') && v.prestacionId === rid).map(([, v]) => v);
w.jspdf.jsPDF.prototype.output = () => new w.Blob(['%PDF-1.4'], { type: 'application/pdf' });
w.jspdf.jsPDF.prototype.setTextColor = () => {};
w.prompt = () => 'Se cargó dos veces'; globalThis.prompt = w.prompt;
w.navegar('grilla'); w.grillaIrHoy(); await tick(30);
check('la Grilla no muestra botones ni montos de cobro', !$('grilla-tbody').querySelector('[data-cobro-id]') && !/\$ \d/.test($('grilla-tbody').textContent));
check('la Grilla tiene un único encabezado (sin mini-encabezados ni cortes · · ·)', !$('grilla-tbody').querySelector('.grilla-mini-header') && !/· · ·/.test($('grilla-tbody').textContent));
w.abrirFicha360Enc('dni:30111222', 'historial'); await tick(60);
const btnCobro = $('f360-cuerpo').querySelector('[data-cobro-id="p-hoy"]');
check('Historial: el botón muestra el estado en vivo (🟡 Debe $ 25.000 de $ 45.000)', btnCobro && /Debe \$ 25\.000 \(de \$ 45\.000\)/.test(btnCobro.textContent), btnCobro && btnCobro.textContent);
w.cerrarFicha360?.();
w.abrirCobro('p-hoy'); await tick(40);
const body = () => $('mpp-body');
check('modal: encabezado con paciente, servicio y estado SEÑA / PARCIAL', /Paula Gómez/.test(body().textContent) && /Limpieza Facial Profunda/.test(body().textContent) && /SEÑA \/ PARCIAL/.test(body().textContent));
check('modal: 3 situaciones de cobro y medios de pago en chips', body().querySelectorAll('.cr-modo').length === 3 && /Mercado Pago/.test(body().textContent) && /Pago mixto/.test(body().textContent));
check('modal: el monto se ve en pesos completos ($ 45.000 precio)', /\$ 45\.000/.test(body().textContent) && $('cr-monto').value === '45.000');
check('modal: botón ⚡ Saldar resto ($ 25.000) hoy', /Saldar resto \(\$ 25\.000\) hoy/.test(body().textContent));
w._crToggleSaldar(); await tick();
await w._crSaldar('transferencia'); await tick(60);
let pg = pagosDe('p-hoy').filter(p => p.metodoPago === 'transferencia');
check('Saldar resto registra $25.000 (25 en miles) por transferencia con comprobante interno', pg.length === 1 && pg[0].monto === 25 && pg[0].escala === 'miles_ars' && pg[0].respaldo && pg[0].respaldo.tipo === 'comprobante_interno_cobro', pg);
check('el precio acordado no cambia (45)', fb.calls.store.get('prestaciones/p-hoy').precioAcordado === 45);
check('el pago viejo sin campos nuevos se conserva intacto', JSON.stringify(fb.calls.store.get('pagos/pg1')) === JSON.stringify({ prestacionId: 'p-hoy', monto: 20, tipo: 'cobro' }));
check('el modal queda en ✅ PAGADO', /✅ PAGADO/.test(body().textContent));
w._ppCerrar(); await tick(30);

// Pagado total en 1 paso (sin "Guardar precio" previo)
w.abrirCobro('m-prev'); await tick(40);
check('sesión sin registro → ⚪ SIN REGISTRAR y "Pagado total" elegido', /SIN REGISTRAR/.test(body().textContent) && body().querySelector('.cr-modo.sel').textContent.includes('Pagado total'));
$('cr-monto').value = '150'; w._crOnMonto($('cr-monto'));
check('si escribe 150 ofrece corregir a $ 150.000', /¿Quisiste poner \$ 150\.000\? \(Clic para aplicar\)/.test($('cr-monto-ayuda').textContent));
w._crPorMil('cr-monto');
check('… y lo corrige con 1 toque, mostrando la equivalencia', $('cr-monto').value === '150.000' && /Se registrará como: \$ 150\.000 ARS/.test($('cr-monto-ayuda').textContent));
await w._crGuardar($('cr-guardar')); await tick(60);
check('1 solo botón guarda el precio (150 en miles, escala explícita)…', fb.calls.store.get('prestaciones/m-prev')?.precioAcordado === 150 && fb.calls.store.get('prestaciones/m-prev')?.escala === 'miles_ars');
pg = pagosDe('m-prev');
check('… y el cobro del 100% en efectivo con fecha de hoy', pg.length === 1 && pg[0].monto === 150 && pg[0].metodoPago === 'efectivo' && pg[0].fechaEfectiva === HOY && pg[0].tipo === 'cobro', pg);
// Revertir (los pagos son inmutables: se registra una devolución)
const pagoId = [...fb.calls.store.keys()].find(k => k.startsWith('pagos/') && fb.calls.store.get(k).prestacionId === 'm-prev').slice(6);
await w._crRevertir(pagoId); await tick(40);
const dev = pagosDe('m-prev').find(p => p.tipo === 'devolucion');
check('Revertir no borra: registra una devolución con motivo', dev && dev.monto === 150 && dev.revierteA === pagoId && dev.motivo && fb.calls.store.has('pagos/' + pagoId));
w._ppCerrar(); await tick(20);

// Pago mixto
w.abrirCobro('a-prev'); await tick(40);
$('cr-monto').value = '100000'; w._crOnMonto($('cr-monto'));
w._crSetMedio('mixto'); await tick();
$('cr-mx0').value = '60000'; w._crOnMixto(0);
check('pago mixto: la 2.ª parte se completa sola con el resto ($ 40.000)', $('cr-mx1').value === '40.000', $('cr-mx1').value);
$('cr-mxm1').value = 'mercadopago'; w._crMixtoMedio(1, 'mercadopago');
await w._crGuardar($('cr-guardar')); await tick(60);
pg = pagosDe('a-prev');
check('mixto: 2 pagos (60 efectivo + 40 Mercado Pago) del mismo grupo', pg.length === 2 && pg.every(p => p.esMixto && p.grupoPagoId === pg[0].grupoPagoId) && pg.map(p => p.monto + p.metodoPago).sort().join() === '40mercadopago,60efectivo', pg.map(p => [p.monto, p.metodoPago]));
w._ppCerrar(); await tick(20);

// Seña
w.abrirCobro('r-prev'); await tick(40);
w._crSetModo('sena'); await tick();
$('cr-precio-total').value = '200.000'; w._crOnMonto($('cr-precio-total'));
$('cr-entrega').value = '50000'; w._crOnMonto($('cr-entrega'));
check('seña: muestra en grande el saldo pendiente ($ 150.000)', /Saldo pendiente a cobrar: \$ 150\.000/.test($('cr-progreso').textContent));
await w._crGuardar($('cr-guardar')); await tick(60);
check('seña: precio 200 y entrega 50 guardados', fb.calls.store.get('prestaciones/r-prev')?.precioAcordado === 200 && pagosDe('r-prev').length === 1 && pagosDe('r-prev')[0].monto === 50);
check('seña: el modal queda en ⏳ SEÑA / PARCIAL con "Saldar resto ($ 150.000)"', /SEÑA \/ PARCIAL/.test(body().textContent) && /Saldar resto \(\$ 150\.000\)/.test(body().textContent));
w._crVistaClasica(true); await tick();
check('la vista clásica sigue disponible (Guardar precio / concepto)', /Guardar precio/.test(body().textContent) && /Volver a la carga rápida/.test(body().textContent));
w._ppCerrar(); await tick(20);

console.log('\n=== Resumen mensual: 4 tarjetas, desglose y carga rápida ===');
w.navegar('resumen-mensual'); await tick(80);
const rm = () => $('sec-resumen-mensual');
check('4 tarjetas principales', rm().querySelectorAll('.rm-hero > .rm-kpi').length === 4);
check('los 9 indicadores de siempre siguen, dentro del desglose', rm().querySelectorAll('.rm-desglose .rm-ind').length === 9 && /Valor prestaciones registradas/.test(rm().textContent) && /Neto estimado/.test(rm().textContent));
const cobrosMes = [...fb.calls.store.values()].filter(p => p && p.tipo && p.monto && (p.fechaEfectiva || '').startsWith(HOY.slice(0, 7)));
const esperado = cobrosMes.reduce((a, p) => a + (p.tipo === 'devolucion' ? -p.monto : p.monto), 0);
const kpiTxt = rm().querySelector('.rm-hero .rm-kpi .rm-kpi-val').textContent;
check('Total cobrado = suma exacta de los pagos del mes en Firestore', kpiTxt === '$ ' + (esperado * 1000).toLocaleString('es-AR'), kpiTxt + ' vs ' + esperado);
check('desglose por medio de pago en la tarjeta', /Efectivo: \$/.test(rm().textContent) && /Transf\/MP: \$/.test(rm().textContent));
const banner = $('rm-banner');
check('el aviso de incompleto tiene el botón de carga rápida', banner && /Completar las \d+ sesiones ahora/.test(banner.textContent));
const nAntes = Number($('rmq-pendientes').textContent);
w._rmqToggle();
const fila = $('rm-carga-rapida').querySelector('tr[data-rid="y4"]') || $('rm-carga-rapida').querySelector('tr[data-rid]');
const ridFila = fila.dataset.rid;
fila.querySelector('.rmq-monto').value = '80.000';
fila.querySelector('.rmq-medio').value = 'efectivo';
await w._rmqGuardarFila(ridFila, fila.querySelector('.rmq-ok')); await tick(60);
check('guardar una fila crea precio + cobro de esa sesión', fb.calls.store.get('prestaciones/' + ridFila)?.precioAcordado === 80 && pagosDe(ridFila).some(p => p.monto === 80 && p.origen === 'resumen_carga_rapida'));
check('el contador de pendientes baja sin recargar la página', Number($('rmq-pendientes').textContent) === nAntes - 1, $('rmq-pendientes').textContent + ' vs ' + nAntes);
w._rmPill('saldo'); await tick();
check('píldora «Con saldo pendiente» filtra la tabla', [...rm().querySelectorAll('#rm-detalle tbody tr')].every(tr => /Saldar/.test(tr.textContent)) && /Ramos|Rosa Paz/.test($('rm-detalle').textContent));
w._rmToggleFormGasto(); await tick();
$('rmg-concepto').value = 'Insumos'; $('rmg-monto').value = '85.000'; w._rmMontoGasto($('rmg-monto'));
check('gasto: monto en pesos con equivalencia', /Se registrará como: \$ 85\.000 ARS/.test($('rmg-monto-ayuda').textContent));
await w._rmGuardarGasto(rm().querySelector('#rm-form-gasto .btn-mini')); await tick(80);
const gasto = [...fb.calls.store.entries()].find(([k, v]) => k.startsWith('gastos/') && v.concepto === 'Insumos');
check('gasto guardado en la escala de siempre (85 = $85.000) con escala explícita', gasto && gasto[1].montoFijo === 85 && gasto[1].escala === 'miles_ars', gasto && gasto[1]);

console.log('\n=== Escala: precios cargados en pesos completos (bug $ 21.065.000) ===');
const kpiSaldo = () => rm().querySelectorAll('.rm-hero > .rm-kpi')[1].querySelector('.rm-kpi-val').textContent;
const aPesosTxt = (t) => Number(t.replace(/[^0-9]/g, ''));
const saldoAntes = aPesosTxt(kpiSaldo());
// Sesión de hoy con el precio escrito en pesos (21000 = $21.000) y una seña también en pesos (6000).
R('z-pesos', { dni: '24111000', nombre: 'Zoe Pesos', fecha: HOY, hora: '08:00', servicio: 'Criolipolisis', box: 'b1', duracionMinutos: 30 });
set('prestaciones/z-pesos', { reservaId: 'z-pesos', pacienteKey: 'dni:24111000', precioAcordado: 21000, sinCargo: false, escala: 'miles_ars' });
set('pagos/pg-z', { prestacionId: 'z-pesos', pacienteKey: 'dni:24111000', monto: 6000, tipo: 'cobro', metodoPago: 'efectivo', fechaEfectiva: HOY });
await w.cargarResumenMensual(); await tick(80);
const saldoDespues = aPesosTxt(kpiSaldo());
check('⏳ Saldo pendiente suma $ 15.000 reales (21.000 − 6.000), no millones', saldoDespues - saldoAntes === 15000, kpiSaldo() + ' (antes $ ' + saldoAntes + ')');
check('el saldo total queda en una escala realista (< $ 1.000.000)', saldoDespues < 1000000, kpiSaldo());
check('el dato guardado en Firestore no se modificó', fb.calls.store.get('prestaciones/z-pesos').precioAcordado === 21000 && fb.calls.store.get('pagos/pg-z').monto === 6000);
w.abrirPrecioPagos('z-pesos', 'dni:24111000', 'Zoe Pesos', 'Criolipolisis'); await tick(40);
w._crVistaClasica(false); await tick();
check('modal: precio $ 21.000 y saldo $ 15.000 (no $ 21.000.000)', /\$ 21\.000(?!\.)/.test(body().textContent) && /\$ 15\.000(?!\.)/.test(body().textContent) && !/21\.000\.000/.test(body().textContent));
w._ppCerrar(); await tick(20);

console.log('\n=== Modal 💳: chips de montos, último valor y mixto en Seña ===');
// (los docs reales de prestaciones traen pacienteKey; el de la prueba no lo tenía)
fb.calls.store.get('prestaciones/p-hoy').pacienteKey = 'dni:30111222';
w.grillaCobrarTurno(null, 'p-fut'); await tick(60);
check('💳 desde la Grilla abre Precio y pagos del turno', $('modal-precio-pagos-overlay').classList.contains('open') && /Paula Gómez/.test(body().textContent));
check('7 chips de montos frecuentes ($15.000 … $150.000)', body().querySelectorAll('.cr-chips-rapidos .cr-chip-rapido').length === 7 && /\$15\.000/.test(body().textContent) && /\$150\.000/.test(body().textContent));
await tick(40);
const ult = body().querySelector('.cr-chip-ultimo');
check('chip dorado ✨ Último valor con el precio anterior del mismo tratamiento ($ 45.000)', ult && /✨ Último valor: \$ 45\.000/.test(ult.textContent), ult && ult.textContent);
w._crSetModo('sena'); await tick();
check('Seña: chips también debajo del precio total y opción ➗ Pago mixto', body().querySelector('.cr-chips-rapidos[data-target="cr-precio-total"]') && /Pago mixto/.test(body().textContent));
w._crUsarMonto(60, 'cr-precio-total');
check('chip rellena el precio total con 1 toque (60.000)', $('cr-precio-total').value === '60.000' && /Se registrará como: \$ 60\.000 ARS/.test($('cr-precio-total-ayuda').textContent));
$('cr-entrega').value = '30000'; w._crOnMonto($('cr-entrega'));
w._crSetMedio('mixto'); await tick();
$('cr-mx0').value = '10.000'; w._crOnMixto(0);
check('seña mixta: la 2.ª parte se completa con el resto de la entrega ($ 20.000)', $('cr-mx1').value === '20.000', $('cr-mx1').value);
w._crMixtoMedio(1, 'transferencia'); $('cr-mxm1').value = 'transferencia';
await w._crGuardar($('cr-guardar')); await tick(60);
pg = pagosDe('p-fut');
check('seña mixta guardada: 10 efectivo + 20 transferencia, precio 60', pg.length === 2 && pg.every(p => p.esMixto) && pg.map(p => p.monto + p.metodoPago).sort().join() === '10efectivo,20transferencia' && fb.calls.store.get('prestaciones/p-fut')?.precioAcordado === 60, pg.map(p => [p.monto, p.metodoPago]));
w._ppCerrar(); await tick(20);

console.log('\n=== Glow up: Agenda, Directorio y encabezado ===');
w.navegar('agenda'); await tick(30);
check('Agenda: días con turnos libres destacados y hoy marcado', !!w.document.querySelector('#calendarGrid .day.day-libre, .day.day-libre') && !!w.document.querySelector('.day.day-today'));
check('Agenda: 4 KPI con ícono', w.document.querySelectorAll('#kpiGrid .kpi-ico').length === 4);
check('Directorio: filtros con texto completo', $('filtroTipoCliente').options[0].text === 'Todos los pacientes' && $('filtroActividadCliente').options[0].text === 'Cualquier actividad' && $('filtroPlanCliente').options[0].text === 'Cualquier planificación' && !!$('filtroTipoCliente').closest('.dir-filtros'));
check('menú de usuario con íconos y separador antes de Salir; sin "Vista Gimena", con "Panel Gimena"', $('user-drop').querySelectorAll('.hdi-ico').length >= 6 && $('user-drop').querySelector('.hdr-drop-divider + .hdr-drop-danger') && !w.document.querySelector('a[href="/fechagimena.html"]') && !!$('user-drop').querySelector('a[href="/admin-depi-gime.html"]'));
$('jornadaTypeSelectorHeader').style.display = 'block';
w.cerrarSelectorJornada(); await new Promise(r => setTimeout(r, 250));
check('selector de jornada: botón ✕ Cerrar lo oculta', $('jornadaTypeSelectorHeader').style.display === 'none' && /✕ Cerrar/.test($('jornadaTypeSelectorHeader').textContent));

console.log('\n=== Jornada vs Normal · Consulta Inicial única · acciones rápidas ===');
const D3 = dia(3);
// Facial en Box 3 a las 17:30 que quedó con origen "jornada" (bug) + un turno real de jornada crio.
R('j-fac', { dni: '28777666', nombre: 'Marta Sosa', fecha: D3, hora: '17:30', servicio: 'Tratamiento Facial', box: 'b3', duracionMinutos: 30, origen: 'jornada', phone: '3764777666' });
R('j-crio', { dni: '28777666', nombre: 'Marta Sosa', fecha: D3, hora: '10:00', servicio: 'Jornada de Criolipólisis', box: 'b2', duracionMinutos: 30, origen: 'jornada' });
// CI agendada desde el panel: reserva + consulta vinculada, y una copia huérfana con la misma fecha·hora·paciente.
R('ci-1', { dni: '28777666', nombre: 'Marta Sosa', fecha: D3, hora: '12:00', servicio: 'Consulta Inicial', box: 'b1', duracionMinutos: 30, consultaId: 'ci_ci-1', esConsultaInicial: true, origen: 'jornada' });
set('consultas/ci_ci-1', { nombre: 'Marta Sosa', fecha: D3, hora: '12:00', estado: 'pendiente', reservaId: 'ci-1' });
set('consultas/huerfana', { nombre: 'Marta Sosa', fecha: D3, hora: '12:00', estado: 'pendiente' });
set('consultas/otra', { nombre: 'Otra Persona', fecha: D3, hora: '15:00', estado: 'pendiente' });
await w.marcarConfirmacionManual('p-fut', false); await tick(80); // recarga todo desde Firestore
w.verTurnos(D3); await tick(30);
const panelD3 = () => $('panelDetalleDia').innerHTML;
const tarjetaDe = (txt) => [...$('panelDetalleDia').querySelectorAll('.detalle-dia-card, .tarjeta-reserva, [class*="card"]')].filter(c => c.textContent.includes(txt));
check('Tratamiento Facial con origen legacy "jornada" se muestra NORMAL', /Tratamiento Facial/.test(panelD3()) && (panelD3().match(/badge-jornada/g) || []).length === 1, (panelD3().match(/class="tag-origen[^"]*"/g) || []).join(' '));
check('el turno real de la jornada (Jornada de Criolipólisis) sigue como JORNADA', /badge-jornada"[^>]*>Jornada/.test(panelD3()));
check('la Consulta Inicial lleva su badge propio (nunca JORNADA)', /badge-ci/.test(panelD3()));
check('la CI aparece UNA sola vez (sin la consulta vinculada ni la copia huérfana)', !panelD3().includes("eliminarConsultaDefinitiva('ci_ci-1')") && !panelD3().includes("eliminarConsultaDefinitiva('huerfana')"));
check('una consulta web de otra persona sí se sigue mostrando (con 🗑 Eliminar)', panelD3().includes("eliminarConsultaDefinitiva('otra')"));
// Acciones rápidas en la Grilla
w.navegar('grilla'); w.grillaIrHoy(); await tick(20); w.grillaNavFecha(3); await tick(60);
const celda = () => [...$('grilla-tbody').querySelectorAll('.grilla-celda-ocupada')].find(c => c.textContent.includes('Tratamiento Facial'));
check('cada turno de la Grilla tiene la barra ✅ 📲 🏷️ 🗑️', celda() && celda().querySelectorAll('.grilla-quick-actions .gqa-btn').length === 4 && /⏳/.test(celda().querySelector('.gqa-estado').textContent));
await w.confirmarTurnoDesdeGrilla('j-fac', new w.Event('click')); await tick(20);
check('✅ confirma en Firestore (confirmacionManual) y la celda muestra ✅ Confirmado', fb.calls.store.get('reservas/j-fac').confirmacionManual === true && /Confirmado/.test(celda().querySelector('.gqa-estado').textContent));
abiertas.length = 0;
await w.recordarSesionDesdeGrilla('j-fac', new w.Event('click')); await tick(20);
const waUrl = decodeURIComponent(abiertas[0] || '');
check('📲 recordatorio simple: nombre, fecha y hora + "¿Nos confirmás tu asistencia?"', /wa\.me\/\d+/.test(waUrl) && /^Hola Marta, te recordamos tu turno en Espacio MimarT para el .+ a las 17:30 hs\. ¿Nos confirmás tu asistencia\? ¡Te esperamos!$/.test(waUrl.split('text=')[1] || ''), waUrl);
check('📲 el recordatorio NO dice tratamiento ni box, ni lleva emojis que llegan rotos', !/Tratamiento Facial|Box|🌿/.test(waUrl), waUrl);
check('📲 guarda recordatorioEnviado y el botón queda "Recordado"', fb.calls.store.get('reservas/j-fac').recordatorioEnviado === true && celda().querySelectorAll('.gqa-btn')[1].classList.contains('on'));
await w.alternarJornadaDesdeGrilla('j-fac', new w.Event('click')); await tick(20);
check('🏷️ fuerza JORNADA (forzarJornadaManual = true) y la celda lo muestra', fb.calls.store.get('reservas/j-fac').forzarJornadaManual === true && !!celda().querySelector('.badge-jornada'));
await w.alternarJornadaDesdeGrilla('j-fac', new w.Event('click')); await tick(20);
check('🏷️ de nuevo → NORMAL (forzarJornadaManual = false)', fb.calls.store.get('reservas/j-fac').forzarJornadaManual === false && !celda().querySelector('.badge-jornada'));
// 🗑️ en la CI: borra la reserva y en cascada la consulta vinculada y la huérfana; la de otra persona queda.
pendiente = w.grillaEliminarTurnoDefinitivo('ci-1', new w.Event('click')); await tick();
w.cerrarModalBorradoReserva(true); await pendiente; await tick(30);
check('🗑️ borra la reserva de la CI', !fb.calls.store.has('reservas/ci-1'));
check('… y en cascada la consulta vinculada y la copia huérfana', !fb.calls.store.has('consultas/ci_ci-1') && !fb.calls.store.has('consultas/huerfana'));
check('… sin tocar la consulta de otra persona', fb.calls.store.has('consultas/otra'));
w.verTurnos(D3); await tick(20);
check('la CI desaparece de la Agenda al instante (sin copia fantasma)', !/12:00[\s\S]{0,400}Marta/.test(panelD3()) || !panelD3().includes('Consulta Inicial'));
await w.eliminarConsultaDefinitiva('otra'); await tick(20);
check('🗑 Eliminar consulta borra una consulta suelta de Firestore', !fb.calls.store.has('consultas/otra'));
console.log('\n=== Grilla cada 5 min: turnos desalineados existentes, bloqueo y desbloqueo ===');
{
  const D5 = dia(5);
  R('q800', { dni: '27666555', nombre: 'Ana Díaz', fecha: D5, hora: '08:00', servicio: 'Limpieza facial', box: 'b1', duracionMinutos: 15 });
  R('q815', { dni: '26555444', nombre: 'Rosa Paz', fecha: D5, hora: '08:15', servicio: 'Radiofrecuencia corporal', box: 'b1', duracionMinutos: 45 });
  // Bloqueo viejo (grilla de 15 min): sin duración guardada → 08:45 a 09:00.
  set(`calendarExceptions/adm_${D5}_08-45_b2`, { fecha: D5, hora: '08:45', boxId: 'b2', adminBlocked: true, source: 'admin' });
  await w.marcarConfirmacionManual('p-fut', false); await tick(60);
  w.navegar('grilla'); w.grillaIrHoy(); await tick(20); w.grillaNavFecha(5); await tick(60);
  const tb5 = $('grilla-tbody');
  const celda = (hora, box) => [...tb5.querySelectorAll(`td.gr-box-${box}`)].find(td => td.dataset.hora === hora);
  const tarjeta = (txt) => [...tb5.querySelectorAll('.grilla-celda-ocupada')].find(c => c.textContent.includes(txt));
  const t800 = tarjeta('Ana Díaz'), t815 = tarjeta('Rosa Paz');
  check('08:00–08:15 y 08:15–09:00 en el mismo box: cada una con su alto real (3 y 9 filas)', t800 && t815 && t800.closest('td').getAttribute('rowspan') === '3' && t815.closest('td').getAttribute('rowspan') === '9');
  check('cada turno conserva su hora exacta (08:00–08:15 y 08:15–09:00)', t800.querySelector('.gc-horario').textContent === '08:00–08:15' && t815.querySelector('.gc-horario').textContent === '08:15–09:00');
  check('bloqueo viejo de 08:45 (15 min) bloquea 08:45, 08:50 y 08:55 de ese box', ['08:45', '08:50', '08:55'].every(h => celda(h, 'b2').classList.contains('gr-bloqueada')) && celda('08:40', 'b2').classList.contains('gr-libre') && celda('09:00', 'b2').classList.contains('gr-libre'));
  await w.grillaDesbloquearSlot('08:50', 'b2'); await tick(20);
  check('desbloquear 08:50 borra el bloqueo viejo y las tres filas vuelven a "libre" al instante', !fb.calls.store.has(`calendarExceptions/adm_${D5}_08-45_b2`) && ['08:45', '08:50', '08:55'].every(h => celda(h, 'b2').classList.contains('gr-libre') && !celda(h, 'b2').querySelector('.grilla-celda-bloq')));
  await w.grillaBloquearSlot('09:10', 'b2'); await tick(20);
  const blk = fb.calls.store.get(`calendarExceptions/adm_${D5}_09-10_b2`);
  check('bloquear desde la celda de 09:10 guarda esa hora y 5 min', blk && blk.hora === '09:10' && blk.duracionMinutos === 5 && blk.source === 'admin', blk);
  check('solo esa fila queda bloqueada (09:05 y 09:15 siguen libres)', celda('09:10', 'b2').classList.contains('gr-bloqueada') && celda('09:05', 'b2').classList.contains('gr-libre') && celda('09:15', 'b2').classList.contains('gr-libre'));
  await w.grillaDesbloquearSlot('09:10', 'b2'); await tick(20);
  check('desbloquear y volver a seleccionar: la celda es "+" libre otra vez', !fb.calls.store.has(`calendarExceptions/adm_${D5}_09-10_b2`) && celda('09:10', 'b2').classList.contains('gr-libre') && !!celda('09:10', 'b2').querySelector(".gcl-reg[onclick=\"grillaAbrirRegistro('09:10','b2')\"]"));
  check('estilos: selección verde con mouse, al tocar y con teclado; no queda pegada después de tocar', /@media \(hover: hover\) \{\s*table#grilla-table \.grilla-celda-libre:hover \{ background-color: #ecfdf5/.test(html) && /\.grilla-celda-libre:has\(:focus-visible\),[\s\S]{0,300}#d1fae5/.test(html) && !/\.grilla-celda-libre:focus-within/.test(html) && !/\.grilla-celda-libre:hover \{\s*background: #ffffff/.test(html));
  // Mover el turno de 08:00 (15 min) a las 08:05 pisaría el de 08:15–09:00.
  // Ya no se rechaza: aparece el aviso "se superpone" y decide la administradora.
  const responderSup = async (promesa, respuesta) => {
    await tick(30);
    const ov = $('_sup_overlay');
    const texto = ov ? ov.textContent.replace(/\s+/g, ' ') : null;
    if (ov) ov.querySelector(`[data-sup="${respuesta}"]`).click();
    await promesa; await tick(30);
    return texto;
  };
  w.grillaDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } }, 'q800');
  const supMover = await responderSup(w.grillaDrop({ preventDefault() {} }, 'b1', '08:05', null), 'no');
  check('mover a 08:05 avisa que se superpone con el de 08:15 (por intervalo) y ofrece "Mover igual"', !!supMover && /Rosa Paz · 08:15 a 09:00 hs/.test(supMover) && /Mover igual/.test(supMover), supMover);
  check('… "Cancelar" deja el turno donde estaba', fb.calls.store.get('reservas/q800').hora === '08:00' && !$('_sup_overlay'));
  w.grillaDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } }, 'q800');
  await w.grillaDrop({ preventDefault() {} }, 'b2', '08:20', null); await tick(30);
  check('mover a otro box libre a las 08:20 sí funciona', fb.calls.store.get('reservas/q800').hora === '08:20' && fb.calls.store.get('reservas/q800').box === 'b2');
  // Cambio rápido de horario: tocar el horario de la tarjeta (sin arrastrar).
  const btnHorario = tarjeta('Rosa Paz')?.querySelector('button.gc-horario');
  check('el horario de la tarjeta es un botón para cambiarlo', !!btnHorario && /grillaCambiarHorario/.test(btnHorario.getAttribute('onclick')));
  w.grillaCambiarHorario(null, 'q815'); await tick(); // (jsdom no ejecuta onclick en línea)
  const modalHr = () => w.document.querySelector('.ghr-modal');
  check('abre "Cambiar horario" con el rango actual', !!modalHr() && /08:15 – 09:00/.test(modalHr().querySelector('.ghr-antes').textContent));
  modalHr().querySelector('.ghr-paso[data-d="5"]').click(); await tick();
  check('+5 min muestra 08:20 – 09:05 (se puede correr dentro de su propio rango)', /08:20 – 09:05/.test(modalHr().querySelector('.ghr-nuevo').textContent) && !modalHr().querySelector('#_ghr_ok').disabled);
  modalHr().querySelector('#_ghr_ok').click(); await tick(30);
  check('guardar cambia solo la hora (mismo box, misma duración)', fb.calls.store.get('reservas/q815').hora === '08:20' && fb.calls.store.get('reservas/q815').box === 'b1' && !modalHr(), fb.calls.store.get('reservas/q815'));
  w.grillaCambiarHorario(null, 'q815'); await tick();
  const selHr = modalHr().querySelector('#_ghr_sel');
  check('la lista de horarios va de a 5 min', [...selHr.options].some(o => /^08:05 – /.test(o.textContent)) && [...selHr.options].some(o => /^08:10 – /.test(o.textContent)));
  modalHr().querySelector('.ghr-paso[data-d="-15"]').click(); await tick();
  modalHr().querySelector('#_ghr_ok').click(); await tick(30);
  check('−15 min y guardar: 08:05', fb.calls.store.get('reservas/q815').hora === '08:05');
  w.grillaCambiarHorario(null, 'q815'); await tick();
  const sel815 = modalHr().querySelector('#_ghr_sel');
  sel815.value = String(8 * 60 + 15); sel815.dispatchEvent(new w.Event('change')); await tick();
  modalHr().querySelector('#_ghr_ok').click(); await tick(30);
  check('elegir 08:15 de la lista y guardar lo vuelve a 08:15', fb.calls.store.get('reservas/q815').hora === '08:15');
  // Arrastre: soltar con el cursor más abajo de donde se agarró la tarjeta
  // respeta ese desplazamiento (en jsdom no hay coordenadas: usa la fila soltada).
  check('el arrastre calcula la hora desde la fila bajo el cursor', /_grillaHoraEnY\(ev\.clientY\)/.test(html) && /_gDragOffsetMin/.test(html));
  // Alta desde el "+" de una celda de 5 min.
  // horaElegida: cambia el horario desde el selector del modal (cada 5 min).
  // respuesta: qué tocar si aparece el aviso de superposición ('si' | 'no').
  // paciente: por defecto Marta Sosa (otra paciente para los turnos encimados de
  // otros boxes: la misma persona a la misma hora es un duplicado y el panel lo limpia).
  const altaDesde = async (hora, box, servicio, { horaElegida, respuesta = 'no', paciente = { dni: '28777666', nombre: 'Marta Sosa', phone: '3764777666' } } = {}) => {
    w.grillaAbrirRegistro(hora, box); await tick(20);
    if (horaElegida) { const sel = $('mreg-hora-sel'); sel.value = horaElegida; sel.dispatchEvent(new w.Event('change')); await tick(); }
    const p = w.document.createElement('div');
    Object.assign(p.dataset, { ...paciente, notas: '' });
    w.seleccionarPacienteRegistro(p); await tick();
    $('mreg-servicio-hidden').value = servicio;
    return responderSup(w.confirmarRegistroManual(), respuesta);
  };
  const reservasMarta = () => [...fb.calls.store.entries()].filter(([k, v]) => k.startsWith('reservas/') && v.fecha === D5 && v.dni === '28777666').map(([, v]) => v);
  await altaDesde('08:05', 'b3', 'Criolipolisis');
  const nueva = reservasMarta().find(v => v.box === 'b3');
  check('"+" de la celda 08:05 (Box 3) crea el turno a las 08:05 en ese box', nueva && nueva.hora === '08:05', reservasMarta());
  check('… y aparece en la Grilla con su horario', /^08:05–/.test(tarjeta('Marta Sosa')?.querySelector('.gc-horario')?.textContent || ''), tarjeta('Marta Sosa')?.outerHTML.slice(0, 200));
  const antes = reservasMarta().length;
  const supAlta = await altaDesde('08:00', 'b1', 'Criolipolisis', { respuesta: 'no' });
  check('"+" de 08:00 en Box 1 (30 min) avisa que se superpone con el de 08:15 (no bloquea)', !!supAlta && /Rosa Paz · 08:15 a 09:00 hs/.test(supAlta) && /Agendar igual/.test(supAlta), supAlta);
  check('… "Cambiar horario" no crea nada y deja el modal abierto para elegir otra hora', reservasMarta().length === antes && $('modal-registrar-overlay').classList.contains('open') && !$('mreg-btn-confirmar').disabled);
  w.cerrarModalRegistrar();
  await altaDesde('08:00', 'b1', 'Criolipolisis', { respuesta: 'si' });
  const encimada = reservasMarta().find(v => v.box === 'b1' && v.hora === '08:00');
  check('… "Agendar igual" crea el turno 08:00 en Box 1 aunque se superponga', !!encimada && reservasMarta().length === antes + 1, reservasMarta());
  const cardsB1 = [...tb5.querySelectorAll('td.gr-box-b1 .grilla-tarjeta-turno')].filter(c => /Marta Sosa|Rosa Paz/.test(c.textContent));
  check('… y en la Grilla quedan los dos turnos uno al lado del otro (carriles)', cardsB1.length === 2 && cardsB1.every(c => c.classList.contains('gr-carril')), cardsB1.map(c => c.className).join(' | '));
  // Selector de horario del modal: cualquier hora cada 5 min, aunque la celda sea otra.
  w.grillaAbrirRegistro('08:00', 'b4'); await tick(20);
  const opcionesHora = [...$('mreg-hora-sel').options].map(o => o.value);
  check('el modal tiene selector de horario cada 5 min (08:05, 08:10…)', opcionesHora.includes('08:05') && opcionesHora.includes('08:10') && $('mreg-hora-sel').value === '08:00', opcionesHora.slice(0, 6));
  w.cerrarModalRegistrar();
  await altaDesde('08:00', 'b4', 'Drenaje linfático', { horaElegida: '08:10', respuesta: 'si' });
  check('elegir 08:10 en el selector agenda a las 08:10 (Box 2)', reservasMarta().some(v => v.box === 'b4' && v.hora === '08:10'), reservasMarta().map(v => v.box + ' ' + v.hora));
  // Registros de la reserva pública: dos turnos a la misma hora no se pisan.
  const lock0800 = fb.calls.store.get(`calendarExceptions/reserva_admin_${D5}_08-05`);
  check('el registro público de 08:05 pertenece al primer turno (Box 3)', lock0800 && lock0800.reservaId && fb.calls.store.get('reservas/' + lock0800.reservaId)?.box === 'b3', lock0800);
  await altaDesde('08:05', 'b2', 'Criolipolisis', { respuesta: 'si', paciente: { dni: '30999888', nombre: 'Laura Ruiz', phone: '3764999888' } });
  check('… y ese otro turno sí se crea (Laura Ruiz 08:05 en Box 5)', [...fb.calls.store.values()].some(v => v.fecha === D5 && v.dni === '30999888' && v.hora === '08:05' && v.box === 'b2'));
  const lock0800b = fb.calls.store.get(`calendarExceptions/reserva_admin_${D5}_08-05`);
  check('agendar otro turno a las 08:05 (otro box) no le pisa ese registro', lock0800b && lock0800b.reservaId === lock0800.reservaId, lock0800b);
  // Menú ⋮: cambiar horario y agendar otra paciente en el mismo box.
  check('menú ⋮ ofrece "Cambiar horario" y "Agendar otra paciente en este box"', /grillaCambiarHorario\(null,'\$\{reservaId\}'\)">🕒 Cambiar horario/.test(html) && /grillaAgendarEnBoxDe\('\$\{reservaId\}'\)">＋ Agendar otra paciente en este box/.test(html));
  w.grillaAgendarEnBoxDe('q815'); await tick(20);
  check('"Agendar otra paciente en este box" abre el alta en Box 4 a la hora de ese turno', $('modal-registrar-overlay').classList.contains('open') && $('mreg-hora-sel').value === '08:15' && /Box 4/.test($('mreg-box-chip-b1').textContent) && $('mreg-box-chip-b1').style.fontWeight === '800');
  w.cerrarModalRegistrar();
  // Arrastre con "Mover igual": queda encimado a propósito.
  w.grillaDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } }, 'q800');
  await responderSup(w.grillaDrop({ preventDefault() {} }, 'b1', '08:20', null), 'si');
  check('"Mover igual" mueve el turno aunque se superponga (08:20 en Box 4)', fb.calls.store.get('reservas/q800').hora === '08:20' && fb.calls.store.get('reservas/q800').box === 'b1');
}

console.log('\n=== Aviso "kit listo" con detalle y total ===');
set('pedidosKit/k2', { dni: '30111222', nombrePaciente: 'Paula Gómez', productos: ['Leche de limpieza', 'Tónico calmante', 'Gel de limpieza'], productosDetalle: [{ nombre: 'Leche de limpieza', precio: 15000 }, { nombre: 'Tónico calmante', precio: 15000 }, { nombre: 'Gel de limpieza', precio: 10000 }], totalPedido: 40000, estado: 'pendiente' });
abiertas.length = 0;
await w.enviarWaKit('k2', '30111222', 'Paula Gómez'); await tick(10);
const kitMsg = decodeURIComponent((abiertas[0] || '').split('text=')[1] || '');
check('saluda por el nombre y avisa que el kit está listo', /^¡Hola, Paula! Tu kit facial de Espacio MimarT ya está listo./.test(kitMsg), kitMsg);
check('lista cada producto con su precio e importe', kitMsg.includes('• Leche de limpieza × 1\nPrecio $15.000\nImporte $15.000') && kitMsg.includes('• Tónico calmante × 1') && kitMsg.includes('• Gel de limpieza × 1\nPrecio $10.000'), kitMsg);
check('muestra el total final del pedido ($40.000)', kitMsg.includes('*Total de tu pedido $40.000*'), kitMsg);
check('mantiene retiro en Farmacia Central y horario', /Farmacia Central/.test(kitMsg) && /08:00 a 12:00 y de 16:00 a 20:00/.test(kitMsg) && /¡Gracias por elegir Espacio MimarT!/.test(kitMsg));
check('sin emojis que WhatsApp muestra rotos (solo símbolos básicos)', ![...kitMsg].some(ch => ch.codePointAt(0) > 0xFFFF), kitMsg);
abiertas.length = 0;
await w.enviarWaKit('k1', '30111222', 'Paula Gómez'); await tick(10);
const kitViejo = decodeURIComponent((abiertas[0] || '').split('text=')[1] || '');
check('pedido viejo sin precios por producto: lista los productos y el total guardado', /• Leche de limpieza/.test(kitViejo) && kitViejo.includes('*Total de tu pedido $30.000*'), kitViejo);

console.log('\n=== Boxes: orden 4, 2, 3, 5 con la misma identidad ===');
{
  w.navegar('grilla'); w.grillaIrHoy(); await tick(40);
  const ths = [...w.document.querySelectorAll('#grilla-table thead th.grilla-th-box')];
  check('encabezado de la Grilla: Box 4, Box 2, Box 3, Box 5 (orden explícito)', ths.map(th => th.querySelector('.gth-full').firstChild.textContent.trim().replace(/^\S+\s/, '')).join(',') === 'Box 4,Box 2,Box 3,Box 5', ths.map(th => th.textContent).join(' | '));
  check('cada columna conserva su identidad: b1, b4, b3, b2', ths.map(th => th.dataset.box).join(',') === 'b1,b4,b3,b2');
  const fila = $('grilla-tbody').querySelector('tr[data-hora="08:00"]');
  check('las celdas siguen el mismo orden que el encabezado', [...fila.querySelectorAll('td.grilla-td-box')].map(td => /gr-box-(\w+)/.exec(td.className)[1]).join(',') === 'b1,b4,b3,b2');
  check('el «Box 5» anterior no aparece entre los activos (solo 4 columnas)', ths.length === 4 && !w.document.querySelector('#grilla-table [data-box="b5"]'));
  check('un turno guardado en b3 (Facial) sigue en su columna «Box 3»', (() => { const c = [...$('grilla-tbody').querySelectorAll('.grilla-celda-ocupada')].find(x => x.textContent.includes('Paula Gómez')); return c && c.closest('td').classList.contains('gr-box-b3'); })());
}

console.log('\n=== Desbloqueo selectivo desde la Agenda ===');
{
  const D7 = dia(7), D8 = dia(8);
  set(`calendarExceptions/${D7}`, { fecha: D7, type: 'blocked', blocked: true, active: true, reason: 'Capacitación' });
  set(`calendarExceptions/block_${D8}_09-00`, { fecha: D8, hora: '09:00', blocked: true });
  set(`calendarExceptions/block_${D8}_09-30`, { fecha: D8, hora: '09:30', blocked: true });
  set(`calendarExceptions/reserva_admin_${D8}_10-00`, { fecha: D8, hora: '10:00', blocked: true, tipo: 'reserva', reservaId: 'p-fut' }); // apunta a una reserva real (las huérfanas el panel ya las purga solo)
  set(`calendarExceptions/adm_${D8}_11-00_b3`, { fecha: D8, hora: '11:00', boxId: 'b3', source: 'admin', adminBlocked: true, duracionMinutos: 30 });
  const reservasAntes = JSON.stringify([...fb.calls.store.entries()].filter(([k]) => k.startsWith('reservas/')));
  await w.marcarConfirmacionManual('p-fut', false); await tick(80);
  check('el calendario abre la vista selectiva (ya no solo «Desbloquear día»)', /abrirDesbloqueoSelectivo\(fStr\)/.test(html) && !/abrirModalDesbloqueo\(fStr, cierreDia\);/.test(html));
  w.abrirDesbloqueoSelectivo(D7); await tick(10);
  const det = (f) => w.document.querySelector(`#dsb-cuerpo details[data-fecha="${f}"]`);
  check('muestra los días bloqueados con fecha, horarios y boxes (el elegido abierto)', $('dsb-ov').style.display === 'flex' && det(D7)?.open && !!det(D8) && [...det(D7).querySelectorAll('thead th')].map(th => th.textContent.trim().replace(/^\S+\s/, '')).slice(1).join(',') === 'Box 4,Box 2,Box 3,Box 5');
  const filasD7 = det(D7).querySelectorAll('tbody tr').length;
  check('día cerrado completo: todos los horarios × 4 boxes bloqueados', filasD7 > 10 && det(D7).querySelectorAll('.dsb-celda.bloq').length === filasD7 * 4);
  check('el registro «ocupado por reserva» no aparece como bloqueo', ![...det(D8).querySelectorAll('tbody th')].some(th => th.textContent.trim() === '10:00') && det(D8).querySelectorAll('tbody tr').length === 3);
  check('nada elegido → botón deshabilitado', $('dsb-confirmar').disabled);
  w.dsbToggle(D7, '10:00|b3'); w.dsbFila(D7, '11:00'); await tick();
  check('elegir una celda y una fila: 5 seleccionadas, marcadas «Liberar»', !$('dsb-confirmar').disabled && /5 seleccionados/.test($('dsb-confirmar').textContent) && det(D7).querySelectorAll('.dsb-celda.sel').length === 5);
  w.dsbToggle(D7, '10:00|b3'); w.dsbToggle(D7, '10:00|b3'); await tick();
  check('se puede elegir y deselegir libremente (no descuenta otros)', det(D7).querySelectorAll('.dsb-celda.sel').length === 5);
  await w.dsbConfirmar(); await tick(80);
  const st = (id) => fb.calls.store.get('calendarExceptions/' + id);
  check('se quitó el cierre del día…', !fb.calls.store.has(`calendarExceptions/${D7}`));
  check('… 10:00 queda libre solo en Box 3; Box 4, Box 2 y Box 5 siguen bloqueados', !st(`block_${D7}_10-00`) && ['b1', 'b4', 'b2'].every(b => st(`adm_${D7}_10-00_${b}`)?.source === 'admin') && !st(`adm_${D7}_10-00_b3`));
  check('… 11:00 queda libre en todos los boxes', !st(`block_${D7}_11-00`) && !['b1', 'b4', 'b3', 'b2'].some(b => st(`adm_${D7}_11-00_${b}`)));
  check('… y el resto del día sigue bloqueado para todos (ej. 09:00 y 15:00, con su motivo)', st(`block_${D7}_09-00`)?.blocked === true && st(`block_${D7}_15-00`)?.blocked === true && st(`block_${D7}_09-00`).reason === 'Capacitación');
  check('otro día no se toca (bloqueos de horario, por box y de reserva intactos)', !!st(`block_${D8}_09-00`) && !!st(`block_${D8}_09-30`) && !!st(`adm_${D8}_11-00_b3`) && !!st(`reserva_admin_${D8}_10-00`));
  check('las reservas no se modifican', JSON.stringify([...fb.calls.store.entries()].filter(([k]) => k.startsWith('reservas/'))) === reservasAntes);
  check('la vista se cierra y avisa cuántos se liberaron', $('dsb-ov').style.display === 'none');
  // Persistencia: al recargar y volver a abrir, se ve exactamente el resultado.
  await w.marcarConfirmacionManual('p-fut', false); await tick(80);
  w.abrirDesbloqueoSelectivo(D7); await tick(10);
  const fila10 = [...det(D7).querySelectorAll('tbody tr')].find(tr => tr.querySelector('th').textContent.trim() === '10:00');
  const fila11 = [...det(D7).querySelectorAll('tbody tr')].find(tr => tr.querySelector('th').textContent.trim() === '11:00');
  check('al recargar: 10:00 con Box 3 libre y los otros 3 bloqueados', fila10 && fila10.querySelectorAll('.dsb-celda.bloq').length === 3 && fila10.querySelectorAll('td')[2].querySelector('.dsb-celda.libre'));
  check('al recargar: 11:00 ya no figura como bloqueada', !fila11);
  w.dsbCerrar();
}

console.log('\n=== Boxes: editar nombres y agregar un box ===');
{
  w.navegar('servicios'); await tick(30);
  // Desde 1/12/2026 se suma «Box 1» (b6): el editor lo muestra al final, sin cambiar el orden de siempre.
  const DIC = HOY >= '2026-12-01';
  check('tarjeta «Boxes de la Grilla» con los boxes en el orden de siempre + Box 1', $('blabels-lista').querySelectorAll('.bxg-fila').length === 5 && [...$('blabels-lista').querySelectorAll('.bxg-nombre')].map(i => i.value).join(',') === 'Box 4,Box 2,Box 3,Box 5,Box 1');
  $('bxg-nom-b3').value = 'Box 3 Facial';
  $('bxg-nuevo-nombre').value = 'Box 6'; $('bxg-nuevo-sub').value = 'Depilación';
  w.bxgAgregar(); await tick();
  check('agregar: aparece al final del borrador', $('blabels-lista').querySelectorAll('.bxg-fila').length === 6 && /agregado/.test($('bxg-msg').textContent));
  $('bxg-nom-b4').value = 'Box 4'; // repetido con b1 → no deja guardar
  await w.blGuardar(); await tick(10);
  check('no deja guardar dos boxes con el mismo nombre', /Ya hay un box/.test($('bxg-msg').textContent) && !fb.calls.store.has('configuracion/boxesGrilla'));
  $('bxg-nom-b4').value = 'Box 2';
  await w.blGuardar(); await tick(20);
  const cfg = fb.calls.store.get('configuracion/boxesGrilla');
  check('se guarda la configuración con identidad, nombre y orden', cfg && cfg.boxes.map(b => `${b.id}:${b.title}`).join(',') === 'b1:Box 4,b4:Box 2,b3:Box 3 Facial,b2:Box 5,b6:Box 1,bx1:Box 6', cfg && cfg.boxes.map(b => b.title));
  w.navegar('grilla'); w.grillaIrHoy(); await tick(40);
  const ths = [...w.document.querySelectorAll('#grilla-table thead th.grilla-th-box')];
  check('la Grilla muestra el nombre editado y el box nuevo', DIC
    ? ths.map(th => th.dataset.box).join(',') === 'b6,b4,b3,b1,b2,bx1' && /Box 3 Facial/.test(ths[2].textContent)
    : ths.length === 5 && /Box 3 Facial/.test(ths[2].textContent) && ths[4].dataset.box === 'bx1' && $('grilla-tbody').querySelector('tr[data-hora="08:00"]').querySelectorAll('td.grilla-td-box').length === 5, ths.map(th => th.dataset.box));
  check('el turno de Paula (b3) sigue en su box, ahora «Box 3 Facial»', (() => { const c = [...$('grilla-tbody').querySelectorAll('.grilla-celda-ocupada')].find(x => x.textContent.includes('Paula Gómez')); return c && c.closest('td').classList.contains('gr-box-b3'); })());
  await w.marcarConfirmacionManual('p-fut', false); await tick(80);
  w.renderGrilla(); await tick(10);
  check('persiste al recargar (nombres, orden y box nuevo)', [...w.document.querySelectorAll('#grilla-table thead th.grilla-th-box')].map(th => th.dataset.box).join(',') === (DIC ? 'b6,b4,b3,b1,b2,bx1' : 'b1,b4,b3,b2,bx1'));
}

console.log('\n=== WhatsApp con números de otro país ===');
{
  R('br1', { dni: '41049182', nombre: 'Daiana Prueba', fecha: HOY, hora: '19:00', servicio: 'Consulta', box: 'b3', duracionMinutos: 30, phone: '+55 46 92001-8665' });
  R('br2', { dni: '41049183', nombre: 'Dai Sinmas', fecha: HOY, hora: '19:30', servicio: 'Consulta', box: 'b3', duracionMinutos: 30, phone: '5546920018665' });
  await w.marcarConfirmacionManual('p-fut', false); await tick(80);
  const urlDe = async (fn) => { abiertas.length = 0; await fn(); await tick(10); return decodeURIComponent(abiertas[0] || ''); };
  let u = await urlDe(() => w.recordarSesionDesdeGrilla('br1', new w.Event('click')));
  check('📲 Grilla: +55 46 92001-8665 → wa.me/5546920018665 (sin 549 adelante)', /wa\.me\/5546920018665\?/.test(u), u);
  u = await urlDe(() => w.recRecordar('br1'));
  check('Recordatorios: mismo número de Brasil', /wa\.me\/5546920018665\?/.test(u), u);
  u = await urlDe(() => w.recRecordar('br2'));
  check('guardado sin "+" (5546920018665) también se respeta', /wa\.me\/5546920018665\?/.test(u), u);
  u = await urlDe(() => w.enviarW('+55 46 92001-8665', 'Daiana', HOY, '19:00', 'Consulta', 'recordar', 'br1'));
  check('Agenda (Recordar / Confirmar): mismo número', /wa\.me\/5546920018665\?/.test(u), u);
  u = await urlDe(() => w.recRecordar('p-hoy'));
  check('un número argentino sigue saliendo igual (3764111222 → 5493764111222)', /wa\.me\/5493764111222\?/.test(u), u);
}

check('un solo listener onSnapshot (clients) en todo el panel', (html.match(/onSnapshot\(/g) || []).length === 1);

check('sin errores de JavaScript durante la prueba', errores.length === 0, errores.join(' | '));
console.log('\n' + (fails ? `${fails} FALLA(S)` : 'TODOS LOS FLUJOS DE ADMIN OK'));
process.exit(fails ? 1 : 0);
