const test = require("node:test");
const assert = require("node:assert/strict");
const { lambdaHarness } = require("./voting-runtime.cjs");
const taxonomy = require("../../assets/restaurant-taxonomy.js");
const venueId = "naver-1009744101";

function event(fields, token = "t".repeat(30)) {
    return { rawPath: "/admin/restaurants/" + venueId, pathParameters: { venueId }, requestContext: { http: { method: "PUT" } }, headers: token ? { authorization: "Bearer " + token } : {}, body: JSON.stringify({ fields }) };
}
async function read(api) {
    const response = await api.handler({ rawPath: "/restaurant-overrides", requestContext: { http: { method: "GET" } }, queryStringParameters: { venueIds: venueId } });
    assert.equal(response.statusCode, 200);
    return JSON.parse(response.body).overrides[venueId].fields;
}

test("관리자 음식 분류 저장·공개 재조회·자동 복귀", async () => {
    const { api } = lambdaHarness();
    const response = await api.handler(event({ name: "카페", menus: ["라떼"], foodCategories: ["noodles", "korean", "meat", "meat"] }));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body).fields.foodCategories, ["korean", "meat", "noodles"]);
    assert.deepEqual(taxonomy.classify(await read(api)), ["korean", "meat", "noodles"]);
    assert.equal((await api.handler(event({ name: "카페", menus: ["라떼"], foodCategories: null }))).statusCode, 200);
    const fields = await read(api);
    assert.equal(fields.foodCategories, null);
    assert.deepEqual(taxonomy.classify(fields), ["cafe"]);
});

test("음식 분류는 허용된 값만 저장하고 잘못된 배열은 거부", async () => {
    const { api } = lambdaHarness();
    for (const value of [[], "korean", ["unknown"], [1], [{ id: "meat" }], Array(12).fill("meat")]) {
        const response = await api.handler(event({ foodCategories: value }));
        assert.equal(response.statusCode, 400, JSON.stringify(value));
    }
    assert.equal((await api.handler(event({ foodCategories: ["other"] }))).statusCode, 200);
    assert.deepEqual((await read(api)).foodCategories, ["other"]);
});

test("비로그인·일반 회원·만료 계정은 분류 수정 불가", async () => {
    for (const [runtime, token, expected] of [[lambdaHarness(), "", 401], [lambdaHarness("2"), "t".repeat(30), 403], [lambdaHarness("1", { expiresIn: 0 }), "t".repeat(30), 401]]) {
        assert.equal((await runtime.api.handler(event({ foodCategories: ["meat"] }, token))).statusCode, expected);
    }
});

test("분류 변경도 기존 이력에서 복원되며 분류가 없는 옛 이력도 호환", async () => {
    const { api } = lambdaHarness();
    await api.handler(event({ name: "카페", menus: ["라떼"] }));
    await api.handler(event({ name: "카페", menus: ["라떼"], foodCategories: ["meat"] }));
    const historyResponse = await api.handler({ ...event({}), rawPath: "/admin/restaurants/" + venueId + "/history", requestContext: { http: { method: "GET" } } });
    const entry = JSON.parse(historyResponse.body).history.find(item => item.after.foodCategories);
    assert.ok(entry);
    const restored = await api.handler({ ...event({}), body: JSON.stringify({ restoreRevision: entry.revision }) });
    assert.equal(restored.statusCode, 200);
    assert.deepEqual(taxonomy.classify(await read(api)), ["cafe"]);
});

test("서버 허용 분류와 공개 음식 종류 정의가 동일", () => {
    const source = require("./voting-runtime.cjs").sourceLambdaCode();
    const serverIds = JSON.parse(source.match(/const categoryIds = (\[[^\n]+\]);/)[1]);
    assert.deepEqual(serverIds, taxonomy.categories.map(category => category.id));
});
