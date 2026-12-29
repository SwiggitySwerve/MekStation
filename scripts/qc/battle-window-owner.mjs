/** Follow the real board imports, including barrels, lazy panels and CSS.
 * A folder allowlist alone misses a new window imported from elsewhere. */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const BOARD =
  /^src\/(?:components\/(?:gameplay\/(?:GameplayLayout|SpectatorView|battleDemo\/Demo(?:Board|Sheet)|compactBattle\/PlayableBattle|soloBattle\/SoloBattleBoard)|multiplayer\/NetworkedGameSurface|audit\/replay\/GameReplayPage(?:\.\w+)?)|pages-modules\/gameplay\/(?:GuidedBattle(?:Viewer|Page)|games\/GameReplayScreen)|pages-modules\/multiplayer\/LobbyMatchHeader)\.tsx$/;
const SURFACE =
  /\b(?:GameplayLayout|SpectatorView|NetworkedGameSurface|SoloBattleBoard|CoopMissionTacticalPanel|GuidedBattleViewer|GameReplayScreen)\b/;
const PARTS = 'src/components/gameplay/compactBattle/';
const SHARED = /^src\/components\/(?:ui|shared)(?:\/|$)/;
const APP =
  /^(?:PageLayout|Stepper|Select|Input|Checkbox|Button|Card|Notice|Toast|ToastProvider|useToast|Tooltip|Disclosure|ActionMenu|(?:Confirm)?Dialog|Modal(?:Overlay)?|DialogTemplate)$/;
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

function appWindow(from, names = []) {
  if (!SHARED.test(from)) return false;
  if (
    names.length === 1 &&
    ((from.endsWith('/Button') && names[0] === 'buttonClasses') ||
      (from.endsWith('/ModalOverlay') && names[0] === 'trapFocus'))
  )
    return false;
  return (
    APP.test(path.posix.basename(from)) || names.some((name) => APP.test(name))
  );
}

/** Follow JSX supplied by the caller: a sibling, the surrounding frame or a
 * component passed through a slot. A page can also return its own sign-in,
 * campaign desk or final report. Only start at the branch containing the map. */
function checkBoardCallers(modules, pending, inspect, fault, targetFor) {
  const parsed = new Map();
  const visited = new Set();
  function source(file) {
    if (parsed.has(file)) return parsed.get(file);
    const { code } = modules.get(file);
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const bindings = new Map();
    const imports = new Map();
    const exports = new Map();
    function index(node) {
      if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        node.exportClause &&
        ts.isNamedExports(node.exportClause)
      ) {
        const from = resolve(file, node.moduleSpecifier.text);
        for (const spec of node.exportClause.elements)
          exports.set(spec.name.text, {
            from,
            name: (spec.propertyName ?? spec.name).text,
          });
      }
      if (ts.isImportDeclaration(node)) {
        const from = resolve(file, node.moduleSpecifier.text);
        const clause = node.importClause;
        if (!from || !clause || clause.isTypeOnly) return;
        if (clause.name)
          imports.set(clause.name.text, { from, name: 'default' });
        const names = clause.namedBindings;
        if (names && ts.isNamedImports(names))
          for (const spec of names.elements)
            if (!spec.isTypeOnly)
              imports.set(spec.name.text, {
                from,
                name: (spec.propertyName ?? spec.name).text,
              });
      }
      if (
        (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
        node.name &&
        ts.isIdentifier(node.name)
      ) {
        let scope = node.parent;
        while (!ts.isBlock(scope) && !ts.isSourceFile(scope))
          scope = scope.parent;
        if (!bindings.has(scope)) bindings.set(scope, new Map());
        bindings.get(scope).set(node.name.text, node);
      }
      ts.forEachChild(node, index);
    }
    index(tree);
    const info = { file, tree, bindings, imports, exports };
    parsed.set(file, info);
    return info;
  }
  const line = (tree, node) =>
    tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
  function follow(info, node) {
    if (!node || visited.has(node)) return;
    visited.add(node);
    const { file, tree, bindings, imports } = info;
    inspect(file, node.getText(tree), line(tree, node));
    function reference(id) {
      if (!ts.isIdentifier(id)) return;
      const owner = id.parent;
      if (
        (ts.isJsxAttribute(owner) && owner.name === id) ||
        (ts.isPropertyAccessExpression(owner) && owner.name === id) ||
        ts.isJsxClosingElement(owner)
      )
        return;
      const tag =
        ts.isJsxOpeningElement(owner) || ts.isJsxSelfClosingElement(owner);
      const callee = ts.isCallExpression(owner) && owner.expression === id;
      if (tag && SURFACE.test(imports.get(id.text)?.name ?? id.text)) return;
      for (let scope = owner; scope; scope = scope.parent) {
        const decl = bindings.get(scope)?.get(id.text);
        if (!decl) continue;
        if (decl.pos >= node.pos && decl.end <= node.end) return;
        const value = ts.isVariableDeclaration(decl)
          ? decl.initializer
          : decl.body;
        // A callback passed through to another branch (such as the campaign
        // page renderer) is not a rendered slot unless called on this path.
        if (
          value &&
          (tag || callee || !(ts.isArrowFunction(value) || ts.isBlock(value)))
        )
          follow(info, value);
        return;
      }
      const imp = imports.get(id.text);
      if (!imp) return;
      if (imp.from.endsWith('.css')) {
        if (targetFor(imp.from)) pending.add(imp.from);
        return;
      }
      if (appWindow(imp.from, [imp.name])) {
        fault(file, line(tree, id), 'App window');
        return;
      }
      if (imp.from.startsWith('src/components/ui')) return;
      if (!tag && !callee) return;
      const next = targetFor(imp.from);
      if (!next || pending.has(next)) return;
      if (!next.endsWith('.tsx')) {
        if (tag) pending.add(next);
        return;
      }
      // A frame and a sign-in form can be exports of the very same file.
      const child = source(next);
      const entry = child.bindings.get(child.tree)?.get(imp.name);
      const forwarded = child.exports.get(imp.name);
      if (entry) follow(child, entry.initializer ?? entry.body);
      else if (forwarded) {
        const target = targetFor(forwarded.from);
        if (target) pending.add(target);
      } else if (tag) pending.add(next);
    }
    function walk(child) {
      if (
        ts.isCallExpression(child) &&
        child.expression.kind === ts.SyntaxKind.ImportKeyword &&
        child.arguments.length &&
        ts.isStringLiteralLike(child.arguments[0])
      ) {
        const next = targetFor(resolve(file, child.arguments[0].text));
        if (next) pending.add(next);
      }
      reference(child);
      ts.forEachChild(child, walk);
    }
    walk(node);
  }
  for (const [file, { code }] of modules) {
    if (
      !file.endsWith('.tsx') ||
      file.startsWith('src/pages/e2e/') ||
      pending.has(file) ||
      !SURFACE.test(code)
    )
      continue;
    const info = source(file);
    function find(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(info.tree);
        const name = info.imports.get(tag)?.name ?? tag;
        if (SURFACE.test(name)) {
          if (
            name === 'NetworkedGameSurface' &&
            !node.attributes.properties.some(
              (a) =>
                ts.isJsxAttribute(a) &&
                a.name.text === 'fitViewport' &&
                (!a.initializer ||
                  a.initializer.expression?.kind !==
                    ts.SyntaxKind.FalseKeyword),
            )
          )
            fault(file, line(info.tree, node), 'Inset battle map');
          // Walk out through JSX only. A frame and its other children still
          // show around {playing ? <Board /> : <SignIn />}, but SignIn does not.
          let child = ts.isJsxOpeningElement(node) ? node.parent : node;
          follow(info, child);
          for (
            let up = child.parent;
            up && !ts.isStatement(up) && !ts.isArrowFunction(up);
            up = up.parent
          ) {
            if (ts.isJsxElement(up)) follow(info, up.openingElement);
            if (ts.isJsxElement(up) || ts.isJsxFragment(up)) {
              for (const sibling of up.children)
                if (sibling !== child) follow(info, sibling);
            }
            child = up;
          }
        }
      }
      ts.forEachChild(node, find);
    }
    find(info.tree);
  }
}

export function openBattleWindowOwner(root, report) {
  const modules = new Map();
  const pending = new Set();
  const targetFor = (name) =>
    name.endsWith('.css')
      ? fs.existsSync(path.join(root, name))
        ? name
        : undefined
      : ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
          .map((ext) => name + ext)
          .find((candidate) => modules.has(candidate));
  function fault(file, line, kind) {
    report(
      'battle-window-owner',
      file,
      line,
      kind + '. Use the shared battle parts in compactBattle/BattleWindow.',
    );
  }
  function inspect(file, code, firstLine = 1) {
    const sheet = file.endsWith('.css');
    if (file === PARTS + 'BattleButton.module.css') return;
    const check = (pattern, kind, skip = () => false) => {
      for (const match of code.matchAll(pattern)) {
        if (skip(match)) continue;
        fault(
          file,
          firstLine + code.slice(0, match.index).split('\n').length - 1,
          kind,
        );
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
    // Referencing the shared selection line is fine. Repainting it here or
    // appending another shadow would let a panel invent its own frame.
    check(/(?<![-\w])--selected-rim['"]?\s*:/g, 'Independent window style');
    check(STYLE, 'Independent window style', ([, value]) =>
      /^(?:none|var\(--(?:button|selected)-rim\)|inset 0 0 0 1(?:\.5)?px (?:currentColor|var\(--tactical-(?:primary|border-strong)\)))$/.test(
        value.trim(),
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
      checkBoardCallers(modules, pending, inspect, fault, targetFor);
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
          if (appWindow(name, imp.importedNames))
            fault(file, imp.line, 'App window');
          if (name.startsWith('src/components/ui')) continue;
          const target = targetFor(name);
          if (target) pending.add(target);
        }
      }
    },
  };
}
