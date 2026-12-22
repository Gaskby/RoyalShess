/* RoyalShess MOTOR DE REGLAS (C -> WebAssembly + respaldo JS)
   Ejecuta en tiempo real el motor original escrito en C (c-engine/chess.h y
   c-engine/functions.c: struct tablero con pieza **board, punteros a funcion
   possiblemov/TorreCheck/AlfilCheck/CaballoCheck/ReinaCheck/ReyCheck/PeonMove_check,
   CheckJaqueRey y reglas de RoyalShess PeajeTorre/EnroqueValido/CosteMovimiento)
   compilado a WebAssembly (ajedrez.wasm). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./config.js'));
  else root.RSEngine = factory(root.RSConfig);
})(typeof self !== 'undefined' ? self : this, function (CONFIG) {

  const VALUE = CONFIG.value;
  const MOVE_COST = CONFIG.moveCost;

  // Se rellena con `node c-engine/build-wasm.js` a partir de c-engine/ajedrez.wasm
  const WASM_B64 = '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';

  // Enum Tipo en c-engine/chess.h: Peon=0, Alfil=1, Torre=2, Reina=3, Rey=4, Caballo=5
  const TIPO_C = { p: 0, b: 1, r: 2, q: 3, k: 4, n: 5 };
  let wasm = null;

  function decodeB64(b64) {
    if (!b64) return null;
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    return null;
  }

  (function bootWasm() {
    if (typeof WebAssembly === 'undefined' || !WASM_B64) return;
    const bytes = decodeB64(WASM_B64);
    if (!bytes || !bytes.length) return;
    try {
      const mod = new WebAssembly.Module(bytes);
      const inst = new WebAssembly.Instance(mod, {});
      wasm = inst.exports;
      wasm.wasm_init();
    } catch (_syncErr) {
      // Respaldo asincrono por si un WebView movil antiguo limita WebAssembly.Module sincrono
      if (typeof WebAssembly.instantiate === 'function') {
        WebAssembly.instantiate(bytes, {}).then(function (res) {
          wasm = res.instance.exports;
          wasm.wasm_init();
        }).catch(function () {});
      }
    }
  })();

  function syncBoardToC(bd) {
    wasm.wasm_clear_board();
    for (let r = 0; r < 8; r++) {
      const row = bd[r];
      for (let c = 0; c < 8; c++) {
        const p = row[c];
        if (p) {
          wasm.wasm_set_cell(r, c, TIPO_C[p.type], p.color === 'w' ? 1 : 0, p.moved ? 1 : 0);
        }
      }
    }
  }

  const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  function newBoard(seed) {
    let id = (seed && seed.start) || 1;
    const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    const b = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (let c = 0; c < 8; c++) {
      b[0][c] = { type: back[c], color: 'b', id: id++ };
      b[1][c] = { type: 'p',     color: 'b', id: id++ };
      b[6][c] = { type: 'p',     color: 'w', id: id++ };
      b[7][c] = { type: back[c], color: 'w', id: id++ };
    }
    return { board: b, nextId: id };
  }

  // Respaldo JS puro (identico 1:1) por si WebAssembly aun esta instanciando
  function jsGenMoves(bd, r, c) {
    const p = bd[r][c];
    if (!p) return [];
    const out = [];
    const add = (rr, cc) => {
      if (!inside(rr, cc)) return false;
      const t = bd[rr][cc];
      if (!t) { out.push({ r: rr, c: cc, cap: false }); return true; }
      if (t.color !== p.color) out.push({ r: rr, c: cc, cap: true });
      return false;
    };
    const slide = (dirs) => dirs.forEach(([dr, dc]) => {
      let rr = r + dr, cc = c + dc;
      while (inside(rr, cc)) {
        const t = bd[rr][cc];
        if (!t) out.push({ r: rr, c: cc, cap: false });
        else { if (t.color !== p.color) out.push({ r: rr, c: cc, cap: true }); break; }
        rr += dr; cc += dc;
      }
    });

    if (p.type === 'p') {
      const dir = p.color === 'w' ? -1 : 1;
      const start = p.color === 'w' ? 6 : 1;
      if (inside(r + dir, c) && !bd[r + dir][c]) {
        out.push({ r: r + dir, c: c, cap: false });
        if (r === start && !bd[r + 2 * dir][c]) out.push({ r: r + 2 * dir, c: c, cap: false });
      }
      for (const dc of [-1, 1]) {
        const rr = r + dir, cc = c + dc;
        if (inside(rr, cc)) { const t = bd[rr][cc]; if (t && t.color !== p.color) out.push({ r: rr, c: cc, cap: true }); }
      }
    } else if (p.type === 'n') {
      [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]].forEach(([dr, dc]) => add(r + dr, c + dc));
    } else if (p.type === 'b') {
      slide([[-1,-1],[-1,1],[1,-1],[1,1]]);
    } else if (p.type === 'r') {
      slide([[-1,0],[1,0],[0,-1],[0,1]]);
    } else if (p.type === 'q') {
      slide([[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]);
    } else if (p.type === 'k') {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) add(r + dr, c + dc);
      if (!p.moved && c === 4) {
        const rk = bd[r][7];
        if (!bd[r][5] && !bd[r][6] && rk && rk.type === 'r' && rk.color === p.color && !rk.moved) {
          out.push({ r: r, c: 6, cap: false, castle: 'k' });
        }
        const rq = bd[r][0];
        if (!bd[r][1] && !bd[r][2] && !bd[r][3] && rq && rq.type === 'r' && rq.color === p.color && !rq.moved) {
          out.push({ r: r, c: 2, cap: false, castle: 'q' });
        }
      }
    }
    return out;
  }

  function genMoves(bd, r, c) {
    if (!inside(r, c) || !bd[r][c]) return [];
    if (wasm) {
      syncBoardToC(bd);
      const n = wasm.wasm_gen_moves(r, c);
      const out = [];
      for (let i = 0; i < n; i++) {
        const m = wasm.wasm_get_move(i);
        const mr = m & 7;
        const mc = (m >> 3) & 7;
        const cap = !!((m >> 6) & 1);
        const cs = (m >> 7) & 3;
        if (cs) out.push({ r: mr, c: mc, cap, castle: cs === 1 ? 'k' : 'q' });
        else out.push({ r: mr, c: mc, cap });
      }
      return out;
    }
    return jsGenMoves(bd, r, c);
  }

  function findKing(bd, color) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = bd[r][c];
      if (p && p.type === 'k' && p.color === color) return { r, c };
    }
    return null;
  }

  function jsInCheck(bd, color) {
    const k = findKing(bd, color);
    if (!k) return false;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = bd[r][c];
      if (p && p.color !== color) {
        const mv = jsGenMoves(bd, r, c);
        for (const m of mv) if (m.r === k.r && m.c === k.c) return true;
      }
    }
    return false;
  }

  function inCheck(bd, color) {
    if (wasm) {
      syncBoardToC(bd);
      return wasm.wasm_in_check(color === 'w' ? 1 : 0) === 1;
    }
    return jsInCheck(bd, color);
  }

  function rookLineToll(bd, fr, fc, tr, tc, minLen, toll) {
    if (wasm) {
      syncBoardToC(bd);
      return wasm.wasm_rook_toll(fr, fc, tr, tc, minLen, toll);
    }
    if (!(fr === tr || fc === tc || Math.abs(tr - fr) === Math.abs(tc - fc))) return 0;
    const dr = Math.sign(tr - fr), dc = Math.sign(tc - fc);
    let total = 0, rr = fr + dr, cc = fc + dc;
    while (rr !== tr || cc !== tc) {
      for (const [ar, ac] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        let r1 = rr + ar, c1 = cc + ac, dist = 1;
        while (inside(r1, c1) && !bd[r1][c1]) { r1 += ar; c1 += ac; dist++; }
        if (!inside(r1, c1)) continue;
        const q = bd[r1][c1];
        if (!q || q.type !== 'r' || (r1 === fr && c1 === fc)) continue;
        let run = dist, r2 = rr - ar, c2 = cc - ac;
        while (inside(r2, c2) && !bd[r2][c2]) { run++; r2 -= ar; c2 -= ac; }
        if (run > minLen) { total += toll; break; }
      }
      rr += dr; cc += dc;
    }
    return total;
  }

  function castleAllowed(bd, color, r, fc, tc) {
    if (wasm) {
      syncBoardToC(bd);
      return wasm.wasm_castle_ok(color === 'w' ? 1 : 0, r, fc, tc) === 1;
    }
    if (jsInCheck(bd, color)) return false;
    const step = tc > fc ? 1 : -1;
    const king = bd[r][fc];
    for (let cc = fc + step; ; cc += step) {
      const saved = bd[r][cc];
      bd[r][cc] = king; bd[r][fc] = null;
      const attacked = jsInCheck(bd, color);
      bd[r][fc] = king; bd[r][cc] = saved;
      if (attacked) return false;
      if (cc === tc) break;
    }
    return true;
  }

  function sqAttacked(bd, color, r, c) {
    if (wasm) {
      syncBoardToC(bd);
      return wasm.wasm_sq_attacked(color === 'w' ? 1 : 0, r, c) === 1;
    }
    for (let rr = 0; rr < 8; rr++) for (let cc = 0; cc < 8; cc++) {
      const q = bd[rr][cc];
      if (!q || q.color !== color) continue;
      for (const m of jsGenMoves(bd, rr, cc)) if (m.r === r && m.c === c) return true;
    }
    return false;
  }

  function sqDefended(bd, color, r, c) {
    if (wasm) {
      syncBoardToC(bd);
      return wasm.wasm_sq_defended(color === 'w' ? 1 : 0, r, c) === 1;
    }
    const saved = bd[r][c];
    bd[r][c] = { type: 'p', color: color === 'w' ? 'b' : 'w', id: -9 };
    const def = sqAttacked(bd, color, r, c);
    bd[r][c] = saved;
    return def;
  }

  function computeMoveCost(bd, color, fr, fc, tr, tc, o) {
    if (wasm) {
      syncBoardToC(bd);
      return wasm.wasm_move_cost(
        color === 'w' ? 1 : 0, fr, fc, tr, tc,
        o.baseCost, o.checkSurcharge, o.pawnStreak || 0, o.knightDiscount ? 1 : 0,
        o.queenStreak || 0, o.queenMin, o.lineLen, o.rookToll, o.freeRecap ? 1 : 0
      );
    }
    if (o.freeRecap) return 0;
    const p = bd[fr][fc], target = bd[tr][tc];
    const sur = jsInCheck(bd, color) ? o.checkSurcharge : 0;
    let base = o.baseCost;
    if (p.type === 'q') base = Math.max(Math.min(o.queenMin, o.baseCost), base - (o.queenStreak || 0));
    let cost = base + sur;
    if (p.type === 'p' && o.pawnStreak) cost += o.pawnStreak;
    if (p.type === 'n' && !target && o.knightDiscount) cost -= 1;
    cost += rookLineToll(bd, fr, fc, tr, tc, o.lineLen, o.rookToll);
    return cost < 0 ? 0 : cost;
  }

  function material(bd, color) {
    let s = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = bd[r][c];
      if (p && p.color === color) s += VALUE[p.type];
    }
    return s;
  }

  return {
    VALUE, MOVE_COST, inside, newBoard,
    genMoves, findKing, inCheck, material,
    rookLineToll, castleAllowed, sqAttacked, sqDefended, computeMoveCost,
    isWasm: () => !!wasm,
    _jsRef: { genMoves: jsGenMoves, inCheck: jsInCheck },
  };
});
