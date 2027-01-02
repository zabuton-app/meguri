<div align="center">

<img src="../../logo/app-512.png" width="160" alt="Meguriのロゴ">

# Meguri

動画・写真・音声のための、ローカルファーストなメディアライブラリ。
スキャンして、眺めて、探して、再生する。クラウドもアカウントも不要。

[English](../../README.md) |
日本語 |
[简体中文](./README.zh-CN.md) |
[한국어](./README.ko.md) |
[Français](./README.fr.md) |
[Español](./README.es.md)

[![Release](https://img.shields.io/github/v/release/zabuton-app/meguri?include_prereleases)](https://github.com/zabuton-app/meguri/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-8a9a7b)

</div>

> このページは要約版です。すべての内容は[英語版のREADME](../../README.md)に、使い方は[ユーザーガイド](https://zabuton-app.github.io/meguri/guide/ja/)にあります。

ディスクには、何千もの動画や写真や曲がすでに入っています。そのほとんどは、もう二度と見ないままかもしれません。なくなったわけではなく、目に入らなくなっただけです。Meguriは、それらにもう一度出会うためのデスクトップアプリです。フォルダを指して、中を巡り、見つけたものを残して、また戻ってくる。このPCからでも、スマホからでも、もう1台のPCからでも。

名前は日本語の「巡り」から取りました。思い出の中を巡り歩いて、もう一度出会う、という気持ちを込めています。

https://github.com/user-attachments/assets/4f8890ff-a869-4a1d-864a-23fb45df1e51

[2分間の紹介動画](https://zabuton-app.github.io/meguri/#overview)（英語字幕、音声なし）。[素材のクレジット](../overview-video.md#credits)

## Meguriの特徴

- **取り込みは不要。** フォルダを指すだけで、そのままライブラリになります。コピーも移動もせず、決まったフォルダ構成も求めません。ファイルは読むだけで、書き換えません。
- **探すためだけでなく、また出会うために。** 見たいものが決まっているなら検索を。決まっていないなら、ディスカバリー、プレイリスト、タイムラインを。忘れていたものほど出てきやすくなっています。
- **あなただけのもの。** ライブラリは自分のディスクの中だけにあります。アカウントもクラウドもサブスクリプションもなく、利用状況の送信もしません。すべての機能がずっと無料です。

## 巡り方

![Meguriのデモ。ディスカバリーを巡り、見つけたものを残し、また戻ってくる](../assets/demo.gif)

### 1. フォルダを指す

追加したフォルダはサブフォルダまでスキャンされ、次の起動からは変わった分だけが読み込まれます。移動や名前の変更は中身で追跡するので、タグや評価はファイルについていきます。サムネイルは動画・画像・音声のすべてに作られ、[自動タグ付け](https://zabuton-app.github.io/meguri/guide/ja/auto-tag)がファイル名やフォルダ名をタグに変えます。

### 2. 巡る

[ディスカバリー](https://zabuton-app.github.io/meguri/guide/ja/discovery)は、ライブラリから何本かを選んで1本ずつ全画面で見せます。長く開いていないものほど選ばれやすく、選ばれた理由もカードに表示されます。

![ディスカバリーのデモ。全画面のカードとシーンプレビューのレール、引き直し](../assets/discover.gif)

コレクション、フォルダ、検索結果など、どんな一覧も[プレイリスト](https://zabuton-app.github.io/meguri/guide/ja/playlist)として流しっぱなしで再生できます。[タイムライン](https://zabuton-app.github.io/meguri/guide/ja/timeline)、[フィルムストリップ](https://zabuton-app.github.io/meguri/guide/ja/filmstrip)、[グラフ](https://zabuton-app.github.io/meguri/guide/ja/graph)、[フォルダ](https://zabuton-app.github.io/meguri/guide/ja/folders)など、眺め方もいろいろあります。

### 3. 残す

気になったものには印を付けておけば、次に巡るときの道しるべになります。

- [タグ・評価・お気に入り](https://zabuton-app.github.io/meguri/guide/ja/tags)と、Markdownで書ける[メモ](https://zabuton-app.github.io/meguri/guide/ja/notes)
- 動画の場面を残せる[シーンブックマークと再生履歴](https://zabuton-app.github.io/meguri/guide/ja/bookmarks)
- [コレクション](https://zabuton-app.github.io/meguri/guide/ja/collections)と「後で見る」、検索を保存するスマートコレクション
- 選んだファイルの[まとめて編集](https://zabuton-app.github.io/meguri/guide/ja/bulk-edit)と、条件を組み合わせられる[検索](https://zabuton-app.github.io/meguri/guide/ja/search)

### 4. どこからでも

[リモートアクセス](https://zabuton-app.github.io/meguri/guide/ja/remote)をオンにしてQRコードを読み取ると、共有したワークスペースをスマホのブラウザーで見られます。同じWi-Fiでも、[Tailscale](https://tailscale.com/download)を使って外出先からでもつながります。[ほかのPCのライブラリ](https://zabuton-app.github.io/meguri/guide/ja/other-pcs)を、このPCのMeguriから開くこともできます。設定でオンにすれば、スマホを[このPCの再生のリモコン](https://zabuton-app.github.io/meguri/guide/ja/remote#remote-playback)にもできます。

<p align="center">
  <img src="../assets/phone.gif" alt="スマホからのリモートアクセス。動画を開き、フレームを見ながらシークし、スワイプで次のファイルへ" width="260">
</p>

このほか、画像の比較、コマンドの実行なども使えます。画面は日本語、英語、スペイン語、フランス語、韓国語、簡体字中国語に対応しています。

## 好きな見た目に

色だけでなく、Meguriの見た目をまるごと着せ替えられます。組み込みのテーマ（gruvbox、solarized、nord、catppuccinなど）のほかに、夜空や1990年代のデスクトップ、海の底など、雰囲気ごと変わるCSSテーマがあります。どのテーマにもダークとライトがあり、ペアリングしたスマホの見た目も一緒に変わります。

|                                                          Candy                                                           |                                                       Aurora                                                        |                                                         Cyberpunk                                                         |
| :----------------------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------------------------: |
|    [![Candyテーマ（ダーク）のMeguri](../assets/themes/candy-dark.png)](https://zabuton-app.github.io/meguri-themes/)     | [![Auroraテーマ（ダーク）のMeguri](../assets/themes/aurora-dark.png)](https://zabuton-app.github.io/meguri-themes/) | [![Cyberpunkテーマ（ダーク）のMeguri](../assets/themes/cyberpunk-dark.png)](https://zabuton-app.github.io/meguri-themes/) |
|                                                       **Retro OS**                                                       |                                                      **Fuji**                                                       |                                                       **Aquarium**                                                        |
| [![Retro OSテーマ（ライト）のMeguri](../assets/themes/retro-os-light.png)](https://zabuton-app.github.io/meguri-themes/) |  [![Fujiテーマ（ライト）のMeguri](../assets/themes/fuji-light.png)](https://zabuton-app.github.io/meguri-themes/)   | [![Aquariumテーマ（ライト）のMeguri](../assets/themes/aquarium-light.png)](https://zabuton-app.github.io/meguri-themes/)  |

ほかのテーマも[テーマギャラリー](https://zabuton-app.github.io/meguri-themes/)から無料でダウンロードできます。自分で作ることもできます（[Theming Meguri with CSS](../theming.md)、英語）。

## ダウンロード

| プラットフォーム | 入手方法                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows          | [Microsoft Store](https://apps.microsoft.com/detail/9NRSM11RRH8Z)、または[GitHub Releases](https://github.com/zabuton-app/meguri/releases)のインストーラー・ポータブル版 |
| macOS            | [GitHub Releases](https://github.com/zabuton-app/meguri/releases)のdmg・zip（Appleシリコン、macOS 13以降）                                                               |
| Debian・Ubuntu   | [APTリポジトリ](https://zabuton-app.github.io/meguri/guide/ja/getting-started#apt)、またはdeb                                                                            |
| Fedora・openSUSE | [RPMリポジトリ](https://zabuton-app.github.io/meguri/guide/ja/getting-started#rpm)、またはrpm                                                                            |
| Arch Linux       | AURの[meguri-bin](https://aur.archlinux.org/packages/meguri-bin)                                                                                                         |
| そのほかのLinux  | [GitHub Releases](https://github.com/zabuton-app/meguri/releases)のAppImage（glibc 2.28以降）                                                                            |

Meguriはv0.18.0からAppleの公証を受けています。それより前のバージョンについては、[macOSでの初回起動](https://zabuton-app.github.io/meguri/guide/ja/getting-started#macos-first-launch)を見てください。

## プライバシー

- **計測も解析もしません。** ファイル名、タグ、検索語、再生履歴など、ライブラリの情報がMeguriのプロジェクトや第三者に送られることはありません。
- **自動の外部通信は更新の確認だけです。** GitHubに最新のリリースを問い合わせます。送るのはアプリ名とバージョンだけですが、GitHubにはIPアドレスが見えます。**設定 → アプリ → アップデート**の**自動で確認する**をオフにすれば止まります。
- **リモートアクセスとほかのPCへの接続は、自分でオンにするまで動きません。** オンにしてもつながるのはペアリングした端末だけで、私たちのサーバーは経由しません。

ペアリングした端末に何が見えるかなど、詳しくは[英語版のPrivacy](../../README.md#privacy)を見てください。

## ずっと無料

Meguriは無料のオープンソースソフトウェアで、これからもそうです。有料プランも広告もありません。

不具合の報告、アイデア、翻訳の改善など、どんな参加も歓迎します。アイデアや感想は[Discussions](https://github.com/zabuton-app/meguri/discussions)へ、不具合は[Issues](https://github.com/zabuton-app/meguri/issues)へどうぞ。開発に参加するときは[CONTRIBUTING.md](../../CONTRIBUTING.md)（英語）を読んでください。

## ライセンス

[MIT](../../LICENSE)。Meguriは無保証で提供されます。詳しくは[英語版のDisclaimer](../../README.md#disclaimer)を見てください。
