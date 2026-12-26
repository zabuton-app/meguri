# Preguntas frecuentes

## Un vídeo no se reproduce. ¿Qué hago?

La mayoría de los formatos se reproducen en la aplicación, pero el reproductor integrado no admite algunos códecs. Usa **Abrir externamente** en la vista de detalle para reproducir el archivo con el reproductor predeterminado de tu sistema.

## He añadido archivos a mi carpeta, pero no aparecen.

Haz clic en **Escanear** en la cabecera para volver a escanear el espacio de trabajo. Los archivos nuevos también se detectan automáticamente la próxima vez que se inicia la aplicación.

## He movido o cambiado de nombre archivos. ¿He perdido mis etiquetas?

No. Meguri identifica los archivos por su contenido, así que las etiquetas, las valoraciones, los favoritos y el historial siguen a un archivo aunque le cambies el nombre o lo muevas dentro del mismo espacio de trabajo. Solo tienes que hacer un escaneo después de reorganizar.

## ¿Meguri cambia mis archivos de alguna forma?

No. Meguri solo lee las carpetas que añades. Las miniaturas y los metadatos se guardan en su propia carpeta de datos de la aplicación, nunca junto a tus archivos multimedia. La excepción es un comando que ejecutas sobre un archivo, como **Convertir el audio a PCM (MOV)**: escribe un archivo nuevo junto al original (o en la carpeta que indique el comando), deja el original como estaba y nunca sobrescribe un archivo existente. Un comando que añadas tú ejecuta el programa que indiques, que puede hacer cualquier cosa que haga ese programa.

## ¿Cómo pruebo una versión antes de su lanzamiento?

Antes de algunos lanzamientos se publica una versión candidata, una versión de prueba, en la [página de versiones](https://github.com/zabuton-app/meguri/releases). La aplicación nunca la ofrece como actualización. Para enterarte de las nuevas, suscríbete al [canal de versiones](https://github.com/zabuton-app/meguri/releases.atom) o, en GitHub, elige **Watch → Custom → Releases** en el repositorio. Una versión candidata usa los mismos datos que la aplicación instalada: para no tocar tu biblioteca, iníciala con `--user-data-dir=<una carpeta vacía>` y añade una copia de tus archivos multimedia. La aplicación tampoco te avisará de la versión estable posterior: instálala desde la página de versiones.

## ¿Cómo desinstalo Meguri por completo?

Desinstala la aplicación como de costumbre en tu sistema operativo y luego elimina la carpeta de datos de la aplicación de Meguri (consulta [Dónde se guardan tus datos](./data)) si también quieres eliminar las miniaturas, las etiquetas y los ajustes. Tus archivos multimedia no se ven afectados.
