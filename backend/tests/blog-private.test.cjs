const test = require("node:test");
const assert = require("node:assert/strict");
const { lambdaHarness } = require("./voting-runtime.cjs");
const fixtures = require("./blog-fixtures.cjs");

function event(rawPath, pagePath, token = "t".repeat(30)) {
    return { rawPath, requestContext: { http: { method: "GET" } }, headers: token ? { authorization: "Bearer " + token } : {}, queryStringParameters: { pagePath } };
}
function runtime(userId, options) {
    const value = lambdaHarness(userId, options);
    for (const [key, source] of Object.entries(fixtures)) value.objects.set("private-blog/" + key, { Body: Buffer.from(source) });
    return value;
}
test("비로그인·일반 회원·만료 계정은 블로그 본문과 수정값을 읽을 수 없음", async () => {
    for (const [value, token, status] of [[runtime(), "", 401], [runtime("2"), "t".repeat(30), 403], [runtime("1", { expiresIn: 0 }), "t".repeat(30), 401]]) {
        for (const pagePath of ["/blog/", "/blog/goyoungo-building-story.html"]) {
            for (const rawPath of ["/admin/blog", "/page-overrides"]) {
                const response = await value.api.handler(event(rawPath, pagePath, token));
                assert.equal(response.statusCode, status);
                assert.ok(!response.body.includes("PRIVATE_BLOG_BODY_SENTINEL"));
                assert.equal(JSON.parse(response.body).html, undefined);
            }
        }
    }
});
test("관리자만 비공개 저장소의 글을 조회하고 캐시·색인 금지", async () => {
    const { api } = runtime();
    const response = await api.handler(event("/admin/blog", "/blog/goyoungo-building-story.html"));
    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.match(body.html, /PRIVATE_BLOG_BODY_SENTINEL/);
    assert.ok(!body.html.includes("<head>"));
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.match(response.headers["x-robots-tag"], /noindex/);
    assert.equal((await api.handler(event("/admin/blog", "/about.html"))).statusCode, 404);
    assert.equal((await api.handler(event("/admin/blog", "/blog/../../secret"))).statusCode, 400);
});
test("본문 누락·잘못된 파일은 공개하지 않고 실패 처리", async () => {
    assert.equal((await lambdaHarness().api.handler(event("/admin/blog", "/blog/"))).statusCode, 404);
    const value = runtime();
    value.objects.set("private-blog/index.html", { Body: Buffer.from('<title>bad</title><main><script>alert(1)</script></main>') });
    assert.equal((await value.api.handler(event("/admin/blog", "/blog/"))).statusCode, 500);
});
