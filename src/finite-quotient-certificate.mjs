import { advance, legalMoves, roll, terminal } from './engine.mjs';
import { config, requireGame, whole } from './rules.mjs';
import { FINITE_LIMITS, validateFinitePosition } from './finite-exact.mjs';

function check(condition, message) {
  requireGame(condition, 'finite_quotient_certificate_invalid', message, 422);
}

// Independent canonicalizer: derive each sorted row by its value multiplicities
// rather than using the producer's canonicalization or its memo table.
function orient(state, remaining) {
  const rows = [state.turn, 1 - state.turn].map(seat => {
    const counts = new Map();
    for (const value of state.pawns[seat]) counts.set(value, (counts.get(value) || 0) + 1);
    return [...counts.keys()].sort((a, b) => a - b)
      .flatMap(value => Array(counts.get(value)).fill(value));
  });
  const winner = state.winner === null ? null : Number(state.winner !== state.turn);
  const id = JSON.stringify([remaining, state.rolls, state.die, winner, state.draw, rows]);
  return { id, flipped: state.turn === 1 };
}

function capacity(remaining) { return 2n * 6n ** BigInt(remaining); }
function rank(node) { return 2 * node.remaining + Number(node.state.die !== 0); }

function mass(value, maximum) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,12})$/.test(value),
    'Noncanonical equity mass.');
  const n = BigInt(value);
  check(n <= maximum, 'Equity mass outside its denominator.');
  return n;
}

/** Independent offline verifier of the scalar quotient, not labelled outcomes. */
export function verifyFiniteQuotientCertificate(proof) {
  check(proof && proof.version === 1 && proof.method === 'finite-equity-quotient' &&
    whole(proof.horizon, 0, FINITE_LIMITS.horizon) &&
    whole(proof.budget, 1, FINITE_LIMITS.states) &&
    whole(proof.nodeBudget, 1, FINITE_LIMITS.certificateNodes) &&
    Array.isArray(proof.nodes) && whole(proof.nodes.length, 1, proof.nodeBudget) &&
    typeof proof.root === 'string' && typeof proof.rootFlipped === 'boolean',
  'Malformed quotient certificate.');
  const cfg = config(proof.config);
  check(cfg.seats === 2, 'Two-seat quotient only.');
  validateFinitePosition(cfg, proof.rootState);
  const actualRoot = orient(proof.rootState, proof.horizon);
  check(proof.root === actualRoot.id && proof.rootFlipped === actualRoot.flipped,
    'Incorrect root orientation.');
  const nodes = new Map(), masses = new Map();
  for (const node of proof.nodes) {
    check(node && whole(node.remaining, 0, proof.horizon) &&
      typeof node.id === 'string' && Array.isArray(node.edges) && node.edges.length <= 6,
    'Malformed quotient node.');
    validateFinitePosition(cfg, node.state);
    check(node.state.turn === 0 && node.state.pawns.every(row =>
      row.every((value, i) => i === 0 || row[i-1] <= value)),
    'Noncanonical node orientation or pawn ordering.');
    check(orient(node.state, node.remaining).id === node.id && !nodes.has(node.id),
      'Duplicate or incorrect quotient identity.');
    nodes.set(node.id, node);
    masses.set(node.id, mass(node.mass, capacity(node.remaining)));
  }
  const root = nodes.get(proof.root);
  check(root && root.remaining === proof.horizon, 'Missing quotient root.');
  const queue = [root], seen = new Set();
  let expanded = 0, replayedEdges = 0, orbitMembers = 0;
  while (queue.length) {
    const node = queue.pop();
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    const s = node.state, h = node.remaining, value = masses.get(node.id);
    if (terminal(s) || (h === 0 && s.die === 0)) {
      const expected = s.winner === null ? capacity(h)/2n : s.winner === 0 ? capacity(h) : 0n;
      check(node.kind === 'leaf' && node.edges.length === 0 &&
        node.selectedFrom === null && value === expected, 'Incorrect quotient leaf.');
      continue;
    }
    expanded++;
    check(expanded <= proof.budget, 'Quotient proof exceeds expansion budget.');

    function successor(edge, state, remaining) {
      const truth = orient(state, remaining);
      check(edge && edge.child === truth.id && edge.flipped === truth.flipped,
        'Incorrect quotient transition or orientation.');
      const child = nodes.get(truth.id);
      check(child && rank(child) < rank(node), 'Missing child or non-decreasing rank.');
      queue.push(child);
      replayedEdges++;
      const childValue = masses.get(child.id);
      return truth.flipped ? capacity(remaining)-childValue : childValue;
    }

    if (s.die === 0) {
      check(node.kind === 'chance' && node.edges.length === 6 && node.selectedFrom === null,
        'Chance node must account for all die faces.');
      let total = 0n;
      for (let face = 1; face <= 6; face++) {
        const edge = node.edges[face-1];
        check(edge && Object.keys(edge).length === 3 && edge.face === face, 'Wrong die face.');
        total += successor(edge, roll(cfg, s, face), h-1);
      }
      check(total === value, 'Chance recurrence mismatch.');
    } else {
      const groups = new Map();
      for (const move of legalMoves(cfg, s)) {
        if (!groups.has(move.from)) groups.set(move.from, []);
        groups.get(move.from).push(move.pawn);
      }
      const positions = [...groups.keys()].sort((a,b) => a-b);
      check(node.kind === 'move' && positions.length > 0 && node.edges.length === positions.length,
        'Missing or duplicate quotient action orbit.');
      let best = null, chosen = null;
      positions.forEach((from, i) => {
        const edge = node.edges[i], paws = groups.get(from);
        check(edge && Object.keys(edge).length === 4 && edge.from === from &&
          edge.pawn === Math.min(...paws), 'Wrong representative or orbit ordering.');
        const result = successor(edge, advance(cfg, s, edge.pawn), h);
        for (const pawn of paws) {
          const actual = orient(advance(cfg, s, pawn), h);
          check(actual.id === edge.child && actual.flipped === edge.flipped,
            'Pawn orbit members have unequal canonical successors.');
          orbitMembers++;
        }
        if (best === null || result > best) { best = result; chosen = from; }
      });
      check(value === best && node.selectedFrom === chosen, 'Incorrect move recurrence or tie.');
    }
  }
  check(seen.size === nodes.size, 'Unreachable quotient evidence node.');
  const rootValue = masses.get(root.id);
  const expected = actualRoot.flipped ? capacity(proof.horizon)-rootValue : rootValue;
  check(mass(proof.rootMass,capacity(proof.horizon)) === expected, 'Wrong original-seat equity.');
  return { valid: true, nodes: nodes.size, expanded, replayedEdges, orbitMembers,
    root: proof.root, numerator: String(expected), denominator: String(capacity(proof.horizon)) };
}
