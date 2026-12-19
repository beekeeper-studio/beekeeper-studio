import { ValueTransformer } from 'typeorm';
import Encryptor, { SimpleEncryptor } from 'simple-encryptor'
import { AzureAuthOptions } from '../models/saved_connection';
import { HanaOptions, SnowflakeOptions, SurrealDBOptions } from '@/lib/db/types';
import _ from 'lodash'
import rawLog from '@bksLogger'

const log = rawLog.scope("Transformers")


export class EncryptTransformer implements ValueTransformer {
  private encryptor: SimpleEncryptor

  constructor(key: string) {
    this.encryptor = Encryptor(key)
  }

  to(entityValue: Nullable<string>): Nullable<string> {
    if( !entityValue ) return null
    return this.encryptor.encrypt(entityValue)
  }
  from(databaseValue: Nullable<string>): Nullable<string> {
    if (!databaseValue) return null
    return this.encryptor.decrypt(databaseValue)
  }
}

export class SurrealDbEncryptTransformer implements ValueTransformer {
  private encryptor: SimpleEncryptor;

  constructor(key: string) {
    this.encryptor = Encryptor(key);
  }

  to(value: SurrealDBOptions): SurrealDBOptions {
    const newVal = _.cloneDeep(value)
    if (newVal?.token) {
      newVal.token = this.encryptor.encrypt(value.token);
    }

    return newVal;
  }

  from(value: SurrealDBOptions): SurrealDBOptions {
    if (value?.token) {
      value.token = this.encryptor.decrypt(value.token);
    }

    return value;
  }

}

export class SnowflakeOptionsTransformer implements ValueTransformer {
  // add encryption for certain options if needed
  to(value: SnowflakeOptions): SnowflakeOptions {
    // doesn't make sense to save this as it changes every 30 seconds in authenticator
    const newVal = _.cloneDeep(value);
    delete newVal.passcode;
    return newVal;
  }

  from(value: SnowflakeOptions): SnowflakeOptions {
    return value;
  }
}

export class AzureCredsEncryptTransformer implements ValueTransformer {
  private encryptor: SimpleEncryptor;

  constructor(key: string) {
    this.encryptor = Encryptor(key);
  }

  to(value: AzureAuthOptions): AzureAuthOptions {
    const newVal = _.cloneDeep(value);
    if (newVal?.tenantId) {
      newVal.tenantId = this.encryptor.encrypt(newVal.tenantId);
    }

    if (newVal?.clientSecret) {
      newVal.clientSecret = this.encryptor.encrypt(newVal.clientSecret);
    }

    return newVal;
  }

  from(value: AzureAuthOptions): AzureAuthOptions {
    if (value?.tenantId) {
      value.tenantId = this.encryptor.decrypt(value.tenantId);
    }

    if (value?.clientSecret) {
      value.clientSecret = this.encryptor.decrypt(value.clientSecret);
    }
    return value;
  }
}

export class HanaOptionsEncryptTransformer implements ValueTransformer {
  private encryptor: SimpleEncryptor;

  constructor(key: string) {
    this.encryptor = Encryptor(key);
  }

  to(value: HanaOptions): HanaOptions {
    if (!value) return value;
    const newVal = _.cloneDeep(value);
    if (newVal.token) {
      newVal.token = this.encryptor.encrypt(newVal.token);
    }
    if (newVal.assertion) {
      newVal.assertion = this.encryptor.encrypt(newVal.assertion);
    }
    if (newVal.x509Cert) {
      newVal.x509Cert = this.encryptor.encrypt(newVal.x509Cert);
    }
    if (newVal.x509KeyPassword) {
      newVal.x509KeyPassword = this.encryptor.encrypt(newVal.x509KeyPassword);
    }
    return newVal;
  }

  from(value: HanaOptions): HanaOptions {
    if (!value) return value;
    if (value.token) {
      value.token = this.encryptor.decrypt(value.token);
    }
    if (value.assertion) {
      value.assertion = this.encryptor.decrypt(value.assertion);
    }
    if (value.x509Cert) {
      value.x509Cert = this.encryptor.decrypt(value.x509Cert);
    }
    if (value.x509KeyPassword) {
      value.x509KeyPassword = this.encryptor.decrypt(value.x509KeyPassword);
    }
    return value;
  }
}
