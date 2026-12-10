import type { Disposable, Method } from "@beekeeperstudio/rpc";

/**
 * Handles every request in a component's `rendererMethods` and every notification in its
 * `rendererNotifications` on `$rendererServer` while it is mounted.
 */
export const RendererMethodsMixin = {
  mounted() {
    const rendererMethods: Record<string, Method>[] =
      this.rendererMethods ?? [];
    const rendererNotifications: Record<string, Method>[] =
      this.rendererNotifications ?? [];
    const disposables: Disposable[] = [];
    for (const methods of rendererMethods) {
      for (const [name, handler] of Object.entries(methods)) {
        disposables.push(this.$rendererServer.onRequest(name, handler));
      }
    }
    for (const notifications of rendererNotifications) {
      for (const [name, handler] of Object.entries(notifications)) {
        disposables.push(this.$rendererServer.onNotification(name, handler));
      }
    }
    this.rendererDisposables = disposables;
  },
  beforeDestroy() {
    for (const disposable of this.rendererDisposables ?? []) {
      disposable.dispose();
    }
  },
};
