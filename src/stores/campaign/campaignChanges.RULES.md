# Following a saved campaign

The ordinary authorized campaign response offers change notices for one
campaign and server instance, and so does the answer to an adoption.
Without that offer the window starts no change
subscription. Only a source row may subscribe. A live co-op host must also hold
the remembered host's unexpired sign-in. A host who signed in after opening
the row may check for support with one authenticated read for that sign-in
and visit. This read only discovers the offer. It never installs a campaign
or acknowledges a revision. A guest or shared replica keeps its own projection.

- The next request's `after` is the version installed in this window's save
  store, with the same campaign, instance and metadata. A notice can prompt
  a check of an outstanding write. It never supplies a save token, journal
  revision, replay fence, roster or campaign contents.
- [Write receipts](campaignWriteReceipt.ts) are verified independently of
  the waiting save queue. An authorized answer proving that exact request
  at its submitted revision can acknowledge the save and preserve later
  edits. When that proof arrives with an even newer row, install the whole
  row only if the campaign, edit counter and roster still match the sent
  copy. Otherwise hold the local changes in conflict for the player.
- A refusal after a lost trade reply cannot rule out the first save. The
  source checks every save ID of the trade together, on the same campaign,
  server instance and root force. If none was stored, the source reserves
  those IDs in the same transaction so even a late copy cannot charge the
  player. This leaves the campaign and its version unchanged. The page can
  undo a trade only after a matching refusal. A stored trade is confirmed
  on the same visit without repeating the action. An unknown answer leaves
  the trade pending.
- A clean page reads the ordinary row with the advertised minimum version.
  Wait for local edits, a save, a day advance or a conflict to settle.
  Preserve any edit made during that read. A repeated server notice never
  starts a save. A same-browser announcement can wake the same guarded
  read early. It retains the existing option to save a dirty solo copy and
  tell the player of a refusal.
- Each visible visit has at most one subscription request or retry outstanding. A lost
  answer, an expired request or a rejected record leaves the cursor in
  place. Reconnect with that cursor and back off on failures. A denial,
  incompatible reader, missing row or changed source stops polling until a
  new binding or authorization. Hide, disconnect, switch and teardown
  cancel the current request and invalidate even a late answer.
