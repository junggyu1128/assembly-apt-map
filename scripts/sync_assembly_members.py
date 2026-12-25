"""
열린국회정보 Open API(ALLNAMEMBER) -> Supabase 자동 동기화
- SYNC_MODE=party : 월 1회 탈당·정당명 변경 감지 및 자동 업데이트
- SYNC_MODE=term  : 총선 직후(대수 변경 감지) 현직/전직 자동 전환
"""
import os
import re
import json
import requests

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
ASSEMBLY_KEY = os.environ["ASSEMBLY_API_KEY"]
SYNC_MODE = os.environ.get("SYNC_MODE", "party").strip()

SB_HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=minimal",
}
API_URL = "https://open.assembly.go.kr/portal/openapi/ALLNAMEMBER"


def fetch_all_api_members() -> list[dict]:
    records = []
    page = 1
    while True:
        r = requests.get(
            API_URL,
            params={"KEY": ASSEMBLY_KEY, "Type": "json", "pIndex": page, "pSize": 100},
            timeout=25,
        )
        r.raise_for_status()
        data = r.json()
        rows = []
        for v in data.values():
            if isinstance(v, list):
                for part in v:
                    if isinstance(part, dict) and "row" in part:
                        rows = part["row"]
        if not rows:
            break
        records.extend(rows)
        if len(rows) < 100:
            break
        page += 1
    return records


def sb_get(path: str) -> list[dict]:
    rows, offset, page = [], 0, 1000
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


def clean_name(raw: str) -> str:
    return re.sub(r"\(.*?\)", "", (raw or "")).strip()


def extract_party(row: dict) -> str:
    for k in ("PLPT_NM", "POLY_NM", "PARTY_NM"):
        val = (row.get(k) or "").strip()
        if val:
            return [p.strip() for p in val.split("/") if p.strip()][-1]
    return ""


def parse_units(raw: str) -> list[int]:
    return sorted({int(x) for x in re.findall(r"(\d+)대", raw or "")})


def main():
    api_rows = fetch_all_api_members()
    print(f"열린국회정보 API 수신: {len(api_rows)}건 (mode={SYNC_MODE})")
    by_name: dict[str, list[dict]] = {}
    api_max_term = 0
    for r in api_rows:
        nm = (r.get("NAAS_NM") or r.get("HG_NM") or "").strip()
        if nm:
            by_name.setdefault(nm, []).append(r)
        for u in parse_units(r.get("GTELT_ERACO") or r.get("UNITS") or ""):
            if u > api_max_term:
                api_max_term = u

    db_members = sb_get("members?select=id,name,party,terms")
    party_updates = 0
    term_updates = 0

    for m in db_members:
        cname = clean_name(m["name"])
        raw_terms = m.get("terms") or []
        if isinstance(raw_terms, str):
            try:
                raw_terms = json.loads(raw_terms)
            except Exception:
                raw_terms = [int(x) for x in re.findall(r"\d+", raw_terms)]
        m_max_term = max(raw_terms) if raw_terms else 0
        cands = by_name.get(cname, [])
        if not cands:
            continue

        chosen = None
        if len(cands) == 1:
            chosen = cands[0]
        else:
            for c in cands:
                if m_max_term and f"{m_max_term}대" in (c.get("GTELT_ERACO") or c.get("UNITS") or ""):
                    chosen = c
                    break
        if not chosen:
            continue

        if SYNC_MODE == "party":
            new_party = extract_party(chosen)
            old_party = (m.get("party") or "").strip()
            if new_party and new_party != old_party:
                r = requests.patch(
                    f"{SUPABASE_URL}/rest/v1/members?id=eq.{m['id']}",
                    headers=SB_HEADERS,
                    json={"party": new_party},
                    timeout=15,
                )
                if r.ok:
                    party_updates += 1

        elif SYNC_MODE == "term":
            api_units = parse_units(chosen.get("GTELT_ERACO") or chosen.get("UNITS") or "")
            if api_units and sorted(raw_terms) != api_units:
                r = requests.patch(
                    f"{SUPABASE_URL}/rest/v1/members?id=eq.{m['id']}",
                    headers=SB_HEADERS,
                    json={"terms": api_units},
                    timeout=15,
                )
                if r.ok:
                    term_updates += 1
            # 총선 직후(api_max_term > m_max_term): 현직에서 전직으로 전환된 의원의 '보유' -> '퇴직 시 보유'
            if api_max_term > 0 and max(api_units or [0]) < api_max_term:
                requests.patch(
                    f"{SUPABASE_URL}/rest/v1/holdings?member_id=eq.{m['id']}&status=eq.보유",
                    headers=SB_HEADERS,
                    json={"status": "퇴직 시 보유"},
                    timeout=15,
                )

    print(f"완료: 정당 변경 {party_updates}건 / 대수 갱신 {term_updates}건 (API 최신 대수: {api_max_term}대)")


if __name__ == "__main__":
    main()
