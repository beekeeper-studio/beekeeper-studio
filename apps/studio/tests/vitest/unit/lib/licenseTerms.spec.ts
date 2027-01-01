import { describe, it, expect, vi, afterEach } from 'vitest'
import { isOpenEndedDate, licenseTerms, OPEN_ENDED_DATE } from '@/lib/license'
import { keysToStatus } from '@/common/appdb/models/LicenseKey'

const NOW = new Date('2026-12-31T12:00:00Z')
const LAST_MONTH = new Date('2026-11-30T12:00:00Z')
const NEXT_MONTH = new Date('2027-01-31T12:00:00Z')
const NEXT_YEAR = new Date('2027-12-31T12:00:00Z')

describe('isOpenEndedDate', () => {
  it('recognizes the license server\'s "no end date" placeholder', () => {
    // PersonalLicense.max_date, as the database default and as the API has sent it
    expect(isOpenEndedDate(new Date('2099-01-01T00:00:00.000Z'))).toBe(true)
    expect(isOpenEndedDate(new Date('2099-01-01T06:00:00.000Z'))).toBe(true)
    expect(isOpenEndedDate('2099-01-01T06:00:00.000Z')).toBe(true)
    expect(isOpenEndedDate(OPEN_ENDED_DATE)).toBe(true)
    expect(isOpenEndedDate(new Date(2999, 0, 1))).toBe(true)
  })

  it('leaves real dates alone', () => {
    expect(isOpenEndedDate(NEXT_MONTH)).toBe(false)
    expect(isOpenEndedDate(new Date('2031-06-01T00:00:00Z'))).toBe(false)
    expect(isOpenEndedDate(LAST_MONTH)).toBe(false)
    expect(isOpenEndedDate(null)).toBe(false)
    expect(isOpenEndedDate(undefined)).toBe(false)
  })
})

describe('licenseTerms', () => {
  it('a running subscription has no end date for updates or access', () => {
    const terms = licenseTerms({ validUntil: OPEN_ENDED_DATE, supportUntil: OPEN_ENDED_DATE }, NOW)
    expect(terms).toEqual({
      phase: 'subscribed',
      updatesEnd: null,
      accessEnd: null,
      keepsVersions: true,
      endsTogether: true,
    })
  })

  it('a subscription cancelled after a year ends with lifetime access', () => {
    const terms = licenseTerms({ validUntil: OPEN_ENDED_DATE, supportUntil: NEXT_MONTH }, NOW)
    expect(terms).toEqual({
      phase: 'ending',
      updatesEnd: NEXT_MONTH,
      accessEnd: null,
      keepsVersions: true,
      endsTogether: false,
    })
  })

  it('a subscription cancelled inside its first year ends with nothing', () => {
    const terms = licenseTerms({ validUntil: NEXT_MONTH, supportUntil: NEXT_MONTH }, NOW)
    expect(terms).toEqual({
      phase: 'ending',
      updatesEnd: NEXT_MONTH,
      accessEnd: NEXT_MONTH,
      keepsVersions: false,
      endsTogether: true,
    })
  })

  it('an ended subscription with lifetime access keeps its versions', () => {
    const terms = licenseTerms({ validUntil: OPEN_ENDED_DATE, supportUntil: LAST_MONTH }, NOW)
    expect(terms).toEqual({
      phase: 'lifetime',
      updatesEnd: LAST_MONTH,
      accessEnd: null,
      keepsVersions: true,
      endsTogether: false,
    })
  })

  it('lifetime access can carry an end date of its own', () => {
    const terms = licenseTerms({ validUntil: NEXT_YEAR, supportUntil: LAST_MONTH }, NOW)
    expect(terms).toEqual({
      phase: 'lifetime',
      updatesEnd: LAST_MONTH,
      accessEnd: NEXT_YEAR,
      keepsVersions: true,
      endsTogether: false,
    })
  })

  it('a subscription can end with access that has an end date of its own', () => {
    const terms = licenseTerms({ validUntil: NEXT_YEAR, supportUntil: NEXT_MONTH }, NOW)
    expect(terms).toEqual({
      phase: 'ending',
      updatesEnd: NEXT_MONTH,
      accessEnd: NEXT_YEAR,
      keepsVersions: true,
      endsTogether: false,
    })
  })

  it('an ended subscription without lifetime access is expired', () => {
    const terms = licenseTerms({ validUntil: LAST_MONTH, supportUntil: LAST_MONTH }, NOW)
    expect(terms).toEqual({
      phase: 'expired',
      updatesEnd: LAST_MONTH,
      accessEnd: LAST_MONTH,
      keepsVersions: false,
      endsTogether: true,
    })
  })

  describe('a license that stops before its updates would', () => {
    // only a license set up by hand has validUntil ahead of supportUntil

    it('is over on the earlier date, not running without an end', () => {
      const terms = licenseTerms({ validUntil: NEXT_MONTH, supportUntil: OPEN_ENDED_DATE }, NOW)
      expect(terms).toEqual({
        phase: 'ending',
        updatesEnd: NEXT_MONTH,
        accessEnd: NEXT_MONTH,
        keepsVersions: false,
        endsTogether: false,
      })
    })

    it('ends its updates with its access', () => {
      const terms = licenseTerms({ validUntil: NEXT_MONTH, supportUntil: NEXT_YEAR }, NOW)
      expect(terms.phase).toBe('ending')
      expect(terms.updatesEnd).toEqual(NEXT_MONTH)
      expect(terms.keepsVersions).toBe(false)
    })
  })

  it('a key that failed its check is expired, with dates that no longer match', () => {
    // LicenseModule's update sets validUntil to the time of the failed check
    // and leaves supportUntil as it was
    const open = licenseTerms({ validUntil: LAST_MONTH, supportUntil: OPEN_ENDED_DATE }, NOW)
    expect(open.phase).toBe('expired')
    expect(open.keepsVersions).toBe(false)
    expect(open.endsTogether).toBe(false)

    const lifetime = licenseTerms({ validUntil: LAST_MONTH, supportUntil: new Date('2026-03-10T00:00:00Z') }, NOW)
    expect(lifetime.phase).toBe('expired')
    expect(lifetime.endsTogether).toBe(false)
  })

  it('reads dates that arrive as strings', () => {
    const terms = licenseTerms(
      { validUntil: '2099-01-01T06:00:00.000Z', supportUntil: NEXT_MONTH.toISOString() } as any,
      NOW
    )
    expect(terms.phase).toBe('ending')
    expect(terms.updatesEnd).toEqual(NEXT_MONTH)
    expect(terms.keepsVersions).toBe(true)

    const together = licenseTerms(
      { validUntil: NEXT_MONTH.toISOString(), supportUntil: NEXT_MONTH.toISOString() } as any,
      NOW
    )
    expect(together.endsTogether).toBe(true)
  })

  describe('agrees with keysToStatus, which decides what the app unlocks', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    const dates: Record<string, Date> = {
      'last month': LAST_MONTH,
      'now': NOW,
      'next month': NEXT_MONTH,
      'next year': NEXT_YEAR,
      'no end date': OPEN_ENDED_DATE,
    }
    const cases = Object.keys(dates).flatMap((valid) =>
      Object.keys(dates).map((support) => [valid, support] as const)
    )

    it.each(cases)('valid until %s, updates until %s', (valid, support) => {
      vi.useFakeTimers({ now: NOW })
      const license = {
        licenseType: 'PersonalLicense',
        validUntil: dates[valid],
        supportUntil: dates[support],
        maxAllowedAppRelease: null,
      }
      const status = keysToStatus([license as any])
      const terms = licenseTerms(license)

      // paid features are locked in every version
      expect(terms.phase === 'expired').toBe(status.isValidDateExpired)
      // updates are over, and the versions released before then stay unlocked
      expect(terms.phase === 'lifetime').toBe(status.isLifetime)
      // everything else is a license that still gets updates
      expect(terms.phase === 'subscribed' || terms.phase === 'ending')
        .toBe(!status.isValidDateExpired && !status.isSupportDateExpired)
    })
  })
})
