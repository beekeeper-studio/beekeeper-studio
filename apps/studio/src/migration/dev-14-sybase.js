import _ from 'lodash'
import { SavedConnection } from '../common/appdb/models/saved_connection'

export default {
  name: 'dev-14-sybase',
  env: 'development',
  dbs: [
    {
      name: '[DEV] Docker Sybase ASE',
      connectionType: 'sybase',
      host: 'localhost',
      port: 5000,
      username: 'beekeeper',
      password: 'example1',
      defaultDatabase: 'sakila_ase'
    }
  ],

  async run() {
    const connections = this.dbs.map((db) => {
      const connection = new SavedConnection();
      _.merge(connection, db);
      return connection;
    });

    for (const conn of connections) {
      await conn.save();
    }
  }
}
