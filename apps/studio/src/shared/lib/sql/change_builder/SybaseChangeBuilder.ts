import { Dialect } from "@shared/lib/dialects/models";
import { SybaseData } from "@shared/lib/dialects/sybase";
import { ChangeBuilderBase } from "./ChangeBuilderBase";

// Schema changes aren't supported for ASE yet (the dialect disables them),
// so this only carries the quoting rules.
export class SybaseChangeBuilder extends ChangeBuilderBase {
  dialect: Dialect = 'sybase'

  wrapIdentifier = SybaseData.wrapIdentifier
  wrapLiteral = SybaseData.wrapLiteral
  escapeString = SybaseData.escapeString
}
