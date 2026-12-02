# Notas de archivo

![Añadir una nota a una foto: aparecen los encabezados de la plantilla de nota y debajo se rellenan el origen, la licencia y dónde se usó](../../docs/assets/notes.gif)

Algunas cosas que vale la pena guardar sobre un archivo no son etiquetas: de dónde salió, su licencia, dónde lo usaste. Cada archivo puede llevar una **nota** libre para eso, escrita en Markdown en su vista de detalle.

- Haz clic en **Añadir una nota** debajo de las etiquetas y empieza a escribir. La barra de herramientas sobre la nota añade encabezados, negrita, cursiva, tachado, código en línea, listas con viñetas y numeradas, listas de tareas, citas y enlaces, y también funciona el Markdown escrito a mano. Un enlace se abre en tu navegador.
- La nota se guarda mientras escribes; no hay botón de guardar, y la etiqueta junto a **Nota** indica cuándo está guardada. Pulsa <kbd>Esc</kbd> para terminar de editar (la vista de detalle sigue abierta) y **Editar** para cambiarla más tarde.
- Una nota larga se muestra plegada; **Mostrar todo** abre el resto. Una nota admite hasta 10 000 caracteres.
- Como las etiquetas, una nota va unida al contenido del archivo, así que lo sigue cuando le cambias el nombre o lo mueves.

Qué Markdown conserva una nota, y qué descarta (como las tablas y las imágenes), se detalla en [Note Markdown](https://github.com/zabuton-app/meguri/blob/main/docs/note-markdown.md).

![Una nota terminada en la vista de detalle de una foto, con su origen, su licencia y los sitios donde se usó bajo tres encabezados](../../docs/assets/note.png)

Si tus notas siguen siempre la misma forma, escríbela una vez como **plantilla de nota** en **Ajustes → Biblioteca → Plantilla de nota**. Entonces **Añadir una nota** empieza cada nota nueva a partir de la plantilla, con el cursor en su primera línea vacía. Una plantilla que no se toca no es una nota: ciérrala sin cambios y no se guarda nada. Cambiar la plantilla no cambia las notas ya escritas.

Para encontrar archivos por su nota, busca `note:` seguido de un texto que contenga (`note:pexels`), o `has:note` para ver todos los archivos que tienen una; consulta [Directivas de búsqueda](./search#search-directives).
