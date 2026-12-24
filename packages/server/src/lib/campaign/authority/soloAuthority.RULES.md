# Solo campaign authority

The local service creates a source campaign, a random principal and a separate secret. The caller keeps the secret. SQLite retains its hash, the principal, campaign, host instance and storage mode. A matching display name, local device ID, missing host or former seat cannot establish ownership. Existing campaigns have no adoption path in the operations screen.

The [wizard](soloEnrollment.ts) resolves every chosen design on the server and validates one-to-one pilot assignments before creating vault records. [Workspace enrollment](soloWorkspace.ts) saves the workspace binding with the initial campaign and checks an exact enrollment digest on retry. The [route](../../../api-routes/soloCampaignRoute.ts) sets a path-scoped HttpOnly cookie before creation, good for a year, and sends the same credential again for another year with each request it answers successfully for the proven owner; a refused or failed request renews nothing. Reopening requires that browser credential. A headless binding alone cannot open a workspace.

[Legacy routes](../../../api-routes/legacySoloWorkspaceGuard.ts) protect enrolled campaign records, force links and named pilots, including reserves. A public pilot write checks only enrolled campaign rosters. An unreadable enrolled record prevents proof that the pilot is free. A [reserve change](soloAssignment.ts) updates the roster unit and both pilots together between operations. The former pilot keeps their history.

[The authority reader](soloAuthority.ts) authenticates before a receipt or match lookup. It requires the source role on this instance, no current or recorded shared session and one unambiguous storage mode. Journal reads verify the marker, root branch, rebuild status, contiguous events, payload schemas and resulting state digest. The authoritative selection comes from that projection. A fresh review, edit, assignment or launch needs a valid selection. A future snapshot selection that cannot be resolved blocks new offers while existing matches remain recoverable and an unlaunched review can be cancelled. Journal verification remains mandatory.

[Progress writes](soloProgress.ts) use the same handle and transaction as the caller. Journal mode writes the private campaign record and a checked public checkpoint together. Within one read transaction the launch resolver can reuse the authenticated record. Every read still verifies the authority marker and stream. [Snapshot proofs](soloJournalProofCache.ts) cover raw event fields, relations and the active schema pipeline. The cache keeps up to 512 proofs and 1,024 auxiliary keys per database handle. It never substitutes a head check for a chain check.

[`SetHouseRules`](campaignRulesCommand.ts) owns the initial choice, edits and resets. [Solo access](soloCampaign.ts) and [shared GM access](sharedCampaignRules.ts) authorize the command separately. An immediate SQLite transaction checks current access and the exact request. A new command must match the current version or branch head. A normalized no-op writes only its receipt. An effective change advances the selection revision and writes the campaign, any journal snapshot and the receipt together. The journal writer checks the projected result before acknowledging. An exact authorized retry returns its stored receipt. Reusing an ID with different content fails.

Whole-record writes discard a submitted initial selection and carry the saved selection forward. A journal checkpoint uses the journal's selection even if the envelope cache differs. A shared campaign cannot use solo access. Shared edits require a live, unpaused source host, its active GM seat and agreement between saved and journal state. Guest approval and direct writes cannot perform this command. The host rechecks every current participant's review under the launch guard.

The credential authorizes the local operations flow, including staging a generated offer. It grants no shared seat or co-op command rights. The headless caller retains the secret returned by creation. There is no credential recovery flow, with one exception below.

The desktop app's [Import Data](../../../../../../desktop/services/local/soloOwnership.ts) gives the importing computer a new credential for the solo campaigns of an export, which never holds one. Wes allowed this on 24 December 2026. It works on the imported file while no server runs, after the player confirmed the import; no web request can ask for it. The campaign keeps its principal, host instance and history, so battles under way go on. It leaves these alone:

- a campaign with a shared session, a co-op record or a replica role, or one bound to another host instance;
- a binding without a workspace;
- a campaign whose sign-in this computer already has: that one is carried over;
- a campaign ID that this computer knows under another owner, or without a solo owner.

The computer the export came from keeps its credential and its copy. The two copies are not merged or compared afterwards. [The test](../../../__tests__/api/campaigns/desktopSoloImport.test.ts) opens an imported campaign through the real route.

See [enrollment](__tests__/soloEnrollment.test.ts), [assignment](__tests__/soloAssignment.test.ts), [legacy route isolation](../../../../../../packages/server/src/__tests__/api/campaigns/soloWorkspaceLegacyIsolation.test.ts), [proof reuse](__tests__/soloJournal.proofCache.test.ts), [authority and restart checks](__tests__/soloHouseRules.test.ts) and [launch races](../battle/__tests__/soloEncounterAuthority.test.ts).
