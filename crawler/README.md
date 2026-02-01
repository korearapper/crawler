# RACAN 플레이스 순위 크롤러 - Railway 배포 가이드

## 1. Railway 프로젝트 생성

1. [Railway](https://railway.app) 접속 후 로그인
2. **New Project** → **Deploy from GitHub repo**
3. 이 폴더를 GitHub에 푸시 후 연결

또는 CLI로:
```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

## 2. 환경변수 설정

Railway 대시보드 → Variables 에서 추가:

```
SUPABASE_URL=https://bxgrhdsxrlkpdnyaeyxc.supabase.co
SUPABASE_SERVICE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...  # service_role 키

# 프록시 (Smartproxy 예시)
PROXY_URL=http://user:pass@gate.smartproxy.com:7000

# 크롤링 시간 (KST 오후 2시)
CRAWL_HOUR=14
CRAWL_MINUTE=0
TIMEZONE=Asia/Seoul
```

### Supabase Service Role 키 찾기:
1. Supabase 대시보드 → Settings → API
2. **service_role** 키 복사 (anon 키 아님!)

## 3. 프록시 서비스 설정

### Smartproxy 추천 ($80/월~)
1. https://smartproxy.com 가입
2. Residential Proxies 선택
3. 한국(KR) 타겟 설정
4. 프록시 URL 형식:
```
http://username:password@gate.smartproxy.com:7000
```

### IPRoyal 저렴한 옵션 ($7/GB~)
1. https://iproyal.com 가입
2. Residential Proxies 선택
3. 프록시 URL 형식:
```
http://username:password_country-kr:geo.iproyal.com:12321
```

## 4. API 엔드포인트

서버 배포 후 사용 가능한 API:

| 메서드 | 경로 | 설명 |
|--------|------|------|
| GET | `/` | 헬스체크 |
| GET | `/status` | 크롤링 상태 조회 |
| POST | `/crawl/all` | 전체 크롤링 수동 실행 |
| POST | `/crawl/shop/:shopId` | 단일 업체 크롤링 |
| GET | `/place/info/:pid` | 플레이스 정보 조회 |
| GET | `/rank/:keyword/:pid` | 순위 조회 |

## 5. 크롤링 스케줄

- **자동 실행**: 매일 오후 2시 (KST)
- **수동 실행**: POST `/crawl/all` 호출

## 6. RACAN에서 API 호출 예시

```javascript
// 업체 등록 시 플레이스 정보 자동 조회
const response = await fetch('https://your-railway-url.up.railway.app/place/info/12345678');
const { data } = await response.json();
// data: { pid, name, address, category, image_url, place_url }

// 즉시 순위 조회
const rankResponse = await fetch('https://your-railway-url.up.railway.app/rank/강남맛집/12345678');
const { rank } = await rankResponse.json();
```

## 7. 비용 예상

| 항목 | 월 비용 |
|------|---------|
| Railway (Hobby) | $5 |
| Smartproxy (5GB) | $80 |
| **총합** | **$85/월** |

500개 업체 × 1회/일 = 약 500 요청/일
월 15,000 요청 → 약 3~5GB 트래픽

## 8. 모니터링

Railway 대시보드에서:
- Logs 탭: 실시간 로그 확인
- Metrics 탭: CPU/메모리 사용량
- Deployments: 배포 히스토리

## 9. 트러블슈팅

### 크롤링이 안 될 때
1. 프록시 연결 확인: `curl -x $PROXY_URL https://m.place.naver.com`
2. Supabase 연결 확인: 서비스 키가 맞는지 확인
3. 로그 확인: Railway Logs 탭

### 순위가 999로 나올 때
- 키워드와 PID 매칭 확인
- 해당 키워드로 직접 검색해서 업체가 나오는지 확인
- 네이버 페이지 구조 변경 가능성

### 프록시 차단될 때
- 프록시 서비스에서 IP 로테이션 설정 확인
- 요청 간격 늘리기 (crawl.js의 delay 값 조정)
