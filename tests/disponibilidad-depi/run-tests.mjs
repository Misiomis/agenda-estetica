// Pruebas de js/disponibilidad-depi.js (lógica pura). Datos ficticios.
// node tests/disponibilidad-depi/run-tests.mjs
import * as D from '../../js/disponibilidad-depi.js';

let ok = 0, mal = 0;
const t = (n, c, x) => { if (c) { ok++; console.log('  ✓ ' + n); } else { mal++; console.log('  ✗ ' + n + (x !== undefined ? ' → ' + JSON.stringify(x) : '')); } };
const F = (...pares) => pares.map(([desde, hasta]) => ({ desde, hasta }));
const txt = (l) => D.aTexto(l).map((x) => x.desde + '-' + x.hasta).join(',');
const dia = (franjas, bloqueos = []) => ({ franjas, bloqueos });
const iv = (a, b) => ({ ini: D.aMin(a), fin: D.aMin(b) });

console.log('Intervalos');
t('unir franjas que se tocan', txt(D.unir(F(['08:00', '10:00']), F(['10:00', '12:00']))) === '08:00-12:00');
t('restar divide en dos', txt(D.restar(F(['08:00', '18:00']), F(['10:00', '12:00']))) === '08:00-10:00,12:00-18:00');
t('intersección', txt(D.intersectar(F(['08:00', '12:00']), F(['10:00', '14:00']))) === '10:00-12:00');
t('semiabierto: 12:00 no pisa 08-12', !D.seSolapan(iv('12:00', '13:00'), iv('08:00', '12:00')));
t('semiabierto: 07:00-08:00 no pisa 08-12', !D.seSolapan(iv('07:00', '08:00'), iv('08:00', '12:00')));
t('validar franja cada 30 min', !D.validarFranja('08:15', '09:00').ok && D.validarFranja('08:00', '09:30').ok);
t('validar fin > inicio', !D.validarFranja('10:00', '09:00').ok);

console.log('Escenarios de bloqueo');
const completo = dia(F(['08:00', '18:00']));
// 01 bloquear día completo
let p = D.planificar({ fecha: '2027-02-05', docAntes: completo, tipo: 'bloquear', franjas: F(['08:00', '18:00']), motivo: 'feriado' });
t('01 bloquear día completo: sin horarios reservables, el box sigue reservado', D.slotsReservables(p.despues.libres).length === 0 && txt(p.despues.franjas) === '08:00-18:00');
// 02 bloquear 08-12
p = D.planificar({ fecha: '2027-02-05', docAntes: completo, tipo: 'bloquear', franjas: F(['08:00', '12:00']) });
t('02 bloquear 08:00-12:00 deja libre 12:00-18:00', txt(p.despues.libres) === '12:00-18:00');
t('02 el primer horario reservable es 12:00', D.slotsReservables(p.despues.libres)[0] === '12:00');
// 03 varias fechas no consecutivas
const planes = ['2027-02-05', '2027-02-10', '2027-02-15', '2027-02-20'].map((f) => D.planificar({ fecha: f, docAntes: completo, tipo: 'bloquear', franjas: F(['08:00', '18:00']) }));
t('03 bloquear 4 fechas no consecutivas', D.resumen(planes).fechas === 4);
// 04 desbloquear 5,10,15,20 a la vez (sin jornada → se habilita)
const des = ['2027-02-05', '2027-02-10', '2027-02-15', '2027-02-20'].map((f) => D.planificar({ fecha: f, docAntes: null, tipo: 'habilitar', franjas: F(['08:00', '12:00']) }));
t('04 desbloquear 4 fechas en una operación', D.resumen(des).fechas === 4 && des.every((x) => txt(x.despues.libres) === '08:00-12:00'));
// 05 distinto horario por fecha
const tabla = { '2027-02-13': F(['08:00', '12:00']), '2027-02-15': F(['08:00', '10:00']), '2027-02-17': F(['08:00', '13:30'], ['14:00', '21:00']), '2027-02-19': F(['14:00', '19:00']), '2027-02-20': F(['08:00', '12:00'], ['15:00', '18:00']) };
const p5 = Object.entries(tabla).map(([f, fr]) => D.planificar({ fecha: f, docAntes: null, tipo: 'habilitar', franjas: fr }));
t('05 horarios distintos por fecha', txt(p5[1].despues.libres) === '08:00-10:00' && txt(p5[4].despues.libres) === '08:00-12:00,15:00-18:00');
t('05 resumen: 5 fechas, 7 franjas', D.resumen(p5).fechas === 5 && D.resumen(p5).franjas === 7, D.resumen(p5));
// 06 desbloqueo parcial de un día completo bloqueado
const diaBloq = dia(F(['08:00', '18:00']), [{ desde: '08:00', hasta: '18:00', motivo: 'feriado' }]);
p = D.planificar({ fecha: '2027-02-05', docAntes: diaBloq, tipo: 'habilitar', franjas: F(['08:00', '12:00']) });
t('06 desbloquear 08-12 de un día bloqueado: el resto sigue bloqueado', txt(p.despues.libres) === '08:00-12:00' && txt(p.despues.bloqueos) === '12:00-18:00' && p.despues.bloqueos[0].motivo === 'feriado');
// 07 dividir un bloqueo existente
const bloq818 = dia(F(['08:00', '18:00']), [{ desde: '08:00', hasta: '18:00', motivo: 'mantenimiento' }]);
p = D.planificar({ fecha: '2027-02-05', docAntes: bloq818, tipo: 'habilitar', franjas: F(['10:00', '12:00']) });
t('07 bloqueo 08-18, desbloquear 10-12 → 08-10 y 12-18 bloqueados', txt(p.despues.bloqueos) === '08:00-10:00,12:00-18:00' && txt(p.despues.libres) === '10:00-12:00');
// 08 dos franjas en un mismo día
p = D.planificar({ fecha: '2027-02-05', docAntes: null, tipo: 'habilitar', franjas: F(['08:00', '10:00'], ['16:00', '18:00']) });
t('08 dos franjas en un mismo día', txt(p.despues.franjas) === '08:00-10:00,16:00-18:00' && D.slotsReservables(p.despues.libres).length === 8);
t('bloquear 08-10 y 16-18 en un mismo día', txt(D.planificar({ fecha: 'x', docAntes: completo, tipo: 'bloquear', franjas: F(['08:00', '10:00'], ['16:00', '18:00']) }).despues.libres) === '10:00-16:00');
// 09 habilitar excepcionalmente un día sin jornada
p = D.planificar({ fecha: '2027-02-07', docAntes: null, tipo: 'habilitar', franjas: F(['09:00', '13:00']) });
t('09 habilitar un día sin jornada crea la jornada', p.cambia && p.antes.franjas.length === 0 && txt(p.despues.franjas) === '09:00-13:00');
// 10 jornada sin clientas reserva el box
const oc = D.ocupacionBox({ franjas: F(['08:00', '12:00']) }, []);
t('10 jornada sin clientas reserva el box', !!D.conflictoTratamiento(oc, D.aMin('09:00'), D.aMin('10:00')));
// 28 bloqueo interno no libera el box
const ocB = D.ocupacionBox({ franjas: F(['08:00', '18:00']), bloqueos: [{ desde: '12:00', hasta: '13:00', motivo: 'descanso' }] }, []);
t('28 bloqueo interno (descanso) no libera el box', !!D.conflictoTratamiento(ocB, D.aMin('12:00'), D.aMin('13:00')));

console.log('Superposiciones en el box (jornada 08:00-12:00)');
const oc812 = D.ocupacionBox({ franjas: F(['08:00', '12:00']) }, []);
for (const [a, b] of [['07:30', '08:30'], ['08:00', '09:00'], ['09:30', '10:30'], ['11:30', '12:30'], ['07:00', '13:00']]) t(`13/14 rechaza ${a}-${b}`, !!D.conflictoTratamiento(oc812, D.aMin(a), D.aMin(b)));
for (const [a, b] of [['07:00', '08:00'], ['12:00', '13:00'], ['14:00', '15:00']]) t(`15 permite ${a}-${b}`, !D.conflictoTratamiento(oc812, D.aMin(a), D.aMin(b)));
const ocT = D.ocupacionBox(null, [iv('15:00', '16:00')]);
t('turno de depilación fuera de jornada también ocupa el box', !!D.conflictoTratamiento(ocT, D.aMin('15:30'), D.aMin('16:30')) && !D.conflictoTratamiento(ocT, D.aMin('16:00'), D.aMin('17:00')));

console.log('Conflictos');
// 19 habilitar con tratamientos normales en el box
const turnoBox = { ...iv('09:00', '10:00'), id: 'r1' };
p = D.planificar({ fecha: '2027-02-05', docAntes: null, tipo: 'habilitar', franjas: F(['08:00', '12:00']), turnosBox: [turnoBox] });
t('19 habilitar con un tratamiento en el box: se excluye la fecha y se informa', p.excluida && p.conflictos.length === 1 && p.conflictos[0].tipo === 'box');
p = D.planificar({ fecha: '2027-02-05', docAntes: null, tipo: 'habilitar', franjas: F(['08:00', '12:00']), turnosBox: [turnoBox], conConflictos: 'ajustar' });
t('19 o habilitar solo donde el box está libre', !p.excluida && txt(p.despues.franjas) === '08:00-09:00,10:00-12:00');
// bloquear con clientas
const turnoDepi = { ...iv('10:00', '10:30'), id: 'd1' };
p = D.planificar({ fecha: 'x', docAntes: completo, tipo: 'bloquear', franjas: F(['08:00', '12:00']), turnosDepi: [turnoDepi] });
t('bloquear un horario con clientas: se informa y no se aplica', p.excluida && p.conflictos[0].tipo === 'turnos');
p = D.planificar({ fecha: 'x', docAntes: completo, tipo: 'bloquear', franjas: F(['08:00', '12:00']), turnosDepi: [turnoDepi], bloquearConTurnos: true });
t('…o bloquear igual (el turno se mantiene)', !p.excluida && txt(p.despues.libres) === '12:00-18:00');
// 17 cancelar un turno no toca la jornada (la jornada no depende de turnos)
t('17 la jornada no depende de los turnos', txt(D.estadoDia({ franjas: F(['08:00', '12:00']) }).franjas) === '08:00-12:00');
// 18 quitar jornada sin turnos libera el box
p = D.planificar({ fecha: 'x', docAntes: dia(F(['08:00', '12:00'])), tipo: 'quitar', franjas: F(['08:00', '12:00']) });
t('18 quitar jornada sin turnos: el box queda libre', p.despues.franjas.length === 0 && !D.conflictoTratamiento(D.ocupacionBox({ franjas: D.aTexto(p.despues.franjas) }), D.aMin('09:00'), D.aMin('10:00')));
p = D.planificar({ fecha: 'x', docAntes: dia(F(['08:00', '12:00'])), tipo: 'quitar', franjas: F(['08:00', '12:00']), turnosDepi: [turnoDepi], conConflictos: 'ajustar' });
t('quitar jornada con un turno: se conserva donde hay turno', txt(p.despues.franjas) === '10:00-10:30');

console.log('Fechas y zona horaria');
t('24 rango de fechas cruza de mes y año', D.rangoFechas('2026-12-30', '2027-01-02').join(',') === '2026-12-30,2026-12-31,2027-01-01,2027-01-02');
t('24 sábados de un mes', D.delDiaDeSemana('2027-01', 6).join(',') === '2027-01-02,2027-01-09,2027-01-16,2027-01-23,2027-01-30');
t('24 semana lunes a domingo', D.semanaDe('2027-01-06').join(',') === '2027-01-04,2027-01-05,2027-01-06,2027-01-07,2027-01-08,2027-01-09,2027-01-10');
t('24 febrero 2028 bisiesto tiene 29 días', D.diasDelMes('2028-02').length === 29);
t('24 sumar días no corre por UTC (fin de año)', D.sumarDias('2026-12-31', 1) === '2027-01-01');

console.log('Documento guardado');
const doc = D.docDesdeEstado('2027-02-05', D.aplicar(D.estadoDia(completo), 'bloquear', F(['12:00', '13:00']), { motivo: 'descanso' }));
t('slots derivados para las reglas', doc.slots['11:30'] === true && !doc.slots['12:00'] && !doc.slots['12:30'] && doc.slots['13:00'] === true);
t('motivo del bloqueo guardado', doc.bloqueos.length === 1 && doc.bloqueos[0].motivo === 'descanso');
t('bloqueos con distinto motivo no se mezclan', D.estadoDia({ franjas: F(['08:00', '18:00']), bloqueos: [{ desde: '08:00', hasta: '10:00', motivo: 'a' }, { desde: '10:00', hasta: '12:00', motivo: 'b' }] }).bloqueos.length === 2);
t('un bloqueo fuera de la jornada no cuenta', D.estadoDia({ franjas: F(['08:00', '10:00']), bloqueos: [{ desde: '14:00', hasta: '16:00' }] }).bloqueos.length === 0);

console.log('Sistema anterior');
const ant = D.estadoAnterior([{ tipo: 'slot', hora: '07:30' }, { tipo: 'slot', hora: '08:00' }, ...D.HORARIOS_ANTERIORES.slice(4).map((h) => ({ tipo: 'slot', hora: h }))], []);
t('día anterior con 2 horarios abiertos (08:30 y 09:00)', txt(ant.abiertos) === '08:30-09:30');
t('día anterior sin documentos = abierto todo el día', D.estadoAnterior([], []).todoAbierto && D.estadoAnterior([], []).sinDocumentos);
t('turnos del sistema anterior suman a la jornada', txt(D.estadoAnterior(D.HORARIOS_ANTERIORES.map((h) => ({ tipo: 'slot', hora: h })), [iv('10:00', '11:00')]).jornada) === '10:00-11:00');

console.log('\n' + (mal ? `FALLARON ${mal} de ${ok + mal}` : `TODAS LAS PRUEBAS DE DISPONIBILIDAD OK (${ok})`));
process.exit(mal ? 1 : 0);
