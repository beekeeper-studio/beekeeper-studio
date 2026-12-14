import _ from "lodash";
import {
  DialectData,
} from "./models";
import { MysqlData } from "./mysql";

export const StarRocksData: DialectData = {
  ...MysqlData,
  disabledFeatures: {
    primaryKeyEditing: true, // StarRocks can't update the key columns of a Primary Key table
    ...MysqlData.disabledFeatures,
    foreignKeys: true,
    createIndex: true,
    triggers: true,
    generatedColumns: true,
    transactions: true,
    manualCommit: true,
    // StarRocks ALTER is limited and asynchronous, and it rejects DDL inside a
    // transaction. Disable the alter/rename common tests.
    alter: {
      everything: true,
      renameSchema: true,
      renameTable: true,
      renameView: true,
    },
  },
}
