const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { lambdaHarness } = require('./voting-runtime.cjs');
const venueId = 'naver-15521513';
const token = 'r'.repeat(30);
function setup() {
    const records = new Map(), clock = { now: Date.parse('2026-12-14T15:30:00.000Z') };
    return { records, clock, user: lambdaHarness('2', { records, clock }), other: lambdaHarness('3', { records, clock }), admin: lambdaHarness('1', { records, clock }) };
}
function event(method, suffix = '', body, auth = true, query) {
    return { rawPath: '/reviews/' + venueId + suffix, pathParameters: { venueId }, requestContext: { http: { method } }, headers: auth ? { authorization: 'Bearer ' + token } : {}, ...(body ? { body: JSON.stringify(body) } : {}), ...(query ? { queryStringParameters: query } : {}) };
}
const fields = { authorAlias: '주말 눈사람', visitDate: '2026-12-15', body: '직접 방문한 경험을 남기는 테스트 후기입니다.\n줄바꿈도 유지합니다.', expectedVersion: 0 };
async function request(runtime, input, status = 200) {
    const result = await runtime.api.handler(input);
    assert.equal(result.statusCode, status, result.body);
    return JSON.parse(result.body);
}
const write = (runtime, changes = {}, status = 200) => request(runtime, event('PUT', '', { ...fields, ...changes }), status);
async function publicList(runtime, query) { return request(runtime, event('GET', '', undefined, false, query)); }
async function moderation(runtime, review, hidden, status = 200) {
    const input = event('PUT', '', { hidden, expectedVersion: review.version });
    input.rawPath = '/admin/reviews/' + venueId + '/' + review.reviewId;
    input.pathParameters.reviewId = review.reviewId;
    return request(runtime, input, status);
}

test('공개 읽기·계정별 후기 1개·한글 줄바꿈·다른 업체/평가 데이터 보존', async () => {
    const env = setup(), { user, records, clock } = env;
    records.set('VENUE#'+venueId+'|SUMMARY', { pk: 'VENUE#'+venueId, sk: 'SUMMARY', recommendCount: 7, notRecommendCount: 2 });
    records.set('VENUE#'+venueId+'|DETAIL_OVERRIDE', { pk: 'VENUE#'+venueId, sk: 'DETAIL_OVERRIDE', fields: { note: '유지', foodCategories: ['meat'] } });
    assert.deepEqual(await publicList(user), { reviews: [], count: 0, nextCursor: null });
    const { review } = await write(user);
    assert.equal(review.body, fields.body);
    assert.equal(review.status, 'visible');
    assert.equal((await publicList(user)).count, 1);
    await write(user, {}, 409);
    clock.now += 4000;
    const edited = await write(user, { body: '<script>alert(1)</script>\n문자 그대로 표시되는 후기입니다.', expectedVersion: review.version });
    assert.equal(edited.review.reviewId, review.reviewId);
    assert.equal(edited.review.version, 2);
    assert.equal((await publicList(user)).count, 1);
    assert.equal((await publicList(user)).reviews[0].status, undefined);
    assert.equal(records.get('VENUE#'+venueId+'|SUMMARY').recommendCount, 7);
    assert.deepEqual(records.get('VENUE#'+venueId+'|DETAIL_OVERRIDE').fields, { note: '유지', foodCategories: ['meat'] });
    assert.doesNotMatch(JSON.stringify(await publicList(user)), /ownerId|MY_REVIEW|REVIEW_WRITE_GUARD|updatedBy|access_token|rrrrrrrrrr/);
});

test('비로그인·위조 형식·만료 계정의 쓰기/본인 조회는 거부', async () => {
    const { user, records, clock } = setup();
    for (const method of ['PUT', 'DELETE']) await request(user, event(method, '', fields, false), 401);
    await request(user, event('GET', '/me', undefined, false), 401);
    const malformed = event('PUT', '', fields); malformed.headers.authorization = 'Bearer short';
    await request(user, malformed, 401);
    const expired = lambdaHarness('2', { records, clock, expiresIn: 0 });
    await write(expired, {}, 401);
    assert.equal(records.size, 0);
});

test('계정은 다른 계정의 후기 수정·삭제·숨김을 할 수 없음', async () => {
    const { user, other, admin } = setup();
    const { review } = await write(user);
    assert.equal((await request(other, event('GET', '/me'))).review, null);
    await write(other, { expectedVersion: review.version }, 409);
    await request(other, event('DELETE', '', { expectedVersion: review.version }), 404);
    await moderation(other, review, true, 403);
    const response = await user.api.handler(event('GET', '/me'));
    assert.equal(response.headers['cache-control'], 'private, no-store');
    assert.equal(JSON.parse(response.body).isAdmin, false);
    assert.equal((await request(admin, event('GET', '/me'))).isAdmin, true);
    assert.equal((await publicList(user)).reviews[0].body, fields.body);
});

test('숨김은 공개 목록·집계에서 제외하고 본인/관리자만 확인, 수정·재작성으로 우회 불가', async () => {
    const { user, admin, clock, records } = setup();
    const created = (await write(user)).review;
    let hidden = (await moderation(admin, created, true)).review;
    assert.deepEqual(await publicList(user), { reviews: [], count: 0, nextCursor: null });
    assert.equal((await request(user, event('GET', '/me'))).review.status, 'hidden');
    const adminEvent = event('GET'); adminEvent.rawPath = '/admin/reviews/'+venueId;
    assert.equal((await request(admin, adminEvent)).reviews[0].status, 'hidden');
    await request(user, adminEvent, 403);
    clock.now += 4000;
    hidden = (await write(user, { expectedVersion: hidden.version })).review;
    assert.equal(hidden.status, 'hidden');
    await request(user, event('DELETE', '', { expectedVersion: hidden.version }));
    clock.now += 4000;
    const rewritten = (await write(user)).review;
    assert.equal(rewritten.status, 'hidden');
    assert.equal((await publicList(user)).count, 0);
    const visible = (await moderation(admin, rewritten, false)).review;
    assert.equal(visible.status, 'visible');
    assert.equal((await publicList(user)).count, 1);
    assert.ok([...records.values()].filter(item=>item.sk.startsWith('REVIEW_AUDIT#')).length >= 2);
    await request(user, event('DELETE', '', { expectedVersion: visible.version }));
    assert.equal((await publicList(user)).count, 0);
    assert.equal((await request(user, event('GET', '/me'))).review, null);
});

test('입력 길이·별명·한국 날짜·알 수 없는 필드 검증', async () => {
    for (const change of [{ body: '짧음' }, { body: '가'.repeat(501) }, { body: '정상길이지만\u0000제어문자포함' }, { authorAlias: '' }, { authorAlias: '이름\n다음줄' }, { authorAlias: '가'.repeat(25) }, { visitDate: '2026-02-30' }, { visitDate: '2026-12-16' }, { visitDate: 0 }, { expectedVersion: -1 }, { expectedVersion: '0' }, { ownerId: 'forged' }, { status: 'visible' }]) {
        await write(setup().user, change, 400);
    }
    assert.equal((await write(setup().user, { visitDate: '' })).review.visitDate, '');
    const input = event('PUT', '', fields); input.pathParameters.venueId = 'unknown';
    await request(setup().user, input, 400);
});

test('오래된 버전·동시 수정 충돌 때 본문과 집계를 부분 변경하지 않음', async () => {
    const { user, admin, records, clock } = setup();
    const created = (await write(user)).review;
    clock.now += 4000;
    const edited = (await write(user, { expectedVersion: created.version })).review;
    await moderation(admin, created, true, 409);
    await request(user, event('DELETE', '', { expectedVersion: created.version }), 409);
    assert.equal((await publicList(user)).count, 1);
    const options = { records, clock, cancelNext: true }, conflict = lambdaHarness('4', options);
    const before = JSON.stringify([...records]);
    await write(conflict, {}, 409);
    assert.equal(JSON.stringify([...records]), before);
    assert.equal((await publicList(user)).reviews[0].version, edited.version);
});

test('숨겨진 20건 다음 페이지도 조회하고 공개 응답에 비공개 ID를 반환하지 않음', async () => {
    const { user, records } = setup();
    for (let n=0;n<25;n++) {
        const reviewId=String(1800000000000+n)+'-'+crypto.randomUUID();
        const sk='REVIEW#'+reviewId, pk='VENUE#'+venueId;
        records.set(pk+'|'+sk,{pk,sk,reviewId,ownerId:'private-'+n,authorAlias:'공개 별명',body:'테스트용 후기 본문입니다.',visitDate:'',createdAt:'2026-12-15T00:00:00Z',updatedAt:'2026-12-15T00:00:00Z',version:1,status:n>=5?'hidden':'visible'});
    }
    records.set('VENUE#'+venueId+'|REVIEW_STATS',{pk:'VENUE#'+venueId,sk:'REVIEW_STATS',visibleCount:5});
    const first=await publicList(user);assert.equal(first.reviews.length,0);assert.ok(first.nextCursor);assert.equal(first.count,5);
    const second=await publicList(user,{cursor:first.nextCursor});assert.equal(second.reviews.length,5);assert.equal(second.nextCursor,null);
    assert.doesNotMatch(JSON.stringify(second),/private-|ownerId/);
    await request(user,event('GET','',undefined,false,{cursor:'not-a-valid-cursor'}),400);
});

test('집계 배치·짧은 재시도·일일 저장 제한·날짜 변경', async () => {
    const { user, clock } = setup();
    let review=(await write(user)).review;
    await write(user,{expectedVersion:review.version},429);
    for(let n=1;n<20;n++){clock.now+=4000;review=(await write(user,{expectedVersion:review.version})).review;}
    clock.now+=4000;await write(user,{expectedVersion:review.version},429);
    clock.now+=24*3600000;review=(await write(user,{expectedVersion:review.version})).review;
    const input=event('GET');input.rawPath='/review-counts';input.queryStringParameters={venueIds:venueId+','+venueId};
    assert.deepEqual((await request(user,input)).counts,{[venueId]:1});
    input.queryStringParameters.venueIds='unknown';await request(user,input,400);
    assert.equal(review.version,21);
});
