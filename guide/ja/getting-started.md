# はじめに

[ダウンロードページ](https://zabuton-app.github.io/meguri/)からMeguriをインストールして、起動します。初めて起動したときはライブラリが空で、フォルダの追加を促す画面が表示されます。

## DebianとUbuntu：APTでインストールする {#apt}

Debian・Ubuntuとその派生ディストリビューション（x86-64）では、APTのリポジトリからもインストールできます。最初に1回だけ、リポジトリを追加します。

```bash
curl -fsSL https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton-archive-keyring.gpg \
  | sudo tee /usr/share/keyrings/zabuton-archive-keyring.gpg >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/zabuton-archive-keyring.gpg] https://github.com/zabuton-app/ packages/releases/download/index/" \
  | sudo tee /etc/apt/sources.list.d/zabuton.list
sudo apt update
sudo apt install meguri
```

以降は、`sudo apt update && sudo apt upgrade`で新しいバージョンに更新されます。署名鍵のフィンガープリントとリポジトリの削除方法は、[zabuton-app/packages](https://github.com/zabuton-app/packages)を見てください。新しいバージョンがリポジトリに届くまで、リリースから最大1時間かかることがあります。

## FedoraとopenSUSE：dnfかzypperでインストールする {#rpm}

FedoraとopenSUSE（x86-64）では、RPMのリポジトリからもインストールできます。Fedoraでは、最初に1回だけリポジトリを追加します。

```bash
sudo curl -fsSL -o /etc/yum.repos.d/zabuton.repo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo dnf install meguri
```

openSUSEでは次のとおりです。

```bash
sudo zypper addrepo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo zypper install meguri
```

dnfとzypperは、署名鍵を信頼するか最初に1回だけ確認します。以降は、`sudo dnf upgrade`または`sudo zypper update`で新しいバージョンに更新されます。リポジトリを追加するとき、zypperは「GPGのチェックが無効になっている」という警告を表示します。パッケージそのものには署名していませんが、リポジトリのメタデータには署名があり、そこに各パッケージのチェックサムが入っています。署名鍵のフィンガープリントとリポジトリの削除方法は、[zabuton-app/packages](https://github.com/zabuton-app/packages)を見てください。新しいバージョンがリポジトリに届くまで、リリースから最大1時間かかることがあります。

## macOS：初回起動を許可する {#macos-first-launch}

MeguriはAppleの公証を受けていない（公証には有料の開発者アカウントが必要です）ため、macOSは初回起動を「Appleは…を検証できませんでした」というダイアログで止めます。ダイアログを閉じてから**システム設定 → プライバシーとセキュリティ**を開き、下までスクロールして、Meguriの項目の横にある**このまま開く**をクリックしてください。これが必要なのは最初の1回だけです。macOSが代わりに _「壊れているため開けません」_ と表示する場合は、v0.1.0以前のビルドを使っています。最新のリリースをダウンロードして、もう一度試してください。

## 最初のフォルダを追加する

1. 左のサイドバーの<strong>+</strong>ボタン（または空の画面の案内）をクリックして、動画や写真が入ったフォルダを選びます。
2. Meguriはフォルダの中を階層をたどってスキャンし、バックグラウンドでサムネイルを作り始めます。処理中は進み具合が表示されます。項目が出てきたものから、すぐに見始められます。
3. これで完了です。フォルダは記憶され、次回以降の起動のたびに、新しいファイル・変更されたファイル・移動したファイル・削除されたファイルがないか自動で確かめます。

初回起動時には、ペットがメイン画面の短い案内もしてくれます。最初に言語を選ぶところから始まります。<kbd>Esc</kbd>で飛ばせるほか、**設定 → アプリ → チュートリアル**からいつでももう一度見られます。

::: tip ファイルは安全です
Meguriは追加したフォルダを _読む_ だけです。メディアファイルを変更・移動・削除することはありません。書き込むのは、コマンドを実行したときにそのコマンドが作る新しいファイル（編集ソフト向けの変換など）だけで、元のファイルの隣か、コマンドで指定したフォルダに作られます。詳しくは[コマンドを実行する](./commands)を見てください。Meguriが作るもの（サムネイル、タグ、データベース）はすべて、専用のアプリデータフォルダに別に保存されます。[データの保存場所](./data)を見てください。
:::
