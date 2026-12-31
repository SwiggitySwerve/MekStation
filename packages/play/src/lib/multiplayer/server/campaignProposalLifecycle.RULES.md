# Life of a guest proposal

`CampaignGmArbiter` holds one record per proposal id. `campaignProposalLifecycle.ts`
has the only table of moves (`PROPOSAL_TRANSITIONS`).

| Phase         | Event                        | Caused by                                   | Next          |
| ------------- | ---------------------------- | ------------------------------------------- | ------------- |
| (new id)      | submit                       | guest, or the GM's HTTP command             | `checking`    |
| `checking`    | `refuse`                     | the mechanical check fails                  | `settled`     |
| `checking`    | `queue`                      | check passed, `host-review`                 | `queued`      |
| `checking`    | `commit`                     | check passed, `auto-approve`                | `committing`  |
| `queued`      | `approve`                    | GM                                          | `committing`  |
| `queued`      | `veto`                       | GM                                          | `settled`     |
| `queued`      | `timeout`                    | the proposal's own timer                    | `settled`     |
| `queued`      | `close`                      | the session ends                            | `settled`     |
| `committing`  | `answered`                   | the host committed or refused               | `settled`     |
| `committing`  | `unread`                     | the commit threw and the log cannot be read | `unconfirmed` |
| `unconfirmed` | `approve`, `veto`, `timeout` | GM or timer; the log is asked first         | `committing`  |
| `unconfirmed` | `close`                      | the session ends                            | `settled`     |

- An event that a phase does not list changes nothing. For the GM's decision and
  the timer that answer is `null`, and the socket says `unknown-proposal`.
- `settled` has no way out. The id stays taken, so a repeated
  or changed proposal under the same id never commits.
- Only `queued` and `unconfirmed` hold the proposal and a timer. Leaving one stops its timer.
- The move comes before anybody is told, so a listener that decides again gets
  `null`.
- `close` does not touch `committing`: that commit still answers its caller.
- If the mechanical check itself throws, the id stays in `checking` and stays taken.

## A commit that throws

The error says nothing about the save, so the log is read for the order's intent id:

- **Saved:** the answer is `committed`, also when the GM vetoes or the timer runs out later.
- **Not saved:** the answer is `mechanically-rejected` with `not-saved`. Nothing was charged and the guest can propose again.
- **Cannot be read:** the proposal waits for the GM again as `unconfirmed`. The guest hears no decision, only the GM's own
  socket gets `STORE_FAILURE`. Approving again keeps the intent id, so the host answers a saved order from its receipt
  and never charges twice. A timeout asks the log, and waits another round while it cannot be read.
- The host catches up with its log before it answers (`CampaignMatchHost.committedAnswer`) and before its next order, so a
  saved order is published before the decision, and the next one is judged on what was saved.
- After `close` nobody can decide again. `session-closed` for an `unconfirmed` proposal does not say whether it was saved.

The game master's own order may also have reached the log without an answer.
The host schedules a read under the writer lock even when no further order or
join arrives. It publishes the verified difference once. A successful earlier
read or the end of the session cancels the scheduled read.
