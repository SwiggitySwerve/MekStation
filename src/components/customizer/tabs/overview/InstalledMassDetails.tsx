import type { IMechInstalledMass } from '@/utils/construction/mechEquipmentWeightTerms';

import { formatTons } from '@/utils/formatting';
import { isValidWeight } from '@/utils/physical/weightUtils';

const CATEGORIES = [
  ['getWeightWeapon', 'weapon', 'Weapons'],
  ['getWeightAmmo', 'ammo', 'Ammunition'],
  ['getWeightMiscEquip', 'misc-equip', 'Misc Equipment'],
  ['getWeightPowerAmp', 'power-amp', 'Power Amplifiers'],
  ['getWeightCarryingSpace', 'carrying-space', 'Carrying Space'],
  ['getArmoredComponentWeight', 'armored-components', 'Armored Components'],
] as const satisfies readonly [
  keyof IMechInstalledMass['terms'],
  string,
  string,
][];

function displayMass(value: number): string {
  return isValidWeight(value) ? formatTons(value) : '—';
}

/** A second grouping of the same installation. The bar retains the local balance. */
export function InstalledMassDetails({
  installedMass,
}: {
  readonly installedMass?: IMechInstalledMass;
}): React.ReactElement | null {
  if (!installedMass) return null;
  const { terms, mounted, verifierRounded } = installedMass;
  return (
    <details
      data-testid="overview-installed-mass-details"
      className="border-border-theme-subtle text-text-theme-primary rounded border text-sm"
    >
      <summary className="focus-visible:ring-accent min-h-11 cursor-pointer rounded px-3 py-3 font-medium focus-visible:ring-2">
        Installed Mass Breakdown
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <p className="text-text-theme-secondary">
          The tonnage bar already includes jump jets and retained systems. The
          categories below group them with mounted equipment.
        </p>
        <dl className="grid gap-x-6 gap-y-1.5 @lg:grid-cols-2">
          {CATEGORIES.map(([key, id, label]) => (
            <div
              key={key}
              data-testid={`overview-installed-mass-term-${id}`}
              className="flex justify-between gap-2"
            >
              <dt className="text-text-theme-secondary">{label}</dt>
              <dd className="whitespace-nowrap tabular-nums">
                {displayMass(terms[key])}
              </dd>
            </div>
          ))}
          <div
            data-testid="overview-installed-mass-mounted"
            className="border-border-theme-subtle col-span-full flex justify-between gap-2 border-t pt-2 font-medium"
          >
            <dt>Mounted Total</dt>
            <dd className="whitespace-nowrap tabular-nums">
              {displayMass(mounted)}
            </dd>
          </div>
        </dl>
        <div
          data-testid="overview-installed-mass-verifier"
          className="bg-surface-deep/35 rounded p-2"
        >
          <p className="flex justify-between gap-2 font-medium">
            <span>MegaMek Verifier Total</span>
            <span className="whitespace-nowrap tabular-nums">
              {displayMass(verifierRounded)}
            </span>
          </p>
          <p className="text-text-theme-secondary mt-1 text-xs">
            MegaMek rounds the entire design for verification. This leaves your
            remaining tonnage unchanged.
          </p>
        </div>
      </div>
    </details>
  );
}
