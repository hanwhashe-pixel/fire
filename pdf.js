'use strict';
/* 점검일지를 PDF 파일로 내려받기. 화면의 종이를 그대로 그림으로 떠서 A4 쪽에 담는다(외부 프로그램 없음). */
const PDF_W = 794, PDF_H = 1123;             // A4 (화면 96dpi 기준)

// 화면의 종이 한 장을 내려받을 모양으로 복사: 버튼 등은 빼고 입력한 글은 그대로
function pdfCopy(paper) {
  const copy = paper.cloneNode(true);
  const values = [...paper.querySelectorAll('textarea')].map(t => t.value);
  copy.querySelectorAll('textarea').forEach((t, i) => { t.textContent = values[i]; t.removeAttribute('placeholder'); });
  copy.querySelectorAll('.noprint, .addrow, .del').forEach(el => el.remove());
  return copy;
}

// 긴 종이를 나눌 위치: 표의 줄이나 사진이 잘리지 않는 곳
function pdfCuts(el, height, H) {
  // 법정 서식(업무 수행 기록표)은 언제나 한 장, 그 밖에는 조금 넘치는 정도면 줄여서 한 쪽에
  if (el.classList.contains('logform') || height <= H * (el.classList.contains('land') ? 1.25 : 1.12)) return [0, height];
  const top = el.getBoundingClientRect().top;
  const ends = [...el.querySelectorAll(':scope > :not(.section), tr, .photo')].map(e => e.getBoundingClientRect().bottom - top);
  const cuts = [0];
  while (height - cuts[cuts.length - 1] > H - 30) {
    const from = cuts[cuts.length - 1], limit = from + H - 60;
    const fit = ends.filter(y => y > from + 200 && y <= limit);
    cuts.push(fit.length ? Math.max(...fit) + 1 : limit);
  }
  cuts.push(height);
  return cuts;
}

// 종이 한 장 → JPEG 쪽들
async function pdfPages(paper, css) {
  const box = h('div', { class: 'pdfbox' }, pdfCopy(paper));
  document.body.append(box);
  try {
    const el = box.firstChild;
    // 가로 종이는 가로·세로를 바꾼다
    const [W, H] = el.classList.contains('land') ? [PDF_H, PDF_W] : [PDF_W, PDF_H];
    await Promise.all([...el.querySelectorAll('img')].map(i => i.decode().catch(() => { })));
    const height = Math.ceil(el.offsetHeight);
    const cuts = pdfCuts(el, height, H);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}"><foreignObject width="100%" height="100%">`
      + new XMLSerializer().serializeToString(box).replace(/^<div([^>]*)class="pdfbox"/, '<div$1class="pdfbox pdfshot"')
        .replace(/^<div[^>]*>/, m => m + `<style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>`)
      + '</foreignObject></svg>';
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const k = 2;                                       // 인쇄해도 또렷하게 두 배 크기로
    return cuts.slice(1).map((end, i) => {
      const from = cuts[i], part = end - from, margin = i ? 30 : 0;
      const c = h('canvas', { width: W * k, height: H * k });
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      const s = Math.min(1, (H - margin) / part);
      g.drawImage(img, 0, from, W, part, (W - W * s) / 2 * k, margin * k, W * s * k, part * s * k);
      const bytes = Uint8Array.from(atob(c.toDataURL('image/jpeg', 0.92).split(',')[1]), x => x.charCodeAt(0));
      c.width = c.height = 0;                          // 쪽이 많을 때 메모리 바로 비우기
      return { bytes, width: W * k, height: H * k };
    });
  } finally { box.remove(); }
}

// JPEG 쪽들을 A4 PDF 파일로 묶기
function pdfFile(pages) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let size = 0;
  const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, ...body) => { offsets[n] = size; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((p, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, [w, ht] = p.width > p.height ? [841.89, 595.28] : [595.28, 841.89];
    const draw = `q ${w} 0 0 ${ht} 0 0 cm /P Do Q`;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${ht}]/Resources<</XObject<</P ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    obj(n + 1, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.width}/Height ${p.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.bytes.length}>>\nstream\n`, p.bytes, '\nendstream');
  });
  const xref = size, count = 3 + pages.length * 3;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) add(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  add(`trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

async function savePdf() {
  setStatus('PDF 만드는 중…');
  try {
    await save();
    await Promise.all([...cache.values()]);
    const css = [...document.styleSheets].flatMap(s => [...s.cssRules]).map(r => r.cssText).join('\n');
    const pages = [];
    for (const paper of document.querySelectorAll('.paperwrap > .paper:not(.noprint)')) pages.push(...await pdfPages(paper, css));
    const a = h('a', {
      href: URL.createObjectURL(pdfFile(pages)),
      download: `${label(doc.type, doc.period)} ${NAMES[doc.type]}.pdf`.replace(/[\\/:*?"<>|]+/g, '·')
    });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    setStatus('PDF 저장 ✓');
  } catch (x) {
    setStatus('');
    alert('PDF 를 만들지 못했습니다. [인쇄] → "PDF로 저장"을 이용해 주세요.\n' + x.message);
  }
}
