/**
 * 팀 예산관리 — Apps Script (구글 시트 DB)
 *
 * ⚠️ 보안 한계
 *  - 웹앱 주소를 아는 사람은 누구나 읽고 쓸 수 있다. 가상 데이터만 쓴다.
 *  - 이 파일에 비밀값(키·토큰·비밀번호)을 적지 않는다.
 *
 * 1단계: setupSheets() — 시트 3개를 만들고 가상 데이터를 넣는다.
 * 2단계: 조회 API — doPost(action: getBudgets / getExpenses / getSummary)
 * 4단계: 등록 — createExpense (잠금 → 검증 → 저장 → 변경이력 → 예산 초과 경고)
 * 5단계: 수정 — updateExpense (잠금 → 대상 확인 → 검증 → 행 갱신 → 변경이력(이전값·새값) → 경고)
 * 6단계: 삭제 — deleteExpense (행을 지우지 않고 상태만 '삭제'로 → 변경이력)
 * 7단계: 변경이력 조회 — getHistory (최신순, 바뀐 칸 목록 포함)
 *
 * 요청: POST, Content-Type: text/plain, 본문 = JSON 문자열 {"action": "...", ...}
 * 응답: JSON {ok: true, data, warnings} 또는 {ok: false, error}
 */

// ===== 시트 이름·머리글 =====
var SHEET = {
  BUDGET: '예산',
  EXPENSE: '지출',
  HISTORY: '변경이력'
};

var HEADERS = {
  BUDGET: ['부서', '항목', '연간예산'],
  EXPENSE: ['ID', '일자', '부서', '항목', '금액', '내용', '작성자', '상태', '수정일시'],
  HISTORY: ['일시', '작업', '대상ID', '이전값', '새값']
};

var STATUS = { NORMAL: '정상', DELETED: '삭제' };

// ===== 가상 데이터 (실제 데이터 아님) =====
var SAMPLE_BUDGETS = [
  ['영업팀', '출장비', 3000000],
  ['영업팀', '소모품비', 1000000],
  ['영업팀', '교육비', 1500000],
  ['영업팀', '회의비', 800000],
  ['개발팀', '출장비', 1500000],
  ['개발팀', '소모품비', 2000000],
  ['개발팀', '교육비', 3000000],
  ['개발팀', '회의비', 600000],
  ['운영팀', '출장비', 1000000],
  ['운영팀', '소모품비', 1500000],
  ['운영팀', '교육비', 1000000],
  ['운영팀', '회의비', 500000]
];

// [일자, 부서, 항목, 금액, 내용, 작성자]
// 의도: 영업팀 출장비 95%(근접), 개발팀 교육비 110%·운영팀 회의비 112%(초과)
var SAMPLE_EXPENSES = [
  ['2026-01-12', '영업팀', '출장비', 650000, '부산 고객사 방문', '김가상'],
  ['2026-03-04', '영업팀', '출장비', 720000, '대구 지사 출장', '김가상'],
  ['2026-05-20', '영업팀', '출장비', 480000, '광주 전시회 참가', '이가상'],
  ['2026-08-07', '영업팀', '출장비', 590000, '제주 파트너 미팅', '이가상'],
  ['2026-10-15', '영업팀', '출장비', 410000, '대전 고객 교육', '김가상'],
  ['2026-02-03', '영업팀', '소모품비', 120000, '명함 인쇄', '이가상'],
  ['2026-06-11', '영업팀', '소모품비', 85000, '제안서 바인더', '김가상'],
  ['2026-04-08', '영업팀', '교육비', 450000, '협상 스킬 교육', '이가상'],
  ['2026-09-22', '영업팀', '교육비', 300000, '온라인 영업 강의', '김가상'],
  ['2026-03-27', '영업팀', '회의비', 150000, '분기 실적 회의 다과', '이가상'],
  ['2026-07-14', '영업팀', '회의비', 98000, '고객 미팅 음료', '김가상'],
  ['2026-02-18', '개발팀', '출장비', 380000, '판교 기술 세미나', '박가상'],
  ['2026-09-09', '개발팀', '출장비', 260000, '데이터센터 점검', '최가상'],
  ['2026-01-20', '개발팀', '소모품비', 890000, '모니터 2대', '박가상'],
  ['2026-04-16', '개발팀', '소모품비', 540000, '키보드·마우스', '최가상'],
  ['2026-07-02', '개발팀', '소모품비', 210000, '케이블·어댑터', '박가상'],
  ['2026-11-05', '개발팀', '소모품비', 75000, '화이트보드 마커', '최가상'],
  ['2026-03-10', '개발팀', '교육비', 1200000, '클라우드 자격증 과정', '박가상'],
  ['2026-06-24', '개발팀', '교육비', 990000, '보안 교육', '최가상'],
  ['2026-10-01', '개발팀', '교육비', 1100000, '개발 컨퍼런스 등록', '박가상'],
  ['2026-05-06', '개발팀', '회의비', 88000, '스프린트 회고 다과', '최가상'],
  ['2026-08-19', '개발팀', '회의비', 132000, '외부 협력사 회의', '박가상'],
  ['2026-06-03', '운영팀', '출장비', 230000, '물류센터 방문', '정가상'],
  ['2026-02-25', '운영팀', '소모품비', 310000, '복합기 토너', '한가상'],
  ['2026-05-13', '운영팀', '소모품비', 420000, '사무용 의자 수리', '정가상'],
  ['2026-09-30', '운영팀', '소모품비', 160000, '문구류', '한가상'],
  ['2026-04-22', '운영팀', '교육비', 350000, '안전 교육', '정가상'],
  ['2026-01-28', '운영팀', '회의비', 210000, '연간 계획 워크숍', '한가상'],
  ['2026-07-23', '운영팀', '회의비', 190000, '상반기 결산 회의', '정가상'],
  ['2026-11-10', '운영팀', '회의비', 160000, '하반기 점검 회의', '한가상']
];

// ===== 1단계: 시트 초기화 =====
/**
 * 예산·지출·변경이력 시트를 만들고 가상 데이터를 넣는다.
 * ⚠️ 시트가 이미 있으면 내용을 모두 지우고 다시 채운다.
 * 웹앱 저장과 겹치지 않도록 잠금 안에서 실행한다.
 */
function setupSheets() {
  withLock_(setupSheetsUnlocked_);
}

function setupSheetsUnlocked_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = nowText_();

  // 예산
  var budget = resetSheet_(ss, SHEET.BUDGET, HEADERS.BUDGET);
  budget.getRange(2, 1, SAMPLE_BUDGETS.length, 3).setValues(SAMPLE_BUDGETS);
  budget.getRange(2, 3, SAMPLE_BUDGETS.length, 1).setNumberFormat('#,##0');

  // 지출: 일자순 정렬 후 ID 부여
  var sorted = SAMPLE_EXPENSES.slice().sort(function (a, b) {
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  });
  var expenseRows = sorted.map(function (r, i) {
    return [makeId_(i + 1), r[0], r[1], r[2], r[3], r[4], r[5], STATUS.NORMAL, now];
  });
  var expense = resetSheet_(ss, SHEET.EXPENSE, HEADERS.EXPENSE);
  // 일자·수정일시는 글자로 저장(자동 날짜 변환·시간대 문제 방지)
  expense.getRange(2, 2, expenseRows.length, 1).setNumberFormat('@');
  expense.getRange(2, 9, expenseRows.length, 1).setNumberFormat('@');
  expense.getRange(2, 1, expenseRows.length, HEADERS.EXPENSE.length).setValues(expenseRows);
  expense.getRange(2, 5, expenseRows.length, 1).setNumberFormat('#,##0');

  // 변경이력: 머리글만
  resetSheet_(ss, SHEET.HISTORY, HEADERS.HISTORY);

  Logger.log('setupSheets 완료: 예산 %s행, 지출 %s행, 변경이력 0행',
    SAMPLE_BUDGETS.length, expenseRows.length);
}

// ===== 2단계: 웹앱 진입점 =====
/** 동작 확인용: 브라우저 주소창에서 웹앱 주소를 열면 이 응답이 보인다. */
function doGet(e) {
  return json_({ ok: true, data: { message: '팀 예산관리 API 동작 중', time: nowText_() } });
}

/** 화면에서 오는 모든 요청 (POST + text/plain + JSON 본문) */
function doPost(e) {
  try {
    var req = parseRequest_(e);
    // hasOwnProperty 로 확인: 'toString'·'constructor' 같은 기본 속성 이름이 작업으로 실행되지 않게
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, req.action)) {
      throw new Error('알 수 없는 작업입니다: ' + req.action);
    }
    var handler = ACTIONS[req.action];
    var result = handler(req);
    return json_({ ok: true, data: result.data, warnings: result.warnings || [] });
  } catch (err) {
    return json_({ ok: false, error: err.message });
  }
}

/** action 이름 → 처리 함수 (4~7단계에서 쓰기 작업을 추가) */
var ACTIONS = {
  getBudgets: getBudgets,
  getExpenses: getExpenses,
  getSummary: getSummary,
  createExpense: createExpense,
  updateExpense: updateExpense,
  deleteExpense: deleteExpense,
  getHistory: getHistory
};

var LIMIT = {
  AMOUNT_MAX: 1000000000000, // 금액 상한 (1조, 입력 실수 방지)
  CONTENT_MAX: 200,
  AUTHOR_MAX: 50,
  LOCK_WAIT_MS: 10000        // 잠금 대기 최대 10초
};

// ===== 4단계: 등록 =====
/**
 * 지출 등록. 입력: date, dept, item, amount, content, author
 * ID·상태(정상)·수정일시는 서버가 채운다.
 */
function createExpense(req) {
  return withLock_(function () {
    var input = validateExpense_(req);
    var sheet = getSheet_(SHEET.EXPENSE);
    var expense = {
      id: makeId_(nextIdNumber_()),
      date: input.date,
      dept: input.dept,
      item: input.item,
      amount: input.amount,
      content: input.content,
      author: input.author,
      status: STATUS.NORMAL,
      updatedAt: nowText_()
    };
    appendTextRow_(sheet, expenseToRow_(expense), [2, 6, 7, 9]);
    sheet.getRange(sheet.getLastRow(), 5).setNumberFormat('#,##0');

    addHistory_('등록', expense.id, null, expense);

    return { data: { expense: expense }, warnings: budgetWarnings_(expense.dept, expense.item) };
  });
}

// ===== 5단계: 수정 =====
/**
 * 지출 수정. 입력: id, date, dept, item, amount, content, author
 * 선택: baseUpdatedAt — 화면이 불러온 시점의 수정일시. 그 사이 다른 사람이 바꿨으면 거부한다.
 * ID·상태는 바꾸지 않는다. '삭제' 상태는 수정할 수 없다.
 */
function updateExpense(req) {
  return withLock_(function () {
    var found = findExpense_(req.id);
    var before = found.expense;
    if (before.status === STATUS.DELETED) throw new Error('삭제된 지출은 수정할 수 없습니다: ' + before.id);
    if (req.baseUpdatedAt && String(req.baseUpdatedAt) !== before.updatedAt) {
      throw new Error('그 사이 다른 사람이 이 지출을 수정했습니다. 목록을 새로고침한 뒤 다시 수정하세요.');
    }

    var input = validateExpense_(req);
    var after = {
      id: before.id,
      date: input.date,
      dept: input.dept,
      item: input.item,
      amount: input.amount,
      content: input.content,
      author: input.author,
      status: before.status,
      updatedAt: before.updatedAt
    };
    var changed = ['date', 'dept', 'item', 'amount', 'content', 'author'].some(function (k) {
      return after[k] !== before[k];
    });
    if (!changed) throw new Error('바뀐 내용이 없습니다.');

    after.updatedAt = nowText_();
    writeExpenseRow_(found.sheet, found.row, after);
    addHistory_('수정', after.id, before, after);

    return { data: { expense: after, before: before }, warnings: budgetWarnings_(after.dept, after.item) };
  });
}

// ===== 6단계: 삭제 =====
/**
 * 지출 삭제 (소프트 삭제). 입력: id, 선택: baseUpdatedAt
 * 행은 시트에 그대로 두고 상태만 '삭제'로, 수정일시를 갱신한다.
 */
function deleteExpense(req) {
  return withLock_(function () {
    var found = findExpense_(req.id);
    var before = found.expense;
    if (before.status === STATUS.DELETED) throw new Error('이미 삭제된 지출입니다: ' + before.id);
    if (req.baseUpdatedAt && String(req.baseUpdatedAt) !== before.updatedAt) {
      throw new Error('그 사이 다른 사람이 이 지출을 수정했습니다. 목록을 새로고침한 뒤 다시 확인하세요.');
    }

    var after = JSON.parse(JSON.stringify(before));
    after.status = STATUS.DELETED;
    after.updatedAt = nowText_();
    writeExpenseRow_(found.sheet, found.row, after);
    addHistory_('삭제', after.id, before, after);

    return { data: { expense: after } };
  });
}

// ===== 7단계: 변경이력 조회 =====
var FIELD_LABELS = {
  date: '일자', dept: '부서', item: '항목', amount: '금액',
  content: '내용', author: '작성자', status: '상태'
};

/**
 * 변경이력 (최신순). 선택: id(대상ID로 거르기), limit(기본 50, 최대 500)
 * 각 줄: {at, action, id, before, after, changes:[{field, label, before, after}]}
 */
function getHistory(req) {
  var id = req.id ? String(req.id).trim() : '';
  var limit = Math.floor(Number(req.limit)) || 50;
  limit = Math.max(1, Math.min(limit, 500));

  var all = readRows_(SHEET.HISTORY, HEADERS.HISTORY.length).map(function (r) {
    var before = parseJson_(r[3]);
    var after = parseJson_(r[4]);
    return {
      at: r[0] instanceof Date ? nowText_(r[0]) : String(r[0]),
      action: String(r[1]),
      id: String(r[2]),
      before: before,
      after: after,
      changes: diffExpense_(before, after)
    };
  }).filter(function (h) { return h.action && (!id || h.id === id); });

  all.reverse(); // 시트는 오래된 순 → 최신순으로
  return { data: { history: all.slice(0, limit), total: all.length } };
}

/** 두 지출 객체에서 바뀐 칸 (수정일시 제외) */
function diffExpense_(before, after) {
  if (!before || !after) return [];
  return Object.keys(FIELD_LABELS).filter(function (k) {
    return before[k] !== after[k];
  }).map(function (k) {
    return { field: k, label: FIELD_LABELS[k], before: before[k], after: after[k] };
  });
}

function parseJson_(s) {
  if (!s) return null;
  try { return JSON.parse(String(s)); } catch (e) { return null; }
}

/** ID로 지출 행 찾기 → {sheet, row(시트 행 번호), expense}. 없으면 오류 */
function findExpense_(id) {
  id = id ? String(id).trim() : '';
  if (!id) throw new Error('지출 ID 가 없습니다.');
  var sheet = getSheet_(SHEET.EXPENSE);
  var list = readExpenses_();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return { sheet: sheet, row: i + 2, expense: list[i] };
  }
  throw new Error('지출을 찾을 수 없습니다: ' + id);
}

/** 지출 한 행 덮어쓰기 (글자 칸 서식 유지) */
function writeExpenseRow_(sheet, row, x) {
  [2, 6, 7, 9].forEach(function (c) { sheet.getRange(row, c).setNumberFormat('@'); });
  sheet.getRange(row, 1, 1, HEADERS.EXPENSE.length).setValues([expenseToRow_(x)]);
  sheet.getRange(row, 5).setNumberFormat('#,##0');
}

// ===== 쓰기 공통 =====
/** 스크립트 잠금을 얻은 뒤 fn 실행, 끝나면 반드시 해제 (동시 저장 보호) */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LIMIT.LOCK_WAIT_MS)) {
    throw new Error('다른 사람이 저장 중입니다. 잠시 후 다시 시도하세요.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** 등록·수정 입력 검증. 통과하면 정리된 값을 돌려주고, 아니면 오류를 던진다. */
function validateExpense_(req) {
  var errors = [];

  var date = req.date ? String(req.date).trim() : '';
  if (!isValidDate_(date)) errors.push('일자를 yyyy-MM-dd 형식의 올바른 날짜로 입력하세요.');

  var amountRaw = typeof req.amount === 'string' ? req.amount.replace(/,/g, '').trim() : req.amount;
  var amount = Number(amountRaw);
  if ((typeof amountRaw !== 'number' && typeof amountRaw !== 'string') || amountRaw === '' || !isFinite(amount)) {
    errors.push('금액을 숫자로 입력하세요.');
  } else if (amount <= 0) {
    errors.push('금액은 0보다 커야 합니다.');
  } else if (Math.floor(amount) !== amount) {
    errors.push('금액은 원 단위 정수로 입력하세요.');
  } else if (amount > LIMIT.AMOUNT_MAX) {
    errors.push('금액이 너무 큽니다.');
  }

  var dept = req.dept ? String(req.dept).trim() : '';
  var item = req.item ? String(req.item).trim() : '';
  var budgets = readBudgets_();
  if (!budgets.some(function (b) { return b.dept === dept; })) {
    errors.push('등록되지 않은 부서입니다: ' + (dept || '(빈 값)'));
  } else if (!budgets.some(function (b) { return b.dept === dept && b.item === item; })) {
    errors.push('예산에 등록되지 않은 항목입니다: ' + dept + ' / ' + (item || '(빈 값)'));
  }

  var content = req.content ? String(req.content).trim() : '';
  if (!content) errors.push('내용을 입력하세요.');
  else if (content.length > LIMIT.CONTENT_MAX) errors.push('내용은 ' + LIMIT.CONTENT_MAX + '자 이내로 입력하세요.');

  var author = req.author ? String(req.author).trim() : '';
  if (!author) errors.push('작성자를 입력하세요.');
  else if (author.length > LIMIT.AUTHOR_MAX) errors.push('작성자는 ' + LIMIT.AUTHOR_MAX + '자 이내로 입력하세요.');

  if (errors.length) throw new Error(errors.join('\n'));
  return { date: date, dept: dept, item: item, amount: amount, content: content, author: author };
}

/** 저장 후 해당 부서·항목의 정상 지출 합계가 연간예산을 넘으면 경고 문구 */
function budgetWarnings_(dept, item) {
  var budget = readBudgets_().filter(function (b) { return b.dept === dept && b.item === item; })[0];
  if (!budget) return [];
  var used = readExpenses_().reduce(function (sum, x) {
    return (x.status === STATUS.NORMAL && x.dept === dept && x.item === item) ? sum + x.amount : sum;
  }, 0);
  if (used <= budget.budget) return [];
  var row = summaryRow_(dept, item, budget.budget, used);
  return [dept + ' ' + item + ' 예산 초과: 집행 ' + won_(used) + '원 / 예산 ' + won_(budget.budget) +
    '원 (' + row.rate + '%, ' + won_(-row.remaining) + '원 초과)'];
}

/** 지출 ID 다음 번호 (삭제 상태 포함 가장 큰 번호 + 1) */
function nextIdNumber_() {
  var max = 0;
  readRows_(SHEET.EXPENSE, 1).forEach(function (r) {
    var m = /^EXP-(\d+)$/.exec(String(r[0]));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return max + 1;
}

/** 변경이력 한 줄 추가. before/after 는 지출 객체(없으면 null) */
function addHistory_(action, id, before, after) {
  var sheet = getSheet_(SHEET.HISTORY);
  appendTextRow_(sheet, [
    nowText_(),
    action,
    id,
    before ? JSON.stringify(before) : '',
    after ? JSON.stringify(after) : ''
  ], [1, 2, 3, 4, 5]);
}

/**
 * 마지막 행 다음에 한 줄 쓰기. textCols(1부터) 칸은 글자 서식으로 먼저 바꿔
 * 날짜 자동 변환과 수식 실행(=, +, - 로 시작하는 입력)을 막는다.
 */
function appendTextRow_(sheet, row, textCols) {
  var r = sheet.getLastRow() + 1;
  textCols.forEach(function (c) { sheet.getRange(r, c).setNumberFormat('@'); });
  sheet.getRange(r, 1, 1, row.length).setValues([row]);
  return r;
}

function expenseToRow_(x) {
  return [x.id, x.date, x.dept, x.item, x.amount, x.content, x.author, x.status, x.updatedAt];
}

function getSheet_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('시트가 없습니다: ' + name + ' (setupSheets 를 먼저 실행하세요)');
  return sheet;
}

function won_(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// ===== 2단계: 조회 =====
/** 예산 목록과 부서·항목 목록 (화면의 선택 상자용) */
function getBudgets(req) {
  var budgets = readBudgets_();
  return {
    data: {
      budgets: budgets,
      depts: unique_(budgets.map(function (b) { return b.dept; })),
      items: unique_(budgets.map(function (b) { return b.item; }))
    }
  };
}

/**
 * 지출 목록 (상태 '정상'만, 일자 오름차순)
 * 필터(모두 선택): dept, item, dateFrom, dateTo (yyyy-MM-dd)
 */
function getExpenses(req) {
  var f = readFilter_(req);
  var list = readExpenses_().filter(function (x) {
    return x.status === STATUS.NORMAL && matchFilter_(x, f);
  });
  list.sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1);
  });
  return { data: { expenses: list, count: list.length } };
}

/**
 * 부서·항목별 예산 대비 집행률
 * - 부서·항목 필터는 표의 행을 고른다.
 * - 기간 필터는 집행액 계산에만 적용한다 (예산은 항상 연간예산).
 */
function getSummary(req) {
  var f = readFilter_(req);
  var expenses = readExpenses_().filter(function (x) {
    return x.status === STATUS.NORMAL && matchFilter_(x, f);
  });

  var rows = readBudgets_().filter(function (b) {
    return (!f.dept || b.dept === f.dept) && (!f.item || b.item === f.item);
  }).map(function (b) {
    var used = expenses.reduce(function (sum, x) {
      return (x.dept === b.dept && x.item === b.item) ? sum + x.amount : sum;
    }, 0);
    return summaryRow_(b.dept, b.item, b.budget, used);
  });

  var totalBudget = rows.reduce(function (s, r) { return s + r.budget; }, 0);
  var totalUsed = rows.reduce(function (s, r) { return s + r.used; }, 0);

  return {
    data: {
      rows: rows,
      total: summaryRow_('합계', '', totalBudget, totalUsed),
      filter: f
    }
  };
}

/** 에디터에서 실행해 보는 시험용 함수 (실행 로그에 결과 출력) */
function testQueryApi() {
  var cases = [
    { action: 'getBudgets' },
    { action: 'getExpenses', dept: '개발팀', dateFrom: '2026-01-01', dateTo: '2026-06-30' },
    { action: 'getSummary' },
    { action: 'getSummary', dateFrom: '2026-13-01' },
    { action: 'unknown' }
  ];
  cases.forEach(function (c) {
    var out = doPost({ postData: { contents: JSON.stringify(c) } }).getContent();
    Logger.log('%s\n→ %s', JSON.stringify(c), out.slice(0, 500));
  });
}

// ===== 시트 읽기 =====
function readBudgets_() {
  return readRows_(SHEET.BUDGET, HEADERS.BUDGET.length).map(function (r) {
    return { dept: String(r[0]).trim(), item: String(r[1]).trim(), budget: Number(r[2]) || 0 };
  }).filter(function (b) { return b.dept && b.item; });
}

function readExpenses_() {
  return readRows_(SHEET.EXPENSE, HEADERS.EXPENSE.length).map(function (r) {
    return {
      id: String(r[0]),
      date: dateText_(r[1]),
      dept: String(r[2]).trim(),
      item: String(r[3]).trim(),
      amount: Number(r[4]) || 0,
      content: String(r[5]),
      author: String(r[6]),
      status: String(r[7]).trim(),
      updatedAt: r[8] instanceof Date ? nowText_(r[8]) : String(r[8])
    };
  }).filter(function (x) { return x.id; });
}

/** 머리글을 뺀 데이터 행 (없으면 빈 배열) */
function readRows_(name, width) {
  var sheet = getSheet_(name);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, width).getValues();
}

// ===== 요청·필터 =====
function parseRequest_(e) {
  if (!e || !e.postData || !e.postData.contents) throw new Error('요청 본문이 비어 있습니다.');
  var req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    throw new Error('요청 본문이 올바른 JSON 이 아닙니다.');
  }
  if (!req || typeof req.action !== 'string') throw new Error('action 이 없습니다.');
  return req;
}

function readFilter_(req) {
  var f = {
    dept: req.dept ? String(req.dept).trim() : '',
    item: req.item ? String(req.item).trim() : '',
    dateFrom: req.dateFrom ? String(req.dateFrom).trim() : '',
    dateTo: req.dateTo ? String(req.dateTo).trim() : ''
  };
  if (f.dateFrom && !isValidDate_(f.dateFrom)) throw new Error('시작일 형식이 올바르지 않습니다 (yyyy-MM-dd).');
  if (f.dateTo && !isValidDate_(f.dateTo)) throw new Error('종료일 형식이 올바르지 않습니다 (yyyy-MM-dd).');
  if (f.dateFrom && f.dateTo && f.dateFrom > f.dateTo) throw new Error('시작일이 종료일보다 늦습니다.');
  return f;
}

function matchFilter_(x, f) {
  return (!f.dept || x.dept === f.dept) &&
    (!f.item || x.item === f.item) &&
    (!f.dateFrom || x.date >= f.dateFrom) &&
    (!f.dateTo || x.date <= f.dateTo);
}

function summaryRow_(dept, item, budget, used) {
  return {
    dept: dept,
    item: item,
    budget: budget,
    used: used,
    remaining: budget - used,
    rate: budget > 0 ? Math.round(used / budget * 1000) / 10 : null, // 소수 1자리 %
    over: used > budget
  };
}

// ===== 도우미 =====
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** yyyy-MM-dd 형식이고 실제로 있는 날짜인지 */
function isValidDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

/** 시트 값(글자 또는 날짜)을 yyyy-MM-dd 글자로 (누군가 시트에서 직접 날짜로 입력한 경우 대비) */
function dateText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v).trim();
}

function unique_(arr) {
  return arr.filter(function (v, i) { return arr.indexOf(v) === i; });
}
/** 시트가 없으면 만들고, 있으면 비운 뒤 머리글을 쓴다. */
function resetSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  } else {
    sheet.clear();
  }
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

/** 지출 ID: EXP-0001 형식 */
function makeId_(n) {
  return 'EXP-' + ('000' + n).slice(-4);
}

/** 시각 문자열 (스크립트 시간대 기준). 인자가 없으면 현재 시각 */
function nowText_(d) {
  return Utilities.formatDate(d || new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}
