# Verify the exact opening equity

Open One step each and select Study and Analyze. Both seats need one. On the current seat's roll, one wins, six preserves the turn, and two through five switch turns. Let \(A\) be Coral's equity on Coral's turn and \(B\) its equity on Mint's turn.

```text
6A = 1 + A + 4B
6B =     B + 4A
 A = 5/9
```

The [exact solver](../../src/exact.mjs) carries those equations through positions with multiple moving pawns using rational arithmetic. The [verification oracle](../../tools/oracle.mjs) independently tightens lower and upper bounds. Open the crossroad challenge to see how [sampling](../../src/bots.mjs) reports completed wins separately from finite-horizon equity.
