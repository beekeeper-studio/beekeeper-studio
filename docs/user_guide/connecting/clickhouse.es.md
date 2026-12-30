---
title: Como conectarse a ClickHouse
description: Conectarse a ClickHouse es muy facil, incluso a traves de un tunel SSH o con TLS/SSL, en Windows, Mac y Linux.
icon: simple/clickhouse
---

# Como conectarse a ClickHouse

!!! info "Requiere una licencia de pago"
    Las conexiones a ClickHouse necesitan una [licencia de pago](../../support/how-to-upgrade.md) o la prueba gratuita de 14 dias. La edicion comunitaria gratuita muestra un panel de actualizacion en lugar del formulario de conexion.

Conectarse a una base de datos ClickHouse desde Beekeeper Studio es sencillo. Simplemente selecciona ClickHouse del menu desplegable, completa los campos de host, puerto, nombre de usuario y contrasena, luego haz clic en Conectar.

## Detalles de conexion de ClickHouse

Para conectarte a una base de datos ClickHouse, necesitaras la siguiente informacion:

- Host: La direccion IP o nombre de host de tu servidor ClickHouse.
- Puerto: El puerto predeterminado es 8123, el puerto donde ClickHouse sirve su interfaz HTTP. Cambialo si tu servidor usa otro puerto.
- Nombre de usuario: Tu nombre de usuario de ClickHouse, siendo default el valor predeterminado tipico.
- Contrasena: Tu contrasena de ClickHouse, si aplica.

## Probar tu conexion de ClickHouse

Antes de guardar los detalles de tu conexion, Beekeeper Studio te permite probar la conexion:

1. Ingresa los detalles de tu conexion.
2. Haz clic en el boton Probar conexion.
3. Si la prueba es exitosa, estas listo para conectarte. De lo contrario, verifica tus datos e intenta de nuevo.

## Guardar tu conexion de ClickHouse

Una vez que los detalles de tu conexion han sido verificados, puedes elegir guardarlos ingresando un nombre, marcando la casilla `Guardar contrasenas` si lo deseas, y luego haciendo clic en guardar.

![Formulario para guardar conexion](../../assets/images/saving-connection.png)

## Configuracion avanzada de ClickHouse (Opcional)

### TLS/SSL

Beekeeper se conecta a ClickHouse por su interfaz HTTP, asi que al activar **Enable SSL** la conexion usa HTTPS en lugar de HTTP. El puerto que escribas se usa tal cual: por defecto ClickHouse escucha HTTPS en 8443, mientras que HTTP usa 8123.

Los archivos de certificado son opcionales. De forma predeterminada Beekeeper confia en el certificado que presenta el servidor, incluso si es autofirmado, asi que la mayoria de los servidores ClickHouse con TLS funcionan sin configuracion adicional.

Hay tres formas de conectarte con SSL:

1. **Confiar en el servidor** (predeterminado) - activa Enable SSL y deja vacios los campos de certificado. Beekeeper se conecta con `rejectUnauthorized: false`, asi que acepta un certificado autofirmado.
2. **TLS de una via** - agrega un **CA Cert** para que el certificado del servidor se valide contra esa CA. Marca **Reject Unauthorized** si quieres que un certificado que no pase la validacion corte la conexion; si lo dejas sin marcar, Beekeeper sigue aceptando el certificado.
3. **TLS mutuo (mTLS)** - agrega un **CA Cert**, un **Certificate** y un **Key File**. Beekeeper presenta el certificado de cliente a ClickHouse y valida el servidor contra la CA.

!!! note
    Los campos de certificado solo tienen efecto cuando indicas un **CA Cert**. Un Certificate o un Key File por si solos se ignoran y la conexion vuelve a confiar en el certificado del servidor.

Las opciones generales de SSL, y como se traducen a Beekeeper las opciones `sslmode` de los clientes de linea de comandos, estan en la [seccion SSL de la guia de conexion](connecting.md#ssl).

### Tunel SSH

Si necesitas conectarte a tu servidor ClickHouse a traves de un tunel SSH, expande la configuracion del tunel SSH y completa los detalles del servidor SSH.
