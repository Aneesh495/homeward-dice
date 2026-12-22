# Architecture

`src/rules.mjs` validates versioned profile configuration. `src/board.mjs` builds a shared directed ring and a private route per seat. `src/engine.mjs` contains the state transitions used by browser reconstruction, room authority, fixtures and solvers.

The Node server owns live roll generation, access control, and durable ordering. Each accepted command produces one hash-linked event. The browser rebuilds state by applying those public events and uses a worker for optional analysis. Study reads only the board and revealed current die. The verifier replays from the committed setup and independently recomputes roll receipts and decisive moves.

[System diagram](diagrams/01-system.svg) · [Editable source](diagrams/01-system.dot)

| View | Rendered | Source |
| --- | --- | --- |
| Product system | [SVG](diagrams/01-system.svg) | [DOT](diagrams/01-system.dot) |
| Pawn route | [SVG](diagrams/02-route.svg) | [DOT](diagrams/02-route.dot) |
| Chance and action phases | [SVG](diagrams/03-phase.svg) | [DOT](diagrams/03-phase.dot) |
| Typed settings | [SVG](diagrams/04-config.svg) | [DOT](diagrams/04-config.dot) |
| Invite capabilities | [SVG](diagrams/05-access.svg) | [DOT](diagrams/05-access.dot) |
| Durable ordering | [SVG](diagrams/06-persist.svg) | [DOT](diagrams/06-persist.dot) |
| Receipt and reveal | [SVG](diagrams/07-reveal.svg) | [DOT](diagrams/07-reveal.dot) |
| Exact lane solve | [SVG](diagrams/08-exact.svg) | [DOT](diagrams/08-exact.dot) |
| Sampled policy study | [SVG](diagrams/09-sample.svg) | [DOT](diagrams/09-sample.dot) |
| Trace view | [SVG](diagrams/10-trace.svg) | [DOT](diagrams/10-trace.dot) |
| Paired tournament | [SVG](diagrams/11-arena.svg) | [DOT](diagrams/11-arena.dot) |
| Release evidence | [SVG](diagrams/12-delivery.svg) | [DOT](diagrams/12-delivery.dot) |

Render from repository root with `bash tools/render-diagrams.sh`.
