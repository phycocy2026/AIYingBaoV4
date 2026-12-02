'use strict';
const http = require('http');
const https = require('https');
const PORT = Number(process.env.PORT) || 8787;
const API_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const ALLOWED_CATEGORIES = ['牛肉类主食','面食类','米饭类餐食','鱼虾类','蔬菜类','水果类','混合餐食','猪肉类','鸡肉类','蛋奶类','面包主食类'];
const { init } = require('./database');
const { route, optionalAuth, saveMeal, cleanMealResult, limit } = require('./accounts');

function callDashScope(payload) {
  return new Promise((resolve,reject) => {
    const key = process.env.DASHSCOPE_API_KEY;
    if (!key) return reject(new Error('服务端未配置 DASHSCOPE_API_KEY'));
    const body = JSON.stringify(payload);
    const request = https.request(API_URL, { method:'POST', headers:{ Authorization:'Bearer '+key, 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(body) }, timeout:90000 }, response => {
      let raw = '';
      response.on('data',chunk => { raw += chunk; });
      response.on('end',() => {
        let parsed; try { parsed = JSON.parse(raw); } catch { return reject(new Error('视觉模型返回了无效响应')); }
        if (response.statusCode < 200 || response.statusCode >= 300) return reject(new Error(parsed.message || parsed.error?.message || '视觉模型请求失败（'+response.statusCode+'）'));
        resolve(parsed);
      });
    });
    request.on('timeout',() => request.destroy(new Error('视觉模型请求超时')));
    request.on('error',reject); request.end(body);
  });
}
function extractJson(text) {
  const clean = String(text || '').replace(/```json/gi,'').replace(/```/g,'').trim();
  const start = clean.indexOf('{'), end = clean.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('模型未返回 JSON');
  return JSON.parse(clean.slice(start,end+1));
}
function coarseCategory(value) {
  const s = String(value || ''); if (ALLOWED_CATEGORIES.includes(s)) return s;
  if (/牛/.test(s)) return '牛肉类主食'; if (/面|粉/.test(s)) return '面食类'; if (/米|饭/.test(s)) return '米饭类餐食';
  if (/鱼|虾|蟹|海鲜/.test(s)) return '鱼虾类'; if (/菜|蔬/.test(s)) return '蔬菜类'; if (/果/.test(s)) return '水果类';
  if (/鸡|禽/.test(s)) return '鸡肉类'; if (/猪/.test(s)) return '猪肉类'; if (/蛋|奶/.test(s)) return '蛋奶类'; return '混合餐食';
}
function sanitize(result) {
  const nutrition = result.nutrition || {};
  const score = value => Math.max(0,Math.min(100,Number(value)||0));
  const confidence = score(result.confidence);
  return {
    foodCategory:coarseCategory(result.foodCategory),
    ingredients:Array.isArray(result.ingredients) ? result.ingredients.slice(0,8).map(String) : [],
    nutrition:{ calories:Math.max(0,Number(nutrition.calories)||0), protein:Math.max(0,Number(nutrition.protein)||0), carbs:Math.max(0,Number(nutrition.carbs)||0), fat:Math.max(0,Number(nutrition.fat)||0) },
    confidence:confidence <= 1 ? confidence : confidence/100,
    top5:(Array.isArray(result.top5)?result.top5:[]).slice(0,5).map(x=>({name:coarseCategory(x.name),score:score(x.score)}))
  };
}
async function recognize(imageDataUrl) {
  const result = await callDashScope({
    model:'qwen3-vl-plus', temperature:0.05, response_format:{type:'json_object'},
    messages:[
      { role:'system', content:'你是AI智营宝的视觉营养助手。只描述图片中可见内容，不做诊断。foodCategory和top5.name只能从以下粗粒度类别中选择：'+ALLOWED_CATEGORIES.join('、')+'。禁止输出具体菜名、餐厅菜单名或地域菜名。不能确定时使用“混合餐食”。食材使用简短中文通用名。营养为整张图片餐食的合理估算。只返回JSON。' },
      { role:'user', content:[
        { type:'text', text:'分析餐食照片并严格返回：{"foodCategory":"粗分类","ingredients":["中文食材"],"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0},"confidence":0.0,"top5":[{"name":"粗分类","score":0}]}。confidence范围0到1，top5分数范围0到100。' },
        { type:'image_url', image_url:{url:imageDataUrl} }
      ] }
    ]
  });
  return sanitize(extractJson(result.choices?.[0]?.message?.content));
}

const origins = (process.env.FRONTEND_ORIGINS || '').split(',').map(x=>x.trim()).filter(Boolean);
const recognitionLimits = new Map();
let databaseReady = false;
const server = http.createServer(async (req,res) => {
  const origin = req.headers.origin;
  if (origin && !origins.includes(origin)) { res.writeHead(403); return res.end('Origin not allowed'); }
  if (origin) { res.setHeader('Access-Control-Allow-Origin',origin); res.setHeader('Vary','Origin'); }
  res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods','GET,POST,DELETE,OPTIONS');
  const reply = (status,data) => { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); };
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const path = new URL(req.url,'http://localhost').pathname;
  if (req.method === 'GET' && ['/','/health'].includes(path)) return reply(200,{ok:true,version:'5.1.0-optional-account'});
  try {
    let body = {};
    if (req.method === 'POST') {
      let raw = '', size = 0;
      const max = path === '/api/vision-recognition' ? 12*1024*1024 : 2*1024*1024;
      for await (const chunk of req) { size += chunk.length; if (size <= max) raw += chunk.toString(); }
      if (size > max) return reply(413,{error:'请求过大'});
      try { body = JSON.parse(raw || '{}'); if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400,{error:'无效请求'}); }
      catch { return reply(400,{error:'无效JSON'}); }
    }
    if (path === '/api/vision-recognition' && req.method === 'POST') {
      // 游客允许调用识别；携带有效账户令牌时，识别结果自动写入该账户。
      const user = await optionalAuth(req);
      const key = user ? 'user:' + user.id : 'guest:' + (req.socket.remoteAddress || 'unknown');
      const now = Date.now();
      for (const [k,v] of recognitionLimits) if (v.end < now) recognitionLimits.delete(k);
      const counter = recognitionLimits.get(key) || { n:0, end:now+60000 };
      if (++counter.n > 8) return reply(429,{error:'识别次数较多，请一分钟后重试'});
      recognitionLimits.set(key,counter);
      if (typeof body.imageDataUrl !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/i.test(body.imageDataUrl)) return reply(400,{error:'请提交 JPG、PNG 或 WEBP 图片'});
      const result = await recognize(body.imageDataUrl);
      if (user) {
        const mealId = await saveMeal(user.id,result);
        return reply(200,{...result,mealId});
      }
      return reply(200,result);
    }
    return reply(200,await route(req,path,body));
  } catch (error) {
    if (!error.status) console.error('API failure:',error.code || error.name);
    return reply(error.status || 500,{error:error.status ? error.message : '服务暂时不可用，请重试'});
  }
});

init().then(() => { databaseReady = true; console.log('Neon database ready'); }).catch(error => {
  // 游客识别不依赖数据库；数据库不可用时仍启动识别服务，账户功能暂不可用。
  console.error('Database initialization failed; guest recognition remains available:',error.code || error.name);
}).finally(() => server.listen(PORT,'0.0.0.0',() => console.log('AI智营宝 V5.1 optional account',PORT)));
