import { board } from './board.mjs';
import { applyMove, legalMoves, positionKey, roll, terminal, utility } from './engine.mjs';
import { whole, requireGame } from './rules.mjs';

export function sampledWord(seed, index) {
  let value = (seed + Math.imul(index + 1, 0x9e3779b9)) | 0;
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return (value ^ (value >>> 15)) >>> 0;
}

export function simulationDie(seed, index) {
  return 1 + Math.floor(sampledWord(seed, index) * 6 / 4294967296);
}

function strategicScore(cfg, state, move) {
  const graph = board(cfg);
  const base = move.to - move.from + Number(move.from < 0) * 4;
  let exposure = 0;
  if (!move.safe && move.node.kind === 'track' && cfg.rules.returnCapture) {
    for (const [seat, pawns] of state.pawns.entries()) {
      if (seat === state.turn) continue;
      for (const at of pawns) {
        const path = graph.routes[seat];
        if (at < 0) exposure += Number(path[0] === move.node);
        else exposure += Number(path.slice(at + 1, at + 7).includes(move.node));
      }
    }
  }
  return base + Number(move.finish) * 15 + move.captured.length * 12 +
    (move.node.kind === 'lane' ? 5 : 0) + Number(move.safe) * 4 + Number(move.extra) * 3 - exposure * 3;
}

function greedyScore(move) {
  return move.to - move.from + Number(move.finish) * 20 + move.captured.length * 8;
}

function chooseBest(moves, score) {
  let best = moves[0];
  let highest = -Infinity;
  for (const move of moves) {
    const value = score(move);
    if (value > highest) {
      highest = value;
      best = move;
    }
  }
  return best;
}

function distinct(moves) {
  return moves.filter((move, index) => moves.findIndex(other => other.from === move.from) === index);
}

export function chooseBot(cfg, state, policy = 'strategic', seed = 0) {
  const moves = distinct(legalMoves(cfg, state));
  if (moves.length <= 1) return moves[0];
  if (policy === 'greedy') return chooseBest(moves, greedyScore);
  if (policy === 'random') return moves[sampledWord(seed, 0) % moves.length];
  if (policy === 'rollout') {
    return chooseBest(moves, move => {
      let score = 0;
      for (let trial = 0; trial < 3; trial++) {
        const result = rollout(cfg, applyMove(cfg, state, move), sampledWord(seed, trial), 24, 'greedy', null);
        score += result.points[state.turn];
      }
      return score + greedyScore(move) / 10000;
    });
  }
  return chooseBest(moves, move => strategicScore(cfg, state, move));
}

function distancePoints(cfg, state) {
  const goal = board(cfg).goal;
  const distances = state.pawns.map(row => row.reduce((sum, token) => sum + goal - token, 0));
  const best = Math.min(...distances);
  const tied = distances.filter(distance => distance === best).length;
  return distances.map(distance => distance === best ? 1 / tied : 0);
}

function rollout(cfg, state, seed, horizon, policy, memo) {
  let current = state;
  const visits = new Map();
  for (let step = 0; step < horizon && !terminal(current); step++) {
    const key = positionKey(current);
    const count = (visits.get(key) ?? 0) + 1;
    visits.set(key, count);
    if (count === 24) return { points: distancePoints(cfg, current), stop: 'cycle' };
    if (current.die) {
      // Cache only deterministic decisions. Mixture/random policies consume the independent trial word.
      const deterministic = policy !== 'mixture' && policy !== 'random';
      let move = deterministic ? memo?.get(key) : undefined;
      if (!move) {
        const word = sampledWord(seed ^ 0xc95eefab, step);
        const model = policy === 'mixture' ? (word % 4 === 0 ? 'random' : 'strategic') : policy;
        move = chooseBot(cfg, current, model, word);
        if (deterministic && memo?.size < 4096) memo.set(key, move);
      }
      current = applyMove(cfg, current, move);
    } else {
      current = roll(cfg, current, simulationDie(seed, step));
    }
  }
  return terminal(current) ? { points: utility(cfg, current), stop: current.draw ? 'draw' : 'win' } :
    { points: distancePoints(cfg, current), stop: 'horizon' };
}

/** Reports finite-horizon shares separately from observed simulated wins. */
export function sampleStudy(cfg, state, { trials = 96, horizon = 320, seed = 1640531527, policy = 'mixture' } = {}) {
  requireGame(whole(trials, 8, 256) && whole(horizon, 16, 512) && whole(seed, 0, 4294967295) &&
    ['strategic', 'greedy', 'random', 'mixture'].includes(policy),
    'invalid_budget', 'Study needs 8–256 trials, 16–512 transitions, an unsigned seed and a supported policy.');
  const moves = distinct(legalMoves(cfg, state));
  const memo = new Map();
  const choices = (moves.length ? moves : [null]).map(move => {
    const start = move ? applyMove(cfg, state, move) : state;
    const wins = Array(cfg.seats).fill(0);
    const totals = Array(cfg.seats).fill(0);
    const stops = { win: 0, draw: 0, horizon: 0, cycle: 0 };
    for (let trial = 0; trial < trials; trial++) {
      const result = rollout(cfg, start, sampledWord(seed, trial), horizon, policy, memo);
      stops[result.stop]++;
      for (const [seat, points] of result.points.entries()) {
        totals[seat] += points;
        if (result.stop === 'win') wins[seat] += points;
      }
    }
    return { move, stops, wins, winShare: wins.map(value => value / trials),
      equity: totals.map(value => value / trials) };
  });
  return { method: 'monte-carlo', trials, horizon, seed, policy, cachedDecisions: memo.size, choices };
}
