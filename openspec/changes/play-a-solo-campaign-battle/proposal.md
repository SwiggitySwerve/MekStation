## Why

The solo service can finish a battle, but the player cannot yet reach it through the campaign screens. The earlier campaign flow could save a pilot before marking a battle applied. Retrying after a crash then credited the same pilot twice.

## What Changes

- Let a local owner enroll a campaign, review a force and its battle rules, play against the AI and resume through the existing app.
- Apply the stored result once. Reopen the campaign and deploy with the recorded condition and pilot history.
- Edit the next battle’s settings and manage local presets independently of campaign presets.
- Measure repeated recovery and other expensive operations against identical saved evidence.

## Impact

This extends the [development encounter](../run-authoritative-campaign-encounters/proposal.md) and uses the existing campaign processors. The local match and campaign share one database. The hosted [outcome delivery](../add-cross-stream-effect-receipts/proposal.md), [history corrections](../add-authoritative-history-branches/proposal.md), [co-op authority](../harden-gm-two-player-campaign-sessions/proposal.md) and contract lifecycle version remain separate. Production writers, shared editing and in-place conversion stay in Phase 5.
