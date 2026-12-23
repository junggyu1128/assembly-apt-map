/**
 * 호갱노노 단지 직행 링크 매핑 테이블.
 * 키는 normalizeAptKey()로 정규화된 단지명(공백·특수문자 제거, 소문자)입니다.
 * 필요한 단지는 아래 목록에 추가하면 즉시 해당 단지의 호갱노노 상세 페이지로 연결됩니다.
 */
const HOGANGNONO_DIRECT_URLS: Record<string, string> = {
  // 서울 강남구 압구정동 현대1,2차 (구현대아파트)
  "구현대": "https://hogangnono.com/apt/1Vl0a/0/1",
  "구현대아파트": "https://hogangnono.com/apt/1Vl0a/0/1",
  "압구정구현대": "https://hogangnono.com/apt/1Vl0a/0/1",
  "압구정구현대아파트": "https://hogangnono.com/apt/1Vl0a/0/1",
  "압구정동구현대": "https://hogangnono.com/apt/1Vl0a/0/1",
  "압구정동구현대아파트": "https://hogangnono.com/apt/1Vl0a/0/1",
  "현대12차": "https://hogangnono.com/apt/1Vl0a/0/1",
  "현대12차아파트": "https://hogangnono.com/apt/1Vl0a/0/1",
  "압구정현대12차": "https://hogangnono.com/apt/1Vl0a/0/1",
  "압구정동현대12차": "https://hogangnono.com/apt/1Vl0a/0/1",
};

function normalizeAptKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[\s\-·.,_/'’]/g, "")
    .trim();
}

function extractDongToken(address: string): string {
  const tokens = address.trim().split(/\s+/);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i] ?? "";
    if (/(?:동[0-9]*가?|읍|면|리)$/u.test(t)) return t;
  }
  return tokens[0] ?? "";
}

/** 직접 매핑된 호갱노노 단지 URL을 찾고, 없으면 지역+단지명 검색 URL을 반환합니다. */
export function getHogangnonoUrl(apartmentName: string, address = ""): string {
  const key = normalizeAptKey(apartmentName);
  const direct = HOGANGNONO_DIRECT_URLS[key];
  if (direct) return direct;

  // '구현대' + '압구정동' 조합 등 동 접두어 포함 키도 확인
  const dong = extractDongToken(address);
  if (dong) {
    const dongKey = normalizeAptKey(`${dong}${apartmentName}`);
    const byDong = HOGANGNONO_DIRECT_URLS[dongKey];
    if (byDong) return byDong;
  }

  // 매핑에 없는 단지는 호갱노노 검색 결과 페이지로 안전하게 연결
  const cleanName = apartmentName.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const query = dong && !cleanName.includes(dong) ? `${dong} ${cleanName}` : cleanName;
  return `https://hogangnono.com/search?q=${encodeURIComponent(query)}`;
}

/** 해당 단지가 호갱노노 직행 매핑 테이블에 등록되어 있는지 여부 */
export function hasDirectHogangnonoLink(apartmentName: string, address = ""): boolean {
  const key = normalizeAptKey(apartmentName);
  if (key in HOGANGNONO_DIRECT_URLS) return true;
  const dong = extractDongToken(address);
  return dong ? normalizeAptKey(`${dong}${apartmentName}`) in HOGANGNONO_DIRECT_URLS : false;
}
