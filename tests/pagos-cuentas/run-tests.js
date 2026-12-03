// node tests/pagos-cuentas/run-tests.js   (datos 100% sintéticos: ningún nombre ni importe real)
import * as P from '../../js/pagos-cuentas.js';

let fails = 0;
const check = (d, c, extra) => { console.log((c ? '  OK  ' : '  FAIL ') + d); if (!c) { fails++; if (extra !== undefined) console.log('       →', JSON.stringify(extra)); } };

// Simulador mínimo de la transacción: mismo criterio que pagos.html
// (lee, valida contra el estado fresco y escribe una sola vez por id).
function cuentaNueva() { return { acuerdos: [], movs: [], vouchers: new Map() }; }
function registrar(c, op, { voucherDisponible = null } = {}) {
  if (c.movs.some((m) => m.id === op.id)) return { yaExistia: true };
  const st = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs, hoy: '2026-12-31' });
  const err = op.revierte ? null : P.validarOperacion(op, st, { voucherDisponible });
  if (err) return { error: err };
  if (op.voucher && op.tipo !== 'venta_voucher') {
    const v = c.vouchers.get(op.voucher.id);
    if (v.saldo - op.voucher.monto < 0) return { error: 'sin saldo' };
    v.saldo -= op.voucher.monto;
  }
  c.movs.push(op);
  return { yaExistia: false };
}
const op = (o) => ({ medios: { efectivo: 0, transferencia: 0, otro: 0 }, dinero: 0, voucher: null, creditoUsado: 0, creditoOrigen: [], aplicaciones: [], aCredito: 0, periodosDeclarados: [], revierte: null, pacienteId: 'p1', ...o });
const acuerdoMensual = (id, desde, hasta, monto) => { const a = { id, pacienteId: 'p1', concepto: 'Plan corporal', modalidad: 'mensual', montoMensual: monto, desde, hasta, estado: 'vigente' }; a.cargos = P.generarCargos(a); return a; };

console.log('\n=== Importes y formato argentino ===');
check('"70.000", "$ 70.000", "70000" y "70.000,00" → 70000 pesos', ['70.000', '$ 70.000', '70000', '70.000,00'].every((t) => P.parsearPesos(t).pesos === 70000));
check('con centavos o texto: error claro', !P.parsearPesos('70.000,50').ok && !P.parsearPesos('abc').ok);
check('formato $ 1.025.000', P.formatearPesos(1025000) === '$ 1.025.000');
check('fecha local dd/mm/aaaa', P.fechaAR('2026-11-28') === '28/11/2026');
check('«2 meses · septiembre y octubre de 2026»', P.textoMeses(['2026-10', '2026-09']) === '2 meses · septiembre y octubre de 2026', P.textoMeses(['2026-10', '2026-09']));

console.log('\n=== Caso 1: noviembre $120.000, cobro combinado $40.000 + $30.000 ===');
{
  const c = cuentaNueva();
  c.acuerdos.push(acuerdoMensual('a1', '2026-11', '2026-11', 120000));
  const o = op({ id: 'op1', tipo: 'cobro', fechaCobro: '2026-11-20', medios: { efectivo: 40000, transferencia: 30000, otro: 0 }, dinero: 70000, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm2026-11', monto: 70000 }] });
  check('se registra una sola operación', !registrar(c, o).error && c.movs.length === 1);
  check('reintento con la misma clave no duplica', registrar(c, { ...o }).yaExistia === true && c.movs.length === 1);
  const st = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('quedan $50.000 y noviembre sigue parcial', st.saldoPendiente === 50000 && st.parciales.includes('2026-11') && !st.mesesAbonados.length);
  const cj = P.caja(c.movs, { desde: '2026-11-20', hasta: '2026-11-20' });
  check('caja: $40.000 en efectivo y $30.000 en transferencia, 1 operación', cj.total.efectivo === 40000 && cj.total.transferencia === 30000 && cj.total.operaciones === 1 && cj.total.neto === 70000);
  check('mensaje: «Registraste $ 70.000. Quedan $ 50.000 de noviembre de 2026.»', P.mensajeConfirmacion(o, st) === 'Registraste $ 70.000. Quedan $ 50.000 de noviembre de 2026.', P.mensajeConfirmacion(o, st));
  check('los medios tienen que sumar el total', P.validarOperacion({ ...o, id: 'x', dinero: 80000 }, P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: [] })) !== null);

  console.log('\n=== Caso 2: voucher de $80.000 vendido ayer, canje de $50.000 hoy ===');
  c.vouchers.set('VC-1', { saldo: 80000, nominal: 80000 });
  c.movs.push(op({ id: 'vv1', tipo: 'venta_voucher', pacienteId: null, fechaCobro: '2026-11-19', medios: { efectivo: 0, transferencia: 80000, otro: 0 }, dinero: 80000, voucher: { id: 'VC-1', monto: 0 } }));
  const canje = op({ id: 'op2', tipo: 'canje', fechaCobro: '2026-11-20', voucher: { id: 'VC-1', monto: 50000 }, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm2026-11', monto: 50000 }] });
  check('canje registrado', !registrar(c, canje, { voucherDisponible: 80000 }).error);
  const st2 = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('noviembre queda cubierto', st2.cubiertos.includes('2026-11') && st2.saldoPendiente === 0);
  check('el voucher conserva $30.000', c.vouchers.get('VC-1').saldo === 30000);
  const ayer = P.caja(c.movs, { desde: '2026-11-19', hasta: '2026-11-19' }), hoy = P.caja(c.movs, { desde: '2026-11-20', hasta: '2026-11-20' });
  check('ayer entraron $80.000; hoy entraron $70.000', ayer.total.neto === 80000 && hoy.total.neto === 70000);
  check('el canje de $50.000 se ve por separado (no suma a caja)', hoy.aplicacionesSinDinero.length === 1 && hoy.aplicacionesSinDinero[0].id === 'op2');
  check('total aplicado se desglosa: dinero $70.000 + voucher $50.000', st2.fuente.dinero === 70000 && st2.fuente.voucher === 50000);

  console.log('\n=== Reversión del canje ===');
  const rev = P.construirReversion(canje, { id: 'rev1', motivo: 'Canje cargado a la paciente equivocada', operador: 'op@x', fecha: '2026-11-21' });
  c.vouchers.get('VC-1').saldo -= rev.voucher.monto; c.movs.push(rev);
  const st3 = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('devuelve $50.000 al voucher', c.vouchers.get('VC-1').saldo === 80000);
  check('reabre $50.000 de deuda en noviembre', st3.saldoPendiente === 50000 && st3.parciales.includes('2026-11'));
  check('el original queda marcado como revertido y se conserva', st3.revertidos.has('op2') && c.movs.some((m) => m.id === 'op2'));
  check('la reversión de un canje no mueve la caja', P.caja(c.movs, { desde: '2026-11-21', hasta: '2026-11-21' }).total.neto === 0);
}

console.log('\n=== Caso 3: dos cuotas mensuales de $100.000 y una entrega de $150.000 ===');
{
  const c = cuentaNueva();
  c.acuerdos.push(acuerdoMensual('a1', '2026-10', '2026-11', 100000));
  const st = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  const rep = P.sugerirReparto(st.cargos, 150000);
  check('reparto sugerido: primero el mes anterior', rep.aplicaciones[0].cargoId === 'm2026-10' && rep.aplicaciones[0].monto === 100000 && rep.aplicaciones[1].monto === 50000 && rep.excedente === 0);
  registrar(c, op({ id: 'e1', tipo: 'cobro', fechaCobro: '2026-11-05', medios: { efectivo: 150000, transferencia: 0, otro: 0 }, dinero: 150000, aplicaciones: rep.aplicaciones }));
  let s = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('octubre completo, noviembre parcial con $50.000 pendientes', s.cubiertos.join() === '2026-10' && s.parciales.join() === '2026-11' && s.saldoPendiente === 50000);
  registrar(c, op({ id: 'e2', tipo: 'cobro', fechaCobro: '2026-11-25', medios: { efectivo: 0, transferencia: 50000, otro: 0 }, dinero: 50000, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm2026-11', monto: 50000 }] }));
  s = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('otra entrega actualiza noviembre una sola vez', s.mesesAbonados.join() === '2026-10,2026-11' && s.saldoPendiente === 0);
  check('no se puede aplicar más que lo pendiente', P.validarOperacion(op({ id: 'e3', dinero: 10, medios: { efectivo: 10, transferencia: 0, otro: 0 }, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm2026-11', monto: 10 }] }), s) !== null);
  const a2 = acuerdoMensual('a2', '2026-10', '2026-10', 20000);
  const conOtro = P.estadoCuenta({ acuerdos: [...c.acuerdos, a2], movimientos: c.movs });
  check('otro plan sin pagar en octubre deja octubre parcial', conOtro.parciales.includes('2026-10') && !conOtro.cubiertos.includes('2026-10'));
  const pagoA2 = op({ id: 'e4', tipo: 'cobro', fechaCobro: '2026-11-26', medios: { efectivo: 20000, transferencia: 0, otro: 0 }, dinero: 20000, aplicaciones: [{ acuerdoId: 'a2', cargoId: 'm2026-10', monto: 20000 }] });
  const ambos = P.estadoCuenta({ acuerdos: [...c.acuerdos, a2], movimientos: [...c.movs, pagoA2] });
  check('octubre pagado en dos planes cuenta una sola vez', ambos.mesesAbonados.join() === '2026-10,2026-11');
}

console.log('\n=== Caso 4: precio nuevo en diciembre y anticipo ===');
{
  const c = cuentaNueva();
  c.acuerdos.push(acuerdoMensual('nov', '2026-11', '2026-11', 120000), acuerdoMensual('dic', '2026-12', '2026-12', 150000));
  const st = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('noviembre conserva $120.000 y diciembre tiene $150.000', st.cargos.find((x) => x.periodo === '2026-11').monto === 120000 && st.cargos.find((x) => x.periodo === '2026-12').monto === 150000);
  // Anticipo que queda a favor (solo dinero puede quedar a favor).
  registrar(c, op({ id: 'ant', tipo: 'cobro', fechaCobro: '2026-11-10', medios: { efectivo: 150000, transferencia: 0, otro: 0 }, dinero: 150000, aCredito: 150000 }));
  let s = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('anticipo queda a favor', s.credito === 150000);
  const origen = P.consumirCredito(c.movs, 150000);
  check('el uso del crédito registra su origen', origen && origen[0].op === 'ant' && origen[0].monto === 150000);
  registrar(c, op({ id: 'uso', tipo: 'cobro', fechaCobro: '2026-12-02', creditoUsado: 150000, creditoOrigen: origen, aplicaciones: [{ acuerdoId: 'dic', cargoId: 'm2026-12', monto: 150000 }] }));
  s = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
  check('diciembre cubierto con el anticipo', s.cubiertos.includes('2026-12') && s.credito === 0 && s.fuente.credito === 150000);
  check('aplicar el anticipo no repite la entrada a caja', P.caja(c.movs, { desde: '2026-12-01', hasta: '2026-12-31' }).total.neto === 0 && P.caja(c.movs, {}).total.neto === 150000);
  check('no se puede usar crédito que ya no existe', P.validarOperacion(op({ id: 'x', creditoUsado: 1, aplicaciones: [{ acuerdoId: 'nov', cargoId: 'm2026-11', monto: 1 }] }), s) !== null);
  check('pago de diciembre que cancela noviembre: caja de diciembre, cuenta de noviembre', (() => {
    registrar(c, op({ id: 'dn', tipo: 'cobro', fechaCobro: '2026-12-03', medios: { efectivo: 120000, transferencia: 0, otro: 0 }, dinero: 120000, aplicaciones: [{ acuerdoId: 'nov', cargoId: 'm2026-11', monto: 120000 }] }));
    const e = P.estadoCuenta({ acuerdos: c.acuerdos, movimientos: c.movs });
    return e.cubiertos.includes('2026-11') && P.caja(c.movs, { desde: '2026-12-01', hasta: '2026-12-31' }).total.neto === 120000;
  })());
}

console.log('\n=== Caso 5: dos operadores sobre el mismo saldo de voucher ===');
{
  const c = cuentaNueva();
  c.acuerdos.push(acuerdoMensual('a1', '2026-11', '2026-12', 100000));
  c.vouchers.set('VC-2', { saldo: 60000, nominal: 60000 });
  const a = registrar(c, op({ id: 'opA', tipo: 'canje', fechaCobro: '2026-11-20', voucher: { id: 'VC-2', monto: 60000 }, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm2026-11', monto: 60000 }] }), { voucherDisponible: 60000 });
  const b = registrar(c, op({ id: 'opB', tipo: 'canje', fechaCobro: '2026-11-20', voucher: { id: 'VC-2', monto: 60000 }, aplicaciones: [{ acuerdoId: 'a1', cargoId: 'm2026-12', monto: 60000 }] }), { voucherDisponible: c.vouchers.get('VC-2').saldo });
  check('el segundo canje se rechaza con el saldo releído', !a.error && !!b.error && c.vouchers.get('VC-2').saldo === 0);
}

console.log('\n=== Planes, cuotas y sesiones ===');
{
  const t = P.generarCargos({ modalidad: 'total', total: 100000, cuotas: 3, vencimientos: ['2026-11-10'] });
  check('3 cuotas suman exactamente el total', t.length === 3 && t.reduce((s, x) => s + x.monto, 0) === 100000);
  const a = { id: 'pl', concepto: 'Plan 12 sesiones', modalidad: 'total', total: 300000, cuotas: 2, sesionesIncluidas: 12, mesesCubiertos: ['2026-09', '2026-10'], estado: 'vigente' };
  a.cargos = P.generarCargos(a);
  const mv = [op({ id: 'p', tipo: 'cobro', fechaCobro: '2026-09-01', medios: { efectivo: 150000, transferencia: 0, otro: 0 }, dinero: 150000, aplicaciones: [{ acuerdoId: 'pl', cargoId: 'c1', monto: 150000 }] })];
  let s = P.estadoCuenta({ acuerdos: [a], movimientos: mv });
  check('una cuota sola no acredita meses', s.mesesAbonados.length === 0);
  mv.push(op({ id: 'q', tipo: 'cobro', fechaCobro: '2026-10-01', medios: { efectivo: 150000, transferencia: 0, otro: 0 }, dinero: 150000, aplicaciones: [{ acuerdoId: 'pl', cargoId: 'c2', monto: 150000 }] }));
  s = P.estadoCuenta({ acuerdos: [a], movimientos: mv });
  check('plan liquidado con cobertura global: meses declarados «sin desglose»', s.sinDesglose.join() === '2026-09,2026-10' && s.mesesAbonados.length === 2);
  check('el plan conserva sus 12 sesiones', a.sesionesIncluidas === 12);
  check('valor por sesión sin sesiones no genera cargos', P.generarCargos({ modalidad: 'sesion', valorSesion: 47500 }).length === 0);
}

console.log('\n=== Pago histórico que declara meses ===');
{
  const h = op({ id: 'imp_x', tipo: 'historico', fechaCobro: null, medioDesconocido: true, dinero: 900000, periodosDeclarados: ['2026-09', '2026-10', '2026-11'], validado: true });
  const s = P.estadoCuenta({ acuerdos: [], movimientos: [h] });
  check('muestra los 3 meses y computa el importe una sola vez', s.mesesAbonados.length === 3 && s.fuente.historico === 900000 && s.totalAplicado === 0);
  check('sin día: queda fuera de los cierres diarios', P.caja([h], {}).total.neto === 0);
  const conDia = { ...h, id: 'h2', fechaCobro: '2026-11-05' };
  check('con fecha y medio desconocido: «Medio sin consignar»', P.caja([conDia], {}).total.sinConsignar === 900000);
}

console.log('\n=== Vinculación de pacientes (nunca crea pacientes) ===');
{
  const pacs = [{ id: '1', nombre: 'Lucía Ferrero' }, { id: '2', nombre: 'Lucía Fontán' }, { id: '3', nombre: 'Marta Quiroga' }, { id: '4', nombre: 'Elsa Rinaldi' }, { id: '5', nombre: 'Elsa Rinaldi' }];
  check('nombre completo único → clara', P.vincularPaciente('Marta Quiroga', pacs).estado === 'clara');
  check('apellido primero también', P.vincularPaciente('Quiroga Marta', pacs).estado === 'clara');
  check('inicial que coincide con 2 → varias', P.vincularPaciente('Lucía F', pacs).estado === 'multiple');
  check('inicial única → probable (no clara)', P.vincularPaciente('Marta Q', pacs).estado === 'probable');
  check('homónimos → varias', P.vincularPaciente('Elsa Rinaldi', pacs).estado === 'multiple');
  check('sin encontrar', P.vincularPaciente('Nadie Existe', pacs).estado === 'sin_encontrar');
  check('búsqueda por DNI parcial', P.coincideBusqueda({ id: '30111222', nombre: 'X' }, '3011'));
}

console.log('\n=== Interpretación de anotaciones ===');
{
  const I = (t) => P.interpretarAnotacion(t, { mesPlanilla: '2026-11' });
  check('«185» → monto acordado, propuesta $185.000 en miles', I('185').interpretacion === 'monto_acordado' && I('185').importe === 185000 && !I('185').cifras[0].completo);
  check('«120.000» ya es importe completo', I('120.000').importe === 120000 && I('120.000').cifras[0].completo);
  const h = I('1.025.000 (Pagó sep oct nov)');
  check('pago histórico único con 3 meses de 2026', h.interpretacion === 'pago_historico' && h.importe === 1025000 && h.periodos.join() === '2026-09,2026-10,2026-11' && h.faltantes.includes('medio'));
  const v = I('Hifu (vaucher 170 + 85)');
  check('voucher con dos componentes, por revisar', v.interpretacion === 'voucher' && v.cifras.map((x) => x.literal).join('+') === '170+85' && v.porRevisar);
  check('«440 (12 sesiones)» → 12 sesiones, el 12 no es importe', I('440 (12 sesiones)').sesiones === 12 && I('440 (12 sesiones)').cifras.length === 1);
  check('tarifa por sesión no genera cobro', I('(depende c/ sesión 47.500)').interpretacion === 'tarifa_sesion' && I('(depende c/ sesión 47.500)').importe === 47500);
  check('blanco, guion y marca se distinguen', I('').clase === 'blanco' && I('Sin anotación').clase === 'blanco' && I('-').clase === 'guion' && I('X').clase === 'marca' && I('[punto al margen]').clase === 'marca');
  check('«390 - dic» queda por revisar', I('390 - dic').porRevisar);
  check('texto sin importe → solo observación', I('(en un futuro paga otra persona)').interpretacion === 'solo_observacion');
  const n = P.interpretarNota({ lineas: ['Septiempre pago 100.000', 'octubre debe -', '[tachado] noviembre pagó 150'] }, { mesPlanilla: '2026-11' });
  check('notas: pago, deuda y tachado', n[0].clase === 'pago' && n[0].importe === 100000 && n[1].clase === 'deuda' && n[2].tachado && n[2].clase === 'pago');
  check('referencia a renglones', P.referenciaRenglones('N.º 44 · Persona') + '' === '44' && P.referenciaRenglones('Junto a los renglones 52 y 53') + '' === '52,53' && P.referenciaRenglones('Junto a los renglones 63 a 66').length === 4);
}

console.log('\n=== Lectura de la planilla (muestra anonimizada con la misma estructura) ===');
{
  // Simula los fragmentos de texto de pdf.js: misma geometría de columnas.
  const pag = (desde, hasta, filas) => {
    const it = [{ str: 'Espacio MimarT', x: 55, y: 820 }, { str: 'Planilla del 28/11/2026', x: 700, y: 820 }, { str: 'Pacientes activos', x: 55, y: 780 },
      { str: `Noviembre 2026 · Renglones ${desde} a ${hasta} de 6`, x: 55, y: 760 },
      { str: 'N.º', x: 55, y: 730 }, { str: 'Paciente', x: 118, y: 730 }, { str: 'Anotación transcripta', x: 383, y: 730 }, { str: 'Lectura de origen', x: 705, y: 730 }];
    filas.forEach(([n, nom, ano, lec], i) => { const y = 700 - i * 30; it.push({ str: String(n), x: 66, y }, { str: nom, x: 118, y }); if (ano) it.push({ str: ano, x: 383, y }); it.push({ str: lec, x: 705, y }); });
    it.push({ str: '«Ambas» indica que las dos lecturas coinciden.', x: 55, y: 120 });
    return it;
  };
  const p1 = pag(1, 3, [[1, 'Persona Uno', '185', 'Ambas'], [2, 'Persona D', '[punto al margen]', 'Ambas'], [3, 'Persona Tres', '1.025.000 (Pagó sep oct nov)', 'Ambas']]);
  const p2 = pag(4, 6, [[4, 'Persona Cuatro', 'Sin anotación', 'Ambas'], [5, 'Persona Cinco', '390 - dic', '2 agrega «dic»'], [6, 'Persona Seis', 'X', 'Solo en 2']]);
  const p3 = [{ str: 'Notas al margen y al pie', x: 55, y: 780 }, { str: 'Al margen', x: 55, y: 740 },
    { str: 'Referencia en la planilla', x: 66, y: 720 }, { str: 'Transcripción literal', x: 363, y: 720 }, { str: 'Lectura', x: 757, y: 720 },
    { str: 'N.º 5 · Persona Cinco', x: 66, y: 700 }, { str: 'dic', x: 363, y: 700 }, { str: 'Solo en 2', x: 757, y: 700 },
    { str: 'Al pie', x: 55, y: 640 }, { str: 'Referencia en la planilla', x: 66, y: 620 }, { str: 'Transcripción literal', x: 363, y: 620 }, { str: 'Lectura', x: 757, y: 620 },
    { str: 'Pers', x: 66, y: 600 }, { str: 'octubre entregó 150 -', x: 363, y: 600 }, { str: 'Ambas', x: 757, y: 600 }, { str: 'noviembre debe', x: 363, y: 585 },
    { str: 'Para la carga inicial', x: 55, y: 500 }];
  const paginas = [p1, p2, p3];
  const cab = P.leerEncabezado(paginas);
  const filas = P.leerFilas(paginas), notas = P.leerNotas(paginas);
  check('documento lógico por centro, tipo y fecha', cab.docId === 'mimart_pacientes-activos_2026-11-28' && cab.mesPlanilla === '2026-11');
  check('6 renglones en orden, nombre y anotación separados', filas.length === 6 && filas[2].anotacion === '1.025.000 (Pagó sep oct nov)' && filas[0].nombre === 'Persona Uno', filas);
  check('lectura de origen conservada', filas[4].lectura === '2 agrega «dic»' && filas[5].lectura === 'Solo en 2');
  check('fila sin anotación se conserva', filas[3].anotacion === 'Sin anotación');
  check('2 notas (margen y pie) con texto multilínea', notas.length === 2 && notas[1].lineas.length === 2 && notas[0].seccion === 'margen' && notas[1].seccion === 'pie', notas);
  const items = filas.map((f) => ({ clave: P.claveFila(cab.docId, f.renglon), hash: P.hashFila(f) }));
  const guardadas = [{ ...items[0] }, { ...items[1], hash: 'otro' }];
  const cmp = P.compararReimportacion(items, guardadas);
  check('reimportar: Ya importado / Modificado / Nuevo', cmp[0].situacion === 'ya_importado' && cmp[1].situacion === 'modificado' && cmp[2].situacion === 'nuevo');
  check('claves estables por renglón', P.claveFila(cab.docId, 5) === 'mimart_pacientes-activos_2026-11-28_r005');
  const r = P.resumenLote([{ tipo: 'fila', pacienteId: 'a', estado: 'confirmada', interpretacion: 'monto_acordado', importeConfirmado: 185000 }, { tipo: 'fila', estado: 'pendiente' }, { tipo: 'nota', estado: 'omitida' }]);
  check('resumen del lote', r.leidas === 2 && r.notas === 1 && r.confirmadas === 1 && r.pendientes === 1 && r.omitidas === 1 && r.importes.monto_acordado === 185000);
}

console.log('\n' + '='.repeat(60));
if (fails) { console.log(`FALLAS: ${fails}`); process.exit(1); }
console.log('TODAS LAS PRUEBAS DE PAGOS OK');
