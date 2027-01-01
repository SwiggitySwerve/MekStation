/**
 * A hosted contract battle on the generated map of its site: what the host
 * sends, what every player's battle opens with, and the link to the host's own
 * encounter.
 */
import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { battleSetup } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { onItsSite } from '@/lib/campaign/encounter/missionBoard';
import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import { guaranteeFaults } from '@/utils/gameplay/battlefield/guarantees';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import {
  CONVOY_INTERDICTION,
  convoyDeployRow,
} from '@/utils/gameplay/convoy/convoy';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import {
  createEncounterGrid,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { CrewBattle, type CrewSocket } from './coopUnitControl.test-helpers';

let battle: CrewBattle;
beforeEach(() => resetEncounterRepository());
afterEach(() => battle?.dispose());

/** The hexes this player's browser opened the battle with, hidden or not. */
function hexesSentTo({ frames }: CrewSocket): unknown {
  const found: unknown[] = [];
  JSON.parse(JSON.stringify(frames), (key, value) => {
    if (key === 'hexTerrain') found.push(value);
    return value;
  });
  return found[0];
}

it.each([
  ['with everything seen', 'probe', false],
  ['with hidden information', 'probe', true],
  ['of a convoy', CONVOY_INTERDICTION, false],
  ['of a hidden convoy', CONVOY_INTERDICTION, true],
])(
  'opens on the host’s map for everybody, a battle %s',
  async (_name, scenarioType, hidden) => {
    const contractBattle = {
      id: 'scn-1',
      forceId: 'lance-1',
      role: CombatRole.PATROL,
      enemy: 'Kurita',
      scenarioType,
      isAttacker: true,
      conditions: {},
      strengthPercent: 100,
      offeredOn: '3025-01-03',
      dueOn: '3025-01-10',
      site: await galateaSite(),
    };
    const setup = battleSetup(contractBattle, 4);
    const { mapConfig, note } = await onItsSite(
      setup.mapConfig,
      contractBattle,
      4,
      { hidden },
    );
    expect(note).toBeUndefined();
    expect(mapConfig.origin).toBeDefined();
    const encounter = { ...setup, mapConfig, optionalRules: [] };

    // The server accepts what is sent, and it says nothing of the origin.
    const { config } = CreateMultiplayerMatchBodySchema.parse({
      layout: '1v1',
      config: {
        ...coopMissionMatchConfig(encounter),
        fogOfWar: hidden,
        ...(hidden && { fogDetail: 'contact' }),
      },
    });
    expect(JSON.stringify(config)).not.toMatch(/origin|recipe/);
    const { board } = mapConfig;
    expect(config.board).toEqual(board);

    battle = await CrewBattle.open({
      mapRadius: board!.radius,
      meta: (meta) => ({
        ...meta,
        config: { ...meta.config, ...config },
      }),
    });
    const { radius } = mapConfig;
    const expected = seedHexTerrainFromGrid(
      createEncounterGrid({ radius, board }),
    );
    for (const player of ['host', 'guest'])
      expect(hexesSentTo(battle.sockets.get(player)!)).toEqual(expected);
    // Every side can cross it from the row the server starts it on.
    const size = hexagonOf(radius);
    const row = hidden
      ? hiddenDeployRow(radius)
      : convoyDeployRow(config.mission, radius);
    expect(guaranteeFaults(board!.hexes, size, startRowsOf(size, row))).toEqual(
      [],
    );

    // The host's own encounter keeps the origin and still fits the match.
    const repository = getEncounterRepository();
    const { id } = repository.createEncounter({ name: 'Hosted' });
    repository.updateEncounter(id!, encounter);
    expect(repository.getEncounterById(id!)?.mapConfig.origin).toEqual(
      mapConfig.origin,
    );
    expect(
      linkHostedEncounter(
        getSQLiteService().getDatabase(),
        {
          encounterId: id!,
          matchId: 'coop-match-1',
          campaignId: 'campaign-1',
          sessionId: 'session-1',
          missionId: 'mission-1',
          contractId: 'contract-1',
          scenarioId: 'scn-1',
          requestFingerprint: 'fingerprint-1',
        },
        { active: true, config },
      ),
    ).toMatchObject({ kind: 'created' });
  },
);
