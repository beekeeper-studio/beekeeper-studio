/**
 * Foreign-key based JOIN completion.
 *
 * After `JOIN <table> [alias] ON `, offers the full join condition for every
 * foreign key linking the joined table with a table earlier in the statement,
 * written with the aliases already in the query, e.g. `c.id = o.customer_id`.
 *
 * Relations are loaded lazily through a `RelationsGetter`, the same way
 * columns are loaded through `columnsGetter`.
 */

import { Completion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { EditorState, Extension } from "@codemirror/state";
import { Entity, TableRelation } from "../../types";
import {
  completeConfig,
  identifierCompletionParams,
  nameCompletion,
  schemaCompletionFilter,
} from "./vendor/@codemirror/lang-sql/src/complete";

export type RelationsGetter = (
  entity: Entity
) => TableRelation[] | Promise<TableRelation[]>;

export interface StatementTable {
  name: string;
  schema?: string;
  alias?: string;
}

/** Ranks ON conditions above columns (boost 10) and keywords. */
const CONDITION_BOOST = 20;
/** Extra boost for tables linked by a foreign key to the statement's tables. */
const RELATED_BOOST = 5;
// "type" is the fallback for entities without an entityType (see utils.ts)
const TABLE_TYPES = ["table", "view", "materialized-view", "type"];

const IDENT = String.raw`(?:"(?:[^"]|"")+"|\x60[^\x60]+\x60|\[[^\]]+\]|[A-Za-z_][\w$]*)`;
const TABLE_REF = String.raw`${IDENT}(?:\s*\.\s*${IDENT})?`;
const NOT_ALIAS = [
  "as", "on", "join", "inner", "left", "right", "full", "cross", "outer",
  "natural", "where", "group", "order", "limit", "using", "set", "union",
];
const ALIAS = String.raw`(?:\s+(?:AS\s+)?(?!(?:${NOT_ALIAS.join("|")})\b)(${IDENT}))?`;

/** `JOIN <table> [AS] [alias] ON <optional partial identifier>` at the end */
const ON_POSITION = new RegExp(
  String.raw`\bJOIN\s+${TABLE_REF}${ALIAS}\s+ON\s+["\x60\[]?\w*$`,
  "i"
);

/** Whether `text` ends with `JOIN <table> [alias] ON `. */
export function isJoinOnPosition(text: string): boolean {
  return ON_POSITION.test(text) && /\s$/.test(text);
}

/** `JOIN <optional partial identifier>` at the end */
const TABLE_POSITION = /\bJOIN\s+["`[]?\w*$/i;

function unquote(id: string): string {
  if (id.startsWith('"')) return id.slice(1, -1).replace(/""/g, '"');
  if (id.startsWith("`") || id.startsWith("[")) return id.slice(1, -1);
  return id;
}

/**
 * Tables referenced after FROM/JOIN in `text`, in the order they appear.
 */
export function scanStatementTables(text: string): StatementTable[] {
  const re = new RegExp(
    String.raw`\b(?:FROM|JOIN)\s+(${IDENT})(?:\s*\.\s*(${IDENT}))?${ALIAS}`,
    "gi"
  );
  const tables: StatementTable[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const table: StatementTable = m[2]
      ? { name: unquote(m[2]), schema: unquote(m[1]) }
      : { name: unquote(m[1]) };
    if (m[3]) table.alias = unquote(m[3]);
    tables.push(table);
  }
  return tables;
}

function sameName(a: string, b?: string) {
  return !!b && a.toLowerCase() === b.toLowerCase();
}

function matches(table: StatementTable, name: string, schema?: string) {
  if (!sameName(table.name, name)) return false;
  return !table.schema || !schema || sameName(table.schema, schema);
}

function refParts(table: StatementTable): string[] {
  if (table.alias) return [table.alias];
  return table.schema ? [table.schema, table.name] : [table.name];
}

/**
 * Join conditions between `joined` and the `left` tables, one per foreign
 * key; conditions on later left tables come first.
 */
export function joinConditions(
  joined: StatementTable,
  left: StatementTable[],
  relations: TableRelation[],
  quote: (id: string) => string
): { label: string; detail?: string }[] {
  const ref = (t: StatementTable) => refParts(t).map(quote).join(".");
  const joinedRef = ref(joined);
  const found: { label: string; detail?: string; rank: number }[] = [];

  const add = (
    other: StatementTable,
    rank: number,
    joinedColumns: string[],
    otherColumns: string[],
    detail?: string
  ) => {
    const otherRef = ref(other);
    if (otherRef === joinedRef) return;
    const label = joinedColumns
      .map((col, i) => `${joinedRef}.${quote(col)} = ${otherRef}.${quote(otherColumns[i])}`)
      .join(" AND ");
    if (!found.some((f) => f.label === label)) found.push({ label, detail, rank });
  };

  for (const r of relations) {
    left.forEach((other, rank) => {
      if (matches(joined, r.fromTable, r.fromSchema) && matches(other, r.toTable, r.toSchema)) {
        add(other, rank, r.fromColumns, r.toColumns, r.constraintName);
      }
      if (matches(joined, r.toTable, r.toSchema) && matches(other, r.fromTable, r.fromSchema)) {
        add(other, rank, r.toColumns, r.fromColumns, r.constraintName);
      }
    });
  }

  return found
    .sort((a, b) => b.rank - a.rank)
    .map(({ label, detail }) => ({ label, detail }));
}

/** Text of the current statement up to `pos`. */
function statementTextBefore(state: EditorState, pos: number): string {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === "Statement") return state.sliceDoc(node.from, pos);
  }
  const before = state.sliceDoc(0, pos);
  return before.slice(before.lastIndexOf(";") + 1);
}

function identifierQuoter(state: EditorState) {
  const { dialect, quoteIdentifiers, quoteCharacter } = state.facet(completeConfig);
  const { idQuote, idCaseInsensitive, alwaysQuote } =
    identifierCompletionParams(dialect, quoteIdentifiers, quoteCharacter);
  return (id: string) =>
    (nameCompletion(id, "", idQuote, idCaseInsensitive, alwaysQuote).apply as string) ?? id;
}

function toEntity(table: StatementTable): Entity {
  return { entityType: "table", name: table.name, schema: table.schema };
}

async function conditionCompletions(
  state: EditorState,
  text: string,
  getter: RelationsGetter
): Promise<Completion[]> {
  const tables = scanStatementTables(text);
  const joined = tables[tables.length - 1];
  if (!joined) return [];
  const relations = (await getter(toEntity(joined))) || [];
  return joinConditions(joined, tables.slice(0, -1), relations, identifierQuoter(state))
    .map(({ label, detail }) => ({ label, detail, type: "join", boost: CONDITION_BOOST }));
}

/** Lowercased names of tables linked by a foreign key to `tables`. */
async function relatedTableNames(
  tables: StatementTable[],
  getter: RelationsGetter
): Promise<Set<string>> {
  const lists = await Promise.all(tables.map(async (t) => (await getter(toEntity(t))) || []));
  const related = new Set<string>();
  tables.forEach((table, i) => {
    for (const r of lists[i]) {
      if (matches(table, r.fromTable, r.fromSchema)) related.add(r.toTable.toLowerCase());
      if (matches(table, r.toTable, r.toSchema)) related.add(r.fromTable.toLowerCase());
    }
  });
  return related;
}

async function rankRelatedTables(
  text: string,
  options: Completion[],
  getter: RelationsGetter
): Promise<Completion[]> {
  const tables = scanStatementTables(text);
  if (!tables.length) return options;
  const related = await relatedTableNames(tables, getter);
  return options.map((o) =>
    TABLE_TYPES.includes(o.type) && related.has(o.label.toLowerCase())
      ? { ...o, boost: (o.boost ?? 0) + RELATED_BOOST, detail: "related" }
      : o
  );
}

export function joinCompletionSource(getter: RelationsGetter): Extension {
  return schemaCompletionFilter.of(async (context, source, options) => {
    if (source.parents.length > 0) return options;
    const text = statementTextBefore(context.state, context.pos);
    try {
      if (ON_POSITION.test(text)) {
        return (await conditionCompletions(context.state, text, getter)).concat(options);
      }
      if (TABLE_POSITION.test(text)) {
        return await rankRelatedTables(text, options, getter);
      }
    } catch (e) {
      console.error(e);
    }
    return options;
  });
}
