/** Follow the real board imports, including barrels, lazy panels and CSS.
 * A folder allowlist alone misses a new window imported from elsewhere. */
import fs from 'node:fs';
import path from 'node:path';

const BOARD =
  /^src\/(?:components\/(?:gameplay\/(?:GameplayLayout|SpectatorView|battleDemo\/Demo(?:Board|Sheet)|compactBattle\/PlayableBattle)|multiplayer\/NetworkedGameSurface|audit\/replay\/GameReplayPage(?:\.\w+)?)|pages-modules\/gameplay\/(?:GuidedBattle(?:Viewer|Page)|games\/GameReplayScreen)|pages-modules\/multiplayer\/LobbyMatchHeader)\.tsx$/;
const PARTS = 'src/components/gameplay/compactBattle/';
const APP =
  /^(?:Stepper|Select|Input|Checkbox|Button|Card|Notice|Toast|ToastProvider|useToast|Tooltip|Disclosure|ActionMenu|(?:Confirm)?Dialog|Modal(?:Overlay)?|DialogTemplate)$/;
const BACKGROUND =
  /(?<![\w-])bg-(?!transparent\b|none\b|inherit\b|clip-|size-|position-)[\w\-/.[\]#%(),]+/g;
const EFFECT =
  /(?<![\w-])(?:backdrop-blur(?:-[\w-]+)?|shadow-(?:2?xs|sm|md|lg|xl|2xl|inner|\[[^\]]+\])|(?<=className=["'\x60][^"'$\x60\n]{0,600})shadow(?=\s|["'\x60]))/g;
const DIALOG =
  /<dialog\b|(?<!\[)\brole\s*=\s*\{?\s*['"](?:alert)?dialog['"]|\bserviceNotice\b/g;
const PAINT =
  /(?<![-\w])(?:background(?:Color|Image|-color|-image)?|--tool-glass)\s*:\s*([^;}\n]+)/g;
const STYLE =
  /(?<![-\w])(?:backdrop-filter|backdropFilter|box-shadow|boxShadow)\s*:\s*([^;}\n]+)/g;

function resolve(file, specifier) {
  if (specifier.startsWith('@/')) return 'src/' + specifier.slice(2);
  if (specifier.startsWith('.'))
    return path.posix.join(path.posix.dirname(file), specifier);
  return '';
}

export function openBattleWindowOwner(root, report) {
  const modules = new Map();
  const pending = new Set();
  function fault(file, line, kind) {
    report(
      'battle-window-owner',
      file,
      line,
      kind + '. Use the shared battle parts in compactBattle/BattleWindow.',
    );
  }
  function inspect(file, code) {
    const sheet = file.endsWith('.css');
    if (file === PARTS + 'BattleButton.module.css') return;
    const check = (pattern, kind, skip = () => false) => {
      for (const match of code.matchAll(pattern)) {
        if (skip(match)) continue;
        fault(file, code.slice(0, match.index).split('\n').length, kind);
      }
    };
    if (!sheet) {
      check(
        BACKGROUND,
        'Window background',
        ([token]) =>
          // The private handoff hides the previous player's orders.
          (file === 'src/components/multiplayer/sharedScreen.tsx' &&
            token === 'bg-surface-deep') ||
          token.startsWith('bg-(--side-color)') ||
          /^bg-tactical-text(?:-secondary)?\/(?:[1-9]|[12]\d|30|\[0\.03\])$/.test(
            token,
          ) ||
          (file.endsWith('/TacticalTurnRail.tokens.ts') &&
            token === 'bg-tactical-text-secondary') ||
          /^(?:bg-(?:tactical-(?:primary|danger|warning|border|heat|damage|allied|opposing|success|accent)|accent|current|success|warning|danger|heat-|damage-))/.test(
            token,
          ),
      );
      check(EFFECT, 'Independent window style');
      if (file !== PARTS + 'BattleWindow.tsx')
        check(DIALOG, 'Independent dialog');
    }
    check(PAINT, 'Window background', ([, value]) => {
      const paint = value.trim().replace(/^['"]/, '');
      if (
        /^(?:none|transparent|inherit|unset|initial|currentColor)\b/.test(paint)
      )
        return true;
      if (
        file.endsWith('/HexMapDisplay.tsx') &&
        paint.startsWith('BOARD_SURROUND_BACKDROP')
      )
        return true;
      if (file.endsWith('/SideMark.tsx') && paint.startsWith('sideInk(side)'))
        return true;
      if (
        file.endsWith('/BattleRoster.module.css') &&
        paint === 'var(--tactical-text-secondary)'
      )
        return true;
      if (
        /^color-mix\(in srgb, var\(--tactical-text(?:-strong)?\) (?:[1-9]|[12]\d)%, transparent\)/.test(
          paint,
        )
      )
        return true;
      // Status marks, active orders and side colours encode battle data.
      return (
        /^var\(--(?:tactical-(?:primary|danger|warning|border|heat|damage|allied|opposing|success|accent)|side-|heat-|damage-|edge-)/.test(
          paint,
        ) ||
        /^color-mix\([^\n]*(?:--tactical-(?:primary|danger|warning|border|heat|damage|allied|opposing|success|accent)|--side-)/.test(
          paint,
        )
      );
    });
    check(STYLE, 'Independent window style', ([, value]) =>
      /^(?:none\b|var\(--button-rim\)|inset 0 0 0 1(?:\.5)?px (?:currentColor|var\(--tactical-(?:primary|border-strong)\)))/.test(
        value,
      ),
    );
  }
  return {
    visit(file, code, signals) {
      if (!file.startsWith('src/')) return;
      if (BOARD.test(file)) pending.add(file);
      modules.set(file, { code, signals });
    },
    finish() {
      for (const file of pending) {
        if (file.endsWith('.css')) {
          const css = fs
            .readFileSync(path.join(root, file), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
          for (const [, specifier] of css.matchAll(
            /(?:@import\s+(?:url\()?|composes\s*:[^;{}]*?\sfrom\s+)['"]([^'"]+)['"]/g,
          )) {
            const name = resolve(file, specifier);
            if (name.endsWith('.css') && fs.existsSync(path.join(root, name)))
              pending.add(name);
          }
          inspect(
            file,
            css.replace(
              /color-mix\([^;{}]*\)/g,
              (part) =>
                part.replace(/\s+/g, ' ') +
                '\n'.repeat(part.split('\n').length - 1),
            ),
          );
          continue;
        }
        const { code, signals } = modules.get(file);
        inspect(file, code);
        for (const imp of [...signals.imports, ...signals.dynamicImports]) {
          if (imp.isTypeOnly) continue;
          const name = resolve(file, imp.specifier);
          if (!name) continue;
          if (/^src\/components\/(?:ui|shared)(?:\/|$)/.test(name)) {
            if (
              (APP.test(path.posix.basename(name)) &&
                !(
                  (name.endsWith('/Button') &&
                    imp.importedNames?.length === 1 &&
                    imp.importedNames[0] === 'buttonClasses') ||
                  (name.endsWith('/ModalOverlay') &&
                    imp.importedNames?.length === 1 &&
                    imp.importedNames[0] === 'trapFocus')
                )) ||
              imp.importedNames?.some((n) => APP.test(n))
            )
              fault(file, imp.line, 'App window');
            if (name.startsWith('src/components/ui')) continue;
          }
          if (name.endsWith('.css') && fs.existsSync(path.join(root, name)))
            pending.add(name);
          else {
            const target = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
              .map((ext) => name + ext)
              .find((candidate) => modules.has(candidate));
            if (target) pending.add(target);
          }
        }
      }
    },
  };
}
