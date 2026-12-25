# GM intervention rules

The interventions package owns cascade preview creation, freshness, approval
preparation and canonical ledger recording. Domain implementers own their pure
projection and application rules; callers apply prepared results before recording
successful approvals.

- Every cascade preview captures transient source-state freshness in the pipeline.
  Campaign previews compare campaign ID, `updatedAt` and normalized `currentDate`.
  Other states use the existing `hashState` utility. Changing a state fingerprint
  or a campaign version requires regenerating the preview.
- Preparation rejects missing or stale freshness before calling a domain
  implementer. Legacy time-correction base checks remain enforced. UI action
  tokens separately prevent duplicate or obsolete control actions.
- A record is written only after the change was applied. If the campaign store, the
  co-op host or the live engine refuses or throws, nothing is recorded. An
  intervention id already in the ledger is refused, so one preview applies once.
- A preview keeps what players may see (the net effect) apart from the GM's reason,
  hidden notes and default outcome. A preview that needs manual takeover cannot be
  approved the normal way (only a campaign has such previews), and a domain without an implementer changes nothing.
- Freshness belongs only to previews. Approved records, persisted campaign
  effects, serialized saves and co-op host intents never carry it.
- Canonical intervention statuses are `approved` and `manual`. Preview and
  cancellation append nothing; refusal, failure and blocked preparation append
  nothing. Invalid external record statuses remain rejected at the append boundary.
- Co-op freshness compares the caller's state before dispatch. Host-side journal
  version comparison requires a separate transport contract. These rules do not
  cover the local application path for co-op time corrections.
- Advance Phase is event-backed through `InteractiveSession.advancePhase`. Heat,
  the rounds of one ammunition bin, position/facing, damage at one location,
  initiative (winner and first mover), rescue and an objective's controller with
  its turns held are event-backed through
  `InteractiveSession.applyGmCorrection`, which writes `GmCorrectionApplied`
  with the exact new values. `getGmCorrectionRefusal` in the engine owns which
  values fit the battle.
- An ammunition correction sets the rounds of a bin and nothing else, so a dump
  order stays on it. A bin that exploded, lost its critical slot or sits in a
  destroyed location is not restored; an emptied bin can be refilled.
- A damage correction to no structure destroys an arm or a leg of a 'Mech, and
  one with structure restores it. Neither rolls dice, and equipment a critical
  hit destroyed there stays destroyed. Any other location keeps at least one
  point of structure, because losing it can end the unit.
- One approval in a solo battle may set the heat and the rounds of one bin: two
  events, written only when neither is refused. A hosted order carries one value.
- Stale ready previews are rechecked, and unknown preview IDs refuse before
  preparation, engine calls, session updates or ledger writes.
- The public summary of a correction is the text of its row in the battle log
  (`gmCorrectionText`), after the unit's name and never its id. The dock draws it
  with the log's icons and shows no state references.
- The event carries no reason or note; those stay in the GM ledger.
- A hosted battle takes the same corrections as a `GmCorrection` order. The server
  accepts it from the match host alone, for a unit on either side, and applies it
  through `applyGmCorrection`. A battle shared with a peer refuses corrections.
- A battle has no tool to reload a unit or to grant resources.
- Enable another correction only when its event keeps the approved effect through
  later actions, replay and restart, and the battle log has a row for it.
