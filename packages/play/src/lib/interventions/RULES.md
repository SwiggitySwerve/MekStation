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
  hidden notes and default outcome. A correction that cannot be made is a
  blocked preview that says why, and a domain without an implementer changes nothing.
- Freshness belongs only to previews. Approved records, persisted campaign
  effects, serialized saves and co-op host intents never carry it.
- The only canonical intervention status is `approved`. Preview and
  cancellation append nothing; refusal, failure and blocked preparation append
  nothing. Invalid external record statuses remain rejected at the append boundary.
- Co-op freshness compares the caller's state before dispatch. Host-side journal
  version comparison requires a separate transport contract. These rules do not
  cover the local application path for co-op time corrections.
- A funds correction on a co-op host has one of three outcomes: applied, refused, or not confirmed. Only an answer that
  names its intent id decides which. An equal amount, reason or ledger row proves nothing, because two equal corrections
  can both be meant.
- The browser keeps the exact order before it is sent and until it has that answer (`unansweredCorrections.ts`). If it
  cannot be kept, it is not sent. Every retry carries the same id, and only the game master starts one. Until then no
  other correction is sent, and a notice always says what holds it back.
- "Not confirmed" never advises a new preview: that would be a second payment. A copy that cannot be sent again (another
  session, another player, or damaged by the protocol's own schema) can be dismissed after checking the balance.
- Advance Phase is event-backed through `InteractiveSession.advancePhase`. Heat,
  the rounds of one ammunition bin, position/facing, damage at one location,
  initiative (winner and first mover), rescue and an objective's controller with
  its turns held, an attack and one critical hit taken back are event-backed
  through `InteractiveSession.applyGmCorrection`, which writes `GmCorrectionApplied`
  with the exact new values. `getGmCorrectionRefusal` in the engine owns which
  values fit the battle.
- An ammunition correction sets the rounds of a bin and nothing else, so a dump
  order stays on it. A bin that exploded, lost its critical slot or sits in a
  destroyed location is not restored; an emptied bin can be refilled.
- A damage correction to no structure destroys an arm or a leg of a 'Mech, and
  one with structure restores it. Neither rolls dice, and equipment a critical
  hit destroyed there stays destroyed. A ProtoMech's arm, legs and main gun and a
  squad's trooper work the same way, but one trooper always lives. Any other
  location keeps at least one point of structure, because losing it can end the
  unit. A platoon's structure is its troopers, and all arcs of an aircraft share
  one structural integrity. Wounds stay: a ProtoMech's pilot is not hurt by a
  corrected loss. `gmDamageRules` owns all of this.
- An attack of this turn can be ruled a miss, or a hit on one or more
  locations, each with its own loss. It counts in points the record sheet lost, not in damage rolled: an
  aircraft's structure loses half of the damage, and special armor or structure
  more or less. So a ruling comes off point for point. `gmAttackLosses` reads the
  battle again to find what the attack took, and gives later hits the armor they
  would have met. An attack it cannot tell apart stays, and the form says why
  before anything is filled in. The event keeps what the attack did before (`was`)
  for the log; hidden information cuts it with the rest.
- A critical hit on a 'Mech, or on a vehicle's gun, can be taken back while
  nothing followed from it. It stays, and the form says why, after a cockpit hit;
  after a gyro or leg hit when the unit has fallen since; after an engine or heat
  sink hit when heat has shut the unit down, set off ammunition or wounded the pilot, or the
  unit was lost with its engine; after a life support hit when the pilot was
  wounded for want of it; and when the ammunition or equipment exploded. A
  piloting roll the hit asked for and nobody made yet is dropped with it. The correction names the hit and holds the
  values the unit has without it. `gmEquipmentCorrection` works them out by
  reading the battle again without that hit. The hit itself stays in the log, and
  `hitsTakenBack` is the one place that says which hits no longer count: the unit,
  the damage report and the campaign's repairs all ask it. A hit in a
  location that was destroyed afterwards stays. The statistics stay as
  rolled. A piece that two hits destroyed works again once both are taken back.
- One approval may set the heat and the rounds of one bin: two events, written
  only when neither is refused. A hosted order carries the two as a list. A
  server from before that list cannot read it and refuses the order.
- Stale ready previews are rechecked, and unknown preview IDs refuse before
  preparation, engine calls, session updates or ledger writes.
- The public summary of a correction is the text of its row in the battle log
  (`gmCorrectionText`), after the unit's name and never its id. The dock draws it
  with the log's icons and shows no state references.
- An objective correction never decides the battle: neither by its turns held nor
  by the last marker the attacker of a Defend mission needs.
- The event carries no reason or note; those stay in the GM ledger.
- A hosted battle takes the same corrections as a `GmCorrection` order. The server
  accepts it from the match host alone, whether they play or only watch, for a
  unit on either side, and applies it through `applyGmCorrection`. A battle
  shared with a peer refuses corrections. A battle with hidden information
  takes them only from a host who holds no side at that moment, as a refusal can
  name what is hidden (`closedToGmCorrections`); a solo battle takes none then.
- A battle has no tool to reload a unit or to grant resources.
- Enable another correction only when its event keeps the approved effect through
  later actions, replay and restart, and the battle log has a row for it.
