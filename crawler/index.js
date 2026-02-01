import express from 'express';
import cron from 'node-cron';
import dotenv from 'dotenv';
import { crawlAllShops, crawlSingleShop, fetchPlaceInfo } from './crawl.js';
import { supabase } from './supabase.js';

dotenv.config();

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const CRAWL_HOUR = process.env.CRAWL_HOUR || '14';
const CRAWL_MINUTE = process.env.CRAWL_MINUTE || '0';

// ============================================
// API 엔드포인트
// ============================================

// 헬스체크
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'RACAN Place Crawler',
    time: new Date().toISOString(),
    timezone: process.env.TIMEZONE || 'Asia/Seoul'
  });
});

// 수동 크롤링 트리거 (전체)
app.post('/crawl/all', async (req, res) => {
  try {
    console.log('[MANUAL] 전체 크롤링 시작...');
    const result = await crawlAllShops();
    res.json({ success: true, result });
  } catch (error) {
    console.error('[ERROR] 전체 크롤링 실패:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 단일 업체 크롤링
app.post('/crawl/shop/:shopId', async (req, res) => {
  try {
    const { shopId } = req.params;
    console.log(`[MANUAL] 단일 크롤링 시작: ${shopId}`);
    const result = await crawlSingleShop(shopId);
    res.json({ success: true, result });
  } catch (error) {
    console.error('[ERROR] 단일 크롤링 실패:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 플레이스 정보 조회 (업체 등록 시 사용)
app.get('/place/info/:pid', async (req, res) => {
  try {
    const { pid } = req.params;
    console.log(`[INFO] 플레이스 정보 조회: ${pid}`);
    const info = await fetchPlaceInfo(pid);
    res.json({ success: true, data: info });
  } catch (error) {
    console.error('[ERROR] 플레이스 정보 조회 실패:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 순위 조회 (키워드 + PID)
app.get('/rank/:keyword/:pid', async (req, res) => {
  try {
    const { keyword, pid } = req.params;
    const { crawlRank } = await import('./crawl.js');
    console.log(`[RANK] 순위 조회: ${keyword} / ${pid}`);
    const rank = await crawlRank(keyword, pid);
    res.json({ success: true, keyword, pid, rank });
  } catch (error) {
    console.error('[ERROR] 순위 조회 실패:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 크롤링 상태 조회
app.get('/status', async (req, res) => {
  try {
    const { data: shops, error } = await supabase
      .from('place_shops')
      .select('status')
      .order('created_at', { ascending: false });

    if (error) throw error;

    const stats = {
      total: shops.length,
      pending: shops.filter(s => s.status === 'pending').length,
      active: shops.filter(s => s.status === 'active').length,
      error: shops.filter(s => s.status === 'error').length,
      completed: shops.filter(s => s.status === 'completed').length,
    };

    res.json({ success: true, stats });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================
// 크론 스케줄러 (매일 오후 2시 KST)
// ============================================

// 크론 표현식: 분 시 일 월 요일
// 오후 2시 = 14:00 KST
const cronExpression = `${CRAWL_MINUTE} ${CRAWL_HOUR} * * *`;

cron.schedule(cronExpression, async () => {
  console.log('========================================');
  console.log(`[CRON] 스케줄 크롤링 시작: ${new Date().toISOString()}`);
  console.log('========================================');
  
  try {
    const result = await crawlAllShops();
    console.log('[CRON] 크롤링 완료:', result);
  } catch (error) {
    console.error('[CRON] 크롤링 실패:', error);
  }
}, {
  timezone: process.env.TIMEZONE || 'Asia/Seoul'
});

console.log(`[CRON] 스케줄 등록: 매일 ${CRAWL_HOUR}:${CRAWL_MINUTE} (${process.env.TIMEZONE || 'Asia/Seoul'})`);

// ============================================
// 서버 시작
// ============================================

app.listen(PORT, () => {
  console.log('========================================');
  console.log(`🚀 RACAN Place Crawler 서버 시작`);
  console.log(`📍 Port: ${PORT}`);
  console.log(`⏰ 크롤링 스케줄: 매일 ${CRAWL_HOUR}:${CRAWL_MINUTE} KST`);
  console.log('========================================');
});
