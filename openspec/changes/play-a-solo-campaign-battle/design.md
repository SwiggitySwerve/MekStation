# Play a solo campaign battle

## Scope and related changes

The development option in campaign creation opens a local operations screen. The same browser can review a deployment, play, resume, review the result, apply it and deploy again. The development gate from [the encounter service](../run-authoritative-campaign-encounters/design.md) still controls the writer and route. Production keeps its existing writers and reader negotiation.

The existing identity and calculation packages own assigned constructions and battle rules. The contract lifecycle still determines eligibility and payouts. An operation uses a generated offer and the campaign's contract functions. It does not submit a co-op acceptance command. The [hosted effect](../add-cross-stream-effect-receipts/proposal.md), [history](../add-authoritative-history-branches/proposal.md) and [shared authority](../harden-gm-two-player-campaign-sessions/proposal.md) packages retain their separate responsibilities. A single local SQLite transaction is sufficient here because this source owns both the campaign and the pilot vault.

## Ownership and recovery

- The wizard first requests a campaign-scoped HttpOnly cookie. Creation validates the submitted choices and saves the owner, campaign, constructions, roster and workspace together. A lost response can be retried with the same credential and enrollment. A second browser cannot claim an existing campaign.
- The API accepts choices and identifiers. The source resolves the active owner, saved assignments, design copies, offer, settings and outcome. Ordinary save, adoption, sharing, pilot and force routes cannot mutate protected workspace records. Headless campaigns do not acquire a workspace implicitly.
- Preparing an operation accepts the offer, creates matching forces and an encounter, and saves one open review. Cancellation releases the campaign. Only unchanged, unused staging with server evidence can be deleted. A completed battle keeps its encounter and opposing vault records for history.
- Before and after asynchronous preparation, launch checks the open review, campaign head, scenario, roster and effective rules. A committed launch can be recovered with its exact request even after the review closes. Play saves at command boundaries. The client gets visible events, the state derived from them and its own combat profiles. Private continuation data stays on the source.
- Settlement checks the frozen deployment and completed history, plans the existing campaign effects, and writes career credit, campaign progress, any journal checkpoint, review closure and a receipt together. The source checks the applied ledger against the receipt on retry. Active repair work offsets the same deficit on the next settlement. Neither planning nor redeployment repairs the unit.

## Repeated reads

Only the current transaction can reuse an authenticated campaign read. Verified match digests and journal proofs are bounded per database handle. Changed bytes or relations must be verified again, and cache hits still check authority and linkage. Indexed assignment reads avoid loading unrelated forces. Live Battle Value caches depend on the exact design and equipment revision. A catalog count uses the same family selection and search as a list.

## Limits

The converted-copy journey uses an isolated, generated schema-1 browser save with a reviewed rule choice. Production migration, shared editing, credential recovery and switching readers and writers belong to later work. This milestone shows repair eligibility, outstanding tickets, wounds and experience. It adds no day advancement, healing, repair execution or skill spending to the solo screen.

See the [verification record](../../../docs/audits/2026-12-14-phase-4-solo-campaign.md) for results and scope.
