# Homeward Dice

A Ludo table and strategy lab. Play locally, invite two to four players to a private room, or add bots. In study mode you can hold a roll fixed, compare rules, and see how the choice of pawn changes simulated equity.

## Play

The browser-local build runs the original Ludo engine, bots, study worker and version-one replay receipts entirely in a tab. Build it with `node tools/build-pages.mjs`, then serve `build/pages` over HTTP. Private rooms and disk-backed persistence remain available only in the local Node server. Closing the browser-local tab clears the table.


Install Node.js 24. From a checkout, run `node src/cli.mjs serve` and open the printed address. The game runs on your machine without a network connection or dependency install.

From the [GitHub Release](https://github.com/Aneesh495/homeward-dice/releases), download the package and run:

```sh
npm install --offline --omit=dev --prefix ./homeward ./homeward-dice-0.1.0-preview.4.tgz
./homeward/node_modules/.bin/homeward-dice serve
```

Choose local pass-and-play or a private room. The creator can copy separate seat and spectator links. To use room links from other devices, run the server on a host reachable from those devices and open it using that address. The server binds to loopback by default. See [operating a table](docs/operations.md) for storage, sharing, and recovery.

Roll, choose a pawn by its number, and use the timeline to step back through positions. With a keyboard, Tab to **Roll die** or a pawn and press Enter. **Fairness** shows the commitment, latest receipt, event chain, and seed reveal after the match. Download the replay for an independent check.

## Study

Open **Take, shelter, or finish?**, roll the authored four, then select **Study** and **Compare pinned profiles**. Pawn 2 captures in Travel and shares a protected space in Refuge. Pawn 3 finishes in both. Play it and scrub back one event to trace what changed.

**One step each** gives Coral a first-turn equity of **5/9** under Refuge. Both pawns are one step from finishing. A six preserves the turn and a roll of two through five hands it over. The exact solver eliminates those miss cycles with fractions. Wider positions use a seeded simulation with explicit opponent policy and horizon. Its equity assigns unresolved games by distance to home and reports completed-win share separately.

| Command | What it does |
| --- | --- |
| `node src/cli.mjs demo` | Compare the same roll across Travel and Refuge, solve the exact microgame, and execute a move |
| `node src/cli.mjs replay fixtures/2-seat.json` | Verify a full match, including the seed and every accepted action |
| `npm run bootstrap` | Check the pinned Node version and install the acceptance-only browser driver |
| `npm test` | Test engine, solver, request authorization, persistence, and room play |
| `npm run acceptance -- .evidence` | Capture the full rules, exact, tournament, room, and browser campaign |
| `npm run verify -- .evidence` | Recompute deterministic results, audit replays, and reject modified evidence |
| `npm run release -- /existing/output/directory` | Package the tracked product, ready for a fresh install check |

The campaign requires a clean tracked checkout and Chrome or Chromium. Set `HOMEWARD_CHROME` for a custom browser path.

For an offline exact bounded study of any supported two-seat profile, run:

```sh
node src/cli.mjs finite fixtures/finite-study.json --horizon 2 --certificate > finite-proof.json
node src/cli.mjs verify-finite finite-proof.json
node src/cli.mjs finite fixtures/finite-study.json --horizon 2 --quotient
node src/cli.mjs finite fixtures/finite-study.json --horizon 2 --quotient-certificate > quotient-proof.json
node src/cli.mjs verify-finite quotient-proof.json
```

The proof checker replays every legal branch independently. The separate
equity-only quotient uses board symmetries; it does not infer a labelled
outcome distribution. See [finite exact study](docs/finite-study.md) for
horizon semantics, resource bounds, and evidence. A budget-limited study
returns an explicit unresolved status, not partial probabilities.

## Design

- [Rules and edition differences](docs/rules.md)
- [Architecture and diagrams](docs/architecture.md)
- [Data contracts](docs/contracts.md)
- [Operations and recovery](docs/operations.md)
- [Acceptance results and limitations](docs/acceptance.md)
- [Decision records](docs/decisions.md)
- [Walkthroughs](docs/walkthroughs)

Homeward Dice is unrelated to any physical-game publisher. Its closest sibling projects exercise different decisions. [Deedline](https://github.com/Aneesh495/deedline/blob/47aba1d89e03ddeadf3f98fb410169cb74c098ef/README.md) trades property, [Hex Harbor](https://github.com/Aneesh495/hexharbor/blob/20df3086be5042d62041d401f6e0808b0b04ed86/README.md) routes cargo and negotiates with other players, and [Linebound](https://github.com/Aneesh495/linebound/blob/495df719fa3ebdd2da7f370c868f58c35c009eba/README.md) verifies deterministic board tactics.

The offline mathematical study can also be packaged independently with
`node tools/package-finite-study.mjs /existing/output/directory`.
Its `homeward-finite` executable has no server or browser modules and
replays both finite proof formats without registry access.
