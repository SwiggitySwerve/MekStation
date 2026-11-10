# R11a part 1: replay fidelity reader preparation

Recorded at 2026-11-10T12:02:50Z (`date -u`). Local branch:
`fix/d8-r11a-reader-preparation`, based on
`3e96c2283549ec025290382283b15b22c52c37bc`. This implements the approved
reader-preparation split. Writer activation remains a separate change.

## Behavior and boundaries

`src/types/gameplay/ReplayFidelityVersion.ts` owns the read-only version
contract: absent means 1, explicit values must be positive safe integers,
the preparation reader supports through 2, and unsupported versions produce
`ReplayFidelityVersionError` with code `reload-required`. Version 2 is a
producer-rules number without an exactness guarantee. Published numbers never
gain rules after shipping; C-1c 2b will introduce its rule at 3, keyed on the
log version >= 3. This change adds no projector, historical exactness claim,
rule registry for unshipped releases, writer constant or stamp.

SessionJoin advertises the reader maximum. Absence means reader 1. The
socket validator checks the field and forwards it through the host facade.
Authenticated sockets remain outside live fan-out until membership and seed
compatibility pass. A pending join has the existing heartbeat timeout as its
deadline; successful joins switch to the ordinary host heartbeat.

For an incompatible active match the tested wire sequence is exactly:

```text
LobbyUpdated(active, real stored seats and host, viewer-authorized)
Error(PROTOCOL_VIOLATION, "reload-required: Reload this tab to join this match.")
Close(PROTOCOL_VIOLATION, "reload-required: Reload this tab to join this match.")
socket close and detach
```

Authentication and membership precede compatibility disclosure. The retained
seed is checked even for a tail resume. There is no GameCreated, Event,
ReplayStart, ReplayChunk or ReplayEnd before refusal. A lobby refusal keeps
the real lobby status; it never fabricates an active match. The normal and
refusal paths share the existing publication-guarded lobby baseline builder.

The client checks creation versions on ingress, before listeners, receipts,
cursors or readiness, including live events queued during replay. It closes
and cancels reconnects on refusal and ignores subsequently queued frames.
The hook exposes terminal reload-required; lobby and spectator pages share
a Reload action using the Pages Router reload method. Replay Library and
cold recovery distinguish unsupported versions from corrupt history.

## Accepted limitation

Old pre-preparation lobby tabs may already have received GameCreated/GameStarted
before launch. Deploying this preparation does not update their JavaScript or
guarantee a visible reload reason. They must refresh or be retired before the
separately approved writer rollout; this change does not claim to refresh
them automatically.

The OpenSpec change `prepare-replay-fidelity-readers` records the same
limitation. No new frozen-client/browser result or deployment retirement
mechanism is claimed here.

## Evidence

- Final focused Jest: **18 suites, 316 tests passed**, with `--maxWorkers=2`.
  Includes client, serialized socket binder plus real host, hook/pages,
  schema/gate/recovery, GameEngine, interactive determinism/recovery golden
  witnesses, runner replay scope/determinism and command digest locks.
- Socket tests exercise JSON frames through the production binder and real
  host/store/publication guard. Their transport is an EventEmitter socket
  stand-in; no TCP/WebSocket listener, app server or browser was started.
- Red tests preceded implementation. Additional red tests reproduced the
  missing Reload callback and the pre-join live-fan-out race.
- All six required mutants were killed by behavioral assertions and restored
  byte-for-byte: absent fallback, capability forwarding, baseline/Error order,
  host preflight, named reload status and reader maximum enforcement.
- Both production creation sources and `GameEngine.test.ts` are unchanged.
  The seed-42 event lock remains
  `2e6518e7722bb8fedc5212f0a83b0b67f4568ab56326e54266cc2d94608c0de1`;
  seed-12345 remains
  `b0d824117f9c7cdff7f78ff4a1d9aa54d1a6139a5557a85b7bb31f55c3f9399a`.
  Unit and command digest locks also passed without changing literals.
- The historical encounter recording remains **58,703 bytes**, SHA-256
  `4366ce6cb897f79ea9f75e9b88a48f21db16864e56c58cbe790d7fa72c6833a9`.
- The GameCreated parser identity gains `.replay-fidelity-1` because its
  accepted payload shape changes. No stored digest lock is re-pinned.

## Verification limitation

`npm run typecheck` reports three TS2322 errors in the unchanged
`src/__tests__/service/printing/RecordSheetService.test-helpers.ts`, at
285, 303 and 324, involving `document.createElement` and `WebViewElement`.
A base-tree control under the same installed dependencies produces exactly
the same diagnostics; the final tree adds none. The scripts TypeScript
project passes separately. Full typecheck is therefore not green and remains
a coordinator readiness blocker; no printing code or compiler configuration
was changed to hide it.

Dependencies were linked from the existing separate
`MekStation-wt/root-installed-engine-sync-20261029/node_modules` installation.
No install, build, directory-wide Jest, app server, browser, fixture mint,
push or merge was performed. Git's configured `.husky/_/pre-commit` entrypoint
is absent in this worktree; manual checks are the recorded proof, not a claim
that a hook ran. No Git configuration or hook bypass was used.

Full commands, red/green receipts, mutant failures, final local commit and
remaining blocker are recorded in the coordinator report
`R11a-PART1-IMPLEMENTATION.md` in the assigned d8-fidelity scratch folder.
