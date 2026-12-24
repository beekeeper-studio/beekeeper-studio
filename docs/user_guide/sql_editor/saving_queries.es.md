---
title: Consultas guardadas
summary: "Guarda tus consultas SQL para usarlas despues"
icon: material/content-save
---

A veces tenemos consultas que usamos repetitivamente. Para evitar perder nuestras consultas SQL, podemos guardarlas en un archivo o usar el panel de Consultas guardadas.

## Guardar una consulta

Puedes guardar una consulta presionando `Ctrl+S` o haciendo clic en el boton `Guardar` en la parte inferior derecha del Editor de consultas.

![Guardando una consulta en el Editor de consultas](../../assets/images/saving-queries-1.gif)

Despues de eso, puedes escribir el nombre de la consulta (puedes renombrarla despues), y luego hacer clic en `Guardar`.

## Abrir las consultas guardadas

Puedes abrir el panel de Consultas guardadas haciendo clic en el icono de Consultas guardadas en la barra lateral. Despues de eso, abre la consulta con doble clic.

![Abriendo Consultas guardadas](../../assets/images/saving-queries-2.gif)

## Historial de edicion de la consulta

Beekeeper Studio guarda un historial de versiones de cada consulta guardada. Haz clic derecho en la consulta en el panel de Consultas guardadas y elige **View Edit History**.

Las versiones se listan de la mas nueva a la mas antigua, agrupadas por cuanto tiempo hace que se guardaron. Selecciona una para ver su texto, y marca **Highlight changes** para compararla con la version guardada antes. Una version que solo cambio el nombre de la consulta muestra *Changed the title to "…"* en lugar de un diff.

**Restore this version** reemplaza la consulta con esa version, lo que se registra como una entrada nueva, asi que la restauracion se puede deshacer de la misma forma. Los cambios sin guardar en la pestana abierta aparecen como una entrada propia hasta que guardes.

En un espacio de trabajo en la nube cada version tambien muestra quien la guardo, y restaurar requiere permiso de escritura sobre la consulta. El historial pertenece a la consulta guardada, y se elimina junto con ella.

## Importar archivos SQL

Para importar archivos de consulta, puedes hacer clic en el boton de importar, y luego hacer clic en `Importar archivos .sql`. O hacer clic en `Archivo > Importar archivos SQL`. Acepta multiples archivos de `.sql` o cualquier formato de archivo de texto. Ten en cuenta que esto hara una copia de tu archivo a tus Consultas guardadas. Cualquier cambio de los archivos originales no se reflejara en Beekeeper Studio.

![Haciendo clic en importar desde Consultas guardadas](../../assets/images/saving-queries-3.png)

![Haciendo clic en importar desde el menu Archivo](../../assets/images/saving-queries-4.png)

## Donde guarda Beekeeper Studio mis consultas SQL?

Cuando guardas consultas SQL en Beekeeper Studio, se persisten en una base de datos SQLite en tu directorio de configuracion local. Por favor consulta [Ubicacion de almacenamiento de datos](../../support/data-location.md) para mas detalles.
