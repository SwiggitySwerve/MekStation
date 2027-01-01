# Campaign save lifecycle

`campaignSaveState.ts` owns the transient persistence snapshot and production
transitions. The Zustand store owns effects: HTTP, timers, write/load queues,
cache keys, campaign/roster installation, and notifications. Dispatch stays at
the original partial-update sites; moving an effect across a dispatch changes
the observable ordering.

## Delete from the dashboard

The host confirms the campaign by name. While the server decides, the dialog
accepts neither a second request nor a cancellation. A refusal keeps the
campaign and returns to confirmation with the reason. Success removes the
deleted copy from this browser, including after the host has left. Only the
visit that requested deletion can return the player to the campaign list.

## States and events

The existing public status labels remain `idle`, `saving`, `saved`, `error`,
and `conflict`. They describe the last persistence operation, not a mutually
exclusive lock: a load can finish during a save, and an edit can arrive in any
state. `dirty`, `editSeq`, and recovery evidence are owned by the same reducer.
**Invariant: `saveState === 'saved'` implies `dirty === false`.** An edit while
`saved` (or the flush-acknowledgement debt) moves the status to `idle`, as a
dirty save settle already does. `saving`, `error` and `conflict` may coexist
with a dirty edit and keep their status, so a failed or refused save stays
visibly not saved. A reducer property test runs every event over several
starting states to hold the line.

| Event                                              | Status and payload rule                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| operation-started                                  | saving; clear prior error, refusal, and conflict evidence                            |
| save-acknowledged                                  | idle if editSeq changed, otherwise saved; adopt returned row evidence                |
| older-save-acknowledged                            | settle idle/saved from current dirty; clear stale error/conflict/refusal evidence    |
| save-conflicted                                    | conflict; keep server record and typed conflict together, clearing error/refusal     |
| save-refused                                       | error with typed refusal; clear conflict evidence and keep pending edits             |
| load-refused                                       | same as save-refused: error with typed refusal; nothing local is adopted or replaced |
| operation-failed                                   | error; clear prior refusal and conflict evidence; record whether it is retried       |
| record-missing                                     | idle with legacy-unadopted when adoptable; error ("campaign not found") otherwise    |
| record-loaded                                      | saved and clean; install row evidence and clear legacy-unadopted                     |
| conflict-record-taken                              | saved and clean; install row evidence without changing legacy eligibility            |
| coop-rollback-record-installed                     | replace row evidence only; retain the current status and campaign id                 |
| coop-rollback-settled                              | clear dirty (except during pending-write conflict) and record undone changes         |
| legacy-adopted                                     | clear legacy eligibility after the acknowledged record                               |
| flush-skipped                                      | keep status and pending edits; retain the measured diagnostic                        |
| flush-acknowledgement-owed                         | set dirty after proven flush row adoption; `saved` becomes `idle`                    |
| pending-write-adopted                              | idle and dirty; install the row (load or own refusal), continue editSeq, recovered   |
| pending-write-conflicted                           | conflict and dirty; keep the server record; adopt NO token (writes stay blocked)     |
| edited                                             | advance editSeq and mark dirty; `saved` becomes `idle`; infer campaign id if absent  |
| launch-conflict-reported / launch-conflict-cleared | update launch evidence independently of row conflict evidence                        |
| created-campaign-initialized                       | bind the created id after the caller's separate reset; retain all other fields       |
| rollback-dirty-restored                            | clear dirty only after the action's original conditional guard permits dispatch      |
| creation-cleanup-restored                          | restore the captured persistence snapshot after campaign installation                |
| reset                                              | restore the initial transient snapshot                                               |

The exhaustive event switch is the transition guard. Operations can start or
finish from any public status because existing callers permit overlapping
loads, queued saves, explicit retries, and resets. Status eligibility
restrictions would reject valid existing interleavings.
`changesUndone` is of one failure: only `coop-rollback-settled` sets it, the
`operation-failed` after it keeps it, and any save, load, adoption, cancelled
creation or reset forgets it. Read it through `areChangesUndone`, which is false
once there is a later edit. A co-op campaign that was never saved has no copy to
go back to: its failed save settles no rollback and leaves it dirty.
An unknown event throws one domain error. No transition manufactures a server
version, journal revision, or replay fence.

## Explicitly supported stale events and no-ops

- **Older save payload after a newer same-campaign load:** `runSave` emits
  `older-save-acknowledged`. The obsolete record payload is ignored. This is
  a payload no-op, not a whole-transition no-op: the current dirty value still
  settles status to idle/saved and errorMessage is cleared.
- **One visit:** `whileOpen` in [campaignVisit.ts](campaignVisit.ts) is the one
  check. A visit ends when another campaign, or none, takes the place of the
  open one; a campaign that is opened again was read again, so that is a new
  visit. Whatever is used after a wait belongs to the visit it was asked in:
  take `whileOpen()` before the wait and ask it after. An action that first
  opens its campaign uses `whileOpen(id)` for that read. It can enter that
  campaign directly, but visiting any other campaign ends the action.
  When a battle opens its own campaign, an earlier read can finish first.
  [openCampaignForBattle.ts](openCampaignForBattle.ts) checks which campaign
  the player still wants during the opening. From the moment the roster is
  available, the launch stays with that visit through settlement and loading
  the designs. If the roster was already open, that visit starts at the click.
- **Battle result with no room in the browser.** During one visit,
  [campaignResultKeeping.ts](campaignResultKeeping.ts) tracks each match as
  sending, refused or confirmed. Repeated offers share the pending answer.
  A refusal allows another attempt. Only the campaign's own server record
  containing the waiting or processed match confirms it. Leaving the campaign
  or resetting the store ends the visit. An old answer can still tell its
  caller what happened, but it cannot queue the result again, clear another
  attempt or confirm a result in the next visit.
- **An answer for a campaign that was left** dispatches nothing, writes no
  campaign and arms no timer; only its caller gets the result. This holds for a
  save, an adoption, a flush read, a command refresh and a trade that waited for
  a save. After a stored save the other windows are told, and the copy put aside
  goes unless it holds a later edit. A later edit of a campaign the server took
  over just now (first save or adoption) goes on from the new record. If another
  device changed that record before the answer, the edit is based on the version
  this save wrote, and both are kept as a conflict. After any
  other answer the copy stays and is sent, or shown as a conflict, when the
  campaign is opened. The same goes for a [host's change](#interrupted-host-edits-and-pilot-training),
  and the toast says where it is. A save still queued when its
  campaign was left is not sent. A trade or a hosting that was left is not
  carried out, and a toast says so (`tellCampaignLeft`).
- **A save answered after its campaign was left** can clear a copy put
  aside only when both the campaign and its roster match what was sent.
  Windows can share a version and an edit count, and the marker stays
  fixed during a conflict. Reading another window's copy at startup does
  not give this window ownership of later edits that writer puts aside.
  A blocked answer from a previous visit cannot
  make a campaign read only again after a successful read.
- **Starting a new co-op campaign** never borrows the previous campaign's
  roster. If the player leaves before a room is attached, the new campaign
  they saved stays available. Close only the unattached room. A failed
  creation may remove the new campaign only during the original visit,
  before further edits or another window taking over. Cleanup sends the
  saved record's tag with `If-Match`. The server checks the complete stored
  record inside the deletion transaction, including when another record
  has the same id and version. A changed record stays saved. The answer to the
  first save can itself be a later record (above version one, after a lost
  answer): that one is another device's, so no deletion is sent.
- **Attaching a room** can finish after a switch. Keep the room and its
  sign-in when the save succeeded. If the answer was lost, read the
  original campaign without opening it. A matching room confirms the
  attachment. Without confirmation, keep the room and tell the player
  to check before hosting again. After a refusal, ask the server to end the
  room only while it is unused. The server keeps a room that somebody is in
  or that the saved campaign names.
- **Correcting a battle** reloads the campaign the server corrected. If the
  player leaves during that read or the following pilot refresh, the
  correction cannot apply any battle of the newly opened campaign.
- **One step:** a load puts the campaign, its version, the key of its copy and
  its save state on the page without a wait in between. What was known of the
  campaign before it (version, refusals, legacy mark, launch conflict) goes at
  the same moment; only the edit counter runs on. A load that fails,
  reads a record it cannot unpack, or is answered after another read was
  requested installs nothing, even when both reads name the same campaign.
  The read after a hidden page belongs to the open campaign and never stops
  the opening of the next one.
  Neither does an action that reads its own campaign again when it is done
  (`isOpeningAnother`). A battle result that no storage holds still does, and
  so does entering a battle, which has to open the campaign it belongs to. A
  battle that first waits for the save of the open campaign opens nothing once
  the player asked for something else (`whileWanted`). Coming back to the
  battle's campaign does not revive it: that visit gets neither the battle nor
  the results it would settle first (`whileAsked`). The last campaign asked
  for counts even when it could not be read. Going back to the open campaign, by
  its page or its battle, stops the read of another one (`stopOpeningAnother`)
  and shows the save status from before it. A co-op launch or join answered
  after its visit changes and opens nothing (`whileStaying`), also when the same
  campaign is open again, or none is. Launching again goes on with that battle.
  The same holds for a solo launch, from Mission Launch, Settle Without Playing
  or Generate Mission. `syncLaunchedMission` takes the visit of the click and
  asks it before each write. It changes one mission on the campaign as it is by
  then, never on the copy of the click, and keeps all that changed meanwhile. A
  battle that was fought, declined or launched elsewhere by then is refused and
  its new encounter taken back; so is one that is ready while a day advances.
  A refused launch is reported to the open campaign only during its own visit.
  A launch clears the refusal shown before it at the click, never after a wait.
  A timer armed during a visit cannot start a save on a later visit.
- **Restoring a campaign** keeps the browser's current activity log, which
  covers several campaigns. A copy put aside earlier must not replace it or
  bring back entries that aged out. Use the copy's log only when the browser
  has no current list.
- **A campaign the server does not have** (never saved, or not adopted) has no
  cache key, and its copy is put aside like unsaved edits when another campaign
  is opened. The campaign list shows it, and opening it offers the adoption. A
  guest's copy is only a view of the host's and is not put aside. If the
  first page after a reload is the list, an adoption offer also clears
  the obsolete cache key of the open copy unless it has a pending write.
  When one window adopts and another puts aside or reloads a different
  browser-only copy, opening it keeps both for the player to decide. A copy
  with no proven base cannot write over the newly adopted record.
- **Adopt** (Save to Server on the campaign list) sends one request at a time for that card. A read that finds the
  campaign on the server needs no adoption. After an attempt, the list reads
  again even if the reply was lost. Adopt stays busy through that read.
  Only a refusal proves the server declined. The card reports the reason
  only during the visit that asked. A successful reply covers only edits
  sent with the request. Later edits still need a save, even if their
  timer has already run. This includes a change to only the roster. Only the latest card chosen can open its page.
  The server refuses a copy that names an ended room. This refusal proves the
  record was absent at the decision. Only the host still in that same room
  detaches it locally and may choose Adopt again. Do not load a replacement
  over that copy when another browser could just have adopted its own.
- **Stale guarded refresh binding:** a false `context.isCurrent()`, a newer
  load generation, or reset prevents further installs, status/error writes,
  maxima writes, and timer rearming. Existing orchestration guards perform
  these no-ops before dispatch.
- **Irrelevant committed receipt:** another campaign id, a null current id,
  or an already-stale binding starts no refresh and leaves an armed save alone.
- **Rollback dirty restoration when already dirty before rollback, or still clean
  afterward:** `restoreDirtyAfterRollback` dispatches nothing. Unlike an ordinary
  reducer field no-op, this preserves state identity and notifies no subscribers.
- **Take-server without conflictServerRecord:** returns false without fetching
  or dispatching, including launch-only conflicts. A launch resync goes through
  `resyncToServer`. It refuses to replace a pending local copy, even when the
  server has the same version. For other conflicts it takes the held record.
  Without a conflict it saves unsaved edits first, then runs `loadCampaign`.
  It returns false without loading while edits stay unsaved. It does not clear the launch conflict or read the launch
  head; the card clears the banner when it returns true.
- **Pending-write marker:** `useCampaignStore.pendingWrite` is not reducer
  state. A subscriber on the persistence store derives it in the same task as
  the dispatch that changes `dirty`, `baseVersion`, `editSeq`, `campaignId` or
  `legacyUnadopted`; every other dispatch leaves a reloaded document's marker
  alone until `runLoad` decides it (`campaignPendingWrite.ts`). The two
  pending-write events are the only ways that decision reaches this reducer.
  Starting another campaign before reading the stored one leaves that solo
  copy's marker intact so its edits and roster can be put aside together.
  When they do not fit, creating or opening another campaign stops, even
  after this page has opened the unsaved result. The stored copy stays and
  the player can save it before switching. Opening the campaign of that very
  copy is never refused for it.
- **Who owns the shared copy.** Its writer does. A page that opens the campaign
  of another window's unsaved edits takes that copy over where it is and is
  its writer from then on, as a new page is that starts from it. So opening
  the campaign brings the edits back in the same tab too, and with no room
  left. An older spare copy of the window taken over goes. A spare copy of
  any other window stays until its campaign is opened again, and so does one
  this page put aside before.
- **Reload after an earlier flush.** A document that cannot read the row can
  persist another edit while the marker still describes the first flush.
  The server's matching write proves the next base version. Only matching
  counters and an unchanged campaign and roster prove that no save is owed.
  [The comparison](campaignFlushedCopy.ts) accounts for browser defaults.
  A missing roster is restored from the verified base or landed write
  before saving. An empty local roster still takes precedence. If the row
  has no roster, a retained campaign keeps its own roster or initializes
  an empty one for its ID. A roster belonging to another campaign must
  never appear on the loaded campaign, even on a cache hit.
  A later local edit stays dirty until the ordinary save is acknowledged.
- **A write whose answer never arrives.** The marker names the last ordinary
  save, the last discard-time flush, and in `earlier` the writes against the
  same base that those replaced (the first 16 and last 16). A server row one
  version past the base with the digest of any of them is this browser's own
  write. Before adopting that row as the base of further edits, both a load
  and a refused save check the payment history below. When it agrees, the
  local copy stays and the save can run again at the new version. The
  evidence is dropped when the base moves. A save or a closing save that
  repeats the last one unchanged keeps its time and digest. A full
  browser storage may have no room for another one.
- **A local copy missing a payment.** In a solo campaign, every saved entry
  must still have its original position, ID, type and exact amount. The
  [same check](../../../packages/play/src/lib/campaign/finances/savedLedger.ts)
  applies to a server save, a reload and the return from a hidden tab.
  Even the same version can hold different payments if an earlier app
  undid a trade after losing the answer. Check a reloaded copy with a
  matching key even if that app cleared the pending marker. Keep it in conflict
  until the player chooses the server save. No automatic retry or launch
  resync may replace it. The player can download their current campaign,
  roster and local battle results as reference JSON. The file has no
  server credentials or version envelope and cannot be imported. A new
  edit or a different server record cancels the replacement confirmation.
- **Save Now on a clean copy.** Keep the request in this visit until an
  acknowledgement or the first edit. That edit records the request with the
  pending copy. A clean request alone creates no stored claim or extra save.
- **The first save.** Only a request sent to create a row can establish a base
  of zero. A later edit keeps its evidence across reloads and campaign switches.
  With no earlier server key, only a version-one record with a server identity
  and the exact request digest proves the first save arrived. Any other row
  stays in conflict. A missing row still requires explicit adoption after a reload.
- **Changes that are only on the page.** A refused write throws, and the page
  keeps the change. One that is stored already, as after a day is taken back,
  is not missing. [The storage of the two stores](campaignWindowCopies.ts)
  alone decides after each write whether unsaved changes are missing from the
  campaign key or the roster key, for whatever reason, and notes it in
  [campaignOnlyHere.ts](campaignOnlyHere.ts). The save card reads that before it
  says where edits are. The player is told once to keep the page open, and the
  notice goes once both keys are stored or the server has the changes. A day, a
  battle result and the applying of an outcome tell of a refused write
  themselves, so that notice waits for them.
- **Several windows of one browser.** They share the stored copy, and each
  writes it whole. [Each write names its writer](campaignWindowCopies.ts). A
  window about to replace a copy with unsaved edits it does not hold puts that
  copy aside under its campaign, and `runLoad` brings it back before it decides
  the marker. Edits already refused in their own window are kept only by that
  window: it puts them aside from its memory when it leaves the campaign, and
  shows the conflict again when their campaign is opened. When a stored copy and
  one put aside are of the same campaign, the stored one is newer and wins.
  One key keeps the copies put aside for a campaign, one of each window, the
  newest first; a window replaces only its own. An older window leaving last
  goes under the newer ones. Opening the campaign brings back the newest one
  and leaves the others for the next time, when the player is asked about them
  as after any other save. Once this page's own edits are saved, the save card
  says that others are left and opens them. A [host reviews](#a-host-reviews-another-windows-copy)
  them in the same comparison. A switch is refused only when the
  copies do not all fit. An ordinary edit has already happened then: it stays on
  its page, the storage keeps what it had, and the write throws that the storage
  is full, as for any other lack of room. The save goes to the server as usual.
  A copy of the very write a
  page started from is that page's own, so nobody is asked about it again after
  a reload. A trade still waits beside a copy of a third window. If
  the stored roster belongs to another campaign, take the matching roster
  kept with the unsaved campaign. On a clean load whose stored roster another
  window wrote, the server's roster is taken.
- **A save in another window.** [A newer row version is announced](campaignWindowSync.ts).
  A window without unsaved edits reads the row again; an edit made meanwhile
  stops that read. One with unsaved edits saves them at once; the player is told
  only when the server refuses that save. A co-op host's window waits until its
  own change is answered, then looks again.
- **A co-op command under unsaved roster edits.** The command rewrites the row,
  and the host's page reads it again. Edits of the host in the roster alone go
  back on top [in the same step](hostRosterEdits.ts), with the readiness the row
  gives each unit and the recruit a hire put there, and stay unsaved: the page
  never says saved in between. A recruit already on the page appears once.
  If the same pilot ID has different details, the saved row wins and the
  host sees the usual notice about replaced edits.
  Only while the campaign, its units and their designs are still those of the
  last row, apart from the shared log, on the same server and in the same room.
  Otherwise an edit can have another half (a trade, a refit, a correction), or
  another window changed the roster: the row stands and the host is told. A day
  or a trade still being settled answers for the roster itself. A save without
  an answer puts the campaign back first and the roster of its day last
  (`isDayRosterOnPage`): until then that roster is no edit of the host.
- **A saved campaign without a roster.** Campaigns were once saved without
  theirs, so the company can be in one browser alone. No server write may start
  one: a hire is refused before anything is taken. The Hiring page
  [saves first](saveBeforeTrade.ts), as signing a contract does. That save
  carries the page's roster, a new campaign's first save an empty one. A page
  with nobody, although the forces have units, sends none and cannot hire.
  A failed save, or a row that stands over later changes, goes back to the
  roster the page opened that row with, never to an empty one.
- **A refused save of the very same change.** When the row named in the 409
  holds the content that was sent ([time stamps and house rules apart](campaignFlushedCopy.ts)),
  the row is adopted as this save's answer. Nothing is merged otherwise.
- **Copies older versions left.** [They are deleted](unreadCampaignCopies.ts)
  only after the server answered an ordinary save of this page with the record
  it stored, and that record holds what the page holds: never after a load, a
  flush or a refusal, with an unsaved change here or in another window, or
  before a day has ended. This is no edit: it marks nothing dirty and sends
  nothing. The server's record loses them with the next save.
- **Roster copies.** The [roster snapshot](campaignRosterStore.helpers.ts)
  belongs to the requested campaign. Saves and fast-forward packs use the
  same projection. The [pilot serializer](../../../packages/play/src/lib/campaign/persistence/rosterEntry.ts)
  preserves numeric salaries from browser storage, including zero. The roster
  restores each amount as money. Missing and null salaries use the role default.
  **Use Server Version** replaces the whole roster. When the server has no
  roster, start empty so a later save cannot send discarded local pilots.
- **Unresolved pending-write conflict:** `isPendingWriteConflict` owns the
  predicate. Edits keep conflict and dirty, advancing only the local counter.
  The store arms no autosave timer, queued/manual saves return the held conflict
  without dispatching or sending, and discard-time flushes send nothing. Only
  explicit take-server adopts the server token and clears these held edits,
  except battle results only this browser has ([battlesOnlyHere](../../../packages/play/src/lib/campaign/battle/battlesOnlyHere.ts));
  subsequent edits use ordinary saving. Co-op writing behavior is unchanged.
- **Unproven flush reconciliation:** a failed read, wrong version, or different
  envelope digest adopts no row evidence. The surviving document still rearms
  its ordinary save through the existing orchestration.

These cases are intentional preservation, not a general policy of ignoring
unexpected events. In particular a save started before reset can still answer
while the same campaign is open; no generation fence covers it.

## Production writers

The campaign-id binding in useCampaignStore.actions, dirty restoration in
dayAdvanceSnapshot, and captured-state restoration in CampaignCoopEntryPanel
use named actions through this reducer. Raw Zustand setState remains available
for test seeding and browser harnesses; production callers use the actions.

Creation still resets before its separate id-binding notification. Failed co-op
creation still resets coordination, reinstalls the previous campaign, and then
restores its captured persistence state. That last action does not cancel a timer
the campaign install just armed. Folding reset into snapshot restoration would
change that behavior. Snapshot fields and carried action references
are restored with the same shallow-merge semantics as `setState`.

Timer behavior, legacy/guest creation exemptions, co-op rollback and typed
refusal distinctions, the keepalive cap and flush diagnostic lifetime are
deliberate. All state here is transient.

## Closing save

A page that is hidden or closed sends its unsaved edits at once, and never
reads the answer. [campaignClosingSave.ts](campaignClosingSave.ts) owns what is
known of that save. It decides nothing about `dirty` or the version: only a row
read from the server does. A state belongs to the visit it was sent in, and
counts as `none` once the campaign is left.

| State      | Meaning                      | May send | Row still to look for |
| ---------- | ---------------------------- | -------- | --------------------- |
| `none`     | none sent, or it was settled | yes      | no                    |
| `sent`     | it holds every edit          | no       | yes                   |
| `outdated` | edited since                 | yes      | yes                   |

| Event     | From `none` | From `sent` | From `outdated` |
| --------- | ----------- | ----------- | --------------- |
| `sent`    | `sent`      | refused     | `sent`          |
| `edited`  | `none`      | `outdated`  | `outdated`      |
| `settled` | `none`      | `none`      | `none`          |
| `reset`   | `none`      | `none`      | `none`          |

`settled` is an ordinary save or an adopted row that decided it, or the page
that is shown again and takes the evidence to look for the row, once. The
stored marker keeps its own evidence for a reload. A refused event throws one
domain error; the store asks `isClosingSaveSent` first.

Edits still owed after `settled` are sent again when the page closes again,
because the first closing save can be lost. The server stores only the one
that arrives first. The read for the row adopts nothing when the page got
another version or a conflict meanwhile, and arms a save only while an edit is
owed.

## Retry of a failed save

The store tries a failed save again after 2, 5, 15 and then every 60 seconds,
and at once on the browser's `online` event. Only a request with no answer,
HTTP 5xx, 429 or 408 is retried, and only while the same campaign is open and
dirty. A conflict, a typed refusal, any other status, an unadopted legacy copy
and a co-op campaign (whose change is rolled back) are not. The retry is the
ordinary save, with its queue and version token. An edit, a manual save, a
success, a load or `reset` drops the waiting retry and starts the waits over.
One toast announces the failure until a save works.

An autosave that is armed before a save takes its copy of the campaign, by a
read or by an edit, has nothing more to send than that copy. Once the server has
stored the copy, that autosave is dropped, or skipped if it is already queued:
the change goes out once. A page with only the browser's copy arms such an
autosave when it reads the record before its first save. The dirty flag plays no
part in this, and only an autosave is skipped. A save that fails or is refused,
or whose answer holds no campaign record, drops nothing: the autosave behind it
still goes out.

## Authoritative load

A successful read sets the campaign's read-only status before resolving any
pending edit. A blocked campaign keeps its browser copy and pending marker.
A newer server record still raises a conflict, but the player cannot take
that record over their local changes. No autosave, retry or discard flush
sends the edit. A queued save returns a refusal. A later writable read
resumes the usual pending-write decision.

`runLoad` decides the pending-write marker before installing a record. A
stale-key replacement passes `pendingSource: 'server'`
through `switchCampaign` to `hydrateCampaignBattleState`. That owner excludes
only the prior local pending entries, using the existing merge function for
processed/reviewed unions and the applied-id filter. Explicit take-server passes
`'server-only'`, which merges nothing: a battle that counted only in the local
copy has no effect left, so it must not stay marked as counted. A
[host's unsaved copy](#interrupted-host-edits-and-pilot-training) is replaced
in that way too, also by a co-op rollback. Default same-campaign activation,
browser hydration, and any other co-op rollback keep their merge behavior.

Authoritative server installation goes through `installServerCampaign` in the
store accessor. Its synchronous, store-scoped provenance prevents the dirty
bridge from treating that replacement as an edit or arming a save. The bridge
still records the new campaign baseline, so the next real edit saves normally.
Immediately before `record-loaded`, the persistence effect cancels any timer
armed earlier. The adoption integration tests check both causes independently.

The player can act as soon as the campaign is installed, while `runLoad` still
reads the unit limits. `record-loaded` is dispatched before that wait, so an
edit made in that time is an ordinary one, with its marker and its timer.

Explicit `saveCampaign()` calls write even when `dirty` is false: creation,
co-op host commits, Save now and credential renewal rely on that contract.
Neither `runSave` nor the timer declines a clean write. Dirty state is a
UI/recovery fact, not authorization to write. The timer retains its existing
conflict guard; pending-write conflict and legacy adoption guards remain at the
shared save boundary. No persisted provenance field or lock is added.

If the first edit arrives before any read completes, no old marker is replaced.
With no marker, `derivePendingWrite` can use the persisted cache revision to
claim the edit. This does not grant a transient server token: the next read
still verifies instance and base, adopting or raising a visible conflict.
Only a host's unsaved copy hands its battle results over to a moved row.

## Interrupted host edits and pilot training

A co-op host has no solo pending marker. The copy names its campaign in
`hostEdits` while the page has edits the server lacks
([`hostEditsAfter`](storedCampaignCopy.ts) has the transitions). A page that
opens another campaign puts such a copy aside first, its own or one another page
left, or refuses when it does not fit. While a day is being saved it leaves the
copy from before that day: a day that is not saved is taken back with its
pilots' awards. The battle results that came in since go into that copy, and so
do edits, unless one can hold some of the day: then none does, and the host is
told once the day is answered. The day belongs to the copy it was put on
(`noteDayOnPage`), not to the clock's lock: another campaign, a later visit or
a row read again has no day, and is left and replaced like any other. The mark saves nothing by itself. After a reload with the same
campaign and cache key, restore a missing browser roster from that row
without replacing the host's campaign. Compare the campaign and roster
with the server row. Keep a real change unsaved for the host to confirm with
**Save Now**. Do not start a timer. A refusal must restore the server row.
An unchanged host can advance the day without an extra save. Ignore the
window's own timestamp. Before the host first saves a roster, compare
against an empty roster and restore it on refusal.

When a late save succeeds after the host has returned, check for new edits
again just before installing the answer. Accept only that revision or a later
one from the same source. Install its campaign, roster and revision together.
A change already saved needs no warning. A copy
[follows a save](campaignWindowCopies.ts) while it is what that save sent and
nothing but edits since, however often the host leaves, returns or reads the row
again. If the server has just what was sent, as the next version, that new
revision advances the base of later edits. Those edits wait for **Save Now**.
A read to confirm that save never starts a timer to write the host's edits,
even if the read fails or the room has changed again.
A different copy in another window cannot borrow the new revision.

A read can show that save before its answer comes, also after a reload. The
copy keeps the ID and digests of the save it follows, and the read asks for the
receipt (`fateOfSentSave`). The next row with exactly what was sent is that save:
the edits stand on it. When the server names another write, or the row has more
than was sent, the row replaces the edits with the usual notice. When nothing
proves either, both are kept for the player's choice, and the late answer can
still settle it. Equal money, text or version alone prove nothing. A day, a
trade that is being confirmed and the first save of a campaign keep no proof.

When the host reopens a campaign with a newer server row, the browser carries
over only the battle results of the page's own copy. During live play, `hostRosterOver` can also keep
an independent roster edit across a command. It also decides what the host is
told of a row put over the copy, on opening and on any refresh. The copy is
compared with the last row and the shared state put on it, in the same step in
which it is replaced: the host can make a change while a guarded refresh looks
up the limits of units. When the copy only has a shared update, an edit that was
undone or one the row has too, there is nothing to lose and nothing to say.
A row with no roster keeps the open campaign's roster and gives no roster
warning. When only the roster was replaced, the notice names the roster.
When the campaign was changed too, or there is no last row to compare with (after a
reload), the notice names the whole campaign. A read that gives way to the
change replaces nothing and says nothing.
`replaceLiveCampaign` is the one way a row, or
the last saved campaign after a refused save, takes the place of such a copy.
Results that are neither waiting nor counted there
([the rule for a save conflict](../../../packages/play/src/lib/campaign/battle/battlesOnlyHere.ts))
wait for review on it, unsaved, until the host chooses **Save Now**. So a save
that did arrive never counts a battle twice. A refusal or replacement names
both results that still wait and results the row cannot take. The notice
stays until the host closes it. A row that has all of the copy is taken
without a word.

The room can answer before that row is read, and a campaign never saved has
no row. Nothing is dirty then, so the host's copy says
[what it was built on](../../../packages/play/src/lib/campaign/coop/campaignHostFoldStore.ts):
the log revision, a digest of the state heard last, and the shared money and
standings put on it. Where the campaign shows other money or standings, the
host changed them: the room's state waits until the row is read or the change
is saved. Otherwise it goes on at once. Before the first connection the base
is the money and standings of the row the page read. A copy of a saved
campaign without a base, from an older version, always waits for the row. A
read that fails or finds no row takes nothing from the host's copy. The base marks nothing dirty and
allows no save. A save names its revision only for the copy it was stored
with, and not once the server gave that revision to another history.

The base is what the campaign took from the server last: the room's state, a
row put on the page, or a confirmed save. A row that leaves the copy standing
does not replace it, and a save without an answer changes nothing. The first
save can come back with orders the page had not heard of. The page takes their
money and days together with that version, under any change made since, or its
next save would undo them. The money is added. The date is the later one, as
for a state of the room, so a day the host ran meanwhile is not run again, and
only the days it is moved over are owed. The room can say some of those orders
while the save is on its way and then fall silent. The page has these already
and takes the rest. It takes nothing once the room's state includes the saved
row: that can hold later orders too, and only the connection knows which. A
later save, or a row stored beside the log, comes back without the orders the
page heard meanwhile, so the page takes nothing then either. If the first read
failed, the next order opens the row again.

Equal amounts prove nothing: an order can cost what the host just paid. So a
change of the host waits for its save or the row even where the room shows the
same money. On a new connection, which has put nothing on the page yet, the
base answers whether the host changed the money. An unsaved change of anything
else, such as the name, holds back no state of the room. If its save fails for good,
the page goes back to its row and takes the state of the room again. A base
from a history the server no longer has lets nothing in on this page. It stays
in the browser's copy all the same: after a reload only it tells what the host
paid.

The revision and the base belong to one copy of the campaign, and change in the
same step as the copy on the page, with or without a connection. A row of the
server put on the page (a refused or failed save, a read, a conflict) names no
revision, so the server goes by what it recorded for that row. A copy of the
page itself, which a day goes back to, brings back the revision and base it had.
An order the room put on the page since is not in it: the connection puts it on
again, and until then no save claims it. A campaign that
was never saved has nothing to go back to and keeps both.

An answer to a read or
a save also says how far the log was, as
[campaignDelivery](../../../packages/server/src/api-routes/campaignDelivery.RULES.md)
describes. Room state from before that can be older than the row, and waits for
the frames that are still to come or for a new connection.

[Pending training](pendingPilotTraining.ts) records the purchase before
asking the pilot service to spend XP. A retry uses the same purchase ID.
On reopening, the service checks the receipt against that pilot, campaign
and training request without charging XP. Apply only a verified step to
the same campaign and pilot, after any earlier level it requires. Keep
the receipt until the saved roster includes the gain. Leaving the campaign
invalidates an outstanding answer. Without a matching purchase record
the browser cannot reconstruct a charge from an older app.

Before the first save or adoption, the root force identifies this
campaign even if a replacement reuses its ID. The pilot journal records
which server took the XP. An acknowledged first save assigns this
campaign's pending purchases to its server. If both answers went missing,
the server must verify the purchase before a reload can assign it. A
different server or root cannot claim the purchase.

Recovering training must not submit other interrupted host edits. Keep
the receipt until **Save Now** confirms the trained roster, including
across refusal and reload.

## A host reviews another window's copy

A copy another window left is the only place with its edits. When the server
has a newer row, opening the copy (Review Changes, a reload, a return to the
campaign) marks it with `pendingWrite.review` and shows the comparison of a
pending-write conflict. A row that has all of the copy, or that the copy was
built on, asks nothing. While the mark stands:

- nothing is saved or replaced, also after a reload, a failed read, a visit to
  another campaign or a newer row. A newer row takes the place of the server's
  side and withdraws a confirmation on show; the same row changes nothing.
- the copy has the co-op session of the row, never an earlier room of its own.
- only **Use Server Version** and its confirmation discard the copy. The battle
  results it alone has stay for review. Cancel keeps everything.

While a day of the campaign is on the page and not saved, no read opens the
copy, whether the read or the day started first. The copy stays aside and the
save card offers it again once the day is saved.

## Confirming a trade

A hire, order, refund, refit or change to the unit roster makes one campaign
save, including for a co-op host. [Trade settlement](tradeSettlement.ts)
owns the retry. A missing answer repeats only the save. A temporary reply
(408, 429 or 5xx) to a submitted save also leaves its outcome unknown. A
failed read before submission cannot have saved the trade.

The source settles every save ID that could have stored this trade, including
later edits that sent the same trade with the campaign. Let those writes
finish first and hold new ones until the decision. Only the source can
confirm a save or rule out all those IDs, including requests still in transit.
Keep the local changes while the outcome is unknown.

A [browser copy](campaignWindowCopies.ts) written while a trade awaits its
answer is provisional. Another window reads the campaign and roster from
the server before it can save or retry. If settlement keeps a later edit,
keep its roster and payment together as an unsaved edit. This does not
confirm the original trade.

Until the trade settles, a second trade cannot start. An ordinary save waits
outside the write queue so the trade can retry and undo a refused order
before another save reads it. Save Now waits before updating the timestamp.
A later co-op edit can still submit the whole campaign. If that edit fails
after a lost trade reply, read the server record before rolling back. Only
a matching campaign and roster can confirm the trade. A failed read does
not authorize restoring an older copy over the payment. Neither does a row
at the version the page already has: a save can still be on its way to it.
Restore that row only once the source has ruled out every save ID. A newer
row needs no question, because it refuses each older save by its version.

A check can end without the source's word. The trade then stays on the page
as an unsaved change and blocks nothing. Its IDs, and those of each later
save that sends it, are kept until the version moves or the campaign is
left. A host edit that fails meanwhile takes back only itself. A page that
closes loses the IDs. When a later edit keeps the trade in browser storage,
mark that copy unsaved for the same host, room, root force and record version.
After reopening, a failed save cannot undo it on the strength of an unchanged
record. Wait for a confirmed save or a newer record from that source. The
version prevents a second charge. The marker grants no authority to write.

Before another trade overwrites that kept copy, put it and its roster aside
together. A refused delivery must take back only the delivery. A window
that closes while the delivery is undecided can reopen the earlier order.
If there is no space to keep it, leave the delivery due for a later attempt.

The same holds for any unsaved solo copy. If another window needs the spare
copy for its edits, leave the delivery due before changing the roster, also
when this window has no edits of its own. A hire or an order starts on a saved
copy, so it needs no spare copy: it puts the other window's edits there and
goes on. If they cannot go there, for want of room or because a third window's
edits are there, refuse the trade before it changes or sends anything. If they
are put aside and the trade is then not made, the shared copy is still the
other window's: the next page takes its roster from the spare copy of that same
window when the shared roster is another campaign's. If they
are made while the trade waits, leave them in the shared copy and keep the
trade in memory, until the player edits this page too. Its own unsaved marker
is not an earlier edit. If the other window edits while the server is
deciding, keep both windows' earlier edits.
Each window writes its own roster when replacing the other's delivery or
edit, including after the server answers or storage refused the first write.
The pending delivery
and any changes on top of it stay in memory until the decision, so neither
recoverable copy is replaced by a trade a new page cannot show.

The copy under a trade records
the saves sent with the trade on top. If the server has one of those saves,
it holds the kept copy too, so the next page takes the record. Otherwise it
opens the kept copy. Its next edit must come after every recorded attempt,
so a late delivery cannot count as proof of that edit. An undecided trade
that no later edit, reload or closing save kept has no such copy. Only the
server's record answers for it.

A trade kept because of a later edit is held the same way, although its own
save was refused: the save of that edit sends the trade too, and can land after
it got no answer.

A day the host already made is done without a save before it, so it can be
computed on such a trade. When its save fails, the day is taken back to the
campaign it was computed on, not to the last saved copy, which lacks the trade.
That happens before the next queued save runs: a retry of the trade must not
send half a day, and an edit made meanwhile is refused. The day asks the source
nothing, because the saved row's roster would undo later changes to a pilot.

A retry can confirm only the copy that placed the trade or the exact
copy sent to the server. After a rollback or replacement, an older refusal
must leave the new copy's save status alone.

A confirmed refusal rolls the roster, forces and money back together. A
later edit may already include the trade, so keep that whole edit unless a
co-op conflict installed the server record. A host save queued before a
rollback must report that its edit was lost. It cannot save the replacement
and claim success for the edit.

A host choice waits for the campaign save before reporting success. Publish
mission changes to the missions store before that save reads it. If the
save is refused, take back only missions still holding the refused value.
A ransom that changes the roster saves the people and the money together
through the trade owner. The page accepts one press and ignores an answer
after the player has left the campaign.

A co-op choice can be included in another save before its turn. Answer
from that saved copy only on the same queue, for the same campaign, when
the copy was made after the request and no replacement or rollback came
between them. Keep the request's place when a trade goes first. A new
visit cannot supply the receipt, even if it opens the same campaign.
A later edit still needs saving. A trade requires its own confirmation.

Log a host loan once, by loan ID, on the day the loan was taken. A later
server copy can confirm a loan whose reply was lost. Opening an existing
campaign establishes the starting list of loans without logging them again.

When browser storage is full, restore the roster first. Only a previously
saved campaign can fall back to the server for a copy that no longer fits.
Invalidate only this writer's stale claim and cache key. Keep any earlier
unsaved edits, local-only campaigns and other windows' copies.

## Failed day and travel outcome preservation

The host confirms an unanswered day and releases its pilot awards with the
same check in [matchesSavedDay](dayAdvanceSnapshot.ts). The campaign ID,
campaign date, update timestamp and remaining days of work must match the
attempted save. A guest can advance the date without changing the timestamp
or doing the work. A save that finishes part of a backlog can still owe later days.
A conflict or an explicit rejection discards the day’s awards, even if a later
refresh finds the same date and timestamp. A request to sign in again keeps the
day pending until the host can save it.
A blocked journal requires a healthy read before another save can succeed.

The server can refuse the co-op host's day, for one while a guest is behind.
[commitDay](campaignDayCommit.ts) owns what becomes of it:

| State    | Event                                  | Next     | What changes                                                     |
| -------- | -------------------------------------- | -------- | ---------------------------------------------------------------- |
| computed | an earlier save adds orders of the log | computed | the day and the campaign it goes back to both get them           |
| computed | another copy is installed or opened    | replaced | that copy has no day; unsaved edits of the old one are gone      |
| computed | saved                                  | saved    | the awards are sent                                              |
| computed | refused for want of a sign-in          | computed | the day stays unsaved for the next save                          |
| computed | refused otherwise                      | undone   | the day goes; orders and edits on it stay, edits stay unsaved    |
| computed | no answer, or a conflict               | undone   | as the save queue and the record that is read again decide       |
| replaced | refused                                | undone   | only what is left of the day itself; the new copy stays as it is |
| undone   | the answer of the same save            | undone   | nothing: a day is taken back once                                |

The save queue takes a refused day back before the next queued save runs, which
would send it otherwise. An edit of a part of the campaign the day changed too,
such as the money on a day with costs, can hold some of the day. Then all edits
of the campaign made since go with it, its forces and missions too, a save
queued for them reports so, and the player is told, whatever the refusal was.
The roster is judged for each pilot and unit: the fields the day wrote go back,
and one whose same field was edited goes back whole.

`whileThisCopy` tells `replaced` from `computed`. The campaign ID and date do
not: the row can be read again on the same date, or have moved to the date of
the day. A guest's order has the host read the row, which replaces unsaved edits
of the campaign. Under a day the host is told, and the results that came in
since the day wait for review on the row.

When a day fails without a newer server row, its own snapshot undoes only
the day's roster changes. Restoring the whole roster would also undo later
changes to a pilot's XP or wounds.

A queued result belongs to the visit where the player chose Apply or Retry,
or where a launch began clearing the queue. [applyWhenReady](campaignApplyKeeping.ts)
checks the visit after reading the campaign and after loading the pilots.
Leaving and reopening the same campaign ends the first attempt. The result
stays queued for the next attempt, with no pilot awards or review marks.

While a day is running, a battle result may join the queue. Apply, Retry and
automatic settlement must leave it there until the day finishes. Otherwise
a failed save could undo the battle on the campaign but leave its pilot
awards in the roster.

`campaignBattleOutcomeState.restoreBattleOutcomeState` owns the three-way
battle-ledger rollback. Its baseline is the snapshot, its attempted pending
queue is the last campaign recorded by `recordStoredCampaign`, and its live
pending queue supplies entries absent from that attempt. The existing merge
owns matchId dedup and filtering against the restored snapshot's processed ids.
Neither attempted nor live processed ids can be unioned: failed-day applications
must become pending again. With no independent additions, original snapshot
ledger references and existing synchronous rollback behavior are preserved.

`rollbackDayAdvance` installs that result in both store and embedded campaign,
and retains dirty when an independent result still needs saving. No persisted
fields or locks are added. Ordinary single-player failures stay synchronous and
restore references.

A full browser store cannot undo a confirmed trade. Keep its activity in
memory. On the next write or restore, apply only this window's changes
since its last successful write to the latest shared log. Preserve new
entries from other windows without reviving deleted or expired entries.
Closing the tab while the entry still does not fit can lose that log
entry. The trade stays on the server.
