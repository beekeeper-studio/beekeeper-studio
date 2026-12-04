#!/bin/bash
# Dev SAP ASE 16.0 (blieusong/ase-server): starts the server, waits for
# logins, loads init.sql on first boot, then marks the container ready
# (/tmp/ase-ready, used by the compose healthcheck).
# (no `set -u`: SYBASE.sh references unset variables)

. /opt/sap/SYBASE.sh

SERVER=DB_TEST
SA_PASSWORD=sybase

shutdown() {
  /home/sybase/bin/ase_stop.sh "$SERVER"
  exit 0
}
trap shutdown SIGTERM SIGINT

# First boot: unpack the pre-built master/sybsystemprocs devices.
if [ ! -f /data/master.dat ]; then
  (cd / && tar -xzf /tmp/data.tar.gz --no-same-owner) || { echo "failed to unpack devices"; exit 1; }
fi

/home/sybase/bin/ase_start.sh "$SERVER" || exit 1

for i in $(seq 1 120); do
  if printf 'select 1\ngo\n' | isql -Usa -P"$SA_PASSWORD" -S"$SERVER" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

# Load the sample data once per volume
if [ ! -f /data/.sample-loaded ]; then
  isql -Usa -P"$SA_PASSWORD" -S"$SERVER" -i /docker_init/init.sql -w 200 || exit 1
  touch /data/.sample-loaded
fi
touch /tmp/ase-ready
echo "ASE ready"

tail -f "$SYBASE/$SYBASE_ASE/install/$SERVER.log" &
wait $!
