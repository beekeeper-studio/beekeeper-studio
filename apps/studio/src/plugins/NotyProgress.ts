import Noty from 'noty'

// Noty's typings leave out the instance fields its implementation sets.
type NotyInstance = Noty & {
  options: Noty.Options
  barDom: HTMLElement | null
  closed: boolean
}

export const NOTY_PROGRESS_CLASS = 'noty_progress'
export const NOTY_PROGRESS_PROPERTY = '--noty-progress'

function clampPercent(value: unknown): number {
  const percent = Math.round(Number(value))
  if (!Number.isFinite(percent)) return 0
  return Math.min(100, Math.max(0, percent))
}

/**
 * Turns a Noty notification into a progress notification.
 *
 * Reuses the `.noty_progressbar` element Noty already renders and keeps the
 * notification text in step with it. Styling lives in
 * `assets/styles/app/vendor/noty.scss` under `.noty_progress`.
 */
export default class NotyProgress {
  private readonly notice: NotyInstance
  private readonly label: string
  private bar: HTMLElement | null = null
  private percent = 0

  constructor(notice: Noty, label: string) {
    this.notice = notice as NotyInstance
    this.label = label

    // Noty's own progressBar option animates this same element as a timeout.
    this.notice.options.progressBar = false

    if (this.notice.barDom) {
      this.attach()
    } else {
      this.notice.on('onTemplate', () => this.attach())
    }
  }

  get value(): number {
    return this.percent
  }

  setProgress(value: unknown): this {
    if (this.notice.closed) return this
    this.percent = clampPercent(value)
    this.render()
    return this
  }

  private attach() {
    const root = this.notice.barDom
    const bar = root?.querySelector<HTMLElement>('.noty_progressbar')
    if (!root || !bar) return

    root.classList.add(NOTY_PROGRESS_CLASS)
    bar.setAttribute('role', 'progressbar')
    bar.setAttribute('aria-label', this.label)
    bar.setAttribute('aria-valuemin', '0')
    bar.setAttribute('aria-valuemax', '100')
    this.bar = bar
    this.render()
  }

  private render() {
    if (!this.bar) return
    // setText() writes plain text, so the label is never parsed as HTML.
    this.notice.setText(`${this.label} ${this.percent}%`)
    this.bar.setAttribute('aria-valuenow', String(this.percent))
    this.bar.style.setProperty(NOTY_PROGRESS_PROPERTY, `${this.percent}%`)
  }
}
