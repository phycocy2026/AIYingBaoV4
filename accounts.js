'use strict';
const crypto=require('crypto');const {promisify}=require('util');const scrypt=promisify(crypto.scrypt);const {pool}=require('./database');
const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
const fail=(status,message)=>Object.assign(new Error(message),{status});
async function passwordHash(p,salt=crypto.randomBytes(16).toString('hex')){return salt+':'+(await scrypt(p,salt,64)).toString('hex');}
async function verify(p,h){const a=Buffer.from(await passwordHash(p,h.split(':')[0])),b=Buffer.from(h);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
async function session(id){const token=crypto.randomBytes(32).toString('hex');await pool.query('INSERT INTO sessions VALUES($1,$2,now()+interval \'7 days\')',[hash(token),id]);return {token};}
async function auth(req){const t=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'');if(!t)throw fail(401,'请先登录');const r=await pool.query('SELECT users.id,users.email,users.profile FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=$1 AND expires_at>now()',[hash(t[1])]);if(!r.rowCount)throw fail(401,'登录已失效，请重新登录');return {...r.rows[0],tokenHash:hash(t[1])};}
const attempts=new Map();function limit(req){const key=req.socket.remoteAddress||'unknown',now=Date.now();if(attempts.size>10000)for(const [k,v] of attempts)if(v.end<now)attempts.delete(k);let v=attempts.get(key);if(!v||v.end<now)v={end:now+60000,n:0};if(++v.n>20)throw fail(429,'操作过于频繁，请稍后重试');attempts.set(key,v);}
async function route(req,path,body){const method=req.method;
 if(method==='POST'&&['/api/register','/api/login'].includes(path)){limit(req);const email=String(body.email||'').trim().toLowerCase(),p=body.password;if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof p!=='string'||p.length<8||p.length>128)throw fail(400,'请输入有效邮箱及8–128位密码');if(path.endsWith('register')){const id=crypto.randomUUID();try{await pool.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)',[id,email,await passwordHash(p)]);}catch(e){if(e.code==='23505')throw fail(409,'无法注册，请尝试登录');throw e;}return session(id);}const r=await pool.query('SELECT id,password_hash FROM users WHERE email=$1',[email]);const h=r.rows[0]?.password_hash||'00000000000000000000000000000000:'+ '0'.repeat(128);if(!await verify(p,h)||!r.rowCount)throw fail(401,'邮箱或密码错误');return session(r.rows[0].id);}
 const u=await auth(req);
 if(path==='/api/me'&&method==='GET')return {email:u.email,profile:u.profile};
 if(path==='/api/logout'&&method==='POST'){await pool.query('DELETE FROM sessions WHERE token_hash=$1',[u.tokenHash]);return {ok:true};}
 if(path==='/api/profile'&&method==='POST'){const p={gender:body.gender,age:Number(body.age),height:Number(body.height),weight:Number(body.weight),goal:body.goal,activity:Number(body.activity)};if(!['female','male'].includes(p.gender)||!['maintain','loss','gain'].includes(p.goal)||![1.2,1.375,1.55,1.725].includes(p.activity)||!Number.isInteger(p.age)||p.age<12||p.age>100||!Number.isFinite(p.height)||p.height<120||p.height>230||!Number.isFinite(p.weight)||p.weight<30||p.weight>250)throw fail(400,'身体档案参数不合法');await pool.query('UPDATE users SET profile=$1 WHERE id=$2',[JSON.stringify(p),u.id]);return {profile:p};}
 if(path==='/api/meals'&&method==='GET'){const r=await pool.query('SELECT id,result,created_at FROM meals WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1000',[u.id]);return {meals:r.rows};}
 const m=/^\/api\/meals\/([a-f0-9-]{36})$/.exec(path);if(m&&method==='DELETE'){const r=await pool.query('DELETE FROM meals WHERE user_id=$1 AND id::text=$2',[u.id,m[1]]);if(!r.rowCount)throw fail(404,'记录不存在');return {ok:true};}
 throw fail(404,'接口不存在');}
async function saveMeal(id,result){const mealId=crypto.randomUUID();await pool.query('INSERT INTO meals(id,user_id,result) VALUES($1,$2,$3)',[mealId,id,JSON.stringify(result)]);return mealId;}
module.exports={route,auth,saveMeal};
