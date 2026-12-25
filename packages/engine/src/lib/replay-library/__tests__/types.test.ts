/**
 * Compile-time + runtime assertions for the replay-library type primitives.
 * Per add-replay-library PR 1 — proves the enum has exactly the five expected
 * variants and the discriminated union narrows correctly on `replaySource`.
 *
 * `link-encounters-to-replays` PR 1 grew the enum from 4 → 5 by adding
 * `ReplaySource.Encounter` so encounter sessions can persist into the
 * Replay Library alongside swarm / quick / pvp / campaign rows. The
 * narrowing tests double as a regression guard: if a future PR adds a
 * sixth variant to `ReplaySource` without updating `IReplayManifestEntry`,
 * the exhaustiveness check below fails compilation immediately.
 */

import { ScenarioTemplateType } from '@/types/encounter/EncounterInterfaces';
import { GameSide, ReplaySource } from '@/types/gameplay';

import type {
  ICampaignReplayManifestEntry,
  IEncounterReplayManifestEntry,
  IPvPReplayManifestEntry,
  IQuickReplayManifestEntry,
  IReplayManifestEntry,
  ISwarmReplayManifestEntry,
} from '../types';

describe('ReplaySource enum', () => {
  it('has exactly five variants', () => {
    // Object.values on a string-valued enum returns the value strings.
    const values = Object.values(ReplaySource).sort();
    expect(values).toEqual(['campaign', 'encounter', 'pvp', 'quick', 'swarm']);
  });

  it('variant string values match filesystem partition directory names', () => {
    // Each enum value is the partition directory name verbatim — the writer
    // path layer reads `entry.replaySource` and uses it as a directory
    // segment without translation.
    expect(ReplaySource.Swarm).toBe('swarm');
    expect(ReplaySource.Quick).toBe('quick');
    expect(ReplaySource.PvP).toBe('pvp');
    expect(ReplaySource.Campaign).toBe('campaign');
    expect(ReplaySource.Encounter).toBe('encounter');
  });
});

describe('IReplayManifestEntry discriminated union', () => {
  // Typed fixtures — if the union shape drifts, these stop compiling.
  const swarmFixture: ISwarmReplayManifestEntry = {
    id: 'sim-1',
    replaySource: ReplaySource.Swarm,
    path: 'swarm/sim-1.jsonl',
    createdAt: '2026-05-07T12:00:00.000Z',
    turns: 7,
    winner: GameSide.Player,
    bvTotal: 4500,
    configName: 'duel-3kbv-temperate',
    seed: 42,
    batchTimestamp: '2026-05-07T11-58-00-000Z',
  };

  const quickFixture: IQuickReplayManifestEntry = {
    id: 'quick-1',
    replaySource: ReplaySource.Quick,
    path: 'quick/quick-1.jsonl',
    createdAt: '2026-05-07T12:01:00.000Z',
    turns: 5,
    winner: GameSide.Opponent,
    bvTotal: 3200,
    playerSide: GameSide.Player,
    aiVariant: 'aggressive-v2',
  };

  const pvpFixture: IPvPReplayManifestEntry = {
    id: 'pvp-1',
    replaySource: ReplaySource.PvP,
    path: 'pvp/pvp-1.jsonl',
    createdAt: '2026-05-07T12:02:00.000Z',
    turns: 9,
    winner: null,
    bvTotal: 5000,
    opponentName: 'Strazz',
    matchId: 'match-77',
  };

  const campaignFixture: ICampaignReplayManifestEntry = {
    id: 'camp-1',
    replaySource: ReplaySource.Campaign,
    path: 'campaign/camp-1.jsonl',
    createdAt: '2026-05-07T12:03:00.000Z',
    turns: 12,
    winner: GameSide.Player,
    bvTotal: 7800,
    campaignId: 'campaign-alpha',
    missionId: 'mission-3',
    difficulty: 'veteran',
  };

  const encounterFixture: IEncounterReplayManifestEntry = {
    id: 'enc-1',
    replaySource: ReplaySource.Encounter,
    path: 'encounter/enc-1.jsonl',
    createdAt: '2026-05-07T12:04:00.000Z',
    turns: 8,
    winner: GameSide.Opponent,
    bvTotal: 6400,
    encounterId: 'encounter-alpha',
    encounterName: "Wolf's Dragoons vs Clan Jade Falcon",
    templateType: ScenarioTemplateType.Skirmish,
    playerForceSummary: "Wolf's Dragoons (3200 BV, 4 units)",
    opponentSummary: 'Clan Jade Falcon (3200 BV, 4 units)',
  };

  it('exhaustive switch covers every variant (compile-time guard)', () => {
    // The `assertNever` helper makes a missing variant a compile error.
    // If a future PR adds `ReplaySource.LANCoop` to the enum without
    // updating `IReplayManifestEntry`, this switch ceases to compile.
    function describeEntry(entry: IReplayManifestEntry): string {
      switch (entry.replaySource) {
        case ReplaySource.Swarm:
          return `swarm:${entry.configName}`;
        case ReplaySource.Quick:
          return `quick:${entry.aiVariant}`;
        case ReplaySource.PvP:
          return `pvp:${entry.opponentName}`;
        case ReplaySource.Campaign:
          return `campaign:${entry.missionId}`;
        case ReplaySource.Encounter:
          return `encounter:${entry.encounterId}`;
        default: {
          const _exhaustive: never = entry;
          return _exhaustive;
        }
      }
    }

    expect(describeEntry(swarmFixture)).toBe('swarm:duel-3kbv-temperate');
    expect(describeEntry(quickFixture)).toBe('quick:aggressive-v2');
    expect(describeEntry(pvpFixture)).toBe('pvp:Strazz');
    expect(describeEntry(campaignFixture)).toBe('campaign:mission-3');
    expect(describeEntry(encounterFixture)).toBe('encounter:encounter-alpha');
  });
});
