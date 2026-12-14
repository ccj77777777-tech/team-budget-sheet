# 팀 예산관리 (구글 시트 + Apps Script + GitHub Pages)

부서·항목별 연간 예산과 지출을 조회·등록·수정·삭제하고, 예산 대비 집행률을 보는 연습용 페이지입니다.

> ⚠️ **가상 데이터 전용입니다.** 아래 "보안 한계"를 먼저 읽어 주세요.

## 구조

```
[GitHub Pages]  docs/index.html · app.js · config.js
      │  POST (Content-Type: text/plain, 본문은 JSON)
      ▼
[Apps Script 웹앱]  apps-script/Code.gs   (실행: 나 / 액세스: 모든 사용자)
      │  읽기·쓰기 (LockService 로 동시 저장 보호)
      ▼
[구글 스프레드시트]  예산 · 지출 · 변경이력
```

- 요청을 `text/plain` 으로 보내는 이유: `application/json` 으로 보내면 브라우저가 사전요청(preflight)을 보내는데 Apps Script 가 이를 처리하지 못해 CORS 오류가 납니다.
- 응답: `{ "ok": true, "data": ..., "warnings": [...] }` 또는 `{ "ok": false, "error": "..." }`

## 기능

| 기능 | 설명 |
|---|---|
| 조회 | 부서·항목·기간 필터, 항목별 예산 대비 집행률 표(90% 이상 노랑, 초과 빨강), 지출 목록 |
| 등록 | 금액은 1원 이상 정수, 예산 시트에 있는 부서·항목만 허용. 예산을 넘으면 저장 후 경고 |
| 수정 | 목록의 [수정] → 폼에서 고침. 그 사이 다른 사람이 고쳤으면 거부 |
| 삭제 | 행을 지우지 않고 상태만 `삭제`로 바꿈(소프트 삭제). 목록·집행률에서 빠짐 |
| 변경이력 | 모든 등록·수정·삭제를 `변경이력` 시트에 기록. 화면에서 최신순·대상ID별로 보기 |

## 직접 설치하기

1. 새 구글 스프레드시트 → **확장 프로그램 → Apps Script**
2. `apps-script/Code.gs` 내용을 붙여 넣고 저장
3. 함수 `setupSheets` 실행 → 권한 승인 (시트 3개와 가상 데이터 생성)
4. **배포 → 새 배포 → 웹 앱**, 실행: **나**, 액세스: **모든 사용자** → 배포 → 웹앱 주소(…/exec) 복사
5. `docs/config.js` 의 `WEB_APP_URL` 에 주소 붙여 넣기
6. GitHub 저장소 **Settings → Pages → Branch: main, 폴더: /docs**

코드를 고친 뒤에는 **배포 관리 → 연필 → 버전: 새 버전 → 배포** 로 다시 배포해야 반영됩니다(주소는 그대로).

## API

| action | 입력 | 하는 일 |
|---|---|---|
| `getBudgets` | — | 예산 목록, 부서·항목 목록 |
| `getExpenses` | `dept`, `item`, `dateFrom`, `dateTo` (모두 선택) | 정상 지출 목록 |
| `getSummary` | 위와 같음 | 부서·항목별 예산·집행액·잔액·집행률 |
| `createExpense` | `date`, `dept`, `item`, `amount`, `content`, `author` | 등록 |
| `updateExpense` | `id` + 위 6개, `baseUpdatedAt`(선택) | 수정 |
| `deleteExpense` | `id`, `baseUpdatedAt`(선택) | 소프트 삭제 |
| `getHistory` | `id`, `limit`(선택) | 변경이력 최신순 |

## 보안 한계

- **웹앱 주소를 아는 사람은 누구나 데이터를 읽고 쓸 수 있습니다.** 웹앱 주소는 `docs/config.js` 에 들어 있어 이 페이지를 연 사람은 모두 볼 수 있습니다. 그래서 **가상 데이터만** 씁니다.
- **페이지에 넣는 비밀번호는 보안이 아닙니다.** HTML·JS 에 넣은 값은 브라우저 개발자도구로 누구나 볼 수 있습니다.
- 웹앱은 소유자 권한으로 실행되므로, 같은 스프레드시트에 다른 데이터를 두지 않습니다.
- 작성자 칸은 입력한 값을 그대로 저장합니다. 본인 확인이 없으니 믿을 수 없는 값입니다.
- 로그인 기능은 없습니다.

## 파일

| 파일 | 내용 |
|---|---|
| `apps-script/Code.gs` | Apps Script 웹앱 (시트 초기화, API, 검증, 잠금, 변경이력) |
| `docs/index.html` · `app.js` · `config.js` | GitHub Pages 화면 |
| `prd.md` · `plan.md` · `status.md` | 요구사항 · 단계별 계획 · 진행 상황 |
| `CLAUDE.md` | 작업 규칙 |
