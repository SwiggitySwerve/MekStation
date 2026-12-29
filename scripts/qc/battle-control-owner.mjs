/**
 * Each control of the battle screen has one style, one component and one shape.
 *
 * Three things bring copies back, and each is a violation here:
 *   1. the glass or the hidden text of a button written outside
 *      `BattleButton.module.css`;
 *   2. a control built in a second component;
 *   3. a new place that asks what size the screen is.
 *
 * What is left today is named below, with the reason it stays or the step of
 * the battle merge plan that takes it out. A name whose file no longer does
 * what it is excused for is a violation too, so these lists only get shorter.
 *
 * Not seen: a copy with a test id of its own and colours written by hand. The
 * browser spec `e2e/battle-controls-everywhere.spec.ts` and review look at that.
 */
import fs from 'node:fs';
import path from 'node:path';

const GAMEPLAY = 'src/components/gameplay/';
const BATTLE = `${GAMEPLAY}compactBattle/`;
const SHOOTING = `${GAMEPLAY}AttackIntentComposer/`;
const BUTTON_SHEET = `${BATTLE}BattleButton.module.css`;

const GLASS_RE = /--(?:tool|shot)-glass\b|clip-path:\s*inset\(\s*50%\s*\)/;

/**
 * The listed controls. `mark` is the fixed test id or spoken name a component
 * writes when it builds the control, `also` the copies that are still there.
 */
const CONTROLS = [
  {
    control: 'the record button',
    mark: 'compact-unit',
    owner: `${BATTLE}RecordButton.tsx`,
  },
  {
    control: 'the orders beside the unit',
    mark: 'compact-system-orders',
    owner: `${BATTLE}BattleControls.tsx`,
  },
  {
    control: 'the piloting roll warning',
    mark: 'movement-risk',
    owner: `${BATTLE}BattleControls.tsx`,
  },
  {
    control: 'the effects of a move',
    mark: 'focused-movement-effects',
    owner: `${BATTLE}FocusedMovementEffects.tsx`,
  },
  {
    control: 'the ammunition dumps',
    mark: 'Dump Ammunition',
    owner: `${GAMEPLAY}TacticalActionDock/AmmoDumpShelf.tsx`,
  },
  {
    control: 'the goal and standing',
    mark: 'battle-goal-full',
    owner: `${BATTLE}BattleGoal.tsx`,
  },
  {
    control: 'the cross of a panel',
    mark: 'compact-panel-close',
    owner: `${BATTLE}BattlePanelContent.tsx`,
  },
  {
    control: 'the way out of the game master tools',
    mark: 'Close Game Master Tools',
    owner: `${BATTLE}GmToolsLink.tsx`,
  },
  {
    control: 'the battle menu',
    mark: 'compact-menu',
    owner: `${BATTLE}BattleTopControls.tsx`,
  },
  {
    control: 'the turn order',
    mark: 'compact-status',
    owner: `${BATTLE}BattleTopControls.tsx`,
  },
  {
    control: 'the count of units left',
    mark: 'compact-pending',
    owner: `${BATTLE}BattleTopControls.tsx`,
  },
  {
    control: 'Pass',
    mark: 'Pass Activation',
    owner: `${GAMEPLAY}TacticalTurnRail/PassActivation.tsx`,
  },
  {
    control: 'Eject',
    mark: 'eject-button',
    owner: 'src/components/multiplayer/NetworkedEjectOrder.tsx',
  },
  {
    control: 'the place of Pass',
    mark: 'compact-pass',
    owner: `${BATTLE}OrderCorner.tsx`,
  },
  {
    control: 'the place of Hold',
    mark: 'compact-hold',
    owner: `${BATTLE}OrderCorner.tsx`,
  },
  {
    control: 'the button that opens the orders',
    mark: 'compact-orders',
    owner: `${BATTLE}OrdersOpener.tsx`,
  },
  {
    control: 'the spoken step of a move',
    mark: 'movement-step',
    owner: `${BATTLE}OrdersOpener.tsx`,
  },
  {
    control: 'the button to the next phase',
    mark: 'sp-advance-phase-button',
    owner: `${GAMEPLAY}TacticalTurnRail/TacticalTurnRail.advance.tsx`,
  },
  {
    control: 'Lock In',
    mark: 'movement-lock-in-btn',
    owner: `${GAMEPLAY}MovementIntentComposer/BudgetResolver.tsx`,
  },
  {
    control: 'Undo',
    mark: 'undo-step',
    owner: `${BATTLE}OrderCorner.tsx`,
  },
  {
    control: 'Fire',
    mark: 'volley-fire-button',
    owner: `${SHOOTING}ShotTotal.tsx`,
  },
  {
    control: 'Hold Fire',
    mark: 'volley-hold-fire-button',
    owner: `${SHOOTING}ShotTotal.tsx`,
  },
  {
    control: 'the torso control',
    mark: 'Torso twist',
    owner: `${SHOOTING}TorsoControl.tsx`,
  },
  {
    control: 'the target readout',
    mark: 'attack-focused-target',
    owner: `${SHOOTING}WeaponWheel.tsx`,
  },
];

const SIZE_RE =
  /(?:\b\w+|useBattleSurface\(\))\??\.(?:phone|desktop)\b|\{[^{}=]*\b(?:phone|desktop)\b[^{}=]*\}\s*=\s*(?:\w+\.)*(?:\w*[sS]urface\b|useBattleSurface\()|\bphoneLayout\b|data-phone-battle|data-battle-root/;

/** Files that ask what size the screen is, and why. */
const SIZE_SWITCHES = {
  [`${BATTLE}BattleLayoutToggle.tsx`]:
    'Stays: the one place that measures the screen.',
  [`${BATTLE}PlayableBattle.tsx`]:
    'Stays: writes the size on the frame and says which panels open together.',
  [`${BATTLE}useBattlePanels.ts`]:
    'Stays: on a phone the pad and a panel take turns, as both do not fit.',
  [`${BATTLE}BattlePanelContent.tsx`]:
    'Stays: a phone shows tools, equipment and orders in turn in one panel, and lists the record button with the units.',
  [`${BATTLE}BattleTopControls.tsx`]:
    'Stays: the menu holds the map tools where a rail has no room.',
  [`${BATTLE}BattleUnitChip.tsx`]:
    'Stays: the arrows for the next unit and the record button need room, and a phone swipes and lists the record.',
  [`${BATTLE}BesideUnit.tsx`]:
    'Stays: the one place that folds what stands beside the unit into the equipment menu of a phone.',
  [`${BATTLE}BattleControls.tsx`]:
    'Stays: a warning may not fold away with the row it ends on a wide screen.',
  [`${BATTLE}OrderCorner.tsx`]:
    'Stays: a wide screen has room for the speeds and postures all move long, a phone gives the place to one thing at a time.',
  [`${BATTLE}OrdersOpener.tsx`]:
    'Stays: where the orders always stand in view there is nothing to open, and the step is only spoken.',
  [`${BATTLE}MoveOrders.tsx`]:
    'Stays: on a phone a question takes the place of the orders, as both do not fit.',
  [`${BATTLE}MapTools.module.css`]:
    'Stays: a phone has no room for the wider rotation pair.',
  [`${BATTLE}UnitChip.module.css`]:
    'Stays: a phone has no line over the name for the side of the viewer, nor room for the arrows.',
  [`${BATTLE}BattleRoster.module.css`]:
    'Stays: a phone cuts the unit lists short to keep the board clear, and they scroll.',
  [`${BATTLE}OrderCorner.module.css`]:
    'Stays: the choice of who moves first stands low on a phone, clear of the units.',
  [`${BATTLE}BattleNotices.module.css`]:
    'Stays: a message stands below the turn bar of a phone, where no rail is beside it.',
  [`${BATTLE}BattlePanels.module.css`]:
    'Stays: without rails a panel of a phone starts at the turn bar, and melee keeps a low drawer to leave the units in view.',
  [`${BATTLE}CompactBattle.module.css`]:
    'Stays: the frame of a phone has no rails to keep a sheet clear of.',
  [`${BATTLE}FinishedBattle.module.css`]:
    'Stays: a list of a wide upright board ends above the two rows of the unit chip, and a phone has one.',
  [`${GAMEPLAY}GameplayLayout.tsx`]:
    'Stays: hands the measured size to `useBattlePanels`, which gives the one answer.',
  [`${GAMEPLAY}GameplayLayout.render.tsx`]:
    'Stays: hands the measured size to `useBattlePanels`, which gives the one answer.',
  [`${GAMEPLAY}GameplayLayout.mapPanel.tsx`]:
    'Stays: finds the battle around the map, not its size.',
  [`${GAMEPLAY}HexMapDisplay/HexMapDisplay.markKey.tsx`]:
    'Stays: finds the battle around the map key, not its size.',
  [`${GAMEPLAY}HexMapDisplay/HexMapDisplay.controls.tsx`]:
    'Stays: the camera tools fold into the menu where a rail has no room.',
  [`${GAMEPLAY}HexMapDisplay/HexMapDisplay.state.tsx`]:
    'Stays: the moves must be in view between the corner controls.',
  [`${GAMEPLAY}HexMapDisplay/useMapInteraction.camera.ts`]:
    'Stays: the moves must be in view between the corner controls.',
  [`${GAMEPLAY}HexMapDisplay/unitFocus.ts`]:
    'Stays: the moves must be in view between the corner controls.',
  [`${GAMEPLAY}HexMapDisplay/useMapInteraction.fitInsets.ts`]:
    'Stays: the moves must be in view between the corner controls.',
  [`${GAMEPLAY}PhysicalAttackPanel.preview.tsx`]:
    'Stays: on a phone the preview opens out of view and takes the focus.',
  [`${GAMEPLAY}help/HotkeyHelpOverlay.tsx`]:
    'Stays: the help says where the speeds are, and that place differs.',
  [`${SHOOTING}ShootingControls.tsx`]:
    "Stays: a phone shows the shot's details in the panel.",
  'src/components/shared/Toast.tsx':
    'Stays: a message moves clear of the turn bar of a battle.',
};

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The mark as a whole string, and not inside a selector that looks for it. */
const builds = CONTROLS.map((entry) => ({
  ...entry,
  pattern: new RegExp(
    `(?<!\\[[\\w-]+[~^$*|]?=)(['"\`])${escaped(entry.mark)}\\1`,
  ),
}));

const blankCssComments = (css) =>
  css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));

function lineOf(text, pattern) {
  const at = text.search(pattern);
  return at < 0 ? 0 : text.slice(0, at).split('\n').length;
}

/** Style sheets below `dir`, as names from `root`. */
function sheetsIn(root, dir) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return [];
  return fs
    .readdirSync(full, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => `${dir}/${file.replaceAll('\\', '/')}`);
}

/**
 * Collects what each file does. `visit` takes a component or module and
 * reads it with its comments blanked; `finish` reads the style sheets and the lists.
 */
export function openBattleControlOwner(root, report) {
  const add = (file, line, message) =>
    report('battle-control-owner', file, line, message);
  /** What the lists excuse and the tree still does. */
  const met = new Set();

  function checkGlass(file, text) {
    if (!file.startsWith(GAMEPLAY) || file === BUTTON_SHEET) return;
    const line = lineOf(text, GLASS_RE);
    if (!line) return;
    add(
      file,
      line,
      `A second button style. Take the glass and the hidden text from ${BUTTON_SHEET} with \`composes\`.`,
    );
  }

  function checkSize(file, text) {
    const line = lineOf(text, SIZE_RE);
    if (!line) return;
    if (Object.hasOwn(SIZE_SWITCHES, file)) met.add(`size ${file}`);
    else
      add(
        file,
        line,
        'A new size switch. Give the control one shape and let `@container battle` in its own sheet place it. If the switch must stay, name the file with its reason in scripts/qc/battle-control-owner.mjs.',
      );
  }

  function checkBuilds(file, text) {
    for (const { control, mark, owner, also = {}, pattern } of builds) {
      const line = lineOf(text, pattern);
      if (!line) continue;
      if (file === owner || Object.hasOwn(also, file))
        met.add(`${mark} ${file}`);
      else
        add(
          file,
          line,
          `A second build of ${control} ("${mark}"). Use the one in ${owner}.`,
        );
    }
  }

  return {
    visit(file, readCode) {
      if (!file.startsWith('src/')) return;
      const code = readCode();
      checkGlass(file, code);
      checkSize(file, code);
      if (file.endsWith('.tsx')) checkBuilds(file, code);
    },
    finish() {
      for (const file of sheetsIn(root, 'src')) {
        const css = blankCssComments(
          fs.readFileSync(path.join(root, file), 'utf8'),
        );
        checkGlass(file, css);
        checkSize(file, css);
      }
      // A tree without the battle screen has nothing to excuse.
      if (!fs.existsSync(path.join(root, BUTTON_SHEET))) return;
      const expected = [
        ...Object.keys(SIZE_SWITCHES).map((file) => ['size', file]),
        ...CONTROLS.flatMap(({ mark, owner, also = {} }) =>
          [owner, ...Object.keys(also)].map((file) => [mark, file]),
        ),
      ];
      for (const [kind, file] of expected)
        if (!met.has(`${kind} ${file}`))
          add(
            file,
            1,
            `Listed for "${kind}" in scripts/qc/battle-control-owner.mjs, but no longer does that. Take it off the list.`,
          );
    },
  };
}
