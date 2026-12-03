# Etiquetado automático

![La pantalla de etiquetado automático con la regla de prefijo de código abierta, mostrando los archivos que etiquetaría](../../docs/assets/auto-tag.png)

A menudo, los nombres de archivo ya dicen lo que es un archivo. El botón **Etiquetado automático** (las chispas de la cabecera) abre una pantalla de condiciones que convierten nombres y carpetas en etiquetas. Las condiciones las comparten todos los espacios de trabajo; una regla de carpeta pertenece al espacio de trabajo en el que está su carpeta. Cada pestaña edita un tipo de condición:

- **Regex**: reglas de patrón que se aplican al nombre del archivo. Las integradas toman el prefijo de un código (`ABCD` de `ABCD-123`) o lo que va entre corchetes; vienen desactivadas. Añade las tuyas con una expresión regular, donde `$1` es la primera captura. Cada regla tiene una lista de valores que excluir, fija las mayúsculas y minúsculas y se prueba con tus nombres de archivo mientras escribes.
- **Palabras clave**: términos que buscar en un nombre, y las etiquetas que recibe un archivo que contiene alguno de ellos. Un término coincide como palabra completa o en cualquier parte del nombre.
- **Carpetas**: etiquetas para todo lo que hay dentro de una carpeta, subcarpetas incluidas.
- **Sugerencias**: palabras que aparecen una y otra vez en tus nombres de archivo y que todavía no cubre ninguna condición. Aplica una a sus archivos ahora, añádela a las palabras clave para que los próximos escaneos también la apliquen, o ignórala.

![La pestaña Palabras clave con una palabra clave abierta, mostrando los archivos cuyos nombres contienen su término](../../docs/assets/auto-tag-keywords.png)

![La pestaña Sugerencias con palabras de los nombres de archivo que todavía no cubre ninguna condición](../../docs/assets/auto-tag-suggest.png)

Con **Aplicar al escanear** activado, las condiciones se aplican a los archivos que cada escaneo añade o modifica. **Aplicar a los archivos existentes** las aplica una vez a toda la biblioteca; eso no se puede deshacer. En ambos casos solo añaden etiquetas normales, nunca quitan ninguna. Cambiar el nombre, combinar o eliminar una etiqueta en la pantalla Etiquetas actualiza las palabras clave y las reglas de carpeta que la nombran.

Para etiquetar un solo archivo a partir de su nombre, ábrelo: debajo de sus etiquetas, la vista de detalle divide el nombre en partes, y al hacer clic en una se añade como etiqueta.
