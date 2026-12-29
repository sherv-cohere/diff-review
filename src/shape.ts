import type { FileEntry, Row, ShapeItem, ShapeKind } from './types'
import { languageFor } from './viewer/highlight'

/** In the order the list shows them: `label` heads an item, and `one` and `many` count them in the summary. */
export const SHAPE_KINDS: Record<ShapeKind, { label: string; one: string; many: string }> = {
  file: { label: 'new file', one: 'file', many: 'files' },
  table: { label: 'new table', one: 'table', many: 'tables' },
  column: { label: 'new column', one: 'column', many: 'columns' },
  rpc: { label: 'new RPC', one: 'RPC', many: 'RPCs' },
  message: { label: 'new message', one: 'message', many: 'messages' },
  field: { label: 'new proto field', one: 'proto field', many: 'proto fields' },
  type: { label: 'new type', one: 'type', many: 'types' },
  function: { label: 'new function', one: 'function', many: 'functions' },
  flag: { label: 'bool flag', one: 'bool flag', many: 'bool flags' },
  dependency: { label: 'new dependency', one: 'dependency', many: 'dependencies' },
}

const ORDER = Object.keys(SHAPE_KINDS) as ShapeKind[]

/** `name` builds the item's name from the match; by default it is the last group that matched. */
type Rule = { kind: ShapeKind; pattern: RegExp; skip?: RegExp; name?: (match: RegExpExecArray) => string }

const GO: Rule[] = [
  { kind: 'type', pattern: /^type\s+(\w+)\s/ },
  {
    kind: 'function',
    pattern: /^func\s+(?:\(\s*\w*\s*\*?(\w+)[^)]*\)\s*)?(\w+)\s*[[(]/,
    skip: /^func\s+(Test|Benchmark|Fuzz|Example)\w*\(/,
    name: match => (match[1] === undefined ? `${match[2]}` : `${match[1]}.${match[2]}`),
  },
  { kind: 'column', pattern: /\bfield\.\w+\("(\w+)"/ },
  { kind: 'flag', pattern: /(?:^\s+|[(,]\s*)(\w+)\s+bool\b/ },
]

const TS: Rule[] = [
  { kind: 'type', pattern: /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:type|interface|class|enum)\s+(\w+)/ },
  { kind: 'function', pattern: /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+(\w+)/ },
  { kind: 'function', pattern: /^(?:export\s+)?const\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>/ },
  { kind: 'flag', pattern: /(\w+)\??\s*:\s*boolean\b/ },
]

const RUST: Rule[] = [
  { kind: 'type', pattern: /^\s*(?:pub(?:\([\w:]+\))?\s+)?(?:struct|enum|trait|type)\s+(\w+)/ },
  { kind: 'function', pattern: /^\s*(?:pub(?:\([\w:]+\))?\s+)?(?:const\s+)?(?:async\s+)?fn\s+(\w+)/ },
  { kind: 'flag', pattern: /(\w+)\s*:\s*bool\b/ },
]

const SQL: Rule[] = [
  { kind: 'table', pattern: /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(?:\w+\.)?(\w+)/i },
  { kind: 'column', pattern: /ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?\s+\w/i },
  {
    kind: 'column',
    pattern: /^\s+"?(\w+)"?\s+(?:varchar|text|char|int|integer|bigint|smallint|serial|bigserial|boolean|bool|jsonb|json|uuid|bytea|numeric|decimal|real|double|date|time|timestamp|timestamptz)\b/i,
    skip: /^\s+(?:CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i,
  },
]

const PROTO: Rule[] = [
  { kind: 'rpc', pattern: /^\s*rpc\s+(\w+)/ },
  { kind: 'message', pattern: /^\s*(?:message|enum)\s+(\w+)/ },
  { kind: 'field', pattern: /^\s*(?:optional\s+|repeated\s+)?[\w.]+(?:<[^>]+>)?\s+(\w+)\s*=\s*\d+\s*[;[]/ },
]

const GO_MOD: Rule[] = [{ kind: 'dependency', pattern: /^\s*(?:require\s+)?([\w.-]+\.[\w.-]+\/[\w./-]+)\s+v\d/, skip: /\/\/\s*indirect/ }]
const PACKAGE_JSON: Rule[] = [{ kind: 'dependency', pattern: /^\s*"(@?[\w.-]+(?:\/[\w.-]+)?)"\s*:\s*"(?:[\^~>=<]*\d|workspace:|file:|npm:|github:)/ }]
const CARGO_TOML: Rule[] = [{ kind: 'dependency', pattern: /^([\w-]+)\s*=\s*(?:"[\^~=<>]*\d|\{)/ }]

const BY_NAME: Record<string, Rule[]> = { 'go.mod': GO_MOD, 'package.json': PACKAGE_JSON, 'Cargo.toml': CARGO_TOML }
const BY_LANGUAGE: Record<string, Rule[]> = { go: GO, typescript: TS, tsx: TS, jsx: TS, rust: RUST, sql: SQL, proto: PROTO }

// Generated code (protobuf, connect, sqlc) is reviewed through its source, and its declarations would bury the
// rest. Repositories often mark only some of it in .gitattributes, which already hides those files.
const GENERATED_PATH = /(\.pb(\.\w+)?\.go|\.connect\.go|\.sql\.go|_gen\.go|\.gen\.\w+|_pb2(_grpc)?\.py|_pb\.[jt]s)$/

/** A down migration only undoes its up, so it adds nothing to review. */
function rulesFor(path: string): Rule[] {
  if (GENERATED_PATH.test(path) || path.endsWith('.down.sql')) return []
  return BY_NAME[path.split('/').pop() ?? path] ?? BY_LANGUAGE[languageFor(path) ?? ''] ?? []
}

function matchLine(rules: Rule[], text: string): { kind: ShapeKind; name: string } | null {
  for (const rule of rules) {
    if (rule.skip?.test(text)) continue
    const match = rule.pattern.exec(text)
    if (match === null) continue
    const name = rule.name?.(match) ?? match.filter(group => group !== undefined).at(-1)
    if (name !== undefined) return { kind: rule.kind, name }
  }
  return null
}

/**
 * The structural additions in each file's rows. A declaration whose name the same file also loses is an
 * edit or a move rather than something new, so it is left out.
 */
export function findShape(files: FileEntry[], rowsOf: (path: string) => Row[] | undefined): ShapeItem[] {
  const items: ShapeItem[] = []

  for (const file of files) {
    if (file.isBinary || file.status === 'D' || GENERATED_PATH.test(file.path)) continue
    if (file.status === 'A') items.push({ kind: 'file', name: file.path, path: file.path, line: 1 })

    const rules = rulesFor(file.path)
    const rows = rowsOf(file.path)
    if (rules.length === 0 || rows === undefined) continue

    const removed = new Set(rows.filter(row => row.kind === 'removed').map(row => matchLine(rules, row.text)?.name))
    for (const row of rows) {
      if (row.kind !== 'added') continue
      const found = matchLine(rules, row.text)
      if (found !== null && !removed.has(found.name)) items.push({ ...found, path: file.path, line: row.new })
    }
  }

  return items.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
}

/** "2 files, 1 column, 3 types": what the diff adds, by kind, in the order the list shows them. */
export function summarizeShape(items: ShapeItem[]): string {
  return ORDER.flatMap(kind => {
    const count = items.filter(item => item.kind === kind).length
    const { one, many } = SHAPE_KINDS[kind]
    return count === 0 ? [] : [`${count} ${count === 1 ? one : many}`]
  }).join(', ')
}
