import {
  CliError,
  TABLE_FILTER_TYPES,
  type OpenTabResult,
  type OpenTableTabParams,
  type TableFilter,
  type TableFilterInput,
} from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
import type { CliRequestContext } from "../types";
import { findTable, tableNameSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcp/toolShared";

const FILTER_HINT =
  "Pass a raw condition such as \"name like 'A%'\", or a list of " +
  '{ "field", "type", "value", "op" } rows. ' +
  `Types: ${TABLE_FILTER_TYPES.join(", ")}.`;

function isListType(type: string): boolean {
  return type === "in" || type === "not in";
}

function isNullType(type: string): boolean {
  return type === "is" || type === "is not";
}

/** Checks the filter against the table's columns and the dialect, and puts it in the shape the filter builder keeps. */
async function prepareFilters(
  filters: TableFilterInput,
  table: { name: string; schema?: string; entityType: string },
  context: CliRequestContext,
): Promise<TableFilterInput> {
  const { state } = context;
  const disabled = state.dialectData?.disabledFeatures ?? {};

  if (typeof filters === "string") {
    if (disabled.rawFilters) {
      throw new CliError(
        "NOT_PERMITTED",
        "This database does not support raw filters.",
        { hint: "Pass the filter as a list of rows instead." },
      );
    }
    return filters.trim();
  }

  if (disabled.builderFilters) {
    throw new CliError(
      "NOT_PERMITTED",
      "This database does not support the filter builder.",
      { hint: "Pass the filter as a raw condition instead." },
    );
  }

  const columns = await (table.entityType === "materialized-view"
    ? state.connection.listMaterializedViewColumns(table.name, table.schema)
    : state.connection.listTableColumns(table.name, table.schema));
  const names = columns.map((c) => c.columnName);

  return filters.map((filter, index): TableFilter => {
    const field =
      names.find((n) => n === filter.field) ??
      names.find((n) => n.toLowerCase() === filter.field.toLowerCase());
    if (!field) {
      throw new CliError(
        "NOT_FOUND",
        `"${table.name}" has no column named "${filter.field}".`,
        { hint: `Columns: ${names.join(", ")}.` },
      );
    }
    let value: string | string[] | undefined;
    if (isNullType(filter.type)) {
      value = undefined;
    } else if (isListType(filter.type)) {
      value = _.castArray(filter.value ?? []).map(String);
    } else if (Array.isArray(filter.value)) {
      throw new CliError(
        "NOT_PERMITTED",
        `Filter ${index + 1} has a list of values, which only "in" and "not in" take.`,
        { hint: FILTER_HINT },
      );
    } else {
      value = filter.value === undefined ? "" : String(filter.value);
    }
    return _.omitBy(
      { op: filter.op ?? "AND", field, type: filter.type, value },
      _.isUndefined,
    ) as TableFilter;
  });
}

export async function openTableTab(
  params: OpenTableTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const table = await findTable(params, context);
  const filters =
    params.filters === undefined
      ? undefined
      : await prepareFilters(params.filters, table, context);
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openTableTab",
    {
      name: table.name,
      schema: table.schema,
      entityType: table.entityType,
      filters,
    },
  );
  return { tabId };
}

const filterRowSchema = z.object(
  {
    field: z
      .string({ error: "Each filter row needs a field (a column name)." })
      .min(1, { error: "Each filter row needs a field (a column name)." })
      .describe("Column to filter on."),
    type: z
      .enum(TABLE_FILTER_TYPES, {
        error: (issue) => `Unknown filter type "${issue.input}".`,
      })
      .describe("Operator."),
    value: z
      .union([
        z.string(),
        z.number(),
        z.boolean(),
        z.array(z.union([z.string(), z.number(), z.boolean()])),
      ])
      .describe(
        'Value to compare with. A list for "in" and "not in"; left out for "is" and "is not".',
      )
      .optional(),
    op: z
      .enum(["AND", "OR"], {
        error: 'A filter row\'s op is either "AND" or "OR".',
      })
      .describe("How the row joins the one before it. Defaults to AND.")
      .optional(),
  },
  { error: "Each filter row is an object." },
);

const filterRowsSchema = z
  .array(filterRowSchema)
  .min(1, { error: "The list of filter rows is empty." });

export const tableFiltersSchema = z
  .unknown()
  .superRefine((value, ctx) => {
    if (typeof value === "string") {
      if (!value.trim()) {
        ctx.addIssue({ code: "custom", message: "The raw filter is empty." });
      }
      return;
    }
    if (!Array.isArray(value)) {
      ctx.addIssue({
        code: "custom",
        message: "A filter is a raw condition or a list of filter rows.",
        params: { hint: FILTER_HINT },
      });
      return;
    }
    const parsed = filterRowsSchema.safeParse(value);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const row = typeof issue.path[0] === "number" ? issue.path[0] + 1 : null;
      ctx.addIssue({
        code: "custom",
        message: row ? `Filter row ${row}: ${issue.message}` : issue.message,
        params: { hint: FILTER_HINT },
      });
    }
  })
  .describe(
    "Filter shown in the tab's filter builder: a raw condition such as \"name like 'A%'\", or a list of rows.",
  );

export const openTableTabParamsSchema = z.object({
  name: tableNameSchema,
  filters: tableFiltersSchema.optional(),
});

export const openTableTabTool: McpTool = {
  name: "open_table_tab",
  title: "Open a table tab",
  description:
    "Open a table or view in a tab in Beekeeper Studio and switch to it, optionally with a filter applied, so the user can browse its rows.",
  inputSchema: openTableTabParamsSchema
    .safeExtend({
      schema: z.string().describe("Schema of the table or view.").optional(),
      filters: z
        .union([z.string().min(1), filterRowsSchema])
        .describe(tableFiltersSchema.description)
        .optional(),
      connection: connectionProp,
    })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a table tab",
  },
};
