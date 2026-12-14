## ADDED Requirements

### Requirement: Development solo workspace ownership

The local development service SHALL issue a campaign-scoped HttpOnly credential before wizard enrollment. It SHALL validate pilot assignments and resolve each canonical design or supported saved biped revision on the source. Campaign, roster, construction copies, pilots and workspace binding SHALL commit together. Access to the operations route SHALL require the bound owner and workspace. A headless solo source alone SHALL confer no access to this route.

#### Scenario: Losing the creation response

- **WHEN** the same owner retries an identical enrollment after a lost reply
- **THEN** the original workspace remains available without registering a second roster
- **AND** another credential or different enrollment under that campaign ID cannot replace it

#### Scenario: Unsupported construction

- **WHEN** a submitted design, source, version, tonnage or assignment fails enrollment
- **THEN** no campaign, workspace, construction or pilot created by that attempt persists

#### Scenario: Existing screens attempt a conflicting write

- **WHEN** an ordinary campaign, force, assignment or pilot route would change an enrolled campaign, its protected force links or a named roster pilot
- **THEN** the route refuses the mutation, including removal of a deployed pilot or training an unassigned reserve
- **AND** regular campaigns and headless solo sources retain their independent behavior

#### Scenario: A saved battle predates an unreadable future selection

- **WHEN** a valid local snapshot still authenticates its owner but the campaign's future rule selection is unsupported
- **THEN** the owner can recover and settle the recorded battle or withdraw an unlaunched review
- **AND** the source refuses a new launch without substituting defaults or weakening journal verification

## MODIFIED Requirements

### Requirement: An accepted contract is written exactly once, by exactly one writer
The following acceptance rules apply to the ordinary contract market and co-op command route. The development solo workspace instead derives its operation offers from the saved campaign and records the selected contract with its review under the local owner. It SHALL NOT submit that selection through the co-op command route or apply it a second time in the browser.

Accepting a contract SHALL produce exactly one acceptance write. When the source commits an accept-contract command, the source's own campaign record -- its missions and its reduced remaining contract market -- and the compact accepted-contract ledger SHALL both follow from that single committed acceptance, and the client SHALL NOT additionally apply the acceptance to its local campaign. When the source refuses the command, including the refusal a campaign that is not on journal authority receives, no event SHALL be committed and the existing client-side acceptance remains the single write. A state in which both writes occur, or in which the compact ledger records an acceptance the source record does not, SHALL NOT be reachable. This is stated as an obligation rather than as a tolerated transitional divergence because a dual write is silent: nothing detects the two trees disagreeing. Routing an acceptance through the source command pipeline is scoped to co-op-hosted campaigns (PK-6-2b-single-player-seat, option (b)): a co-op host's contract acceptance SHALL be submitted as an accept-contract command through `POST /api/campaigns/[id]/commands` under that route's existing active-seat authorization. An ordinary single-player campaign has no co-op session and therefore no seat that route could authorize, so its acceptance SHALL NOT be submitted to `/commands`; it stays the client-side apply, which is its one acceptance write, persisted through the whole-envelope save under the row-version compare-and-swap that task 6.4 bridges. That single-player path is a recorded non-claim, not a delivered source-authority property: no single-player principal or seat is defined for that route, and defining one is future identity work named by the finding FN-ob2-identity-before-hosted-deployment.

#### Scenario: A committed acceptance produces both projections from one commit
- **GIVEN** a campaign whose source accepts an accept-contract command naming an offer the persisted source record holds
- **WHEN** the command commits
- **THEN** the compact accepted-contract ledger entry and the source record's mission and reduced remaining market SHALL both follow from that one commit
- **AND** the client SHALL NOT also apply the acceptance locally
- **AND** the compact ledger SHALL NOT hold an accepted contract the source record does not

#### Scenario: A refused acceptance leaves exactly one client write
- **GIVEN** a campaign the source refuses to command, including a campaign that is not on journal authority
- **WHEN** a contract acceptance is attempted
- **THEN** no acceptance event SHALL be committed
- **AND** the acceptance SHALL be applied once, client-side, exactly as it is applied today

#### Scenario: An offer the source record does not hold is refused, never trusted from the caller
- **GIVEN** an accept-contract command naming a `contractId` that is absent from the contract market held by the persisted source record body the command reads under its own prepared transaction
- **WHEN** the source processes that command
- **THEN** it SHALL refuse with a typed reason distinct from every rules refusal, so an offer that has not reached the source is distinguishable from an offer the rules reject
- **AND** it SHALL NOT derive the compact name or employer faction from a contract body supplied by the caller

#### Scenario: The first acceptance on a campaign reads its market without a prior private payload
- **GIVEN** a campaign that has never accepted a contract, so its stream carries no journal-private source payload at all
- **WHEN** an accept-contract command names an offer the persisted source record body holds
- **THEN** the source SHALL read that market from the source record body under the command's own prepared transaction and SHALL accept
- **AND** the absence of a prior private payload SHALL NOT be treated as an absent offer, because a replay of private rows has none to replay on a first acceptance

#### Scenario: A co-op host's acceptance is routed through the active-seat command route
- **GIVEN** a co-op-hosted campaign whose host holds an active campaign seat
- **WHEN** the host accepts a contract-market offer
- **THEN** the acceptance SHALL be submitted as an accept-contract command through `POST /api/campaigns/[id]/commands` under that route's existing active-seat authorization
- **AND** the committed and the refused outcomes SHALL each leave exactly one acceptance write, as the other scenarios of this requirement state

#### Scenario: An ordinary single-player acceptance stays a client apply and is recorded as a non-claim
- **GIVEN** an ordinary single-player campaign outside the development workspace, which has no co-op session and therefore no seat the command route could authorize
- **WHEN** the player accepts a contract-market offer
- **THEN** the acceptance SHALL be applied client-side and SHALL NOT be submitted to `/commands`
- **AND** it SHALL reach the server only through the whole-envelope save, whose row-version compare-and-swap and echo of the stored `sourceReplayFence` (task 6.4) refuse a stale write with a conflict carrying the current record instead of overwriting it
- **AND** no journal commit, command identity, or server-derived compact name or employer SHALL be claimed for it; a single-player principal and seat are future work named by FN-ob2-identity-before-hosted-deployment
