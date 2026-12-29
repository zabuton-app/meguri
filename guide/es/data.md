# Dónde se guardan tus datos

Todo lo que crea Meguri se guarda en un solo sitio, separado de tus archivos multimedia (las ubicaciones son las de Linux; en Windows está en `%APPDATA%`, y en macOS en `~/Library/Application Support`):

- `~/.config/meguri/library.sqlite`: tus espacios de trabajo registrados y tus ajustes, y todo lo que añades a tus archivos: etiquetas, valoraciones, favoritos, notas, marcadores de escena e historial. Lo comparten todos los espacios de trabajo.
- `~/.config/meguri/library-backups/`: copias fechadas de `library.sqlite`.
- `~/.config/meguri/roots/<id>/db.sqlite`: la lista de archivos de un espacio de trabajo y lo que un escaneo leyó de ellos.
- `~/.config/meguri/roots/<id>/thumbs/`: las miniaturas generadas.

**Versión de Microsoft Store:** Windows guarda aparte los datos de las aplicaciones de la Store, así que la carpeta `meguri` suele estar en `%LOCALAPPDATA%\Packages\amgsk.meguri_*\LocalCache\Roaming\meguri` (la parte indicada con `*` es una serie de letras y números). Al desinstalar la versión de la Store se borra esta carpeta, así que antes [haz una copia de seguridad de tu biblioteca](#backup).

**Privacidad:** Meguri funciona sin conexión, y tus archivos multimedia y los datos de tu biblioteca se quedan en tu dispositivo. No hay telemetría, ni analíticas, ni cuenta. La única petición a internet es la comprobación de actualizaciones, que pregunta a GitHub por la última versión; para desactivar las comprobaciones automáticas, abre **Ajustes → Aplicación → Actualizaciones** y desactiva **Comprobar automáticamente**. Tus archivos llegan a la ventana de la aplicación a través de un servidor local en tu propio equipo. Si activas el [acceso remoto](./remote), tus teléfonos vinculados también pueden acceder a los espacios de trabajo que compartes; no se envía nada al proyecto Meguri ni a nadie más.

## Cómo se conservan tus etiquetas y valoraciones {#metadata}

Lo que añades a un archivo está ligado a su contenido, no a su nombre ni a su carpeta, así que lo acompaña cuando lo mueves o le cambias el nombre. Cuando una versión nueva de Meguri guarda los datos de otra forma, convierte tu biblioteca la primera vez que se inicia.

Meguri también cuida de la propia biblioteca. Al iniciarse, comprueba `library.sqlite` y, si la copia más reciente tiene un día o más, crea una nueva en `library-backups/`. Conserva las cinco más recientes. Si la biblioteca está dañada, Meguri pone en su lugar la copia más reciente en buen estado y te dice de qué fecha es. Lo que cambiaste después de esa fecha se pierde. El acceso remoto también se desactiva, y hay que volver a vincular sus teléfonos y PC.

Estas copias están en el mismo disco que la biblioteca, así que no sirven si falla el disco. Para eso, guarda una copia en otro sitio.

## Hacer una copia de seguridad de tu biblioteca {#backup}

1. Cierra Meguri del todo desde el menú del icono de la bandeja. No basta con cerrar la ventana: mientras Meguri está en marcha, puede que tus últimos cambios aún no estén en los archivos.
2. Copia la carpeta `meguri` entera en otro disco.

Para volver a una copia, cierra Meguri del todo y pon la carpeta copiada en lugar de la carpeta `meguri`. Copia la carpeta entera, no solo `library.sqlite`: sus archivos van juntos y, sin el resto, las colecciones pueden mostrar archivos equivocados.

Una copia también recupera los ajustes que había al hacerla, incluidos los dispositivos vinculados para el acceso remoto: revisa **Ajustes → Acceso remoto** si has quitado alguno desde entonces.

Esto no incluye tus archivos multimedia. Cópialos aparte.

## Pasar a otro PC {#move}

Instala en el PC nuevo la misma versión de Meguri o una más reciente, y cierra Meguri del todo en los dos. Lo que Meguri ya tenga en el PC nuevo se reemplaza.

1. Copia tus archivos multimedia al PC nuevo.
2. Pon una copia de la carpeta `meguri` entera en lugar de la que hay en el PC nuevo.
3. Inicia Meguri. Si tus archivos multimedia están exactamente en la misma ruta que antes, ya has terminado.
4. Si están en otro sitio, añade la carpeta donde están ahora. Cuando termine el escaneo, tus archivos recuperan las etiquetas, las valoraciones, los favoritos, las notas, los marcadores de escena y el historial.

Si explorabas las bibliotecas de otros PC, puede que tengas que vincular de nuevo el PC nuevo con ellos: el acceso guardado puede estar ligado al PC antiguo. Muestra un código nuevo en el otro PC y elige **Vincular de nuevo**. Consulta [Estados](./other-pcs.md#other-pcs-statuses).

::: warning Colecciones
Las **colecciones** y **Ver más tarde** recuerdan los archivos por espacio de trabajo, así que, si la ruta cambia, sus archivos no se trasladan. Vuelve a añadirlos desde el espacio de trabajo nuevo y después quita el antiguo.
:::
