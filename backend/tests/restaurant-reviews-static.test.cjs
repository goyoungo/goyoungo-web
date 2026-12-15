const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('11개 맛집 페이지에만 후기 모듈을 연결하고 기존 루트 이동 페이지는 유지',()=>{
 const files=fs.readdirSync(path.join(root,'snowbro')).filter(file=>file.endsWith('-restaurants.html'));
 assert.equal(files.length,11);
 for(const file of files){
  const html=read('snowbro/'+file);
  assert.match(html,/restaurant-reviews\.css\?v=20261215-reviews2/);
  assert.ok(html.indexOf('/assets/restaurant-reviews.js?')<html.indexOf('/assets/site.js?'));
  assert.match(read(file),/http-equiv="refresh"/);
 }
 assert.doesNotMatch(read('runbro/index.html'),/restaurant-reviews\.(js|css)/);
 assert.doesNotMatch(read('blog/index.html'),/restaurant-reviews\.(js|css)/);
});

test('후기 버튼의 이름·식별자는 HTML 이스케이프하고 반복 렌더 때 이벤트를 중복 등록하지 않음',()=>{
 const window={addEventListener:()=>{}},document={addEventListener:()=>{}};
 const sandbox={window,document,console,Map,Set,Intl};vm.createContext(sandbox);
 vm.runInContext(read('assets/restaurant-reviews.js'),sandbox);
 const html=window.GoyoungoReviews.buttonHtml({id:'" onclick="bad',name:'<script>bad</script>'});
 assert.doesNotMatch(html,/<script>|data-venue-reviews="" onclick/);
 assert.match(html,/&lt;script&gt;/);
 let listeners=0;const element={querySelectorAll:()=>[],addEventListener:()=>listeners++};
 window.GoyoungoReviews.mount({root:element,items:[],apiUrl:'',preview:true});
 window.GoyoungoReviews.mount({root:element,items:[],apiUrl:'',preview:true});
 assert.equal(listeners,1);
});

test('후기창에만 실제 Pretendard와 10pt를 적용, 입력창 크기와 기존 표 구조 유지',()=>{
 const css=read('assets/restaurant-reviews.css');
 assert.match(css,/font-family: "Goyoungo Review Pretendard"/);
 assert.match(css,/--rr-copy: 10pt/);
 assert.doesNotMatch(css,/^body\s*\{/m);
 assert.match(css,/\.rr-input[^}]*font-size: 16px/s);
 assert.equal(fs.readFileSync(path.join(root,'assets/fonts/PretendardVariable.woff2')).subarray(0,4).toString(),'wOF2');
 assert.match(read('assets/fonts/LICENSE.txt'),/SIL OPEN FONT LICENSE/);
 const site=read('assets/site.js');
 assert.match(site,/<th scope="col">이름<\/th><th scope="col">메뉴 및 기타<\/th><th scope="col">주소<\/th>/);
 assert.match(site,/data-random-pick/);assert.match(site,/restaurantCategoryFiltersHtml\(\)/);
});
