# 명령 실행하기

파일을 우클릭하거나 선택 바를 사용해 **명령 실행**을 고르면 선택한 파일에 대해 프로그램을 실행할 수 있습니다. 선택한 모든 파일의 종류에 맞는 명령만 제안됩니다. 무언가 실행되기 전에, 새 파일이 어디에 어떤 이름으로 쓰일지를 보여 주는 확인 창이 나오며, **실행**을 누르면 시작됩니다. 실행되는 동안 오른쪽 위의 알림과 상태 표시줄에 남은 개수와, 내장 ffmpeg를 쓰는 변환이 얼마나 진행되었는지가 표시됩니다. 알림은 모두 끝날 때까지 남아 있다가, 끝나면 결과를 알려 줍니다. 상태 표시줄을 클릭하면 실행 중인 것을 멈추거나, 새 파일을 폴더에서 보거나, 실패한 이유를 읽을 수 있습니다.

Meguri에는 휴대폰과 카메라로 녹화한 파일을 읽지 못하는 편집 소프트웨어(Linux용 DaVinci Resolve는 AAC 오디오를 디코딩하지 않습니다)를 위한 변환이 들어 있습니다. 동영상은 그대로 두는 **오디오를 PCM으로 변환 (MOV)**, 그리고 **DNxHR HQ로 변환 (MOV)**, **ProRes 422로 변환 (MOV)** 세 가지입니다. 각 변환은 원본 옆에 새 파일을 씁니다. 기존 파일을 덮어쓰는 일은 없으며, 대신 새 파일의 이름이 `clip (1).mov` 등이 됩니다.

**오디오를 PCM으로 변환 (MOV)** 명령은 동영상을 그대로 두므로, 휴대폰과 카메라가 녹화하는 H.264와 H.265에 알맞습니다. 웹에서 내려받은 동영상에 많은 VP9이나 AV1 동영상은 그대로 MOV에 넣을 수 없어서 이 명령이 실패합니다. 그럴 때는 동영상도 변환하는 **DNxHR HQ로 변환 (MOV)** 또는 **ProRes 422로 변환 (MOV)** 명령을 쓰세요.

## 나만의 명령

나만의 명령은 `commands.json`에 씁니다. **설정 → 명령 → 파일 열기**를 누르면 이 파일을 편집기에서 열며(없으면 먼저 만듭니다), Meguri는 저장할 때마다 파일을 다시 읽습니다. 같은 페이지에 읽어 들인 명령과, 건너뛴 명령이 있으면 그 이유가 나열됩니다. 한 명령에 실수가 있어도 그 명령만 건너뜁니다. **내 명령으로 복사**는 기본 명령을 파일에 추가하므로, 거기서부터 고쳐 쓸 수 있습니다.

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

- `id`: 명령에 붙이는 나만의 이름으로, 다른 명령과 겹치면 안 됩니다(`builtin.`으로 시작할 수 없습니다). `name`은 메뉴에 표시되는 이름입니다.
- `program`: `/usr/bin/magick`이나 `C:\Tools\tool.exe` 같은 프로그램의 전체 경로, 또는 Meguri에 들어 있는 것을 쓰려면 `{ffmpeg}` / `{ffprobe}`입니다. `magick`처럼 이름만 쓰면 찾지 않습니다.
- `args`: 인수로, 하나에 문자열 하나씩입니다. 셸을 거치지 않으므로 공백이나 따옴표가 들어간 파일 이름도 있는 그대로 하나의 인수로 프로그램에 전달됩니다. 프로그램은 파일이 있는 폴더에서 시작합니다.
- `run`: `"each"`는 파일마다 프로그램을 한 번씩 실행하고, `"all"`은 선택한 파일 전체로 한 번 실행합니다.
- `kinds`: 어떤 파일에 제안할지입니다: `"video"`, `"image"`, `"audio"`.
- `outputDir`(선택): `{output:…}`이 쓰는 위치입니다. 파일이 있는 폴더 안의 폴더(`"converted"`, `"converted/small"`)는 없으면 만들어집니다. 전체 경로나 `..`로 올라가는 상대 경로(`"../out"`)는 이미 있어야 합니다. 연결되지 않은 드라이브라면 시스템 디스크에 쓰는 대신 실행을 거부합니다. 지정하지 않으면 새 파일은 원본 옆에 만들어집니다.

`args` 안에서 다음은 파일을 나타냅니다.

- `{path}`: 전체 경로. `{dir}`: 파일이 있는 폴더. `{name}`: 파일 이름(`clip.mp4`). `{stem}`: 확장자를 뺀 이름(`clip`). `{ext}`: 점을 포함한 확장자(`.mp4`). 이것들은 `"run": "each"`가 필요합니다.
- `{output:.mov}`: 그 확장자를 가진 새 파일. Meguri는 프로그램이 숨겨진 임시 파일에 쓰게 하고, 프로그램이 성공했을 때만 원래 이름을 붙이므로, 실패하거나 멈춘 실행은 아무것도 남기지 않습니다. 명령 하나에 하나만 쓸 수 있으며, `"run": "each"`와 함께 씁니다.
- `{paths}`: 선택한 모든 파일로, 하나에 인수 하나씩이며 `"run": "all"`과 함께 씁니다. 독립된 인수여야 합니다.
- <code v-pre>{{</code>와 <code v-pre>}}</code>: 중괄호 자체.

`-`로 시작하는 이름은 프로그램이 옵션으로 받아들일 수 있고, `tcp:`나 `http:`처럼 시작하는 이름은 FFmpeg가 파일이 아닌 네트워크 주소로 읽을 수 있습니다. `{path}`는 안전하고, `{name}`도 단독으로 쓰면 안전합니다(Meguri가 앞에 `./`를 붙입니다). `{stem}`이나 더 긴 인수 안의 `{name}`은 안전하지 않습니다. 프로그램이 읽는 파일에는 `{path}`를 쓰고, 프로그램이 허용한다면 파일 인수 앞에 `--`를 넣으세요.

Windows에서 `.bat`과 `.cmd` 파일은 셸 없이 시작할 수 없으므로 거부됩니다. 대신 PowerShell 스크립트를 실행하세요: `"program": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`와 `"args": ["-File", "C:\\scripts\\tool.ps1", "{path}"]`.

## 예 {#command-examples}

각각 `commands` 목록에 붙여 넣을 명령입니다(두 개 사이에는 쉼표를 넣으세요). 같은 것을 하나 더 추가한다면 `id`를 바꾸세요.

### 내장 ffmpeg로

첫 프레임의 정지 이미지를 PNG로, 각 파일 옆의 `stills` 폴더에 저장합니다.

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

모든 편집기가 읽을 수 있는 WAV로 오디오만 추출합니다.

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

보내기 좋은 작은 사본: AAC 오디오를 쓰는 720p H.264로, `shared` 폴더에 만듭니다.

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

클립을 시계 방향으로 90도 돌립니다(`transpose=2`는 반대 방향으로 돌립니다). 오디오는 그대로 둡니다.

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

사진을 너비 최대 1920픽셀의 JPEG로, 모두 한 폴더에 만듭니다. 전체 경로는 이미 있어야 하므로 먼저 폴더를 만드세요.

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

### 다른 프로그램으로

프로그램 경로는 내 컴퓨터에서의 위치로 바꾸세요.

[HandBrakeCLI](https://handbrake.fr/docs/en/latest/cli/cli-options.html)의 프리셋 하나를 사용합니다.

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

[ImageMagick](https://imagemagick.org/script/command-line-processing.php)으로 긴 쪽이 최대 1600픽셀인 사진을 만듭니다(`>`는 더 작은 사진을 그대로 둡니다).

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

선택한 모든 파일을 한 번에 받는 나만의 스크립트(`"run": "all"`)입니다. 첫 줄에 `#!/bin/sh`가 있고 실행 권한을 준 파일은 그대로 실행됩니다. 스크립트는 원하는 것을 무엇이든 쓰므로, Meguri는 실행하기 전에 그 경로를 보여 줍니다.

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

Windows에서 파일마다 PowerShell 스크립트를 실행합니다. `-ExecutionPolicy Bypass`를 쓰면 컴퓨터 전체의 정책을 바꾸지 않고도 나만의 스크립트를 실행할 수 있습니다.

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

나만의 명령은 지정한 프로그램을 내 권한으로 실행하며, 그 프로그램은 파일을 바꾸거나 삭제하는 것을 포함해 할 수 있는 일은 무엇이든 합니다. 이해하는 명령만 추가하세요.
