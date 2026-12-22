/* RoyalShess */
(function () {
  const cv = document.createElement('canvas');
  cv.id = 'bgfx';
  document.body.prepend(cv);
  const g = cv.getContext('2d');

  // segundo canvas POR ENCIMA de la UI: estallidos de final de partida
  const fxcv = document.createElement('canvas');
  fxcv.id = 'fxfx';
  document.body.appendChild(fxcv);
  const fg = fxcv.getContext('2d');

  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);   // tope de DPR: rendimiento
    W = window.innerWidth; H = window.innerHeight;
    for (const [c, cx] of [[cv, g], [fxcv, fg]]) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }
  window.addEventListener('resize', resize);
  resize();

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  // escena procedural
  // tipos de forma disponibles; cada escena sortea 1-3 de ellos
  const KINDS = ['tri', 'diamond', 'hex', 'ring', 'dot'];
  const HUES  = [222, 252, 282, 200, 318, 168];   // azul, índigo, violeta, cian, magenta, verde-azul
  let scene = null, shapes = [];
  let themePal = null;   // paleta forzada por el tema del cliente

  // corrupcion de pesadilla: la escena sigue siendo la normal, pero las formas
  // se glitchean a ratos con el color del deep al que te enfrentas y vuelven en si
  const CORRUPT_HUES = { blue: 224, green: 135, red: 355 };
  let corrupt = null;

  function setCorruption(c) {
    corrupt = CORRUPT_HUES[c] != null ? c : null;
  }

  /* Paleta del fondo por tema. Sin entrada aqui (neon) el fondo sortea sus
     propios colores. Campos: hues/sat como siempre; `lum` es la luminosidad
     del degradado de fondo (los temas CLAROS la suben y ademas necesitan
     `shapeL` para oscurecer las formas y `vig` para que la viñeta no ennegrezca
     los bordes). `glowL` es la de los resplandores. */
  const THEME_PAL = {
    hypr:      { hues: [192, 232, 272], sat: [68, 88], lum: [3, 6], glowL: 54, ascii: true },
    chesscom:  { hues: [78, 95, 110],   sat: [16, 30] },
    crt:       { hues: [135, 145, 155], sat: [55, 80] },
    madera:    { hues: [24, 32, 40],    sat: [30, 48], lum: [8, 12] },
    synthwave: { hues: [288, 315, 192], sat: [62, 85], lum: [8, 13], glowL: 62 },
    oro:       { hues: [40, 45, 50],    sat: [42, 66], lum: [5, 8] },
    artico:    { hues: [196, 205, 215], sat: [16, 32], lum: [93, 89],
                 glowL: 55, shapeL: 38, vig: [90, 125, 155] },
  };
  const ASCII_GLYPHS = ['#', '+', '*', ':', '=', '%', '~', '/', '^', ';'];

  function setTheme(name) {
    themePal = THEME_PAL[name] || null;
    newScene();
  }

  function newScene() {
    const kinds = [pick(KINDS)];
    while (Math.random() < 0.6 && kinds.length < 3) {
      const k = pick(KINDS);
      if (!kinds.includes(k)) kinds.push(k);
    }
    scene = {
      hue: themePal ? pick(themePal.hues) + rnd(-8, 8) : pick(HUES) + rnd(-12, 12),
      spread: rnd(16, 46),
      sat: themePal ? rnd(themePal.sat[0], themePal.sat[1]) : rnd(40, 62),
      flow: rnd(0, Math.PI * 2),
      drift: rnd(0.03, 0.12),
      speed: rnd(9, 24),
      glows: Math.random() < 0.5 ? 2 : 3,
      wire: rnd(0.25, 0.8),
      vig: rnd(0.22, 0.4),   // viñeta suave: fuerte se veía como fondo cortado
    };
    shapes = [];
    const n = Math.round(rnd(24, 44));
    for (let i = 0; i < n; i++) {
      const depth = rnd(0.35, 1.3);     
      shapes.push({
        x: Math.random(), y: Math.random(),
        s: rnd(12, 74) * depth,
        r: rnd(0, Math.PI * 2), vr: rnd(-0.22, 0.22),
        depth,
        a: rnd(0.03, 0.09) * (1.7 - depth * 0.5),
        k: pick(kinds),
        h: rnd(-scene.spread / 2, scene.spread / 2),
        wob: rnd(0, Math.PI * 2), wobA: rnd(0, 12),   
        wire: Math.random() < scene.wire,
        ch: pick(ASCII_GLYPHS),
      });
    }
  }
  newScene();   // escena inicial al cargar

  let intensity = 0, target = 0, tPrev = performance.now(), tAcc = rnd(0, 900);

  // subida de la torre: el tablero no se mueve, cae el mundo. Las formas bajan
  // con velocidad proporcional a su profundidad (paralaje) y unas estelas
  // verticales venden la aceleracion. Envolvente seno: arranca, cruza, frena
  let ascent = null;   // { t, dur } en segundos
  const streaks = [];
  function ascend(durMs) {
    ascent = { t: 0, dur: Math.max(0.3, (durMs || 1800) / 1000) };
  }

  function poly(ctx2, k, s) {
    ctx2.beginPath();
    for (let i = 0; i < k; i++) {
      const an = (i / k) * Math.PI * 2;
      i ? ctx2.lineTo(Math.cos(an) * s, Math.sin(an) * s)
        : ctx2.moveTo(Math.cos(an) * s, Math.sin(an) * s);
    }
    ctx2.closePath();
  }

  // estallido de final de partida o captura: ~1 s
  const sparks = [];
  function burst(px, py, hue, count) {
    const n = count || 70;
    const isAscii = !!(themePal && themePal.ascii);
    for (let i = 0; i < n; i++) {
      const an = rnd(0, Math.PI * 2), sp = rnd(count ? 80 : 140, count ? 360 : 640);
      sparks.push({
        x: px, y: py,
        vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - rnd(0, count ? 80 : 140),
        s: rnd(3, 10), r: rnd(0, Math.PI * 2), vr: rnd(-7, 7),
        h: hue + rnd(-16, 16),
        life: 1, decay: rnd(count ? 1.5 : 0.9, count ? 2.4 : 1.7),
        k: Math.random() < 0.5 ? 3 : 4,
        ch: isAscii ? pick(ASCII_GLYPHS) : null,
      });
    }
  }

  function drawSparks(dt) {
    fg.clearRect(0, 0, W, H);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life -= dt * p.decay;
      if (p.life <= 0) { sparks.splice(i, 1); continue; }
      p.vy += 560 * dt;                        
      p.vx *= 1 - 1.2 * dt;                     
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      fg.save();
      fg.translate(p.x, p.y);
      fg.globalAlpha = Math.max(0, Math.min(1, p.life));
      fg.fillStyle = `hsl(${p.h} 95% 68%)`;
      fg.shadowColor = `hsl(${p.h} 95% 62%)`; fg.shadowBlur = 10;
      if (p.ch) {
        fg.font = `700 ${Math.round(11 + p.s * 1.15)}px "JetBrains Mono", Consolas, monospace`;
        fg.textAlign = 'center'; fg.textBaseline = 'middle';
        fg.fillText(p.ch, 0, 0);
      } else {
        fg.rotate(p.r);
        poly(fg, p.k, p.s);
        fg.fill();
      }
      fg.restore();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { tPrev = now; return; }              
    const dt = Math.min(0.05, (now - tPrev) / 1000); tPrev = now;

    intensity += (target - intensity) * Math.min(1, dt * 2);
    tAcc += dt * (0.5 + intensity * 2);

    // fase de la subida: 0 quieto, 1 velocidad punta a mitad de viaje
    let asc = 0;
    if (ascent) {
      ascent.t += dt;
      const p = ascent.t / ascent.dur;
      if (p >= 1) ascent = null;
      else asc = Math.sin(p * Math.PI);
    }
    const hue = scene.hue + Math.sin(tAcc * 0.11) * 10 + intensity * 46;  
    const spd = 1 + intensity * 2.2;
    const flow = scene.flow + Math.sin(tAcc * scene.drift) * 0.8;         
    const fx = Math.cos(flow), fy = Math.sin(flow);

    // gradiente de fondo orientado según el flujo de la escena
    const gx = Math.cos(scene.flow), gy = Math.sin(scene.flow);
    const gr = g.createLinearGradient(W / 2 - gx * W / 2, H / 2 - gy * H / 2,
                                      W / 2 + gx * W / 2, H / 2 + gy * H / 2);
    // luminosidad base del fondo: oscura por defecto, clara en ártico
    const lum = (themePal && themePal.lum) || [5, 8];
    gr.addColorStop(0, `hsl(${hue} ${scene.sat}% ${lum[0] + intensity * 2.5}%)`);
    gr.addColorStop(1, `hsl(${hue + scene.spread} ${scene.sat + 8}% ${lum[1] + intensity * 3}%)`);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);

    // resplandores suaves orbitando lento
    for (let i = 0; i < scene.glows; i++) {
      const an = tAcc * (0.17 + 0.09 * i) + i * 2.2;
      const cx = W * 0.5 + Math.cos(an) * W * 0.34;
      const cy = H * 0.5 + Math.sin(an * 0.8) * H * 0.30;
      const rad = Math.max(W, H) * 0.55;
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const glowL = (themePal && themePal.glowL) || 60;
      rg.addColorStop(0, `hsla(${hue + i * 38} 90% ${glowL}% / ${0.045 + intensity * 0.05})`);
      rg.addColorStop(1, 'transparent');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }

    // formas a la deriva
    for (const s of shapes) {
      s.wob += dt * 0.6;
      s.x += (fx * scene.speed * s.depth * spd + Math.cos(s.wob) * s.wobA) * dt / W;
      s.y += (fy * scene.speed * s.depth * spd + Math.sin(s.wob * 0.7) * s.wobA) * dt / H;
      s.y += asc * 1.1 * s.depth * dt;   // subida: las cercanas caen mas rapido
      s.r += s.vr * spd * dt;
      if (s.x < -0.15) s.x = 1.15; else if (s.x > 1.15) s.x = -0.15;
      if (s.y < -0.15) s.y = 1.15; else if (s.y > 1.15) s.y = -0.15;

      // pesadilla: de vez en cuando la maquina toma una forma un instante.
      // tiembla, parpadea y se enciende con el color del deep; luego vuelve en si
      if (corrupt) {
        if (!s.glitch && Math.random() < dt * (0.05 + intensity * 0.09)) s.glitch = rnd(0.15, 0.55);
        if (s.glitch) s.glitch = Math.max(0, s.glitch - dt);
      }
      const gl = corrupt && s.glitch > 0;
      if (gl && Math.random() < 0.3) continue;   // parpadeo: algunos frames no existe

      g.save();
      g.translate(s.x * W, s.y * H);
      if (gl) g.translate(rnd(-7, 7), rnd(-7, 7));   // temblor
      g.rotate(s.r + (gl ? rnd(-0.25, 0.25) : 0));
      // en tema claro las formas se oscurecen para seguir viendose
      const shift = themePal && themePal.shapeL != null ? themePal.shapeL - 63 : 0;
      const col = gl
        ? (l, a) => `hsla(${CORRUPT_HUES[corrupt] + rnd(-6, 6)} 95% ${l}% / ${a})`
        : (l, a) => `hsla(${hue + s.h} 80% ${l + shift}% / ${a})`;
      let alpha = s.a * (1 + intensity * 0.7);
      if (gl) {   // el glitch se enciende de verdad: opacidad minima y halo
        alpha = Math.max(0.3, alpha * 3);
        g.shadowColor = col(60, 1); g.shadowBlur = 12;
      }
      if (themePal && themePal.ascii) {
        g.font = `700 ${Math.max(10, Math.round(s.s * 0.36))}px "JetBrains Mono", Consolas, monospace`;
        g.fillStyle = col(66, Math.min(0.45, alpha * 1.65));
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(s.ch || '#', 0, 0);
      } else if (s.k === 'ring') {
        g.beginPath(); g.arc(0, 0, s.s, 0, Math.PI * 2);
        g.strokeStyle = col(66, alpha); g.lineWidth = 1.5; g.stroke();
      } else if (s.k === 'dot') {
        g.beginPath(); g.arc(0, 0, Math.max(2, s.s * 0.16), 0, Math.PI * 2);
        g.fillStyle = col(64, alpha * 1.4); g.fill();
      } else {
        poly(g, s.k === 'tri' ? 3 : s.k === 'diamond' ? 4 : 6, s.s);
        g.strokeStyle = col(66, alpha); g.lineWidth = 1.5;
        if (!s.wire) { g.fillStyle = col(60, s.a * 0.5); g.fill(); }
        g.stroke();
      }
      g.restore();
    }

    // estelas de velocidad durante la subida: lineas que cruzan hacia abajo
    if (asc > 0.12 && Math.random() < dt * 34 * asc) {
      streaks.push({ x: Math.random(), y: -0.12, len: rnd(0.07, 0.2), v: rnd(1.4, 2.6), a: rnd(0.1, 0.26) });
    }
    for (let i = streaks.length - 1; i >= 0; i--) {
      const st = streaks[i];
      st.y += st.v * (0.35 + asc) * dt;
      if (!ascent) st.a -= dt * 0.8;   // fin del viaje: las que queden se apagan
      if (st.y - st.len > 1.15 || st.a <= 0) { streaks.splice(i, 1); continue; }
      g.strokeStyle = `hsla(${hue} 85% 72% / ${st.a})`;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(st.x * W, st.y * H);
      g.lineTo(st.x * W, (st.y - st.len) * H);
      g.stroke();
    }

    // viñeta para que la UI respire encima: empieza lejos y termina más allá
    // del borde para que nunca se vea un corte en pantallas anchas
    const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.5, W / 2, H / 2, Math.max(W, H) * 1.05);
    const vc = (themePal && themePal.vig) || [2, 3, 8];
    vg.addColorStop(0, 'transparent');
    vg.addColorStop(1, `rgba(${vc[0]},${vc[1]},${vc[2]},${scene.vig})`);
    g.fillStyle = vg; g.fillRect(0, 0, W, H);

    drawSparks(dt);   
  }
  requestAnimationFrame(frame);

  window.RSBG = {
    setIntensity(x) { target = Math.max(0, Math.min(1, x)); },
    newScene,
    burst,
    setTheme,
    // ilusion de subir la torre: el fondo cae con paralaje durante durMs
    ascend,
    // 'blue' | 'green' | 'red' | null: en pesadilla las formas se glitchean a
    // ratos con el color del deep al que te enfrentas
    setCorruption,
  };
})();
