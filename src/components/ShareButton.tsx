import { Check, Share2 } from "lucide-react";
import { useState } from "react";

interface ShareButtonProps {
  title: string;
  text: string;
  url: string;
  label?: string;
  className?: string;
}

export function ShareButton({
  title,
  text,
  url,
  label = "링크 공유",
  className = "",
}: ShareButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    const shareUrl = url.startsWith("http")
      ? url
      : `${window.location.origin}${url.startsWith("/") ? url : `/${url}`}`;

    // 모바일(카카오톡 등 앱 공유 시트 지원 환경)에서는 네이티브 공유창을 먼저 엽니다.
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url: shareUrl });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }

    // PC 브라우저 등에서는 클립보드 복사 후 안내 메시지를 띄웁니다.
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt("아래 링크를 복사해 카카오톡이나 SNS에 붙여넣으세요.", shareUrl);
    }
  };

  return (
    <button
      type="button"
      onClick={handleShare}
      aria-label={label}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-accent ${className}`}
    >
      {copied ? (
        <>
          <Check className="size-3.5 text-primary" />
          <span className="text-primary">링크 복사됨</span>
        </>
      ) : (
        <>
          <Share2 className="size-3.5 text-primary" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
