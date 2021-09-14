import { performance } from 'node:perf_hooks';
import { config, profiles } from '../src/rules.mjs';
import { chooseBot, sampledWord, simulationDie } from '../src/bots.mjs';
import { applyMove, initial, roll, terminal } from '../src/engine.mjs';

const opponents = ['greedy', 'rollout'];
const perStratum = 500;
const masterSeed = 1013735579;

function leg(cfg, seed, order, first) {
  let state = initial(cfg, first);
  let rollIndex = 0;
  let actions = 0;
  while (!terminal(state)) {
    if (state.die) {
      const pawn = chooseBot(cfg, state, order[state.turn], sampledWord(seed ^ 0xaa70f312, rollIndex));
      state = applyMove(cfg, state, pawn);
      actions++;
    } else {
      state = roll(cfg, state, simulationDie(seed, rollIndex++));
    }
  }
  return [state.winner, rollIndex, actions];
}

export function arena() {
  const started = performance.now();
  const rows = [];
  let sequence = 0;
  for (const profile of Object.keys(profiles)) {
    const cfg = config({ version: 1, profile, seats: 2, pieces: 4, track: 52, homeLength: 6 });
    for (const opponent of opponents) {
      for (let pair = 0; pair < perStratum; pair++) {
        const seed = sampledWord(masterSeed, sequence++);
        const first = (seed >>> 17) & 1;
        const a = leg(cfg, seed, ['strategic', opponent], first);
        const b = leg(cfg, seed, [opponent, 'strategic'], first);
        rows.push({ profile, opponent, seed, first, a, b });
      }
    }
  }
  return { method: 'paired common draw index, same opening seat, swapped policies',
    masterSeed, perStratum, measuredMs: Math.round(performance.now() - started), rows, summary: summarize(rows) };
}

export function summarize(rows) {
  const strata = new Map();
  for (const { profile, opponent, a, b } of rows) {
    const key = profile + '/' + opponent;
    if (!strata.has(key)) strata.set(key, { profile, opponent, pairs: 0, wins: 0, losses: 0, draws: 0, rolls: 0, actions: 0, pointSquares: 0 });
    const entry = strata.get(key);
    let points = 0;
    entry.pairs++;
    for (const [seat, [winner, rolls, actions]] of [a, b].entries()) {
      entry.rolls += rolls;
      entry.actions += actions;
      if (winner === seat) { entry.wins++; points += 1; }
      else if (winner === null) { entry.draws++; points += 0.5; }
      else entry.losses++;
    }
    entry.pointSquares += (points / 2) ** 2;
  }
  return Array.from(strata.values(), ({ pointSquares, ...entry }) => {
    const equity = (entry.wins + entry.draws / 2) / (2 * entry.pairs);
    const standardError = Math.sqrt(Math.max(0, pointSquares - entry.pairs * equity ** 2) /
      Math.max(1, entry.pairs - 1) / entry.pairs);
    return { ...entry, equity, standardError };
  });
}
