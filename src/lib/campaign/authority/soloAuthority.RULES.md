# Solo campaign authority

@spec openspec/specs/campaign-authority/spec.md
@spec openspec/specs/coop-campaign-sync/spec.md
@spec openspec/specs/campaign-combat-loop/spec.md
@spec openspec/specs/event-store/spec.md

The development service creates a new local source, a random principal and a separate secret. The caller keeps the secret. SQLite retains its hash, the principal, campaign, host instance and storage mode. Deleting the campaign revokes the binding. A matching display name, local device ID, missing host or former seat cannot establish ownership. Existing campaigns have no adoption path in the operations screen.

The [wizard](soloEnrollment.ts) resolves every chosen design on the server and validates one-to-one pilot assignments before creating vault records. [Workspace enrollment](soloWorkspace.ts) saves the workspace binding with the initial campaign and checks an exact enrollment digest on retry. The [route](../../../pages-modules/api/soloCampaignRoute.ts) sets a path-scoped HttpOnly cookie before creation. Reopening requires that browser credential. The route is available only in development and tests. A headless binding alone cannot open a workspace.

[Legacy routes](../../../pages-modules/api/legacySoloWorkspaceGuard.ts) protect enrolled campaign records, force links and named pilots, including reserves. A public pilot write checks only enrolled campaign rosters. An unreadable enrolled record prevents proof that the pilot is free. A [reserve change](soloAssignment.ts) updates the roster unit and both pilots together between operations. The former pilot keeps their history.

[The authority reader](soloAuthority.ts) authenticates before a receipt or match lookup. It requires the source role on this instance, no current or recorded shared session and one unambiguous storage mode. Journal reads verify the marker, root branch, rebuild status, contiguous events, payload schemas and resulting state digest. The authoritative selection comes from that projection. A fresh review, edit, assignment or launch needs a valid selection. A future snapshot selection that cannot be resolved blocks new offers while existing matches remain recoverable and an unlaunched review can be cancelled. Journal verification remains mandatory.

[Progress writes](soloProgress.ts) use the same handle and transaction as the caller. Journal mode writes the private campaign record and a checked public checkpoint together. Within one read transaction the launch resolver can reuse the authenticated record. Every read still verifies the authority marker and stream. [Snapshot proofs](soloJournalProofCache.ts) cover raw event fields, relations and the active schema pipeline. The cache keeps up to 512 proofs and 1,024 auxiliary keys per database handle. It never substitutes a head check for a chain check.

[SetHouseRules](soloCampaign.ts) is the sole operation for the initial choice, edits and resets. The [command pipeline](campaignCommandPipeline.ts) exposes it separately from seat intents. An immediate SQLite transaction checks current access and the exact request. A new command must match the version or branch head. A normalized no-op writes only its receipt. An effective change advances the selection revision and writes the campaign, any journal snapshot and the receipt together. The journal writer checks the projected result before acknowledging. An exact authorized retry returns its stored receipt. A reused ID with different content fails.

Whole-record writes discard a submitted initial selection and carry the saved selection forward. A journal checkpoint uses the journal's selection even if the envelope cache differs. Hosted and legacy launches cannot discard custom rules. A shared campaign remains ineligible for the solo service. The shared command and approval schemas reject the operation. A shared rejection may publish a decision explaining the refusal. It commits no event or snapshot.

The credential authorizes the local operations flow, including staging a generated offer. It grants no shared seat or co-op command rights. The headless caller retains the secret returned by creation. There is no credential recovery flow.

See [enrollment](__tests__/soloEnrollment.test.ts), [assignment](__tests__/soloAssignment.test.ts), [legacy route isolation](../../../__tests__/api/campaigns/soloWorkspaceLegacyIsolation.test.ts), [proof reuse](__tests__/soloJournal.proofCache.test.ts), [authority and restart checks](__tests__/soloHouseRules.test.ts) and [launch races](../battle/__tests__/soloEncounterAuthority.test.ts).
