# Solo campaign authority

@spec openspec/specs/campaign-authority/spec.md
@spec openspec/specs/coop-campaign-sync/spec.md

The development service creates a new local source, a random principal and a separate secret. The caller keeps the secret. SQLite retains its hash, the principal, campaign, host instance and storage mode. Deleting the campaign revokes the binding. A matching display name, local device ID, missing host or former seat cannot establish ownership. Existing campaigns have no adoption path in this phase.

[The authority reader](soloAuthority.ts) authenticates before a receipt or match lookup. It requires the source role on this instance, no current or recorded shared session and one unambiguous storage mode. Journal reads verify the marker, root branch, rebuild status, contiguous events, payload schemas and resulting state digest. The authoritative selection comes from that projection. Only a fresh review, edit or launch needs to resolve the current selection.

[SetHouseRules](soloCampaign.ts) is the sole operation for the initial choice, edits and resets. The [command pipeline](campaignCommandPipeline.ts) exposes it separately from seat intents. An immediate SQLite transaction checks current access and the exact request. A new command must match the version or branch head. A normalized no-op writes only its receipt. An effective change advances the selection revision and writes the campaign, any journal snapshot and the receipt together. The journal writer checks the projected result before acknowledging. An exact authorized retry returns its stored receipt. A reused ID with different content fails.

Whole-record writes discard a submitted initial selection and carry the saved selection forward. A journal checkpoint uses the journal's selection even if the envelope cache differs. Hosted and legacy launches cannot discard custom rules. A shared campaign remains ineligible for the solo service. The shared command and approval schemas reject the operation. A shared rejection may publish a decision explaining the refusal. It commits no event or snapshot.

The credential only authorizes this development service. It grants no shared seat or authority to accept a contract. The caller must retain the secret returned by creation. There is no credential recovery or adoption flow here.

See [authority and restart checks](__tests__/soloHouseRules.test.ts) and [launch races](../battle/__tests__/soloEncounterAuthority.test.ts).
