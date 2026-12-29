import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, Wrapper } from "@vue/test-utils";

const notys = vi.hoisted(() => [] as any[]);

vi.mock("noty", () => {
  class FakeNoty {
    static button = (text: string, _classes: string, cb: () => void) => ({ text, cb });
    static closeAll = () => notys.forEach((n) => n.close());
    options: Record<string, any>;
    listeners: Record<string, (() => void)[]> = {};
    barDom: HTMLElement | null = null;
    shown = false;
    closed = false;
    constructor(options: Record<string, any>) {
      this.options = { progressBar: true, ...options };
      for (const [event, cb] of Object.entries(options.callbacks ?? {})) this.on(event, cb as () => void);
      notys.push(this);
    }
    on(event: string, cb: () => void) {
      (this.listeners[event] ??= []).push(cb);
      return this;
    }
    fire(event: string) {
      this.listeners[event]?.forEach((cb) => cb());
    }
    // Like the real Noty: close() leaves `shown` set, so a closed instance
    // can't be shown again
    show() {
      if (this.shown) return this;
      // Real Noty renders the constructor text as HTML, then setText() writes
      // innerText and leaves options.text unchanged.
      this.barDom = document.createElement("div");
      this.barDom.className = "noty_bar";
      this.barDom.innerHTML = `<div class="noty_body">${this.options.text ?? ""}</div><div class="noty_progressbar"></div>`;
      this.fire("onTemplate");
      this.shown = true;
      this.fire("onShow");
      return this;
    }
    close() {
      if (this.closed) return this;
      this.closed = true;
      this.fire("onClose");
      return this;
    }
    setText(text: string) {
      const body = this.barDom?.querySelector(".noty_body");
      if (body) body.textContent = text;
      return this;
    }
    get visible() {
      return this.shown && !this.closed;
    }
  }
  return { default: FakeNoty };
});

import AutoUpdater from "@/components/AutoUpdater.vue";

const bodyText = (notice: any) => notice.barDom?.querySelector(".noty_body").textContent ?? "";
const progressBar = (notice: any): HTMLElement => notice.barDom.querySelector(".noty_progressbar");
const progressWidth = (notice: any) => progressBar(notice).style.getPropertyValue("--noty-progress");
const noticesWith = (text: string) => notys.filter((n) => String(n.options.text).includes(text) || bodyText(n).includes(text));
const noticeWith = (text: string) => noticesWith(text).at(-1);
const click = (notice: any, label: string) =>
  notice.options.buttons.find((b) => b.text === label).cb();

describe("AutoUpdater", () => {
  let handlers: Record<string, (...args: any[]) => void>;
  let main: Record<string, any>;
  let $noty: { info: ReturnType<typeof vi.fn> };
  let wrapper: Wrapper<any>;

  beforeEach(() => {
    notys.length = 0;
    handlers = {};
    main = {
      onUpdateEvent: (event: string, fn: (...args: any[]) => void) => { handlers[event] = fn },
      updaterReady: vi.fn(),
      triggerDownload: vi.fn(),
      triggerInstall: vi.fn(),
      openExternally: vi.fn(),
    };
    (window as any).main = main;
    $noty = { info: vi.fn() };
    wrapper = mount(AutoUpdater, { mocks: { $noty } });
  });

  afterEach(() => {
    wrapper.destroy();
  });

  describe("regular installs", () => {
    function startDownload() {
      handlers["update-available"]();
      click(noticeWith("Download now?"), "Download");
      return noticeWith("Downloading update");
    }

    it("downloads the update from the notice", () => {
      handlers["update-available"]();
      const notice = noticeWith("Download now?");
      expect(notice.visible).toBe(true);

      click(notice, "Download");

      const progress = noticeWith("Downloading update");
      expect(main.triggerDownload).toHaveBeenCalledTimes(1);
      expect(notice.visible).toBe(false);
      expect($noty.info).not.toHaveBeenCalled();
      expect(progress.visible).toBe(true);
      expect(progress.options.timeout).toBe(false);
      expect(progress.options.layout).toBe("bottomRight");
      expect(progress.options.queue).toBe("download");
      expect(progress.options.progressBar).toBe(false);
      expect(bodyText(progress)).toBe("Downloading update... 0%");
      expect(bodyText(progress)).not.toMatch(/[<>]/);
      expect(progress.barDom.classList.contains("noty_progress")).toBe(true);
      expect(notice.barDom.classList.contains("noty_progress")).toBe(false);
      expect(progressWidth(progress)).toBe("0%");
      expect(progressBar(progress).getAttribute("role")).toBe("progressbar");
    });

    it("updates the same progress notification without rendering markup", () => {
      const progress = startDownload();

      handlers["download-progress"]({}, { percent: 41.6, transferred: 10, total: 100 });
      expect(bodyText(progress)).toBe("Downloading update... 42%");
      expect(progressWidth(progress)).toBe("42%");
      handlers["download-progress"]({}, { percent: 80 });

      const body = progress.barDom.querySelector(".noty_body");
      expect(noticesWith("Downloading update")).toHaveLength(1);
      expect(noticeWith("Downloading update")).toBe(progress);
      expect(progress.visible).toBe(true);
      expect(bodyText(progress)).toBe("Downloading update... 80%");
      expect(body.innerHTML).toBe("Downloading update... 80%");
      expect(body.children).toHaveLength(0);
      expect(progressWidth(progress)).toBe("80%");
      expect(progressBar(progress).getAttribute("aria-valuenow")).toBe("80");
      expect(progress.barDom.querySelectorAll(".noty_progressbar")).toHaveLength(1);
    });

    it("keeps the displayed percentage between 0 and 100", () => {
      const progress = startDownload();

      handlers["download-progress"]({}, { percent: -20 });
      expect(bodyText(progress)).toBe("Downloading update... 0%");
      expect(progressWidth(progress)).toBe("0%");

      handlers["download-progress"]({}, { percent: 140.2 });
      expect(bodyText(progress)).toBe("Downloading update... 100%");
      expect(progressWidth(progress)).toBe("100%");

      handlers["download-progress"]({}, { percent: Number.NaN });
      expect(bodyText(progress)).toBe("Downloading update... 0%");

      handlers["download-progress"]({}, undefined);
      expect(bodyText(progress)).toBe("Downloading update... 0%");
      expect(noticesWith("Downloading update")).toHaveLength(1);
    });

    it("keeps the download notification when another update is announced", () => {
      const progress = startDownload();

      handlers["update-available"]();

      expect(progress.visible).toBe(true);
      expect(main.triggerDownload).toHaveBeenCalledTimes(1);
      expect(notys.filter((n) => n.visible).map((n) => bodyText(n))).toEqual([
        "Downloading update... 0%",
      ]);
    });

    it("can offer the update again after the progress notification is dismissed", () => {
      const progress = startDownload();

      progress.close();
      handlers["update-available"]();

      expect(progress.visible).toBe(false);
      expect(main.triggerDownload).toHaveBeenCalledTimes(1);
      expect(noticeWith("Download now?").visible).toBe(true);
    });

    it("closes the progress notification when the download completes", () => {
      const progress = startDownload();
      handlers["download-progress"]({}, { percent: 50 });

      handlers["update-downloaded"]();

      expect(progress.visible).toBe(false);
      expect(noticeWith("Restart Beekeeper Studio to install").visible).toBe(true);
      expect(notys.filter((n) => n.visible)).toHaveLength(1);

      handlers["download-progress"]({}, { percent: 90 });
      expect(progress.visible).toBe(false);
      expect(noticesWith("Downloading update")).toHaveLength(1);
    });

    it("replaces the progress notification when the download fails", () => {
      const progress = startDownload();
      handlers["download-progress"]({}, { percent: 15 });

      handlers["update-error"]({}, '<img src=x onerror="alert(1)">');

      expect(progress.visible).toBe(false);
      const failed = noticeWith("Update download failed.");
      expect(failed.visible).toBe(true);
      expect(failed.options.text).toBe("Update download failed.");
      expect(failed.options.buttons.map((b) => b.text)).toEqual(["OK"]);
      expect(notys.some((n) => String(n.options.text).includes("<img"))).toBe(false);
      expect(notys.filter((n) => n.visible)).toHaveLength(1);
    });

    it("shows the notice again after Not now", () => {
      handlers["update-available"]();
      click(noticeWith("Download now?"), "Not now");
      expect(noticeWith("Download now?").visible).toBe(false);

      // e.g. Help > Check for Software Updates
      handlers["update-available"]();

      expect(noticeWith("Download now?").visible).toBe(true);
    });

    it("installs a downloaded update", () => {
      handlers["update-downloaded"]();
      const notice = noticeWith("Restart Beekeeper Studio to install");

      click(notice, "Restart Now");

      expect(main.triggerInstall).toHaveBeenCalledTimes(1);
    });

    it("asks again to restart after Later", () => {
      handlers["update-downloaded"]();
      click(noticeWith("Restart Beekeeper Studio to install"), "Later");

      handlers["update-downloaded"]();

      expect(noticeWith("Restart Beekeeper Studio to install").visible).toBe(true);
    });
  });

  describe("portable", () => {
    it("links to the website", () => {
      handlers["manual-update"]();

      click(noticeWith("Download from our website"), "Download");

      expect(main.openExternally).toHaveBeenCalledWith("https://beekeeperstudio.io/get");
    });
  });

  describe("MSI installs", () => {
    it("tells users which version to ask their administrator for", () => {
      handlers["managed-update"]({}, "6.2.0");

      const notice = noticeWith("system administrator");
      expect(notice.visible).toBe(true);
      expect(notice.options.text).toBe(
        "Beekeeper Studio 6.2.0 is available. Contact your system administrator to install it."
      );
    });

    it("offers nothing to download", () => {
      handlers["managed-update"]({}, "6.2.0");

      expect(noticeWith("system administrator").options.buttons.map((b) => b.text)).toEqual(["OK"]);
      expect(notys.filter((n) => n.visible)).toHaveLength(1);
    });

    it("shows the notice again after it was dismissed", () => {
      handlers["managed-update"]({}, "6.2.0");
      click(noticeWith("system administrator"), "OK");
      expect(noticeWith("system administrator").visible).toBe(false);

      handlers["managed-update"]({}, "6.2.0");

      expect(noticeWith("system administrator").visible).toBe(true);
      expect(noticesWith("system administrator")).toHaveLength(2);
    });

    it("leaves the version out when it isn't a plain version string", () => {
      handlers["managed-update"]({}, '<img src=x onerror="alert(1)">');

      expect(noticeWith("system administrator").options.text).toBe(
        "A new version of Beekeeper Studio is available. Contact your system administrator to install it."
      );
    });
  });

  it("only shows one update notice at a time", () => {
    handlers["update-available"]();
    handlers["update-downloaded"]();

    expect(notys.filter((n) => n.visible).map((n) => n.options.text)).toEqual([
      "Update downloaded. Restart Beekeeper Studio to install",
    ]);
  });
});
