import { createServerFn } from "@tanstack/react-start";
import * as XLSX from "xlsx";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface AnnualAssetImportResult {
  error: string | null;
  dryRun: boolean;
  totalRows: number;
  parsedRows: number;
  matchedMembers: number;
  newMembers: number;
  matchedApartments: number;
  newApartments: number;
  upsertedHoldings: number;
  skippedRows: number;
  preview: {
    memberName: string;
    party: string;
    aptName: string;
    address: string;
    area: number;
    price: number;
    status: "보유" | "매도" | "퇴직 시 보유";
  }[];
}

const COLUMN_HINTS = {
  member: ["의원명", "성명", "이름", "신고인"],
  party: ["정당", "소속정당", "소속"],
  terms: ["대수", "임기", "역대"],
  address: ["소재지", "주소", "법정동"],
  apt: ["아파트명", "단지명", "건물명", "재산명세"],
  area: ["전용면적", "면적", "㎡"],
  price: ["현재가액", "신고가", "가액", "종전가액"],
  status: ["변동", "보유여부", "구분", "비고"],
} as const;

function findHeaderKey(keys: string[], hints: readonly string[]): string | null {
  for (const h of hints) {
    const found = keys.find((k) => k.replace(/\s+/g, "").includes(h));
    if (found) return found;
  }
  return null;
}

function parseNumber(raw: unknown): number {
  const cleaned = String(raw ?? "")
    .replace(/,/g, "")
    .replace(/[^0-9.\-]/g, "")
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseTerms(raw: unknown, fallbackTerm: number): number[] {
  const matches = String(raw ?? "").match(/\d+/g);
  if (!matches || matches.length === 0) return [fallbackTerm];
  return [...new Set(matches.map(Number).filter((x) => x > 0 && x < 100))].sort((a, b) => a - b);
}

function cleanMemberName(raw: string): string {
  return raw.replace(/\(.*?\)/g, "").trim();
}

export const importAnnualAssetExcel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        fileName: z.string().min(1),
        fileBase64: z.string().min(1),
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dryRun: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<AnnualAssetImportResult> => {
    const empty: AnnualAssetImportResult = {
      error: null,
      dryRun: data.dryRun,
      totalRows: 0,
      parsedRows: 0,
      matchedMembers: 0,
      newMembers: 0,
      matchedApartments: 0,
      newApartments: 0,
      upsertedHoldings: 0,
      skippedRows: 0,
      preview: [],
    };

    const { supabase, userId } = context;

    // 1) 관리자 권한 확인
    const role = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (role.error || role.data !== true) {
      return { ...empty, error: "관리자만 정기재산신고 파일을 업로드할 수 있습니다." };
    }

    // 2) 엑셀/CSV Base64 디코딩 및 파싱
    let rows: Record<string, unknown>[] = [];
    try {
      const buffer = Buffer.from(data.fileBase64, "base64");
      const wb = XLSX.read(buffer, { type: "buffer" });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) return { ...empty, error: "시트가 비어 있습니다." };
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet]!, {
        defval: "",
      });
    } catch {
      return { ...empty, error: "엑셀/CSV 파일을 읽지 못했습니다. 파일 형식을 확인해 주세요." };
    }

    if (rows.length === 0) {
      return { ...empty, error: "파일에 데이터 행이 없습니다." };
    }

    const keys = Object.keys(rows[0] ?? {});
    const col = {
      member: findHeaderKey(keys, COLUMN_HINTS.member),
      party: findHeaderKey(keys, COLUMN_HINTS.party),
      terms: findHeaderKey(keys, COLUMN_HINTS.terms),
      address: findHeaderKey(keys, COLUMN_HINTS.address),
      apt: findHeaderKey(keys, COLUMN_HINTS.apt),
      area: findHeaderKey(keys, COLUMN_HINTS.area),
      price: findHeaderKey(keys, COLUMN_HINTS.price),
      status: findHeaderKey(keys, COLUMN_HINTS.status),
    };

    if (!col.member || !col.apt) {
      return {
        ...empty,
        error: "필수 컬럼(의원명, 아파트명)을 찾지 못했습니다. 엑셀 헤더를 확인해 주세요.",
      };
    }

    // 3) 기존 members, apartments 조회 (전직/현직 최신 대수 파악)
    const [{ data: existingMembers }, { data: existingApts }] = await Promise.all([
      supabase.from("members").select("id, name, party, terms"),
      supabase.from("apartments").select("id, name, address"),
    ]);

    const memberByName = new Map<
      string,
      { id: string; name: string; party: string | null; terms: number[] }
    >();
    let currentTerm = 22;
    for (const m of existingMembers ?? []) {
      const terms = Array.isArray(m.terms) ? m.terms.map(Number) : [];
      for (const t of terms) if (t > currentTerm) currentTerm = t;
      memberByName.set(cleanMemberName(m.name), {
        id: m.id,
        name: m.name,
        party: m.party,
        terms,
      });
    }

    const aptByKey = new Map<string, string>();
    for (const a of existingApts ?? []) {
      aptByKey.set(`${a.name.trim()}||${a.address.trim()}`, a.id);
    }

    // 4) 행 정규화
    const parsedItems: {
      memberName: string;
      party: string;
      terms: number[] | null;
      aptName: string;
      address: string;
      area: number;
      price: number;
      status: "보유" | "매도" | "퇴직 시 보유";
    }[] = [];

    let skipped = 0;
    for (const r of rows) {
      const memberName = cleanMemberName(String(r[col.member] ?? ""));
      const aptName = String(r[col.apt] ?? "").trim();
      const address = col.address ? String(r[col.address] ?? "").trim() : "";
      if (!memberName || !aptName) {
        skipped += 1;
        continue;
      }

      const party = col.party ? String(r[col.party] ?? "").trim() : "";
      const terms = col.terms && String(r[col.terms] ?? "").trim()
        ? parseTerms(r[col.terms], currentTerm)
        : null;
      const area = col.area ? parseNumber(r[col.area]) : 0;
      const price = col.price ? parseNumber(r[col.price]) : 0;
      const statusRaw = col.status ? String(r[col.status] ?? "").trim() : "";

      const existingM = memberByName.get(memberName);
      const effectiveTerms = terms ?? existingM?.terms ?? [currentTerm];
      const isCurrent = Math.max(...effectiveTerms, 0) >= currentTerm;

      let status: "보유" | "매도" | "퇴직 시 보유" = isCurrent ? "보유" : "퇴직 시 보유";
      if (statusRaw.includes("매도") || statusRaw.includes("처분")) {
        status = "매도";
      }

      parsedItems.push({
        memberName,
        party,
        terms,
        aptName,
        address,
        area,
        price,
        status,
      });
    }

    const result: AnnualAssetImportResult = {
      ...empty,
      totalRows: rows.length,
      parsedRows: parsedItems.length,
      skippedRows: skipped,
      preview: parsedItems.slice(0, 15).map((p) => ({
        memberName: p.memberName,
        party: p.party,
        aptName: p.aptName,
        address: p.address,
        area: p.area,
        price: p.price,
        status: p.status,
      })),
    };

    // 사전 검증(Dry Run) 모드면 카운트만 계산하고 DB는 건드리지 않음
    if (data.dryRun) {
      const seenM = new Set<string>();
      const seenA = new Set<string>();
      for (const p of parsedItems) {
        if (!seenM.has(p.memberName)) {
          seenM.add(p.memberName);
          if (memberByName.has(p.memberName)) result.matchedMembers += 1;
          else result.newMembers += 1;
        }
        const aKey = `${p.aptName}||${p.address}`;
        if (!seenA.has(aKey)) {
          seenA.add(aKey);
          if (aptByKey.has(aKey)) result.matchedApartments += 1;
          else result.newApartments += 1;
        }
      }
      return result;
    }

    // 5) 실제 DB 반영 (members -> apartments -> holdings)
    for (const p of parsedItems) {
      let m = memberByName.get(p.memberName);
      if (!m) {
        const { data: inserted, error } = await supabase
          .from("members")
          .insert({
            name: p.memberName,
            party: p.party || "무소속/미분류",
            terms: p.terms ?? [currentTerm],
          })
          .select("id, name, party, terms")
          .single();
        if (error || !inserted) continue;
        m = {
          id: inserted.id,
          name: inserted.name,
          party: inserted.party,
          terms: Array.isArray(inserted.terms) ? inserted.terms.map(Number) : [currentTerm],
        };
        memberByName.set(p.memberName, m);
        result.newMembers += 1;
      } else {
        result.matchedMembers += 1;
        const patch: { party?: string; terms?: number[] } = {};
        if (p.party && p.party !== m.party) patch.party = p.party;
        if (p.terms) {
          const mergedTerms = [...new Set([...m.terms, ...p.terms])].sort((a, b) => a - b);
          if (mergedTerms.length !== m.terms.length) patch.terms = mergedTerms;
        }
        if (Object.keys(patch).length > 0) {
          await supabase.from("members").update(patch).eq("id", m.id);
          if (patch.party) m.party = patch.party;
          if (patch.terms) m.terms = patch.terms;
        }
      }

      const aKey = `${p.aptName}||${p.address}`;
      let aptId = aptByKey.get(aKey);
      if (!aptId) {
        const { data: insertedApt } = await supabase
          .from("apartments")
          .insert({
            name: p.aptName,
            address: p.address,
            lat: 37.5665,
            lng: 126.978,
          })
          .select("id")
          .single();
        if (!insertedApt) continue;
        aptId = insertedApt.id;
        aptByKey.set(aKey, aptId);
        result.newApartments += 1;
      } else {
        result.matchedApartments += 1;
      }

      const { error: hErr } = await supabase.from("holdings").upsert(
        {
          member_id: m.id,
          apartment_id: aptId,
          area: p.area,
          price: p.price,
          status: p.status,
          date: data.reportDate,
        },
        { onConflict: "member_id,apartment_id,date" },
      );
      if (!hErr) result.upsertedHoldings += 1;
    }

    return result;
  });
