import axios from 'axios';
import * as cheerio from 'cheerio';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { supabase } from './supabase.js';
import dotenv from 'dotenv';

dotenv.config();

// ============================================
// 프록시 설정
// ============================================

function getProxyAgent() {
  const proxyUrl = process.env.PROXY_URL;
  
  if (!proxyUrl) {
    console.warn('⚠️ PROXY_URL이 설정되지 않았습니다. 프록시 없이 진행합니다.');
    return null;
  }
  
  return new HttpsProxyAgent(proxyUrl);
}

// Axios 인스턴스 생성
function createAxiosInstance() {
  const agent = getProxyAgent();
  
  return axios.create({
    timeout: 30000,
    httpsAgent: agent,
    httpAgent: agent,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
      'Connection': 'keep-alive',
      'Cache-Control': 'no-cache',
    }
  });
}

// ============================================
// 플레이스 정보 조회 (PID로 업체 정보 가져오기)
// ============================================

export async function fetchPlaceInfo(pid) {
  const client = createAxiosInstance();
  
  try {
    // 네이버 플레이스 API (비공식)
    const url = `https://m.place.naver.com/place/${pid}`;
    const response = await client.get(url);
    const html = response.data;
    
    // __NEXT_DATA__ 에서 JSON 추출
    const $ = cheerio.load(html);
    const scriptContent = $('script#__NEXT_DATA__').html();
    
    if (scriptContent) {
      const data = JSON.parse(scriptContent);
      const placeInfo = data?.props?.pageProps?.initialState?.place?.detail;
      
      if (placeInfo) {
        return {
          pid: pid,
          name: placeInfo.name || '',
          address: placeInfo.address || placeInfo.roadAddress || '',
          category: placeInfo.category || '',
          image_url: placeInfo.imageUrl || placeInfo.images?.[0] || '',
          place_url: `https://m.place.naver.com/place/${pid}`,
        };
      }
    }
    
    // 대안: 기본 메타 태그에서 추출
    const name = $('meta[property="og:title"]').attr('content') || '';
    const image = $('meta[property="og:image"]').attr('content') || '';
    const description = $('meta[property="og:description"]').attr('content') || '';
    
    return {
      pid: pid,
      name: name.split(' : ')[0] || name,
      address: description,
      category: '',
      image_url: image,
      place_url: `https://m.place.naver.com/place/${pid}`,
    };
    
  } catch (error) {
    console.error(`[ERROR] 플레이스 정보 조회 실패 (${pid}):`, error.message);
    return {
      pid: pid,
      name: '',
      address: '',
      category: '',
      image_url: '',
      place_url: `https://m.place.naver.com/place/${pid}`,
    };
  }
}

// ============================================
// 순위 크롤링 (키워드 검색 → PID 순위 찾기)
// ============================================

export async function crawlRank(keyword, targetPid) {
  const client = createAxiosInstance();
  
  try {
    // 네이버 지도 검색 API (비공식)
    const searchUrl = `https://m.map.naver.com/search2/searchMore.naver`;
    const params = {
      query: keyword,
      sm: 'clk',
      style: 'v5',
      page: 1,
      displayCount: 100,  // 최대 100개까지 조회
    };
    
    const response = await client.get(searchUrl, { params });
    const data = response.data;
    
    // 결과에서 PID 찾기
    if (data && data.result && data.result.site && data.result.site.list) {
      const places = data.result.site.list;
      
      for (let i = 0; i < places.length; i++) {
        const place = places[i];
        // id 또는 sid로 매칭
        if (place.id === targetPid || place.sid === targetPid || 
            String(place.id) === String(targetPid)) {
          return i + 1; // 순위는 1부터 시작
        }
      }
    }
    
    // 다른 방식으로 시도: 통합검색
    return await crawlRankFromSearch(keyword, targetPid, client);
    
  } catch (error) {
    console.error(`[ERROR] 순위 크롤링 실패 (${keyword}):`, error.message);
    // 에러 시 다른 방식 시도
    return await crawlRankFromSearch(keyword, targetPid, createAxiosInstance());
  }
}

// 대안: 네이버 통합검색에서 플레이스 순위 추출
async function crawlRankFromSearch(keyword, targetPid, client) {
  try {
    // 네이버 플레이스 검색 (모바일)
    const url = `https://m.search.naver.com/search.naver`;
    const params = {
      where: 'nexearch',
      sm: 'top_hty',
      fbm: 0,
      ie: 'utf8',
      query: keyword,
    };
    
    const response = await client.get(url, { params });
    const html = response.data;
    const $ = cheerio.load(html);
    
    // 플레이스 리스트에서 찾기
    let rank = 999;
    let found = false;
    
    // 방법 1: data-id 속성으로 찾기
    $('[data-id]').each((index, elem) => {
      const id = $(elem).attr('data-id');
      if (id === targetPid || String(id) === String(targetPid)) {
        rank = index + 1;
        found = true;
        return false; // break
      }
    });
    
    if (found) return rank;
    
    // 방법 2: 링크에서 place ID 추출
    $('a[href*="place.naver.com/place/"]').each((index, elem) => {
      const href = $(elem).attr('href');
      const match = href.match(/place\/(\d+)/);
      if (match && (match[1] === targetPid || String(match[1]) === String(targetPid))) {
        rank = index + 1;
        found = true;
        return false;
      }
    });
    
    if (found) return rank;
    
    // 방법 3: JSON 데이터에서 추출
    const scripts = $('script').toArray();
    for (const script of scripts) {
      const content = $(script).html() || '';
      if (content.includes('place') && content.includes(targetPid)) {
        // JSON 파싱 시도
        try {
          const jsonMatch = content.match(/\{.*"place".*\}/s);
          if (jsonMatch) {
            const jsonData = JSON.parse(jsonMatch[0]);
            // 데이터 구조에 따라 순위 추출 로직 추가
          }
        } catch (e) {
          // JSON 파싱 실패 시 무시
        }
      }
    }
    
    return rank; // 못 찾으면 999
    
  } catch (error) {
    console.error(`[ERROR] 검색 순위 크롤링 실패:`, error.message);
    return 999;
  }
}

// ============================================
// 전체 업체 크롤링
// ============================================

export async function crawlAllShops() {
  console.log('[CRAWL] 전체 업체 크롤링 시작...');
  
  // active 상태인 업체만 조회
  const { data: shops, error } = await supabase
    .from('place_shops')
    .select('*')
    .in('status', ['active', 'pending'])
    .order('created_at', { ascending: true });
  
  if (error) {
    console.error('[ERROR] 업체 조회 실패:', error);
    throw error;
  }
  
  console.log(`[CRAWL] 총 ${shops.length}개 업체 크롤링 예정`);
  
  const results = {
    total: shops.length,
    success: 0,
    failed: 0,
    errors: []
  };
  
  // 순차 처리 (프록시 부하 분산)
  for (let i = 0; i < shops.length; i++) {
    const shop = shops[i];
    console.log(`[CRAWL] (${i + 1}/${shops.length}) ${shop.name || shop.pid} 처리 중...`);
    
    try {
      await crawlSingleShop(shop.id, shop);
      results.success++;
    } catch (error) {
      results.failed++;
      results.errors.push({ shopId: shop.id, error: error.message });
    }
    
    // 요청 간격 (2~4초 랜덤)
    const delay = 2000 + Math.random() * 2000;
    await sleep(delay);
  }
  
  console.log(`[CRAWL] 완료: 성공 ${results.success}, 실패 ${results.failed}`);
  return results;
}

// ============================================
// 단일 업체 크롤링
// ============================================

export async function crawlSingleShop(shopId, shopData = null) {
  // 업체 정보 조회
  let shop = shopData;
  if (!shop) {
    const { data, error } = await supabase
      .from('place_shops')
      .select('*')
      .eq('id', shopId)
      .single();
    
    if (error) throw error;
    shop = data;
  }
  
  console.log(`[CRAWL] 업체 처리: ${shop.name || shop.pid} (${shop.keyword})`);
  
  try {
    // 1. 플레이스 정보가 없으면 먼저 조회
    if (!shop.name || !shop.image_url) {
      console.log(`[CRAWL] 플레이스 정보 조회...`);
      const placeInfo = await fetchPlaceInfo(shop.pid);
      
      await supabase
        .from('place_shops')
        .update({
          name: placeInfo.name,
          address: placeInfo.address,
          category: placeInfo.category,
          image_url: placeInfo.image_url,
          place_url: placeInfo.place_url,
        })
        .eq('id', shopId);
      
      shop = { ...shop, ...placeInfo };
    }
    
    // 2. 순위 크롤링
    console.log(`[CRAWL] 순위 조회: "${shop.keyword}"`);
    const rank = await crawlRank(shop.keyword, shop.pid);
    console.log(`[CRAWL] 순위 결과: ${rank}위`);
    
    // 3. 순위 히스토리 저장
    await supabase
      .from('place_rank_history')
      .insert({
        shop_id: shopId,
        rank: rank,
        keyword: shop.keyword,
      });
    
    // 4. 업체 정보 업데이트
    const isFirstRank = !shop.start_rank;
    const rankChange = shop.current_rank ? (shop.current_rank - rank) : 0;
    
    await supabase
      .from('place_shops')
      .update({
        current_rank: rank,
        start_rank: isFirstRank ? rank : shop.start_rank,
        rank_change: shop.start_rank ? (shop.start_rank - rank) : 0,
        status: rank < 999 ? 'active' : 'error',
        error_message: rank >= 999 ? '키워드에서 업체를 찾을 수 없습니다' : null,
        last_checked_at: new Date().toISOString(),
      })
      .eq('id', shopId);
    
    return { shopId, rank, success: true };
    
  } catch (error) {
    console.error(`[ERROR] 업체 처리 실패 (${shopId}):`, error.message);
    
    // 에러 상태 저장
    await supabase
      .from('place_shops')
      .update({
        status: 'error',
        error_message: error.message,
        last_checked_at: new Date().toISOString(),
      })
      .eq('id', shopId);
    
    throw error;
  }
}

// ============================================
// 유틸리티
// ============================================

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
