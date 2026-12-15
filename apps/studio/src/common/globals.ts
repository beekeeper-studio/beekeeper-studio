import type { RegistryConfig, ThemeManifest } from "@/services/plugin";
import type { Access } from "@beekeeperstudio/client";
import defaultTheme from "../../public/themes/default/manifest.json";
import solarizedTheme from "../../public/themes/solarized/manifest.json";
import draculaTheme from "../../public/themes/dracula/manifest.json";
import githubTheme from "../../public/themes/github/manifest.json";

export default {
  updateCheckInterval: 1000 * 60 * 60 * 24, // 24 hours
  freeTrialDays: 14,
  psqlTimeout: 15000, // 15 seconds
  psqlIdleTimeout: 20000,
  defaultChunkSize: 100,
  maxDetailViewTextLength: 30,
  bigTableColumnWidth: 125,
  maxColumnWidthTableInfo: 300,
  workspaceCheckInterval: 5000, // 5 seconds
  dataCheckInterval: 1000 * 30, // 30 secs
  trialNotificationInterval: 1000 * 60 * 60 * 12, // 12 hours
  licenseCheckInterval: 1000 * 60 * 10, // once per 10 minutes
  errorNoticeTimeout: 60 * 1000, // 1 minute
  tableListItemHeight: 22.8, // in pixels
  // for azure auth
  pollingTimeout: 60 * 1000, // 1 minute
  clientId: '6eabc37c-bcc5-41fa-9a90-f6c5ab2aabcb',
  iamRefreshTime: 13 * 60 * 1000, // 13 minutes
  iamExpiryTime: 15 * 60 * 1000, // 15 minutes
  iamRefreshBeforeTime: 2 * 60 * 1000, // 2 minutes
  azureCloudTokenUrl: 'https://app.beekeeperstudio.io/api/cloud_tokens',
  azureCloudScopes: ['https://database.windows.net/.default', 'offline_access'],
  cli: {
    /** Hard cap on the number of rows a single `executeQuery` result returns. */
    maxQueryRows: 20000,
    readOnlyAccess: {
      listSchemas: "allow",
      listTables: "allow",
      listViews: "allow",
      listMaterializedViews: "allow",
      listRoutines: "allow",
      listTableColumns: "allow",
      getTableKeys: "allow",
      listTableIndexes: "allow",
      listTableTriggers: "allow",
      executeQueryListing: "allow",
      executeQueryInformation: "allow",
      executeQueryModification: "deny",
      executeQueryAnonBlock: "deny",
      executeQueryUnknown: "deny",
      listSavedQueries: "deny",
      getSavedQuery: "deny",
      createSavedQuery: "deny",
      updateSavedQuery: "deny",
      deleteSavedQuery: "deny",
      openTab: "deny",
      switchTab: "deny",
      listTabs: "deny",
      getTab: "deny",
      openTableTab: "deny",
      openTableStructureTab: "deny",
      openSavedQueryTab: "deny",
      updateTab: "deny",
      runQueryTab: "deny",
      closeTab: "deny",
      getQueryTabResult: "deny",
      getTableTabData: "deny",
    } satisfies Access,
    schemaOnlyAccess: {
      listSchemas: "allow",
      listTables: "allow",
      listViews: "allow",
      listMaterializedViews: "allow",
      listRoutines: "allow",
      listTableColumns: "allow",
      getTableKeys: "allow",
      listTableIndexes: "allow",
      listTableTriggers: "allow",
      executeQueryListing: "deny",
      executeQueryInformation: "allow",
      executeQueryModification: "deny",
      executeQueryAnonBlock: "deny",
      executeQueryUnknown: "deny",
      listSavedQueries: "deny",
      getSavedQuery: "deny",
      createSavedQuery: "deny",
      updateSavedQuery: "deny",
      deleteSavedQuery: "deny",
      openTab: "allow",
      switchTab: "deny",
      listTabs: "allow",
      getTab: "allow",
      openTableTab: "deny",
      openTableStructureTab: "deny",
      openSavedQueryTab: "deny",
      updateTab: "allow",
      runQueryTab: "deny",
      closeTab: "deny",
      getQueryTabResult: "deny",
      getTableTabData: "deny",
    } satisfies Access,
    fullAccess: {
      listSchemas: "allow",
      listTables: "allow",
      listViews: "allow",
      listMaterializedViews: "allow",
      listRoutines: "allow",
      listTableColumns: "allow",
      getTableKeys: "allow",
      listTableIndexes: "allow",
      listTableTriggers: "allow",
      executeQueryListing: "allow",
      executeQueryInformation: "allow",
      executeQueryModification: "allow",
      executeQueryAnonBlock: "allow",
      executeQueryUnknown: "allow",
      listSavedQueries: "allow",
      getSavedQuery: "allow",
      createSavedQuery: "allow",
      updateSavedQuery: "allow",
      deleteSavedQuery: "allow",
      openTab: "allow",
      switchTab: "allow",
      listTabs: "allow",
      getTab: "allow",
      openTableTab: "allow",
      openTableStructureTab: "allow",
      openSavedQueryTab: "allow",
      updateTab: "allow",
      runQueryTab: "allow",
      closeTab: "allow",
      getQueryTabResult: "allow",
      getTableTabData: "allow",
    } satisfies Access,
    mcp: {
      description: "Browse and query the databases open in the Beekeeper Studio desktop app.",
      /** Largest message an agent may send, in bytes. */
      maxBufferSize: 16 * 1024 * 1024,
      /** Rows per statement that execute_query returns when the call doesn't say. */
      defaultMaxRows: 100,
      /** Sent to AI agents when they connect, to explain how to use the tools. */
      instructions: [
        "These tools work with the database connections that are open in the Beekeeper Studio desktop app.",
        "Call request_access before using a connection, so the user can approve it in the app. It waits for the user to answer. If it reports APPROVAL_PENDING, another request is open in Beekeeper Studio: ask the user to answer it, then call it again.",
        "The user chooses what this client may read and run, and request_access returns that choice. A call outside it fails with NOT_PERMITTED; don't retry it.",
        "With several connections open, pass `connection` with an id from list_open_connections.",
        "Some calls wait for the user to confirm them in the app, so they can take a while.",
      ].join("\n"),
    },
  },
  firebird: {
    poolSize: 5,
  },
  plugins: {
    /**
     * Ensure these packages are bundled and installed for first time users.
     *
     * @see `BundledPluginModule` in src/services/plugin/modules/BundledPluginModule.ts
     **/
    ensureInstalled: [
      { id: "bks-ai-shell", pkg: "@beekeeperstudio/bks-ai-shell" },
      { id: "bks-er-diagram", pkg: "@beekeeperstudio/bks-er-diagram" },
    ],
    maxCommunityPlugins: 2,
    registries: [
      {
        name: "official",
        origin: "official",
        owner: "beekeeper-studio",
        repo: "beekeeper-studio-plugins",
        file: "plugins.json"
      },
      {
        name: "community",
        origin: "community",
        owner: "beekeeper-studio",
        repo: "beekeeper-studio-plugins",
        file: "community-plugins.json"
      },
    ] satisfies RegistryConfig[],
  },
  themes: {
    bundled: [
      defaultTheme,
      solarizedTheme,
      draculaTheme,
      githubTheme,
    ] satisfies ThemeManifest[],
    registries: [
      {
        name: "community-themes",
        origin: "community",
        owner: "beekeeper-studio",
        repo: "beekeeper-studio-plugins",
        file: "community-themes.json"
      },
    ] satisfies RegistryConfig[],
  },
}


