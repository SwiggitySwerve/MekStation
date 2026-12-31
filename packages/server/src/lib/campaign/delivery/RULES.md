# Live campaign grants

- Each socket joins with its own applied cursor. An empty device starts at the first visible item, even when another device has acknowledged more.
- Keep one outstanding page per grant on each socket. A validated acknowledgement retires only the prefix this socket reported. Advance the private journal position only after the full page is acknowledged.
- Coalesce live wakes until acknowledgement or retry. Retry after one second and double the delay up to 30 seconds. Reset it on progress. A retry runs the scoped projector again and checks access before sending.
- A replacement join, disconnect, revocation or stale epoch stops the subscription and timer. A stale epoch sends only its new baseline.
- The replica accepts only its match, campaign and grant. Apply pages in order, acknowledge successful or duplicate ingests, and echo the server heartbeat after earlier frames finish.
