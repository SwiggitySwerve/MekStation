# How the campaign host commits an order

`CampaignMatchHost` serializes the orders it receives. Another server process can write to the same campaign log while it is deciding one.

1. Before judging an order, check the log position against the state the host holds. Read and verify missing events before using a newer balance, roster or mission. Keep the position with the state.
2. Append the entire decision at that position. A later head cannot make an old decision current. If another writer got there first, catch up and report that the order lost the race. A caller may try again against the new state.
3. A receipt for the same command ID and intent answers a retry. This includes a command committed by a second writer between the first lookup and the SQLite transaction. An exact repeat uses that transaction's receipt. If the batch differs, check the campaign and intent fingerprint against the saved receipt. Only the first writer may rewrite the record or announce a new commit. If another writer already committed it, take over the confirmed events as well. A read that stops before the receipt leaves the answer intact and the host waiting to retry. A position alone identifies no order. Never return another writer's receipt to an order without an ID.
4. Publish confirmed events in order through the existing per-player view. Apply a private event to the host's state and show it only to the players allowed to see it. Keep an unverified suffix out of the live game.
5. If a write may have landed, use the recorded result to decide what happened. Rebuild the host before judging more orders. A failed or interrupted reply alone says nothing about whether the order cost money.

[Proposal decisions](campaignProposalLifecycle.RULES.md) have their own pending and retry states. The same commit rules apply to host commands, roster changes, salvage, battle consequences and snapshots.
