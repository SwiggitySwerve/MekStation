## Why

Readers accept producer-rules version 2 since `prepare-replay-fidelity-readers` (#3549), and stored-log routes refuse a log above the requester's reader maximum since #3599. New histories can now be stamped 2 without changing gameplay or rewriting retained histories.

## What Changes

- Stamp new GameCreated payloads with writer 2 through the shared lifecycle factory, the independent SimulationRunner builder and the runtime demo builder.
- Preserve absent and explicit stamps through import, storage, recovery, adoption and the live mirror.
- Freeze published releases and enforce append-only rule introduction; C-1c 2b is a future writer-3 witness only.
- Re-pin only the event locks whose exact prior encoder bytes and hashes return after deleting only the creation stamp.
- The stored-log gate refuses a stamp above the requester's maximum whatever malformed stamps surround it, and every stored-log GET sends the shared reader-maximum constant.

## Impact

Affected capability: game-state-management. No gameplay semantics, RNG consumption, schema identity, projector or migration change. Reader maximum stays independently 2.

Mixed versions: a pre-#3549 tab or peer cannot fold a version-2 history. Stored-log routes refuse it with the reload reason, P2P launch stays disabled, and multiplayer join refuses an absent capability before any seed. The next release's notes must tell co-op peers and replay viewers to run the same version.
