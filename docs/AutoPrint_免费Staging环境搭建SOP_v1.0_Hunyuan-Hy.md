# AutoPrint 免费 Staging 环境搭建 SOP

**文档版本**: v1.0
**创建日期**: 2026-11-30
**关联 Issue**: #55（Sprint 6，P1）
**作者**: 高级开发工程师
**适用对象**: 项目负责人 / 开发人员（无需 CLI 高级知识，按步骤复制粘贴即可）

---

## 0. 重要声明

- **本文档不含任何明文密钥**。所有 `<...>` 占位符的真实值只写进本地 `SECRETS_LOCAL.md`（已在 `.gitignore`，绝不入库）。
- **术语澄清（极易混淆，务必区分）**：

| 名称 | 含义 | 位置 |
|------|------|------|
| **Staging project（本文主题）** | 一个**独立的 Supabase 免费项目**，用作变更预演环境 | Supabase 控制台 → 新项目 |
| `report_autoprint_staging` | 邮件入库流程里的**待审批数据表**，在生产库内部 | 生产库 `public` schema |

  本文所有「staging」均指前者（预演项目），与那张表无关。

---

## 1. 目标与边界

| 项目 | 决策 |
|------|------|
| 目标 | 拉起一个与生产 **schema 一致**的免费 Supabase 项目，用于变更预演、迁移试跑、RLS 验证 |
| 数据 | **仅同步 schema，不搬真实数据**（避免客户数据进入非生产环境） |
| 密钥 | staging 使用独立密钥；禁止复用生产 service_role key |
| 部署 | staging **不接生产前端、不接生产 Webhook / Resend**，避免流量误入 |

---

## 2. 关键认知：为什么不能只 replay 迁移脚本

仓库 `supabase/migrations/` 目前只有 **2 个增量脚本**：

- `20261125_access_links_T1.sql`（access_links 建表 + RLS）
- `20261126_access_links_T3_T4.sql`（site_scope / row_limit 字段）

而生产库主体 schema（报表表、审批表、日志表、函数、RLS 策略等）是早期在 Supabase 控制台手工建立或通过历史脚本落地的，**并不在 migrations 目录里**。

> 结论：**只 replay migrations 得到的是残缺库**。正确顺序是「先从生产导出 schema 全量快照 → 再在 staging 执行 → 最后用 migrations 补齐增量」。

---

## 3. 前置条件（一次性）

- Supabase CLI 已安装并登录：本机实测 `supabase --version` = `2.109.1`。
  未登录时执行（PowerShell 逐条）：

  ```powershell
  supabase login
  ```

- 本地已有仓库副本：`D:\WBStorage\Projects\AutoPrint`
- 已准备本地密钥文档 `SECRETS_LOCAL.md`（不入库）
- 生产项目 ref：`uvqjtvonxwsmhntnyest`（记录在 `supabase/config.toml`）

---

## 4. 实施步骤

### Step 0（安全必做）：备份生产 CLI 配置

`supabase link` 会**改写 `supabase/config.toml` 的 project_id**。一旦忘记还原，后续 `supabase functions deploy` 可能把函数部署到 staging——这是本流程最大的风险点。

```powershell
cd D:\WBStorage\Projects\AutoPrint
```

```powershell
Copy-Item supabase\config.toml supabase\config.toml.prod.bak
```

> 该备份文件含项目 ref（非密钥）。验证完成后按 Step 9 还原并删除备份。

### Step 1：新建免费 Supabase 项目

1. 打开 https://supabase.com/dashboard
2. 点击 **New project**
3. 填写：
   - **Name**：`AutoPrint-Staging`
   - **Database Password**：用密码管理器生成一个强密码，**立即写入 `SECRETS_LOCAL.md` 的 `<STAGING_DB_PASSWORD>` 项**
   - **Region**：与生产保持一致（生产在 Supabase 控制台 → Project Settings → General → Region 可查）
   - **Pricing Plan**：Free
4. 创建完成后，在 Project Settings → General 记下 **Project Ref**（形如 `abcdefghijklmnop`），写入 `SECRETS_LOCAL.md` 的 `<STAGING_PROJECT_REF>`
5. 等待状态变为 **Active**（通常 1–2 分钟）

### Step 2：关联生产项目并导出 schema 快照

```powershell
supabase link --project-ref uvqjtvonxwsmhntnyest
```

导出 public schema（CLI 默认只导 schema、不导数据；`--data-only` 才会导数据）：

```powershell
supabase db dump --linked --schema public --file docs\staging_schema_prod.sql
```

- 预期：生成 `docs/staging_schema_prod.sql`，内容以 `CREATE TABLE` / `CREATE POLICY` / `CREATE FUNCTION` 为主。
- 若提示未登录，回到第 3 节执行 `supabase login`。

**导出后先做脱敏检查**（策略里可能有硬编码邮箱或内部系统名）：

```powershell
Select-String -Path docs\staging_schema_prod.sql -Pattern "@","comlan","http" | Select-Object -First 20
```

> 若输出含真实邮箱/内部域名，先把该值替换为占位符再入库；本 SOP 不要求把快照提交到仓库，建议本地留档即可。

### Step 3：切换到 staging 项目

```powershell
supabase link --project-ref <STAGING_PROJECT_REF>
```

> 把 `<STAGING_PROJECT_REF>` 换成 Step 1 记下的 ref（不含尖括号）。此步会改写 `config.toml`，Step 0 的备份就是为它准备的。

验证当前链接目标：

```powershell
supabase status
```

确认输出中的 Project ref = staging ref；**若仍是生产 ref，必须停止，不要继续 Step 4**。

### Step 4：在 staging 执行 schema 快照

免费 tier 推荐用控制台 SQL Editor 执行，避免在本机命令行暴露数据库密码：

1. 打开 staging 项目 → 左侧 **SQL Editor** → **New query**
2. 用记事本打开 `docs\staging_schema_prod.sql`，全选复制
3. 粘贴到 SQL Editor，点击 **Run**
4. 若报错：
   - `CREATE ROLE` / `CREATE EXTENSION` 类报错 → 忽略（平台已预置），删除对应语句后重跑
   - `relation already exists` → 说明部分对象已存在，加 `IF NOT EXISTS` 或跳过该段

> 注意：dump 以 `public` schema 为主；若生产表有指向 `auth.users` 的外键，需在 staging 手工补建对应外键（生产 `auth.users` 由平台托管，dump 不会带过来）。

### Step 5：补齐 access_links 增量迁移（按需）

先检查 staging 是否已有 access_links 表（SQL Editor 执行）：

```sql
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'access_links';
```

- **返回 1 行**：Step 4 的快照已包含，跳过本步。
- **返回 0 行**：在 SQL Editor 依次执行以下两个文件的全部内容：
  - `supabase/migrations/20261125_access_links_T1.sql`
  - `supabase/migrations/20261126_access_links_T3_T4.sql`

### Step 6：配置 staging 的 Edge Function Secrets

在 staging 控制台 → Project Settings → Edge Functions → Secrets 添加（**每个值只从 `SECRETS_LOCAL.md` 读取，不要写进任何文件**）：

| Secret 名 | 取值来源 |
|---|---|
| `PROJECT_SERVICE_ROLE_KEY` | staging 项目 → API → `service_role` key |
| `SUPABASE_ANON_KEY` | staging 项目 → API → `anon` key |
| `PROJECT_PUBLIC_BASE` | staging 的测试站点地址（无则填 `http://localhost:5500`） |
| `PROJECT_APPROVAL_SECRET` | 单独生成的新随机串（**不要复用生产值**） |
| `RESEND_API_KEY` | 留空或填测试 key（staging 不对外发邮件） |
| `ALERT_EMAIL_TO` | 测试邮箱 |

> ⚠️ 记忆规则：CLI v2.109+ 禁止环境变量名以 `SUPABASE_` 开头（护栏）。代码已兼容 `PROJECT_*` 前缀，按上表命名即可。

### Step 7：RLS 验证（验证 staging 的 anon 读不到受保护数据）

先在 `SECRETS_LOCAL.md` 补录 staging 的 URL 与 anon key，然后在 PowerShell 临时注入环境变量：

```powershell
$env:SUPABASE_URL="https://<STAGING_PROJECT_REF>.supabase.co"
```

```powershell
$env:SUPABASE_ANON_KEY="<staging anon key，从 SECRETS_LOCAL.md 读取>"
```

```powershell
node scripts/validate-rls.js
```

- 预期：所有检查项 `[PASS]`，anon 读不到受保护表数据。
- 若出现 `[FAIL]`，说明 staging 的 RLS 策略未随 dump 正确落地，先修复再做任何功能预演。

清理临时环境变量（关闭当前 PowerShell 窗口即可，或执行）：

```powershell
Remove-Item Env:SUPABASE_URL, Env:SUPABASE_ANON_KEY
```

### Step 8：函数与前端冒烟（轻量）

- 在 staging 部署一个函数试跑（确认 secrets 生效）：

  ```powershell
  supabase functions deploy access_links --no-verify-jwt
  ```

- 用浏览器打开 `http://localhost:5500/admin/access-links`（本地 SPA 服务），临时把前端的 Supabase URL/anon key 指向 staging（**只改本地、不 commit**），确认登录与列表加载正常。
- 冒烟结束后把前端配置改回生产。

### Step 9（安全必做）：还原生产 CLI 配置并清理

```powershell
Copy-Item supabase\config.toml.prod.bak supabase\config.toml -Force
```

```powershell
Remove-Item supabase\config.toml.prod.bak
```

验证生产 ref 已还原：

```powershell
Select-String -Path supabase\config.toml -Pattern "project_id"
```

预期输出 `project_id = "uvqjtvonxwsmhntnyest"`。

### Step 10：验收清单

- [ ] staging 项目状态 Active，Region 与生产一致
- [ ] `SELECT count(*) FROM information_schema.tables WHERE table_schema='public'` 与生产数量一致
- [ ] `node scripts/validate-rls.js`（指向 staging）全 PASS
- [ ] access_links 表存在 T3/T4 的 `site_scope` / `row_limit` 字段
- [ ] Edge Function secrets 已配齐且未复用生产密钥
- [ ] `config.toml` 已还原为生产 ref，备份文件已删除
- [ ] `SECRETS_LOCAL.md` 已补录 staging 的三项新值（ref / db password / anon key）

---

## 5. 后续 schema 变更如何同步

| 场景 | 做法 |
|------|------|
| 新增迁移脚本 | 在本地 `develop` 分支新增 `supabase/migrations/YYYYMMDD_xxx.sql`，先在 staging 执行验证，再随发版上生产 |
| 控制台手工改表 | **禁止**。必须先写成迁移脚本入库，再同步 staging → 生产，避免两边 schema 漂移 |
| 需要样本数据 | 用脱敏 mock 数据手工插入 staging；绝不从生产导数据 |

---

## 6. 回滚与清理

- 项目误建或实验结束：Supabase 控制台 → Project Settings → General → 底部 **Delete project**（免费 tier 删除即时生效，不可恢复）。
- schema 执行失败想重来：SQL Editor 执行 `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` 后从 Step 4 重跑（**只在 staging 执行，绝不在生产执行**）。

---

## 7. 负责人分工

| 环节 | 负责人 |
|------|--------|
| Step 1 新建项目 / 密钥录入 | 用户（本地终端） |
| Step 2–5 schema 导出与执行 | AI 指导 + 用户执行 |
| Step 6–8 secrets / RLS / 冒烟 | AI 协助 + 用户确认 |
| Step 9–10 还原与验收 | 用户执行，AI 复核 |
| 文档归档（仓库 + 资料库） | AI |

---

**最后更新**: 2026-11-30
**下一步**: 用户按 SOP 完成 staging 搭建 → 回填验收清单 → #55 移 Done → 启动 Sprint 6 W1 的 #56。
