// Precios de depilación + recargo con tarjeta. node tests/precios-depi/run-tests.mjs
import * as PD from '../../js/precios-depi.js';
import { normalizarTarjeta } from '../../js/tarjeta-pago.js';
let ok = 0, mal = 0;
const t = (n, c, x) => { if (c) { ok++; console.log('  ✓ ' + n); } else { mal++; console.log('  ✗ ' + n, x === undefined ? '' : JSON.stringify(x)); } };
const ORIG = { 'mini-e': 20000, 'mediapierna-e': 15000, 'fullm-e': 35000, 'fullbody-e': 60000, 'fullbody-o': 65000, 'piernac-o': 25000 };

console.log('Aumento del 10 %');
t('29 combos con precio', Object.keys(PD.PRECIOS_DEFAULT).length === 29);
t('cada precio vigente = original + 10 %', Object.entries(ORIG).every(([id, p]) => PD.PRECIOS_DEFAULT[id] === Math.round(p * 1.1)), PD.PRECIOS_DEFAULT);
t('Mini $22.000 · Full Body ellos $71.500', PD.PRECIOS_DEFAULT['mini-e'] === 22000 && PD.PRECIOS_DEFAULT['fullbody-o'] === 71500);

console.log('Formato');
t('"$20.000" → 20000', PD.parsePrecio('$20.000') === 20000);
t('"20000" y "$ 20.000,00"', PD.parsePrecio('20000') === 20000 && PD.parsePrecio('$ 20.000,00') === 20000);
t('texto inválido → null', PD.parsePrecio('veinte') === null && PD.parsePrecio('') === null);
t('22000 → "$22.000"', PD.formatPrecio(22000) === '$22.000');

console.log('Tarjeta de crédito');
t('$22.000 + 15 % = $25.300', PD.precioTarjeta(22000, 15) === 25300);
t('$16.500 + 15 % = $19.000 (recargo redondeado a $100)', PD.precioTarjeta(16500, 15) === 19000);
t('coincide con el interés del cobro (agenda y Pagos)', [22000, 16500, 38500, 71500, 25000].every((p) => p + normalizarTarjeta({ tipo: 'credito', marca: 'visa', interes: '15', basePesos: p, redondeo: 100 }).tarjeta.recargo === PD.precioTarjeta(p, 15)));
t('0 % → mismo precio', PD.precioTarjeta(22000, 0) === 22000);
t('recargo editable: 20 % → $26.400', PD.precioTarjeta(22000, 20) === 26400);

console.log('Subir / bajar por porcentaje');
const base = { a: 22000, b: 16500 };
t('+10 % al $100', JSON.stringify(PD.ajustarPorcentaje(base, 10)) === JSON.stringify({ a: 24200, b: 18200 }), PD.ajustarPorcentaje(base, 10));
t('+10 % al $1.000', JSON.stringify(PD.ajustarPorcentaje(base, 10, 1000)) === JSON.stringify({ a: 24000, b: 18000 }));
t('-5 %', PD.ajustarPorcentaje(base, -5).a === 20900);
t('validar %: "12,5" ok, "abc" error, 500 error', PD.validarPct('12,5').pct === 12.5 && !PD.validarPct('abc').ok && !PD.validarPct('500').ok);

console.log('Configuración');
t('default 15 % solo crédito', PD.normalizarConfigPago(null).recargoCreditoPct === 15 && !PD.normalizarConfigPago(null).recargoDebito);
t('leyenda por defecto sin porcentaje', PD.textoLeyenda({ recargoCreditoPct: 18 }) === 'Precio abonando en efectivo o transferencia. Con tarjeta de crédito rige el precio de lista.');
t('leyenda vieja con % se reemplaza', !/%/.test(PD.textoLeyenda({ recargoCreditoPct: 18, leyenda: 'Precio abonando en efectivo o transferencia. Con tarjeta de crédito se suma un {pct} % de recargo.' })));
t('{pct} propio sigue funcionando', PD.textoLeyenda({ recargoCreditoPct: 18, leyenda: 'x {pct}' }) === 'x 18');
t('valor raro → 15', PD.normalizarConfigPago({ recargoCreditoPct: 'x' }).recargoCreditoPct === 15);
t('débito solo si se configura', !PD.llevaRecargo({}, 'debito') && PD.llevaRecargo({ recargoDebito: true }, 'debito') && PD.llevaRecargo({}, 'credito'));

console.log('Precios guardados');
const ef = PD.preciosEfectivos({ 'mini-e': '$30.000', 'braz-e': '', __actualizado: { por: 'x' } });
t('usa lo guardado, y el default si está vacío', ef['mini-e'] === 30000 && ef['braz-e'] === 22000);
t('aTexto mantiene el formato de siempre', PD.aTexto({ 'mini-e': 24200 })['mini-e'] === '$24.200');
t('combos de admin-depi (nombres editados) se respetan', PD.combosVigentes([{ grupo: 'Para ellas', combos: [{ id: 'mini-e', nombre: 'Mini X', detalle: 'd' }] }])[0].combos[0].nombre === 'Mini X');
const lista = PD.textoLista(PD.COMBOS_DEPI, PD.PRECIOS_DEFAULT, null);
t('lista para WhatsApp con los dos precios', /Mini \(Rostro \+ Axilas\): \$22\.000 · con tarjeta de crédito \$25\.300/.test(lista) && /efectivo o transferencia/.test(lista));

console.log(`\n${'='.repeat(50)}\n${mal ? `FALLARON ${mal} de ${ok + mal}` : `TODAS LAS PRUEBAS DE PRECIOS OK (${ok})`}`);
process.exit(mal ? 1 : 0);
