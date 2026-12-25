/** Reads the force generator's XML and faction files as the Java does. */
import type { Element } from '@xmldom/xmldom';

import type {
  IRatEra,
  IRatEraFaction,
  IRatFaction,
  IRatModel,
} from './rat-generator';

/** A faction or command file of data/universe. */
export interface ISourceFaction {
  readonly key: string;
  readonly ratingLevels?: readonly string[];
  readonly fallBackFactions?: readonly string[];
  readonly aliases?: Readonly<Record<string, string>>;
  readonly yearsActive?: IRatFaction['yearsActive'];
  readonly tags?: readonly string[];
}

/** The fields FactionRecord takes from Faction2 (FR:153-177). */
export function readFaction(source: ISourceFaction): {
  readonly faction: IRatFaction;
  readonly tags: readonly string[];
} {
  const tags = source.tags ?? [];
  return {
    tags,
    faction: {
      key: source.key,
      clan: tags.includes('CLAN'),
      ratingLevels: source.ratingLevels ?? [],
      parents: source.fallBackFactions ?? [],
      aliases: Object.entries(source.aliases ?? {}).map(([year, code]) => [
        Number(year),
        code,
      ]),
      yearsActive: source.yearsActive,
    },
  };
}

function children(node: Element, name?: string): readonly Element[] {
  return (Array.from(node.childNodes) as Element[]).filter(
    (child) =>
      child.nodeType === 1 && (name === undefined || child.nodeName === name),
  );
}

const numbers = (text: string): number[] =>
  text
    .split(',')
    .map((part) => Number.parseInt(part, 10))
    .filter((value) => !Number.isNaN(value));

/**
 * What a table is about: a tank's holds VTOLs too (RG:727), and MekHQ's mix of
 * aircraft is aerospace fighters only (AtBDynamicScenarioFactory.java:3524).
 */
export type TableKind =
  | 'mechs'
  | 'vehicles'
  | 'infantry'
  | 'battleArmor'
  | 'aircraft';
const UNIT_TYPES: Readonly<Record<TableKind, readonly string[]>> = {
  mechs: ['Mek'],
  vehicles: ['Tank', 'VTOL'],
  infantry: ['Infantry'],
  battleArmor: ['BattleArmor'],
  aircraft: ['AeroSpaceFighter'],
};

/** FactionRecord.loadEra (FR:761-834), the parts a table of `kind` uses. */
function readEraFaction(node: Element, kind: TableKind): IRatEraFaction {
  const block: { -readonly [K in keyof IRatEraFaction]: IRatEraFaction[K] } =
    {};
  for (const child of children(node)) {
    const text = (child.textContent ?? '').trim();
    const unitType = child.getAttribute('unitType');
    switch (child.nodeName) {
      case 'pctOmni':
      case 'pctClan':
      case 'pctSL':
        // Vehicles are not balanced by OmniVehicles (RG:1083), and infantry is
        // not balanced at all (RG:989). Aircraft would be, by shares of their
        // own that no era file gives.
        if (
          kind === 'vehicles'
            ? unitType === 'Vehicle' && child.nodeName !== 'pctOmni'
            : kind === 'mechs' &&
              unitType !== 'AeroSpaceFighter' &&
              unitType !== 'Vehicle'
        ) {
          block[child.nodeName] = numbers(text);
        }
        break;
      case 'omniMargin':
      case 'techMargin':
      case 'upgradeMargin':
        block[child.nodeName] = Number.parseInt(text, 10);
        break;
      case 'salvage':
        block.salvagePct = Number.parseInt(
          child.getAttribute('pct') ?? '0',
          10,
        );
        block.salvage = Object.fromEntries(
          text
            .split(',')
            .map((part) => part.split(':'))
            .filter((part) => part.length === 2)
            .map(([code, weight]) => [code, Number.parseInt(weight!, 10)]),
        );
        break;
      case 'weightDistribution':
        if (unitType === UNIT_TYPES[kind][0])
          block.weightDistribution = numbers(text);
        break;
    }
  }
  return block;
}

/** RATGenerator.loadEra and parseChassisNode, for one kind of table. */
export function readEra(
  year: number,
  root: Element,
  match: (chassis: string, model: string) => IRatModel | undefined,
  kind: TableKind = 'mechs',
): IRatEra {
  const factions: Record<string, IRatEraFaction> = {};
  for (const list of children(root, 'factions')) {
    for (const node of children(list, 'faction')) {
      factions[node.getAttribute('key') ?? ''] = readEraFaction(node, kind);
    }
  }
  const textOf = (node: Element, name: string): string | undefined =>
    children(node, name).at(-1)?.textContent ?? undefined;
  const chassis = children(root, 'units').flatMap((list) =>
    children(list, 'chassis')
      .filter((node) =>
        UNIT_TYPES[kind].includes(node.getAttribute('unitType') ?? ''),
      )
      .map((node) => {
        const name = node.getAttribute('name') ?? '';
        const omni = node.getAttribute('omni') ?? undefined;
        return {
          name,
          omni: omni || undefined,
          availability: textOf(node, 'availability'),
          models: children(node, 'model').flatMap((child) => {
            const model = match(name, child.getAttribute('name') ?? '');
            return model
              ? [
                  {
                    model,
                    availability: textOf(child, 'availability'),
                    roles: textOf(child, 'roles'),
                  },
                ]
              : [];
          }),
        };
      }),
  );
  return { year, factions, chassis };
}
