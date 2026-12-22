/* RoyalShess - SERVIDOR LOCAL EN NAVEGADOR (respaldo offline / Itch.io)
   ---------------------------------------------------------------------
   Ejecuta exactamente las mismas reglas (via RSEngine en C/WebAssembly) y las
   mismas personalidades de IA de rivals.js dentro del navegador cuando el juego
   corre como HTML5 estatico en Itch.io sin conexion al servidor remoto. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RSLocalServer = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  function createSocket() {
    const CONFIG = window.RSConfig;
    const E = window.RSEngine;
    const RV = window.RSRivals;

    const START_ENERGY = CONFIG.energy.start;
    const MAX_ENERGY = CONFIG.energy.max;
    const REGEN_PER_SEC = 1 / CONFIG.energy.regenSecondsPerPoint;
    const CHECK_SURCHARGE = CONFIG.energy.checkSurcharge;
    const REFUND = CONFIG.energy.captureRefund;
    const LATE_BOOST = CONFIG.energy.lateBoost;
    const LATE_MS = CONFIG.energy.lateSeconds * 1000;
    const GRACE_MS = CONFIG.rules.kingGraceMs;
    const QUEEN_MIN = CONFIG.rules.queenMinCost;
    const ROOK_TOLL = CONFIG.rules.rookLineToll;
    const LINE_LEN = CONFIG.rules.rookLineLen;
    const FREE_RECAP = CONFIG.rules.freeRecapture !== false;
    const MATCH_MS = CONFIG.match.minutes * 60 * 1000;
    const COUNTDOWN_MS = CONFIG.match.countdownSeconds * 1000;

    let playerName = '';
    let game = null;
    let rivalName = 'CPU';
    let lastLadder = { idx: 0, loop: 0 };
    let tickTimer = null;

    const sock = {
      readyState: 0,
      isLocal: true,
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      close() {
        clearInterval(tickTimer);
        sock.readyState = 3;
      },
      send(raw) {
        let m;
        try { m = JSON.parse(raw); } catch (_e) { return; }
        handle(m);
      },
    };

    function emit(obj) {
      if (sock.readyState !== 1 || typeof sock.onmessage !== 'function') return;
      sock.onmessage({ data: JSON.stringify(obj) });
    }

    function newLocalGame(aiOpts) {
      const init = E.newBoard();
      const ai = Object.assign(
        { tickMs: CONFIG.ai.tickMs, aggression: 1, blunder: 0.05, hoard: 3, pawnPush: 0.2 },
        aiOpts || {}
      );
      const now = performance.now();
      return {
        board: init.board,
        ai,
        energy: {
          w: START_ENERGY,
          b: Math.min(MAX_ENERGY, START_ENERGY + (ai.startBonus || 0)),
        },
        moveCost: Object.assign({}, CONFIG.moveCost),
        aiPrev: null,
        bookIdx: 0,
        lastMove: null,
        moves: [],
        phase: 'countdown',
        winner: null,
        reason: null,
        startsAt: now + COUNTDOWN_MS,
        startTime: 0,
        lastRegen: now,
        lastAI: now,
        lastMoveId: { w: null, b: null },
        moveStreak: { w: 0, b: 0 },
        knightDiscount: new Set(),
        queenStreak: new Map(),
        checkSince: { w: null, b: null },
        freeRecapture: { w: null, b: null },
        checkers: { w: new Set(), b: new Set() },
        replaySent: false,
      };
    }

    function timeLeft(g, now) {
      return g.phase === 'live' ? Math.max(0, MATCH_MS - (now - g.startTime)) : MATCH_MS;
    }

    function regen(g, now) {
      const dt = now - g.lastRegen;
      if (dt <= 0) return;
      g.lastRegen = now;
      const boost = (g.phase === 'live' && timeLeft(g, now) <= LATE_MS) ? LATE_BOOST : 1;
      const gain = (dt / 1000) * REGEN_PER_SEC * boost;
      g.energy.w = Math.min(MAX_ENERGY, g.energy.w + gain);
      g.energy.b = Math.min(MAX_ENERGY, g.energy.b + gain * (g.ai.regenBoost || 1));
    }

    function updateChecks(g, now) {
      for (const col of ['w', 'b']) {
        const k = E.findKing(g.board, col);
        const ids = [];
        if (k) {
          for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
            const p = g.board[r][c];
            if (p && p.color !== col) {
              if (E.genMoves(g.board, r, c).some((mv) => mv.r === k.r && mv.c === k.c)) ids.push(p.id);
            }
          }
        }
        if (ids.length) {
          const prev = g.checkers[col];
          if (g.checkSince[col] == null || ids.some((id) => !prev.has(id))) g.checkSince[col] = now;
          g.checkers[col] = new Set(ids);
        } else {
          g.checkSince[col] = null;
          g.checkers[col] = new Set();
        }
      }
    }

    function estimateCost(g, color, p, fr, fc, tr, tc, target) {
      const coupon = g.freeRecapture[color];
      const freeRecap = !!(coupon && target && tr === coupon.r && tc === coupon.c && target.id === coupon.id);
      return E.computeMoveCost(g.board, color, fr, fc, tr, tc, {
        baseCost: g.moveCost[p.type],
        checkSurcharge: CHECK_SURCHARGE,
        pawnStreak: (p.type === 'p' && g.lastMoveId[color] === p.id) ? g.moveStreak[color] : 0,
        knightDiscount: p.type === 'n' && g.knightDiscount.has(p.id),
        queenStreak: p.type === 'q' ? (g.queenStreak.get(p.id) || 0) : 0,
        queenMin: QUEEN_MIN,
        lineLen: LINE_LEN,
        rookToll: ROOK_TOLL,
        freeRecap,
      });
    }

    function applyMove(g, color, fr, fc, tr, tc, now) {
      if (g.phase !== 'live') return { ok: false, reason: 'no-corriendo' };
      const p = E.inside(fr, fc) ? g.board[fr][fc] : null;
      if (!p) return { ok: false, reason: 'vacio' };
      if (p.color !== color) return { ok: false, reason: 'no-es-tuya' };
      if (!E.genMoves(g.board, fr, fc).some((mv) => mv.r === tr && mv.c === tc)) return { ok: false, reason: 'ilegal' };
      const isCastle = p.type === 'k' && Math.abs(tc - fc) === 2;
      if (isCastle && !E.castleAllowed(g.board, color, fr, fc, tc)) return { ok: false, reason: 'ilegal' };

      regen(g, now);
      const target = g.board[tr][tc];
      const capturedKing = !!(target && target.type === 'k');
      if (capturedKing) {
        const cs = g.checkSince[target.color];
        if (cs == null || now - cs < GRACE_MS) return { ok: false, reason: 'rey-protegido' };
      }

      const coupon = g.freeRecapture[color];
      const freeRecap = !!(coupon && target && tr === coupon.r && tc === coupon.c && target.id === coupon.id);
      const lineToll = freeRecap ? 0 : E.rookLineToll(g.board, fr, fc, tr, tc, LINE_LEN, ROOK_TOLL);
      const cost = estimateCost(g, color, p, fr, fc, tr, tc, target);
      if (g.energy[color] < cost) return { ok: false, reason: 'sin-energia' };

      g.energy[color] -= cost;
      if (target && p.type !== 'p' && p.type !== 'q' && target.type !== 'p') {
        g.energy[color] = Math.min(MAX_ENERGY, g.energy[color] + E.VALUE[target.type] * REFUND);
      }

      g.board[tr][tc] = p;
      g.board[fr][fc] = null;
      p.moved = true;
      if (p.type === 'p' && (tr === 0 || tr === 7)) p.type = 'q';
      if (isCastle) {
        const rfc = tc > fc ? 7 : 0, rtc = tc > fc ? 5 : 3;
        const rk = g.board[fr][rfc];
        g.board[fr][rtc] = rk;
        g.board[fr][rfc] = null;
        if (rk) rk.moved = true;
      }

      if (g.lastMoveId[color] === p.id) g.moveStreak[color] += 1;
      else g.moveStreak[color] = 1;
      g.lastMoveId[color] = p.id;
      if (p.type === 'n') { if (target) g.knightDiscount.add(p.id); else g.knightDiscount.delete(p.id); }
      if (p.type === 'q' && target) g.queenStreak.set(p.id, (g.queenStreak.get(p.id) || 0) + 1);

      g.freeRecapture[color] = null;
      if (FREE_RECAP && target && !capturedKing) {
        g.freeRecapture[target.color] = { r: tr, c: tc, id: p.id };
      }

      g.lastMove = { fr, fc, tr, tc };
      g.moves.push([fr, fc, tr, tc, Math.max(0, Math.round(now - g.startTime))]);
      updateChecks(g, now);
      if (capturedKing) { g.phase = 'over'; g.winner = color; g.reason = 'king'; }
      return { ok: true, toll: lineToll, gaveFreeToW: !!(FREE_RECAP && color === 'b' && target && !capturedKing && E.sqDefended(g.board, 'w', tr, tc)) };
    }

    function worstReply(g, foeColor, myColor, justAt) {
      const V = E.VALUE;
      const sur = E.inCheck(g.board, foeColor) ? CHECK_SURCHARGE : 0;
      let worst = 0;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const q = g.board[r][c];
        if (!q || q.color !== foeColor) continue;
        for (const m of E.genMoves(g.board, r, c)) {
          const t = g.board[m.r][m.c];
          if (!t || t.color !== myColor || t.type === 'k') continue;
          const free = justAt && m.r === justAt.r && m.c === justAt.c;
          if (!free && g.energy[foeColor] < g.moveCost[q.type] + sur) continue;
          let net = V[t.type];
          if (E.sqDefended(g.board, myColor, m.r, m.c)) net -= V[q.type];
          if (net > worst) worst = net;
        }
      }
      return worst;
    }

    function mobility(g, col) {
      let n = 0;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const p = g.board[r][c];
        if (p && p.color === col) n += E.genMoves(g.board, r, c).length;
      }
      return n;
    }

    function aiStep(g, now) {
      if (g.phase !== 'live') return;
      const color = 'b', foe = 'w', V = E.VALUE, A = g.ai;
      const inCheckNow = E.inCheck(g.board, color);
      const foeInCheck = g.checkSince[foe] != null;
      const graceDone = foeInCheck && now - g.checkSince[foe] >= GRACE_MS;
      const risk = A.risk != null ? A.risk : 1;
      const kingHunt = A.kingHunt || 0;
      const efficiency = A.efficiency != null ? A.efficiency : 0.5;
      const opportunist = A.opportunist || 0;
      const tradeBias = A.tradeBias || 0;
      const endgame = A.endgame || 0;

      const myMat = E.material(g.board, color), foeMat = E.material(g.board, foe);
      let pcs = 0;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (g.board[r][c]) pcs++;
      const inEnd = endgame > 0 && pcs <= 12;
      const blunderNow = inEnd ? A.blunder * (1 - endgame) : A.blunder;
      const pawnPushNow = inEnd ? A.pawnPush + 0.4 * endgame : A.pawnPush;
      const aggr = A.aggression * (timeLeft(g, now) <= LATE_MS && myMat < foeMat ? 1.5 : 1);
      const cent = (rr, cc) => 3.5 - Math.max(Math.abs(rr - 3.5), Math.abs(cc - 3.5));
      const fk = kingHunt ? E.findKing(g.board, foe) : null;

      if (A.book && g.bookIdx < A.book.length && !inCheckNow) {
        const [bfr, bfc, btr, btc] = A.book[g.bookIdx];
        const bp = g.board[bfr][bfc];
        const legal = bp && bp.color === color && E.genMoves(g.board, bfr, bfc).some((m) => m.r === btr && m.c === btc);
        if (!legal) g.bookIdx = 999;
        else {
          const bTarget = g.board[btr][btc];
          const bCost = estimateCost(g, color, bp, bfr, bfc, btr, btc, bTarget);
          if (g.energy[color] < bCost) return;
          g.board[btr][btc] = bp; g.board[bfr][bfc] = null;
          const bSafe = !E.inCheck(g.board, color);
          g.board[bfr][bfc] = bp; g.board[btr][btc] = bTarget || null;
          if (bSafe) {
            g.bookIdx++;
            const rBook = applyMove(g, color, bfr, bfc, btr, btc, now);
            if (rBook.gaveFreeToW) emit({ t: 'freecap' });
            broadcast(now);
            return;
          }
          g.bookIdx = 999;
        }
      }

      const moves = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const p = g.board[r][c];
        if (!p || p.color !== color) continue;
        for (const m of E.genMoves(g.board, r, c)) {
          const victim = g.board[m.r][m.c];
          if (victim && victim.type === 'k' && !graceDone) continue;
          if (m.castle && !E.castleAllowed(g.board, color, r, c, m.c)) continue;
          const cost = estimateCost(g, color, p, r, c, m.r, m.c, victim);
          if (g.energy[color] < cost) continue;

          let score = 0;
          if (victim) {
            score += V[victim.type] * 10 * aggr;
            if (victim.type === 'k') score += 100000;
            if (cost === 0 && g.freeRecapture[color]) score += 6;
            if (tradeBias && victim.type !== 'k' && E.sqDefended(g.board, foe, m.r, m.c)) {
              score += tradeBias * V[victim.type] * (myMat > foeMat ? 2 : -1.5);
            }
          }
          const promotes = p.type === 'p' && (m.r === 0 || m.r === 7);
          g.board[m.r][m.c] = p; g.board[r][c] = null;
          if (promotes) p.type = 'q';
          const kingSafe = !E.inCheck(g.board, color);
          const givesCheck = E.inCheck(g.board, foe);
          const worst = kingSafe ? worstReply(g, foe, color, victim ? { r: m.r, c: m.c } : null) : 0;
          let threat = 0;
          if (kingSafe) {
            for (const m2 of E.genMoves(g.board, m.r, m.c)) {
              const t2 = g.board[m2.r][m2.c];
              if (!t2 || t2.color !== foe || t2.type === 'k') continue;
              const gain = E.sqDefended(g.board, foe, m2.r, m2.c) ? V[t2.type] - V[p.type] : V[t2.type];
              if (gain > threat) threat = gain;
            }
          }
          if (kingHunt && fk && kingSafe && p.type !== 'k') {
            let bites = 0;
            for (const m2 of E.genMoves(g.board, m.r, m.c)) {
              if (Math.abs(m2.r - fk.r) <= 1 && Math.abs(m2.c - fk.c) <= 1) bites++;
            }
            const dB = Math.max(Math.abs(r - fk.r), Math.abs(c - fk.c));
            const dA = Math.max(Math.abs(m.r - fk.r), Math.abs(m.c - fk.c));
            score += (bites * 1.5 + (dB - dA) * 0.6) * kingHunt;
          }
          if (promotes) p.type = 'p';
          g.board[r][c] = p; g.board[m.r][m.c] = victim || null;

          if (!kingSafe) score -= 400;
          score -= worst * 8 * risk;
          score += threat * 2;
          score -= cost * efficiency;
          if (opportunist && g.energy[foe] < 2.5) score += (threat * 1.2 + (givesCheck ? 5 : 0) + (victim ? 3 : 0)) * opportunist;
          if (givesCheck) {
            const wasC = g.checkers[foe].has(p.id);
            score += !foeInCheck ? 8 * aggr : (wasC ? 12 * aggr : 2);
          } else if (foeInCheck && g.checkers[foe].has(p.id)) score -= 10;
          if (promotes) score += 25;
          if (p.type === 'p') score += m.r * pawnPushNow;
          if (p.type === 'k' && !inCheckNow) score -= 3;
          if ((p.type === 'n' || p.type === 'b') && r === 0) score += 1.5;
          if (p.type === 'n' || p.type === 'b' || p.type === 'q') score += (cent(m.r, m.c) - cent(r, c)) * 0.8;
          if (g.aiPrev && p.id === g.aiPrev.id && m.r === g.aiPrev.fr && m.c === g.aiPrev.fc) score -= 5;
          score += Math.random() * (0.25 + blunderNow * 4);
          moves.push({ fr: r, fc: c, tr: m.r, tc: m.c, score, safe: kingSafe });
        }
      }
      if (!moves.length) return;
      const safeMoves = moves.filter((m) => m.safe);
      const pool = safeMoves.length ? safeMoves : moves;
      pool.sort((a, b) => b.score - a.score);
      if (A.smother && pool.length > 1) {
        const baseMob = mobility(g, foe);
        for (let i = 0; i < Math.min(5, pool.length); i++) {
          const mv = pool[i];
          const p = g.board[mv.fr][mv.fc], victim = g.board[mv.tr][mv.tc];
          if (victim && victim.type === 'k') continue;
          g.board[mv.tr][mv.tc] = p; g.board[mv.fr][mv.fc] = null;
          mv.score += (baseMob - mobility(g, foe)) * A.smother;
          g.board[mv.fr][mv.fc] = p; g.board[mv.tr][mv.tc] = victim || null;
        }
        pool.sort((a, b) => b.score - a.score);
      }
      let pick = pool[0];
      if (!(pick.score > 8) && !inCheckNow && g.energy[color] < g.ai.hoard && Math.random() < 0.6) return;
      if (!inCheckNow && pick.score < 9000 && Math.random() < blunderNow) {
        pick = pool[Math.floor(Math.random() * Math.max(1, Math.ceil(pool.length / 2)))];
      }
      const pid = g.board[pick.fr][pick.fc].id;
      const res = applyMove(g, color, pick.fr, pick.fc, pick.tr, pick.tc, now);
      if (res.ok) {
        g.aiPrev = { id: pid, fr: pick.fr, fc: pick.fc };
        if (res.gaveFreeToW) emit({ t: 'freecap' });
        broadcast(now);
      }
    }

    function broadcast(now) {
      if (!game) return;
      if (game.phase === 'over' && !game.replaySent) {
        game.replaySent = true;
        emit({
          t: 'replay-data',
          you: 'w',
          names: { w: playerName || 'TU', b: rivalName },
          winner: game.winner,
          reason: game.reason,
          matchMs: MATCH_MS,
          moves: game.moves,
        });
      }
      emit({
        t: 'state',
        you: 'w',
        vsCPU: true,
        phase: game.phase,
        running: game.phase === 'live',
        countdownLeft: game.phase === 'countdown' ? Math.max(0, game.startsAt - now) : 0,
        board: game.board,
        energy: { w: +game.energy.w.toFixed(3), b: +game.energy.b.toFixed(3) },
        maxEnergy: MAX_ENERGY,
        timeLeft: timeLeft(game, now),
        matchMs: MATCH_MS,
        costs: game.moveCost,
        freeCap: game.freeRecapture.w || null,
        checkers: [...game.checkers.w],
        check: { w: E.inCheck(game.board, 'w'), b: E.inCheck(game.board, 'b') },
        material: { w: E.material(game.board, 'w'), b: E.material(game.board, 'b') },
        lastMove: game.lastMove,
        winner: game.winner,
        reason: game.reason,
        names: { w: playerName || '', b: rivalName },
      });
    }

    function startLadder(idx, loop) {
      lastLadder = { idx: idx | 0, loop: loop | 0 };
      const r = RV.ladderAt(lastLadder.idx, lastLadder.loop) || RV.RIVALS[0];
      rivalName = r.name;
      const ai = Object.assign({}, r.ai || {});
      if (lastLadder.loop > 0 && !r.secret) {
        ai.tickMs = Math.max(200, Math.round((ai.tickMs || 500) * Math.pow(0.82, lastLadder.loop)));
        ai.blunder = 0;
        ai.startBonus = Math.min(4, lastLadder.loop * 1.5);
        ai.regenBoost = 1 + Math.min(0.35, lastLadder.loop * 0.15);
      }
      game = newLocalGame(ai);
      broadcast(performance.now());
    }

    function handle(m) {
      const now = performance.now();
      if (m.t === 'name') { playerName = String(m.name || '').slice(0, 14); return; }
      if (m.t === 'ladder') { startLadder(m.idx, m.loop); return; }
      if (m.t === 'cpu') { rivalName = 'CPU'; game = newLocalGame({}); broadcast(now); return; }
      if (m.t === 'rematch') { if (game) startLadder(lastLadder.idx, lastLadder.loop); return; }
      if (m.t === 'leave' || m.t === 'cancel') { game = null; emit({ t: 'lobby' }); return; }
      if (m.t === 'top') { emit({ t: 'top', rows: [], me: null }); return; }
      if (m.t === 'move' && game) {
        const [fr, fc] = m.from || [], [tr, tc] = m.to || [];
        const res = applyMove(game, 'w', fr, fc, tr, tc, now);
        if (!res.ok) { emit({ t: 'reject', reason: res.reason }); return; }
        if (res.toll > 0) emit({ t: 'toll', toll: res.toll });
        broadcast(now);
        return;
      }
      if (m.t === 'queue' || m.t === 'create' || m.t === 'join') {
        emit({ t: 'reject', reason: 'offline-local' });
      }
    }

    setTimeout(function () {
      sock.readyState = 1;
      if (typeof sock.onopen === 'function') sock.onopen();
      emit({ t: 'welcome' });
      tickTimer = setInterval(function () {
        if (!game) return;
        const now = performance.now();
        if (game.phase === 'countdown') {
          if (now >= game.startsAt) {
            game.phase = 'live';
            game.startTime = now;
            game.lastRegen = now;
            game.lastAI = now;
          }
          broadcast(now);
          return;
        }
        if (game.phase === 'live') {
          regen(game, now);
          if (timeLeft(game, now) <= 0) {
            const mw = E.material(game.board, 'w'), mb = E.material(game.board, 'b');
            game.phase = 'over';
            game.winner = mw > mb ? 'w' : (mb > mw ? 'b' : 'draw');
            game.reason = 'time';
            broadcast(now);
            return;
          }
          const urgent = game.checkSince.w != null || game.checkSince.b != null;
          const wait = urgent ? Math.min(game.ai.tickMs, 320) : game.ai.tickMs;
          if (now - game.lastAI >= wait) { game.lastAI = now; aiStep(game, now); }
          broadcast(now);
        }
      }, Math.round(1000 / (CONFIG.server.tickHz || 15)));
    }, 20);

    return sock;
  }

  return { createSocket };
});
