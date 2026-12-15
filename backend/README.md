# 카카오 계정 평가 API

`voting-stack.yaml`은 맛집별 추천·비추천과 관리자 콘텐츠 수정을 저장하는 AWS CloudFormation 템플릿입니다.

## 구성

- API Gateway HTTP API
- Node.js Lambda
- DynamoDB On-Demand 테이블
- 카카오 액세스 토큰 서버 검증

브라우저가 전달한 카카오 액세스 토큰은 저장하거나 로그에 남기지 않습니다. Lambda는 카카오 서버에서 토큰의 앱 ID, 만료 여부, 사용자 ID를 확인한 뒤 사용자 ID를 HMAC으로 익명화해 저장합니다.

## API

- `GET /votes?venueIds=<id,id,...>`: 공개 집계 조회. 로그인 토큰이 있으면 현재 계정의 선택도 반환합니다.
- `PUT /votes/{venueId}`: 로그인 계정의 평가 저장. 본문 `choice`는 `recommend`, `not_recommend`, `null` 중 하나입니다.
- `GET /page-overrides?pagePath=<path>`: 공개 페이지 콘텐츠 수정값 조회
- `GET /restaurant-overrides?venueIds=<id,id,...>`: 공개 맛집 수정값 조회. 관리자 지정 음식 분류도 포함합니다.
- `PUT /admin/restaurants/{venueId}`: 관리자 맛집 정보 저장. `fields.foodCategories`는 허용된 음식 종류 ID의 비어 있지 않은 배열(복수 선택) 또는 `null`(자동 분류)입니다. 중복은 제거하며 알 수 없는 값은 거부합니다.
- `GET /admin/restaurants/{venueId}/history`: 관리자 맛집 변경 이력 조회 및 기존 저장 경로의 `restoreRevision`으로 복원
- `PUT /admin/pages`: 관리자 카카오 계정의 페이지 글자·링크 수정 저장
- `GET /admin/pages/history?pagePath=<path>`: 관리자 변경 이력 조회
- `GET /admin/tools/board-size`: 관리자만 보드 길이 계산기 코드를 조회. 비로그인 401·비관리자 403, `private, no-store` 응답.
- `GET /collections/{marketplace|season-room|shuttle}`: 공개 카드 목록 조회
- `PUT /admin/collections/{marketplace|season-room|shuttle}`: 관리자 카드 추가·수정·삭제 결과 저장
- `POST /admin/season-photos`: 관리자 사진 업로드. JSON `contentType`, `data`(base64)를 받고 `photoId`를 반환합니다.
- `GET /season-photos/{photoId}`: 공개 게시판에 첨부한 사진 조회
한 계정은 맛집마다 한 표만 가질 수 있습니다. 같은 선택을 다시 저장하면 그대로 유지되고, `null`은 취소입니다.

정보 수정 요청은 사이트에서 인스타그램 DM 안내로 처리하므로 API에 별도로 저장하지 않습니다.

`/snowbro/board-size.html`의 페이지 수정값 조회는 공개 `/page-overrides` 경로를 사용하더라도 관리자 인증을 요구합니다. 이 외 공개 페이지의 수정값은 기존처럼 비로그인 조회할 수 있습니다.

## 업체별 방문 후기

- `GET /review-counts?venueIds=...`: 최대 50개 업체의 공개 후기 수 조회.
- `GET /reviews/{venueId}`: 비로그인 공개 목록. 최신 작성순 20개씩, `nextCursor`가 있으면 `?cursor=...`로 다음 페이지 조회.
- `GET /reviews/{venueId}/me`: 카카오 로그인 계정의 내 후기 및 관리자 여부. 숨김 상태도 본인에게만 반환하며 `private, no-store`.
- `PUT /reviews/{venueId}`: 계정당 업체별 후기 1개 작성·수정. 본문은 `authorAlias`(1~24자), `visitDate`(선택), `body`(10~500자), `expectedVersion`(신규 0, 수정은 현재 버전).
- `DELETE /reviews/{venueId}`: 내 후기 삭제. 본문에 현재 `expectedVersion` 필요.
- `GET /admin/reviews/{venueId}`: 서버에서 확인된 관리자만 숨긴 후기를 포함한 목록 조회.
- `PUT /admin/reviews/{venueId}/{reviewId}`: 관리자 숨김/공개. 본문은 `hidden`(불리언), `expectedVersion`.

카카오 계정번호와 토큰은 공개 응답에 포함하지 않는다. 별명은 이용자가 직접 입력하는 공개용 이름이며 신원 인증 배지가 아니다.
계정 식별자는 기존 HMAC 비밀로 서버에서 파생한다. 공개 후기 ID는 별도의 무작위 값으로, 다른 업체의 같은 작성자를 연결하는 식별자로 사용하지 않는다.
후기 본문은 문자열로 보관하고 브라우저에서 HTML 이스케이프·줄바꿈 보존을 적용한다. 방문일과 일일 저장 제한의 날짜는 한국 시간 기준이다.

데이터는 기존 테이블 내 별도 키(`REVIEW#...`, `MY_REVIEW#...`, `REVIEW_STATS`, `REVIEW_MODERATION#...`)에 저장한다.
기존 `SUMMARY`, `USER#...` 투표 키, `DETAIL_OVERRIDE` 업체 정보는 수정하지 않는다.
생성·삭제·숨김/공개 및 집계는 트랜잭션으로 함께 처리하며 버전 조건으로 동시 수정의 덮어쓰기를 방지한다.
숨긴 후기는 공개 목록과 집계에서 제외된다. 작성자가 수정하거나 삭제 후 새로 써도 관리자의 숨김 상태를 우회할 수 없다.
관리자 숨김/공개는 본문 없는 `REVIEW_AUDIT#...` 기록을 남긴다. 본인 삭제 시 후기와 본인 포인터를 삭제하며 기존 감사 이력·백업은 별도 보관 정책을 따른다.
저장은 3초 간격 및 계정당 한국 날짜 기준 하루 20회로 제한한다. 본인 삭제는 이 제한으로 막지 않는다.

화면은 기존 11개 스키장 맛집 표/모바일 카드에 버튼만 추가한다. 후기 창은 PC 중앙 모달, 모바일 하단 시트이며
Pretendard 10pt를 후기 영역에만 적용한다. 입력창은 16px을 유지한다. 실제 글꼴 및 SIL OFL 라이선스는 `assets/fonts/`에 함께 제공한다.
카카오 로그인 화면을 열기 전에 네이티브 후기창을 닫아 상단 레이어 충돌을 피하고, 로그인 후 원래 업체의 작성창으로 돌아온다.
로컬 `?preview=1`은 조회·저장을 하지 않는다. 운영 데이터에 샘플 후기를 자동 추가하지 않는다.

검증: `node --test backend/tests/restaurant-reviews.test.cjs backend/tests/restaurant-reviews-static.test.cjs`

## 시즌방 게시판

- 모집 목적·스키장·시즌·이용 형태·상태·대표 시즌 비용으로 필터링합니다. 완료 글은 항상 뒤로 정렬하고, 상태가 같으면 최근 수정순으로 표시합니다.
- 추가 필드: `resort`, `season`(예: `26/27`), `stayTypes`, `budgetManwon`, `photos`(사진 식별자 배열). 기존 카드의 모든 필드와 본문은 유지되며, 새 필드가 없는 카드도 지원합니다.
- 비용이 입력되지 않은 글은 예산 필터를 켰을 때 제외합니다. 기존 자유 입력 금액은 별도로 유지합니다.
- 관리자 편집창은 사진 선택·드래그 앤 드롭·클립보드 이미지 붙여넣기를 지원합니다. 텍스트 붙여넣기는 정상적으로 작동합니다.
- 최대 6장, 한 장은 브라우저에서 최대 긴 변 1600px·600KB의 JPEG로 변환합니다. 선택 시에는 로컬 미리보기만 만들고, 저장 버튼을 누를 때 업로드합니다.
- 사진은 AES256으로 암호화된 비공개 S3 버킷에 저장하며, 공개 조회는 API로 제공합니다. S3 공개 접근은 차단되고 Lambda는 사진 경로만 읽고 쓸 수 있습니다. 업로드는 기존 카카오 관리자 권한을 서버에서 확인합니다.
- 버킷과 기존 테이블은 스택 삭제·교체 시 보존됩니다. 글에서 사진을 빼도 변경 이력 복원을 위해 기존 사진 객체를 자동 삭제하지 않습니다.
- 서버 템플릿을 먼저 업데이트하고 `UPDATE_COMPLETE`를 확인한 후 프론트엔드를 게시하세요. 새 필드는 이전 서버에서 지원하지 않으므로 순서를 바꾸지 않습니다. 기존 `VoteHmacSecret` 및 관리자 ID 파라미터는 유지하세요.

검증: `node --test backend/tests/season-board.test.cjs`

## 비공개 블로그

- `/blog/`와 개별 글은 공개 본문이 없는 로그인 안내 파일입니다. `GET /admin/blog?pagePath=...`에서 카카오 관리자 권한을 검증한 뒤 기존 비공개 S3 버킷의 `private-blog/` 원문을 읽습니다. Lambda에는 해당 경로 읽기 권한만 추가합니다.
- 원문 HTML은 공개 Git 저장소나 `assets`에 추가하지 않습니다. 암호화된 비공개 S3에 보관하고, 수정 내용·링크·공유 제목은 기존 관리자 페이지 수정 데이터와 이력으로 유지합니다. 블로그의 `/page-overrides` 조회도 관리자만 허용합니다.
- 공개 메뉴는 기본적으로 숨기고 관리자 확인 후 표시합니다. 직접 접근, 로그아웃, 뒤로가기 복원, 지연 응답에서도 본문을 다시 잠급니다. 사이트맵에서 제외하고 `noindex`를 적용합니다.
- 과거 공개본의 검색엔진 캐시나 공개 Git 이력 삭제는 별도 작업입니다. 현재 배포의 비공개 전환만으로 과거 사본이 삭제되지는 않습니다.

## 보안 설정

- 허용된 운영·테스트 Origin만 CORS로 접근할 수 있습니다.
- 투표 본문은 256바이트로 제한하고, 비정상 Authorization 헤더와 과도하게 긴 토큰을 거부합니다.
- Lambda 동시 실행 수와 API Gateway 요청률을 제한해 비용 폭주와 단순 자동화 공격의 영향을 줄입니다.
- API 응답은 캐시를 금지하고 MIME 스니핑을 차단합니다.
- API Gateway 접근 로그는 인증 헤더와 본문을 제외한 최소 정보만 14일간 보관합니다.

## 배포

Windows에서는 큰 템플릿을 `cloudformation deploy --s3-bucket`으로 전달할 때 시스템 문자 인코딩으로 재변환되어 Lambda의 한글 문자열이 손상될 수 있습니다. 아래 스크립트는 원본 UTF-8 바이트를 직접 업로드하고 SHA256을 다시 비교합니다. 기존 파라미터(비밀값 포함)는 그대로 유지하며, 리소스 삭제·교체가 발견되면 실행을 중단합니다.

```powershell
# 먼저 변경 목록을 확인합니다. 인증된 AWS CLI 프로필을 지정하세요.
./backend/deploy-voting.ps1 -ArtifactBucket <existing-artifact-bucket> -Profile <profile>
# 출력된 change set을 검토한 뒤 AWS CLI execute-change-set으로 실행합니다.
# 검토 후 한 번에 실행하려면 -Execute 옵션을 사용할 수도 있습니다.
```

배포 후 Lambda ZIP의 `index.js`를 내려받아 같은 회귀 테스트를 실행하세요. 인증은 테스트용으로 모킹하며, 운영 글은 조회만 합니다.

```powershell
$env:GOYOUNGO_VOTING_CODE = '<downloaded-lambda-directory>/index.js'
$env:GOYOUNGO_TEST_LIVE_COLLECTION = '1'
node --test backend/tests/season-board.test.cjs
```

```text
aws cloudformation deploy \
  --region ap-northeast-3 \
  --stack-name goyoungo-voting-prod \
  --template-file backend/voting-stack.yaml \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides KakaoAppId=1470643 VoteHmacSecret=<secure-random-secret>
```

`VoteHmacSecret`은 일반적인 회전용 비밀이 아니라 기존 사용자 표의 익명 식별 체계를 결정하는 값입니다. 운영 중 값을 바꾸면 기존 계정이 새로운 계정처럼 처리되므로, 별도 마이그레이션 없이 변경하지 말고 안전하게 백업해야 합니다. 실제 값은 저장소나 문서에 커밋하지 않습니다.

테이블은 삭제·교체 시에도 보존되도록 설정되어 있습니다. 스택을 다시 만들거나 이름을 변경할 때는 기존 테이블을 먼저 확인하고, 필요하면 가져오기 또는 데이터 이전 절차를 사용하세요.
