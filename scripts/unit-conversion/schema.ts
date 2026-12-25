/**
 * Checks data against the JSON Schemas in `public/data/equipment/_schema`.
 *
 * The generated Zod contracts read the same schemas but accept unknown
 * properties, which the schemas forbid, so they cannot give this verdict. This
 * is a Draft 7 evaluator for the keywords the schemas use; it refuses a keyword
 * it does not know. Messages have the wording of Python's `jsonschema`, because
 * the committed reports and the rejection reasons quote them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type { JsonValue } from './json';

import {
  compareText,
  isJsonArray,
  jsonEntries,
  jsonNumber,
  parseJson,
} from './json';
import { SPACE, repr } from './python-values';

type Path = readonly (string | number)[];
type Fields = ReadonlyMap<string, JsonValue>;

interface SchemaError {
  readonly path: Path;
  readonly message: string;
}

interface Scope {
  readonly document: Fields;
  readonly documents: ReadonlyMap<string, Fields>;
}

type Keyword = (
  rule: JsonValue,
  value: JsonValue,
  at: Path,
  scope: Scope,
  schema: Fields,
) => readonly SchemaError[];

function fieldsOf(value: JsonValue | undefined): Fields | undefined {
  const entries = jsonEntries(value);
  return entries && new Map(entries);
}

const schemaFields = new WeakMap<object, Fields>();

/** `fieldsOf` for a part of a schema, which never changes and is read for every value. */
function fieldsOfSchema(schema: JsonValue | undefined): Fields | undefined {
  if (typeof schema !== 'object' || schema === null) return undefined;
  const known = schemaFields.get(schema);
  if (known) return known;
  const fields = fieldsOf(schema);
  if (fields) schemaFields.set(schema, fields);
  return fields;
}

function listOf(value: JsonValue): readonly JsonValue[] {
  return isJsonArray(value) ? value : [value];
}

function isType(value: JsonValue, type: JsonValue): boolean {
  const number = jsonNumber(value);
  switch (type) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return number !== undefined;
    case 'integer':
      return Number.isInteger(number);
    case 'array':
      return isJsonArray(value);
    case 'object':
      return jsonEntries(value) !== undefined;
    default:
      throw new Error(`Unknown schema type ${repr(type)}`);
  }
}

function isEqual(left: JsonValue, right: JsonValue): boolean {
  const number = jsonNumber(left);
  if (number !== undefined) return number === jsonNumber(right);
  if (isJsonArray(left))
    return (
      isJsonArray(right) &&
      left.length === right.length &&
      left.every((item, index) => isEqual(item, right[index] ?? null))
    );
  const fields = fieldsOf(left);
  if (!fields) return left === right;
  const others = fieldsOf(right);
  return (
    others !== undefined &&
    fields.size === others.size &&
    [...fields].every(([key, item]) => {
      const other = others.get(key);
      return other !== undefined && isEqual(item, other);
    })
  );
}

const patterns = new Map<string, RegExp>();

/** Compiles a Python pattern. `$` also matches before a last line end, and `\S` uses Python's whitespace. */
function compilePattern(source: string): RegExp {
  let pattern = patterns.get(source);
  if (pattern) return pattern;
  let text = '';
  let inClass = false;
  for (const [part] of source.matchAll(/\\.|[^\\]/gs)) {
    if (/^\\[^sS.\\]$/.test(part))
      throw new Error(`Unsupported escape ${part} in pattern ${source}`);
    if (part === '[') inClass = true;
    if (part === ']') inClass = false;
    // Inside a class the schemas write only [\s\S], which is any character.
    if (part === '\\S' && !inClass) text += `[^${SPACE}]`;
    else if (part === '\\s' && !inClass) text += `[${SPACE}]`;
    else if (part === '$' && !inClass) text += '(?=\\n?(?![\\s\\S]))';
    else text += part;
  }
  pattern = new RegExp(text, 'u');
  patterns.set(source, pattern);
  return pattern;
}

/** A limit on a number: an error when `fails` holds. */
function numberLimit(
  fails: (value: number, limit: number) => boolean,
  text: string,
): Keyword {
  return (rule, value, at) => {
    const number = jsonNumber(value);
    return number !== undefined && fails(number, jsonNumber(rule) ?? 0)
      ? [{ path: at, message: `${repr(value)} is ${text} of ${repr(rule)}` }]
      : [];
  };
}

/** A limit on a size: an error when the value has a size and `fails` holds. */
function sizeLimit(
  sizeOf: (value: JsonValue) => number | undefined,
  fails: (size: number, limit: number) => boolean,
  text: (limit: number) => string,
): Keyword {
  return (rule, value, at) => {
    const size = sizeOf(value);
    const limit = jsonNumber(rule) ?? 0;
    return size !== undefined && fails(size, limit)
      ? [{ path: at, message: `${repr(value)} ${text(limit)}` }]
      : [];
  };
}

const itemCount = (value: JsonValue) =>
  isJsonArray(value) ? value.length : undefined;

function matches(schema: JsonValue, value: JsonValue, scope: Scope): boolean {
  return check(schema, value, [], scope).length === 0;
}

function resolve(reference: string, scope: Scope): readonly [JsonValue, Scope] {
  const [id = '', pointer = ''] = reference.split('#');
  const document = id ? scope.documents.get(id) : scope.document;
  if (!document) throw new Error(`Unknown schema ${reference}`);
  let schema: JsonValue = document;
  for (const key of pointer.split('/').slice(1)) {
    const next: JsonValue | undefined = fieldsOf(schema)?.get(key);
    if (next === undefined) throw new Error(`Unknown schema ${reference}`);
    schema = next;
  }
  return [schema, { ...scope, document }];
}

function noneValid(value: JsonValue, at: Path): readonly SchemaError[] {
  const message = `${repr(value)} is not valid under any of the given schemas`;
  return [{ path: at, message }];
}

const ignored: Keyword = () => [];

const KEYWORDS: ReadonlyMap<string, Keyword> = new Map<string, Keyword>([
  ['$schema', ignored],
  ['$id', ignored],
  ['$defs', ignored],
  ['title', ignored],
  ['description', ignored],
  ['default', ignored],
  // `if` reads this one.
  ['then', ignored],
  [
    'type',
    (rule, value, at) => {
      const types = listOf(rule);
      if (types.some((type) => isType(value, type))) return [];
      const names = types.map(repr).join(', ');
      return [{ path: at, message: `${repr(value)} is not of type ${names}` }];
    },
  ],
  [
    'enum',
    (rule, value, at) =>
      listOf(rule).some((item) => isEqual(item, value))
        ? []
        : [
            {
              path: at,
              message: `${repr(value)} is not one of ${repr(rule)}`,
            },
          ],
  ],
  [
    'const',
    (rule, value, at) =>
      isEqual(value, rule)
        ? []
        : [{ path: at, message: `${repr(rule)} was expected` }],
  ],
  [
    'pattern',
    (rule, value, at) =>
      typeof value !== 'string' || compilePattern(String(rule)).test(value)
        ? []
        : [
            {
              path: at,
              message: `${repr(value)} does not match ${repr(rule)}`,
            },
          ],
  ],
  [
    'minimum',
    numberLimit((value, limit) => value < limit, 'less than the minimum'),
  ],
  [
    'maximum',
    numberLimit((value, limit) => value > limit, 'greater than the maximum'),
  ],
  [
    'exclusiveMinimum',
    numberLimit(
      (value, limit) => value <= limit,
      'less than or equal to the minimum',
    ),
  ],
  [
    'minLength',
    sizeLimit(
      (value) => (typeof value === 'string' ? [...value].length : undefined),
      (size, limit) => size < limit,
      (limit) => (limit === 1 ? 'should be non-empty' : 'is too short'),
    ),
  ],
  [
    'minItems',
    sizeLimit(
      itemCount,
      (size, limit) => size < limit,
      (limit) => (limit === 1 ? 'should be non-empty' : 'is too short'),
    ),
  ],
  [
    'maxItems',
    sizeLimit(
      itemCount,
      (size, limit) => size > limit,
      (limit) => (limit === 0 ? 'is expected to be empty' : 'is too long'),
    ),
  ],
  [
    'uniqueItems',
    (rule, value, at) =>
      rule === true &&
      isJsonArray(value) &&
      value.some((item, index) =>
        value.slice(0, index).some((other) => isEqual(item, other)),
      )
        ? [{ path: at, message: `${repr(value)} has non-unique elements` }]
        : [],
  ],
  [
    'minProperties',
    sizeLimit(
      (value) => jsonEntries(value)?.length,
      (size, limit) => size < limit,
      (limit) =>
        limit === 1 ? 'should be non-empty' : 'does not have enough properties',
    ),
  ],
  [
    'required',
    (rule, value, at) => {
      const fields = fieldsOf(value);
      return fields === undefined
        ? []
        : listOf(rule)
            .filter((name) => !fields.has(String(name)))
            .map((name) => ({
              path: at,
              message: `${repr(name)} is a required property`,
            }));
    },
  ],
  [
    'properties',
    (rule, value, at, scope) => {
      const fields = fieldsOf(value);
      return (jsonEntries(rule) ?? []).flatMap(([name, schema]) => {
        const item = fields?.get(name);
        return item === undefined
          ? []
          : check(schema, item, [...at, name], scope);
      });
    },
  ],
  [
    'additionalProperties',
    (rule, value, at, scope, schema) => {
      const known = fieldsOfSchema(schema.get('properties'));
      const extras = (jsonEntries(value) ?? []).filter(
        ([name]) => !known?.has(name),
      );
      if (rule === true || extras.length === 0) return [];
      if (rule !== false)
        return extras.flatMap(([name, item]) =>
          check(rule, item, [...at, name], scope),
        );
      const names = extras
        .map(([name]) => name)
        .sort(compareText)
        .map(repr)
        .join(', ');
      const verb = extras.length === 1 ? 'was' : 'were';
      return [
        {
          path: at,
          message: `Additional properties are not allowed (${names} ${verb} unexpected)`,
        },
      ];
    },
  ],
  [
    'propertyNames',
    (rule, value, at, scope) =>
      (jsonEntries(value) ?? []).flatMap(([name]) =>
        check(rule, name, at, scope),
      ),
  ],
  [
    'items',
    (rule, value, at, scope) => {
      if (isJsonArray(rule)) throw new Error('A list in `items` is not used');
      return isJsonArray(value)
        ? value.flatMap((item, index) =>
            check(rule, item, [...at, index], scope),
          )
        : [];
    },
  ],
  [
    'allOf',
    (rule, value, at, scope) =>
      listOf(rule).flatMap((schema) => check(schema, value, at, scope)),
  ],
  [
    'anyOf',
    (rule, value, at, scope) =>
      listOf(rule).some((schema) => matches(schema, value, scope))
        ? []
        : noneValid(value, at),
  ],
  [
    'oneOf',
    (rule, value, at, scope) => {
      const [first, ...more] = listOf(rule).filter((schema) =>
        matches(schema, value, scope),
      );
      if (first === undefined) return noneValid(value, at);
      if (more.length === 0) return [];
      const schemas = [...more, first].map(repr).join(', ');
      return [
        {
          path: at,
          message: `${repr(value)} is valid under each of ${schemas}`,
        },
      ];
    },
  ],
  [
    'not',
    (rule, value, at, scope) =>
      matches(rule, value, scope)
        ? [
            {
              path: at,
              message: `${repr(value)} should not be valid under ${repr(rule)}`,
            },
          ]
        : [],
  ],
  [
    'if',
    (rule, value, at, scope, schema) => {
      const then = schema.get('then');
      return then !== undefined && matches(rule, value, scope)
        ? check(then, value, at, scope)
        : [];
    },
  ],
]);

function check(
  schema: JsonValue,
  value: JsonValue,
  at: Path,
  scope: Scope,
): readonly SchemaError[] {
  if (schema === true) return [];
  if (schema === false)
    return [
      { path: at, message: `False schema does not allow ${repr(value)}` },
    ];
  const fields = fieldsOfSchema(schema);
  if (!fields) throw new Error(`Not a schema: ${repr(schema)}`);
  // In Draft 7 a reference replaces everything beside it.
  const reference = fields.get('$ref');
  if (reference !== undefined) {
    const [target, targetScope] = resolve(String(reference), scope);
    return check(target, value, at, targetScope);
  }
  return [...fields].flatMap(([name, rule]) => {
    const keyword = KEYWORDS.get(name);
    if (!keyword) throw new Error(`Unsupported schema keyword ${name}`);
    return keyword(rule, value, at, scope, fields);
  });
}

function comparePath(left: Path, right: Path): number {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const first = left[index];
    const second = right[index];
    const order =
      typeof first === 'number' && typeof second === 'number'
        ? first - second
        : compareText(String(first), String(second));
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

const SCHEMA_FILES = {
  ammunition: 'ammunition-schema.json',
  electronics: 'electronics-schema.json',
  misc_equipment: 'misc-equipment-schema.json',
  physical_weapon: 'physical-weapon-schema.json',
  source_provenance: 'source-provenance-schema.json',
  technology_advancements: 'technology-advancements-schema.json',
  unit: 'unit-schema.json',
  weapon: 'weapon-schema.json',
} as const;

export type Shape = keyof typeof SCHEMA_FILES;

const SCHEMA_FOLDER = path.join(
  __dirname,
  '../../public/data/equipment/_schema',
);

let loaded:
  | {
      readonly byFile: ReadonlyMap<string, Fields>;
      readonly byId: ReadonlyMap<string, Fields>;
    }
  | undefined;

function loadSchemas() {
  if (loaded) return loaded;
  const byFile = new Map<string, Fields>();
  const byId = new Map<string, Fields>();
  for (const file of readdirSync(SCHEMA_FOLDER)) {
    if (!file.endsWith('.json')) continue;
    const text = readFileSync(path.join(SCHEMA_FOLDER, file), 'utf8');
    const document = fieldsOf(parseJson(text));
    if (!document) throw new Error(`${file} is not a schema`);
    byFile.set(file, document);
    byId.set(String(document.get('$id')), document);
  }
  loaded = { byFile, byId };
  return loaded;
}

/** The violations of a schema as `shape.path: message`, ordered by path; empty for valid data. */
export function validate(shape: Shape, value: JsonValue): string[] {
  const { byFile, byId } = loadSchemas();
  const document = byFile.get(SCHEMA_FILES[shape]);
  if (!document) throw new Error(`The schema of ${shape} is missing`);
  return [...check(document, value, [], { document, documents: byId })]
    .sort((left, right) => comparePath(left.path, right.path))
    .map(
      (error) =>
        `${shape}.${error.path.join('.') || '<root>'}: ${error.message}`,
    );
}
