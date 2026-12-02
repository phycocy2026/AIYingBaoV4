(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const API_URL = window.AIYINGBAO_API_URL || localStorage.getItem('aiyingbaoApiUrl') || 'https://aiyingbao-v6.onrender.com/api/vision-recognition';
  const API_BASE = new URL(API_URL, window.location.href).origin;
  const KEYS = { profile: 'aiyb_v51_guest_profile', meals: 'aiyb_v51_guest_meals', token: 'aiybToken' };
  const PROFILE_FIELDS = ['gender','age','height','weight','goal','activity','steps','audience','cardioSubtype','renalStatus','personalProtein'];
  const NUTRIENTS = [['calories','热量 kcal'],['protein','蛋白质 g'],['carbs','碳水 g'],['fat','脂肪 g']];
  let token = sessionStorage.getItem(KEYS.token) || '';
  let cloudMeals = [];
  let cloudMode = false;
  let profileTimer = null;
  let busy = false;
  let suppressProfileSave = false;

  function readLocal(key, fallback) {
    try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; }
    catch { return fallback; }
  }
  function writeLocal(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { setStatus('浏览器本地存储空间不足，部分记录可能无法保存。'); return false; }
  }
  function localMeals() { const v = readLocal(KEYS.meals, []); return Array.isArray(v) ? v : []; }
  function getProfile() {
    const profile = {};
    PROFILE_FIELDS.forEach(id => { const el = $(id); if (el) profile[id] = el.value; });
    return profile;
  }
  function restoreProfile(profile) {
    if (!profile || typeof profile !== 'object') return;
    PROFILE_FIELDS.forEach(id => { if ($(id) && profile[id] !== undefined && profile[id] !== null) $(id).value = profile[id]; });
    suppressProfileSave = true;
    ['audience','cardioSubtype','renalStatus','gender','age','height','weight','goal','activity','steps','personalProtein'].forEach(id => {
      const el = $(id); if (el) el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    suppressProfileSave = false;
  }
  function saveProfile() {
    if (suppressProfileSave) return;
    const profile = getProfile();
    if (!token) writeLocal(KEYS.profile, profile);
    if (token) {
      clearTimeout(profileTimer);
      profileTimer = setTimeout(() => request('/api/profile', { method: 'POST', body: { profile } }).catch(e => setStatus('云端档案暂未同步：' + e.message)), 800);
    }
  }
  function setStatus(message) { const el = $('historyStatus'); if (el) el.textContent = message; }
  function setMode(isCloud, email) {
    cloudMode = !!isCloud;
    $('accountMode').textContent = cloudMode ? '已登录' : '游客体验';
    $('accountMode').classList.toggle('mode-chip-user', cloudMode);
    $('accountOpen').hidden = cloudMode;
    $('logoutButton').hidden = !cloudMode;
    $('logoutButton').textContent = cloudMode ? '退出登录' : '退出登录';
    $('historyIntro').textContent = cloudMode
      ? '当前显示账户云端记录，可在其他设备登录后继续查看。'
      : '游客记录仅保存在当前浏览器；注册或登录后可选择同步到个人账户。';
    if (email) $('accountMode').title = email;
  }
  function getAuthHeaders() { return token ? { Authorization: 'Bearer ' + token } : {}; }
  async function request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...getAuthHeaders(), ...(options.headers || {}) };
    const response = await fetch(API_BASE + path, {
      method: options.method || 'GET', headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && token) clearSessionToGuest();
      throw new Error(data.error || '请求失败（' + response.status + '）');
    }
    return data;
  }
  function formatDate(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '时间未知';
    return d.toLocaleString('zh-CN', { year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
  }
  function dayKey(value) {
    const d = new Date(value); if (Number.isNaN(d.getTime())) return '';
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
  }
  function node(tag, value) { const el = document.createElement(tag); if (value !== undefined) el.textContent = value; return el; }
  function mealResult(meal) { return meal.result || meal; }
  function nutrientTotal(rows, key) {
    return Math.round(rows.reduce((sum, meal) => sum + (Number(mealResult(meal).nutrition?.[key]) || 0), 0) * 10) / 10;
  }
  function renderHistory() {
    const rows = cloudMode ? cloudMeals : localMeals();
    const filter = $('historyDate').value;
    const today = dayKey(new Date());
    const todayRows = rows.filter(m => dayKey(m.created_at || m.createdAt) === today);
    $('dailyTotals').replaceChildren(...NUTRIENTS.map(([key,label]) => {
      const card = node('div'); card.append(node('b', String(nutrientTotal(todayRows,key))), node('small',label)); return card;
    }));
    const trend = Array.from({length:7}, (_,i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); const k = dayKey(d); return { day:k.slice(5), calories:nutrientTotal(rows.filter(m => dayKey(m.created_at || m.createdAt) === k),'calories') }; });
    const max = Math.max(1, ...trend.map(x => x.calories));
    $('weekTrend').replaceChildren(...trend.map(item => {
      const row = node('div'); row.className = 'week-row';
      const bar = node('i'), fill = node('b'); fill.style.width = (item.calories / max * 100) + '%'; bar.append(fill);
      row.append(node('span',item.day),bar,node('strong',item.calories + ' kcal')); return row;
    }));
    const filtered = rows.filter(m => !filter || dayKey(m.created_at || m.createdAt) === filter);
    const list = filtered.map(meal => {
      const result = mealResult(meal), nutrition = result.nutrition || {};
      const article = node('article'); article.className = 'history-item';
      article.append(node('strong',(result.foodCategory || '餐食') + ' · ' + formatDate(meal.created_at || meal.createdAt)));
      article.append(node('p',NUTRIENTS.map(([key,label]) => label + ' ' + (nutrition[key] ?? '—')).join(' / ')));
      article.append(node('p','可见食材：' + ((result.ingredients || []).join('、') || '未提供')));
      const details = node('details'); details.append(node('summary','查看识别详情'));
      details.append(node('p','可信度：' + (Number(result.confidence) <= 1 ? (Number(result.confidence)||0)*100 : Number(result.confidence)||0).toFixed(1) + '%'));
      details.append(node('p','Top-5：' + ((result.top5 || []).map(x => (x.name || '') + ' ' + (x.score ?? '') + '%').join('；') || '无')));
      article.append(details);
      const del = node('button','删除记录'); del.type = 'button'; del.className = 'secondary delete-meal';
      del.addEventListener('click', async () => {
        if (!confirm('确定删除这条饮食记录吗？')) return;
        try {
          if (cloudMode) { await request('/api/meals/' + encodeURIComponent(meal.id), { method:'DELETE' }); await refreshCloudHistory(); }
          else { writeLocal(KEYS.meals, localMeals().filter(x => x.id !== meal.id)); renderHistory(); }
        } catch (e) { setStatus('删除失败：' + e.message); }
      });
      article.append(del); return article;
    });
    $('historyList').replaceChildren(...list);
    if (!filtered.length) $('historyList').append(node('p','暂无饮食记录。完成一次餐食识别后，记录会自动显示在这里。'));
    if (!cloudMode) setStatus('游客本地记录：' + rows.length + ' 条。仅当前浏览器可见。');
    else setStatus('账户云端记录：' + rows.length + ' 条。');
  }
  async function refreshCloudHistory() {
    if (!token) return;
    const result = await request('/api/meals');
    cloudMeals = Array.isArray(result.meals) ? result.meals : [];
    renderHistory();
  }
  async function recordMeal(result) {
    const entry = { id: result.mealId || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), created_at: new Date().toISOString(), result: {
      foodCategory: result.foodCategory || '混合餐食', ingredients: Array.isArray(result.ingredients) ? result.ingredients : [], nutrition: result.nutrition || {}, confidence: result.confidence || 0, top5: Array.isArray(result.top5) ? result.top5 : []
    }};
    if (token) {
      try {
        if (!result.mealId) await request('/api/meals', { method:'POST', body:{ result:entry.result, created_at:entry.created_at } });
        await refreshCloudHistory();
      } catch (e) { setStatus('云端记录保存失败：' + e.message + '。本条结果暂未加入云端历史。'); }
    } else {
      const rows = localMeals(); rows.unshift(entry); writeLocal(KEYS.meals, rows.slice(0,500)); renderHistory();
    }
  }
  async function syncGuestData() {
    const rows = localMeals();
    const profile = readLocal(KEYS.profile, null);
    if (profile) { await request('/api/profile', { method:'POST', body:{ profile } }); localStorage.removeItem(KEYS.profile); }
    if (rows.length) {
      await request('/api/meals/import', { method:'POST', body:{ meals: rows.slice(0,500).map(m => ({ result:mealResult(m), created_at:m.created_at || m.createdAt })) } });
      writeLocal(KEYS.meals, []);
    }
  }
  function openModal() { $('accountModal').hidden = false; $('authStatus').textContent = '游客可直接使用全部核心功能；登录后可同步个人记录。'; $('authEmail').focus(); }
  function closeModal() { $('accountModal').hidden = true; }
  function clearSessionToGuest() {
    token = ''; sessionStorage.removeItem(KEYS.token); cloudMeals = []; setMode(false);
    restoreProfile(readLocal(KEYS.profile, null)); renderHistory();
  }
  async function openAccount() {
    const me = await request('/api/me');
    setMode(true, me.email || '');
    if (me.profile) restoreProfile(me.profile);
    else { $('profileForm').reset(); restoreProfile(getProfile()); }
    await refreshCloudHistory();
    closeModal();
  }
  async function authenticate(path) {
    if (busy) return;
    if (!$('authForm').reportValidity()) return;
    busy = true; $('loginButton').disabled = true; $('registerButton').disabled = true;
    $('authStatus').textContent = '正在连接账户服务…';
    try {
      const result = await request(path, { method:'POST', body:{ email:$('authEmail').value.trim(), password:$('authPassword').value } });
      token = result.token; sessionStorage.setItem(KEYS.token, token); $('authPassword').value = '';
      const pending = localMeals();
      const hasLocalProfile = !!readLocal(KEYS.profile, null);
      if ((pending.length || hasLocalProfile) && confirm('检测到本地游客数据：' + pending.length + ' 条饮食记录' + (hasLocalProfile ? '及一份身体档案' : '') + '。是否同步到当前账户？同步成功后会清除本地饮食记录副本。')) {
        $('authStatus').textContent = '正在同步游客档案和饮食记录…';
        await syncGuestData();
      }
      await openAccount();
    } catch (e) {
      $('authStatus').textContent = e.message;
      if (token) { token = ''; sessionStorage.removeItem(KEYS.token); }
    } finally { busy = false; $('loginButton').disabled = false; $('registerButton').disabled = false; }
  }
  async function logout() {
    try { if (token) await request('/api/logout',{method:'POST',body:{}}); }
    catch (e) { console.warn('Logout request failed:',e.message); }
    token = ''; sessionStorage.removeItem(KEYS.token); cloudMeals = []; setMode(false);
    restoreProfile(readLocal(KEYS.profile,null)); renderHistory();
    setStatus('已退出账户，当前以游客模式继续使用。游客记录仍保留在本地浏览器。');
  }

  $('accountOpen').addEventListener('click',openModal);
  $('accountClose').addEventListener('click',closeModal);
  $('accountModal').addEventListener('click',e => { if (e.target === $('accountModal')) closeModal(); });
  $('authForm').addEventListener('submit',e => { e.preventDefault(); authenticate('/api/login'); });
  $('registerButton').addEventListener('click',() => authenticate('/api/register'));
  $('logoutButton').addEventListener('click',logout);
  $('refreshHistory').addEventListener('click',() => cloudMode ? refreshCloudHistory().catch(e => setStatus(e.message)) : renderHistory());
  $('historyDate').addEventListener('change',renderHistory);
  $('clearDate').addEventListener('click',() => { $('historyDate').value=''; renderHistory(); });
  PROFILE_FIELDS.forEach(id => { if ($(id)) ['input','change'].forEach(evt => $(id).addEventListener(evt,saveProfile)); });

  window.AIAccount = { getAuthHeaders, recordMeal, saveProfile, refreshHistory: () => cloudMode ? refreshCloudHistory() : renderHistory(), get loggedIn(){return !!token;} };
  setMode(false);
  restoreProfile(readLocal(KEYS.profile,null));
  renderHistory();
  if (token) openAccount().catch(e => { console.warn('Session restore failed:',e.message); clearSessionToGuest(); });
})();
