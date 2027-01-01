import { LicenseKey } from "@/common/appdb/models/LicenseKey";
import platformInfo from "@/common/platform_info";
import { DevLicenseState, OPEN_ENDED_DATE } from "@/lib/license";

export interface IDevHandlers {
  "dev/switchLicenseState": ({ state, sId }: { state: DevLicenseState; sId: string; }) => Promise<void>;
}

export const DevHandlers: IDevHandlers = {
  "dev/switchLicenseState": async function ({ state }: { state: DevLicenseState; sId: string; }) {
    if (!platformInfo.isDevelopment) {
      throw new Error("Not allowed");
    }

    const yesterday = new Date(new Date().setDate(new Date().getDate() - 1));
    const daysFromNow = (days: number) => new Date(new Date().setDate(new Date().getDate() + days));
    const nextMonth = new Date(new Date().setMonth(new Date().getMonth() + 1));
    switch (state) {
      case DevLicenseState.firstInstall:
        await LicenseKey.clear();
        break;
      case DevLicenseState.onTrial:
        await LicenseKey.clear();
        await LicenseKey.createTrialLicense();
        break;
      case DevLicenseState.trialExpired: {
        await LicenseKey.clear();
        await LicenseKey.createTrialLicense(yesterday, yesterday);
        break;
      }
      // The paid states mirror what the license server sends: a date with no
      // end is OPEN_ENDED_DATE (see isOpenEndedDate), never a real one.
      case DevLicenseState.activePaidLicense: {
        await LicenseKey.clear();
        const license = new LicenseKey();
        license.email = "fake_email";
        license.key = "fake_key";
        license.validUntil = OPEN_ENDED_DATE;
        license.supportUntil = OPEN_ENDED_DATE;
        license.licenseType = "PersonalLicense";
        await license.save();
        break;
      }
      case DevLicenseState.subscriptionEndingWithLifetime: {
        // Cancelled after a year or more: updates stop at the end of the
        // paid period, lifetime access follows.
        await LicenseKey.clear();
        const license = new LicenseKey();
        license.email = "fake_email";
        license.key = "fake_key";
        license.validUntil = OPEN_ENDED_DATE;
        license.supportUntil = nextMonth;
        license.licenseType = "PersonalLicense";
        await license.save();
        break;
      }
      case DevLicenseState.subscriptionEndingWithoutLifetime: {
        // Cancelled inside the first year: everything stops with the period.
        await LicenseKey.clear();
        const license = new LicenseKey();
        license.email = "fake_email";
        license.key = "fake_key";
        license.validUntil = nextMonth;
        license.supportUntil = nextMonth;
        license.licenseType = "PersonalLicense";
        await license.save();
        break;
      }
      case DevLicenseState.expiredLifetimeCoversThisVersion: {
        await LicenseKey.clear();
        const license = new LicenseKey();
        license.email = "fake_email";
        license.key = "fake_key";
        license.validUntil = OPEN_ENDED_DATE;
        license.supportUntil = yesterday;
        license.licenseType = "PersonalLicense";
        license.maxAllowedAppRelease = {
          tagName: `v${platformInfo.appVersion}`,
        };
        await license.save();
        break;
      }
      case DevLicenseState.expiredLifetimeCoversEarlierVersion: {
        await LicenseKey.clear();
        const license = new LicenseKey();
        license.email = "fake_email";
        license.key = "fake_key";
        license.validUntil = OPEN_ENDED_DATE;
        license.supportUntil = yesterday;
        license.licenseType = "PersonalLicense";

        const tagName = 'v0.0.1'
        license.maxAllowedAppRelease = { tagName };
        await license.save();
        break;
      }
      case DevLicenseState.trialNineDaysLeft:
        await LicenseKey.clear();
        await LicenseKey.createTrialLicense(daysFromNow(9), daysFromNow(9));
        break;
      case DevLicenseState.trialLastDay:
        await LicenseKey.clear();
        await LicenseKey.createTrialLicense(daysFromNow(1), daysFromNow(1));
        break;
      default:
        console.warn("Unknown license state");
    }
  },
};
