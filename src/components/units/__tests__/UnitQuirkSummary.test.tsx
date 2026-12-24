import { render, screen, within } from '@testing-library/react';

import type { IUnitContract } from '@/types/contracts';

import { describeWeaponKey } from '@/components/units/quirkPresentation';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';

import { QUIRK_SUMMARY_UNITS } from './quirkSummaryUnits';

const emptyMaps: IUnitContract['weaponQuirks'][] = [
  undefined,
  {},
  { 'NOS:0:Empty': [] },
];

describe('read-only unit quirk summary', () => {
  it.each(QUIRK_SUMMARY_UNITS)(
    'names each committed $label weapon and location ($family)',
    ({ unit }) => {
      render(<UnitQuirkSummary weaponQuirks={unit.weaponQuirks} />);

      const list = screen.getByRole('list', { name: 'Weapon quirks' });
      for (const [key, ids] of Object.entries(unit.weaponQuirks)) {
        expect(within(list).getAllByText(describeWeaponKey(key))).not.toEqual(
          [],
        );
        expect(list).not.toHaveTextContent(key);
        for (const id of ids) expect(list).not.toHaveTextContent(id);
      }
    },
  );

  it('says the name, the effect and the location in words', () => {
    render(
      <UnitQuirkSummary
        quirks={[
          'easy_pilot',
          'bad_rep_is',
          'directional_torso_mount:RT',
          'obsolete:2525',
        ]}
        weaponQuirks={{ 'RA:3:ISERPPC': ['accurate'] }}
      />,
    );
    const row = (name: string) => screen.getByText(name).closest('li')!;

    expect(row('Easy to Pilot')).toHaveAttribute('data-tone', 'Good');
    expect(row('Easy to Pilot')).toHaveTextContent('piloting checks');
    expect(row('Bad Reputation (Inner Sphere)')).toHaveAttribute(
      'data-tone',
      'Bad',
    );
    expect(row('Bad Reputation (Inner Sphere)')).toHaveTextContent(
      'No effect in battle',
    );
    expect(row('Directional Torso Mount (Right Torso)')).toBeInTheDocument();
    expect(row('Obsolete (2525)')).toBeInTheDocument();
    expect(screen.getByText('ER PPC — Right Arm')).toBeInTheDocument();
    expect(screen.getByText('Accurate')).toBeInTheDocument();
  });

  it('keeps unknown ids, repeats and legacy weapon keys', () => {
    render(
      <UnitQuirkSummary
        quirks={['unknown_unit', 'unknown_unit']}
        weaponQuirks={{ 'Legacy Weapon Name': ['legacy_quirk'] }}
      />,
    );

    expect(screen.getAllByText('unknown_unit')).toHaveLength(2);
    expect(screen.getByText('Legacy Weapon Name')).toBeInTheDocument();
    expect(screen.getByText('legacy_quirk')).toBeInTheDocument();
  });

  it.each(emptyMaps)(
    'hides a summary with no unit or weapon quirks (%s)',
    (weaponQuirks) => {
      const { container } = render(
        <UnitQuirkSummary quirks={[]} weaponQuirks={weaponQuirks} />,
      );
      expect(container).toBeEmptyDOMElement();
    },
  );

  it('wraps a long unknown id', () => {
    const id = 'unknown_quirk'.repeat(30);
    render(<UnitQuirkSummary quirks={[id]} />);

    expect(screen.getByText(id).closest('li')).toHaveClass(
      '[overflow-wrap:anywhere]',
    );
  });
});
