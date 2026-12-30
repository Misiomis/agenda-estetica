// Cuadros de diálogo propios de Espacio Mimar T (reemplazan confirm/prompt/alert
// nativos). Devuelven promesas:
//   await mimarConfirmar('¿Borrar?')                       → true / false
//   await mimarConfirmar({ titulo, texto, si, no, tono, icono })
//   await mimarPedir('Motivo:')                            → texto / null
//   await mimarPedir({ titulo, texto, etiqueta, valor, placeholder, tipo, obligatorio, si })
//   await mimarAviso('Listo') / mimarAviso({ titulo, texto, tono })
// tono: 'normal' | 'peligro' | 'whatsapp'. Se cierra con Esc o tocando afuera (= cancelar).
(function () {
  if (window.mimarConfirmar) return;
  const CSS = `
.mdlg-fondo{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:18px;
  background:rgba(18,30,24,.46);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);animation:mdlg-in .16s ease-out}
.mdlg{position:relative;width:min(440px,100%);max-height:calc(100vh - 36px);overflow:auto;background:#FFFFFF;color:#20382B;
  border-radius:20px;box-shadow:0 30px 80px rgba(10,24,16,.32),0 2px 6px rgba(10,24,16,.08);padding:26px 24px 20px;
  font-family:inherit;text-align:center;animation:mdlg-pop .2s cubic-bezier(.2,.9,.3,1.2)}
.mdlg-ico{width:54px;height:54px;margin:0 auto 12px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:#E6EFE8;color:#2D4A32}
.mdlg-ico svg{width:26px;height:26px}
.mdlg.peligro .mdlg-ico{background:#F8E7E6;color:#AD2E2E}
.mdlg.whatsapp .mdlg-ico{background:#E3F4EA;color:#1F8A57}
.mdlg h3{margin:0 0 6px;font-family:'Playfair Display',Georgia,serif;font-weight:600;font-size:1.32em;line-height:1.25;color:#20382B}
.mdlg p{margin:0 auto;max-width:36ch;color:#526358;font-size:14.5px;line-height:1.5;white-space:pre-line}
.mdlg p b{color:#20382B}
.mdlg-campo{margin-top:16px;text-align:left}
.mdlg-campo label{display:block;font-size:12.5px;font-weight:600;color:#526358;margin:0 0 6px}
.mdlg-campo input,.mdlg-campo textarea{width:100%;box-sizing:border-box;border:1.5px solid #C9D2CB;border-radius:12px;padding:11px 13px;
  font:inherit;font-size:15px;color:#20382B;background:#FBFAF6;transition:border-color .15s,box-shadow .15s}
.mdlg-campo textarea{min-height:84px;resize:vertical}
.mdlg-campo input:focus,.mdlg-campo textarea:focus{outline:none;border-color:#2D4A32;box-shadow:0 0 0 3px rgba(45,74,50,.14);background:#fff}
.mdlg-error{min-height:18px;margin-top:6px;font-size:12.5px;color:#AD2E2E;text-align:left}
.mdlg-pie{display:flex;gap:10px;margin-top:20px}
.mdlg-pie button{flex:1;min-height:46px;border-radius:13px;font:inherit;font-size:14.5px;font-weight:600;cursor:pointer;padding:10px 14px;
  transition:background .15s,border-color .15s,transform .12s,box-shadow .15s;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.mdlg-pie button:active{transform:scale(.98)}
.mdlg-no{background:#fff;border:1.5px solid #C9D2CB;color:#20382B}
.mdlg-no:hover{background:#F3F5F1;border-color:#7C8D81}
.mdlg-si{background:#2D4A32;border:1.5px solid #2D4A32;color:#fff;box-shadow:0 6px 16px rgba(45,74,50,.22)}
.mdlg-si:hover{background:#223B28}
.mdlg.peligro .mdlg-si{background:#AD2E2E;border-color:#AD2E2E;box-shadow:0 6px 16px rgba(173,46,46,.22)}
.mdlg.peligro .mdlg-si:hover{background:#922424}
.mdlg.whatsapp .mdlg-si{background:#1F8A57;border-color:#1F8A57;box-shadow:0 6px 16px rgba(31,138,87,.25)}
.mdlg.whatsapp .mdlg-si:hover{background:#18764A}
.mdlg-pie button:focus-visible{outline:3px solid rgba(45,74,50,.35);outline-offset:2px}
.mdlg-pie button svg{width:17px;height:17px}
@media (max-width:480px){.mdlg{padding:22px 18px 16px;border-radius:18px}.mdlg-pie{flex-direction:column-reverse}}
@keyframes mdlg-in{from{opacity:0}}
@keyframes mdlg-pop{from{opacity:0;transform:translateY(10px) scale(.97)}}
@media (prefers-reduced-motion:reduce){.mdlg-fondo,.mdlg{animation:none}}`;
  const ICONOS = {
    pregunta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17.2h.01"/></svg>',
    peligro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12.2A2 2 0 0 0 8.5 21h7a2 2 0 0 0 2-1.8L18.5 7M9 7V4.8A1.8 1.8 0 0 1 10.8 3h2.4A1.8 1.8 0 0 1 15 4.8V7"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.2A9.7 9.7 0 0 0 3.6 16.7L2.3 21.7l5.1-1.3A9.7 9.7 0 1 0 12 2.2Zm0 17.7a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 19.9Zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 5 5 0 0 0 1 2.6 11 11 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .1-1.2c0-.1-.2-.2-.5-.3Z"/></svg>',
    lapiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9.2"/><path d="M12 11v5.5M12 7.6h.01"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
  };
  const PELIGRO = /\b(eliminar|borrar|revertir|quitar|descartar)\b|no se puede deshacer/i;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function estilos() { if (document.getElementById('mdlg-css')) return; const s = document.createElement('style'); s.id = 'mdlg-css'; s.textContent = CSS; document.head.appendChild(s); }
  // Si el texto viene de un confirm viejo («¿Algo?\nDetalle»), la primera línea es el título.
  function partir(t) { const l = String(t || '').split('\n'); const titulo = l.shift().trim(); return { titulo, texto: l.join('\n').trim() }; }

  function abrir(o) {
    estilos();
    return new Promise((resolver) => {
      const previo = document.activeElement;
      const tono = o.tono || 'normal';
      const fondo = document.createElement('div'); fondo.className = 'mdlg-fondo';
      const campo = o.campo ? `<div class="mdlg-campo">${o.campo.etiqueta ? `<label for="mdlg-in">${esc(o.campo.etiqueta)}</label>` : ''}
        ${o.campo.multilinea ? `<textarea id="mdlg-in" placeholder="${esc(o.campo.placeholder || '')}">${esc(o.campo.valor || '')}</textarea>` : `<input id="mdlg-in" type="text" ${o.campo.tipo === 'numero' ? 'inputmode="decimal"' : ''} value="${esc(o.campo.valor || '')}" placeholder="${esc(o.campo.placeholder || '')}" autocomplete="off">`}
        <div class="mdlg-error" aria-live="polite"></div></div>` : '';
      fondo.innerHTML = `<div class="mdlg ${tono}" role="${o.soloAviso ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="mdlg-t" ${o.texto ? 'aria-describedby="mdlg-d"' : ''}>
        <div class="mdlg-ico" aria-hidden="true">${ICONOS[o.icono] || ICONOS[tono === 'peligro' ? 'peligro' : tono === 'whatsapp' ? 'whatsapp' : (o.campo ? 'lapiz' : o.soloAviso ? 'info' : 'pregunta')]}</div>
        <h3 id="mdlg-t">${esc(o.titulo)}</h3>${o.texto ? `<p id="mdlg-d">${o.html ? o.texto : esc(o.texto)}</p>` : ''}${campo}
        <div class="mdlg-pie">${o.soloAviso ? '' : `<button type="button" class="mdlg-no">${esc(o.no || 'Cancelar')}</button>`}<button type="button" class="mdlg-si">${tono === 'whatsapp' ? ICONOS.ok : ''}${esc(o.si || 'Aceptar')}</button></div></div>`;
      const inp = fondo.querySelector('#mdlg-in'), err = fondo.querySelector('.mdlg-error');
      const cerrar = (v) => { document.removeEventListener('keydown', tecla, true); fondo.remove(); try { previo && previo.focus && previo.focus({ preventScroll: true }); } catch (e) { /* nada */ } resolver(v); };
      const aceptar = () => {
        if (!inp) return cerrar(true);
        const v = inp.value.trim();
        if (o.campo.obligatorio && !v) { err.textContent = o.campo.mensajeVacio || 'Completá este dato para seguir.'; inp.focus(); return; }
        cerrar(v);
      };
      const cancelar = () => cerrar(o.soloAviso ? true : (inp ? null : false));
      const tecla = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); cancelar(); }
        else if (e.key === 'Enter' && (!inp || inp.tagName !== 'TEXTAREA') && document.activeElement !== fondo.querySelector('.mdlg-no')) { e.preventDefault(); aceptar(); }
        else if (e.key === 'Tab') { const f = [...fondo.querySelectorAll('input,textarea,button')]; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
      };
      fondo.querySelector('.mdlg-si').addEventListener('click', aceptar);
      const no = fondo.querySelector('.mdlg-no'); if (no) no.addEventListener('click', cancelar);
      fondo.addEventListener('mousedown', (e) => { if (e.target === fondo) cancelar(); });
      if (inp) inp.addEventListener('input', () => { err.textContent = ''; });
      document.addEventListener('keydown', tecla, true);
      document.body.appendChild(fondo);
      (inp || fondo.querySelector(tono === 'peligro' ? '.mdlg-no' : '.mdlg-si') || fondo.querySelector('.mdlg-si')).focus();
      if (inp && inp.select) inp.select();
    });
  }
  const norm = (o) => (typeof o === 'string' ? partir(o) : { ...o });

  window.mimarConfirmar = (o) => {
    const x = norm(o);
    if (!x.tono && PELIGRO.test(x.titulo + ' ' + (x.texto || ''))) x.tono = 'peligro';
    if (!x.si) x.si = x.tono === 'peligro' ? (/(borrar)/i.test(x.titulo) ? 'Sí, borrar' : 'Sí, eliminar') : 'Sí, confirmar';
    if (!x.no) x.no = 'Cancelar';
    return abrir(x);
  };
  window.mimarPedir = (o) => {
    const x = norm(o);
    if (typeof o === 'string') { x.campo = { etiqueta: '', obligatorio: false }; if (!x.texto) { x.texto = ''; } }
    x.campo = { ...(x.campo || {}), ...(o.etiqueta !== undefined ? { etiqueta: o.etiqueta } : {}), ...(o.valor !== undefined ? { valor: o.valor } : {}), ...(o.placeholder !== undefined ? { placeholder: o.placeholder } : {}), ...(o.tipo ? { tipo: o.tipo } : {}), ...(o.obligatorio ? { obligatorio: true } : {}), ...(o.multilinea ? { multilinea: true } : {}) };
    if (!x.si) x.si = 'Continuar';
    return abrir(x);
  };
  window.mimarAviso = (o) => { const x = norm(o); x.soloAviso = true; if (!x.si) x.si = 'Entendido'; return abrir(x); };
})();
