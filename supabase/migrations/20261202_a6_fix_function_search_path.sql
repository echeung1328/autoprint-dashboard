-- 20261202 A6 安全加固：固定两个触发器函数的 search_path（issue #76）
-- 背景：Security Advisor function_search_path_mutable WARN ×2。
-- 风险等级：低——两个函数均为触发器函数，固定 search_path 不改变业务行为。
--   - update_modified_column：仅设 NEW."Modified"=NOW()，不查任何表
--   - handle_new_user：INSERT 已全限定 public.profiles，不受 search_path 影响
-- 不在本迁移范围：
--   - 9 个 SECURITY DEFINER 函数的 anon REVOKE：get_my_site_scope 被 RLS 策略引用，
--     其余被前端登录态调用，需回归验证后单独处理（见 #76 A6）
--   - auth_leaked_password_protection：Auth 项目配置，SQL 无法改，需控制台开启

CREATE OR REPLACE FUNCTION public.update_modified_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path = pg_catalog, public
AS $function$
BEGIN
  NEW."Modified" = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, public
AS $function$
BEGIN
  INSERT INTO public.profiles (id, email, approved)
  VALUES (NEW.id, NEW.email, FALSE);
  RETURN NEW;
END;
$function$;
