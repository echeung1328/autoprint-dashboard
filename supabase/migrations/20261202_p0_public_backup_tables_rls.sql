-- P0 安全修复（2026-12-02）：rls_disabled_in_public（Supabase Security Advisor ERROR）
--
-- 背景：Supabase 于 2026-11-28 发出告警邮件，指出生产项目
--       uvqjtvonxwsmhntnyest 存在「Table publicly accessible」关键问题。
-- 实测：anon 角色凭公开 anon key 可直接读取 profiles_bak_20261123（HTTP 200），
--       且 7 张表的 anon/authenticated 持有 arwdDxtm 全权限（可读、可写、可删）。
--
-- 影响范围：8 张历史备份/快照表（Advisor 列出 7 张，另有 _bak_versions_summary 一并加固）。
--           均为回滚留痕数据，无前端/Edge Function 业务依赖（仓库仅文档引用）。
--
-- 修复策略：启用 RLS 但不建任何策略 -> 默认拒绝所有非 owner 访问；
--           同时撤销 PUBLIC/anon/authenticated 的表权限（双保险）。
--           service_role 保留 BYPASSRLS，不影响 Edge Function 与运维回滚。
--
-- 验证：anon REST 请求由 200 变为 401；get_advisors(security) 中该 ERROR 归零。
-- 注意：表名含大写字母（ReportAutoPrint_bak_20261123），必须用双引号包裹。

ALTER TABLE public."ReportAutoPrint_bak_20261123" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."_bak_63_get_all_profiles_20261124" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."_bak_65_approval_mode_20261125" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."_bak_versions_summary_20261124" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."profiles_bak_20261123" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."rollback_snapshot_constraint_20261123" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."rollback_snapshot_policy_20261123" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."rollback_snapshot_rpc_20261123" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."ReportAutoPrint_bak_20261123" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."_bak_63_get_all_profiles_20261124" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."_bak_65_approval_mode_20261125" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."_bak_versions_summary_20261124" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."profiles_bak_20261123" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."rollback_snapshot_constraint_20261123" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."rollback_snapshot_policy_20261123" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."rollback_snapshot_rpc_20261123" FROM PUBLIC, anon, authenticated;
