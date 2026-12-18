import { parseTrades, TradeApiError, type Trade } from "./real-price";

const ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;
const MAX_RETRIES = 6;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/** 한 시·군·구의 한 달치 아파트 매매 거래를 모두 읽습니다. (429/5xx 지수 백오프 재시도 포함) */
export async function fetchMonthTrades(serviceKey: string, lawdCd: string, dealYmd: string): Promise<Trade[]> {
  const all: Trade[] = [];
  for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
    const params = new URLSearchParams({
      serviceKey,
      LAWD_CD: lawdCd,
      DEAL_YMD: dealYmd,
      pageNo: String(pageNo),
      numOfRows: String(PAGE_SIZE),
    });
    const url = `${ENDPOINT}?${params.toString()}`;

    let body = "";
    let lastStatus = 0;
    let lastErr: Error | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        lastStatus = res.status;
        body = await res.text();

        if (isRetryableStatus(res.status)) {
          if (attempt < MAX_RETRIES) {
            const retryAfterSec = Number(res.headers.get("retry-after"));
            const backoffMs =
              Number.isFinite(retryAfterSec) && retryAfterSec > 0
                ? Math.min(retryAfterSec * 1000, 20_000)
                : Math.min(2000 * 2 ** attempt + Math.floor(Math.random() * 1000), 20_000);
            await sleep(backoffMs);
            continue;
          }
          const reason =
            res.status === 429
              ? "초당 서비스 요청제한 횟수 초과 에러"
              : "국토교통부 서버 일시 오류";
          throw new TradeApiError(`${reason} (응답 코드 ${res.status})`);
        }

        break;
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error("연결 오류");
        if (e instanceof TradeApiError && !e.message.includes("429")) {
          throw e;
        }
        if (attempt < MAX_RETRIES) {
          const backoffMs = Math.min(2000 * 2 ** attempt + Math.floor(Math.random() * 1000), 20_000);
          await sleep(backoffMs);
          continue;
        }
        if (e instanceof TradeApiError) throw e;
        throw new TradeApiError(`${lastErr.message} (응답 코드 ${lastStatus || 0})`);
      }
    }

    let page: ReturnType<typeof parseTrades>;
    try {
      page = parseTrades(body);
    } catch (e) {
      const reason = e instanceof TradeApiError ? e.message : "응답을 읽지 못했습니다";
      console.error(`[real-price] ${lawdCd} ${dealYmd} failed [${lastStatus}]: ${body.slice(0, 300)}`);
      throw new TradeApiError(`${reason} (응답 코드 ${lastStatus})`);
    }
    all.push(...page.trades);
    if (pageNo * PAGE_SIZE >= page.totalCount) break;
  }
  return all;
}
