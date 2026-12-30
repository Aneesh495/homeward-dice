import { board, nodeAt } from './board.mjs';
import { MAX_ROLLS, requireGame, whole } from './rules.mjs';

/** @typedef {{turn:number,die:number,rolls:number,winner:number|null,draw:boolean,pawns:number[][]}} State */
export function initial(cfg, turn = 0) {
  requireGame(whole(turn, 0, cfg.seats - 1), 'invalid_state', 'Invalid first seat.');
  return { turn, die: 0, rolls: 0, winner: null, draw: false,
    pawns: Array.from({ length: cfg.seats }, () => Array(cfg.pieces).fill(-1)) };
}

export function positionKey(state) {
  return String.fromCharCode(state.turn, state.die, ...state.pawns.flat().map(position => position + 1));
}

export function terminal(state) {
  return state.winner !== null || state.draw;
}

const noOccupants = Object.freeze([]);

function occupants(graph, pawns) {
  // At most 16 pawns can occupy the shared ring. Materialize only
  // occupied cells, preserving seat/pawn encounter order within each.
  const cells = new Map();
  for (let seat = 0; seat < pawns.length; seat++) {
    for (let pawn = 0; pawn < pawns[seat].length; pawn++) {
      const node = nodeAt(graph, seat, pawns[seat][pawn]);
      if (node.kind === 'track') {
        let entries = cells.get(node.number);
        if (!entries) cells.set(node.number, entries = []);
        entries.push({ seat, pawn });
      }
    }
  }
  return cells;
}

function blockedByStack(cell, turn) {
  if (cell.length < 2) return false;
  const counts = new Set();
  for (const { seat } of cell) {
    if (seat === turn) continue;
    if (counts.has(seat)) return true;
    counts.add(seat);
  }
  return false;
}

/** Move descriptions are recomputed by the reducer and never trusted from a client. */
export function legalMoves(cfg, state, die = state.die) {
  requireGame(whole(die, 0, 6), 'invalid_face', 'Die face must be 0 (unrolled) or 1–6.');
  if (!die || terminal(state)) return [];
  const graph = board(cfg);
  const goal = graph.goal;
  const rules = cfg.rules;
  const turn = state.turn;
  const row = state.pawns[turn];
  const cells = occupants(graph, state.pawns);
  const moves = [];
  for (let pawn = 0; pawn < row.length; pawn++) {
    const from = row[pawn];
    if (from === goal || (from < 0 && die !== rules.exit)) continue;
    let to = from < 0 ? 0 : from + die;
    const path = from < 0 ? [0] : [];
    if (to > goal && rules.home === 'exact') continue;
    if (from >= 0) {
      for (let step = 1; step <= die; step++) {
        const cursor = from + step;
        if (cursor <= goal) path.push(cursor);
        else if (rules.home === 'clamp') break;
        else path.push(goal - (cursor - goal));
      }
      to = path.at(-1);
    }
    if (to === from) continue;
    const nodes = path.map(position => graph.routes[turn][position]);
    if (rules.blockade && nodes.some(node => node.kind === 'track' && blockedByStack(cells.get(node.number) ?? noOccupants, turn))) continue;
    const node = nodeAt(graph, turn, to);
    const cell = node.kind === 'track' ? cells.get(node.number) ?? noOccupants : noOccupants;
    const safe = rules.safe && node.kind === 'track' && graph.safe.includes(node.number);
    if (!rules.stack && node.kind !== 'home' &&
       (node.kind === 'lane' ? row.includes(to) : cell.some(entry => entry.seat === turn))) continue;
    const captured = safe || !rules.returnCapture ? [] : cell.filter(entry => entry.seat !== turn);
    const extra = (die === 6 && rules.six) || (captured.length > 0 && rules.capture) || (to === goal && rules.finish);
    moves.push({ pawn, from, to, path, node, safe, captured, extra, finish: to === goal });
  }
  return moves;
}

function next(cfg, state, extra) {
  return { ...state, turn: extra ? state.turn : (state.turn + 1) % cfg.seats,
    die: 0, draw: state.winner === null && state.rolls >= MAX_ROLLS };
}

/** Branches of an unobserved die are uniform. Both UI and verification call the reducer. */
export function roll(cfg, state, face) {
  requireGame(!terminal(state) && state.die === 0, 'wrong_phase', 'This position cannot roll.', 409);
  requireGame(whole(face, 1, 6), 'invalid_face', 'Die face must be 1–6.');
  const pending = { ...state, die: face, rolls: state.rolls + 1 };
  return legalMoves(cfg, pending).length ? pending : next(cfg, pending, face === 6 && cfg.rules.six);
}

export function advance(cfg, state, pawn) {
  requireGame(!terminal(state) && state.die !== 0, 'wrong_phase', 'Roll before moving.', 409);
  const move = legalMoves(cfg, state).find(candidate => candidate.pawn === pawn);
  requireGame(move, 'illegal_move', 'That pawn cannot move on this roll.', 409);
  return applyMove(cfg, state, move);
}

/** Internal fast path for actions obtained directly from legalMoves on this state. */
export function applyMove(cfg, state, move) {
  const pawns = state.pawns.map(row => row.slice());
  pawns[state.turn][move.pawn] = move.to;
  for (const token of move.captured) pawns[token.seat][token.pawn] = -1;
  const won = move.finish && pawns[state.turn].every(position => position === board(cfg).goal);
  return next(cfg, { ...state, pawns, winner: won ? state.turn : null }, move.extra || won);
}

export function utility(cfg, state) {
  return state.pawns.map((_, seat) => state.winner === null ? (state.draw ? 1 / cfg.seats : 0) : Number(state.winner === seat));
}
