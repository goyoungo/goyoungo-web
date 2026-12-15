const assert = require('node:assert/strict');
const { chromium } = require(process.env.GOYOUNGO_PLAYWRIGHT_ROOT || 'playwright');
const { lambdaHarness } = require('./voting-runtime.cjs');
const fixtures = require('./blog-fixtures.cjs');
(async () => {
 const base = process.env.GOYOUNGO_PREVIEW_URL || 'http://127.0.0.1:8132';
 const browser = await chromium.launch({ headless: true, executablePath: process.env.GOYOUNGO_CHROMIUM_PATH });
 const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
 const runtimes = { admin: lambdaHarness('1'), member: lambdaHarness('2'), expired: lambdaHarness('1', { expiresIn: 0 }), guest: lambdaHarness('2') };
 for (const runtime of Object.values(runtimes)) for (const [key, source] of Object.entries(fixtures)) runtime.objects.set('private-blog/' + key, { Body: Buffer.from(source) });
 let role = 'guest', delay = false, release, fail = false;
 const errors = [], requests = [];
 const token = role => role === 'guest' ? null : ('synthetic-' + role + '-token-1234567890');
 page.on('pageerror', error => errors.push(error.message));
 await page.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url());
  if (url.hostname === 'ndx4bl2obl.execute-api.ap-northeast-3.amazonaws.com') {
   const authorization = request.headers().authorization || '';
   const currentRole = ['admin', 'member', 'expired'].find(value => authorization === 'Bearer ' + token(value)) || 'guest';
   requests.push({ path: url.pathname, role: currentRole, query: url.searchParams.get('pagePath') });
   if (url.pathname === '/admin/blog' && delay) { delay = false; await new Promise(resolve => release = resolve); }
   if (url.pathname === '/admin/blog' && fail) return route.fulfill({ status: 503, json: { message: 'test outage' } });
   const response = await runtimes[currentRole].api.handler({ rawPath: url.pathname, requestContext: { http: { method: request.method() } }, headers: request.headers(), queryStringParameters: Object.fromEntries(url.searchParams), body: request.postData() });
   return route.fulfill({ status: response.statusCode, headers: response.headers, body: response.body });
  }
  if (url.origin !== base) return route.abort();
  if (url.pathname === '/assets/auth.js') return route.fulfill({ contentType: 'text/javascript', body: `window.__testToken=${JSON.stringify(token(role))};window.GoyoungoAuth={getAccessToken:()=>window.__testToken};var script=document.createElement('script');script.src='/assets/page-editor.js';document.head.appendChild(script);` });
  return route.continue();
 });
 async function auth(value) {
  role = value;
  await page.evaluate(token => { window.__testToken = token; document.dispatchEvent(new CustomEvent('goyoungo:authchange', { detail: { authenticated: !!token } })); }, token(role));
 }
 async function locked() {
  await page.waitForFunction(() => document.querySelector('main h1')?.textContent === '비공개 블로그');
  assert.ok(!(await page.locator('main').innerText()).includes('PRIVATE_BLOG_BODY_SENTINEL'));
  assert.equal(await page.locator('body').evaluate(body => body.hasAttribute('data-private-blog-ready')), false);
 }
 try {
  await page.goto(base + '/');
  assert.equal(await page.locator('.portal-service[href="/blog/"]').isVisible(), false);
  await auth('member');
  await page.waitForResponse(response => response.url().endsWith('/admin/me'));
  assert.equal(await page.locator('.portal-service[href="/blog/"]').isVisible(), false);
  await auth('admin');
  await page.locator('.portal-service[href="/blog/"]').waitFor({ state: 'visible' });
  await auth('guest');
  assert.equal(await page.locator('.portal-service[href="/blog/"]').isVisible(), false);
  await page.goto(base + '/blog/goyoungo-building-story.html');
  await locked();
  assert.equal(requests.filter(request => request.path === '/admin/blog').length, 0);
  assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/);
  await auth('member');
  await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes('管理者') || document.querySelector('main [role="status"]')?.textContent.includes('관리자 계정만'));
  await locked();
  await auth('admin');
  await page.locator('.post-shell').waitFor();
  assert.match(await page.locator('main').innerText(), /PRIVATE_BLOG_BODY_SENTINEL/);
  await page.locator('[data-page-editor-start]').waitFor({ state: 'visible' });
  await page.locator('[data-page-editor-start]').click();
  await page.locator('[data-page-sync-id="blog-post-01-title"] .page-editable-text').fill('관리자 저장 확인');
  await page.locator('[data-page-editor-save]').click();
  await page.waitForFunction(() => document.querySelector('[data-page-editor-status]')?.textContent.includes('저장') || document.querySelector('#pageEditorToolbar')?.textContent.includes('저장했습니다'));
  await page.goto(base + '/blog/');
  await page.waitForFunction(() => document.querySelector('[data-page-sync-id="blog-post-01-title"]')?.textContent === '관리자 저장 확인');
  await auth('guest');
  await locked();
  assert.equal(await page.title(), '비공개 블로그 | GO.YOUNGO');
  delay = true;
  await auth('admin');
  await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes('확인하고'));
  while (!release) await new Promise(resolve => setTimeout(resolve, 5));
  await auth('guest');
  const received = page.waitForResponse(response => response.url().includes('/admin/blog'));
  release(); await received;
  await locked();
  fail = true;
  await auth('admin');
  await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes('불러오지 못했습니다') || document.querySelector('main [role="status"]')?.textContent.includes('비공개 블로그입니다'));
  await locked(); fail = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await auth('admin');
  await page.locator('.article-card').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await auth('guest'); await locked();
  assert.deepEqual(errors, []);
  assert.ok(!requests.some(request => request.path === '/page-overrides' && request.query?.startsWith('/blog/') && request.role === 'guest'));
  console.log(JSON.stringify({ result: 'PRIVATE_BLOG_OK', guestsAndMembersDenied: true, adminReadAndEdit: true, sharedTitlePreserved: true, logoutAndStaleResponse: true, failClosed: true, mobile: 390, consoleErrors: 0 }));
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
