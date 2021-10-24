# Operating a table

Use Node.js 24. `node src/cli.mjs serve --data ./table-data` keeps rooms on disk. Open the printed URL. Offline play uses HTTP over the local loopback interface to keep dice generation and unrevealed seed out of browser state. Browser-only hosting has no room authority.

For private play across devices, run `node src/cli.mjs serve --host 0.0.0.0 --data ./table-data`. On a trusted LAN, open the machine's reachable address in the creator's browser before copying invites. To run across the internet, place the app behind HTTPS and restrict table creation at the proxy. Preserve the public host for same-origin browser requests. Share the spectator and seat links privately. Whoever holds a seat link can submit that seat's moves. Save links before closing the creation tab.

## Recovery

- Use a dedicated local data directory and one server process. Stop with Ctrl-C or SIGTERM to release `.writer.lock`.
- After an unclean exit, check the PID in `.writer.lock` and verify no writer is using the data directory. Preserve a filesystem copy, remove the stale lock, and restart. Do not clear a lock held by another running service.
- Restart replays the journal from metadata. A non-newline tail is truncated to the last completed line. A bad complete record makes that room unavailable and leaves the records on disk for inspection.
- An in-progress write error pauses the room. Keep the journal and metadata, restore disk space or permissions, and use the restart procedure.
- A browser reload keeps the invite in the URL. For duplicate requests, resend the original ID, sequence and body. For a stale turn, request the current cursor before choosing another action.
- A 24-room cap applies to a directory. When changing tables at capacity, stop the server and archive retired room directories before making a new table. Metadata includes unopened seeds. Protect backups with the same filesystem permissions as live data.

## Limits

The service accepts JSON bodies up to 8,192 bytes and at most 48 open connections. Each journal is bounded by at most 5,000 rolls, one move per roll, and a 6 MB recovery read limit. Bots run one decision at a time per table. Play and browser workers do not require a database. In-progress commitments assume an honest room operator and do not stop a host from abandoning a match.
