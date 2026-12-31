# Room guest delivery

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
  equal-revision disagreement.
- Day advance and scenario launch require one current connection for each
  required player using this protocol. Other windows retry independently. A
  remaining window needs its own proof if the current one closes. The existing
  policy for absent participants still applies.
- A tab keeps one guest mirror. While it shows a different campaign, only that
  mirror may advance. Refresh its saved record before showing it again. A new
  shared campaign takes over only after the guest has joined successfully.
