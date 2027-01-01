# Life of a guest proposal

`CampaignGmArbiter` holds one record per proposal id. `campaignProposalLifecycle.ts`
has the only table of moves (`PROPOSAL_TRANSITIONS`).

| Phase         | Event             | Caused by                                   | Next          |
| ------------- | ----------------- | ------------------------------------------- | ------------- |
| (new id)      | submit            | guest, or the GM's HTTP command             | `checking`    |
| `checking`    | `refuse`          | the mechanical check fails                  | `settled`     |
| `checking`    | `queue`           | check passed, `host-review`                 | `queued`      |
| `checking`    | `commit`          | check passed, `auto-approve`                | `committing`  |
| `queued`      | `approve`         | GM                                          | `committing`  |
| `queued`      | `veto`            | GM                                          | `settled`     |
| `queued`      | `timeout`         | the proposal's own timer                    | `settled`     |
| `queued`      | `close`           | the session ends                            | `settled`     |
| `committing`  | `answered`        | the host committed or refused               | `settled`     |
| `committing`  | `unread`          | the commit threw and the log cannot be read | `unconfirmed` |
| `unconfirmed` | `approve`, `veto` | GM; the log is asked first                  | `committing`  |
| `unconfirmed` | `answered`        | the arbiter's own retry could read the log  | `settled`     |
| `unconfirmed` | `unread`          | that retry could not; a longer wait follows | `unconfirmed` |
| `unconfirmed` | `close`           | the session ends                            | `settled`     |

- An event that a phase does not list changes nothing. For the GM's decision and
  the timer that answer is `null`, and the socket says `unknown-proposal`.
- `settled` has no way out. The id stays taken, so a repeated
  or changed proposal under the same id never commits.
- Only `queued` and `unconfirmed` hold the proposal and a timer. Leaving one stops its timer.
- The move comes before anybody is told, so a listener that decides again gets
  `null`.
- `close` does not touch `committing`: that commit still answers its caller.
- With `auto-approve` the check runs under the host's lock after the host caught up, so it judges the balance another
  process left. With `host-review` it runs outside the lock on the state the host holds, and the approval checks again.
- If the mechanical check itself throws, the id stays in `checking` and stays taken.

## A commit that throws

The error says nothing about the save, so the log is read for the order's intent id:

- **Saved:** the answer is `committed`, also when the GM vetoes it later.
- **Not saved:** the answer is `mechanically-rejected` with `not-saved`. Nothing was charged and the guest can propose again.
- **Cannot be read:** the proposal waits for the GM again as `unconfirmed`. The guest hears no decision, only the GM's own
  socket gets `STORE_FAILURE`. Approving again keeps the intent id, so the host answers a saved order from its receipt
  and never charges twice. Without a decision the arbiter reads the log again by itself, at the host's own intervals
  (250 ms, then doubling up to 30 s), and tells everybody the result as it does after a timeout. There is no veto for
  running out of time in this phase.
- The host catches up with its log before it answers (`CampaignMatchHost.committedAnswer`) and before its next order, so a
  saved order is published before the decision, and the next one is judged on what was saved.
- After `close` nobody can decide again. `session-closed` for an `unconfirmed` proposal does not say whether it was saved.

## The game master's own order

The game master's own order may also have reached the log without an answer.
The host schedules a read under the writer lock even when no further order or
join arrives. It publishes the verified difference once. A successful earlier
read or the end of the session cancels the scheduled read.

The connection that sent the order stays open and is answered from the log, by the order's own intent id
(`commitAnsweredOrder` in `bindCampaignSyncConnection.ts`):

| The log                                                                       | Answer to the sender                        |
| ----------------------------------------------------------------------------- | ------------------------------------------- |
| holds the order                                                               | the event first, then `IntentAck`           |
| was read and does not hold it                                                 | `INVALID_INTENT`, `not-saved`               |
| cannot be read yet                                                            | nothing until one of the other rows is true |
| contradicts itself until the host stops trying, or its receipt cannot be read | `STORE_FAILURE`, `order-save-unconfirmed`   |

- Silence while it cannot be read is deliberate. The game master's page takes any other error than `STORE_FAILURE` as the
  end of an order it sent once, and the next press would be a second order under a new id, so both could be paid.
- `STORE_FAILURE` leaves the order open on that page (`coopHostIntent.ts`). It says "may be saved", never "refused", and
  only the same intent sent again settles it.
- The same order sent again meanwhile waits too and gets the same answer. Any other order is not tried: it gets `not-saved`.
- A sender who left is not answered, and nobody else hears of the order. The event is published all the same.
- Only a failure that may leave something unread in the log is treated like this. Any other still ends the connection.

## What ends the guest's wait

The guest's page (`submitGuestProposalOverTransport`) shows a proposal as waiting until one of these arrives for its own id.
A frame that names another id, or none, changes nothing.

| The server says                                   | The page                                                   |
| ------------------------------------------------- | ---------------------------------------------------------- |
| a decision other than `pending`                   | shows it                                                   |
| `MATCH_PAUSED`                                    | waits, and sends the same proposal again on `MatchResumed` |
| `STORE_FAILURE`                                   | waits: the order may be saved, and its decision follows    |
| `INVALID_INTENT` (an older server, for a used id) | ends it as `session-closed`                                |
| any other error                                   | ends it with the reason in words                           |

- Any other error is above all `CAMPAIGN_NOT_CONVERGED`, `AUTH_REJECTED` or `PROJECTION_REBUILDING`.
- The page does not send a refused proposal again by itself. The player may, which makes a new proposal with a new id.
- A lost connection does not end the wait while the page is still connecting again.
