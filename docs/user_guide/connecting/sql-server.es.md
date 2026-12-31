---
title: SQL Server
summary: "Conectate a Microsoft SQL Server, incluida la autenticacion integrada de Windows / Kerberos."
description: "Beekeeper Studio se conecta a SQL Server con inicios de sesion SQL, autenticacion de Azure y autenticacion integrada de Windows / Kerberos (SSPI). Esta guia cubre los requisitos previos para la autenticacion integrada sin contrasena en Windows, Linux y macOS."
icon: material/database
---

# Como conectarse a SQL Server

Beekeeper Studio admite varias formas de autenticarse en Microsoft SQL Server.
Elige la que coincida con la configuracion de tu servidor:

### Inicio de sesion SQL { #sql-login }

Un **nombre de usuario y contrasena** administrados por el propio SQL Server. Es la opcion predeterminada y
funciona en todas partes **sin configuracion adicional** — sin paquetes del sistema, sin ticket de Kerberos.
Eligela si tu DBA te dio un inicio de sesion de SQL Server, o para instancias locales/de desarrollo
que usan `sa`.

### Dominio (NTLM) { #domain-ntlm }

Escribe un **nombre de usuario, contrasena y Dominio** en el formulario de conexion. Esto realiza
la autenticacion **NTLM** basada en contrasena contra una cuenta de dominio de Windows. Es
distinta de la autenticacion integrada: igualmente proporcionas credenciales y no necesita
ninguno de los requisitos previos del sistema que se describen abajo.

### Kerberos / Windows (via ODBC) { #kerberos-windows-via-odbc }

Autenticacion **sin contrasena** usando la identidad del usuario del sistema operativo con sesion iniciada
(SSPI). Los campos de usuario y contrasena se ocultan — la conexion usa tu
sesion actual del sistema operativo. Este modo es el unico que requiere los
[requisitos del sistema](#prerequisites-for-integrated-authentication) descritos abajo.

### Azure Active Directory / Entra ID { #azure-active-directory-entra-id }

Inicia sesion con una identidad de Azure / Entra ID (navegador interactivo, Azure CLI, service
principal y mas). Esto se configura por separado — consulta
[Azure / Entra ID](azure-entraid.md) — y **no** necesita los requisitos previos de
la autenticacion integrada.

!!! info "Funcionalidad Enterprise"
    La autenticacion integrada de Windows / Kerberos forma parte del conjunto de funciones de pago
    Enterprise Authentication. El Inicio de sesion SQL y Dominio (NTLM) estan disponibles en todas
    las ediciones.

## Host, instancia y puerto

El campo **Host** acepta las mismas formas que SSMS. Los espacios alrededor se recortan,
asi que un valor pegado con un espacio suelto sigue funcionando.

| Host | Se conecta a |
| --- | --- |
| `db.example.com` | La instancia predeterminada, en el puerto del campo **Port**. |
| `localhost` | La instancia predeterminada en esta maquina. |
| `.` | Atajo para `localhost`. |
| `(local)` | Atajo para `localhost`. |
| `db.example.com\SQLEXPRESS` | La instancia con nombre `SQLEXPRESS`. |

### Instancias con nombre y SQL Server Browser { #named-instances-and-the-sql-server-browser }

Una instancia con nombre normalmente escucha en un **puerto dinamico**, asi que su puerto debe buscarse
en el servicio **SQL Server Browser** por **UDP 1434**. Deja **Port** en el valor predeterminado
`1433` y esa busqueda ocurre automaticamente.

El servicio browser a menudo esta detenido, o UDP 1434 esta bloqueado por un firewall, y la
busqueda falla por timeout. O bien:

- Inicia el servicio SQL Server Browser y permite **UDP 1434** a traves del firewall, o
- Asigna a la instancia un **puerto TCP estatico** en SQL Server Configuration Manager e ingresa
  ese puerto en el campo **Port**. Cualquier puerto distinto de `1433` se conecta directamente y omite
  la busqueda del browser por completo.

Para leer el puerto en el que escucha actualmente una instancia, ejecuta esto desde cualquier herramienta ya
conectada a ella:

```sql
SELECT local_tcp_port FROM sys.dm_exec_connections WHERE session_id = @@SPID;
```

## Certificados { #certificates }

Todo SQL Server estandar presenta un **certificado autofirmado**, y el driver valida
los certificados de forma predeterminada. Por eso las conexiones nuevas tienen **Trust Server Certificate**
habilitado, asi que una instalacion predeterminada se conecta sin configuracion adicional.

Desmarca la casilla para validar el certificado contra el almacen de confianza del
sistema operativo. El servidor entonces necesita un certificado emitido por una autoridad certificadora en la que la maquina
ya confie — uno autofirmado sera rechazado.

!!! note "Autenticacion integrada"
    **Kerberos / Windows (via ODBC)** ignora esta casilla. El manejo del certificado para
    ese modo es la opcion **Encryption** en [Opciones ODBC](#odbc-options).

## Kerberos vs NTLM

"Autenticacion integrada" (SSPI) es un termino general que abarca dos protocolos. La misma
conexion — sin usuario, sin contrasena — negocia uno de ellos:

- **Kerberos**: se usa cuando el host esta unido al dominio, un **SPN** coincidente esta registrado
  para el SQL Server y un Key Distribution Center (KDC / controlador de dominio) esta
  accesible. Normalmente esto requiere conectarse por **nombre de host o FQDN** (no `localhost`
  o una IP).
- **NTLM**: el respaldo que se usa para maquinas independientes/grupo de trabajo, conexiones a `localhost`,
  o cuando no se cumplen los requisitos previos de Kerberos.

Beekeeper Studio usa la misma ruta de codigo para ambos; el entorno del host determina
que protocolo se negocia.

## Requisitos previos para la autenticacion integrada { #prerequisites-for-integrated-authentication }

!!! warning "Solo aplican al modo Kerberos / Windows (via ODBC)"
    El Inicio de sesion SQL, Dominio (NTLM) y Azure / Entra ID no necesitan **ninguno** de los paquetes
    de abajo. Solo el modo **Kerberos / Windows (via ODBC)** sin contrasena depende de un
    driver ODBC del sistema y un cliente de Kerberos.

### Windows

Normalmente no se requiere nada extra. Windows incluye un driver ODBC y soporte de SSPI, asi que
seleccionar **Kerberos / Windows (via ODBC)** y conectarse por nombre de host/FQDN funciona
sin mas en una maquina unida al dominio.

Si las conexiones fallan, instala el ultimo
[Microsoft ODBC Driver 18 for SQL Server](https://learn.microsoft.com/en-us/sql/connect/odbc/download-odbc-driver-for-sql-server).

En un PC con Windows on ARM que ejecuta la version ARM64 de Beekeeper Studio, instala la
compilacion **ARM64** de ODBC Driver 18. ODBC Driver 17 no tiene compilacion ARM64.

### Linux

La autenticacion integrada en Linux requiere los siguientes paquetes del host — **no** estan
incluidos en Beekeeper Studio porque se registran en todo el sistema y dependen de
las bibliotecas de tu distribucion:

1. **unixODBC** — el administrador de drivers ODBC.
2. **Microsoft ODBC Driver 18 for SQL Server** (`msodbcsql18`). Sigue la
   [guia de instalacion](https://learn.microsoft.com/en-us/sql/connect/odbc/linux-mac/installing-the-microsoft-odbc-driver-for-sql-server) de Microsoft.
3. **Cliente de Kerberos** (`krb5-user` en Debian/Ubuntu, `krb5-workstation` en
   RHEL/Fedora) con un `/etc/krb5.conf` valido que apunte a tu realm/KDC.

```bash
# Debian / Ubuntu
sudo apt-get install unixodbc krb5-user

# RHEL / Fedora
sudo dnf install unixODBC krb5-workstation
```

Luego obten un ticket de Kerberos para tu usuario de dominio antes de conectarte:

```bash
kinit user@YOUR.REALM
klist   # confirma que existe un ticket valido
```

!!! note "Sincronizacion de reloj"
    Kerberos rechaza los tickets cuando los relojes del cliente y del KDC difieren en mas de unos
    minutos. Manten la hora de la maquina sincronizada (por ejemplo con `chrony` o `ntpd`).

### macOS

El soporte de macOS es de mejor esfuerzo. Instala **unixODBC** y el **Microsoft ODBC Driver 18**
(ambos disponibles via [Homebrew](https://brew.sh) segun la
[guia de macOS](https://learn.microsoft.com/en-us/sql/connect/odbc/linux-mac/install-microsoft-odbc-driver-sql-server-macos) de Microsoft),
y obten un ticket de Kerberos con `kinit` igual que en Linux.

## Conectarse

1. Agrega una nueva conexion de SQL Server.
2. Establece **Authentication** en **Kerberos / Windows (via ODBC)**. Los campos de usuario y
   contrasena se ocultan — la autenticacion usa tu identidad actual del sistema operativo.
3. Escribe el **nombre de host o FQDN** del servidor (usa el nombre completamente calificado para que Kerberos pueda
   coincidir el SPN) y el puerto.
4. Conectate.

### Opciones ODBC { #odbc-options }

La seccion **ODBC Options** expone las configuraciones especificas de la autenticacion integrada:

- **Encryption** — como cifra la conexion el driver ODBC:
    - **Off** — sin cifrado (el inicio de sesion aun se cifra, pero el trafico de consultas no).
    - **On (trust server certificate)** — cifra toda la conexion y confia en el
      certificado del servidor sin validarlo. Funciona con certificados autofirmados.
    - **Strict (validate certificate)** — TLS 1.2+/TDS 8.0; valida el certificado
      del servidor. Requiere **SQL Server 2022 o mas reciente**. Si el certificado es autofirmado
      o emitido por una CA en la que tu SO no confia, establece **Server Certificate** en una copia del
      certificado del servidor (PEM/DER/CER) para fijarlo.
- **Server Certificate** — (solo Strict) un archivo de certificado para fijar el servidor,
  en lugar de la validacion del almacen de confianza del SO.
- **Service Principal Name (SPN)** — sobrescribe el SPN de Kerberos cuando el
  `MSSQLSvc/<host>:<port>` derivado automaticamente es incorrecto (por ejemplo un CNAME, balanceador de carga o puerto no estandar).

## Solucion de problemas

- **"The server presented a self-signed certificate"** — el certificado del servidor no esta
  firmado por una CA en la que confie esta maquina. Habilita **Trust Server Certificate** o instala un
  certificado de confianza en el servidor. Consulta [Certificados](#certificates).
- **"No response from the SQL Server Browser service ... (UDP 1434)"** — el nombre de la instancia
  no se pudo resolver a un puerto. Consulta
  [Instancias con nombre y SQL Server Browser](#named-instances-and-the-sql-server-browser).
- **"Integrated authentication requires ... ODBC Driver 18 for SQL Server"** — el driver ODBC
  (y unixODBC en Linux/macOS) no esta instalado. Consulta los requisitos previos de arriba.
- **La conexion se agota durante el inicio de sesion** — TCP llego al servidor pero el
  handshake SSPI/Kerberos no se completo. Revisa el **registro de SPN** del SQL Server
  y que el cliente pueda alcanzar un controlador de dominio. Confirma que tienes un ticket valido
  con `klist`.
- **Verifica que protocolo se negozo** — una vez conectado, ejecuta:

    ```sql
    SELECT auth_scheme FROM sys.dm_exec_connections WHERE session_id = @@SPID;
    ```

    `KERBEROS` confirma Kerberos; `NTLM` significa que se uso el respaldo (comunmente porque te
    conectaste por `localhost`/IP o no existe un SPN coincidente).
- **Confirma el principal autenticado**:

    ```sql
    SELECT SUSER_SNAME();
    ```
