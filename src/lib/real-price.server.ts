import { parseTrades, TradeApiError, type Trade } from "./real-price";

const ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

/** 한 시·군·구의 한 달치 아파트 매매 거래를 모두 읽습니다. */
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
    const res = await fetch(`${ENDPOINT}?${params.toString()}`, { signal: AbortSignal.timeout(20_000) });
    const body = await res.text();
    let page: ReturnType<typeof parseTrades>;
    try {
      page = parseTrades(body);
    } catch (e) {
      const reason = e instanceof TradeApiError ? e.message : "응답을 읽지 못했습니다";
      console.error(`[real-price] ${lawdCd} ${dealYmd} failed [${res.status}]: ${body.slice(0, 300)}`);
      throw new TradeApiError(`${reason} (응답 코드 ${res.status})`);
    }
    all.push(...page.trades);
    if (pageNo * PAGE_SIZE >= page.totalCount) break;
  }
  return all;
}
