// Pago con tarjeta: crédito/débito, marca, interés opcional y especificación.
// Datos ficticios. node tests/tarjeta-pago/run-tests.mjs
import { parsearPorcentaje, calcularRecargo, normalizarTarjeta, etiquetaTarjeta, textoTarjeta, limpiarNota } from '../../js/tarjeta-pago.js';
import { validarOperacion, estadoCuenta, construirReversion, mensajeConfirmacion, caja } from '../../js/pagos-cuentas.js';

let ok = 0, mal = 0;
const t = (n, c, x) => { if (c) { ok++; console.log('  ✓ ' + n); } else { mal++; console.log('  ✗ ' + n, x === undefined ? '' : JSON.stringify(x)); } };

console.log('Porcentaje');
t('vacío = sin interés', parsearPorcentaje('').ok && parsearPorcentaje('').pct === 0);
t('10 → 10', parsearPorcentaje('10').pct === 10);
t('12,5 % → 12.5', parsearPorcentaje('12,5 %').pct === 12.5);
t('letras → error', !parsearPorcentaje('diez').ok);
t('más de 100 → error', !parsearPorcentaje('150').ok);

console.log('Recargo');
t('10 % de $100.000 = $10.000', calcularRecargo(100000, 10) === 10000);
t('12,5 % de $45.500 al peso = $5.688', calcularRecargo(45500, 12.5) === 5688);
t('a la centena (agenda) = $5.700', calcularRecargo(45500, 12.5, 100) === 5700);
t('sin % = 0', calcularRecargo(100000, 0) === 0);

console.log('Datos de la tarjeta');
t('sin tipo → pide crédito/débito', /crédito o de débito/.test(normalizarTarjeta({ marca: 'visa', basePesos: 1 }).error));
t('sin marca → pide la marca', /marca/.test(normalizarTarjeta({ tipo: 'credito', basePesos: 1 }).error));
const tc = normalizarTarjeta({ tipo: 'credito', marca: 'visa', interes: '10', basePesos: 100000 });
t('crédito Visa 10 %', tc.ok && tc.tarjeta.recargo === 10000 && tc.tarjeta.recargoPct === 10, tc);
t('débito sin interés', normalizarTarjeta({ tipo: 'debito', marca: 'mastercard', interes: '', basePesos: 50000 }).tarjeta.recargo === 0);
t('etiqueta', etiquetaTarjeta({ tipo: 'debito', marca: 'mastercard' }) === 'Tarjeta de débito Mastercard');
t('etiqueta «otra» no se nombra', etiquetaTarjeta({ tipo: 'credito', marca: 'otra' }) === 'Tarjeta de crédito');
t('texto con interés', /Tarjeta de crédito Visa · interés 10 %/.test(textoTarjeta(tc.tarjeta)));
t('especificación: limpia y con tope', limpiarNota('  se le recargó   con tarjeta ') === 'se le recargó con tarjeta' && limpiarNota('x'.repeat(300)).length === 140);

console.log('Cuenta: el interés no paga deuda ni queda a favor');
const acuerdos = [{ id: 'a1', estado: 'vigente', concepto: 'Plan ficticio', cargos: [{ id: 'm1', tipo: 'mes', periodo: '2026-12', monto: 100000, vence: '2026-12-01' }] }];
const st = estadoCuenta({ acuerdos, movimientos: [], hoy: '2026-12-29' });
const op = { id: 'op1', tipo: 'cobro', pacienteId: '90000001', fechaCobro: '2026-12-29', medios: { efectivo: 0, transferencia: 0, otro: 110000 }, dinero: 110000,
  tarjeta: { tipo: 'credito', marca: 'visa', recargoPct: 10, recargo: 10000 }, recargo: 10000, voucher: null, creditoUsado: 0, creditoOrigen: [],
  aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm1', monto: 100000 }], aCredito: 0 };
t('cobro $100.000 + interés $10.000 es válido', validarOperacion(op, st) === null, validarOperacion(op, st));
t('sin declarar el interés no cuadra', validarOperacion({ ...op, recargo: 0 }, st) !== null);
t('el interés no puede salir de efectivo', validarOperacion({ ...op, medios: { efectivo: 110000, transferencia: 0, otro: 0 } }, st) !== null);
t('el interés no puede quedar a favor', validarOperacion({ ...op, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm1', monto: 90000 }], aCredito: 20000 }, st) !== null);
const st2 = estadoCuenta({ acuerdos, movimientos: [op], hoy: '2026-12-29' });
t('la cuota queda cubierta y sin saldo a favor', st2.cargos[0].pendiente === 0 && st2.credito === 0, { p: st2.cargos[0].pendiente, c: st2.credito });
t('caja: entra $110.000 en «tarjeta y otros»', caja([op], {}).total.otro === 110000);
t('mensaje menciona el interés', /incluye \$\s?10\.000 de interés de tarjeta/.test(mensajeConfirmacion(op, st2)), mensajeConfirmacion(op, st2));
const rev = construirReversion(op, { id: 'r1', motivo: 'prueba', operador: 'x', fecha: '2026-12-29' });
t('la anulación espeja el interés y la tarjeta', rev.recargo === -10000 && rev.tarjeta.marca === 'visa' && rev.dinero === -110000);
const st3 = estadoCuenta({ acuerdos, movimientos: [op, rev], hoy: '2026-12-29' });
t('anulado: vuelve a deber $100.000', st3.cargos[0].pendiente === 100000 && st3.credito === 0);
t('cobro sin tarjeta sigue igual que antes', validarOperacion({ ...op, tarjeta: undefined, recargo: undefined, medios: { efectivo: 100000, transferencia: 0, otro: 0 }, dinero: 100000 }, st) === null);

console.log(`\n${'='.repeat(50)}\n${mal ? `FALLARON ${mal} de ${ok + mal}` : `TODAS LAS PRUEBAS DE TARJETA OK (${ok})`}`);
process.exit(mal ? 1 : 0);
