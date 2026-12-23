/**
 * Export-surface check for the Engine launch facade (rule
 * battle-facade-no-engine-leak in check-domain-ownership.ts). The facade
 * imports the engine, so an import ban cannot guard it; instead the module's
 * exports are enumerated with the type checker (named, default, anonymous
 * default, re-exported and namespace members) and each one is checked twice:
 * its type is walked through parameters, returns, properties, generic
 * arguments, union/intersection members, aliases and base types, and the type
 * syntax of its facade declarations (signatures, type parameters, heritage,
 * property types, and facade-local types they name) is resolved symbol by
 * symbol, which covers conditional, mapped and indexed-access types. Public
 * and protected members count (subclasses read protected ones); private and
 * #private members and overload implementation signatures do not. A facade
 * file that does not type-check fails, because unresolved types read as clean,
 * and so does one containing `@ts-nocheck`, `@ts-ignore` or `@ts-expect-error`.
 * Facade files must be TypeScript modules: `.d.ts` files (unchecked under
 * skipLibCheck), JavaScript files and global scripts (no import or export,
 * whose top-level declarations land in global scope) fail outright, and so do
 * side-effect imports and `/// <reference path|types>` directives, which can
 * pull a global script from outside the facade into scope (`/// <reference
 * lib>` is allowed: it loads only TypeScript's own lib files). `declare module
 * '…'` and `declare global` blocks fail outright too, because they change
 * types every view sees without passing through the export surface.
 *
 * Known limitation: named types declared outside the facade (e.g. a store
 * state type holding `InteractiveSession | null`, or a wrapper interface from
 * another directory) are checked by location and generic arguments only, not
 * opened up, so engine types and IAdaptedUnit are found only at the facade's
 * own surface and in types declared inside src/lib/battle/**. Global scripts
 * already inside the tsconfig include (`src/**`) are global whether or not
 * anything imports them; that is a repo-wide gap outside this rule.
 */
import * as path from 'node:path';
import * as ts from 'typescript';

import { aliasPaths } from '../lib/package-roots.cjs';

export interface IFacadeLeak {
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

interface IFacadeAuditInput {
  readonly root: string;
  /** Repo-relative facade files (posix separators). */
  readonly files: readonly string[];
  readonly isForbidden: (repoPath: string) => boolean;
  readonly forbiddenTypeNames: readonly string[];
  readonly resolveTarget: (
    importer: string,
    specifier: string,
  ) => string | null;
}

/** Used when the root has no tsconfig.json (test fixtures). */
const FALLBACK_CONFIG = {
  compilerOptions: {
    target: 'es2017',
    module: 'esnext',
    moduleResolution: 'bundler',
    strict: true,
    paths: { '@/*': aliasPaths('@/*').map((entry) => `./${entry}`) },
  },
};

function compilerOptions(root: string): ts.CompilerOptions {
  const read = ts.readConfigFile(
    path.join(root, 'tsconfig.json'),
    ts.sys.readFile,
  );
  const parsed = ts.parseJsonConfigFileContent(
    read.error ? FALLBACK_CONFIG : read.config,
    ts.sys,
    root,
  );
  return {
    ...parsed.options,
    noEmit: true,
    incremental: false,
    skipLibCheck: true,
  };
}

/** Parsed and bound `lib.*.d.ts` files of this TypeScript, by file and parse options. */
const libFiles = new Map<string, ts.SourceFile>();

/**
 * The default compiler host, except that TypeScript's own lib files are parsed
 * once per process: they cannot change under it, and they are most of the cost
 * of a program over a few facade files. Every other file is read each time.
 */
function compilerHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const libDir = path.dirname(ts.getDefaultLibFilePath(options));
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, parse, ...rest) => {
    if (path.dirname(fileName) !== libDir)
      return read(fileName, parse, ...rest);
    const key = `${fileName}\0${JSON.stringify(parse)}`;
    let file = libFiles.get(key);
    if (!file) {
      file = read(fileName, parse, ...rest);
      if (file) libFiles.set(key, file);
    }
    return file;
  };
  return host;
}

const NAMED_TYPE =
  ts.SymbolFlags.Interface |
  ts.SymbolFlags.Class |
  ts.SymbolFlags.Enum |
  ts.SymbolFlags.TypeAlias;

/**
 * Declaration files are not type-checked under skipLibCheck and JavaScript has
 * no declared types, so neither can be verified.
 */
const isCheckableSource = (rel: string): boolean =>
  /\.[cm]?tsx?$/.test(rel) && !/\.d\.[cm]?ts$/.test(rel);

/**
 * Directives that hide diagnostics. TypeScript reads pragma names in any case
 * and `@ts-ignore` / `@ts-expect-error` with any suffix, so neither is
 * matched exactly. Matched anywhere in the text, so the phrase in a string
 * literal also fails; a facade has no reason to contain it.
 */
const CHECK_DIRECTIVE = /@ts-(?:nocheck|ignore|expect-error)/gi;

/** `declare module '…'` or `declare global` blocks anywhere in `sf`. */
function moduleAugmentations(sf: ts.SourceFile): ts.ModuleDeclaration[] {
  const found: ts.ModuleDeclaration[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isModuleDeclaration(node) &&
      (ts.isStringLiteral(node.name) ||
        (node.flags & ts.NodeFlags.GlobalAugmentation) !== 0)
    ) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function describeAugmentation(decl: ts.ModuleDeclaration): string {
  const target = ts.isStringLiteral(decl.name)
    ? `module '${decl.name.text}'`
    : 'global';
  const body = decl.body && ts.isModuleBlock(decl.body) ? decl.body : null;
  const names = (body?.statements ?? []).flatMap((s) => {
    const name = (s as ts.DeclarationStatement).name;
    return name && ts.isIdentifier(name) ? [name.text] : [];
  });
  return names.length > 0
    ? `${target} (augmenting ${names.join(', ')})`
    : target;
}

export function auditBattleFacadeSurface(
  input: IFacadeAuditInput,
): IFacadeLeak[] {
  const { root, isForbidden, forbiddenTypeNames, resolveTarget } = input;
  const leaks: IFacadeLeak[] = [];
  const checkable = input.files.filter((rel) => {
    if (isCheckableSource(rel)) return true;
    leaks.push({
      file: rel,
      line: 1,
      why: 'is a declaration or JavaScript file; facade files must be TypeScript source (.ts, .tsx, .mts, .cts) so their types are checked',
    });
    return false;
  });
  const local = new Set(checkable);
  const options = compilerOptions(root);
  const program = ts.createProgram(
    checkable.map((rel) => path.join(root, rel)),
    options,
    compilerHost(options),
  );
  const checker = program.getTypeChecker();
  const repoPath = (node: ts.Node): string =>
    path
      .relative(root, node.getSourceFile().fileName)
      .split(path.sep)
      .join('/');

  const leakOfSymbol = (sym: ts.Symbol | undefined): string | null => {
    const decls = sym?.declarations ?? [];
    if (!sym || decls.length === 0) return null;
    const forbiddenDecl = decls.find((d) => isForbidden(repoPath(d)));
    if (forbiddenDecl || forbiddenTypeNames.includes(sym.name)) {
      const decl = forbiddenDecl ?? decls[0];
      // A module symbol's name is its quoted absolute path.
      if (ts.isSourceFile(decl)) return repoPath(decl);
      return `${sym.name} (${repoPath(decl)})`;
    }
    return null;
  };
  const isForeignNamedType = (sym: ts.Symbol | undefined): boolean =>
    !!sym &&
    (sym.flags & NAMED_TYPE) !== 0 &&
    !(sym.declarations ?? []).some((d) => local.has(repoPath(d)));
  /** Private and #private members are hidden; protected ones reach subclasses. */
  const isPrivate = (decl: ts.Declaration): boolean => {
    const name = (decl as ts.NamedDeclaration).name;
    if (name && ts.isPrivateIdentifier(name)) return true;
    return (ts.getCombinedModifierFlags(decl) & ts.ModifierFlags.Private) !== 0;
  };
  const isVisible = (prop: ts.Symbol): boolean =>
    !prop.valueDeclaration || !isPrivate(prop.valueDeclaration);

  /** The first forbidden type reachable from `type`, or null. */
  const walk = (type: ts.Type, seen: Set<ts.Type>): string | null => {
    if (seen.has(type)) return null;
    seen.add(type);
    const each = (types: readonly ts.Type[]): string | null => {
      for (const t of types) {
        const leak = walk(t, seen);
        if (leak) return leak;
      }
      return null;
    };
    if (type.aliasSymbol) {
      const leak =
        leakOfSymbol(type.aliasSymbol) ?? each(type.aliasTypeArguments ?? []);
      if (leak || isForeignNamedType(type.aliasSymbol)) return leak;
    }
    if (type.isUnionOrIntersection()) return each(type.types);
    if (type.flags & ts.TypeFlags.TypeParameter) {
      return each(
        [type.getConstraint(), type.getDefault()].filter(
          (t): t is ts.Type => !!t,
        ),
      );
    }
    const sym = type.getSymbol();
    const symbolLeak = leakOfSymbol(sym);
    if (symbolLeak) return symbolLeak;
    if (!(type.flags & ts.TypeFlags.Object)) return null;
    const objectFlags = (type as ts.ObjectType).objectFlags;
    if (objectFlags & ts.ObjectFlags.Reference) {
      const leak = each(checker.getTypeArguments(type as ts.TypeReference));
      if (leak) return leak;
    }
    if (isForeignNamedType(sym)) return null;
    const parts: ts.Type[] = [];
    if (objectFlags & (ts.ObjectFlags.Class | ts.ObjectFlags.Interface)) {
      parts.push(...(checker.getBaseTypes(type as ts.InterfaceType) ?? []));
    }
    for (const prop of checker.getPropertiesOfType(type)) {
      if (isVisible(prop)) parts.push(checker.getTypeOfSymbol(prop));
    }
    const signatures = [
      ...checker.getSignaturesOfType(type, ts.SignatureKind.Call),
      ...checker.getSignaturesOfType(type, ts.SignatureKind.Construct),
    ];
    for (const sig of signatures) {
      parts.push(...(sig.getTypeParameters() ?? []));
      parts.push(...sig.getParameters().map((p) => checker.getTypeOfSymbol(p)));
      parts.push(sig.getReturnType());
    }
    parts.push(...checker.getIndexInfosOfType(type).map((info) => info.type));
    return each(parts);
  };

  const resolve = (sym: ts.Symbol): ts.Symbol =>
    sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  /** Callers see an overloaded function's overload signatures, not its body's. */
  const isOverloadImplementation = (node: ts.Node): boolean =>
    (ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node)) &&
    checker.isImplementationOfOverload(node) === true;
  const localDecls = (sym: ts.Symbol): ts.Declaration[] =>
    (sym.declarations ?? []).filter(
      (d) =>
        local.has(repoPath(d)) &&
        !ts.isSourceFile(d) &&
        !ts.isModuleDeclaration(d) &&
        !isOverloadImplementation(d),
    );
  const isHiddenMember = (node: ts.Node): boolean =>
    (ts.isClassElement(node) && isPrivate(node)) ||
    isOverloadImplementation(node);
  const isFunctionOrClassExpression = (node: ts.Node): boolean =>
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isClassExpression(node);
  /** Bodies and value initializers are implementation, not surface. */
  const isImplementation = (parent: ts.Node, child: ts.Node): boolean => {
    if (ts.isFunctionLike(parent) && 'body' in parent) {
      if (parent.body === child) return true;
    }
    const valueSlot =
      ((ts.isVariableDeclaration(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isParameter(parent) ||
        ts.isEnumMember(parent)) &&
        parent.initializer === child) ||
      (ts.isExportAssignment(parent) && parent.expression === child);
    return valueSlot && !isFunctionOrClassExpression(child);
  };
  const referencedName = (node: ts.Node): ts.Node | undefined => {
    if (ts.isTypeReferenceNode(node)) return node.typeName;
    if (ts.isExpressionWithTypeArguments(node)) return node.expression;
    if (ts.isTypeQueryNode(node)) return node.exprName;
    if (ts.isImportTypeNode(node)) {
      if (node.qualifier) return node.qualifier;
      return ts.isLiteralTypeNode(node.argument)
        ? node.argument.literal
        : undefined;
    }
    return undefined;
  };

  /** The first forbidden symbol named in the type syntax of `decl`. */
  const syntaxLeak = (decl: ts.Node, seen: Set<ts.Symbol>): string | null => {
    let found: string | null = null;
    const visit = (node: ts.Node): void => {
      if (found || isHiddenMember(node)) return;
      const name = referencedName(node);
      const sym = name && checker.getSymbolAtLocation(name);
      if (sym) found = referencedLeak(resolve(sym), seen);
      if (found) return;
      ts.forEachChild(node, (child) => {
        if (!isImplementation(node, child)) visit(child);
      });
    };
    visit(decl);
    return found;
  };
  /** A named symbol leaks, or is facade-local and its syntax leaks. */
  const referencedLeak = (
    sym: ts.Symbol,
    seen: Set<ts.Symbol>,
  ): string | null => {
    if (seen.has(sym)) return null;
    seen.add(sym);
    const own = leakOfSymbol(sym);
    if (own) return own;
    for (const decl of localDecls(sym)) {
      const leak = syntaxLeak(decl, seen);
      if (leak) return leak;
    }
    return null;
  };

  const symbolLeak = (
    exported: ts.Symbol,
    seen: Set<ts.Symbol> = new Set(),
  ): string | null => {
    const sym = resolve(exported);
    if (seen.has(sym)) return null;
    seen.add(sym);
    const own = leakOfSymbol(sym);
    if (own) return own;
    if (sym.flags & ts.SymbolFlags.Module) {
      for (const member of checker.getExportsOfModule(sym)) {
        const leak = symbolLeak(member, seen);
        if (leak) return leak;
      }
    }
    const types: ts.Type[] = [];
    if (sym.flags & NAMED_TYPE)
      types.push(checker.getDeclaredTypeOfSymbol(sym));
    if (sym.flags & ts.SymbolFlags.Value)
      types.push(checker.getTypeOfSymbol(sym));
    for (const t of types) {
      const leak = walk(t, new Set());
      if (leak) return leak;
    }
    for (const decl of localDecls(sym)) {
      const leak = syntaxLeak(decl, seen);
      if (leak) return leak;
    }
    return null;
  };

  for (const rel of checkable) {
    const sf = program.getSourceFile(path.join(root, rel));
    if (!sf) continue;
    const fail = (pos: number, why: string): void => {
      const { line } = sf.getLineAndCharacterOfPosition(pos);
      leaks.push({ file: rel, line: line + 1, why });
    };
    const report = (site: ts.Node, why: string): void =>
      fail(site.getStart(sf), why);
    const check = (sym: ts.Symbol | undefined, site: ts.Node, name: string) => {
      const leak = sym && symbolLeak(sym);
      if (leak) report(site, `exports ${name}, whose type reaches ${leak}`);
    };
    if (!ts.isExternalModule(sf)) {
      fail(
        0,
        'is a global script (no import or export); facade files must be modules, because a script can add engine types to the global scope outside the checked export surface',
      );
    }
    const pulled =
      'facade files may not pull other files into scope this way, because a global script outside the facade can add engine types to the global scope';
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && !stmt.importClause) {
        report(
          stmt,
          `has a side-effect import of ${stmt.moduleSpecifier.getText(sf)}; ${pulled}`,
        );
      }
    }
    for (const [kind, refs] of [
      ['path', sf.referencedFiles],
      ['types', sf.typeReferenceDirectives],
    ] as const) {
      for (const ref of refs) {
        fail(
          ref.pos,
          `has a /// <reference ${kind}="${ref.fileName}" />; ${pulled}`,
        );
      }
    }
    for (const m of sf.text.matchAll(CHECK_DIRECTIVE)) {
      fail(
        m.index,
        `contains ${m[0]}; facade files may not suppress type errors, because a hidden error can make an engine type read as clean`,
      );
    }
    for (const d of [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ]) {
      if (d.category !== ts.DiagnosticCategory.Error) continue;
      fail(
        d.start ?? 0,
        `does not type-check (TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}); the facade must type-check cleanly to be verified`,
      );
    }
    for (const decl of moduleAugmentations(sf)) {
      report(
        decl,
        `declares ${describeAugmentation(decl)}; facade files may not augment or declare modules or the global scope, because that changes types every view sees outside the checked export surface`,
      );
    }
    const reported = new Set<ts.Node>();
    for (const stmt of sf.statements) {
      if (!ts.isExportDeclaration(stmt) || !stmt.moduleSpecifier) continue;
      const spec = stmt.moduleSpecifier;
      const target = ts.isStringLiteral(spec)
        ? resolveTarget(rel, spec.text)
        : null;
      if (target && isForbidden(target)) {
        report(stmt, `re-exports ${target}`);
        reported.add(stmt);
      } else if (!stmt.exportClause) {
        // `export * from` members are declared elsewhere; report them here.
        const mod = checker.getSymbolAtLocation(spec);
        for (const sym of mod ? checker.getExportsOfModule(mod) : []) {
          check(sym, stmt, sym.name);
        }
      }
    }
    const moduleSymbol = checker.getSymbolAtLocation(sf);
    for (const sym of moduleSymbol
      ? checker.getExportsOfModule(moduleSymbol)
      : []) {
      const site = sym.declarations?.find((d) => d.getSourceFile() === sf);
      if (!site) continue;
      const owner = ts.findAncestor(site, ts.isExportDeclaration);
      if (owner && reported.has(owner)) continue;
      check(sym, site, sym.name);
    }
  }
  return leaks;
}
