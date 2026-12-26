# Finite exact board-game study

The existing eventual private-lane solver removes miss cycles analytically.
It deliberately ignores the game draw cap. The separate
`finiteStudy(config, state, { horizon, budget })` in `src/finite-exact.mjs`
instead solves a bounded future-roll objective for two seats. It accepts
structurally valid positions including shared-ring, yard, and private-lane
pawns in any of the pinned profiles, within the stated state budget. It
does not certify that a supplied position has a reachable history.

## Exact recurrence

For remaining roll horizon (h), represent each outcome by a nonnegative
integer count out of (6^h) equally likely padded die histories. At a chance
node, sum the six child vectors at (h-1). At an observed die, compare all
legal pawn actions at the same (h): maximize the Coral equity (twice the
first-seat win mass plus both draw masses) on seat zero's turn and minimize
on seat one's turn. On equal equity choose the lowest pawn index. The report
retains all equally optimal root actions and gives the returned distribution
for each root alternative. Terminal histories fill their remaining mass
without further actual die rolls.

The four disjoint outcomes are seat-zero win, seat-one win, match draw
(existing reducer cap), and horizon draw (position still nonterminal when
no future roll is allowed). Both draw outcomes contribute one-half to each
seat's finite objective. A currently observed die is resolved even when the
future-roll horizon is zero; at the match cap the reducer still permits the
last legal move to win before converting a nonwinning state to a draw.

The key includes the remaining horizon, actual roll count, seat, observed
die and ordered pawn positions. Terminal outcomes are handled before memo
lookup. Every chance edge decreases the horizon and every move returns to
a chance/terminal phase, so the finite dependency graph cannot contain a
cycle. No fixed-point approximation or sampling is used. Reported fraction
numerators/denominators are exact; the decimal probability is display-only.

## Bounds and verification

Horizon is 0–16 future rolls and budget is 1–100,000 expanded nonterminal
states. Exhaustion returns `status: "unresolved"` with counters, never
partial equity or choices. For wider positions, the budget may be reached
well before the maximum horizon. This is not a solution of the unbounded
game or an actual betting model.

The independent test reducer encodes the tiny board directly, not via the
production board or move reducer. It compares 2,160 chance transitions and
360 complete small, nonmemoized game trees across five profiles; further
tests check multi-pawn choices and tie behavior, cutoff versus match cap,
and budget failure. Run `node --test test/finite-exact.test.mjs`.
## Detached finite witness

Pass `certificate: true` to `finiteStudy` to include every reached state,
every die or legal pawn branch, integer outcome vector and selected move
as a versioned JSON certificate. Generated certificates have deterministic
ordering and canonical root fields. `certificateBudget` bounds total
witness nodes (1–20,000), distinct from the nonterminal expansion budget.
If either bound is exhausted, the result contains no partial witness.

`verifyFiniteCertificate(certificate)` in `src/finite-certificate.mjs` never
calls the solver. It reconstructs each state identity, replays the real
game reducer for every declared legal transition, checks strict decreasing
dependency rank, exact leaf masses, conservation, uniform chance sums,
optimal move and tie-breaking, and complete reachability from the root.
It returns checked counts and root denominator. This is an independently
checked mathematical certificate for the stated finite objective, not an
authenticated replay or a claim of an infinite-horizon solution.

The new tests intentionally change a leaf mass, omit a die branch, replace
a child, duplicate or append an unreachable node, change a tied policy
choice and reduce the budget. The verifier must reject each. A standalone
offline command interface and package acceptance are subsequent milestones.
