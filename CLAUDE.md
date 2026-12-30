# 장학소식 캘린더

국민대 공과대학 학생회(FRAME)의 장학 소식 달력. 포스터의 QR로 접속하고, 관리자가 장학 정보를 추가한다.
사이트: https://geon121720-hue.github.io/scholarship-calendar/ · 저장소는 **공개(public)**.

## 구조
- `index.html`, `style.css`, `app.js`: 빌드 없는 정적 사이트 (바닐라 JS). GitHub Pages로 서비스.
- `config.js`: Apps Script 웹 앱 주소(`API_URL`). 공개 값이라 커밋해도 된다. 비어 있거나 `?demo`면 데모 모드(비밀번호 `demo`, localStorage).
- `apps-script/Code.gs`: 서버. 시트 읽기(`doGet`), 인증·추가·삭제(`doPost`). 사용자가 Apps Script 편집기에 직접 붙여 넣어 배포한다.
- 데이터: 구글 시트 `events` 탭. 열 순서 `id,title,start,end,org,link,memo,createdAt,category,approved`.
- `qr.png`: 사이트 주소의 정적 QR. 주소가 바뀌면 안 된다.

## 실행·확인
- 로컬: `python -m http.server 8123` (`.claude/launch.json`의 `site`). 
- 문법 검사: `node --check app.js`. `Code.gs`는 `.js`로 복사해서 검사.
- 배포: `main`에 push하면 GitHub Pages가 갱신된다. push 후 실제 주소에서 새 파일이 서빙되는지 확인한다.

## 반드시 지킬 것
- **비밀 금지.** 관리자 비밀번호는 Apps Script 스크립트 속성 `ADMIN_PASSWORD`에만 둔다. 코드·README·시트·커밋·채팅 기록에 쓰지 않는다. 비밀번호 검사는 항상 서버에서 한다.
- **공개 저장소.** 개인정보, 학생 정보, 내부 자료를 올리지 않는다. 사용자 이메일도 외부 서비스에 보내지 않는다.
- **비밀번호 입력은 사용자가.** 관리자 비밀번호를 대신 입력하지 않는다. 시트에 넣을 때는 Google Sheets 연결 도구를 쓴다.
- **Apps Script 재배포는 기존 배포의 새 버전으로.** 새 배포를 만들면 URL이 바뀌어 QR이 끊긴다. `Code.gs`를 바꾸면 사용자에게 재배포 방법을 안내한다.
- `/exec` POST는 `Content-Type: text/plain`으로 보낸다(CORS preflight 회피).

## 데이터 규칙
- 날짜는 항상 `YYYY-MM-DD` 문자열. 시트에서 Date로 바뀌어 내려올 수 있으므로 프런트의 `toIso()`와 서버의 `dateStr_()`를 유지한다.
- `category`는 `등록금지원` / `등록금외지원` / `등록금지원+등록금외지원` 셋 중 하나. 둘 다 해당하는 값은 두 필터에 모두 보인다.
- `approved`: 비어 있거나 `Y`면 공개, 그 밖의 값(`N`·`확인필요`·`보류` 등)은 모두 숨김. 이미지 공지에서 읽은 날짜처럼 불확실한 행은 `확인필요`로 둔다.
- 시트 1행은 헤더여야 한다(없으면 첫 데이터가 사라진다).

## 장학 수집 기준
- 모집 중 또는 모집 예정인 공지만 넣는다.
- **국민대 학생이 신청 가능하고, 공과대학 학생이 지원 가능한 것만** 넣는다. 둘 다 YES여야 한다.
- 출신지·가족·국적 같은 개인 조건은 제외 사유가 아니다. 대신 `memo`에 적는다.
- 공모전·오리엔테이션 같은 안내는 장학이 아니므로 제외한다.
- 출처: 국민대 장학 공지 https://www.kookmin.ac.kr/user/kmuNews/notice/7/index.do (일부는 이미지라 직접 읽어야 한다).

## UI 메모
- 글자 대비는 4.5:1 이상을 지킨다. 글자용 주황은 `--brand-deep`, 흰 글자를 얹는 배경은 `--brand-fill`. `--brand`는 장식과 테두리에만 쓴다. 입력창 글자는 16px 이상(iOS 자동 확대 방지).
- 디자인: 주황/피치 톤의 FRAME 스타일. 일정 상태 색: 예정(청록), 접수 중(주황), 마감 임박 3일 이내(분홍빨강), 종료(회갈색).
- 관리자 진입: Ctrl+우클릭(맥은 Ctrl+클릭), 폰은 로고 길게 누르기(800ms).
- 종료된 일정은 기본으로 숨기고 "지난 일정 보기"로 본다. 폭 860px 이하는 목록 우선, 목록/달력 전환 버튼.
- 로고는 `logo.png`를 두면 자동 표시되고, 없으면 CSS 마크로 대체된다(아직 없음).
