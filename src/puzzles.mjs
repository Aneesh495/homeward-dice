import { config } from './rules.mjs';

export const puzzles = Object.freeze({
  crossroads: Object.freeze({
    id: 'crossroads', title: 'Take, shelter, or finish?',
    lesson: 'With a four, pawn 1 captures on the open track. Pawn 2 captures in Travel and shares a protected square in Refuge. Pawn 3 finishes in both. Compare the board positions and then apply your choice.',
    openingFace: 4,
    allowed: ['travel', 'refuge'],
    state: { turn: 0, die: 0, rolls: 0, winner: null, draw: false, pawns: [[12, 4, 52, 56], [34, 42, 53, 55]] },
    setup: { seats: 2, pieces: 4 }
  }),
  waiting: Object.freeze({
    id: 'waiting', title: 'One step each',
    lesson: 'Each seat needs a one. Sixes keep the turn without making progress. On a miss from two to five the turn changes. Compare the exact starting equity with the finite-horizon sampling result.',
    openingFace: 3,
    allowed: ['refuge'],
    state: { turn: 0, die: 0, rolls: 0, winner: null, draw: false, pawns: [[55], [55]] },
    setup: { seats: 2, pieces: 1 }
  }),
  lane: Object.freeze({
    id: 'lane', title: 'Bring both home',
    lesson: 'A two can take the lead pawn home or bring the trailing pawn two steps closer. Both choices keep the bonus in Relay only when a pawn finishes.',
    openingFace: 2,
    allowed: ['relay'],
    state: { turn: 0, die: 0, rolls: 0, winner: null, draw: false, pawns: [[54, 51], [56, 51]] },
    setup: { seats: 2, pieces: 2 }
  })
});

export function puzzleConfig(puzzle, profile = puzzle.allowed[0]) {
  return config({ version: 1, profile, ...puzzle.setup, study: true });
}
