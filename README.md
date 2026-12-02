# AI智营宝 V6.0（6.0.0）

基于 V3.2.5 升级，保留 Qwen3-VL、照片最长边1600像素压缩、粗粒度餐食分类及原页面模块。新增邮箱密码注册登录、退出、个人身体档案、云端饮食历史、日期筛选、删除、今日四项营养合计和近7日热量趋势。识别成功后自动入库，不保存原照片。邮箱仅作账号，不验证邮箱归属；暂未实现密码找回或修改。登录凭证存于 sessionStorage，页面刷新可恢复，关闭标签页后通常需重新登录，服务端令牌有效期7天。

## 1. Render PostgreSQL
在 Render 创建持久化 PostgreSQL 数据库。复制内部连接地址（同区域服务），注意套餐的数据库有效期及备份策略。不要把数据库连接地址提交到 GitHub。应用首次启动自动创建 users、sessions、meals 表及索引，无需手工建表。

## 2. Render Node.js 服务
在原仓库根目录覆盖旧版文件，保留文件名。本版后端需要 `package.json`、`vision-proxy-server.js`、`database.js`、`accounts.js`。
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`
- 环境变量 `DATABASE_URL`：PostgreSQL 连接地址
- 环境变量 `DASHSCOPE_API_KEY`：阿里云百炼密钥
- 环境变量 `FRONTEND_ORIGINS`：前端实际 HTTPS origin，例如 `https://你的GitHub用户名.github.io`（不要包含仓库路径或末尾斜杠；多个 origin 用英文逗号分隔）
- 建议 Node.js 22；最低18。生产环境使用 HTTPS，数据库连接按提供商要求配置 TLS。

如已配置旧版 Render 服务，可直接升级，但必须先配置数据库和 CORS。旧版匿名访问接口将不再可用。若服务使用新域名，在 app.js 与 account-ui.js 中同步修改默认地址，或在两者加载之前设置 `window.AIYINGBAO_API_URL` 为完整识别接口 URL。

## 3. GitHub Pages 前端
上传 `index.html`、`styles.css`、`top5_translate.js`、`account-ui.js`、`app.js` 到原 GitHub Pages 根目录，建议与后端同步升级。默认接口仍为 https://aiyingbao2026.onrender.com/api/vision-recognition 。打开站点，注册账号并登录。

## 4. 验收测试
1. `npm run check` 检查全部 JS 语法。
2. 注册两个不同邮箱账号，验证重复注册、错误密码、退出后访问接口均被拒绝。
3. A账号保存个人档案、识别一张照片，刷新页面确认记录仍在；退出后使用另一浏览器或手机登录A，确认记录同步。
4. B账号登录后不能看到A的档案及历史；用B的令牌请求删除A记录应返回404。
5. 测试历史日期过滤、删除、当天营养合计、7日趋势；手机端上传照片验证原压缩功能。
6. 重启 Render，验证记录持久存在；确认 CORS 只允许配置的站点。

## 5. 安全与限制
使用 scrypt 加盐密码哈希、随机令牌及服务端令牌哈希、参数化 SQL、用户ID过滤、基础进程内注册/登录与识别限流。不储存照片或明文密码。生产公开使用前建议补充邮箱验证、密码重置、账号注销、隐私告知、数据库备份、代理层限流和真实端到端测试。历史列表显示最近1000条，数据库不会因此删除更旧记录；当前统计也基于返回记录。重复识别会产生新记录，可手动删除。历史按浏览器本地日期分组。原推荐、社区及教练主要为演示，不应当作个体诊疗或实际社区数据；步数未连接设备。原身体评分为简单参考值，不是临床评价。未在真实 Render、PostgreSQL、DashScope 上部署或执行联调；本交付仅完成本地代码语法和标签映射测试。
