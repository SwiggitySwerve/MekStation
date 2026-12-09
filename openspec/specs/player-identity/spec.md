# player-identity Specification

## Purpose

Defines Player Identity requirements for Player Reference Model, Token-Based Authentication, Player Store Contract, and Player Id Bound to WebSocket, preserving the source-of-truth scope introduced by archived change add-player-identity-and-auth.
## Requirements
### Requirement: Player Reference Model

The system SHALL represent a networked player with an `IPlayerRef`
containing stable identifying fields sufficient for seat assignment,
display, and match history.

#### Scenario: Player ref shape

- **GIVEN** a player connects to the multiplayer server
- **WHEN** the server logs the player
- **THEN** the reference SHALL contain `playerId: string`,
  `displayName: string`, and optional `avatarUrl: string`
- **AND** `playerId` SHALL be of the form `pid_{base58-derived-from-
public-key}`

#### Scenario: Player id is deterministic from public key

- **GIVEN** a player with Ed25519 public key `K`
- **WHEN** `playerId` is derived
- **THEN** the result SHALL be identical for the same `K` across
  sessions and machines
- **AND** two different public keys SHALL produce different player ids

### Requirement: Token-Based Authentication

The system SHALL authenticate player connections via signed bearer
tokens. A valid token SHALL be required on all multiplayer endpoints
except the health check.

#### Scenario: Token structure

- **GIVEN** a player issues a token
- **WHEN** the token is inspected
- **THEN** it SHALL contain `playerId, issuedAt, expiresAt, publicKey,
signature`
- **AND** `signature` SHALL be an Ed25519 signature over the canonical
  string representation of `{playerId, issuedAt, expiresAt}`

#### Scenario: Server verifies token

- **GIVEN** an authenticated REST request with `Authorization: Bearer
<token>`
- **WHEN** the server's auth middleware runs
- **THEN** it SHALL verify the signature with the embedded public key
- **AND** it SHALL verify `expiresAt > now`
- **AND** it SHALL verify `playerId` is derived from `publicKey`

#### Scenario: Tampered token rejected

- **GIVEN** a token whose payload was altered after signing
- **WHEN** the server verifies it
- **THEN** signature verification SHALL fail
- **AND** the server SHALL respond `401 Unauthorized`

#### Scenario: Expired token rejected

- **GIVEN** a token whose `expiresAt` is in the past
- **WHEN** the server verifies it
- **THEN** verification SHALL fail with `reason: 'expired'`
- **AND** the server SHALL respond `401 Unauthorized`

### Requirement: Player Store Contract

The system SHALL provide a pluggable `IPlayerStore` interface that
persists player profiles and match participation history.

#### Scenario: Store interface

- **GIVEN** an `IPlayerStore` implementation
- **WHEN** the type is inspected
- **THEN** it SHALL expose `getOrCreatePlayer`, `updateProfile`,
  `recordMatchParticipation`
- **AND** every method SHALL return a `Promise`

#### Scenario: First-time connection bootstraps profile

- **GIVEN** a player with `playerId: pid_new` connecting for the first
  time
- **WHEN** the server processes the `SessionJoin`
- **THEN** `getOrCreatePlayer({playerId: 'pid_new', publicKey,
displayName, avatarUrl?})` SHALL be called
- **AND** the returned profile SHALL have `createdAt = now` and
  `lastSeenAt = now`

#### Scenario: Repeat connection updates lastSeenAt

- **GIVEN** an existing profile for `pid_abc` with `lastSeenAt` in
  the past
- **WHEN** the player reconnects
- **THEN** `lastSeenAt` SHALL be updated to the current timestamp
- **AND** the existing profile SHALL otherwise be preserved

### Requirement: Player Id Bound to WebSocket

The system SHALL attach the verified `playerId` to each WebSocket
connection at upgrade time and reject any subsequent message whose
`playerId` differs from the socket's bound identity.

#### Scenario: SessionJoin id must match socket

- **GIVEN** a WebSocket authenticated as `playerId: pid_a`
- **WHEN** the client sends `SessionJoin {playerId: 'pid_b', ...}`
- **THEN** the server SHALL respond `Error {code: 'UNAUTHORIZED'}`
- **AND** the socket SHALL be closed

#### Scenario: Intent id must match socket

- **GIVEN** an authenticated WebSocket for `pid_a`
- **WHEN** a `Intent {playerId: 'pid_b', ...}` message arrives
- **THEN** the server SHALL respond `Error {code: 'UNAUTHORIZED'}`
- **AND** no state SHALL be mutated

### Requirement: Token Rotation

The system SHALL support client-side token rotation so live matches
survive token expiry without losing the connection.

#### Scenario: Rotation on near-expiry

- **GIVEN** a client whose cached token expires in 4 minutes
- **WHEN** the client next makes a request
- **THEN** the client SHALL issue a new token before the request
- **AND** the request SHALL carry the fresh token

#### Scenario: Server accepts small clock drift

- **GIVEN** a token whose `issuedAt` is 5 seconds in the future
  (client clock ahead)
- **WHEN** the server verifies it
- **THEN** verification SHALL pass
- **AND** the drift SHALL be tolerated up to 10 seconds

### Requirement: Password-Verified Local Seat Token Mint

The server SHALL mint a local seat token only after verifying that seat's password on that request, SHALL sign with that seat's key a player token with the same payload, scope and verifier semantics as the primary mint route at that head, and SHALL apply a route-wide attempt window before key derivation, one in-flight mint per seat and a durable per-seat lockout after repeated failures. The attempt window SHALL NOT be keyed by a client address or any forwarded header. A second mint for a seat that already has a mint in flight SHALL be refused immediately with a retry-after, SHALL NOT be queued and SHALL NOT count as a failed password attempt. The per-seat lockout SHALL engage after 5 consecutive failed password attempts and SHALL last 60 seconds (Root-recommended defaults pending the owner answer, configurable only server-side); refusals of a locked seat SHALL NOT run key derivation. The failure count and the lock SHALL both be durable across restart; a successful mint and a re-provision SHALL clear both, and revocation SHALL NOT. A seat id alone SHALL NOT be a credential, and selecting a seat SHALL grant no role.

#### Scenario: Distinct stable principals

- **GIVEN** two provisioned seats and a primary vault identity
- **WHEN** a GM profile and two guest profiles mint, reload and reconnect
- **THEN** three distinct non-secret playerIds SHALL be verified by the unchanged token verifier
- **AND** renewal SHALL return the same playerId while the seat key is unchanged

#### Scenario: Brute force is throttled durably

- **GIVEN** a provisioned seat
- **WHEN** wrong passwords reach the lockout threshold
- **THEN** further mints for that seat, including with the correct password, SHALL be refused until the lockout expires
- **AND** the lockout SHALL survive a server restart

#### Scenario: Lockout threshold and clearing

- **GIVEN** a seat that has received 5 consecutive wrong passwords
- **WHEN** the operator revokes it, and later re-provisions it
- **THEN** the lock and failure count SHALL persist through the revoke and SHALL be cleared by the re-provision

#### Scenario: Second concurrent mint

- **GIVEN** a mint for a seat that is still deriving or signing
- **WHEN** a second mint for the same seat arrives
- **THEN** it SHALL be refused with a retry-after, not queued, and SHALL NOT count as a failed password attempt

### Requirement: Local Seat Revocation and Re-provision

Revocation SHALL be effective at the next mint or renewal; an already-issued seat bearer SHALL keep its original lifetime of at most one hour, with no immediate eviction or retroactive invalidation. A revoke or re-provision that completes while a mint is in progress SHALL prevent that mint from issuing a token. Re-provision SHALL generate a new key and therefore a new playerId, and the previous password SHALL stop working.

#### Scenario: Revoked seat keeps only its issued bearer

- **GIVEN** a seat bearer issued before the operator revokes the seat
- **WHEN** the guest requests another mint or renewal
- **THEN** the request SHALL be refused even with the correct password
- **AND** the issued bearer SHALL verify only until its original expiry

#### Scenario: Re-provision rotates the principal

- **GIVEN** a seat re-provisioned with a new password
- **WHEN** the guest uses the old password and then the new password
- **THEN** the old password SHALL fail and the new one SHALL mint a different playerId that requires ordinary membership admission

#### Scenario: Mint racing a revoke

- **GIVEN** a mint that has passed password verification
- **WHEN** a revoke or re-provision commits before the token is issued
- **THEN** no token SHALL be returned and the refusal SHALL be the same as for a revoked seat

### Requirement: Local Seat Routes Accept Only Loopback Same-Origin Requests

Every local-seat route SHALL refuse, before reading the body or deriving any key, a request whose Host is not a loopback literal (127.0.0.1, localhost or [::1], with an optional port), whose Origin header, when present, does not match the request's scheme and Host, or whose Sec-Fetch-Site header, when present, is neither same-origin nor none. This guard applies to the local-seat routes only and discharges nothing for the primary token or vault routes.

#### Scenario: Foreign Host is refused before the body

- **GIVEN** a request to a local-seat route whose Host is a non-loopback name, including a rebinding name whose Origin matches it
- **WHEN** it arrives with any body
- **THEN** it SHALL be refused before the body is parsed and no key derivation SHALL run

#### Scenario: Cross-site Origin is refused before key derivation

- **GIVEN** a request to a local-seat route on a loopback Host
- **WHEN** its Origin names another site or its Sec-Fetch-Site is cross-site or same-site
- **THEN** it SHALL be refused and no password SHALL be verified

### Requirement: Local Seat Credential Secrecy

Seat and operator passwords SHALL be accepted only in a POST body. Passwords, derived keys and seat private keys SHALL NOT appear in URLs, logs, error payloads, operation records, the campaign event journal, match history or any list or mint response. The seat private key SHALL be stored only encrypted under a key derived from the seat password with the existing vault KDF, and decrypted key material SHALL NOT outlive the request. Local-seat responses SHALL carry Cache-Control: no-store.

#### Scenario: Mints leave no secret behind

- **GIVEN** one failed and one successful mint and one provision
- **WHEN** the server log, the error payload, the operation records and the responses are inspected
- **THEN** none SHALL contain a password, derived key or private key, and the stored seat key SHALL be ciphertext
