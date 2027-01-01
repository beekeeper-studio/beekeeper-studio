import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'
import LicenseInformation from '@/components/ultimate/LicenseInformation.vue'

// vuex asserts the global install before a store can be built
Vue.use(Vuex)

const NOW = new Date(2026, 11, 31, 12)
/** The server's "no end date", as the API sends it. */
const NO_END = new Date('2099-01-01T06:00:00.000Z')
const LAST_YEAR = new Date(2026, 0, 5, 12)
const LAST_WEEK = new Date(2026, 11, 24, 9, 30)
const NEXT_MONTH = new Date(2027, 0, 31, 12)
const NEXT_YEAR = new Date(2027, 11, 31, 12)
const LIFETIME_DOCS = 'https://docs.beekeeperstudio.io/purchasing/purchasing-a-license/#lifetime-access'
const LICENSE_FILE_DOCS = 'https://docs.beekeeperstudio.io/purchasing/license-types/'

function longDate(date: Date) {
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

const LICENSE = {
  id: 1,
  email: 'jane@example.com',
  key: 'abc-123',
  licenseType: 'PersonalLicense',
  validUntil: NO_END,
  supportUntil: NO_END,
  maxAllowedAppRelease: null,
  invalidatedAt: null,
}
/** license/getStatus for a license that unlocks the app. */
const ULTIMATE = {
  isUltimate: true,
  isCommunity: false,
  isValidDateExpired: false,
  isSupportDateExpired: false,
  isLifetime: false,
  fromFile: false,
}

function mountCard(license: Record<string, any> = {}, status: Record<string, any> = {}, props: Record<string, any> = {}) {
  const remove = vi.fn()
  const localVue = createLocalVue()
  localVue.use(Vuex)
  const store = new Vuex.Store({
    modules: {
      licenses: { namespaced: true, actions: { remove } },
    },
  })
  const wrapper = mount(LicenseInformation, {
    localVue,
    store,
    propsData: {
      license: { ...LICENSE, ...license },
      licenseStatus: { ...ULTIMATE, ...status },
      ...props,
    },
    mocks: { $config: { appVersion: '5.6.0' } },
  })
  const text = () => wrapper.text().replace(/\s+/g, ' ')
  const row = (label: string) => {
    const found = wrapper.findAll('tr').wrappers.find((tr) => tr.find('td').text() === label)
    return found ? found.findAll('td').at(1).text() : null
  }
  /** The paragraphs under the table, each as its text and its link. */
  const notes = () => wrapper.findAll('.license-state-note').wrappers.map((note) => {
    const link = note.find('a')
    return {
      text: note.text().replace(/\s+/g, ' '),
      link: link.exists() ? { label: link.text(), href: link.attributes('href') } : null,
    }
  })
  const labels = () => wrapper.findAll('tr').wrappers.map((tr) => tr.find('td').text())
  return { wrapper, text, row, notes, labels, remove }
}

describe('LicenseInformation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('says an active subscription gets updates while it is active, not until 2099', () => {
    const { wrapper, text, row, labels, notes } = mountCard()

    expect(wrapper.find('.license-state-title').text()).toBe('Subscription active')
    expect(labels()).toEqual(['License type', 'Software updates', 'Paid features', 'Cloud workspaces'])
    expect(row('License type')).toBe('Online license')
    expect(row('Software updates')).toBe('While the subscription is active')
    expect(row('Paid features')).toBe('Unlocked in every version')
    expect(row('Cloud workspaces')).toBe('While the subscription is active')
    expect(text()).not.toMatch(/2098|2099/)
    // the server doesn't say whether this subscription will leave lifetime
    // access behind, so the card promises nothing and links to the rules
    expect(notes()).toEqual([
      { text: 'How lifetime access works', link: { label: 'How lifetime access works', href: LIFETIME_DOCS } },
    ])
  })

  it('names the end date of a cancelled subscription that keeps lifetime access', () => {
    const { wrapper, text, row, notes } = mountCard({ supportUntil: NEXT_MONTH })
    const end = longDate(NEXT_MONTH)

    expect(wrapper.find('.license-state-title').text()).toBe(`Subscription ends on ${end}`)
    expect(row('Software updates')).toBe(`Until ${end}`)
    expect(row('Paid features')).toBe('Unlocked in every version')
    expect(row('Cloud workspaces')).toBe(`Until ${end}`)
    expect(row('After the subscription ends')).toBe('Lifetime access')
    expect(notes()).toEqual([{
      text: `After your subscription ends you will have lifetime access to all versions released before ${end}. Learn more`,
      link: { label: 'Learn more', href: LIFETIME_DOCS },
    }])
    expect(text()).not.toMatch(/2098|2099/)
  })

  it('warns that a subscription cancelled in its first year leaves nothing behind', () => {
    const { wrapper, text, row, notes } = mountCard({ validUntil: NEXT_MONTH, supportUntil: NEXT_MONTH })
    const end = longDate(NEXT_MONTH)

    expect(wrapper.find('.license-state-title').text()).toBe(`Subscription ends on ${end}`)
    expect(row('Software updates')).toBe(`Until ${end}`)
    expect(row('Cloud workspaces')).toBe(`Until ${end}`)
    expect(row('After the subscription ends')).toBe('No paid features')
    expect(notes()).toEqual([{
      text: 'After your subscription ends you will lose access to paid features. Learn more',
      link: { label: 'Learn more', href: LIFETIME_DOCS },
    }])
    expect(text()).not.toMatch(/lifetime/i)
  })

  it('shows what a lifetime license covers, on a version it covers', () => {
    const { wrapper, text, row, notes } = mountCard(
      { supportUntil: LAST_YEAR, maxAllowedAppRelease: { tagName: 'v5.6.2' } },
      { isSupportDateExpired: true, isLifetime: true }
    )
    const end = longDate(LAST_YEAR)

    expect(wrapper.find('.license-state-title').text()).toBe('Lifetime access')
    expect(row('Software updates')).toBe(`Ended ${end}`)
    expect(row('Paid features')).toBe('Unlocked in version 5.6.2 and earlier')
    expect(row('This version (5.6.0)')).toBe('Covered')
    expect(row('Cloud workspaces')).toBe('Need an active subscription')
    expect(notes()).toEqual([{
      text: `You have lifetime access to any app version released before ${end}. Learn more`,
      link: { label: 'Learn more', href: LIFETIME_DOCS },
    }])
    expect(text()).not.toMatch(/2098|2099/)
  })

  it('says so when a lifetime license stops short of this version, and where to get one it covers', () => {
    const { wrapper, row, notes } = mountCard(
      { supportUntil: LAST_YEAR, maxAllowedAppRelease: { tagName: 'v5.2.3' } },
      { isSupportDateExpired: true, isLifetime: true, isUltimate: false, isCommunity: true }
    )
    const end = longDate(LAST_YEAR)

    expect(wrapper.find('.license-state-title').text()).toBe("Lifetime access, but this version isn't covered")
    expect(row('Paid features')).toBe('Unlocked in version 5.2.3 and earlier')
    expect(row('This version (5.6.0)')).toBe('Not covered')
    expect(notes()).toEqual([
      {
        text: `Your subscription ended on ${end}. You have lifetime access to any version of Beekeeper Studio released before ${end}. Learn more`,
        link: { label: 'Learn more', href: LIFETIME_DOCS },
      },
      {
        text: 'This version of Beekeeper Studio (5.6.0) was released after that, so you do not have access to paid features. Downgrade to version 5.2.3',
        link: {
          label: 'Downgrade to version 5.2.3',
          href: 'https://github.com/beekeeper-studio/beekeeper-studio/releases/tag/v5.2.3',
        },
      },
    ])
  })

  it('describes lifetime coverage by date until the server names a release', () => {
    const covered = mountCard(
      { supportUntil: LAST_YEAR },
      { isSupportDateExpired: true, isLifetime: true }
    )
    expect(covered.row('Paid features')).toBe(`Unlocked in versions released by ${longDate(LAST_YEAR)}`)

    // and there is no release to send anyone back to
    const notCovered = mountCard(
      { supportUntil: LAST_YEAR },
      { isSupportDateExpired: true, isLifetime: true, isUltimate: false, isCommunity: true }
    )
    expect(notCovered.notes()[1]).toEqual({
      text: 'This version of Beekeeper Studio (5.6.0) was released after that, so you do not have access to paid features.',
      link: null,
    })
  })

  describe('access that has an end date of its own', () => {
    // a license set up by hand can keep its versions unlocked until a date,
    // and "lifetime" would promise more than that

    it('names that date for a subscription that is ending', () => {
      const { text, row, notes } = mountCard({ validUntil: NEXT_YEAR, supportUntil: NEXT_MONTH })
      const end = longDate(NEXT_MONTH)

      expect(row('After the subscription ends')).toBe(`Access until ${longDate(NEXT_YEAR)}`)
      expect(notes()[0].text).toBe(
        `After your subscription ends you will have access to all versions released before ${end}, until ${longDate(NEXT_YEAR)}. Learn more`
      )
      expect(text()).not.toMatch(/lifetime/i)
    })

    it('names that date once the subscription has ended', () => {
      const { wrapper, text, notes } = mountCard(
        { validUntil: NEXT_YEAR, supportUntil: LAST_YEAR, maxAllowedAppRelease: { tagName: 'v5.6.2' } },
        { isSupportDateExpired: true, isLifetime: true }
      )

      expect(wrapper.find('.license-state-title').text()).toBe(`Access until ${longDate(NEXT_YEAR)}`)
      expect(notes()[0].text).toBe(
        `You have access to any app version released before ${longDate(LAST_YEAR)}, until ${longDate(NEXT_YEAR)}. Learn more`
      )
      expect(text()).not.toMatch(/lifetime/i)
    })
  })

  it('reads a license that stops before its updates would as one that is ending', () => {
    // validUntil ahead of an open supportUntil: without the earlier date
    // winning, this would say "Subscription active"
    const { wrapper, row } = mountCard({ validUntil: NEXT_MONTH })
    const end = longDate(NEXT_MONTH)

    expect(wrapper.find('.license-state-title').text()).toBe(`Subscription ends on ${end}`)
    expect(row('Software updates')).toBe(`Until ${end}`)
    expect(row('After the subscription ends')).toBe('No paid features')
  })

  it('says an expired license is locked, and when its updates ended', () => {
    const { wrapper, row, labels, notes } = mountCard(
      { validUntil: LAST_YEAR, supportUntil: LAST_YEAR },
      { isUltimate: false, isCommunity: true, isValidDateExpired: true, isSupportDateExpired: true }
    )

    expect(wrapper.find('.license-state-title').text()).toBe('License expired')
    expect(labels()).toEqual(['License type', 'Software updates', 'Paid features'])
    expect(row('Software updates')).toBe(`Ended ${longDate(LAST_YEAR)}`)
    expect(row('Paid features')).toBe('Locked')
    expect(notes()).toEqual([
      { text: 'How lifetime access works', link: { label: 'How lifetime access works', href: LIFETIME_DOCS } },
    ])
  })

  it('says when the license server no longer knows the key', () => {
    // a 404 from the server: validUntil and invalidatedAt become the time of
    // the check, and supportUntil keeps the placeholder it had
    const { wrapper, text, row, labels, notes } = mountCard(
      { validUntil: LAST_WEEK, invalidatedAt: LAST_WEEK },
      { isUltimate: false, isCommunity: true, isValidDateExpired: true }
    )

    expect(wrapper.find('.license-state-title').text()).toBe('License key not recognized')
    expect(labels()).toEqual(['License type', 'Paid features', 'Last checked'])
    expect(row('Paid features')).toBe('Locked')
    expect(row('Last checked')).toBe(longDate(LAST_WEEK))
    expect(notes()).toEqual([])
    expect(text()).not.toMatch(/2098|2099/)
  })

  describe('a license check that failed without the server turning the key down', () => {
    // any 4xx but a 404 (a proxy's 403, a rate limit): validUntil becomes the
    // time of the check, supportUntil stays as it was, and nothing says the
    // subscription ended

    it('is not called expired when the subscription was running', () => {
      const { wrapper, text, row, labels, notes } = mountCard(
        { validUntil: LAST_WEEK },
        { isUltimate: false, isCommunity: true, isValidDateExpired: true }
      )

      expect(wrapper.find('.license-state-title').text()).toBe('License could not be verified')
      expect(labels()).toEqual(['License type', 'Paid features'])
      expect(row('Paid features')).toBe('Locked')
      expect(notes()).toEqual([])
      expect(text()).not.toMatch(/expired|ended|2098|2099/i)
    })

    it('is called expired once the server has answered with those dates', () => {
      // a license set up by hand can end on a date of its own, with its
      // updates left open; the server confirming it is what tells it apart
      const status = { isUltimate: false, isCommunity: true, isValidDateExpired: true }
      const { wrapper, row } = mountCard({ validUntil: LAST_YEAR }, status, { confirmed: true })

      expect(wrapper.find('.license-state-title').text()).toBe('License expired')
      expect(row('Software updates')).toBe(`Ended ${longDate(LAST_YEAR)}`)
      expect(row('Paid features')).toBe('Locked')
    })

    it('is not called expired on a lifetime license either', () => {
      const { wrapper, text } = mountCard(
        { validUntil: LAST_WEEK, supportUntil: LAST_YEAR, maxAllowedAppRelease: { tagName: 'v5.6.2' } },
        { isUltimate: false, isCommunity: true, isValidDateExpired: true, isSupportDateExpired: true }
      )

      expect(wrapper.find('.license-state-title').text()).toBe('License could not be verified')
      expect(text()).not.toMatch(/expired|ended/i)
    })
  })

  it('does not call paid features locked while a free trial unlocks them', () => {
    // keysToStatus goes by the license that lasts longest, so the status here
    // is the trial's, beside a paid license that has run out
    const trial = { isTrial: true, isUltimate: true, isCommunity: false }

    const expired = mountCard({ validUntil: LAST_YEAR, supportUntil: LAST_YEAR }, trial)
    expect(expired.wrapper.find('.license-state-title').text()).toBe('License expired')
    expect(expired.row('Paid features')).toBe('Unlocked by the free trial')

    const notRecognized = mountCard({ validUntil: LAST_WEEK, invalidatedAt: LAST_WEEK }, trial)
    expect(notRecognized.row('Paid features')).toBe('Unlocked by the free trial')

    const unverified = mountCard({ validUntil: LAST_WEEK }, trial)
    expect(unverified.row('Paid features')).toBe('Unlocked by the free trial')
  })

  it('shows how long a license file lasts', () => {
    const { wrapper, row, labels, notes } = mountCard(
      { id: null, validUntil: NEXT_MONTH, supportUntil: NEXT_MONTH },
      { fromFile: true, filePath: '/home/jane/.config/beekeeper-studio/license.json' }
    )
    const end = longDate(NEXT_MONTH)

    expect(wrapper.find('.license-state-title').text()).toBe(`License file valid until ${end}`)
    expect(labels()).toEqual(['License type', 'File path', 'Software updates', 'Paid features'])
    expect(row('License type')).toBe('Offline license file')
    expect(row('File path')).toBe('/home/jane/.config/beekeeper-studio/license.json')
    expect(row('Software updates')).toBe(`Until ${end}`)
    expect(row('Paid features')).toBe('Unlocked in every version')
    expect(notes()).toEqual([
      { text: 'About offline license files', link: { label: 'About offline license files', href: LICENSE_FILE_DOCS } },
    ])
    // a file is removed from disk, not from the app
    expect(wrapper.find('.btn-danger').exists()).toBe(false)
  })

  it('asks for a new file once a license file has run out', () => {
    const { wrapper, row, notes } = mountCard(
      { id: null, validUntil: LAST_YEAR, supportUntil: LAST_YEAR },
      { fromFile: true, filePath: '/tmp/license.json', isUltimate: false, isCommunity: true, isValidDateExpired: true }
    )
    const end = longDate(LAST_YEAR)

    expect(wrapper.find('.license-state-title').text()).toBe('License file expired')
    expect(row('Software updates')).toBe(`Ended ${end}`)
    expect(row('Paid features')).toBe('Locked')
    expect(notes()).toEqual([{
      text: `This file was valid until ${end}, so paid features are locked. Download a new file from the license dashboard and replace this one, or delete the file to use a license key instead. Learn more`,
      link: { label: 'Learn more', href: LICENSE_FILE_DOCS },
    }])
  })

  it('removes an online license from the app', async () => {
    const { wrapper, remove } = mountCard()

    await wrapper.find('.btn-danger').trigger('click')

    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove.mock.calls[0][1]).toMatchObject({ key: 'abc-123' })
  })
})
