import { advance, legalMoves, roll, terminal } from './engine.mjs';
import { config, requireGame, whole } from './rules.mjs';
import { FINITE_LIMITS, validateFinitePosition } from './finite-exact.mjs';

function check(condition, message) {
  requireGame(condition, 'finite_certificate_invalid', message, 422);
}

// Independent encoding and arithmetic: this verifier never calls finiteStudy,
// evaluates its memo table, or trusts any stated policy or outcome mass.
function nodeId(s, h) {
  return JSON.stringify([h, s.rolls, s.turn, s.die, s.winner, s.draw, s.pawns]);
}

function rank(node) {
  return 2 * node.remaining + Number(node.state.die !== 0);
}

function equity(counts) {
  return counts[0] * 2n + counts[2] + counts[3];
}

function sameCounts(a, b) {
  return a.every((mass, i) => mass === b[i]);
}

function unpack(node) {
  check(Array.isArray(node.counts) && node.counts.length === 4 &&
    node.counts.every(x => typeof x === 'string' && /^(0|[1-9][0-9]{0,12})$/.test(x)),
  'Noncanonical outcome counts.');
  const values = node.counts.map(BigInt);
  check(values.reduce((a, b) => a + b, 0n) === 6n ** BigInt(node.remaining), 'Outcome mass is not conserved.');
  return values;
}

/** Replay a self-contained finite mathematical witness with the actual reducer. */
export function verifyFiniteCertificate(certificate) {
  check(certificate && certificate.version === 1 &&
    whole(certificate.horizon, 0, FINITE_LIMITS.horizon) &&
    whole(certificate.budget, 1, FINITE_LIMITS.states) &&
    whole(certificate.nodeBudget, 1, FINITE_LIMITS.certificateNodes) &&
    typeof certificate.root === 'string' && Array.isArray(certificate.nodes) &&
    whole(certificate.nodes.length, 1, certificate.nodeBudget),
  'Malformed finite certificate envelope.');
  const cfg = config(certificate.config);
  check(cfg.seats === 2, 'Certificate requires two seats.');
  const nodes = new Map(), masses = new Map();
  for (const node of certificate.nodes) {
    check(node && whole(node.remaining, 0, certificate.horizon) && Array.isArray(node.edges) &&
      node.edges.length <= 6 && typeof node.id === 'string',
    'Malformed certificate node.');
    validateFinitePosition(cfg, node.state);
    check(node.id === nodeId(node.state, node.remaining) && !nodes.has(node.id),
      'Duplicate or incorrect node identity.');
    nodes.set(node.id, node);
    masses.set(node.id, unpack(node));
  }
  const root = nodes.get(certificate.root);
  check(root && root.remaining === certificate.horizon, 'Root is missing or has wrong horizon.');
  const reachable = new Set(), queue = [root];
  let expanded = 0, replayedEdges = 0;
  while (queue.length) {
    const node = queue.pop();
    if (reachable.has(node.id)) continue;
    reachable.add(node.id);
    const state = node.state, h = node.remaining;
    const counts = masses.get(node.id);
    if (terminal(state) || (h === 0 && state.die === 0)) {
      const expected = [0n, 0n, 0n, 0n];
      expected[state.winner !== null ? state.winner : state.draw ? 2 : 3] = 6n ** BigInt(h);
      check(node.kind === 'leaf' && node.edges.length === 0 && node.selected === null &&
        sameCounts(counts, expected), 'Incorrect terminal or cutoff mass.');
      continue;
    }
    expanded++;
    check(expanded <= certificate.budget, 'Certificate exceeds its stated expansion budget.');

    function childFor(edge, action, expectedState, remaining) {
      const [field, value] = action;
      check(edge && Object.keys(edge).length === 2 && edge[field] === value &&
        edge.child === nodeId(expectedState, remaining), 'Missing or incorrect transition.');
      const child = nodes.get(edge.child);
      check(child && rank(child) < rank(node), 'Missing child or non-decreasing dependency.');
      queue.push(child);
      replayedEdges++;
      return masses.get(child.id);
    }

    if (state.die === 0) {
      check(node.kind === 'chance' && node.edges.length === 6 && node.selected === null,
        'Chance node must list all six die faces.');
      const sum = [0n, 0n, 0n, 0n];
      for (let face = 1; face <= 6; face++) {
        const child = childFor(node.edges[face - 1], ['face', face], roll(cfg, state, face), h - 1);
        for (let i = 0; i < 4; i++) sum[i] += child[i];
      }
      check(sameCounts(counts, sum), 'Chance recurrence mismatch.');
    } else {
      const actions = legalMoves(cfg, state);
      check(node.kind === 'move' && node.edges.length === actions.length && actions.length > 0,
        'Move node must list every legal pawn action.');
      let bestPawn = null, bestCounts = null;
      actions.forEach((action, i) => {
        const pawn = action.pawn;
        const next = childFor(node.edges[i], ['pawn', pawn], advance(cfg, state, pawn), h);
        const improved = bestCounts === null ||
          (state.turn === 0 ? equity(next) > equity(bestCounts) : equity(next) < equity(bestCounts));
        if (improved || (equity(next) === equity(bestCounts) && pawn < bestPawn)) {
          bestPawn = pawn;
          bestCounts = next;
        }
      });
      check(node.selected === bestPawn && sameCounts(counts, bestCounts),
        'Selected policy or move recurrence mismatch.');
    }
  }
  check(reachable.size === nodes.size, 'Unreachable evidence nodes.');
  return { valid: true, nodes: nodes.size, expanded, replayedEdges, root: root.id,
    counts: masses.get(root.id).map(String), denominator: String(6n ** BigInt(root.remaining)) };
}
