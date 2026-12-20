import { Info } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CORRECTION_EMAIL, NOTICE_ITEMS } from "@/data/holdings";

/** [데이터 기준·유의사항] 버튼과 안내창 */
export function NoticeDialog() {
  return (
    <Dialog>
      <DialogTrigger className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-background px-2 py-1 text-[10px] font-semibold text-foreground transition-colors hover:bg-accent">
        <Info className="size-3 text-primary" />
        데이터 기준·유의사항
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>데이터 기준·유의사항</DialogTitle>
          <DialogDescription>데이터의 출처와 표시 기준을 안내합니다.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3 text-sm leading-relaxed text-foreground">
          {NOTICE_ITEMS.map((item) => (
            <li key={item} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 break-keep">
              <span aria-hidden className="mt-2 size-1.5 rounded-full bg-primary" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
              <div className="mt-4 rounded-lg border bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">데이터 오류 제보 및 정정 요청</p>
                <p className="mt-1 leading-relaxed">
                  의원실 또는 이용자께서 사실과 다른 내역(매도 반영 누락, 단지 오매칭 등)을 발견하시면{" "}
                  <a
                    href={`mailto:${CORRECTION_EMAIL}?subject=${encodeURIComponent("[데이터 정정 요청] 정치인따라강남가자")}`}
                    className="font-semibold text-primary underline underline-offset-2"
                  >
                    {CORRECTION_EMAIL}
                  </a>
                  으로 알려주세요. 확인 후 신속히 정정하겠습니다.
                </p>
              </div>
      </DialogContent>
    </Dialog>
  );
}
