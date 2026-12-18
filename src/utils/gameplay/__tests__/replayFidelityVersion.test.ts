/** @spec openspec/specs/replay-library/spec.md */
import {
  REPLAY_FIDELITY_READER_MAX_VERSION,
  ReplayFidelityVersionError,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

describe('replay producer-rules reader preparation', () => {
  it('reads absent as 1 without adding a property or changing bytes', () => {
    const payload = Object.freeze({ config: {}, units: [] });
    const bytes = JSON.stringify(payload);
    expect(readReplayFidelityVersion(payload)).toBe(1);
    expect(Object.hasOwn(payload, 'replayFidelityVersion')).toBe(false);
    expect(JSON.stringify(payload)).toBe(bytes);
  });

  it.each([1, 2])('preserves explicit version %s and its bytes', (version) => {
    const payload = Object.freeze({ replayFidelityVersion: version });
    const bytes = JSON.stringify(payload);
    expect(readReplayFidelityVersion(payload)).toBe(version);
    expect(JSON.stringify(payload)).toBe(bytes);
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    '2',
    null,
    undefined,
    Number.MAX_SAFE_INTEGER + 1,
  ])('rejects invalid explicit version %s', (value) => {
    expect(() =>
      readReplayFidelityVersion({ replayFidelityVersion: value }),
    ).toThrow(expect.objectContaining({ code: 'invalid-fidelity-version' }));
  });

  it.each([null, undefined, [], 'payload'])(
    'rejects malformed payload %s',
    (payload) => {
      expect(() => readReplayFidelityVersion(payload)).toThrow(
        ReplayFidelityVersionError,
      );
    },
  );

  it('refuses above its maximum with a named reload error', () => {
    expect(REPLAY_FIDELITY_READER_MAX_VERSION).toBe(4);
    expect(() =>
      readReplayFidelityVersion({
        replayFidelityVersion: REPLAY_FIDELITY_READER_MAX_VERSION + 1,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'reload-required',
        message: expect.stringContaining('reload-required:'),
      }),
    );
    expect(() =>
      readReplayFidelityVersion({ replayFidelityVersion: 2 }, 1),
    ).toThrow(expect.objectContaining({ code: 'reload-required' }));
    expect(readReplayFidelityVersion({ replayFidelityVersion: 3 }, 3)).toBe(3);
  });

  it('stamps the real new-session producer with 3', () => {
    const session = createGameSession(
      { mapRadius: 3, turnLimit: 1, victoryConditions: [], optionalRules: [] },
      [],
    );
    expect(
      Reflect.get(session.events[0].payload, 'replayFidelityVersion'),
    ).toBe(3);
  });
});
