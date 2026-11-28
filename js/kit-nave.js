// Animación del envío del kit: los productos elegidos vuelan desde sus
// tarjetas y se cargan en una nave, que despega (mientras el pedido se guarda
// de verdad en Firestore) y aterriza en el "Panel de Gimena".
// - La nave despega recién cuando el guardado terminó bien; si falla, aterriza,
//   se cierra la animación y se devuelve el error (el pedido NO se da por hecho).
// - Con "reducir movimiento" activado en el dispositivo: solo se guarda.
// - Se puede tocar "Continuar" apenas llega al panel.

const CSS = `
.nv-ov{position:fixed;inset:0;z-index:20000;overflow:hidden;opacity:0;font-family:'Montserrat',system-ui,sans-serif;
  background:radial-gradient(120% 80% at 50% 110%,#1f5a40 0%,#0f2a1f 38%,#071510 72%,#040b08 100%);}
.nv-stars,.nv-stars2{position:absolute;left:0;top:0;width:2px;height:2px;border-radius:50%;background:transparent}
.nv-stars2{animation:nvTw 2.4s ease-in-out infinite alternate}
.nv-ov.warp .nv-stars,.nv-ov.warp .nv-stars2{animation:nvWarp .9s cubic-bezier(.5,0,.75,0) forwards}
@keyframes nvTw{from{opacity:.25}to{opacity:1}}
@keyframes nvWarp{to{transform:translateY(60vh) scaleY(6);opacity:.15}}
.nv-panel{position:absolute;left:50%;top:max(28px,9vh);transform:translateX(-50%);width:min(300px,82vw);padding:14px 16px 13px;border-radius:18px;
  background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.03));border:1px solid rgba(217,180,92,.35);
  box-shadow:0 10px 40px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.12);backdrop-filter:blur(6px);color:#f6f1e4;display:flex;gap:12px;align-items:center}
.nv-panel.llego{animation:nvPulse .9s cubic-bezier(.2,.9,.3,1.3)}
@keyframes nvPulse{0%{transform:translateX(-50%) scale(1)}35%{transform:translateX(-50%) scale(1.09);box-shadow:0 0 0 2px #d9b45c,0 0 60px 12px rgba(217,180,92,.55)}100%{transform:translateX(-50%) scale(1);box-shadow:0 0 0 1px rgba(217,180,92,.6),0 0 34px 4px rgba(74,222,128,.25)}}
.nv-mon{flex:0 0 46px;height:46px;border-radius:12px;background:#0b1f17;border:1px solid rgba(217,180,92,.4);display:grid;place-items:center;position:relative}
.nv-mon svg{width:26px;height:26px}
.nv-check{position:absolute;inset:0;display:grid;place-items:center;border-radius:12px;background:#2f7a57;opacity:0;transform:scale(.4)}
.nv-check path{stroke-dasharray:30;stroke-dashoffset:30}
.nv-panel.llego .nv-check{opacity:1;transform:scale(1);transition:all .35s cubic-bezier(.2,.9,.3,1.4)}
.nv-panel.llego .nv-check path{stroke-dashoffset:0;transition:stroke-dashoffset .45s .2s ease-out}
.nv-pt small{display:block;font-size:10px;letter-spacing:.18em;color:#d9b45c;font-weight:700}
.nv-pt b{display:block;font-size:15px;font-weight:700;margin:1px 0}
.nv-est{font-size:12.5px;color:#cfe3d6;display:flex;align-items:center;gap:6px}
.nv-est i{width:7px;height:7px;border-radius:50%;background:#d9b45c;box-shadow:0 0 8px #d9b45c;animation:nvBlink 1s infinite}
.nv-panel.llego .nv-est i{background:#4ade80;box-shadow:0 0 10px #4ade80;animation:none}
@keyframes nvBlink{50%{opacity:.25}}
.nv-nave{position:absolute;left:50%;top:58%;width:84px;height:150px;margin:-75px 0 0 -42px;will-change:transform}
.nv-cuerpo{position:absolute;inset:0;animation:nvFlota 2.2s ease-in-out infinite}
@keyframes nvFlota{50%{transform:translateY(-7px)}}
.nv-nave.temblor .nv-cuerpo{animation:nvTiembla .07s linear infinite}
@keyframes nvTiembla{0%{transform:translate(0,0)}25%{transform:translate(1.5px,-1px)}50%{transform:translate(-1.5px,1px)}75%{transform:translate(1px,1px)}}
.nv-nave svg{position:absolute;left:0;top:0;width:84px;height:130px;filter:drop-shadow(0 8px 18px rgba(0,0,0,.45))}
.nv-llama{position:absolute;left:50%;top:116px;width:24px;height:52px;margin-left:-12px;transform-origin:50% 0;transform:scaleY(.5) scaleX(.8);
  border-radius:50% 50% 50% 50%/30% 30% 70% 70%;background:linear-gradient(#fffbe8 0%,#ffd76a 25%,#ff9a2e 60%,rgba(255,90,20,0) 100%);
  filter:blur(.6px);box-shadow:0 0 22px 6px rgba(255,170,60,.45);transition:transform .35s ease}
.nv-llama::after{content:'';position:absolute;inset:0;border-radius:inherit;background:inherit;animation:nvLlama .09s linear infinite alternate}
@keyframes nvLlama{from{transform:scaleY(.86)}to{transform:scaleY(1.08)}}
.nv-nave.full .nv-llama{transform:scaleY(1.55) scaleX(1.15)}
.nv-hatch{position:absolute;left:50%;top:44px;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;pointer-events:none;opacity:0;
  box-shadow:0 0 0 0 rgba(217,180,92,.8)}
.nv-hatch.on{animation:nvHatch .45s ease-out}
@keyframes nvHatch{0%{opacity:1;box-shadow:0 0 0 0 rgba(217,180,92,.9)}100%{opacity:0;box-shadow:0 0 0 22px rgba(217,180,92,0)}}
.nv-chip{position:fixed;z-index:20002;left:0;top:0;display:flex;align-items:center;gap:7px;padding:8px 12px 8px 8px;border-radius:999px;background:#fff;color:#1d2b24;
  font:700 13px 'Montserrat',system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.28),0 0 0 2px rgba(47,122,87,.35);white-space:nowrap;max-width:230px;will-change:transform,opacity}
.nv-chip span{overflow:hidden;text-overflow:ellipsis}
.nv-chip em{font-style:normal;color:#2f7a57}
.nv-chip svg{flex:0 0 22px;height:22px}
.nv-p{position:fixed;z-index:20001;left:0;top:0;border-radius:50%;pointer-events:none;will-change:transform,opacity}
.nv-pie{position:absolute;left:16px;right:16px;bottom:max(18px,4vh);display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center}
.nv-msg{margin:0;color:#f6f1e4;font-size:clamp(17px,4.6vw,22px);font-weight:700;letter-spacing:-.01em;
  text-shadow:0 2px 14px rgba(0,0,0,.5);transition:opacity .25s}
.nv-sub{margin:0;color:#b9d3c4;font-size:13.5px;line-height:1.5;max-width:420px;min-height:1.5em}
.nv-btn{margin-top:8px;min-height:46px;padding:12px 26px;border-radius:999px;border:0;background:#d9b45c;color:#10231a;
  font:800 14px 'Montserrat',system-ui,sans-serif;cursor:pointer;opacity:0;pointer-events:none;transition:opacity .3s;box-shadow:0 8px 24px rgba(0,0,0,.35)}
.nv-btn.on{opacity:1;pointer-events:auto}
`;

const COHETE = `<svg viewBox="0 0 84 130" aria-hidden="true">
  <defs>
    <linearGradient id="nvG1" x1="0" x2="1"><stop offset="0" stop-color="#e7dfcb"/><stop offset=".45" stop-color="#fffaf0"/><stop offset="1" stop-color="#cfc5ad"/></linearGradient>
    <linearGradient id="nvG2" x1="0" x2="1"><stop offset="0" stop-color="#b48a35"/><stop offset=".5" stop-color="#e2c070"/><stop offset="1" stop-color="#a87d2c"/></linearGradient>
    <radialGradient id="nvG3" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="#9fe3bf"/><stop offset=".5" stop-color="#2f7a57"/><stop offset="1" stop-color="#123f2b"/></radialGradient>
  </defs>
  <path d="M22 78 L6 108 L8 114 L24 104 Z" fill="url(#nvG2)"/>
  <path d="M62 78 L78 108 L76 114 L60 104 Z" fill="url(#nvG2)"/>
  <path d="M42 3 C62 22 67 55 64 104 L20 104 C17 55 22 22 42 3 Z" fill="url(#nvG1)"/>
  <path d="M42 3 C50 11 56 22 59 34 L25 34 C28 22 34 11 42 3 Z" fill="#2f7a57"/>
  <rect x="20" y="86" width="44" height="7" fill="#2f7a57"/>
  <circle cx="42" cy="56" r="13" fill="url(#nvG3)" stroke="url(#nvG2)" stroke-width="4"/>
  <path d="M36 51 a7 7 0 0 1 7 -3" stroke="#e8fff2" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".8"/>
  <path d="M30 104 L54 104 L50 114 L34 114 Z" fill="#1d2b24"/>
</svg>`;

const FRASCO = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1.2" fill="#d9b45c"/><path d="M7 7 h10 a2 2 0 0 1 2 2 v10 a3 3 0 0 1 -3 3 H8 a3 3 0 0 1 -3 -3 V9 a2 2 0 0 1 2 -2z" fill="#2f7a57"/><rect x="8" y="12" width="8" height="5" rx="1" fill="#e8f2ec"/></svg>`;

const MONITOR = `<svg viewBox="0 0 24 24" fill="none" stroke="#d9b45c" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8 20.5h8M12 16.5v4"/><path d="M6 12.5l3-3 2.5 2.5L16 7.5" stroke="#4ade80"/></svg>`;

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const centro = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function estrellas(n, w, h) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (0.35 + Math.random() * 0.65).toFixed(2);
    out.push(`${Math.round(Math.random() * w)}px ${Math.round(Math.random() * h)}px 0 ${Math.random() < 0.15 ? 1 : 0}px rgba(255,248,225,${a})`);
  }
  return out.join(',');
}

function chispa(x, y, color, size, dx, dy, dur) {
  const p = document.createElement('div');
  p.className = 'nv-p';
  p.style.cssText = `width:${size}px;height:${size}px;background:${color};box-shadow:0 0 ${size * 2}px ${color};`;
  document.body.appendChild(p);
  const a = p.animate([
    { transform: `translate(${x - size / 2}px,${y - size / 2}px) scale(1)`, opacity: 1 },
    { transform: `translate(${x - size / 2 + dx}px,${y - size / 2 + dy}px) scale(.1)`, opacity: 0 },
  ], { duration: dur, easing: 'cubic-bezier(.2,.7,.3,1)' });
  a.onfinish = () => p.remove();
}

/**
 * @param {object} o
 * @param {Array<{nombre:string,cantidad:number}>} o.items  líneas del pedido
 * @param {Element[]} o.origenes  tarjetas de donde salen los productos (mismo orden)
 * @param {Element} [o.boton]  botón "Confirmar" (origen de respaldo)
 * @param {string} [o.nombre]  nombre de pila de la paciente
 * @param {() => Promise<any>} o.guardar  guarda el pedido de verdad
 */
export async function vueloKit({ items, origenes = [], boton, nombre = '', guardar }) {
  const reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducir || !Element.prototype.animate) return guardar();

  if (!document.getElementById('nvCss')) {
    const st = document.createElement('style'); st.id = 'nvCss'; st.textContent = CSS; document.head.appendChild(st);
  }
  const W = innerWidth, H = innerHeight;
  // Origen de cada producto: su tarjeta si se ve en pantalla; si no, el botón.
  const rb = boton ? boton.getBoundingClientRect() : { left: W / 2 - 60, top: H - 80, width: 120, height: 40 };
  const MAX = 7;
  const visibles = items.slice(0, items.length > MAX ? MAX - 1 : MAX);
  const lineas = visibles.map((it, k) => {
    const el = origenes[k];
    const r = el && el.getBoundingClientRect();
    const enPantalla = r && r.bottom > 20 && r.top < H - 20 && r.width > 0;
    const c = enPantalla ? centro(r) : { x: centro(rb).x + (k - (visibles.length - 1) / 2) * 26, y: centro(rb).y - k * 8 };
    return { txt: `<span>${escapar(it.nombre)}</span><em>×${it.cantidad}</em>`, c };
  });
  if (items.length > MAX) lineas.push({ txt: `<span>+${items.length - (MAX - 1)} productos más</span>`, c: centro(rb) });

  const prevOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';
  const ov = document.createElement('div');
  ov.className = 'nv-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Enviando tu pedido');
  ov.innerHTML = `
    <div class="nv-stars" style="box-shadow:${estrellas(70, W, H)}"></div>
    <div class="nv-stars2" style="box-shadow:${estrellas(40, W, H)}"></div>
    <div class="nv-panel" id="nvPanel">
      <div class="nv-mon">${MONITOR}<div class="nv-check"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg></div></div>
      <div class="nv-pt"><small>ESPACIO MIMART</small><b>Panel de Gimena</b><span class="nv-est"><i></i><span id="nvEst">Esperando tu pedido…</span></span></div>
    </div>
    <div class="nv-nave" id="nvNave"><div class="nv-cuerpo">${COHETE}<div class="nv-llama"></div><div class="nv-hatch" id="nvHatch"></div></div></div>
    <div class="nv-pie">
      <p class="nv-msg" id="nvMsg" aria-live="polite">Cargando tus productos en la nave…</p>
      <p class="nv-sub" id="nvSub"></p>
      <button type="button" class="nv-btn" id="nvBtn">Continuar</button>
    </div>`;
  document.body.appendChild(ov);
  const $ = (id) => ov.querySelector('#' + id);
  const nave = $('nvNave'), panel = $('nvPanel'), msg = $('nvMsg'), sub = $('nvSub'), hatch = $('nvHatch');
  const decir = (t, s) => { msg.textContent = t; if (s !== undefined) sub.textContent = s; };

  // El guardado real arranca ya, en paralelo con la carga.
  const guardado = Promise.resolve().then(guardar).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));

  const fondo = ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'ease-out', fill: 'forwards' });
  nave.animate([{ transform: 'translateY(60px) scale(.7)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], { duration: 650, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'backwards' });
  await esperar(260);

  // 1) Los productos vuelan en arco y entran por la escotilla.
  const destino = () => centro(hatch.getBoundingClientRect());
  const vuelos = lineas.map((l, k) => new Promise((res) => {
    const chip = document.createElement('div');
    chip.className = 'nv-chip';
    chip.innerHTML = FRASCO + l.txt;
    document.body.appendChild(chip);
    const cw = chip.offsetWidth, ch = chip.offsetHeight;
    const x0 = Math.max(8, Math.min(W - cw - 8, l.c.x - cw / 2)), y0 = l.c.y - ch / 2;
    setTimeout(() => {
      const d = destino();
      const x1 = d.x - cw / 2, y1 = d.y - ch / 2;
      const mx = (x0 + x1) / 2 + (k % 2 ? 50 : -50), my = Math.min(y0, y1) - 70 - k * 6;
      const a = chip.animate([
        { transform: `translate(${x0}px,${y0}px) scale(1) rotate(0deg)`, opacity: 1, offset: 0 },
        { transform: `translate(${x0}px,${y0 - 14}px) scale(1.08) rotate(${k % 2 ? 4 : -4}deg)`, opacity: 1, offset: 0.14 },
        { transform: `translate(${mx}px,${my}px) scale(.82) rotate(${k % 2 ? -8 : 8}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${x1}px,${y1}px) scale(.12) rotate(0deg)`, opacity: 0.2, offset: 1 },
      ], { duration: 980, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' });
      a.onfinish = () => {
        chip.remove();
        hatch.classList.remove('on'); void hatch.offsetWidth; hatch.classList.add('on');
        nave.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07,.95)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
        const c = destino();
        for (let j = 0; j < 6; j++) { const ang = Math.random() * Math.PI * 2; chispa(c.x, c.y, '#f3d68a', 4, Math.cos(ang) * 26, Math.sin(ang) * 26, 420); }
        res();
      };
    }, 120 + k * 170);
  }));
  await Promise.all(vuelos);
  decir('Todo a bordo ✓', '');

  // 2) Espera el guardado real (si tarda, la nave queda en espera con el motor encendido).
  let lento = setTimeout(() => decir('Conectando con el panel de Gimena…'), 700);
  const r = await guardado;
  clearTimeout(lento);

  const cerrar = async () => {
    const a = ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-in', fill: 'forwards' });
    await a.finished.catch(() => {});
    ov.remove();
    document.documentElement.style.overflow = prevOverflow;
  };

  if (!r.ok) {
    decir('No pudimos enviar tu pedido', 'Revisá tu conexión e intentá de nuevo.');
    nave.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(70px) scale(.85)', opacity: 0 }], { duration: 700, easing: 'ease-in', fill: 'forwards' });
    await esperar(1500);
    await cerrar();
    throw r.e;
  }

  // 3) Despegue: temblor, motor a fondo y vuelo con estela hasta el panel.
  decir('¡Despegando!', 'Tu pedido va camino al panel de Gimena');
  nave.classList.add('temblor', 'full');
  await esperar(520);
  nave.classList.remove('temblor');
  ov.classList.add('warp');
  const n0 = centro(nave.getBoundingClientRect());
  const pr = panel.getBoundingClientRect();
  const dx = centro(pr).x - n0.x, dy = (pr.top + pr.height / 2) - n0.y;
  const vuelo = nave.animate([
    { transform: 'translate(0,0) rotate(0deg) scale(1)', offset: 0 },
    { transform: `translate(${-18}px,${dy * 0.12}px) rotate(-6deg) scale(.98)`, offset: 0.18 },
    { transform: `translate(${dx * 0.4 + 26}px,${dy * 0.55}px) rotate(5deg) scale(.72)`, offset: 0.55 },
    { transform: `translate(${dx}px,${dy + 8}px) rotate(0deg) scale(.26)`, opacity: 1, offset: 0.93 },
    { transform: `translate(${dx}px,${dy}px) rotate(0deg) scale(.12)`, opacity: 0, offset: 1 },
  ], { duration: 1250, easing: 'cubic-bezier(.55,.02,.3,1)', fill: 'forwards' });
  let volando = true;
  const COLORES = ['#fff3c4', '#ffc85a', '#ff9a2e', '#f6f1e4'];
  const estela = () => {
    if (!volando) return;
    const rn = nave.getBoundingClientRect();
    const x = rn.left + rn.width / 2, y = rn.top + rn.height * 0.84;
    const s = Math.max(3, rn.width / 9);
    chispa(x + (Math.random() - 0.5) * s, y, COLORES[(Math.random() * 4) | 0], s * (0.6 + Math.random() * 0.7), (Math.random() - 0.5) * 30, 30 + Math.random() * 50, 520 + Math.random() * 300);
    requestAnimationFrame(estela);
  };
  requestAnimationFrame(estela);
  await vuelo.finished.catch(() => {});
  volando = false;
  ov.classList.remove('warp');
  ov.querySelectorAll('.nv-stars,.nv-stars2').forEach((e) => e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' }));

  // 4) Llegada: el panel se ilumina y confirma.
  panel.classList.add('llego');
  $('nvEst').textContent = 'Nuevo pedido recibido';
  const pc = centro(panel.getBoundingClientRect());
  for (let j = 0; j < 22; j++) {
    const ang = (j / 22) * Math.PI * 2 + Math.random() * 0.3, dist = 70 + Math.random() * 70;
    chispa(pc.x, pc.y, j % 3 ? '#d9b45c' : '#4ade80', 5 + Math.random() * 4, Math.cos(ang) * dist, Math.sin(ang) * dist * 0.7, 700 + Math.random() * 400);
  }
  decir(`¡Listo${nombre ? ', ' + nombre : ''}! Tu pedido llegó`, 'Gimena ya lo ve en su panel. Te avisamos por WhatsApp cuando tu kit esté listo.');
  const btn = $('nvBtn');
  btn.classList.add('on');
  btn.focus({ preventScroll: true });
  await Promise.race([esperar(3200), new Promise((res) => { btn.onclick = res; })]);
  await cerrar();
  return r.v;
}
