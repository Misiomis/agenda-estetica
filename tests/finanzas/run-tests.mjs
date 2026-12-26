// Pruebas del módulo Gastos y balance (js/finanzas.js) — solo datos ficticios.
// node tests/finanzas/run-tests.mjs
import * as F from '../../js/finanzas.js';
import { construirReversion } from '../../js/pagos-cuentas.js';
import { indexarPacientes, filasReencuentro } from '../../js/continuidad.js';

let ok = 0, mal = 0;
const igual = (nombre, real, esperado) => {
  const a = JSON.stringify(real), b = JSON.stringify(esperado);
  if (a === b) { ok++; } else { mal++; console.log(`✗ ${nombre}\n    esperado ${b}\n    obtenido ${a}`); }
};
const si = (nombre, cond) => igual(nombre, !!cond, true);
const grupo = (t) => console.log('— ' + t);
const reserva = (id, pac, fecha, extra = {}) => ({ id, pacienteId: pac, fecha, hora: '10:00', realizada: true, activa: true, servicio: 'Limpieza facial', box: 'Box 1', profesional: 'Prof. Ficticia', duracionMin: 60, ...extra });

// ── 1. Cobro que cruza el año y gasto pendiente ───────────────────────────
grupo('1. Cobro que cruza el año y gasto pendiente');
{
  const D = {
    hoy: '2027-03-31',
    acuerdos: [{ id: 'A1', pacienteId: 'P1', concepto: 'Plan 2 sesiones', modalidad: 'total', categoria: 'tratamiento', sesionesFaciales: 2, fechaInicio: '2026-12-01', cargos: [{ id: 'c1', tipo: 'total', monto: 120000 }] }],
    movimientos: [{ id: 'M1', tipo: 'cobro', pacienteId: 'P1', fechaCobro: '2026-12-02', dinero: 120000, medios: { efectivo: 0, transferencia: 120000, otro: 0 }, aplicaciones: [{ acuerdoId: 'A1', cargoId: 'c1', monto: 120000 }], aCredito: 0 }],
    reservas: [reserva('R1', 'P1', '2026-12-10'), reserva('R2', 'P1', '2027-01-12')],
    gastos: [
      { id: 'G1', tipo: 'variable', fecha: '2026-12-10', categoria: 'insumos', concepto: 'Insumos diciembre', importe: 18000, directo: true, vinculo: { servicio: 'Limpieza facial' } },
      { id: 'G2', tipo: 'variable', fecha: '2027-01-12', categoria: 'insumos', concepto: 'Insumos enero', importe: 24000, directo: true, vinculo: { servicio: 'Limpieza facial' }, proveedorNombre: 'Proveedor Ficticio' },
    ],
    pagosGasto: [{ id: 'PG1', gastoId: 'G1', fecha: '2026-12-10', monto: 18000, cuenta: 'banco' }, { id: 'PG2', gastoId: 'G2', fecha: '2027-02-05', monto: 24000, cuenta: 'banco' }],
  };
  const L = F.libro(D);
  const dic = F.balanceMes(L, '2026-12'), ene = F.balanceMes(L, '2027-01'), feb = F.balanceMes(L, '2027-02');
  igual('dic ingreso de caja', dic.caja.cobros, 120000);
  igual('dic ingreso realizado', dic.ingresos.total, 60000);
  igual('dic costo directo', dic.costosVariables, 18000);
  igual('dic margen', dic.contribucion, 42000);
  igual('dic anticipo pendiente', dic.saldosCierre.anticipos, 60000);
  igual('dic variación de caja', dic.caja.variacion, 102000);
  igual('dic puente sin diferencia', dic.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('ene cobros nuevos', ene.caja.cobros, 0);
  igual('ene ingreso realizado', ene.ingresos.total, 60000);
  igual('ene costo directo', ene.costosVariables, 24000);
  igual('ene margen', ene.contribucion, 36000);
  igual('ene deuda proveedor', ene.saldosCierre.deudaProveedores, 24000);
  igual('ene variación de caja', ene.caja.variacion, 0);
  igual('ene anticipo ya aplicado', ene.saldosCierre.anticipos, 0);
  igual('ene puente sin diferencia', ene.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('feb ingreso', feb.ingresos.total, 0);
  igual('feb costo nuevo', feb.costosVariables, 0);
  igual('feb pago proveedor', feb.caja.pagosGastos, -24000);
  igual('feb deuda', feb.saldosCierre.deudaProveedores, 0);
  igual('feb variación de caja', feb.caja.variacion, -24000);
  igual('margen dic', dic.margenPct, 70);
  igual('margen ene', ene.margenPct, 60);
  const pq = F.porQueCambio(dic, ene, { etiquetaA: 'diciembre', etiquetaB: 'enero' });
  si('explica caída de margen 70 → 60', pq.resumen.some((t) => t.includes('70 %') && t.includes('60 %') && t.includes('6.000')));
  si('explicación por insumos +$6.000', pq.items.some((x) => x.tipo === 'costo' && x.monto === -6000 && /insumos/i.test(x.txt)));
  si('explicación cuadra', pq.cuadra);
  const tri = F.balance(L, '2026-12-01', '2027-02-28');
  igual('resultado acumulado tres meses', tri.resultado, 78000);
  igual('acumulado = suma de meses', dic.resultado + ene.resultado + feb.resultado, 78000);
  igual('año 2026 + año 2027 sin duplicar', F.balanceAnual(L, 2026).total.resultado + F.balanceAnual(L, 2027).total.resultado, 78000);
  igual('caja acumulada = cobros − pagos', tri.caja.variacion, 120000 - 18000 - 24000);
  si('cada importe abre su origen', [...dic.ingresos.items, ...dic.directos.items].every((x) => x.origen && x.origen.col && x.origen.id));
}

// ── 2. Cobro con comisión ─────────────────────────────────────────────────
grupo('2. Cobro con comisión');
{
  const base = (fechaAcr) => ({
    hoy: '2027-03-31',
    acuerdos: [{ id: 'A2', pacienteId: 'P2', modalidad: 'sesion', categoria: 'tratamiento', cargos: [{ id: 's1', tipo: 'sesion', vence: '2027-01-20', monto: 50000 }] }],
    movimientos: [{ id: 'M2', tipo: 'cobro', pacienteId: 'P2', fechaCobro: '2027-01-20', dinero: 50000, medios: { efectivo: 0, transferencia: 0, otro: 50000 }, aplicaciones: [{ acuerdoId: 'A2', cargoId: 's1', monto: 50000 }] }],
    reservas: [reserva('R3', 'P2', '2027-01-20')],
    acreditaciones: { M2: { medio: 'mercadopago', bruto: 50000, comision: 2000, fechaAcreditacion: fechaAcr, cuenta: 'banco' } },
  });
  const L = F.libro(base('2027-01-21'));
  const b = F.balanceMes(L, '2027-01');
  igual('ingreso bruto', b.ingresos.total, 50000);
  igual('comisión como costo del medio de pago', b.comisiones.total, 2000);
  igual('entrada bancaria neta', b.caja.variacion, 48000);
  igual('saldo banco', b.saldosCierre.cuentas.find((c) => c.id === 'banco').saldo, 48000);
  igual('margen antes de otros costos', b.contribucion, 48000);
  // Re-importar / conciliar otra vez: mismo movimiento y misma acreditación
  const D2 = base('2027-01-21'); D2.movimientos = [...D2.movimientos, { ...D2.movimientos[0] }];
  const b2 = F.balanceMes(F.libro(D2), '2027-01');
  igual('reimportar no duplica caja', b2.caja.variacion, 48000);
  igual('reimportar no duplica comisión', b2.comisiones.total, 2000);
  // Se acredita el mes siguiente
  const L3 = F.libro(base('2027-02-03'));
  const ene = F.balanceMes(L3, '2027-01'), feb = F.balanceMes(L3, '2027-02');
  igual('pendiente de acreditación al cierre', ene.saldosCierre.pendienteAcreditacion, 48000);
  igual('caja de enero sin acreditar', ene.caja.variacion, 0);
  igual('resultado de enero igual', ene.contribucion, 48000);
  igual('enero cuadra caja vs resultado', ene.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('febrero acredita 48.000', feb.caja.variacion, 48000);
  igual('febrero sin pendiente', feb.saldosCierre.pendienteAcreditacion, 0);
  igual('febrero sin ingreso nuevo', feb.ingresos.total, 0);
}

// ── 3. Compra en cantidad, consumo parcial y merma ───────────────────────
grupo('3. Compra en cantidad, consumo parcial y merma');
{
  const gastos = [{ id: 'G3', tipo: 'compra_stock', fecha: '2027-01-05', categoria: 'insumos', concepto: 'Ampollas × 10', importe: 10000, cantidad: 10, costoUnitario: 1000, stock: { itemId: 'AMP', cantidad: 10 } }];
  igual('valida compra', F.validarGasto(gastos[0]), null);
  let movs = F.movimientosStock(gastos, []);
  const c1 = F.costoConsumo(movs, 'AMP', '2027-01-10', 3);
  igual('costo del consumo', c1.costoTotal, 3000);
  const consumos = [{ id: 'S1', tipo: 'consumo', itemId: 'AMP', fecha: '2027-01-10', cantidad: 3, costoTotal: c1.costoTotal, destino: { servicio: 'Limpieza facial' } }];
  movs = F.movimientosStock(gastos, consumos);
  const c2 = F.costoConsumo(movs, 'AMP', '2027-01-20', 1);
  consumos.push({ id: 'S2', tipo: 'merma', itemId: 'AMP', fecha: '2027-01-20', cantidad: 1, costoTotal: c2.costoTotal, motivo: 'Vencida' });
  const D = { hoy: '2027-03-31', gastos, consumos, insumos: [{ id: 'AMP', nombre: 'Ampolla ficticia', unidad: 'u' }], pagosGasto: [{ id: 'PG3', gastoId: 'G3', fecha: '2027-01-05', monto: 10000, cuenta: 'caja' }] };
  let L = F.libro(D);
  const b = F.balanceMes(L, '2027-01');
  igual('sale de caja', b.caja.variacion, -10000);
  igual('al tratamiento', b.directos.total, 3000);
  igual('a merma', b.mermas.total, 1000);
  const st = b.saldosCierre.stock.find((x) => x.itemId === 'AMP');
  igual('quedan 6 unidades', st.cantidad, 6);
  igual('valen 6.000', st.valor, 6000);
  igual('el resultado baja 4.000', b.resultado, -4000);
  igual('puente cuadra', b.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('no alcanza el stock', !!F.costoConsumo(F.movimientosStock(gastos, consumos), 'AMP', '2027-01-25', 7).error, true);
  // Compra posterior a otro precio
  D.gastos = [...gastos, { id: 'G4', tipo: 'compra_stock', fecha: '2027-02-02', categoria: 'insumos', concepto: 'Ampollas × 5', importe: 7500, stock: { itemId: 'AMP', cantidad: 5 } }];
  L = F.libro(D);
  const b2 = F.balanceMes(L, '2027-01');
  igual('enero cerrado no cambia (resultado)', b2.resultado, -4000);
  igual('enero cerrado no cambia (stock)', b2.saldosCierre.stockValor, 6000);
  igual('diferencias con el cierre: ninguna', F.diferenciasConCierre(F.instantaneaCierre(b), b2).length, 0);
  const movs2 = F.movimientosStock(D.gastos, consumos);
  igual('nuevo costo promedio', F.costoConsumo(movs2, 'AMP', '2027-02-10', 2).costoTotal, Math.round((13500 / 11) * 2));
}

// ── 4. Una factura con dos destinos y dos pagos ───────────────────────────
grupo('4. Una factura con dos destinos y dos pagos');
{
  const g = { id: 'G5', tipo: 'fijo', fecha: '2027-01-08', categoria: 'servicios', concepto: 'Factura ficticia', importe: 100000, distribucion: [{ area: 'Tratamientos faciales', pct: 60 }, { area: 'Depilación', pct: 40 }], recurrencia: { cadaMeses: 1 } };
  igual('valida 60/40', F.validarGasto(g), null);
  si('rechaza 110 %', /110/.test(F.validarGasto({ ...g, distribucion: [{ area: 'A', pct: 70 }, { area: 'B', pct: 40 }] }) || ''));
  const pagos = [{ id: 'PG5', gastoId: 'G5', fecha: '2027-01-08', monto: 30000, cuenta: 'banco' }];
  igual('pago parcial válido', F.validarPagoGasto({ id: 'PG6', gastoId: 'G5', fecha: '2027-02-08', monto: 70000, cuenta: 'banco' }, g, pagos), null);
  si('no deja pagar de más', !!F.validarPagoGasto({ id: 'PGx', gastoId: 'G5', fecha: '2027-02-08', monto: 70001, cuenta: 'banco' }, g, pagos));
  pagos.push({ id: 'PG6', gastoId: 'G5', fecha: '2027-02-08', monto: 70000, cuenta: 'banco' });
  const L = F.libro({ hoy: '2027-03-31', gastos: [{ ...g, recurrencia: null }], pagosGasto: pagos });
  const ene = F.balanceMes(L, '2027-01'), feb = F.balanceMes(L, '2027-02');
  igual('gasto área 1', ene.estructura.items.find((x) => x.area === 'Tratamientos faciales').monto, 60000);
  igual('gasto área 2', ene.estructura.items.find((x) => x.area === 'Depilación').monto, 40000);
  igual('salida primer mes', ene.caja.variacion, -30000);
  igual('deuda primer mes', ene.saldosCierre.deudaProveedores, 70000);
  igual('segundo mes sin gasto', feb.estructura.total, 0);
  igual('segundo mes salida', feb.caja.variacion, -70000);
  igual('deuda cancelada', feb.saldosCierre.deudaProveedores, 0);
  // Recurrencia sin duplicar
  const r1 = F.generarRecurrencias([g], '2027-03');
  igual('genera feb y mar', r1.map((x) => x.id), ['G5__2027-02', 'G5__2027-03']);
  igual('no regenera lo que ya existe', F.generarRecurrencias([g, ...r1], '2027-03').length, 0);
  igual('respeta una carga manual del mes', F.generarRecurrencias([g, { id: 'manual', fecha: '2027-02-10', recurrencia: { origenId: 'G5' }, importe: 1 }], '2027-02').length, 0);
  igual('reparto exacto con decimales', F.distribuir(100, [{ area: 'a', pct: 33.33 }, { area: 'b', pct: 33.33 }, { area: 'c', pct: 33.34 }]).reduce((t, x) => t + x.monto, 0), 100);
}

// ── 5. Conciliación y trazabilidad ────────────────────────────────────────
grupo('5. Conciliación y trazabilidad');
{
  const D = { hoy: '2027-03-31', cuentas: [{ id: 'caja', nombre: 'Caja', tipo: 'efectivo', saldoInicial: 50000, fechaSaldoInicial: '2027-01-01' }, { id: 'banco', nombre: 'Banco', tipo: 'banco' }],
    transferencias: [{ id: 'T1', fecha: '2027-01-15', desde: 'caja', hacia: 'banco', monto: 20000 }] };
  igual('valida transferencia', F.validarTransferencia(D.transferencias[0]), null);
  si('rechaza misma cuenta', !!F.validarTransferencia({ fecha: '2027-01-15', desde: 'caja', hacia: 'caja', monto: 1 }));
  const L = F.libro(D);
  const b = F.balanceMes(L, '2027-01');
  igual('caja consolidada sin cambio', b.caja.variacion, 0);
  igual('resultado cero', b.resultado, 0);
  igual('caja física baja 20.000', b.saldosCierre.cuentas.find((c) => c.id === 'caja').saldo, 30000);
  igual('banco sube 20.000', b.saldosCierre.cuentas.find((c) => c.id === 'banco').saldo, 20000);
  const a = F.arqueo(L, { cuenta: 'caja', fecha: '2027-01-31', contado: 28500, explicaciones: [{ motivo: 'Vuelto mal dado', monto: -1000 }] });
  igual('arqueo esperado', a.esperado, 30000);
  igual('arqueo diferencia', a.diferencia, -1500);
  igual('pendiente de explicar', a.pendiente, -500);
  const cierres = { '2027-01': { estado: 'cerrado' } };
  si('bloquea corrección de período cerrado', !!F.validarCambioEnPeriodo({ antes: { fecha: '2027-01-10' }, despues: { fecha: '2027-01-10' }, cierres }));
  si('bloquea mover algo hacia un período cerrado', !!F.validarCambioEnPeriodo({ antes: { fecha: '2027-02-10' }, despues: { fecha: '2027-01-10' }, cierres }));
  igual('permite período abierto', F.validarCambioEnPeriodo({ antes: null, despues: { fecha: '2027-02-10' }, cierres }), null);
  igual('reabierto permite', F.validarCambioEnPeriodo({ despues: { fecha: '2027-01-10' }, cierres: { '2027-01': { estado: 'reabierto' } } }), null);
  // Doble clic: la misma operación (mismo id) dos veces
  const L2 = F.libro({ ...D, transferencias: [D.transferencias[0], { ...D.transferencias[0] }] });
  igual('doble clic no duplica', F.balanceMes(L2, '2027-01').saldosCierre.cuentas.find((c) => c.id === 'banco').saldo, 20000);
  const dif = F.diferencias({ importe: 100, concepto: 'x', actualizadoEn: 1 }, { importe: 120, concepto: 'x', actualizadoEn: 2 });
  igual('historial registra solo lo cambiado', dif, [{ campo: 'importe', antes: 100, despues: 120 }]);
  igual('exportación protege nombres', F.abreviarNombre('María Fernanda Ficticia'), 'María F.');
}

// ── 6. Voucher, crédito anterior y pago combinado ─────────────────────────
grupo('6. Voucher, crédito anterior y pago combinado');
{
  const D = {
    hoy: '2027-03-31',
    acuerdos: [{ id: 'A6', pacienteId: 'P6', modalidad: 'sesion', categoria: 'tratamiento', cargos: [{ id: 's1', tipo: 'sesion', vence: '2027-01-15', monto: 120000 }] }],
    movimientos: [
      { id: 'M60', tipo: 'cobro', pacienteId: 'P6', fechaCobro: '2026-11-20', dinero: 20000, medios: { efectivo: 20000, transferencia: 0, otro: 0 }, aplicaciones: [], aCredito: 20000 },
      { id: 'M61', tipo: 'venta_voucher', pacienteId: 'P6', fechaCobro: '2026-12-10', dinero: 100000, medios: { efectivo: 0, transferencia: 100000, otro: 0 }, aplicaciones: [], voucher: { id: 'V1', monto: 100000 } },
      { id: 'M62', tipo: 'cobro', pacienteId: 'P6', fechaCobro: '2027-01-15', dinero: 40000, medios: { efectivo: 15000, transferencia: 25000, otro: 0 }, voucher: { id: 'V1', monto: 60000 }, creditoUsado: 20000, creditoOrigen: [{ op: 'M60', monto: 20000 }], aplicaciones: [{ acuerdoId: 'A6', cargoId: 's1', monto: 120000 }], aCredito: 0 },
    ],
    reservas: [reserva('R6', 'P6', '2027-01-15')],
    gastos: [{ id: 'G6', tipo: 'variable', fecha: '2027-01-15', categoria: 'insumos', concepto: 'Insumos', importe: 36000, directo: true, vinculo: { servicio: 'Limpieza facial' } }],
    pagosGasto: [{ id: 'PG7', gastoId: 'G6', fecha: '2027-01-15', monto: 36000, cuenta: 'caja' }],
  };
  // venta de voucher: el voucher del registro de venta es su emisión, no un canje
  const L = F.libro(D);
  const dic = F.balanceMes(L, '2026-12'), ene = F.balanceMes(L, '2027-01');
  igual('dic entrada 100.000', dic.caja.variacion, 100000);
  igual('dic sin ingreso por la prestación', dic.ingresos.total, 0);
  igual('dic saldo a favor al inicio', dic.saldosInicio.credito, 20000);
  igual('ene realizado (acordado)', ene.ingresos.total, 120000);
  igual('ene pendiente', ene.saldosCierre.porCobrar, 0);
  igual('ene cobros nuevos', ene.caja.cobros, 40000);
  igual('ene una operación', ene.caja.operacionesCobro, 1);
  igual('ene aplicaciones sin dinero', ene.caja.aplicacionesSinDinero, 80000);
  igual('ene cambio neto de caja', ene.caja.variacion, 4000);
  igual('ene contribución', ene.contribucion, 84000);
  igual('ene margen 70 %', ene.margenPct, 70);
  igual('voucher restante', ene.saldosCierre.vouchers, 40000);
  igual('crédito agotado', ene.saldosCierre.credito, 0);
  igual('puente ene cuadra', ene.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('puente dic cuadra', dic.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('año 2027 no recuenta cobros del año anterior', F.balanceAnual(L, 2027).total.caja.cobros, 40000);
  const efectivo = F.cajaPorDia(ene).filas[0];
  igual('pago combinado por medio', [efectivo.efectivo, efectivo.transferencia], [15000, 25000]);
}

// ── 7. Kit facial y anulación ─────────────────────────────────────────────
grupo('7. Kit facial y anulación');
{
  const pedido = { id: 'K1', pacienteId: 'P7', total: 45000, estado: 'pendiente', productos: ['Kit facial ficticio'], pagos: [{ fecha: '2027-01-05', monto: 45000 }] };
  const acuerdo = { id: 'kit_K1', pacienteId: 'P7', modalidad: 'total', categoria: 'kit', kitPedidoId: 'K1', cargos: [{ id: 'total', tipo: 'total', monto: 45000 }] };
  const mov = { id: 'kitpago_K1_0', tipo: 'cobro', pacienteId: 'P7', fechaCobro: '2027-01-05', dinero: 45000, medios: { efectivo: 0, transferencia: 0, otro: 45000 }, medioDesconocido: true, categoria: 'kit', kitPedidoId: 'K1', aplicaciones: [{ acuerdoId: 'kit_K1', cargoId: 'total', monto: 45000 }] };
  // Sin sincronizar todavía en Pagos: se toma del pedido
  const b0 = F.balanceMes(F.libro({ hoy: '2027-03-31', pedidosKit: [pedido] }), '2027-01');
  igual('cobro del kit visible aunque Pagos no sincronizó', b0.caja.variacion, 45000);
  igual('antes de entregar es anticipo', b0.saldosCierre.anticipos, 45000);
  // Sincronizado (y vinculado dos veces)
  const D = { hoy: '2027-03-31', pedidosKit: [pedido], acuerdos: [acuerdo], movimientos: [mov, { ...mov }] };
  let b = F.balanceMes(F.libro(D), '2027-01');
  igual('importar dos veces deja caja +45.000', b.caja.variacion, 45000);
  igual('anticipo 45.000', b.saldosCierre.anticipos, 45000);
  igual('sin ingreso antes de la entrega', b.ingresos.total, 0);
  // Entrega en febrero con un único consumo de stock
  const entregado = { ...pedido, estado: 'entregado', entregadoFecha: '2027-02-02' };
  const gastos = [{ id: 'G7', tipo: 'compra_stock', fecha: '2027-01-02', categoria: 'insumos', concepto: 'Productos kit', importe: 18000, stock: { itemId: 'KITF', cantidad: 1 } }];
  const consumoKit = { id: 'kit_K1', tipo: 'consumo', itemId: 'KITF', fecha: '2027-02-02', cantidad: 1, costoTotal: 18000, destino: { kitPedidoId: 'K1' } };
  const D2 = { ...D, pedidosKit: [entregado], gastos, consumos: [consumoKit, { ...consumoKit }], insumos: [{ id: 'KITF', nombre: 'Kit facial ficticio' }], pagosGasto: [{ id: 'PG8', gastoId: 'G7', fecha: '2027-01-02', monto: 18000, cuenta: 'caja' }] };
  const feb = F.balanceMes(F.libro(D2), '2027-02');
  igual('contribución al entregar', feb.contribucion, 27000);
  igual('un solo consumo de stock', feb.directos.items.length, 1);
  igual('cero cobros nuevos', feb.caja.cobros, 0);
  igual('anticipo aplicado', feb.saldosCierre.anticipos, 0);
  igual('kit: rentabilidad por línea', F.rentabilidad(feb, 'linea')[0].contribucion, 27000);
  // Anulación antes de entregar con devolución total y comprobante de reversión
  const rev = construirReversion(mov, { id: 'rev_kitpago_K1_0', motivo: 'Cancelación ficticia', operador: 'prueba', fecha: '2027-01-20' });
  const D3 = { hoy: '2027-03-31', pedidosKit: [{ ...pedido, estado: 'cancelado' }], acuerdos: [{ ...acuerdo, estado: 'anulado' }], movimientos: [mov, rev] };
  const L3 = F.libro(D3);
  const b3 = F.balanceMes(L3, '2027-01');
  igual('anulación: caja neta cero', b3.caja.variacion, 0);
  igual('anulación: sin ingreso', b3.ingresos.total, 0);
  igual('anulación: sin anticipo', b3.saldosCierre.anticipos, 0);
  si('comprobante de reversión visible', b3.caja.items.some((x) => x.movimientoId === 'rev_kitpago_K1_0' && x.monto === -45000));
}

// ── 8. Continuidad y reencuentro ──────────────────────────────────────────
grupo('8. Continuidad y reencuentro');
{
  const hoy = '2027-06-30';
  const r = (i, f) => ({ id: 'C' + i, fecha: f, hora: '10:00', clave: 'dni:00000008', nombre: 'Paciente Ficticia', servicio: 'Limpieza facial' });
  const previas = ['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'].map((f, i) => r(i, f));
  const op = { claveDe: (x) => x.clave, nombreDe: (x) => x.nombre, esActiva: () => true, noCuenta: () => false, yaPaso: (x) => x.fecha < hoy };
  const contacto = Date.parse('2027-01-10T12:00:00-03:00');
  const filas = (extra) => filasReencuentro({ pacientes: [{ clave: 'dni:00000008', nombre: 'Paciente Ficticia' }], idx: indexarPacientes([...previas, ...extra], op), docsRec: new Map([['dni:00000008', { contactadoEn: contacto, estado: 'contactado' }]]), prefs: new Map(), excluidos: new Set(), hoy, ahoraMs: 0, config: {}, numeroWA: () => '', tratamientoDe: () => '' });
  const sin = filas([]);
  si('aparece en Reencuentro y es frecuente', sin.length === 1 && sin[0].frecuente);
  // Confirmar continuidad y reservar sin sesión ni pago: nada económico
  const L0 = F.libro({ hoy, reservas: [{ id: 'RF', pacienteId: 'P8', fecha: '2027-07-10', realizada: false, activa: true }] });
  const b0 = F.balance(L0, '2027-01-01', '2027-12-31');
  igual('reserva sin sesión ni pago: sin ingreso, costo ni caja', [b0.ingresos.total, b0.costosVariables, b0.caja.variacion], [0, 0, 0]);
  igual('a los 40 días: recuperado', filas([r(9, '2027-02-19')])[0].estado, 'recuperado');
  igual('a los 91 días: fuera de recuperación', filas([r(9, '2027-04-11')])[0].estado === 'recuperado', false);
  const L91 = F.libro({ hoy, acuerdos: [{ id: 'A8', pacienteId: 'P8', modalidad: 'sesion', cargos: [{ id: 's', tipo: 'sesion', vence: '2027-04-11', monto: 30000 }] }], reservas: [reserva('R8', 'P8', '2027-04-11')] });
  igual('a los 91 días sí genera actividad económica', F.balanceMes(L91, '2027-04').ingresos.total, 30000);
}

// ── 9. Medios y conceptos ─────────────────────────────────────────────────
grupo('9. Medios y conceptos');
{
  const movs = [
    { id: 'M91', tipo: 'cobro', fechaCobro: '2027-01-10', dinero: 20000, medios: { efectivo: 0, transferencia: 0, otro: 20000 }, categoria: 'maquillaje', aplicaciones: [] },
    { id: 'M92', tipo: 'cobro', fechaCobro: '2027-01-10', dinero: 10000, medios: { efectivo: 0, transferencia: 0, otro: 10000 }, medioDesconocido: true, categoria: 'maquillaje', aplicaciones: [] },
  ];
  let b = F.balanceMes(F.libro({ hoy: '2027-03-31', movimientos: movs }), '2027-01');
  let d = F.cajaPorDia(b);
  igual('neto por día', d.total.neto, 30000);
  igual('neto por concepto', F.cajaPorConcepto(b).reduce((t, x) => t + x.neto, 0), 30000);
  igual('detalle separado', [d.total.otro, d.total.sinConsignar], [20000, 10000]);
  igual('filtro «Medio sin consignar»', F.cajaPorDia(b, { medio: 'sin_consignar' }).total.neto, 10000);
  igual('filtro «Otros medios»', F.cajaPorDia(b, { medio: 'otro' }).total.neto, 20000);
  movs.push({ id: 'M93', tipo: 'cobro', fechaCobro: '2027-01-12', dinero: -5000, medios: { efectivo: 0, transferencia: 0, otro: -5000 }, categoria: 'maquillaje', aplicaciones: [], aCredito: 0, motivo: 'Devolución parcial documentada' });
  b = F.balanceMes(F.libro({ hoy: '2027-03-31', movimientos: movs }), '2027-01');
  d = F.cajaPorDia(b);
  igual('con devolución: neto por día', d.total.neto, 25000);
  igual('con devolución: neto por concepto', F.cajaPorConcepto(b).reduce((t, x) => t + x.neto, 0), 25000);
  igual('devolución separada', d.total.devoluciones, -5000);
  igual('caja consolidada', b.caja.variacion, 25000);
}

// ── 10. Más actividad y menor contribución ───────────────────────────────
grupo('10. Más actividad y menor contribución');
{
  const acuerdos = [], reservas = [], consumos = [], gastos = [];
  const mes = (ym, n, costo) => {
    for (let i = 1; i <= n; i++) {
      const f = `${ym}-${String(i + 1).padStart(2, '0')}`, pac = `P10_${ym}_${i}`;
      acuerdos.push({ id: `A_${ym}_${i}`, pacienteId: pac, modalidad: 'sesion', categoria: 'tratamiento', cargos: [{ id: 's', tipo: 'sesion', vence: f, monto: 30000 }] });
      reservas.push(reserva(`R_${ym}_${i}`, pac, f, { servicio: 'Masaje ficticio' }));
      consumos.push({ id: `S_${ym}_${i}`, tipo: 'consumo', itemId: 'X', fecha: f, cantidad: 1, costoTotal: costo, destino: { reservaId: `R_${ym}_${i}` } });
    }
  };
  mes('2027-03', 10, 10000); mes('2027-04', 12, 14000);
  gastos.push({ id: 'GX', tipo: 'compra_stock', fecha: '2027-03-01', categoria: 'insumos', concepto: 'Insumo', importe: 268000, stock: { itemId: 'X', cantidad: 22 } });
  const L = F.libro({ hoy: '2027-06-30', acuerdos, reservas, consumos, gastos, insumos: [{ id: 'X', nombre: 'Insumo ficticio' }] });
  const a = F.balanceMes(L, '2027-03'), b = F.balanceMes(L, '2027-04');
  igual('ingreso 300.000 → 360.000', [a.ingresos.total, b.ingresos.total], [300000, 360000]);
  igual('contribución 200.000 → 192.000', [a.contribucion, b.contribucion], [200000, 192000]);
  const pq = F.porQueCambio(a, b);
  igual('diferencia −8.000', pq.delta, -8000);
  igual('volumen +40.000', pq.items.find((x) => x.tipo === 'volumen').monto, 40000);
  igual('costo −48.000', pq.items.find((x) => x.tipo === 'costo').monto, -48000);
  si('sin efecto precio', !pq.items.some((x) => x.tipo === 'precio'));
  si('cuadra', pq.cuadra);
  const hora = (bb) => F.rentabilidad(bb, 'box').find((x) => x.clave === 'Box 1').porHora;
  igual('contribución por hora de box 20.000 → 16.000', [hora(a), hora(b)], [20000, 16000]);
  igual('rentabilidad por profesional', F.rentabilidad(b, 'profesional')[0].contribucion, 192000);
}

// ── Validaciones y exportación ────────────────────────────────────────────
grupo('Validaciones, filtros y exportación');
{
  const base = { fecha: '2027-01-02', tipo: 'fijo', categoria: 'alquiler', concepto: 'Alquiler ficticio', importe: 300000 };
  igual('gasto válido', F.validarGasto(base), null);
  si('importe con decimales', !!F.validarGasto({ ...base, importe: 10.5 }));
  si('cantidad × unitario distinto', !!F.validarGasto({ ...base, cantidad: 3, costoUnitario: 1000 }));
  si('cuotas que no suman', !!F.validarGasto({ ...base, cuotas: [{ monto: 100000, vence: '2027-01-10' }] }));
  si('inversión sin meses', !!F.validarGasto({ ...base, tipo: 'inversion' }));
  // Inversión amortizada: caja sale entera, resultado se reparte
  const inv = { id: 'I1', fecha: '2027-01-10', tipo: 'inversion', categoria: 'aparatologia', concepto: 'Equipo ficticio', importe: 1200000, inversion: { meses: 12 } };
  const L = F.libro({ hoy: '2027-12-31', gastos: [inv], pagosGasto: [{ id: 'PI', gastoId: 'I1', fecha: '2027-01-10', monto: 1200000, cuenta: 'banco' }] });
  const e = F.balanceMes(L, '2027-01');
  igual('amortización mensual', e.amortizaciones.total, 100000);
  igual('caja del equipo', e.caja.variacion, -1200000);
  igual('valor pendiente de amortizar', e.saldosCierre.inversionesValor, 1100000);
  igual('puente con inversión cuadra', e.puente.find((x) => x.k === 'sinExplicar').monto, 0);
  igual('amortización anual', F.balanceAnual(L, 2027).total.amortizaciones.total, 1200000);
  // Filtros = exportación
  const gs = [{ ...base, id: 'a' }, { ...base, id: 'b', categoria: 'servicios', concepto: 'Luz', importe: 50000, fecha: '2027-01-05', vence: '2027-01-10' }];
  const pg = [{ id: 'x', gastoId: 'b', monto: 20000, fecha: '2027-01-06' }];
  const filas = F.filasGastos(gs, pg, { estado: 'vencido' }, '2027-01-20');
  igual('filtro vencido', filas.map((x) => x.id), ['b']);
  igual('totales de lo filtrado', F.totalesGastos(filas), { importe: 50000, pagado: 20000, pendiente: 30000, cantidad: 1 });
  igual('búsqueda sin acentos', F.filasGastos(gs, pg, { texto: 'ALQUILER' }).length, 1);
  const pres = F.compararPresupuesto(F.balanceMes(F.libro({ gastos: gs }), '2027-01'), { alquiler: 250000 });
  igual('presupuesto excedido', pres.find((x) => x.categoria === 'alquiler').excedido, true);
  const pr = F.proyectar(F.libro({ hoy: '2027-03-31', gastos: gs }), '2027-02', 2);
  igual('proyección usa promedio', pr.meses[0].estructura, 350000);
}

console.log(`\n${ok} correctas, ${mal} con diferencias`);
if (mal) process.exit(1);
