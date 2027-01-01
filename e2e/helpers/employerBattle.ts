/** A contract battle that is fought beside one of the employer's units. */
import type { Page } from '@playwright/test';

/** How the pages name the employer's unit of that battle. */
export const ALLY = 'Griffin GRF-1N, played by the computer';

/**
 * Offers the newest contract of the open campaign a battle. Contracts roll
 * their battles on Mondays; this one is put there, so that a test does not
 * depend on the dice.
 */
export async function offerBattleBesideAlly(
  page: Page,
  strengthPercent = 100,
  /** The site it names, if any. */
  site?: object,
): Promise<void> {
  await page.evaluate(
    async ([strength, at]) => {
      type Contract = { targetId: string };
      type Campaign = {
        campaign: {
          missions: Map<string, Contract>;
          rootForceId: string;
          currentDate: Date;
        };
        updateCampaign: (changes: object) => Promise<unknown>;
      };
      const state = (
        window as unknown as {
          __ZUSTAND_STORES__: { campaign: { getState: () => Campaign } };
        }
      ).__ZUSTAND_STORES__.campaign.getState();
      const { campaign } = state;
      const all = new Map(campaign.missions);
      const [id, contract] = Array.from(all).at(-1)!;
      const signed = {
        ...contract,
        battles: [
          {
            id: 'e2e-battle',
            forceId: campaign.rootForceId,
            role: 'frontline',
            enemy: contract.targetId,
            // Lost only with its last unit: one lucky hit does not end it.
            scenarioType: 'standup',
            conditions: {
              light: 'daylight',
              weather: 'clear',
              wind: 'none',
              gravity: 1,
              temperature: 20,
              atmosphere: 'standard',
            },
            strengthPercent: strength,
            allies: [{ unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' }],
            offeredOn: campaign.currentDate.toISOString().slice(0, 10),
            dueOn: '3999-01-01',
            ...(at && { site: at }),
          },
        ],
      };
      all.set(id, signed);
      await state.updateCampaign({ missions: all });
    },
    [strengthPercent, site] as const,
  );
}
