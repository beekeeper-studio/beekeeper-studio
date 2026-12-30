---
title: SAP HANA
summary: "Connect to SAP HANA Cloud or SAP HANA Platform using Beekeeper Studio"
description: Connect to SAP HANA Cloud and SAP HANA 2.0 on-premise instances with Beekeeper Studio.
icon: simple/sap
---

# How to Connect to SAP HANA

Beekeeper Studio connects to SAP HANA Cloud and SAP HANA 2.0 (Single-Container and Multi-Tenant Database Containers) using the open-source pure-JavaScript `hdb` driver. No separate SAP client installation is required.

Select **SAP HANA** in the New Connection dialog, fill in your server details, and click **Connect**.

## Connection Details

- **Host**: Hostname or IP address of the SAP HANA server (for SAP HANA Cloud, use `<instance-id>.hana.<region>.hanacloud.ondemand.com`).
- **Port**:
  - **SAP HANA Cloud**: `443` (TLS is enabled automatically).
  - **On-premise SystemDB / MDC routing**: `3<instance>13` (for example, `30013` for instance `00`).
  - **On-premise direct tenant SQL port**: `3<instance>15` or `3<instance>41`.
- **Tenant Database** (optional): Target tenant name when connecting through an on-premise SystemDB port (`3<instance>13`). Leave blank for SAP HANA Cloud or when connecting directly to a tenant SQL port.
- **Schema Filter** (optional): Comma-separated list of schemas to display in the sidebar. Filtering to specific schemas keeps sidebar loading fast on large SAP S/4HANA databases.

## Authentication Methods

Beekeeper Studio supports four SAP HANA authentication methods:

- **Username / Password**: Standard database credentials (SCRAM-SHA-256, SCRAM-PBKDF2-SHA-256, or LDAP).
- **JWT Token**: Single-use JWT issued by a configured SAP HANA JWT identity provider.
- **SAML Assertion**: XML SAML assertion issued by a configured SAML identity provider.
- **X.509 Certificate**: PEM bundle containing the client X.509 certificate, chain, and private key, with an optional key passphrase.

## TLS / SSL

Enable **SSL** to encrypt connections with TLS. SAP HANA Cloud connections on port `443` always use TLS and validate against the default root certificate store. For on-premise systems, enabling **SSL** without certificate files trusts self-signed server certificates by default; supply a CA certificate file to enforce certificate validation.

## Advanced Options

- **Enable LZ4 network compression**: Negotiates LZ4 wire compression for faster result transfers when supported by the server.
- **Include internal system schemas**: Displays `SYS` and `_SYS_*` internal schemas in the sidebar.
- **Disable CESU-8 encoding**: Switches string decoding to plain UTF-8 for Basic Multilingual Plane data only. Keep disabled if tables contain emojis or supplementary Unicode characters.

## Connection URLs

Beekeeper Studio imports `hana://`, `hanas://`, `hdbsql://`, and `hdbsqls://` URLs:

```text
hanas://DBUSER:password@example.hana.eu10.hanacloud.ondemand.com:443
hana://DBUSER:password@hana-host.internal:30013/TENANT01
```
