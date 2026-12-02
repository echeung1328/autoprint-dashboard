# AutoPrint Security Advisor 周巡检记录 v1.0

> 对应 issue #76 A5（P0 复盘防复现措施），Owner：项目负责人（用户）。
> 目的：把「告警驱动」改成「主动巡检」，避免 P0 事件从告警到修复拖 4 天（见 #75）。
> 模型后缀：Hunyuan-Hy（2026-12-02 会话实际模型）。

## 一、巡检入口

- 项目：Supabase `uvqjtvonxwsmhntnyest`
- Security Advisor：https://supabase.com/dashboard/project/uvqjtvonxwsmhntnyest/advisors/security
- 频率：每周一次（建议周一），记录 ERROR / WARN 数及变化

## 二、告警响应规则（硬性）

| 级别 | 定义 | 响应时限 | 动作 |
|------|------|----------|------|
| ERROR | `rls_disabled_in_public` 等 | **24 小时内开 issue** | 开 bug issue（P0/P1）+ 加看板，附 Advisor 链接 |
| WARN | `SECURITY DEFINER` 可匿名调用、`search_path` 可变等 | 当周内评估 | 能安全修的当周修；需回归的排进最近 sprint |
| INFO | `rls_enabled_no_policy` 等 | 记录即可 | 确认是默认拒绝设计则无需处理 |

**纪律**：不得「看到 WARN 太多就忽略」——逐项判断是否实际漏洞，结论写进巡检记录。

## 三、周巡检记录表

| 周次 | 日期 | ERROR 数 | WARN 数 | 新增项 | 处理动作 | 巡检人 |
|------|------|----------|---------|--------|----------|--------|
| W1 | 2026-12-02 | 0 | 22 | — | P0 事件刚修复；残留 A4–A7 在 #76 跟踪 | AI（基线） |
| W2 | | | | | | |
| W3 | | | | | | |
| W4 | | | | | | |

> W1 基线说明（2026-12-02 实测）：ERROR 0；WARN 22 = `rls_enabled_no_policy` ×12（INFO 级，8 张为 P0 修复刻意默认拒绝）+ `anon/authenticated SECURITY DEFINER` ×9+9（内部有鉴权）+ `function_search_path_mutable` ×2 + `auth_leaked_password_protection` ×1。

## 四、与自动化审计的分工

- **自动（每次 push/CI）**：`scripts/audit-db-security.mjs` 通过只读 RPC `public.audit_db_security()` 检查 public 表 RLS、越权 GRANT、anon 可执行 DEFINER，CRITICAL 非零退出（见 #75 A1/A2）。
- **人工（每周）**：Advisor 全量 lint（含 Auth 配置、HIBP 泄露密码防护等 CI 脚本覆盖不到的项）。
- 两者互补，人工巡检结果回填本文件，不重复造轮子。

## 五、修订历史

| 版本 | 日期 | 变更 |
|------|------|------|
| v1.0 | 2026-12-02 | 建立周巡检基线、告警响应规则、W1 基线数据 |
