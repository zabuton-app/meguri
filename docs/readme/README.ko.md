<div align="center">

<img src="../../logo/app-512.png" width="160" alt="Meguri 로고">

# Meguri

동영상, 사진, 오디오를 위한 로컬 우선 미디어 라이브러리.
스캔하고, 둘러보고, 검색하고, 재생하세요. 클라우드도 계정도 필요 없습니다.

[English](../../README.md) |
[日本語](./README.ja.md) |
[简体中文](./README.zh-CN.md) |
한국어 |
[Français](./README.fr.md) |
[Español](./README.es.md)

[![Release](https://img.shields.io/github/v/release/zabuton-app/meguri?include_prereleases)](https://github.com/zabuton-app/meguri/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-8a9a7b)

</div>

> 이 페이지는 요약본입니다. 전체 내용은 [영어 README](../../README.md)에, 사용 방법은 [사용자 가이드](https://zabuton-app.github.io/meguri/guide/ko/)에 있습니다.

디스크에는 이미 수천 개의 동영상과 사진, 노래가 있지만, 대부분은 다시 볼 일이 없을지도 모릅니다. 사라진 것이 아니라 눈에 띄지 않게 되었을 뿐입니다. Meguri는 그것들을 다시 만나게 해 주는 데스크톱 앱입니다. 폴더를 지정하고, 그 안을 거닐고, 찾은 것을 남기고, 나중에 다시 돌아오세요. 이 PC에서도, 휴대폰에서도, 다른 PC에서도 할 수 있습니다.

**Meguri**라는 이름은 ‘돌아다니다가 다시 돌아옴’을 뜻하는 일본어 ‘巡り(메구리)’에서 왔습니다. 추억 속을 거닐며 다시 만난다는 마음을 담았습니다.

https://github.com/user-attachments/assets/4f8890ff-a869-4a1d-864a-23fb45df1e51

[2분짜리 소개 영상](https://zabuton-app.github.io/meguri/#overview)(영어 자막, 소리 없음). [샘플 미디어 출처](../overview-video.md#credits)

## Meguri의 특징

- **가져오기가 필요 없습니다.** 폴더를 지정하면 그대로 라이브러리가 됩니다. 복사하거나 옮기지 않고, 정해진 폴더 구조도 요구하지 않습니다. 파일은 읽기만 하고 수정하지 않습니다.
- **검색만이 아니라 재발견을 위해.** 보고 싶은 것이 정해져 있다면 검색이 있습니다. 그렇지 않다면 디스커버리, 재생 목록, 타임라인이 있고, 잊고 있던 파일이 더 자주 나옵니다.
- **오직 당신의 것.** 라이브러리는 내 디스크에만 있습니다. 계정도, 클라우드도, 구독도 없고, 사용 정보를 전송하지도 않습니다. 모든 기능이 언제까지나 무료입니다.

## 거니는 방법

![Meguri 데모 — 디스커버리를 거닐고, 찾은 것을 남기고, 다시 돌아오기](../assets/demo.gif)

### 1. 폴더 지정하기

추가한 폴더는 하위 폴더까지 스캔되고, 다음 실행부터는 바뀐 부분만 처리합니다. 이동과 이름 변경은 파일 내용으로 추적하므로 태그와 별점이 파일을 따라갑니다. 동영상, 이미지, 오디오 모두 썸네일이 만들어지고, [자동 태그](https://zabuton-app.github.io/meguri/guide/ko/auto-tag)가 파일 이름과 폴더 이름을 태그로 바꿔 줍니다.

### 2. 거닐기

[디스커버리](https://zabuton-app.github.io/meguri/guide/ko/discovery)는 라이브러리에서 몇 개를 뽑아 하나씩 전체 화면으로 보여 줍니다. 오래 열지 않은 파일일수록 더 자주 나오고, 카드에는 선택된 이유도 표시됩니다.

![디스커버리 데모 — 전체 화면 추천과 장면 미리 보기 레일, 다시 뽑기](../assets/discover.gif)

컬렉션, 폴더, 검색 결과 등 어떤 목록이든 [재생 목록](https://zabuton-app.github.io/meguri/guide/ko/playlist)으로 알아서 이어 재생할 수 있습니다. [타임라인](https://zabuton-app.github.io/meguri/guide/ko/timeline), [필름스트립](https://zabuton-app.github.io/meguri/guide/ko/filmstrip), [그래프](https://zabuton-app.github.io/meguri/guide/ko/graph), [폴더](https://zabuton-app.github.io/meguri/guide/ko/folders) 등 둘러보는 방법도 다양합니다.

### 3. 남기기

마음에 드는 것에 표시를 남겨 두면 다음에 거닐 때 쉽게 다시 찾을 수 있습니다.

- [태그, 별점, 즐겨찾기](https://zabuton-app.github.io/meguri/guide/ko/tags)와 Markdown으로 쓰는 [메모](https://zabuton-app.github.io/meguri/guide/ko/notes)
- 동영상의 순간을 저장하는 [장면 북마크와 재생 기록](https://zabuton-app.github.io/meguri/guide/ko/bookmarks)
- [컬렉션](https://zabuton-app.github.io/meguri/guide/ko/collections)과 ‘나중에 보기’, 검색을 저장하는 스마트 컬렉션
- 선택한 파일의 [일괄 편집](https://zabuton-app.github.io/meguri/guide/ko/bulk-edit)과 여러 조건을 조합하는 [검색](https://zabuton-app.github.io/meguri/guide/ko/search)

### 4. 어디서나

[원격 접속](https://zabuton-app.github.io/meguri/guide/ko/remote)을 켜고 휴대폰으로 QR 코드를 스캔하면, 공유한 워크스페이스가 휴대폰 브라우저에서 열립니다. 같은 Wi-Fi에서도, [Tailscale](https://tailscale.com/download)을 통해 집 밖에서도 연결할 수 있습니다. [다른 PC의 라이브러리](https://zabuton-app.github.io/meguri/guide/ko/other-pcs)를 이 PC의 Meguri에서 열 수도 있습니다. 설정에서 켜면 휴대폰을 [이 PC 재생의 리모컨](https://zabuton-app.github.io/meguri/guide/ko/remote#remote-playback)으로도 쓸 수 있습니다.

<p align="center">
  <img src="../assets/phone.gif" alt="휴대폰 원격 접속 — 동영상을 열고, 프레임을 미리 보며 탐색하고, 밀어서 다음 파일로 이동" width="260">
</p>

이 밖에 이미지 비교, 명령 실행 등의 기능도 있습니다. 화면은 한국어, 영어, 일본어, 스페인어, 프랑스어, 중국어 간체를 지원합니다.

## 취향대로 꾸미기

색상뿐 아니라 Meguri의 모습 전체를 바꿀 수 있습니다. 기본 제공 테마(gruvbox, solarized, nord, catppuccin 등)를 고르거나, 밤하늘, 1990년대 데스크톱, 바닷속처럼 분위기까지 바꾸는 CSS 테마를 입혀 보세요. 모든 테마에 다크와 라이트가 있고, 페어링한 휴대폰도 데스크톱의 테마를 따릅니다.

|                                                             Candy                                                             |                                                         Aurora                                                         |                                                           Cyberpunk                                                           |
| :---------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------------------------------------------: |
|     [![Candy 테마(다크)를 적용한 Meguri](../assets/themes/candy-dark.png)](https://zabuton-app.github.io/meguri-themes/)      | [![Aurora 테마(다크)를 적용한 Meguri](../assets/themes/aurora-dark.png)](https://zabuton-app.github.io/meguri-themes/) | [![Cyberpunk 테마(다크)를 적용한 Meguri](../assets/themes/cyberpunk-dark.png)](https://zabuton-app.github.io/meguri-themes/)  |
|                                                         **Retro OS**                                                          |                                                        **Fuji**                                                        |                                                         **Aquarium**                                                          |
| [![Retro OS 테마(라이트)를 적용한 Meguri](../assets/themes/retro-os-light.png)](https://zabuton-app.github.io/meguri-themes/) | [![Fuji 테마(라이트)를 적용한 Meguri](../assets/themes/fuji-light.png)](https://zabuton-app.github.io/meguri-themes/)  | [![Aquarium 테마(라이트)를 적용한 Meguri](../assets/themes/aquarium-light.png)](https://zabuton-app.github.io/meguri-themes/) |

더 많은 테마를 [테마 갤러리](https://zabuton-app.github.io/meguri-themes/)에서 무료로 내려받을 수 있습니다. 직접 만들 수도 있습니다([Theming Meguri with CSS](../theming.md), 영어).

## 다운로드

| 플랫폼           | 설치 방법                                                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows          | [Microsoft Store](https://apps.microsoft.com/detail/9NRSM11RRH8Z) 또는 [GitHub Releases](https://github.com/zabuton-app/meguri/releases)의 설치 프로그램·포터블 버전 |
| macOS            | [GitHub Releases](https://github.com/zabuton-app/meguri/releases)의 dmg / zip(Apple Silicon, macOS 13 이상)                                                          |
| Debian, Ubuntu   | [APT 저장소](https://zabuton-app.github.io/meguri/guide/ko/getting-started#apt) 또는 deb                                                                             |
| Fedora, openSUSE | [RPM 저장소](https://zabuton-app.github.io/meguri/guide/ko/getting-started#rpm) 또는 rpm                                                                             |
| Arch Linux       | AUR의 [meguri-bin](https://aur.archlinux.org/packages/meguri-bin)                                                                                                    |
| 기타 Linux       | [GitHub Releases](https://github.com/zabuton-app/meguri/releases)의 AppImage(glibc 2.28 이상)                                                                        |

Meguri는 v0.18.0부터 Apple의 공증을 받았습니다. 이전 버전은 [macOS에서 처음 실행](https://zabuton-app.github.io/meguri/guide/ko/getting-started#macos-first-launch)을 참고하세요.

## 개인정보 보호

- **사용 정보를 수집하거나 분석하지 않습니다.** 파일 이름, 태그, 검색어, 재생 기록 등 라이브러리에 관한 정보는 Meguri 프로젝트나 제3자에게 전송되지 않습니다.
- **자동으로 이루어지는 외부 요청은 업데이트 확인뿐입니다.** GitHub에 최신 릴리스를 물어봅니다. 앱 이름과 버전만 보내지만, GitHub에는 IP 주소가 보입니다. **설정 → 앱 → 업데이트**에서 **자동으로 확인**을 끄면 멈춥니다.
- **원격 접속과 다른 PC 연결은 직접 켜기 전까지 꺼져 있습니다.** 켜더라도 페어링한 기기와만 통신하며, 저희 서버를 거치지 않습니다.

페어링한 기기에 무엇이 보이는지 등 자세한 내용은 [영어 README의 Privacy](../../README.md#privacy)를 참고하세요.

## 언제까지나 무료

Meguri는 무료 오픈 소스 소프트웨어이며 앞으로도 그럴 것입니다. 유료 요금제도 광고도 없습니다.

문제 보고, 아이디어, 번역 개선 등 어떤 참여든 환영합니다. 아이디어와 의견은 [Discussions](https://github.com/zabuton-app/meguri/discussions)에, 문제는 [Issues](https://github.com/zabuton-app/meguri/issues)에 남겨 주세요. 개발에 참여하려면 [CONTRIBUTING.md](../../CONTRIBUTING.md)(영어)를 읽어 주세요.

## 라이선스

[MIT](../../LICENSE). Meguri는 어떠한 보증 없이 있는 그대로 제공됩니다. 자세한 내용은 [영어 README의 Disclaimer](../../README.md#disclaimer)를 참고하세요.
