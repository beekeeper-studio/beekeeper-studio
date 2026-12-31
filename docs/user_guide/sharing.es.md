---
title: Compartir y Permisos
summary: "Controla quien en tu equipo puede ver o editar consultas, conexiones y carpetas individuales en un espacio de trabajo en la nube."
icon: material/share-variant
---

En un [espacio de trabajo en la nube](./cloud-storage-team-workspaces.md) puedes compartir consultas, conexiones y carpetas individuales con permisos detallados. En lugar de una sola carpeta de equipo compartida donde todos pueden editar todo, tu decides quien puede **ver** y quien puede **editar** cada elemento.

Usos comunes:

- Dar al personal de soporte acceso de solo lectura a un conjunto de consultas.
- Ocultar una conexion que toca datos sensibles para todos excepto para administradores designados.
- Compartir una sola consulta con un solo companero de equipo.

!!! note
    Compartir aplica solo a **espacios de trabajo en la nube**. Los elementos en un espacio de trabajo local son privados en tu maquina y no tienen opciones para compartir.

## Conceptos

1. **Carpeta personal** — Los elementos aqui son privados para ti. Se guardan en la nube pero nunca son visibles para otros miembros. Los elementos personales siempre tienen acceso de edicion completo para su propietario y no se pueden compartir.
2. **Carpeta de equipo** — Los elementos aqui se pueden compartir con otros miembros. Cada elemento de equipo tiene su propia configuracion de acceso.
3. **Propietario** — El miembro que creo el elemento. El propietario siempre conserva acceso de edicion completo y es el unico miembro (aparte de los propietarios/administradores del espacio de trabajo) que puede cambiar la configuracion de uso compartido de un elemento.
4. **Acceso del equipo** — El nivel de acceso general otorgado a *todos* los miembros del espacio de trabajo para un elemento. Uno de:
   - **Sin acceso** — Restringido. El elemento esta oculto para los miembros que no tienen otra concesion.
   - **Puede ver** — Los miembros pueden abrir y leer el elemento, pero no cambiarlo.
   - **Puede editar** — Los miembros pueden leer y modificar el elemento.
5. **Concesion de acceso** — Una anulacion por miembro. Puedes otorgar a un miembro especifico acceso de **ver** o **editar** independientemente del nivel de acceso del equipo — util para restringir un elemento a *sin* acceso del equipo mientras lo compartes con personas designadas.

## Quien puede cambiar el uso compartido

Solo el **propietario** del elemento, o un **propietario/administrador del espacio de trabajo**, puede cambiar el acceso del equipo o agregar y quitar concesiones de acceso.

Un miembro que solo tiene acceso de *edicion* a un elemento no puede volver a compartirlo. Esto mantiene el control de quien ve que con el propietario.

## Herencia

El acceso se hereda a lo largo del arbol de carpetas, y un elemento hijo nunca puede otorgar *mas* acceso del que permite su carpeta padre para un miembro dado.

El acceso se resuelve en este orden:

1. **Propietario/administrador del espacio de trabajo** — siempre edicion completa (omite todas las restricciones).
2. **Propietario del elemento** — siempre edicion completa en sus propios elementos, aunque una carpeta padre sea mas restrictiva.
3. **Elementos personales** — visibles solo para el propietario.
4. **Todos los demas** — el *menor* entre el acceso propio del elemento y el acceso heredado de su carpeta padre, recorriendo la cadena hacia arriba.

En la practica, esto significa que restringir una carpeta restringe todo lo que contiene para los otros miembros, pero el propietario de la carpeta conserva acceso completo a sus propios elementos.

## Compartir un elemento

1. Abre la consulta o conexion que quieres compartir, o haz clic derecho en un elemento de la barra lateral.
2. Elige **Compartir**.
3. En el dialogo de compartir:
   - Configura **Acceso del equipo** para controlar lo que puede hacer cada miembro (sin acceso, ver o editar).
   - Busca un miembro y agrega una concesion de **ver** o **editar** por miembro.
   - Cambia o quita concesiones existentes de la lista.

El dialogo muestra el propietario del elemento, cada miembro con una concesion explicita y la configuracion general de acceso del equipo. Los miembros sin permiso para gestionar el uso compartido ven la configuracion actual pero no pueden cambiarla.

## Valores predeterminados

- **Elementos de equipo existentes** conservan el comportamiento anterior — son editables por todos en el espacio de trabajo, asi que nada de lo que ya compartes cambia.
- **Los elementos de equipo nuevos** comienzan como **solo lectura** para los otros miembros. Compartelos explicitamente para otorgar acceso de edicion o restringirlos mas.

## Mover elementos

Mover un elemento a una carpeta requiere acceso de **edicion** a esa carpeta de destino. No puedes mover un elemento a una carpeta que no puedes editar, lo que evita saltarse las restricciones de un elemento cambiandolo de lugar.
