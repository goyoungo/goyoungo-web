const test = require("node:test");
const assert = require("node:assert/strict");
const taxonomy = require("../../assets/restaurant-taxonomy.js");

test("요청한 음식 종류와 기존 카페·기타 분류를 유지", () => {
    assert.deepEqual(taxonomy.categories.map(category => category.label), ["한식", "일식", "중식", "양식", "분식", "세계음식", "고기", "면", "호프", "카페·디저트", "기타"]);
});

test("한 업체는 요리권·재료·형태에 동시에 포함", () => {
    const cases = [
        [["삼겹살", "냉면"], ["korean", "meat", "noodles"]],
        [["순댓국"], ["korean", "meat"]],
        [["돈카츠", "우동"], ["japanese", "meat", "noodles"]],
        [["짜장면", "탕수육"], ["chinese", "meat", "noodles"]],
        [["스테이크", "파스타"], ["western", "meat", "noodles"]],
        [["김밥", "라면", "떡볶이"], ["korean", "snack", "noodles"]],
        [["소고기 쌀국수", "분짜"], ["world", "meat", "noodles"]],
        [["후라이드 치킨", "생맥주"], ["meat", "pub"]],
        [["파스타", "라떼"], ["western", "noodles", "cafe"]]
    ];
    cases.forEach(([menus, expected]) => assert.deepEqual(taxonomy.classify({ name: "테스트 식당", menus }), expected, menus.join(", ")));
    assert.deepEqual(taxonomy.classify({ menus: ["김치찌개", "우동", "짬뽕"] }), ["korean", "japanese", "chinese", "noodles"]);
});

test("분식·면, 일식·양식·세계음식을 섞지 않음", () => {
    assert.deepEqual(taxonomy.classify({ menus: ["짜장밥"] }), ["chinese"]);
    assert.deepEqual(taxonomy.classify({ menus: ["쌀국수"] }), ["world", "noodles"]);
    assert.deepEqual(taxonomy.classify({ menus: ["파스타"] }), ["western", "noodles"]);
    assert.deepEqual(taxonomy.classify({ menus: ["우동"] }), ["japanese", "noodles"]);
    assert.deepEqual(taxonomy.classify({ menus: ["막국수"] }), ["korean", "noodles"]);
    assert.deepEqual(taxonomy.classify({ menus: ["짜장 떡볶이"] }), ["korean", "snack"]);
    assert.deepEqual(taxonomy.classify({ menus: ["생선구이"] }), ["korean"]);
    assert.deepEqual(taxonomy.classify({ menus: ["소금빵"] }), ["cafe"]);
});

test("주소·메모에 쓰인 음식명으로 잘못 분류하지 않음", () => {
    assert.deepEqual(taxonomy.classify({ name: "고기리 카페", menus: ["라떼"], address: "중식·일식 거리", note: "고기, 파스타, 막국수" }), ["cafe"]);
    assert.deepEqual(taxonomy.classify({ name: "식당", address: "카페 거리", note: "한식 고기 면" }), ["other"]);
    assert.deepEqual(taxonomy.classify({ name: "비어드파파", menus: ["슈크림빵"] }), ["cafe"]);
    assert.deepEqual(taxonomy.classify({ name: "봉구비어" }), ["pub"]);
});

test("명시한 원본 분류는 중복·알 수 없는 값을 제거하고 우선 적용", () => {
    assert.deepEqual(taxonomy.classify({ name: "카페", foodCategories: ["meat", "korean", "meat", "invalid"] }), ["korean", "meat"]);
    assert.deepEqual(taxonomy.classify({ foodCategories: [] }), ["other"]);
    assert.deepEqual(taxonomy.classify(null), ["other"]);
});
