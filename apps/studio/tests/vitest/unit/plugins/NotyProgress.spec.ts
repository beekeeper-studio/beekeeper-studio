import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import Noty from 'noty'
import NotyProgress, { NOTY_PROGRESS_CLASS, NOTY_PROGRESS_PROPERTY } from '@/plugins/NotyProgress'

type Rendered = Noty & { barDom: HTMLElement; options: Noty.Options }

const create = (options: Noty.Options = {}) =>
  new Noty({ timeout: false, animation: { open: null, close: null }, ...options }) as Rendered

const body = (notice: Rendered) => notice.barDom.querySelector<HTMLElement>('.noty_body')
const bar = (notice: Rendered) => notice.barDom.querySelector<HTMLElement>('.noty_progressbar')
const width = (notice: Rendered) => bar(notice).style.getPropertyValue(NOTY_PROGRESS_PROPERTY)

describe('NotyProgress', () => {
  beforeAll(() => {
    // jsdom has no innerText, which Noty.setText() writes to.
    if (!('innerText' in HTMLElement.prototype)) {
      Object.defineProperty(HTMLElement.prototype, 'innerText', {
        configurable: true,
        get() { return this.textContent },
        set(value) { this.textContent = value },
      })
    }
  })

  afterEach(async () => {
    Noty.closeAll()
    await new Promise((resolve) => setTimeout(resolve, 0))
    document.body.innerHTML = ''
  })

  it('reuses the Noty progress bar and marks it accessible', () => {
    const notice = create()
    new NotyProgress(notice, 'Downloading...')
    notice.show()

    expect(notice.barDom.classList.contains(NOTY_PROGRESS_CLASS)).toBe(true)
    expect(notice.barDom.querySelectorAll('.noty_progressbar')).toHaveLength(1)
    expect(notice.options.progressBar).toBe(false)
    expect(bar(notice).getAttribute('role')).toBe('progressbar')
    expect(bar(notice).getAttribute('aria-label')).toBe('Downloading...')
    expect(bar(notice).getAttribute('aria-valuemin')).toBe('0')
    expect(bar(notice).getAttribute('aria-valuemax')).toBe('100')
    expect(bar(notice).getAttribute('aria-valuenow')).toBe('0')
    expect(body(notice).textContent).toBe('Downloading... 0%')
    expect(width(notice)).toBe('0%')
  })

  it('keeps the text and the bar in step from 0 to 100', () => {
    const notice = create()
    const progress = new NotyProgress(notice, 'Downloading...')
    notice.show()

    for (const percent of [0, 25, 50, 75, 100]) {
      progress.setProgress(percent)
      expect(progress.value).toBe(percent)
      expect(body(notice).textContent).toBe(`Downloading... ${percent}%`)
      expect(width(notice)).toBe(`${percent}%`)
      expect(bar(notice).getAttribute('aria-valuenow')).toBe(String(percent))
    }
  })

  it('rounds and clamps the percentage', () => {
    const notice = create()
    const progress = new NotyProgress(notice, 'Downloading...')
    notice.show()

    expect(progress.setProgress(41.6).value).toBe(42)
    expect(progress.setProgress(-5).value).toBe(0)
    expect(progress.setProgress(180).value).toBe(100)
    expect(progress.setProgress(Number.NaN).value).toBe(0)
    expect(progress.setProgress(undefined).value).toBe(0)
  })

  it('renders progress reported before the notification is shown', () => {
    const notice = create()
    new NotyProgress(notice, 'Downloading...').setProgress(30)
    notice.show()

    expect(body(notice).textContent).toBe('Downloading... 30%')
    expect(width(notice)).toBe('30%')
  })

  it('can be applied to a notification that is already shown', () => {
    const notice = create({ text: 'Working' })
    notice.show()
    new NotyProgress(notice, 'Working').setProgress(60)

    expect(body(notice).textContent).toBe('Working 60%')
    expect(width(notice)).toBe('60%')
  })

  it('renders the label as plain text', () => {
    const notice = create()
    new NotyProgress(notice, '<b>Bold</b>')
    notice.show()

    expect(body(notice).children).toHaveLength(0)
    expect(body(notice).textContent).toBe('<b>Bold</b> 0%')
  })

  it('leaves other notifications alone', () => {
    const other = create({ text: 'Saved' })
    other.show()
    const notice = create()
    new NotyProgress(notice, 'Downloading...')
    notice.show()

    expect(other.barDom.classList.contains(NOTY_PROGRESS_CLASS)).toBe(false)
    expect(bar(other).hasAttribute('role')).toBe(false)
    expect(other.options.progressBar).toBe(true)
    expect(body(other).textContent).toBe('Saved')
  })

  it('ignores updates after the notification closes', () => {
    const notice = create()
    const progress = new NotyProgress(notice, 'Downloading...')
    notice.show()
    progress.setProgress(10)
    notice.close()

    expect(progress.setProgress(90).value).toBe(10)
  })
})
