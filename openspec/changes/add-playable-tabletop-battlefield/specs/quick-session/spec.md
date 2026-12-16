## MODIFIED Requirements

### Requirement: Quick Game Results

A completed Quick Game SHALL show its outcome, turns, damage and unit losses. The player SHALL be able to return to setup with their units or choose a new force. Neither action SHALL start combat before the player reviews the next setup.

#### Scenario: Reach results from a finished skirmish

- **GIVEN** the active tactical session in this browser's Quick Game has the same nonempty ID as the displayed match
- **WHEN** the player reaches victory or the stored match report
- **THEN** the page SHALL offer Quick Game Results alongside Watch Replay
- **AND** the matching Quick Game SHALL show the MVP unit designation without an unknown pilot placeholder, and the match table SHALL omit the campaign XP column

#### Scenario: An encounter or an older match has no matching Quick Game

- **GIVEN** the Quick Game is absent or refers to another match
- **WHEN** the player opens a victory screen or match report
- **THEN** the page SHALL omit the Quick Game Results link and preserve the existing report and campaign actions

#### Scenario: Play again with the same units

- **WHEN** the player selects Play Again (Same Units)
- **THEN** setup SHALL retain the player force and scenario settings, with fresh unit instances and cleared battle damage
- **AND** the new game SHALL have no completed result, active tactical session or generated opponent

#### Scenario: Start a different force

- **WHEN** the player selects Play Again (New Force)
- **THEN** setup SHALL start with a new empty force and default settings

### Requirement: Quick Game Event Log Persistence

A quick game whose store contains `GameEnded` SHALL write its full log to `simulation-reports/quick/<gameId>.jsonl`, triggered by the `QuickGameResults` mount/finalize lifecycle without blocking the results render. Format matches swarm output: one JSON `IGameEvent` per line, `\n` separator, no trailing newline, increasing `sequence`, payloads not re-sorted, filtered or transformed.

After writing, it SHALL append an `IQuickReplayManifestEntry` to `simulation-reports/replay-index.json`: `id`=`gameId`, `path`=`'quick/<gameId>.jsonl'`, `createdAt`=ISO 8601 write time, `turns`=count of `turn_started` (fallback `0`), `winner`=`GameEnded.payload.winner` (`null` for draws), `bvTotal`=sum of unit BVs in `GameCreated`, `playerSide`=the player's `GameSide`, `aiVariant`=the AI variant in use.

The persistence ID SHALL be the battle ID in the opening GameCreated event when that opening records house rules. A legacy record without that opening SHALL keep the Quick Game wrapper ID. The server's admission and duplicate checks SHALL remain authoritative.

#### Scenario: The setup and the completed battle have different IDs

- **GIVEN** a completed game with a rules-bearing opening whose battle ID differs from the setup ID
- **WHEN** Results submits the replay to the library, then reloads and submits it again
- **THEN** both requests SHALL use the opening battle ID and preserve the event sequence
- **AND** the second successful request SHALL leave one library entry for the battle

#### Scenario: Quick game persists on completion

- **WHEN** a quick game at `GameEnded` reaches `QuickGameResults`
- **THEN** `simulation-reports/quick/<gameId>.jsonl` SHALL exist with one JSON `IGameEvent` per line in `sequence` order and no trailing newline

#### Scenario: Quick game manifest entry is appended

- **WHEN** persistence finishes
- **THEN** `replay-index.json` SHALL gain one entry with `replaySource: ReplaySource.Quick`, `id`=`gameId` and `path`=`'quick/<gameId>.jsonl'`

#### Scenario: Persistence does not block results render

- **GIVEN** a slow disk
- **THEN** the damage matrix and summary tabs SHALL render without waiting for the write
- **AND** the write SHALL be observable through its promise/effect lifecycle and SHALL NOT throw a render-blocking error

#### Scenario: Quick game events carry replaySource=quick

- **THEN** every parsed line of a persisted quick log SHALL have `replaySource: ReplaySource.Quick`, or `undefined` for events from a quick game started under the legacy path
