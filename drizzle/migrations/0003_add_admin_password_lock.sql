CREATE TABLE public.admin_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_settings FROM anon, authenticated;
COMMENT ON TABLE public.admin_settings IS '관리자 페이지 비밀번호(bcrypt). 정책이 없어 직접 읽을 수 없고 verify_admin_password 로만 확인합니다.';

INSERT INTO public.admin_settings (id, password_hash)
VALUES (true, '$2a$10$dcJDU3I4EH6zKlq3UThW9OM4Lt76nsJbrWKZmQvu9HTFGgjtZk4Gq');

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