import { OfflineLicense } from "@/backend/lib/OfflineLicense";
import { ConnectionState } from "@/common/appdb/Connection";
import { LicenseKey } from "@/common/appdb/models/LicenseKey";
import { TransportLicenseKey } from "@/common/transport";
import { LicenseStatus } from "@/lib/license";
import { InstallationId } from "@/common/appdb/models/installation_id";

export interface ILicenseHandlers {
  "license/createTrialLicense": () => Promise<void>;
  "license/startTrialIfNeverStarted": () => Promise<boolean>;
  "license/getStatus": () => Promise<LicenseStatus>;
  "license/get": () => Promise<TransportLicenseKey[]>;
  "license/remove": (({ id }: { id: number }) => Promise<void>);
  "license/wipe": () => Promise<void>;
  "license/getInstallationId": () => Promise<string>;
}

export const LicenseHandlers: ILicenseHandlers = {
  "license/createTrialLicense": async function () {
    await LicenseKey.createTrialLicense();
  },
  "license/startTrialIfNeverStarted": async function () {
    // A license file overrides everything, so there's nothing to trial.
    // (load() always returns an object; only a readable file gives a key.)
    if (OfflineLicense.load()?.toLicenseKey()) return false
    return await LicenseKey.startTrialIfNeverStarted();
  },
  "license/remove": async function({ id }){
    const key = await LicenseKey.findOneBy({ id })
    if (key) {
      await key.remove()
    }
  },
  "license/getStatus": async function () {
    // If someone has a file-based license, that takes
    // priority over ALL other licenses
    const offline = OfflineLicense.load()
    let status = null
    if (offline && offline.isValid) {
      status = offline.toLicenseStatus()
    } else {
      status = await LicenseKey.getLicenseStatus();
    }
    return {
      ...status,
      isUltimate: status.isUltimate,
      isCommunity: status.isCommunity,
      isTrial: status.isTrial,
      isValidDateExpired: status.isValidDateExpired,
      isSupportDateExpired: status.isSupportDateExpired,
      isLifetime: status.isLifetime,
      canAccessCloudWorkspaces: status.canAccessCloudWorkspaces,
      maxAllowedVersion: status.maxAllowedVersion,
    };
  },
  "license/get": async function () {
    const offline = OfflineLicense.load()
    if (offline) {
      const licenseKey = offline.toLicenseKey();
      if (licenseKey) return [licenseKey];
    }
    return await LicenseKey.find();
  },
  "license/wipe": async function() {
    await LicenseKey.wipe();
  },
  "license/getInstallationId": async function() {
    // Make sure we return a string, not null
    const id = await InstallationId.get();
    return id || "";
  }
};
