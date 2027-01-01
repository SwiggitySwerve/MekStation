# Salvage acceptance

Allocation and player acceptance are separate. Owner ruling D6 says `awarded`
means salvage was allocated to a side and still needs player acceptance.

`isSalvageUnitEnrolled` in `salvageAcceptance.ts` owns enrollment evidence:
whole-unit membership in any campaign force, or membership in the roster bound
to that same campaign. Parts and foreign rosters do not establish whole-unit
enrollment. This conservative custody check does not replace the enrollment
coordinator's entitlement, design provenance, force and recovery validation.

The inventory projection calls this predicate through `salvageAcceptanceStatus`.
The salvage selector reprojects allocations instead of trusting a stale cache;
the panel renders the resulting status. Actions call the same predicate before
allowing decline. No presentation layer repeats the force-membership rule.

An unenrolled awarded unit displays pending, and a declined unenrolled unit can
still be accepted. An enrolled unit displays accepted even if an older save has
a declined candidate status. Decline refuses without mutation after enrollment
and while an acceptance is in flight. Acceptance retains the existing atomic
roster, force, recovered-damage and acknowledged-save boundary, including its
rollback, idempotency and host-only safeguards. Accepted panel decisions are
disabled.

A wreck is taken once. Accepting a whole unit records its candidate as
`accepted` in the save that enrolls it, and that record stays when the unit
leaves: a unit sold, handed over for a loan or paid for by the employer cannot
be accepted or declined again. Older saves kept a taken unit `awarded`.
`campaignWithoutUnit`, which every departure goes through, records the
acceptance then. For a unit that had already left, the ledger entry of its
sale (`unitSaleId`) or of the employer's payment (`isBattleLossPaid`) shows it;
a hand-over left no entry, so such a unit is still offered.

Enemy unit ids repeat between battles, and neither a unit nor its ledger entry
names the battle. When several awards have one id, a departure marks none of
them, the ledger is not read for them, and the decision is refused as ambiguous.

An awarded part also displays pending until the player accepts it. Accepting
puts one lot in stores under its `partIdFor` name and records the candidate as
`accepted`; that record, not the lot, keeps the part from being taken twice once
a repair has used it. The decision is then final. Older saves showed every
awarded part as accepted without storing it, so those parts become pending; one
whose lot is in stores stays accepted. `salvageBayEntries` gives each candidate
the id its row and decision share.

MekHQ at e7adc2c6f3b17ec8ad243d30843e22207fe935e4 separates these stages:

- [The wizard records the player's selected claim or unclaimed salvage](https://github.com/MegaMek/mekhq/blob/e7adc2c6f3b17ec8ad243d30843e22207fe935e4/MekHQ/src/mekhq/gui/dialog/ResolveScenarioWizardDialog.java#L1608-L1618).
- [The tracker stores claimed and leftover salvage separately](https://github.com/MegaMek/mekhq/blob/e7adc2c6f3b17ec8ad243d30843e22207fe935e4/MekHQ/src/mekhq/campaign/ResolveScenarioTracker.java#L2044-L2061).
- [Settlement adds only kept salvage units to the campaign](https://github.com/MegaMek/mekhq/blob/e7adc2c6f3b17ec8ad243d30843e22207fe935e4/MekHQ/src/mekhq/campaign/mission/scenarios/salvage/CamOpsSalvageUtilities.java#L278-L291).

The post-enrollment decline refusal is MekStation's owner ruling, not a claim
that MekHQ exposes an identical post-settlement button. Eligibility, splitting,
value calculations, processor deduplication and persisted formats stay outside
this module.

# Salvage value

A wreck is worth its design's new price (`unitNewPrice`) times the campaign's
price setting, then the recovery share for its damage. A caller that can read
unit designs hands those prices to `applySalvage`, keyed by design reference.
A design without one is valued at battle value times
`CBILLS_PER_BATTLE_VALUE`. Exchange and percentage contracts value the same
pool.

`readOpponentNewPrices` (server) prices each opponent from the saved design the
battle recorded, else the bundled catalog. Solo settlement hands the answer to
`applySalvage`. A hosted co-op battle carries it on the outcome
(`opponentNewPrices`), saved with the queued and applied battle, and the day
advance (`salvageProcessor`) values the wrecks from it.

The day advance runs synchronously in the browser, where the catalog loads
asynchronously. So `advanceOneDay` first loads the enemies' designs of the
queued battles (`wreckDesigns.ts`), and the wrecks of any battle, hosted or
played in this browser, get their design's name, tonnage and price. Prices on
the outcome win. A design that cannot be read keeps the estimate and does not
stop the day. Salvage already saved does not change.

A wiped-out battle armor squad leaves a wreck only on 10 or more on 2d6
(`ResolveScenarioTracker.java:478-482`); a platoon leaves one without a roll.

# Repaying excess salvage

With Repay Excess Salvage on, the day that settles a contract takes out of the
funds what the company kept beyond its share of all that contract's salvage
([salvageRepayment](salvageRepayment.ts)). Salvage not declined counts as
kept, and after settlement declined salvage can no longer be accepted.
An older save can show a declined wreck that was already sold or paid for.
The payment prevents another claim. The decline still excludes it from
repayment unless the company still has it in a force.
Contracts saved before staged settlement are not charged.
