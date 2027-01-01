import { TransportLicenseKey } from "@/common/transport";
import { parseVersion, Version } from "@/common/version";
export interface BksVersion extends Version {
  channel: 'stable' | 'beta' | 'alpha'
  channelRelease?: number
}

export enum DevLicenseState {
  firstInstall,
  onTrial,
  trialExpired,
  activePaidLicense,
  expiredLifetimeCoversThisVersion,
  expiredLifetimeCoversEarlierVersion,
  trialNineDaysLeft,
  trialLastDay,
  subscriptionEndingWithLifetime,
  subscriptionEndingWithoutLifetime,
}

/**
 * The license server has no "never": a date with no end arrives as 1 January
 * 2099 (PersonalLicense.max_date in the cloud app). A running subscription
 * has it as supportUntil, and every license with lifetime access has it as
 * validUntil. Anything from 2098 on is that placeholder, not a date to show
 * anyone.
 */
const OPEN_ENDED_FROM = Date.UTC(2098, 0, 1)

/** A date for a license that has no end date, for dev states and tests. */
export const OPEN_ENDED_DATE = new Date(Date.UTC(2099, 0, 1))

export function isOpenEndedDate(date: Date | string | number | null | undefined): boolean {
  if (date === null || date === undefined) return false
  return new Date(date).getTime() >= OPEN_ENDED_FROM
}

/**
 * Where a paid license is in its life:
 * - subscribed: the subscription is running and has no end date
 * - ending: it has an end date that is still ahead (a cancelled subscription
 *   in its last paid period, an invoiced license's term, a license file)
 * - lifetime: it has ended, and versions released before then stay unlocked
 * - expired: it has ended, and nothing stays unlocked
 */
export type LicensePhase = 'subscribed' | 'ending' | 'lifetime' | 'expired'

export interface LicenseTerms {
  phase: LicensePhase
  /**
   * When software updates stop, or stopped. Null while there is no end date.
   * A license that stops altogether before its updates would (validUntil
   * ahead of supportUntil) is over on that earlier date.
   */
  updatesEnd: Date | null
  /** When paid features stop in every version. Null when they never do. */
  accessEnd: Date | null
  /**
   * Whether versions released before updatesEnd stay unlocked after it.
   * The server grants that for a year or more of subscription, by leaving
   * validUntil open or later than supportUntil.
   */
  keepsVersions: boolean
  /**
   * Whether the two dates are the same moment. For a license that ran out
   * with nothing kept they always are: the server ends both together. An
   * expired license whose dates differ did not run out. It is what a failed
   * license check leaves behind: LicenseModule's update stamps validUntil
   * with the time of the check and leaves supportUntil alone.
   */
  endsTogether: boolean
}

/**
 * Reads a paid license's dates the way keysToStatus does, and says what they
 * mean. Not for trial licenses, which are a fixed preview with one date.
 */
export function licenseTerms(
  license: Pick<TransportLicenseKey, 'validUntil' | 'supportUntil'>,
  now: Date = new Date()
): LicenseTerms {
  const validUntil = new Date(license.validUntil)
  const supportUntil = new Date(license.supportUntil)
  const accessEnd = isOpenEndedDate(validUntil) ? null : validUntil
  let updatesEnd = isOpenEndedDate(supportUntil) ? null : supportUntil
  if (accessEnd && (!updatesEnd || accessEnd < updatesEnd)) updatesEnd = accessEnd

  let phase: LicensePhase
  if (now > validUntil) {
    phase = 'expired'
  } else if (!updatesEnd) {
    phase = 'subscribed'
  } else if (now > updatesEnd) {
    phase = 'lifetime'
  } else {
    phase = 'ending'
  }

  return {
    phase,
    updatesEnd,
    accessEnd,
    keepsVersions: !accessEnd || (!!updatesEnd && accessEnd > updatesEnd),
    endsTogether: validUntil.getTime() === supportUntil.getTime(),
  }
}

export class LicenseStatus {
  edition: "community" | "ultimate"
  condition: string[]
  license?: TransportLicenseKey
  fromFile = false
  filePath?: string = undefined

  get isUltimate() {
    return this.edition === "ultimate";
  }

  get isCommunity() {
    return this.edition === "community";
  }

  get isTrial() {
    return this.license?.licenseType === "TrialLicense";
  }

  get isValidDateExpired() {
    return this.condition.includes("Expired valid date");
  }

  get isSupportDateExpired() {
    return this.condition.includes("Expired support date");
  }

  /**
   * A paid license whose subscription (support) period has ended, but which
   * still grants lifetime usage of app versions released within that period.
   */
  get isLifetime() {
    return this.isSupportDateExpired && !this.isValidDateExpired;
  }

  /**
   * Cloud Workspaces are a hosted service and require an active
   * subscription. Lifetime licenses only cover use of the app itself.
   */
  get canAccessCloudWorkspaces() {
    return this.isUltimate && !this.isLifetime;
  }

  get maxAllowedVersion() {
    return parseVersion(this.license?.maxAllowedAppRelease?.tagName?.slice(1) ?? '0.0.0');
  }
}
