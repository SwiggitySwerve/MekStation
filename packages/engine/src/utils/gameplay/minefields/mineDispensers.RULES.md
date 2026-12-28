# Mine dispensers

Battle armor and vehicular mine dispensers. `mineDispensers.ts` owns what is left
and the orders, `mineLaying.ts` the laying. MegaMek
`48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- Each dispenser holds two loads. A load is conventional mines of strength 10 in
  the unit's hex (`MinefieldManager.java:342-390`). They add to conventional
  mines there, up to 30 (`:119-150`).
- A unit lays one load a turn, as the first or the last step of its move, or
  without moving (`Entity.java:13390`, `MovePath.java:612`,
  `MoveStep.java:2998-3020`). After a move battle armor lays them only where it
  jumped or flew to.
- The order for the last step is given before the move and can be taken back. It
  lapses if the unit falls, is stopped on the way or can no longer act. An
  order that ends the move without one, such as a shutdown, lays them first
  (`MovePathHandler.java:3079,3317`).
- A unit that laid mines does not fire that turn, nor make a leg or swarm attack
  (`ComputeToHitIsImpossible.java:334`, `Entity.java:8122`). It may still make
  other melee attacks.
- The loads go with the trooper, the location or the slot that holds them.

Who learns of the mines (`TWGameManager.java:8659-8704`): the unit's side, and
every side with a unit that sees the hex. Nobody else, until a probe finds them
or they go off (`hiddenMinefields.ts`). The orders and the loads left are the
side's own secret as well.

Limits. MegaMek gives a side that sees the unit but not its hex a roll to notice;
here it learns nothing. Vibrabombs, inferno, active and EMP mines cannot be
loaded. A hex holds one kind of mines: over another kind the load is spent
without effect, and where the side knows of that field, or knows it is full, the
order is not offered. Strength added to a field everyone knows of is seen by
everyone. The computer lays no mines, nor does MegaMek's.
