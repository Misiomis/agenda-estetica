// node tests/temporadas/run-tests.mjs — calendario de temporadas (sin datos de pacientes)
import { configEfectiva, resolver, proximoCambio, simular, avisos, pascua, carnaval, enesimoDomingo, instanteDesdeMs, msDesdeInstante, claveResultado, finInclusivo } from '../../js/temporadas/motor.js';
let fails = 0;
const check = (d, c, extra) => { console.log((c ? '  OK  ' : '  FAIL ') + d + (c ? '' : '  → ' + JSON.stringify(extra))); if (!c) fails++; };
const cfg = configEfectiva(null);
const ve = (inst, c = cfg) => resolver(c, inst);
const tema = (inst, c) => { const r = ve(inst, c); return r.principal.tema + (r.principal.etapa ? ':' + r.principal.etapa : ''); };

console.log('\n=== Fechas pedidas ===');
check('16/12/2026: Navidad completa', tema('2026-12-16T12:00') === 'navidad:completa', tema('2026-12-16T12:00'));
check('24/12/2026: Nochebuena', tema('2026-12-24T20:00') === 'navidad:nochebuena', tema('2026-12-24T20:00'));
check('25/12/2026 23:59: Navidad activa', tema('2026-12-25T23:59') === 'navidad:nochebuena', tema('2026-12-25T23:59'));
check('26/12/2026 00:00: Fin de Año', tema('2026-12-26T00:00') === 'finanio');
check('31/12/2026 23:59: Fin de Año', tema('2026-12-31T23:59') === 'finanio');
check('01/01/2027 00:00: Verano + saludo de Año Nuevo', tema('2027-01-01T00:00') === 'verano' && ve('2027-01-01T00:00').complementos.some((c) => c.tema === 'anionuevo'));
check('05/01/2027: Verano + Reyes', ve('2027-01-05T10:00').complementos.some((c) => c.tema === 'reyes'));
check('Carnaval 2027 = 8 y 9 de febrero', carnaval(2027).join(',') === '2027-02-08,2027-02-09', carnaval(2027));
check('08 y 09/02/2027: Carnaval', tema('2027-02-08T12:00') === 'carnaval' && tema('2027-02-09T22:00') === 'carnaval');
check('14/02/2027: San Valentín', tema('2027-02-14T12:00') === 'sanvalentin');
check('Pascua 2027 = 28/03', pascua(2027) === '2027-03-28');
check('28/03/2027: Pascuas', tema('2027-03-28T12:00') === 'pascuas');
check('24/03/2027: sobrio, sin decoración ni complementos', tema('2027-03-24T12:00') === 'sobrio' && !ve('2027-03-24T12:00').complementos.length);
check('20/06/2027: Día del Padre con detalle patrio (Bandera) sin conflicto', tema('2027-06-20T12:00') === 'diapadre' && ve('2027-06-20T12:00').complementos.some((c) => c.tema === 'patrio') && !ve('2027-06-20T12:00').conflictos.length);
check('Día del Padre 2027 = 20/06 (tercer domingo)', enesimoDomingo(2027, 6, 3) === '2027-06-20');
check('15/07/2027: Invierno', tema('2027-07-15T12:00').startsWith('invierno'));
check('21/09/2027: Primavera', tema('2027-09-21T12:00') === 'primavera');
check('17/10/2027: Día de la Madre', tema('2027-10-17T12:00') === 'diamadre' && enesimoDomingo(2027, 10, 3) === '2027-10-17');
check('29/02/2028 (bisiesto): existe y cae en Carnaval (Pascua 16/04/2028)', tema('2028-02-29T12:00') === 'carnaval' && carnaval(2028).join() === '2028-02-28,2028-02-29' && tema('2028-03-01T00:00') === 'rutina');
check('28/02/2027 (común): Verano', tema('2027-02-28T12:00') === 'verano' && tema('2027-03-01T00:00') === 'rutina');
check('21/12 el verano no reemplaza a Navidad', tema('2026-12-21T12:00') === 'navidad:intensa');

console.log('\n=== Próximo cambio ===');
const pc = proximoCambio(cfg, '2026-12-16T12:00');
check('desde el 16/12: próximo cambio el 21/12 00:00 (Navidad · últimos días)', pc.instante === '2026-12-21T00:00', pc && pc.instante);
const pc2 = proximoCambio(cfg, '2026-12-27T12:00');
check('desde el 27/12: próximo cambio 01/01/2027 00:00 a Verano', pc2.instante === '2027-01-01T00:00' && pc2.resultado.principal.tema === 'verano');
check('fin inclusivo: 26/12 00:00 → «25/12/2026 inclusive»', finInclusivo('2026-12-26T00:00') === '25/12/2026 inclusive');

console.log('\n=== Control manual ===');
const mant = configEfectiva({ ajustes: { mantener: { tema: 'navidad', etapa: 'nochebuena', nombre: 'Navidad', hasta: '2026-12-29T00:00' } } });
check('mantener Navidad hasta el 28 inclusive: 26, 27 y 28 siguen en Navidad', ['2026-12-26T00:00', '2026-12-27T12:00', '2026-12-28T23:59'].every((i) => tema(i, mant) === 'navidad:nochebuena'));
check('29/12 00:00: Fin de Año', tema('2026-12-29T00:00', mant) === 'finanio');
check('01/01/2027: Verano', tema('2027-01-01T00:00', mant) === 'verano');
check('el año siguiente no cambia: 26/12/2027 es Fin de Año', tema('2027-12-26T00:00', mant) === 'finanio');
check('próximo cambio con «mantener»: 29/12 00:00', proximoCambio(mant, '2026-12-26T10:00').instante === '2026-12-29T00:00');
const man = configEfectiva({ ajustes: { modo: 'manual', manual: { tema: 'primavera', hasta: '2026-12-20T00:00' } } });
check('manual vencido no vuelve: después del fin se recalcula', tema('2026-12-19T12:00', man) === 'primavera' && tema('2026-12-20T00:00', man) === 'navidad:completa');
check('modo original: sin decoración', tema('2026-12-16T12:00', configEfectiva({ ajustes: { modo: 'original' } })) === 'original');
check('emergencia gana a todo (incluso manual)', tema('2026-12-16T12:00', configEfectiva({ ajustes: { emergencia: true, modo: 'manual', manual: { tema: 'navidad' } } })) === 'original');
const exc = configEfectiva({ eventos: { 'fin-anio': { excepciones: { 2026: { desde: '2026-12-28' } } }, 'nav-nochebuena': { excepciones: { 2026: { hasta: '2026-12-27' } } } } });
check('solo este año: Navidad hasta el 27 y Fin de Año desde el 28', tema('2026-12-27T12:00', exc) === 'navidad:nochebuena' && tema('2026-12-28T00:00', exc) === 'finanio' && tema('2027-12-26T12:00', exc) === 'finanio');
const sinAno = configEfectiva({ eventos: { 'fin-anio': { excepciones: { 2026: { omitir: true } } } } });
check('finalizar una campaña este año: vuelve la estación', tema('2026-12-27T12:00', sinAno) === 'verano');

console.log('\n=== Conflictos y fechas sin confirmar ===');
const conf = configEfectiva({ eventos: { 'san-valentin': { regla: { tipo: 'fija', desde: '02-08', hasta: '02-14' }, prioridad: 590 } } });
check('dos temáticas con igual prioridad el mismo día: se avisa', ve('2027-02-08T12:00', conf).conflictos.length === 1 && avisos(conf, '2027-01-20T12:00').some((a) => a.tipo === 'err'));
check('vacaciones de invierno sin fechas: aviso y no se activa', avisos(cfg, '2027-06-01T12:00').some((a) => /Vacaciones de invierno/.test(a.texto)) && !ve('2027-07-15T12:00').complementos.some((c) => c.tema === 'vacinvierno'));
const vac = configEfectiva({ eventos: { 'vac-invierno': { regla: { tipo: 'fechas', porAnio: { 2027: { desde: '2027-07-12', hasta: '2027-07-23' } } } } } });
check('con fechas cargadas: se activa', ve('2027-07-15T12:00', vac).complementos.some((c) => c.tema === 'vacinvierno'));
check('campañas comerciales apagadas por defecto', !simular(cfg, '2027-01-01', 365).some((d) => d.tema === 'comercial'));

console.log('\n=== Hora argentina ===');
check('03:00 UTC del 26/12 = 00:00 del 26/12 en Argentina', instanteDesdeMs(Date.UTC(2026, 11, 26, 3, 0)) === '2026-12-26T00:00');
check('ida y vuelta de instantes', instanteDesdeMs(msDesdeInstante('2027-02-29T10:00'.replace('2027-02-29', '2028-02-29'))) === '2028-02-29T10:00');

console.log('\n=== 5 años simulados ===');
const sim = simular(cfg, '2026-12-01', 365 * 5 + 2);
check('ningún día sin temática (salvo fechas sobrias)', sim.every((d) => d.tema !== 'original'), sim.find((d) => d.tema === 'original'));
check('sin conflictos en el calendario predeterminado', sim.every((d) => !d.conflictos.length), sim.find((d) => d.conflictos.length));
check('cada diciembre tiene Navidad y Fin de Año', [2026, 2027, 2028, 2029, 2030].every((y) => sim.find((d) => d.fecha === y + '-12-16').tema === 'navidad' && sim.find((d) => d.fecha === y + '-12-30').tema === 'finanio'));
check('cada 1/1 es Verano', [2027, 2028, 2029, 2030, 2031].every((y) => sim.find((d) => d.fecha === y + '-01-01').tema === 'verano'));
check('Pascuas cae en su domingo cada año', [2027, 2028, 2029, 2030, 2031].every((y) => sim.find((d) => d.fecha === pascua(y)).tema === 'pascuas'));
check('determinista: misma fecha, mismo resultado', claveResultado(ve('2027-05-25T12:00')) === claveResultado(ve('2027-05-25T12:00')));

console.log(fails ? `\nFALLAS: ${fails}` : '\nTODAS LAS PRUEBAS DE TEMPORADAS OK');
process.exit(fails ? 1 : 0);
