# Live campaign grants

- Each socket joins with its own applied cursor. An empty device starts at the first visible item, even when another device has acknowledged more.
- Keep one outstanding page per grant on each socket. A validated acknowledgement retires only the prefix this socket reported. Advance the private journal position only after the full page is acknowledged.
- Coalesce live wakes until acknowledgement or retry. Retry after one second and double the delay up to 30 seconds. Reset it on progress. A retry runs the scoped projector again and checks access before sending.
- Grants of one player that show different events are numbered apart, because one numbering would leave gaps on each device. Grants with equal scopes, and players with one view, share the numbering of the campaign's grant set. Numbering an earlier version shared between views stays with the one view it still fits (`sharedGrantNumbering.ts`).
- Bind the resolver to the grant (`depsForGrant`) before you project or acknowledge. A lookup that names no grant fails for a player with several views.
- After every journal read and before sending its page, check the grant and the delivery epoch again. A page numbered in a replaced epoch is dropped.
- A caught-up session reads nothing, so check its grant every 15 seconds and close the socket once the grant has expired or been revoked.
- A replacement join, disconnect, revocation or stale epoch stops the subscription and timer. A stale epoch sends only its new baseline.
- The replica accepts only its match, campaign and grant. Apply pages in order, acknowledge successful or duplicate ingests, and echo the server heartbeat after earlier frames finish.
- The replica repeats an unanswered join after 2, 4, 8 and 16 seconds and gives up 30 seconds after the last one. The first wait is longer than the first page retry, so a lost page is not fetched twice. It echoes no heartbeat until a delivery answers the join.
- On a new baseline a replica that holds items ends with `delivery-foreign-epoch`, because its stored stream keeps one epoch. An empty replica joins again from the start.
- A dial that has not opened after one heartbeat timeout closes with `source-silent`, so the replica can be opened again. From the open, and again from a new baseline on an empty replica, the join schedule is the only deadline until a delivery answers.
- Opening a socket leaves the replica connecting until the source answers its join. A matching delivery or heartbeat renews an established subscription. After one heartbeat timeout without either, the device closes with `source-silent`. A new connection resumes from the last stored position even if no close frame crossed the network.
