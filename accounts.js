'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);
const { pool } = require('./database');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

async function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}
async function verifyPassword(password, stored) {
  const salt = String(stored || '').split(':')[0];
  const expected = Buffer.from(stored || '');
  const actual = Buffer.from(await passwordHash(password, salt));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')", [hash(token), userId]);
  return { token };
}
async function auth(req) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '');
  if (!match) throw fail(401, '请先登录');
  const tokenHash = hash(match[1]);
  const result = await pool.query(
    'SELECT users.id, users.email, users.profile FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now()',
    [tokenHash]
  );
  if (!result.rowCount) throw fail(401, '登录已失效，请重新登录');
  return { ...result.rows[0], tokenHash };
}
async function optionalAuth(req) {
  const header = req.headers.authorization;
  if (!header) return null;
  return auth(req);
}
const attempts = new Map();
function limit(req, namespace = 'auth', maximum = 20) {
  const key = namespace + ':' + (req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  if (attempts.size > 10000) for (const [k,v] of attempts) if (v.end < now) attempts.delete(k);
  let item = attempts.get(key);
  if (!item || item.end < now) item = { end: now + 60000, n: 0 };
  if (++item.n > maximum) throw fail(429, '操作过于频繁，请稍后重试');
  attempts.set(key, item);
}
function cleanProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, '身体档案格式不正确');
  const allowed = ['gender','age','height','weight','goal','activity','steps','audience','cardioSubtype','renalStatus','personalProtein'];
  const profile = {};
  for (const key of allowed) if (input[key] !== undefined) profile[key] = input[key];
  if (profile.gender !== undefined && !['female','male'].includes(profile.gender)) throw fail(400, '性别参数不合法');
  if (profile.goal !== undefined && !['maintain','loss','gain'].includes(profile.goal)) throw fail(400, '健康目标参数不合法');
  if (profile.age !== undefined && (!Number.isFinite(Number(profile.age)) || Number(profile.age) < 12 || Number(profile.age) > 100)) throw fail(400, '年龄参数不合法');
  if (profile.height !== undefined && (!Number.isFinite(Number(profile.height)) || Number(profile.height) < 120 || Number(profile.height) > 230)) throw fail(400, '身高参数不合法');
  if (profile.weight !== undefined && (!Number.isFinite(Number(profile.weight)) || Number(profile.weight) < 30 || Number(profile.weight) > 250)) throw fail(400, '体重参数不合法');
  if (profile.activity !== undefined && ![1.2,1.375,1.55,1.725].includes(Number(profile.activity))) throw fail(400, '活动水平参数不合法');
  if (profile.steps !== undefined && (!Number.isFinite(Number(profile.steps)) || Number(profile.steps) < 0 || Number(profile.steps) > 100000)) throw fail(400, '步数参数不合法');
  return profile;
}
function cleanMealResult(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, '饮食记录格式不正确');
  const n = input.nutrition || {};
  const num = key => Math.max(0, Math.min(100000, Number(n[key]) || 0));
  return {
    foodCategory: String(input.foodCategory || '混合餐食').slice(0,80),
    ingredients: Array.isArray(input.ingredients) ? input.ingredients.slice(0,30).map(x => String(x).slice(0,80)) : [],
    nutrition: { calories:num('calories'), protein:num('protein'), carbs:num('carbs'), fat:num('fat') },
    confidence: Math.max(0,Math.min(1,Number(input.confidence)||0)),
    top5: Array.isArray(input.top5) ? input.top5.slice(0,5).map(x => ({ name:String(x.name||'').slice(0,80), score:Math.max(0,Math.min(100,Number(x.score)||0)) })) : []
  };
}
async function saveMeal(userId, result, createdAt) {
  const id = crypto.randomUUID();
  const date = createdAt && Number.isFinite(Date.parse(createdAt)) ? new Date(createdAt).toISOString() : null;
  await pool.query(
    'INSERT INTO meals(id,user_id,result,created_at) VALUES($1,$2,$3,COALESCE($4::timestamptz,now()))',
    [id, userId, JSON.stringify(cleanMealResult(result)), date]
  );
  return id;
}
async function route(req, path, body) {
  const method = req.method;
  if (method === 'POST' && ['/api/register','/api/login'].includes(path)) {
    limit(req, 'account', 20);
    const email = String(body.email || '').trim().toLowerCase();
    const password = body.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw fail(400, '请输入有效邮箱及8–128位密码');
    }
    if (path.endsWith('/register')) {
      const id = crypto.randomUUID();
      try {
        await pool.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)', [id,email,await passwordHash(password)]);
      } catch (error) {
        if (error.code === '23505') throw fail(409, '该邮箱已注册，请直接登录');
        throw error;
      }
      return createSession(id);
    }
    const result = await pool.query('SELECT id,password_hash FROM users WHERE email=$1', [email]);
    const fallback = '00000000000000000000000000000000:' + '0'.repeat(128);
    const valid = await verifyPassword(password, result.rows[0]?.password_hash || fallback);
    if (!result.rowCount || !valid) throw fail(401, '邮箱或密码错误');
    return createSession(result.rows[0].id);
  }

  const user = await auth(req);
  if (path === '/api/me' && method === 'GET') return { email:user.email, profile:user.profile || null };
  if (path === '/api/logout' && method === 'POST') {
    await pool.query('DELETE FROM sessions WHERE token_hash=$1', [user.tokenHash]);
    return { ok:true };
  }
  if (path === '/api/profile' && method === 'POST') {
    const profile = cleanProfile(body.profile || body);
    await pool.query('UPDATE users SET profile=$1 WHERE id=$2', [JSON.stringify(profile),user.id]);
    return { profile };
  }
  if (path === '/api/meals' && method === 'GET') {
    const result = await pool.query('SELECT id,result,created_at FROM meals WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1000', [user.id]);
    return { meals:result.rows };
  }
  if (path === '/api/meals' && method === 'POST') {
    const id = await saveMeal(user.id, body.result, body.created_at);
    return { id };
  }
  if (path === '/api/meals/import' && method === 'POST') {
    if (!Array.isArray(body.meals) || body.meals.length > 500) throw fail(400, '一次最多同步500条记录');
    let imported = 0;
    for (const meal of body.meals) {
      if (!meal || typeof meal !== 'object') continue;
      await saveMeal(user.id, meal.result, meal.created_at);
      imported++;
    }
    return { imported };
  }
  const match = /^\/api\/meals\/([a-f0-9-]{36})$/.exec(path);
  if (match && method === 'DELETE') {
    const result = await pool.query('DELETE FROM meals WHERE user_id=$1 AND id::text=$2', [user.id,match[1]]);
    if (!result.rowCount) throw fail(404, '记录不存在');
    return { ok:true };
  }
  throw fail(404, '接口不存在');
}
module.exports = { route, auth, optionalAuth, saveMeal, cleanMealResult, limit };
