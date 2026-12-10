## Project rules
- Kakao Maps SDK (with `libraries=services`) is loaded at runtime inside `useEffect` in `src/components/KakaoMap.tsx` (never imported or touched at module scope): it is browser-only and must not break SSR.
- Map bubbles are plain DOM nodes styled by `.price-bubble` in `src/styles.css`: Kakao custom overlays render outside React.
- App data lives in Supabase tables `members`, `apartments`, `holdings`; the browser reads it via `datasetQuery` (`src/lib/holdings-data.ts`) and views use only the pure helpers in `src/lib/holdings.ts`, which take a `Dataset`.
- Data tables are public-read; writes are allowed only by RLS `has_role(auth.uid(), 'admin')`.
- Signed-in pages live under `src/routes/_authenticated/` (client-only gate, redirects to `/auth`); sign-in is Email + Password via `supabase.auth.signInWithPassword`.
- `geocodeAddress(address, apartmentName)` is exported from `KakaoMap.tsx` (using Kakao Places keyword search for complex names with Geocoder fallback) and called only from event handlers.
- Recent trade prices: MOLIT fetch in `real-price.server.ts` (`RTMSDataSvcAptTradeDev`), admin-only `updateRecentPrices` server function (`real-price.functions.ts`).
