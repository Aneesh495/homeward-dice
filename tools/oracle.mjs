// Independent rules model. It uses scalar ring arithmetic and folds home overshoots;
// it never imports the production board, reducer, or solvers.
export function referenceMoves(cfg, s, face = s.die) {
  if (!face || s.winner !== null || s.draw) return [];
  const out = [];
  const r = cfg.rules;
  const goal = cfg.track + cfg.homeLength - 2;
  const trackEnd = cfg.track - 2;
  const quarter = cfg.track / 4;
  const spacing = cfg.seats === 2 ? cfg.track / 2 : quarter;
  const cell = (seat, at) => (seat * spacing + at) % cfg.track;
  const pieces = s.pawns.flatMap((row, seat) => row.flatMap((at, pawn) => (
    at >= 0 && at <= trackEnd ? [{ seat, pawn, spot: cell(seat, at) }] : []
  )));
  s.pawns[s.turn].forEach((from, pawn) => {
    if (from === goal || from === -1 && face !== r.exit) return;
    const raw = from === -1 ? 0 : from + face;
    if (raw > goal && r.home === 'exact') return;
    const fold = value => value <= goal || r.home === 'clamp' ? Math.min(value, goal) : 2 * goal - value;
    const to = fold(raw);
    if (from === to) return;
    if (r.blockade) {
      for (let position = from + 1; position <= raw; position++) {
        const local = fold(position);
        if (local > trackEnd) continue;
        const spot = cell(s.turn, local);
        for (let seat = 0; seat < cfg.seats; seat++) {
          if (seat !== s.turn && pieces.filter(p => p.seat === seat && p.spot === spot).length >= 2) return;
        }
      }
    }
    const target = to <= trackEnd ? cell(s.turn, to) : -1;
    const shared = pieces.filter(piece => piece.spot === target);
    const safe = r.safe && target >= 0 && [0, Math.floor(quarter * 8 / 13)].includes(target % quarter);
    if (!r.stack && to !== goal &&
        (target < 0 ? s.pawns[s.turn].includes(to) : shared.some(p => p.seat === s.turn))) return;
    const victims = r.returnCapture && !safe ? shared.filter(p => p.seat !== s.turn) : [];
    const capture = victims.map(p => ({ seat: p.seat, pawn: p.pawn }));
    out.push({ pawn, from, to, safe, captured: capture, finish: to === goal,
      extra: face === 6 && r.six || capture.length !== 0 && r.capture || to === goal && r.finish });
  });
  return out;
}

export function referenceStep(cfg, state, face, move = null) {
  const next = structuredClone(state);
  const goal = cfg.track + cfg.homeLength - 2;
  const extra = move ? move.extra : face === 6 && cfg.rules.six;
  if (move) {
    next.pawns[state.turn][move.pawn] = move.to;
    for (const piece of move.captured) next.pawns[piece.seat][piece.pawn] = -1;
    if (next.pawns[state.turn].every(pawn => pawn === goal)) next.winner = state.turn;
  } else {
    next.rolls++;
    if (referenceMoves(cfg, state, face).length) {
      next.die = face;
      return next;
    }
  }
  next.die = 0;
  if (!extra && next.winner === null) next.turn = (state.turn + 1) % cfg.seats;
  next.draw = next.winner === null && next.rolls >= 5000;
  return next;
}

export function comparable({ pawn, from, to, safe, captured, extra, finish }) {
  return { pawn, from, to, safe, captured, extra, finish };
}

/** Separate absorbing-chain solver with lower and upper Bellman bounds, no rational elimination. */
export function intervalEquity(cfg, input) {
  const states = [];
  const indexes = new Map();
  const goal = cfg.track + cfg.homeLength - 2;
  function visit(state) {
    if (state.winner !== null) return state.winner === 0 ? -1 : -2;
    const key = JSON.stringify([state.turn, state.die, state.pawns]);
    if (indexes.has(key)) return indexes.get(key);
    const index = states.length;
    indexes.set(key, index);
    const actions = [];
    states.push({ turn: state.turn, actions });
    if (state.die) {
      for (const move of referenceMoves(cfg, state)) actions.push(visit(referenceStep(cfg, state, state.die, move)));
    } else {
      for (let die = 1; die <= 6; die++) actions.push(visit(referenceStep(cfg, state, die)));
    }
    return index;
  }
  if (input.pawns.flat().some(pawn => pawn >= goal + 1)) throw Error('Oracle received an invalid lane');
  const root = visit(input);
  let lows = new Float64Array(states.length);
  let highs = new Float64Array(states.length).fill(1);
  let count = 0;
  const value = (array, id) => id < 0 ? Number(id === -1) : array[id];
  const informed = new Set();
  for (const [, i] of indexes) {
    // Roll rows have six equiprobable exits; choice rows have at most four.
    if (states[i].actions.length !== 6) informed.add(i);
  }
  function update(array) {
    return Float64Array.from(states, ({ turn, actions }, index) => {
      if (informed.has(index)) return (turn === 0 ? Math.max : Math.min)(...actions.map(id => value(array, id)));
      return actions.reduce((sum, id) => sum + value(array, id) / 6, 0);
    });
  }
  while (value(highs, root) - value(lows, root) > 2e-11 && count < 5000) {
    lows = update(lows);
    highs = update(highs);
    count++;
  }
  return { lower: value(lows, root), upper: value(highs, root), iterations: count, nodes: states.length };
}
