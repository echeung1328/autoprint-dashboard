#!/usr/bin/env node
// audit-db-security.mjs — 数据库安全配置审计客户端（issue #75 / A1, Sprint 6）
//
// 通过 Supabase 只读 RPC `public.audit_db_security()` 拉取 public schema 快照，
// 检测：① 未启用 RLS 的表；② anon/authenticated 持有 DML 权限的表；
//       ③ anon 可调用的 SECURITY DEFINER 函数。
//
// 用法：
//   node scripts/audit-db-security.mjs                  # 真实审计（需 SUPABASE_SERVICE_ROLE_KEY）
//   node scripts/audit-db-security.mjs --input file.json # 用本地快照文件审计（离线/CI 归档复核）
//   node scripts/audit-db-security.mjs --self-test       # 纯 fixture 自测，零凭证零网络
//
// 安全约束：
//   - 凭证只从环境变量读取（SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY），绝不硬编码
//   - 缺省凭证时显式失败退出（exit 1），严禁静默跳过（吸取 #30 / #66 假绿教训）
//   - RPC 已 REVOKE PUBLIC/anon/authenticated，仅 service_role 可执行（anon 实测 401）
//   - 输出不含任何密钥；快照 JSON 可安全归档

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { analyzeSnapshot, SELF_TEST_FIXTURES, renderReport } from './audit-db-security.logic.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argValue = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : '';
};

function selfTest() {
  let pass = 0;
  let fail = 0;
  for (const t of SELF_TEST_FIXTURES) {
    const r = analyzeSnapshot(t.input);
    const ok = JSON.stringify(r.findings) === JSON.stringify(t.expect.findings) && r.critical === t.expect.critical;
    if (ok) {
      console.log(`PASS — ${t.name}`);
      pass++;
    } else {
      console.log(`FAIL — ${t.name} | 预期=${JSON.stringify(t.expect)} 实际=${JSON.stringify(r)}`);
      fail++;
    }
  }
  console.log(`\n自测合计: ${pass} PASS / ${fail} FAIL`);
  return fail === 0 ? 0 : 1;
}

async function fetchSnapshot() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) {
    console.error('FAIL — 缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY 环境变量；审计拒绝静默跳过。');
    console.error('  本地：在终端先设置环境变量再运行；CI：在仓库 Secrets 配置后由 workflow 注入。');
    return null;
  }
  let res;
  try {
    res = await fetch(`${url}/rest/v1/rpc/audit_db_security`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    console.error('FAIL — 调用审计 RPC 失败: ' + (e && e.message ? e.message : String(e)));
    return null;
  }
  if (!res.ok) {
    console.error(`FAIL — 审计 RPC 返回 HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return null;
  }
  const body = await res.json();
  return Array.isArray(body) && body[0] ? body[0] : body;
}

async function main() {
  if (args.includes('--self-test')) return selfTest();

  const inputPath = argValue('--input');
  let snapshot;
  if (inputPath) {
    try {
      snapshot = JSON.parse(readFileSync(path.resolve(here, '..', inputPath), 'utf8'));
    } catch (e) {
      console.error('FAIL — 读取快照文件失败: ' + (e && e.message ? e.message : String(e)));
      return 1;
    }
  } else {
    snapshot = await fetchSnapshot();
    if (!snapshot) return 1;
  }

  const result = analyzeSnapshot(snapshot);
  console.log(renderReport(result));

  if (result.critical > 0) {
    console.error(`\n审计结论: FAIL — ${result.critical} 项严重问题，请立即修复。`);
    return 1;
  }
  console.log(`\n审计结论: PASS — 无严重问题（${result.warnings} 项警告，详见上表）。`);
  return 0;
}

try {
  process.exit(await main());
} catch (e) {
  console.error('审计脚本异常: ' + (e && e.stack ? e.stack : String(e)));
  process.exit(1);
}
