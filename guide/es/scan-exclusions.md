# Excluir archivos y carpetas de los escaneos

Algunas carpetas no vale la pena listarlas: las cachés de miniaturas que escribe un NAS, los proxies, las carpetas privadas. Al excluirlas, sus archivos desaparecen de la biblioteca al momento y quedan fuera de todos los escaneos posteriores. No se elimina nada de tu disco, y si quitas una exclusión, los archivos vuelven en el siguiente escaneo con sus etiquetas, valoraciones e historial.

Hay dos formas de excluir algo.

## Una carpeta, en un espacio de trabajo

![La confirmación para excluir la carpeta cache, que muestra dónde está en el disco y que se ocultarán sus tres archivos](../../docs/assets/scan-exclusions-confirm.png)

- En la vista por carpetas, haz clic derecho en una carpeta y elige **Excluir de los escaneos**. Meguri muestra dónde está la carpeta en el disco y cuántos archivos ocultará antes de pedirte que confirmes.
- O haz clic en el lápiz junto a la carpeta del espacio de trabajo en la cabecera (**Editar espacio de trabajo**) y usa **Añadir carpeta** en **Excluidas de los escaneos**, que abre el selector de carpetas de tu sistema.
- Solo se excluye esa carpeta. Una carpeta con el mismo nombre en otro sitio se sigue escaneando.
- Para volver a incluirla, abre **Editar espacio de trabajo** y haz clic en **Incluir** a su lado. El cambio, igual que una carpeta añadida, se aplica cuando haces clic en **Guardar**; hasta entonces, **Deshacer** lo revierte.

![El diálogo Editar espacio de trabajo con dos carpetas excluidas, una marcada para volver a incluirse al guardar](../../docs/assets/scan-exclusions-workspace.png)

## Un patrón, en todos los espacios de trabajo

Los patrones están en **Ajustes → Escaneo**, en **Excluir por patrón** (marcado como **Global**), y se aplican a todos los espacios de trabajo. Elige cómo se escribe un patrón y luego escríbelo:

![Ajustes, pestaña Escaneo: escribiendo el patrón de nombre private, con los dos archivos que ocultaría listados debajo](../../docs/assets/scan-exclusions-patterns.png)

| Tipo                           | Ejemplo                         | Qué excluye                                                                                                                                                                                                                    |
| ------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Nombre** (el predeterminado) | `private`, `*.tmp`, `Thumbs.db` | Archivos y carpetas con ese nombre, a cualquier profundidad. Una carpeta se lleva todo lo que contiene. `*` representa cualquier texto dentro de un nombre; cualquier otro carácter, como `.` o `(`, se representa a sí mismo. |
| Nombre con una `/`             | `work/private`, `/private`      | Esa ruta, contada desde la carpeta del espacio de trabajo. `/private` es solo la carpeta `private` del nivel superior, no una más profunda.                                                                                    |
| Nombre que termina en `/`      | `private/`                      | Solo las carpetas con ese nombre, no los archivos.                                                                                                                                                                             |
| **Contiene**                   | `temp`                          | Todo lo que tenga el texto en su ruta, incluso en mitad de un nombre: `temp` también excluye `attempt.mp4`.                                                                                                                    |
| **Expresión regular**          | `(^\|/)private/`                | Una expresión regular, para cuando lo demás no basta. Se compara con la ruta desde la carpeta del espacio de trabajo, en la que la ruta de una carpeta termina en `/`.                                                         |

- Las mayúsculas y minúsculas no importan: `private` también excluye `Private`.
- Mientras escribes, Meguri muestra los archivos que ocultaría el patrón, para que lo compruebes antes de hacer clic en **Añadir**. No cambia nada hasta que haces clic en **Guardar**. Un patrón que tarda demasiado en ejecutarse no se puede añadir, porque detendría todos los escaneos.
- Los botones bajo el campo rellenan exclusiones habituales: **Synology @eaDir** (las carpetas de miniaturas que un NAS Synology escribe por todas partes), **#recycle** (la carpeta de la papelera en algunas carpetas compartidas de NAS), **.DS\_Store** (los archivos que macOS deja en cada carpeta que abre) y **Thumbs.db** (las cachés de miniaturas que escribe Windows).
- Para dejar de excluir algo, borra su patrón y guarda.

Debajo de los patrones, **Excluir por carpeta** muestra cada espacio de trabajo con cuántas carpetas excluye; **Gestionar** abre la lista de ese espacio de trabajo.
