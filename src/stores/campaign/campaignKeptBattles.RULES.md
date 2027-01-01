# Whose result a battle is

A battle that is fought in one go (Settle Without Playing, Auto-Resolve) belongs
to the campaign it was launched for, whichever campaign is open when its writes
end. `campaignKeptBattles.ts` owns the way from the battle to that campaign.

1. The unit list of the launch is made before the first request, while the
   campaign is open. With another campaign open by then nothing is sent and the
   battle counts as not fought.
2. The whole log, the launch record (campaign and unit list, link not confirmed)
   and a receipt `pending` go into the browser's match log, the receipt in one
   write with the last event. Only then is the server asked to link the battle,
   and after that to complete the encounter. So an encounter this browser linked
   or completed always has its battle here.
3. The outcome bus names the campaign. The campaign store refuses a result of
   another campaign, and one while none is open. This also holds for a battle
   that is played: its own receipt stays `pending`.
4. The receipt is `acknowledged` once two things are true: the campaign has the
   result, stored in the browser or confirmed by the server, and the server has
   completed the encounter, or says that it is deleted or another battle's. The
   engine reports only the first; `closeTakenBattle` then asks for the second.
   The result does not wait for it: a server that completes nothing leaves the
   receipt open and the damage counted, and the next delivery asks again. A
   result the campaign already has, applied, decided otherwise, or went back to
   before (`lostBattleIds`) is dropped by its own checks
   (`enqueueCampaignOutcome`), so delivering twice counts once.
5. Opening a campaign delivers what waits for it, in the background. So does
   asking for the same battle again: it is finished, never fought a second time.
   A player who is still there sees the battle at once, with a notice that its
   result is kept. With other units it is not prepared again either, also while
   its launch is still being stored (`launchesBeingStored.ts`). A launch the
   server refused was not fought. Every new battle of the campaign waits for all
   of this before it reads what its units have left. It does not start when a
   result cannot be brought now; that result stays kept. When its log can never
   be read (`UnreadableBattle`), only the units and people who were in it stay
   home, and that battle is not fought again.
6. The server says which battle an encounter has. A kept battle that another one
   replaced there is dropped only when that exact encounter names a different
   linked battle and is launched or completed. An incomplete answer keeps the
   receipt for another try. When the server reports a deleted encounter, the
   campaign's own checks decide whether to count its battle. All this is for a
   battle whose link was confirmed; rule 8 has the others.

7. A battle to play or watch keeps its launch record too, made before the first
   request, but under its own name (`playedLaunch`): it publishes its own result.
   Opening the campaign restores the unit list of each such battle that is in
   progress or whose result waits, on the campaign or as a receipt, unless the
   campaign has it, has counted the battle, or would have dropped the list by its
   age. A result that waits has no age. The list goes again when another battle
   replaced this one. A battle that ended while its campaign was closed is
   delivered by rule 5, with this list.

8. When the answer to the link is lost, the server is asked who has the
   encounter. If it is this battle, the launch goes on; if not, or without an
   answer, the launch fails and the receipt stays. Until the link is confirmed
   (`linkConfirmed`) the battle counts only when the server names it as the one
   of its encounter. An unanswered question stops new battles, as in rule 5. An
   encounter that has no battle, has another one in progress or is gone counts
   nothing and stops nothing; the receipt stays, as the link may still arrive.
   It is closed when the encounter was completed with another battle, or when the
   server refused the link. Only the first try of a launch replaces an earlier
   battle: a retry leaves the encounter to a battle that has it by then.

A battle outside a campaign has no launch record and no receipt.

Limits: the log is in the browser that fought the battle. Another device cannot
finish it, and it is gone when the browser's data are deleted before the
campaign was opened again.
