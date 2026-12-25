# Tasers and Electric Discharge armor

Source: MegaMek 48fcb2f64, `MekTaserHandler.java`, `BATaserHandler.java`, `TWGameManager.java:13292-13370`, `Entity.java:8236-8260`, `HeatResolver.java:129`, `:309-317`, `:665-674`, `ComputeToHitIsImpossible.java:493-500`, `:1301-1317`. The numbers are in `tasers.ts`.

What differs from MegaMek, or is easy to take for a mistake:

- **Discharge armor against a squad takes one of the target's troopers.** MegaMek calls `criticalEntity(ae, …)` there (`TWGameManager.java:13310`), so the attacking ProtoMech takes the blow, while its report names the target.
- **Discharge armor is always charged.** `ProtoMek.setEDPCharged` is called only inside `ProtoMek.java`, so nothing in MegaMek ever runs it down or asks a player to charge it.
- A new shock replaces an older one of its kind, even one that would last longer.
- Turns count down when a turn begins, so the turn of the hit is the first of them.
- The computer's worth of a shock (`shockWorth`) is MekStation's own.
