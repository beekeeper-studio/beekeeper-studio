import { IGroupedUserSettings } from '@/common/appdb/models/user_setting'
import { IConnection } from '@/common/interfaces/IConnection'
import { IDbConnectionPublicServer } from '@/lib/db/serverTypes'
import { IDbConnectionServerConfig, IDbConnectionServerSSHConfig } from '@/lib/db/types'
import { createServer } from './db/server'
import { findClient } from '@/lib/db/clients'
import { readSshConfig } from '@/lib/ssh/sshConfigReader'
import fs from 'fs'

// In Automatic mode ssh tries each IdentityFile and skips missing ones; surface
// that so the user knows a configured key was not used. Only relevant when the
// keys are actually consumed (agent mode).
function missingIdentityFileWarnings(identityFiles?: string[]): string[] {
  return (identityFiles || [])
    .filter((p) => !fs.existsSync(p))
    .map((p) => `IdentityFile not found and skipped: ${p}`)
}

export default {
  convertConfig(config: IConnection, osUsername: string, settings: IGroupedUserSettings): IDbConnectionServerConfig {
    const sqliteExtension = settings?.sqliteExtensionFile?.value || undefined
    const ssh: IDbConnectionServerSSHConfig | null = config.sshEnabled ? {
      host: config.sshHost ? config.sshHost.trim() : null,
      port: config.sshPort,
      user: config.sshUsername ? config.sshUsername.trim() : null,
      password: config.sshMode === 'userpass' ? config.sshPassword : null,
      privateKey: config.sshMode === 'keyfile' ? config.sshKeyfile : null,
      passphrase: config.sshMode === 'keyfile' ? config.sshKeyfilePassword : null,
      bastionHost: config.sshBastionHost ? config.sshBastionHost.trim() : null,
      bastionPort: config.sshBastionHostPort,
      bastionUser: config.sshBastionUsername ? config.sshBastionUsername.trim() : null,
      bastionPassword: config.sshBastionMode === 'userpass' ? config.sshBastionPassword : null,
      bastionPrivateKey: config.sshBastionMode === 'keyfile' ? config.sshBastionKeyfile : null,
      bastionPassphrase: config.sshBastionMode === 'keyfile' ? config.sshBastionKeyfilePassword : null,
      bastionMode: config.sshBastionMode,
      useAgent: config.sshMode == 'agent',
      keepaliveInterval: config.sshKeepaliveInterval,
    } : null

    // Non-fatal ~/.ssh/config issues to surface to the user (invalid/untrusted
    // config, missing IdentityFile). Deduped and attached to the result.
    const sshConfigWarnings: string[] = []

    // Resolve aliases via ~/.ssh/config for all modes: HostName, Port, and
    // User are filled in when the user typed an alias and left fields blank.
    // The chosen authentication mode is never overridden — only Automatic
    // mode pulls credentials from ~/.ssh/config (IdentityFile / IdentitiesOnly).
    if (ssh && config.sshHost) {
      const fileConfig = readSshConfig(
        config.sshHost.trim(),
        undefined,
        config.sshUsername ? config.sshUsername.trim() : undefined
      )
      if (fileConfig.warnings) {
        sshConfigWarnings.push(...fileConfig.warnings.map((w) => w.message))
      }
      if (config.sshMode === 'agent') {
        sshConfigWarnings.push(...missingIdentityFileWarnings(fileConfig.identityFiles))
      }
      if (fileConfig.host) {
        ssh.host = fileConfig.host
      }
      if (fileConfig.port && !ssh.port) {
        ssh.port = fileConfig.port
      }
      if (fileConfig.user && !ssh.user) {
        ssh.user = fileConfig.user
      }
      if (config.sshMode === 'agent') {
        if (fileConfig.identityFile && !ssh.privateKey) {
          ssh.privateKey = fileConfig.identityFile
        }
        ssh.identityFiles = fileConfig.identityFiles
        ssh.identitiesOnly = fileConfig.identitiesOnly === true
      }
    }

    if (ssh && config.sshBastionHost) {
      const fileConfig = readSshConfig(
        config.sshBastionHost.trim(),
        undefined,
        config.sshBastionUsername ? config.sshBastionUsername.trim() : undefined
      )
      if (fileConfig.warnings) {
        sshConfigWarnings.push(...fileConfig.warnings.map((w) => w.message))
      }
      if (config.sshBastionMode === 'agent') {
        sshConfigWarnings.push(...missingIdentityFileWarnings(fileConfig.identityFiles))
      }
      if (fileConfig.host) {
        ssh.bastionHost = fileConfig.host
      }
      if (fileConfig.port && !ssh.bastionPort) {
        ssh.bastionPort = fileConfig.port
      }
      if (fileConfig.user && !ssh.bastionUser) {
        ssh.bastionUser = fileConfig.user
      }
      if (config.sshBastionMode === 'agent') {
        if (fileConfig.identityFile && !ssh.bastionPrivateKey) {
          ssh.bastionPrivateKey = fileConfig.identityFile
        }
        ssh.bastionIdentityFiles = fileConfig.identityFiles
        ssh.bastionIdentitiesOnly = fileConfig.identitiesOnly === true
      }
    }

    return {
      // @ts-ignore
      client: config.connectionType ?? config._connectionType,
      host: config.host ? config.host.trim() : null,
      port: config.port,
      // for mongo
      url: config.url,
      serviceName: config.serviceName || null,
      domain: config.domain || null,
      socketPath: config.socketPath,
      // A connection can keep the flag from a database that has a socket mode.
      // A database without one connects by host and port.
      socketPathEnabled: !!config.socketPathEnabled && !!findClient(config.connectionType ?? config._connectionType)?.supportsSocketPath,
      user: config.username ? config.username.trim() : null,
      osUser: osUsername,
      password: config.password,
      ssh: ssh,
      ssl: config.ssl,
      sslCaFile: config.sslCaFile,
      sslCertFile: config.sslCertFile,
      sslKeyFile: config.sslKeyFile,
      sslRejectUnauthorized: config.sslRejectUnauthorized,
      trustServerCertificate: config.trustServerCertificate,
      windowsAuthEnabled: config.windowsAuthEnabled,
      sqlServerOptions: config.sqlServerOptions,
      instantClientLocation: settings?.oracleInstantClient?.stringValue || undefined,
      oracleConfigLocation: settings?.oracleConfigLocation?.stringValue || undefined,
      options: config.options,
      redshiftOptions: config.redshiftOptions,
      iamAuthOptions: config.iamAuthOptions,
      readOnlyMode: config.readOnlyMode,
      cassandraOptions: config.cassandraOptions,
      bigQueryOptions: config.bigQueryOptions,
      azureAuthOptions: config.azureAuthOptions,
      authId: config.authId,
      libsqlOptions: config.libsqlOptions,
      sqlAnywhereOptions: config.sqlAnywhereOptions,
      surrealDbOptions: config.surrealDbOptions,
      snowflakeOptions: config.snowflakeOptions,
      dynamoDbOptions: config.dynamoDbOptions,
      runtimeExtensions: sqliteExtension ? sqliteExtension as string[] : [],
      sshConfigWarnings: sshConfigWarnings.length ? Array.from(new Set(sshConfigWarnings)) : undefined,
    }
  },

  for(config: IConnection, osUsername: string, settings: IGroupedUserSettings): IDbConnectionPublicServer {
    const convertedConfig = this.convertConfig(config, osUsername, settings)
    const server = createServer(convertedConfig)
    return server
  }
}
