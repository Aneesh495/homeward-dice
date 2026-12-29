import { board } from './board.mjs';
import { applyMove, legalMoves, positionKey } from './engine.mjs';
import { requireGame, whole } from './rules.mjs';
import { validateFinitePosition } from './finite-exact.mjs';

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}

class Fraction {
  constructor(n, d = 1n) {
    const scale = gcd(n, d) * (d < 0n ? -1n : 1n);
    this.n = n / scale;
    this.d = d / scale;
  }
  plus(other) {
    return new Fraction(this.n * other.d + other.n * this.d, this.d * other.d);
  }
  scale(n, d = 1n) {
    return new Fraction(this.n * n, this.d * d);
  }
  above(other) {
    return this.n * other.d > other.n * this.d;
  }
  json() {
    return { numerator: String(this.n), denominator: String(this.d),
      probability: Number(this.n * 1_000_000_000n / this.d) / 1e9 };
  }
}

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

/** Exact eventual two-seat equity in monotone private lanes, with rational miss-cycle elimination. */
export function exactStudy(cfg, input, budget = 4096) {
  requireGame(whole(budget, 1, 4096), 'exact_budget', 'Exact state budget must be an integer 1–4096.', 422);
  const graph = board(cfg);
  const scope = 'Exact study needs two private-lane seats, exact or clamp entry, and at most 14 remaining steps.';
  requireGame(cfg.seats === 2 && cfg.rules.home !== 'bounce', 'outside_exact_slice', scope);
  // Eventual analysis historically accepts a hypothetical face with no moves
  // and answers the corresponding unrolled position. The finite exact
  // solver still requires an actual legal pending move.
  validateFinitePosition(cfg, input, { allowHypotheticalMiss: true });
  const underBudget = input.pawns.flat().every(token => token >= cfg.track - 1) &&
    input.pawns.flat().reduce((sum, token) => sum + graph.goal - token, 0) <= 14;
  requireGame(underBudget, 'outside_exact_slice', scope);
  const memo = new Map();
  let missLoops = 0;
  let started = 0;
  // Pawn labels affect displayed action identity, but not private-lane
  // transitions, finishing, or equity. Quotient memoized unrolled states by
  // each seat's position multiset; leave the input and root choices labeled.
  const keyFor = state => positionKey({ ...state, turn: 0, die: 0,
    pawns: state.pawns.map(row => row.slice().sort((a, b) => a - b)) });

  function post(state) {
    if (state.winner !== null) return state.winner === 0 ? ONE : ZERO;
    return solve(state)[state.turn];
  }

  function choices(state, actions) {
    return actions.map(move => ({ move, value: post(applyMove(cfg, state, move)) }));
  }

  function best(state, scored) {
    return scored.reduce((a, b) => (state.turn === 0 ? b.value.above(a.value) : a.value.above(b.value)) ? b : a).value;
  }

  // In a private lane, legal moves from the same position differ only
  // in the pawn label. Their successor multisets, extra turns and values
  // coincide. Score one representative inside recursion; keep every
  // labeled root choice in the returned analysis.
  function bestInternal(state, actions) {
    let seen = 0;
    let value;
    for (const move of actions) {
      const bit = 1 << (move.from - (cfg.track - 1));
      if (seen & bit) continue;
      seen |= bit;
      const candidate = post(applyMove(cfg, state, move));
      if (value === undefined || (state.turn === 0 ? candidate.above(value) : value.above(candidate))) {
        value = candidate;
      }
    }
    return value;
  }

  function solve(state) {
    const key = keyFor(state);
    if (memo.has(key)) return memo.get(key);
    requireGame(started < budget, 'exact_budget', 'Exact state budget exhausted.', 422);
    started++;
    const sums = [ZERO, ZERO];
    const pass = [0n, 0n];
    const stay = [0n, 0n];
    for (let turn = 0; turn < 2; turn++) {
      for (let die = 1; die <= 6; die++) {
        const pending = { ...state, turn, die, rolls: 0, draw: false };
        const actions = legalMoves(cfg, pending);
        if (actions.length) sums[turn] = sums[turn].plus(bestInternal(pending, actions));
        else if (die === 6 && cfg.rules.six) stay[turn]++;
        else pass[turn]++;
      }
    }
    const a = 6n - stay[0];
    const d = 6n - stay[1];
    const determinant = a * d - pass[0] * pass[1];
    requireGame(determinant !== 0n, 'nonabsorbing_slice', 'This slice cannot finish under its legal transitions.', 422);
    missLoops += Number(pass[0] > 0n && pass[1] > 0n) + Number(stay[0] > 0n) + Number(stay[1] > 0n);
    const pair = [
      sums[0].scale(d).plus(sums[1].scale(pass[0])).scale(1n, determinant),
      sums[1].scale(a).plus(sums[0].scale(pass[1])).scale(1n, determinant)
    ];
    memo.set(key, pair);
    return pair;
  }

  const state = { ...input, rolls: 0, draw: false };
  const actions = input.draw ? [] : legalMoves(cfg, state);
  const scored = choices(state, actions);
  const equity = input.draw ? new Fraction(1n, 2n) :
    scored.length ? best(state, scored) : post(state);
  const vector = p => [p.json(), ONE.plus(p.scale(-1n)).json()];
  return { method: 'exact', policy: 'optimal two-seat play', horizon: 'eventual; ignores match draw cap',
    visited: memo.size, missLoops, equity: vector(equity),
    choices: scored.map(({ move, value }) => ({ move, equity: vector(value) })) };
}
