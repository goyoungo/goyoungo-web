(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.GoyoungoRestaurantTaxonomy = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    var categories = Object.freeze([
        { id: "korean", label: "한식" },
        { id: "japanese", label: "일식" },
        { id: "chinese", label: "중식" },
        { id: "western", label: "양식" },
        { id: "snack", label: "분식" },
        { id: "world", label: "세계음식" },
        { id: "meat", label: "고기" },
        { id: "noodles", label: "면" },
        { id: "pub", label: "호프" },
        { id: "cafe", label: "카페·디저트" },
        { id: "other", label: "기타" }
    ].map(function (category) { return Object.freeze(category); }));

    function classify(item) {
        item = item || {};
        // Explicit source tags can override inference without changing menus.
        if (Array.isArray(item.foodCategories)) {
            var explicit = categories.filter(function (category) {
                return item.foodCategories.indexOf(category.id) !== -1;
            }).map(function (category) { return category.id; });
            return explicit.length ? explicit : ["other"];
        }
        // Addresses, opening hours and free-form notes are not food evidence.
        var name = String(item.name || "").normalize("NFKC").toLocaleLowerCase("ko-KR");
        var menus = (Array.isArray(item.menus) ? item.menus : []).map(String).join(" ").normalize("NFKC").toLocaleLowerCase("ko-KR");
        var text = name + " " + menus;
        var matches = {};

        matches.japanese = /(일식|일본|초밥|스시|사시미|돈카츠|돈까스|돈가스|규카츠|카츠|라멘|우동|소바|오마카세|텐동|규동|가라아게|스키야키|이자카야|카레|\b(?:sushi|ramen|udon|soba)\b)/.test(text);
        matches.chinese = /(중식|중국|중화|(?:짜장|자장)(?!\s*(?:떡볶이|라볶이))|짬뽕|마라|탕수육|깐풍|양꼬치|딤섬|훠궈|북경오리)/.test(text);
        matches.western = /(양식|이탈리[아안]|프렌치|스테이크|파스타|피자|햄버거|버거|리조[또토]|뇨끼|라자냐|브런치|오믈렛|파니니|샌드위치|\b(?:pizza|pasta|burger|steak|bistro|brunch)\b)/.test(text);
        matches.snack = /(분식|김밥|떡볶이|라볶이|라면|쫄면|순대(?!국|곱창)|어묵|핫도그)/.test(text);
        matches.world = /(세계음식|베트남|태국|인도|네팔|터키|멕시코|타코|분짜|쌀\s*국수|팟타이|나시고[렝랭]|똠[얌양]꿍|월남쌈|케밥|탄두리|커리|아사도|\b(?:thai|vietnamese|indian|mexican|taco|kebab)\b)/.test(text);
        matches.meat = /(고기(?!리|동)|갈비|삼겹|한우|소고기|돼지|양고기|불고기|곱창|막창|대창|보쌈|족발|수육|육회|스테이크|돈카츠|돈까스|돈가스|규카츠|탕수육|깐풍기|양꼬치|치킨|찜닭|닭갈비|닭강정|닭발|닭구이|닭꼬치|닭볶음탕|닭도리탕|백숙|삼계탕|오리(?:구이|로스|주물럭|불고기|탕)|순[대댓]국|곰탕|설렁탕)/.test(text);
        matches.noodles = /(국수|냉면|칼국수|막국수|수제비|밀면|쫄면|라면|라멘|라볶이|우동|소바|파스타|(?:짜장|자장)(?!\s*(?:밥|떡볶이|라볶이))|짬뽕(?!밥|탕)|팟타이|\b(?:noodles?|pasta|ramen|udon|soba)\b)/.test(text);
        matches.pub = /(술집|주점|포차|호프|이자카야|선술집|와인\s*바|치맥|맥주|막걸리|비어(?!드)|브루잉|브루어리|양조장|펍|\b(?:pub|bar|brewery|beer|taproom)\b)/.test(name) || /(생맥주|수제맥주|크래프트\s*비어|칵테일|하이볼)/.test(menus);
        matches.cafe = /(카페|까페|커피|베이커리|디저트|도넛|라떼|빵|베이글|케이크|빙수|젤라또|크로[와아]상|\b(?:cafe|coffee|bakery|dessert)\b)/.test(text);

        var foreignCuisine = matches.japanese || matches.chinese || matches.western || matches.world;
        var koreanText = text.replace(/탕수육|오향수육|동파수육/g, "");
        var koreanDishes = /(한식|국밥|순[대댓]국|육개장|해장국|곰탕|설렁탕|된장찌개|김치찌개|백반|한정식|쌈밥|감자탕|갈비탕|갈비찜|닭갈비|찜닭|삼계탕|백숙|닭강정|떡국|만두국|떡만두국|청국장|비빔밥|곤드레|나물밥|불고기|제육|보쌈|족발|수육|감자전|메밀전|전병|부침개|모[둠듬]전|도토리묵|횟집|송어|물회|회덮밥|매운탕|생선구이|생선조림|고등어구이|갈치조림)/.test(koreanText);
        var localDishes = /(국수|냉면|수제비|밀면|한우|삼겹|갈비|숯불|오리로스|고깃집|고기집|찌개|전골|두부|산채)/.test(text);
        matches.korean = koreanDishes || matches.snack || (!foreignCuisine && localDishes);

        var result = categories.filter(function (category) { return matches[category.id]; }).map(function (category) { return category.id; });
        return result.length ? result : ["other"];
    }

    return Object.freeze({ categories: categories, classify: classify });
});
