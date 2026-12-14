import { addUserSetting } from "./helpers";

export default {
  name: "20261208_add_cli_approval_settings",
  async run(runner) {
    await addUserSetting(runner, "cliApprovalPreset", {
      defaultValue: "read-only",
      valueType: "string",
    });
    await addUserSetting(runner, "cliCustomAccess", {
      defaultValue: "{}",
      valueType: "object",
    });
  }
};
