/**
 * Every control of the battle screen, once: what it is called, which icon it
 * has, in which phases it is there and behind which button it folds where there
 * is no room. `checkBattleControls` holds the screen to this table.
 *
 * A control has one name and one icon at every size. Where a phone and a wide
 * screen still disagree, the disagreement is in `DIFFERENCES` with the step of
 * the merge plan that ends it. What else is wrong today is in `WORDS`,
 * `TOO_SMALL` and `OVERLAPS`, also with its step. The lists only shrink: a line
 * that no longer holds fails the check until it is taken out.
 */
import { expect, type Page } from '@playwright/test';

import { controlOverlaps } from './mobileBattle';
import { expectPanelClosed } from './sharedBattle';

export type BattleLayout = 'phone' | 'tablet' | 'wide';

export interface IBattleSize {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
  readonly layout: BattleLayout;
}

export const BATTLE_SIZES: readonly IBattleSize[] = [
  {
    label: 'an upright phone',
    width: 375,
    height: 667,
    touch: true,
    layout: 'phone',
  },
  {
    label: 'a phone on its side',
    width: 667,
    height: 375,
    touch: true,
    layout: 'phone',
  },
  {
    label: 'an upright tablet',
    width: 768,
    height: 1024,
    touch: true,
    layout: 'tablet',
  },
  {
    label: 'a wide screen with a mouse',
    width: 1280,
    height: 720,
    touch: false,
    layout: 'wide',
  },
];

const PHASES = [
  'Initiative',
  'First Move',
  'Movement',
  'Drafted',
  'Shooting',
  'Melee',
  'Heat',
  'End of Turn',
  'Finished',
] as const;
export type BattleStage = (typeof PHASES)[number];

/** What has to be opened before a control shows. */
type Fold =
  | 'menu'
  | 'map'
  | 'terrain'
  | 'targeting'
  | 'equipment'
  | 'roster'
  | 'team'
  | 'orders'
  | 'facing'
  | 'weapons';

interface ILook {
  /** The spoken name. `{phase}` and `{unit}` stand for the ones on screen. */
  readonly name: string | RegExp;
  /** `data-icon-name` of each icon. `drawing` is a picture without a name. */
  readonly icon: string;
  /** The names and numbers a player can read on the button. */
  readonly reads?: RegExp;
  /** Folded at every size, or only in some layouts. Otherwise it stands. */
  readonly fold?: Fold | Partial<Record<BattleLayout, Fold>>;
}

interface IBattleControl extends ILook {
  readonly control: string;
  readonly find: string;
  /** Every phase unless named. */
  readonly phases?: readonly BattleStage[];
  /** Layouts in which the control has a job at all, and why. */
  readonly only?: {
    readonly layouts: readonly BattleLayout[];
    readonly why: string;
  };
  /** One per unit or weapon, or none. */
  readonly rows?: true;
}

const id = (testId: string): string => `[data-testid="${testId}"]`;
const PLAYING = PHASES.filter((phase) => phase !== 'Finished');
/** A unit of the player has the turn. */
const ACTING = ['Movement', 'Drafted', 'Shooting', 'Melee'] as const;
/** From the first move on somebody is in view, until the turn ends. */
const ROUND = [...ACTING, 'Heat', 'End of Turn'] as const;
const MOVING = ['Movement', 'Drafted'] as const;
const CAMERA = { phone: 'map' } as const;
const TOOLS = { phone: 'menu' } as const;
const ORDERS = { phone: 'orders', tablet: 'orders' } as const;

export const BATTLE_CONTROLS: readonly IBattleControl[] = [
  // The turn bar.
  {
    control: 'Turn order',
    find: id('compact-status'),
    name: 'Round {round} {phase}, Turn Order',
    icon: '',
    reads:
      /^R(?: ?ound)? \d+ (Initiative|Movement|Shooting|Melee|Heat|End of Turn)$/,
    phases: PLAYING,
  },
  {
    control: 'Result',
    find: id('compact-status'),
    name: /^Round 1 (· )?Bravo wins Inspect Units Turn Order$/,
    icon: 'trophy,chevron-down',
    reads: /^R(?: ?ound)? 1 (· )?Bravo wins$/,
    phases: ['Finished'],
  },
  {
    control: 'Units left',
    find: id('compact-pending'),
    name: /^\d+ left to act\. Show {unit}$/,
    icon: '',
    reads: /^\d+ Left$/,
    phases: ACTING,
  },
  // The menu and what it holds.
  {
    control: 'Battle menu',
    find: id('compact-menu'),
    name: 'Battle menu',
    icon: 'menu',
  },
  {
    control: 'Event log',
    find: id('event-log-toggle'),
    name: 'Event log',
    icon: 'inbox',
    fold: 'menu',
  },
  {
    control: 'Help',
    find: '[aria-label="Help"]',
    name: 'Help',
    icon: 'info',
    fold: 'menu',
  },
  {
    control: 'Game Master Tools',
    find: '[aria-label="Game Master Tools"]',
    name: 'Game Master Tools',
    icon: 'edit',
    fold: 'menu',
    phases: PLAYING,
  },
  {
    control: 'Back to Games',
    find: '[aria-label="Back to Games"]',
    name: 'Back to Games',
    icon: 'arrow-left',
    fold: 'menu',
    phases: PLAYING,
  },
  {
    control: 'Concede',
    find: id('concede-button'),
    name: 'Concede Match',
    icon: 'concede',
    fold: 'menu',
    phases: PLAYING,
  },
  {
    control: 'Withdraw',
    find: id('withdraw-disclosure-toggle'),
    name: 'Withdraw unit (choose an edge)',
    icon: 'sign-out',
    fold: 'menu',
    phases: ROUND,
  },
  {
    control: 'Objective',
    find: '[aria-label="Objective"]',
    name: 'Objective',
    icon: 'objective',
    fold: 'menu',
  },
  {
    control: 'Eject',
    find: id('command-btn-utility.eject'),
    name: 'Eject (requires confirmation)',
    icon: 'ejected',
    fold: 'menu',
    phases: ACTING,
  },
  {
    control: 'Match Details',
    find: '[aria-label="Match Details"]',
    name: 'Match Details',
    icon: 'document',
    fold: 'menu',
    // The finished battle is a hosted one.
    phases: ['Finished'],
  },
  {
    control: 'Site navigation',
    find: id('battle-layout-toggle'),
    name: 'Show site navigation',
    icon: 'folder',
    fold: 'menu',
    only: {
      layouts: ['wide'],
      why: 'Only a wide screen has room for the site beside the battle.',
    },
  },
  // The map tools.
  {
    control: 'Unit actions',
    find: id('battle-equipment'),
    name: 'Unit actions',
    icon: 'settings',
    fold: 'menu',
    phases: ACTING,
    only: {
      layouts: ['phone'],
      why: 'The orders beside the unit fold where there is no room for them.',
    },
  },
  {
    control: 'Map',
    find: id('compact-map'),
    name: 'Map',
    icon: 'map',
    fold: TOOLS,
  },
  {
    control: 'Terrain',
    find: id('compact-terrain'),
    name: 'Terrain',
    icon: 'terrain',
    fold: TOOLS,
  },
  {
    control: 'Targeting',
    find: id('compact-targeting'),
    name: 'Targeting',
    icon: 'aim',
    fold: TOOLS,
  },
  {
    control: 'Fullscreen',
    find: '[aria-label="Enter fullscreen"]',
    name: 'Enter fullscreen',
    icon: 'fullscreen',
    fold: CAMERA,
  },
  {
    control: 'Zoom in',
    find: id('zoom-in-btn'),
    name: 'Zoom in',
    icon: 'zoom-in',
    fold: CAMERA,
  },
  {
    control: 'Zoom out',
    find: id('zoom-out-btn'),
    name: 'Zoom out',
    icon: 'zoom-out',
    fold: CAMERA,
  },
  {
    control: 'Reset view',
    find: id('reset-view-btn'),
    name: 'Reset map view',
    icon: 'reset-view',
    fold: CAMERA,
  },
  {
    control: 'Rotate left',
    find: id('projection-rotate-left'),
    name: /^Rotate tabletop camera left;/,
    icon: 'turn-map-left',
  },
  {
    control: 'Rotate right',
    find: id('projection-rotate-right'),
    name: /^Rotate tabletop camera right;/,
    icon: 'turn-map-right',
  },
  {
    control: 'Tabletop',
    find: id('projection-tabletop'),
    name: 'Tabletop',
    icon: 'tabletop',
    fold: 'map',
  },
  {
    control: 'Top-down',
    find: id('projection-toggle'),
    name: /^Switch to top-down view;/,
    icon: 'top-down',
    fold: 'map',
  },
  {
    control: 'Orbit',
    find: id('battle-view-3d-toggle'),
    name: 'Orbit 3D inspection',
    icon: 'orbit',
    fold: 'map',
  },
  {
    control: 'Map details',
    find: id('tabletop-details-toggle'),
    name: 'Map details',
    icon: 'info',
    fold: 'map',
  },
  {
    control: 'Map Key',
    find: '[aria-label="Map Key"]',
    name: 'Map Key',
    icon: 'map-key',
    fold: 'map',
    phases: ACTING,
  },
  {
    control: 'Minimap',
    find: '[aria-label="Show minimap"]',
    name: 'Show minimap',
    icon: 'minimap',
    fold: 'map',
  },
  {
    control: 'Terrain cost',
    find: id('overlay-toggle-movement'),
    name: 'Movement',
    icon: 'movement',
    fold: 'terrain',
  },
  {
    control: 'Elevation',
    find: id('overlay-toggle-elevation'),
    name: 'Elevation',
    icon: 'elevation',
    fold: 'terrain',
  },
  {
    control: 'Cover',
    find: id('overlay-toggle-cover'),
    name: 'Cover',
    icon: 'cover',
    fold: 'terrain',
  },
  {
    control: 'Pin layers',
    find: id('map-layers-toggle'),
    name: 'Show layer buttons on wide maps',
    icon: 'pin',
    fold: 'terrain',
    only: {
      layouts: ['wide'],
      why: 'Only a wide map has room for a standing row of layers.',
    },
  },
  {
    control: 'Firing arcs',
    find: id('overlay-toggle-arcs'),
    name: 'Firing arcs',
    icon: 'firing-arc',
    fold: 'targeting',
  },
  {
    control: 'Line of sight',
    find: id('overlay-toggle-los'),
    name: 'Line of sight',
    icon: 'eye',
    fold: 'targeting',
  },
  // The unit.
  {
    control: 'Forces',
    find: id('compact-focus'),
    name: '{unit}, team roster',
    icon: 'force',
    phases: ['Initiative', 'First Move', 'Finished'],
  },
  {
    control: 'Unit',
    phases: ROUND,
    find: id('compact-focus'),
    name: '{unit}, team roster',
    icon: '',
    reads: /^(Forces|Atlas( AS7-D)?|Marauder( MAD-3R)?)$/,
  },
  {
    control: 'Record',
    find: id('compact-unit'),
    name: 'Inspect {unit}',
    icon: 'notebook',
    // The place in the team list is needed for room; its look is not.
    fold: { phone: 'team' },
    phases: ROUND,
  },
  {
    control: 'Shut Down',
    find: id('command-btn-facing.order.shut-down'),
    name: 'Shut Down',
    icon: 'power',
    fold: { phone: 'equipment' },
    phases: MOVING,
  },
  {
    control: 'Dump Ammunition',
    find: '[aria-label="Dump Ammunition"]',
    name: 'Dump Ammunition',
    icon: 'ammo',
    fold: { phone: 'equipment' },
    phases: ACTING,
  },
  {
    control: 'Close targets',
    find: id('target-list-close'),
    name: 'Close targets',
    icon: 'close',
    phases: ['Shooting'],
  },
  {
    control: 'Side in the turn order',
    find: '[data-force-heading] button',
    name: /^(Allied|Enemy) 1$/,
    reads: /^(Allied|Enemy) 1$/,
    icon: 'chevron-down',
    fold: 'roster',
    rows: true,
  },
  {
    control: 'Unit in the turn order',
    find: '[data-testid^="rail-unit-"]',
    name: /^[\w -]+ — \w+$/,
    icon: '',
    reads: /^(Atlas|Hunchback|Marauder)$/,
    fold: 'roster',
    rows: true,
  },
  {
    control: 'Unit in the team',
    find: '[aria-label^="Focus on "]',
    name: /^Focus on [\w -]+, \w+$/,
    icon: 'mech',
    reads: /^(Atlas|Hunchback|Marauder)$/,
    fold: 'team',
    rows: true,
  },
  // The order corner.
  ...(
    [
      ['Initiative', 'Roll Initiative', 'roll'],
      ['Heat', 'Resolve Heat', 'flame'],
      ['End of Turn', 'End Turn', 'end-turn'],
    ] as const
  ).map(([phase, name, icon]) => ({
    control: name,
    find: id('sp-advance-phase-button'),
    name,
    icon,
    phases: [phase],
  })),
  {
    control: 'Go first',
    find: '[aria-label="Initiative order"] button:nth-of-type(2)',
    name: 'Go first',
    icon: 'first',
    phases: ['First Move'],
  },
  {
    control: 'Let the enemy go first',
    find: '[aria-label="Initiative order"] button:nth-of-type(1)',
    name: 'Let the enemy go first',
    icon: 'skip-forward',
    phases: ['First Move'],
  },
  {
    control: 'Movement pad',
    find: id('facing-picker-trigger'),
    name: /^(Turn in place|Final facing) [NS][EW]?$/,
    icon: 'drawing',
    phases: MOVING,
  },
  {
    control: 'Step forward',
    find: id('step-forward'),
    name: 'Step forward',
    icon: 'arrow-up',
    phases: MOVING,
  },
  {
    control: 'Step backward',
    find: id('step-backward'),
    name: 'Step backward',
    icon: 'arrow-down',
    phases: MOVING,
  },
  {
    control: 'Turn left',
    find: '[aria-label="Turn left"]',
    name: 'Turn left',
    icon: 'turn',
    phases: MOVING,
  },
  {
    control: 'Turn right',
    find: '[aria-label="Turn right"]',
    name: 'Turn right',
    icon: 'turn',
    phases: MOVING,
  },
  {
    control: 'Undo',
    find: id('undo-step'),
    name: 'Undo last step',
    icon: 'undo',
    phases: ['Drafted'],
  },
  {
    control: 'Speeds',
    find: id('compact-orders'),
    name: /^(Plot or stay Tap a hex to move|Edit route and facing\. Walk 1 of 3 MP · .+)$/,
    icon: 'chevrons-right',
    reads: /^\d*$/,
    phases: MOVING,
    only: {
      layouts: ['phone', 'tablet'],
      why: 'A wide screen shows the speeds for the whole move.',
    },
  },
  {
    control: 'Speed',
    find: '[data-budget-mode]',
    name: /^(Walk|Run) budget \d+ MP;/,
    icon: 'drawing',
    reads: /^\d+$/,
    fold: ORDERS,
    phases: ['Drafted'],
    rows: true,
  },
  {
    control: 'Go Prone',
    find: id('posture-action-GO_PRONE'),
    name: 'Go Prone, 1 MP',
    icon: 'go-prone',
    fold: ORDERS,
    phases: MOVING,
  },
  {
    control: 'Hull Down',
    find: id('posture-action-HULL_DOWN'),
    name: 'Hull Down, 2 MP',
    icon: 'hull-down',
    fold: ORDERS,
    phases: MOVING,
  },
  {
    control: 'Evade',
    find: id('posture-action-EVADE'),
    name: 'Evade, 0 MP',
    icon: 'evade',
    fold: ORDERS,
    phases: MOVING,
  },
  {
    control: 'Hold Position',
    find: id('movement-lock-in-btn'),
    name: 'Hold Position (lock in as Stationary)',
    icon: 'hold-position',
    fold: ORDERS,
    phases: ['Movement'],
  },
  {
    control: 'Lock In',
    find: id('movement-lock-in-btn'),
    name: 'Lock in movement at Walk',
    icon: 'check',
    phases: ['Drafted'],
  },
  {
    control: 'Melee orders',
    find: id('compact-orders'),
    name: 'Melee Orders',
    icon: 'swords',
    phases: ['Melee'],
  },
  {
    control: 'Pass',
    find: '[aria-label="Pass Activation"]',
    name: 'Pass Activation',
    icon: 'no-melee',
    phases: ['Melee'],
  },
  {
    control: 'Melee target',
    find: '[data-testid^="physical-attack-target-unit-"]',
    name: /^Hunchback HBK-4G/,
    icon: 'check',
    reads: /^Hunchback HBK-4G 6 attacks$/,
    fold: 'orders',
    phases: ['Melee'],
  },
  // The sole adjacent Hunchback opens all six legal attacks immediately.
  ...(
    [
      ['kick-leftLeg', 'Kick (L Leg)'],
      ['kick-rightLeg', 'Kick (R Leg)'],
      ['punch-leftArm', 'Punch (L Arm)'],
      ['punch-rightArm', 'Punch (R Arm)'],
      ['punch-bothArms', 'Punch (Both Arms)'],
      ['push-body', 'Push'],
    ] as const
  ).map(([key, label]) => ({
    control: label,
    find: id('physical-attack-preview-toggle-' + key),
    name: 'Show ' + label + ' preview',
    icon:
      key === 'push-body'
        ? 'to-hit,movement'
        : key === 'punch-bothArms'
          ? 'to-hit,impact,to-hit,impact'
          : 'to-hit,impact',
    reads:
      key === 'punch-bothArms'
        ? /^Punch \(Both Arms\) L \d+\+ \d+ ?% — \d+ R \d+\+ \d+ ?% — \d+$/
        : /^(Kick \([LR] Leg\)|Punch \([LR] Arm\)|Push) \d+\+ \d+ ?% — \d+( Fall on miss)?$/,
    fold: 'orders' as const,
    phases: ['Melee'] as const,
  })),
  {
    control: 'Blocked melee attacks',
    find: id('physical-attack-option-list') + ' > li > button',
    name: '1 not possible',
    icon: 'chevron-down',
    reads: /^1 not possible$/,
    fold: 'orders',
    phases: ['Melee'],
  },
  // Shooting: the torso, then the enemies, then the weapons for one of them.
  ...(['Left', 'Right'] as const).map((side) => ({
    control: `Twist ${side}`,
    find: id('twist-option-' + side.toLowerCase()),
    name: `Twist ${side}`,
    icon: 'drawing',
    fold: 'facing' as const,
    phases: ['Shooting'] as const,
  })),
  {
    control: 'Straight',
    find: id('twist-option-none'),
    name: 'Straight',
    icon: 'drawing',
    fold: 'facing',
    phases: ['Shooting'],
  },
  {
    control: 'Lock Facing',
    find: id('lock-facing'),
    name: 'Lock Facing',
    icon: 'lock',
    fold: 'facing',
    phases: ['Shooting'],
  },
  ...([undefined, 'facing'] as const).map((fold) => ({
    control: 'Hold Fire',
    find: id('volley-hold-fire-button'),
    name: 'Hold Fire',
    icon: 'hold-fire',
    fold,
    phases: ['Shooting'] as const,
  })),
  {
    control: 'Edit facing',
    find: '[aria-label="Edit facing"]',
    name: 'Edit facing',
    icon: 'unlock',
    fold: { phone: 'menu' },
    phases: ['Shooting'],
  },
  {
    control: 'Edit facing',
    find: '[aria-label="Edit facing"]',
    name: 'Edit facing',
    icon: 'unlock',
    fold: 'weapons',
    phases: ['Shooting'],
    only: {
      layouts: ['tablet', 'wide'],
      why: 'On a phone the menu holds it.',
    },
  },
  {
    control: 'Target',
    find: id('compact-targets') + ' button',
    name: /^Hunchback, \d+ hex(es)?, \d+ weapons? can reach \d+\+ \d+%$/,
    icon: 'range,weapon,chevron-right',
    reads: /^Hunchback \d+ \d+\+ \d+% \d+$/,
    phases: ['Shooting'],
    rows: true,
  },
  ...([undefined, 'weapons'] as const).map((fold) => ({
    control: 'Fire',
    find: id('volley-fire-button'),
    name: fold ? /^Fire \d+ weapons?$/ : 'Fire',
    icon: 'check',
    reads: fold && /^\d+$/,
    fold,
    phases: ['Shooting'] as const,
  })),
  {
    control: 'Chosen target',
    find: id('attack-focused-target'),
    name: /^Hunchback, back to the targets$/,
    icon: 'chevron-left,range',
    reads: /^Hunchback \d+$/,
    fold: 'weapons',
    phases: ['Shooting'],
  },
  {
    control: 'One weapon fewer',
    find: '[data-testid^="weapon-less-"]',
    name: /^One .+ fewer at Hunchback$/,
    icon: 'remove',
    fold: 'weapons',
    phases: ['Shooting'],
    rows: true,
  },
  {
    control: 'Weapon',
    find: '[data-testid^="weapon-pick-"]',
    name: /^.+, \d of \d at Hunchback, .+$/,
    icon: '',
    reads: /^\D.* \d ?\/ ?\d (\d+(–\d+)?%|–)$/,
    fold: 'weapons',
    phases: ['Shooting'],
    rows: true,
  },
  {
    control: 'One weapon more',
    find: '[data-testid^="weapon-more-"]',
    name: /^One .+ more at Hunchback$/,
    icon: 'add',
    fold: 'weapons',
    phases: ['Shooting'],
    rows: true,
  },
  {
    control: 'Undo the last order',
    find: id('volley-undo-button'),
    name: 'Undo last order',
    icon: 'undo',
    fold: 'weapons',
    phases: ['Shooting'],
  },
  {
    control: 'Shot details',
    find: id('shot-details'),
    name: 'Shot details',
    icon: 'info',
    fold: 'weapons',
    phases: ['Shooting'],
  },
  // The end.
  ...([undefined, 'roster'] as const).map((fold) => ({
    control: 'Watch Replay',
    find: id('match-result') + ' a',
    name: 'Watch Replay',
    icon: 'play',
    phases: ['Finished'] as const,
    fold,
  })),
];

/** Where a listed finding holds. Nothing named means everywhere. */
interface IFindingPlace {
  readonly layouts?: readonly BattleLayout[];
  /** Only where the screen is wider than it is high. */
  readonly sideways?: true;
  readonly phases?: readonly BattleStage[];
}

/**
 * Buttons that show words. `step` takes the words out: the name goes to the
 * tooltip and the picture stays. `why` lets them stay for good.
 */
type IBattleWords = IFindingPlace & {
  readonly control: string;
  readonly words: RegExp;
} & ({ readonly step: number } | { readonly why: string });

export const WORDS: readonly IBattleWords[] = [];

/** Buttons a finger cannot hit well yet. */
export const TOO_SMALL: readonly (IFindingPlace & {
  readonly control: string;
  readonly step: number;
})[] = [];

/** Buttons that lie over each other, by test id, with what is open then. */
export const OVERLAPS: readonly (IFindingPlace & {
  readonly control: string;
  readonly pair: string;
  readonly open: Fold;
  readonly step: number;
})[] = [];

/** What one layout shows today in place of the entry in the table. */
export interface IBattleDifference {
  readonly control: string;
  readonly layouts: readonly BattleLayout[];
  readonly phases?: readonly BattleStage[];
  /** The step of the merge plan that takes this line out. */
  readonly step: number;
  /** `missing`: the control is not there at all. `words`: it shows these. */
  readonly now: Partial<Omit<ILook, 'fold'>> & {
    readonly words?: RegExp;
    readonly missing?: true;
    readonly stands?: true;
  };
}

export const DIFFERENCES: readonly IBattleDifference[] = [];

export interface IBattleState {
  readonly size: IBattleSize;
  readonly phase: BattleStage;
  readonly unit: string;
}

interface IShown {
  /** Places in `BATTLE_CONTROLS` of the entries this button could be. */
  readonly entries: readonly number[];
  readonly tag: string;
  readonly label: string;
  readonly icon: string;
  readonly words: string;
  readonly width: number;
  readonly height: number;
  readonly inView: boolean;
  readonly coveredBy: string | null;
}

/** Each visible button of the battle, or of what was opened. The units on the
 * map are not among them: they are drawn, and focusable, inside the board. */
const readButtons = (page: Page, scope: string): Promise<IShown[]> =>
  page.evaluate(
    ({ scope, finds }) => {
      for (const old of document.querySelectorAll('[data-control-check]'))
        old.removeAttribute('data-control-check');
      const roots = [...document.querySelectorAll(scope)];
      const seen = (element: Element) =>
        element.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        }) && element.getClientRects().length > 0;
      /** Text a player can see, not what is kept for a screen reader. */
      const wordsOn = (button: Element) => {
        const words: string[] = [];
        const round = button.querySelector(
          '[data-testid="turn-number"] > span',
        );
        if (
          round &&
          seen(round) &&
          getComputedStyle(round, '::before').content === '"R"'
        )
          words.push('R');
        const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const holder = node.parentElement!;
          if (!node.textContent!.trim() || !seen(holder)) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          let { left, top, right, bottom } = range.getBoundingClientRect();
          for (
            let box: Element | null = holder;
            box && button.contains(box);
            box = box.parentElement
          ) {
            if (getComputedStyle(box).overflowX === 'visible') continue;
            const clip = box.getBoundingClientRect();
            left = Math.max(left, clip.left);
            top = Math.max(top, clip.top);
            right = Math.min(right, clip.right);
            bottom = Math.min(bottom, clip.bottom);
          }
          if (right - left > 2 && bottom - top > 2)
            words.push(node.textContent!);
        }
        return words.join(' ').replace(/\s+/g, ' ').trim();
      };
      return roots
        .flatMap((root) => [
          ...root.querySelectorAll<HTMLElement>('button, a[href], summary'),
        ])
        .filter(seen)
        .map((button, index) => {
          const tag = String(index);
          button.setAttribute('data-control-check', tag);
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const box = button.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          );
          const cover = hit?.closest('button, [data-testid]') ?? hit;
          return {
            entries: finds.flatMap((find, at) =>
              button.matches(find) ? [at] : [],
            ),
            tag,
            label:
              button.dataset.testid ??
              button.getAttribute('aria-label') ??
              button.textContent!.trim(),
            icon: [...button.querySelectorAll('svg')]
              .filter(seen)
              .map((icon) => icon.dataset.iconName ?? 'drawing')
              .join(','),
            words: wordsOn(button),
            width: box.width,
            height: box.height,
            inView:
              box.left >= -0.5 &&
              box.top >= -0.5 &&
              box.right <= innerWidth + 0.5 &&
              box.bottom <= innerHeight + 0.5,
            coveredBy:
              hit && button.contains(hit)
                ? null
                : (cover?.getAttribute('data-testid') ??
                  cover?.getAttribute('aria-label') ??
                  cover?.className.toString() ??
                  'nothing'),
          };
        });
    },
    { scope, finds: BATTLE_CONTROLS.map(({ find }) => find) },
  );

/** The name a screen reader gets, as the browser computes it. */
async function spokenName(page: Page, tag: string): Promise<string> {
  const line = (
    await page.locator(`[data-control-check="${tag}"]`).ariaSnapshot()
  ).split('\n')[0];
  // A disclosure has no role there, so its name is read from the element.
  if (!/^- '?(button|link)/.test(line))
    return page
      .locator(`[data-control-check="${tag}"]`)
      .evaluate(
        (element) =>
          element.getAttribute('aria-label') ??
          element.textContent!.replace(/\s+/g, ' ').trim(),
      );
  const quoted = /"((?:[^"\\]|\\.)*)"/.exec(line);
  return quoted ? quoted[1].replace(/\\(.)/g, '$1') : '';
}

const PANEL = id('compact-panel');
const SCOPES: Readonly<Partial<Record<Fold, string>>> = {
  facing: id('attack-intent-composer'),
  weapons: id('attack-intent-composer'),
};
/** Movement folds Hold and Pass into Orders. The melee pass already stands
 * beside the swords and is checked on the resting board. */
const scopeOf = (fold: Fold, { size, phase }: IBattleState): string =>
  fold === 'orders' && size.layout in ORDERS && phase !== 'Melee'
    ? [PANEL, id('compact-hold'), id('compact-pass')].join(', ')
    : (SCOPES[fold] ?? PANEL);

const foldOf = (
  control: IBattleControl,
  layout: BattleLayout,
): Fold | undefined =>
  typeof control.fold === 'string' ? control.fold : control.fold?.[layout];

/** `{phase}` and `{unit}` filled in, in a word or in a pattern. */
function nameOf(name: string | RegExp, state: IBattleState): string | RegExp {
  const phase = state.phase === 'First Move' ? 'Initiative' : state.phase;
  const fill = (text: string) =>
    text
      .replace('{round}', '1')
      .replace('{phase}', phase === 'Drafted' ? 'Movement' : phase)
      .replace('{unit}', state.unit);
  return typeof name === 'string' ? fill(name) : new RegExp(fill(name.source));
}

const fits = (value: string, wanted: string | RegExp): boolean =>
  typeof wanted === 'string' ? value === wanted : wanted.test(value);

/** Remembers which listed differences and findings a run has met. */
export type MetDifferences = Set<object>;

const isAt = (
  { layouts, sideways }: IFindingPlace,
  size: IBattleSize,
): boolean =>
  (layouts ?? [size.layout]).includes(size.layout) &&
  (!sideways || size.width > size.height);

const holdsIn = (item: IFindingPlace, { size, phase }: IBattleState): boolean =>
  isAt(item, size) && (item.phases ?? PHASES).includes(phase);

/** The listed finding about this control, which counts as met. */
function finding<T extends IFindingPlace & { readonly control: string }>(
  list: readonly T[],
  control: string,
  state: IBattleState,
  met: MetDifferences,
  fitsIt: (item: T) => boolean = () => true,
): boolean {
  const item = list.find(
    (one) => one.control === control && holdsIn(one, state) && fitsIt(one),
  );
  if (item) met.add(item);
  return !!item;
}

function differenceOf(
  control: IBattleControl,
  state: IBattleState,
): IBattleDifference | undefined {
  return DIFFERENCES.find(
    (item) => item.control === control.control && holdsIn(item, state),
  );
}

async function look(
  page: Page,
  state: IBattleState,
  open: Fold | undefined,
  met: MetDifferences,
): Promise<string[]> {
  const { size, phase } = state;
  const problems: string[] = [];
  const at = `${size.width}x${size.height} ${phase}${open ? `, ${open} open` : ''}`;
  const say = (text: string) => problems.push(`${at}: ${text}`);
  const shown = await readButtons(
    page,
    open ? scopeOf(open, state) : '[data-battle-root]',
  );
  const here = BATTLE_CONTROLS.map((control) => {
    const difference = differenceOf(control, state);
    return {
      control,
      difference,
      expected:
        (control.phases ?? PHASES).includes(phase) &&
        (control.only?.layouts ?? [size.layout]).includes(size.layout) &&
        (difference?.now.stands ? undefined : foldOf(control, size.layout)) ===
          open,
    };
  });
  const found = new Map<IBattleControl, number>();

  for (const button of shown) {
    const row = button.entries
      .map((entry) => here[entry])
      .find(({ expected }) => expected);
    const called = row?.control.control ?? button.label;
    if (!row)
      say(
        button.entries.length
          ? `${BATTLE_CONTROLS[button.entries[0]].control} is here, and the table does not say so`
          : `"${button.label}" is not in the table of controls`,
      );
    if (!button.inView) say(`${called} is partly off the screen`);
    else if (button.coveredBy !== null)
      say(`${called} is covered: a tap meets ${button.coveredBy}`);
    if (
      size.touch &&
      Math.min(button.width, button.height) < 43.5 &&
      !finding(TOO_SMALL, called, state, met)
    )
      say(
        `${called} is ${Math.round(button.width)} x ${Math.round(button.height)}, below 44 x 44`,
      );
    const now = row?.difference?.now;
    if (
      row &&
      button.words &&
      !(now?.reads ?? row.control.reads)?.test(button.words) &&
      !now?.words?.test(button.words) &&
      !finding(WORDS, called, state, met, (item) =>
        item.words.test(button.words),
      )
    )
      say(`${called} shows the words "${button.words}"`);
    if (!row) continue;

    const { control, difference } = row;
    found.set(control, (found.get(control) ?? 0) + 1);
    const spoken = await spokenName(page, button.tag);
    const name = nameOf(now?.name ?? control.name, state);
    if (!fits(spoken, name))
      say(`${called} is called "${spoken}", not ${String(name)}`);
    const icon = now?.icon ?? control.icon;
    if (!iconFits(control, button.icon, icon))
      say(`${called} has the icon "${button.icon}", not "${icon}"`);
    if (!difference || !now) continue;
    met.add(difference);
    // Each part of a listed difference has to be there still.
    const gone =
      now.missing ||
      (now.name !== undefined && fits(spoken, nameOf(control.name, state))) ||
      (now.icon !== undefined && button.icon === control.icon) ||
      (now.words && !now.words.test(button.words)) ||
      (now.reads && !now.reads.test(button.words));
    if (gone)
      say(
        `${called} no longer differs as DIFFERENCES says (step ${difference.step}): take the line out`,
      );
  }

  for (const { control, difference, expected } of here) {
    if (!expected) continue;
    const count = found.get(control) ?? 0;
    if (count === 0 && difference?.now.missing) met.add(difference);
    else if (count === 0) say(`${control.control} is missing`);
    else if (count > 1 && !control.rows)
      say(`${control.control} is there ${count} times`);
  }
  for (const overlap of await controlOverlaps(page)) {
    const listed = OVERLAPS.find(
      (item) =>
        item.open === open &&
        holdsIn(item, state) &&
        overlap.startsWith(`${item.pair}:`),
    );
    if (listed) met.add(listed);
    else say(`overlap: ${overlap}`);
  }
  return problems;
}

/** A row in a list adds a mark for what its unit did; a chosen speed a tick. */
const iconFits = (control: IBattleControl, icon: string, wanted: string) =>
  icon === wanted ||
  (control.control === 'Side in the turn order' && icon === 'chevron-up') ||
  (!!control.rows && icon.startsWith(wanted)) ||
  (control.control === 'Speeds' && icon === 'drawing');

/**
 * Holds what is on screen to the table and says in words what is wrong.
 * Something may still be moving after a tap, so a problem has to be there in
 * two looks in a row.
 */
export async function checkBattleControls(
  page: Page,
  state: IBattleState,
  met: MetDifferences,
  open?: Fold,
): Promise<string[]> {
  let last = await look(page, state, open, met);
  for (let turn = 0; turn < 4 && last.length > 0; turn++) {
    const next = await look(page, state, open, met);
    if (next.join() === last.join()) break;
    last = next;
  }
  return last;
}

const TRIGGERS: Readonly<Record<Exclude<Fold, 'facing' | 'weapons'>, string>> =
  {
    menu: 'compact-menu',
    map: 'compact-map',
    terrain: 'compact-terrain',
    targeting: 'compact-targeting',
    equipment: 'battle-equipment',
    roster: 'compact-status',
    team: 'compact-focus',
    orders: 'compact-orders',
  };

/** Opens everything a control of this phase folds into, one after another. */
export async function checkFoldedControls(
  page: Page,
  state: IBattleState,
  met: MetDifferences,
): Promise<string[]> {
  const { layout } = state.size;
  const problems: string[] = [];
  const folds = new Set(
    BATTLE_CONTROLS.filter(
      (control) =>
        (control.phases ?? PHASES).includes(state.phase) &&
        (control.only?.layouts ?? [layout]).includes(layout) &&
        !differenceOf(control, state)?.now.stands,
    ).map((control) => foldOf(control, layout)),
  );
  for (const fold of folds) {
    if (!fold || fold === 'facing') continue;
    if (fold === 'weapons') {
      // Choosing an enemy orders its weapons, and one Undo takes all back.
      await page.locator('[data-target-unit]').first().click();
      await expect(page.getByTestId('weapon-types')).toBeVisible();
      problems.push(...(await checkBattleControls(page, state, met, fold)));
      await page.getByTestId('volley-undo-button').click();
      await expect(page.getByTestId('compact-targets')).toBeVisible();
      continue;
    }
    const trigger = page.getByTestId(TRIGGERS[fold]);
    if (!(await trigger.isVisible()))
      await page.getByTestId('compact-menu').click();
    await trigger.click();
    await expect(page.locator(scopeOf(fold, state)).first()).toBeVisible();
    problems.push(...(await checkBattleControls(page, state, met, fold)));
    await page.keyboard.press('Escape');
    await expectPanelClosed(page);
  }
  return problems;
}

/** Listed differences and findings of this size that no phase has shown. */
export const unmetDifferences = (
  size: IBattleSize,
  met: MetDifferences,
): string[] =>
  [DIFFERENCES, WORDS, TOO_SMALL, OVERLAPS]
    .flat()
    .filter((item) => isAt(item, size) && !met.has(item))
    .map(
      (item) =>
        `${size.width}x${size.height}: what is listed for ${item.control} (${
          'step' in item ? `step ${item.step}` : item.why
        }) was not seen: take the line out`,
    );
