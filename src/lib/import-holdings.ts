import type { Apartment, Member } from "@/data/holdings";
import { supabase } from "@/integrations/supabase/client";
import type { ImportError, ImportRow } from "@/lib/csv-import";

export function apartmentKey(name: string, address: string): string {
  return `${name} ${address}`;
}

export interface ImportPlan {
  members: { name: string; party: string; terms: number[] }[];
  apartments: { name: string; address: string; lat: number; lng: number }[];
  rows: ImportRow[];
  errors: ImportError[];
}

/**
 * 저장할 의원·아파트 목록을 만듭니다.
 * - 좌표가 없는 아파트는 이미 저장된 좌표를 쓰고, 없으면 카카오 장소/주소 검색으로 찾습니다.
 * - 정당(party)이 비어 있으면 기존 DB에 저장된 정당과 역대 대수(terms)를 유지·병합합니다.
 */
export async function planImport(
  rows: ImportRow[],
  existingApartments: Apartment[],
  geocode: (address: string, apartmentName?: string) => Promise<{ lat: number; lng: number } | null>,
  onProgress?: (done: number, total: number) => void,
  existingMembers: Member[] = [],
): Promise<ImportPlan> {
  const known = new Map(existingApartments.map((a) => [apartmentKey(a.name, a.address), a]));
  const knownMembers = new Map(existingMembers.map((m) => [m.name, m]));
  const members = new Map<string, ImportPlan["members"][number]>();
  const apartments = new Map<string, ImportPlan["apartments"][number]>();
  const failed = new Set<string>();
  const kept: ImportRow[] = [];
  const errors: ImportError[] = [];

  let done = 0;
  for (const row of rows) {
    onProgress?.(done++, rows.length);
    const key = apartmentKey(row.apartmentName, row.address);
    let coords: { lat: number; lng: number } | null =
      row.lat !== null && row.lng !== null ? { lat: row.lat, lng: row.lng } : null;
    if (!coords) coords = apartments.get(key) ?? known.get(key) ?? null;
    if (!coords && !failed.has(key)) {
      coords = await geocode(row.address, row.apartmentName).catch(() => null);
      if (!coords) failed.add(key);
    }
    if (!coords) {
      errors.push({
        line: row.line,
        message: `주소로 위치를 찾지 못했습니다 (${row.address}). 위도·경도 열을 채워 주세요`,
      });
      continue;
    }
    apartments.set(key, { name: row.apartmentName, address: row.address, lat: coords.lat, lng: coords.lng });

    const prevMember = knownMembers.get(row.memberName);
    const mergedParty = row.party.trim() || prevMember?.party || "";
    const mergedTerms = [...new Set([...(prevMember?.terms ?? []), ...row.terms])].sort((a, b) => a - b);

    members.set(row.memberName, {
      name: row.memberName,
      party: mergedParty,
      terms: mergedTerms,
    });
    kept.push(row);
  }

  onProgress?.(rows.length, rows.length);
  return { members: [...members.values()], apartments: [...apartments.values()], rows: kept, errors };
}

function chunks<T>(list: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** 계획을 저장합니다. 이미 있는 의원·아파트·내역은 새 값으로 수정됩니다. 권한은 데이터베이스가 확인합니다. */
export async function saveImport(plan: ImportPlan): Promise<number> {
  const memberIds = new Map<string, string>();
  for (const part of chunks(plan.members)) {
    const { data, error } = await supabase.from("members").upsert(part, { onConflict: "name" }).select("id, name");
    if (error) throw new Error(error.message);
    for (const m of data) memberIds.set(m.name, m.id);
  }

  const apartmentIds = new Map<string, string>();
  for (const part of chunks(plan.apartments)) {
    const { data, error } = await supabase
      .from("apartments")
      .upsert(part, { onConflict: "name,address" })
      .select("id, name, address");
    if (error) throw new Error(error.message);
    for (const a of data) apartmentIds.set(apartmentKey(a.name, a.address), a.id);
  }

  const holdings = plan.rows.map((r) => {
    const member_id = memberIds.get(r.memberName);
    const apartment_id = apartmentIds.get(apartmentKey(r.apartmentName, r.address));
    if (!member_id || !apartment_id) throw new Error(`${r.line}번째 줄을 저장하지 못했습니다.`);
    return {
      member_id,
      apartment_id,
      area: r.area,
      ownership: r.ownership,
      status: r.status,
      price: r.price,
      date: r.date,
    };
  });
  for (const part of chunks(holdings)) {
    const { error } = await supabase
      .from("holdings")
      .upsert(part, { onConflict: "member_id,apartment_id,date" });
    if (error) throw new Error(error.message);
  }
  return holdings.length;
}
