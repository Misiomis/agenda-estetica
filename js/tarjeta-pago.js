// Pago con tarjeta (lógica pura, sin DOM ni Firestore — tests/tarjeta-pago).
// Se usa en «Precio y pagos» (agenda) y en Pagos (cuentas).
//
// Interés / recargo: se calcula sobre el monto fijado ANTES de registrar el
// cobro. El monto fijado es lo que se aplica a la deuda (sesión, cuota…); el
// recargo es dinero extra que entra a caja pero no paga ninguna deuda ni deja
// saldo a favor. Opcional: 0 o vacío = sin recargo.

export const TIPOS_TARJETA = { credito: 'Crédito', debito: 'Débito' };
export const MARCAS_TARJETA = { visa: 'Visa', mastercard: 'Mastercard', otra: 'Otra' };
export const MAX_NOTA = 140;

// "10", "10,5", "10.5", "10 %" → { ok, vacio, pct, error }
export function parsearPorcentaje(texto) {
  const t = (texto == null ? '' : String(texto)).replace(/%/g, '').replace(/\s+/g, '').replace(',', '.');
  if (t === '') return { ok: true, vacio: true, pct: 0 };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return { ok: false, error: 'Interés inválido: escribí un porcentaje, por ejemplo 10 o 12,5.' };
  const pct = Number(t);
  if (pct > 100) return { ok: false, error: 'El interés no puede superar el 100 %.' };
  return { ok: true, vacio: pct === 0, pct };
}

// Recargo en pesos sobre el monto fijado. redondeo: múltiplo en pesos
// (1 = al peso; 100 = a la centena, para la escala en miles de la agenda).
export function calcularRecargo(basePesos, pct, redondeo = 1) {
  const b = Number(basePesos) || 0, p = Number(pct) || 0;
  if (b <= 0 || p <= 0) return 0;
  const r = Math.max(1, Math.round(redondeo));
  return Math.round((b * p) / 100 / r) * r;
}

// Datos de la tarjeta tal como se guardan en el pago.
// → { ok, error, tarjeta: { tipo, marca, recargoPct, recargo } }
export function normalizarTarjeta({ tipo, marca, interes, basePesos, redondeo = 1 } = {}) {
  if (!TIPOS_TARJETA[tipo]) return { ok: false, error: 'Elegí si la tarjeta es de crédito o de débito.' };
  if (!MARCAS_TARJETA[marca]) return { ok: false, error: 'Elegí la marca de la tarjeta (Visa, Mastercard u otra).' };
  const p = parsearPorcentaje(interes);
  if (!p.ok) return { ok: false, error: p.error };
  const recargo = calcularRecargo(basePesos, p.pct, redondeo);
  return { ok: true, tarjeta: { tipo, marca, recargoPct: p.pct || 0, recargo } };
}

export function etiquetaTarjeta(t) {
  if (!t || !TIPOS_TARJETA[t.tipo]) return 'Tarjeta';
  return `Tarjeta de ${TIPOS_TARJETA[t.tipo].toLowerCase()}${MARCAS_TARJETA[t.marca] && t.marca !== 'otra' ? ' ' + MARCAS_TARJETA[t.marca] : ''}`;
}

// «Tarjeta de crédito Visa · interés 10 % ($ 10.000)»
export function textoTarjeta(t, fmtPesos = (n) => '$ ' + Math.round(n).toLocaleString('es-AR')) {
  if (!t) return '';
  const base = etiquetaTarjeta(t);
  return t.recargo > 0 ? `${base} · interés ${String(t.recargoPct).replace('.', ',')} % (${fmtPesos(t.recargo)})` : base;
}

// Especificación opcional del pago: texto limpio, una línea, con tope.
export function limpiarNota(texto) {
  return String(texto == null ? '' : texto).replace(/\s+/g, ' ').trim().slice(0, MAX_NOTA);
}
