import { createServerFn } from "@tanstack/react-start";
import * as XLSX from "xlsx";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface ReleaseItem {
  id: string;
  version_label: string;
  report_date: string;
  file_name: string | null;
  status: "staging" | "published" | "archived" | "discarded";
  total_rows: number;
  valid_rows: number;
  error_rows: number;
  summary: Record<string, unknown>;
  created_at: string;
  published_at: string | null;
}

export interface StageResult {
  error: string | null;
  releaseId: string | null;
  versionLabel: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  preview: {
    rowNo: number;
    memberName: string;
    party: string;
    aptName: string;
    area: number;
    price: number;
    status: "보유" | "매도" | "퇴직 시 보유";
    errorMsg: string | null;
  }[];
}

export interface PublishResult {
  error: string | null;
  releaseId: string;
  upsertedHoldings: number;
  newMembers: number;
  newApartments: number;
  backupCreated: boolean;
}

export interface RollbackResult {
  error: string | null;
  restoredCount: number;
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

async function assertAdmin(supabase: any, userId: string): Promise<string | null> {
  const role = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (role.error || role.data !== true) {
    return "관리자 권한이 필요합니다.";
  }
  return null;
}

/** 1단계: 엑셀/CSV를 임시 테이블(holdings_staging)에 업로드 (라이브 화면 영향 없음) */
export const stageAnnualAssetExcel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        fileName: z.string().min(1),
        fileBase64: z.string().min(1),
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        versionLabel: z.string().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<StageResult> => {
    const { supabase, userId } = context;
    const versionLabel = data.versionLabel?.trim() || `${data.reportDate} 정기재산신고`;
    const authErr = await assertAdmin(supabase, userId);
    if (authErr) {
      return { error: authErr, releaseId: null, versionLabel, totalRows: 0, validRows: 0, errorRows: 0, preview: [] };
    }

    let rows: Record<string, unknown>[] = [];
    try {
      const buffer = Buffer.from(data.fileBase64, "base64");
      const wb = XLSX.read(buffer, { type: "buffer" });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        return { error: "엑셀 시트가 비어 있습니다.", releaseId: null, versionLabel, totalRows: 0, validRows: 0, errorRows: 0, preview: [] };
      }
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet]!, { defval: "" });
    } catch {
      return { error: "엑셀/CSV 파일을 읽지 못했습니다.", releaseId: null, versionLabel, totalRows: 0, validRows: 0, errorRows: 0, preview: [] };
    }

    if (rows.length === 0) {
      return { error: "데이터 행이 없습니다.", releaseId: null, versionLabel, totalRows: 0, validRows: 0, errorRows: 0, preview: [] };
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
      return { error: "필수 컬럼(의원명, 아파트명)을 찾지 못했습니다.", releaseId: null, versionLabel, totalRows: rows.length, validRows: 0, errorRows: rows.length, preview: [] };
    }

    const { data: existingMembers } = await supabase.from("members").select("name, terms");
    let currentTerm = 22;
    const memberTermsMap = new Map<string, number[]>();
    for (const m of existingMembers ?? []) {
      const ts = Array.isArray(m.terms) ? m.terms.map(Number) : [];
      for (const t of ts) if (t > currentTerm) currentTerm = t;
      memberTermsMap.set(cleanMemberName(m.name), ts);
    }

    const stagingRows: any[] = [];
    let validRows = 0;
    let errorRows = 0;

    rows.forEach((r, idx) => {
      const rowNo = idx + 2;
      const memberName = cleanMemberName(String(r[col.member!] ?? ""));
      const aptName = String(r[col.apt!] ?? "").trim();
      const address = col.address ? String(r[col.address] ?? "").trim() : "";
      const party = col.party ? String(r[col.party] ?? "").trim() : "";
      const terms = col.terms && String(r[col.terms] ?? "").trim() ? parseTerms(r[col.terms], currentTerm) : null;
      const area = col.area ? parseNumber(r[col.area]) : 0;
      const price = col.price ? parseNumber(r[col.price]) : 0;
      const statusRaw = col.status ? String(r[col.status] ?? "").trim() : "";

      const errs: string[] = [];
      if (!memberName) errs.push("의원명 누락");
      if (!aptName) errs.push("아파트명 누락");
      if (price < 0) errs.push("가액 음수");
      if (area < 0) errs.push("면적 음수");

      const effectiveTerms = terms ?? memberTermsMap.get(memberName) ?? [currentTerm];
      const isCurrent = Math.max(...effectiveTerms, 0) >= currentTerm;
      let status: "보유" | "매도" | "퇴직 시 보유" = isCurrent ? "보유" : "퇴직 시 보유";
      if (statusRaw.includes("매도") || statusRaw.includes("처분")) status = "매도";

      const errorMsg = errs.length > 0 ? errs.join(", ") : null;
      if (errorMsg) errorRows += 1;
      else validRows += 1;

      stagingRows.push({
        row_no: rowNo,
        member_name: memberName || "(미입력)",
        party: party || null,
        terms,
        apt_name: aptName || "(미입력)",
        address: address || null,
        area,
        price,
        status,
        error_msg: errorMsg,
      });
    });

    const { data: release, error: relErr } = await supabase
      .from("data_releases")
      .insert({
        version_label: versionLabel,
        report_date: data.reportDate,
        file_name: data.fileName,
        status: "staging",
        total_rows: rows.length,
        valid_rows: validRows,
        error_rows: errorRows,
        summary: { columns: col },
      })
      .select("id")
      .single();

    if (relErr || !release) {
      return { error: relErr?.message || "스테이징 릴리즈 생성 실패", releaseId: null, versionLabel, totalRows: rows.length, validRows, errorRows, preview: [] };
    }

    const withRelease = stagingRows.map((s) => ({ ...s, release_id: release.id }));
    const { error: stgErr } = await supabase.from("holdings_staging").insert(withRelease);
    if (stgErr) {
      return { error: stgErr.message, releaseId: release.id, versionLabel, totalRows: rows.length, validRows, errorRows, preview: [] };
    }

    return {
      error: null,
      releaseId: release.id,
      versionLabel,
      totalRows: rows.length,
      validRows,
      errorRows,
      preview: stagingRows.slice(0, 20).map((s) => ({
        rowNo: s.row_no,
        memberName: s.member_name,
        party: s.party ?? "",
        aptName: s.apt_name,
        area: s.area,
        price: s.price,
        status: s.status,
        errorMsg: s.error_msg,
      })),
    };
  });

/** 2단계: 릴리즈 이력 조회 */
export const listAnnualAssetReleases = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ error: string | null; releases: ReleaseItem[] }> => {
    const authErr = await assertAdmin(context.supabase, context.userId);
    if (authErr) return { error: authErr, releases: [] };

    const { data, error } = await context.supabase
      .from("data_releases")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(15);

    if (error) return { error: error.message, releases: [] };
    return { error: null, releases: (data ?? []) as ReleaseItem[] };
  });

/** 3단계: 검증된 스테이징 데이터를 자동 백업 후 사용자 라이브 화면으로 최종 배포 */
export const publishAnnualAssetRelease = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ releaseId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<PublishResult> => {
    const { supabase, userId } = context;
    const authErr = await assertAdmin(supabase, userId);
    if (authErr) {
      return { error: authErr, releaseId: data.releaseId, upsertedHoldings: 0, newMembers: 0, newApartments: 0, backupCreated: false };
    }

    const { data: release } = await supabase
      .from("data_releases")
      .select("*")
      .eq("id", data.releaseId)
      .single();

    if (!release) {
      return { error: "릴리즈를 찾을 수 없습니다.", releaseId: data.releaseId, upsertedHoldings: 0, newMembers: 0, newApartments: 0, backupCreated: false };
    }

    const { data: staged } = await supabase
      .from("holdings_staging")
      .select("*")
      .eq("release_id", data.releaseId)
      .is("error_msg", null);

    if (!staged || staged.length === 0) {
      return { error: "배포할 정상(에러 없음) 데이터가 없습니다.", releaseId: data.releaseId, upsertedHoldings: 0, newMembers: 0, newApartments: 0, backupCreated: false };
    }

    // 배포 직전 라이브 holdings 전체 스냅샷 백업 (롤백용)
    const { data: currentHoldings } = await supabase.from("holdings").select("*");
    const { error: bakErr } = await supabase.from("holdings_backup").insert({
      release_id: data.releaseId,
      snapshot_data: currentHoldings ?? [],
    });
    if (bakErr) {
      return { error: `자동 백업 실패(배포 중단): ${bakErr.message}`, releaseId: data.releaseId, upsertedHoldings: 0, newMembers: 0, newApartments: 0, backupCreated: false };
    }

    const [{ data: existingMembers }, { data: existingApts }] = await Promise.all([
      supabase.from("members").select("id, name, party, terms"),
      supabase.from("apartments").select("id, name, address"),
    ]);

    const memberByName = new Map<string, { id: string; name: string; party: string | null; terms: number[] }>();
    let currentTerm = 22;
    for (const m of existingMembers ?? []) {
      const ts = Array.isArray(m.terms) ? m.terms.map(Number) : [];
      for (const t of ts) if (t > currentTerm) currentTerm = t;
      memberByName.set(cleanMemberName(m.name), { id: m.id, name: m.name, party: m.party, terms: ts });
    }
    const aptByKey = new Map<string, string>();
    for (const a of existingApts ?? []) aptByKey.set(`${a.name.trim()}||${(a.address ?? "").trim()}`, a.id);

    let newMembers = 0;
    let newApartments = 0;
    let upsertedHoldings = 0;

    for (const p of staged) {
      let m = memberByName.get(p.member_name);
      if (!m) {
        const { data: inserted } = await supabase
          .from("members")
          .insert({ name: p.member_name, party: p.party || "무소속/미분류", terms: p.terms ?? [currentTerm] })
          .select("id, name, party, terms")
          .single();
        if (!inserted) continue;
        m = { id: inserted.id, name: inserted.name, party: inserted.party, terms: Array.isArray(inserted.terms) ? inserted.terms.map(Number) : [currentTerm] };
        memberByName.set(p.member_name, m);
        newMembers += 1;
      } else {
        const patch: { party?: string; terms?: number[] } = {};
        if (p.party && p.party !== m.party) patch.party = p.party;
        if (Array.isArray(p.terms) && p.terms.length > 0) {
          const merged = [...new Set([...m.terms, ...p.terms])].sort((a, b) => a - b);
          if (merged.length !== m.terms.length) patch.terms = merged;
        }
        if (Object.keys(patch).length > 0) {
          await supabase.from("members").update(patch).eq("id", m.id);
        }
      }

      const aKey = `${p.apt_name.trim()}||${(p.address ?? "").trim()}`;
      let aptId = aptByKey.get(aKey);
      if (!aptId) {
        const { data: insertedApt } = await supabase
          .from("apartments")
          .insert({ name: p.apt_name, address: p.address ?? "", lat: 37.5665, lng: 126.978 })
          .select("id")
          .single();
        if (!insertedApt) continue;
        aptId = insertedApt.id;
        aptByKey.set(aKey, aptId);
        newApartments += 1;
      }

      const { error: hErr } = await supabase.from("holdings").upsert(
        {
          member_id: m.id,
          apartment_id: aptId,
          area: p.area,
          price: p.price,
          status: p.status,
          date: release.report_date,
        },
        { onConflict: "member_id,apartment_id,date" },
      );
      if (!hErr) upsertedHoldings += 1;
    }

    await supabase.from("data_releases").update({ status: "archived" }).eq("status", "published");
    await supabase
      .from("data_releases")
      .update({ status: "published", published_at: new Date().toISOString() })
      .eq("id", data.releaseId);

    return { error: null, releaseId: data.releaseId, upsertedHoldings, newMembers, newApartments, backupCreated: true };
  });

/** 4단계: 배포 직전 스냅샷으로 1클릭 롤백 */
export const rollbackAnnualAssetRelease = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ releaseId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<RollbackResult> => {
    const { supabase, userId } = context;
    const authErr = await assertAdmin(supabase, userId);
    if (authErr) return { error: authErr, restoredCount: 0 };

    const { data: backup } = await supabase
      .from("holdings_backup")
      .select("snapshot_data")
      .eq("release_id", data.releaseId)
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

    if (!backup || !Array.isArray(backup.snapshot_data)) {
      return { error: "해당 릴리즈의 롤백 백업 데이터를 찾지 못했습니다.", restoredCount: 0 };
    }

    const rows = backup.snapshot_data as Record<string, unknown>[];
    const { error: delErr } = await supabase.from("holdings").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (delErr) return { error: delErr.message, restoredCount: 0 };

    let restoredCount = 0;
    const chunkSize = 500;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const { error: insErr } = await supabase.from("holdings").insert(chunk);
      if (insErr) return { error: `복원 중 오류: ${insErr.message}`, restoredCount };
      restoredCount += chunk.length;
    }

    await supabase.from("data_releases").update({ status: "archived" }).eq("id", data.releaseId);
    return { error: null, restoredCount };
  });
