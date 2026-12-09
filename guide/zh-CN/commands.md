# 运行命令

右键点击文件，或使用选择栏，选择 **运行命令**，即可对选中的文件运行某个程序。只会提供所有选中文件都适用的命令。在运行任何操作之前，会有一个确认界面显示新文件将写入哪里以及它们的名称；点击 **运行** 开始。运行期间，右上角的通知和状态栏会显示还剩多少个，以及使用内置 ffmpeg 的转换进行到了哪里；通知会一直显示到全部结束，然后告诉你结果如何。点击状态栏可以停止某一个、在文件夹中显示某个新文件，或查看某一个失败的原因。

Meguri 自带了一些转换，供那些无法读取手机和相机所录内容的剪辑软件使用（Linux 上的 DaVinci Resolve 无法解码 AAC 音频）：**将音频转换为 PCM（MOV）**（保持视频不变）、**转换为 DNxHR HQ（MOV）** 和 **转换为 ProRes 422（MOV）**。每个转换都会在原文件旁边写入一个新文件。已有的文件永远不会被覆盖：新文件会改名为 `clip (1).mov` 之类的名称。

**将音频转换为 PCM（MOV）** 会保持视频不变，适合手机和相机录制的 H.264 和 H.265。VP9 或 AV1 视频（很多从网上下载的视频都是这种格式）无法原样放进 MOV，因此这个命令对它们会失败；请改用 **转换为 DNxHR HQ（MOV）** 或 **转换为 ProRes 422（MOV）**，它们也会转换视频。

## 你自己的命令

在 `commands.json` 中编写你自己的命令：**设置 → 命令 → 打开文件** 会在编辑器中打开它（如果不存在会先创建），每次保存时 Meguri 都会重新加载。同一页面会列出它读取到的命令，以及跳过了哪些命令和原因；某个命令中的错误只会导致跳过那一个命令。**复制到我的命令** 会把内置命令添加到这个文件中，方便在此基础上修改。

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

- `id`：你为命令起的名称，不能与其他命令重复（也不能以 `builtin.` 开头）。`name` 是菜单中显示的名称。
- `program`：程序的完整路径，例如 `/usr/bin/magick` 或 `C:\Tools\tool.exe`，或者用 `{ffmpeg}` / `{ffprobe}` 表示 Meguri 自带的程序。像 `magick` 这样只写名称是不会被查找的。
- `args`：参数，每个参数一个字符串。整个过程不经过 shell，因此带空格或引号的文件名会原样作为一个参数传给程序。程序会在文件所在的文件夹中启动。
- `run`：`"each"` 对每个文件运行一次程序；`"all"` 把所有选中的文件一起交给程序运行一次。
- `kinds`：为哪些文件提供该命令：`"video"`、`"image"`、`"audio"`。
- `outputDir`（可选）：`{output:…}` 的写入位置。文件所在文件夹中的子文件夹（`"converted"`、`"converted/small"`）不存在时会自动创建。完整路径，或用 `..` 向上的相对路径（`"../out"`），则必须已经存在：如果所在的驱动器没有连接，运行会被拒绝，而不会写到你的系统盘上。不指定时，新文件会放在原文件旁边。

在 `args` 中，以下占位符代表文件：

- `{path}`：完整路径。`{dir}`：所在文件夹。`{name}`：文件名（`clip.mp4`）。`{stem}`：不带扩展名的文件名（`clip`）。`{ext}`：带点的扩展名（`.mp4`）。这些都需要 `"run": "each"`。
- `{output:.mov}`：新文件，使用该扩展名。Meguri 会让程序先写入一个隐藏的临时文件，只有在程序成功后才给它正式的名称，因此失败或被停止的运行不会留下任何东西。每个命令只能有一个，并且需要 `"run": "each"`。
- `{paths}`：所有选中的文件，每个文件一个参数，需要 `"run": "all"`。它必须单独作为一个参数。
- <code v-pre>{{</code> 和 <code v-pre>}}</code>：表示花括号本身。

以 `-` 开头的名称可能会被程序当作选项，而以 `tcp:`、`http:` 等开头的名称可能会被 FFmpeg 当作网络地址而不是文件来读取。`{path}` 是安全的，单独使用的 `{name}` 也是安全的（Meguri 会在它前面加上 `./`）；`{stem}`，或者放在较长参数中的 `{name}`，则不安全。程序要读取的文件请使用 `{path}`；如果程序支持，请在文件参数之前加上 `--`。

在 Windows 上，`.bat` 和 `.cmd` 文件无法在没有 shell 的情况下启动，因此会被拒绝。请改为运行 PowerShell 脚本：`"program": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`，并使用 `"args": ["-File", "C:\\scripts\\tool.ps1", "{path}"]`。

## 示例 {#command-examples}

每个示例都是一条命令，粘贴到 `commands` 列表中即可（两条命令之间要加逗号）。如果要添加第二份副本，请修改它的 `id`。

### 使用内置的 ffmpeg

把第一帧保存为 PNG 静帧，放进每个文件旁边的 `stills` 文件夹。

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

只提取音频，保存为所有编辑软件都能读取的 WAV。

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

制作一个便于发送的较小副本：720p H.264 加 AAC 音频，放进 `shared` 文件夹。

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

把视频顺时针旋转四分之一圈（`transpose=2` 是向另一个方向旋转）；音频保持不变。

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

把照片缩小到最多 1920 像素宽，保存为 JPEG，全部放进同一个文件夹。完整路径必须已经存在：请先创建该文件夹。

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

### 使用其他程序

把程序路径改为它在你电脑上的位置。

使用 [HandBrakeCLI](https://handbrake.fr/docs/en/latest/cli/cli-options.html) 的某个预设。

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

使用 [ImageMagick](https://imagemagick.org/script/command-line-processing.php)，把照片的长边缩小到最多 1600 像素（`>` 会让较小的照片保持原样）。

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

你自己的脚本，一次性接收所有选中的文件（`"run": "all"`）：第一行写有 `#!/bin/sh` 并设为可执行的文件可以直接运行。它想写什么就写什么，因此 Meguri 会在运行前显示它的路径。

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

在 Windows 上，对每个文件运行一个 PowerShell 脚本。`-ExecutionPolicy Bypass` 可以让你自己的脚本运行，而无需更改整台电脑的执行策略。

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

你自己的命令会以你的权限运行你指定的程序，而该程序能做什么，它就会做什么，包括修改或删除文件。请只添加你理解的命令。
