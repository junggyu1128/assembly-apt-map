CREATE TABLE public.admin_emails (
  email text PRIMARY KEY
);
GRANT ALL ON public.admin_emails TO service_role;
ALTER TABLE public.admin_emails ENABLE ROW LEVEL SECURITY;
INSERT INTO public.admin_emails (email) VALUES ('junggyu1128@gmail.com');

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

CREATE TRIGGER grant_admin_for_listed_email
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.grant_admin_for_listed_email();

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'admin' FROM auth.users u
JOIN public.admin_emails a ON a.email = lower(u.email)
WHERE u.email_confirmed_at IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;