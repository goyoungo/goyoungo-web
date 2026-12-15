(function () {
    "use strict";
    var settings, venues = new Map(), counts = new Map(), boundRoot, dialog, content, footer, heading, status;
    var active, opener, items = [], own = null, isAdmin = false, includeHidden = false, cursor = null;
    var mode = "list", draft, dirty = false, busy = false, ownReady = true, sequence = 0, countSequence = 0, authSequence = 0, leaveAction;
    function esc(value) { return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]; }); }
    function token() { return window.GoyoungoAuth && window.GoyoungoAuth.getAccessToken ? window.GoyoungoAuth.getAccessToken() : null; }
    function today() { return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
    function dateLabel(value) {
        if (!value) return "";
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.replace(/-/g, ".");
        var date = new Date(value);
        return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date).replace(/-/g, ".") : "";
    }
    function setMessage(message, error) { status.textContent = message || ""; status.hidden = !message; status.dataset.error = error ? "true" : "false"; }
    function setBusy(value) {
        busy = value;
        dialog.setAttribute("aria-busy", String(value));
        dialog.querySelectorAll("button,input,textarea").forEach(function (element) {
            if (value) { element.dataset.rrDisabled = String(element.disabled); element.disabled = true; }
            else { element.disabled = element.dataset.rrDisabled === "true"; delete element.dataset.rrDisabled; }
        });
    }
    async function api(path, options, withAuth) {
        var opts = Object.assign({ credentials: "omit", cache: "no-store" }, options || {});
        opts.headers = Object.assign({}, opts.headers || {});
        if (withAuth) {
            var accessToken = token();
            if (!accessToken) { var noSession = new Error("카카오 로그인이 필요합니다."); noSession.status = 401; throw noSession; }
            opts.headers.Authorization = "Bearer " + accessToken;
        }
        if (opts.body) opts.headers["Content-Type"] = "application/json";
        var response = await fetch(settings.apiUrl + path, opts), payload = {};
        try { payload = await response.json(); } catch (_) { /* Handle malformed service responses below. */ }
        if (!response.ok) { var error = new Error(payload.message || "후기 요청을 처리하지 못했습니다."); error.status = response.status; throw error; }
        return payload;
    }
    function reviewPath(suffix) { return "/reviews/" + encodeURIComponent(active.id) + (suffix || ""); }
    function updateCount(id, count) {
        var number = Number(count);
        if (!Number.isInteger(number) || number < 0) return;
        counts.set(id, number);
        settings.root.querySelectorAll("[data-review-count]").forEach(function (badge) {
            if (badge.dataset.reviewCount !== id) return;
            badge.textContent = number.toLocaleString("ko-KR"); badge.hidden = false;
        });
    }
    async function refreshCounts() {
        if (!settings || settings.preview || !settings.apiUrl) return;
        var request = ++countSequence, ids = Array.from(venues.keys());
        for (var start = 0; start < ids.length; start += 50) {
            try {
                var data = await api("/review-counts?venueIds=" + encodeURIComponent(ids.slice(start, start + 50).join(",")));
                if (request !== countSequence) return;
                Object.keys(data.counts || {}).forEach(function (id) { updateCount(id, data.counts[id]); });
            } catch (_) { return; } // Unknown counts stay hidden rather than becoming an inaccurate zero.
        }
    }
    function focusTitle() { requestAnimationFrame(function () { heading.focus({ preventScroll: true }); }); }
    function syncViewport() {
        if (!dialog || !dialog.open) return;
        var viewport = window.visualViewport, height = viewport ? viewport.height : window.innerHeight;
        var bottom = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
        dialog.style.setProperty("--rr-mobile-height", Math.floor(height * 0.92) + "px");
        dialog.style.setProperty("--rr-keyboard-offset", Math.round(bottom) + "px");
    }
    function ensureDialog() {
        if (dialog) return;
        dialog = document.createElement("dialog");
        dialog.className = "restaurant-review-dialog";
        dialog.setAttribute("data-no-page-edit", "");
        dialog.setAttribute("aria-labelledby", "restaurantReviewTitle");
        dialog.setAttribute("aria-describedby", "restaurantReviewDescription");
        dialog.innerHTML = '<div class="rr-shell"><span class="rr-handle" aria-hidden="true"></span><header class="rr-head"><div><p class="rr-kicker" data-rr-kicker>방문 후기</p><h2 id="restaurantReviewTitle" tabindex="-1"></h2><p id="restaurantReviewDescription">직접 다녀온 경험을 나눠 주세요.</p></div><button class="rr-close" type="button" data-rr-close aria-label="후기 창 닫기">×</button></header><p class="rr-status" data-rr-status role="status" aria-live="polite" hidden></p><div class="rr-content" data-rr-content></div><footer class="rr-footer" data-rr-footer></footer></div>';
        document.body.appendChild(dialog);
        heading = dialog.querySelector("h2"); content = dialog.querySelector("[data-rr-content]"); footer = dialog.querySelector("[data-rr-footer]"); status = dialog.querySelector("[data-rr-status]");
        dialog.addEventListener("cancel", function (event) { event.preventDefault(); requestClose(); });
        dialog.addEventListener("close", function () {
            document.body.removeAttribute("data-review-open"); sequence += 1; draft = null; dirty = false;
            var target = opener && opener.isConnected ? opener : settings.root.querySelector('[data-venue-reviews="' + active.id + '"]');
            if (target) target.focus({ preventScroll: true });
        });
        dialog.addEventListener("click", onClick);
        dialog.addEventListener("input", function (event) {
            if (mode !== "write" || !event.target.closest("[data-rr-form]")) return;
            captureDraft(); dirty = true;
            dialog.querySelector("[data-rr-characters]").textContent = draft.body.length;
            setMessage("");
        });
        dialog.addEventListener("submit", function (event) { if (event.target.matches("[data-rr-form]")) { event.preventDefault(); save(); } });
        dialog.addEventListener("change", function (event) {
            if (event.target.matches("[data-rr-admin-view]") && !busy) { includeHidden = event.target.checked; loadFirst(); }
        });
    }
    function renderReview(review) {
        var mine = own && review.reviewId === own.reviewId && token();
        var hidden = review.status === "hidden";
        return '<article class="rr-review' + (hidden ? ' rr-hidden' : '') + '"><div class="rr-review-head"><span class="rr-avatar" aria-hidden="true">' + esc((review.authorAlias || "눈").slice(0, 1)) + '</span><div><div class="rr-author">' + esc(review.authorAlias) + (mine ? '<span class="rr-tag">내 후기</span>' : '') + (hidden ? '<span class="rr-tag">숨김</span>' : '') + '</div><p class="rr-date">' + (review.visitDate ? '방문 ' + esc(dateLabel(review.visitDate)) + ' · ' : '') + (review.createdAt === review.updatedAt ? '작성 ' : '수정 ') + esc(dateLabel(review.updatedAt)) + '</p></div></div><p class="rr-text">' + esc(review.body) + '</p>' + (hidden && mine ? '<p class="rr-note">관리자가 숨김 처리한 후기입니다. 수정해도 자동으로 공개되지 않습니다.</p>' : '') + ((mine || isAdmin) ? '<div class="rr-actions">' + (mine ? '<button class="rr-text-button" type="button" data-rr-edit>수정</button><button class="rr-text-button" type="button" data-rr-delete>삭제</button>' : '') + (isAdmin ? '<button class="rr-text-button" type="button" data-rr-moderate="' + esc(review.reviewId) + '">' + (hidden ? '다시 공개' : '숨기기') + '</button>' : '') + '</div>' : '') + '</article>';
    }
    function renderList(keepScroll) {
        var scrollTop = keepScroll === true ? content.scrollTop : 0;
        mode = "list"; dirty = false;
        dialog.querySelector("[data-rr-kicker]").textContent = "방문 후기";
        var all = items.slice();
        if (own && own.status === "hidden" && !all.some(function (item) { return item.reviewId === own.reviewId; })) all.unshift(own);
        var count = counts.get(active.id) || 0;
        content.innerHTML = '<div class="rr-summary"><strong><span>' + count.toLocaleString("ko-KR") + '</span>개의 후기</strong><span>최신 작성순</span></div>' + (isAdmin ? '<label class="rr-admin-switch"><input type="checkbox" data-rr-admin-view' + (includeHidden ? ' checked' : '') + '> 숨긴 후기 함께 보기</label>' : '') + (all.length ? all.map(renderReview).join("") : '<div class="rr-empty"><strong>첫 후기를 기다리고 있어요.</strong><p>다녀온 경험을 가장 먼저 나눠 주세요.</p></div>') + (cursor ? '<button class="rr-secondary rr-more" type="button" data-rr-more>후기 더 보기</button>' : '');
        footer.innerHTML = '<button class="rr-primary" type="button" data-rr-write' + (!ownReady ? ' disabled' : '') + '>' + (own && token() ? '내 후기 수정하기' : '후기 남기기') + '</button><p class="rr-footer-note">' + (token() ? '업체마다 내 후기 1개를 남길 수 있어요.' : '읽기는 누구나, 작성할 때만 카카오 로그인.') + '</p>';
        content.scrollTop = scrollTop;
    }
    async function loadFirst() {
        var request = ++sequence, id = active.id, auth = token(), epoch = authSequence;
        items = []; own = null; isAdmin = false; cursor = null; ownReady = !auth;
        mode = "loading"; dirty = false; setMessage("");
        content.innerHTML = '<div class="rr-empty"><p>후기를 불러오는 중입니다.</p></div>'; footer.innerHTML = '';
        if (settings.preview || !settings.apiUrl) {
            content.innerHTML = '<div class="rr-empty"><strong>로컬 미리보기입니다.</strong><p>운영 사이트의 후기를 불러오거나 저장하지 않습니다.</p></div>';
            footer.innerHTML = '<button class="rr-primary" type="button" disabled>운영 사이트에서 후기 작성</button>'; return;
        }
        var privateError = null;
        var mineRequest = auth ? api(reviewPath("/me"), null, true).catch(function (error) { privateError = error; return null; }) : Promise.resolve(null);
        try {
            var results = await Promise.all([api(includeHidden ? "/admin/reviews/" + encodeURIComponent(id) : reviewPath(), null, includeHidden), mineRequest]);
            if (request !== sequence || !dialog.open || id !== active.id) return false;
            items = Array.isArray(results[0].reviews) ? results[0].reviews : []; cursor = results[0].nextCursor || null; updateCount(id, results[0].count);
            if (auth && epoch === authSequence && auth === token() && results[1]) { own = results[1].review || null; isAdmin = results[1].isAdmin === true; ownReady = true; }
            if (privateError && privateError.status === 401 && auth === token()) { window.GoyoungoAuth.invalidateSession(); ownReady = true; }
            renderList(); focusTitle();
            if (privateError && privateError.status !== 401) setMessage("내 후기를 확인하지 못해 작성을 잠시 멈췄습니다. 창을 다시 열어 주세요.", true);
            return true;
        } catch (error) {
            if (request !== sequence || !dialog.open) return false;
            includeHidden = false;
            content.innerHTML = '<div class="rr-empty"><strong>후기를 불러오지 못했습니다.</strong><p>' + esc(error.message) + '</p><button class="rr-secondary" type="button" data-rr-reload>다시 불러오기</button></div>'; footer.innerHTML = '';
            return false;
        }
    }
    async function loadMore() {
        if (!cursor || busy) return;
        var request = sequence, next = cursor;
        setBusy(true);
        try {
            var path = includeHidden ? "/admin/reviews/" + encodeURIComponent(active.id) : reviewPath();
            var payload = await api(path + "?cursor=" + encodeURIComponent(next), null, includeHidden);
            if (request !== sequence || !dialog.open) return;
            var ids = new Set(items.map(function (item) { return item.reviewId; }));
            (payload.reviews || []).forEach(function (item) { if (!ids.has(item.reviewId)) { items.push(item); ids.add(item.reviewId); } });
            cursor = payload.nextCursor || null; updateCount(active.id, payload.count); setBusy(false); renderList(true);
        } catch (error) { if (request === sequence) setMessage(error.message, true); }
        finally { if (busy) setBusy(false); }
    }
    async function open(id, button, afterLoginDraft) {
        if (!venues.has(id) || busy) return;
        ensureDialog(); active = venues.get(id); opener = button || opener; includeHidden = false;
        heading.textContent = active.name; setMessage("");
        if (!dialog.open) dialog.showModal(); document.body.setAttribute("data-review-open", "true"); syncViewport(); focusTitle();
        var loaded = await loadFirst();
        if (loaded && afterLoginDraft && token() && ownReady) { beginWrite(); if (afterLoginDraft.draft) { draft = afterLoginDraft.draft; dirty = true; renderWrite(); } }
    }
    function login(expired) {
        var id = active.id, button = opener, saved = mode === "write" ? captureDraft() : null;
        dirty = false; dialog.close();
        var auth = window.GoyoungoAuth;
        if (!auth) return;
        var resume = function () { open(id, button, { draft: saved }); };
        if (expired && auth.reauthenticate) auth.reauthenticate("로그인이 만료되었습니다. 다시 로그인하면 작성 중인 후기로 돌아옵니다.", resume);
        else auth.requestLogin("후기를 남기려면 카카오 로그인이 필요합니다.", resume);
    }
    function beginWrite() {
        if (busy || !ownReady) return;
        if (!token()) { renderLogin(); return; }
        draft = own ? { authorAlias: own.authorAlias, visitDate: own.visitDate || "", body: own.body } : { authorAlias: "눈사람", visitDate: today(), body: "" };
        dirty = false; renderWrite();
    }
    function renderLogin() {
        mode = "login"; setMessage("");
        content.innerHTML = '<section class="rr-login"><h3>다녀온 이야기,<br>로그인하고 남겨 주세요.</h3><p>읽기는 자유롭게, 작성은 카카오 계정으로.<br>내 후기는 언제든 수정하거나 삭제할 수 있어요.</p><button class="rr-kakao" type="button" data-rr-login>카카오 로그인하고 작성</button></section>';
        footer.innerHTML = '<button class="rr-secondary" type="button" data-rr-list>후기 목록으로</button>'; focusTitle();
    }
    function captureDraft() {
        var form = dialog.querySelector("[data-rr-form]");
        if (form) draft = { authorAlias: form.elements.authorAlias.value, visitDate: form.elements.visitDate.value, body: form.elements.body.value };
        return Object.assign({}, draft);
    }
    function renderWrite() {
        mode = "write"; setMessage("");
        dialog.querySelector("[data-rr-kicker]").textContent = own ? "내 후기 수정" : "후기 작성";
        content.innerHTML = '<p class="rr-write-intro">어떤 시간을 보내셨나요?<span>주문한 메뉴나 방문 팁을 나눠 주세요.</span></p><form id="restaurantReviewForm" data-rr-form novalidate><label class="rr-field"><span>공개 별명</span><input class="rr-input" type="text" name="authorAlias" maxlength="24" required autocomplete="off" value="' + esc(draft.authorAlias) + '"><small>카카오 계정번호는 공개하지 않아요.</small></label><label class="rr-field"><span>방문일 <em>선택</em></span><input class="rr-input" type="date" name="visitDate" max="' + today() + '" value="' + esc(draft.visitDate) + '"></label><label class="rr-field"><span>방문 후기</span><textarea class="rr-input" name="body" maxlength="500" minlength="10" required placeholder="직접 경험한 메뉴나 다음 방문자에게 도움이 될 이야기를 적어 주세요.">' + esc(draft.body) + '</textarea><small class="rr-counter"><span>10자 이상 작성해 주세요.</span><span><b data-rr-characters>' + draft.body.length + '</b> / 500</span></small></label><p class="rr-note">후기는 공개됩니다. 개인 연락처나 다른 사람의 개인정보는 적지 말아 주세요.' + (own && own.status === "hidden" ? ' 숨김 처리된 후기는 수정해도 공개되지 않습니다.' : '') + '</p></form>';
        footer.innerHTML = '<div class="rr-form-actions"><button class="rr-secondary" type="button" data-rr-cancel>취소</button><button class="rr-primary" type="submit" form="restaurantReviewForm">' + (own ? '후기 수정하기' : '후기 등록하기') + '</button></div><p class="rr-footer-note">별명은 24자 이내, 후기는 500자 이내로 남길 수 있어요.</p>';
        content.scrollTop = 0; focusTitle();
    }
    async function save() {
        if (busy || mode !== "write" || settings.preview) return;
        captureDraft();
        if (!token()) { login(true); return; }
        if (!draft.authorAlias.trim() || draft.authorAlias.trim().length > 24) { setMessage("공개 별명을 1~24자로 입력해 주세요.", true); return; }
        if (draft.body.trim().length < 10 || draft.body.trim().length > 500) { setMessage("후기는 10~500자로 입력해 주세요.", true); return; }
        if (draft.visitDate && draft.visitDate > today()) { setMessage("방문일은 오늘 이전까지 선택해 주세요.", true); return; }
        setBusy(true); setMessage("후기를 저장하는 중입니다.");
        try {
            await api(reviewPath(), { method: "PUT", body: JSON.stringify(Object.assign({}, draft, { expectedVersion: own ? own.version : 0 })) }, true);
            dirty = false; setBusy(false); await loadFirst(); setMessage("후기를 저장했습니다.");
        } catch (error) { setBusy(false); if (error.status === 401) login(true); else setMessage(error.message, true); }
    }
    function confirmLeave(action) {
        captureDraft(); mode = "confirm-leave"; leaveAction = action;
        content.innerHTML = '<section class="rr-confirm"><h3>작성 중인 내용이 있어요.</h3><p>저장하지 않고 나가면 입력한 내용은 사라집니다.</p><button class="rr-primary" type="button" data-rr-continue>계속 작성하기</button><button class="rr-secondary" type="button" data-rr-discard>저장하지 않고 나가기</button></section>'; footer.innerHTML = ''; focusTitle();
    }
    function requestClose() { if (busy) return; if (mode === "write" && dirty) confirmLeave(function () { dialog.close(); }); else dialog.close(); }
    function confirmDelete() {
        if (!own || !token() || busy) return;
        mode = "confirm-delete"; setMessage("");
        content.innerHTML = '<section class="rr-confirm"><h3>내 후기를 삭제할까요?</h3><p>삭제한 후기는 되돌릴 수 없습니다.</p><button class="rr-primary" type="button" data-rr-delete-confirm>후기 삭제하기</button><button class="rr-secondary" type="button" data-rr-list>취소</button></section>'; footer.innerHTML = ''; focusTitle();
    }
    async function remove() {
        if (!own || busy) return;
        setBusy(true);
        try { await api(reviewPath(), { method: "DELETE", body: JSON.stringify({ expectedVersion: own.version }) }, true); setBusy(false); await loadFirst(); setMessage("내 후기를 삭제했습니다."); }
        catch (error) { setBusy(false); if (error.status === 401) login(true); else setMessage(error.message, true); }
    }
    function confirmModeration(id) {
        if (!isAdmin || busy) return;
        var review = items.find(function (item) { return item.reviewId === id; }) || (own && own.reviewId === id ? own : null);
        if (!review) return;
        mode = "confirm-moderate"; setMessage("");
        content.innerHTML = '<section class="rr-confirm"><h3>' + (review.status === "hidden" ? '이 후기를 다시 공개할까요?' : '이 후기를 숨길까요?') + '</h3><p>' + (review.status === "hidden" ? '누구나 후기 목록에서 읽을 수 있게 됩니다.' : '공개 목록과 후기 수에서 제외됩니다. 작성자와 관리자만 확인할 수 있습니다.') + '</p><button class="rr-primary" type="button" data-rr-moderate-confirm="' + esc(id) + '" data-rr-version="' + review.version + '" data-rr-hidden="' + (review.status !== "hidden") + '">' + (review.status === "hidden" ? '다시 공개하기' : '숨김 처리하기') + '</button><button class="rr-secondary" type="button" data-rr-list>취소</button></section>'; footer.innerHTML = ''; focusTitle();
    }
    async function moderate(button) {
        if (!isAdmin || busy) return;
        var hidden = button.dataset.rrHidden === "true", id = button.dataset.rrModerateConfirm, expectedVersion = Number(button.dataset.rrVersion);
        setBusy(true);
        try { await api("/admin/reviews/" + encodeURIComponent(active.id) + "/" + encodeURIComponent(id), { method: "PUT", body: JSON.stringify({ hidden: hidden, expectedVersion: expectedVersion }) }, true); setBusy(false); await loadFirst(); setMessage(hidden ? "후기를 숨겼습니다." : "후기를 다시 공개했습니다."); }
        catch (error) { setBusy(false); if (error.status === 401) login(true); else setMessage(error.message, true); }
    }
    function onClick(event) {
        if (event.target === dialog) { var rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) requestClose(); return; }
        var button = event.target.closest("button"); if (!button || busy) return;
        if (button.hasAttribute("data-rr-close")) requestClose();
        else if (button.hasAttribute("data-rr-write") || button.hasAttribute("data-rr-edit")) beginWrite();
        else if (button.hasAttribute("data-rr-login")) login(false);
        else if (button.hasAttribute("data-rr-list")) { setMessage(""); renderList(); }
        else if (button.hasAttribute("data-rr-cancel")) { if (dirty) confirmLeave(renderList); else renderList(); }
        else if (button.hasAttribute("data-rr-continue")) renderWrite();
        else if (button.hasAttribute("data-rr-discard")) { dirty = false; leaveAction(); }
        else if (button.hasAttribute("data-rr-delete")) confirmDelete();
        else if (button.hasAttribute("data-rr-delete-confirm")) remove();
        else if (button.hasAttribute("data-rr-moderate")) confirmModeration(button.dataset.rrModerate);
        else if (button.hasAttribute("data-rr-moderate-confirm")) moderate(button);
        else if (button.hasAttribute("data-rr-more")) loadMore();
        else if (button.hasAttribute("data-rr-reload")) loadFirst();
    }
    document.addEventListener("goyoungo:authchange", function (event) {
        authSequence += 1;
        if (!event.detail || !event.detail.authenticated) { own = null; isAdmin = false; includeHidden = false; draft = null; dirty = false; ownReady = true; items = items.filter(function (item) { return item.status !== "hidden"; }); if (dialog && dialog.open && mode !== "loading") renderList(); else if (dialog && !dialog.open) { content.innerHTML = ""; footer.innerHTML = ""; } }
        else if (dialog && dialog.open && !busy) loadFirst();
    });
    window.addEventListener("pagehide", function () { own = null; isAdmin = false; draft = null; dirty = false; items = []; if (dialog) { content.innerHTML = ""; footer.innerHTML = ""; if (dialog.open) dialog.close(); } });
    window.addEventListener("resize", syncViewport);
    if (window.visualViewport) { window.visualViewport.addEventListener("resize", syncViewport); window.visualViewport.addEventListener("scroll", syncViewport); }
    window.GoyoungoReviews = {
        buttonHtml: function (item) { return '<button class="venue-reviews-button" type="button" data-no-page-edit data-venue-reviews="' + esc(item.id) + '" aria-label="' + esc(item.name) + ' 후기 보기">후기 보기 <span data-review-count="' + esc(item.id) + '" hidden></span></button>'; },
        mount: function (config) {
            settings = config; venues = new Map(config.items.map(function (item) { return [item.id, item]; }));
            counts.forEach(function (count, id) { updateCount(id, count); });
            if (boundRoot !== config.root) { boundRoot = config.root; config.root.addEventListener("click", function (event) { var button = event.target.closest("[data-venue-reviews]"); if (button && config.root.contains(button)) open(button.dataset.venueReviews, button); }); }
            refreshCounts();
        }
    };
})();
