import { useState } from "react";

interface MemberAvatarProps {
  name: string;
  party?: string;
  photoUrl?: string | null;
  size?: "sm" | "md";
}

function partyFallbackStyle(party?: string): string {
  const p = (party ?? "").trim();
  if (p.includes("더불어민주당")) return "bg-blue-100 text-blue-800 border-blue-200";
  if (p.includes("국민의힘")) return "bg-rose-100 text-rose-800 border-rose-200";
  if (p.includes("조국혁신당")) return "bg-indigo-100 text-indigo-800 border-indigo-200";
  if (p.includes("개혁신당")) return "bg-orange-100 text-orange-800 border-orange-200";
  if (p.includes("진보당")) return "bg-red-100 text-red-800 border-red-200";
  if (p.includes("기본소득당")) return "bg-teal-100 text-teal-800 border-teal-200";
  return "bg-secondary text-secondary-foreground border-border";
}

/** 저작권·약관 분쟁 소지가 있는 비공식 포털 핫링크(네이버 pstatic.net 등)는 차단합니다. */
function isBlockedPhotoHost(url?: string | null): boolean {
  if (!url) return true;
  const low = url.toLowerCase();
  return low.includes("pstatic.net") || low.includes("naver.net");
}

/** 국회의원 프로필 원형 아바타 (공식 출처 사진만 표시, 미등록/차단 시 정당 색상 이니셜로 안전 폴백) */
export function MemberAvatar({ name, party, photoUrl, size = "md" }: MemberAvatarProps) {
  const [failed, setFailed] = useState(false);
  const dim = size === "sm" ? "size-8 text-xs" : "size-10 text-sm";

  if (photoUrl && !isBlockedPhotoHost(photoUrl) && !failed) {
    return (
      <img
        src={photoUrl}
        alt={`${name} 의원 프로필 사진`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dim} shrink-0 rounded-full border border-border bg-muted object-cover object-top`}
      />
    );
  }

  return (
    <span
      aria-hidden
      className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full border font-bold ${partyFallbackStyle(party)}`}
    >
      {name.slice(0, 1)}
    </span>
  );
}
