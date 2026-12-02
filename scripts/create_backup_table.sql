-- create_backup_table.sql — AutoPrint 备份/快照表安全基线模板 (#76 A4)
--
-- 用途：所有历史备份、快照、回滚 snapshot 表一律用本模板创建。
-- 背景：2026-12-02 P0 事件——8 张备份表误建在 public 且 RLS 未启用，
--       anon 凭公开 key 可读（含用户邮箱快照）。根因是「备份表 = 临时脚本」
--       的思维定式绕开了建表安全门禁（见贡献指南 §4.4.1 / issue #75）。
--
-- 三条硬规则：
--   1) 备份表放 private schema，不放 public（PostgREST 只暴露 public/graphql 等，
--      private 天然不进 REST API 暴露面）。
--   2) 即便在 private，仍启用 RLS 且「无策略 = 默认拒绝」，纵深防御。
--   3) 只授 service_role；PUBLIC/anon/authenticated 全部 REVOKE。
--      service_role 走 BYPASSRLS，Edge Function / 运维回滚不受影响。
--
-- 使用方式（替换占位符 <TABLE_NAME> 与列定义）：
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/create_backup_table.sql
--   或 Supabase SQL Editor 粘贴后修改占位符执行。
--   真实密钥只从环境变量 / SECRETS_LOCAL.md 读取，禁止写进本文件。
--
-- ⚠️ 在 Supabase 托管项目中，private schema 需先创建并确认不被 PostgREST 暴露：
--   Dashboard → Project Settings → API → Schema 配置里不要加入 private。
--   如项目 API 配置强制公开所有 schema，则退而求其次放 public 但必须
--   ENABLE RLS + REVOKE（底线），并在 PR 描述里说明为何不能放 private。

-- ---------- 1. 创建 private schema（幂等） ----------
CREATE SCHEMA IF NOT EXISTS private;

-- 确保 PostgREST 使用的角色对 private 无 USAGE（纵深防御；
-- 若 Supabase 托管环境不允许 ALTER 角色，忽略错误并依赖 API schema 白名单）。
DO $do$
BEGIN
  BEGIN
    REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 private schema REVOKE（托管环境可能限制）：%', SQLERRM;
  END;
END
$do$;

-- ---------- 2. 建表（替换占位符与列） ----------
-- 示例列仅为占位，按实际备份内容替换。
CREATE TABLE IF NOT EXISTS private.<TABLE_NAME> (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  snapshot_at timestamptz NOT NULL DEFAULT now(),
  source_table text NOT NULL,
  payload jsonb NOT NULL,
  note text
);

-- ---------- 3. 安全加固（本模板的核心，不可省略） ----------
ALTER TABLE private.<TABLE_NAME> ENABLE ROW LEVEL SECURITY;
-- 刻意不建任何策略：service_role 走 BYPASSRLS，其余角色默认全部拒绝。

REVOKE ALL ON TABLE private.<TABLE_NAME> FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE private.<TABLE_NAME> TO service_role;

-- ---------- 4. 验收 ----------
-- 执行后应看到 relrowsecurity=true、relacl 中只有 service_role。
-- SELECT c.relname, c.relrowsecurity AS rls, c.relacl
-- FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
-- WHERE n.nspname='private' AND c.relname='<TABLE_NAME>';
--
-- 匿名实测（应 401/403，不应 200）：
--   curl -s -o /dev/null -w "%{http_code}" \
--     -H "apikey: $ANON_KEY" \
--     "https://<PROJECT>.supabase.co/rest/v1/<TABLE_NAME>?select=id"
-- 注：放 private 后该 REST 路径本就 404（schema 未暴露），双保险。
