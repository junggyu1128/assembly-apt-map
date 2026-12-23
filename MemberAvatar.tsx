import { X } from "lucide-react";
import { useEffect, useState } from "react";

interface MemberAvatarProps {
  name: string;
  party?: string;
  photoUrl?: string | null;
  size?: "sm" | "md";
  /** 클릭 시 프로필 사진 확대 모달 표시 여부 (기본값: true) */
  zoomable?: boolean;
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

/** 국회의원 프로필 원형 아바타 (공식 출처 사진만 표시, 클릭 시 사진 확대 모달 지원) */
export function MemberAvatar({
  name,
  party,
  photoUrl,
  size = "md",
  zoomable = true,
}: MemberAvatarProps) {
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const dim = size === "sm" ? "size-8 text-xs" : "size-10 text-sm";
  const hasValidPhoto = Boolean(photoUrl && !isBlockedPhotoHost(photoUrl) && !failed);

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomed(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zoomed]);

  if (hasValidPhoto && photoUrl) {
    return (
      <>
        <button
          type="button"
          onClick={(e) => {
            if (!zoomable) return;
            e.stopPropagation();
            setZoomed(true);
          }}
          disabled={!zoomable}
          aria-label={`${name} 의원 사진 크게 보기`}
          className={`${dim} shrink-0 overflow-hidden rounded-full border border-border bg-muted p-0 ${
            zoomable ? "cursor-zoom-in transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-primary" : ""
          }`}
        >
          <img
            src={photoUrl}
            alt={`${name} 의원 프로필 사진`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover object-top"
          />
        </button>

        {zoomed && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${name} 의원 프로필 사진 확대`}
            onClick={(e) => {
              e.stopPropagation();
              setZoomed(false);
            }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex max-w-sm flex-col items-center rounded-2xl bg-card p-4 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setZoomed(false)}
                aria-label="사진 닫기"
                className="absolute right-3 top-3 rounded-full bg-muted p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <X className="size-4" />
              </button>
              <img
                src={photoUrl}
                alt={`${name} 의원 프로필 사진`}
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-full max-w-[300px] rounded-xl border border-border bg-muted object-contain"
              />
              <div className="mt-3 text-center">
                <p className="text-base font-bold text-foreground">{name} 의원</p>
                {party && <p className="text-xs text-muted-foreground">{party}</p>}
              </div>
            </div>
          </div>
        )}
      </>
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
