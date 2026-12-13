import type { Disposable, Method } from "@beekeeperstudio/rpc";

interface RendererMethodItem {
  method: string;
  handler: Method;
}

/** Handlers of each shared method, across every mounted component. */
const sharedHandlers = new Map<string, Set<Method>>();
const sharedRegistrations = new Map<string, Disposable>();

/**
 * Asks each handler of a shared method in turn. A handler returns undefined
 * when the call is not for it, e.g. for another tab.
 */
function sharedMethod(name: string): Method {
  return async (params, context) => {
    for (const handler of [...(sharedHandlers.get(name) ?? [])]) {
      const result = await handler(params, context);
      if (result !== undefined) {
        return result;
      }
    }
    throw new Error(`Nothing in the window handled ${name}.`);
  };
}

function addSharedMethod(
  server: { addMethod(name: string, handler: Method): Disposable },
  name: string,
  handler: Method,
): Disposable {
  let handlers = sharedHandlers.get(name);
  if (!handlers) {
    handlers = new Set();
    sharedHandlers.set(name, handlers);
    sharedRegistrations.set(name, server.addMethod(name, sharedMethod(name)));
  }
  handlers.add(handler);
  return {
    dispose() {
      handlers.delete(handler);
      if (handlers.size === 0) {
        sharedHandlers.delete(name);
        sharedRegistrations.get(name)?.dispose();
        sharedRegistrations.delete(name);
      }
    },
  };
}

/**
 * Handles every method in a component's `rendererMethods` on `$rendererServer`
 * while it is mounted.
 *
 * `sharedRendererMethods` are for components with many instances, such as one
 * per tab: every instance handles the method, and each returns undefined when
 * the call is not for it.
 */
export const RendererMethodsMixin = {
  mounted() {
    const rendererMethods: RendererMethodItem[] = this.rendererMethods ?? [];
    const sharedRendererMethods: RendererMethodItem[] =
      this.sharedRendererMethods ?? [];
    const disposables: Disposable[] = [];
    for (const item of rendererMethods) {
      disposables.push(
        this.$rendererServer.addMethod(item.method, item.handler),
      );
    }
    for (const item of sharedRendererMethods) {
      disposables.push(
        addSharedMethod(this.$rendererServer, item.method, item.handler),
      );
    }
    this.rendererDisposables = disposables;
  },
  beforeDestroy() {
    for (const disposable of this.rendererDisposables ?? []) {
      disposable.dispose();
    }
  },
};
