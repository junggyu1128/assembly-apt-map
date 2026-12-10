ALTER TABLE public.holdings
  ADD COLUMN recent_price numeric,
  ADD COLUMN recent_deal_date date;
COMMENT ON COLUMN public.holdings.recent_price IS '최근 실거래가 (만원 단위), 국토교통부 실거래가 자료';
COMMENT ON COLUMN public.holdings.recent_deal_date IS '최근 실거래 계약일';