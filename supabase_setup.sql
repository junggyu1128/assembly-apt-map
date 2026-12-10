-- ============================================================================
-- 정치인따라강남가자 - 독립형 Supabase DB 초기 구축 SQL (1회 실행용)
-- Supabase 대시보드 > SQL Editor > New query 에 전체 붙여넣고 [Run] 을 누르세요.
-- ============================================================================

-- 1. 비밀번호 암호화 검증용 pgcrypto 확장 활성화
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 2. 관리자 권한 타입 및 테이블 생성
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('admin');
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own roles" ON public.user_roles;
CREATE POLICY "Users can read their own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- 3. 관리자 이메일 자동 권한 부여 테이블 및 트리거
CREATE TABLE IF NOT EXISTS public.admin_emails (
  email text PRIMARY KEY
);
GRANT ALL ON public.admin_emails TO service_role;
ALTER TABLE public.admin_emails ENABLE ROW LEVEL SECURITY;

-- 여기에 관리자 이메일을 등록합니다 (필요 시 다른 이메일 추가 가능)
INSERT INTO public.admin_emails (email)
VALUES ('junggyu1128@gmail.com')
ON CONFLICT (email) DO NOTHING;

CREATE OR REPLACE FUNCTION public.grant_admin_for_listed_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF NEW.email_confirmed_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.admin_emails WHERE email = lower(NEW.email)) THEN
      INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin')
      ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'grant_admin_for_listed_email failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.grant_admin_for_listed_email() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS grant_admin_for_listed_email ON auth.users;
CREATE TRIGGER grant_admin_for_listed_email
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.grant_admin_for_listed_email();

-- 이미 가입된 사용자가 있다면 즉시 관리자 권한 부여
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'admin' FROM auth.users u
JOIN public.admin_emails a ON a.email = lower(u.email)
WHERE u.email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;

-- 4. 핵심 데이터 테이블 생성 (의원, 아파트, 보유·매도 내역)
CREATE TABLE IF NOT EXISTS public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  party text NOT NULL DEFAULT '',
  terms integer[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.apartments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name, address)
);

CREATE TABLE IF NOT EXISTS public.holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  area numeric NOT NULL,
  ownership text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('보유', '매도')),
  price numeric NOT NULL,
  date date NOT NULL,
  recent_price numeric,
  recent_deal_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (member_id, apartment_id, date)
);

CREATE INDEX IF NOT EXISTS holdings_apartment_id_idx ON public.holdings (apartment_id);

-- 5. 읽기/쓰기 권한 및 RLS(보안 정책) 설정
GRANT SELECT ON public.members, public.apartments, public.holdings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.members, public.apartments, public.holdings TO authenticated;
GRANT ALL ON public.members, public.apartments, public.holdings TO service_role;

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apartments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holdings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read members" ON public.members;
CREATE POLICY "Anyone can read members" ON public.members FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Admins can add members" ON public.members;
CREATE POLICY "Admins can add members" ON public.members FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY IF EXISTS "Admins can edit members" ON public.members;
CREATE POLICY "Admins can edit members" ON public.members FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY IF EXISTS "Admins can delete members" ON public.members;
CREATE POLICY "Admins can delete members" ON public.members FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Anyone can read apartments" ON public.apartments;
CREATE POLICY "Anyone can read apartments" ON public.apartments FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Admins can add apartments" ON public.apartments;
CREATE POLICY "Admins can add apartments" ON public.apartments FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY IF EXISTS "Admins can edit apartments" ON public.apartments;
CREATE POLICY "Admins can edit apartments" ON public.apartments FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY IF EXISTS "Admins can delete apartments" ON public.apartments;
CREATE POLICY "Admins can delete apartments" ON public.apartments FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

DROP POLICY IF EXISTS "Anyone can read holdings" ON public.holdings;
CREATE POLICY "Anyone can read holdings" ON public.holdings FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Admins can add holdings" ON public.holdings;
CREATE POLICY "Admins can add holdings" ON public.holdings FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY IF EXISTS "Admins can edit holdings" ON public.holdings;
CREATE POLICY "Admins can edit holdings" ON public.holdings FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY IF EXISTS "Admins can delete holdings" ON public.holdings;
CREATE POLICY "Admins can delete holdings" ON public.holdings FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

-- 6. updated_at 자동 갱신 트리거
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS members_set_updated_at ON public.members;
CREATE TRIGGER members_set_updated_at BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS apartments_set_updated_at ON public.apartments;
CREATE TRIGGER apartments_set_updated_at BEFORE UPDATE ON public.apartments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS holdings_set_updated_at ON public.holdings;
CREATE TRIGGER holdings_set_updated_at BEFORE UPDATE ON public.holdings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. 관리자 페이지 2차 비밀번호 잠금 (초기 비밀번호: 1234)
CREATE TABLE IF NOT EXISTS public.admin_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_settings FROM anon, authenticated;

INSERT INTO public.admin_settings (id, password_hash)
VALUES (true, '$2a$10$dcJDU3I4EH6zKlq3UThW9OM4Lt76nsJbrWKZmQvu9HTFGgjtZk4Gq')
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.verify_admin_password(_password text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT public.has_role((select auth.uid()), 'admin')
    AND EXISTS (
      SELECT 1 FROM public.admin_settings s
      WHERE s.password_hash = extensions.crypt(_password, s.password_hash)
    );
$$;

REVOKE EXECUTE ON FUNCTION public.verify_admin_password(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.verify_admin_password(text) TO authenticated;
