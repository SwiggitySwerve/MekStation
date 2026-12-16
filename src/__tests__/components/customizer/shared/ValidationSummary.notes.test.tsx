/** @spec openspec/specs/unit-info-banner/spec.md */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { BUILD_STATUS_KIND_TEXT_CLASS } from '@/components/customizer/shared/BuildStatusLabel';
import { getHeatNote } from '@/components/customizer/shared/unitStatStatus';
import { ValidationSummary } from '@/components/customizer/shared/ValidationSummary';
import { UnitValidationState } from '@/hooks/useUnitValidation';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  IUnitValidationResult,
  UnitCategory,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

const valid: UnitValidationState = {
  status: 'valid',
  errorCount: 0,
  warningCount: 0,
  infoCount: 0,
  isValid: true,
  hasCriticalErrors: false,
  result: null,
  isLoading: false,
  isValidating: false,
};

const heatNote = getHeatNote(33, 22)!;

function withOneError(): UnitValidationState {
  const result: IUnitValidationResult = {
    isValid: false,
    hasCriticalErrors: false,
    results: [
      {
        ruleId: 'weight',
        ruleName: 'Weight',
        passed: false,
        errors: [
          {
            ruleId: 'weight',
            ruleName: 'Weight',
            severity: UnitValidationSeverity.ERROR,
            category: ValidationCategory.WEIGHT,
            message: 'Overweight',
          },
        ],
        warnings: [],
        infos: [],
        executionTime: 0,
      },
    ],
    criticalErrorCount: 0,
    errorCount: 1,
    warningCount: 0,
    infoCount: 0,
    totalExecutionTime: 0,
    validatedAt: new Date().toISOString(),
    unitType: UnitType.BATTLEMECH,
    unitCategory: UnitCategory.MECH,
    truncated: false,
  };
  return { ...valid, isValid: false, status: 'error', errorCount: 1, result };
}

describe('ValidationSummary readout warnings', () => {
  it('derives the heat note only when running hot, in plain language', () => {
    expect(getHeatNote(22, 22)).toBeNull();
    expect(heatNote).toMatchObject({
      label: 'Runs Hot',
      amount: '+11',
      heading: 'Runs 11 heat over dissipation',
      message: 'Heat 33 at full fire vs 22 dissipation: 11 over.',
      suggestion:
        'Legal; add heat sinks in Structure to run cool, or fire fewer weapons each turn.',
      tabId: 'structure',
    });
  });

  it('reads as the warning itself, not as "Valid", and links it to the tab that addresses it', () => {
    const onNavigate = jest.fn();
    render(
      <ValidationSummary
        validation={valid}
        unitName="Atlas"
        notes={[heatNote]}
        onNavigate={onNavigate}
      />,
    );
    const trigger = screen.getByRole('button', {
      name: 'Atlas: Legal · Runs Hot +11, show issues',
    });
    expect(trigger).toHaveTextContent(/^Runs Hot\s*\+11$/);
    expect(trigger).not.toHaveTextContent('Valid');
    expect(trigger).toHaveAttribute('data-build-status', 'warning');
    expect(trigger.querySelector('[data-severity-icon="warning"]')).toHaveClass(
      BUILD_STATUS_KIND_TEXT_CLASS.warning,
    );
    expect(trigger.querySelector('[data-icon-name="check"]')).toBeNull();
    fireEvent.click(trigger);
    // A legal build says so in its heading instead of a green line above a
    // warning row.
    const dialog = screen.getByRole('dialog', {
      name: /Atlas.*Build Status.*Legal · 1 warning/,
    });
    expect(dialog).not.toHaveTextContent('All construction rules pass');
    const heading = screen.getByRole('heading', {
      name: 'Warning: Runs 11 heat over dissipation',
    });
    const note = heading.closest('[data-validation-note]')!;
    expect(note).toHaveTextContent('33 heat, 22 dissipation');
    const toggle = within(note as HTMLElement).getByText('Heat breakdown');
    const breakdown = toggle.closest('details')!;
    expect(breakdown.open).toBe(false);
    expect(breakdown).toHaveTextContent(heatNote.message);
    fireEvent.click(toggle);
    expect(breakdown.open).toBe(true);
    expect(note).toHaveTextContent(heatNote.message);
    expect(note).toHaveTextContent('Legal; add heat sinks');
    const fix = screen.getByRole('button', { name: /Go to Structure/ });
    expect(fix).toHaveFocus();
    fireEvent.click(fix);
    expect(onNavigate).toHaveBeenCalledWith('structure');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is one button led by the worst severity, listing running hot with the warnings', () => {
    render(
      <ValidationSummary
        validation={withOneError()}
        unitName="Atlas"
        notes={[heatNote]}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    const status = screen.getByRole('button', {
      name: 'Atlas: Not Legal · 1 error · 1 warning (Runs Hot +11), show issues',
    });
    // Every group is counted, worst first, in the shared wording.
    expect(status).toHaveTextContent(/^1 error\s*·\s*1 warning$/);
    expect(status).toHaveAttribute('data-build-status', 'error');
    fireEvent.click(status);
    const dialog = screen.getByRole('dialog', {
      name: /Atlas.*Build Status.*Not Legal · 1 error · 1 warning/,
    });
    // Each group heading says what the group means.
    expect(
      Array.from(dialog.querySelectorAll('h4')).map((h) => h.textContent),
    ).toEqual([
      'Errors \u2014 the unit is not legal until fixed',
      'Warnings \u2014 legal, but likely a mistake',
    ]);
    expect(dialog).toHaveTextContent('Overweight');
    expect(dialog).toHaveTextContent(heatNote.message);
  });

  it('puts the unit name above the heading and the counts in the status button format', () => {
    render(
      <ValidationSummary
        validation={withOneError()}
        unitName="Atlas AS7-D (Danielle) with a very long name"
        notes={[heatNote]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /show issues/ }));
    const dialog = screen.getByRole('dialog');
    const title = within(dialog).getByRole('heading', { level: 3 });
    const unit = within(title).getByText(
      'Atlas AS7-D (Danielle) with a very long name',
    );
    expect(unit).toHaveAttribute('title', unit.textContent);
    expect(unit).toHaveClass('truncate');
    expect(within(title).getByText('Build Status')).toBeInTheDocument();
    // The verdict is its own label; each count is one unbreakable unit in
    // the status button's format: coloured words, no pill.
    const summary = dialog.querySelector('[id$="-summary"]')!;
    expect(summary).toHaveTextContent('Not Legal');
    const chips = Array.from(
      summary.querySelectorAll('[data-build-status-part]'),
    );
    expect(chips.map((chip) => chip.textContent)).toEqual([
      '1 error',
      '1 warning',
    ]);
    for (const chip of chips) {
      expect(chip).toHaveClass('whitespace-nowrap');
      expect(chip).not.toHaveClass('rounded-full');
    }
    expect(chips[0]).toHaveClass(BUILD_STATUS_KIND_TEXT_CLASS.error);
    expect(chips[1]).toHaveClass(BUILD_STATUS_KIND_TEXT_CLASS.warning);
    expect(summary).toHaveClass('flex-wrap');
  });

  it('keeps the Go to buttons quiet: text and arrow, no fill', () => {
    render(
      <ValidationSummary
        validation={withOneError()}
        unitName="Atlas"
        notes={[heatNote]}
        onNavigate={jest.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /show issues/ }));
    const fix = screen.getByRole('button', { name: /Go to Structure/ });
    expect(fix).toHaveClass('border-transparent', 'min-h-[44px]');
    expect(fix).not.toHaveClass('bg-surface-raised');
  });

  it('shows every group as shape and count on phone and lists them in its panel', () => {
    render(
      <ValidationSummary
        validation={withOneError()}
        unitName="Atlas"
        compact
        notes={[heatNote]}
      />,
    );
    const error = screen.getByRole('button', {
      name: 'Atlas: Not Legal · 1 error · 1 warning (Runs Hot +11), show issues',
    });
    // The phone chip shows each group as its severity shape and count; the
    // words stay in the accessible name and tooltip.
    expect(error).toHaveTextContent(/^11$/);
    expect(
      error.querySelector('[data-build-status-part="error"]'),
    ).toHaveTextContent(/^1$/);
    expect(
      error.querySelector(
        '[data-build-status-part="warning"] [data-severity-icon="warning"]',
      ),
    ).toHaveClass(BUILD_STATUS_KIND_TEXT_CLASS.warning);
    expect(error).toHaveAttribute('title', '1 error · 1 warning');
    expect(error.querySelector('[data-severity-icon="error"]')).toHaveClass(
      BUILD_STATUS_KIND_TEXT_CLASS.error,
    );
    fireEvent.click(error);
    const dialog = screen.getByRole('dialog', { name: /Atlas.*Not Legal/ });
    expect(dialog).toHaveTextContent('Overweight');
    expect(dialog).toHaveTextContent(heatNote.message);
  });

  describe('on a desktop workbench', () => {
    const box = (left: number, top: number, width: number, height: number) =>
      ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    let rect: jest.SpyInstance;

    beforeEach(() => {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: 1440,
      });
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: 900,
      });
      rect = jest
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: Element) {
          if (this.matches('aside[aria-label="Unit loadout"]'))
            return box(1200, 153, 240, 747);
          if (this.matches('[data-testid="customizer-workspace"]'))
            return box(0, 153, 1200, 747);
          return box(1100, 108, 160, 44);
        });
    });

    afterEach(() => {
      rect.mockRestore();
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: originalWidth,
      });
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: originalHeight,
      });
    });

    it('opens a drawer over the loadout rail, pushes the tab content clear of it, and Escape returns focus', () => {
      render(
        <div>
          <div data-testid="customizer-workspace" />
          <aside aria-label="Unit loadout" />
          <ValidationSummary
            validation={withOneError()}
            unitName="Atlas"
            notes={[heatNote]}
          />
        </div>,
      );
      const trigger = screen.getByRole('button', { name: /show issues$/ });
      fireEvent.click(trigger);
      const dialog = screen.getByRole('dialog', { name: /Atlas.*Not Legal/ });
      expect(dialog).toHaveAttribute('data-panel-layout', 'drawer');
      expect(dialog).toHaveStyle({
        left: '1120px',
        top: '153px',
        width: '320px',
        height: '747px',
      });
      expect(
        document.querySelector('[data-validation-scrim]'),
      ).not.toBeInTheDocument();
      // The drawer is 80px wider than the rail: the tab content makes room
      // for it rather than being cut mid-word underneath, and a left edge
      // shadow separates the two.
      const workspace = screen.getByTestId('customizer-workspace');
      expect(workspace.style.getPropertyValue('--status-drawer-push')).toBe(
        '80px',
      );
      expect(dialog.className).toMatch(/shadow-\[-12px_0_24px/);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      expect(workspace.style.getPropertyValue('--status-drawer-push')).toBe('');
    });

    it('closes from its close button and returns focus to the status button', () => {
      render(
        <div>
          <aside aria-label="Unit loadout" />
          <ValidationSummary validation={withOneError()} unitName="Atlas" />
        </div>,
      );
      const trigger = screen.getByRole('button', { name: /show issues$/ });
      fireEvent.click(trigger);
      fireEvent.click(
        screen.getByRole('button', { name: 'Close validation issues' }),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    });
  });

  it('shows all three groups as shape and count on phone', () => {
    render(
      <ValidationSummary
        validation={{ ...withOneError(), warningCount: 2, infoCount: 3 }}
        unitName="Atlas"
        compact
      />,
    );
    const button = screen.getByRole('button', { name: /show issues$/ });
    expect(button).toHaveTextContent(/^123$/);
    expect(
      button.querySelector('[data-icon-name="chevron-right"]'),
    ).toBeInTheDocument();
    expect(button).toHaveAccessibleName(
      /Not Legal \u00b7 1 error \u00b7 2 warnings \u00b7 3 notes/,
    );
  });

  it('shows two phone severity counts alone, with the words in its name', () => {
    render(
      <ValidationSummary
        validation={{ ...withOneError(), warningCount: 1 }}
        compact
      />,
    );
    const button = screen.getByRole('button', { name: /show issues$/ });
    // No "Issues" noun to misread as "1 Issues" after the last count.
    expect(button).toHaveTextContent(/^11$/);
    expect(button).toHaveAttribute('title', '1 error · 1 warning');
    expect(
      button.querySelector('[data-icon-name="chevron-right"]'),
    ).toBeInTheDocument();
    expect(button).toHaveAccessibleName(/Not Legal · 1 error · 1 warning/);
  });

  it('keeps the same running-hot wording on phone and shows details in the panel', () => {
    render(
      <ValidationSummary
        validation={valid}
        unitName="Atlas"
        compact
        notes={[heatNote]}
        details={<span>Draft saved in this browser</span>}
      />,
    );
    const trigger = screen.getByRole('button', {
      name: /Runs Hot \+11, show issues/,
    });
    expect(trigger).toHaveTextContent(/Runs Hot\s*\+11/);
    expect(trigger).not.toHaveTextContent('warning');
    // Every phone chip state ends with the same chevron.
    expect(
      trigger.querySelector('[data-icon-name="chevron-right"]'),
    ).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Draft saved in this browser',
    );
  });

  it('reads "Ready" with a green check and neutral text when there is nothing to list', () => {
    render(<ValidationSummary validation={valid} />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(/^Ready$/);
    expect(status).toHaveClass('text-text-theme-primary');
    expect(status.querySelector('[data-icon-name="check"]')).toHaveClass(
      'text-green-400',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the checks panel from "Ready" when the panel has details to show', () => {
    render(
      <ValidationSummary
        validation={valid}
        unitName="Atlas"
        compact
        details={<span>Not in library</span>}
      />,
    );
    const trigger = screen.getByRole('button', {
      name: 'Atlas: Legal · Ready, show checks',
    });
    expect(trigger).toHaveTextContent('Ready');
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toHaveTextContent('Not in library');
  });

  describe('phone preview section bar sizing', () => {
    const busy: UnitValidationState = { ...valid, isValidating: true };

    it.each([
      ['Checking…', busy],
      ['Ready', valid],
    ])(
      'caps the static "%s" chip like the issue button so the section switch keeps its width',
      (text, validation) => {
        render(<ValidationSummary validation={validation} compact preview />);
        const status = screen.getByRole('status');
        expect(status).toHaveTextContent(text);
        expect(status).toHaveClass('max-w-[55%]', 'shrink', 'min-w-0');
        expect(status).not.toHaveClass('shrink-0');
        expect(status).not.toHaveClass('w-full');
      },
    );

    it('keeps the issue button group on the same preview cap', () => {
      render(<ValidationSummary validation={withOneError()} compact preview />);
      const group = screen.getByRole('group', { name: 'Unit validation' });
      expect(group).toHaveClass('max-w-[55%]', 'shrink');
      expect(group).not.toHaveClass('shrink-0');
    });

    it('still fills its stat-strip column on phone outside the preview', () => {
      render(<ValidationSummary validation={busy} compact />);
      const status = screen.getByRole('status');
      expect(status).toHaveClass('w-full', 'shrink-0');
      expect(status).not.toHaveClass('max-w-[55%]');
    });

    it('keeps its natural size on desktop even in the preview', () => {
      render(<ValidationSummary validation={busy} preview />);
      const status = screen.getByRole('status');
      expect(status).toHaveClass('shrink-0');
      expect(status).not.toHaveClass('w-full');
      expect(status).not.toHaveClass('max-w-[55%]');
    });
  });

  describe('panel presentation', () => {
    const originalWidth = window.innerWidth;
    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: originalWidth,
      });
    });

    it('dims the workspace behind the open panel; pressing the scrim closes it', () => {
      render(
        <ValidationSummary
          validation={withOneError()}
          unitName="Atlas"
          notes={[heatNote]}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: /show issues/ }));
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('data-panel-layout', 'popover');
      const scrim = document.querySelector('[data-validation-scrim]');
      expect(scrim).toHaveAttribute('aria-hidden', 'true');
      fireEvent.pointerDown(scrim!);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(document.querySelector('[data-validation-scrim]')).toBeNull();
    });

    it('opens as a scrolling bottom sheet on phones', () => {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: 390,
      });
      render(
        <ValidationSummary
          validation={withOneError()}
          unitName="Atlas"
          compact
          notes={[heatNote]}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: /show issues/ }));
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('data-panel-layout', 'sheet');
      expect(dialog).toHaveClass('inset-x-0', 'bottom-0', 'max-h-[80dvh]');
      expect(dialog.querySelector('.overflow-y-auto')).not.toBeNull();
      expect(document.querySelector('[data-validation-scrim]')).not.toBeNull();
    });

    describe('first render', () => {
      // The layout the dialog carried when it first took focus, before any
      // later render could correct it: a phone must never see the popover.
      let firstLayouts: (string | null)[];
      const record = (event: FocusEvent): void => {
        const dialog = (event.target as Element).closest('[role="dialog"]');
        if (dialog) firstLayouts.push(dialog.getAttribute('data-panel-layout'));
      };
      const setWidth = (value: number): void => {
        Object.defineProperty(window, 'innerWidth', {
          configurable: true,
          value,
        });
      };
      beforeEach(() => {
        firstLayouts = [];
        document.addEventListener('focusin', record);
      });
      afterEach(() => document.removeEventListener('focusin', record));

      it('reopens as a sheet after switching from desktop to 320px', () => {
        setWidth(1440);
        render(
          <ValidationSummary validation={withOneError()} unitName="Atlas" />,
        );
        const trigger = screen.getByRole('button', { name: /show issues/ });
        fireEvent.click(trigger);
        expect(firstLayouts[0]).toBe('popover');
        fireEvent.click(trigger);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        setWidth(320);
        firstLayouts = [];
        fireEvent.click(trigger);
        expect(firstLayouts[0]).toBe('sheet');
        expect(screen.getByRole('dialog')).toHaveAttribute(
          'data-panel-layout',
          'sheet',
        );
      });

      const checking = { ...valid, isValidating: true };
      function requestDuringValidation() {
        setWidth(320);
        const { rerender } = render(
          <ValidationSummary validation={checking} openRequest={0} />,
        );
        const update = (validation: UnitValidationState) =>
          rerender(
            <ValidationSummary validation={validation} openRequest={1} />,
          );
        update(checking);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        return update;
      }

      it('keeps a request made while validation is still checking', () => {
        const update = requestDuringValidation();
        update(withOneError());
        expect(firstLayouts[0]).toBe('sheet');
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        update(withOneError());
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      it('expires a checking request if validation settles without issues', () => {
        const update = requestDuringValidation();
        update(valid);
        expect(screen.getByRole('status')).toHaveTextContent('Ready');

        // A later edit must not steal focus for the previous request.
        update(checking);
        update(withOneError());
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(firstLayouts).toEqual([]);
      });

      it.each(['Escape', 'outside press'])(
        'cancels a checking request on %s',
        (action) => {
          const update = requestDuringValidation();
          if (action === 'Escape')
            fireEvent.keyDown(document, { key: 'Escape' });
          else fireEvent.pointerDown(document.body);
          update(withOneError());
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
          expect(firstLayouts).toEqual([]);
        },
      );

      it('opens straight into the sheet from an external request', () => {
        setWidth(320);
        const { rerender } = render(
          <ValidationSummary validation={withOneError()} openRequest={0} />,
        );
        rerender(
          <ValidationSummary validation={withOneError()} openRequest={1} />,
        );
        expect(firstLayouts[0]).toBe('sheet');
        expect(screen.getByRole('dialog')).toHaveAttribute(
          'data-panel-layout',
          'sheet',
        );
      });
    });
  });
});
