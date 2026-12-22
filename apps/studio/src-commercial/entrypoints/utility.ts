import rawLog from '@bksLogger';
rawLog.info("initializing utility");

const log = rawLog.scope('UtilityProcess');

import { MessagePortMain } from 'electron';
import ORMConnection from '@/common/appdb/Connection'
import platformInfo from '@/common/platform_info';
import { AppDbHandlers } from '@/handlers/appDbHandlers';
import { ConnHandlers } from '../backend/handlers/connHandlers';
import { FileHandlers } from '@/handlers/fileHandlers';
import { GeneratorHandlers } from '@/handlers/generatorHandlers';
import { Handlers } from '../backend/handlers/handlers';
import { newState, removeState, state } from '@/handlers/handlerState';
import { context } from '@/handlers/handlerContext';
import { QueryHandlers } from '@/handlers/queryHandlers';
import { TabHistoryHandlers } from '@/handlers/tabHistoryHandlers'
import { ExportHandlers } from '@commercial/backend/handlers/exportHandlers';
import { BackupHandlers } from '@commercial/backend/handlers/backupHandlers';
import { CliHandlers } from '@commercial/backend/handlers/cliHandlers';
import { AwsHandlers } from '@commercial/backend/handlers/awsHandlers';
import { ImportHandlers } from '@commercial/backend/handlers/importHandlers';
import { EnumHandlers } from '@commercial/backend/handlers/enumHandlers';
import { ThemeHandlers } from '@/handlers/themeHandlers';
import { TempHandlers } from '@/handlers/tempHandlers';
import { DevHandlers } from '@/handlers/devHandlers';
import { FormatterPresetHandlers } from '@/handlers/formatterPresetHandlers';
import { LicenseHandlers } from '@/handlers/licenseHandlers';
import { LockHandlers } from '@/handlers/lockHandlers';
import { PluginHandlers } from '@/handlers/pluginHandlers';
import { AgentHandlers } from '@/handlers/agentHandlers';
import { AgentBridge, ClaudeCodeAdapter, LoopbackMcpServer } from '@/services/agent';
import path from 'path';
import { PluginManager } from '@/services/plugin';
import ExtensionFileManager from '@/services/extension/ExtensionFileManager';
import { DriverDepHandlers } from '@/handlers/driverDepHandlers';
import { DriverDepManager, DriverDepFileManager, createDefaultRegistry } from '@/services/driverDeps';
import type { DepPlatform, DepArch } from '@/services/driverDeps';
import BksConfig from '@/common/bksConfig';
import _ from 'lodash';
import {
  ConfigurationModule,
  BundledPluginModule,
  RegistryModule,
  LicenseModule,
} from '@/services/plugin/modules';
import { ExtensionRegistryErrorCode, ExtensionRepositoryErrorCode, PluginErrorCode, PluginSystemErrorCode, ThemeSystemErrorCode } from '@/lib/errors';

import * as sms from 'source-map-support'
import { WorkspaceHandlers } from '@/handlers/workspaceHandlers';
import { ConfigHandlers } from '@/handlers/configHandlers';
import ExtensionRegistry from '@/services/extension/ExtensionRegistry';
import globals from '@/common/globals';
import { ThemeManager } from '@/services/theme/ThemeManager';
import { ThemeConfigurationModule } from '@/services/theme/modules/ThemeConfigurationModule';
import { ThemeAutoUpdateModule } from '@/services/theme/modules/ThemeAutoUpdateModule';
import { ThemeLicenseModule } from '@/services/theme/modules/ThemeLicenseModule';
import { ThemeFileChangedModule } from '@/services/theme/modules/ThemeFileChangedModule';

if (platformInfo.env.development || platformInfo.env.test) {
  sms.install()
}

let ormConnection: ORMConnection;

const driverDepManager = new DriverDepManager({
  fileManager: new DriverDepFileManager({
    driverDepsDirectory: platformInfo.driverDepsDirectory,
    userAgent: BksConfig.general.downloadUserAgent,
  }),
  registry: createDefaultRegistry(),
  platform: platformInfo.platform as DepPlatform,
  arch: (process.arch === 'x64' ? 'x64' : 'arm64') as DepArch,
});

interface Reply {
  id: string,
  type: 'reply' | 'error',
  data?: any,
  error?: string
  errorName?: "PluginSystemError" | "PluginError" | "ExtensionRegistryError" | "ExtensionRepositoryError" | "ThemeSystemError" | "Error"
  errorCode?: PluginSystemErrorCode | PluginErrorCode | ExtensionRegistryErrorCode | ExtensionRepositoryErrorCode | ThemeSystemErrorCode
  errorDetail?: string
  errorHint?: string
  stack?: string
}

export const handlers: Handlers = {
  ...ConnHandlers,
  ...QueryHandlers,
  ...GeneratorHandlers,
  ...ExportHandlers,
  ...ImportHandlers,
  ...AppDbHandlers,
  ...BackupHandlers,
  ...CliHandlers,
  ...AwsHandlers,
  ...FileHandlers,
  ...EnumHandlers,
  ...ThemeHandlers,
  ...TempHandlers,
  ...LicenseHandlers,
  ...PluginHandlers,
  ...DriverDepHandlers(driverDepManager),
  ...TabHistoryHandlers,
  ...LockHandlers,
  ...FormatterPresetHandlers,
  ...WorkspaceHandlers,
  ...ConfigHandlers,
  ...AgentHandlers,
  ...(platformInfo.isDevelopment && DevHandlers),
};

_.mixin({
  'deepMapKeys': function (obj, fn) {

    const x = {};

    _.forOwn(obj, function (rawV, k) {
      let v = rawV
      if (_.isPlainObject(v)) {
        v = _.deepMapKeys(v, fn);
      } else if (_.isArray(v)) {
        v = v.map((item) => _.deepMapKeys(item, fn))
      }
      x[fn(v, k)] = v;
    });

    return x;
  }
});

process.on('uncaughtException', (error) => {
  log.error(error);
});

process.parentPort.on('message', async ({ data, ports }) => {
  const { type, sId } = data;
  switch (type) {
    case 'init':
      if (ports && ports.length > 0) {
        log.info('RECEIVED PORT: ', ports[0]);
        await initState(sId, ports[0]);
      } else {
        await init();
      }
      break;
    case 'close':
      log.info('REMOVING STATE FOR: ', sId);
      // Agents a window started do not outlive it.
      context.agentBridge?.stopOwnedBy(sId).catch((e) => log.error(e));
      state(sId).port.close();
      await removeState(sId);
      break;
    default:
      log.error('UNRECOGNIZED MESSAGE TYPE RECEIVED FROM MAIN PROCESS');
  }
})

async function runHandler(id: string, name: string, args: any) {
  log.info('RECEIVED REQUEST FOR NAME, ID: ', name, id);
  const replyArgs: Reply = {
    id,
    type: 'reply',
  };

  if (handlers[name]) {
    return handlers[name](args)
      .then((data) => {
        replyArgs.data = data;
      })
      .catch((e) => {
        replyArgs.type = 'error';
        replyArgs.stack = e?.stack;
        replyArgs.error = e?.message ?? e;
        replyArgs.errorName = e?.name;
        replyArgs.errorCode = e?.code;
        replyArgs.errorDetail = e?.detail
        replyArgs.errorHint = e?.hint
        log.error("HANDLER: ERROR", e)
      })
      .finally(() => {
        try {
          state(args.sId).port.postMessage(replyArgs);
        } catch (e) {
          log.error('ERROR SENDING MESSAGE: ', replyArgs, '\n\n\n ERROR: ', e?.message ?? e)
          replyArgs.type = 'error';
          replyArgs.stack = e?.stack;
          replyArgs.error = e?.message ?? 'Error sending message from utility process, this may be a bug. Please file an issue if this persists.'
          delete replyArgs.data
          state(args.sId).port.postMessage(replyArgs)
        }
      });
  } else {
    replyArgs.type = 'error';
    replyArgs.error = `Invalid handler name: ${name}`;

    try {
      state(args.sId).port.postMessage(replyArgs);
    } catch (e) {
      log.error('ERROR SENDING MESSAGE: ', replyArgs, '\n\n\n ERROR: ', e)
    }
  }
}

async function initState(sId: string, port: MessagePortMain) {
  newState(sId);

  state(sId).port = port;

  state(sId).port.on('message', ({ data }) => {
    const { id, name, args } = data;
    runHandler(id, name, args);
  })

  state(sId).port.start();
}

function createAgentBridge(): AgentBridge {
  const sessionsDirectory = path.resolve(platformInfo.userDirectory, 'agent-sessions');
  // A sandboxed package cannot start a program the person installed, and
  // would not see the account that program is signed in to.
  const sandbox = platformInfo.isSnap ? 'Snap' : platformInfo.isFlatpak ? 'Flatpak' : null;
  return new AgentBridge({
    disabled: BksConfig.agents.disabled,
    sessionsDirectory,
    adapters: [
      new ClaudeCodeAdapter({
        mcpServer: new LoopbackMcpServer(),
        sessionsDirectory,
        configuredPath: BksConfig.agents.claudeCode.path || undefined,
        unsupportedReason: sandbox
          ? `The ${sandbox} package of Beekeeper Studio cannot run programs installed on this computer.`
          : undefined,
      }),
    ],
  });
}

async function init() {
  ormConnection = new ORMConnection(platformInfo.appDbPath, false);
  await ormConnection.connect();

  const pluginManager = new PluginManager({
    appVersion: platformInfo.appVersion,
    fileManager: new ExtensionFileManager({
      root: platformInfo.pluginsDirectory,
    }),
    registry: new ExtensionRegistry({ registries: globals.plugins.registries }),
  });
  pluginManager.registerModules([
    ConfigurationModule.with({ config: BksConfig }),
    RegistryModule.with({ config: BksConfig }),
    BundledPluginModule,
    LicenseModule,
  ]);

  const themeManager = new ThemeManager({
    fileManager: new ExtensionFileManager({
      root: platformInfo.themesDirectory,
    }),
  });
  themeManager.registerModules([
    ThemeConfigurationModule.with({ config: BksConfig }),
    ThemeAutoUpdateModule.with({ config: BksConfig }),
    ThemeLicenseModule,
    ThemeFileChangedModule,
  ]);

  context.pluginManager = pluginManager;
  context.themeManager = themeManager;
  context.agentBridge = createAgentBridge();

  pluginManager.initialize().catch((e) => {
    log.error("Error initializing plugin manager", e);
  });

  themeManager.initialize().catch((e) => {
    log.error("Error initializing theme manager", e);
  });

  driverDepManager.initialize().catch((e) => {
    log.error("Error initializing driver dep manager", e);
  });

  process.parentPort.postMessage({ type: 'ready' });
}
