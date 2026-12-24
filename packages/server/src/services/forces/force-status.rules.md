# Vault force status rules

`forceStatus.ts` owns exact parsing against `ForceStatus`. API PATCH parses external input; the repository operation enforces it before mutation. Every valid force transition is allowed. Creation and cloning start Active.

`ForceService.validation.ts` owns pilot availability for assignment and validation: Active/Injured are available; MIA/KIA/Retired and unrecognized persisted statuses are unavailable. Campaign force/roster vocabularies are separate. For caller paths, see `git show 718d1917c:openspec/changes/archive/2026-12-09-validate-vault-pilot-force-status/design.md`.
