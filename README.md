# Skills

개인 작성 Agent Skills 모음입니다.

| 스킬 | 용도 |
| --- | --- |
| [article-ko](article-ko/SKILL.md) | 영문 기사 링크를 한글 번역 HTML 한 파일로 정리 |
| [audit-app-logic](audit-app-logic/SKILL.md) | 앱 로직 조사·시나리오 검증·수정 검토 |
| [ios-appium-wda](ios-appium-wda/SKILL.md) | Appium·WebDriverAgent로 iPhone·iPad 실기기 설치·조작·잠금·오류 진단 |
| [lessons-learned](lessons-learned/SKILL.md) | 재작업을 부른 판단과 전제를 추적하고 다음 작업의 검증 순서와 진행·중단 기준을 개선 |
| [report-polish](report-polish/SKILL.md) | 한국어 보고서의 작성·요약·윤문 |
| [tech-report](tech-report/SKILL.md) | 기술·평가 보고서, 실험 기록, 설계 결정, 장애 분석의 작성·수정·검토 |
| [workflow](workflow/SKILL.md) | [검수 기준과 하네스](workflow/references/evaluation.md) 사전 검증, 항목별 실행·감사·재개, [실행 증거 재검토](workflow/references/evidence.md)와 통합 판정 |

## 설치

Node.js 22.20.0 이상과 `npx`가 필요합니다. 프로젝트 디렉터리에서 다음 명령을 실행하고, 설치할 스킬과 에이전트를 선택하세요.

```sh
npx skills add gh-shin/skills
```

기본 설치 범위는 현재 프로젝트입니다. 목록 확인, 개별 스킬 선택, 사용자 전체 범위 설치에는 다음 옵션을 사용하세요.

```sh
# 설치 가능한 스킬 확인
npx skills add gh-shin/skills --list

# report-polish를 Codex 프로젝트에 설치
npx skills add gh-shin/skills --skill report-polish --agent codex

# audit-app-logic을 Codex에 설치
npx skills add gh-shin/skills --skill audit-app-logic --agent codex

# workflow를 Codex 프로젝트에 설치
npx skills add gh-shin/skills --skill workflow --agent codex

# 모든 스킬을 Codex 사용자 범위에 설치
npx skills add gh-shin/skills --skill '*' --agent codex --global
```

여러 에이전트를 지정하려면 `--agent` 옵션을 반복할 수 있습니다. 자세한 옵션은 [Skills CLI 문서](https://github.com/vercel-labs/skills#readme)를 참고하세요.

수동 설치가 필요한 경우 스킬 디렉터리 전체를 사용하는 에이전트의 스킬 폴더로 복사하세요. 예를 들어 Codex에서는 `report-polish/`를 `~/.agents/skills/report-polish/`에, `tech-report/`를 `~/.agents/skills/tech-report/`에 복사합니다. `tech-report`는 `references/markdown-html.md`도 함께 포함해야 합니다.

`workflow/`는 `~/.agents/skills/workflow/`에 복사합니다. 공통 평가기와 예제를 쓸 수 있도록 `agents/`, `references/`, `scripts/`, `assets/`를 포함한 폴더 전체를 유지하세요.

저장소에서 스킬을 직접 관리하려면 복사 대신 스킬 폴더를 저장소의 해당 폴더를 가리키는 심볼릭 링크로 연결할 수 있습니다. 이 경우 저장소를 이동하면 링크를 다시 설정해야 하며, 변경 사항은 커밋하고 push해야 다른 환경에 반영됩니다.

## 사용 예시

```text
$report-polish 아래 글을 사실·수치·조건을 유지하면서 개조식 보고서로 정리해 주세요.

[원문]
여기에 정리할 원문을 입력하세요.
```

```text
$workflow 신규 서비스 운영 개선안을 구체화해 주세요. 인터뷰로 목표와 성공·실패 기준을 맞추고, 실행·검증 체크리스트를 정리해 주세요.

$workflow 합의한 이행표와 검증 데이터를 사용해 두 시스템 간 마이그레이션을 완료하세요. 항목별 근거를 이행표에 남기고 마지막에 전체 연동을 확인하세요.
```

```text
$lessons-learned 시범 실험은 성공했는데 적용 범위를 넓히면서 재작업이 생겼습니다. 당시 알 수 있었던 사실을 기준으로, 다음 실험에서 무엇을 먼저 확인해야 하는지 제안해 주세요.
```

이 저장소의 [LICENSE](LICENSE)는 Apache-2.0입니다.
