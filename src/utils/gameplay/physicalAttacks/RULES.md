# Physical hit sides

The interactive session and simulation use the same location rules. References
below use MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

For a charge, determine the target's side from the attacker's position and
the target's facing (`ChargeAttackAction.java:361–381`). For return damage,
`chargeAttackerHitArc` uses the target's position and the charger's facing
before displacement (`TWGameManager.java:16140–16149`). Use the selected
table for both and roll each cluster separately. Two units facing north,
with the attacker one hex south, take rear hits on the target and front hits
on the attacker.

`resolveKickHitFromRoll` owns kick locations. Quad front legs use arm slots
(`QuadMek.java:555–579`). Each row gives the struck quad's side.

| Side | d6 1–3 | d6 4–6 |
| --- | --- | --- |
| Front | Left front | Right front |
| Rear | Left rear | Right rear |
| Left | Left rear | Left front |
| Right | Right front | Right rear |

Death from Above return damage always uses front kicks on the attacker
(`TWGameManager.java:17199–17205`).

Two existing side-kick differences remain. Bipeds use the front/rear split
on every side, while `Mek.java:2990–3012` always hits the near leg from a
side. Correcting that changes the turn 20 kick in seeded game 12345. Tripods
use one die with a side adjustment. `TripodMek.java:670–718` rolls a second
die for the adjusted side result.
