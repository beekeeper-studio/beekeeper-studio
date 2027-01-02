import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import LicenseInformation from '@/components/ultimate/LicenseInformation.vue'

/** The license server's "no end date", as the API sends it. */
const NO_END = new Date('2099-01-01T06:00:00.000Z')
const LIFETIME_DOCS = 'https://docs.beekeeperstudio.io/purchasing/purchasing-a-license/#lifetime-access'

/** The "Software Updates" row: its label, its value and where its link goes. */
function updatesRow(supportUntil: Date, status: Record<string, boolean> = {}) {
  const wrapper = mount(LicenseInformation, {
    propsData: {
      license: { email: 'jane@example.com', validUntil: NO_END, supportUntil, maxAllowedAppRelease: null },
      licenseStatus: { isValidDateExpired: false, isSupportDateExpired: false, fromFile: false, ...status },
    },
  })
  const row = wrapper.findAll('tr').wrappers.find((tr) => tr.text().includes('Software Updates'))
  const cells = row.findAll('td')
  return {
    label: cells.at(0).text().replace(/\s+/g, ' '),
    value: cells.at(1).text(),
    href: row.find('a').attributes('href'),
    cardText: wrapper.text(),
  }
}

describe('LicenseInformation', () => {
  it('says an active subscription gets updates while subscribed, not until 2099', () => {
    const row = updatesRow(NO_END)

    expect(row.label).toBe('Software Updates learn more')
    expect(row.value).toBe('While subscribed')
    expect(row.href).toBe(LIFETIME_DOCS)
    expect(row.cardText).not.toMatch(/2098|2099/)
  })

  it('still shows the date when the updates have an end date', () => {
    const ends = new Date(2027, 0, 31, 12)
    const row = updatesRow(ends)

    expect(row.label).toBe('Software Updates Until learn more')
    expect(row.value).toBe(ends.toLocaleDateString())
    expect(row.href).toBe(LIFETIME_DOCS)
  })

  it('does not claim a subscription for a license that is no longer valid', () => {
    expect(updatesRow(NO_END, { isValidDateExpired: true }).value).not.toBe('While subscribed')
  })
})
