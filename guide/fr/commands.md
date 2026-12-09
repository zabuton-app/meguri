# Exécuter des commandes

Faites un clic droit sur un fichier, ou utilisez la barre de sélection, et choisissez **Exécuter une commande** pour lancer un programme sur les fichiers sélectionnés. Seules les commandes qui conviennent au type de chacun des fichiers sélectionnés sont proposées. Avant tout lancement, une confirmation indique où les nouveaux fichiers seront écrits et comment ils s'appelleront ; **Exécuter** les lance. Pendant l'exécution, un avis en haut à droite et la barre d'état indiquent combien il en reste et où en est une conversion avec le ffmpeg fourni ; l'avis reste affiché jusqu'à ce que tout soit fini, puis dit comment cela s'est passé. Cliquez sur la barre d'état pour en arrêter une, afficher un nouveau fichier dans son dossier ou lire pourquoi l'une a échoué.

Meguri est livré avec des conversions pour les logiciels de montage qui ne lisent pas ce qu'enregistrent les téléphones et les appareils photo (DaVinci Resolve sous Linux ne décode pas l'audio AAC) : **Convertir l’audio en PCM (MOV)**, qui garde la vidéo telle quelle, **Convertir en DNxHR HQ (MOV)** et **Convertir en ProRes 422 (MOV)**. Chacune écrit un nouveau fichier à côté de l'original. Un fichier existant n'est jamais écrasé : le nouveau s'appelle alors `clip (1).mov`, et ainsi de suite.

**Convertir l’audio en PCM (MOV)** garde la vidéo telle quelle, ce qui convient au H.264 et au H.265, les formats qu'enregistrent les téléphones et les appareils photo. Une vidéo en VP9 ou en AV1, comme beaucoup de vidéos téléchargées sur le web, ne peut pas entrer telle quelle dans un MOV : cette commande échoue donc dessus ; utilisez **Convertir en DNxHR HQ (MOV)** ou **Convertir en ProRes 422 (MOV)**, qui convertissent aussi la vidéo.

## Vos propres commandes

Écrivez vos propres commandes dans `commands.json` : **Paramètres → Commandes → Ouvrir le fichier** l'ouvre (en le créant d'abord) dans votre éditeur, et Meguri le recharge à chaque enregistrement. La même page liste les commandes lues et la raison pour laquelle certaines ont été ignorées ; une erreur dans une commande n'ignore que celle-ci. **Copier dans mes commandes** ajoute une commande intégrée au fichier, pour la modifier à partir de là.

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

- `id` : un nom de votre choix pour la commande, qu'aucune autre n'utilise (et qui ne commence pas par `builtin.`). `name` est ce qu'affiche le menu.
- `program` : le chemin complet du programme, comme `/usr/bin/magick` ou `C:\Tools\tool.exe`, ou `{ffmpeg}` / `{ffprobe}` pour ceux fournis avec Meguri. Un nom seul comme `magick` n'est pas recherché.
- `args` : les arguments, une chaîne chacun. Aucun shell n'intervient : un nom de fichier avec des espaces ou des guillemets arrive au programme comme un seul argument, tel quel. Le programme démarre dans le dossier du fichier.
- `run` : `"each"` lance le programme une fois par fichier ; `"all"` le lance une seule fois avec tous les fichiers sélectionnés.
- `kinds` : les fichiers pour lesquels la commande est proposée : `"video"`, `"image"`, `"audio"`.
- `outputDir` (facultatif) : l'endroit où `{output:…}` écrit. Un dossier à l'intérieur de celui du fichier (`"converted"`, `"converted/small"`) est créé s'il manque. Un chemin complet, ou un chemin relatif qui remonte avec `..` (`"../out"`), doit exister : sur un disque qui n'est pas branché, l'exécution est refusée plutôt que d'écrire sur votre disque système. Sans ce champ, le nouveau fichier est placé à côté de l'original.

Dans `args`, ces éléments représentent le fichier :

- `{path}` : son chemin complet. `{dir}` : son dossier. `{name}` : son nom (`clip.mp4`). `{stem}` : son nom sans l'extension (`clip`). `{ext}` : l'extension avec son point (`.mp4`). Ils demandent `"run": "each"`.
- `{output:.mov}` : le nouveau fichier, avec cette extension. Meguri fait écrire au programme un fichier temporaire caché et ne lui donne son nom qu'une fois que le programme a réussi : une exécution échouée ou arrêtée ne laisse rien derrière elle. Un seul par commande, avec `"run": "each"`.
- `{paths}` : tous les fichiers sélectionnés, un argument chacun, avec `"run": "all"`. Il doit former un argument à lui seul.
- <code v-pre>{{</code> et <code v-pre>}}</code> : une accolade elle-même.

Un nom qui commence par `-` peut être pris pour une option par le programme, et un nom qui commence comme `tcp:` ou `http:` peut être lu par FFmpeg comme une adresse réseau au lieu du fichier. `{path}` ne pose pas de problème, pas plus que `{name}` seul (Meguri place `./` devant) ; `{stem}`, ou `{name}` à l'intérieur d'un argument plus long, en pose. Utilisez `{path}` pour les fichiers que le programme lit et, quand le programme le permet, placez `--` avant les arguments de fichier.

Sous Windows, les fichiers `.bat` et `.cmd` ne peuvent pas être lancés sans shell : ils sont donc refusés. Lancez plutôt un script PowerShell : `"program": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"` avec `"args": ["-File", "C:\\scripts\\tool.ps1", "{path}"]`.

## Exemples {#command-examples}

Chacun est une commande à coller dans la liste `commands` (mettez une virgule entre deux commandes). Changez son `id` si vous en ajoutez une deuxième copie.

### Avec le ffmpeg fourni

Une image fixe de la première image, en PNG, dans un dossier `stills` à côté de chaque fichier.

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

L'audio seul, en WAV, que tous les logiciels de montage savent lire.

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

Une copie plus légère à envoyer : du H.264 en 720p avec de l'audio AAC, dans un dossier `shared`.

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

Un clip tourné d'un quart de tour dans le sens des aiguilles d'une montre (`transpose=2` le tourne dans l'autre sens) ; l'audio est gardé tel quel.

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

Une photo de 1920 pixels de large au plus, en JPEG, dans un même dossier pour toutes. Un chemin complet doit exister : créez d'abord le dossier.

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

### Avec d'autres programmes

Remplacez le chemin du programme par son emplacement sur votre ordinateur.

[HandBrakeCLI](https://handbrake.fr/docs/en/latest/cli/cli-options.html) avec l'un de ses préréglages.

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

[ImageMagick](https://imagemagick.org/script/command-line-processing.php), pour ramener une photo à 1600 pixels au plus sur son plus grand côté (le `>` laisse les plus petites telles quelles).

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

Un script à vous, qui reçoit tous les fichiers sélectionnés d'un coup (`"run": "all"`) : un fichier avec `#!/bin/sh` sur sa première ligne et rendu exécutable se lance tel quel. Il écrit ce qu'il veut : Meguri affiche donc son chemin avant de le lancer.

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

Sous Windows, un script PowerShell pour chaque fichier. `-ExecutionPolicy Bypass` permet à un script à vous de s'exécuter sans changer la stratégie de tout l'ordinateur.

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

Une commande à vous lance le programme que vous indiquez avec vos droits, et ce programme peut faire tout ce qu'il fait, y compris modifier ou supprimer des fichiers. N'ajoutez que des commandes que vous comprenez.
