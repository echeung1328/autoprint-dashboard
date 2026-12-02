// audit-db-security.test.mjs — 审计判定逻辑单测（纳入统一测试入口，第 10 套件）
// fixture 驱动，零凭证零网络；覆盖 RLS 缺失 / 越权 DML / DEFINER 函数 / 干净快照。
import { analyzeSnapshot, SELF_TEST_FIXTURES, renderReport } from './audit-db-security.logic.mjs';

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

console.log(`\n合计: ${pass} PASS / ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
