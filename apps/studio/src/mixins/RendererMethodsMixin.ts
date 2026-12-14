import type { Disposable, Method } from "@beekeeperstudio/rpc";

interface RendererMethodItem {
  method: string;
  handler: Method;
  values?: Record<string, unknown>;
}

/**
 * Handles every method in a component's `rendererMethods` on `$rendererServer`
 * while it is mounted.
 */
export const RendererMethodsMixin = {
  mounted() {
    const rendererMethods: RendererMethodItem[] = this.rendererMethods ?? [];
    const disposables: Disposable[] = [];
    for (const item of rendererMethods) {
      disposables.push(
        this.$rendererServer.addMethod(item.method, item.handler, {
          values: item.values,
        }),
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
