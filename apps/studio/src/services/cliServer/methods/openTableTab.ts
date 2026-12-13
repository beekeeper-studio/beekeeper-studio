import {
  CliError,
  type OpenTabResult,
  type OpenTableTabParams,
} from "@/cli/protocol";
import _ from "lodash";
import type { TableFilter } from "@/lib/db/models";
import { TableFilterSymbols } from "@/lib/db/types";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable, tableNameSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcp/toolShared";

const FILTER_FORMAT =
  "Pass a raw condition such as \"name like 'A%'\", or a list of " +
  '{ "field", "type", "value", "op" } rows. ' +
  `Types: ${filterTypes.join(", ")}.`;

const filterRowsSchema = z
  .array(
    z.object(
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
    ).refine(
      (row) => !Array.isArray(row.value) || row.type === "in" || row.type === "not in",
      {
        error: 'It has a list of values, which only "in" and "not in" take.',
        path: ["value"],
      },
    ).transform((row) => {
      if (row.type === "is" || row.type === "is not") {
        return { ...row, value: undefined };
      }
      if (row.type === "in" || row.type === "not in") {
        return { ...row, value: [row.value ?? []].flat().map(String) };
      }
      return { ...row, value: row.value === undefined ? "" : String(row.value) };
    }),
  )
  .min(1, { error: "The list of filter rows is empty." });

export const tableFiltersSchema = z
  .unknown()
  .transform((value, ctx) => {
    if (typeof value === "string") {
      if (!value.trim()) {
        ctx.addIssue({ code: "custom", message: "The raw filter is empty." });
        return z.NEVER;
      }
      return value;
    }
    if (!Array.isArray(value)) {
      ctx.addIssue({
        code: "custom",
        message: `The filter is not valid. ${FILTER_FORMAT}`,
      });
      return z.NEVER;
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
      return z.NEVER;
    }
    return parsed.data;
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

export async function openTableTab(
  params: OpenTableTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const table = await context.state.connection.entityExists(
    params.name,
    params.schema,
  );
  if (!table) {
    throw new CliError(
      "NOT_FOUND",
      `No table or view named "${params.name}"${params.schema ? ` in schema "${params.schema}"` : ""}. ` +
        "List the tables or views to see the available names.",
    );
  }

  const disabled = context.state.dialectData?.disabledFeatures ?? {};
  if (typeof params.filters === "string" && disabled.rawFilters) {
    throw new CliError(
      "NOT_PERMITTED",
      "This database does not support raw filters. " +
        "Pass the filter as a list of rows instead.",
    );
  }

  if (Array.isArray(params.filters) && disabled.builderFilters) {
    throw new CliError(
      "NOT_PERMITTED",
      "This database does not support the filter builder. " +
        "Pass the filter as a raw condition instead.",
    );
  }

  const filters =
    typeof params.filters === "string"
      ? params.filters.trim()
      : params.filters?.map(
          (filter) =>
            _.omitBy(
              {
                op: filter.op ?? "AND",
                field: filter.field,
                type: filter.type,
                value: filter.value,
              },
              _.isUndefined,
            ) as TableFilter,
        );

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
