# Life of a guest proposal

`CampaignGmArbiter` holds one record per proposal id. `campaignProposalLifecycle.ts`
has the only table of moves (`PROPOSAL_TRANSITIONS`).

| Phase        | Event      | Caused by                                    | Next         |
| ------------ | ---------- | -------------------------------------------- | ------------ |
| (new id)     | submit     | guest, or the GM's HTTP command              | `checking`   |
| `checking`   | `refuse`   | the mechanical check fails                   | `settled`    |
| `checking`   | `queue`    | check passed, `host-review`                  | `queued`     |
| `checking`   | `commit`   | check passed, `auto-approve`                 | `committing` |
| `queued`     | `approve`  | GM                                           | `committing` |
| `queued`     | `veto`     | GM                                           | `settled`    |
| `queued`     | `timeout`  | the proposal's own timer                     | `settled`    |
| `queued`     | `close`    | the session ends                             | `settled`    |
| `committing` | `answered` | the host committed or refused                | `settled`    |
| `committing` | `threw`    | the commit failed, saved or not is not known | `unanswered` |

- An event that a phase does not list changes nothing. For the GM's decision and
  the timer that answer is `null`, and the socket says `unknown-proposal`.
- `settled` and `unanswered` have no way out. The id stays taken, so a repeated
  or changed proposal under the same id never commits.
- Only `queued` holds the proposal and a timer. Leaving it stops the timer.
- The move comes before anybody is told, so a listener that decides again gets
  `null`.
- `close` does not touch `committing`: that commit still answers its caller.
- `unanswered` tells the GM's caller through the error only. The guest gets no
  decision for it.
- If the mechanical check itself throws, the id stays in `checking` and stays taken.
