// Precios de depilación y precio con tarjeta (lógica pura, sin DOM ni
// Firestore — tests/precios-depi). Lo usan la página pública de depilación,
// el panel admin («💲 Precios y tarjeta») y los cobros.
//
// Modelo:
//  · config/comboPrecios  { [comboId]: "$22.000" } — precio de LISTA, el que
//    se cobra en efectivo o transferencia (mismo formato de siempre, así lo
//    siguen leyendo admin-depi y las reservas viejas).
//  · config/preciosPago   { recargoCreditoPct, recargoDebito, leyenda, ... }
//    Con tarjeta de crédito se suma el recargo sobre el precio de lista.
//  · config/comboPreciosAnterior — copia de los precios antes del último
//    cambio guardado (para «Deshacer»). Nunca se borra nada.

// Precios vigentes por defecto = precios originales + 10 % (aumento de
// diciembre 2026). Rigen mientras no exista config/comboPrecios.
export const COMBOS_DEPI = [
  { grupo: 'Para ellas', combos: [
    { id: 'mini-e', nombre: 'Mini', detalle: 'Rostro + Axilas', precio: 22000 },
    { id: 'esenc-e', nombre: 'Esencial', detalle: 'Cavado completo + Axilas', precio: 22000 },
    { id: 'braz-e', nombre: 'Brazos', detalle: 'Brazos completos', precio: 22000 },
    { id: 'mediapierna-e', nombre: 'Media Pierna', detalle: '½ Pierna', precio: 16500 },
    { id: 'piernac-e', nombre: 'Pierna Completa', detalle: 'Pierna entera', precio: 27500 },
    { id: 'glut-e', nombre: 'Glúteos', detalle: 'Glúteos completos', precio: 16500 },
    { id: 'fav-e', nombre: 'Favorito', detalle: '½ Pierna + Cavado completo + Axilas', precio: 33000 },
    { id: 'plus-e', nombre: 'Plus', detalle: '½ Pierna + Cavado completo + Tira de cola + Axilas', precio: 33000 },
    { id: 'fullm-e', nombre: 'Full Media Pierna', detalle: '½ Pierna + Cavado + Tira de cola + Axilas + Rostro', precio: 38500 },
    { id: 'full-e', nombre: 'Full', detalle: 'Pierna entera + Cavado + Tira de cola + Axilas + Rostro', precio: 44000 },
    { id: 'fullbody-e', nombre: 'Full Body', detalle: 'Rostro + Axilas + Brazos + Piernas + Cavado + Tira de cola', precio: 66000 },
    { id: 'intant-e', nombre: 'Íntimo Anterior', detalle: 'Zona íntima anterior', precio: 22000 },
    { id: 'intpos-e', nombre: 'Íntimo Posterior', detalle: 'Zona interglútea / perianal', precio: 16500 },
    { id: 'intcmp-e', nombre: 'Íntimo Completo', detalle: 'Íntimo anterior + posterior', precio: 33000 },
  ] },
  { grupo: 'Para ellos', combos: [
    { id: 'mini-o', nombre: 'Mini', detalle: 'Barba + Cuello', precio: 22000 },
    { id: 'rost-o', nombre: 'Rostro', detalle: 'Rostro completo', precio: 27500 },
    { id: 'torso-o', nombre: 'Torso', detalle: 'Pecho + Abdomen', precio: 27500 },
    { id: 'torsoplus-o', nombre: 'Torso Plus', detalle: 'Pecho + Abdomen + Axilas', precio: 33000 },
    { id: 'espal-o', nombre: 'Espalda', detalle: 'Espalda + Hombros + Nuca', precio: 33000 },
    { id: 'mediapierna-o', nombre: 'Media Pierna', detalle: '½ Pierna', precio: 16500 },
    { id: 'piernac-o', nombre: 'Pierna Completa', detalle: 'Pierna entera', precio: 27500 },
    { id: 'piernaax-o', nombre: 'Piernas Plus', detalle: 'Pierna entera + Axilas', precio: 33000 },
    { id: 'glut-o', nombre: 'Glúteos', detalle: 'Glúteos completos', precio: 16500 },
    { id: 'fullsup-o', nombre: 'Full Superior', detalle: 'Rostro + Pecho + Abdomen + Axilas', precio: 44000 },
    { id: 'fulltorso-o', nombre: 'Full Torso', detalle: 'Pecho + Abdomen + Espalda + Hombros', precio: 44000 },
    { id: 'fullbody-o', nombre: 'Full Body', detalle: 'Rostro + Torso + Espalda + Axilas + Brazos + Piernas', precio: 71500 },
    { id: 'intant-o', nombre: 'Íntimo Anterior', detalle: 'Zona íntima anterior', precio: 22000 },
    { id: 'intpos-o', nombre: 'Íntimo Posterior', detalle: 'Zona interglútea / perianal', precio: 16500 },
    { id: 'intcmp-o', nombre: 'Íntimo Completo', detalle: 'Íntimo anterior + posterior', precio: 33000 },
  ] },
];

export const PRECIOS_DEFAULT = Object.fromEntries(COMBOS_DEPI.flatMap((g) => g.combos.map((c) => [c.id, c.precio])));

export const CONFIG_PAGO_DEFAULT = {
  recargoCreditoPct: 15,
  recargoDebito: false,
  // El porcentaje NO se muestra al público ({pct} sigue funcionando si se escribe).
  leyenda: 'Precio abonando en efectivo o transferencia. Con tarjeta de crédito rige el precio de lista.',
};

// "$20.000", "20000", "$ 20.000,00", 20000 → 20000 | null
export function parsePrecio(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  let t = String(v == null ? '' : v).replace(/\$/g, '').replace(/\s+/g, '').trim();
  if (!t) return null;
  t = t.replace(/,\d{1,2}$/, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^\d+$/.test(t)) return null;
  return Number(t);
}
export const formatPrecio = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR').replace(/,/g, '.');

export function redondear(n, paso = 100) {
  const p = Math.max(1, Math.round(paso));
  return Math.round(n / p) * p;
}

// Precio con tarjeta = precio de lista + recargo redondeado a $100 (igual
// que el interés que calculan los cobros, así coincide en todos lados).
export function recargoDe(precio, pct) {
  const b = Number(precio) || 0, p = Number(pct) || 0;
  if (b <= 0 || p <= 0) return 0;
  return redondear((b * p) / 100, 100);
}
export const precioTarjeta = (precio, pct) => (Number(precio) || 0) + recargoDe(precio, pct);

// Subir / bajar todos los precios un porcentaje. precios: { id: número }.
export function ajustarPorcentaje(precios, pct, paso = 100) {
  const f = 1 + (Number(pct) || 0) / 100;
  const out = {};
  for (const [id, v] of Object.entries(precios)) out[id] = v == null ? v : Math.max(0, redondear(v * f, paso));
  return out;
}

export function validarPct(v, { min = -90, max = 300 } = {}) {
  const t = String(v == null ? '' : v).replace('%', '').replace(',', '.').trim();
  if (t === '' || !/^-?\d{1,3}(\.\d{1,2})?$/.test(t)) return { ok: false, error: 'Escribí un porcentaje válido (por ejemplo 10 o 12,5).' };
  const n = Number(t);
  if (n < min || n > max) return { ok: false, error: `El porcentaje tiene que estar entre ${min} y ${max}.` };
  return { ok: true, pct: n };
}

// Leyenda vieja que mostraba el porcentaje: se reemplaza por la nueva.
const LEYENDA_VIEJA = 'Precio abonando en efectivo o transferencia. Con tarjeta de crédito se suma un {pct} % de recargo.';
export function normalizarConfigPago(d) {
  const x = d || {};
  const ley = typeof x.leyenda === 'string' ? x.leyenda.trim() : '';
  const pct = Number(x.recargoCreditoPct);
  return {
    recargoCreditoPct: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : CONFIG_PAGO_DEFAULT.recargoCreditoPct,
    recargoDebito: !!x.recargoDebito,
    leyenda: ley && ley !== LEYENDA_VIEJA ? ley.slice(0, 240) : CONFIG_PAGO_DEFAULT.leyenda,
  };
}
export const pctTxt = (n) => String(Number(n) || 0).replace('.', ',');
export function textoLeyenda(cfg) {
  const c = normalizarConfigPago(cfg);
  return c.leyenda.replace(/\{pct\}/g, pctTxt(c.recargoCreditoPct));
}
// ¿Lleva recargo este tipo de tarjeta? (crédito siempre; débito si se configuró)
export const llevaRecargo = (cfg, tipo) => tipo === 'credito' || (tipo === 'debito' && !!normalizarConfigPago(cfg).recargoDebito);

// Precios efectivos (número) a partir de config/comboPrecios + defaults.
export function preciosEfectivos(guardados, combos = COMBOS_DEPI) {
  const out = {};
  combos.forEach((g) => g.combos.forEach((c) => {
    const v = parsePrecio(guardados && guardados[c.id]);
    out[c.id] = v != null ? v : (PRECIOS_DEFAULT[c.id] != null ? PRECIOS_DEFAULT[c.id] : parsePrecio(c.precio));
  }));
  return out;
}
// Para guardar en config/comboPrecios (formato texto de siempre).
export const aTexto = (precios) => Object.fromEntries(Object.entries(precios).filter(([, v]) => v != null).map(([k, v]) => [k, formatPrecio(v)]));

// Combos: nombres/detalles editados en admin-depi (config/combosDepi) con los
// defaults como respaldo; mantiene el orden y agrega combos nuevos.
export function combosVigentes(combosDepi) {
  if (!Array.isArray(combosDepi) || !combosDepi.length) return COMBOS_DEPI;
  return combosDepi.map((g) => ({ grupo: g.grupo, combos: (g.combos || []).filter((c) => c && c.id).map((c) => ({ id: c.id, nombre: c.nombre || c.id, detalle: c.detalle || '' })) }));
}

// Lista para compartir (WhatsApp) con los dos precios.
export function textoLista(combos, precios, cfg) {
  const c = normalizarConfigPago(cfg);
  const lineas = ['✨ *Depilación láser · Espacio Mimar T*', ''];
  combos.forEach((g) => {
    lineas.push(`*${g.grupo}*`);
    g.combos.forEach((x) => {
      const p = precios[x.id];
      if (p == null) return;
      lineas.push(`• ${x.nombre} (${x.detalle}): ${formatPrecio(p)} · con tarjeta de crédito ${formatPrecio(precioTarjeta(p, c.recargoCreditoPct))}`);
    });
    lineas.push('');
  });
  lineas.push('💵 ' + textoLeyenda(c));
  return lineas.join('\n');
}
