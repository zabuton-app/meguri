# Ejecutar comandos

Haz clic derecho en un archivo, o usa la barra de selección, y elige **Ejecutar comando** para ejecutar un programa sobre los archivos seleccionados. Solo se ofrecen los comandos que corresponden al tipo de todos los archivos seleccionados. Antes de ejecutar nada, una confirmación muestra dónde se escribirán los archivos nuevos y cómo se llamarán; **Ejecutar** los pone en marcha. Mientras se ejecutan, un aviso arriba a la derecha y la barra de estado muestran cuántos quedan y cuánto lleva una conversión con el ffmpeg incluido; el aviso se queda hasta que terminan todos y luego dice cómo han ido. Haz clic en la barra de estado para detener uno, mostrar un archivo nuevo en su carpeta o leer por qué falló uno.

Meguri incluye conversiones para programas de edición que no leen lo que graban los teléfonos y las cámaras (DaVinci Resolve en Linux no decodifica audio AAC): **Convertir el audio a PCM (MOV)**, que deja el vídeo tal cual, **Convertir a DNxHR HQ (MOV)** y **Convertir a ProRes 422 (MOV)**. Cada una escribe un archivo nuevo junto al original. Nunca se sobrescribe un archivo existente: en su lugar, el nuevo se llama `clip (1).mov` y así sucesivamente.

**Convertir el audio a PCM (MOV)** deja el vídeo tal cual, lo que va bien con H.264 y H.265, lo que graban los teléfonos y las cámaras. Un vídeo VP9 o AV1, como muchos descargados de la web, no puede ir sin cambios dentro de un MOV, así que ese comando falla con él; usa **Convertir a DNxHR HQ (MOV)** o **Convertir a ProRes 422 (MOV)**, que también convierten el vídeo.

## Tus propios comandos

Escribe tus propios comandos en `commands.json`: **Ajustes → Comandos → Abrir archivo** lo abre (creándolo antes si hace falta) en tu editor, y Meguri lo vuelve a cargar cada vez que guardas. La misma página muestra los comandos que ha leído y por qué se ha saltado alguno; un error en un comando solo hace que se salte ese. **Copiar a mis comandos** añade un comando integrado al archivo, para cambiarlo a partir de ahí.

```json
{
  "commands": [
    {
      "id": "gif",
      "name": "Make a GIF",
      "program": "{ffmpeg}",
      "args": ["-i", "{path}", "-vf", "fps=10,scale=480:-1", "{output:.gif}"],
      "outputDir": "converted",
      "run": "each",
      "kinds": ["video"]
    }
  ]
}
```

- `id`: un nombre propio para el comando, que no use ningún otro (y que no empiece por `builtin.`). `name` es lo que muestra el menú.
- `program`: la ruta completa del programa, como `/usr/bin/magick` o `C:\Tools\tool.exe`, o `{ffmpeg}` / `{ffprobe}` para los que incluye Meguri. Un nombre suelto como `magick` no se busca.
- `args`: los argumentos, una cadena cada uno. No interviene ningún shell, así que un nombre de archivo con espacios o comillas llega al programa como un solo argumento, tal cual. El programa se inicia en la carpeta del archivo.
- `run`: `"each"` ejecuta el programa una vez por archivo; `"all"` lo ejecuta una sola vez con todos los archivos seleccionados.
- `kinds`: para qué archivos se ofrece: `"video"`, `"image"`, `"audio"`.
- `outputDir` (opcional): dónde escribe `{output:…}`. Una carpeta dentro de la del propio archivo (`"converted"`, `"converted/small"`) se crea si no existe. Una ruta completa, o una relativa que sube con `..` (`"../out"`), debe existir: en una unidad que no está conectada, la ejecución se rechaza en lugar de escribir en el disco del sistema. Sin él, el archivo nuevo va junto al original.

En `args`, estos representan el archivo:

- `{path}`: su ruta completa. `{dir}`: su carpeta. `{name}`: su nombre (`clip.mp4`). `{stem}`: su nombre sin la extensión (`clip`). `{ext}`: la extensión con su punto (`.mp4`). Necesitan `"run": "each"`.
- `{output:.mov}`: el archivo nuevo, con esa extensión. Meguri hace que el programa escriba un archivo temporal oculto y solo le da su nombre cuando el programa termina bien, así que una ejecución que falla o se detiene no deja nada. Uno por comando, con `"run": "each"`.
- `{paths}`: todos los archivos seleccionados, un argumento cada uno, con `"run": "all"`. Tiene que ser un argumento por sí solo.
- <code v-pre>{{</code> y <code v-pre>}}</code>: una llave literal.

Un nombre que empieza por `-` puede tomarse como una opción del programa, y uno que empieza como `tcp:` o `http:` puede leerlo FFmpeg como una dirección de red en lugar del archivo. `{path}` es seguro, igual que `{name}` solo (Meguri le pone `./` delante); `{stem}`, o `{name}` dentro de un argumento más largo, no lo es. Usa `{path}` para los archivos que lee el programa y, si el programa lo permite, pon `--` antes de los argumentos de archivo.

En Windows, los archivos `.bat` y `.cmd` no se pueden iniciar sin un shell, así que se rechazan. Ejecuta en su lugar un script de PowerShell: `"program": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"` con `"args": ["-File", "C:\\scripts\\tool.ps1", "{path}"]`.

## Ejemplos {#command-examples}

Cada uno es un comando para pegar en la lista `commands` (pon una coma entre dos de ellos). Cambia su `id` si añades una segunda copia.

### Con el ffmpeg incluido

Una imagen fija del primer fotograma, en PNG, en una carpeta `stills` junto a cada archivo.

<!-- command-example -->

```json
{
  "id": "still-png",
  "name": "Save the first frame as PNG",
  "program": "{ffmpeg}",
  "args": ["-hide_banner", "-i", "{path}", "-frames:v", "1", "{output:.png}"],
  "outputDir": "stills",
  "run": "each",
  "kinds": ["video"]
}
```

Solo el audio, en WAV, que lee cualquier editor.

<!-- command-example -->

```json
{
  "id": "audio-wav",
  "name": "Extract the audio as WAV",
  "program": "{ffmpeg}",
  "args": [
    "-hide_banner",
    "-i",
    "{path}",
    "-vn",
    "-c:a",
    "pcm_s16le",
    "{output:.wav}"
  ],
  "run": "each",
  "kinds": ["video", "audio"]
}
```

Una copia más pequeña para enviar: 720p H.264 con audio AAC, en una carpeta `shared`.

<!-- command-example -->

```json
{
  "id": "share-720p",
  "name": "Make a 720p copy to share",
  "program": "{ffmpeg}",
  "args": [
    "-hide_banner",
    "-i",
    "{path}",
    "-vf",
    "scale=-2:720",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "26",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "{output:.mp4}"
  ],
  "outputDir": "shared",
  "run": "each",
  "kinds": ["video"]
}
```

Un clip girado un cuarto de vuelta en el sentido de las agujas del reloj (`transpose=2` lo gira en el otro sentido); el audio se conserva tal cual.

<!-- command-example -->

```json
{
  "id": "rotate-cw",
  "name": "Rotate 90° clockwise",
  "program": "{ffmpeg}",
  "args": [
    "-hide_banner",
    "-i",
    "{path}",
    "-vf",
    "transpose=1",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-c:a",
    "copy",
    "{output:.mp4}"
  ],
  "run": "each",
  "kinds": ["video"]
}
```

Una foto de como máximo 1920 píxeles de ancho, en JPEG, en una misma carpeta para todas. Una ruta completa debe existir: crea antes la carpeta.

<!-- command-example -->

```json
{
  "id": "photo-1920",
  "name": "Resize to 1920 px wide (JPEG)",
  "program": "{ffmpeg}",
  "args": [
    "-hide_banner",
    "-i",
    "{path}",
    "-vf",
    "scale='min(1920,iw)':-2",
    "-q:v",
    "3",
    "{output:.jpg}"
  ],
  "outputDir": "/home/you/Pictures/Resized",
  "run": "each",
  "kinds": ["image"]
}
```

### Con otros programas

Cambia la ruta del programa por la que tenga en tu ordenador.

[HandBrakeCLI](https://handbrake.fr/docs/en/latest/cli/cli-options.html) con uno de sus ajustes preestablecidos.

<!-- command-example -->

```json
{
  "id": "handbrake-fast-1080p",
  "name": "HandBrake: Fast 1080p30",
  "program": "/usr/bin/HandBrakeCLI",
  "args": ["-i", "{path}", "-o", "{output:.mp4}", "--preset", "Fast 1080p30"],
  "outputDir": "converted",
  "run": "each",
  "kinds": ["video"]
}
```

[ImageMagick](https://imagemagick.org/script/command-line-processing.php), para dejar una foto en como máximo 1600 píxeles por su lado más largo (el `>` deja las más pequeñas como están).

<!-- command-example -->

```json
{
  "id": "magick-1600",
  "name": "ImageMagick: fit in 1600 px",
  "program": "/usr/bin/magick",
  "args": ["{path}", "-resize", "1600x1600>", "{output:.jpg}"],
  "run": "each",
  "kinds": ["image"]
}
```

Un script propio, que recibe todos los archivos seleccionados a la vez (`"run": "all"`): un archivo con `#!/bin/sh` en su primera línea y marcado como ejecutable se ejecuta tal cual. Escribe lo que quiera, así que Meguri muestra su ruta antes de ejecutarlo.

<!-- command-example -->

```json
{
  "id": "my-script",
  "name": "Send to my script",
  "program": "/home/you/bin/collect",
  "args": ["{paths}"],
  "run": "all",
  "kinds": ["video", "image", "audio"]
}
```

En Windows, un script de PowerShell para cada archivo. `-ExecutionPolicy Bypass` permite ejecutar un script propio sin cambiar la directiva de todo el ordenador.

<!-- command-example -->

```json
{
  "id": "ps-script",
  "name": "Run my PowerShell script",
  "program": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
  "args": [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    "C:\\Users\\you\\scripts\\tool.ps1",
    "{path}"
  ],
  "run": "each",
  "kinds": ["video"]
}
```

Un comando propio ejecuta el programa que indicas con tus permisos, y ese programa puede hacer cualquier cosa que haga, incluido cambiar o eliminar archivos. Añade solo comandos que entiendas.
