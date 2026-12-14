# Goyoungo Web

GO.YOUNGO의 라이프 디렉터리와 스키장 정보 서비스 SNOWBRO를 제공하는 정적 사이트입니다. 외부 문서 화면을 연결하지 않고 자체 HTML 페이지와 정적 데이터로 구성합니다.

## 기술 구성

- HTML5 / CSS / Vanilla JavaScript
- Kakao JavaScript SDK
- AWS Amplify / CloudFront
- API Gateway HTTP API / Lambda / DynamoDB
- 다중 정적 페이지 구조 / 공개 파일만 `dist`로 묶어 Amplify에 배포

## 주요 경로

- `/`: GO.YOUNGO 서비스 선택형 메인
- `/snowbro/`: 스키장 정보 공유 메인
- `/runbro/`: 목표 레이스·러닝 기록 분석·주간 훈련 계획
- `/snowbro/welpark-restaurants.html`
- `/snowbro/phoenix-restaurants.html`
- `/snowbro/yongpyong-restaurants.html`
- `/snowbro/high1-restaurants.html`
- `/snowbro/marketplace.html`
- `/snowbro/season-room.html`
- `/snowbro/board-cafe.html`
- `/snowbro/shuttle.html`

공통 화면은 `assets/site.css`, `assets/site.js`, `assets/auth.js`를 사용하며, 읽기 전용 데이터 스냅샷은 `assets/site-data.js`에 있습니다.

맛집 음식 분류는 `assets/restaurant-taxonomy.js`에서 관리합니다. 업체명과 대표 메뉴로 한식·일식·중식·양식·분식·세계음식·고기·면·호프·카페/디저트를 중복 분류하며, 확인할 단서가 없으면 기타로 표시합니다. 주소·영업시간·메모는 음식 분류에 사용하지 않습니다. 카카오 관리자 계정은 맛집 정보 수정 창에서 자동 분류를 끄고 음식 종류를 여러 개 지정할 수 있습니다. 저장한 `foodCategories` 배열은 자동 분류보다 우선하며, `null`을 저장하면 자동 분류로 돌아갑니다. 검색에서 선택한 분류끼리는 합집합이며 다른 필터와는 함께 적용하고, 한 업체는 결과에 한 번만 나타납니다. 저장과 복원 이력은 기존 관리자 API에서 함께 관리합니다.

RUNBRO 화면은 `assets/runbro.css`, `assets/runbro.js`, `assets/runbro-config.js`를 사용합니다. 개인 목표와 Garmin 러닝 기록은 브라우저 저장소가 아닌 별도 AWS API에 저장합니다. 로그인 세션의 첫 화면 진입 시 연결된 Garmin 기록을 한 번 자동 동기화하며, 목표 레이스 대비 분석과 최근 러닝 한 건의 실행·강도·회복 상세 분석을 구분해 제공합니다. 최근 러닝 자동 분류, 4·8·12주 거리·VDOT·심박존 추세, 근거형 다음 훈련 제안과 월간 훈련 달력을 제공하며, Garmin 및 Codex 상세 분석 설정은 `backend/RUNBRO_SETUP.md`를 참고하세요.

맛집 추천·비추천과 정보 수정 요청처럼 참여가 필요한 기능만 카카오 로그인을 요청합니다. 맛집 평가는 기존 스냅샷의 평가 수에 카카오 계정 기반 실시간 평가를 더해 표시하며, 한 계정은 맛집마다 한 번 선택할 수 있습니다. 정보 수정 요청은 내용을 복사한 뒤 인스타그램 DM으로 연결합니다. API 구성과 운영 방법은 `backend/README.md`를 참고하세요.

읽기 전용 페이지와 공개 평가 집계 조회에는 로그인이 필요하지 않습니다. 평가 저장 시 백엔드에서 카카오 액세스 토큰을 다시 검증합니다.

## 배포

- 도메인: https://goyoungo.com
- 호스팅: AWS Amplify

`node scripts/build-static.mjs`가 공개 HTML·정적 자산만 `dist/`에 복사합니다. `amplify.yml`은 이 디렉터리만 게시합니다. `backend/`, `scripts/`, 테스트·문서·Git 메타데이터는 웹으로 게시하지 않습니다. 기존 `customHttp.yml`의 응답 헤더 설정은 저장소 루트에서 유지합니다.

보드 길이 추천은 관리자 전용입니다. 일반 메뉴·사이트맵에서는 제외하며, 페이지의 공개 HTML은 잠금 안내만 제공합니다. 계산기 코드는 `GET /admin/tools/board-size`에서 카카오 관리자 권한 확인 후 반환하고 캐시하지 않습니다. 해당 페이지의 관리자 수정값 조회도 같은 권한이 필요합니다.

## 로컬 미리보기

정적 서버로 이 폴더를 연 뒤 `/?preview=1`에 접속하면 로컬 환경에서 공개 화면과 참여 폼을 미리 볼 수 있습니다. 로그인과 실제 저장은 `localhost`와 `127.0.0.1` 미리보기에서 비활성화됩니다.

## 카카오 로그인 설정

배포 전 확인 사항은 `KAKAO_SETUP.md`를 참고하세요.
