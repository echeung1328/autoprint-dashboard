// audit-db-security.test.mjs — 审计判定逻辑单测（纳入统一测试入口，第 10 套件）
// fixture 驱动，零凭证零网络；覆盖 RLS 缺失 / 越权 DML / DEFINER 函数 / 干净快照。
import { analyzeSnapshot, SELF_TEST_FIXTURES, renderReport, buildAuthHeaders } from './audit-db-security.logic.mjs';

let pass = 0;
let fail = 0;

function check(cond, label, detail = '') {
  if (cond) {
    console.log(`PASS — ${label}`);
    pass++;
  } else {
    console.log(`FAIL — ${label}${detail ? ' | ' + detail : ''}`);
    fail++;
  }
}

for (const t of SELF_TEST_FIXTURES) {
  const r = analyzeSnapshot(t.input);
  check(r.critical === t.expect.critical, `${t.name} / critical 计数`, `预期=${t.expect.critical} 实际=${r.critical}`);
  check(r.warnings === t.expect.warnings, `${t.name} / warnings 计数`, `预期=${t.expect.warnings} 实际=${r.warnings}`);
  check(
    JSON.stringify(r.findings) === JSON.stringify(t.expect.findings),
    `${t.name} / findings 明细`,
    `预期=${JSON.stringify(t.expect.findings)} 实际=${JSON.stringify(r.findings)}`
  );
}

const empty = analyzeSnapshot({});
check(empty.critical === 0 && empty.warnings === 0, '空快照不误报');
check(typeof renderReport(empty) === 'string' && renderReport(empty).includes('PASS'), '报告渲染：干净快照含 PASS');
const p0 = analyzeSnapshot(SELF_TEST_FIXTURES[1].input);
check(renderReport(p0).includes('CRITICAL'), '报告渲染：P0 快照含 CRITICAL');

// 两代 key 的 header 兼容（Supabase 2026 迁移：sb_secret_ 非 JWT）
const newH = buildAuthHeaders('sb_secret_abc123');
check(newH.apikey === 'sb_secret_abc123' && newH.Authorization === undefined,
  '新版 sb_secret_ key：仅 apikey，不带 Bearer', JSON.stringify(newH));
const oldH = buildAuthHeaders('eyJhbGciOiXXX');
check(oldH.apikey === 'eyJhbGciOiXXX' && oldH.Authorization === 'Bearer eyJhbGciOiXXX',
  '旧版 eyJ JWT：apikey + Bearer', JSON.stringify(oldH));
check(buildAuthHeaders('  sb_secret_x  ').apikey === 'sb_secret_x', 'key 首尾空格被裁剪');

console.log(`\n合计: ${pass} PASS / ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
