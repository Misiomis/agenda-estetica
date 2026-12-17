// Ilustraciones originales (SVG) de las temporadas de Espacio Mimar T.
// Todo es decorativo: quien lo inserta le pone aria-hidden y pointer-events:none.

// Generador pseudoaleatorio estable (misma decoración en cada visita).
export function azar(semilla) {
  let s = semilla >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const f1 = (n) => Math.round(n * 10) / 10;

// ── Símbolos para partículas (se usan con <use href="#tm-s-…">) ──────────
export const SIMBOLOS = `
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" focusable="false"><defs>
 <radialGradient id="tm-g-polvo"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".35" stop-color="currentColor" stop-opacity=".9"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>
 <symbol id="tm-s-polvo" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="url(#tm-g-polvo)"/></symbol>
 <symbol id="tm-s-estrella" viewBox="0 0 24 24"><path d="M12 0C12.9 7.6 16.4 11.1 24 12 16.4 12.9 12.9 16.4 12 24 11.1 16.4 7.6 12.9 0 12 7.6 11.1 11.1 7.6 12 0Z" fill="currentColor"/></symbol>
 <symbol id="tm-s-hoja" viewBox="0 0 24 24"><path d="M12 1C20 6 22.5 15 12 23 1.5 15 4 6 12 1Z" fill="currentColor"/><path d="M12 4V21" stroke="rgba(0,0,0,.22)" stroke-width="1.1" stroke-linecap="round"/></symbol>
 <symbol id="tm-s-petalo" viewBox="0 0 24 24"><path d="M12 22C4 15 4.5 5 10 2.5L12 5 14 2.5C19.5 5 20 15 12 22Z" fill="currentColor"/></symbol>
 <symbol id="tm-s-corazon" viewBox="0 0 24 24"><path d="M12 21C5 15.2 1 11.4 1 7.2 1 4.1 3.4 2 6.4 2 8.9 2 10.9 3.5 12 5.6 13.1 3.5 15.1 2 17.6 2 20.6 2 23 4.1 23 7.2 23 11.4 19 15.2 12 21Z" fill="currentColor"/></symbol>
 <symbol id="tm-s-confeti" viewBox="0 0 10 16"><rect x="1" y="1" width="8" height="14" rx="2" fill="currentColor"/></symbol>
 <symbol id="tm-s-serpentina" viewBox="0 0 24 24"><path d="M3 20C7 16 4 12 8 9S13 7 12 3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></symbol>
 <symbol id="tm-s-burbuja" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.4"/><path d="M7.5 9.5A5 5 0 0 1 11 6.4" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.6" stroke-linecap="round"/></symbol>
 <symbol id="tm-s-mariposa" viewBox="0 0 24 24"><path d="M12 12C8.6 3 1.5 2.6 2 8.6 2.4 12.6 8 13.2 12 12ZM12 12C15.4 3 22.5 2.6 22 8.6 21.6 12.6 16 13.2 12 12ZM12 12C9.5 15.5 5.5 20.5 8.2 21.6 10.4 22.2 11.3 17 12 12ZM12 12C14.5 15.5 18.5 20.5 15.8 21.6 13.6 22.2 12.7 17 12 12Z" fill="currentColor"/><path d="M12 7.5V17" stroke="rgba(0,0,0,.35)" stroke-width="1.2" stroke-linecap="round"/></symbol>
 <symbol id="tm-s-flor" viewBox="0 0 24 24"><g fill="currentColor"><ellipse cx="12" cy="6" rx="4" ry="5.2"/><ellipse cx="12" cy="6" rx="4" ry="5.2" transform="rotate(72 12 12)"/><ellipse cx="12" cy="6" rx="4" ry="5.2" transform="rotate(144 12 12)"/><ellipse cx="12" cy="6" rx="4" ry="5.2" transform="rotate(216 12 12)"/><ellipse cx="12" cy="6" rx="4" ry="5.2" transform="rotate(288 12 12)"/></g><circle cx="12" cy="12" r="2.6" fill="#F6D27A"/></symbol>
 <symbol id="tm-s-copo" viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 2V22M3.3 7 20.7 17M3.3 17 20.7 7"/></g></symbol>
 <symbol id="tm-s-gota" viewBox="0 0 24 24"><path d="M12 2C15 8 18 11 18 15A6 6 0 0 1 6 15C6 11 9 8 12 2Z" fill="currentColor"/></symbol>
</defs></svg>`;

// ── Guirnalda de luces (cable con caídas + lamparitas) ──────────────────
// Devuelve el HTML de una guirnalda para un ancho dado.
export function guirnalda(ancho, { colores, paso = 86, alto = 22, semilla = 7 } = {}) {
  const n = Math.max(4, Math.round(ancho / paso)), r = azar(semilla);
  let d = 'M0 3';
  for (let i = 0; i < n; i++) d += ` Q${i * 100 + 50} ${alto - 4} ${(i + 1) * 100} 3`;
  const cable = `<svg class="tm-cable" viewBox="0 0 ${n * 100} ${alto}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="#2B3A2F" stroke-width="2.2" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="1" vector-effect="non-scaling-stroke" transform="translate(0,-1)"/></svg>`;
  let focos = '';
  for (let i = 0; i < n; i++) {
    for (const [t, k] of [[0.5, 0], [0.18, 1], [0.82, 2]]) {
      if (k && n * 2 > ancho / 30) continue; // en pantallas chicas, una lamparita por caída
      const x = ((i + t) / n) * 100;
      const y = 3 + (alto - 7) * 2 * t * (1 - t); // altura de la curva cuadrática
      const c = colores[(i * 3 + k) % colores.length];
      focos += `<span class="tm-foco" style="left:${f1(x)}%;top:${f1(y)}px;--c:${c};--d:${f1(r() * 3)}s;--t:${f1(2.2 + r() * 2.4)}s"></span>`;
    }
  }
  return cable + focos;
}

// ── Rama de pino procedural (aguja por aguja) ───────────────────────────
export function ramaPino(largo = 300, { semilla = 3, caida = 0.22, conEsferas = [], color = ['#1C5239', '#2A7350', '#3D8F63'] } = {}) {
  // Rama que baja en diagonal desde la esquina; agujas inclinadas hacia la punta.
  const r = azar(semilla), alto = largo * caida;
  const P = (t) => [t * largo, alto * t * t * 0.9 + alto * 0.1 * t + 24];
  const ang = (t) => { const [x1, y1] = P(Math.max(0, t - 0.01)), [x2, y2] = P(Math.min(1, t + 0.01)); return Math.atan2(y2 - y1, x2 - x1); };
  let agujas = '', puntas = '';
  const N = Math.round(largo / 1.5);
  for (let i = 0; i < N; i++) {
    const t = i / N, [x, y] = P(t), th = ang(t), afin = 1 - t * 0.55;
    for (const lado of [-1, 1]) {
      const a = th + lado * (0.62 + r() * 0.35), l = (10 + r() * 8) * afin;
      const ox = x + (r() - 0.5) * 3, oy = y + (r() - 0.5) * 3;
      agujas += `<path d="M${f1(ox)} ${f1(oy)}l${f1(Math.cos(a) * l)} ${f1(Math.sin(a) * l)}" stroke="${color[(i + (lado > 0 ? 1 : 0)) % 3]}"/>`;
      if (r() < 0.18) puntas += `<path d="M${f1(ox + Math.cos(a) * l * 0.55)} ${f1(oy + Math.sin(a) * l * 0.55)}l${f1(Math.cos(a) * l * 0.45)} ${f1(Math.sin(a) * l * 0.45)}" stroke="#6DBA8A"/>`;
    }
  }
  const tallo = Array.from({ length: 21 }, (_, i) => P(i / 20).map(f1).join(' ')).join(' L');
  let esferas = '';
  conEsferas.forEach(([t, c, rr]) => { const [x, y] = P(t); esferas += `<g transform="translate(${f1(x)} ${f1(y + 8)})"><line x1="0" y1="-6" x2="0" y2="2" stroke="#D8B76A" stroke-width="1"/><rect x="-2.5" y="0" width="5" height="4" rx="1" fill="#D8B76A"/><circle cy="${rr + 3}" r="${rr}" fill="${c}"/><ellipse cx="${f1(-rr * 0.35)}" cy="${f1(rr * 0.65)}" rx="${f1(rr * 0.28)}" ry="${f1(rr * 0.42)}" fill="#fff" opacity=".5"/></g>`; });
  return `<svg viewBox="-12 0 ${largo + 30} ${f1(alto + 62)}" aria-hidden="true" focusable="false"><path d="M${tallo}" fill="none" stroke="#4A3424" stroke-width="2.6" stroke-linecap="round"/><g stroke-width="1.5" stroke-linecap="round">${agujas}${puntas}</g>${esferas}</svg>`;
}

// ── Esfera navideña colgante ────────────────────────────────────────────
let uid = 0;
export function esfera(color, brillo = '#fff', largoHilo = 60, detalle = '#D8B76A') {
  const id = 'tmesf' + ++uid;
  return `<svg viewBox="0 0 60 ${largoHilo + 62}" aria-hidden="true" focusable="false">
  <defs><radialGradient id="${id}" cx=".36" cy=".32" r=".75"><stop offset="0" stop-color="${brillo}" stop-opacity=".85"/><stop offset=".28" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="1"/></radialGradient></defs>
  <line x1="30" y1="0" x2="30" y2="${largoHilo}" stroke="${detalle}" stroke-width="1.2" opacity=".85"/>
  <rect x="24" y="${largoHilo}" width="12" height="7" rx="2" fill="${detalle}"/>
  <circle cx="30" cy="${largoHilo + 32}" r="24" fill="url(#${id})"/>
  <path d="M8 ${largoHilo + 30}Q30 ${largoHilo + 40} 52 ${largoHilo + 30}" fill="none" stroke="${detalle}" stroke-width="1.6" opacity=".9"/>
  <path d="M11 ${largoHilo + 41}Q30 ${largoHilo + 50} 49 ${largoHilo + 41}" fill="none" stroke="${detalle}" stroke-width="1" stroke-dasharray="1 4" stroke-linecap="round" opacity=".9"/>
  </svg>`;
}

// ── Arbolito estilizado ─────────────────────────────────────────────────
export function arbol({ verde = '#1F6A47', verde2 = '#2E8A5E', oro = '#D8B76A', luces = ['#F4D995', '#E46A6A', '#FFF4DD'] } = {}) {
  const id = 'tmarb' + ++uid;
  let puntos = '';
  [[50, 52], [38, 70], [62, 66], [30, 96], [52, 92], [72, 100], [24, 122], [44, 120], [64, 124], [80, 118]].forEach(([x, y], i) => {
    puntos += `<circle class="tm-titila" style="--d:${(i * 0.37) % 2.4}s" cx="${x}" cy="${y}" r="2.6" fill="${luces[i % luces.length]}"/>`;
  });
  return `<svg viewBox="0 0 100 150" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="${verde}"/><stop offset="1" stop-color="${verde2}"/></linearGradient></defs>
  <rect x="44" y="128" width="12" height="16" rx="2" fill="#6B4A2E"/>
  <path d="M50 30 22 76H36L14 108H30L6 134H94L70 108H86L64 76H78Z" fill="url(#${id})" stroke-linejoin="round"/>
  <path d="M34 66Q52 74 66 62M24 98Q50 108 78 94M14 126Q50 136 88 122" fill="none" stroke="${oro}" stroke-width="1.6" opacity=".9"/>
  ${puntos}
  <path class="tm-titila" style="--d:.4s" d="M50 14 53.5 23.5 63 24 55.6 30 58.2 39.5 50 34 41.8 39.5 44.4 30 37 24 46.5 23.5Z" fill="${oro}"/>
  </svg>`;
}

// ── Regalo ──────────────────────────────────────────────────────────────
export function regalo(caja, cinta, ancho = 60, alto = 46) {
  const cx = ancho / 2;
  return `<svg viewBox="0 0 ${ancho} ${alto + 18}" aria-hidden="true" focusable="false">
  <rect x="2" y="24" width="${ancho - 4}" height="${alto - 6}" rx="3" fill="${caja}"/>
  <rect x="0" y="16" width="${ancho}" height="11" rx="2.5" fill="${caja}"/><rect x="0" y="16" width="${ancho}" height="11" rx="2.5" fill="#000" opacity=".12"/>
  <rect x="${cx - 4}" y="16" width="8" height="${alto + 2}" fill="${cinta}"/>
  <path d="M${cx} 16C${cx - 18} 2 ${cx - 22} 16 ${cx} 16C${cx + 22} 16 ${cx + 18} 2 ${cx} 16Z" fill="none" stroke="${cinta}" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="${cx}" cy="16" r="3.5" fill="${cinta}"/>
  </svg>`;
}

// ── Papá Noel asomándose (saluda con la mano) ───────────────────────────
export function papaNoel() {
  return `<svg viewBox="0 0 180 190" aria-hidden="true" focusable="false">
  <defs>
   <linearGradient id="tm-pn-gorro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C8414A"/><stop offset="1" stop-color="#8E2530"/></linearGradient>
   <radialGradient id="tm-pn-cara" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#F8D5B8"/><stop offset="1" stop-color="#EDB896"/></radialGradient>
  </defs>
  <path d="M28 80C30 38 62 12 104 14 126 15 142 26 148 44 134 36 118 38 108 46 116 56 122 68 126 82Z" fill="url(#tm-pn-gorro)"/>
  <circle cx="150" cy="47" r="11" fill="#FBF5EA"/>
  <ellipse cx="78" cy="106" rx="37" ry="33" fill="url(#tm-pn-cara)"/>
  <path d="M60 99q6-6 12 0M86 99q6-6 12 0" fill="none" stroke="#3A2A22" stroke-width="2.8" stroke-linecap="round"/>
  <circle cx="58" cy="111" r="7" fill="#E89A9A" opacity=".55"/><circle cx="101" cy="111" r="7" fill="#E89A9A" opacity=".55"/>
  <path d="M38 108C34 156 58 182 79 184 100 182 124 156 119 108 110 124 98 130 79 128 60 130 47 124 38 108Z" fill="#FBF5EA"/>
  <path d="M46 128C52 150 64 164 79 168 94 164 106 150 112 128" fill="none" stroke="#E7DCCB" stroke-width="2"/>
  <path d="M79 116C70 108 58 110 52 118 60 124 72 124 79 119 86 124 98 124 106 118 100 110 88 108 79 116Z" fill="#FFFFFF" stroke="#E7DCCB" stroke-width="1.2"/>
  <circle cx="79" cy="111" r="6" fill="#E59484"/>
  <path d="M71 135q8 6 16 0" fill="none" stroke="#B4555A" stroke-width="2.4" stroke-linecap="round"/>
  <rect x="22" y="72" width="112" height="22" rx="11" fill="#FBF5EA"/>
  <path d="M30 80h96" stroke="#E7DCCB" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/>
  <g class="tm-pn-mano">
   <path d="M150 190 142 140H164L170 190Z" fill="url(#tm-pn-gorro)"/>
   <rect x="138" y="132" width="30" height="12" rx="5" fill="#FBF5EA"/>
   <ellipse cx="153" cy="116" rx="14" ry="17" fill="#FBF5EA" stroke="#E2D6C3" stroke-width="1.4"/>
   <ellipse cx="139" cy="122" rx="5.5" ry="9" transform="rotate(-28 139 122)" fill="#FBF5EA" stroke="#E2D6C3" stroke-width="1.4"/>
  </g>
  </svg>`;
}

// ── Fin de Año ──────────────────────────────────────────────────────────
export function fuego(color, color2, semilla = 1) {
  const r = azar(semilla);
  let rayos = '';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + r() * 0.15, l1 = 14 + r() * 6, l2 = 40 + r() * 10;
    rayos += `<path d="M${f1(50 + Math.cos(a) * l1)} ${f1(50 + Math.sin(a) * l1)}L${f1(50 + Math.cos(a) * l2)} ${f1(50 + Math.sin(a) * l2)}" stroke="${i % 2 ? color2 : color}"/>`;
    rayos += `<circle cx="${f1(50 + Math.cos(a) * (l2 + 4))}" cy="${f1(50 + Math.sin(a) * (l2 + 4))}" r="1.6" fill="${color2}"/>`;
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g stroke-width="1.6" stroke-linecap="round">${rayos}</g><circle cx="50" cy="50" r="3" fill="#fff"/></svg>`;
}
export function copas(oro = '#D8B76A', luz = '#F4D995') {
  const copa = (rot, x) => `<g transform="translate(${x} 4) rotate(${rot} 16 60)">
   <path d="M6 2H26L24 26C23 34 9 34 8 26Z" fill="${luz}" fill-opacity=".45" stroke="${oro}" stroke-width="1.8"/>
   <path d="M8 12H24L23 26C22 31 10 31 9 26Z" fill="${oro}" fill-opacity=".85"/>
   <path d="M16 33V54M8 57H24" stroke="${oro}" stroke-width="2" stroke-linecap="round"/>
   <circle cx="13" cy="20" r="1.2" fill="#fff"/><circle cx="18" cy="16" r="1" fill="#fff"/></g>`;
  return `<svg viewBox="0 0 70 66" aria-hidden="true" focusable="false">${copa(-14, 4)}${copa(14, 32)}<path d="M33 2l1.5-2M36 4l3-1.5M30 4l-3-1.5" stroke="${luz}" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}

// ── Verano ──────────────────────────────────────────────────────────────
export function hojaPalmera(largo = 260, { semilla = 5, color = '#2E9E6E', color2 = '#1E7550', curva = 40 } = {}) {
  // Fronda de palmera: folíolos afinados que cuelgan a ambos lados del raquis.
  const r = azar(semilla);
  const P = (t) => [t * largo, 20 + curva * t * t];
  const ang = (t) => Math.atan2(2 * curva * t, largo);
  let hojas = '';
  const N = 30;
  for (let i = 1; i < N; i++) {
    const t = i / N, [x, y] = P(t), th = ang(t), l = (Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.85 + 0.2) * 62;
    for (const lado of [-1, 1]) {
      const a = th + lado * (1.05 - t * 0.35) + 0.32 + (r() - 0.5) * 0.12; // cuelga un poco (gravedad)
      const tx = x + Math.cos(a) * l, ty = y + Math.sin(a) * l + l * 0.18;
      const mx = (x + tx) / 2, my = (y + ty) / 2, nx = -(ty - y) / l, ny = (tx - x) / l, w = 3.4 - t * 1.4;
      hojas += `<path d="M${f1(x)} ${f1(y)}Q${f1(mx + nx * w * 2)} ${f1(my + ny * w * 2)} ${f1(tx)} ${f1(ty)}Q${f1(mx - nx * w)} ${f1(my - ny * w)} ${f1(x)} ${f1(y)}Z" fill="${(i + (lado > 0 ? 1 : 0)) % 2 ? color : color2}"/>`;
    }
  }
  const tallo = Array.from({ length: 11 }, (_, i) => P(i / 10).map(f1).join(' ')).join(' L');
  return `<svg viewBox="-10 -50 ${largo + 70} ${curva + 140}" aria-hidden="true" focusable="false">${hojas}<path d="M${tallo}" fill="none" stroke="#1A5E40" stroke-width="2.6" stroke-linecap="round"/></svg>`;
}
export function hojaMonstera(color = '#2E8A5E', color2 = '#1F6A47') {
  const id = 'tmmon' + ++uid;
  // Hoja de monstera con calados (máscara) y nervaduras.
  const cortes = [[28, 70, 62, 82], [20, 108, 64, 108], [36, 146, 72, 128], [172, 70, 138, 82], [180, 108, 136, 108], [164, 146, 128, 128]]
    .map(([x1, y1, x2, y2]) => `<path d="M${x1} ${y1 - 7}L${x2} ${y2 - 1.5}L${x2} ${y2 + 1.5}L${x1} ${y1 + 7}Z" fill="#000"/>`).join('');
  return `<svg viewBox="0 0 200 210" aria-hidden="true" focusable="false"><defs>
  <mask id="${id}"><rect width="200" height="210" fill="#fff"/>${cortes}<ellipse cx="78" cy="92" rx="4" ry="9" fill="#000" transform="rotate(-20 78 92)"/><ellipse cx="122" cy="92" rx="4" ry="9" fill="#000" transform="rotate(20 122 92)"/></mask>
  <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${color2}"/></linearGradient></defs>
  <path d="M100 160V208" stroke="${color2}" stroke-width="5" stroke-linecap="round"/>
  <path mask="url(#${id})" d="M100 32C40 18 4 64 16 116 26 158 70 186 100 158 130 186 174 158 184 116 196 64 160 18 100 32Z" fill="url(#${id}g)"/>
  <g fill="none" stroke="${color2}" stroke-width="2" stroke-linecap="round" opacity=".85"><path d="M100 156V40"/><path d="M100 70 62 82M100 100 64 108M100 128 72 128M100 70 138 82M100 100 136 108M100 128 128 128"/></g>
  </svg>`;
}
export function sol(color = '#F6C15B', luz = '#FFE8B0') {
  let rayos = '';
  for (let i = 0; i < 12; i++) rayos += `<path d="M100 18V42" transform="rotate(${i * 30} 100 100)"/>`;
  return `<svg viewBox="0 0 200 200" aria-hidden="true" focusable="false"><defs><radialGradient id="tm-sol-g"><stop offset="0" stop-color="${luz}" stop-opacity=".95"/><stop offset=".45" stop-color="${color}" stop-opacity=".55"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs>
  <circle cx="100" cy="100" r="100" fill="url(#tm-sol-g)"/><g class="tm-giro" stroke="${luz}" stroke-width="3" stroke-linecap="round" opacity=".6">${rayos}</g><circle cx="100" cy="100" r="30" fill="${luz}" opacity=".9"/></svg>`;
}
export function olas(c1 = '#2EC4B6', c2 = '#7FDCD3') {
  const ola = (y, a) => { let d = `M0 ${y}`; for (let i = 0; i < 8; i++) d += ` q50 ${-a} 100 0 t100 0`; return d + ' V80 H0Z'; };
  return `<svg class="tm-ola tm-ola1" viewBox="0 0 1600 80" preserveAspectRatio="none" aria-hidden="true"><path d="${ola(40, 14)}" fill="${c2}" fill-opacity=".18"/></svg>
  <svg class="tm-ola tm-ola2" viewBox="0 0 1600 80" preserveAspectRatio="none" aria-hidden="true"><path d="${ola(50, 10)}" fill="${c1}" fill-opacity=".2"/></svg>`;
}

// ── Primavera, otoño y otros ─────────────────────────────────────────────
export function ramaFlores(largo = 260, { semilla = 9, flor = '#E58FB0', flor2 = '#F6B6CE', tallo = '#5A3B2A' } = {}) {
  const r = azar(semilla);
  const P = (t) => [t * largo, 30 + Math.sin(t * 3) * 12 + t * 18];
  const camino = Array.from({ length: 13 }, (_, i) => P(i / 12).map(f1).join(' ')).join(' L');
  let flores = '';
  for (let i = 0; i < 16; i++) {
    const t = 0.15 + r() * 0.85, [x, y] = P(t), dx = (r() - 0.5) * 34, dy = (r() - 0.6) * 30, s = 9 + r() * 8;
    flores += `<use href="#tm-s-flor" x="${f1(x + dx - s / 2)}" y="${f1(y + dy - s / 2)}" width="${f1(s)}" height="${f1(s)}" style="color:${i % 3 ? flor : flor2}"/>`;
  }
  return `<svg viewBox="-10 -20 ${largo + 40} 110" aria-hidden="true" focusable="false"><path d="M${camino}" fill="none" stroke="${tallo}" stroke-width="3.2" stroke-linecap="round"/>${flores}</svg>`;
}
export function escarapela() {
  return `<svg viewBox="0 0 60 80" aria-hidden="true" focusable="false"><path d="M22 44 12 78 22 72 28 80 30 46ZM38 44 48 78 38 72 32 80 30 46Z" fill="#74ACDF"/><path d="M27 46 24 74M33 46 36 74" stroke="#fff" stroke-width="3"/>
  <circle cx="30" cy="28" r="26" fill="#74ACDF"/><circle cx="30" cy="28" r="17" fill="#fff"/><circle cx="30" cy="28" r="9" fill="#74ACDF"/></svg>`;
}
export function mascara(color = '#F2A541', color2 = '#2EC4B6') {
  return `<svg viewBox="0 0 120 70" aria-hidden="true" focusable="false"><path d="M6 20C30 6 50 14 60 22 70 14 90 6 114 20 112 46 92 58 74 50 66 46 64 40 60 40 56 40 54 46 46 50 28 58 8 46 6 20Z" fill="${color}"/>
  <ellipse cx="36" cy="30" rx="11" ry="7" fill="#12201C"/><ellipse cx="84" cy="30" rx="11" ry="7" fill="#12201C"/>
  <path d="M8 18C2 6 6 0 14 4M112 18C118 6 114 0 106 4" fill="none" stroke="${color2}" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="14" r="3" fill="${color2}"/></svg>`;
}
export function huevo(c1, c2, c3 = '#fff') {
  const id = 'tmh' + ++uid;
  return `<svg viewBox="0 0 50 64" aria-hidden="true" focusable="false"><defs><clipPath id="${id}"><path d="M25 2C38 2 48 24 48 40 48 54 38 62 25 62 12 62 2 54 2 40 2 24 12 2 25 2Z"/></clipPath></defs>
  <g clip-path="url(#${id})"><rect width="50" height="64" fill="${c1}"/><path d="M0 26Q12 20 25 26T50 26V34Q38 28 25 34T0 34Z" fill="${c2}"/><path d="M0 44h50" stroke="${c3}" stroke-width="2" stroke-dasharray="3 4"/></g></svg>`;
}
export function corona(oro = '#D8B76A') {
  return `<svg viewBox="0 0 60 44" aria-hidden="true" focusable="false"><path d="M6 36 2 8 18 22 30 2 42 22 58 8 54 36Z" fill="${oro}"/><rect x="6" y="36" width="48" height="6" rx="2" fill="${oro}"/><circle cx="30" cy="24" r="3" fill="#B6353B"/><circle cx="16" cy="30" r="2.2" fill="#3CB371"/><circle cx="44" cy="30" r="2.2" fill="#3CB371"/></svg>`;
}
export function lazoRosa() {
  return `<svg viewBox="0 0 40 60" aria-hidden="true" focusable="false"><path d="M20 22C8 6 14 0 20 0S32 6 20 22L6 58 2 50 16 26M20 22 34 58 38 50 24 26" fill="none" stroke="#E58FB0" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
export function ramoFlores(c1 = '#E7B3A3', c2 = '#D8B76A', hoja = '#6E9B6E') {
  return `<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><g stroke="${hoja}" stroke-width="2.4" stroke-linecap="round"><path d="M60 118 52 60M60 118 72 58M60 118 34 70M60 118 88 72"/></g>
  <path d="M40 92 60 118 80 92Z" fill="${c2}" opacity=".85"/>
  ${[[52, 50, 18, c1], [74, 48, 16, c1], [36, 64, 13, c2], [90, 66, 13, c1], [62, 32, 14, c2]].map(([x, y, s, c]) => `<use href="#tm-s-flor" x="${x - s}" y="${y - s}" width="${s * 2}" height="${s * 2}" style="color:${c}"/>`).join('')}</svg>`;
}

// ── Papá Noel en trineo con renos (cruza la pantalla cada tanto) ─────────
export function trineo() {
  const reno = (x, nariz) => `<g transform="translate(${x} 0)">
    <path d="M6 44 2 62M14 46 12 64M34 46 38 64M42 44 48 62" stroke="#6B4A2E" stroke-width="3" stroke-linecap="round" class="tm-patas"/>
    <ellipse cx="25" cy="40" rx="23" ry="11" fill="#9A6A42"/>
    <ellipse cx="22" cy="44" rx="14" ry="5" fill="#C8A07A" opacity=".7"/>
    <path d="M42 36C48 26 52 22 56 20" stroke="#9A6A42" stroke-width="8" stroke-linecap="round"/>
    <ellipse cx="60" cy="18" rx="9" ry="6.5" fill="#9A6A42"/>
    <path d="M55 12C52 4 48 2 44 0M53 8 48 6M60 12C62 4 66 1 70 0M64 6 69 5" stroke="#5A3B22" stroke-width="2" stroke-linecap="round" fill="none"/>
    <circle cx="61" cy="15" r="1.4" fill="#1d130c"/>
    <circle cx="68.5" cy="19" r="${nariz ? 3.6 : 2.4}" fill="${nariz ? '#E0414A' : '#3A2618'}"${nariz ? ' class="tm-nariz"' : ''}/>
    <path d="M38 34 46 31" stroke="#D8B76A" stroke-width="2.5"/>
    <circle cx="40" cy="36" r="2" fill="#F4D995"/></g>`;
  return `<svg viewBox="-40 -8 330 96" aria-hidden="true" focusable="false">
  <g class="tm-estela">${[[-30, 40, 2.2], [-16, 30, 1.6], [-8, 50, 1.8], [-36, 56, 1.4], [-22, 62, 2]].map(([x, y, r], i) => `<circle class="tm-titila" style="--d:${i * 0.3}s" cx="${x}" cy="${y}" r="${r}" fill="#F6D27A"/>`).join('')}</g>
  <path d="M100 56C140 44 180 34 220 34M100 58C150 50 190 44 220 46" stroke="#D8B76A" stroke-width="1.4" fill="none" opacity=".9"/>
  ${reno(186, false)}${reno(232, true)}
  <path d="M8 60C0 60 -2 70 8 72H96C104 72 110 66 110 60" fill="none" stroke="#D8B76A" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M14 30H88C96 30 100 36 98 44L94 60H18C10 60 6 50 8 40Z" fill="#B6353B"/>
  <path d="M14 30H88C96 30 100 36 98 44" fill="none" stroke="#F4D995" stroke-width="2.5"/>
  <path d="M22 44C34 50 60 50 78 44" fill="none" stroke="#F4D995" stroke-width="1.5" opacity=".8"/>
  <rect x="58" y="20" width="16" height="12" rx="2" fill="#2E8A5E"/><path d="M66 20V32M58 26H74" stroke="#F4D995" stroke-width="2"/>
  <rect x="74" y="24" width="11" height="8" rx="2" fill="#F4D995"/>
  <path d="M26 30C26 16 34 10 44 10 54 10 60 18 58 30Z" fill="#C8414A"/>
  <circle cx="44" cy="6" r="8" fill="#F3C7A6"/>
  <path d="M36 6C36 16 52 16 52 6 50 12 38 12 36 6Z" fill="#FBF5EA"/>
  <path d="M35 2C38 -8 50 -10 56 -4L60 0" fill="#C8414A"/><circle cx="60" cy="1" r="3" fill="#FBF5EA"/>
  <rect x="34" y="-1" width="21" height="5" rx="2.5" fill="#FBF5EA"/>
  <circle cx="47" cy="4" r="1.1" fill="#3A2A22"/>
  <g class="tm-saludo-trineo"><path d="M54 18 66 6" stroke="#C8414A" stroke-width="6" stroke-linecap="round"/><circle cx="67" cy="5" r="4" fill="#FBF5EA"/></g>
  <path d="M26 30H58" stroke="#FBF5EA" stroke-width="4" stroke-linecap="round"/>
  </svg>`;
}
