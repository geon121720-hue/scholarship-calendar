(function () {
  "use strict";

  var API = (window.CONFIG && window.CONFIG.API_URL || "").trim();
  var DEMO = !API || /[?&]demo\b/.test(location.search);
  var CACHE_KEY = "scholar_events_cache_v1";
  var DEMO_KEY = "scholar_demo_events_v1";

  var $ = function (id) { return document.getElementById(id); };
  var state = { events: [], year: 0, month: 0, selected: null, password: null, filter: "all", hasCat: false };
  var CAT_T = "등록금지원", CAT_N = "등록금외지원", CAT_B = "등록금지원+등록금외지원";
  var CAT_SHORT = {}; CAT_SHORT[CAT_T] = "등록금"; CAT_SHORT[CAT_N] = "등록금 외"; CAT_SHORT[CAT_B] = "등록금+외";
  function cleanCat(v) { v = String(v || "").replace(/\s+/g, ""); return v === CAT_T || v === CAT_N || v === CAT_B ? v : ""; }
  // 필터: t=등록금 지원, n=등록금 외 지원. 둘 다 해당하는 장학은 양쪽에 표시
  function matches(ev) {
    if (state.filter === "all") return true;
    if (ev.category === CAT_B) return true;
    return state.filter === "t" ? ev.category === CAT_T : ev.category === CAT_N;
  }
  function shown() { return state.events.filter(matches); }

  /* ---------- 날짜 유틸 (모두 "YYYY-MM-DD" 문자열로 다룬다) ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(y, m, d) { return y + "-" + pad(m + 1) + "-" + pad(d); }
  function todayIso() { var t = new Date(); return iso(t.getFullYear(), t.getMonth(), t.getDate()); }
  function addDays(s, n) {
    var p = s.split("-");
    var d = new Date(+p[0], +p[1] - 1, +p[2] + n);
    return iso(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function diffDays(a, b) { // b - a
    var pa = a.split("-"), pb = b.split("-");
    return Math.round((new Date(+pb[0], +pb[1] - 1, +pb[2]) - new Date(+pa[0], +pa[1] - 1, +pa[2])) / 864e5);
  }
  function endOf(ev) { return ev.end || ev.start; }
  function fmt(s) { var p = s.split("-"); return +p[1] + "월 " + +p[2] + "일"; }
  function fmtRange(ev) { return ev.end && ev.end !== ev.start ? fmt(ev.start) + " ~ " + fmt(ev.end) : fmt(ev.start); }

  function statusOf(ev) {
    var t = todayIso(), s = ev.start, e = endOf(ev);
    if (e < t) return "past";
    if (s > t) return "upcoming";
    return diffDays(t, e) <= 3 ? "soon" : "ongoing";
  }
  var STATUS_LABEL = { upcoming: "예정", ongoing: "접수 중", soon: "마감 임박", past: "종료" };

  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }

  /* ---------- 데이터 ---------- */
  function sampleEvents() {
    var t = todayIso();
    return [
      { id: "s1", title: "국가장학금 1차 신청", start: addDays(t, -5), end: addDays(t, 2), org: "한국장학재단", link: "https://www.kosaf.go.kr", memo: "샘플 데이터입니다.", category: CAT_T },
      { id: "s2", title: "교내 성적우수 장학금 신청", start: addDays(t, 3), end: addDays(t, 14), org: "학생지원팀", link: "", memo: "샘플 데이터입니다.", category: CAT_B },
      { id: "s3", title: "지역 인재 장학생 선발", start: addDays(t, 8), end: "", org: "○○재단", link: "", memo: "샘플 데이터입니다.", category: CAT_N }
    ];
  }

  // 서버가 Date.toString() 형태로 내려준 날짜도 YYYY-MM-DD 로 되돌린다
  function toIso(v) {
    v = String(v || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var d = new Date(v);
    return isNaN(d) ? "" : iso(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function normalize(list) {
    return (list || []).map(function (e) { return e && Object.assign({}, e, { start: toIso(e.start), end: toIso(e.end) }); }).filter(function (e) { return e && e.title && /^\d{4}-\d{2}-\d{2}$/.test(e.start); })
      .map(function (e) {
        var end = /^\d{4}-\d{2}-\d{2}$/.test(e.end) && e.end >= e.start ? e.end : "";
        return { id: String(e.id), title: String(e.title), start: e.start, end: end, org: String(e.org || ""), link: String(e.link || ""), memo: String(e.memo || ""), category: cleanCat(e.category) };
      })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  }

  function apiPost(body) {
    // text/plain 으로 보내 CORS preflight를 피한다 (Apps Script 웹 앱 제약)
    return fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }

  function loadEvents() {
    if (DEMO) {
      $("demoBanner").hidden = false;
      var raw = null;
      try { raw = JSON.parse(localStorage.getItem(DEMO_KEY)); } catch (e) {}
      state.events = normalize(raw || sampleEvents());
      render();
      return Promise.resolve();
    }
    // 캐시를 먼저 보여 주고, 최신 데이터로 갱신한다.
    try { var c = JSON.parse(localStorage.getItem(CACHE_KEY)); if (c) { state.events = normalize(c); render(); } } catch (e) {}
    return fetch(API).then(function (r) { return r.json(); }).then(function (data) {
      if (!data.ok) throw new Error(data.error || "load_failed");
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data.events)); } catch (e) {}
      state.events = normalize(data.events);
      $("errBanner").hidden = true;
      render();
    }).catch(function () {
      var b = $("errBanner");
      b.textContent = "최신 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." + (state.events.length ? " (저장된 이전 정보를 표시 중)" : "");
      b.hidden = false;
    });
  }

  /* ---------- 렌더링 ---------- */
  function eventsOn(day) {
    return shown().filter(function (e) { return e.start <= day && day <= endOf(e); });
  }

  function render() {
    state.hasCat = state.events.some(function (e) { return e.category; });
    $("filters").hidden = !state.hasCat;
    Array.prototype.forEach.call(document.querySelectorAll("#filters [data-f]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.f === state.filter)); });
    $("monthLabel").textContent = state.year + "년 " + (state.month + 1) + "월";
    var grid = $("grid");
    grid.textContent = "";
    var first = new Date(state.year, state.month, 1);
    var startDay = addDays(iso(state.year, state.month, 1), -first.getDay());
    var weeks = Math.ceil((first.getDay() + new Date(state.year, state.month + 1, 0).getDate()) / 7);
    var today = todayIso();
    var MAX_LANES = 4;
    // 시작일이 빠른 순, 같으면 긴 일정 먼저 → 같은 일정은 주마다 비슷한 줄에 놓인다
    var sorted = shown().sort(function (a, b) {
      return a.start < b.start ? -1 : a.start > b.start ? 1 : (endOf(a) < endOf(b) ? 1 : endOf(a) > endOf(b) ? -1 : 0);
    });

    for (var w = 0; w < weeks; w++) {
      var ws = addDays(startDay, w * 7), we = addDays(ws, 6);
      var week = document.createElement("div");
      week.className = "week";

      // 배경: 날짜 칸 7개
      var bg = document.createElement("div");
      bg.className = "week-bg";
      for (var d = 0; d < 7; d++) {
        var day = addDays(ws, d);
        var p = day.split("-");
        var cell = document.createElement("div");
        cell.className = "day" + (+p[1] - 1 !== state.month ? " other" : "") + (day === today ? " today" : "") +
          (day === state.selected ? " selected" : "") + (d === 0 ? " sun" : d === 6 ? " sat" : "");
        cell.tabIndex = 0;
        cell.setAttribute("role", "button");
        cell.dataset.day = day;
        var num = document.createElement("span");
        num.className = "num"; num.textContent = +p[2];
        cell.appendChild(num);
        bg.appendChild(cell);
      }
      week.appendChild(bg);

      // 일정 띠: 주 안에서 시작 칸~끝 칸을 하나의 막대로 잇는다
      var bars = document.createElement("div");
      bars.className = "week-bars";
      var laneEnd = [];           // 줄별 마지막으로 차지한 칸 번호
      var hidden = [0, 0, 0, 0, 0, 0, 0];
      sorted.forEach(function (ev) {
        if (ev.start > we || endOf(ev) < ws) return;
        var s0 = Math.max(0, diffDays(ws, ev.start));
        var e0 = Math.min(6, diffDays(ws, endOf(ev)));
        var lane = 0;
        while (lane < laneEnd.length && laneEnd[lane] >= s0) lane++;
        laneEnd[lane] = e0;
        if (lane >= MAX_LANES) { for (var c = s0; c <= e0; c++) hidden[c]++; return; }
        var bar = document.createElement("button");
        bar.type = "button";
        bar.className = "bar " + statusOf(ev) + (ev.start >= ws ? " starts" : "") + (endOf(ev) <= we ? " ends" : "");
        bar.style.gridColumn = (s0 + 1) + " / " + (e0 + 2);
        bar.style.gridRow = String(lane + 1);
        bar.textContent = ev.title;
        bar.title = ev.title;
        bar.addEventListener("click", function (e) { e.stopPropagation(); openDetail(ev); });
        bars.appendChild(bar);
      });
      hidden.forEach(function (n, c) {
        if (!n) return;
        var more = document.createElement("span");
        more.className = "more"; more.textContent = "+" + n;
        more.style.gridColumn = String(c + 1);
        more.style.gridRow = String(MAX_LANES + 1);
        bars.appendChild(more);
      });
      week.appendChild(bars);
      grid.appendChild(week);
    }
    renderAgenda();
  }

  function renderAgenda() {
    var list = $("agendaList");
    list.textContent = "";
    var items, title;
    if (state.selected) {
      items = eventsOn(state.selected);
      title = fmt(state.selected) + " 일정";
      $("clearDay").hidden = false;
    } else {
      var ms = iso(state.year, state.month, 1);
      var me = iso(state.year, state.month, new Date(state.year, state.month + 1, 0).getDate());
      items = shown().filter(function (e) { return e.start <= me && endOf(e) >= ms; });
      title = (state.month + 1) + "월 장학 소식 " + items.length + "건";
      $("clearDay").hidden = true;
    }
    $("agendaTitle").textContent = title;
    if (!items.length) {
      var li0 = document.createElement("li");
      li0.className = "empty"; li0.textContent = "등록된 일정이 없습니다.";
      list.appendChild(li0);
      return;
    }
    items.forEach(function (ev) {
      var st = statusOf(ev);
      var li = document.createElement("li");
      li.className = st;
      var b = document.createElement("button");
      b.type = "button";
      var t = document.createElement("div"); t.className = "a-title";
      if (ev.category) { var tag = document.createElement("span"); tag.className = "tag"; tag.textContent = CAT_SHORT[ev.category]; t.appendChild(tag); }
      t.appendChild(document.createTextNode(ev.title));
      var m = document.createElement("div"); m.className = "a-meta";
      m.textContent = fmtRange(ev) + " · " + STATUS_LABEL[st] + (ev.org ? " · " + ev.org : "");
      b.appendChild(t); b.appendChild(m);
      b.addEventListener("click", function () { openDetail(ev); });
      li.appendChild(b);
      list.appendChild(li);
    });
  }

  /* ---------- 상세 ---------- */
  var currentDetail = null;
  function openDetail(ev) {
    currentDetail = ev;
    $("dTitle").textContent = ev.title;
    var dl = $("dBody");
    dl.textContent = "";
    function row(k, v, link) {
      if (!v) return;
      var wrap = document.createElement("div");
      var dt = document.createElement("dt"); dt.textContent = k;
      var dd = document.createElement("dd");
      if (link && safeUrl(v)) {
        var a = document.createElement("a");
        a.href = safeUrl(v); a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = v;
        dd.appendChild(a);
      } else { dd.textContent = v; }
      wrap.appendChild(dt); wrap.appendChild(dd); dl.appendChild(wrap);
    }
    row("기간", fmtRange(ev));
    row("상태", STATUS_LABEL[statusOf(ev)]);
    row("구분", ev.category);
    row("기관", ev.org);
    row("링크", ev.link, true);
    row("메모", ev.memo);
    $("dDelete").hidden = !state.password;
    $("detailDlg").showModal();
  }

  /* ---------- 관리자 ---------- */
  function openPw() {
    if (state.password) { openAdd(); return; }
    $("pwInput").value = ""; $("pwMsg").textContent = "";
    $("pwDlg").showModal();
    $("pwInput").focus();
  }

  function openAdd() {
    $("addForm").reset();
    $("addMsg").textContent = ""; $("addMsg").className = "msg";
    $("fStart").value = state.selected || todayIso();
    $("addDlg").showModal();
    $("fTitle").focus();
  }

  function setAdmin(pw) {
    state.password = pw;
    $("adminBadge").hidden = !pw;
  }

  $("pwForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var pw = $("pwInput").value;
    var btn = $("pwSubmit");
    btn.disabled = true; $("pwMsg").textContent = "";
    var p = DEMO
      ? Promise.resolve(pw === "demo" ? { ok: true } : { ok: false, error: "bad_password" })
      : apiPost({ action: "auth", password: pw });
    p.then(function (res) {
      if (res.ok) { setAdmin(pw); $("pwDlg").close(); openAdd(); }
      else $("pwMsg").textContent = res.error === "locked" ? "시도 횟수를 초과했습니다. 잠시 후 다시 시도하세요." : "비밀번호가 맞지 않습니다.";
    }).catch(function () { $("pwMsg").textContent = "서버에 연결하지 못했습니다."; })
      .then(function () { btn.disabled = false; $("pwInput").value = ""; });
  });

  $("addForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var ev = {
      title: $("fTitle").value.trim(), start: $("fStart").value, end: $("fEnd").value,
      org: $("fOrg").value.trim(), category: $("fCat").value, link: $("fLink").value.trim(), memo: $("fMemo").value.trim()
    };
    var msg = $("addMsg"), btn = $("addSubmit");
    if (ev.end && ev.end < ev.start) { msg.className = "msg"; msg.textContent = "마감일은 시작일 이후여야 합니다."; return; }
    if (ev.link && !safeUrl(ev.link)) { msg.className = "msg"; msg.textContent = "링크는 http:// 또는 https:// 로 시작해야 합니다."; return; }
    btn.disabled = true; msg.className = "msg"; msg.textContent = "";

    var p;
    if (DEMO) {
      ev.id = "d" + Date.now();
      var all = state.events.concat([ev]);
      localStorage.setItem(DEMO_KEY, JSON.stringify(all));
      p = Promise.resolve({ ok: true });
    } else {
      p = apiPost({ action: "add", password: state.password, event: ev });
    }
    p.then(function (res) {
      if (!res.ok) {
        if (res.error === "bad_password") { setAdmin(null); $("addDlg").close(); openPw(); return; }
        msg.textContent = "저장하지 못했습니다: " + (res.message || res.error || "알 수 없는 오류");
        return;
      }
      msg.className = "msg ok"; msg.textContent = "저장했습니다.";
      $("addForm").reset(); $("fStart").value = ev.start;
      var d = ev.start.split("-"); state.year = +d[0]; state.month = +d[1] - 1;
      return loadEvents();
    }).catch(function () { msg.textContent = "서버에 연결하지 못했습니다."; })
      .then(function () { btn.disabled = false; });
  });

  $("dDelete").addEventListener("click", function () {
    var ev = currentDetail;
    if (!ev || !state.password) return;
    if (!confirm("'" + ev.title + "' 일정을 삭제할까요?")) return;
    var p;
    if (DEMO) {
      localStorage.setItem(DEMO_KEY, JSON.stringify(state.events.filter(function (x) { return x.id !== ev.id; })));
      p = Promise.resolve({ ok: true });
    } else {
      p = apiPost({ action: "delete", password: state.password, id: ev.id });
    }
    p.then(function (res) {
      if (!res.ok) { alert("삭제하지 못했습니다."); return; }
      $("detailDlg").close();
      return loadEvents();
    }).catch(function () { alert("서버에 연결하지 못했습니다."); });
  });

  /* ---------- 관리자 진입: Ctrl+우클릭 / 로고 길게 누르기 ---------- */
  // 맥에서 Ctrl+클릭도 contextmenu 이벤트(ctrlKey=true)로 들어온다.
  document.addEventListener("contextmenu", function (e) {
    if (e.ctrlKey) { e.preventDefault(); openPw(); }
  });

  var pressTimer = null;
  var logo = $("logo");
  function cancelPress() { clearTimeout(pressTimer); pressTimer = null; }
  logo.addEventListener("pointerdown", function () { cancelPress(); pressTimer = setTimeout(function () { pressTimer = null; openPw(); }, 800); });
  ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { logo.addEventListener(n, cancelPress); });
  logo.addEventListener("contextmenu", function (e) { e.preventDefault(); }); // 폰 길게 누르기 메뉴 방지

  $("logout").addEventListener("click", function () { setAdmin(null); });

  /* ---------- 내비게이션 ---------- */
  function go(delta) {
    var d = new Date(state.year, state.month + delta, 1);
    state.year = d.getFullYear(); state.month = d.getMonth(); state.selected = null;
    render();
  }
  $("prev").addEventListener("click", function () { go(-1); });
  $("next").addEventListener("click", function () { go(1); });
  $("today").addEventListener("click", function () {
    var t = new Date(); state.year = t.getFullYear(); state.month = t.getMonth(); state.selected = null; render();
  });
  $("clearDay").addEventListener("click", function () { state.selected = null; render(); });

  function pickDay(cell) {
    if (!cell || !cell.dataset.day) return;
    state.selected = state.selected === cell.dataset.day ? null : cell.dataset.day;
    render();
  }
  $("grid").addEventListener("click", function (e) { pickDay(e.target.closest(".day")); });
  $("grid").addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickDay(e.target.closest(".day")); }
  });

  document.querySelectorAll("[data-close]").forEach(function (b) {
    b.addEventListener("click", function () { b.closest("dialog").close(); });
  });

  $("filters").addEventListener("click", function (e) {
    var b = e.target.closest("[data-f]");
    if (!b) return;
    state.filter = b.dataset.f;
    render();
  });

  /* ---------- 시작 ---------- */
  var now = new Date();
  state.year = now.getFullYear(); state.month = now.getMonth();
  render();
  loadEvents();
})();
