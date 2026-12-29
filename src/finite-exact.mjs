import { board } from './board.mjs';
import { advance, legalMoves, positionKey, roll, terminal } from './engine.mjs';
import { config, MAX_ROLLS, requireGame, whole } from './rules.mjs';

export const FINITE_LIMITS = Object.freeze({ horizon: 16, states: 100_000, certificateNodes: 20_000 });
const OUTCOMES = ['seat0Win', 'seat1Win', 'matchDraw', 'horizonDraw'];
const EMPTY = () => [0n, 0n, 0n, 0n];

class StateBudgetExceeded extends Error {}
class CertificateBudgetExceeded extends Error {}

export function finiteNodeId(state, remaining) {
  return JSON.stringify([remaining, state.rolls, state.turn, state.die, state.winner, state.draw, state.pawns]);
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function fraction(numerator, denominator) {
  const divisor = gcd(numerator, denominator);
  return { numerator: String(numerator / divisor), denominator: String(denominator / divisor),
    probability: Number(numerator * 1_000_000_000n / denominator) / 1e9 };
}

export function validateFinitePosition(cfg, state, { allowHypotheticalMiss = false } = {}) {
  const goal = board(cfg).goal;
  requireGame(state && whole(state.turn, 0, 1) && whole(state.die, 0, 6) &&
    whole(state.rolls, 0, MAX_ROLLS) && (state.winner === null || whole(state.winner, 0, 1)) &&
    typeof state.draw === 'boolean' && !(state.draw && state.winner !== null) &&
    Array.isArray(state.pawns) && state.pawns.length === 2 &&
    Array.from(state.pawns).every(row => Array.isArray(row) && row.length === cfg.pieces &&
      Array.from(row).every(position => whole(position, -1, goal))),
  'invalid_state', 'Expected a structurally valid two-seat study position.', 422);
  const finished = state.pawns.map(row => row.every(position => position === goal));
  requireGame(finished.every((won, seat) => won === (state.winner === seat)) &&
    (terminal(state) || state.die !== 0 || state.rolls < MAX_ROLLS),
  'invalid_state', 'Winner or draw phase disagrees with the position.', 422);
  requireGame(allowHypotheticalMiss || terminal(state) || state.die === 0 || legalMoves(cfg, state).length > 0,
    'invalid_state', 'A pending die must offer a legal move.', 422);
}

function score(counts) {
  return 2n * counts[0] + counts[2] + counts[3];
}

function terminalMass(state, remaining, powers) {
  const counts = EMPTY();
  if (state.winner !== null) counts[state.winner] = powers[remaining];
  else if (state.draw) counts[2] = powers[remaining];
  else counts[3] = powers[remaining];
  return counts;
}

/**
 * Exact finite-horizon, two-seat fictional-game analysis.
 * Each component counts equally likely padded die histories out of 6^remaining.
 * A pending move costs no roll, a chance node consumes one, and terminal
 * histories are padded only for common-denominator accounting. Draws from the
 * actual match cap are distinguished from unresolved-by-horizon truncation.
 * This is optimal play for the stated finite objective (draw utility one-half),
 * with deterministic lowest pawn index on ties, not eventual game equity.
 */
export function finiteStudy(inputConfig, inputState, { horizon = 6, budget = 20_000, certificate = false, certificateBudget = FINITE_LIMITS.certificateNodes } = {}) {
  const cfg = config(inputConfig);
  requireGame(cfg.seats === 2, 'outside_finite_slice', 'Finite exact study currently needs two seats.', 422);
  requireGame(whole(horizon, 0, FINITE_LIMITS.horizon), 'finite_horizon',
    'Future roll horizon must be an integer 0–16.', 422);
  requireGame(whole(budget, 1, FINITE_LIMITS.states), 'finite_budget',
    'Finite state budget must be an integer 1–100000.', 422);
  requireGame(typeof certificate === 'boolean', 'finite_certificate', 'Certificate option must be boolean.', 422);
  requireGame(whole(certificateBudget, 1, FINITE_LIMITS.certificateNodes), 'finite_certificate',
    'Certificate budget must be an integer 1–20000.', 422);
  validateFinitePosition(cfg, inputState);
  const root = { turn: inputState.turn, die: inputState.die, rolls: inputState.rolls,
    winner: inputState.winner, draw: inputState.draw, pawns: inputState.pawns.map(row => row.slice()) };
  const powers = Array.from({ length: horizon + 1 }, (_, i) => 6n ** BigInt(i));
  const memo = new Map();
  let rootActions = [];
  const evidence = certificate ? new Map() : null;

  function record(state, remaining, kind, counts, edges = [], selected = null) {
    if (!evidence) return;
    const id = finiteNodeId(state, remaining);
    if (evidence.has(id)) return;
    if (evidence.size === certificateBudget) throw new CertificateBudgetExceeded();
    evidence.set(id, { id, remaining, state, kind, counts: counts.map(String), edges, selected });
  }
  const stats = { visited: 0, memoHits: 0, transitions: 0 };
  const key = (state, remaining) => remaining + '/' + state.rolls + '/' + positionKey(state);

  function choose(state, actions) {
    let selected = actions[0];
    for (const action of actions.slice(1)) {
      const a = score(action.counts), b = score(selected.counts);
      if ((state.turn === 0 ? a > b : a < b) ||
          (a === b && action.pawn < selected.pawn)) selected = action;
    }
    return selected;
  }

  function options(state, remaining) {
    return legalMoves(cfg, state).map(move => {
      stats.transitions++;
      const child = advance(cfg, state, move.pawn);
      return { pawn: move.pawn, child: evidence ? finiteNodeId(child, remaining) : null,
        counts: solve(child, remaining) };
    });
  }

  function solve(state, remaining) {
    if (terminal(state) || (remaining === 0 && state.die === 0)) {
      const counts = terminalMass(state, remaining, powers);
      record(state, remaining, 'leaf', counts);
      return counts;
    }
    const id = key(state, remaining);
    if (memo.has(id)) {
      stats.memoHits++;
      return memo.get(id);
    }
    if (stats.visited === budget) throw new StateBudgetExceeded();
    stats.visited++;
    let counts, kind, edges = [], selected = null;
    if (state.die !== 0) {
      kind = 'move';
      const actions = options(state, remaining);
      if (state === root) rootActions = actions;
      const choice = choose(state, actions);
      counts = choice.counts;
      selected = choice.pawn;
      if (evidence) edges = actions.map(action => ({ pawn: action.pawn, child: action.child }));
    } else {
      kind = 'chance';
      counts = EMPTY();
      for (let face = 1; face <= 6; face++) {
        stats.transitions++;
        const next = roll(cfg, state, face);
        const child = solve(next, remaining - 1);
        if (evidence) edges.push({ face, child: finiteNodeId(next, remaining - 1) });
        for (let i = 0; i < counts.length; i++) counts[i] += child[i];
      }
    }
    if (counts.reduce((a, b) => a + b, 0n) !== powers[remaining]) {
      throw new Error('Finite recurrence failed mass conservation');
    }
    record(state, remaining, kind, counts, edges, selected);
    memo.set(id, counts);
    return counts;
  }

  const denominator = powers[horizon];
  const report = counts => ({
    distribution: Object.fromEntries(OUTCOMES.map((name, i) => [name, fraction(counts[i], denominator)])),
    equity: [fraction(score(counts), 2n * denominator),
      fraction(2n * denominator - score(counts), 2n * denominator)]
  });
  const meta = { method: 'finite-exact', horizonRolls: horizon, budget,
    policy: 'optimal finite equity; lowest pawn index on ties',
    horizonPolicy: 'nonterminal cutoff receives one-half equity; match cap is separate' };
  try {
    const counts = solve(root, horizon);
    // Alternatives were captured during root evaluation, without a second
    // traversal or extra state-budget consumption.
    const actions = rootActions;
    const best = actions.length ? choose(root, actions) : null;
    return { ...meta, status: 'exact', ...stats, ...report(counts),
      bestPawn: best?.pawn ?? null,
      optimalPawns: best ? actions.filter(a => score(a.counts) === score(best.counts)).map(a => a.pawn) : [],
      choices: actions.map(action => ({ pawn: action.pawn, ...report(action.counts) })),
      ...(evidence ? { certificate: { version: 1, config: cfg, horizon, budget, nodeBudget: certificateBudget,
        root: finiteNodeId(root, horizon),
        nodes: [...evidence.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) } } : {}) };
  } catch (error) {
    if (!(error instanceof StateBudgetExceeded || error instanceof CertificateBudgetExceeded)) throw error;
    return { ...meta, status: 'unresolved',
      reason: error instanceof CertificateBudgetExceeded ? 'certificate-budget' : 'state-budget', ...stats };
  }
}
