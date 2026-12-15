(function () {
    "use strict";
    var apiUrl = window.SITE_DATA && window.SITE_DATA.config && window.SITE_DATA.config.voteApiUrl || "https://ndx4bl2obl.execute-api.ap-northeast-3.amazonaws.com";
    var privatePage = document.body.hasAttribute("data-private-blog");
    var main = privatePage ? document.getElementById("main") : null;
    var lockedHtml = main ? main.innerHTML : "";
    var sequence = 0;

    function token() {
        return window.GoyoungoAuth && window.GoyoungoAuth.getAccessToken ? window.GoyoungoAuth.getAccessToken() : null;
    }

    function showLinks(allowed) {
        document.querySelectorAll("[data-admin-blog-link]").forEach(function (link) { link.hidden = !allowed; });
    }

    function lock(message) {
        if (!main) return;
        document.body.removeAttribute("data-private-blog-ready");
        main.innerHTML = lockedHtml;
        document.title = "비공개 블로그 | GO.YOUNGO";
        main.querySelector('[role="status"]').textContent = message;
    }

    async function refresh() {
        var request = ++sequence;
        var currentToken = token();
        showLinks(false);
        lock(currentToken ? "관리자 권한을 확인하고 있습니다." : "관리자로 지정된 카카오 계정만 볼 수 있습니다.");
        if (!currentToken) return;
        var pagePath = location.pathname.replace(/\/index\.html$/i, "/");
        if (pagePath === "/blog") pagePath = "/blog/";
        try {
            var response = await fetch(apiUrl + (privatePage ? "/admin/blog?pagePath=" + encodeURIComponent(pagePath) : "/admin/me"), {
                headers: { Authorization: "Bearer " + currentToken }, credentials: "omit", cache: "no-store"
            });
            var payload = await response.json();
            if (request !== sequence || currentToken !== token()) return;
            if (!response.ok || (!privatePage && payload.isAdmin !== true)) {
                lock(response.status === 401 ? "로그인이 만료되었습니다. 관리자 계정으로 다시 로그인해 주세요." : "관리자 계정만 볼 수 있는 비공개 블로그입니다.");
                return;
            }
            if (privatePage) {
                if (typeof payload.html !== "string" || payload.pagePath !== pagePath) throw new Error("Invalid private blog response");
                main.innerHTML = payload.html;
                document.title = payload.title;
                document.body.setAttribute("data-private-blog-ready", "");
                document.dispatchEvent(new CustomEvent("goyoungo:privatecontentready"));
            }
            showLinks(true);
        } catch (_error) {
            if (request !== sequence || currentToken !== token()) return;
            lock("블로그를 불러오지 못했습니다. 잠시 후 다시 로그인해 주세요.");
        }
    }

    document.addEventListener("goyoungo:authchange", refresh);
    document.addEventListener("click", function (event) {
        if (!event.target.closest("[data-private-blog-login]")) return;
        var auth = window.GoyoungoAuth;
        if (!auth) return;
        var login = token() && auth.reauthenticate ? auth.reauthenticate : auth.requestLogin;
        if (login) login("블로그는 관리자 계정으로만 열 수 있습니다.", refresh);
    });
    window.addEventListener("pagehide", function () {
        sequence += 1;
        showLinks(false);
        lock("관리자로 지정된 카카오 계정만 볼 수 있습니다.");
    });
    window.addEventListener("pageshow", function (event) { if (event.persisted) refresh(); });
    refresh();
})();
