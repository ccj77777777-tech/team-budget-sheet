/**
 * 팀 예산관리 — 화면 로직
 * 3단계: 조회 (필터, 집행률 표, 지출 목록)
 * 4단계: 등록 (화면 검증 → createExpense → 경고 표시 → 다시 조회)
 * 5단계: 수정 (목록의 [수정] → 폼에 값 채움 → updateExpense)
 * 6단계: 삭제 (목록의 [삭제] → 확인 창 → deleteExpense, 시트에는 남고 상태만 '삭제')
 * 7단계: 변경이력 (getHistory, 최신순, 대상ID 거르기, 바뀐 칸 표시)
 *
 * Apps Script 로 보내는 요청은 모두 POST + Content-Type: text/plain.
 * (application/json 으로 보내면 브라우저가 사전요청(preflight)을 보내고 Apps Script 가 이를 받지 못해 CORS 로 막힌다)
 */
(function () {
  'use strict';

  var NEAR_RATE = 90;    // 집행률이 이 값(%) 이상이면 '근접'으로 노란색 표시
  var EXPENSE_COLS = 8;  // 지출 목록 칸 수

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    message: $('message'),
    form: $('filter-form'),
    dept: $('f-dept'),
    item: $('f-item'),
    from: $('f-from'),
    to: $('f-to'),
    btnSearch: $('btn-search'),
    btnReset: $('btn-reset'),
    summaryBody: $('summary-body'),
    summaryMeta: $('summary-meta'),
    expenseBody: $('expense-body'),
    expenseMeta: $('expense-meta'),
    eForm: $('expense-form'),
    eDate: $('e-date'),
    eDept: $('e-dept'),
    eItem: $('e-item'),
    eAmount: $('e-amount'),
    eContent: $('e-content'),
    eAuthor: $('e-author'),
    btnSave: $('btn-save'),
    btnCancel: $('btn-cancel'),
    formTitle: $('form-title'),
    formSection: $('expense-form').closest('section'),
    hForm: $('history-form'),
    hId: $('h-id'),
    hLimit: $('h-limit'),
    btnHistory: $('btn-history'),
    historyBody: $('history-body'),
    historyMeta: $('history-meta')
  };

  var budgets = [];      // getBudgets 결과 (부서·항목 조합 검사용)
  var highlightId = '';  // 방금 저장한 지출 ID (목록에서 강조)
  var editing = null;    // 수정 중인 지출 (없으면 등록 모드)

  // ===== API =====
  function getUrl() {
    var url = (window.APP_CONFIG && window.APP_CONFIG.WEB_APP_URL || '').trim();
    if (!url) throw new Error('웹앱 주소가 비어 있습니다. docs/config.js 의 WEB_APP_URL 에 Apps Script 웹앱 주소(…/exec)를 넣어 주세요.');
    return url;
  }

  /** Apps Script 호출. 성공하면 {data, warnings}, 실패하면 Error 를 던진다. */
  function api(action, params) {
    var body = Object.assign({ action: action }, params || {});
    var url;
    try { url = getUrl(); } catch (e) { return Promise.reject(e); }

    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).catch(function () {
      throw new Error('웹앱에 연결하지 못했습니다. 주소와 배포 설정(실행: 나, 액세스: 모든 사용자)을 확인하세요.');
    }).then(function (res) {
      return res.text();
    }).then(function (text) {
      var json;
      try { json = JSON.parse(text); } catch (e) {
        throw new Error('웹앱 응답이 JSON 이 아닙니다. 배포 설정(액세스: 모든 사용자)을 확인하세요.');
      }
      if (!json.ok) throw new Error(json.error || '알 수 없는 오류');
      return { data: json.data, warnings: json.warnings || [] };
    });
  }

  // ===== 메시지 =====
  function showMessage(type, text) {
    el.message.className = type;
    el.message.textContent = text;
  }
  function clearMessage() {
    el.message.className = '';
    el.message.textContent = '';
  }

  // ===== 도우미 =====
  function won(n) { return Number(n).toLocaleString('ko-KR'); }

  /** 글자를 안전하게 넣는 셀 (시트 값에 HTML 이 있어도 실행되지 않게 textContent 사용) */
  function td(text, className) {
    var cell = document.createElement('td');
    cell.textContent = text;
    if (className) cell.className = className;
    return cell;
  }

  function emptyRow(tbody, cols, text) {
    tbody.innerHTML = '';
    var tr = document.createElement('tr');
    var cell = td(text, 'empty');
    cell.colSpan = cols;
    tr.appendChild(cell);
    tbody.appendChild(tr);
  }

  function fillSelect(select, values) {
    values.forEach(function (v) {
      var opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      select.appendChild(opt);
    });
  }

  function readFilter() {
    return {
      dept: el.dept.value,
      item: el.item.value,
      dateFrom: el.from.value,
      dateTo: el.to.value
    };
  }

  function filterText(f) {
    var parts = [];
    parts.push(f.dept || '전체 부서');
    parts.push(f.item || '전체 항목');
    if (f.dateFrom || f.dateTo) parts.push((f.dateFrom || '처음') + ' ~ ' + (f.dateTo || '끝'));
    return parts.join(' · ');
  }

  // ===== 그리기 =====
  function renderSummary(data, f) {
    var tbody = el.summaryBody;
    if (!data.rows.length) return emptyRow(tbody, 7, '조건에 맞는 예산이 없습니다.');
    tbody.innerHTML = '';

    data.rows.concat([data.total]).forEach(function (r, i, all) {
      var isTotal = i === all.length - 1;
      var tr = document.createElement('tr');
      if (isTotal) tr.className = 'total';
      else if (r.over) tr.className = 'over';
      else if (r.rate !== null && r.rate >= NEAR_RATE) tr.className = 'near';

      tr.appendChild(td(r.dept));
      tr.appendChild(td(r.item));
      tr.appendChild(td(won(r.budget), 'num'));
      tr.appendChild(td(won(r.used), 'num'));
      tr.appendChild(td(won(r.remaining), 'num'));
      tr.appendChild(td(r.rate === null ? '-' : r.rate + '%' + (r.over && !isTotal ? ' ⚠️' : ''), 'num rate-text'));

      var barCell = document.createElement('td');
      if (!isTotal && r.rate !== null) {
        var bar = document.createElement('div');
        bar.className = 'bar';
        var fill = document.createElement('span');
        fill.style.width = Math.min(r.rate, 100) + '%';
        bar.appendChild(fill);
        barCell.appendChild(bar);
      }
      tr.appendChild(barCell);
      tbody.appendChild(tr);
    });

    var overCount = data.rows.filter(function (r) { return r.over; }).length;
    el.summaryMeta.textContent = filterText(f) +
      (f.dateFrom || f.dateTo ? ' (집행액은 기간 내 지출, 예산은 연간예산 기준)' : '') +
      (overCount ? ' · 예산 초과 ' + overCount + '건' : '');
  }

  function renderExpenses(data, f) {
    var tbody = el.expenseBody;
    var sum = data.expenses.reduce(function (s, x) { return s + x.amount; }, 0);
    el.expenseMeta.textContent = filterText(f) + ' · ' + data.count + '건 · 합계 ' + won(sum) + '원';
    if (!data.expenses.length) return emptyRow(tbody, EXPENSE_COLS, '조건에 맞는 지출이 없습니다.');
    tbody.innerHTML = '';

    data.expenses.forEach(function (x) {
      var tr = document.createElement('tr');
      if (editing && x.id === editing.id) tr.className = 'editing';
      else if (x.id === highlightId) tr.className = 'new';
      tr.appendChild(td(x.id));
      tr.appendChild(td(x.date));
      tr.appendChild(td(x.dept));
      tr.appendChild(td(x.item));
      tr.appendChild(td(won(x.amount), 'num'));
      tr.appendChild(td(x.content));
      tr.appendChild(td(x.author));

      var actions = td('', 'actions');
      var btnEdit = document.createElement('button');
      btnEdit.type = 'button';
      btnEdit.textContent = '수정';
      btnEdit.addEventListener('click', function () { startEdit(x); });
      actions.appendChild(btnEdit);
      actions.appendChild(document.createTextNode(' '));
      var btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'danger';
      btnDel.textContent = '삭제';
      btnDel.addEventListener('click', function () { deleteExpense(x, btnDel); });
      actions.appendChild(btnDel);
      tr.appendChild(actions);

      tbody.appendChild(tr);
    });
  }

  // ===== 변경이력 =====
  var ACTION_CLASS = { '등록': 'create', '수정': 'update', '삭제': 'delete' };

  function fmtValue(field, v) {
    if (v === undefined || v === null || v === '') return '(빈 값)';
    return field === 'amount' ? won(v) + '원' : String(v);
  }

  function summaryLine(x) {
    return x.date + ' · ' + x.dept + ' ' + x.item + ' · ' + won(x.amount) + '원 · ' + x.content + ' · ' + x.author;
  }

  /** 변경이력 한 줄의 '내용' 칸 */
  function historyCell(h) {
    var cell = document.createElement('td');
    cell.className = 'change';
    var add = function (text) {
      var div = document.createElement('div');
      div.textContent = text;
      cell.appendChild(div);
      return div;
    };

    if (h.action === '수정' && h.changes.length) {
      h.changes.forEach(function (c) {
        var div = document.createElement('div');
        div.appendChild(document.createTextNode(c.label + ': '));
        var from = document.createElement('span');
        from.className = 'from';
        from.textContent = fmtValue(c.field, c.before);
        div.appendChild(from);
        div.appendChild(document.createTextNode(' → ' + fmtValue(c.field, c.after)));
        cell.appendChild(div);
      });
    } else if (h.action === '등록' && h.after) {
      add(summaryLine(h.after));
    } else if (h.action === '삭제' && h.before) {
      add(summaryLine(h.before));
      add('상태: 정상 → 삭제');
    } else {
      add('(내용을 읽을 수 없음)');
    }
    return cell;
  }

  function renderHistory(data, id) {
    var tbody = el.historyBody;
    el.historyMeta.textContent = (id ? id + ' · ' : '전체 · ') + '총 ' + data.total + '건 중 ' + data.history.length + '건 (최신순)';
    if (!data.history.length) return emptyRow(tbody, 4, '변경이력이 없습니다.');
    tbody.innerHTML = '';

    data.history.forEach(function (h) {
      var tr = document.createElement('tr');
      tr.appendChild(td(h.at));

      var actCell = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = 'badge ' + (ACTION_CLASS[h.action] || '');
      badge.textContent = h.action;
      actCell.appendChild(badge);
      tr.appendChild(actCell);

      // 대상ID 를 누르면 그 ID 의 이력만 보기
      var idCell = document.createElement('td');
      var link = document.createElement('a');
      link.className = 'id-link';
      link.textContent = h.id;
      link.title = h.id + ' 의 이력만 보기';
      link.addEventListener('click', function () {
        el.hId.value = h.id;
        loadHistory();
      });
      idCell.appendChild(link);
      tr.appendChild(idCell);

      tr.appendChild(historyCell(h));
      tbody.appendChild(tr);
    });
  }

  function loadHistory() {
    var id = el.hId.value.trim();
    el.btnHistory.disabled = true;
    return api('getHistory', { id: id, limit: Number(el.hLimit.value) })
      .then(function (res) { renderHistory(res.data, id); })
      .catch(function (err) {
        el.historyMeta.textContent = '';
        emptyRow(el.historyBody, 4, '변경이력을 불러오지 못했습니다: ' + err.message);
      })
      .then(function () { el.btnHistory.disabled = false; });
  }

  // ===== 동작 =====
  function search() {
    loadHistory(); // 변경이력은 필터와 상관없이 따로 불러온다 (실패해도 목록에는 영향 없음)
    var f = readFilter();
    if (f.dateFrom && f.dateTo && f.dateFrom > f.dateTo) {
      showMessage('error', '시작일이 종료일보다 늦습니다.');
      return Promise.resolve();
    }

    el.btnSearch.disabled = true;
    showMessage('info', '불러오는 중…');

    return Promise.all([api('getSummary', f), api('getExpenses', f)])
      .then(function (res) {
        renderSummary(res[0].data, f);
        renderExpenses(res[1].data, f);
        clearMessage();
      })
      .catch(function (err) {
        showMessage('error', err.message);
        emptyRow(el.summaryBody, 7, '불러오지 못했습니다.');
        emptyRow(el.expenseBody, EXPENSE_COLS, '불러오지 못했습니다.');
      })
      .then(function () { el.btnSearch.disabled = false; });
  }

  // ===== 등록 =====
  function today() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function readExpenseForm() {
    return {
      date: el.eDate.value,
      dept: el.eDept.value,
      item: el.eItem.value,
      amount: el.eAmount.value === '' ? '' : Number(el.eAmount.value),
      content: el.eContent.value.trim(),
      author: el.eAuthor.value.trim()
    };
  }

  /** 화면 검증 (편의용 — 서버에서 다시 검증한다) */
  function validateExpense(x) {
    var errors = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date)) errors.push('일자를 입력하세요.');
    if (!x.dept) errors.push('부서를 선택하세요.');
    if (!x.item) errors.push('항목을 선택하세요.');
    if (x.dept && x.item && !budgets.some(function (b) { return b.dept === x.dept && b.item === x.item; })) {
      errors.push('예산에 등록되지 않은 부서·항목입니다.');
    }
    if (x.amount === '' || !isFinite(x.amount)) errors.push('금액을 숫자로 입력하세요.');
    else if (x.amount <= 0) errors.push('금액은 0보다 커야 합니다.');
    else if (Math.floor(x.amount) !== x.amount) errors.push('금액은 원 단위 정수로 입력하세요.');
    if (!x.content) errors.push('내용을 입력하세요.');
    if (!x.author) errors.push('작성자를 입력하세요.');
    return errors;
  }

  function saveExpense() {
    var x = readExpenseForm();
    var errors = validateExpense(x);
    if (errors.length) {
      showMessage('error', errors.join('\n'));
      return Promise.resolve();
    }

    var isEdit = !!editing;
    if (isEdit) {
      x.id = editing.id;
      x.baseUpdatedAt = editing.updatedAt; // 그 사이 다른 사람이 바꿨는지 서버가 확인
    }

    el.btnSave.disabled = true; // 두 번 누름 방지
    showMessage('info', isEdit ? '수정 저장 중…' : '저장 중…');

    return api(isEdit ? 'updateExpense' : 'createExpense', x)
      .then(function (res) {
        var saved = res.data.expense;
        highlightId = saved.id;
        if (isEdit) {
          stopEdit();
        } else {
          // 다음 입력 편하게: 일자·부서·작성자는 남기고 나머지만 비움
          el.eItem.value = '';
          el.eAmount.value = '';
          el.eContent.value = '';
        }
        return search().then(function () {
          var text = (isEdit ? '수정했습니다: ' : '저장했습니다: ') +
            saved.id + ' · ' + saved.dept + ' ' + saved.item + ' ' + won(saved.amount) + '원';
          if (res.warnings.length) showMessage('warn', text + '\n⚠️ ' + res.warnings.join('\n⚠️ '));
          else showMessage('ok', text);
        });
      })
      .catch(function (err) {
        showMessage('error', (isEdit ? '수정하지 못했습니다.\n' : '저장하지 못했습니다.\n') + err.message);
      })
      .then(function () { el.btnSave.disabled = false; });
  }

  // ===== 수정 =====
  /** 목록의 [수정] → 폼을 수정 모드로 바꾸고 값을 채운다 */
  function startEdit(x) {
    editing = { id: x.id, updatedAt: x.updatedAt };
    el.eDate.value = x.date;
    el.eDept.value = x.dept;
    el.eItem.value = x.item;
    el.eAmount.value = x.amount;
    el.eContent.value = x.content;
    el.eAuthor.value = x.author;

    el.formTitle.textContent = '지출 수정 (' + x.id + ')';
    el.btnSave.textContent = '수정 저장';
    el.btnCancel.hidden = false;
    el.formSection.classList.add('editing');
    markEditingRow();
    clearMessage();
    el.formSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.eAmount.focus({ preventScroll: true });
  }

  /** 등록 모드로 되돌리기 */
  function stopEdit() {
    editing = null;
    el.formTitle.textContent = '지출 등록';
    el.btnSave.textContent = '저장';
    el.btnCancel.hidden = true;
    el.formSection.classList.remove('editing');
    el.eDate.value = today();
    el.eItem.value = '';
    el.eAmount.value = '';
    el.eContent.value = '';
    markEditingRow();
  }

  // ===== 삭제 =====
  function deleteExpense(x, button) {
    var ok = window.confirm(
      '이 지출을 삭제할까요?\n\n' +
      x.id + ' · ' + x.date + ' · ' + x.dept + ' ' + x.item + ' · ' + won(x.amount) + '원\n' + x.content +
      '\n\n(시트에서 행이 지워지지는 않고 상태만 \'삭제\'로 바뀝니다)'
    );
    if (!ok) return Promise.resolve();

    button.disabled = true;
    showMessage('info', '삭제 중…');

    return api('deleteExpense', { id: x.id, baseUpdatedAt: x.updatedAt })
      .then(function (res) {
        var d = res.data.expense;
        if (editing && editing.id === d.id) stopEdit();
        if (highlightId === d.id) highlightId = '';
        return search().then(function () {
          showMessage('ok', '삭제했습니다: ' + d.id + ' · ' + d.dept + ' ' + d.item + ' ' + won(d.amount) + '원' +
            '\n(시트에는 상태 \'삭제\'로 남아 있으며 집행률 계산에서 빠집니다)');
        });
      })
      .catch(function (err) {
        button.disabled = false;
        showMessage('error', '삭제하지 못했습니다.\n' + err.message);
      });
  }

  function markEditingRow() {
    Array.prototype.forEach.call(el.expenseBody.rows, function (tr) {
      var isTarget = editing && tr.cells[0] && tr.cells[0].textContent === editing.id;
      tr.classList.toggle('editing', !!isTarget);
    });
  }

  function init() {
    el.form.addEventListener('submit', function (e) {
      e.preventDefault();
      search();
    });
    el.eForm.addEventListener('submit', function (e) {
      e.preventDefault();
      saveExpense();
    });
    el.eDate.value = today();
    el.hForm.addEventListener('submit', function (e) {
      e.preventDefault();
      loadHistory();
    });
    el.btnCancel.addEventListener('click', function () {
      stopEdit();
      clearMessage();
    });
    el.btnReset.addEventListener('click', function () {
      el.form.reset();
      search();
    });

    showMessage('info', '불러오는 중…');
    api('getBudgets')
      .then(function (res) {
        budgets = res.data.budgets;
        fillSelect(el.dept, res.data.depts);
        fillSelect(el.item, res.data.items);
        fillSelect(el.eDept, res.data.depts);
        fillSelect(el.eItem, res.data.items);
        return search();
      })
      .catch(function (err) {
        showMessage('error', err.message);
        emptyRow(el.summaryBody, 7, '불러오지 못했습니다.');
        emptyRow(el.expenseBody, EXPENSE_COLS, '불러오지 못했습니다.');
      });
  }

  init();
})();
