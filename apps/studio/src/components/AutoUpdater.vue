<template>
  <div />
</template>

<script lang="ts">
import Noty from 'noty'
import Vue from 'vue'

const MANAGED_UPDATE_TEXT = "A new version of Beekeeper Studio is available. Contact your system administrator to install it."
const DOWNLOAD_FAILED_TEXT = "Update download failed."

type NoticeButton = [label: string, classes: string, onClick: (notice: Noty) => void]

// setText() writes innerText, so the label stays plain. The bar is a sibling of
// .noty_body and is updated through the DOM.
function clampPercent(value: unknown): number {
  const percent = Math.round(Number(value))
  if (!Number.isFinite(percent)) return 0
  return Math.min(100, Math.max(0, percent))
}

function downloadProgressLabel(percent: number): string {
  return `Downloading update... ${percent}%`
}

function noticeRoot(notice: Noty): HTMLElement | null {
  const root = (notice as Noty & { barDom?: HTMLElement | null }).barDom
  return root ?? null
}

export default Vue.extend({
  data() {
    return {
      downloading: false,
      downloadNotice: null as Noty | null,
      progressFill: null as HTMLElement | null,
    }
  },
  mounted() {
    window.main.onUpdateEvent('update-available', this.notifyUpdate)
    window.main.onUpdateEvent('manual-update', this.notifyManual)
    window.main.onUpdateEvent('managed-update', this.notifyManaged)
    window.main.onUpdateEvent('update-downloaded', this.notifyDownloaded)
    window.main.onUpdateEvent('download-progress', this.notifyProgress)
    window.main.onUpdateEvent('update-error', this.notifyDownloadFailed)
    window.main.updaterReady();
  },
  methods: {
    closeAll() {
      Noty.closeAll('download')
    },
    // Built on each call: a closed Noty can't be shown again, so a reused one
    // never came back after being dismissed, not even from Help > Check for
    // Software Updates.
    showNotice(text: string, buttons: NoticeButton[]) {
      // A download already on screen owns this queue. update-downloaded and
      // download failure clear `downloading` before they call showNotice.
      if (this.downloading) return
      this.closeAll()
      const notice = new Noty({
        text,
        layout: 'bottomRight',
        timeout: false,
        closeWith: ['button'],
        buttons: buttons.map(([label, classes, onClick]) =>
          Noty.button(label, classes, () => onClick(notice))
        ),
        queue: 'download'
      })
      notice.show()
    },
    notifyUpdate() {
      this.showNotice('A new version is available. Download now?', [
        ['Not now', 'btn btn-flat', (notice) => notice.close()],
        ['Download', 'btn btn-primary', this.triggerDownload],
      ])
    },
    notifyManual() {
      this.showNotice("A new version is available. Download from our website now.", [
        ['Not now', 'btn btn-flat', (notice) => notice.close()],
        ['Download', 'btn btn-primary', this.linkToDownload],
      ])
    },
    // MSI installs: IT deploys updates, so there is nothing to download
    notifyManaged(_event, version?: string) {
      // Noty renders text as HTML, so only a plain version string goes in
      const text = /^[0-9A-Za-z.+-]+$/.test(version || '')
        ? `Beekeeper Studio ${version} is available. Contact your system administrator to install it.`
        : MANAGED_UPDATE_TEXT
      this.showNotice(text, [
        ['OK', 'btn btn-primary', (notice) => notice.close()],
      ])
    },
    notifyDownloaded() {
      this.releaseDownload()
      // closeAll('download') in showNotice dismisses the progress toast.
      this.showNotice("Update downloaded. Restart Beekeeper Studio to install", [
        ['Later', 'btn btn-flat', (notice) => notice.close()],
        ['Restart Now', 'btn btn-primary', this.triggerInstall],
      ])
    },
    notifyProgress(_event, progress?: { percent?: unknown }) {
      if (!this.downloading || !this.downloadNotice) return
      this.renderDownloadProgress(clampPercent(progress?.percent))
    },
    // The updater error text is not rendered. Noty would treat it as HTML.
    notifyDownloadFailed() {
      this.releaseDownload()
      this.showNotice(DOWNLOAD_FAILED_TEXT, [
        ['OK', 'btn btn-primary', (notice) => notice.close()],
      ])
    },
    releaseDownload() {
      this.downloading = false
      this.downloadNotice = null
      this.progressFill = null
    },
    // Drop the reference when this toast closes, including the X button, so a
    // later update-available can be shown. Completion nulls the reference first.
    forgetDownloadNotice(notice: Noty) {
      if (this.downloadNotice !== notice) return
      this.releaseDownload()
    },
    ensureProgressFill(notice: Noty): HTMLElement | null {
      const root = noticeRoot(notice)
      if (!root) return null
      if (this.progressFill && root.contains(this.progressFill)) return this.progressFill
      const track = document.createElement('div')
      track.setAttribute('data-download-progress', '')
      track.setAttribute('role', 'progressbar')
      track.setAttribute('aria-valuemin', '0')
      track.setAttribute('aria-valuemax', '100')
      track.style.margin = '0 1rem 0.75rem'
      track.style.height = '0.45rem'
      track.style.background = 'rgba(127,127,127,0.35)'
      track.style.borderRadius = '0.25rem'
      track.style.overflow = 'hidden'
      const fill = document.createElement('div')
      fill.setAttribute('data-download-progress-fill', '')
      fill.style.height = '100%'
      fill.style.width = '0%'
      fill.style.background = 'currentColor'
      fill.style.borderRadius = '0.25rem'
      track.appendChild(fill)
      root.appendChild(track)
      this.progressFill = fill
      return fill
    },
    renderDownloadProgress(percent: number) {
      const notice = this.downloadNotice
      if (!notice) return
      notice.setText(downloadProgressLabel(percent))
      const fill = this.ensureProgressFill(notice)
      if (!fill) return
      fill.style.width = `${percent}%`
      fill.parentElement?.setAttribute('aria-valuenow', String(percent))
    },
    triggerDownload(notice: Noty) {
      this.downloading = true
      notice.close()
      const progress = new Noty({
        text: downloadProgressLabel(0),
        layout: 'bottomRight',
        timeout: false,
        progressBar: false,
        closeWith: ['button'],
        queue: 'download',
        callbacks: {
          onClose: () => {
            this.forgetDownloadNotice(progress)
          },
        },
      })
      this.downloadNotice = progress
      progress.show()
      this.renderDownloadProgress(0)
      window.main.triggerDownload();
    },
    linkToDownload() {
      window.main.openExternally("https://beekeeperstudio.io/get");
    },
    triggerInstall() {
      window.main.triggerInstall();
    }
  }
})

</script>
