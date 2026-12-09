# Appium + WDA 오류 진단

원문 오류를 먼저 보존하고 아래 표에서 원인을 좁힌다. 서로 다른 오류(번들 등록 실패,
`No Accounts`, 프로파일 만료, 기기 연결 오류)를 "계정 초기화"로 묶어 처리하지 않는다.
신뢰·인증서·프로파일을 초기화해서 재현하지 않는다.

| 증상 | 원인 | 조치 |
| --- | --- | --- |
| `This device has reached the maximum number of installed apps using a free developer profile` | 무료 Personal Team의 기기당 앱 3개 한도 | 설치된 개발 앱 목록을 보여 주고 지울 앱을 사용자에게 묻는다. 임의로 지우지 않는다. |
| `Timed out while enabling automation mode` | 기기의 UI 자동화 허용 창이 대기 중이거나 일시 지연 | 기기 화면의 허용을 사용자에게 요청한다. 이미 켜져 있으면 한 번만 재시도한다. |
| `InvalidHostID` | 기기 암호를 켜거나 끄면서 호스트 신뢰가 초기화됨. CoreDevice(`devicectl`)와 usbmux lockdown(Appium)은 페어링 기록을 따로 쓴다. `devicectl`이 되어도 Appium은 실패할 수 있다. | `pymobiledevice3 lockdown pair`로 신뢰를 받고(기기에서 신뢰 탭) 그 기록을 usbmuxd `SavePairRecord`로 저장한다. |
| `Developer App Certificate is not trusted`, `FBSOpenApplicationErrorDomain ... RequestDenied` / `Security` | 기기가 개발자 인증서를 아직 신뢰하지 않음, 또는 다른 원인 | 실패 대상이 제품 앱인지 WDA runner인지 먼저 구분한다. 마지막 성공 산출물과 서명 인증서·Team·프로파일 만료·대상 기기 포함 여부를 비교한다. 같은 인증서·유효 조건이면 재신뢰가 필수라고 단정하지 않는다. 필요한 사용자 조작(설정 › 일반 › VPN 및 기기 관리)만 요청한다. |
| `No Accounts` (서명 빌드) | Xcode 계정 목록이 비었거나 인증이 끊김. 잠긴 Mac에서 provisioning 갱신 빌드 뒤 관찰됨 | 재시도하지 않는다. 사용자가 Xcode를 완전히 종료·재실행하고 Sign In한 뒤 다시 빌드한다. |
| 프로파일 만료·기기 미포함으로 서명 실패 | 무료 팀 프로파일은 짧게 만료된다 | 화면이 풀린 Mac에서 `-allowProvisioningUpdates`로 WDA를 다시 빌드한다. |
| `xctestrun not found` | `derivedDataPath`가 실제 `Build/Products/*.xctestrun` 위치와 다름 | 인증 오류로 다루지 않는다. capability `derivedDataPath`를 빌드 산출물 경로와 맞춘다. |
| 세션은 열리지만 WDA 번들이 둘 설치됨 | build의 `PRODUCT_BUNDLE_IDENTIFIER`와 capability `updatedWDABundleId`가 다름 | 두 값을 맞추고 남은 runner는 사용자 확인 뒤 지운다. |
| `mobile: unlock` 시간 초과(암호 ON 또는 구버전 OS) | 해제 구현은 Home 버튼 두 번 누르기다. 암호 화면은 넘지 못한다 | 암호 OFF를 확인한다. 임시 복구로 Home 버튼 + 하단→상단 스와이프를 시도할 수 있다. 실패하면 수동 해제를 요청하고 무인 실행에 쓰지 않는다. |
| `mobile: tap` → `invalid argument` | `elementId`만 주고 `x`, `y`를 빠뜨림 | `{ elementId, x: width / 2, y: height / 2 }`처럼 요소 기준 좌표를 함께 준다. |
| 요소 조회가 약 20초씩 멈춤 | 복수 `/elements`·page source·큰 컨테이너 조회가 전체 AX snapshot을 만듦 | 고정 접근성 ID를 단수 `/element`로 찾는다. `snapshotMaxDepth: 30`, `customSnapshotTimeout`을 설정한다. |
| 탭이 엉뚱한 곳에 떨어지거나 hit point `{-1,-1}` | iPad의 iPhone 호환 모드, 또는 픽셀·논리 좌표 혼용 | 요소 `click`이나 같은 snapshot의 `rect` 중심을 쓴다. 화면 밖 요소는 scroll한 뒤 rect를 다시 읽는다. |
| 측정 중 앱이 BG로 가거나 작업이 취소됨 | 기기 자동 잠금. WDA 세션은 idle 타이머를 초기화하지 않는다 | 자동 잠금을 "안 함"으로 바꾸고 값을 읽어 확인한 뒤 다시 측정한다. |
| 전경 앱 판정이 틀림(시스템 확인창이 떠 있는데 앱이 전경으로 나옴) | `defaultActiveApplication`을 앱 번들로 고정하면 WDA가 그 앱을 먼저 돌려준다 | 판정 전에 `defaultActiveApplication: 'auto'`, `respectSystemAlerts: true`로 실제 전경을 확인한다. |
| `npx` 설치 확인 대기 후 실패 | 비대화식 셸의 `npx` 설치 확인 | 프로젝트 로컬 `./node_modules/.bin/appium`을 쓴다. |
| 포트 사용 중 | 이전 Appium 서버나 WDA 포트가 남음 | `lsof`로 소유 프로세스를 확인한다. 자기 것이면 재사용하거나 끄고, 남의 것이면 다른 포트를 쓴다. |
