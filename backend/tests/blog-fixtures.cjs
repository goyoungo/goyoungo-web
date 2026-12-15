const card = '<h3 data-page-sync-id="blog-post-01-title" data-page-sync-path="/blog/goyoungo-building-story.html">비공개 테스트 글</h3>';
module.exports = {
    "index.html": '<html><head><title>테스트 블로그</title></head><body><main><div class="blog-shell"><h1>관리자 테스트 블로그</h1><a class="article-card" href="/blog/goyoungo-building-story.html">' + card + '</a></div></main></body></html>',
    "goyoungo-building-story.html": '<html><head><title>비공개 테스트 글</title></head><body><main><div class="post-shell"><article><h1 data-page-sync-id="blog-post-01-title" data-page-sync-path="/blog/goyoungo-building-story.html">비공개 테스트 글</h1><p>PRIVATE_BLOG_BODY_SENTINEL</p><a href="/blog/">블로그 목록</a></article></div></main></body></html>'
};
