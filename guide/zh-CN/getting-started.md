# 快速入门

从[下载页面](https://zabuton-app.github.io/meguri/)安装 Meguri，然后启动它。首次启动时媒体库是空的，界面会提示你添加一个文件夹。

## Debian 和 Ubuntu：用 APT 安装 {#apt}

在 Debian、Ubuntu 及其衍生发行版（x86-64）上，也可以从 Meguri 的 APT 软件源安装。只需添加一次软件源：

```bash
curl -fsSL https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton-archive-keyring.gpg \
  | sudo tee /usr/share/keyrings/zabuton-archive-keyring.gpg >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/zabuton-archive-keyring.gpg] https://github.com/zabuton-app/ packages/releases/download/index/" \
  | sudo tee /etc/apt/sources.list.d/zabuton.list
sudo apt update
sudo apt install meguri
```

之后，新版本会通过 `sudo apt update && sudo apt upgrade` 更新。签名密钥的指纹以及移除软件源的方法，请见 [zabuton-app/packages](https://github.com/zabuton-app/packages)。新版本发布后，最多可能需要一小时才会进入软件源。

## Fedora 和 openSUSE：用 dnf 或 zypper 安装 {#rpm}

在 Fedora 和 openSUSE（x86-64）上，也可以从 RPM 软件源安装 Meguri。在 Fedora 上，只需添加一次软件源：

```bash
sudo curl -fsSL -o /etc/yum.repos.d/zabuton.repo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo dnf install meguri
```

在 openSUSE 上：

```bash
sudo zypper addrepo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo zypper install meguri
```

dnf 和 zypper 只会在第一次询问是否信任签名密钥。之后，新版本会通过 `sudo dnf upgrade` 或 `sudo zypper update` 更新。添加软件源时，zypper 会提示 GPG 检查已禁用：软件包本身没有签名，但软件源的元数据有签名，其中包含每个软件包的校验和。签名密钥的指纹以及移除软件源的方法，请见 [zabuton-app/packages](https://github.com/zabuton-app/packages)。新版本发布后，最多可能需要一小时才会进入软件源。

## macOS：允许首次启动 {#macos-first-launch}

Meguri 没有经过 Apple 的公证（公证需要付费的开发者账号），因此 macOS 会在首次启动时弹出“Apple 无法验证……”的对话框并阻止启动。关闭对话框后，打开 **系统设置 → 隐私与安全性**，向下滚动，点击 Meguri 条目旁边的 **仍要打开**。这一步只需要做一次。如果 macOS 提示的是“已损坏，无法打开”，说明你使用的是 v0.1.0 或更早的版本——请下载最新版本后重试。

## 添加第一个文件夹

1. 点击左侧边栏中的 **+** 按钮（或空白界面上的提示），选择一个存放视频或照片的文件夹。
2. Meguri 会递归扫描该文件夹，并在后台开始生成缩略图。处理过程中会显示进度——项目一出现就可以开始浏览了。
3. 就这么简单。文件夹会被记住，以后每次启动时都会自动重新检查，找出新增、修改、移动或删除的文件。

首次启动时，宠物还会带你快速了解一下主界面，第一步是选择语言。按 <kbd>Esc</kbd> 可以跳过，之后也随时可以在 **设置 → 应用 → 教程** 中重新观看。

::: tip 你的文件是安全的
Meguri 只会*读取*你添加的文件夹。它从不修改、移动或删除你的媒体文件；它唯一会写入的，是你运行命令时生成的新文件（例如为剪辑软件转换的文件），放在原文件旁边或命令指定的文件夹中，详见[运行命令](./commands)。它创建的所有内容（缩略图、标签、数据库）都单独存放在它自己的应用数据文件夹中——详见[数据存放在哪里](./data)。
:::
