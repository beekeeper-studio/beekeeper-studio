---
title: How To Connect To ClickHouse
# meta:
#     title: How to connect to ClickHouse
description: Connecting to ClickHouse is super easy, even over an SSH tunnel or with TLS/SSL, on Windows, Mac, and Linux.
# summary: Connecting to ClickHouse is super easy, even over an SSH tunnel or with TLS/SSL, on Windows, Mac, and Linux.
icon: simple/clickhouse
---

# How To Connect To ClickHouse

!!! info "Requires a paid license"
    ClickHouse connections need a [paid license](../../support/how-to-upgrade.md) or the 14-day free trial. The free Community Edition shows an upgrade panel in place of the connection form.

Connecting to a ClickHouse database from Beekeeper Studio is straightforward. Simply select ClickHouse from the dropdown, and fill in the host, port, username, and password fields, then click Connect.

## ClickHouse Connection Details

To connect to a ClickHouse database, you'll need the following information:

- Host: The IP address or hostname of your ClickHouse server.
- Port: The default port is 8123, the port ClickHouse serves its HTTP interface on. Change it if your server uses a different port.
- Username: Your ClickHouse username, with default being the typical default.
- Password: Your ClickHouse password, if applicable.

## Testing Your ClickHouse Connection

Before saving your connection details, Beekeeper Studio allows you to test the connection:

1. Enter your connection details.
2. Click the Test Connection button.
3. If the test is successful, you’re ready to connect. Otherwise, check your details and try again.

## Saving Your ClickHouse Connection

Once your connection details have been verified, you can choose to save them by entering a name, checking the `Save Passwords` box if desired, and then clicking save.

![Saving connection form](../../assets/images/saving-connection.png)

## Advanced ClickHouse Settings (Optional)

### TLS/SSL

Beekeeper talks to ClickHouse over its HTTP interface, so turning on **Enable SSL** connects over HTTPS instead of HTTP. The port you enter is used as-is: ClickHouse listens on 8443 for HTTPS by default, while plain HTTP uses 8123.

Providing certificate files is optional. By default Beekeeper trusts the certificate the server presents, including a self-signed one, so most ClickHouse servers with TLS enabled work with no extra setup.

There are three ways to connect with SSL:

1. **Trust the server** (default) - turn on Enable SSL and leave the certificate fields empty. Beekeeper connects with `rejectUnauthorized: false`, so a self-signed certificate is accepted.
2. **One-way TLS** - add a **CA Cert** so the server certificate can be validated against that CA. Tick **Reject Unauthorized** if you want a certificate that fails validation to fail the connection; leave it unticked and Beekeeper keeps accepting the certificate.
3. **Mutual TLS (mTLS)** - add a **CA Cert**, a **Certificate** and a **Key File**. Beekeeper presents the client certificate to ClickHouse and validates the server against the CA.

!!! note
    The certificate fields only take effect once a **CA Cert** is provided. A Certificate or Key File on its own is ignored, and the connection falls back to trusting the server certificate.

The general SSL options, and how the `sslmode` flags from command line clients map to them, are covered in the [SSL section of the connection guide](connecting.md#ssl).

### SSH Tunnel

If you need to connect to your ClickHouse server via an SSH tunnel, expand the SSH Tunnel settings and fill in the SSH server details.
