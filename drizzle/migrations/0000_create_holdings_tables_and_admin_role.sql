CREATE TYPE public.app_role AS ENUM ('admin');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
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

CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  party text NOT NULL DEFAULT '',
  terms integer[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.apartments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name, address)
);

CREATE TABLE public.holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  area numeric NOT NULL,
  ownership text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('보유', '매도')),
  price numeric NOT NULL,
  date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (member_id, apartment_id, date)
);
CREATE INDEX holdings_apartment_id_idx ON public.holdings (apartment_id);

GRANT SELECT ON public.members, public.apartments, public.holdings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.members, public.apartments, public.holdings TO authenticated;
GRANT ALL ON public.members, public.apartments, public.holdings TO service_role;

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apartments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holdings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read members" ON public.members FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins can add members" ON public.members FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins can edit members" ON public.members FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins can delete members" ON public.members FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Anyone can read apartments" ON public.apartments FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins can add apartments" ON public.apartments FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins can edit apartments" ON public.apartments FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins can delete apartments" ON public.apartments FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Anyone can read holdings" ON public.holdings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins can add holdings" ON public.holdings FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins can edit holdings" ON public.holdings FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins can delete holdings" ON public.holdings FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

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
CREATE TRIGGER members_set_updated_at BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER apartments_set_updated_at BEFORE UPDATE ON public.apartments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER holdings_set_updated_at BEFORE UPDATE ON public.holdings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.members (id, name, party, terms) VALUES
  ('10000000-0000-4000-8000-000000000001', '김국회', 'A당', '{22}'),
  ('10000000-0000-4000-8000-000000000002', '이의원', 'B당', '{21,22}'),
  ('10000000-0000-4000-8000-000000000003', '박정치', 'A당', '{22}');
INSERT INTO public.apartments (id, name, address, lat, lng) VALUES
  ('20000000-0000-4000-8000-000000000001', '반포자이', '서울 서초구 신반포로 270', 37.5089, 127.0128),
  ('20000000-0000-4000-8000-000000000002', '래미안대치팰리스', '서울 강남구 삼성로51길 37', 37.4945, 127.063),
  ('20000000-0000-4000-8000-000000000003', '마포래미안푸르지오', '서울 마포구 마포대로 195', 37.554, 126.952);
INSERT INTO public.holdings (member_id, apartment_id, area, ownership, status, price, date) VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 84.9, '본인', '보유', 24, '2026-03-27'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 94.5, '부부공동명의(50%)', '보유', 28, '2026-03-27'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 84.6, '배우자', '매도', 18.5, '2025-03-28');