import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  modeAvailability,
  isModeDisabled,
  type MultiplayerMode,
} from '@/lib/multiplayer/modeAvailability';

const documents = [
  'README.md',
  'docs/features/gm-two-player-campaign.md',
  'docs/releases/v2.2.0-topology.md',
];

describe('multiplayer availability owner and documentation contract', () => {
  it('only disables peer-to-peer launch', () => {
    expect(isModeDisabled('hosted')).toBe(false);
    expect(isModeDisabled('coop')).toBe(false);
    expect(isModeDisabled('p2p')).toBe(true);
  });

  it('names co-op in every risk, so none reads as a doubt about an ordinary save', () => {
    const risks = modeAvailability.coop.sentence.split(/(?<=\.) /);
    expect(risks).toHaveLength(2);
    for (const risk of risks) expect(risk).toMatch(/^Co-op /);
    expect(risks[0]).toMatch(/may fail to launch/);
    expect(risks[1]).toMatch(/battle results/);
    // It stands under "Campaign Saved", so it says that a save does not rule
    // the loss out.
    expect(risks[1]).toMatch(/lost even after a campaign is saved or reloaded/);
    // The shared notice also appears before joining and to guests.
    expect(risks[1]).not.toMatch(/advance|advancing/);
  });

  it.each(documents)(
    '%s discloses every unavailable mode verbatim and omits available blocks',
    (file) => {
      const text = readFileSync(path.join(process.cwd(), file), 'utf8');
      for (const mode of Object.keys(modeAvailability) as MultiplayerMode[]) {
        const entry = modeAvailability[mode];
        const block = text.match(
          new RegExp(
            `<!-- multiplayer:${mode}:start -->([\\s\\S]*?)<!-- multiplayer:${mode}:end -->`,
          ),
        );
        if (entry.status === 'available') {
          expect(block).toBeNull();
        } else {
          expect(block?.[1]).toContain(entry.sentence);
          expect(block?.[1]).toContain(entry.label);
        }
      }
    },
  );
});
