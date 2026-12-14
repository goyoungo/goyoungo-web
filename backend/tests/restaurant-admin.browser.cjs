const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require(process.env.GOYOUNGO_PLAYWRIGHT_ROOT || "playwright");
const { lambdaHarness } = require("./voting-runtime.cjs");

(async () => {
    const base = process.env.GOYOUNGO_PREVIEW_URL || "http://127.0.0.1:8132";
    const repo = path.resolve(__dirname, "../..");
    const venueId = "naver-1009744101";
    const fixture = { id: venueId, name: "테스트 카페", menus: ["라떼"], address: "테스트 주소", phone: "", hours: "", note: "", driveMinutes: 5, recommenders: [], detractors: [] };
    const runtime = lambdaHarness();
    let role = "guest", writes = 0;
    const errors = [];
    const browser = await chromium.launch({ headless: true, executablePath: process.env.GOYOUNGO_CHROMIUM_PATH });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== base) return route.abort();
        if (url.pathname === "/assets/site-data.js") {
            const source = await fs.readFile(path.join(repo, "assets/site-data.js"), "utf8");
            return route.fulfill({ contentType: "text/javascript", body: source + "\nwindow.SITE_DATA.pages.welpark.sections=" + JSON.stringify([{ id: "open", title: "운영중", items: [fixture] }, { id: "closed", title: "폐업", items: [] }]) + ";window.SITE_DATA.config.voteApiUrl=" + JSON.stringify(base + "/qa-api") + ";" });
        }
        if (url.pathname === "/assets/naver-restaurants.js") return route.fulfill({ contentType: "text/javascript", body: "window.NAVER_RESTAURANTS=null;" });
        if (url.pathname === "/assets/auth.js") return route.fulfill({ contentType: "text/javascript", body: 'window.GoyoungoAuth={getAccessToken:()=>'+JSON.stringify(role === "admin" ? "t".repeat(30) : null)+'};setTimeout(()=>document.dispatchEvent(new CustomEvent("goyoungo:authchange",{detail:{authenticated:'+JSON.stringify(role === "admin")+'}})),20);' });
        if (url.pathname.startsWith("/qa-api/")) {
            const rawPath = url.pathname.replace("/qa-api", "");
            if (request.method() === "PUT") writes++;
            const result = await runtime.api.handler({ rawPath, requestContext: { http: { method: request.method() } }, headers: request.headers(), queryStringParameters: Object.fromEntries(url.searchParams), pathParameters: { venueId }, body: request.postData() });
            return route.fulfill({ status: result.statusCode, headers: result.headers, body: result.body });
        }
        return route.continue();
    });
    const form = page.locator("[data-admin-form]");
    const category = id => form.locator('[name="foodCategories"][value="' + id + '"]');
    async function open() {
        await page.locator('tbody [data-admin-edit]').click();
        await form.waitFor({ state: "visible" });
    }
    async function tags(expected) {
        await page.waitForFunction(({ venueId, expected }) => document.querySelector('tbody [data-venue="'+venueId+'"]')?.dataset.categories === expected.join(" "), { venueId, expected });
        for (const selector of ["tbody", ".mobile-cards"]) assert.deepEqual((await page.locator(selector+' [data-venue="'+venueId+'"]').getAttribute("data-categories")).split(" "), expected);
    }
    async function save() {
        const response = page.waitForResponse(response => response.request().method() === "PUT");
        await form.locator('[type="submit"]').click();
        assert.equal((await response).status(), 200);
        await form.waitFor({ state: "hidden" });
    }
    try {
        await page.goto(base + "/snowbro/welpark-restaurants.html", { waitUntil: "domcontentloaded" });
        await tags(["cafe"]);
        assert.equal(await page.locator('tbody [data-admin-edit]').isVisible(), false);
        role = "admin";
        await page.reload({ waitUntil: "domcontentloaded" });
        await open();
        assert.equal(await form.locator('[name="foodCategoriesAuto"]').isChecked(), true);
        assert.equal(await category("cafe").isChecked(), true);
        assert.equal(await category("cafe").isDisabled(), true);
        assert.equal(await form.locator('[name="foodCategories"]').count(), 11);
        await form.locator('[name="foodCategoriesAuto"]').uncheck();
        await category("cafe").uncheck();
        const before = writes;
        await form.locator('[type="submit"]').click();
        assert.equal(writes, before);
        assert.match(await page.locator('[data-admin-status]').innerText(), /한 개 이상/);
        for (const id of ["korean", "meat", "noodles"]) await category(id).check();
        await save();
        await tags(["korean", "meat", "noodles"]);
        await page.reload({ waitUntil: "domcontentloaded" });
        await tags(["korean", "meat", "noodles"]);
        await open();
        assert.equal(await form.locator('[name="foodCategoriesAuto"]').isChecked(), false);
        assert.equal(await category("meat").isChecked(), true);
        await form.locator('[name="menus"]').fill("라떼\n케이크");
        assert.equal(await category("cafe").isChecked(), false);
        await save();
        await tags(["korean", "meat", "noodles"]);
        await page.locator('#venueCategory summary').click();
        await page.locator('#venueCategory input[value="meat"]').check();
        assert.equal(await page.locator('#resultCount strong').innerText(), "1");
        await page.locator('[data-category-all]').click();
        await page.locator('#venueCategory input[value="cafe"]').check();
        assert.equal(await page.locator('#resultCount strong').innerText(), "0");
        await page.locator('[data-filter-reset]').click();
        await open();
        const historyResponse = page.waitForResponse(response => response.url().includes("/history"));
        await page.locator('[data-admin-history]').click();
        const history = (await (await historyResponse).json()).history;
        const oldest = history.find(entry => !Object.hasOwn(entry.before, "foodCategories"));
        assert.ok(oldest);
        await page.locator('[data-admin-restore="'+oldest.revision+'"]').click();
        await form.waitFor({ state: "hidden" });
        await tags(["cafe"]);
        await open();
        assert.equal(await form.locator('[name="foodCategoriesAuto"]').isChecked(), true);
        await form.locator('[name="menus"]').fill("초밥\n우동");
        assert.equal(await category("japanese").isChecked(), true);
        assert.equal(await category("noodles").isChecked(), true);
        await save();
        await tags(["japanese", "noodles", "cafe"]);
        await open();
        await form.locator('[name="foodCategoriesAuto"]').uncheck();
        await category("other").check();
        for (const theme of ["light", "dark"]) {
            await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
            const ratio = await category("other").evaluate(input => {
                const style = getComputedStyle(input.closest("label"));
                const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
                const a = luminance(style.color), b = luminance(style.backgroundColor);
                return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
            });
            assert.ok(ratio >= 4.5, theme + " contrast " + ratio);
        }
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            assert.ok(await page.locator('.admin-dialog').evaluate(element => element.scrollWidth <= element.clientWidth), "Modal overflow at " + width);
        }
        await page.locator('.admin-food-categories').scrollIntoViewIfNeeded();
        await page.locator('.admin-food-categories').screenshot({ path: path.join(repo, ".qa-artifacts/admin-food-categories-mobile-dark.png") });
        await page.locator('[data-admin-close]').click();
        role = "guest";
        await page.reload({ waitUntil: "domcontentloaded" });
        await tags(["japanese", "noodles", "cafe"]);
        assert.equal(await page.locator('.mobile-cards [data-admin-edit]').isVisible(), false);
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ result: "ADMIN_FOOD_CATEGORIES_OK", persisted: true, publicFilters: true, automaticReset: true, historyRestore: true, invalidEmptySelection: true, mobile: [390, 320], lightDarkContrast: true, consoleErrors: 0 }));
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
