# Homeward Dice 0.1.0 Preview 2

Play the source-derived Travel profile, four house variants, or a validated custom table. Supports local pass-and-play, private rooms, spectator invites, and optional bots. Use the timeline to trace captures and the study panel to compare moves, inspect exact two-seat lane odds, or estimate policy-dependent multiplayer equity.

Install the attached package and start the game:

```sh
npm install --offline --omit=dev --prefix ./homeward ./homeward-dice-0.1.0-preview.2.tgz
./homeward/node_modules/.bin/homeward-dice serve
```

The evidence archive contains independent rules enumeration, ten exact comparisons, 5,000 paired bot seeds, complete room replays, Chrome evidence, and semantic negative controls. Check the published bytes with `shasum -a 256 -c SHA256SUMS`. See `install-check.txt` for the clean hosted install result.

This is a prerelease. The flagship source and history targets remain open. Browser evidence covers Chrome, and private room completion was exercised through separate clients on the loopback service. Travel is a documented one-die adaptation of the physical rules. The solver is exact for bounded two-seat lane positions and estimates outside that slice.
