"""
1일 1회 국토교통부 실거래가 API -> Supabase 자동 동기화 스크립트
- 누락(recent_price IS NULL) 단지가 있는 지역: 최근 12개월 전체 재조회
- 모든 단지에 실거래가가 채워진 지역: 최근 2개월 증분 조회
- 화성시(2026년 2월 일반구 신설) 다중 법정동 코드(41590, 41591~41597) 대응
- 3단계 매칭(정확 -> 정규화/별칭 -> 2-gram 유사도)
"""
import os
import re
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
import requests

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
DATA_GO_KR_KEY = os.environ["DATA_GO_KR_SERVICE_KEY"]
FORCE_FULL = os.environ.get("FORCE_FULL", "false").lower() == "true"

SB_HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=minimal",
}

API_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev"

# 주요 시·군·구 법정동 코드(5자리) 및 2026년 화성시 신설 일반구 폴백
DIRECT_LAWD = {
    "서울특별시 종로구": "11110", "서울특별시 중구": "11140", "서울특별시 용산구": "11170",
    "서울특별시 성동구": "11200", "서울특별시 광진구": "11215", "서울특별시 동대문구": "11230",
    "서울특별시 중랑구": "11260", "서울특별시 성북구": "11290", "서울특별시 강북구": "11305",
    "서울특별시 도봉구": "11320", "서울특별시 노원구": "11350", "서울특별시 은평구": "11380",
    "서울특별시 서대문구": "11410", "서울특별시 마포구": "11440", "서울특별시 양천구": "11470",
    "서울특별시 강서구": "11500", "서울특별시 구로구": "11530", "서울특별시 금천구": "11545",
    "서울특별시 영등포구": "11560", "서울특별시 동작구": "11590", "서울특별시 관악구": "11620",
    "서울특별시 서초구": "11650", "서울특별시 강남구": "11680", "서울특별시 송파구": "11710",
    "서울특별시 강동구": "11740",
    "경기도 성남시 분당구": "41135", "경기도 성남시 수정구": "41131", "경기도 성남시 중원구": "41133",
    "경기도 용인시 처인구": "41461", "경기도 용인시 기흥구": "41463", "경기도 용인시 수지구": "41465",
    "경기도 고양시 덕양구": "41281", "경기도 고양시 일산동구": "41285", "경기도 고양시 일산서구": "41287",
    "경기도 수원시 장안구": "41111", "경기도 수원시 권선구": "41113", "경기도 수원시 팔달구": "41115",
    "경기도 수원시 영통구": "41117",
    "경기도 안양시 만안구": "41171", "경기도 안양시 동안구": "41173",
    "인천광역시 미추홀구": "28177", "인천광역시 서구": "28260",
}
HWASEONG_CODES = ["41590", "41591", "41593", "41595", "41597"]


def resolve_codes(address: str) -> list[str]:
    s = re.sub(r"\s+", " ", (address or "").strip())
    s = re.sub(r"([가-힣]+시)([가-힣]+구)", r"\1 \2", s)
    s = re.sub(r"인천(?:광역시)?\s+남구", "인천광역시 미추홀구", s)
    if "화성시" in s:
        if "만세구" in s:
            return ["41591", "41590"]
        if "효행구" in s:
            return ["41593", "41590"]
        if "병점구" in s:
            return ["41595", "41590"]
        if "동탄구" in s:
            return ["41597", "41590"]
        return list(HWASEONG_CODES)
    for prefix, code in DIRECT_LAWD.items():
        if s.startswith(prefix):
            return [code]
    return []


def canonicalize(name: str) -> str:
    s = (name or "").lower()
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"^\d+/\d+\s+", "", s)
    s = re.sub(r"^(?:[가-힣]+구\s+)?[가-힣0-9]+(?:동[0-9]*가?|읍|면|리)\s+(?:산\s*)?\d*(?:-\d+)?\s*", "", s)
    s = re.sub(r"^산\s+", "", s)
    s = re.sub(r"^(?:행정리|삼계리|하귀\d*리)(?=[가-힣])", "", s)
    s = re.sub(r"^(?:dmc|디엠씨)\s*", "", s)
    s = re.sub(r"e[\s\-·_]*편한세상|이[\s\-·_]*편한세상", "e편한세상", s)
    s = re.sub(r"i['’\s\-]*park|아이[\s\-·]*파크", "아이파크", s)
    s = re.sub(r"포스코\s*더\s*[#샵샾삽]", "더샵", s)
    s = re.sub(r"the\s*#|더[\s\-·]*[샵샾삽]", "더샵", s)
    s = re.sub(r"sk[\s\-·]*view|에스케이[\s\-·]*뷰|sk[\s\-·]*뷰", "sk뷰", s)
    s = re.sub(r"s[\s\-·]*class|s[\s\-·]*클래스|에스[\s\-·]*클래스", "s클래스", s)
    s = re.sub(r"휴먼시아|휴먼", "휴먼", s)
    s = re.sub(r"일상요진", "일산요진", s)
    s = re.sub(r"멘션", "맨션", s)
    s = re.sub(r"(?:아파트|apt|타운|빌리지|건물)$", "", s)
    s = re.sub(r"[\s\-·.,'’]", "", s)
    return s.strip()


def bigram_jaccard(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    ba = {a[i:i+2] for i in range(max(len(a)-1, 1))}
    bb = {b[i:i+2] for i in range(max(len(b)-1, 1))}
    inter = len(ba & bb)
    union = len(ba | bb)
    return inter / union if union else 0.0


def recent_months(count: int) -> list[str]:
    now = datetime.now(timezone(timedelta(hours=9)))
    y, m = now.year, now.month
    out = []
    for _ in range(count):
        out.append(f"{y:04d}{m:02d}")
        m -= 1
        if m == 0:
            y -= 1
            m = 12
    return out


def fetch_month_trades(lawd_cd: str, deal_ymd: str) -> list[dict]:
    params = {
        "serviceKey": DATA_GO_KR_KEY,
        "LAWD_CD": lawd_cd,
        "DEAL_YMD": deal_ymd,
        "numOfRows": 1000,
        "pageNo": 1,
    }
    for attempt in range(3):
        try:
            r = requests.get(API_URL, params=params, timeout=20)
            if r.status_code == 429:
                time.sleep(1.5 * (attempt + 1))
                continue
            r.raise_for_status()
            root = ET.fromstring(r.text)
            trades = []
            for item in root.findall(".//item"):
                apt_nm = (item.findtext("aptNm") or "").strip()
                amt_raw = (item.findtext("dealAmount") or "").replace(",", "").strip()
                area_raw = (item.findtext("excluUseAr") or "").strip()
                yr = (item.findtext("dealYear") or "").strip()
                mo = (item.findtext("dealMonth") or "").strip().zfill(2)
                dy = (item.findtext("dealDay") or "").strip().zfill(2)
                flr = (item.findtext("floor") or "").strip()
                if not apt_nm or not amt_raw or not area_raw or not yr:
                    continue
                trades.append({
                    "name": apt_nm,
                    "price": int(amt_raw),
                    "area": float(area_raw),
                    "date": f"{yr}-{mo}-{dy}",
                    "floor": int(flr) if flr.lstrip("-").isdigit() else None,
                })
            return trades
        except Exception:
            if attempt == 2:
                return []
            time.sleep(1.0 * (attempt + 1))
    return []


def sb_get(path: str) -> list[dict]:
    rows = []
    offset = 0
    page = 1000
    while True:
        sep = "&" if "?" in path else "?"
        r = requests.get(
            f"{SUPABASE_URL}/rest/v1/{path}{sep}limit={page}&offset={offset}",
            headers=SB_HEADERS,
            timeout=25,
        )
        r.raise_for_status()
        batch = r.json()
        if not batch:
            break
        rows.extend(batch)
        if len(batch) < page:
            break
        offset += page
    return rows


def main():
    print("[1/4] Supabase 아파트·보유내역 조회 중...")
    apartments = sb_get("apartments?select=id,name,address")
    holdings = sb_get("holdings?select=id,apartment_id,area,recent_price,recent_deal_date")

    missing_apts = {h["apartment_id"] for h in holdings if not h.get("recent_price")}
    by_code: dict[str, list[dict]] = {}
    for a in apartments:
        for code in resolve_codes(a.get("address", "")):
            by_code.setdefault(code, []).append(a)

    months_12 = recent_months(12)
    months_2 = months_12[:2]

    print(f"[2/4] 대상 지역 {len(by_code)}곳 실거래가 수집 시작 (force_full={FORCE_FULL})...")
    updated_count = 0
    for code, apt_list in sorted(by_code.items()):
        needs_full = FORCE_FULL or any(a["id"] in missing_apts for a in apt_list)
        target_months = months_12 if needs_full else months_2
        trades = []
        for ym in target_months:
            trades.extend(fetch_month_trades(code, ym))
            time.sleep(0.08)

        if not trades:
            continue

        # 단지별 최신 거래 매칭
        for apt in apt_list:
            c_apt = canonicalize(apt["name"])
            matched = [t for t in trades if canonicalize(t["name"]) == c_apt or (len(c_apt) >= 3 and c_apt in canonicalize(t["name"]))]
            if not matched:
                best_nm, best_sc = "", 0.0
                for t in trades:
                    sc = bigram_jaccard(c_apt, canonicalize(t["name"]))
                    if sc > best_sc:
                        best_sc, best_nm = sc, t["name"]
                if best_sc >= 0.45:
                    bc = canonicalize(best_nm)
                    matched = [t for t in trades if canonicalize(t["name"]) == bc]
            if not matched:
                continue

            apt_holdings = [h for h in holdings if h["apartment_id"] == apt["id"]]
            for h in apt_holdings:
                area = float(h.get("area") or 0)
                pool = [t for t in matched if abs(t["area"] - area) <= 15] or matched
                latest = max(pool, key=lambda x: x["date"])
                prev_dt = h.get("recent_deal_date") or ""
                if latest["date"] >= prev_dt and latest["price"] != h.get("recent_price"):
                    r = requests.patch(
                        f"{SUPABASE_URL}/rest/v1/holdings?id=eq.{h['id']}",
                        headers=SB_HEADERS,
                        json={"recent_price": latest["price"], "recent_deal_date": latest["date"]},
                        timeout=15,
                    )
                    if r.ok:
                        updated_count += 1

    print(f"[완료] 실거래가 자동 갱신 건수: {updated_count}건")


if __name__ == "__main__":
    main()
