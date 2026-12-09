---
name: ios-appium-wda
description: iPhone·iPad 실기기를 Appium XCUITest driver와 WebDriverAgent(WDA)로 자동화한다. 로컬 설치, WDA 서명 빌드, 세션 생성, 버튼 조작·잠금·해제·앱 상태 확인, 시스템 알림 처리, 오류 진단, 정리에 사용한다. Appium, WDA, WebDriverAgent, 실기기 UI 자동화, `mobile: lock`, 기기 잠금·백그라운드 측정 자동화를 언급하면 사용한다. Simulator 전용 XCUITest 대상 작성에는 사용하지 않는다.
---

# Appium + WDA 실기기 자동화

반복되는 실기기 조작(버튼, 잠금·해제, 앱 상태 확인, 설정 변경)은 Appium + WDA로 한다.
WDA는 iOS 변화에 upstream이 대응한다. 예: iOS 27에서 XCTest `pressLockButton`과 짧은 HID
power 이벤트는 잠그지 않았지만, WDA `fb_lockScreen`은 HID power를 0.5초 눌러 잠갔다.
그래서 같은 기능을 자체 XCUITest 러너로 다시 만들지 않는다. 기존 `XCUITest` UI 테스트 대상은 그대로 둔다.

## 0. 프로젝트 값을 고정한다

먼저 프로젝트의 `AGENTS.md`·ADR·README에서 기존 Appium 설치 위치, WDA 번들 ID, 포트를 찾는다.
있으면 그 값을 재사용하고, 없으면 아래 기본값으로 정해 프로젝트 문서에 기록한다.

| 변수 | 뜻 | 기본값 |
| --- | --- | --- |
| `APPIUM_DIR` | gitignore된 프로젝트 로컬 설치 위치 | `<repo>/.build/appium` |
| `APPIUM_HOME` | driver 설치 위치 | `$APPIUM_DIR/home` |
| `WDA_BUILD` | WDA DerivedData | `$APPIUM_DIR/wda-build` |
| `UDID` | 대상 기기 | `xcrun devicectl list devices`로 확인 |
| `TEAM_ID` | 서명 팀 | Xcode 계정의 Team ID |
| `WDA_BUNDLE_ID` | WDA 번들 ID | `<역도메인>.appium.WebDriverAgentRunner` |
| `APPIUM_URL` / `WDA_LOCAL_PORT` / `MJPEG_PORT` | 기기별 포트 | `4725` / `8105` / `9105` |

UDID와 Team ID는 환경변수로만 전달한다. 커밋하는 스크립트·보고서·공개 저장소에는 값을 쓰지 않는다.

## 1. 사전 점검

모든 항목을 확인한 뒤에 다음 단계로 간다.

- **기기**: `xcrun devicectl list devices`에서 대상이 연결·페어링됐고 Developer Mode가 켜졌는지,
  현재 OS 버전을 기록한다. OS 업데이트·재부팅 뒤에는 신뢰·자동화 허용 창이 다시 뜰 수 있다.
- **앱 슬롯**: 무료 Personal Team은 기기당 앱 3개까지다. WDA가 한 자리를 쓴다. 자리가 없으면
  어떤 앱을 지울지 사용자에게 묻는다. 이전 승인을 다른 앱 삭제로 넓히지 않는다.
- **암호**: 무인 잠금·해제는 기기 암호 OFF에서만 된다. 암호를 켜거나 끄면 호스트 신뢰가
  초기화된다. 암호 ON 측정이 필요하면 해제 방법을 계약에 따로 정한다.
- **자동 잠금**: 무인 측정 전에 설정의 자동 잠금을 "안 함"으로 두고 값을 읽어 확인한다.
  WDA 세션은 idle 타이머를 초기화하지 않으므로 측정 중에 기기가 잠길 수 있다.
- **Mac 화면 잠금**: 잠긴 Mac에서 `-allowProvisioning*` 서명 빌드를 하다 Xcode 계정이 사라진
  사례가 있다(`No Accounts`). 잠긴 상태에서는 provisioning 인자를 빼고 받아 둔 프로파일로만
  서명하며, 빌드 전후 Xcode 계정 수를 비교한다.
- **기존 프로세스**: `lsof -nP -iTCP:<port> -sTCP:LISTEN`과
  `pgrep -fl 'appium|WebDriverAgent|xcodebuild'`로 이미 도는 서버·WDA를 찾는다. 자기 것이면
  재사용하고, 다른 작업의 프로세스는 건드리지 않는다.

## 2. 프로젝트 로컬에 설치한다

```sh
mkdir -p "$APPIUM_HOME" && cd "$APPIUM_DIR"
npm init -y >/dev/null && npm install appium@3
APPIUM_HOME="$APPIUM_HOME" ./node_modules/.bin/appium driver install xcuitest
APPIUM_HOME="$APPIUM_HOME" ./node_modules/.bin/appium driver list --installed
```

설치한 Appium·driver 버전을 기록한다. 전역 설치와 `npx appium@<버전>`은 쓰지 않는다.
비대화식 셸에서 `npx`가 설치 확인을 기다리다 실패한다.

## 3. WDA를 한 번 빌드하고 재사용한다

```sh
WDA_PROJ="$APPIUM_HOME/node_modules/appium-xcuitest-driver/node_modules/appium-webdriveragent"
xcodebuild build-for-testing \
  -project "$WDA_PROJ/WebDriverAgent.xcodeproj" -scheme WebDriverAgentRunner \
  -destination "id=$UDID" -derivedDataPath "$WDA_BUILD" -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM_ID" CODE_SIGN_IDENTITY="Apple Development" \
  PRODUCT_BUNDLE_IDENTIFIER="$WDA_BUNDLE_ID" \
  GCC_TREAT_WARNINGS_AS_ERRORS=0 COMPILER_INDEX_STORE_ENABLE=NO
ls "$WDA_BUILD"/Build/Products/*.xctestrun
```

- 완료 기준: `.xctestrun`이 생긴다. 세션은 `usePrebuiltWDA`로 이 산출물을 `test-without-building`한다.
- build의 `PRODUCT_BUNDLE_IDENTIFIER`와 세션 capability `updatedWDABundleId`를 같은 값으로 맞춘다.
  capability를 지정해도 별도 build 명령에 값이 전달되지는 않는다.
- 번들 ID는 팀마다 고유하고 고정된 값을 쓴다. 바꾸면 기기에 WDA가 하나 더 설치되어 슬롯을 쓴다.
- 무료 팀 프로파일은 짧게 만료된다. 서명·실행 오류가 나면 [오류 진단](references/troubleshooting.md)을 먼저 보고 다시 빌드한다.
- 첫 실행에서는 기기에서 개발자 인증서 신뢰(설정 › 일반 › VPN 및 기기 관리)와
  UI 자동화 허용(설정 › 개발자)이 필요할 수 있다. 사용자에게 그 조작만 요청한다.

## 4. 서버를 띄우고 세션을 연다

```sh
APPIUM_HOME="$APPIUM_HOME" nohup "$APPIUM_DIR/node_modules/.bin/appium" server \
  --address 127.0.0.1 --port 4725 --log-no-colors > "$LOG_DIR/appium-4725.log" 2>&1 &
for i in $(seq 15); do curl -sf http://127.0.0.1:4725/status >/dev/null && break; sleep 2; done
```

세션은 [`scripts/wda.mjs`](scripts/wda.mjs)로 연다. capability, 세션 재사용, 자주 쓰는
명령이 들어 있다. 연결 확인은 `node scripts/wda.mjs check`, 잠금·해제 1회 검증은
`node scripts/wda.mjs lock-cycle`이다. 다른 스크립트에서는 `import { openSession } from '.../wda.mjs'`로 쓴다.

- 기기 한 대에는 세션 하나만 둔다. 기기가 여럿이면 기기마다 Appium 포트·`WDA_LOCAL_PORT`·`MJPEG_PORT`를 다르게 준다.
- 세션 시작은 수십 초가 걸리고 WDA runner가 잠깐 전경에 올라온다. 여러 스크립트를 이어
  실행할 때는 `SESSION_FILE`로 세션을 재사용한다(`newCommandTimeout` 기본 0).
- 세션을 연 뒤 `waitForIdleTimeout: 0`, `animationCoolOffTimeout: 0`을 설정한다. 애니메이션이
  계속되는 앱에서 명령마다 idle 대기가 걸리는 것을 막는다.

## 5. 조작 레시피

| 목적 | 명령 |
| --- | --- |
| 잠금·해제·판정 | `mobile: lock` `{seconds: 0}`, `mobile: unlock`, `mobile: isLocked` |
| 앱 전경·상태 | `mobile: activateApp`, `mobile: queryAppState` (1 미실행, 2 BG 정지, 3 BG 실행, 4 전경) |
| 현재 전경 앱 | `mobile: activeAppInfo` |
| 요소 찾기 | 단수 `/element` + `accessibility id` (고정 접근성 ID) |
| 탭 | 요소 `click`, 또는 요소 `rect` 중심으로 `mobile: tap {x, y}` |
| 시스템 알림 | 설정 `defaultActiveApplication: 'com.apple.springboard'`로 바꾼 뒤 버튼을 찾는다 |
| 설정 앱 | `mobile: launchApp {bundleId: 'com.apple.Preferences'}` 뒤 같은 방식으로 이동 |

요소 조회 규칙:

- 고정 접근성 ID를 단수 `/element`로 직접 찾는다. 복수 `/elements`와 page source는 전체 트리를
  snapshot한다. 지도·사진 그리드처럼 큰 화면에서는 20초 이상 멈춘다. 필요하면 설정
  `snapshotMaxDepth: 30`, `customSnapshotTimeout`으로 범위를 줄인다.
- `mobile: tap`은 `x`, `y`가 필수다. `elementId`를 같이 주면 좌표는 그 요소 기준이다.
- 좌표는 같은 snapshot의 요소 `rect`에서 얻는다. 스크린샷 픽셀과 논리 좌표를 섞지 않는다.
- iPad에서 iPhone 전용 앱(호환 모드)은 XCUITest hit point가 `{-1,-1}`로 나온다. WDA 요소
  `click`이나 `rect` 중심 탭을 쓴다.
- 토글 버튼은 탭 뒤 label·상태 변화로 확인한다. 응답이 늦을 때 다시 누르면 상태가 되돌아간다.
- 설정 앱 문구는 기기 언어에 따라 다르다. label 대신 쓸 수 있으면 구조(셀 순서, 타입)로 찾는다.

판정과 증거:

- 잠금은 `mobile: isLocked`와 앱 `queryAppState`(BG 전환)로 판정한다. 암호 OFF에서는
  `isProtectedDataAvailable`이 바뀌지 않으므로 잠금 판정에 쓰지 않는다.
- 개인 데이터가 있는 기기에서는 상태 값만 기록한다. 스크린샷·page source·사진은 사용자가
  허용한 범위에서만 남긴다.

## 6. 정리한다

끝날 때와 실패할 때 모두 같은 순서로 정리한다(`finally`).

1. 기기를 잠금 해제 상태로 되돌린다. 바꾼 기기 설정은 원래 값으로 돌리거나 보고한다.
2. `DELETE /session/<id>`로 세션을 닫는다.
3. 자기가 띄운 Appium 서버만 끈다:
   `P=$(lsof -t -iTCP:4725 -sTCP:LISTEN); ps -o command= -p $P | grep -q "$APPIUM_DIR" && kill $P`
4. 자기 세션이 띄운 `xcodebuild test-without-building ... WebDriverAgent` 프로세스가 남았으면 끝낸다.
5. 기기에 설치된 WDA 앱과 `$WDA_BUILD`는 다음 실행에 재사용한다. 지울 때는 프로젝트 산출물 정책을 따른다.

완료 기준: 세션 0, 자기 Appium 서버 0, 자기 WDA 프로세스 0, 기기 잠금 해제.

## 오류가 나면

세션 생성 실패, 서명·신뢰 오류, `InvalidHostID`, 시간 초과는
[오류 진단](references/troubleshooting.md)에서 원인별로 찾는다. 원인을 고치지 않은 채 같은
세션 생성을 반복하지 않는다. 같은 오류가 두 번 나면 멈추고 원문 오류와 함께 보고한다.
