import { Page } from '@playwright/test';

/**
 * Pilot type enum values
 */
export type PilotType = 'persistent' | 'statblock';

/**
 * Pilot skills interface
 */
export interface TestPilotSkills {
  /** Gunnery skill (1-8, lower is better). Defaults to 4 */
  gunnery: number;
  /** Piloting skill (1-8, lower is better). Defaults to 5 */
  piloting: number;
}

/**
 * Options for creating a test pilot
 */
export interface TestPilotOptions {
  /** Pilot name. Defaults to 'Test Pilot {timestamp}' */
  name?: string;
  /** Pilot callsign */
  callsign?: string;
  /** Pilot affiliation */
  affiliation?: string;
  /** Pilot portrait URL or identifier */
  portrait?: string;
  /** Pilot background/bio */
  background?: string;
  /** Pilot type. Defaults to 'persistent' */
  type?: PilotType;
  /** Pilot skills. Defaults to { gunnery: 4, piloting: 5 } */
  skills?: Partial<TestPilotSkills>;
  /** Ability IDs to assign */
  abilityIds?: string[];
  /** Starting XP. Defaults to 0 */
  startingXp?: number;
  /** Military rank */
  rank?: string;
}

/**
 * Skill level presets for common pilot types
 */
export const PILOT_SKILL_PRESETS = {
  /** Green pilot (5/6) */
  green: { gunnery: 5, piloting: 6 },
  /** Regular pilot (4/5) */
  regular: { gunnery: 4, piloting: 5 },
  /** Veteran pilot (3/4) */
  veteran: { gunnery: 3, piloting: 4 },
  /** Elite pilot (2/3) */
  elite: { gunnery: 2, piloting: 3 },
  /** Legendary pilot (1/2) */
  legendary: { gunnery: 1, piloting: 2 },
} as const;

/**
 * Creates a test pilot via the pilot store.
 * Requires the store to be exposed on window.__ZUSTAND_STORES__.pilot
 *
 * @param page - Playwright page object
 * @param options - Pilot creation options
 * @returns The created pilot ID or null if creation failed
 * @throws Error if pilot store is not exposed
 *
 * @example
 * ```typescript
 * const pilotId = await createTestPilot(page, {
 *   name: 'John "Maverick" Smith',
 *   callsign: 'Maverick',
 *   skills: PILOT_SKILL_PRESETS.veteran,
 * });
 * ```
 */
export async function createTestPilot(
  page: Page,
  options: TestPilotOptions = {},
): Promise<string | null> {
  const pilotId = await page.evaluate(async (opts) => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          pilot?: {
            getState: () => {
              createPilot: (options: {
                identity: {
                  name: string;
                  callsign?: string;
                  affiliation?: string;
                  portrait?: string;
                  background?: string;
                };
                type: string;
                skills: { gunnery: number; piloting: number };
                abilityIds?: string[];
                startingXp?: number;
                rank?: string;
              }) => Promise<string | null>;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.pilot) {
      throw new Error(
        'Pilot store not exposed. Ensure window.__ZUSTAND_STORES__.pilot is set in your app for E2E testing.',
      );
    }

    const store = stores.pilot.getState();
    return store.createPilot({
      identity: {
        name: opts.name || `Test Pilot ${Date.now()}`,
        callsign: opts.callsign,
        affiliation: opts.affiliation,
        portrait: opts.portrait,
        background: opts.background || 'E2E test pilot',
      },
      type: opts.type || 'persistent',
      skills: {
        gunnery: opts.skills?.gunnery ?? 4,
        piloting: opts.skills?.piloting ?? 5,
      },
      abilityIds: opts.abilityIds,
      startingXp: opts.startingXp ?? 0,
      rank: opts.rank,
    });
  }, options);

  return pilotId;
}

/**
 * Creates a regular pilot with 4/5 skills.
 *
 * @param page - Playwright page object
 * @param name - Pilot name
 * @returns The created pilot ID or null
 */
export async function createRegularPilot(
  page: Page,
  name?: string,
): Promise<string | null> {
  return createTestPilot(page, {
    name: name || `Regular Pilot ${Date.now()}`,
    skills: PILOT_SKILL_PRESETS.regular,
  });
}
