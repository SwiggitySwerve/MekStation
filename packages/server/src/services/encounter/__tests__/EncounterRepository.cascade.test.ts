import { EncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';

/**
 * Insert a raw encounter row directly via SQL — bypasses
 * `repository.createEncounter` so we can drop a stored forceId in BEFORE
 * the cascade test runs (createEncounter doesn't accept playerForce on
 * create — it's set via update). Keeps the fixtures compact.
 */
function insertEncounterRow(input: {
  id: string;
  name: string;
  status: EncounterStatus;
  playerForceJson?: object | null;
  opponentForceJson?: object | null;
  victoryConditions?: unknown[];
}): void {
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();
  const map = {
    radius: 6,
    terrain: 'clear',
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  };
  db.prepare(
    `INSERT INTO encounters (
      id, name, description, status, template,
      player_force_json, opponent_force_json, opfor_config_json,
      map_config_json, victory_conditions_json, optional_rules_json,
      game_session_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.name,
    null,
    input.status,
    null,
    input.playerForceJson ? JSON.stringify(input.playerForceJson) : null,
    input.opponentForceJson ? JSON.stringify(input.opponentForceJson) : null,
    null,
    JSON.stringify(map),
    JSON.stringify(input.victoryConditions ?? []),
    JSON.stringify([]),
    null,
    now,
    now,
  );
}

describe('EncounterRepository.clearForceReference (cascade)', () => {
  let repository: EncounterRepository;
  const read = (id: string) => repository.getEncounterById(id)!;

  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();

    repository = new EncounterRepository();
    repository.initialize();
  });

  afterEach(resetSQLiteService);

  it('clears multiple encounters across both player and opponent slots', () => {
    insertEncounterRow({
      id: 'enc-a',
      name: 'A — player ref',
      status: EncounterStatus.Draft,
      playerForceJson: {
        forceId: 'force-shared',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });
    insertEncounterRow({
      id: 'enc-b',
      name: 'B — opponent ref',
      status: EncounterStatus.Draft,
      opponentForceJson: {
        forceId: 'force-shared',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });
    insertEncounterRow({
      id: 'enc-c',
      name: 'C — both refs',
      status: EncounterStatus.Draft,
      playerForceJson: {
        forceId: 'force-shared',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
      opponentForceJson: {
        forceId: 'force-shared',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });

    const result = repository.clearForceReference('force-shared');

    expect(result.affectedEncounterIds).toHaveLength(3);
    expect(result.affectedEncounterIds).toEqual(
      expect.arrayContaining(['enc-a', 'enc-b', 'enc-c']),
    );

    // Both slots NULL across the board
    expect(read('enc-a').playerForce).toBeUndefined();
    expect(read('enc-c').playerForce).toBeUndefined();
    expect(read('enc-b').opponentForce).toBeUndefined();
    expect(read('enc-c').opponentForce).toBeUndefined();
  });

  it('no-op cascade when forceId is referenced nowhere', () => {
    insertEncounterRow({
      id: 'enc-untouched',
      name: 'Untouched',
      status: EncounterStatus.Draft,
      playerForceJson: {
        forceId: 'force-other',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });

    const result = repository.clearForceReference('force-does-not-exist');

    expect(result.affectedEncounterIds).toEqual([]);
    // Untouched row still has its player force ref intact
    expect(read('enc-untouched').playerForce).toMatchObject({
      forceId: 'force-other',
    });
  });

  it('Launched encounter that still retains an opponent stays Launched', () => {
    // The widening only fires when BOTH forces are cleared. A launched
    // encounter that still has an opponent stays launched — the cascade
    // cleared one slot, the encounter retains a referenced opponent, status
    // is preserved.
    insertEncounterRow({
      id: 'enc-launched-half',
      name: 'Launched Half',
      status: EncounterStatus.Launched,
      playerForceJson: {
        forceId: 'force-Z',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
      opponentForceJson: {
        forceId: 'force-other-opp',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });

    repository.clearForceReference('force-Z');

    expect(read('enc-launched-half').playerForce).toBeUndefined();
    // opponent still set; status preserved
    expect(read('enc-launched-half').status).toBe(EncounterStatus.Launched);
  });

  it('Completed encounter NEVER demotes even when both forces cleared', () => {
    insertEncounterRow({
      id: 'enc-completed',
      name: 'Completed',
      status: EncounterStatus.Completed,
      playerForceJson: {
        forceId: 'force-W',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
      opponentForceJson: {
        forceId: 'force-W',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });

    repository.clearForceReference('force-W');

    // Both refs cleared, but status remains Completed (history is fixed).
    expect(read('enc-completed').playerForce).toBeUndefined();
    expect(read('enc-completed').status).toBe(EncounterStatus.Completed);
  });

  it('wraps the cascade in db.transaction for atomic rollback semantics', () => {
    // Structural assertion: clearForceReference uses the better-sqlite3
    // `db.transaction(...)` API for the UPDATE+recompute pass, which
    // guarantees rollback on any throw. We spy on `db.transaction` and
    // assert it gets called exactly once per cascade invocation.
    insertEncounterRow({
      id: 'enc-txn',
      name: 'Txn Witness',
      status: EncounterStatus.Draft,
      playerForceJson: {
        forceId: 'force-T',
        forceName: '',
        totalBV: 0,
        unitCount: 0,
      },
    });

    const db = getSQLiteService().getDatabase();
    const txnSpy = jest.spyOn(db, 'transaction');

    repository.clearForceReference('force-T');

    expect(txnSpy).toHaveBeenCalledTimes(1);
    txnSpy.mockRestore();
  });
});
