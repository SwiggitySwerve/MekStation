# Home guests and devices

@spec [Joining and returning](../../../../../docs/OWNER-DECISIONS.md#joining-and-returning) and [R2, R4 and R5](../../../../../docs/OPEN-WORK.md#a-smooth-evening)

The host opens one home network for one game. Anyone on that network can ask to join. The connection uses HTTP, so use it only on a trusted network.

## Joining

- The code or picture code admits a guest to one game. A saved return keeps that game through corrections, approval requests and Enter Code, even while the host shares only designs. Every successful battle entry names the match on the board URL, even when the listener still uses its original room code. A spent one-use link cannot identify a game. Only an explicit choice of the current game can switch the guest to a different battle. That choice names the game offered at the time, even if the host switches again before the guest follows the link or retries. The guest book keeps the newest session digest for each player and match. Returning with a valid cookie preserves the session and its original 60-day deadline.
- A browser proves possession of a random secret in an HttpOnly cookie. The host keeps only its digest. A friend's MekStation signs a fresh challenge bound to the host address and port, game and display name. The host verifies the signature before accepting the request.
- Compare the check word on both screens. It identifies a pending request for two minutes. Only the host can press Allow. Once approved, the device has two minutes to collect its session once. A word, name or address alone grants no access. Decline, expiry and a missed pickup give the guest the same neutral reply. Ask to Join retries the chosen game. A code admits a new guest to an open lobby or a shared campaign. Until pickup, the same approved device can ask again for its one uncollected place on this listener. A browser that supplies the right code for that open lobby or campaign uses the same reservation. On a friend's MekStation, once the check word appears, a stopped or interrupted request retries through Ask to Join. The app keeps the selected game and separates a new invitation from that retry because a code alone cannot identify this device's uncollected place. A valid returning session takes precedence. Collection, Forget or expiry of the guest session ends that reservation. A new request never replaces a collected guest or moves a battle seat automatically.
- A remembered device may join later lobbies. Only a valid session or an explicit transfer by the host admits an existing player to a running battle. A session belongs to the device that asked for it, or to the remembered browser that used a code, so Forget revokes these sessions across games and closes their connections. It cannot recognize a friend's MekStation that joined with a code, or a browser whose session is older than its approval, until that browser uses a code again. Those guests stay until Turn Off. Turn Off closes the listener and cancels requests while preserving remembered devices.

## Moving an away guest

The host chooses an absent human guest in a running home battle. A connected guest counts as present until the battle confirms the away mark. Allow checks this again when the host decides. The first host, current host, local players, computer seats, spectators and co-op missions are excluded.

The listener suspends the old session, discards passes and closes the old transports. The guest book replaces the session digest and binds it to the new device in the same transaction as the history note. If the write fails, the previous session remains valid and the host can retry. If pickup fails after the commit, the host can approve the same device for that same seat again without a second note. Every waiting battle order checks the saved session when it reaches the front of the match queue. Losing a connection alone keeps that session valid.

The server records a public device change using only the player's public name before it releases the new session. The original match header and prior events remain intact. Older versions receive an update notice before downloading a finished record containing this event. A withheld record stays withheld.

## Storage

Before first use of the device table, the server saves and verifies both SQLite databases together in a private `before-home-devices-*` directory beside the matches database. A failed backup prevents the table from being created. Desktop exports exclude guest and device credentials. An app from before the device table leaves its rows in an export; the import removes them from its unpacked copy. Such an app cannot resume a running battle that contains a device change. It reports the unknown event and changes nothing in the file.

The listener and device tests cover admission, expiry, transfer and revocation. `ServerMatchHost.deviceOrders.test.ts` holds an order across a transfer on a real socket and verifies both the journal and the command receipt. `homeDeviceBook.test.ts` exercises the first backup on copies of an existing game.
