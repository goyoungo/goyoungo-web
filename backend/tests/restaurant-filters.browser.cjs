const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require(process.env.GOYOUNGO_PLAYWRIGHT_ROOT || "playwright");

(async () => {
    const base = process.env.GOYOUNGO_PREVIEW_URL || "http://127.0.0.1:8132";
    const repo = path.resolve(__dirname, "../..");
    const item = (id, name, menus, driveMinutes, hours = "매일 08:00 - 20:00") => ({
        id, name, menus, driveMinutes, hours, address: "강원 횡성군 둔내면 1", phone: "033-000-0000", note: "", recommenders: [], detractors: []
    });
    const sections = [
        { id: "open", title: "운영중", items: [
            item("korean-open", "든든 국밥", ["국밥"], 8),
            item("meat-open", "든든 숯불구이", ["삼겹살", "냉면"], 12),
            item("cafe-open", "산책 카페", ["라떼"], 7),
            item("cafe-far", "하늘 카페", ["커피"], 25, ""),
            item("japanese-open", "스시집", ["초밥", "우동"], 10),
            item("other-open", "식당", [], 15),
            item("chinese-open", "중화반점", ["짜장면"], 20),
            item("western-open", "파스타집", ["파스타"], 16),
            item("world-open", "베트남 식당", ["쌀국수"], 18),
            item("snack-open", "분식집", ["김밥", "라면"], 18),
            item("pub-open", "눈꽃 호프", ["생맥주"], 9)
        ] },
        { id: "closed", title: "폐업", items: [item("korean-closed", "옛 해장국", ["해장국"], 5, "")] }
    ];
    const browser = await chromium.launch({ headless: true, ...(process.env.GOYOUNGO_CHROMIUM_PATH ? { executablePath: process.env.GOYOUNGO_CHROMIUM_PATH } : {}) });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, hasTouch: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== base) return route.abort();
        if (url.pathname === "/assets/site-data.js") {
            const source = await fs.readFile(path.join(repo, "assets/site-data.js"), "utf8");
            return route.fulfill({ contentType: "text/javascript", body: source + "\nwindow.SITE_DATA.pages.welpark.sections=" + JSON.stringify(sections) + ";window.SITE_DATA.config.voteApiUrl=" + JSON.stringify(base + "/qa-api") + ";" });
        }
        if (url.pathname === "/assets/naver-restaurants.js") return route.fulfill({ contentType: "text/javascript", body: "window.NAVER_RESTAURANTS=null;" });
        if (url.pathname === "/assets/auth.js") return route.fulfill({ contentType: "text/javascript", body: 'window.GoyoungoAuth={getAccessToken:()=>null};var s=document.createElement("script");s.src="/assets/page-editor.js";document.head.appendChild(s);' });
        if (url.pathname.startsWith("/qa-api/")) {
            assert.equal(request.method(), "GET", "The test must not write to any API");
            if (url.pathname === "/qa-api/restaurant-overrides") return route.fulfill({ json: { overrides: {} } });
            if (url.pathname === "/qa-api/votes") return route.fulfill({ json: { votes: {} } });
            if (url.pathname === "/qa-api/page-overrides") return route.fulfill({ json: { fields: {} } });
            throw new Error("Unexpected API " + url.pathname);
        }
        return route.continue();
    });

    const check = value => page.locator('#venueCategory input[value="' + value + '"]');
    const all = page.locator("[data-category-all]");
    const reset = page.locator("[data-filter-reset]");
    const menu = page.locator("#venueCategory");
    const summary = menu.locator("summary");
    async function openCategories() {
        if (!await menu.evaluate(element => element.open)) await summary.click();
    }
    async function selectCategory(value, checked = true) {
        await openCategories();
        if (checked) await check(value).check();
        else await check(value).uncheck();
    }
    async function selectAll() {
        await openCategories();
        await all.click();
    }
    async function matches(expected) {
        const sorted = expected.slice().sort();
        for (const selector of [".data-table tbody [data-venue]", ".mobile-cards [data-venue]"]) {
            const ids = await page.locator(selector).evaluateAll(elements => elements.filter(element => !element.hidden).map(element => element.dataset.venue).sort());
            assert.deepEqual(ids, sorted);
        }
        assert.equal(await page.locator("#resultCount strong").innerText(), String(expected.length));
    }
    async function assertContrast() {
        const ratio = await page.locator('label.restaurant-category-option:has(input:checked)').first().evaluate(element => {
            const style = getComputedStyle(element);
            const luminance = color => {
                const rgb = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => {
                    value /= 255;
                    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
                });
                return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
            };
            const a = luminance(style.color), b = luminance(style.backgroundColor);
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
        assert.ok(ratio >= 4.5, "Selected category contrast " + ratio);
    }
    try {
        await page.goto(base + "/snowbro/welpark-restaurants.html", { waitUntil: "domcontentloaded" });
        await summary.waitFor();
        assert.equal(await page.locator('#venueCategory input[type="checkbox"]').count(), 11);
        assert.equal(await all.getAttribute("aria-pressed"), "true");
        assert.equal(await menu.evaluate(element => element.open), false);
        assert.equal(await page.locator(".restaurant-category-panel").isVisible(), false);
        assert.equal(await page.locator("#venueCategorySummary").innerText(), "전체 음식");
        await matches(sections.flatMap(section => section.items.map(item => item.id)));
        assert.deepEqual((await page.locator('tbody [data-venue="meat-open"]').getAttribute("data-categories")).split(" "), ["korean", "meat", "noodles"]);

        await openCategories();
        await page.locator('label.restaurant-category-option:has(input[value="korean"]) span').click();
        assert.equal(await check("korean").isChecked(), true, "Clicking category text must toggle its checkbox");
        assert.equal(await menu.evaluate(element => element.open), true, "Clicking category text must keep the dropdown open");
        await page.locator('label.restaurant-category-option:has(input[value="korean"]) span').click();
        assert.equal(await check("korean").isChecked(), false, "Clicking selected text must uncheck it exactly once");
        assert.equal(await menu.evaluate(element => element.open), true);
        const koreanLabel = page.locator('label.restaurant-category-option:has(input[value="korean"])');
        const bounds = await koreanLabel.boundingBox();
        await koreanLabel.click({ position: { x: bounds.width - 12, y: bounds.height / 2 } });
        assert.equal(await check("korean").isChecked(), true, "Clicking category padding must also toggle its checkbox");
        assert.equal(await menu.evaluate(element => element.open), true);
        await matches(["korean-open", "meat-open", "snack-open", "korean-closed"]);
        await page.locator('label.restaurant-category-option:has(input[value="cafe"]) span').click();
        assert.equal(await check("cafe").isChecked(), true);
        assert.equal(await menu.evaluate(element => element.open), true);
        await matches(["korean-open", "meat-open", "snack-open", "korean-closed", "cafe-open", "cafe-far"]);
        assert.equal(await all.getAttribute("aria-pressed"), "false");
        assert.equal(await menu.evaluate(element => element.open), true);
        assert.equal(await page.locator("#venueCategorySummary").innerText(), "한식 외 1개");
        await page.locator("[data-category-close]").click();
        assert.equal(await menu.evaluate(element => element.open), false);
        await summary.focus();
        await page.keyboard.press("Enter");
        assert.equal(await menu.evaluate(element => element.open), true);
        await page.keyboard.press("Escape");
        assert.equal(await menu.evaluate(element => element.open), false);
        assert.equal(await summary.evaluate(element => document.activeElement === element), true);
        await openCategories();
        await page.locator('.search-field label[for="venueSearch"]').click();
        assert.equal(await menu.evaluate(element => element.open), false);
        await page.locator("#venueStatus").selectOption("open");
        await page.locator("#venueDistance").selectOption("10");
        await page.locator("#venueHours").check();
        await matches(["korean-open", "cafe-open"]);
        await page.locator("#venueSearch").fill("산책");
        await matches(["cafe-open"]);

        await selectAll();
        assert.equal(await page.locator("#venueCategory input:checked").count(), 0);
        assert.equal(await page.locator("#venueSearch").inputValue(), "산책");
        assert.equal(await page.locator("#venueStatus").inputValue(), "open");
        assert.equal(await page.locator("#venueDistance").inputValue(), "10");
        assert.equal(await page.locator("#venueHours").isChecked(), true);
        await matches(["cafe-open"]);
        await selectCategory("meat");
        await matches([]);
        assert.equal(await page.locator("#searchEmpty").isVisible(), true);
        assert.equal(await page.locator("[data-random-pick]").isDisabled(), true);

        await reset.click();
        assert.equal(await page.locator("#venueSearch").inputValue(), "");
        assert.equal(await page.locator("#venueStatus").inputValue(), "all");
        assert.equal(await page.locator("#venueDistance").inputValue(), "all");
        assert.equal(await page.locator("#venueHours").isChecked(), false);
        assert.equal(await all.getAttribute("aria-pressed"), "true");
        await selectCategory("meat");
        await selectCategory("cafe");
        await matches(["meat-open", "cafe-open", "cafe-far"]);
        await page.locator("[data-category-close]").click();
        for (let index = 0; index < 8; index++) {
            await page.locator("[data-random-pick]").click();
            const id = await page.locator("[data-random-result]").getAttribute("data-random-venue");
            assert.ok(["meat-open", "cafe-open", "cafe-far"].includes(id));
        }
        await assertContrast();
        await page.evaluate(() => document.documentElement.dataset.theme = "dark");
        await assertContrast();
        await fs.mkdir(path.join(repo, ".qa-artifacts"), { recursive: true });
        await page.locator(".restaurant-finder").screenshot({ path: path.join(repo, ".qa-artifacts/category-desktop-dark.png") });

        await selectAll();
        await selectCategory("japanese");
        await matches(["japanese-open"]);
        await selectCategory("western");
        await matches(["japanese-open", "western-open"]);
        await selectAll();
        await selectCategory("world");
        await matches(["world-open"]);
        await selectAll();
        await selectCategory("noodles");
        const noodleIds = ["meat-open", "japanese-open", "chinese-open", "western-open", "world-open", "snack-open"];
        await matches(noodleIds);
        await selectCategory("meat");
        await matches(noodleIds);
        await selectAll();
        await selectCategory("snack");
        await matches(["snack-open"]);
        await selectAll();
        await selectCategory("pub");
        await matches(["pub-open"]);

        await selectAll();
        await check("korean").focus();
        await page.keyboard.press("Space");
        assert.equal(await check("korean").isChecked(), true);
        await matches(["korean-open", "meat-open", "snack-open", "korean-closed"]);
        await page.locator("#venueStatus").selectOption("closed");
        await matches(["korean-closed"]);
        assert.equal(await page.locator("[data-random-pick]").isDisabled(), true);
        await page.locator("#venueStatus").selectOption("open");
        await page.locator("#venueSearch").fill("국밥");
        await page.locator("[data-random-pick]").click();
        assert.equal(await page.locator("[data-random-result]").getAttribute("data-random-venue"), "korean-open");
        await selectCategory("korean", false);
        assert.equal(await all.getAttribute("aria-pressed"), "true");

        await reset.click();
        await page.setViewportSize({ width: 390, height: 844 });
        await openCategories();
        await page.locator('label.restaurant-category-option:has(input[value="chinese"]) span').tap();
        assert.equal(await check("chinese").isChecked(), true);
        assert.equal(await menu.evaluate(element => element.open), true);
        await page.locator('label.restaurant-category-option:has(input[value="cafe"]) span').tap();
        assert.equal(await check("cafe").isChecked(), true);
        assert.equal(await menu.evaluate(element => element.open), true);
        await matches(["chinese-open", "cafe-open", "cafe-far"]);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok(await page.locator("[data-category-close]").evaluate(button => {
            const panel = button.closest("fieldset").getBoundingClientRect();
            const rect = button.getBoundingClientRect();
            return rect.top >= panel.top && rect.bottom <= panel.bottom;
        }));
        await page.locator(".restaurant-category-panel").screenshot({ path: path.join(repo, ".qa-artifacts/category-dropdown-mobile-dark.png") });
        await page.locator("[data-category-close]").click();
        await page.locator(".restaurant-finder").screenshot({ path: path.join(repo, ".qa-artifacts/category-mobile-dark.png") });
        await page.evaluate(() => document.documentElement.dataset.theme = "light");
        await assertContrast();
        await page.setViewportSize({ width: 320, height: 740 });
        await openCategories();
        await page.locator("[data-category-close]").focus();
        await page.keyboard.press("Tab");
        await page.waitForFunction(() => !document.getElementById("venueCategory").open);
        assert.equal(await menu.evaluate(element => element.open), false);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ result: "MULTI_TAG_RESTAURANTS_OK", textAndPaddingClick: true, textTouch: true, overlappingMembership: true, separateCuisineAndFoodTypes: true, noDuplicateResults: true, unionFiltering: true, otherFiltersIntersect: true, categoryOnlyAndFullReset: true, randomRespectsSelection: true, summaryAndDropdownDismissal: true, keyboard: true, lightDarkContrast: true, mobileWidths: [390, 320], consoleErrors: 0 }));
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
