# Campaign unit readiness

`selectUnitReadiness` owns campaign condition and deployment reasons. It is a
pure read: selecting readiness never changes a saved record, roster cache,
combat flag, ticket, or journal event.

## Sources and precedence

- Explicit journal authority uses journal unit status. Missing journal units
  cannot deploy. Local combat maps cannot revive a journal-destroyed unit. An
  ordinary battle writes the combat state and not the journal, so the worse of
  the two is the unit's condition.
- Snapshot authority uses current combat state and recorded maxima. No combat
  state on a never-deployed roster unit is not evidence of destruction.
- `deriveRosterReadiness` owns physical condition. It delegates the CT gate to
  `isUnitCombatReady`; a true flag cannot override destroyed CT structure.
- [`whyUnitStaysHome`](../../../../../engine/src/types/campaign/unitStaysHome.ts)
  owns which damaged units cannot deploy and the sentence that says so: 'Mechs
  (head gone, cockpit broken, three engine hits), vehicles (a location other
  than a turret or the rotor gone), VTOLs (also rotor gone or unable to lift,
  including cruise MP used up by rotor hits and criticals, or engine hit) and
  aircraft (no structural integrity, three engine hits, six on a small craft, or
  engine hits that use up the safe thrust, 2 each and 1 each on a small craft).
  Limits saved without the design's cruise MP or safe thrust are not judged by
  it. It blocks here and in `battleCondition`. A unit that is not already Destroyed
  stays Damaged and can be repaired.
- A stale false flag is reconciled only when current armor, structure, and ammo
  match every recorded maximum with identical key coverage, positive structure
  maxima, no destroyed components or locations, and no remaining heat. Missing
  or contradictory evidence does not establish recovery.
- An armor-only damaged cache is retained when no maxima can disprove it.
- Canonical repair queues precede projected bay caches. Repair activity uses
  `isActiveRepairTicket`; terminal tickets contribute nothing. Work a tech
  has started blocks. Queued work and work that waits for parts only warn: what
  a unit lacks keeps it home through `whyUnitStaysHome`, not through its tickets.
- Pilot availability uses `isRosterPilotDeployable`, including K1's legacy
  departure markers. A required pilot must be assigned and present.
- In-progress refits block deployment. Proposed and terminal refit orders do
  not represent a unit currently undergoing refit. K8 owns their lifecycle.

Condition and deployment eligibility are separate: an undamaged unit with an
unavailable pilot has the condition Ready while its deployment reason blocks
launch. Screens then show only that it is blocked (`UnitStateBadges`).
Catalog admission and mission-size limits belong to mission readiness.

## Solo operations

[The solo selector](../battle/soloUnitReadiness.ts) adds reciprocal seat checks and the engine's condition limits to the shared verdict. The desk displays the reasons and the deployment reader refuses the first blocker. A returning damaged unit needs a saved condition. Destroyed locations and components that this opening cannot represent prevent deployment. A first-time Ready unit can deploy from its assigned construction.

## Authority transport and launch

The launch-head route resolves mode through `campaignAuthorityMode`. A journal
stream alone does not establish journal authority: shadowing remains snapshot.
The additive `readinessAuthority` response field is optional. Older successful
responses default to snapshot without inventing journal status. Malformed
authority is refused; transport failures remain unavailable.

Campaign UI subscribes to current roster and campaign facts. The shared
`useReadinessAuthority` hook drops obsolete responses on replacement/unmount.
Its client-only loading state blocks admission without claiming an authority
failure or unit destruction. Mission readiness exposes pending catalog/authority
reads separately; the selection panel appears once both reads have settled.
Fresh assigned wizard units remain eligible with no deployment combat state,
whether construction maxima have already been pinned or are absent.
All readiness surfaces retain each reason and its remediation link when pilot
assignment is classified as a blocker.
Launch adapters pass current readiness facts to materialization; co-op checks
actual deploying contributions and excludes HQ-only contributions. Owned-force
materialization still resolves authority and ownership through its existing
contract; the encounter materializer checks every unit it actually fields.
Server co-op admission independently reads saved campaign and journal facts,
before match creation, and accepts no client readiness assertion.

The materializer retains its older structural-only call seam for callers that
omit readiness context; all production campaign adapters supply that context.
Standalone force setup, generic encounters without roster-instance linkage,
and combat execution retain their separate contracts.

## Pinned upstream rule

MekHQ `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`,
`MekHQ/src/mekhq/campaign/unit/Unit.java`:

- `checkDeployment`, lines 1660–1691: functional unit, required crew, no active
  refit; vehicle and BattleArmor crew checks are specific to those unit types.
  It never asks about repairs or parts.
- `isUnderRepair`, line 8797: a tech works on the unit. Only the automatic
  choice of units passes such a unit over (`ContractAutomation.java:273`).
  MekStation keeps it home everywhere.
- `isFunctional`, lines 1012–1066: actual entity damage determines function.
- `isRepairable`, lines 1073–1100: repairability differs from functionality.
- `isAvailable`, lines 379–380: transit, deployment, refit, and mothball state
  separately govern availability for campaign actions.

MekStation does not currently represent every upstream crew or critical-hit
fact. This selector composes represented facts and does not fabricate them.
Persisted schemas and combat event payloads are unchanged.
