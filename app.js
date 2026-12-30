'use strict';
const NAMES = {
  log: '소방안전관리자 업무 수행 기록표',
  air: '공기호흡기 / 에어라인 마스크 점검 대장',
  pump: '소방펌프 점검일지',
  indoor: '옥내소화전 점검일지',
  outdoor: '옥외소화전 점검일지',
  foam: '폼 소화설비 점검일지'
};
const QUARTERLY = ['outdoor', 'foam'];
const app = document.getElementById('app');
let token = localStorage.getItem('fire_token') || '';
let records = [], now = {}, doc = null;      // doc = {type, period, version, data}
let dirty = false, saving = null, timer = 0;
const cache = new Map();                     // 그림·사진

/* ───── 공통 ───── */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(c => c != null && c !== false));
  return el;
}

async function api(action, args) {
  let r;
  try {
    const res = await fetch(window.API_URL, {
      method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, action, args: args || {} })
    });
    r = await res.json();
  } catch (e) {
    throw Object.assign(new Error('통신 오류입니다. 인터넷 연결을 확인하세요.'), { status: 0 });
  }
  if (r.ok) return r.data;
  if (r.status === 401) { setToken(''); renderLogin('로그인이 필요합니다.'); }
  throw Object.assign(new Error(r.error), { status: r.status });
}
function setToken(t) { token = t; t ? localStorage.setItem('fire_token', t) : localStorage.removeItem('fire_token'); }
const setStatus = s => { const el = document.getElementById('status'); if (el) el.textContent = s; };
const label = (type, p) => QUARTERLY.includes(type) ? p.replace(/(\d+)-Q(\d)/, '$1년 $2분기') : p.replace(/(\d+)-(\d+)/, (m, y, mm) => `${y}년 ${+mm}월`);

/* ───── 로그인 ───── */
function renderLogin(msg, setup) {
  doc = null;
  const id = h('input', { placeholder: '아이디', autocomplete: 'username' });
  const pw = h('input', { placeholder: setup ? '비밀번호 (8자 이상)' : '비밀번호', type: 'password', autocomplete: setup ? 'new-password' : 'current-password' });
  const pw2 = setup && h('input', { placeholder: '비밀번호 한 번 더', type: 'password', autocomplete: 'new-password' });
  const code = setup && h('input', { placeholder: '설치 코드 (Apps Script 실행 로그)' });
  const err = h('div', { class: 'err' }, msg || '');
  const form = h('form', {
    class: 'box', onsubmit: async e => {
      e.preventDefault();
      if (setup && pw.value !== pw2.value) return void (err.textContent = '비밀번호가 서로 다릅니다.');
      err.textContent = '확인 중…';
      try {
        const r = await api(setup ? 'setup' : 'login', { id: id.value, password: pw.value, code: code ? code.value : '' });
        setToken(r.token);
        location.hash = '';
        await renderHome();
      } catch (x) { err.textContent = x.message; }
    }
  }, h('h2', {}, setup ? '처음 설정' : '소방업무 로그인'), code, id, pw, pw2, err, h('button', { class: 'btn main' }, setup ? '만들기' : '로그인'));
  app.replaceChildren(form);
}

async function changePassword() {
  const old = h('input', { type: 'password', placeholder: '현재 비밀번호' });
  const pw = h('input', { type: 'password', placeholder: '새 비밀번호 (8자 이상)' });
  const err = h('div', { class: 'err' });
  app.replaceChildren(h('form', {
    class: 'box', onsubmit: async e => {
      e.preventDefault();
      try { setToken((await api('changePassword', { old: old.value, password: pw.value })).token); alert('바꿨습니다.'); renderHome(); }
      catch (x) { err.textContent = x.message; }
    }
  }, h('h2', {}, '비밀번호 변경'), old, pw, err, h('button', { class: 'btn main' }, '변경'), h('button', { class: 'btn', type: 'button', onclick: renderHome }, '취소')));
}

/* ───── 첫 화면 ───── */
async function renderHome() {
  doc = null;
  app.replaceChildren(h('div', { class: 'box' }, '불러오는 중…'));
  try { ({ records, now } = await api('home')); }
  catch (x) { if (x.status !== 401) app.replaceChildren(h('div', { class: 'box' }, x.message, h('button', { class: 'btn', onclick: renderHome }, '다시 시도'))); return; }

  const cards = Object.keys(NAMES).map(type => {
    const q = QUARTERLY.includes(type);
    const cur = q ? now.quarter : now.month;
    const list = records.filter(r => r.type === type).map(r => r.period).sort().reverse();
    const sel = h('select', { class: 'btn', onchange: e => { if (e.target.value) open(type, e.target.value); } },
      h('option', { value: '' }, `모아보기 (${list.length})`), list.map(p => h('option', { value: p }, label(type, p))));
    const pick = q
      ? h('input', { class: 'btn', placeholder: '예: 2026-Q3', size: 9 })
      : h('input', { class: 'btn', type: 'month' });
    return h('div', { class: 'card' },
      h('h2', {}, NAMES[type]),
      h('div', { class: 'row' },
        h('button', { class: 'btn main', onclick: () => open(type, cur) }, `${label(type, cur)} 작성`), sel,
        h('details', {}, h('summary', {}, '다른 기간 만들기'), h('div', { class: 'row' }, pick, h('button', {
          class: 'btn', onclick: async () => {
            const p = pick.value.trim().toUpperCase();
            if (!p) return;
            try { await api('create', { type, period: p }); open(type, p); } catch (x) { alert(x.message); }
          }
        }, '만들기')))));
  });

  app.replaceChildren(
    h('header', {}, h('h1', {}, '소방업무'),
      h('button', { class: 'btn small', onclick: changePassword }, '비밀번호 변경'),
      h('button', { class: 'btn small', onclick: async () => { try { await api('logout'); } catch (e) { /* 이미 만료 */ } setToken(''); renderLogin(); } }, '로그아웃')),
    h('div', { class: 'home' }, cards));
}

/* ───── 점검표 열기 · 저장 ───── */
async function open(type, period) {
  app.replaceChildren(h('div', { class: 'box' }, '불러오는 중…'));
  try { doc = await api('get', { type, period }); }
  catch (x) { alert(x.message); return renderHome(); }
  dirty = false;
  location.hash = `${type}/${period}`;
  renderDoc();
}

function changed() {
  dirty = true;
  setStatus('저장 대기…');
  clearTimeout(timer);
  timer = setTimeout(save, 1200);
}

async function save() {
  clearTimeout(timer);
  if (saving) await saving;
  if (!dirty || !doc) return true;
  dirty = false;
  setStatus('저장 중…');
  const d = doc;
  saving = (async () => {
    try {
      d.version = (await api('save', d)).version;
      setStatus(dirty ? '저장 대기…' : '저장됨 ✓');
      return true;
    } catch (x) {
      if (x.status === 409) { alert(x.message); dirty = false; await open(d.type, d.period); return false; }
      dirty = true;
      setStatus('저장 실패 — 다시 시도합니다');
      timer = setTimeout(save, 5000);
      return false;
    }
  })();
  const ok = await saving;
  saving = null;
  return ok;
}
addEventListener('beforeunload', e => { if (dirty || saving) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

function renderDoc() {
  const y = scrollY;
  const d = doc.data;
  app.replaceChildren(
    h('header', {},
      h('button', { class: 'btn', onclick: async () => { if (await save()) { location.hash = ''; renderHome(); } } }, '← 목록'),
      h('h1', {}, `${label(doc.type, doc.period)} · ${NAMES[doc.type]}`),
      h('span', { id: 'status' }, ''),
      h('button', { class: 'btn', onclick: fillAll }, '전체 양호'),
      h('button', { class: 'btn main', onclick: () => print_() }, '인쇄'),
      h('button', { class: 'btn main', onclick: () => savePdf() }, 'PDF 저장'),
      h('button', {
        class: 'btn small', onclick: async () => {
          if (!confirm(`${label(doc.type, doc.period)} 양식을 삭제할까요?`)) return;
          try { await api('remove', doc); dirty = false; location.hash = ''; renderHome(); } catch (x) { alert(x.message); }
        }
      }, '삭제'),
      // 개인 메모: 머리줄 안에 두어 아래로 내려도 계속 보임. 머리줄은 인쇄되지 않음 (다음 달·분기에도 이어짐)
      h('div', { class: 'memo' }, h('span', {}, '📝'), T(d, 'memo', { rows: 2, placeholder: '내 메모 (인쇄되지 않음)' }))),
    // 공기호흡기 대장과 폼 소화설비는 A4 가로로 인쇄
    ['air', 'foam'].includes(doc.type) ? h('style', {}, '@media print { @page { size: A4 landscape; margin: 7mm; } }') : '',
    h('div', { class: 'paperwrap' }, FORMS[doc.type](d)));
  scrollTo(0, y);
}

async function print_(paper) {
  await save();
  await Promise.all([...document.images].map(i => i.decode().catch(() => { })));
  await Promise.all([...cache.values()]);
  if (paper) { document.body.classList.add('one'); paper.classList.add('printme'); }
  print();
  if (paper) { document.body.classList.remove('one'); paper.classList.remove('printme'); }
}

// 길게 적어 넘치면 인쇄할 때만 줄여서 한 장에 맞춘다 (A4 인쇄 영역 높이 약 1060px)
addEventListener('beforeprint', () => document.querySelectorAll('.logform').forEach(p => {
  p.style.zoom = '';
  const height = [...p.children].reduce((sum, c) => sum + c.offsetHeight, 0) + 20;
  if (height > 1060) p.style.zoom = 1060 / height;
}));
// 가로 종이(인쇄 영역 높이 약 730px)도 조금 넘치면 줄여서 한 장에. 사진이 많으면 다음 장으로 넘긴다
addEventListener('beforeprint', () => document.querySelectorAll('.paper.land').forEach(p => {
  p.style.zoom = '';
  p.style.minHeight = '0';
  const height = p.lastElementChild.getBoundingClientRect().bottom - p.firstElementChild.getBoundingClientRect().top;
  if (height > 730 && height < 730 * 1.35) p.style.zoom = 730 / height;
  p.style.minHeight = '';
}));
addEventListener('afterprint', () => document.querySelectorAll('.logform, .land').forEach(p => { p.style.zoom = ''; }));

/* ───── 입력 부품 ───── */
// 글자 칸
function T(obj, key, attrs) {
  return h('textarea', { class: 'f', rows: 1, value: obj[key] ?? '', oninput: e => { obj[key] = e.target.value; changed(); }, ...attrs });
}
// 누를 때마다 바뀌는 칸
function M(obj, key, options) {
  const bad = v => ['불량', 'X', '×', '△'].includes(v);
  const b = h('button', { class: 'mark' + (bad(obj[key]) ? ' bad' : ''), type: 'button' }, obj[key] || '');
  b.onclick = () => {
    const next = options[(options.indexOf(obj[key]) + 1) % options.length];
    obj[key] = next;
    b.textContent = next;
    b.className = 'mark' + (bad(next) ? ' bad' : '');
    changed();
  };
  return b;
}
// [✓] 선택
function C(obj, key, value, text) {
  return h('button', { class: 'check', type: 'button', onclick: () => { obj[key] = obj[key] === value ? '' : value; changed(); renderDoc(); } },
    `[${obj[key] === value ? '✓' : '\u00a0\u00a0'}] ${text || value}`);
}
const tr = (...c) => h('tr', {}, ...c);
const td = (...c) => h('td', {}, ...c);
const th = (...c) => h('th', {}, ...c);
const span = (el, cols, rows) => { if (cols) el.colSpan = cols; if (rows) el.rowSpan = rows; return el; };
const cols = widths => h('colgroup', {}, widths.map(w => h('col', { style: `width:${w}%` })));
const table = (widths, rows, cls) => h('table', { class: cls || '' }, cols(widths), h('tbody', {}, rows));
const paper = (...c) => h('div', { class: 'paper' }, ...c);
const approve = () => h('table', { class: 'approve' }, h('tbody', {}, tr(th('입 안'), th('심 사'), th('결 정')), tr(td(), td(), td())));
const title = text => h('div', { class: 'topline' }, h('h2', { class: 'title' }, text), approve());
const rowButtons = (list, make) => h('div', { class: 'noprint', style: 'margin-top:4px' },
  h('button', { class: 'btn small', onclick: () => { list.push(make()); changed(); renderDoc(); } }, '+ 줄 추가'), ' ',
  h('button', { class: 'btn small', onclick: () => { if (list.length && confirm('마지막 줄을 지울까요?')) { list.pop(); changed(); renderDoc(); } } }, '− 마지막 줄 삭제'));

/* ───── 그림 · 사진 ───── */
function lazyImg(key, action, args, attrs) {
  const img = h('img', { alt: '', ...attrs });
  if (!cache.has(key)) cache.set(key, api(action, args).then(r => r.url).catch(() => { cache.delete(key); return ''; }));
  cache.get(key).then(url => { if (url) img.src = url; });
  return img;
}
const asset = (name, attrs) => lazyImg('asset:' + name, 'asset', { name }, attrs);
const photoImg = (id, attrs) => lazyImg('photo:' + id, 'photoGet', { id }, attrs);

async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

function addPhoto(text, done, many) {
  const upload = async e => {
    const files = [...e.target.files], target = doc;
    try {
      for (let i = 0; i < files.length; i++) {
        setStatus(`사진 올리는 중 ${i + 1}/${files.length}…`);
        const url = await shrink(files[i]);
        const { id } = await api('photoAdd', { data: url.split(',')[1] });
        if (doc !== target) return;
        cache.set('photo:' + id, Promise.resolve(url));
        done(id);
        changed();
      }
    } catch (x) { alert('사진을 올리지 못했습니다. ' + x.message); }
    if (doc === target) { await save(); renderDoc(); }
  };
  const button = (name, attrs) => h('label', { class: 'addphoto' }, name,
    h('input', { type: 'file', hidden: true, onchange: upload, ...attrs }));
  // 안드로이드는 image/* 만 주면 갤러리 앱 대신 기본 사진 선택창이 떠서, 다른 형식을 함께 적어 앱 선택창을 띄운다.
  const gallery = /Android/i.test(navigator.userAgent) ? 'image/*,application/octet-stream' : 'image/*';
  return h('div', { class: 'addrow noprint' }, text && h('div', {}, text),
    button('📷 촬영', { accept: 'image/*', capture: 'environment' }),
    button('🖼 갤러리', { accept: gallery, multiple: many }));
}

function delButton(remove, id) {
  return h('button', {
    class: 'del', title: '사진 삭제', onclick: async () => {
      if (!confirm('사진을 삭제할까요?')) return;
      remove();
      changed();
      renderDoc();
      if (await save()) api('photoDelete', { id }).catch(() => { });
    }
  }, '✕');
}

function gallery(d) {
  return [
    h('div', { class: 'section' + (d.photos.length ? '' : ' noprint') }, '점검 사진'),
    h('div', { class: 'photos' + (d.photos.length ? '' : ' noprint') }, d.photos.map((p, i) => h('div', { class: 'photo' },
      photoImg(p.id), T(p, 'caption', { placeholder: '' }), delButton(() => d.photos.splice(i, 1), p.id)))),
    addPhoto('', id => d.photos.push({ id, caption: '' }), true)
  ];
}

/* ───── 전체 양호 (빈 칸만 채움) ───── */
function fillAll() {
  const d = doc.data, put = (o, k, v) => { if (o[k] === '') o[k] = v; };
  if (!confirm('비어 있는 점검 칸을 모두 "양호"로 채울까요?\n(이미 입력한 칸은 그대로입니다. 실제 점검한 뒤에 눌러 주세요)')) return;
  if (doc.type === 'log') d.items.forEach(i => put(i, 'result', '양호'));
  if (doc.type === 'air') d.packs.concat(d.lines).forEach(r => r.checks.forEach((v, i) => put(r.checks, i, '양호')));
  if (doc.type === 'pump') d.rows.forEach(r => { if (r.kind === 'ok') r.v.forEach((v, i) => put(r.v, i, '양호')); });
  if (doc.type === 'indoor') d.rows.forEach(r => [0, 1, 3, 4, 5, 6, 8].forEach(i => put(r.v, i, 'O')));
  if (doc.type === 'outdoor') d.sheets.forEach(s => s.forEach(r => {
    put(r.v, 0, '양호'); put(r.v, 1, '양호');
    [4, 6, 8].forEach(i => put(r.v, i, '양호'));
  }));
  if (doc.type === 'foam') d.tanks.forEach(t => t.checks.forEach(c => {
    if (c.na) return;
    put(c, 'mark', '○');
    if (c.name !== '원액저장량 적정여부' && c.name !== '보온(동결우려)상태') put(c, 'result', c.name === 'TANK 본체' ? '이상무' : '양호');
  }));
  changed();
  renderDoc();
}

/* ───── 서식 ───── */
const OK = ['', '양호', '불량'], OX = ['', 'O', 'X'], FOAM = ['', '○', '△', '×', '／'];

const FORMS = {
  log(d) {
    // 법정 서식([별지 제12호서식]) 그대로: 칸 비율·높이를 원본 A4 한 장에 맞춘다
    const head = table([18.5, 14.4, 15.7, 7.2, 12.1, 14.7, 17.4], [
      tr(th('수행일자'), span(td(T(d, 'date', { placeholder: '’26. 12. 1.' })), 3), th('수행자'),
        span(td(h('div', { class: 'sign' }, T(d, 'performer'), h('span', {}, '(서명)'))), 2)),
      tr(span(th('소방안전', h('br'), '관리대상물'), 0, 4), th('상호'), span(td(T(d, 'company')), 2), th('등급'),
        span(td(h('div', { class: 'spread' }, ['특급', '1급', '2급', '3급'].map(g => C(d, 'grade', g)))), 2)),
      tr(th('소재지'), span(td(T(d, 'address')), 5)),
      tr(th('지하층'), th('지상층'), span(th('연면적(㎡)'), 2), th('바닥면적(㎡)'), th('동수')),
      tr(td(T(d, 'basement')), td(T(d, 'floors')), span(td(T(d, 'area')), 2), td(T(d, 'floorArea')), td(T(d, 'buildings')))
    ], 'head');
    const heights = [108, 108, 162, 108];
    const items = table([18.5, 55.3, 12.6, 13.6], [
      tr(th('항 목'), th('확인내용'), th('확인결과'), th('조치사항')),
      d.items.map((i, n) => h('tr', { style: `height:${heights[n] || 108}px` }, th(T(i, 'name')), h('td', { class: 'left' }, T(i, 'text')),
        td(C(i, 'result', '양호'), h('div', { style: 'height:6px' }), C(i, 'result', '불량')), td(T(i, 'action'))))
    ], 'items');
    const report = table([18.5, 17.7, 37.6, 26.2], [
      tr(span(th('불량사항', h('br'), '개선보고'), 0, 3), th('보고일시'), th('보고방법'), th('보고받은 사람')),
      tr(td(T(d, 'reportDate')), td(h('div', { class: 'spread' }, ['대면', '서면', '정보통신'].map(v => C(d, 'method', v)))), td(T(d, 'receiver'))),
      tr(th('조치방법'), span(td(h('div', { class: 'spread' }, ['이전', '제거', '수리·교체', '기타'].map(v => C(d, 'fix', v)))), 2))
    ], 'report');
    const shot = (f, key) => h('td', { class: 'cell' },
      f[key] ? [photoImg(f[key], { class: 'thumb' }), delButton(() => { f[key] = ''; }, f[key])]
        : addPhoto(key === 'before' ? '개선 전' : '개선 후', id => { f[key] = id; }));
    return [
      h('div', { class: 'paper logform' },
        h('div', { class: 'lawref' }, '■ 화재의 예방 및 안전관리에 관한 법률 시행규칙 [별지 제12호서식]'),
        title('소방안전관리자 업무 수행 기록표'),
        h('div', { class: 'guide' }, '※ [  ]에는 해당되는 곳에 √표를 합니다.'),
        head, items, report,
        h('div', { class: 'howto' }, h('div', {}, '※ 작성요령'),
          ['1. 소방안전관리대상물의 소방안전관리자는 소방안전관리업무를 수행한 날을 포함하여 월 1회 이상 작성',
            '2. 당해연도 소방계획서 및 소방시설등(최초점검, 작동점검, 종합점검) 점검표에 따른 점검항목을 참고하여 작성',
            '3. 소방안전관리대상물의 특성에 따라 기타사항에 추가항목을 작성',
            '4. 경보설비의 수신기, 소화설비의 제어반 및 가압송수장치(펌프 등)를 중점적으로 확인하여 작성'].map(t => h('p', {}, t))),
        h('div', { class: 'papersize' }, '210mm×297mm[백상지(80g/㎡) 또는 중질지(80g/㎡)]')),
      h('div', { class: 'paper' + (d.fixes.length ? '' : ' noprint') },
        h('div', { class: 'section' }, '현장 조치 내용'),
        table([33, 33, 17, 17], [
          tr(th('개선 전'), th('개선 후'), th('완료일(예정일)'), th('비고')),
          d.fixes.map(f => h('tr', { style: 'height:150px' }, shot(f, 'before'), shot(f, 'after'), td(T(f, 'date')), td(T(f, 'note'))))
        ]),
        rowButtons(d.fixes, () => ({ before: '', after: '', date: '', note: '' })))
    ];
  },

  air(d) {
    const month = +doc.period.slice(5);
    const headRow = last => [
      h('tr', { class: 'pink' }, ['분류', '구분', '제조사', '사용\n시간', '용기\n재질', '용기 No.', '용기\n제조일', '정기\n검사', '충전\n일자', '폐기\n일자', '용기\n압력\n(bar)'].map(t => span(h('th', { style: 'white-space:pre-line' }, t), 0, 2)),
        span(th('면체부분'), 4), span(th('고압용기 부분'), 3)),
      h('tr', { class: 'pink' }, ['양압 조정기', '대기 호흡장치', '머리 조절끈', '안면 렌즈', '용기 밸브', last, '청결 상태'].map(t => th(t)))
    ];
    const body = (kind, list) => list.map((r, i) => tr(
      i === 0 && span(th(kind), 0, list.length),
      td(T(r, 'group')), ['maker', 'time', 'material', 'no', 'made', 'insp', 'charged', 'dispose', 'pressure'].map(k => td(T(r, k))),
      r.checks.map((v, n) => td(M(r.checks, n, OK)))));
    const widths = [5, 6.5, 5, 4.5, 4.5, 13, 6.5, 6.5, 6, 6.5, 5, 4.4, 4.4, 4.4, 4.4, 4.4, 5, 4.5];
    return [
      paper(
        approve(),
        h('h2', { class: 'title', style: 'margin:20px 0 24px' }, `‘${doc.period.slice(2, 4)}년 공기호흡기/에어라인 마스크점검 대장`),
        h('div', { style: 'text-align:right;margin-bottom:24px;width:220px;margin-left:auto' }, T(d, 'team'), T(d, 'date', { placeholder: '2026.12.00(목)' })),
        asset('diagram', { style: 'display:block;width:82%;margin:0 auto' })),
      paper(
        h('div', { class: 'topline', style: 'border:1px solid #000;padding:8px' }, h('b', { style: 'font-size:17px' }, `■ 공기호흡기/에어라인마스크 월간 점검 결과(${month}월)`), asset('logo', { style: 'height:42px' })),
        h('div', { class: 'section' }, '1. 개요'),
        table([15, 35, 15, 35], [tr(th('점검 일시'), td(T(d, 'date')), th('점검 인원'), td(T(d, 'inspector')))]),
        h('div', { class: 'section' }, '2. 점검 Check List'),
        table(widths, [headRow('등지게 멜빵'), body('공기 호흡기', d.packs), headRow('호스 (10/50m)'), body('Air Line Mask', d.lines)], 'compact')),
      paper(
        h('div', { class: 'section' }, '3. 점검 결과'),
        table([100], [h('tr', { style: 'height:200px' }, h('td', { class: 'left', style: 'vertical-align:top' }, T(d, 'summary', { placeholder: '1. ' })))]),
        h('div', { class: 'section' + (d.photos.length ? '' : ' noprint') }, '4. 점검 사진'),
        gallery(d).slice(1))
    ].map(p => (p.classList.add('land'), p));
  },

  pump(d) {
    return [paper(
      title('소방펌프 점검일지'),
      table([29, 14.2, 14.2, 14.2, 14.2, 14.2], [
        tr(th('점검연월일'), span(td(T(d, 'date')), 2), th('점검자'), span(td(T(d, 'inspector')), 2)),
        tr(th('점검항목'), d.pumps.map((p, i) => th(T(d.pumps, i)))),
        d.rows.map(r => h('tr', { style: 'height:38px' }, h('td', { class: 'left' }, T(r, 'name')),
          r.v.map((v, i) => td(r.kind === 'ok' && v !== '-' ? M(r.v, i, OK) : T(r.v, i))))),
        h('tr', { style: 'height:70px' }, th('기타 점검사항'), span(td(T(d, 'etc')), 5)),
        h('tr', { style: 'height:70px' }, th('문제점 및 종합의견'), span(td(T(d, 'opinion')), 5))
      ]),
      gallery(d))];
  },

  indoor(d) {
    let group = '';
    const body = [];
    d.rows.forEach(r => {
      if (r.group !== group) {
        group = r.group;
        body.push(tr(td(), h('td', { style: 'color:#d50000;font-weight:700' }, group), span(td(), 10)));
      }
      body.push(tr(td(String(d.rows.indexOf(r) + 1)), td(T(r, 'loc')),
        r.v.map((v, i) => td(i === 2 || i === 7 ? T(r.v, i) : M(r.v, i, OX))), td(T(r, 'note'))));
    });
    return [paper(
      title('옥 내 소 화 전 설 비 점 검 일 지'),
      table([9, 61, 8, 22], [tr(span(th('지역명'), 0, 2), span(td(T(d, 'area')), 0, 2), th('점검자'), td(T(d, 'inspector'))), tr(th('점검일자'), td(T(d, 'date')))]),
      h('div', { class: 'section' }, '1. 점검내역'),
      table([5, 23, 7, 8, 6, 6, 6, 6, 6, 6, 6, 15], [
        h('tr', { class: 'tint' }, ['NO', '위치', '소화전 함상태', '호스중간 연결 금속구'].map(t => span(th(t), 0, 2)), span(th('호스(40A)'), 3), span(th('앵글V/V'), 2), span(th('노즐(40A)'), 2), span(th('비고'), 0, 2)),
        h('tr', { class: 'tint' }, ['수량', '외관', '상태', '외관', '상태', '수량', '상태'].map(t => th(t))),
        body
      ], 'compact'),
      !d.photos.length && !doc.showPhotos && h('div', { class: 'noprint', style: 'margin-top:12px;text-align:center' },
        h('button', { class: 'btn', onclick: () => { doc.showPhotos = true; renderDoc(); } }, '+ 점검 사진 넣기'))),
      // 사진은 필요할 때만 다음 장에 (사진이 없으면 인쇄에서 빠짐)
      (d.photos.length || doc.showPhotos) && h('div', { class: 'paper' + (d.photos.length ? '' : ' noprint') }, gallery(d))];
  },

  outdoor(d) {
    // 예전에 O/X 로 적은 값(Sheet-2·3)은 양호/불량으로 바꿔 보여 줌
    d.sheets.forEach(s => s.forEach(r => [0, 1].forEach(i => { r.v[i] = { O: '양호', X: '불량' }[r.v[i]] || r.v[i]; })));
    const sheets = d.sheets.map((list, n) => paper(
      n === 0 && approve(),
      h('h2', { class: 'title' }, `옥외소화전 점검 Sheet-${n + 1}`),
      table([4, 8, 24, 6, 6, 5, 5, 5, 5, 5, 5, 6, 16], [
        tr(span(th('점검주기'), 2), span(td(T(d, 'cycle')), 6), span(th('점검일자'), 2), span(td(T(d, 'date')), 3)),
        tr(span(th('점검방법'), 2), span(td(T(d, 'method')), 6), span(th('점검자'), 2), span(td(T(d, 'inspector')), 3)),
        tr(['No.', '소화전 No.', 'Location'].map(t => span(th(t), 0, 3)), span(th(n ? '소화전 상태' : '소화전'), 0, 2), span(th(n ? '소화전 함상태' : '호스 격납함'), 0, 2),
          span(th('소방호스'), 3), span(th('소방렌치'), 2), span(th('소방노즐'), 2), span(th('비 고'), 0, 3)),
        tr((n ? ['40A', '65A'] : ['65A', '40A']).concat(['상태', '수량', '상태', '노즐', '상태']).map(t => th(t))),
        tr(span(th('외관상태'), 2), span(th('보유기준'), 7)),
        list.map(r => tr(td(T(r, 'no')), td(T(r, 'id')), td(T(r, 'loc')),
          r.v.map((v, i) => td([0, 1].includes(i) ? M(r.v, i, OK) : [4, 6, 8].includes(i) ? M(r.v, i, OK) : T(r.v, i))),
          td(T(r, 'note'))))
      ], 'compact'),
      rowButtons(list, () => ({ no: '', id: '', loc: '', v: ['', '', '3', '-', '', '2', '', '1', ''], note: '' })),
      n === d.sheets.length - 1 && [table([25, 75], [h('tr', { style: 'height:110px' }, th('특이사항'), h('td', { class: 'left' }, T(d, 'special')))]), gallery(d)]));
    return sheets;
  },

  foam(d) {
    const sum = (kind, spare) => d.list.filter(r => r.kind === kind && r.area.includes('여유분') === spare)
      .reduce((a, r) => a + (parseFloat(String(r.capacity).replace(/,/g, '')) || 0), 0).toLocaleString();
    const printOne = () => h('button', { class: 'btn small pagebtn noprint', onclick: e => print_(e.target.closest('.paper')) }, '이 장만 인쇄');
    return [
      paper(
        printOne(),
        title('폼소화설비 탱크 전체 현황 LIST'),
        table([7, 38, 18, 12, 12, 13], [
          h('tr', { class: 'tint' }, ['구분', '지역명', '폼 종류', '용량(L)', '설치일', '기타'].map(t => th(t))),
          d.list.map((r, i) => tr(td(String(i + 1)), h('td', { class: 'left' }, T(r, 'area')), td(T(r, 'kind')), td(T(r, 'capacity')), td(T(r, 'installed')), td(T(r, 'note')))),
          tr(span(th('공정 폼탱크 설치된 폼 용량'), 2), span(td(`${sum('수성막포', false)}L(수성막포) + ${sum('알콜포', false)}L(알콜포)`), 4)),
          tr(span(th('보유분 폼(소방차 및 차고)'), 2), span(td(`${sum('수성막포', true)}L(수성막포) + ${sum('알콜포', true)}L(알콜포)`), 4))
        ]),
        rowButtons(d.list, () => ({ area: '', kind: '', capacity: '', installed: '', note: '' }))),
      paper(printOne(), asset('map', { style: 'display:block;max-width:100%;max-height:690px;margin:0 auto' })),
      d.tanks.map((t, n) => {
        const body = [];
        const groups = [...new Set(t.checks.map(c => c.group))];
        groups.forEach((g, gi) => t.checks.filter(c => c.group === g).forEach((c, i, all) => body.push(h('tr', { style: 'height:21px' },
          i === 0 && span(td(String(gi + 1)), 0, all.length), i === 0 && span(h('td', { style: 'white-space:pre-line' }, g), 0, all.length),
          h('td', { class: 'left' }, c.name), td(M(c, 'mark', FOAM)), td(T(c, 'result')), td(T(c, 'note'))))));
        const spec = (a, ak, b, bk) => tr(th(a), td(T(t, ak)), th(b), td(T(t, bk)));
        return paper(
          printOne(),
          h('h2', { class: 'title' }, `F O A M  소 화 설 비 (${n + 1})`),
          table([12, 48, 14, 26], [tr(th('지역명'), td(T(t, 'area')), th('점검일자'), td(T(d, 'date', { oninput: e => { d.date = e.target.value; document.querySelectorAll('.fdate').forEach(x => { if (x !== e.target) x.value = d.date; }); changed(); }, class: 'f fdate' })))]),
          h('div', { class: 'section' }, '1. 항 목 : FOAM LIQUID TANK'),
          h('div', { class: 'section' }, '2. 제 원'),
          table([20, 30, 20, 30], [spec('형 식', 'form', '제 조 사', 'maker'), spec('약 제 명', 'agent', '제 조 일', 'made'), spec('저 장 용 량', 'capacity', '제 조 번 호', 'serial')]),
          h('div', { class: 'section' }, '3. 점검내역  (○ : 양호   △ : 정비   × : 불량)'),
          table([5, 17, 28, 8, 24, 18], [tr(th('NO'), span(th('점 검 항 목'), 2), span(th('점 검 결 과'), 2), th('비 고')), body]));
      }),
      h('div', { class: 'paper' + (d.photos.length ? '' : ' noprint') }, gallery(d))
    ].flat().map(p => (p.classList.add('land'), p));
  }
};

/* ───── 시작 ───── */
(async function start() {
  try {
    const s = await api('status');
    if (s.setupRequired) return renderLogin('', true);
    if (!s.loggedIn) return renderLogin();
    const [type, period] = location.hash.slice(1).split('/');
    if (NAMES[type] && period) return open(type, period);
    renderHome();
  } catch (x) {
    app.replaceChildren(h('div', { class: 'box' }, x.message, h('button', { class: 'btn', onclick: start }, '다시 시도')));
  }
})();
