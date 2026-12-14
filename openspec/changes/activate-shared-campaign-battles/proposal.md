## Why

A battle must keep the rules, assigned designs and starting condition its participants reviewed. A shared campaign also needs an authenticated GM, a way for players to review the saved settings and a safe way to resume after a failed launch. Older campaigns and recordings may have no trustworthy description of the rules that produced them.

## What changes

- Authorize shared rule edits at commit and publish the saved choices to participants. Require review before launch and preserve accepted requests on retry.
- Use the recorded opening across supported game modes, reconnect, recovery and replay. Preserve historical bytes and refuse to guess a calculation when the producer is ambiguous.
- Compare design versions and linked records across storage systems. Exercise backup, conversion, reconciliation, interruption, retry and restore on isolated copies.
- Coordinate creation and reader compatibility. Keep existing campaigns awaiting a GM choice when their prior rules differ or cannot be identified.

## Impact

This builds on the solo operations, campaign authority, construction identity, combat journal and replay reader changes. The campaign and combat journals retain their own transactions. This work does not enable a disabled game mode, replace player data in place or regenerate committed history.
