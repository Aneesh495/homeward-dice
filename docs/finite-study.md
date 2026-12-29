# Finite exact board-game study

The older eventual private-lane analysis also validates the two-seat position geometry and terminal labels before returning equity. For compatibility with the strategy lab, a hypothetical held face with no legal pawn produces the corresponding unrolled eventual report and no choices; the finite solver instead requires a legal pending move, because it represents actual reducer transitions.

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


## Equity-only quotient

`finiteEquityQuotient` is a second exact finite evaluator for the scalar
objective. It sorts pawn positions within each seat; identical starting
positions form an action orbit. It also rotates the two-seat abstract ring
by half its length (swapping seat-relative rows) so the acting seat is
always canonical seat zero. The pinned rules, safe cells, captures, home
entries and destination occupancy are invariant under this relabeling.
Induction on the finite dependency rank proves that pawn relabeling
preserves optimal scalar equity and seat reversal complements it.

The quotient returns every original root action's equity, not a labelled
outcome distribution. Equal-equity moves can produce different distributions
under the label-based tie rule, so the full exact solver and its detached
certificate remain separate authorities for the chosen outcome vector.

Independent comparison against the full labelled solver covers 160 small
pending/unrolled roots across five profiles, plus explicit seat and pawn
symmetries, terminal/cap controls and state-budget exhaustion. In the
specified two-piece Sprint position with all pawns at relative position
zero and five future rolls, the labelled solver expanded 22,799 states and
the quotient expanded 6,965 (69.5% fewer), pruning 1,050 duplicate action
representatives while matching the exact scalar outcome. These are measured
state counts for this fixture, not a blanket speed or arbitrary horizon claim.

## Offline command interface

From a checkout or installed package, `homeward-dice finite file.json`
reads a local object containing `config` and `state`. Use `--horizon`
(0–16), `--budget` (1–100,000) and optional `--certificate` (with
`--certificate-budget` up to 20,000), or `--quotient` for scalar equity
only, or `--quotient-certificate` for the detached scalar proof (also accepts
`--certificate-budget`). These three modes are mutually exclusive. A successful exact study exits 0; a state/node-budget unresolved
result emits its JSON status and exits 2. Invalid input exits 1.
The trusted local position file limit is 1 MB and certificate limit 32 MB.

`homeward-dice verify-finite certificate.json` accepts either the
certificate object or a complete finite report containing it; verification
selects its verifier by the proof format and returns the independently recomputed root mass, not trust
in the surrounding report. No server initialization is needed for these
commands. The offline installed-package smoke runs the fixture through
both exact modes, independently checks the detached witness and compares
scalar equity. See the README for example commands.

## Finite versus eventual: a closed-form control

For the one-step-each Refuge microgame, one die face wins, one preserves
the turn, and four pass. Starting with cutoff equity \(p_0=1/2\), the
recurrence is \(p_h=5/6-p_{h-1}/2\). Thus
\(p_h=5/9-(-1)^h/(18\cdot2^h)\), tending to the independently specified
eventual value 5/9. The horizon draw mass is \((5/6)^h\).
This fixture shows why horizon equity need not be monotonic:
one, two, three and four rolls give respectively 7/12, 13/24, 9/16 and
53/96. Tests compare this closed form and draw mass for every horizon
0–16 against both finite solvers. Do not generalize the formula or
convergence rate to arbitrary positions.

For the two-seat, two-piece, eight-track, two-home-space fixture with both
rows at relative positions [0,0], the following actual source measurements
used the same 20,000-state budget. The labelled solver returned unresolved
at horizons five and six for all three profiles; the quotient remained exact.

| Profile | h=4 labelled / quotient | h=5 quotient | h=6 quotient |
| --- | ---: | ---: | ---: |
| Refuge | 5,866 / 1,559 | 6,308 | 14,580 |
| Relay | 6,105 / 1,653 | 6,887 | 16,412 |
| Sprint | 5,299 / 1,477 | 6,965 | 14,413 |

These are deterministic expansion counts on this fixture, not universal
capacity or latency promises. The regression checks scalar agreement where
both solvers finish and explicit unresolved status otherwise; a future
optimization may improve the labelled solver's budget.

### Detached scalar quotient proof

`finiteEquityQuotient(config, state, {horizon, certificate: true})`
optionally returns a DAG of canonical turn-relative states. Each node stores
an integer equity numerator over twice its padded die-history count. A
chance edge records face, canonical successor and seat-complement bit; a
move edge records one representative (the lowest pawn index for each
starting-position orbit), successor and complement. Every original root
label remains in the scalar report.

`verifyFiniteQuotientCertificate(proof)` independently reconstructs canonical
rows from position multiplicities, replays every legal member of every
move orbit, checks the complement bit, strict dependency rank, leaf and
all-six-face recurrences, tie choice and original-seat root numerator.
It does not call the quotient solver or trust cached values. Node cap
exhaustion returns unresolved and no partial proof. This certifies the
finite scalar objective, **not** labelled win/draw distribution or
unbounded game equity.

The native tests cross-check 180 representative labelled roots across
all five profiles: 10,307 proof nodes, 11,325 edges and 7,185 original move
orbit members independently replayed. The negative controls reject wrong
orientation, missing/duplicate nodes, incomplete orbits, wrong ties,
non-canonical rows and tampered mass. This is finite synthetic board-game
evidence, not an exhaustive general-game result.

## Reproducible offline study-only package

Run `node tools/package-finite-study.mjs /existing/output/directory`.
This creates a separate source-only npm package with the pure finite
solvers, both detached verifiers, the board reducer, the deterministic
fixture, documentation, the self-contained packager and a minimal
`homeward-finite` entry point. No room, server or browser modules are
included; the entry point supports only the two local mathematical
commands. No external package dependencies are required.

Install the generated archive with `npm install --offline --omit=dev
--ignore-scripts --prefix ./study <archive.tgz>`, then invoke
`./study/node_modules/.bin/homeward-finite finite <fixture.json>
--horizon 2 --quotient-certificate` and replay the report with
`homeward-finite verify-finite`. It also accepts the original labelled
certificate mode.

The standard suite verifies every manifest byte count and SHA-256,
byte-identical repeat packaging in the pinned Node/npm toolchain,
offline installation, a byte-identical rebuild from the relocated
installed source, agreement between both exact proof formats, rejection
of a tampered complement bit, and rejection of unrelated commands.
The archive is an independent mathematical study distribution, not
evidence of a new public release or of arbitrary full-game solution.

### Measured detached proof envelope

For the same two-pawn [0,0] microgame fixture used above, six future
rolls, 20,000 expansion budget and 20,000 certificate-node limit, the
scalar solver emitted the following actual independently replayed DAGs:

| Profile | Expanded states | Proof nodes | Representative edges | Original move orbit members | Compact JSON bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Refuge | 14,580 | 16,254 | 32,127 | 19,787 | 5,568,986 |
| Relay | 16,412 | 18,541 | 35,061 | 20,239 | 6,270,687 |
| Sprint | 14,413 | 15,857 | 34,248 | 24,312 | 5,668,175 |

These proof sizes include cutoff and terminal leaves, not just expanded
states. All three fit the existing 32 MB verifier input limit. Repeating
each study with its measured node count as the exact node budget succeeds;
one fewer node returns unresolved with no scalar value or partial proof.
Native tests exercise these distinct limits and detached recurrence replay
on all three fixtures. This is a bounded measured envelope, not a claim
about arbitrary seeds, full games, or larger horizons.
