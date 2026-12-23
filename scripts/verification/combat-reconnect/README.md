# Combat reconnect design models

These four optional design models grew out of the TLA-ts audit of 18 December 2026 (`git show 718d1917c:docs/audits/2026-12-18-tla-ts.md`). Run them offline to compare possible reconnect and publication policies. The application, Jest and CI do not load the checker.

| Model                                   | Question                                                                                                                                                                                         | Specs                                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `models/generation.tla.ts.txt`          | After a rewind, does rejoin drop an order from the old history and keep a retry issued after the visible replacement? The client compares applied and server generation.                         | [GM combat interventions](../../../openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/specs/gm-combat-interventions/spec.md) |
| `models/settlement.tla.ts.txt`          | On unchanged history, does a pending order eventually settle after a lost write, a lost reply or a receipt filtered by fog?                                                                      | [Multiplayer server](../../../openspec/specs/multiplayer-server/spec.md), Combat Command Retry Is Idempotent                          |
| `models/committed-retry.tla.ts.txt`     | On a live connection, after an order commits to the store while the mirror is down, do the live host and that order both catch up once the mirror returns, without exposing the unmirrored tail? | [Multiplayer server](../../../openspec/specs/multiplayer-server/spec.md)                                                              |
| `models/rebuilt-publication.tla.ts.txt` | When the host has rebuilt a committed batch after a state mismatch, can the next order proceed safely?                                                                                           | [Multiplayer server](../../../openspec/specs/multiplayer-server/spec.md)                                                              |

## Cases

`cases.mjs` builds twenty-three variants in memory. Each mutation must match its source fragment exactly once. Six variants satisfy the specified checks and seventeen produce intentional counterexamples. Step counts exclude the initial state. Counts and traces use `tla@0.0.22` with one worker.

| Case                             | Design under test                            | Expected                                                   |
| -------------------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| `generation`                     | Reset on rejoin only when generations differ | Passes, 22 states                                          |
| `generation-never-reset`         | Never reset on rejoin                        | `mirrorIsCurrent` fails in four steps with no order issued |
| `generation-keep-stale`          | Update the mirror but keep the old order     | `noStaleRetry` fails in five steps                         |
| `generation-always-reset`        | Reset on every rejoin after a rewind         | `keepCurrentOrder` fails in five steps                     |
| `settlement-unpublished`         | Resume only unpublished events               | `settles` fails on a lasso                                 |
| `settlement-unpublished-visible` | Same, with visible receipts only             | `settles` fails on a lost reply                            |
| `settlement-stamp`               | Settle on a visible replayed stamp           | `settles` fails on a filtered receipt                      |
| `settlement-stamp-visible`       | Same, with visible receipts only             | Passes, 12 states                                          |
| `settlement-answer`              | Server answers a verified duplicate          | Passes, 20 states                                          |
| `settlement-recommit`            | Answer a lost reply by applying it again     | `once` fails in three steps with two commits               |
| `settlement-premature`           | Clear the order on any replay                | `noEarlyClear` fails in one step after a lost write        |
| `settlement-answer-unfair`       | `settlement-answer` without fair `serve`     | `settles` fails without fair service                       |

### Committed retry on a live connection

Five cases model the interruption reproduced in [the live client and SQLite tests](../../../packages/server/src/lib/multiplayer/server/__tests__/ServerMatchHost.journalPublicationRecovery.test.ts). A command can reach the match store before the journal or the host applies it.

| Case                             | Design under test                                   | Expected                                                                         |
| -------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------- |
| `committed-retry`                | Keep the confirmed order and resend it on heartbeat | Passes in 36 states                                                              |
| `committed-retry-drop`           | Clear the order on any error                        | `hostCatchesUp` fails in 24 states. The host stays behind after service returns. |
| `committed-retry-drop-idle-only` | Check only that `pending` clears                    | Passes in the same 24 states, missing the stalled host                           |
| `committed-retry-redecide`       | Decide a retried order again                        | `once` fails after serve, heartbeat, serve                                       |
| `committed-retry-store-replay`   | Replay the store to an observer during the outage   | `noUnmirroredTail` fails after serve, observerJoin                               |

`hostCatchesUp` requires the host to apply the order and advance, the author to see confirmation, one commit and no pending order. The weaker `clientIdle` checks only the pending flag. A joining observer can trigger publication after service returns. The model assumes the author can see that publication. Progress must also hold if nobody joins.

This model has one author, one order, one optional observer and one outage. The connection stays open. The model omits repeated outages, disconnects, restarts, rewinds and failed transactions before commit. Fair `serve`, `recover`, `heartbeat` and `nextTurn` actions assume that service returns, requests get processed, the heartbeat continues and play can advance.

### The four-step generation trace

The audit describes a four-step model with one unanswered order. Its shortest failure was disconnect, rewind, rejoin and replay end, with that order then retried into the replacement battle. The audit's `observations.json` names it `branch-existing`.

This model starts with no order and lets `issue` add one. `generation-never-reset` keeps the same four actions, but breadth-first search reaches the stale mirror before any order exists. Its trace never calls `issue`, ends with `issuedOn` at -1 and violates `mirrorIsCurrent`. The pending-order failure from the audit appears here as `generation-keep-stale`, which needs `issue` first and so takes five steps to violate `noStaleRetry`.

### Publication after a state mismatch

The six cases below start after a committed batch failed its live state check. A rebuild has already applied it once. A pending flag holds later orders until the host verifies the rebuilt state and publishes the batch.

| Case                  | Design under test                                                      | Expected                                                                          |
| --------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `rebuilt-publication` | Recheck the receipt and resume publication before deciding a new order | Passes in 42 states                                                               |
| `rebuilt-stuck`       | Publish but leave the pending flag set                                 | `advances` fails in 36 states even with service restored and publication complete |
| `rebuilt-early`       | Clear the flag as soon as service returns                              | `noOvertake` fails after recover, order, serve                                    |
| `rebuilt-twice`       | Apply the rebuilt events again                                         | `once` fails after recover, request, serve                                        |
| `rebuilt-unverified`  | Skip the receipt check                                                 | `publishVerified` fails after recover, request, serve                             |
| `rebuilt-unfair`      | Remove fair service of the queue                                       | `advances` fails with an order still waiting                                      |

The model assumes a valid receipt and a successful rebuild. The host handles one batch and one later order. At most two optional retries or joins can arrive. Fair recovery, order, service and heartbeat actions assume that the outage ends, a new order arrives, the queue runs and the connection stays live. The model treats verification, release and publication inside one serial queue operation as one step. A crash during that operation is outside its bounds.

## Fairness and bounds

Every settlement action carries `@fair`, so an action that stays enabled eventually runs. A liveness failure under fairness is therefore a design that never settles, even with the server answering. `settlement-answer-unfair` removes fairness from `serve` alone and must fail, which shows that the passing `settlement-answer` depends on that assumption. The `heartbeat` action keeps the connection live and gives each lasso a loop with the order still pending.

The generation model has no temporal properties, so fairness does not apply to it. All its checks are safety invariants.

- One seat, one order, one rewind and one loss. Connectivity is stable after reconnection.
- The filtered receipt is a design stress case. The game has not been observed to filter a receipt this way.
- The models import no product code. They abstract away authorization, fog rules, sequence numbers, database internals and network scheduling. A pass covers only the model and its bounds.
- The audit's hosted runs showed finite retry sequences. Only the model shows an infinite cycle.

## Product tests for the same behavior

These Jest suites exercise the real client and server. Turn a new counterexample into a regression there.

| Case                                                         | Product tests                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generation`, `generation-never-reset`                       | `packages/play/src/lib/multiplayer/__tests__/client.test.ts`, "a replace-stream ReplayStart drops the applied stream" and its control "a ReplayStart without the marker keeps the applied stream". `packages/server/src/lib/multiplayer/server/__tests__/combatReconnectSocket.test.ts`, "replaces the stream of a guest who was offline during a rewind" |
| `generation-keep-stale`                                      | `client.test.ts`, "a replace-stream replay drops an unanswered pre-rewind intent instead of resending it" and its control. `combatReconnectSocket.test.ts`, "refuses an in-flight order from the superseded head as STALE_BRANCH"                                                                                                                         |
| `generation-always-reset`                                    | `combatReconnectSocket.test.ts`, the control in the offline-rewind test that accepts an order issued after seeing the replacement                                                                                                                                                                                                                         |
| `settlement-answer` and the four unpublished and stamp cases | `combatReconnectSocket.test.ts`, "answers a duplicate whose reply was lost with a private IntentAck". `client.test.ts`, "does not retry an intent the server already answered" and "quotes the original viewer head on retry and settles only the private, matching receipt"                                                                              |
| `settlement-recommit`                                        | `packages/server/src/lib/multiplayer/server/__tests__/intentReplayWindow.test.ts`, which refuses a replayed intent id before and after a restart                                                                                                                                                                                                          |
| `committed-retry` and its four mutants                       | `packages/server/src/lib/multiplayer/server/__tests__/ServerMatchHost.journalPublicationRecovery.test.ts`, "retains a committed order on the live client until the journal returns" and "keeps unmirrored events out of replays and heals for another seat after the author leaves"                                                                       |
| `settlement-premature`, `settlement-answer-unfair`           | No direct product test. These controls show that the invariant and the fairness assumption can fail.                                                                                                                                                                                                                                                      |
| `rebuilt-publication` and its five controls                  | `packages/server/src/lib/multiplayer/server/__tests__/journalMirrorFailClosed.sqlite.test.ts` covers withheld delivery, subsequent progress and retries. It also exercises short reads and altered payloads beyond the model's valid receipt assumption.                                                                                                  |

`src/test-utils/stateMachineModelChecker.ts` remains the default checker for reachable-state questions.

## Run

Supply your own trusted, already unpacked `tla@0.0.22` directory with its `@typescript/typescript6` dependency resolvable. The runner never fetches or installs. It checks the package name and version only. Verify the tarball yourself against `sha512-uQfnqeSJRuQrx47RytYnSRiyPpDk0AaV0y92c1+YB8H1eFX+PufhAMy5bCsnuogHrEtKE10LThpQFSq4l+pRKg==` and review the license before using another version.

```powershell
node scripts/verification/combat-reconnect/check-models.mjs --list
node --stack-size=6400 scripts/verification/combat-reconnect/check-models.mjs <package-dir>
node --stack-size=6400 scripts/verification/combat-reconnect/check-models.mjs <package-dir> settlement-answer settlement-answer-unfair
```

The runner uses the in-memory API with one worker. The Windows CLI could not read files in the audit. For each case it asserts that every export was translated with no compiler notes, that the named invariants and temporal properties are configured, and the status, violated property and distinct state count. A pass must exhaust the queue. A safety failure must match the recorded action trace. A liveness failure must exhaust the search, end in a lasso and hold the recorded final values: the order still pending in the settlement cases, and cleared but never acknowledged in `committed-retry-drop`. Each case prints one JSON line, and a summary line reports failures. Exit code 1 means an expectation did not match.
