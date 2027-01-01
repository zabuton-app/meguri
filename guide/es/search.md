# Búsqueda y filtros

La barra de búsqueda en el centro de la barra de título filtra toda tu biblioteca. Haz clic en ella, o pulsa <kbd>/</kbd> o <kbd>Ctrl</kbd>+<kbd>F</kbd>, y el menú de comandos se abre encima con la búsqueda actual en su campo; edítala ahí y pulsa Intro. Puedes combinar:

- **Búsqueda de texto**: busca en nombres de archivo, rutas y etiquetas (búsqueda de texto completo, así que valen palabras incompletas). Las palabras separadas por espacios deben coincidir todas; escribe alternativas separadas por `|`, como en `yoga|stretch`, para que coincida cualquiera de ellas. Una alternativa con un espacio necesita comillas alrededor de todo el grupo: `"morning yoga|harbor walk"`. Para buscar un `|` que forma parte de un nombre de archivo, escribe `\|`.
- **Tipo**: solo vídeos, solo imágenes o solo audio.
- **Etiquetas**: una o varias etiquetas.
- **Valoración**: valoración mínima en ★.
- **Favoritos**: solo los archivos que has marcado.
- **Fecha y hora de captura**: cuándo se grabó el contenido.

Cada condición activa aparece como una **etiqueta** debajo de la barra de búsqueda. Haz clic en la × de una para quitar solo esa condición. El orden (nombre, fecha, tamaño, valoración, …) se elige junto a la barra de búsqueda.

::: tip
Al hacer clic en una etiqueta en cualquier sitio (en una miniatura o en la vista de detalle) se busca esa etiqueta al instante. Una búsqueda que te guste se puede guardar como [colección inteligente](./collections).
:::

## Directivas de búsqueda {#search-directives}

![Escribir ext:mp4 y elegirlo entre las extensiones que tiene la biblioteca, y luego elegir rating: a partir de la palabra ra y la condición 4 estrellas o más, que deja dos vídeos](../../docs/assets/search-directives.gif)

Además de palabras, el cuadro de búsqueda admite **directivas**: un nombre, dos puntos y un valor, que acotan la lista por algo distinto del nombre del archivo. Cada una se convierte en una etiqueta, como los filtros, y todas las condiciones deben cumplirse.

| Directiva                                                          | Encuentra                                                                                                                                                                                                        |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tag:beach`                                                        | Archivos con esa etiqueta, tanto si la añadiste tú como si la puso el escaneo (`tag:4k`). Pon entre comillas un valor con espacios: `tag:"beach house"`.                                                         |
| `ext:mp4`                                                          | Archivos con esa extensión, con o sin el punto.                                                                                                                                                                  |
| `rating:>=4`                                                       | Archivos por valoración: `>=`, `>`, `<=`, `<`, o solo un número para exactamente esa valoración. Un archivo sin valoración cuenta como 0, así que `rating:0` encuentra los que no tienen.                        |
| `is:fav`                                                           | Favoritos.                                                                                                                                                                                                       |
| `size:>1gb`                                                        | Archivos por tamaño, en `b`, `kb`, `mb`, `gb` o `tb`.                                                                                                                                                            |
| `duration:<30s`                                                    | Vídeos y audio por duración, en `s`, `m` o `h`, o como tiempo (`duration:>1:30`).                                                                                                                                |
| `width:>=1920`, `height:>=1080`                                    | Archivos por su ancho o alto en píxeles.                                                                                                                                                                         |
| `samplerate:>=96khz`, `bitdepth:24`, `channels:2`, `bitrate:>=320` | Archivos de audio por frecuencia de muestreo (`hz` o `khz`), profundidad de bits, canales o tasa de bits (kbps). Un archivo que no indica el valor, como la profundidad de bits de uno con pérdida, no coincide. |
| `note:pexels`                                                      | Archivos cuya [nota](./notes) contiene el texto. Ponlo entre comillas si tiene espacios: `note:"cc0 licence"`.                                                                                                   |
| `has:note`                                                         | Archivos que tienen una nota.                                                                                                                                                                                    |
| `has:bookmark`                                                     | Archivos con al menos un marcador de escena.                                                                                                                                                                     |
| `hash:3fa9c1d2`                                                    | Archivos cuyo hash de contenido empieza por esos caracteres (al menos cuatro), como las copias de un duplicado.                                                                                                  |

`size:`, `duration:`, `width:`, `height:` y las cuatro directivas de audio comparan con `>`, `>=`, `<` y `<=` igual que `rating:`, y dos de ellas forman un rango: `size:>100mb size:<1gb`. Pon un `-` delante de una directiva o de una palabra para excluir lo que coincide: `-tag:screenshot`, `-ext:gif`, `-has:note`, `-draft`.

No hace falta que las recuerdes: el menú de comandos te las ofrece mientras escribes.

- Escribe el principio de una, como `ra`, y se te ofrece `rating:` en **Condiciones de búsqueda**. Aparece debajo de la fila que busca lo que has escrito, así que <kbd>Enter</kbd> sigue buscando; elígela con las flechas y <kbd>Enter</kbd>, o haz clic en ella, y escribe su valor.
- Después de los dos puntos, el menú ofrece valores, en primer lugar para que <kbd>Enter</kbd> tome el de arriba: `ext:` muestra las extensiones de tu biblioteca con cuántos archivos tiene cada una; `rating:` ofrece condiciones en palabras, como _4 estrellas o más_ o _Sin valoración_; `size:`, `duration:`, `width:` y `height:` ofrecen algunas condiciones habituales y, en cuanto escribes un número, `size:` y `duration:` lo ofrecen con cada unidad; `is:` ofrece `fav`, y `has:` ofrece `note` y `bookmark`.
- `ws:` y `col:`, escritos solos, cambian a un espacio de trabajo o abren una colección.
