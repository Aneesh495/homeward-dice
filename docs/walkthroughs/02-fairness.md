# Audit a private game

1. Create a private table and save the commitment on the Fairness tab. The setup draw selects the first seat. See [header and receipt creation](../../src/audit.mjs).
2. Open the spectator link in a second context. It can see each roll and cannot send a seat command. The [room store](../../src/rooms.mjs) checks the credential and expected event cursor before it writes any event.
3. Download the replay after the winner is shown. Run `node src/cli.mjs replay downloaded.json` and compare the verified commitment and chain tip.
4. The acceptance suite [rebuilds event hashes after changing a die, move, actor, starter and result](../../tools/room-gates.mjs). The separate legal and draw checks detect the changes.
