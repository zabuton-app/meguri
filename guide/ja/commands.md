# コマンドを実行する

ファイルを右クリックするか選択バーを使って、**コマンドを実行**を選ぶと、選んだファイルに対してプログラムを実行できます。表示されるのは、選んだファイルすべての種類に合うコマンドだけです。実行の前に確認が表示され、新しいファイルがどこに、どんな名前で書き出されるかがわかります。**実行**で始まります。実行中は、右上の通知とステータスバーに、残りの数と、同梱のffmpegによる変換がどこまで進んだかが表示されます。通知はすべて終わるまで表示され、最後にどうなったかを伝えます。ステータスバーをクリックすると、実行を中止したり、新しいファイルをフォルダで表示したり、失敗した理由を読んだりできます。

Meguriには、スマホやカメラで撮ったものを読めない編集ソフト向けの変換が付いています（Linux版のDaVinci ResolveはAACの音声をデコードできません）。映像はそのままにする**音声をPCMに変換（MOV）**、**DNxHR HQに変換（MOV）**、<strong>ProRes 422に変換（MOV）</strong>です。どれも元のファイルの隣に新しいファイルを書き出します。既存のファイルを上書きすることはなく、代わりに`clip (1).mov`のような名前になります。

<strong>音声をPCMに変換（MOV）</strong>は映像をそのままにするので、スマホやカメラが記録するH.264やH.265に向いています。ウェブからダウンロードした動画に多いVP9やAV1の映像は、そのままではMOVに入れられないため、このコマンドは失敗します。映像も変換する<strong>DNxHR HQに変換（MOV）</strong>か<strong>ProRes 422に変換（MOV）</strong>を使ってください。

## 自分のコマンド

自分のコマンドは`commands.json`に書きます。**設定 → コマンド → ファイルを開く**で（なければ作ってから）エディタで開き、保存するたびにMeguriが読み込み直します。同じページに、読み込んだコマンドと、読み飛ばしたものがあればその理由が並びます。1つのコマンドに間違いがあっても、読み飛ばされるのはそのコマンドだけです。**マイコマンドにコピー**で組み込みのコマンドをファイルに追加でき、そこから書き換えられます。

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

- `id`：コマンドに付ける自分用の名前で、ほかのコマンドと重ならないもの（`builtin.`で始まらないもの）。`name`はメニューに表示される名前です。
- `program`：プログラムのフルパス。`/usr/bin/magick`や`C:\Tools\tool.exe`のように書くか、Meguriに同梱のものは`{ffmpeg}` / `{ffprobe}`と書きます。`magick`のような名前だけのものは探しません。
- `args`：引数。1つずつ文字列で書きます。シェルを通さないので、スペースや引用符を含むファイル名も、そのまま1つの引数としてプログラムに渡ります。プログラムはファイルのあるフォルダで起動します。
- `run`：`"each"`はファイルごとに1回ずつプログラムを実行します。`"all"`は選んだファイル全部を渡して1回だけ実行します。
- `kinds`：どのファイルに対してコマンドを出すか。`"video"`、`"image"`、`"audio"`です。
- `outputDir`（省略可）：`{output:…}`の書き出し先。ファイルのあるフォルダの中のフォルダ（`"converted"`、`"converted/small"`）は、なければ作られます。フルパスや、`..`で上に上がる相対パス（`"../out"`）は、存在している必要があります。つながっていないドライブを指していると、システムのディスクに書き込んでしまわないよう、実行を断ります。省略すると、新しいファイルは元のファイルの隣に作られます。

`args`の中では、次のものがファイルを表します。

- `{path}`：フルパス。`{dir}`：ファイルのあるフォルダ。`{name}`：ファイル名（`clip.mp4`）。`{stem}`：拡張子を除いた名前（`clip`）。`{ext}`：ドットつきの拡張子（`.mp4`）。これらには`"run": "each"`が必要です。
- `{output:.mov}`：その拡張子の新しいファイル。Meguriはプログラムに隠しの一時ファイルを書かせ、プログラムが成功してはじめて本来の名前を付けるので、失敗したり中止したりした実行は何も残しません。1つのコマンドに1つまでで、`"run": "each"`で使います。
- `{paths}`：選んだファイル全部。1ファイルが1つの引数になり、`"run": "all"`で使います。単独の引数として書く必要があります。
- <code v-pre>{{</code>と<code v-pre>}}</code>：波かっこそのもの。

`-`で始まる名前は、プログラムにオプションと受け取られることがあります。また`tcp:`や`http:`のように始まる名前は、FFmpegにファイルではなくネットワーク上のアドレスとして読まれることがあります。`{path}`は安全で、単独で書いた`{name}`も安全です（Meguriが前に`./`を付けます）。`{stem}`や、長い引数の一部にした`{name}`は安全ではありません。プログラムが読み込むファイルには`{path}`を使い、プログラムが対応していれば、ファイルの引数の前に`--`を置いてください。

Windowsでは、`.bat`や`.cmd`のファイルはシェルなしでは起動できないため、断られます。代わりにPowerShellのスクリプトを実行してください：`"program": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`に`"args": ["-File", "C:\\scripts\\tool.ps1", "{path}"]`です。

## 例 {#command-examples}

どれも`commands`のリストに貼り付けて使うコマンドです（2つ並べるときは間にカンマを入れます）。同じものを2つ目として追加するときは、`id`を変えてください。

### 同梱のffmpegで

最初のコマの静止画をPNGで、各ファイルの隣の`stills`フォルダに。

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

音声だけを、どの編集ソフトでも読めるWAVで。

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

送るための小さなコピー。AAC音声つきの720pのH.264で、`shared`フォルダに。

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

クリップを時計回りに90度回転（`transpose=2`で反対向きに回ります）。音声はそのままです。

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

写真を幅1920ピクセル以内のJPEGにして、全部を1つのフォルダに。フルパスは存在している必要があるので、先にフォルダを作っておきます。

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

### ほかのプログラムで

プログラムのパスは、自分のパソコンでの場所に書き換えてください。

[HandBrakeCLI](https://handbrake.fr/docs/en/latest/cli/cli-options.html)で、そのプリセットの1つを使います。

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

[ImageMagick](https://imagemagick.org/script/command-line-processing.php)で、写真を長い辺が1600ピクセル以内になるようにします（`>`で、それより小さいものはそのままにします）。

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

自分のスクリプトに、選んだファイルを全部まとめて渡します（`"run": "all"`）。1行目に`#!/bin/sh`があり、実行権限を付けたファイルなら、そのまま実行できます。スクリプトは好きなものを書き出すので、Meguriは実行の前にそのパスを表示します。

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

Windowsで、ファイルごとにPowerShellのスクリプトを実行します。`-ExecutionPolicy Bypass`を付けると、パソコン全体のポリシーを変えずに自分のスクリプトを実行できます。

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

自分のコマンドは、指定したプログラムを自分の権限で実行します。そのプログラムは、ファイルの変更や削除も含め、できることは何でもします。中身を理解しているコマンドだけを追加してください。
