# 정치인따라강남가자 (독립 배포판)

대한민국 국회의원 보유·매도 아파트 현황을 카카오 지도와 의원별 이력으로 보여주는 모바일 웹 서비스입니다.

## 배포 및 설정 방법
1. **Supabase**: `supabase.com` 새 프로젝트 생성 후 `supabase_setup.sql`을 SQL Editor에서 실행합니다.
2. **관리자 계정 생성**: Supabase `Authentication -> Users -> Add user`에서 `junggyu1128@gmail.com`과 원하는 비밀번호를 등록합니다 (`Auto Confirm User` 체크).
3. **Vercel 배포**: GitHub 저장소를 Vercel에 연결하고 아래 환경변수를 입력합니다.
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - `DATA_GO_KR_SERVICE_KEY`
4. **카카오 지도 도메인 등록**: 카카오 개발자 콘솔(`developers.kakao.com`) > 플랫폼 > Web에 배포된 `https://*.vercel.app` 주소를 추가합니다.
