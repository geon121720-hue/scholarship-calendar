(function () {
  "use strict";

  var API = (window.CONFIG && window.CONFIG.API_URL || "").trim();
  var DEMO = !API || /[?&]demo\b/.test(location.search);
  var CACHE_KEY = "scholar_events_cache_v1";
  var DEMO_KEY = "scholar_demo_events_v1";
  // 같은 화면을 두 달력이 함께 쓴다: 기본은 장학소식, 주소에 ?page=activity 가 붙으면 대외활동
  var ACT = /[?&]page=activity\b/.test(location.search);
  var FAV_KEY = (DEMO ? "scholar_demo_favorites_v1" : "scholar_favorites_v1") + (ACT ? "_activity" : "");

  var $ = function (id) { return document.getElementById(id); };
  var state = { events: [], year: 0, month: 0, selected: null, password: null, filter: "all", hasCat: false, q: "", showPast: false, view: "cal", updatedAt: "", fresh: false, base: null, band: null };
  var CAT_T = "등록금지원", CAT_N = "등록금외지원", CAT_B = "등록금지원+등록금외지원";
  var CAT_SHORT = {}; CAT_SHORT[CAT_T] = "등록금"; CAT_SHORT[CAT_N] = "등록금 외"; CAT_SHORT[CAT_B] = "둘 다 지원";
  var ACT_KINDS = ["서포터즈", "기자단", "봉사", "체험"]; // 대외활동 종류. 봉사에는 멘토링, 체험에는 기업 체험·탐방·기획단이 들어간다
  var WORD = ACT ? "대외활동" : "장학";
  ACT_KINDS.forEach(function (k) { CAT_SHORT[k] = k; });
  function cleanCat(v) { v = String(v || "").replace(/\s+/g, ""); if (ACT) return ACT_KINDS.indexOf(v) >= 0 ? v : ""; return v === CAT_T || v === CAT_N || v === CAT_B ? v : ""; }
  // 구분 필터: t=등록금 지원, n=등록금 외 지원, u=분류 전, fav=관심 표시한 장학, dup=함께 받기, gpa=성적으로 찾기. 둘 다 해당하는 장학은 t·n 양쪽에 표시
  function matches(ev) {
    var f = state.filter;
    if (f === "all" || f === "fav" || f === "dup") return true;
    if (f === "gpa") return !state.band || gpaFit(ev, state.band) !== "n";
    if (f === "u") return !ev.category;
    if (ACT) return ev.category === f;
    if (ev.category === CAT_B) return true;
    return f === "t" ? ev.category === CAT_T : ev.category === CAT_N;
  }
  function matchesQ(ev) {
    var q = state.q.trim().toLowerCase();
    if (!q) return true;
    return (ev.title + " " + ev.org + " " + memoText(ev) + " " + (CAT_SHORT[ev.category] || "")).toLowerCase().indexOf(q) >= 0;
  }
  // 종료된 일정은 기본으로 숨긴다
  function pool() { return state.filter === "fav" ? favEvents() : state.events; }
  function shown() {
    return pool().filter(function (e) { return matches(e) && matchesQ(e) && (state.showPast || statusOf(e) !== "past"); });
  }

  // 달력에는 묶음을 나눠 보여 줄 자리가 없으므로, 기준 장학금과 함께 받을 수 없는 것은 뺀다 (목록에서는 따로 묶어 보여 준다)
  function shownInCal() {
    var base = state.filter === "dup" ? baseEvent() : null;
    return shown().filter(function (e) { return !base || favKey(e) === state.base || pairOf(base, e) !== "n"; });
  }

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

  // 남은 기간 표시: 접수 중이면 D-n, 마감 당일이면 "오늘 마감", 시작 전이면 "n일 후 시작"
  function ddayOf(ev) {
    var st = statusOf(ev), t = todayIso();
    if (st === "past") return null;
    if (st === "upcoming") return { text: diffDays(t, ev.start) + "일 후 시작", cls: "up" };
    var d = diffDays(t, endOf(ev));
    return d === 0 ? { text: "오늘 마감", cls: "soon" } : { text: "D-" + d, cls: d <= 3 ? "soon" : "on" };
  }
  // 마감 임박 순. 종료된 일정은 맨 뒤(최근 종료 먼저)
  function byDeadline(a, b) {
    var pa = statusOf(a) === "past", pb = statusOf(b) === "past";
    if (pa !== pb) return pa ? 1 : -1;
    var ea = endOf(a), eb = endOf(b);
    if (ea !== eb) return pa ? (ea < eb ? 1 : -1) : (ea < eb ? -1 : 1);
    return a.start < b.start ? -1 : a.start > b.start ? 1 : 0;
  }

  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }

  /* ---------- 데이터 ---------- */
  /* 대외활동도 같은 시트(events 탭)에 적는다. memo 맨 앞의 "[대외활동: 종류 | 접수 시작 ~ 마감 | 확인 날짜]" 로 구분한다. (형식은 README 참고)
     start 칸에는 날짜 대신 "대외활동"이라고 적는다 → 날짜가 없는 행은 장학 위젯과 예전 화면이 건너뛰므로 장학금으로 섞이지 않는다. */
  var ACT_RE = /^\s*\[\s*대외활동\s*[::]([^\]]*)\]\s*/;
  function forPage(list) {
    return (list || []).map(function (e) {
      var m = e && ACT_RE.exec(e.memo || "");
      if (!ACT) return m || !e || e.category === "대외활동" ? null : e;
      if (!m) return null;
      var part = m[1].split("|"), days = (part[1] || "").match(/\d{4}-\d{2}-\d{2}/g) || [], seen = /\d{4}-\d{2}-\d{2}/.exec(part[2] || "");
      return Object.assign({}, e, { category: part[0], start: days[0] || "", end: days[1] || "", checked: seen ? seen[0] : "", memo: e.memo.slice(m[0].length) });
    }).filter(Boolean);
  }

  function sampleEvents() {
    var t = todayIso();
    if (ACT) return forPage([
      { id: "a1", title: "이공계 대학생 기자단 모집", org: "○○협회", link: "", memo: "[대외활동: 기자단 | " + addDays(t, -5) + " ~ " + addDays(t, 2) + " | 확인 " + t + "] 샘플 데이터입니다. 이공계 재학생." },
      { id: "a2", title: "대학생 교육봉사단 모집", org: "○○재단", link: "", memo: "[대외활동: 봉사 | " + addDays(t, -2) + " ~ " + addDays(t, 12) + " | 확인 " + t + "] 샘플 데이터입니다. 재학생·휴학생." }
    ]);
    return [
      { id: "s1", title: "국가장학금 1차 신청", start: addDays(t, -5), end: addDays(t, 2), org: "한국장학재단", link: "https://www.kosaf.go.kr", memo: "샘플 데이터입니다. 직전학기 성적 80점 이상. [중복: 등록금 범위 내 | 등록금] 등록금 범위 안에서 다른 장학금과 함께 받을 수 있어요.", category: CAT_T },
      { id: "s2", title: "교내 성적우수 장학금 신청", start: addDays(t, 3), end: addDays(t, 14), org: "학생지원팀", link: "", memo: "샘플 데이터입니다. 직전학기 평점 3.5/4.5 이상.", category: CAT_B },
      { id: "s3", title: "지역 인재 장학생 선발", start: addDays(t, 8), end: "", org: "○○재단", link: "", memo: "샘플 데이터입니다. [중복: 생활비끼리 불가 | 생활비 | 근로 가능] 다른 생활비 장학금은 안 돼요.", category: CAT_N }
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
        return { id: String(e.id), title: String(e.title), start: e.start, end: end, org: String(e.org || ""), link: String(e.link || ""), memo: String(e.memo || ""), category: cleanCat(e.category), checked: String(e.checked || "") };
      })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  }

  /* ---------- 중복 수혜(함께 받기) ----------
     시트 memo 맨 끝에 "[중복: 조건 | 지급 성격 | 근로 가능] 설명" 을 적으면 읽어서 묶어 준다. (형식은 README 참고)
     표시가 없거나 모르는 말이 적혀 있으면 되는 것으로 보지 않고 "확인 필요"로 둔다. */
  var DUP_RE = /\s*\[\s*중복\s*[::]([^\]]*)\]\s*([\s\S]*)$/;
  var DUP_RULES = { "가능": "free", "등록금범위내": "tuition", "생활비끼리불가": "noLiving", "등록금끼리불가": "noTuition", "국가교내만가능": "pubOnly", "모두불가": "none" };
  var DUP_MONEY = { "등록금": "t", "생활비": "n", "둘다": "b", "택1": "x" };
  var DUP_LABEL = {
    free: "다른 장학금과 함께 받을 수 있음", tuition: "등록금 범위 안에서 함께 받을 수 있음", noLiving: "다른 생활비 장학금과는 함께 받을 수 없음",
    noTuition: "다른 등록금 장학금과는 함께 받을 수 없음", pubOnly: "국가·교내 장학금하고만 함께 받을 수 있음", none: "다른 장학금과 함께 받을 수 없음", unknown: "확인 필요"
  };
  // 조건별 묶음 (기준 장학금을 고르지 않았을 때)
  var DUP_GROUPS = [
    ["free", "서로 함께 받을 수 있어요", "다른 장학금을 받아도 된다고 확인된 장학금이에요. 등록금을 주는 장학금끼리는 합계가 등록금을 넘지 않아야 해요."],
    ["tuition", "등록금 범위 안에서 함께 받아요", "등록금을 주는 장학금을 모두 더해 등록금을 넘지 않으면 돼요."],
    ["noLiving", "생활비 장학금끼리만 안 돼요", "등록금 장학금과는 함께 받을 수 있어요."],
    ["noTuition", "등록금 장학금끼리만 안 돼요", "생활비 장학금과는 함께 받을 수 있어요."],
    ["pubOnly", "국가·교내 장학금하고만 돼요", "다른 재단 장학금과는 함께 받을 수 없어요."],
    ["none", "하나만 받을 수 있어요", "다른 장학금을 받으면 제외돼요."],
    ["unknown", "확인이 필요해요", "공고에서 중복 조건을 확인하지 못했어요. 신청 전에 기관에 물어보세요."]
  ];
  // 기준 장학금을 골랐을 때
  var DUP_PAIR_GROUPS = [
    ["y", "함께 받을 수 있어요", "양쪽 공고의 조건에 모두 맞아요."],
    ["c", "등록금 범위 안에서 함께 받아요", "받는 등록금 장학금을 모두 더해 등록금을 넘지 않아야 해요."],
    ["?", "확인이 필요해요", "한쪽이라도 조건이 분명하지 않아요. 기관에 물어보세요."],
    ["n", "함께 받을 수 없어요", "둘 중 한쪽 공고가 막고 있어요."]
  ];
  function memoText(ev) { return String(ev.memo || "").replace(DUP_RE, ""); }
  function dupOf(ev) {
    var m = DUP_RE.exec(ev.memo || "");
    var parts = m ? m[1].split("|").map(function (s) { return s.replace(/[\s·,]/g, ""); }) : [];
    var money = "";
    parts.slice(1).forEach(function (s) { if (Object.prototype.hasOwnProperty.call(DUP_MONEY, s)) money = DUP_MONEY[s]; });
    if (!money) money = ev.category === CAT_T ? "t" : ev.category === CAT_B ? "b" : ""; // "등록금 외"는 생활비가 아닐 수도 있어 정하지 않는다
    return {
      rule: Object.prototype.hasOwnProperty.call(DUP_RULES, parts[0]) ? DUP_RULES[parts[0]] : "unknown",
      money: money, work: parts.indexOf("근로가능") > 0, note: m ? m[2].trim() : ""
    };
  }
  // 주는 곳: work=근로장학금, gov=한국장학재단, school=국민대학교, fund=교내 단체(동문교수회 등), ext=그 밖의 재단
  function sourceOf(ev) {
    var org = ev.org.replace(/\s+/g, "");
    if (ev.title.indexOf("근로장학금") >= 0) return "work";
    if (org.indexOf("한국장학재단") === 0) return "gov";
    if (org === "국민대학교") return "school";
    return org.indexOf("국민대학교") === 0 ? "fund" : "ext";
  }
  // a의 조건이 b를 허용하는지: y=가능, c=등록금 범위 안에서, ?=확인 필요, n=불가
  function allows(a, b) {
    var r = dupOf(a), m = dupOf(b).money, s = sourceOf(b);
    if (r.rule === "unknown") return "?";
    if (r.rule === "none") return "n";
    if (r.rule === "free" || (r.work && s === "work")) return "y";
    if (s === "ext" && a.org === b.org && r.rule !== "tuition") return "?"; // "다른 기관" 제한이 같은 재단에도 걸리는지는 공고로 알 수 없다
    if (r.rule === "tuition") return s === "work" || m === "n" ? "y" : "c";
    if (r.rule === "noTuition") return s === "work" || m === "n" ? "y" : m === "t" || m === "b" ? "n" : "?";
    if (r.rule === "noLiving") return s === "work" ? "?" : m === "t" ? "y" : m === "n" ? "n" : "?";
    return s === "gov" || s === "school" ? "y" : s === "ext" ? "n" : "?"; // pubOnly
  }
  // 양쪽 공고가 모두 허용할 때만 가능으로 본다
  function pairOf(a, b) {
    var v = allows(a, b) + allows(b, a);
    if (v.indexOf("n") >= 0) return "n";
    if (v.indexOf("?") >= 0) return "?";
    if (v.indexOf("c") >= 0) return "c";
    var ma = dupOf(a).money, mb = dupOf(b).money; // 둘 다 등록금을 주면 합계가 등록금을 넘을 수 없다
    return "tbx".indexOf(ma || "-") >= 0 && "tbx".indexOf(mb || "-") >= 0 && sourceOf(a) !== "work" && sourceOf(b) !== "work" ? "c" : "y";
  }
  function baseEvent() {
    return state.base ? state.events.filter(function (e) { return favKey(e) === state.base; })[0] || null : null;
  }

  /* ---------- 성적으로 찾기 ----------
     memo 문장에서 "평점 3.5/4.5 이상", "평점 B0 이상", "성적 80점 이상", "성적 무관" 같은 말을 읽는다. (형식은 README 참고)
     읽지 못하면 조건이 없는 것으로 보지 않고 "적혀 있지 않음"으로 따로 묶는다. 고른 성적은 저장하지도 보내지도 않는다. */
  var GPA_BANDS = [ // 4.5 만점. lo 이상 hi 이하
    { lo: 4, hi: 4.5, label: "4.0~", name: "4.0 이상" },
    { lo: 3.5, hi: 3.99, label: "3.5~", name: "3.5~3.99" },
    { lo: 3, hi: 3.49, label: "3.0~", name: "3.0~3.49" },
    { lo: 2.5, hi: 2.99, label: "2.5~", name: "2.5~2.99" },
    { lo: 2, hi: 2.49, label: "2.0~", name: "2.0~2.49" },
    { lo: 0, hi: 1.99, label: "~1.99", name: "2.0 미만" }
  ];
  var GPA_GROUPS = [
    ["y", "성적 조건을 충족해요", "학년, 소득, 전공 같은 다른 조건은 공고에서 확인하세요."],
    ["?", "성적 확인이 필요해요", "구간 안에서 갈리거나, 100점 환산·4.3 만점처럼 기준이 달라요. 정확한 점수로 확인하세요."],
    ["u", "성적 조건이 적혀 있지 않아요", "조건이 없다는 뜻은 아니에요. 원문 공고를 확인하세요."]
  ];
  var LETTER = { A: 4, B: 3, C: 2, D: 1 };
  // 읽은 조건: { min, max, text } — min 미만이면 불가, max 이상이면 충족, 그 사이는 확인 필요. 못 읽으면 null
  function gpaOf(ev) {
    var t = memoText(ev), min = Infinity, max = -Infinity, texts = [], m;
    if (/성적\s*(?:조건|제한|기준)?\s*(?:없음|무관)/.test(t)) return { min: 0, max: 0, text: "성적 조건 없음" };
    var re = /(\d\.\d+)\s*\/\s*(4\.[35])\s*이상|(?:평점|평균|성적)\s*(?:평균\s*)?(?:(\d\.\d+)\s*이상|([A-D])\s*([+0]?)\s*이상|(?:백분위\s*)?(\d{2,3})\s*점?\s*이상)|백분위\s*(\d{2,3})\s*점?\s*이상/g;
    while ((m = re.exec(t))) {
      var lo, hi, score = m[6] || m[7];
      if (score) { lo = 0; hi = +score <= 80 ? 3 : 9; } // 100점 환산표는 학교마다 달라 B0(80점대)부터만 충족으로 본다
      else if (m[1] && m[2] === "4.3") { lo = +m[1] * 4.5 / 4.3; hi = +m[1] + 0.2; } // 비율 환산과 학점(B+ = 3.3 = 3.5) 환산 사이는 확인 필요
      else { lo = hi = m[4] ? LETTER[m[4]] + (m[5] === "+" ? 0.5 : 0) : +(m[1] || m[3]); }
      min = Math.min(min, lo); max = Math.max(max, hi);
      // 화면에 보일 문장: 앞쪽 구분 기호 다음부터, 바로 뒤 괄호까지
      var before = t.slice(0, m.index).split(/[,·(;\n]|\.\s/).pop();
      var after = /^\s*\([^)]*\)/.exec(t.slice(re.lastIndex));
      texts.push((before + m[0] + (after ? after[0] : "")).trim());
    }
    return texts.length ? { min: min, max: max, text: texts.join(", ") } : null;
  }
  // y=충족, ?=확인 필요, u=조건이 안 적혀 있음, n=미달
  function gpaFit(ev, band) {
    var g = gpaOf(ev);
    if (!g) return "u";
    return band.lo >= g.max ? "y" : band.hi < g.min ? "n" : "?";
  }

  /* ---------- 관심 표시: 서버에 보내지 않고 이 브라우저에만 저장 ---------- */
  // 공고 내용도 함께 저장해 둔다 → 시트에서 지워진 공고도 관심 목록에는 남는다
  var favs = [], favSaved = true;
  function favKey(ev) { return ev.id || ev.title + "|" + ev.start; }
  function readFavs() {
    try {
      var v = JSON.parse(localStorage.getItem(FAV_KEY));
      return normalize(Array.isArray(v) ? v : []);
    } catch (e) { return []; }
  }
  function writeFavs() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); favSaved = true; } catch (e) { favSaved = false; }
  }
  function isFav(ev) { var k = favKey(ev); return favs.some(function (f) { return favKey(f) === k; }); }
  function toggleFav(ev) {
    if (favSaved) favs = readFavs(); // 다른 탭에서 바꾼 내용을 덮어쓰지 않도록 다시 읽는다
    var k = favKey(ev);
    if (isFav(ev)) {
      if (ev.gone && !confirm("지금 목록에 없는 공고라, 관심을 해제하면 다시 볼 수 없어요. 해제할까요?")) return;
      favs = favs.filter(function (f) { return favKey(f) !== k; });
    } else {
      favs = favs.concat(normalize([ev]));
    }
    writeFavs();
    render();
  }
  // 최신 공고를 받아 오면 저장해 둔 내용(마감일 등)도 최신으로 맞춘다
  function syncFavs() {
    if (!favs.length) return;
    var before = JSON.stringify(favs);
    favs = favs.map(function (f) {
      var k = favKey(f);
      return state.events.filter(function (e) { return favKey(e) === k; })[0] || f;
    });
    if (JSON.stringify(favs) !== before) writeFavs();
  }
  function favEvents() {
    return favs.map(function (f) {
      var k = favKey(f);
      var live = state.events.filter(function (e) { return favKey(e) === k; })[0];
      return live || Object.assign({}, f, { gone: state.fresh });
    });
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
      if (!ACT) try { raw = JSON.parse(localStorage.getItem(DEMO_KEY)); } catch (e) {}
      state.events = normalize(raw || sampleEvents());
      state.fresh = true;
      syncFavs();
      render();
      return Promise.resolve();
    }
    // 캐시를 먼저 보여 주고, 최신 데이터로 갱신한다.
    try { var c = JSON.parse(localStorage.getItem(CACHE_KEY)); if (c) { state.events = normalize(forPage(c)); render(); } } catch (e) {}
    return fetch(API).then(function (r) { return r.json(); }).then(function (data) {
      if (!data.ok) throw new Error(data.error || "load_failed");
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data.events)); } catch (e) {}
      state.events = normalize(forPage(data.events));
      state.fresh = true;
      syncFavs();
      state.updatedAt = ACT ? state.events.reduce(function (d, e) { return e.checked > d ? e.checked : d; }, "")
        : /^\d{4}-\d{2}-\d{2}$/.test(data.updatedAt || "") ? data.updatedAt : "";
      $("errBanner").hidden = true;
      render();
    }).catch(function () {
      var b = $("errBanner");
      b.textContent = "최신 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." + (state.events.length ? " (저장된 이전 정보를 표시 중)" : "");
      b.hidden = false;
      if (ACT) render(); // "불러오는 중" 안내를 지운다
    });
  }

  /* ---------- 렌더링 ---------- */
  function eventsOn(day) {
    return shown().filter(function (e) { return e.start <= day && day <= endOf(e); });
  }

  function render() {
    state.hasCat = state.events.some(function (e) { return e.category; });
    var hasU = state.events.some(function (e) { return !e.category && (state.showPast || statusOf(e) !== "past"); });
    if (state.filter === "u" && !hasU) state.filter = "all";
    $("filters").hidden = !state.events.length && !favs.length;
    $("catSeg").hidden = !state.hasCat;
    $("finders").hidden = ACT || !state.events.length;
    $("favLabel").textContent = "관심" + (favs.length ? " " + favs.length : "");
    $("filtersNote").hidden = ["fav", "dup", "gpa"].indexOf(state.filter) < 0 && (ACT || !state.hasCat || ["t", "n"].indexOf(state.filter) < 0);
    $("filtersNote").textContent = state.filter === "dup" ? "공고에서 확인한 내용이에요. 조건을 어기면 장학금을 돌려줘야 할 수 있으니, 신청 전에 각 재단 공고를 꼭 확인하세요."
      : state.filter === "gpa" ? "공고에 적힌 성적 기준만 비교해요. 직전 학기인지 전체 평점인지는 공고마다 다르니 꼭 확인하세요."
      : state.filter !== "fav" ? "등록금·등록금 외 두 성격을 모두 가진 장학은 양쪽에 표시돼요."
      : favSaved ? "관심 표시는 지금 쓰는 브라우저에만 저장돼요."
        : "이 브라우저에는 저장할 수 없어서, 창을 닫으면 관심 표시가 사라져요.";
    $("uBtn").hidden = !hasU;
    Array.prototype.forEach.call(document.querySelectorAll("#toolbar [data-f]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.f === state.filter)); });
    // 메뉴 안에 있는 기능을 켜 두면, 메뉴가 닫혀도 보이도록 X 칩을 기본 버튼 옆에 둔다
    var mode = document.querySelector('#funcMenu [data-f="' + state.filter + '"] b');
    $("modeChip").hidden = !mode;
    $("modeText").textContent = mode ? mode.textContent : "";
    $("modeChip").setAttribute("aria-label", mode ? mode.textContent + " 끄기" : "");
    $("pastChip").hidden = !state.showPast;
    Array.prototype.forEach.call(document.querySelectorAll("#viewToggle [data-v]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === state.view)); });
    document.querySelector(".wrap").dataset.view = state.view;
    document.querySelector(".wrap").dataset.filter = state.filter;
    $("updated").hidden = !state.updatedAt;
    $("updated").textContent = state.updatedAt ? " · 정보 업데이트 " + state.updatedAt : "";
    $("monthLabel").textContent = state.year + "년 " + (state.month + 1) + "월";
    var grid = $("grid");
    grid.textContent = "";
    var first = new Date(state.year, state.month, 1);
    var startDay = addDays(iso(state.year, state.month, 1), -first.getDay());
    var weeks = Math.ceil((first.getDay() + new Date(state.year, state.month + 1, 0).getDate()) / 7);
    var today = todayIso();
    var MAX_LANES = 4;
    // 마감이 가까운 일정부터 윗줄을 차지한다 → 줄이 모자라면 마감이 먼 일정이 +n 으로 숨는다
    var sorted = shownInCal().sort(byDeadline);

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
      var lanes = [];             // 줄별로 이미 차지한 칸 (lanes[줄][칸] = true)
      var hidden = [0, 0, 0, 0, 0, 0, 0];
      sorted.forEach(function (ev) {
        if (ev.start > we || endOf(ev) < ws) return;
        var s0 = Math.max(0, diffDays(ws, ev.start));
        var e0 = Math.min(6, diffDays(ws, endOf(ev)));
        var lane = 0;
        while (lane < MAX_LANES && lanes[lane] && lanes[lane].slice(s0, e0 + 1).some(Boolean)) lane++;
        if (lane >= MAX_LANES) { for (var c = s0; c <= e0; c++) hidden[c]++; return; }
        if (!lanes[lane]) lanes[lane] = [];
        for (var k = s0; k <= e0; k++) lanes[lane][k] = true;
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
    var ms = iso(state.year, state.month, 1);
    var me = iso(state.year, state.month, new Date(state.year, state.month + 1, 0).getDate());
    var q = state.q.trim();
    var inScope, title, fav = state.filter === "fav", dup = state.filter === "dup", gpa = state.filter === "gpa";
    $("clearDay").hidden = true;
    if (state.selected) {
      inScope = function (e) { return e.start <= state.selected && state.selected <= endOf(e); };
      title = fmt(state.selected) + (fav ? " 관심 일정" : " 일정");
      $("clearDay").textContent = fav ? "관심 전체 보기" : dup || gpa ? "전체 보기" : "이 달 전체 보기";
      $("clearDay").hidden = false;
    } else if (q || fav || dup || gpa) { // 검색 결과, 관심 목록, 함께 받기, 성적으로 찾기는 달과 상관없이 모두 보여 준다
      inScope = function () { return true; };
    } else {
      inScope = function (e) { return e.start <= me && endOf(e) >= ms; };
    }
    var items = shown().filter(inScope).sort(byDeadline);
    renderDupPick(dup);
    renderGpaPick(gpa, inScope);
    var base = dup ? baseEvent() : null;
    if (base) items = items.filter(function (e) { return favKey(e) !== state.base; });
    if (dup) title = base ? "함께 받을 수 있는지 보기" : "중복 조건별 장학금 " + items.length + "건";
    else if (gpa) title = state.band ? "평점 " + state.band.name + " 장학금 " + items.length + "건" : "내 성적으로 찾기";
    else if (!state.selected) title = q ? "검색 결과 " + items.length + "건" : fav ? "관심 " + WORD + " " + items.length + "건" : (state.month + 1) + (ACT ? "월 대외활동 " : "월 장학 소식 ") + items.length + "건";
    $("agendaTitle").textContent = title;
    if (gpa && !state.band) {
      var ask = document.createElement("li");
      ask.className = "empty"; ask.textContent = "위에서 내 평점 구간을 눌러 주세요.";
      list.appendChild(ask);
      return;
    }
    if (!items.length) {
      var hiddenPast = !state.showPast && pool().some(function (e) { return statusOf(e) === "past" && matches(e) && matchesQ(e) && inScope(e); });
      var li0 = document.createElement("li");
      li0.className = "empty";
      li0.textContent = ACT && !state.fresh && $("errBanner").hidden ? "대외활동을 불러오는 중이에요." : fav && !favs.length ? "아직 관심 표시한 " + (ACT ? "활동이" : "장학이") + " 없어요. 목록에서 별을 누르면 여기에 모여요." : hiddenPast ? "종료된 일정만 있어요. 검색창을 누르고 ‘지난 일정 보기’를 켜면 볼 수 있어요." : (q ? "검색 결과가 없습니다." : "등록된 일정이 없습니다.");
      list.appendChild(li0);
      return;
    }
    if (!dup && !gpa) { items.forEach(addItem); return; }
    (gpa ? GPA_GROUPS : base ? DUP_PAIR_GROUPS : DUP_GROUPS).forEach(function (g) {
      var inGroup = items.filter(function (e) { return (gpa ? gpaFit(e, state.band) : base ? pairOf(base, e) : dupOf(e).rule) === g[0]; });
      if (!inGroup.length) return;
      var h = document.createElement("li"); h.className = "grp";
      var ht = document.createElement("h4"); ht.textContent = g[1] + " " + inGroup.length + "건";
      var hd = document.createElement("p"); hd.textContent = g[2];
      h.appendChild(ht); h.appendChild(hd); list.appendChild(h);
      inGroup.forEach(addItem);
    });

    function addItem(ev) {
      var st = statusOf(ev), dd = ddayOf(ev);
      var li = document.createElement("li");
      li.className = st;
      var b = document.createElement("button");
      b.type = "button"; b.className = "a-main";
      var t = document.createElement("div"); t.className = "a-title";
      var name = document.createElement("span"); name.className = "a-name";
      if (ev.gone) { var gn = document.createElement("span"); gn.className = "tag gone"; gn.textContent = "목록에서 내려감"; name.appendChild(gn); }
      name.appendChild(document.createTextNode(ev.title));
      t.appendChild(name);
      var m = document.createElement("div"); m.className = "a-meta";
      m.textContent = fmtRange(ev) + (ev.org ? " · " + ev.org : "");
      b.appendChild(t); b.appendChild(m);
      var note = dup ? dupOf(ev).note : gpa ? (gpaOf(ev) || {}).text : "";
      if (note) { var dn = document.createElement("div"); dn.className = "a-dup"; dn.textContent = note; b.appendChild(dn); }
      // 공고 아래의 뜯는 쪽지: 남은 날, 구분, 상태
      var tabs = document.createElement("div"); tabs.className = "a-tabs";
      [[dd ? dd.text : "마감", "t-day"], [CAT_SHORT[ev.category] || "분류 전", "t-cat"], [STATUS_LABEL[st], "t-st"]].forEach(function (x) {
        var s = document.createElement("span"); s.className = x[1]; s.textContent = x[0]; tabs.appendChild(s);
      });
      b.appendChild(tabs);
      b.addEventListener("click", function () { openDetail(ev); });
      li.appendChild(b);
      var on = isFav(ev);
      var s = document.createElement("button");
      s.type = "button"; s.className = "star"; s.dataset.fav = favKey(ev);
      s.setAttribute("aria-pressed", String(on));
      s.setAttribute("aria-label", "관심 표시: " + ev.title);
      s.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>';
      s.addEventListener("click", function () {
        toggleFav(ev);
        // 목록을 새로 그리므로, 키보드 사용자를 위해 같은 별로 초점을 되돌린다
        Array.prototype.some.call(document.querySelectorAll("#agendaList .star"), function (x) {
          if (x.dataset.fav !== favKey(ev)) return false;
          x.focus({ preventScroll: true });
          return true;
        });
      });
      li.appendChild(s);
      list.appendChild(li);
    }
  }

  // 함께 받기: 기준 장학금 고르기
  function renderDupPick(on) {
    $("dupPick").hidden = !on;
    if (!on) return;
    var sel = $("dupBase"), base = baseEvent();
    sel.textContent = "";
    function opt(v, text) { var o = document.createElement("option"); o.value = v; o.textContent = text; sel.appendChild(o); }
    opt("", "고르지 않음 (조건별로 보기)");
    var list = state.events.filter(function (e) { return e === base || statusOf(e) !== "past" || state.showPast; }).sort(byDeadline);
    list.forEach(function (e) { opt(favKey(e), e.title); });
    sel.value = base ? state.base : "";
    var info = $("dupInfo"), d = base && dupOf(base);
    info.hidden = !base;
    info.textContent = base ? "이 장학금의 조건: " + DUP_LABEL[d.rule] + (d.note ? ". " + d.note : "") : "";
    var out = shown().length - shownInCal().length;
    $("dupCalInfo").hidden = !out;
    $("dupCalInfo").textContent = "함께 받을 수 없는 " + out + "건은 달력에서 뺐어요. 남은 것 중 확인이 필요한 장학금은 목록에서 볼 수 있어요.";
  }

  // 성적으로 찾기: 구간별로 조건을 충족하는 장학금 수를 막대로 보여 준다. 초점을 잃지 않도록 버튼은 한 번만 만든다
  GPA_BANDS.forEach(function (band) {
    var b = document.createElement("button"); b.type = "button";
    ["n", "col", "lb"].forEach(function (c) { var s = document.createElement("span"); s.className = c; b.appendChild(s); });
    b.lastChild.textContent = band.label;
    b.addEventListener("click", function () { state.band = state.band === band ? null : band; render(); });
    $("gpaBars").appendChild(b);
  });
  function renderGpaPick(on, inScope) {
    $("gpaPick").hidden = !on;
    if (!on) return;
    var list = state.events.filter(function (e) { return matchesQ(e) && inScope(e) && (state.showPast || statusOf(e) !== "past"); });
    function count(band, fit) { return list.filter(function (e) { return gpaFit(e, band) === fit; }).length; }
    var counts = GPA_BANDS.map(function (band) { return count(band, "y"); });
    var top = Math.max.apply(null, counts.concat(1));
    GPA_BANDS.forEach(function (band, i) {
      var b = $("gpaBars").children[i];
      b.children[0].textContent = counts[i];
      b.children[1].style.height = 4 + Math.round(counts[i] / top * 52) + "px";
      b.setAttribute("aria-pressed", String(state.band === band));
      b.setAttribute("aria-label", "평점 " + band.name + ", 성적 조건 충족 " + counts[i] + "건");
    });
    var out = state.band ? count(state.band, "n") : 0;
    $("gpaInfo").hidden = !out;
    $("gpaInfo").textContent = "성적 기준에 못 미치는 " + out + "건은 뺐어요.";
  }

  // 창이 열리면 뒤 페이지의 스크롤바가 사라지므로(style.css), 그 폭만큼 채워 화면이 옆으로 밀리지 않게 한다
  function openDlg(id) {
    var root = document.documentElement;
    root.style.setProperty("--scrollbar", window.innerWidth - root.clientWidth + "px");
    $(id).showModal();
  }

  /* ---------- 상세 ---------- */
  var currentDetail = null;
  function renderDetailFav() {
    var on = isFav(currentDetail), b = $("dFav");
    b.setAttribute("aria-pressed", String(on));
    $("dFavText").textContent = on ? "관심 표시됨" : "관심 표시";
  }
  $("dFav").addEventListener("click", function () {
    if (!currentDetail) return;
    toggleFav(currentDetail);
    renderDetailFav();
  });
  $("dDup").addEventListener("click", function () {
    if (!currentDetail) return;
    $("detailDlg").close();
    $("q").value = state.q = "";
    openDup(favKey(currentDetail));
    document.querySelector(".agenda").scrollTop = 0;
    $("dupPick").scrollIntoView({ block: "center" });
  });
  function openDup(base) {
    state.filter = "dup"; state.base = base; state.selected = null;
    if (window.matchMedia("(max-width: 860px)").matches) state.view = "list";
    render();
  }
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
    row(ACT ? "접수" : "기간", fmtRange(ev));
    row("상태", STATUS_LABEL[statusOf(ev)]);
    var dd = ddayOf(ev); if (dd) row("남은 기간", dd.text);
    row(ACT ? "종류" : "구분", ev.category);
    var du = dupOf(ev);
    if (!ACT) {
      row("성적 조건", (gpaOf(ev) || { text: "공고 메모에 적혀 있지 않음" }).text);
      row("중복 수혜", DUP_LABEL[du.rule] + (du.note ? "\n" + du.note : ""));
    }
    row(ACT ? "주최" : "기관", ev.org);
    row("링크", ev.link, true);
    row("메모", memoText(ev));
    if (ev.checked) row("확인한 날", fmt(ev.checked));
    addCalButtons(ev);
    if (ev.gone) row("안내", "지금은 목록에서 내려간 공고예요. 저장해 둔 내용이라 실제와 다를 수 있어요.");
    renderDetailFav();
    var mates = ACT || ev.gone || statusOf(ev) === "past" || du.rule === "unknown" ? 0 : state.events.filter(function (e) {
      return favKey(e) !== favKey(ev) && statusOf(e) !== "past" && "yc".indexOf(pairOf(ev, e)) >= 0;
    }).length;
    $("dDup").hidden = !mates;
    $("dDup").textContent = "함께 받을 수 있는 장학금 " + mates + "건 보기";
    $("dDelete").hidden = !state.password || !!ev.gone;
    openDlg("detailDlg");
    $("detailDlg").querySelector(".dlg").scrollTop = 0; // 앞서 본 공고의 스크롤 위치가 남지 않게
  }

  /* ---------- 캘린더에 마감일 추가 (구글 링크 / .ics 파일) ---------- */
  function compact(d) { return d.replace(/-/g, ""); }
  function icsEsc(t) { return String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  function detailsOf(ev) { return [ev.org, ev.category, ev.link, "신청 전 공식 공지를 꼭 확인하세요."].filter(Boolean).join("\n"); }

  function downloadIcs(ev) {
    var d = endOf(ev);
    var lines = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KMU Scholarship Calendar//KO", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:" + ev.id + "@scholarship-calendar",
      "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""),
      "DTSTART;VALUE=DATE:" + compact(d),
      "DTEND;VALUE=DATE:" + compact(addDays(d, 1)),
      "SUMMARY:" + icsEsc("[마감] " + ev.title),
      "DESCRIPTION:" + icsEsc(detailsOf(ev))
    ];
    if (safeUrl(ev.link)) lines.push("URL:" + ev.link);
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc("마감 하루 전: " + ev.title), "TRIGGER:-P1D", "END:VALARM", "END:VEVENT", "END:VCALENDAR");
    var url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
    var a = document.createElement("a");
    a.href = url; a.download = (ACT ? "activity-" : "scholarship-") + ev.id + ".ics";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function addCalButtons(ev) {
    var box = $("dCalAdd");
    box.textContent = "";
    if (statusOf(ev) === "past") { box.hidden = true; return; }
    box.hidden = false;
    var d = endOf(ev);
    var g = document.createElement("a");
    g.className = "ghost-btn"; g.target = "_blank"; g.rel = "noopener noreferrer";
    g.href = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent("[마감] " + ev.title) +
      "&dates=" + compact(d) + "/" + compact(addDays(d, 1)) + "&details=" + encodeURIComponent(detailsOf(ev));
    g.textContent = "구글 캘린더에 마감일 추가";
    var i = document.createElement("button");
    i.type = "button"; i.className = "ghost-btn"; i.textContent = ".ics 파일로 저장 (아이폰·아웃룩)";
    i.addEventListener("click", function () { downloadIcs(ev); });
    var n = document.createElement("p"); n.className = "cal-add-note"; n.textContent = "마감일 하루 종일 일정으로 추가돼요. .ics 파일에는 하루 전 알림이 들어 있어요.";
    box.appendChild(g); box.appendChild(i); box.appendChild(n);
  }

  /* ---------- 관리자 ---------- */
  function openPw() {
    if (ACT) return; // 입력 창과 서버는 장학금 전용이다. 대외활동은 시트에서 고친다
    if (state.password) { openAdd(); return; }
    $("pwInput").value = ""; $("pwMsg").textContent = "";
    openDlg("pwDlg");
    $("pwInput").focus();
  }

  function openAdd() {
    $("addForm").reset();
    $("addMsg").textContent = ""; $("addMsg").className = "msg";
    $("fStart").value = state.selected || todayIso();
    openDlg("addDlg");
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
    // 한 줄 레이아웃(폰)에서는 날짜를 누르면 그날의 목록을 바로 보여 준다
    if (state.selected && window.matchMedia("(max-width: 860px)").matches) state.view = "list";
    render();
  }
  $("grid").addEventListener("click", function (e) { pickDay(e.target.closest(".day")); });
  $("grid").addEventListener("keydown", function (e) {
    var cell = e.target.closest(".day");
    if (!cell) return; // 일정 띠(버튼)의 Enter·Space는 그대로 두어 상세 창이 열리게 한다
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickDay(cell); }
  });

  document.querySelectorAll("[data-close]").forEach(function (b) {
    b.addEventListener("click", function () { b.closest("dialog").close(); });
  });

  /* 기능 메뉴: 검색창을 누르면 열리고, 검색어를 쓰는 동안에는 결과를 가리지 않게 닫는다 */
  function showMenu(on) { $("funcMenu").hidden = !on; }
  ["focus", "click"].forEach(function (n) { $("q").addEventListener(n, function () { showMenu(!this.value); }); });
  document.addEventListener("click", function (e) { if (!$("toolRow").contains(e.target)) showMenu(false); });
  $("toolRow").addEventListener("focusout", function (e) { if (e.relatedTarget && !this.contains(e.relatedTarget)) showMenu(false); });
  $("toolRow").addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || $("funcMenu").hidden) return;
    e.preventDefault(); $("q").focus(); showMenu(false);
  });
  $("modeChip").addEventListener("click", function () { state.filter = "all"; state.selected = null; render(); document.querySelector('#filters [data-f="all"]').focus(); });
  $("pastChip").addEventListener("click", function () { state.showPast = $("showPast").checked = false; render(); document.querySelector('#filters [data-f="all"]').focus(); });

  $("toolbar").addEventListener("click", function (e) {
    var b = e.target.closest("[data-f]");
    if (!b) return;
    if ($("funcMenu").contains(b)) { pickFilter(b.dataset.f); showMenu(false); $("modeChip").focus(); }
    else pickFilter($("finders").contains(b) && state.filter === b.dataset.f ? "all" : b.dataset.f); // 켜진 찾기 버튼을 다시 누르면 끈다
  });
  function pickFilter(f) {
    // 보고 있던 화면(목록·달력)은 그대로 두고, 그 화면에 바로 적용한다
    state.filter = f;
    if (f === "dup") state.base = null;
    if (f === "fav" || f === "gpa" || f === "dup") state.selected = null;
    // 관심 표시가 하나도 없으면 달력이 비어 보이기만 하므로, 안내가 있는 목록을 보여 준다
    if (f === "fav" && !favs.length && window.matchMedia("(max-width: 860px)").matches) state.view = "list";
    render();
  }
  $("dupBase").addEventListener("change", function () { state.base = this.value || null; render(); });
  $("q").addEventListener("input", function () { state.q = this.value; state.selected = null; showMenu(!this.value); render(); });
  $("showPast").addEventListener("change", function () { state.showPast = this.checked; render(); });
  $("viewToggle").addEventListener("click", function (e) {
    var b = e.target.closest("[data-v]");
    if (!b) return;
    state.view = b.dataset.v;
    showMenu(false);
    render();
  });
  $("prev2").addEventListener("click", function () { go(-1); });
  $("next2").addEventListener("click", function () { go(1); });

  // 다른 탭에서 관심 표시를 바꾸면 이 탭에도 반영
  window.addEventListener("storage", function (e) {
    if (e.key !== FAV_KEY && e.key !== null) return;
    favs = readFavs();
    render();
  });

  /* ---------- 대외활동 화면: 같은 index.html의 글자와 구분 버튼만 바꾼다 ---------- */
  function setUpActivityPage() {
    document.title = "대외활동 캘린더";
    document.querySelector(".brand h1").textContent = $("logo").title = "대외활동 캘린더";
    Array.prototype.forEach.call(document.querySelectorAll(".pages a"), function (a) {
      if (a.dataset.page === "activity") a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    var seg = $("catSeg");
    seg.setAttribute("aria-label", "활동 종류");
    seg.style.setProperty("--n", ACT_KINDS.length + 1);
    seg.classList.add("seg-kinds");
    while (seg.children.length > 1) seg.lastChild.remove();
    ACT_KINDS.forEach(function (k) {
      var b = document.createElement("button");
      b.type = "button"; b.dataset.f = k; b.textContent = k; b.setAttribute("aria-pressed", "false");
      seg.appendChild(b);
    });
    document.querySelector(".search .sr-only").textContent = "대외활동 검색";
    document.querySelector('#funcMenu [data-f="fav"] span').textContent = "별표해 둔 활동 모아 보기";
    document.querySelector('#funcMenu [data-f="u"] span').textContent = "종류가 아직 없는 활동";
    document.querySelector(".agenda").setAttribute("aria-label", "대외활동 목록");
    document.querySelector(".foot-note").firstChild.textContent = "공고 모음 사이트에서 찾은 활동이에요. 신청 전 반드시 주최 기관의 공식 공지를 확인하세요.";
  }

  /* ---------- 시작 ---------- */
  if (ACT) setUpActivityPage();
  favs = readFavs();
  var now = new Date();
  state.year = now.getFullYear(); state.month = now.getMonth();
  state.view = window.matchMedia("(max-width: 860px)").matches ? "list" : "cal";
  render();
  loadEvents();
})();
