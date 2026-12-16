import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import {
  type IVehicleRecordSheetData,
  PaperSize,
  UnsupportedUnitTypeError,
} from '@/types/printing';

import type { ReadQuickSheet } from '../QuickSheet';

import { DismissUnitLoadConfirmation } from '../../shared/useUnitLoadFeedback';
import { PreviewTabFrame } from '../PreviewTabFrame';
import { RecordSheetCanvasPreview } from '../RecordSheetCanvasPreview';

function installViewport(width: number, height: number): void {
  global.ResizeObserver = class implements ResizeObserver {
    observe = jest.fn();
    unobserve = jest.fn();
    disconnect = jest.fn();
  };
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => height,
  });
}

const tank: IVehicleRecordSheetData = {
  unitType: 'vehicle',
  header: {
    unitName: 'Test Railcar',
    chassis: 'Test Railcar',
    model: '',
    tonnage: 121,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: '3025',
    battleValue: 108,
  },
  motionType: 'Rail',
  turretConfig: 'None',
  isSupportVehicle: true,
  cruiseMP: 0,
  flankMP: 0,
  armorType: 'Standard',
  armorLocations: [
    { location: 'Left Side', current: 16 },
    { location: 'Right Side', current: 0 },
  ],
  equipment: [],
  crew: [],
};

function Harness({
  readSheet = () => tank,
}: {
  readSheet?: ReadQuickSheet;
}): React.ReactElement {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  return (
    <PreviewTabFrame
      toolbarActions={{
        readSheet,
        onExportPDF: jest.fn(async () => undefined),
        onPrint: jest.fn(async () => undefined),
        paperSize: PaperSize.LETTER,
        onPaperSizeChange: jest.fn(),
      }}
    >
      <RecordSheetCanvasPreview
        canvasRef={canvasRef}
        testId="sheet-canvas"
        width={612}
        height={792}
      />
    </PreviewTabFrame>
  );
}

describe('PreviewTabFrame', () => {
  /** @spec openspec/specs/toast-notifications/spec.md */
  it('withdraws the load confirmation on entry even without a routed subtab', () => {
    installViewport(390, 844);
    const dismiss = jest.fn();
    const frame = () => (
      <DismissUnitLoadConfirmation.Provider value={dismiss}>
        <Harness />
      </DismissUnitLoadConfirmation.Provider>
    );
    const { rerender } = render(frame());
    expect(dismiss).toHaveBeenCalledTimes(1);
    rerender(frame());
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('puts the zoom controls in the toolbar beside the paper size and actions', () => {
    installViewport(1100, 700);
    const { container } = render(<Harness />);

    const toolbar = container.querySelector('.preview-toolbar') as HTMLElement;
    const zoomGroup = within(toolbar).getByRole('group', {
      name: 'Record sheet zoom controls',
    });
    expect(within(zoomGroup).getByLabelText('Zoom in')).toBeInTheDocument();
    expect(within(toolbar).getByLabelText('Paper Size')).toBeInTheDocument();
    expect(
      within(toolbar).getByRole('button', { name: 'Print' }),
    ).toBeInTheDocument();
    // One control set only: nothing is left under the sheet.
    expect(
      screen.getAllByRole('group', { name: 'Record sheet zoom controls' }),
    ).toHaveLength(1);
  });

  it('opens at fit-width and marks it as the active mode', () => {
    installViewport(900, 700);
    render(<Harness />);

    expect(
      screen.getByRole('button', { name: 'Zoom options' }),
    ).toHaveTextContent('Fit Width');
    expect(
      screen.getByRole('button', { name: 'Zoom options' }),
    ).not.toHaveTextContent('Fit Page');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    // (900 - 48) / 612
    expect(screen.getByLabelText('Current zoom')).toHaveTextContent('139%');
    expect(screen.getByTestId('sheet-canvas').style.width).toBe('852px');
  });

  it('selects 100% from the menu and draws the sheet at actual size', async () => {
    installViewport(900, 700);
    render(<Harness />);

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Zoom options' }));
    await userEvent
      .setup()
      .click(screen.getByRole('menuitemradio', { name: '100%' }));

    expect(
      screen.getByRole('button', { name: 'Zoom options' }),
    ).toHaveTextContent('100%');
    expect(
      screen.getByRole('button', { name: 'Zoom options' }),
    ).not.toHaveTextContent('Fit Width');
    expect(screen.getByLabelText('Current zoom')).toHaveTextContent('100%');
    expect(screen.getByTestId('sheet-canvas').style.width).toBe('612px');
  });

  it('shows the page count in the toolbar without repeating the paper size', () => {
    installViewport(900, 700);
    const { container } = render(<Harness />);

    const toolbar = container.querySelector('.preview-toolbar') as HTMLElement;
    const caption = within(toolbar).getByTestId('preview-sheet-caption');
    expect(caption).toHaveTextContent(/^1 page$/);
    expect(caption).toHaveClass('hidden', 'sm:block');
    // The toolbar sits on the sheet's axis at the sheet's drawn width.
    expect(toolbar.style.getPropertyValue('--preview-sheet-width')).toBe(
      'max(852px, 48rem)',
    );
    expect(screen.queryByTestId('preview-sheet-footer')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Quick Sheet' })).toBeNull();
  });

  /** @spec openspec/specs/record-sheet-export/spec.md */
  describe('phone preview', () => {
    const initialMatchMedia = window.matchMedia;
    beforeEach(() => {
      installViewport(390, 700);
      const media = window.matchMedia('(max-width: 639px)');
      window.matchMedia = () => ({ ...media, matches: true });
    });
    afterEach(() => {
      window.matchMedia = initialMatchMedia;
    });

    it('opens a read-only Quick Sheet, including zero values, and measures paper on demand', async () => {
      const user = userEvent.setup();
      const { rerender } = render(<Harness />);
      const quick = screen.getByRole('region', { name: 'Quick Sheet' });
      expect(screen.queryByTestId('sheet-canvas')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Zoom options' })).toBeNull();
      expect(
        within(quick).getByRole('heading', { name: 'Test Railcar' }),
      ).toBeVisible();
      expect(within(quick).getByText('108')).toBeVisible();
      expect(quick).toHaveTextContent('Rail');
      expect(quick).toHaveTextContent('121 t');
      expect(
        within(quick).getByText('Left Side').nextElementSibling,
      ).toHaveTextContent(/^16$/);
      expect(
        within(quick).getByText('Right Side').nextElementSibling,
      ).toHaveTextContent(/^0$/);
      expect(
        quick.querySelector('input,button,select,textarea,[contenteditable]'),
      ).toBeNull();
      rerender(
        <Harness
          readSheet={() => ({
            ...tank,
            header: { ...tank.header, battleValue: 109 },
          })}
        />,
      );
      expect(within(quick).getByText('109')).toBeVisible();
      expect(within(quick).queryByText('108')).toBeNull();
      const toggle = screen.getByRole('radio', { name: 'Quick Sheet' });
      expect(toggle).toBeChecked();
      toggle.focus();
      await user.keyboard('{ArrowRight}');
      expect(screen.getByRole('radio', { name: 'Paper' })).toBeChecked();
      expect(screen.queryByRole('region', { name: 'Quick Sheet' })).toBeNull();
      expect(
        parseFloat(screen.getByTestId('sheet-canvas').style.width),
      ).toBeCloseTo(374);
      expect(screen.getByLabelText('Current zoom')).toHaveTextContent('61%');
      expect(screen.queryByTestId('preview-sheet-scroll-cue')).toBeNull();
      expect(screen.queryByTestId('preview-sheet-hint')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Zoom in' }));
      expect(screen.getByLabelText('Current zoom')).toHaveTextContent('76%');
      await user.click(toggle);
      expect(screen.queryByTestId('sheet-canvas')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    });

    it('pairs opposite faces, keeps bare structure and distinguishes armor type from BAR', () => {
      const armorLocations = [
        { location: 'Front', current: 7 },
        ...tank.armorLocations,
        { location: 'Rear', current: 3 },
        { location: 'Body', current: 0 },
      ] as const;
      const { rerender } = render(
        <Harness readSheet={() => ({ ...tank, armorLocations })} />,
      );
      expect(
        screen.getAllByRole('rowheader').map((node) => node.textContent),
      ).toEqual(['Front', 'Rear', 'Left Side', 'Right Side', 'Body']);
      expect(
        screen.getByRole('row', { name: 'Right Side 0 13' }),
      ).toBeVisible();
      expect(screen.getByRole('row', { name: 'Body 0 —' })).toBeVisible();
      expect(screen.getByText('Type · Standard')).toBeVisible();
      expect(armorLocations[1].location).toBe('Left Side');
      rerender(<Harness readSheet={() => ({ ...tank, barRating: 3 })} />);
      expect(screen.getByText('BAR · 3')).toBeVisible();
      expect(screen.queryByText('Type · Standard')).toBeNull();
    });

    it('reads the suit armor type and only the enabled squad capabilities', () => {
      render(
        <Harness
          readSheet={() => ({
            unitType: 'battlearmor',
            header: tank.header,
            squadSize: 1,
            armorType: 'Stealth (Improved)',
            capabilities: {
              mechanized: true,
              swarm: false,
              leg: true,
              ap: true,
            },
            walkMP: 1,
            jumpMP: 0,
            vtolMP: 0,
            umuMP: 3,
            movementMode: 'umu',
            troopers: [
              {
                index: 1,
                armorPips: 6,
                maximumArmorPips: 6,
                gunnery: 4,
                antiMech: 5,
              },
            ],
            manipulators: { left: 'Basic', right: 'Basic' },
          })}
        />,
      );
      expect(screen.getByText('Type · Stealth (Improved)')).toBeVisible();
      expect(
        screen.getByText('Mechanized · Leg Attack · Anti-Personnel'),
      ).toBeVisible();
      expect(screen.queryByText(/Swarm/)).toBeNull();
    });

    it('shows supplied equipment details, preserves zero shots and omits unknown figures', () => {
      const item = {
        id: 'test',
        name: 'Test item',
        location: 'Front',
        locationAbbr: 'FR',
        quantity: 1,
        isWeapon: true,
        isAmmo: false,
        heat: 1,
        damage: 5,
        minimum: 0,
        short: 3,
        medium: 6,
        long: 9,
      };
      render(
        <Harness
          readSheet={() => ({
            ...tank,
            equipment: [
              item,
              {
                ...item,
                id: 'empty',
                name: 'Test supply',
                isAmmo: true,
                isWeapon: false,
                ammoCount: 0,
              },
              {
                ...item,
                id: 'unresolved',
                name: 'Unknown',
                heat: '-',
                damage: '-',
                short: '-',
                medium: '-',
                long: '-',
              },
              { ...item, id: 'cool', name: 'Cool item', heat: 0 },
            ],
          })}
        />,
      );
      expect(screen.getByRole('row', { name: /Test item/ })).toHaveTextContent(
        'Damage 5 · Range 3/6/9',
      );
      expect(screen.getByRole('row', { name: /Test item/ })).toHaveTextContent(
        'Heat 1',
      );
      expect(screen.getByRole('row', { name: /Cool item/ })).toHaveTextContent(
        'Heat 0',
      );
      expect(
        screen.getByRole('row', { name: /Test supply/ }),
      ).toHaveTextContent('0 shots');
      expect(
        screen.getByRole('row', { name: /Unknown/ }),
      ).not.toHaveTextContent(/Damage|Range|Heat|shots/);
    });

    it.each([
      [121.25, '121.25 t'],
      [4.875, '4,875 kg'],
    ] as const)('preserves the precision of %s t', (tonnage, mass) => {
      render(
        <Harness
          readSheet={() => ({ ...tank, header: { ...tank.header, tonnage } })}
        />,
      );
      expect(
        screen.getByRole('region', { name: 'Quick Sheet' }),
      ).toHaveTextContent(mass);
    });

    it('leaves PDF in reach and discloses Print and paper size without a second zoom group', async () => {
      const user = userEvent.setup();
      render(<Harness />);
      expect(
        screen.getByRole('button', { name: 'Download PDF' }),
      ).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
      const trigger = screen.getByRole('button', {
        name: 'Print and paper options',
      });
      await user.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('button', { name: 'Print' })).toBeEnabled();
      const paper = screen.getByRole('combobox', { name: 'Paper Size' });
      expect(paper).toHaveValue(PaperSize.LETTER);
      paper.focus();
      await user.keyboard('{Escape}');
      expect(trigger).toHaveFocus();
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
    });

    it('checks printable figures before showing a quick sheet', () => {
      render(
        <Harness
          readSheet={() => ({
            ...tank,
            armorLocations: [{ location: 'Front', current: NaN }],
          })}
        />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Check the armor points for Front.',
      );
      expect(screen.queryByText('NaN')).toBeNull();
    });

    it('keeps the specific failure visible and the other view reachable', async () => {
      render(
        <Harness
          readSheet={() => {
            throw new UnsupportedUnitTypeError('internal-hull-id');
          }}
        />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'This unit type has no supported record sheet.',
      );
      expect(screen.getByRole('alert')).not.toHaveTextContent(
        'internal-hull-id',
      );
      expect(
        screen.getByRole('button', { name: 'Download PDF' }),
      ).toBeDisabled();
      await userEvent
        .setup()
        .click(screen.getByRole('radio', { name: 'Paper' }));
      expect(screen.getByTestId('sheet-canvas')).toBeVisible();
    });
  });

  it('caps the opening width at a readable 920px on wide viewers', () => {
    installViewport(2600, 900);
    render(<Harness />);

    expect(screen.getByTestId('sheet-canvas').style.width).toBe('920px');
  });
});
