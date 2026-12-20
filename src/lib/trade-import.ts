import type { Apartment } from "@/data/holdings";
import { supabase } from "@/integrations/supabase/client";
import { decodeCsv, parseCsv } from "@/lib/csv-import";
import { isExcelFile, readExcelTable } from "@/lib/excel-import";
import { extractDongFromAddress, nameSimilarity } from "@/lib/real-price";

export interface TradeImportRow {
  apartmentId: string;
  apartmentName: string;
  dealDate: string;
  area: number;
  price: number;
  floor: number | null;
}

export interface TradeImportSummary {
  totalRowsRead: number;
  matchedRows: TradeImportRow[];
  matchedApartmentsCount: number;
  unmatchedSample: string[];
  error?: string;
}

function cleanNum(raw: string): number | null {
  const s = raw.replace(/[\s,원㎡층]/g, "");
  if (!s || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normalizeDateStr(ymRaw: string, dayRaw?: string): string | null {
  const ym = ymRaw.replace(/[^0-9]/g, "");
  if (ym.length === 8) {
    return `${ym.slice(0, 4)}-${ym.slice(4, 6)}-${ym.slice(6, 8)}`;
  }
  if (ym.length === 6 && dayRaw) {
    const d = dayRaw.replace(/[^0-9]/g, "").padStart(2, "0");
    if (d.length === 2 && Number(d) >= 1 && Number(d) <= 31) {
      return `${ym.slice(0, 4)}-${ym.slice(4, 6)}-${d}`;
    }
  }
  return null;
}

/**
 * 국토교통부 실거래가 공개시스템(rt.molit.go.kr)에서 내려받은 아파트 매매 CSV/Excel 파일을 읽어
 * 우리 DB에 등록된 국회의원 보유 아파트(930개 단지)와 일치하는 거래만 추출합니다.
 */
export async function parseMolitTradeFiles(
  files: File[],
  apartments: Apartment[],
): Promise<TradeImportSummary> {
  // 법정동별로 DB 아파트 인덱싱
  const aptsByDong = new Map<string, Apartment[]>();
  for (const apt of apartments) {
    const dong = extractDongFromAddress(apt.address) ?? "";
    const list = aptsByDong.get(dong) ?? [];
    list.push(apt);
    aptsByDong.set(dong, list);
  }

  let totalRowsRead = 0;
  const dedup = new Map<string, TradeImportRow>();
  const matchedAptIds = new Set<string>();
  const unmatchedSet = new Set<string>();
  const matchMemo = new Map<string, Apartment | null>();

  for (const file of files) {
    const buffer = await file.arrayBuffer();
    const table = isExcelFile(file.name)
      ? await readExcelTable(buffer)
      : parseCsv(decodeCsv(buffer));

    // 국토부 CSV 상단 안내문(약 15줄) 건너뛰고 실제 헤더 줄('단지명' & '거래금액' 포함) 찾기
    let headerIdx = -1;
    for (let i = 0; i < Math.min(table.length, 30); i++) {
      const row = table[i] ?? [];
      const joined = row.map((c) => c.replace(/\s+/g, "")).join("|");
      if ((joined.includes("단지명") || joined.includes("아파트")) && joined.includes("거래금액")) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) continue;

    const header = (table[headerIdx] ?? []).map((h) => h.replace(/\s+/g, ""));
    const colIdx = (candidates: string[]) =>
      header.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

    const iSigun = colIdx(["시군구"]);
    const iBunji = colIdx(["번지"]);
    const iDong = colIdx(["법정동", "읍면동"]);
    const iName = colIdx(["단지명", "아파트명", "아파트"]);
    const iArea = colIdx(["전용면적"]);
    const iYm = colIdx(["계약년월", "계약일"]);
    const iDay = colIdx(["계약일"]);
    const iPrice = colIdx(["거래금액"]);
    const iFloor = colIdx(["층"]);
    const iCancel = colIdx(["해제사유발생일"]);

    if (iName === -1 || iArea === -1 || iPrice === -1 || iYm === -1) continue;

    for (let r = headerIdx + 1; r < table.length; r++) {
      const cells = table[r] ?? [];
      if (cells.length < 4) continue;

      // 계약 해제(취소)된 거래 제외
      if (iCancel !== -1 && (cells[iCancel] ?? "").trim() !== "") continue;

      const aptName = (cells[iName] ?? "").trim();
      if (!aptName) continue;
      totalRowsRead += 1;

      const area = cleanNum(cells[iArea] ?? "");
      const price = cleanNum(cells[iPrice] ?? "");
      const ymVal = cells[iYm] ?? "";
      const dayVal = iDay !== -1 && iDay !== iYm ? cells[iDay] : undefined;
      const dealDate = normalizeDateStr(ymVal, dayVal);
      const floor = iFloor !== -1 ? cleanNum(cells[iFloor] ?? "") : null;

      if (!area || area <= 0 || !price || price <= 0 || !dealDate) continue;

      // 법정동 추출
      let dong = "";
      if (iDong !== -1 && (cells[iDong] ?? "").trim()) {
        dong = (cells[iDong] ?? "").trim();
      } else if (iSigun !== -1 && (cells[iSigun] ?? "").trim()) {
        const sigunTokens = (cells[iSigun] ?? "").trim().split(/\s+/);
        dong = sigunTokens[sigunTokens.length - 1] ?? "";
      }

      const memoKey = `${dong}|${aptName}`;
      let matchedApt = matchMemo.get(memoKey);
      if (matchedApt === undefined) {
        const candidates = dong ? (aptsByDong.get(dong) ?? []) : apartments;
        let bestApt: Apartment | null = null;
        let bestScore = 0;
        for (const cand of candidates) {
          const sc = nameSimilarity(aptName, cand.name);
          if (sc >= 0.65 && sc > bestScore) {
            bestScore = sc;
            bestApt = cand;
          }
        }
        matchedApt = bestApt;
        matchMemo.set(memoKey, matchedApt);
      }

      if (!matchedApt) {
        if (unmatchedSet.size < 20) unmatchedSet.add(`${dong} ${aptName}`.trim());
        continue;
      }

      matchedAptIds.add(matchedApt.id);
      const rowKey = `${matchedApt.id}|${dealDate}|${area}|${price}|${floor ?? ""}`;
      dedup.set(rowKey, {
        apartmentId: matchedApt.id,
        apartmentName: matchedApt.name,
        dealDate,
        area,
        price,
        floor: floor !== null ? Math.round(floor) : null,
      });
    }
  }

  return {
    totalRowsRead,
    matchedRows: [...dedup.values()],
    matchedApartmentsCount: matchedAptIds.size,
    unmatchedSample: [...unmatchedSet],
  };
}

/** 추출된 실거래 데이터를 Supabase `apartment_trades` 테이블에 500건씩 일괄 저장합니다. */
export async function saveMolitTrades(
  rows: TradeImportRow[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const BATCH = 500;
  for (let i = 0; i < rows.length; i += BATCH) {
    onProgress?.(i, rows.length);
    const slice = rows.slice(i, i + BATCH).map((r) => ({
      apartment_id: r.apartmentId,
      deal_date: r.dealDate,
      area: r.area,
      price: r.price,
      floor: r.floor,
    }));
    const { error } = await supabase
      .from("apartment_trades")
      .upsert(slice, { onConflict: "apartment_id,deal_date,area,price,floor", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  // 신규/수정된 거래가 반영된 단지들만 월별 차트 요약 캐시를 증분 갱신합니다.
  const uniqueAptIds = [...new Set(rows.map((r) => r.apartmentId))];
  for (const aptId of uniqueAptIds) {
    try {
      await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<unknown> })
        .rpc("refresh_apartment_chart_cache", { target_apt_id: aptId });
    } catch {
      // ignore cache refresh error
    }
  }
  onProgress?.(rows.length, rows.length);
  return rows.length;
}
