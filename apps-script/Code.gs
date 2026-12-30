/**
 * 장학소식 캘린더 - Google Apps Script 서버 코드
 *
 * 비밀번호는 코드에 쓰지 않는다. (저장소가 공개이므로)
 * Apps Script 편집기 > 프로젝트 설정 > 스크립트 속성 에서
 *   ADMIN_PASSWORD = 원하는 비밀번호
 * 를 추가한다.
 */

var SHEET_NAME = 'events';
var HEADERS = ['id', 'title', 'start', 'end', 'org', 'link', 'memo', 'createdAt', 'category', 'approved'];
var CATEGORIES = ['등록금지원', '등록금외지원', '등록금지원+등록금외지원'];
var MAX_FAILS = 5;             // 연속 실패 허용 횟수
var LOCK_MINUTES = 10;         // 초과 시 잠금 시간
var MAX_BODY = 10000;          // 요청 본문 최대 글자 수

function doGet() {
  var data = readAll_();
  return json_({ ok: true, events: data.events, updatedAt: data.updatedAt });
}

function doPost(e) {
  // 지나치게 큰 요청과 잠금 중인 요청은 순서를 기다리지 않고 바로 거절한다
  var raw = e && e.postData && e.postData.contents;
  if (!raw || raw.length > MAX_BODY) return json_({ ok: false, error: 'bad_request' });
  if (isLocked_(PropertiesService.getScriptProperties())) return json_({ ok: false, error: 'locked' });

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var body;
    try { body = JSON.parse(raw); }
    catch (err) { return json_({ ok: false, error: 'bad_request' }); }

    if (!body || typeof body !== 'object') return json_({ ok: false, error: 'bad_request' });
    var auth = checkPassword_(body.password);
    if (auth !== 'ok') return json_({ ok: false, error: auth });

    switch (body.action) {
      case 'auth':
        return json_({ ok: true });
      case 'add':
        return addEvent_(body.event);
      case 'delete':
        return deleteEvent_(body.id);
      default:
        return json_({ ok: false, error: 'bad_action' });
    }
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 인증 ---------- */

function isLocked_(props) {
  return Number(props.getProperty('LOCKED_UNTIL') || 0) > Date.now();
}

function checkPassword_(input) {
  var props = PropertiesService.getScriptProperties();
  var real = props.getProperty('ADMIN_PASSWORD');
  if (!real) return 'not_configured';

  if (isLocked_(props)) return 'locked';

  if (typeof input === 'string' && safeEqual_(input, real)) {
    props.deleteProperty('FAILS');
    return 'ok';
  }

  var fails = Number(props.getProperty('FAILS') || 0) + 1;
  if (fails >= MAX_FAILS) {
    props.setProperty('LOCKED_UNTIL', String(Date.now() + LOCK_MINUTES * 60 * 1000));
    props.deleteProperty('FAILS');
  } else {
    props.setProperty('FAILS', String(fails));
  }
  return 'bad_password';
}

function safeEqual_(a, b) {
  var diff = a.length ^ b.length;
  var n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/* ---------- 데이터 ---------- */

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    // 날짜가 자동으로 Date 형식으로 바뀌지 않도록 텍스트 서식 지정
    sh.getRange('C:D').setNumberFormat('@');
  }
  return sh;
}

function dateStr_(v) {
  // instanceof Date 는 Apps Script에서 실패하는 경우가 있어 toString 으로 판별한다
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(v || '');
}

// approved 열이 빈 칸이거나 Y(Y, yes, TRUE)일 때만 공개한다. 그 밖의 값은 모두 숨긴다.
var SHOW_RE = /^(y|yes|true)?$/i;
function isPublic_(v) { return SHOW_RE.test(String(v == null ? '' : v).trim()); }

function readAll_() {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return { events: [], updatedAt: '' };
  var rows = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var updatedAt = '';
  var events = rows.filter(function (r) {
    return r[0] && r[1] && isPublic_(r[9]);
  }).map(function (r) {
    var created = dateStr_(r[7]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(created) && created > updatedAt) updatedAt = created;
    return {
      id: String(r[0]), title: String(r[1]), start: dateStr_(r[2]), end: dateStr_(r[3]),
      org: String(r[4] || ''), link: String(r[5] || ''), memo: String(r[6] || ''),
      category: String(r[8] || '')
    };
  });
  return { events: events, updatedAt: updatedAt };
}

function clean_(v, max) {
  var s = String(v == null ? '' : v).trim().substring(0, max);
  // 스프레드시트 수식 주입 방지: 수식 문자로 시작하면 앞에 ' 를 붙인다
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function addEvent_(ev) {
  if (!ev) return json_({ ok: false, error: 'invalid', message: '내용이 없습니다.' });
  var title = clean_(ev.title, 100);
  var start = String(ev.start || '');
  var end = String(ev.end || '');
  var link = String(ev.link || '').trim();
  var re = /^\d{4}-\d{2}-\d{2}$/;

  if (!title) return json_({ ok: false, error: 'invalid', message: '제목이 필요합니다.' });
  if (!re.test(start)) return json_({ ok: false, error: 'invalid', message: '시작일 형식이 올바르지 않습니다.' });
  if (end && (!re.test(end) || end < start)) return json_({ ok: false, error: 'invalid', message: '마감일이 올바르지 않습니다.' });
  if (link && !/^https?:\/\//i.test(link)) return json_({ ok: false, error: 'invalid', message: '링크는 http(s)로 시작해야 합니다.' });

  var category = String(ev.category || '').replace(/\s+/g, '');
  if (CATEGORIES.indexOf(category) < 0) return json_({ ok: false, error: 'invalid', message: '구분(등록금지원/등록금외지원/둘 다)을 선택하세요.' });

  var id = Utilities.getUuid().substring(0, 8);
  sheet_().appendRow([
    id, title, start, end, clean_(ev.org, 60), link.substring(0, 500), clean_(ev.memo, 500), new Date(), category, 'Y'
  ]);
  // 시트가 날짜 문자열을 날짜 형식으로 바꾸지 않도록 새 행의 날짜 칸을 텍스트로 고정
  var row = sheet_().getLastRow();
  sheet_().getRange(row, 3, 1, 2).setNumberFormat('@').setValues([[start, end]]);
  return json_({ ok: true, id: id });
}

function deleteEvent_(id) {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2 || !id) return json_({ ok: false, error: 'not_found' });
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sh.deleteRow(i + 2);
      return json_({ ok: true });
    }
  }
  return json_({ ok: false, error: 'not_found' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
