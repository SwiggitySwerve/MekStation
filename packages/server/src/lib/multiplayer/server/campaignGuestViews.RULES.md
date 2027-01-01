# Room delivery

A guest that requests `guestViews` on `CampaignJoin` confirms each installed view
with `CampaignViewApplied`. The server accepts only the outstanding identifier on
the same socket, campaign and verified seat. A quoted resume position and a
numeric `CampaignAck` cannot confirm installation. Legacy joins keep their
existing numeric acknowledgements.

- The guest receives only events its existing grants and campaign projection
  allow. Recheck membership, grant and audience on retry. Private journal gaps
  do not request missing events or disclose their contents.
- Deliver one view at a time per socket. Retry the same identifier after a lost
  view or receipt. A successful installation happens once. Bound the wait and
  live backlog, then request a fresh scoped connection.
- The client advances its resume position after the mirror and any required
  saved-record read succeed. A join snapshot carries the actual revision even
  when its wire sequence is -1. Only the authenticated opening can repair an
  equal-revision disagreement or go back to a lower revision, as after a
  restored save. It moves the resume position back too, and a tab that showed
  the replaced history reads the saved record again. No later frame, and no
  frame of a replaced socket, can go back.
- Day advance and scenario launch require one current connection for each
  required player using this protocol. A window is current once it has
  installed everything it was sent, whatever another window was handed. Other
  windows retry independently. A remaining window needs its own proof if the
  current one closes. The existing policy for absent participants still applies.
- A tab keeps one guest mirror. While it shows a different campaign, only that
  mirror may advance. Refresh its saved record before showing it again. A new
  shared campaign takes over only after the guest has joined successfully: its
  authenticated opening starts the mirror, also while hidden. The campaign on
  screen and its unsaved edits stay as they are, and a page shows the mirror
  only as the state of the mirror's own campaign.

## The game master

The game master's window asks for the same receipts on its own join, and the
server decides from the verified seat, never from the request, that it may see
every event.

- Its receipt means that the connection folded the view. The connection owns
  the fold, so it goes on while no page shows the campaign. What the fold holds
  goes on the open campaign at once, or waits until that campaign is open again
  and its unsaved money or standings are saved.
- Nothing waits for its receipts: they never hold up a day or a launch.
- A long backlog does not close its connection, because that pauses the
  session. Only a view that stays unanswered through the last retry does.
- An opening that goes back to an earlier revision replaces what it holds, and
  the saved campaign is read again.
- A failed read of the saved campaign holds no receipt back. The server's next
  heartbeat repeats the read, but not over an edit made since.
- A window that does not ask gets the plain stream, without retries.
