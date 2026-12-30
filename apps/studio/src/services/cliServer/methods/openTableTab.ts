import {
  CliError,
  type OpenTabResult,
  type OpenTableTabParams,
  type TableFilterInput,
} from "@/cli/protocol";
import type { TableFilter } from "@/lib/db/models";
import { z } from "zod";
import _ from "lodash";
import { TableFilterSymbols } from "@/lib/db/types";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findEntity } from "../helpers";

const filterTypes = TableFilterSymbols.map((symbol) => symbol.value);

const FILTER_FORMAT =
  "Pass a raw condition such as \"name like 'A%'\", or a list of " +
  '{ "field", "type", "value", "op" } rows. ' +
  `Types: ${filterTypes.join(", ")}.`;

const filterRowSchema = z.object(
  {
    field: z
      .string({ error: "Each filter row needs a field (a column name)." })
      .min(1, { error: "Each filter row needs a field (a column name)." })
      .describe("Column to filter on."),
    type: z
      .enum(filterTypes, {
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
        message: `The filter is not valid. ${FILTER_FORMAT}`,
      });
      return;
    }
    const parsed = filterRowsSchema.safeParse(value);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const row = typeof issue.path[0] === "number" ? issue.path[0] + 1 : null;
      const problem = row
        ? `Filter row ${row}: ${issue.message}`
        : issue.message;
      ctx.addIssue({
        code: "custom",
        message: `${problem} ${FILTER_FORMAT}`,
      });
    }
  })
  .describe(
    "Filter shown in the tab's filter builder: a raw condition such as \"name like 'A%'\", or a list of rows.",
  );

export const openTableTabParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
  filters: tableFiltersSchema.optional(),
});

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
  const disabled = context.state.dialectData?.disabledFeatures ?? {};

  if (typeof filters === "string") {
    if (disabled.rawFilters) {
      throw new CliError(
        "NOT_PERMITTED",
        "This database does not support raw filters. " +
          "Pass the filter as a list of rows instead.",
      );
    }
    return filters.trim();
  }

  if (disabled.builderFilters) {
    throw new CliError(
      "NOT_PERMITTED",
      "This database does not support the filter builder. " +
        "Pass the filter as a raw condition instead.",
    );
  }

  const columns = await (table.entityType === "materialized-view"
    ? context.state.connection.listMaterializedViewColumns(
        table.name,
        table.schema,
      )
    : context.state.connection.listTableColumns(table.name, table.schema));
  const names = columns.map((c) => c.columnName);

  return filters.map((filter, index): TableFilter => {
    const field =
      names.find((n) => n === filter.field) ??
      names.find((n) => n.toLowerCase() === filter.field.toLowerCase());
    if (!field) {
      const columnNames = names.join(", ");
      throw new CliError(
        "NOT_FOUND",
        `"${table.name}" has no column named "${filter.field}". ` +
          `Columns: ${columnNames}.`,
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
        `Filter ${index + 1} has a list of values, which only "in" and "not in" take. ` +
          FILTER_FORMAT,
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
  const table = await findEntity(
    context.state.connection,
    params.name,
    params.schema,
  );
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
