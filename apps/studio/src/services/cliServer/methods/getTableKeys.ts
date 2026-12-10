import type { TableParams, KeysResult } from "@beekeeperstudio/rpc";
import _ from "lodash";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

import {
  type McpTool,
  READ_ONLY,
  tableProperties,
  tableTarget,
} from "../mcp/toolShared";
import { toMarkdown } from "@/cli/markdown";

export async function getTableKeys(
  params: TableParams,
  context: CliRequestContext,
): Promise<KeysResult> {
  const { state } = context;
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, primaryKeys: [], foreignKeys: [] };
  }
  const primaryKeys = await state.connection.getPrimaryKeys(
    table.name,
    table.schema,
  );
  const foreignKeys = await state.connection.getTableKeys(
    table.name,
    table.schema,
  );
  return {
    ...table,
    primaryKeys: _.sortBy(primaryKeys, "position").map((key) => key.columnName),
    foreignKeys,
  };
}

export const getTableKeysTool: McpTool = {
  name: "get_table_keys",
  title: "Get table keys",
  description:
    "Get the primary key and the foreign keys of a table. Views have none.",
  inputSchema: {
    type: "object",
    properties: tableProperties,
    required: ["name"],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "Get table keys" },
  async run(session, args, context) {
    const { value } = await session.run(
      args.connection,
      context,
      "getTableKeys",
      tableTarget(args),
    );
    return toMarkdown("keys", value);
  },
};
