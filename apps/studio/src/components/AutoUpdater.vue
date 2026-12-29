<template>
  <div />
</template>

<script lang="ts">
import Noty from 'noty'
import Vue from 'vue'
import NotyProgress from '@/plugins/NotyProgress'

const MANAGED_UPDATE_TEXT = "A new version of Beekeeper Studio is available. Contact your system administrator to install it."
const DOWNLOAD_FAILED_TEXT = "Update download failed."

type NoticeButton = [label: string, classes: string, onClick: (notice: Noty) => void]

export default Vue.extend({
  data() {
    return {
      downloadProgress: null as NotyProgress | null,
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
      // download failure clear `downloadProgress` before they call showNotice.
      if (this.downloadProgress) return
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
      this.downloadProgress = null
      // closeAll('download') in showNotice dismisses the progress toast.
      this.showNotice("Update downloaded. Restart Beekeeper Studio to install", [
        ['Later', 'btn btn-flat', (notice) => notice.close()],
        ['Restart Now', 'btn btn-primary', this.triggerInstall],
      ])
    },
    notifyProgress(_event, progress?: { percent?: unknown }) {
      this.downloadProgress?.setProgress(progress?.percent)
    },
    // The updater error text is not rendered. Noty would treat it as HTML.
    notifyDownloadFailed() {
      this.downloadProgress = null
      this.showNotice(DOWNLOAD_FAILED_TEXT, [
        ['OK', 'btn btn-primary', (notice) => notice.close()],
      ])
    },
    triggerDownload(notice: Noty) {
      notice.close()
      const progressNotice = new Noty({
        layout: 'bottomRight',
        timeout: false,
        closeWith: ['button'],
        queue: 'download',
      })
      const progress = new NotyProgress(progressNotice, 'Downloading update...')
      // Closing it with the X button lets a later update-available show again.
      progressNotice.on('onClose', () => {
        if (this.downloadProgress === progress) this.downloadProgress = null
      })
      this.downloadProgress = progress
      progressNotice.show()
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
