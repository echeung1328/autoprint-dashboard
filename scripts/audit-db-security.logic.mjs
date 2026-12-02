// audit-db-security.logic.mjs — 审计判定的纯逻辑（零依赖、零网络、零凭证）
// 供 CLI 与单测共用；所有规则集中于此，便于 fixture 驱动验证。

// 规则（对应 #75 Action Item A1）：
//   CRITICAL: public schema 中 rls_enabled=false 的表 —— 本次 P0 事件直接根因
//   WARNING : 表对 anon/authenticated 开放 DML 权限（RLS 已启用时须人工确认策略是否收敛）
//   WARNING : anon 可执行的 SECURITY DEFINER 函数（深度防御告警；内部鉴权须另行确认）

const CRITICAL = 'critical';
const WARNING = 'warning';

// 构造 Supabase REST/RPC 认证 header，兼容两代 key（Supabase 2026 迁移期）：
//   - 新版 sb_secret_... ：非 JWT，只放 apikey header；不当 Bearer 用（官方文档）
//   - 旧版 eyJ... (legacy service_role JWT)：apikey + Authorization: Bearer 均可
// 两代 key 都映射到 service_role role（BYPASSRLS），只读审计足够。
export function buildAuthHeaders(key) {
  const k = String(key || '').trim();
  const headers = { apikey: k, 'Content-Type': 'application/json' };
  if (k.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${k}`;
  }
  return headers;
}

export function analyzeSnapshot(snapshot) {
  const findings = [];
  const tables = Array.isArray(snapshot?.tables) ? snapshot.tables : [];
  const functions = Array.isArray(snapshot?.definer_functions) ? snapshot.definer_functions : [];

  for (const t of tables) {
    const name = String(t.name || '(unknown)');
    if (t.rls_enabled !== true) {
      findings.push({
        severity: CRITICAL,
        type: 'rls_disabled',
        target: `table:${name}`,
        detail: 'RLS 未启用（无策略=默认拒绝的防护缺失）',
      });
    }
    if (t.anon_dml === true) {
      findings.push({
        severity: WARNING,
        type: 'anon_dml_grant',
        target: `table:${name}`,
        detail: 'anon 持有 INSERT/UPDATE/DELETE/TRUNCATE 权限，请确认 RLS 策略是否收敛',
      });
    }
    if (t.authenticated_dml === true) {
      findings.push({
        severity: WARNING,
        type: 'authenticated_dml_grant',
        target: `table:${name}`,
        detail: 'authenticated 持有 DML 权限，请确认 RLS 策略是否收敛',
      });
    }
  }

  for (const f of functions) {
    const name = String(f.name || '(unknown)');
    const args = String(f.args || '');
    if (f.anon_executable === true) {
      findings.push({
        severity: WARNING,
        type: 'anon_security_definer',
        target: `function:${name}(${args})`,
        detail: 'anon 可执行的 SECURITY DEFINER 函数，须确认内部鉴权',
      });
    }
  }

  const critical = findings.filter((f) => f.severity === CRITICAL).length;
  const warnings = findings.length - critical;
  return { findings, critical, warnings, tables: tables.length, functions: functions.length };
}

export function renderReport(result) {
  const lines = ['数据库安全审计快照分析', '='.repeat(40),
    `表数量: ${result.tables} | SECURITY DEFINER 函数: ${result.functions}`,
    `严重问题: ${result.critical} | 警告: ${result.warnings}`, ''];
  if (!result.findings.length) {
    lines.push('PASS — 未发现任何风险项');
    return lines.join('\n');
  }
  for (const f of result.findings) {
    lines.push(`${f.severity.toUpperCase()} — [${f.type}] ${f.target} | ${f.detail}`);
  }
  return lines.join('\n');
}

// fixture：覆盖规则的所有分支，供 CLI --self-test 与单测共用
export const SELF_TEST_FIXTURES = [
  {
    name: '干净快照：RLS 全开、无越权 DML、无非公开 DEFINER 函数',
    input: {
      tables: [
        { name: 't1', rls_enabled: true, anon_dml: false, authenticated_dml: false },
        { name: 't2', rls_enabled: true, anon_dml: false, authenticated_dml: false },
      ],
      definer_functions: [
        { name: 'audit_db_security', args: '', anon_executable: false, authenticated_executable: false },
      ],
    },
    expect: { critical: 0, warnings: 0, findings: [] },
  },
  {
    name: 'P0 复现：表 RLS 关闭且 anon 持 DML → 严重',
    input: {
      tables: [{ name: 'profiles_bak_20261123', rls_enabled: false, anon_dml: true, authenticated_dml: true }],
      definer_functions: [],
    },
    expect: {
      critical: 1,
      warnings: 2,
      findings: [
        { severity: CRITICAL, type: 'rls_disabled', target: 'table:profiles_bak_20261123', detail: 'RLS 未启用（无策略=默认拒绝的防护缺失）' },
        { severity: WARNING, type: 'anon_dml_grant', target: 'table:profiles_bak_20261123', detail: 'anon 持有 INSERT/UPDATE/DELETE/TRUNCATE 权限，请确认 RLS 策略是否收敛' },
        { severity: WARNING, type: 'authenticated_dml_grant', target: 'table:profiles_bak_20261123', detail: 'authenticated 持有 DML 权限，请确认 RLS 策略是否收敛' },
      ],
    },
  },
  {
    name: '越权 DML 但 RLS 已启用 → 仅警告',
    input: {
      tables: [{ name: 'ReportAutoPrint', rls_enabled: true, anon_dml: true, authenticated_dml: false }],
      definer_functions: [],
    },
    expect: {
      critical: 0,
      warnings: 1,
      findings: [
        { severity: WARNING, type: 'anon_dml_grant', target: 'table:ReportAutoPrint', detail: 'anon 持有 INSERT/UPDATE/DELETE/TRUNCATE 权限，请确认 RLS 策略是否收敛' },
      ],
    },
  },
  {
    name: 'anon 可执行 SECURITY DEFINER 函数 → 仅警告',
    input: {
      tables: [],
      definer_functions: [
        { name: 'approve_user', args: 'target_user_id uuid, approve boolean', anon_executable: true, authenticated_executable: true },
      ],
    },
    expect: {
      critical: 0,
      warnings: 1,
      findings: [
        { severity: WARNING, type: 'anon_security_definer', target: 'function:approve_user(target_user_id uuid, approve boolean)', detail: 'anon 可执行的 SECURITY DEFINER 函数，须确认内部鉴权' },
      ],
    },
  },
];
