## Why

Strict replay readers cannot safely consume a newer producer-rules version. Prepare readers before separately activating writer version 2 so incompatible history produces a visible reload request.

## What Changes

- Add a read-only absent-to-1 version accessor and reader maximum 2.
- Advertise and validate an optional SessionJoin reader maximum; absent means 1.
- Authorize membership before compatibility checks. For incompatible active joins send the real viewer-authorized lobby baseline, Error, Close, then detach before any replay.
- Expose terminal reload-required in transport, hooks, lobby and spectator pages with a shared Reload action.
- Preserve all producer output and engine locks; no producer writes 2 in this change.

## Impact

Affected capability: game-state-management. Replay schema, recovery, library and multiplayer readers change. No gameplay semantics, migrations, projector or writer changes.

Accepted limitation: old pre-preparation lobby tabs may already have received GameCreated/GameStarted before launch. Deploying this preparation does not update their JavaScript or guarantee a visible reload reason. They must refresh or be retired before the separately approved writer rollout; this change does not claim to refresh them automatically.
