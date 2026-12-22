# Data contracts

## Config v1

`{version, profile, seats, pieces, track, homeLength, study, rules}` is serialized in this key order. Play uses a 52-cell ring, six private steps, and two to four seats. Position `-1` is yard. `0..track-2` are shared route indices. `track-1..track+homeLength-3` are private lane indices. `track+homeLength-2` is finished. The validator rejects unsupported named-profile changes and invalid combinations before creating a room.

A state contains `turn`, `die` (0 means roll), `rolls`, `winner`, `draw`, and `pawns[seat][pawn]`. The compact positional key omits roll count and result and is used where those are tracked separately. The service and replay retain all state fields.

## HTTP v1

| Method and path | Purpose |
| --- | --- |
| `POST /api/rooms` | Create from `{config,mode,agents,puzzle?}`. Returns `id`, `active` and one-time `invites`. |
| `GET /api/rooms/:id?after=N` | Poll state, access seats, event suffix, sequence, and tip hash |
| `POST /api/rooms/:id/command` | Submit `{request,at,type,pawn?}` |
| `GET /api/rooms/:id/export` | Export prefix or completed replay |
| `GET /api/rooms/:id/compare?profile=travel` | Compare the same observed puzzle roll across pinned profiles |
| `GET /api/rooms/:id/exact` | Compute bounded exact equity in a study room |

Use JSON and the exact POST content type `application/json`. Room requests require `Authorization: Bearer <invite-token>`. The request ID is 32 lower-case hex characters. Retrying the same ID with the same sequence, role and body returns the same event. A different body with the same ID produces `request_conflict`. Responses return `{code,message}` on errors. A stale cursor is a conflict and clients should refresh. Room links use `/#room=<id>.<token>`.

## Export and seed

`{head,events,seed,result}` is the public replay. The header pins version, room ID, normalized config, study label, first turn, starter draw if applicable, and commitment. SHA-256 is computed over UTF-8 compact JSON in the emitted property order. The commitment input is `["Homeward Dice commitment v1", id, config, label, seed]`.

Each event has `seq,prev,actor,type,value,request,receipt,hash`. `type=roll` stores a face and receipt. `type=move` stores a zero-based pawn ID and null receipt. The hash input excludes `hash`; the first `prev` is the header hash. The receipt is `{index,face,block,offset}`. The HMAC key is the 32 decoded seed bytes. Its message is `Homeward Dice stream v1/<index>/<block>`. Take the first byte below `256 - 256 % sides` in byte order and report `1 + byte % sides`. A standard match uses its first draw for the starter. Study challenges author their initial position and first face. Their opening receipt uses index 0 with null block and offset. Later rolls use the server's private match seed starting at index 1.

During play the prefix has null seed and result. Prefix verification checks shape, hash continuity and legal play. A completed replay checks seed, starter, every draw and final state. The event digest is a continuity reference. Saving the commitment and event tip independently lets a player compare a later export with what they saw.
