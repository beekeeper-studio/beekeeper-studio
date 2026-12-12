import type { Disposable, Method } from "@beekeeperstudio/rpc";

/** Handles every method in a component's `rendererMethods` on `$rendererServer` while it is mounted. */
export const RendererMethodsMixin = {
  mounted() {
    const rendererMethods: Record<string, Method>[] =
      this.rendererMethods ?? [];
    const disposables: Disposable[] = [];
    for (const methods of rendererMethods) {
      for (const [name, handler] of Object.entries(methods)) {
        disposables.push(this.$rendererServer.addMethod(name, handler));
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
