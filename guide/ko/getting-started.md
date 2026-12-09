# 시작하기

[다운로드 페이지](https://zabuton-app.github.io/meguri/)에서 Meguri를 설치한 뒤
실행합니다. 처음 실행하면 라이브러리가 비어 있고, 폴더를 추가하라는 화면이
나타납니다.

## Debian과 Ubuntu: APT로 설치하기 {#apt}

Debian, Ubuntu와 그 파생 배포판(x86-64)에서는 APT 저장소에서도 Meguri를 설치할 수 있습니다. 처음 한 번만 저장소를 추가합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton-archive-keyring.gpg \
  | sudo tee /usr/share/keyrings/zabuton-archive-keyring.gpg >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/zabuton-archive-keyring.gpg] https://github.com/zabuton-app/ packages/releases/download/index/" \
  | sudo tee /etc/apt/sources.list.d/zabuton.list
sudo apt update
sudo apt install meguri
```

이후에는 `sudo apt update && sudo apt upgrade`로 새 버전을 받습니다. 서명 키의 지문과 저장소를 제거하는 방법은 [zabuton-app/packages](https://github.com/zabuton-app/packages)를 참고하세요. 새 버전이 릴리스된 뒤 저장소에 반영되기까지 최대 1시간이 걸릴 수 있습니다.

## Fedora와 openSUSE: dnf 또는 zypper로 설치하기 {#rpm}

Fedora와 openSUSE(x86-64)에서는 RPM 저장소에서도 Meguri를 설치할 수 있습니다. Fedora에서는 저장소를 한 번만 추가합니다.

```bash
sudo curl -fsSL -o /etc/yum.repos.d/zabuton.repo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo dnf install meguri
```

openSUSE에서는 다음과 같습니다.

```bash
sudo zypper addrepo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo zypper install meguri
```

dnf와 zypper는 서명 키를 신뢰할지 처음 한 번만 묻습니다. 이후에는 `sudo dnf upgrade` 또는 `sudo zypper update`로 새 버전을 받습니다. 저장소를 추가할 때 zypper는 GPG 검사가 꺼져 있다는 경고를 표시합니다. 패키지 자체에는 서명하지 않지만 저장소 메타데이터에는 서명이 있고, 그 안에 각 패키지의 체크섬이 들어 있습니다. 서명 키의 지문과 저장소를 제거하는 방법은 [zabuton-app/packages](https://github.com/zabuton-app/packages)를 참고하세요. 새 버전이 릴리스된 뒤 저장소에 반영되기까지 최대 1시간이 걸릴 수 있습니다.

## macOS: 처음 실행 허용하기 {#macos-first-launch}

Meguri는 Apple의 공증(notarization)을 받지 않았기 때문에(유료 개발자 계정이
필요합니다) macOS가 처음 실행을 막고 "Apple이 확인할 수 없습니다…"라는 대화
상자를 띄웁니다. 대화 상자를 닫고 **시스템 설정 → 개인정보 보호 및 보안**을 연
다음, 아래로 스크롤해 Meguri 항목 옆의 **그래도 열기**를 클릭합니다. 이 작업은
한 번만 하면 됩니다. macOS가 대신 "_손상되었기 때문에 열 수 없습니다_"라고 표시하면
v0.1.0 이전의 빌드를 사용하고 있는 것입니다. 최신 릴리스를 내려받아 다시 시도하세요.

## 첫 폴더 추가하기

1. 왼쪽 사이드바의 **+** 버튼(또는 빈 화면의 안내)을 클릭하고 동영상이나 사진이
   들어 있는 폴더를 고릅니다.
2. Meguri가 폴더를 하위 폴더까지 스캔하고 백그라운드에서 썸네일을 만들기
   시작합니다. 작업하는 동안 진행 상황이 표시되며, 항목이 나타나는 대로 바로
   둘러볼 수 있습니다.
3. 이것으로 끝입니다. 폴더는 기억되며, 이후 실행할 때마다 새로 생기거나, 바뀌거나,
   옮겨지거나, 삭제된 파일이 있는지 자동으로 다시 확인합니다.

처음 실행하면 펫이 언어 선택부터 시작하는 메인 화면 짧은 안내도 제안합니다.
<kbd>Esc</kbd>로 건너뛸 수 있고, **설정 → 앱 → 튜토리얼**에서 언제든 다시 볼 수
있습니다.

::: tip 파일은 안전합니다
Meguri는 추가한 폴더를 _읽기만_ 합니다. 미디어 파일을 수정하거나, 옮기거나,
삭제하는 일은 절대 없습니다. 유일하게 쓰는 것은 명령을 실행했을 때 그 명령이
만드는 새 파일(편집 소프트웨어용 변환 등)이며, 원본 옆이나 명령이 지정한 폴더에
만들어집니다. [명령 실행하기](./commands)를 참고하세요. Meguri가 만드는 모든 것
(썸네일, 태그, 데이터베이스)은 별도의 앱 데이터 폴더에 저장됩니다.
[데이터가 저장되는 위치](./data)를 참고하세요.
:::
