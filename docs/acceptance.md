# Acceptance

Run `npm run acceptance -- .evidence` and `npm run verify -- .evidence` from the same clean commit. The release contains the captured records and their manifest. Production play requires Node 24. The campaign pins the exact patch release in `.node-version` and records the actual browser engines, OS and architecture. The loopback suites block network requests outside the room service.

| Gate | Campaign |
| --- | --- |
| G01 | Independent reachability on a 12-cell, two-pawn board across five profiles. Every reachable roll phase checks all six faces, moves, transitions and terminal outcomes. Edition tests and two- and four-player rotations cover named rule differences. |
| G02 | Seed commitment, starter, rejection sampling, move legality, spectator and wrong seat denials, stale commands, idempotent retries, and reconnect after a torn write. Five rehashed replay mutations are rejected. |
| G03 | Rational DP versus independent Bellman interval iteration on ten two-player positions. The exact root at equal one-step distance is 5/9. Larger positions use policy-conditioned sampling and report unresolved trials. |
| G04 | 5,000 paired seeds, ten strata, 10,000 complete normal-board two-player games. Each stratum swaps seats under the same indexed synthetic dice and starter. |
| G05 | Eighteen loopback HTTP matches cover 2–4 seats, local/private access, all-human, mixed and all-bot seating, and study enabled/disabled. Chrome, Firefox and WebKit exercise the three puzzles, custom-rule validation, keyboard and narrow layouts, replay, comparison, and a complete private match. A separately enabled probe checks macOS-to-Linux play over a temporary HTTPS origin. |
| G06 | Three authored study positions, three full seeded 2–4 seat fixture replays, explicit rules matrix, and an offline package install check. |

The authoritative gate values live in the published evidence, including exact source identity, recorded browser workflows, per-seed outcomes and semantic controls. One pre-release room run recorded a legitimate bonus-roll finish before every human seat had played (one of three seats acted). The matrix now retains these short matches and retries with an independent room seed, with a hard retry budget and a requirement to exercise every human seat in the accepted match. The initial browser check raced table opening before focusing the roll button. The harness now waits for the roll control to become visible before sending Enter.

## Tournament methodology and losses

The brief cites UCT as planning background. The preview uses fixed-budget policy rollouts and has no UCT search tree. [Kocsis and Szepesvári, ECML 2006](https://doi.org/10.1007/11871842_29)

The candidate uses immediate position, capture, safety and exposure heuristics. Greedy picks immediate progress with finish and capture bonuses. The fixed-budget rollout baseline uses three common-seeded trials per candidate action with a 24-transition horizon and greedy continuations. The campaign records actual wins and losses, not merely the horizon scores used inside the rollout bot. Dice generated inside bots and tournaments use a seeded simulation generator independent of live receipts.

| Profile | Equity vs greedy | Losses | Equity vs rollout | Losses |
| --- | ---: | ---: | ---: | ---: |
| Travel | 52.1% | 479 | 43.6% | 564 |
| Refuge | 82.5% | 175 | 74.3% | 257 |
| Blockade | 79.6% | 204 | 76.4% | 236 |
| Relay | 56.9% | 431 | 47.8% | 522 |
| Sprint | 91.3% | 87 | 81.0% | 190 |

Each cell uses 1,000 observed legs. Paired standard errors and raw per-leg counts are in `arena.json`. Results are about these policies and variants. The campaign makes no speed claim. The evidence records elapsed time, maximum process RSS and architecture as operating measurements. The exact method ignores the live draw cap and applies only to the two-seat, at-most-14-step, exact/clamp private-lane slice. Multi-seat study uses sampled equity and does not solve an equilibrium.

## Browser and internet reproduction

`npm run acceptance` defaults to system Chrome. To reproduce the three-engine gate, install the pinned Playwright Firefox and WebKit builds with `node node_modules/playwright-core/cli.js install firefox webkit` and set `HOMEWARD_BROWSERS=chromium,firefox,webkit`. The Linux workflow installs its host dependencies. WebKit here means the Playwright build rather than the shipping Safari app. [Playwright browser builds](https://playwright.dev/docs/browsers)

The optional HTTPS probe starts the tagged server and one client on macOS. A Linux runner joins the other seat and a spectator session in Chrome. The probe forwards only static application assets and the disposable room's match routes. It uses an authenticated bootstrap to issue the remote invites, then checks a reload, spectator denial, end-of-game seed reveal, and the browser's downloaded replay. The packed `network.json` binds both seat transcripts to the source SHA and is independently checked with the rest of the campaign. The gateway and Quick Tunnel stop after the test. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)

## Open coverage

Study challenges pin only their opening roll. The rest of each challenge uses a private seed. The physical rule sheet does not define the full single-die adaptation, so Travel includes documented digital decisions. The shipping Safari app, mobile hardware and production internet hosting remain outside the exercised matrix. The master brief's flagship source and history thresholds remain open. Publish as a prerelease while those gates are open.
