# From a roll to a move

1. Start Travel and roll. The `roll` reducer in [engine.mjs](../../src/engine.mjs) accepts the face only at a chance state.
2. A six can launch a pawn. Focus that pawn to trace the route and select it. `legalMoves` maps each traversed route index to a shared or private node.
3. A capture sends each victim back to its yard. The `applyMove` phase works on a new pawn matrix. A bonus keeps the same seat.
4. Click the previous event in the browser. [app.mjs](../../web/app.mjs) reconstructs the start of the move using the reducer and shows the route from [view.mjs](../../web/view.mjs).
