# Encounter lifecycle

`EncounterLifecycle.ts` owns encounter status rules. Repositories own writes;
services orchestrate operations; browser callers transport requests and mirror
server results. Presentation code must not calculate or persist status.

Configuration recalculation preserves its existing force/victory-condition
checks. Completed history stays completed. A launched encounter stays launched
unless force deletion clears both force slots and it has no stored match.

A stored match is a solo battle, a hosted match link or the stored opening of
an ordinary campaign battle, recorded for that encounter (`hasSoloBattle`,
`isHostedEncounterLink`, `hasOrdinaryBattle`). It owns its own deployment, so
its original force records may be deleted after launch. The encounter then stays
Launched and keeps its session link, and an ordinary campaign battle still
completes with that session's matching terminal history. The repository
refuses deletion until the encounter completes.

The single transition table allows Draft <-> Ready, Draft/Ready -> Launched,
and Launched -> Completed. Completed has no outgoing transition. The guarded
Launched -> Draft cascade needs both slots cleared and no stored match, and
clears linkage atomically. Same-session retries are acknowledged without
changing timestamps. Ordinary linking cannot reassign a
session. Only explicit pre-battle restart intent may atomically replace a Launched session link. Completed remains terminal;
completion/replay must match the current link, so an abandoned session is refused.
Stale linkage on Draft/Ready and missing linkage on Launched are not adopted.
The raw status setter cannot launch/complete.

Link/completion service calls validate GameCreated encounter linkage, every
event's game ID and strictly increasing sequences. Completion also requires a
terminal GameEnded event. Replay persistence validates before writing and
completes on both first-persist and dedup paths. Errors remain visible.

Reads do not repair inconsistent legacy rows. For the read-only audit queries and
the document-only cleanup procedure, see
`git show da39f711d:openspec/changes/fix-encounter-status-lifecycle/legacy-audit.md`.
Configuration updates and cascades roll back when a guarded status write fails.
Campaign fast-forward links and completes its encounter through the session
route before publishing. Teardown without a terminal history never
completes. Authoritative multiplayer completion is deferred.
