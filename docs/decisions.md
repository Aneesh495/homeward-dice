# Architecture decision records

## 01. Pin a one-die edition adaptation

The physical travel rules describe two dice in detail and name a one-die option. Pin the one-die launch face and document specific digital choices in a matrix. Two-die combinations and split turns would require a second action contract with capacity to select an ordered pair of targets.

## 02. Model local progress over a shared graph

Store each pawn's route index. The graph maps it to an owned yard, a shared track node, or a private home node. This makes distance and serialization cheap while preserving capture and occupancy across differently rotated routes. Coordinates belong to the browser and never determine legality.

## 03. Fix chance at the accepted roll boundary

Roll commands contain a request ID and expected sequence. The server supplies the face and either exposes legal moves or resolves a pass in the same event. A move event records only the pawn choice. All clients and the verifier derive the route and victim set from the reducer.

## 04. Use first finisher and a declared draw ceiling

Stop on the first seat that gets all pawns home. This keeps utility consistent with the edition objective and avoids ranking opponents who have not finished. Cap live games at 5,000 rolls to bound storage and allow a seed reveal even under deliberately slow strategies.

## 05. Share one deterministic stream within a room

Generate a random 256-bit seed. Use a SHA-256 commitment and indexed HMAC-SHA-256 blocks with byte rejection to eliminate modulo bias. The setup draw and roll draws have contiguous indices in normal play. A puzzle substitutes its documented opening face at index zero and uses a private stream for the rest of the game. Reveal after the result. The server remains trusted to choose a seed honestly and continue accepting commands.

## 06. Issue separate role capabilities

Use an unguessable bearer credential per human seat, with a read-only spectator credential. Local mode grants the shared table all human seats. Put credentials in URL fragments so joining does not put the key in the request path. Persist the digest of each token and issue links only at creation.

## 07. Keep one durable writer

An exclusive lock guards each data directory. Serialize synchronous append, fsync, and in-memory apply in that order. A torn final line can be truncated at restart, whereas invalid complete records cause that room to be held for recovery. A repeated request can return its previous result after a restart.

## 08. Solve the monotone lane subgame with fractions

On exact or clamp entry, every choice in a private lane either advances or is skipped. Scoring a state requires dynamic programming on decreasing total distance, with two equations for the turn-preserving and passing misses at equal distance. Exact values remain rational and include optimal choices for each of two seats.

## 09. Report sampled policy and horizon

Sample full-state futures using an independent deterministic simulation seed and a declared simulated opponent policy. Keep the utility vector so three and four players can see who benefits. Record win, draw, horizon, and repeated-position cutoffs. Distance breaks horizon cases, so their contribution is explicitly equity rather than a completed win.

## 10. Execute study in a browser worker

The worker needs only the current public position. Terminate it when the inspected frame changes to keep old results out of a newer board. Analysis controls are available only when the room is created with study enabled, and the online seed stays on the server during ordinary matches.

## 11. Evaluate policies with paired seeds

Both legs of a pair use the same indexed synthetic die sequence and opening seat. Exchange policies between seats to reduce starting-position bias. Record outcomes and losses by variant and baseline, with no strength claim outside the tested opponent, rules and die model.

## 12. Publish checked package bytes

Build with the pinned source and toolchain, install the package in a clean temporary directory, and check runnable entry points with dependency resolution offline. Keep the package, the evidence, and hashes together on a tagged GitHub prerelease until all stable gates close.
