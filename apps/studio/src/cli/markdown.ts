import { markdownTable } from "markdown-table";
import type {
  ConnectionsResult,
  TablesResult,
  ViewsResult,
  MaterializedViewsResult,
  RoutinesResult,
  QueryResult,
  SavedQueriesResult,
  SchemasResult,
  ColumnsResult,
  KeysResult,
  IndexesResult,
  TriggersResult,
  TabsResult,
} from "./protocol";
import type { DatabaseEntity } from "@/lib/db/models";

function entityList(entities: DatabaseEntity[] = [], empty: string): string {
  if (entities.length === 0) {
    return empty;
  }
  return table(
    ["Schema", "Name"],
    entities.map((e) => [e.schema ?? "", e.name]),
  );
}

function cell(value: unknown): string {
  if (value === null || value === undefined) {
    return "NULL";
  }
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else if (typeof value === "object") {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r\n|\r|\n/g, "<br>");
}

function tableSection(result: DatabaseEntity, ...body: string[]): string {
  const fullName = result.schema
    ? `${result.schema}.${result.name}`
    : result.name;
  return [
    `# ${fullName} (${result.entityType})`,
    "",
    ...body,
  ].join("\n");
}

function yesNo(value: unknown): string {
  return value ? "yes" : "no";
}

function table(headers: string[], rows: unknown[][]): string {
  return markdownTable([headers, ...rows.map((row) => row.map(cell))]);
}

const markdownFormatters = {
  connections(result: ConnectionsResult): string {
    const connections = result.connections;
    if (!connections || connections.length === 0) {
      return "No open connections.";
    }
    return table(
      ["Name", "Id", "Type", "Default database", "Read only"],
      connections.map((c) => [
        c.name,
        c.id,
        c.connectionType,
        c.defaultDatabase,
        yesNo(c.readOnlyMode),
      ]),
    );
  },

  schemas(result: SchemasResult): string {
    const schemas = result.schemas || [];
    if (schemas.length === 0) {
      return "No schemas.";
    }
    return schemas.map((s) => `- ${s}`).join("\n");
  },

  tables(result: TablesResult): string {
    return entityList(result.tables, "No tables found.");
  },

  views(result: ViewsResult): string {
    return entityList(result.views, "No views found.");
  },

  materializedViews(result: MaterializedViewsResult): string {
    return entityList(result.materializedViews, "No materialized views found.");
  },

  routines(result: RoutinesResult): string {
    const routines = result.routines || [];
    if (routines.length === 0) {
      return "No routines found.";
    }
    return table(
      ["Schema", "Name", "Routine type", "Returns"],
      routines.map((r) => [
        r.schema ?? "",
        r.name,
        r.type ?? "",
        r.returnType ?? "",
      ]),
    );
  },


  columns(result: ColumnsResult): string {
    const columns = result.columns || [];
    return tableSection(
      result,
      columns.length === 0
        ? "No columns."
        : table(
            ["Name", "Type", "Nullable", "Default"],
            columns.map((c) => [
              c.columnName,
              c.dataType,
              c.nullable === undefined ? "" : yesNo(c.nullable),
              c.defaultValue ?? "",
            ]),
          ),
    );
  },

  keys(result: KeysResult): string {
    const primaryKeys = result.primaryKeys || [];
    const foreignKeys = result.foreignKeys || [];
    return tableSection(
      result,
      "## Primary key",
      primaryKeys.length ? primaryKeys.join(", ") : "None",
      "",
      "## Foreign keys",
      foreignKeys.length === 0
        ? "None"
        : table(
            ["Name", "From column", "To table", "To column", "On update", "On delete"],
            foreignKeys.map((r) => [
              r.constraintName ?? "",
              Array.isArray(r.fromColumn) ? r.fromColumn.join(", ") : r.fromColumn,
              r.toSchema ? `${r.toSchema}.${r.toTable}` : r.toTable,
              Array.isArray(r.toColumn) ? r.toColumn.join(", ") : r.toColumn,
              r.onUpdate ?? "",
              r.onDelete ?? "",
            ]),
          ),
    );
  },

  indexes(result: IndexesResult): string {
    const indexes = result.indexes || [];
    return tableSection(
      result,
      indexes.length === 0
        ? "None"
        : table(
            ["Name", "Columns", "Unique", "Primary"],
            indexes.map((i) => [
              i.name,
              (i.columns || [])
                .map((c) => (c.order ? `${c.name} ${c.order}` : c.name))
                .join(", "),
              yesNo(i.unique),
              yesNo(i.primary),
            ]),
          ),
    );
  },

  triggers(result: TriggersResult): string {
    const triggers = result.triggers || [];
    return tableSection(
      result,
      triggers.length === 0
        ? "None"
        : table(
            ["Name", "Timing", "Event", "Action"],
            triggers.map((t) => [t.name, t.timing, t.manipulation, t.action]),
          ),
    );
  },

  query(result: QueryResult): string {
    const lines: string[] = [];
    const results = result.results || [];
    if (result.editedSql !== undefined) {
      lines.push(
        "The user edited the query and ran this instead:",
        "```sql",
        result.editedSql.trimEnd(),
        "```",
        "",
      );
    }
    if (results.length === 0) {
      lines.push("The query returned no results.");
    }
    results.forEach((r, index) => {
      if (index > 0) {
        lines.push("");
      }
      const title = results.length > 1 ? `## Result ${index + 1}` : "## Result";
      const parts: string[] = [];
      if (r.command) {
        parts.push(String(r.command));
      }
      if (r.columns.length > 0) {
        parts.push(
          r.truncated
            ? `first ${r.rowCount} of ${r.totalRowCount} rows`
            : `${r.rowCount} row${r.rowCount === 1 ? "" : "s"}`,
        );
      }
      // drivers report 0 changes for a select; only statements without a result set show it
      if (
        r.columns.length === 0 &&
        r.affectedRows !== null &&
        r.affectedRows !== undefined
      ) {
        parts.push(
          `${r.affectedRows} row${r.affectedRows === 1 ? "" : "s"} affected`,
        );
      }
      lines.push(parts.length ? `${title} (${parts.join(", ")})` : title);
      if (r.columns.length > 0) {
        lines.push(
          table(
            r.columns,
            r.rows.map((row) => r.columns.map((c) => row[c])),
          ),
        );
      }
    });
    return lines.join("\n");
  },

  tabs(result: TabsResult): string {
    if (result.tabs.length === 0) {
      return "No open tabs.";
    }
    return table(
      ["Id", "Type", "Title", "Active", "Unsaved"],
      result.tabs.map((t) => [
        t.id,
        t.type,
        t.title,
        yesNo(t.active),
        yesNo(t.unsaved),
      ]),
    );
  },
  savedQueries(result: SavedQueriesResult): string {
    if (result.savedQueries.length === 0) {
      return "No saved queries.";
    }
    return table(
      ["Id", "Title", "Excerpt", "Updated"],
      result.savedQueries.map((q) => [q.id, q.title, q.excerpt, q.updatedAt]),
    );
  },
};

type MarkdownFormatters = typeof markdownFormatters;

export function toMarkdown<K extends keyof MarkdownFormatters>(
  kind: K,
  result: Parameters<MarkdownFormatters[K]>[0],
): string {
  const format = markdownFormatters[kind] as (result: unknown) => string;
  return format(result);
}
