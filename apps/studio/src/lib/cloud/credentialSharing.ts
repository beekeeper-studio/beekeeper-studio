import _ from "lodash";
import { ICloudSavedConnection } from "@/common/interfaces/IConnection";

// this is just a clone of what we do in the cloud for cred splitting
export type CredentialCategoryKey =
  'shareUser' | 'sharePassword' | 'shareSshCreds' | 'shareSslConfig' | 'shareCloudTokens'

export interface CredentialCategory {
  key: CredentialCategoryKey
  label: string
  fields: (keyof ICloudSavedConnection)[]
}

export const CREDENTIAL_CATEGORIES: CredentialCategory[] = [
  { key: 'shareUser', label: 'Username', fields: ['username'] },
  { key: 'sharePassword', label: 'Password', fields: ['password', 'url'] },
  {
    key: 'shareSshCreds',
    label: 'SSH credentials',
    fields: [
      'sshUsername', 'sshKeyfile', 'sshKeyfilePassword', 'sshPassword', 'sshMode',
      'sshBastionUsername', 'sshBastionKeyfile', 'sshBastionKeyfilePassword',
      'sshBastionPassword', 'sshBastionMode',
    ],
  },
  { key: 'shareSslConfig', label: 'SSL files', fields: ['sslCaFile', 'sslCertFile', 'sslKeyFile'] },
  {
    key: 'shareCloudTokens',
    label: 'Cloud tokens',
    fields: [
      'iamAuthOptions', 'azureAuthOptions', 'snowflakeOptions',
      'libsqlOptions', 'surrealDbOptions', 'bigQueryOptions',
    ],
  },
]

type SharingConfig = Partial<ICloudSavedConnection>

export function isPersonal(config: SharingConfig, key: CredentialCategoryKey): boolean {
  return config[key] === false
}

export function personalCategories(config: SharingConfig): CredentialCategory[] {
  return CREDENTIAL_CATEGORIES.filter((c) => isPersonal(config, c.key))
}

export function isCredentialLocked(config: SharingConfig, key: CredentialCategoryKey): boolean {
  if (!config.id) return false
  if (isPersonal(config, key)) return false
  return !config.canManage
}

export function personalCredentialPayload(config: SharingConfig): SharingConfig {
  const fields = personalCategories(config).flatMap((c) => c.fields)
  return _.pick(config, fields)
}
