import {
  AfterViewRequestCallback,
  ManifestV1 as Manifest,
  OnViewRequestListener,
  PluginSnapshot,
  ViewResultModifier,
  WebPluginContext,
  WebPluginViewInstance,
} from "../types";
import type {
  NotificationData,
  RequestPayload,
  ResponseData,
} from "@beekeeperstudio/plugin/dist/internal";
import PluginStoreService from "./PluginStoreService";
import rawLog from "@bksLogger";
import _ from "lodash";
import type { UtilityConnection } from "@/lib/utility/UtilityConnection";
import { PluginMenuManager } from "./PluginMenuManager";
import { PluginAgentClient } from "./PluginAgentClient";
import {
  assertJsonSerializable,
  findUnknownManifestProperties,
  formatUnknownManifestProperty,
} from "../utils";
import { PrimaryKeyColumn } from "@/lib/db/models";

function joinUrlPath(a: string, b: string): string {
  return `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}`;
}

const windowEventMap = new Map();
windowEventMap.set("MouseEvent", MouseEvent);
windowEventMap.set("PointerEvent", PointerEvent);
windowEventMap.set("KeyboardEvent", KeyboardEvent);
windowEventMap.set("Event", Event);

export default class WebPluginLoader {
  private viewInstances: WebPluginViewInstance[] = [];
  private onReadyListeners: Function[] = [];
  private onDisposeListeners: Function[] = [];
  private listeners: OnViewRequestListener[] = [];

  private listening = false;

  menu: PluginMenuManager;

  private readonly agentClient: PluginAgentClient;

  constructor(public readonly context: WebPluginContext) {
    this.menu = new PluginMenuManager(context);
    this.agentClient = new PluginAgentClient(
      context.utility,
      (iframe, name, args) => {
        // Not part of the plugin package's types yet.
        this.postMessage(iframe, { name, args } as unknown as NotificationData);
      }
    );

    this.handleMessage = this.handleMessage.bind(this);
    this.onTableChanged = this.onTableChanged.bind(this);
  }

  public get manifest(): Manifest {
    return this.context.manifest;
  }

  private get log(): ReturnType<typeof rawLog.scope> {
    return this.context.log;
  }

  private get pluginStore(): PluginStoreService {
    return this.context.store;
  }

  private get utilityConnection(): UtilityConnection {
    return this.context.utility;
  }

  /** Starts the plugin */
  async load(snapshot: PluginSnapshot) {
    const { views, menu } = this.manifest.capabilities;

    // Before the disabled check: plugins under development are usually
    // unlisted, which are disabled by default, and still worth warning about.
    this.warnUnknownManifestProperties();

    this.pluginStore.addTabTypeConfigs(snapshot.manifest, views);

    // We don't want to process further if the plugin is disabled
    if (snapshot.disableState.disabled) {
      return;
    }

    this.log.info("Loading plugin", this.manifest);

    // Add event listener for messages from iframe
    window.addEventListener("message", this.handleMessage);

    this.menu.register(views, menu);

    if (!this.listening) {
      this.registerEvents();
      this.onReadyListeners.forEach((fn) => fn());
    }
  }

  /** Unknown properties are ignored, so point out likely typos to plugin developers. */
  private warnUnknownManifestProperties() {
    for (const property of findUnknownManifestProperties(this.manifest)) {
      this.log.warn(formatUnknownManifestProperty(property));
    }
  }

  private handleMessage(event: MessageEvent) {
    const view = this.viewInstances.find(
      ({ iframe }) => iframe.contentWindow === event.source
    );
    const source = view?.iframe;

    // Check if the message is from our iframe
    if (source) {
      if (event.data.id !== undefined) {
        this.handleViewRequest(
          {
            id: event.data.id,
            name: event.data.name,
            args: event.data.args,
          },
          source
        );
      } else {
        this.handleViewNotification(source, {
          name: event.data.name,
          args: event.data.args,
        });
      }
    }
  }

  private async handleViewRequest(
    request: RequestPayload,
    source: HTMLIFrameElement
  ) {
    const afterCallbacks: AfterViewRequestCallback[] = [];
    const modifyResultCallbacks: ViewResultModifier[] = [];

    for (const listener of this.listeners) {
      await listener({
        source,
        request,
        after: (callback) => {
          afterCallbacks.push(callback);
        },
        modifyResult: (callback) => {
          modifyResultCallbacks.push(callback);
        },
      });
    }

    // Create `response` that TypeScript can narrow by name in switch
    const response: ResponseData = {
      ...request,
      result: undefined as any,
      error: undefined as any,
    };

    try {
      this.checkPermission(request);

      // Agent requests are not part of the plugin package's types yet, so
      // they are routed by name before the typed switch.
      if (PluginAgentClient.handles(request.name)) {
        (response as { result: unknown }).result = await this.agentClient.handle(
          request.name,
          request.args,
          source
        );
      } else switch (response.name) {
        // ========= READ ACTIONS ===========
        case "getSchemas":
          response.result = await this.utilityConnection.send("conn/listSchemas");
          break;
        case "getTables":
          response.result = this.pluginStore.getTables(
            response.args.schema
          );
          break;
        case "getColumns":
          response.result = await this.pluginStore.getColumns(
            response.args.table,
            response.args.schema
          );
          break;
        case "getTableKeys":
        case "getOutgoingKeys":
          response.result = await this.utilityConnection.send(
            'conn/getOutgoingKeys',
            { table: response.args.table, schema: response.args.schema }
          );
          break;
        case "getIncomingKeys":
          response.result = await this.utilityConnection.send(
            'conn/getIncomingKeys',
            { table: response.args.table, schema: response.args.schema }
          );
          break;
        case "getTableIndexes":
          response.result = await this.utilityConnection
            .send("conn/listTableIndexes", {
              table: response.args.table,
              schema: response.args.schema,
            });
          break;
        case "getPrimaryKeys":
          response.result = await this.utilityConnection
            .send("conn/getPrimaryKeys", {
              table: response.args.table,
              schema: response.args.schema,
            })
            .then((keys: PrimaryKeyColumn[]) =>
              keys.map((key) => ({ ...key, name: key.columnName }))
            );
          break;
        case "getAppInfo":
          response.result = {
            theme: this.pluginStore.getTheme(),
            version: this.context.appVersion,
          };
          break;
        case "getViewContext": {
          const view = this.viewInstances.find((ins) => ins.iframe === source);
          if (!view) {
            throw new Error("View context not found.");
          }
          response.result = view.context;
          break;
        }
        case "getConnectionInfo":
          response.result = this.pluginStore.getConnectionInfo();
          break;
        case "getData":
        case "getEncryptedData": {
          const value = await this.utilityConnection.send(
            response.name === "getEncryptedData"
              ? "plugin/getEncryptedData"
              : "plugin/getData",
            {
              manifest: this.manifest,
              key: response.args.key,
              scope: response.args.scope,
            }
          );
          response.result = value;
          break;
        }
        case "clipboard.readText":
          response.result = await window.main.readTextFromClipboard();
          break;
        case "checkForUpdate":
          response.result = await this.utilityConnection.send("plugin/checkForUpdates", {
            id: this.manifest.id,
          });
          break;

        // ======== WRITE ACTIONS ===========
        case "runQuery": {
          // HACK (@day): bundled plugins can get around readonly settings since they can't be set by users
          const forceReadOnly = this.context.pluginOrigin !== 'bundled' ?
            await this.utilityConnection.send("plugin/getPluginSetting", {
              id: this.manifest.id,
              key: 'readOnly'
            }) :
            false;
          response.result = await this.pluginStore.runQuery(response.args.query, { forceReadOnly });
          break;
        }
        case "setData":
        case "setEncryptedData": {
          assertJsonSerializable(response.args.value, response.name);
          await this.utilityConnection.send(
            response.name === "setEncryptedData"
              ? "plugin/setEncryptedData"
              : "plugin/setData",
            {
              manifest: this.manifest,
              key: response.args.key,
              value: response.args.value,
              scope: response.args.scope,
            }
          )
          break;
        }
        case "clipboard.writeText":
          await window.main.writeTextToClipboard(response.args.text);
          break;
        case "clipboard.writeImage":
          response.result = await window.main.writeImageToClipboard(response.args.data);
          break;
        case "noty.info":
          this.context.noty.info(response.args.message, {
            allowRawHtml: false,
            fromName: this.manifest.name
          });
          break;
        case "noty.success":
          this.context.noty.success(response.args.message, {
            allowRawHtml: false,
            fromName: this.manifest.name
          });
          break;
        case "noty.error":
          this.context.noty.error(response.args.message, {
            allowRawHtml: false,
            fromName: this.manifest.name
          });
          break;
        case "noty.warning":
          this.context.noty.warning(response.args.message, {
            allowRawHtml: false,
            fromName: this.manifest.name
          });
          break;
        case "confirm":
          response.result = await this.context.confirm(
            `${this.manifest.name}: ${response.args.title}`,
            response.args.message,
            response.args.options
          );
          break;

        // ======== UI ACTIONS ===========
        case "expandTableResult":
          // Directly handled by the view components
          break;
        case "setTabTitle":
          // Directly handled by the view components
          break;
        case "getViewState":
          // Directly handled by the view components - If the plugin is a tab
          // plugin, each tab has its own state. To easily access/modify the
          // state while isolating it, we let each Tab component to intercept
          // the response by using `modifyResult`. And then the state can be
          // accessed via `this.tab.context.state`.
          break;
        case "setViewState":
          // Directly handled by the view components
          break;
        case "toggleStatusBarUI":
          // Directly handled by the view components - especially the tab views
          break;
        case "openExternal":
          // FIXME maybe we should ask user permission first before opening?
          window.main.openExternally(response.args.link);
          break;
        case "openTab":
          this.context.store.openTab(response.args);
          break;

        // ========= SYSTEM ACTIONS ===========
        case "requestFileSave":
          await this.context.fileHelpers.save({
            content: response.args.data,
            fileName: response.args.fileName,
            encoding: response.args.encoding,
            filters: response.args.filters,
          });
          break;

        default:
          throw new Error(`Unknown request: ${request.name}`);
      }

      for (const callback of modifyResultCallbacks) {
        response.result = await callback(response.result);
      }
    } catch (e) {
      response.error = e;
    }

    this.postMessage(source, response);

    afterCallbacks.forEach((callback) => {
      callback(response);
    });
  }

  private async handleViewNotification(
    source: HTMLIFrameElement,
    notification: NotificationData
  ) {
    switch (notification.name) {
      case "windowEvent": {
        const windowEventClass = windowEventMap.get(
          notification.args.eventClass
        );

        if (!windowEventClass || typeof windowEventClass !== "function") {
          this.log.warn(
            `Invalid or unknown event class: ${notification.args.eventClass}`
          );
          return;
        }

        // don't allow keyboard events to be run in the background
        if (
          windowEventClass === KeyboardEvent &&
          (!document.hasFocus() || document.activeElement !== source)
        ) {
          return;
        }

        document.dispatchEvent(
          new windowEventClass(
            notification.args.eventType,
            notification.args.eventInitOptions
          )
        );

        break;
      }
      case "pluginError": {
        this.log.error(`Received plugin error: ${notification.args.message}`, notification.args);
        break;
      }
      case "broadcast": {
        this.viewInstances.forEach(({ iframe }) => {
          if (iframe === source) {
            return;
          }
          this.postMessage(iframe, {
            name: "broadcast",
            args: {
              message: notification.args.message,
            },
          });
        });
        break;
      }

      default:
        this.log.warn(`Unknown notification: ${notification.name}`);
    }
  }

  registerViewInstance(options: WebPluginViewInstance) {
    this.viewInstances.push(options);
  }

  unregisterViewInstance(iframe: HTMLIFrameElement) {
    this.viewInstances = this.viewInstances.filter((ins) => ins.iframe !== iframe);
    this.agentClient.releaseView(iframe);
  }

  postMessage(iframe: HTMLIFrameElement, data: NotificationData | ResponseData) {
    iframe.contentWindow.postMessage(data, `plugin://${this.manifest.id}`);
  }

  broadcast(data: NotificationData) {
    this.viewInstances.forEach(({ iframe }) => {
      this.postMessage(iframe, data);
    });
  }

  buildEntryUrl(entry: string) {
    return `plugin://${this.manifest.id}/${this.getEntry(entry)}`;
  }

  getEntry(entry: string) {
    if (!this.manifest.pluginEntryDir) {
      return entry;
    }
    return joinUrlPath(this.manifest.pluginEntryDir, entry);
  }

  async unload() {
    window.removeEventListener("message", this.handleMessage);
    this.agentClient.dispose();

    const { views, menu } = this.manifest.capabilities;

    this.menu.unregister(views, menu);
    this.pluginStore.removeTabTypeConfigs(this.manifest, views);
  }

  addListener(listener: OnViewRequestListener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = _.without(this.listeners, listener);
    };
  }

  /** Throws if this plugin may not make the request. */
  checkPermission(data: RequestPayload) {
    // Running an agent means starting a program on this computer under the
    // account its owner signed in to. That is reserved for the plugins that
    // ship with the app, and only while their files are the ones that
    // shipped: the id of a bundled plugin proves nothing by itself.
    if (
      PluginAgentClient.handles(data.name) &&
      !(this.context.pluginOrigin === "bundled" && this.context.pluginVerified)
    ) {
      throw new Error(
        "Permission denied: agents are only available to the plugins that ship with Beekeeper Studio."
      );
    }
  }

  /** Warn: please dispose only when the plugin is not used anymore, like
   * after uninstalling. */
  dispose() {
    this.unregisterEvents();
    this.onDisposeListeners.forEach((fn) => fn());
  }

  /** Register all events here. */
  private registerEvents() {
    // Add event listener for messages from iframe
    this.context.store.on("tablesChanged", this.onTableChanged);
    window.addEventListener("message", this.handleMessage);
    this.listening = true;
  }

  /** Unregister all events here. */
  private unregisterEvents() {
    this.context.store.off("tablesChanged", this.onTableChanged);
    window.removeEventListener("message", this.handleMessage);
    this.listening = false;
  }

  /** Called when the plugin is ready to be used. If the plugin uses iframes,
   * this should be called before mounting the iframes. */
  onReady(fn: Function) {
    if (this.listening) {
      fn();
    }
    this.onReadyListeners.push(fn);
    return () => {
      this.onReadyListeners = _.without(this.onReadyListeners, fn);
    }
  }

  /** Called when the plugin is disposed. */
  onDispose(fn: Function) {
    this.onDisposeListeners.push(fn);
    return () => {
      this.onDisposeListeners = _.without(this.onDisposeListeners, fn);
    }
  }

  private onTableChanged() {
    this.broadcast({ name: "tablesChanged", args: void 0 });
  }
}
