/* RoyalShess - 4 ESTILOS DE PIEZAS DE TERMINAL (para Hyprland UI)
   ---------------------------------------------------------------------
   Cero emojis, cero fuentes Unicode del sistema. Cuatro sets intercambiables
   desde Ajustes para que cada jugador elija la lectura que mas le guste:
     1. hypr_vec : Vector CRT + Trama ASCII (silueta luminosa + nucleo ##/===)
     2. hypr_mat : Matriz Silueta 9x9 (estilo Effulgence puro sin bordes / \ [])
     3. hypr_rog : Roguelike Terminal ([K] {Q} |T| <A> |C| (P), adapta ES/EN)
     4. hypr_var : ASCII Altura Variable (Peon 3 filas, Alfil aguja, Torre almenas) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RSAscii = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  // --- Set A (hypr_var): ASCII puro con alturas y densidades bien diferenciadas
  const MAT_VAR = {
    p: [
      '       ',
      '       ',
      '  (o)  ',
      '  /#\\  ',
      '  ===  ',
    ],
    r: [
      '       ',
      '[#] [#]',
      ' |###| ',
      ' |###| ',
      '[#####]',
    ],
    n: [
      '  ,_^_ ',
      ' <o###\\',
      '   /##|',
      '  /###|',
      ' [====]',
    ],
    b: [
      '   +   ',
      '  /^\\  ',
      '  |#|  ',
      '  /#\\  ',
      '  ===  ',
    ],
    q: [
      '*  ^  *',
      '\\##|##/',
      ' \\###/ ',
      '  |#|  ',
      ' [===] ',
    ],
    k: [
      '  -+-  ',
      ' [###] ',
      ' | + | ',
      ' |###| ',
      '[#####]',
    ],
  };

  // --- Set B (hypr_rog): Roguelike moderno (Cogmind / Brogue) con letra gigante + corona ASCII
  const MAT_ROG = {
    p: { top: '.',     l: '(', r: ')', bot: '---', es: 'P', en: 'P' },
    n: { top: '/^>',   l: '|', r: '|', bot: '===', es: 'C', en: 'N' },
    b: { top: '+',     l: '<', r: '>', bot: '===', es: 'A', en: 'B' },
    r: { top: '[#_#]', l: '|', r: '|', bot: '[===]', es: 'T', en: 'R' },
    q: { top: '* ^ *', l: '{', r: '}', bot: '[===]', es: 'Q', en: 'Q' },
    k: { top: '-+-',   l: '[', r: ']', bot: '[###]', es: 'K', en: 'K' },
  };

  // --- Set C (hypr_mat): Matriz 9x9 estilo Effulgence recortando siluetas Staunton limpias
  const MAT_9X9 = {
    p: [
      '         ',
      '         ',
      '   ooo   ',
      '   ooo   ',
      '    #    ',
      '   ###   ',
      '  #####  ',
      '         ',
    ],
    r: [
      ' #  #  # ',
      ' ####### ',
      '  #####  ',
      '  #####  ',
      '  #####  ',
      ' ####### ',
      '#########',
      '         ',
    ],
    n: [
      '   ^^#   ',
      '  o##### ',
      ' ####### ',
      '    #### ',
      '   ##### ',
      '  ###### ',
      '#########',
      '         ',
    ],
    b: [
      '    +    ',
      '   ###   ',
      '  ##/##  ',
      '  #####  ',
      '   ###   ',
      '   ###   ',
      ' ####### ',
      '         ',
    ],
    q: [
      '*  * *  *',
      ' #  #  # ',
      ' ####### ',
      '  #####  ',
      '   ###   ',
      '  #####  ',
      '#########',
      '         ',
    ],
    k: [
      '    +    ',
      '   +++   ',
      '    +    ',
      ' ####### ',
      ' ###+### ',
      '  #####  ',
      '#########',
      '         ',
    ],
  };

  const PAL = {
    w: { spark: '#ffffff', core: '#57f2ff', edge: '#7aa2f7', fill: 'rgba(87,242,255,0.16)', stroke: '#57f2ff' },
    b: { spark: '#fff099', core: '#ffa226', edge: '#ff3b6b', fill: 'rgba(255,59,107,0.18)', stroke: '#ff496c' },
  };

  let currentStyle = 'hypr_vec';
  const CACHE = {};

  function escXml(s) {
    return String(s).replace(/[&<>]/g, function (ch) {
      return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;';
    });
  }

  function setStyle(id) {
    if (id === 'hypr_vec' || id === 'hypr_mat' || id === 'hypr_rog' || id === 'hypr_var') {
      currentStyle = id;
    } else {
      currentStyle = 'hypr_vec';
    }
  }

  function getStyle() {
    return currentStyle;
  }

  function getLang() {
    return (typeof window !== 'undefined' && window.RSI18N && window.RSI18N.getLang)
      ? window.RSI18N.getLang()
      : 'es';
  }

  function renderVar(type, pal) {
    const rows = MAT_VAR[type] || MAT_VAR.p;
    let cells = '';
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const y = 24 + r * 15.5;
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === ' ') continue;
        const x = 14 + c * 12;
        const fill = '+*^o'.indexOf(ch) !== -1 ? pal.spark : ('#='.indexOf(ch) !== -1 ? pal.core : pal.edge);
        cells += `<text x="${x}" y="${y}" fill="${fill}">${escXml(ch)}</text>`;
      }
    }
    return `<g font-family="JetBrains Mono, ui-monospace, Consolas, monospace" font-size="16.5" font-weight="800" text-anchor="middle">${cells}</g>`;
  }

  function renderRog(type, pal, lang) {
    const d = MAT_ROG[type] || MAT_ROG.p;
    const letter = lang === 'en' ? d.en : d.es;
    const lSize = type === 'p' ? '33' : '39';
    const topCol = (type === 'k' || type === 'q') ? pal.spark : pal.edge;
    const midCol = type === 'k' ? pal.spark : pal.core;
    return `<g font-family="JetBrains Mono, ui-monospace, Consolas, monospace" font-weight="800" text-anchor="middle">` +
      `<text x="50" y="23" font-size="15" fill="${topCol}" letter-spacing="1">${escXml(d.top)}</text>` +
      `<text x="19" y="61" font-size="25" fill="${pal.edge}">${escXml(d.l)}</text>` +
      `<text x="50" y="64" font-size="${lSize}" fill="${midCol}">${letter}</text>` +
      `<text x="81" y="61" font-size="25" fill="${pal.edge}">${escXml(d.r)}</text>` +
      `<text x="50" y="86" font-size="13.5" fill="${pal.edge}" letter-spacing="1">${escXml(d.bot)}</text>` +
      `</g>`;
  }

  function renderMat(type, pal) {
    const rows = MAT_9X9[type] || MAT_9X9.p;
    let cells = '';
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const y = 16 + r * 11;
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === ' ') continue;
        const x = 10 + c * 10;
        const fill = '+*^o/'.indexOf(ch) !== -1 ? pal.spark : (c >= 6 ? pal.edge : pal.core);
        cells += `<text x="${x}" y="${y}" fill="${fill}">${escXml(ch)}</text>`;
      }
    }
    return `<g font-family="JetBrains Mono, ui-monospace, Consolas, monospace" font-size="12.5" font-weight="900" text-anchor="middle">${cells}</g>`;
  }

  function renderVec(type, pal) {
    const f = pal.fill, s = pal.stroke, h = pal.spark, c = pal.core;
    const mono = 'font-family="JetBrains Mono, ui-monospace, Consolas, monospace" font-weight="800" text-anchor="middle"';
    if (type === 'r') {
      return `<path d="M26 22 H38 V32 H44 V22 H56 V32 H62 V22 H74 V42 L66 48 V74 L74 82 H26 L34 74 V48 L26 42 Z" fill="${f}" stroke="${s}" stroke-width="3.8" stroke-linejoin="round"/>` +
        `<text x="50" y="66" font-size="14" fill="${c}" ${mono}>###</text>`;
    }
    if (type === 'n') {
      return `<path d="M26 82 H74 L70 44 C70 28 56 18 42 20 L34 14 L32 26 L20 40 L26 48 L40 42 L34 72 L26 74 Z" fill="${f}" stroke="${s}" stroke-width="3.8" stroke-linejoin="round"/>` +
        `<circle cx="41" cy="31" r="3.2" fill="${h}"/>` +
        `<text x="54" y="66" font-size="13" fill="${c}" ${mono}>##</text>`;
    }
    if (type === 'b') {
      return `<circle cx="50" cy="17" r="5" fill="${h}"/>` +
        `<path d="M50 24 C34 34 32 54 38 72 L28 82 H72 L62 72 C68 54 66 34 50 24 Z" fill="${f}" stroke="${s}" stroke-width="3.8" stroke-linejoin="round"/>` +
        `<line x1="43" y1="45" x2="57" y2="35" stroke="${h}" stroke-width="3.6" stroke-linecap="round"/>` +
        `<text x="50" y="71" font-size="12.5" fill="${c}" ${mono}>#</text>`;
    }
    if (type === 'q') {
      return `<path d="M18 30 L32 68 L26 82 H74 L68 68 L82 30 L63 48 L50 22 L37 48 Z" fill="${f}" stroke="${s}" stroke-width="3.8" stroke-linejoin="round"/>` +
        `<circle cx="18" cy="26" r="3.5" fill="${h}"/><circle cx="50" cy="18" r="4" fill="${h}"/><circle cx="82" cy="26" r="3.5" fill="${h}"/>` +
        `<text x="50" y="72" font-size="13" fill="${c}" ${mono}>===</text>`;
    }
    if (type === 'k') {
      return `<path d="M50 9 V25 M42 17 H58" stroke="${h}" stroke-width="4.6" stroke-linecap="round"/>` +
        `<path d="M26 82 H74 L70 40 L56 48 L50 32 L44 48 L30 40 Z" fill="${f}" stroke="${s}" stroke-width="3.8" stroke-linejoin="round"/>` +
        `<text x="50" y="71" font-size="14" fill="${h}" ${mono}>+#+</text>`;
    }
    // Peon (compacto, notoriamente mas bajo que Rey/Dama)
    return `<circle cx="50" cy="38" r="11.5" fill="${f}" stroke="${s}" stroke-width="3.8"/>` +
      `<path d="M33 82 L41 54 L59 54 L67 82 Z" fill="${f}" stroke="${s}" stroke-width="3.8" stroke-linejoin="round"/>` +
      `<text x="50" y="75" font-size="12.5" fill="${c}" ${mono}>##</text>`;
  }

  function svg(type, side, forcedStyle) {
    const st = forcedStyle || currentStyle;
    const s = side === 'b' ? 'b' : 'w';
    const lang = st === 'hypr_rog' ? getLang() : 'any';
    const key = st + '_' + type + '_' + s + '_' + lang;
    if (CACHE[key]) return CACHE[key];

    const pal = PAL[s];
    let body = '';
    if (st === 'hypr_var') body = renderVar(type, pal);
    else if (st === 'hypr_rog') body = renderRog(type, pal, lang);
    else if (st === 'hypr_mat') body = renderMat(type, pal);
    else body = renderVec(type, pal);

    const out = `<svg class="ascii-svg ascii-${s}" viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
    CACHE[key] = out;
    return out;
  }

  function isHypr() {
    return typeof document !== 'undefined' &&
      document.body &&
      document.body.classList.contains('theme-hypr');
  }

  return { svg, isHypr, setStyle, getStyle };
});
