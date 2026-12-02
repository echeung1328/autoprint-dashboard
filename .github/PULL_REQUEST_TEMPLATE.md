## PR Description

## Related Issue

Closes #

## Change Type

- [ ] Bug fix (fix:)
- [ ] New feature (feat:)
- [ ] Docs (docs:)

## Test Steps

1. 
2. 

## DoD Checklist

- [ ] Meets acceptance criteria
- [ ] Self-tested
- [ ] Tests added/updated (`node scripts/run-all-tests.mjs` 全绿)
- [ ] Docs updated

## 数据库变更安全基线（如本次涉及建表/改表/RLS/权限，必填；否则删除本节）

> 复盘 #74 P0 漏洞后强制（见贡献指南 §4.4.1）

- [ ] 新建表已 `ENABLE ROW LEVEL SECURITY`
- [ ] 已对 `PUBLIC/anon/authenticated` 执行 `REVOKE ALL`，权限按最小授予
- [ ] 备份/快照表建在 `private` schema，或建表语句内联 RLS + REVOKE（禁止 public 裸建 `CTAS`）
- [ ] 已跑 `node scripts/audit-db-security.mjs`，CRITICAL = 0
- [ ] 若审计出现 anon/authenticated DML WARNING，已在下方说明对应 RLS 策略如何收敛：

  ```
  （在此说明；无则写「无」）
  ```
