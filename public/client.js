/* RoyalShess CLIENTE Fase 3. Menú - Buscar partida online / vs CPU. Cliente tonto: pinta el estado. autoritativo del servidor, orienta el tablero según tu color y envía. intenciones t:move. Las reglas las decide el servidor. */
const E = window.RSEngine;
// \uFE0E = text presentation selector: forces iOS/Safari to draw the monochrome
// glyph which respects the CSS color instead of the default black emoji.
const VS = '\uFE0E';
const GLYPH = { p:'\u265F'+VS, n:'\u265E'+VS, b:'\u265D'+VS, r:'\u265C'+VS, q:'\u265B'+VS, k:'\u265A'+VS };
// idioma: todos los textos viven en i18n.js; trclave devuelve el texto actual.
// El elegido a mano (rs-lang) manda; si no hay, se detecta el del navegador
// para que el tutorial de bienvenida hable en un idioma que entiendas.
// Solo se guarda al elegir con los botones: si el navegador cambia, se adapta
const I18N = window.RSI18N;
function detectLang(){
  const cands = navigator.languages || [navigator.language || ''];
  for (const l of cands){
    const code = String(l).slice(0, 2).toLowerCase();
    if (I18N.LANGS.includes(code)) return code;
  }
  return I18N.LANGS[0];
}
I18N.setLang(localStorage.getItem('rs-lang') || detectLang());
const tr = (k) => I18N.t(k);
const pieceName = (k) => tr('piece.' + k);

let state = null;   // último snapshot
let you = 'w';            // tu color
let lastYou = null;   // para rehacer el tablero si cambia la orientación
let selected = null;   // r,c en coords de tablero
let drag = null;   // arrastre en curso r,c,id,el,lifted,sx,sy
let justDragged = false;   // evita que el click posterior a un arrastre reseleccione
let dragEnabled = localStorage.getItem('rs-drag') !== '0';  // opción del menú
// emotes: APAGADOS de base y hay que activarlos en ajustes. Apagados no se
// mandan (la fila ni aparece) ni se reciben: los que lleguen se descartan
let emotesOn = localStorage.getItem('rs-emotes') === '1';
let myName = localStorage.getItem('rs-name') || '';
// identidad ligera: token aleatorio generado una vez y guardado en localStorage.
// Las estadísticas del servidor viven atadas a este token, no al nombre.
let myToken = localStorage.getItem('rs-token');
if (!myToken){
  myToken = (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'tk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  localStorage.setItem('rs-token', myToken);
}
let musicOn = localStorage.getItem('rs-music') !== '0';     // música lo-fi de fondo
// estilo musical: 'lofi' o 'ambient' (tipo Duet); se elige en ajustes y persiste.
// ?music=ambient lo fuerza en esta sesión (útil para probar)
let musicStyle = localStorage.getItem('rs-mstyle') === 'ambient' ? 'ambient' : 'lofi';
if (new URLSearchParams(location.search).get('music') === 'ambient') musicStyle = 'ambient';
// Tema visual por defecto: 'chesscom' (catalogo en achievements.js); Hyprland queda como tema extra
// con sus 4 variantes de piezas ASCII ('hypr_var' ASCII Puro por defecto).
const HYPR_STYLES = ['hypr_var', 'hypr_vec', 'hypr_mat', 'hypr_rog'];
const urlThemeParam = new URLSearchParams(location.search).get('theme');
let hyprPieceStyle = (HYPR_STYLES.includes(urlThemeParam) ? urlThemeParam : null)
  || localStorage.getItem('rs-hypr-piece')
  || 'hypr_var';
if (!HYPR_STYLES.includes(hyprPieceStyle)) hyprPieceStyle = 'hypr_var';
let theme = (HYPR_STYLES.includes(urlThemeParam) ? 'hypr' : urlThemeParam)
  || localStorage.getItem('rs-theme')
  || 'chesscom';
const isHyprTheme = (t) => String(t || '').startsWith('hypr');

function pieceMarkup(type, side){
  return (isHyprTheme(theme) && window.RSAscii) ? window.RSAscii.svg(type, side || 'w') : GLYPH[type];
}
function paintPieceNode(node, type, side){
  if (isHyprTheme(theme) && window.RSAscii){
    const tag = hyprPieceStyle + '_' + type + '_' + (side || 'w') + '_' + I18N.getLang();
    if (node.dataset.ascii !== tag){
      node.innerHTML = window.RSAscii.svg(type, side || 'w');
      node.dataset.ascii = tag;
    }
  } else {
    if (node.dataset.ascii) node.removeAttribute('data-ascii');
    const g = GLYPH[type];
    if (node.textContent !== g) node.textContent = g;
  }
}
// escalera de leyendas: rivales vencidos hasta ahora y contra cual peleas
const RV = window.RSRivals;
// logros y catalogo de temas: la lista se edita en public/achievements.js
const ACH = window.RSAch;
let ladderProg = Math.max(0, parseInt(localStorage.getItem('rs-ladder') || '0', 10) || 0);
// nueva vuelta: 0 es la primera pasada; cada vuelta extra es modo pesadilla,
// con rivales mas rapidos y precisos y retratos poseidos por deep blue
let ladderLoop = Math.max(0, parseInt(localStorage.getItem('rs-ladder-loop') || '0', 10) || 0);
// racha limpia de la escalera: se rompe al perder una pelea y vuelve a empezar
// en cada vuelta nueva. Es lo unico que pide el logro «Torre impecable»
let ladderClean = localStorage.getItem('rs-ladder-clean') !== '0';
// quien ya jugo no empieza con la lista de logros vacia: el campeon de la
// pesadilla y el primer rival vencido salen de lo que el juego ya guardaba
ACH.migrate({ nightmare: localStorage.getItem('rs-nightmare-done') === '1', ladderProg });
// campeon de pesadilla: corona sobre tu nombre. Ahora es un logro mas
let nightmareDone = ACH.has('pesadilla');
let currentLadder = null;
// reto de escalera lanzado estando en partida: el 'lobby' que responde al leave
// llega despues y no debe borrar el rival que acabamos de elegir
let pendingLadder = null;
// rival del piso idx en la vuelta actual: la cima de la torre cambia por vuelta
// (Deep Blue, Deep Green, Deep Red); siempre usar esto en vez de RV.RIVALS[idx]
const rivalAt = (idx) => RV.ladderAt(idx, ladderLoop);
// color del glitch del fondo en pesadilla: el deep al que te enfrentas. Contra
// el jefe de la cima, su color; contra los poseidos, el del que controla la
// torre esta vuelta (x1 Deep Blue, x2 Deep Green caido, x3+ Deep Red)
function corruptionColor(){
  const r = rivalAt(currentLadder);
  if (r && r.id === 'deepgreen') return 'green';
  if (r && r.id === 'deepred') return 'red';
  return ladderLoop === 1 ? 'blue' : ladderLoop === 2 ? 'green' : 'red';
}
// un rival esta poseido en pesadilla, salvo el propio jefe secreto que posee a los demas
const isPossessed = (r) => ladderLoop > 0 && !r.secret;
// aplica o quita el efecto poseido a un retrato. Cada uno parpadea a su aire:
// sortea uno de los 4 patrones de style.css, una duracion propia y un punto
// de arranque aleatorio del ciclo, para que la torre no parpadee al unisono.
// possessD respira suave, asi que va con curva en vez de cortes
const POSSESS_ANIMS = [
  ['possessA', 'steps(1,end)'],
  ['possessB', 'steps(1,end)'],
  ['possessC', 'steps(1,end)'],
  ['possessD', 'ease-in-out'],
];
function possessFx(el, on){
  el.classList.toggle('possessed', on);
  if (on){
    const [name, timing] = POSSESS_ANIMS[Math.floor(Math.random() * POSSESS_ANIMS.length)];
    el.style.animationName = name;
    el.style.animationTimingFunction = timing;
    el.style.animationDelay = (-Math.random() * 4).toFixed(2) + 's';
    el.style.animationDuration = (2 + Math.random() * 2.5).toFixed(2) + 's';
  } else {
    el.style.animationName = '';
    el.style.animationTimingFunction = '';
    el.style.animationDelay = '';
    el.style.animationDuration = '';
  }
}
let sfxOn = true, audioCtx = null;
let ws = null;
let prevPhase = null;

// === resumen de la partida en curso, para los logros =====================
// El servidor no manda «he comido 5 piezas»: manda fotos del tablero. Esto
// compara cada foto con la anterior y va anotando lo que interesa; al terminar,
// achievements.js decide con ese resumen. Se reinicia en cada cuenta atras.
let matchStats = null;
function resetMatchStats(){
  matchStats = { caps: 0, lostPiece: false, lostQueen: false, maxDeficit: 0, foeStripped: false };
}
// el material va en PUNTOS, y «comer cinco piezas» necesita piezas
function countPieces(board, color){
  let n = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++){
    const p = board[r][c];
    if (p && p.color === color) n++;
  }
  return n;
}
function hasQueen(board, color){
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++){
    const p = board[r][c];
    if (p && p.color === color && p.type === 'q') return true;
  }
  return false;
}
function trackMatch(prev, s){
  if (!matchStats || s.phase !== 'live') return;
  const foe = you === 'w' ? 'b' : 'w';
  if (prev && prev.phase === 'live'){
    const before = countPieces(prev.board, foe), now = countPieces(s.board, foe);
    if (now < before) matchStats.caps += before - now;
    if (countPieces(s.board, you) < countPieces(prev.board, you)) matchStats.lostPiece = true;
    if (hasQueen(prev.board, you) && !hasQueen(s.board, you)) matchStats.lostQueen = true;
  }
  matchStats.maxDeficit = Math.max(matchStats.maxDeficit, s.material[foe] - s.material[you]);
  // el rey vale 0 puntos: material 0 es quedarse literalmente solo con el rey
  if (s.material[foe] === 0) matchStats.foeStripped = true;
}

// DOM
const $ = (id) => document.getElementById(id);
const gridEl = $('grid'), piecesEl = $('pieces'), clockEl = $('clock'), boardWrap = $('boardWrap');
const toastEl = $('toast'), overlay = $('overlay'), countdownEl = $('countdown'), cdNum = $('cdNum');
const statusEl = $('status'), statusTxt = $('statusTxt');
const btnQueue = $('btnQueue'), btnCPU = $('btnCPU'), btnCancel = $('btnCancel'),
      btnAgain = $('btnAgain'), btnCPU2 = $('btnCPU2'), menuBtn = $('menuBtn'),
      btnFriend = $('btnFriend'), btnCreate = $('btnCreate'), btnJoin = $('btnJoin'),
      btnBack = $('btnBack'), btnCancelWait = $('btnCancelWait'),
      codeInput = $('codeInput'), codeErr = $('codeErr'), codeValue = $('codeValue'),
      nameInput = $('nameInput'), dragToggle = $('dragToggle'),
      btnRematch = $('btnRematch'), btnHelp = $('btnHelp'), btnHelpBack = $('btnHelpBack');
let curScreen = null;
let lastStatusKey = 'status.connecting';   // para re-traducir el estado al cambiar idioma
let menuEnabled = false;

// Orientación tu bando abajo
function toDisplay(r, c){ return you === 'b' ? { dr:7-r, dc:7-c } : { dr:r, dc:c }; }
function toBoard(dr, dc){ return you === 'b' ? { r:7-dr, c:7-dc } : { r:dr, c:dc }; }

function buildGrid(){
  gridEl.innerHTML = '';
  for (let dr=0; dr<8; dr++) for (let dc=0; dc<8; dc++){
    const sq = document.createElement('div');
    const { r, c } = toBoard(dr, dc);
    sq.className = 'sq ' + ((r+c)%2 ? 'dark' : 'light');
    sq.dataset.dr = dr; sq.dataset.dc = dc;
    if (dc===0 || dr===7){
      const co = document.createElement('span'); co.className='coord';
      co.textContent = (dr===7 ? String.fromCharCode(97+c) : (8-r));
      sq.appendChild(co);
    }
    sq.addEventListener('click', onSquareClick);
    gridEl.appendChild(sq);
  }
}
function displaySquareEl(dr, dc){ return gridEl.children[dr*8 + dc]; }

// Render
const pieceEls = new Map();
// efectos de derrota por pieza id -> cls 'topple'|'dissolve', delay ms.
// se aplican en cada render porque el className se reescribe entero
const pieceFx = new Map();
function render(){
  if (!state) return;
  if (you !== lastYou){ buildGrid(); lastYou = you; }   // rehacer si cambió tu color
  const bd = state.board;

  [...gridEl.children].forEach(sq => {
    sq.classList.remove('sel','lastmove','freecap','threat');
    [...sq.querySelectorAll('.hint,.rbeam')].forEach(h => h.remove());
  });
  drawRookLines(bd);

  // cupón de recaptura gratis: marca en dorado a la pieza que puedes comer sin coste
  if (state.freeCap){
    const d = toDisplay(state.freeCap.r, state.freeCap.c);
    displaySquareEl(d.dr, d.dc).classList.add('freecap');
  }

  const present = new Set();
  for (let r=0; r<8; r++) for (let c=0; c<8; c++){
    const p = bd[r][c]; if (!p) continue;
    present.add(p.id);
    let el = pieceEls.get(p.id);
    if (!el){
      el = document.createElement('div');
      el.className = 'piece ' + p.color + ' pop';
      el.appendChild(document.createElement('span'));   // el glifo vive en un span para animar su escala
      piecesEl.appendChild(el);
      pieceEls.set(p.id, el);
      setTimeout(() => el.classList.remove('pop'), 240);
    }
    paintPieceNode(el.firstChild, p.type, p.color);
    const isChecker = state.checkers && state.checkers.includes(p.id);   // pieza que da jaque a TU rey
    const fx = pieceFx.get(p.id);
    el.className = 'piece ' + p.color +
      ((drag && drag.lifted && drag.id === p.id) ? ' dragging' : '') +
      (isChecker ? ' checker' : '') +
      (fx ? ' ' + fx.cls : '');
    el.firstChild.style.animationDelay = (fx && fx.delay) ? fx.delay + 'ms' : '';
    const { dr, dc } = toDisplay(r, c);
    if (isChecker) displaySquareEl(dr, dc).classList.add('threat');      // y su casilla marcada
    // Si esta pieza se está arrastrando, no la recolocamos: la controla el puntero.
    if (!(drag && drag.lifted && drag.id === p.id)) el.style.transform = `translate(${dc*100}%, ${dr*100}%)`;
  }
  for (const [id, el] of pieceEls){
    if (!present.has(id)){
      const fx = pieceFx.get(id);
      if (fx && fx.cls === 'topple'){
        // el rey capturado no se desvanece: se tumba con su propia animacion
        el.classList.add('topple');
        pieceEls.delete(id);
        setTimeout(() => el.remove(), 1300);
      } else {
        el.classList.add('dead'); pieceEls.delete(id); setTimeout(()=>el.remove(),200);
      }
    }
  }

  if (state.lastMove){
    const a = toDisplay(state.lastMove.fr, state.lastMove.fc);
    const b = toDisplay(state.lastMove.tr, state.lastMove.tc);
    displaySquareEl(a.dr, a.dc).classList.add('lastmove');
    displaySquareEl(b.dr, b.dc).classList.add('lastmove');
  }

  if (selected && state.phase==='live'){
    const s = toDisplay(selected.r, selected.c);
    displaySquareEl(s.dr, s.dc).classList.add('sel');
    const p = bd[selected.r][selected.c];
    if (p && p.color === you){
      const surcharge = E.inCheck(bd, you) ? (window.RSConfig.energy.checkSurcharge) : 0;
      // en salas con ajustes propios el servidor manda sus costes
      const baseCost = (state.costs && state.costs[p.type] != null) ? state.costs[p.type] : E.MOVE_COST[p.type];
      const cost = baseCost + surcharge;
      const afford = state.energy[you] >= cost;
      for (const m of E.genMoves(bd, selected.r, selected.c)){
        const d = toDisplay(m.r, m.c);
        const h = document.createElement('div');
        h.className = 'hint' + (m.cap ? ' cap' : '') + (afford ? '' : ' poor');
        displaySquareEl(d.dr, d.dc).appendChild(h);
      }
    }
  }
  trackEmotes();   // las burbujas siguen a su rey si se ha movido
  updateHUD();
}
// carriles de las torres: SOLO la dirección donde la torre tenga más de N casillas
// libres se activa ese tramo se dibuja y es el único donde cobra el peaje
function drawRookLines(bd){
  const rules = window.RSConfig.rules;
  const showLen = (rules && rules.rookLineLen != null) ? rules.rookLineLen : 4;
  for (let r=0; r<8; r++) for (let c=0; c<8; c++){
    const p = bd[r][c];
    if (!p || p.type !== 'r') continue;
    for (const [dr2, dc2] of [[-1,0],[1,0],[0,-1],[0,1]]){
      let run = 0, rr = r+dr2, cc = c+dc2;
      while (rr>=0 && rr<8 && cc>=0 && cc<8 && !bd[rr][cc]){ run++; rr+=dr2; cc+=dc2; }
      if (run <= showLen) continue;
      rr = r+dr2; cc = c+dc2;
      for (let i=0; i<run; i++){
        const d = toDisplay(rr, cc);
        const beam = document.createElement('div');
        beam.className = 'rbeam ' + (dr2 === 0 ? 'h' : 'v') + ' ' + p.color;
        displaySquareEl(d.dr, d.dc).appendChild(beam);
        rr+=dr2; cc+=dc2;
      }
    }
  }
}

function updateHUD(){
  if (!state || !state.energy) return;

  // Obtener energía máxima con protección antidivisión por cero
  const max = state.maxEnergy || (window.RSConfig && window.RSConfig.energy ? window.RSConfig.energy.max : 10);

  for (const side of ['w','b']){
    const val = state.energy[side];
    if (typeof val !== 'undefined') {
      // Calcular porcentaje exacto entre 0% y 100%
      const pct = Math.min(100, Math.max(0, (val / max) * 100));
      
      // Actualizar el ancho de la barra visual
      const fillEl = $('ef' + side.toUpperCase());
      if (fillEl) fillEl.style.width = pct + '%';
      
      // Actualizar el número de texto
      const numEl = $('en' + side.toUpperCase());
      if (numEl) {
        const v = Math.floor(val * 10) / 10;
        numEl.textContent = (v % 1 === 0) ? v : v.toFixed(1);
      }
    }
  }

  // Actualizar material y jaques
  $('matW').textContent = state.material.w;
  $('matB').textContent = state.material.b;
  $('cardW').classList.toggle('check', state.check.w);
  $('cardB').classList.toggle('check', state.check.b);
  boardWrap.classList.toggle('edge-w', state.check.w);
  boardWrap.classList.toggle('edge-b', state.check.b);
  // alarma fuerte cuando TU rey está en jaque: tablero en rojo pulsante
  boardWrap.classList.toggle('danger', state.phase === 'live' && !!state.check[you]);

  // Acomodar tarjetas: Tu color ABAJO, rival ARRIBA
  const myCard  = $(you === 'w' ? 'cardW' : 'cardB');
  const oppCard = $(you === 'w' ? 'cardB' : 'cardW');
  const sideBottom = $('sideBottom');
  const sideTop = $('sideTop');
  if (myCard && sideBottom && myCard.parentElement !== sideBottom) {
    sideBottom.appendChild(myCard);
  }
  if (oppCard && sideTop && oppCard.parentElement !== sideTop) {
    sideTop.appendChild(oppCard);
  }

  // Etiquetas de usuario y reloj nombre si lo hay; si no, TÚ / Rival / CPU
  const names = state.names || {};
  const ranks = state.ranks || {};
  const label = (side) => {
    let s = names[side] || (side === you ? tr('tag.you') : (state.vsCPU ? tr('tag.cpu') : tr('tag.rival')));
    if (ranks[side]) s += ' · #' + ranks[side];   // tu posición global tras el nombre
    return s;
  };
  $('tagW').textContent = '· ' + label('w');
  $('tagW').style.color = you==='w' ? 'var(--white-acc)' : 'var(--ink-dim)';
  $('tagB').textContent = '· ' + label('b');
  $('tagB').style.color = you==='b' ? 'var(--black-acc)' : 'var(--ink-dim)';
  // corona de campeon de pesadilla flotando sobre TU nombre, en cualquier modo.
  // secreto: si te llamas karina, la corona lleva sus iniciales grabadas
  for (const side of ['w','b']){
    const card = $(side === 'w' ? 'cardW' : 'cardB');
    let cr = card.querySelector('.crown');
    if (!cr){
      cr = document.createElement('span');
      cr.className = 'crown';
      card.querySelector('.pname').prepend(cr);
    }
    const mine = nightmareDone && side === you;
    cr.style.display = mine ? '' : 'none';
    if (mine){
      const kk = /^karina$/i.test((myName || '').trim());
      if (isHyprTheme(theme)) cr.textContent = kk ? '[^KK^]' : '[^+^]';
      else cr.innerHTML = '👑' + (kk ? '<b>KK</b>' : '');
    }
  }

  // foto del rival junto a su nombre, solo en la escalera de leyendas
  const rival = (currentLadder != null && state.vsCPU) ? rivalAt(currentLadder) : null;
  for (const side of ['w','b']){
    const face = $(side === 'w' ? 'faceW' : 'faceB');
    if (rival && side !== you){
      face.src = rival.img || RV.DEFAULT_IMG;
      if (face.classList.contains('possessed') !== isPossessed(rival)) possessFx(face, isPossessed(rival));
      face.style.display = '';
    } else face.style.display = 'none';
  }
  
  // emotes: solo si los activaste en ajustes, contra personas, y desde la
  // cuenta atrás hasta el resultado (así se puede dar el «buena partida»
  // de buen perdedor con la sala aún abierta)
  const canEmote = emotesOn && !state.vsCPU &&
    (state.phase==='countdown' || state.phase==='live' || state.phase==='over');
  $('emoteDock').classList.toggle('show', canEmote);
  if (!canEmote) closeEmoteTray();
  // en la bandeja Chessy sale con TU color: lo ves tal y como lo va a ver el
  // rival cuando se lo mandes
  const dock = $('emoteDock'), mine = you === 'w';
  dock.style.setProperty('--e-body',  mine ? 'var(--piece-w)' : 'var(--piece-b)');
  dock.style.setProperty('--e-shade', mine ? 'var(--cz-shade)' : '#c4708f');
  dock.style.setProperty('--e-acc',   mine ? 'var(--white-acc)' : 'var(--black-acc)');

  const s = Math.max(0, Math.ceil(state.timeLeft/1000));
  clockEl.textContent = `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  clockEl.classList.toggle('low', s<=30 && state.phase==='live');
}

// Interacción - intención al servidor
function onSquareClick(e){
  if (justDragged){ justDragged = false; return; }   // ese clic venía de soltar un arrastre
  if (!state || state.phase!=='live') return;
  const dr = +e.currentTarget.dataset.dr, dc = +e.currentTarget.dataset.dc;
  const { r, c } = toBoard(dr, dc);
  const bd = state.board, p = bd[r][c];
  if (selected){
    const from = bd[selected.r][selected.c];
    if (from){
      const isDest = E.genMoves(bd, selected.r, selected.c).some(m => m.r===r && m.c===c);
      if (isDest){ sendMove(selected, {r,c}); selected=null; render(); return; }
    }
    if (p && p.color === you){ selected={r,c}; render(); return; }
    selected=null; render(); return;
  }
  if (p && p.color === you){ selected={r,c}; render(); }
}
function sendMove(from, to){ send({ t:'move', from:[from.r,from.c], to:[to.r,to.c] }); }
function send(obj){ if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function sendName(){
  myName = (nameInput.value || '').trim().slice(0, 14);
  localStorage.setItem('rs-name', myName);
  send({ t:'name', name: myName, token: myToken });
}

// Arrastrar piezas drag & drop convive con el clic
function squareUnderPointer(x, y){
  const el = document.elementFromPoint(x, y);
  const sq = el && el.closest ? el.closest('.sq') : null;
  if (!sq || sq.parentElement !== gridEl) return null;
  return { dr:+sq.dataset.dr, dc:+sq.dataset.dc };
}
function onPointerDown(e){
  if (!dragEnabled) return;   // opción del menú desactivada
  if (e.button != null && e.button !== 0) return;   // solo botón principal
  if (!state || state.phase!=='live') return;
  const sq = e.target.closest && e.target.closest('.sq');
  if (!sq) return;
  const { r, c } = toBoard(+sq.dataset.dr, +sq.dataset.dc);
  const p = state.board[r][c];
  if (!p || p.color !== you) return;   // solo tus piezas
  e.preventDefault();
  justDragged = false;
  selected = { r, c };
  // la pieza se agarra AL INSTANTE: nada de umbrales ni esperar a mover
  drag = { r, c, id: p.id, el: pieceEls.get(p.id), lifted: true };
  if (drag.el) drag.el.classList.add('dragging');
  document.body.classList.add('grabbing');
  render();   // pistas no recoloca la pieza en drag
  positionDragEl(e);   // la pieza salta al cursor ya
}
function positionDragEl(e){
  if (!drag || !drag.el) return;
  const rect = piecesEl.getBoundingClientRect();
  const size = rect.width / 8;
  drag.el.style.transform = `translate(${e.clientX - rect.left - size/2}px, ${e.clientY - rect.top - size/2}px)`;
}
function onPointerMove(e){ positionDragEl(e); }
function onPointerUp(e){
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove('grabbing');
  if (d.el) d.el.classList.remove('dragging');
  justDragged = true;
  setTimeout(() => { justDragged = false; }, 0);   // solo anula el clic de ESTE gesto
  settleAnim(d.id);   // animación de asentarse al soltar
  const at = squareUnderPointer(e.clientX, e.clientY);
  if (at){
    const { r, c } = toBoard(at.dr, at.dc);
    if (r === d.r && c === d.c){ render(); return; }   // soltó donde agarró: queda seleccionada
    if (E.genMoves(state.board, d.r, d.c).some(m => m.r===r && m.c===c)) sendMove({r:d.r,c:d.c}, {r,c});
  }
  selected = null;
  render();
}
// escala 1.28 - rebote - 1 sobre el span estilo inline: sobrevive a los re-render
function settleAnim(id){
  const el = pieceEls.get(id);
  if (!el || !el.firstChild) return;
  const s = el.firstChild;
  s.style.animation = 'none';
  void s.offsetWidth;   // reinicia la animación
  s.style.animation = 'settle .28s cubic-bezier(.3,1.5,.5,1)';
  setTimeout(() => { s.style.animation = ''; }, 300);
}
function onPointerCancel(){
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove('grabbing');
  if (d.el) d.el.classList.remove('dragging');
  selected = null; render();
}

// Pantallas del overlay
let searchSlowTimer = null;
function showScreen(name){   // menu | settings | friend | waiting | search | tut | help | board | ladder | ach | replays | replay | result | null en juego
  if (name !== 'help') stopDemo();   // al salir de las reglas se detiene la demo
  if (name !== 'tut') RSTutorial.stop();   // el tutorial jugable no sigue corriendo de fondo
  if (name !== 'replay') RSReplay.stop();   // al salir del reproductor se detiene la cinta
  if (name !== 'menu') endTour();    // el tutorial de bienvenida vive solo en el menú
  clearTimeout(searchSlowTimer);
  const slowBox = $('searchSlow');
  if (slowBox) slowBox.style.display = 'none';
  if (name === 'search' && slowBox){
    searchSlowTimer = setTimeout(() => {
      if (curScreen === 'search') slowBox.style.display = '';
    }, 8000);
  }
  curScreen = name;
  overlay.classList.toggle('hidden', name===null);
  // el reproductor necesita un panel más ancho para que el tablero luzca
  document.querySelector('.panelbig').classList.toggle('wide', name==='replay');
  $('screenMenu').style.display    = name==='menu'    ? '' : 'none';
  $('screenSettings').style.display= name==='settings'? '' : 'none';
  $('screenFriend').style.display  = name==='friend'  ? '' : 'none';
  $('screenWaiting').style.display = name==='waiting' ? '' : 'none';
  $('screenSearch').style.display  = name==='search'  ? '' : 'none';
  $('screenTut').style.display     = name==='tut'     ? '' : 'none';
  $('screenHelp').style.display    = name==='help'    ? '' : 'none';
  $('screenLadder').style.display  = name==='ladder'  ? '' : 'none';
  $('screenAch').style.display     = name==='ach'     ? '' : 'none';
  $('screenBoard').style.display   = name==='board'   ? '' : 'none';
  $('screenReplays').style.display = name==='replays' ? '' : 'none';
  $('screenReplay').style.display  = name==='replay'  ? '' : 'none';
  $('screenResult').style.display  = name==='result'  ? '' : 'none';
  const subs = { search:'sub.search', friend:'sub.friend', waiting:'sub.friend', tut:'sub.learn', help:'sub.help', board:'sub.board', ladder:'sub.ladder', ach:'sub.ach', settings:'sub.settings', replays:'sub.replays', replay:'sub.replay' };
  $('overlaySub').textContent = tr(subs[name] || 'sub.default');
  if (name==='friend'){ codeErr.textContent=''; }
  // el botón volver a la partida solo aparece si hay una partida en curso
  if (name==='menu') $('btnResume').style.display = (state && (state.phase==='live' || state.phase==='countdown')) ? '' : 'none';
}
// vs CPU rápido desactivado: contra la máquina solo se pelea en la escalera de leyendas
function enableMenu(on){ menuEnabled=on; btnQueue.disabled=!on; btnFriend.disabled=!on; btnCPU.disabled=true; $('btnLadder').disabled=!on; $('btnLadder').textContent = tr(on ? 'menu.ladder' : 'status.connecting'); btnQueue.textContent = tr('menu.search'); }
function setStatus(ok, key){ lastStatusKey = key; statusEl.classList.toggle('ok', ok); statusTxt.textContent = tr(key); }

// WebSocket hibrido: servidor propio en web / servidor remoto desde Itch.io + respaldo local en navegador
let reconnectTimer = null;
function scheduleReconnect(ms){
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, ms);
}
function isStaticEmbedHost(){
  if (location.protocol === 'file:') return true;
  const h = location.hostname || '';
  return /itch\.zone$|hwcdn\.net$|itch\.io$/i.test(h);
}
function attachWsHandlers(sock, isLocal){
  sock.onopen = () => {
    setStatus(true, isLocal ? 'status.local' : 'status.connected');
    enableMenu(true);
    sendName();
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    if (isStaticEmbedHost() && window.RSLocalServer){
      bootLocalSocket();
      return;
    }
    setStatus(false, 'status.offline');
    enableMenu(false);
    showScreen('menu');
    scheduleReconnect(1500);
  };
  sock.onerror = () => {
    if (ws !== sock) return;
    if (!isStaticEmbedHost()) setStatus(false, 'status.netError');
  };
  sock.onmessage = (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch(_e){ return; }
    if (msg.t === 'welcome' || msg.t === 'lobby'){ state=null; selected=null; prevPhase=null; currentLadder=pendingLadder; pendingLadder=null; hideBanner(); stopTaunts(); clearEmotes(); closeEmoteTray(); $('emoteDock').classList.remove('show'); showScreen('menu'); updateAmbience(); return; }
    if (msg.t === 'emote'){ if (emotesOn) showEmoteBurst(msg.from, msg.i); return; }
    if (msg.t === 'replay-data'){ RSReplay.store(msg); return; }
    if (msg.t === 'queued'){ showScreen('search'); return; }
    if (msg.t === 'created'){ codeValue.textContent = msg.code; showScreen('waiting'); return; }
    if (msg.t === 'reject'){ handleReject(msg.reason); return; }
    if (msg.t === 'toll'){ showToast(tr('toast.toll').replace('{n}', msg.toll)); return; }
    if (msg.t === 'freecap'){ showToast(tr('toast.freecap'), true); return; }
    if (msg.t === 'rematch-wait'){ btnRematch.disabled = true; btnRematch.textContent = tr('result.rematchWait'); return; }
    if (msg.t === 'rematch-offer'){ showToast(tr('toast.rematchOffer'), true); return; }
    if (msg.t === 'opp-gone'){ showBanner(tr('banner.oppGone')); return; }
    if (msg.t === 'opp-back'){ hideBanner(); showToast(tr('toast.oppBack'), true); return; }
    if (msg.t === 'resumed'){ hideBanner(); showToast(tr('toast.resumed'), true); return; }
    if (msg.t === 'top'){ renderBoard(msg); return; }
    if (msg.t === 'state'){ onState(msg); return; }
  };
}
function bootLocalSocket(){
  if (!window.RSLocalServer) return;
  if (ws && ws.isLocal && ws.readyState === 1) return;
  try { if (ws) ws.close(); } catch(_e){}
  const localSock = window.RSLocalServer.createSocket();
  ws = localSock;
  attachWsHandlers(localSock, true);
}
function connect(){
  clearTimeout(reconnectTimer); reconnectTimer = null;
  if (ws && (ws.readyState === 1 || ws.readyState === 0)) return;
  if (location.protocol === 'file:' || new URLSearchParams(location.search).get('local') === '1'){
    bootLocalSocket();
    return;
  }
  const embed = isStaticEmbedHost();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const remoteUrl = (window.RSConfig && window.RSConfig.server && window.RSConfig.server.remoteWs) || 'wss://royalshess.com';
  const targetUrl = embed ? remoteUrl : `${proto}://${location.host}`;
  let sock;
  try {
    sock = new WebSocket(targetUrl);
  } catch (_e) {
    if (embed) { bootLocalSocket(); return; }
    scheduleReconnect(1500);
    return;
  }
  ws = sock;
  attachWsHandlers(sock, false);
  if (embed){
    // Si desde Itch.io el servidor remoto tarda >2.2s o esta apagado, activa modo local al instante
    setTimeout(() => {
      if (ws === sock && sock.readyState !== 1) bootLocalSocket();
    }, 2200);
  }
}

function onState(msg){
  const prev = state;
  // partida nueva (o primera foto tras reconectar): el resumen de logros empieza limpio
  if (!matchStats || (msg.phase === 'countdown' && prevPhase !== 'countdown')) resetMatchStats();
  state = msg; you = msg.you;
  trackMatch(prev, state);

  // coreografia de la victoria: al capturar al rey rival, este se tumba
  // (estaba en el estado anterior) y su ejercito se disuelve en cascada
  if (msg.phase === 'over' && prev && prev.phase !== 'over' && msg.winner === you && msg.reason === 'king'){
    const foeColor = you === 'w' ? 'b' : 'w';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++){
      const pp = prev.board && prev.board[r][c];
      if (pp && pp.color === foeColor && pp.type === 'k') pieceFx.set(pp.id, { cls: 'topple', delay: 0 });
      const np = msg.board[r][c];
      if (np && np.color === foeColor) pieceFx.set(np.id, { cls: 'dissolve', delay: Math.round(350 + Math.random() * 900) });
    }
  }

  // sonidos por cambios
  if (prev && JSON.stringify(prev.lastMove) !== JSON.stringify(state.lastMove)){
    const captured = (prev.material.w + prev.material.b) !== (state.material.w + state.material.b);
    sfx(captured ? 'cap' : 'move');
    if (captured && isHyprTheme(theme) && state.lastMove && window.RSBG){
      const d = toDisplay(state.lastMove.tr, state.lastMove.tc);
      const sq = displaySquareEl(d.dr, d.dc);
      if (sq){
        const sr = sq.getBoundingClientRect();
        const moverW = prev.material.b > state.material.b;
        window.RSBG.burst(sr.left + sr.width / 2, sr.top + sr.height / 2, moverW ? 188 : 28, 20);
      }
    }
    if (state.check.w || state.check.b) sfx('check');
    // el rival de la escalera presume cuando te come una pieza
    if (captured && prev.material[you] > state.material[you] && currentLadder != null && Math.random() < 0.5){
      showTaunt();
      scheduleTaunt(false);
    }
  }

  // gestión de fase
  if (state.phase === 'countdown'){
    // solo cierra pantallas al ENTRAR en la fase: así el menú puede quedarse abierto
    if (prevPhase !== 'countdown'){
      // partida nueva: la cinta de la anterior deja de ser "esta partida"
      RSReplay.clearLast();
      clearEmotes();
      // el fondo se corrompe solo en peleas de escalera en pesadilla
      window.RSBG.setCorruption(currentLadder != null && ladderLoop > 0 ? corruptionColor() : null);
      showScreen(null); pieceFx.clear();
      // si venimos de subir la torre, la escena nueva ya entro a mitad de
      // viaje: repetir el corte aqui haria brusca la llegada
      if (!skipNextScene) window.RSBG.newScene();
      skipNextScene = false;
    }
    const secs = Math.ceil(state.countdownLeft/1000);
    countdownEl.style.display = 'flex';
    cdNum.textContent = secs > 0 ? secs : tr('game.go');
  } else if (state.phase === 'live'){
    if (prevPhase !== 'live'){
      showScreen(null); sfx('go');
      if (currentLadder != null) introTaunt();   // el rival te recibe con su frase
    }
    countdownEl.style.display = 'none';
  } else if (state.phase === 'over'){
    countdownEl.style.display = 'none';
    if (prevPhase !== 'over'){ showResult(); sfx(state.winner === you ? 'win' : 'end'); }
  }
  prevPhase = state.phase;
  updateAmbience();
  render();
}

// música y fondo reaccionan a la fase, al reloj 0 - 1 al agotarse y al jaque
function updateAmbience(){
  if (!state){ window.RSMusic.stop(); window.RSMusic.setDanger(false); window.RSBG.setIntensity(0); window.RSBG.setCorruption(null); return; }
  if (state.phase === 'countdown' || state.phase === 'live'){
    // cada rival de la escalera tiene su propia canción: misma semilla, misma pista
    const rival = (currentLadder != null && state.vsCPU) ? rivalAt(currentLadder) : null;
    window.RSMusic.setSeed(rival && rival.songSeed != null ? rival.songSeed : null);
    window.RSMusic.setStyle(musicStyle);
    if (musicOn) window.RSMusic.start(audioCtx); else window.RSMusic.stop();
    const p = state.matchMs ? Math.max(0, Math.min(1, 1 - state.timeLeft / state.matchMs)) : 0;
    const inten = state.phase === 'live' ? Math.pow(p, 1.35) : 0;
    window.RSMusic.setIntensity(inten);
    window.RSMusic.setDanger(state.phase === 'live' && !!state.check[you]);
    window.RSBG.setIntensity(inten);
  } else {
    window.RSMusic.stop();
    window.RSMusic.setDanger(false);
    window.RSBG.setIntensity(0);
  }
}

function handleReject(reason){
  const codeKeys = {
    'codigo-en-uso':'err.codeInUse',
    'sala-no-existe':'err.roomMissing',
    'codigo-vacio':'err.codeEmpty',
    'sala-llena':'err.roomFull',
    'ya-en-sala':'err.inRoom',
  };
  if (codeKeys[reason]){
    if (curScreen==='friend'){ codeErr.textContent = tr(codeKeys[reason]); }
    else { showToast(tr(codeKeys[reason])); }
    return;
  }
  const map = { 'sin-energia':'toast.noEnergy', 'ilegal':'toast.illegal', 'no-es-tuya':'toast.notYours', 'no-corriendo':'toast.notRunning', 'rey-protegido':'toast.kingGrace', 'rival-se-fue':'err.rivalGone', 'offline-local':'toast.offlineLocal' };
  showToast(map[reason] ? tr(map[reason]) : tr('toast.rejected'));
}

// Resultado
function showResult(){
  hideBanner();   // por si terminó estando en pausa
  const won = state.winner === you, draw = state.winner === 'draw';
  endFx(draw ? 'draw' : won ? 'win' : 'lose');              // estallido + flash + sacudida
  const rt = $('resultTxt'); rt.className='result';
  if (draw){ rt.classList.add('draw'); rt.textContent=tr('result.draw'); }
  else if (won){ rt.classList.add('win'); rt.textContent=tr('result.win'); }
  else { rt.classList.add('lose'); rt.textContent=tr('result.lose'); }
  const reasonTxt = state.reason==='time'
    ? tr('reason.time').replace('{w}', state.material.w).replace('{b}', state.material.b)
    : state.reason==='abandon' ? tr('reason.abandon') : tr('reason.king');
  btnRematch.disabled = false;
  btnRematch.textContent = tr('result.rematch');
  // la cinta de ESTA partida llegó justo antes del estado final
  $('btnWatch').style.display = RSReplay.hasLast() ? '' : 'none';
  stopTaunts();
  // escalera: al vencer avanza el progreso y el rival te deja su consejo.
  // si te gana el, te suelta su frase de victoria
  const rq = $('rivalQuote'), bn = $('btnNext');
  let rqText = '';          // la frase se escribe a maquina cuando el panel aparece
  let wonLadder = false;    // vencer a un rival: retrato agrietado
  let wasPossessed = false; // vencerlo en pesadilla: exorcismo
  let finalBoss = null;     // vencer al ultimo de la torre: apagon CRT + coronacion
  let towerDone = false;    // no queda nadie por encima: la torre esta terminada
  if (currentLadder != null && !draw){
    const r = rivalAt(currentLadder);
    const lang = I18N.getLang();
    resetPortraitFx();   // limpia esquirlas y grietas de una partida anterior
    $('rqImg').src = r.img || RV.DEFAULT_IMG;
    possessFx($('rqImg'), isPossessed(r));
    $('rqName').textContent = r.name;
    rq.classList.toggle('lost', !won);
    if (won){
      wonLadder = true;
      wasPossessed = isPossessed(r);
      const firstWin = currentLadder === ladderProg;   // primera vez que lo vences
      if (firstWin){
        ladderProg++;
        localStorage.setItem('rs-ladder', String(ladderProg));
      }
      rqText = r.quote[lang] || r.quote.es;
      const next = rivalAt(currentLadder + 1);
      bn.style.display = next ? '' : 'none';
      if (!next){
        finalBoss = r;
        towerDone = true;   // los logros de torre se deciden abajo, con los demas
        showToast(tr(ladderLoop > 0 ? 'ladder.doneNightmare' : 'ladder.done'), true);
      }
      // al caer el ultimo rival visible se revela el jefe secreto
      else if (next.secret && firstWin) showToast(tr('ladder.awaken'), true);
    } else {
      rqText = (r.gloat && (r.gloat[lang] || r.gloat.es)) || '';
      bn.style.display = 'none';
      // caer en la escalera ensucia la vuelta: adios «Torre impecable»
      if (ladderClean){ ladderClean = false; localStorage.setItem('rs-ladder-clean', '0'); }
    }
    $('rqTxt').textContent = '';
    rq.style.display = '';
  } else {
    rq.style.display = 'none';
    bn.style.display = 'none';
  }
  // === logros ============================================================
  // Un solo sitio decide: se junta el resumen de la partida con lo que sabemos
  // de la escalera y achievements.js devuelve los que se acaban de ganar
  const foeColor = you === 'w' ? 'b' : 'w';
  const fresh = ACH.evaluate({
    won, draw, reason: state.reason, vsCPU: state.vsCPU,
    elapsed: state.matchMs - state.timeLeft,
    foeEnergy: state.energy[foeColor],
    ladderWin: wonLadder, towerDone, loop: ladderLoop, ladderClean,
    caps: matchStats.caps, lostPiece: matchStats.lostPiece, lostQueen: matchStats.lostQueen,
    maxDeficit: matchStats.maxDeficit, foeStripped: matchStats.foeStripped,
  });
  if (fresh.length){
    // la corona sobre tu nombre sigue atada a superar la pesadilla
    if (!nightmareDone && ACH.has('pesadilla')){
      nightmareDone = true;
      localStorage.setItem('rs-nightmare-done', '1');
    }
    applyTheme();     // los temas recien ganados pierden el candado al instante
    updateAchTally();
  }

  // coreografia: el rey se tumba primero (1.1s); al jefe final le sigue el
  // apagon CRT y la coronacion antes de que entre el panel
  let panelDelay = won ? 950 : 550;
  if (finalBoss){
    if (finalBoss.machine){
      setTimeout(crtShutdown, 800);      // la maquina se apaga (pantalla negra)
      setTimeout(crownDrop, 2200);       // la corona cae sobre tu nombre en el negro
      panelDelay = 4300;
    } else {
      setTimeout(crownDrop, 500);
      panelDelay = 2300;
    }
  }
  setTimeout(() => {
    if (!state || state.phase !== 'over') return;           // por si volvió al menú
    showScreen('result');
    $('overlaySub').textContent = reasonTxt;
    if (rq.style.display !== 'none'){
      typeText($('rqTxt'), rqText);
      if (wonLadder && wasPossessed) setTimeout(exorcise, 300);
    }
  }, panelDelay);
  // los avisos de logro entran en fila detras del panel, uno cada vez: el toast
  // dura 900 ms, asi que 1300 entre uno y otro deja aire para leerlos
  fresh.forEach((id, i) => {
    const rw = ACH.rewardOf(id);
    const name = tr('ach.' + id + '.n');
    const msg = rw
      ? tr('ach.gotTheme').replace('{a}', name).replace('{t}', tr('theme.' + rw))
      : tr('ach.got').replace('{a}', name);
    setTimeout(() => showToast(msg, true), panelDelay + 700 + i * 1300);
  });
}

// === piezas de la coreografia de derrota ===
// limpia los restos visuales del retrato entre una partida y otra
function resetPortraitFx(){
  $('rqImg').parentElement.querySelectorAll('.wisp').forEach(x => x.remove());
}
// pesadilla: el espiritu de deep blue abandona al vencido y el retrato
// queda limpio, liberado de la posesion
function exorcise(){
  const wrap = $('rqImg').parentElement;
  const w = document.createElement('i');
  w.className = 'wisp';
  wrap.appendChild(w);
  setTimeout(() => possessFx($('rqImg'), false), 450);
  setTimeout(() => w.remove(), 1500);
}
// la frase del rival se escribe letra a letra con cursor parpadeante
let typeTimer = null;
function typeText(el, txt){
  clearInterval(typeTimer);
  if (!txt){ el.textContent = ''; el.classList.remove('typing'); return; }
  el.classList.add('typing');
  el.textContent = '';
  let i = 0;
  typeTimer = setInterval(() => {
    el.textContent = txt.slice(0, ++i);
    if (i >= txt.length){ clearInterval(typeTimer); el.classList.remove('typing'); }
  }, 24);
}
// apagon de monitor viejo: la pantalla colapsa a una linea, a un punto y a
// negro; el negro se mantiene hasta que "reenciende" al quitar el elemento
function crtShutdown(){
  const d = document.createElement('div');
  d.id = 'crtOff';
  d.appendChild(document.createElement('i'));
  document.body.appendChild(d);
  sfx('end');
  setTimeout(() => d.remove(), 3400);
}
// la corona cae desde lo alto y aterriza con rebote sobre tu nombre
function crownDrop(){
  const card = $(you === 'w' ? 'cardW' : 'cardB');
  const pname = card && card.querySelector('.pname');
  if (!pname) return;
  const t = pname.getBoundingClientRect();
  const tx = Math.round(t.left + 6), ty = Math.round(t.top - 8);
  const c = document.createElement('div');
  c.className = 'crowndrop';
  c.textContent = isHyprTheme(theme) ? '[^+^]' : '👑';
  document.body.appendChild(c);
  c.animate([
    { transform: `translate(${tx}px, -90px) scale(2.6) rotate(-14deg)`, opacity: 0 },
    { transform: `translate(${tx}px, ${Math.round(ty * 0.55)}px) scale(1.8) rotate(8deg)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${tx}px, ${ty}px) scale(1) rotate(0deg)`, offset: 0.72 },
    { transform: `translate(${tx}px, ${ty - 16}px) scale(1.08) rotate(-4deg)`, offset: 0.84 },
    { transform: `translate(${tx}px, ${ty}px) scale(1) rotate(0deg)` },
  ], { duration: 1300, easing: 'ease-in', fill: 'forwards' });
  sfx('win');
  setTimeout(() => {
    c.style.transition = 'opacity .6s';
    c.style.opacity = '0';
    setTimeout(() => c.remove(), 700);
  }, 2400);
}

// efectos de final de partida: cian al ganar, rojo al perder, dorado en empate
function endFx(kind){
  const hue = kind === 'win' ? 172 : kind === 'lose' ? 348 : 45;
  const f = $('flash');
  f.style.background = `hsl(${hue} 90% 60%)`;
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
  if (kind === 'lose'){
    boardWrap.classList.add('shake');
    setTimeout(() => boardWrap.classList.remove('shake'), 500);
  }
  const r = boardWrap.getBoundingClientRect();
  window.RSBG.burst(r.left + r.width/2, r.top + r.height/2, hue);
}

// Sonido
// iOS no deja sonar nada hasta que el usuario toca algo, y ademas SUSPENDE el
// contexto cada vez que la app se va a segundo plano. Por eso esto hace tres
// cosas y no una: crear, reanudar si quedo suspendido, y dar un empujon con un
// buffer mudo (Safari a veces se queda en "running" pero callado sin el).
function ensureAudio(){
  if(!audioCtx){
    try{ audioCtx=new (window.AudioContext||window.webkitAudioContext)(); }catch(_e){ return; }
  }
  if(audioCtx.state==='suspended'){ try{ audioCtx.resume(); }catch(_e){} }
  if(!audioCtx._kicked){
    audioCtx._kicked=true;
    try{
      const b=audioCtx.createBuffer(1,1,audioCtx.sampleRate);
      const src=audioCtx.createBufferSource();
      src.buffer=b; src.connect(audioCtx.destination); src.start(0);
    }catch(_e){}
  }
}
// Red de seguridad: los botones del menu ya llaman a ensureAudio, pero si la
// primera interaccion del usuario es otra (tocar el tablero, el tutorial) el
// contexto naceria FUERA de un gesto y por tanto mudo. Una sola vez, al primer
// toque, pase donde pase.
window.addEventListener('pointerdown', function unlockAudio(){ ensureAudio(); }, { once:true, capture:true });
function sfx(kind){
  if(!sfxOn||!audioCtx) return;
  const t=audioCtx.currentTime, o=audioCtx.createOscillator(), g=audioCtx.createGain();
  o.connect(g); g.connect(audioCtx.destination);
  let f=520,d=0.06,type='triangle',vol=0.06;
  if(kind==='cap'){ f=180; d=0.12; type='sawtooth'; vol=0.09; }
  if(kind==='check'){ f=760; d=0.16; type='square'; vol=0.08; }
  if(kind==='go'){ f=660; d=0.18; type='triangle'; vol=0.09; }
  if(kind==='end'){ f=320; d=0.4; type='sawtooth'; vol=0.1; }
  if(kind==='win'){ f=440; d=0.45; type='triangle'; vol=0.1; }
  o.type=type; o.frequency.setValueAtTime(f,t);
  if(kind==='cap'||kind==='end') o.frequency.exponentialRampToValueAtTime(f*0.5,t+d);
  if(kind==='go') o.frequency.exponentialRampToValueAtTime(f*1.5,t+d);
  if(kind==='win') o.frequency.exponentialRampToValueAtTime(f*2,t+d);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.0001,t+d);
  o.start(t); o.stop(t+d+0.02);
}

// sonido de la subida de la torre: whoosh de ruido filtrado + riser tonal.
// Cambia con el modo: limpio en la primera vuelta, y en pesadilla suena a la
// maquina que controla la torre (blue grave, green ondulante, red aspero)
function ascendSfx(color){
  if (!sfxOn || !audioCtx) return;
  const t = audioCtx.currentTime, dur = ASCEND_MS / 1000;
  // whoosh: el aire del ascensor, un pasabanda que abre al acelerar
  const nb = audioCtx.createBuffer(1, Math.ceil(audioCtx.sampleRate * dur), audioCtx.sampleRate);
  const ch = nb.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  const src = audioCtx.createBufferSource(); src.buffer = nb;
  const bp = audioCtx.createBiquadFilter();
  bp.type = 'bandpass'; bp.Q.value = color ? 3 : 1.2;
  bp.frequency.setValueAtTime(140, t);
  bp.frequency.exponentialRampToValueAtTime(color === 'red' ? 950 : color ? 640 : 1500, t + dur * 0.8);
  const ng = audioCtx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(color ? 0.15 : 0.11, t + dur * 0.35);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp); bp.connect(ng); ng.connect(audioCtx.destination);
  src.start(t); src.stop(t + dur);
  // riser: tono que sube con el viaje; timbre y afinacion segun el modo
  const riser = (type, f0, f1, vol, detune) => {
    const o = audioCtx.createOscillator(), g2 = audioCtx.createGain();
    o.type = type; o.detune.value = detune || 0;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.85);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g2); g2.connect(audioCtx.destination);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  };
  if (!color){
    riser('triangle', 160, 640, 0.045);
  } else if (color === 'blue'){
    riser('square', 55, 165, 0.035);          // zumbido grave de maquina
    riser('square', 55, 165, 0.035, 12);      // par desafinado: batido lento
  } else if (color === 'green'){
    const o = riser('sawtooth', 70, 240, 0.04);
    const lfo = audioCtx.createOscillator(), lg = audioCtx.createGain();
    lfo.frequency.value = 6.5; lg.gain.value = 14;   // ondulacion enferma
    lfo.connect(lg); lg.connect(o.frequency);
    lfo.start(t); lfo.stop(t + dur);
  } else {
    riser('sawtooth', 90, 300, 0.04);         // aspero y furioso
    riser('sawtooth', 90, 300, 0.04, -25);
  }
  // llegada al piso: campanita de ascensor limpia, o golpe sordo en pesadilla
  const o2 = audioCtx.createOscillator(), g3 = audioCtx.createGain();
  o2.type = 'sine';
  o2.frequency.setValueAtTime(color ? 62 : 990, t + dur * 0.92);
  g3.gain.setValueAtTime(0.0001, t);
  g3.gain.setValueAtTime(color ? 0.16 : 0.07, t + dur * 0.92);
  g3.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.92 + 0.45);
  o2.connect(g3); g3.connect(audioCtx.destination);
  o2.start(t + dur * 0.9); o2.stop(t + dur * 0.92 + 0.5);
}

// Toast + leyenda
// banner persistente rival desconectado: se muestra hasta reconexión o fin
function showBanner(msg){ const b = $('banner'); b.textContent = msg; b.classList.add('show'); }
function hideBanner(){ const b = $('banner'); if (b) b.classList.remove('show'); }

let toastTimer=null;
function showToast(msg, good){
  toastEl.textContent = msg;
  toastEl.classList.toggle('good', !!good);   // verde para avisos positivos
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 900);
}
// rejilla de ajustes por pieza sala privada: coste de mover + energía al comerla
function buildCfgPieces(){
  const grid = $('cfgPieces'); if (!grid) return;
  grid.innerHTML = `<div class="cfg-h"></div><div class="cfg-h">${tr('friend.h.cost')}</div><div class="cfg-h">${tr('friend.h.eat')}</div>`;
  const refund = window.RSConfig.energy.captureRefund;
  ['p','n','b','r','q','k'].forEach(t => {
    const name = document.createElement('div');
    name.className = 'cfg-name';
    name.innerHTML = `<span class="g">${pieceMarkup(t, 'w')}</span>${pieceName(t)}`;
    grid.appendChild(name);
    const cost = document.createElement('input');
    cost.type = 'number'; cost.min = '0'; cost.max = '20'; cost.step = '1';
    cost.id = 'cfgCost_' + t; cost.value = E.MOVE_COST[t];
    grid.appendChild(cost);
    if (t === 'k'){
      const dash = document.createElement('div');
      dash.className = 'cfg-dash'; dash.textContent = '—';   // capturar al rey acaba la partida
      grid.appendChild(dash);
    } else {
      const ref = document.createElement('input');
      ref.type = 'number'; ref.min = '0'; ref.max = '10'; ref.step = '0.5';
      ref.id = 'cfgRef_' + t; ref.value = E.VALUE[t] * refund;
      grid.appendChild(ref);
    }
  });
}

function buildLegend(){
  const row=$('legendRow'); row.innerHTML='';
  ['p','n','b','r','q','k'].forEach(t=>{
    const chip=document.createElement('div'); chip.className='chip';
    const recover = E.VALUE[t] ? '+'+(E.VALUE[t]*window.RSConfig.energy.captureRefund) : '--';
    chip.innerHTML=`<span class="g">${pieceMarkup(t, 'w')}</span> <b>${E.MOVE_COST[t]}</b> <i>${recover}</i>`;
    chip.title = tr('legend.chip').replace('{name}', pieceName(t)).replace('{cost}', E.MOVE_COST[t]).replace('{rec}', recover);
    row.appendChild(chip);
  });
}

// Botones
btnQueue.addEventListener('click', () => { ensureAudio(); sendName(); leaveIfInGame(); currentLadder = null; send({t:'queue'}); });
btnAgain.addEventListener('click', () => { ensureAudio(); sendName(); currentLadder = null; send({t:'queue'}); });
btnCPU .addEventListener('click', () => { ensureAudio(); sendName(); leaveIfInGame(); currentLadder = null; send({t:'cpu'}); });
btnCPU2.addEventListener('click', () => { ensureAudio(); sendName(); currentLadder = null; send({t:'cpu'}); });
btnCancel.addEventListener('click', () => send({t:'cancel'}));
if ($('btnSearchLadder')){
  $('btnSearchLadder').addEventListener('click', () => {
    startLadderFight(Math.min(ladderProg, RV.RIVALS.length - 1));
  });
}
// en partida, el menú solo se ABRE no abandona; fuera de partida vuelve al lobby
const inGame = () => !!(state && (state.phase === 'live' || state.phase === 'countdown'));
menuBtn.addEventListener('click', () => { if (inGame()) showScreen('menu'); else send({t:'leave'}); });
$('btnResume').addEventListener('click', () => showScreen(null));
// menú principal desde la pantalla de resultado: sales de la sala y el
// servidor te devuelve al lobby, que abre el menú
$('btnMenu2').addEventListener('click', () => { currentLadder = null; send({t:'leave'}); });
// Escape: desde cualquier subpantalla se regresa al menú principal
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (emoteTrayOpen()){ closeEmoteTray(); return; }   // primero se guardan los emotes
  if (tourEls){ endTour(); return; }   // el tutorial de bienvenida también se cierra con Escape
  if (curScreen === 'replays') showScreen('settings');   // cuelga de ajustes
  else if (curScreen === 'help') showScreen('tut');   // las reglas cuelgan del tutorial
  else if (curScreen === 'friend' || curScreen === 'tut' || curScreen === 'ladder' || curScreen === 'board' || curScreen === 'settings') showScreen('menu');
  else if (curScreen === 'replay') RSReplay.back();
  else if (curScreen === 'result'){ currentLadder = null; send({t:'leave'}); }
  else if (curScreen === 'menu' && inGame()) showScreen(null);   // en partida, cierra el menú
});
// elegir otro modo estando en partida = abandonarla primero
function leaveIfInGame(){ if (inGame()) send({t:'leave'}); }
// salas privadas
btnFriend.addEventListener('click', () => { showScreen('friend'); setTimeout(()=>codeInput.focus(),50); });
btnBack.addEventListener('click', () => showScreen('menu'));
btnCreate.addEventListener('click', () => {
  ensureAudio(); sendName(); leaveIfInGame(); currentLadder = null;
  const opts = { minutes: +$('cfgMin').value, start: +$('cfgStart').value, regen: +$('cfgRegen').value, costs: {}, refunds: {} };
  ['p','n','b','r','q','k'].forEach(t => {
    const c = $('cfgCost_' + t); if (c && c.value !== '') opts.costs[t] = +c.value;
    const rf = $('cfgRef_' + t); if (rf && rf.value !== '') opts.refunds[t] = +rf.value;
  });
  send({t:'create', code: codeInput.value, opts});
});
btnJoin.addEventListener('click', () => { ensureAudio(); sendName(); leaveIfInGame(); currentLadder = null; send({t:'join', code: codeInput.value}); });
btnCancelWait.addEventListener('click', () => send({t:'cancel'}));
codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase(); codeErr.textContent=''; });
codeInput.addEventListener('keydown', (e) => { if (e.key==='Enter') btnJoin.click(); });
// --- iconos ---------------------------------------------------------------
// Los ayudantes viven en icons.js porque los comparte el reproductor; aquí
// solo se les pone un nombre corto para no reescribir todas las llamadas
const setIcon = RSIcons.set, iconBtn = RSIcons.btn, iconBtnText = RSIcons.text;

// pintado inicial: se hace UNA vez, antes del primer applyLang. A partir de
// aquí los botones solo cambian de forma (setIcon) o de palabra (iconBtnText).
// La botonera del reproductor se pinta sola, en RSReplay.init()
iconBtn($('soundBtn'), sfxOn ? 'sound' : 'mute', 'SFX');
iconBtn($('musicBtn'), musicOn ? 'music' : 'mute', '');
iconBtn(menuBtn, 'menu', '');
iconBtn($('btnResume'), 'play', '');
iconBtn($('btnSettings'), 'settings', '');

// El reproductor de repeticiones es un módulo aparte (replay.js) y no toca
// ninguna global de aquí: se le pasan las cuatro cosas que no puede saber
// solo. `state` va envuelto en una función porque cambia en cada snapshot;
// pasar el valor lo congelaría en el null del arranque
RSReplay.init({
  showScreen,
  sfx,
  ensureAudio,
  glyph: GLYPH,
  isMatchOver: () => !!(state && state.phase === 'over'),
});

// El tutorial jugable (tutorial.js) es otra isla con el mismo trato: se le
// pasa lo justo y no toca ninguna global de aquí
RSTutorial.init({ showScreen, sfx, ensureAudio, toast: showToast, glyph: GLYPH });

$('soundBtn').addEventListener('click', function(){ sfxOn=!sfxOn; setIcon(this, sfxOn?'sound':'mute'); ensureAudio(); });
function musicBtnText(){
  setIcon($('musicBtn'), musicOn ? 'music' : 'mute');
  iconBtnText($('musicBtn'), tr('top.music'));
}
$('musicBtn').addEventListener('click', function(){
  musicOn = !musicOn;
  localStorage.setItem('rs-music', musicOn ? '1' : '0');
  musicBtnText();
  ensureAudio();
  updateAmbience();
});

// Idioma: aplica todas las traducciones estáticas y construidas
function applyLang(){
  document.documentElement.lang = I18N.getLang();
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = tr(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = tr(el.dataset.i18nHtml); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = tr(el.dataset.i18nPh); });
  document.querySelectorAll('#cfgRegen option').forEach(o => { o.textContent = tr('friend.regenOpt').replace('{n}', o.value); });
  document.querySelectorAll('#langRow .tbtn').forEach(b => b.classList.toggle('on', b.dataset.lang === I18N.getLang()));
  musicBtnText();
  // etiqueta de cada emote: título al pasar el ratón y texto para lectores
  document.querySelectorAll('#emoteRow button').forEach(b => {
    const e = EM.EMOTES[+b.dataset.emote];
    if (!e) return;
    b.title = tr(e.key);
    b.setAttribute('aria-label', tr(e.key));
  });
  emoteKey.title = tr('emote.open');
  emoteKey.setAttribute('aria-label', tr('emote.open'));
  // los iconos ya están pintados: al cambiar de idioma solo se retraduce la
  // palabra de al lado y el texto que sale al pasar el ratón
  iconBtnText(menuBtn, tr('top.menu'));
  iconBtnText($('btnResume'), tr('menu.resume'));
  RSReplay.retitle();   // los textos de ayuda de la botonera del reproductor
  RSTutorial.retitle();   // el tutorial repinta su índice o su lección en el idioma nuevo
  statusTxt.textContent = tr(lastStatusKey);
  enableMenu(menuEnabled);
  buildLegend();
  buildCfgPieces();
  buildHelp();
  buildLadder();
  buildThemeGrid();   // los nombres de los temas y de los logros tambien se traducen
  buildHyprPieceRow();
  buildAch();
  updateAchTally();
  if (curScreen) showScreen(curScreen);
  if (state) render();
  // la marca se aparta de la píldora de idiomas fija su ancho depende de cuántos haya
  const lr = $('langRow'), brand = document.querySelector('.brand');
  if (lr && brand) brand.style.marginLeft = (lr.offsetWidth + 14) + 'px';
}

// botones de idioma: uno por cada idioma de i18n.js añadir idioma = solo editar ese archivo
const langRow = $('langRow');
I18N.LANGS.forEach(l => {
  const b = document.createElement('button');
  b.className = 'btn tbtn';
  b.dataset.lang = l;
  b.textContent = l.toUpperCase();
  b.addEventListener('click', () => { I18N.setLang(l); localStorage.setItem('rs-lang', l); applyLang(); });
  langRow.appendChild(b);
});

// tutorial cómo jugar: lista de reglas desde i18n.js; clic = demo animada
function buildHelp(){
  const list = $('helpList'); if (!list) return;
  list.innerHTML = '';
  for (let i = 1; i <= 11; i++){
    const item = document.createElement('div');
    item.className = 'help-item';
    item.innerHTML = `<b>${i}</b>${tr('tut.' + i)}`;
    item.addEventListener('click', () => {
      [...list.children].forEach(x => x.classList.remove('active'));
      item.classList.add('active');
      playDemo(i);
    });
    list.appendChild(item);
  }
}
// «Cómo jugar» abre el tutorial jugable; la lista de reglas cuelga de él
btnHelp.addEventListener('click', () => { showScreen('tut'); RSTutorial.open(); });
btnHelpBack.addEventListener('click', () => showScreen('tut'));

// Demos del tutorial: mini-tablero que RECREA cada regla.
// Cada demo es solo piezas + coordenadas; el reproductor anima
// movimientos, capturas, costes flotantes y efectos en bucle.
let demoPieces = [], demoGen = 0;
const dSleep = (ms) => new Promise(r => setTimeout(r, ms));

function demoInit(){
  const sqs = $('demoSqs');
  if (sqs.childElementCount) return;
  for (let r=0; r<8; r++) for (let c=0; c<8; c++){
    const d = document.createElement('div');
    d.className = 'dsq ' + ((r+c)%2 ? 'd' : 'l');
    d.style.left = c*12.5 + '%'; d.style.top = r*12.5 + '%';
    sqs.appendChild(d);
  }
}
function demoReset(set){
  $('demoPieces').innerHTML = '';
  $('demoFx').innerHTML = '';
  $('demoBoard').classList.remove('danger');
  demoPieces = set.map(([col, t, r, c]) => {
    const el = document.createElement('div');
    el.className = 'dpiece ' + col;
    el.innerHTML = pieceMarkup(t, col);
    el.style.transform = `translate(${c*100}%, ${r*100}%)`;
    $('demoPieces').appendChild(el);
    return { el, r, c };
  });
}
const dAt = (r, c) => demoPieces.find(p => p.r === r && p.c === c);
function dFloat(r, c, txt, mood){
  const f = document.createElement('div');
  f.className = 'dfloat' + (mood ? ' ' + mood : '');
  f.textContent = txt;
  f.style.left = c*12.5 + '%'; f.style.top = (r*12.5 + 1) + '%';
  $('demoBoard').appendChild(f);
  setTimeout(() => f.remove(), 1150);
}
function dBeamH(r, c){
  const b = document.createElement('div');
  b.className = 'dbeam';
  b.style.left = c*12.5 + '%'; b.style.top = (r*12.5 + 5.5) + '%';
  b.style.width = '12.5%'; b.style.height = '1.6%';
  $('demoFx').appendChild(b);
}
function dGold(r, c){
  const g = document.createElement('div');
  g.className = 'dgold';
  g.style.left = (c*12.5 + 1) + '%'; g.style.top = (r*12.5 + 1) + '%';
  g.style.width = '10.5%'; g.style.height = '10.5%';
  $('demoFx').appendChild(g);
}
function dMove(fr, fc, r2, c2, cost, gain){
  const p = dAt(fr, fc); if (!p) return;
  const victim = dAt(r2, c2);
  if (victim){
    demoPieces = demoPieces.filter(x => x !== victim);
    setTimeout(() => { victim.el.style.opacity = 0; setTimeout(() => victim.el.remove(), 260); }, 200);
  }
  p.r = r2; p.c = c2;
  p.el.style.transform = `translate(${c2*100}%, ${r2*100}%)`;
  if (cost != null) dFloat(r2, c2, cost, String(cost).startsWith('-') ? '' : 'good');
  if (gain != null) setTimeout(() => dFloat(r2, c2, gain, 'good'), 420);
}

// guiones: los números salen de config/engine para no quedar desfasados
function demoScript(n){
  const C = E.MOVE_COST, V = E.VALUE;
  const R = window.RSConfig.energy.captureRefund;
  const S = window.RSConfig.energy.checkSurcharge;
  const QM = window.RSConfig.rules.queenMinCost;
  const laneRow4 = []; for (let c = 1; c < 8; c++) laneRow4.push([4, c]);
  const D = {
    1:{ set:[['w','p',6,4],['b','p',1,4],['w','n',7,6]],
        steps:[ {mv:[6,4,4,4],cost:'-'+C.p}, {mv:[1,4,3,4],cost:'-'+C.p,d:550}, {mv:[7,6,5,5],cost:'-'+C.n} ] },
    2:{ set:[['w','p',6,0],['w','n',7,1],['w','r',7,7]],
        steps:[ {mv:[6,0,5,0],cost:'-'+C.p}, {mv:[7,1,5,2],cost:'-'+C.n}, {mv:[7,7,4,7],cost:'-'+C.r} ] },
    3:{ set:[['w','b',4,2],['b','n',2,4],['w','p',4,5],['b','r',3,6]],
        steps:[ {mv:[4,2,2,4],cost:'-'+C.b,gain:'+'+(V.n*R)}, {mv:[4,5,3,6],cost:'-'+C.p,d:1100} ] },
    4:{ set:[['w','k',7,4],['b','r',3,0]],
        steps:[ {mv:[3,0,3,4],cost:'-'+C.r}, {fx:'check',d:1100}, {mv:[7,4,6,3],cost:'-'+(C.k+S)}, {fx:'calm',d:400} ] },
    5:{ set:[['w','q',4,7],['b','k',0,7]],
        steps:[ {mv:[4,7,0,7],cost:'-'+C.q}, {float:tr('result.win'),at:[0,7],mood:'good',d:1000} ] },
    6:{ set:[['w','p',6,3]],
        steps:[ {mv:[6,3,5,3],cost:'-'+C.p}, {mv:[5,3,4,3],cost:'-'+(C.p+1)}, {mv:[4,3,3,3],cost:'-'+(C.p+2)} ] },
    7:{ set:[['w','n',5,4],['b','b',3,5]],
        steps:[ {mv:[5,4,3,5],cost:'-'+C.n,gain:'+'+(V.b*R)}, {mv:[3,5,1,4],cost:'-'+(C.n-1)} ] },
    8:{ set:[['w','q',7,3],['b','n',5,3]],
        steps:[ {mv:[7,3,5,3],cost:'-'+C.q}, {mv:[5,3,5,6],cost:'-'+Math.max(QM, C.q-1)} ] },
    9:{ set:[['w','r',4,0],['b','b',2,6]],
        steps:[ {fx:'lane',at:laneRow4,d:900}, {mv:[2,6,6,2],cost:'-'+C.b}, {float:'+1',at:[4,4],mood:'bad',d:900} ] },
    10:{ set:[['w','p',4,4],['w','n',6,3],['b','b',2,6]],
        steps:[ {mv:[2,6,4,4],cost:'-'+C.b}, {fx:'gold',at:[4,4],d:850}, {mv:[6,3,4,4],cost:'0'}, {float:tr('toast.freecap'),at:[3,4],mood:'good',d:1000} ] },
    11:{ set:[['w','k',7,4],['w','r',7,7]],
        steps:[ {mv:[7,4,7,6],cost:'-'+C.k}, {mv:[7,7,7,5],d:300} ] },
  };
  return D[n];
}

function stopDemo(){
  demoGen++;
  const w = $('demoWrap'); if (w) w.style.display = 'none';
  const b = $('demoBoard'); if (b) b.classList.remove('danger');
}
async function playDemo(n){
  const demo = demoScript(n);
  if (!demo) return;
  demoInit();
  demoGen++;
  const gen = demoGen;
  $('demoWrap').style.display = '';
  while (gen === demoGen){                         
    demoReset(demo.set);
    await dSleep(500);
    for (const s of demo.steps){
      if (gen !== demoGen) return;
      if (s.mv) dMove(s.mv[0], s.mv[1], s.mv[2], s.mv[3], s.cost, s.gain);
      if (s.fx === 'check') $('demoBoard').classList.add('danger');
      if (s.fx === 'calm')  $('demoBoard').classList.remove('danger');
      if (s.fx === 'lane')  s.at.forEach(([r, c]) => dBeamH(r, c));
      if (s.fx === 'gold')  dGold(s.at[0], s.at[1]);
      if (s.float) dFloat(s.at[0], s.at[1], s.float, s.mood);
      await dSleep(s.d || 950);
    }
    await dSleep(1500);
  }
}

// === tutorial de bienvenida: la primera visita recorre el menú principal ===
// señalando qué es cada cosa con un foco dorado y una burbuja. Los textos
// viven en i18n.js (tour.). Se guarda en rs-tour para no repetirse;
// ?tour=1 lo fuerza en esta sesión (útil para volver a verlo o probarlo)
const TOUR_STEPS = [
  { key:'tour.welcome' },                 // sin objetivo: presentación a oscuras
  { id:'nameInput',   key:'tour.name' },
  { id:'btnLadder',   key:'tour.ladder' },
  { id:'btnFriend',   key:'tour.friend' },
  { id:'btnQueue',    key:'tour.search' },
  { id:'btnHelp',     key:'tour.help' },
  { id:'btnBoard',    key:'tour.board' },
  { id:'btnSettings', key:'tour.settings' },
  { id:'langRow',     key:'tour.lang' },
];
let tourStep = -1, tourEls = null;

function startTour(){
  if (tourEls || inGame()) return;
  if (curScreen && curScreen !== 'menu') return;   // solo sobre el menú
  const bk = document.createElement('div'); bk.className = 'tour-backdrop';
  const hi = document.createElement('div'); hi.className = 'tour-hilite';
  const tip = document.createElement('div'); tip.className = 'tour-tip';
  bk.addEventListener('click', tourNext);   // tocar fuera también avanza
  document.body.append(bk, hi, tip);
  tourEls = { bk, hi, tip };
  tourStep = -1;
  tourNext();
}
function endTour(){
  if (!tourEls) return;
  localStorage.setItem('rs-tour', '1');
  for (const el of Object.values(tourEls)) el.remove();
  tourEls = null; tourStep = -1;
}
function tourNext(){
  tourStep++;
  if (tourStep >= TOUR_STEPS.length){ endTour(); return; }
  renderTourStep();
}
function renderTourStep(){
  if (!tourEls) return;
  const { hi, tip } = tourEls;
  const s = TOUR_STEPS[tourStep];
  const target = s.id ? $(s.id) : null;
  // foco sobre el objetivo; sin objetivo, ventana de tamaño cero: todo oscuro
  if (target){
    const r = target.getBoundingClientRect();
    hi.classList.remove('full');
    hi.style.left = (r.left - 6) + 'px';
    hi.style.top = (r.top - 6) + 'px';
    hi.style.width = (r.width + 12) + 'px';
    hi.style.height = (r.height + 12) + 'px';
  } else {
    hi.classList.add('full');
    hi.style.left = '50vw'; hi.style.top = '40vh';
    hi.style.width = '0px'; hi.style.height = '0px';
  }
  let dots = '';
  for (let i = 0; i < TOUR_STEPS.length; i++) dots += `<i class="${i === tourStep ? 'on' : ''}"></i>`;
  const last = tourStep === TOUR_STEPS.length - 1;
  tip.innerHTML =
    `<div class="tour-step">${escHtml(tr('tour.title'))} · ${tourStep + 1}/${TOUR_STEPS.length}</div>` +
    `<div class="tour-txt">${tr(s.key)}</div>` +   // texto de i18n: los <b> son intencionales
    `<div class="tour-foot"><div class="tour-dots">${dots}</div>` +
    `<button class="tour-skip">${escHtml(tr('tour.skip'))}</button>` +
    `<button class="tour-next">${escHtml(tr(last ? 'tour.done' : 'tour.next'))}</button></div>`;
  tip.querySelector('.tour-skip').addEventListener('click', endTour);
  tip.querySelector('.tour-next').addEventListener('click', tourNext);
  // la burbuja re-entra en cada paso
  tip.style.animation = 'none'; void tip.offsetWidth; tip.style.animation = '';
  positionTourTip(target);
}
// la burbuja va bajo el objetivo; si no cabe, encima; siempre dentro de pantalla
function positionTourTip(target){
  const tip = tourEls.tip;
  const vw = innerWidth, vh = innerHeight;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let left, top;
  if (target){
    const r = target.getBoundingClientRect();
    left = r.left + r.width / 2 - tw / 2;
    top = r.bottom + 14;
    if (top + th > vh - 8) top = r.top - th - 14;
    if (top < 8) top = Math.min(vh - th - 8, r.bottom + 14);
  } else {
    left = vw / 2 - tw / 2;
    top = vh / 2 - th / 2;
  }
  tip.style.left = Math.max(8, Math.min(left, vw - tw - 8)) + 'px';
  tip.style.top = Math.max(8, top) + 'px';
}
window.addEventListener('resize', () => { if (tourEls) renderTourStep(); });

// clasificación: pide el top al servidor y lo pinta al llegar
const escHtml = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderBoard(msg){
  const list = $('boardList');
  list.innerHTML = '';
  if (!msg.rows || !msg.rows.length){
    list.innerHTML = `<div class="help-item">${tr('board.empty')}</div>`;
  } else {
    const head = document.createElement('div');
    head.className = 'board-row head';
    head.innerHTML = `<span class="rk">#</span><span class="nm">${tr('board.h.player')}</span><span class="el">Elo</span><span class="wl">${tr('board.h.record')}</span>`;
    list.appendChild(head);
    for (const r of msg.rows){
      const row = document.createElement('div');
      row.className = 'board-row' + (msg.me && r.rank === msg.me.rank && r.disc === msg.me.disc ? ' me' : '');
      const nm = escHtml(r.name || 'Anon');
      row.innerHTML = `<span class="rk">${r.rank}</span>` +
                      `<span class="nm">${nm}<small>#${r.disc}</small></span>` +
                      `<span class="el">${r.elo}</span>` +
                      `<span class="wl">${r.wins}/${r.losses}/${r.draws}</span>`;
      list.appendChild(row);
    }
  }
  $('boardMe').textContent = msg.me ? `${tr('board.you')}: #${msg.me.rank} · ${msg.me.elo} Elo` : '';
}
$('btnBoard').addEventListener('click', () => {
  $('boardList').innerHTML = `<div class="help-item">${tr('board.loading')}</div>`;
  $('boardMe').textContent = '';
  send({ t:'top' });
  showScreen('board');
});
$('btnBoardBack').addEventListener('click', () => showScreen('menu'));

// === emotes rápidos: 6 caras del juego, cero chat libre y cero moderación ===
// Las caras se dibujan en SVG y viven en emotes.js (editable). El servidor
// solo recibe el índice, valida rango y frecuencia, y lo reparte a la sala
// con el color de quien lo mandó. Aquí estalla sobre su tarjeta.
const EM = window.RSEmotes;
let emoteCool = false;
EM.EMOTES.forEach((e, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.emote = i;          // applyLang re-traduce su etiqueta al cambiar idioma
  b.innerHTML = EM.svg(i);
  b.addEventListener('click', () => sendEmote(i));
  $('emoteRow').appendChild(b);
});

// --- la bandeja: cerrada por defecto ------------------------------------
// Seis caras colgando bajo el tablero toda la partida eran ruido y ocupaban
// sitio. Ahora hay UNA tecla y las caras se despliegan al pulsarla, como en
// los juegos de móvil. Se cierra sola al mandar una, al tocar fuera o con Esc
const emoteKey = $('emoteKey');
emoteKey.innerHTML = RSIcons.svg('smile');
function emoteTrayOpen(){ return $('emoteDock').classList.contains('open'); }
function closeEmoteTray(){
  if (!emoteTrayOpen()) return;
  $('emoteDock').classList.remove('open');
  emoteKey.setAttribute('aria-expanded', 'false');
  setIcon(emoteKey, 'smile');
}
function toggleEmoteTray(){
  if (emoteTrayOpen()) return closeEmoteTray();
  $('emoteDock').classList.add('open');
  emoteKey.setAttribute('aria-expanded', 'true');
  setIcon(emoteKey, 'close');   // la carita se convierte en aspa
}
emoteKey.addEventListener('click', (e) => { e.stopPropagation(); ensureAudio(); toggleEmoteTray(); });
// tocar fuera cierra, pero no si el clic fue dentro de la propia bandeja
document.addEventListener('click', (e) => {
  if (emoteTrayOpen() && !$('emoteDock').contains(e.target)) closeEmoteTray();
});

function sendEmote(i){
  if (!emotesOn || emoteCool || !state || state.vsCPU) return;
  ensureAudio();
  send({ t:'emote', i });
  closeEmoteTray();             // mandas y se guarda: no tapa el tablero
  // enfriamiento local a juego con el del servidor: la tecla se apaga
  emoteCool = true;
  $('emoteDock').classList.add('cool');
  setTimeout(() => { emoteCool = false; $('emoteDock').classList.remove('cool'); }, 1300);
}
// el emote SALE DEL REY de quien lo manda, como si lo dijera la pieza:
// una burbuja sobre su casilla. Si no hay rey (partida terminada por captura)
// cae de vuelta a la tarjeta del jugador, que siempre está ahí
function showEmoteBurst(color, i){
  const e = EM.EMOTES[i];
  if (!e) return;
  emoteSfx(e.id);
  const layer = $('emoteLayer');
  const king = (state && state.board) ? E.findKing(state.board, color) : null;
  if (!layer || !king){ cardEmote(color, i); return; }
  layer.querySelectorAll('[data-side="' + color + '"]').forEach(x => x.remove());   // uno por bando
  const a = document.createElement('div');
  a.className = 'emote-anchor ' + color;
  a.dataset.side = color;
  a.innerHTML = '<div class="emote-bubble">' + EM.svg(i) + '</div>';
  placeEmote(a, king);
  layer.appendChild(a);
  setTimeout(() => a.remove(), 2000);   // a juego con emoteBubble (1.9s)
}
// coloca el ancla sobre la casilla del rey. Si el rey está en la fila de
// arriba no cabe la burbuja encima, así que se le da la vuelta y va debajo.
// El left se recorta para que la burbuja no se salga por los lados
function placeEmote(a, king){
  const d = toDisplay(king.r, king.c);
  const below = d.dr === 0;
  a.classList.toggle('below', below);
  a.style.left = Math.min(94, Math.max(6, (d.dc + 0.5) * 12.5)) + '%';
  a.style.top  = (below ? d.dr + 1 : d.dr) * 12.5 + '%';
}
// si el rey se mueve mientras su burbuja está en pantalla, la burbuja lo sigue
function trackEmotes(){
  const layer = $('emoteLayer');
  if (!layer || !layer.children.length || !state || !state.board) return;
  for (const a of layer.children){
    const king = E.findKing(state.board, a.dataset.side);
    if (king) placeEmote(a, king);
  }
}
function clearEmotes(){ const l = $('emoteLayer'); if (l) l.innerHTML = ''; }
// respaldo: el emote sobre la tarjeta del jugador, como antes
function cardEmote(color, i){
  const card = $(color === 'w' ? 'cardW' : 'cardB');
  if (!card) return;
  card.querySelectorAll('.emote-burst').forEach(x => x.remove());
  const b = document.createElement('span');
  b.className = 'emote-burst';
  b.innerHTML = EM.svg(i);
  card.appendChild(b);
  setTimeout(() => b.remove(), 2300);
}

// --- sonidos de los emotes ---------------------------------------------
// Cortos y BAJITOS a propósito: el tope aquí es 0.042, por debajo de los
// efectos del juego (0.06 a 0.1), para que acompañen sin tapar la partida.
// Cada uno tiene su propia voz, a juego con la cara.
function tone(t0, freq, dur, type, vol, bendTo){
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (bendTo) o.frequency.exponentialRampToValueAtTime(bendTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
  return o;
}
// una palmada no es una nota: es ruido. Ruido blanco corto, filtrado en banda
// y con caída inmediata. Sin esto el aplauso suena a timbre, no a burla
function clap(t0, vol){
  const len = Math.floor(audioCtx.sampleRate * 0.06);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buf;
  const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass';
  bp.frequency.value = 1500; bp.Q.value = 1.1;
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06);
  src.connect(bp); bp.connect(g); g.connect(audioCtx.destination);
  src.start(t0); src.stop(t0 + 0.07);
}
const EMOTE_SFX = {
  // señalar: cuatro golpecitos que bajan, un "je je je je" en tu cara
  senala:  (t) => { [0, .08, .16, .24].forEach((d, k) => tone(t + d, 760 - k * 70, .07, 'square', .02)); },
  // aplauso: DOS palmadas separadas y secas. El silencio entre ellas es el
  // sarcasmo; tres seguidas ya sonarían a ovación de verdad
  aplauso: (t) => { clap(t, .042); clap(t + .42, .038); },
  // bostezo: un suspiro que sube poco y cae largo
  bostezo: (t) => { tone(t, 300, .2, 'sine', .03, 470); tone(t + .19, 460, .42, 'sine', .034, 175); },
  // llora más: un "buaaa" que cae temblando (el LFO es el temblor del berrinche)
  llora:   (t) => {
    const o = tone(t, 560, .42, 'sine', .04, 190);
    const lfo = audioCtx.createOscillator(), lg = audioCtx.createGain();
    lfo.frequency.value = 11; lg.gain.value = 26;
    lfo.connect(lg); lg.connect(o.frequency);
    lfo.start(t); lfo.stop(t + .42);
  },
  // adiós: dos notas que bajan, el "hasta lue-go" de toda la vida
  adios:   (t) => { tone(t, 784, .13, 'triangle', .036); tone(t + .13, 523, .22, 'triangle', .032); },
  // coronación: fanfarria de tres notas subiendo y un brillo arriba
  corona:  (t) => {
    [523, 659, 880].forEach((f, k) => tone(t + k * .1, f, .13, 'triangle', .032));
    tone(t + .3, 1319, .26, 'sine', .026);
  },
};
function emoteSfx(id){
  if (!sfxOn || !audioCtx || !EMOTE_SFX[id]) return;
  EMOTE_SFX[id](audioCtx.currentTime);
}

// escalera de leyendas: torre con el jefe arriba, peleas desde abajo
let ladderOpen = null;   // fila expandida
// silueta para los rivales aún bloqueados: no ves quién es hasta que te toque
const MYSTERY_IMG = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
  '<rect width="100" height="100" rx="14" fill="#0b0c16"/>' +
  '<text x="50" y="70" font-size="52" text-anchor="middle" fill="#3a3f63" opacity="0.9">?</text>' +
  '<rect width="100" height="100" rx="14" fill="none" stroke="#23263d" stroke-width="3"/>' +
  '</svg>'
);
function buildLadder(){
  const list = $('ladderList'); if (!list) return;
  list.innerHTML = '';
  const lang = I18N.getLang();
  const rivals = RV.RIVALS;
  // el jefe secreto no existe para el jugador hasta que le toca pelear con el
  const shown = (i) => !rivals[i].secret || ladderProg >= i;
  let topIdx = rivals.length - 1;
  while (topIdx > 0 && !shown(topIdx)) topIdx--;
  const total = rivals.filter((_, i) => shown(i)).length;
  // cabecera de progreso: cuántas leyendas llevas vencidas
  const prog = $('ladderProg');
  const hyprMode = isHyprTheme(theme);
  if (prog){
    const done = Math.min(ladderProg, total);
    const skull = hyprMode ? '[!]' : '☠';
    const mark = ladderLoop > 0 ? `<b class="loopmark">${skull} ${escHtml(tr('ladder.nightmare'))} x${ladderLoop}</b>` : '';
    prog.innerHTML =
      `<span>${escHtml(tr('ladder.prog'))}</span>` + mark +
      `<div class="lpbar"><i style="width:${Math.round(100 * done / total)}%"></i></div>` +
      `<b>${done}/${total}</b>`;
  }
  // torre completada: se abre la nueva vuelta en modo pesadilla
  if (ladderProg >= rivals.length){
    const ng = document.createElement('button');
    ng.className = 'ngplus';
    const ngTxt = tr('ladder.ngplus');
    ng.textContent = hyprMode ? ngTxt.replace(/^☠\s*/, '[!] ') : ngTxt;
    ng.addEventListener('click', startNightmare);
    list.appendChild(ng);
  }
  for (let i = rivals.length - 1; i >= 0; i--){
    if (!shown(i)) continue;
    const r = rivalAt(i);   // la cima muta con la vuelta: Deep Blue/Green/Red
    const beaten = i < ladderProg, isNext = i === ladderProg, locked = i > ladderProg;
    const boss = i === topIdx;
    const row = document.createElement('div');
    row.className = 'lrow' +
      (beaten ? ' beaten' : isNext ? ' next' : ' locked') +
      (boss ? ' boss' : '');
    const st = hyprMode
      ? (beaten ? '[OK]' : isNext ? '[>>]' : '[--]')
      : (beaten ? '✓' : isNext ? '▶' : '🔒');
    const stCls = beaten ? 'beaten' : isNext ? 'next' : '';
    // dificultad en 5 barritas según el piso de la torre
    const diff = Math.ceil((i + 1) * 5 / rivals.length);
    let dots = '';
    for (let d = 1; d <= 5; d++) dots += `<i class="${d <= diff ? 'on' : ''}"></i>`;
    // los rivales bloqueados quedan en secreto: silueta y sin nombre
    const img   = locked ? MYSTERY_IMG : (r.img || RV.DEFAULT_IMG);
    const name  = locked ? '???' : escHtml(r.name);
    const title = locked ? escHtml(tr('ladder.hidden')) : escHtml(r.title[lang] || r.title.es);
    const bossMark = boss ? (hyprMode ? '[ROOT] ' : '👑 ') : '';
    row.innerHTML =
      `<div class="lav"><img src="${img}" alt=""><span class="lvl">${i + 1}</span></div>` +
      `<div class="lmain"><div class="ln">${bossMark}${name}</div>` +
        `<div class="lt">${title}</div>` +
        `<div class="ldiff">${dots}</div></div>` +
      `<div class="st ${stCls}">${st}</div>`;
    if (!locked && isPossessed(r)) possessFx(row.querySelector('.lav img'), true);
    if (!locked){
      if (ladderOpen === i){
        const d = document.createElement('div');
        d.className = 'ldesc';
        d.innerHTML = escHtml(r.desc[lang] || r.desc.es) +
          `<button class="lplay" data-idx="${i}">${escHtml(tr('ladder.play'))}</button>`;
        row.appendChild(d);
        d.querySelector('.lplay').addEventListener('click', (e) => {
          e.stopPropagation();
          startLadderFight(i);
        });
      }
      row.addEventListener('click', () => {
        ladderOpen = ladderOpen === i ? null : i;
        buildLadder();
      });
    }
    list.appendChild(row);
  }
}
// subida al siguiente piso: el tablero no se mueve de verdad; la ilusion la
// hacen el fondo cayendo con paralaje (RSBG.ascend), el encogimiento del
// tablero y el whoosh segun el modo. Al terminar arranca la pelea de verdad
const ASCEND_MS = 1800;   // el viaje completo dura menos de 2 segundos
let ascending = false;
// color del sonido de subida: null en vuelta normal; en pesadilla, el deep
// que espera en el piso destino (o el que controla la torre esta vuelta)
function ascentColor(destIdx){
  if (ladderLoop === 0) return null;
  const r = rivalAt(destIdx);
  if (r && r.id === 'deepgreen') return 'green';
  if (r && r.id === 'deepred') return 'red';
  return ladderLoop === 1 ? 'blue' : ladderLoop === 2 ? 'green' : 'red';
}
let skipNextScene = false;   // la escena ya cambio durante la subida: no cortar dos veces
function ascendTower(destIdx){
  if (ascending) return;
  ascending = true;
  ensureAudio();
  stopTaunts();
  showScreen(null);                     // que se vea el viaje: tablero + fondo
  window.RSBG.ascend(ASCEND_MS);
  boardWrap.classList.add('ascend');
  ascendSfx(ascentColor(destIdx));
  // el piso nuevo aparece a velocidad punta: el corte queda tapado por el
  // movimiento y las estelas, y al frenar la escena nueva ya esta ahi
  setTimeout(() => { skipNextScene = true; window.RSBG.newScene(); }, ASCEND_MS * 0.45);
  // la pelea se pide ANTES de terminar de frenar: la cuenta atras entra
  // mientras el tablero se asienta y no queda un hueco muerto entre ambas
  setTimeout(() => startLadderFight(destIdx), ASCEND_MS - 500);
  setTimeout(() => {
    boardWrap.classList.remove('ascend');
    ascending = false;
  }, ASCEND_MS);
}
function startLadderFight(idx){
  ensureAudio(); sendName();
  // el lobby que responde al leave llega despues: que no borre este rival
  if (inGame()){ send({t:'leave'}); pendingLadder = idx; }
  currentLadder = idx;
  send({ t:'ladder', idx, loop: ladderLoop });
}
// nueva vuelta: la torre se reinicia y todos los rivales despiertan poseidos
function startNightmare(){
  ladderLoop++;
  ladderProg = 0;
  ladderOpen = 0;
  localStorage.setItem('rs-ladder-loop', String(ladderLoop));
  localStorage.setItem('rs-ladder', '0');
  // vuelta nueva, racha nueva: «Torre impecable» se puede volver a intentar
  ladderClean = true;
  localStorage.setItem('rs-ladder-clean', '1');
  showToast(tr('ladder.loopStart'), true);
  buildLadder();
}

// frases del rival durante la partida, solo en la escalera. Editables en rivals.js
let tauntTimer = null, tauntHide = null;
function syncRivalTty(line, active){
  const oppCard = $('sideTop') && $('sideTop').querySelector('.pcard');
  if (!oppCard) return;
  let tty = oppCard.querySelector('.rival-tty');
  if (!tty){
    tty = document.createElement('div');
    tty.className = 'rival-tty';
    oppCard.appendChild(tty);
  }
  // Limpia cualquier rival-tty que haya quedado en tu propia tarjeta al cambiar de bando
  const myCard = $('sideBottom') && $('sideBottom').querySelector('.pcard');
  if (myCard){
    const stray = myCard.querySelector('.rival-tty');
    if (stray) stray.remove();
  }
  if (active && line){
    tty.textContent = line;
    tty.classList.add('on');
  } else {
    tty.classList.remove('on');
  }
}
function showTaunt(txt){   // txt fuerza una frase concreta la intro; sin el, taunt al azar
  if (currentLadder == null || !state || state.phase !== 'live') return;
  const r = rivalAt(currentLadder);
  const list = (r.taunts && (r.taunts[I18N.getLang()] || r.taunts.es)) || [];
  if (txt == null && !list.length) return;
  const chosen = txt != null ? txt : list[Math.floor(Math.random() * list.length)];
  $('tauntImg').src = r.img || RV.DEFAULT_IMG;
  possessFx($('tauntImg'), isPossessed(r));
  $('tauntTxt').textContent = chosen;
  const el = $('taunt');
  el.classList.add('show');
  syncRivalTty(chosen, true);
  positionTaunt();
  clearTimeout(tauntHide);
  tauntHide = setTimeout(() => {
    el.classList.remove('show');
    syncRivalTty('', false);
  }, 4500);
}
// coloca la burbuja centrada arriba pero elevandola lo justo para que su borde
// inferior quede SIEMPRE por encima del tablero, sea cual sea la resolucion
function positionTaunt(){
  const el = $('taunt');
  if (!el.classList.contains('show') || isHyprTheme(theme)) return;
  el.style.left = '';
  el.style.width = '';
  const boardTop = boardWrap.getBoundingClientRect().top;
  const h = el.offsetHeight || 52;
  let top = boardTop - 10 - h;          // 10px de aire sobre el tablero
  if (top < 6) top = 6;                 // pantallas muy bajas: pegada arriba
  el.style.top = top + 'px';
}
// si la ventana cambia de tamano con la burbuja visible, recolocala
window.addEventListener('resize', positionTaunt);
function scheduleTaunt(first){
  clearTimeout(tauntTimer);
  tauntTimer = setTimeout(() => { showTaunt(); scheduleTaunt(false); }, first ? 6000 : 16000 + Math.random() * 14000);
}
// al arrancar la partida el rival te recibe con una frase de intro estilo Duet
// (campo intro de rivals.js) en su burbuja; despues siguen los taunts normales.
// En pesadilla los poseidos hablan con la voz de Deep Blue (introPossessed)
function introTaunt(){
  const r = rivalAt(currentLadder);
  const src = r && ((isPossessed(r) && r.introPossessed) || r.intro);
  const list = src && (src[I18N.getLang()] || src.es);
  if (!list || !list.length){ scheduleTaunt(true); return; }
  clearTimeout(tauntTimer);
  tauntTimer = setTimeout(() => {
    showTaunt(list[Math.floor(Math.random() * list.length)]);
    scheduleTaunt(false);
  }, 800);
}
function stopTaunts(){
  clearTimeout(tauntTimer); tauntTimer = null;
  clearTimeout(tauntHide);
  const el = $('taunt'); if (el) el.classList.remove('show');
  syncRivalTty('', false);
}
$('btnLadder').addEventListener('click', () => { ladderOpen = ladderProg; buildLadder(); showScreen('ladder'); });
$('btnLadderBack').addEventListener('click', () => showScreen('menu'));
$('btnNext').addEventListener('click', () => ascendTower(currentLadder + 1));

// revancha: misma sala, mismos ajustes; en PvP esperan a que acepten los dos
btnRematch.addEventListener('click', () => { ensureAudio(); send({t:'rematch'}); });

// tema visual: clase en <body> + fondo animado a juego; persiste en localStorage.
// El catalogo de temas y el logro que pide cada uno viven en achievements.js
function applyTheme(){
  if (!ACH.themeOpen(theme)) theme = 'chesscom';
  for (const t of ACH.THEMES){
    document.body.classList.toggle('theme-' + t.id, theme === t.id);
  }
  if (window.RSAscii && window.RSAscii.setStyle) window.RSAscii.setStyle(hyprPieceStyle);
  const lr = $('langRow'), br = document.querySelector('.brand');
  if (lr && br) br.style.marginLeft = (lr.offsetWidth + 14) + 'px';
  buildThemeGrid();
  buildHyprPieceRow();
  if ($('legendRow')) buildLegend();
  if ($('cfgPieces')) buildCfgPieces();
  if ($('ladderList')) buildLadder();
  if (state) render();
  positionTaunt();
  if (window.RSBG && window.RSBG.setTheme) window.RSBG.setTheme(isHyprTheme(theme) ? 'hypr' : theme);
}
function setTheme(t){ theme = t; localStorage.setItem('rs-theme', t); applyTheme(); }
function setHyprPieceStyle(st){
  if (!HYPR_STYLES.includes(st)) return;
  hyprPieceStyle = st;
  localStorage.setItem('rs-hypr-piece', st);
  applyTheme();
}
function buildHyprPieceRow(){
  const row = $('hyprPieceRow'); if (!row) return;
  const active = isHyprTheme(theme);
  row.style.display = active ? '' : 'none';
  if (!active){ row.innerHTML = ''; return; }
  row.innerHTML = '';
  const lbl = document.createElement('span');
  lbl.className = 'theme-label';
  lbl.textContent = tr('settings.ascii');
  row.appendChild(lbl);
  for (const st of HYPR_STYLES){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn tbtn' + (hyprPieceStyle === st ? ' on' : '');
    b.textContent = tr('theme.' + st);
    b.addEventListener('click', () => setHyprPieceStyle(st));
    row.appendChild(b);
  }
}
// una muestra por tema en Ajustes (incluyendo Hyprland con su pieza ASCII activa)
function buildThemeGrid(){
  const grid = $('themeGrid'); if (!grid) return;
  grid.innerHTML = '';
  let open = 0;
  for (const t of ACH.THEMES){
    const unlocked = ACH.themeOpen(t.id);
    if (unlocked) open++;
    const b = document.createElement('button');
    b.className = 'sw t-' + t.id + (theme === t.id ? ' on' : '') + (unlocked ? '' : ' locked');
    const swatchPiece = (isHyprTheme(t.id) && window.RSAscii) ? window.RSAscii.svg('n', 'w', hyprPieceStyle) : GLYPH.n;
    b.innerHTML =
      `<span class="sw-tile"><span class="sw-g">${swatchPiece}</span><span class="sw-bar"></span>` +
      (unlocked ? '' : `<span class="sw-lock">${RSIcons.svg('lock')}</span>`) +
      `</span><span class="sw-name">${escHtml(tr('theme.' + t.id))}</span>`;
    b.addEventListener('click', () => {
      if (!unlocked){
        showToast(tr('theme.locked').replace('{a}', tr('ach.' + ACH.themeNeeds(t.id) + '.n')));
        return;
      }
      setTheme(t.id);
    });
    grid.appendChild(b);
  }
  const cnt = $('themeCount');
  if (cnt) cnt.textContent = open + '/' + ACH.THEMES.length;
}
applyTheme();

// === logros =============================================================
// contador «4/10» en el boton de ajustes
function updateAchTally(){
  const t = $('achTally');
  if (t) t.textContent = ACH.done() + '/' + ACH.total();
}
// la lista reusa la fila de la escalera, con icono de trazo en vez de retrato.
// Los bloqueados se atenuan pero se leen: son objetivos, no secretos
function buildAch(){
  const list = $('achList'); if (!list) return;
  list.innerHTML = '';
  const prog = $('achProg');
  if (prog){
    const done = ACH.done(), total = ACH.total();
    prog.innerHTML =
      `<span>${escHtml(tr('ach.prog'))}</span>` +
      `<div class="lpbar"><i style="width:${Math.round(100 * done / total)}%"></i></div>` +
      `<b>${done}/${total}</b>`;
  }
  for (const a of ACH.LIST){
    const got = ACH.has(a.id);
    const row = document.createElement('div');
    row.className = 'arow ' + (got ? 'got' : 'locked');
    // los dos que regalan tema lo anuncian con una chapa dorada
    const reward = a.reward
      ? `<span class="arw">${RSIcons.svg('palette')}` +
        `${escHtml(tr('ach.reward').replace('{t}', tr('theme.' + a.reward)))}</span>`
      : '';
    row.innerHTML =
      `<div class="aav">${RSIcons.svg(a.icon)}</div>` +
      `<div><div class="an">${escHtml(tr('ach.' + a.id + '.n'))}</div>` +
        `<div class="ad">${escHtml(tr('ach.' + a.id + '.d'))}</div>${reward}</div>` +
      `<div class="ast">${RSIcons.svg(got ? 'check' : 'lock')}</div>`;
    list.appendChild(row);
  }
}
$('btnAch').addEventListener('click', () => { buildAch(); showScreen('ach'); });
$('btnAchBack').addEventListener('click', () => showScreen('settings'));
updateAchTally();

// pantalla de ajustes: tema, estilo de música y arrastre viven ahí
$('btnSettings').addEventListener('click', () => showScreen('settings'));
$('btnSettingsBack').addEventListener('click', () => showScreen('menu'));

// estilo de música: persiste y, si está sonando, cambia al vuelo
function applyMusicStyle(){
  $('musicLofi').classList.toggle('on', musicStyle !== 'ambient');
  $('musicAmbient').classList.toggle('on', musicStyle === 'ambient');
  window.RSMusic.setStyle(musicStyle);
}
function setMusicStyle(s){ musicStyle = s; localStorage.setItem('rs-mstyle', s); applyMusicStyle(); }
$('musicLofi').addEventListener('click', () => setMusicStyle('lofi'));
$('musicAmbient').addEventListener('click', () => setMusicStyle('ambient'));
applyMusicStyle();

// opciones del menú: nombre + arrastre persisten en localStorage
nameInput.value = myName;
dragToggle.checked = dragEnabled;
nameInput.addEventListener('change', sendName);
dragToggle.addEventListener('change', () => {
  dragEnabled = dragToggle.checked;
  localStorage.setItem('rs-drag', dragEnabled ? '1' : '0');
});
// interruptor de emotes: al apagarlo se limpian los que estén en pantalla y
// la fila desaparece al momento, sin esperar a la siguiente partida
const emoteToggle = $('emoteToggle');
emoteToggle.checked = emotesOn;
emoteToggle.addEventListener('change', () => {
  emotesOn = emoteToggle.checked;
  localStorage.setItem('rs-emotes', emotesOn ? '1' : '0');
  if (!emotesOn) clearEmotes();
  if (state) updateHUD();
});

// arrastrar piezas listeners globales; el grid se reconstruye pero gridEl persiste
gridEl.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerCancel);

// Volver de segundo plano. En el movil esto pasa CONSTANTEMENTE: basta con
// atender un mensaje o bloquear la pantalla. iOS congela los timers y mata el
// WebSocket sin avisar, asi que al volver hay que mirar el estado real del
// socket en vez de fiarse de que el onclose haya saltado.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (audioCtx && audioCtx.state === 'suspended') { try { audioCtx.resume(); } catch(_e){} }
  if (window.RSMusic && window.RSMusic.resume) window.RSMusic.resume();
  if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) connect();
});

// init
// el tema ya esta puesto: se devuelven las transiciones en cuanto acabe esta
// tanda de trabajo. Con setTimeout y no requestAnimationFrame a proposito: en
// una pestana en segundo plano el rAF no dispara y se quedaria sin ellas
setTimeout(() => document.body.classList.remove('booting'), 50);
buildGrid(); lastYou = you;
applyLang();   // traduce todo y construye leyenda, ajustes de piezas y tutorial
connect();
// tutorial de bienvenida: solo si nunca lo viste; ?tour=1 lo repite.
// El pequeño retraso deja que el menú asiente antes de encender el foco
if (!localStorage.getItem('rs-tour') || new URLSearchParams(location.search).get('tour') === '1'){
  setTimeout(startTour, 900);
}