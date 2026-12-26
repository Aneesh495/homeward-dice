import { advance, legalMoves, roll, terminal } from './engine.mjs';
import { config, requireGame, whole } from './rules.mjs';
import { FINITE_LIMITS, validateFinitePosition } from './finite-exact.mjs';

class BudgetStop extends Error {}
class ProofBudgetStop extends Error {}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function fraction(n, d) {
  const g = gcd(n, d);
  return { numerator: String(n / g), denominator: String(d / g),
    probability: Number(n * 1_000_000_000n / d) / 1e9 };
}

function canonical(state) {
  const pawns = state.pawns.map(row => row.slice().sort((a, b) => a - b));
  // Seat-relative routes have starts exactly half a ring apart. Swapping
  // seats rotates the abstract ring and complements zero-seat equity.
  const flipped = state.turn === 1;
  if (flipped) pawns.reverse();
  return { state: { turn: 0, die: state.die, rolls: state.rolls,
    winner: state.winner === null ? null : flipped ? 1 - state.winner : state.winner,
    draw: state.draw, pawns }, flipped };
}

function nodeId(s, remaining) {
  return JSON.stringify([remaining, s.rolls, s.die, s.winner, s.draw, s.pawns]);
}

/**
 * Quotient solver for equity only (not outcome distributions). Pawn labels
 * and seat swaps preserve the optimal scalar value. Equal-equity actions
 * can have different draw/win distributions under label-based tie breaks,
 * so the labelled solver remains the authority for outcome certificates.
 */
export function finiteEquityQuotient(inputConfig, root, { horizon = 6, budget = 20_000, certificate = false, certificateBudget = FINITE_LIMITS.certificateNodes } = {}) {
  const cfg = config(inputConfig);
  requireGame(cfg.seats === 2, 'outside_finite_slice', 'Finite quotient needs two seats.', 422);
  requireGame(whole(horizon, 0, FINITE_LIMITS.horizon), 'finite_horizon',
    'Future roll horizon must be an integer 0–16.', 422);
  requireGame(whole(budget, 1, FINITE_LIMITS.states), 'finite_budget',
    'Finite state budget must be an integer 1–100000.', 422);
  requireGame(typeof certificate === 'boolean' && whole(certificateBudget, 1, FINITE_LIMITS.certificateNodes),
    'finite_certificate', 'Expected boolean certificate and a node budget 1–20000.', 422);
  validateFinitePosition(cfg, root);
  const rootState = { turn: root.turn, die: root.die, rolls: root.rolls,
    winner: root.winner, draw: root.draw, pawns: root.pawns.map(row => row.slice()) };
  const evidence = certificate ? new Map() : null;
  function record(state, remaining, kind, mass, edges = [], selectedFrom = null) {
    if (!evidence) return;
    const id = nodeId(state, remaining);
    if (evidence.has(id)) return;
    if (evidence.size === certificateBudget) throw new ProofBudgetStop();
    evidence.set(id, { id, state, remaining, kind, mass: String(mass), edges, selectedFrom });
  }
  function edge(action, successor, remaining) {
    if (!evidence) return null;
    const { state, flipped } = canonical(successor);
    return { ...action, child: nodeId(state, remaining), flipped };
  }
  const powers = Array.from({ length: horizon + 1 }, (_, i) => 6n ** BigInt(i));
  const memo = new Map();
  const stats = { visited: 0, memoHits: 0, transitions: 0, seatFlips: 0, equivalentActionsPruned: 0 };

  function value(state, remaining) {
    const max = 2n * powers[remaining];
    const normalized = canonical(state);
    const s = normalized.state;
    if (terminal(s) || (remaining === 0 && s.die === 0)) {
      const leaf = s.winner === null ? powers[remaining] : s.winner === 0 ? max : 0n;
      record(s, remaining, 'leaf', leaf);
      return normalized.flipped ? max - leaf : leaf;
    }
    if (normalized.flipped) stats.seatFlips++;
    const key = nodeId(s, remaining);
    if (memo.has(key)) {
      stats.memoHits++;
      const result = memo.get(key);
      return normalized.flipped ? max - result : result;
    }
    if (stats.visited === budget) throw new BudgetStop();
    stats.visited++;
    let result, selectedFrom = null;
    const edges = [];
    if (s.die) {
      // Equal starting positions define identical pawn-label orbits.
      // Select one representative while retaining every original root action.
      const positions = new Set();
      for (const move of legalMoves(cfg, s)) {
        if (positions.has(move.from)) {
          stats.equivalentActionsPruned++;
          continue;
        }
        positions.add(move.from);
        stats.transitions++;
        const next = advance(cfg, s, move.pawn);
        const candidate = value(next, remaining);
        if (evidence) edges.push(edge({ from: move.from, pawn: move.pawn }, next, remaining));
        if (result === undefined || candidate > result) {
          result = candidate;
          selectedFrom = move.from;
        }
      }
    } else {
      result = 0n;
      for (let face = 1; face <= 6; face++) {
        stats.transitions++;
        const next = roll(cfg, s, face);
        result += value(next, remaining - 1);
        if (evidence) edges.push(edge({ face }, next, remaining - 1));
      }
    }
    if (result === undefined || result < 0n || result > max) throw Error('Quotient equity invariant failed');
    record(s, remaining, s.die ? 'move' : 'chance', result, edges, selectedFrom);
    memo.set(key, result);
    return normalized.flipped ? max - result : result;
  }

  const denominator = 2n * powers[horizon];
  const vector = n => [fraction(n, denominator), fraction(denominator - n, denominator)];
  const meta = { method: 'finite-equity-quotient', horizonRolls: horizon, budget,
    scope: 'optimal scalar equity only; use finite-exact for labelled outcome distributions and witnesses' };
  try {
    const result = value(rootState, horizon);
    const actions = !terminal(root) && root.die ? legalMoves(cfg, root).map(move => {
      stats.transitions++;
      return { pawn: move.pawn, value: value(advance(cfg, root, move.pawn), horizon) };
    }) : [];
    const optimalPawns = actions.filter(action => action.value === result).map(action => action.pawn);
    return { ...meta, status: 'exact', ...stats, equity: vector(result),
      optimalPawns, bestPawn: optimalPawns.length ? Math.min(...optimalPawns) : null,
      choices: actions.map(action => ({ pawn: action.pawn, equity: vector(action.value) })),
      ...(evidence ? { certificate: { version: 1, method: 'finite-equity-quotient',
        config: cfg, horizon, budget, nodeBudget: certificateBudget,
        rootState, root: nodeId(canonical(rootState).state, horizon),
        rootFlipped: canonical(rootState).flipped, rootMass: String(result),
        nodes: [...evidence.values()].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) } } : {}) };
  } catch (error) {
    if (!(error instanceof BudgetStop) && !(error instanceof ProofBudgetStop)) throw error;
    return { ...meta, status: 'unresolved',
      reason: error instanceof ProofBudgetStop ? 'certificate-budget' : 'state-budget', ...stats };
  }
}
