import { Info } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { NOTICE_ITEMS } from "@/data/holdings";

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
      </DialogContent>
    </Dialog>
  );
}
