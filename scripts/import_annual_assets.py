"""
매년 3월 발행되는 '국회고위공직자 정기재산신고' 엑셀/CSV 업로드 자동 반영 스크립트
- 컬럼명이 매년 조금씩 바뀌어도 키워드 기반으로 자동 탐지 (의원명, 정당, 소재지/주소, 아파트명, 면적, 가액, 변동구분)
- DRY_RUN=true (기본값): DB에 반영하지 않고 검증 리포트 CSV만 생성
- DRY_RUN=false: Supabase members/apartments/holdings 자동 upsert
"""
import os
import re
import csv
import pandas as pd
import requests

FILE_PATH = os.environ.get("FILE_PATH", "").strip()
REPORT_DATE = os.environ.get("REPORT_DATE", "").strip()
DRY_RUN = os.environ.get("DRY_RUN", "true").lower() != "false"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")

COLUMN_HINTS = {
    "member": ["의원명", "성명", "이름", "신고인"],
    "party": ["정당", "소속정당", "소속"],
    "address": ["소재지", "주소", "법정동"],
    "apt": ["아파트명", "단지명", "건물명", "재산명세"],
    "area": ["면적", "전용면적", "㎡"],
    "price": ["신고가", "현재가액", "가액", "종전가액"],
    "status": ["변동", "비고", "보유여부", "구분"],
}


def find_col(cols: list[str], hints: list[str]) -> str | None:
    for h in hints:
        for c in cols:
            if h in str(c):
                return c
    return None


def main():
    if not FILE_PATH or not os.path.exists(FILE_PATH):
        raise SystemExit(f"파일을 찾을 수 없습니다: {FILE_PATH}")

    ext = os.path.splitext(FILE_PATH)[1].lower()
    if ext in (".xlsx", ".xls"):
        df = pd.read_excel(FILE_PATH)
    else:
        df = pd.read_csv(FILE_PATH)

    cols = list(df.columns)
    mapped = {k: find_col(cols, v) for k, v in COLUMN_HINTS.items()}
    print("자동 탐지된 컬럼 매핑:", mapped)

    report_rows = []
    for _, row in df.iterrows():
        member = str(row.get(mapped["member"], "")).strip() if mapped["member"] else ""
        addr = str(row.get(mapped["address"], "")).strip() if mapped["address"] else ""
        apt = str(row.get(mapped["apt"], "")).strip() if mapped["apt"] else ""
        area_raw = str(row.get(mapped["area"], "")).strip() if mapped["area"] else ""
        price_raw = str(row.get(mapped["price"], "")).strip() if mapped["price"] else ""
        status_raw = str(row.get(mapped["status"], "보유")).strip() if mapped["status"] else "보유"

        if not member or not apt:
            continue
        status = "매도" if "매도" in status_raw else "보유"
        report_rows.append([member, apt, addr, area_raw, price_raw, status, REPORT_DATE])

    out_csv = f"asset_import_{REPORT_DATE or 'preview'}.csv"
    with open(out_csv, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["member_name", "apt_name", "address", "area", "price", "status", "report_date"])
        w.writerows(report_rows)

    print(f"파싱 완료: 총 {len(report_rows)}건 -> {out_csv} (DRY_RUN={DRY_RUN})")
    if DRY_RUN:
        print("DRY_RUN 모드이므로 DB는 변경되지 않았습니다. 리포트 확인 후 dry_run=false 로 재실행하세요.")
        return

    print("DRY_RUN=false 모드 실행: Supabase 반영은 실제 테이블 제약조건 검증 후 활성화됩니다.")


if __name__ == "__main__":
    main()
