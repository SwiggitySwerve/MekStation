/**
 * Row 2.1.7: the stored-log reader capability. The GET twin of
 * `SessionJoin.replayFidelityReaderMaxVersion`: absent or invalid means 1.
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */
import {
  isReplayLogAboveReaderMax,
  parseReplayFidelityReaderMax,
  readLogReplayFidelityVersion,
  REPLAY_FIDELITY_READER_MAX_QUERY,
  REPLAY_FIDELITY_READER_MAX_VERSION,
} from '@/types/gameplay/ReplayFidelityVersion';

const created = (payload: unknown) => ({ type: 'game_created', payload });
const futureVersion = REPLAY_FIDELITY_READER_MAX_VERSION + 1;
const turn = { type: 'turn_started', payload: {} };
const unstamped = [created({ config: {}, units: [] }), turn];
const stamped = (version: unknown) => [
  created({ replayFidelityVersion: version, config: {}, units: [] }),
  turn,
];

describe('stored-log reader maximum', () => {
  it('this build declares its reader maximum on the wire', () => {
    expect(REPLAY_FIDELITY_READER_MAX_QUERY).toBe('replayFidelityReaderMax=4');
  });

  it.each([
    ['2', 2],
    ['1', 1],
    ['3', 3],
    ['4', 4],
  ])('parses %j as %s', (value, expected) => {
    expect(parseReplayFidelityReaderMax(value)).toBe(expected);
  });

  it.each([
    undefined,
    '',
    '0',
    '-1',
    '1.5',
    '02',
    'two',
    ' 2',
    '9007199254740993',
    ['2', '2'],
    2,
  ])('reads absent or invalid %j as 1', (value) => {
    expect(parseReplayFidelityReaderMax(value)).toBe(1);
  });
});

describe('log version accessor', () => {
  it('reads a log without GameCreated, and an unstamped log, as 1', () => {
    expect(readLogReplayFidelityVersion([turn])).toBe(1);
    expect(readLogReplayFidelityVersion([])).toBe(1);
    expect(readLogReplayFidelityVersion(unstamped)).toBe(1);
  });

  it('reads a stamp up to the maximum and refuses above it', () => {
    expect(readLogReplayFidelityVersion(stamped(2))).toBe(2);
    expect(readLogReplayFidelityVersion(stamped(3))).toBe(3);
    expect(() => readLogReplayFidelityVersion(stamped(3), 2)).toThrow(
      expect.objectContaining({ code: 'reload-required' }),
    );
    expect(readLogReplayFidelityVersion(stamped(4))).toBe(4);
    expect(() => readLogReplayFidelityVersion(stamped(4), 3)).toThrow(
      expect.objectContaining({ code: 'reload-required' }),
    );
    expect(() => readLogReplayFidelityVersion(stamped(futureVersion))).toThrow(
      expect.objectContaining({ code: 'reload-required' }),
    );
    expect(() => readLogReplayFidelityVersion(stamped(2), 1)).toThrow(
      expect.objectContaining({ code: 'reload-required' }),
    );
  });

  it('checks every GameCreated, not only the first', () => {
    expect(() =>
      readLogReplayFidelityVersion([...unstamped, ...stamped(futureVersion)]),
    ).toThrow(expect.objectContaining({ code: 'reload-required' }));
  });
});

describe('route gate predicate', () => {
  it('is true only above the requester maximum', () => {
    expect(isReplayLogAboveReaderMax(stamped(2), 1)).toBe(true);
    expect(isReplayLogAboveReaderMax(stamped(2), 2)).toBe(false);
    expect(isReplayLogAboveReaderMax(stamped(3), 2)).toBe(true);
    expect(isReplayLogAboveReaderMax(unstamped, 1)).toBe(false);
  });

  it.each([1, 2, 3, 4])(
    'refuses a stamp above max %i whatever malformed stamp precedes or follows it',
    (max) => {
      const malformed = stamped('x');
      const future = stamped(max + 1);
      expect(isReplayLogAboveReaderMax([...malformed, ...future], max)).toBe(
        true,
      );
      expect(isReplayLogAboveReaderMax([...future, ...malformed], max)).toBe(
        true,
      );
      expect(isReplayLogAboveReaderMax([created(null), ...future], max)).toBe(
        true,
      );
    },
  );

  it('leaves malformed stamps and non-arrays to the existing readers', () => {
    expect(isReplayLogAboveReaderMax(stamped('2'), 1)).toBe(false);
    expect(isReplayLogAboveReaderMax([created(null)], 1)).toBe(false);
    expect(isReplayLogAboveReaderMax(undefined, 1)).toBe(false);
    expect(isReplayLogAboveReaderMax({ log: [] }, 1)).toBe(false);
  });
});
