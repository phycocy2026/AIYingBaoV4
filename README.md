# AI智营宝 V5.1（基于 V5.0.8，游客优先 + 可选账户）

## 1. 本次改动原则

- 保留 V5.0.8 的身体信息、活动水平、步数、推荐对象、糖尿病/高血压/高血脂/肥胖细分、肾功能不全成分提示、营养计算、AI餐食识别和三餐推荐逻辑。
- 打开网页直接进入应用，不强制注册或登录。
- 游客可使用全部核心功能；身体档案和饮食历史只保存在当前浏览器的 localStorage。
- 游客识别餐食时不携带账户令牌，识别结果只保存在浏览器本地，不写入 Neon。
- 用户主动注册/登录后，才使用 Neon 保存账户档案和云端饮食历史。
- 登录时如检测到游客本地档案或饮食记录，会先询问是否同步；只有用户确认后才上传。同步成功后清除本地饮食记录副本。
- 登录用户的识别结果由后端自动写入该账户；退出登录后回到游客模式，本地游客记录仍保留。

## 2. 文件清单

### GitHub Pages 前端（上传到网站根目录）

- `index.html`
- `styles.css`
- `app.js`
- `top5_translate.js`
- `account-ui.js`（新增）

### Render 后端（上传到 Node 服务仓库根目录）

- `package.json`
- `vision-proxy-server.js`
- `database.js`
- `accounts.js`

后端改动的关键点：`POST /api/vision-recognition` 允许游客无令牌调用；若携带有效账户令牌则自动保存到该账户。账户资料和云端记录仍要求登录。

## 3. Render 环境变量

保留现有 Neon PostgreSQL 数据库和阿里云百炼密钥：

- `DATABASE_URL`：Neon PostgreSQL 连接字符串。只放在 Render Environment，不要提交到 GitHub。
- `DASHSCOPE_API_KEY`：阿里云百炼 API Key。只放在 Render Environment。
- `FRONTEND_ORIGINS`：GitHub Pages 站点的完整 origin，例如 `https://phycocy2026.github.io`。不要包含仓库路径、末尾斜杠或空格。

Build Command：`npm install`

Start Command：`npm start`

Health Check Path：`/health`

建议 Node.js 22 或更高的稳定 LTS 版本（最低 18）。若当前 Render 服务已配置以上变量，通常不需要重新创建 Neon 数据库。

## 4. 前端 API 地址

`app.js` 和 `account-ui.js` 的默认地址为：

`https://aiyingbao-v6.onrender.com/api/vision-recognition`

如果 Render 服务域名不同，请同时修改这两个文件中的默认地址；也可在它们加载前定义 `window.AIYINGBAO_API_URL`，值必须是完整的 `/api/vision-recognition` URL。

## 5. 部署顺序

1. 先备份 GitHub 仓库和 Render 当前代码。
2. 将后端四个文件覆盖到 Render 对应 GitHub 仓库根目录，提交后等待 Render 部署成功。
3. 检查 `https://你的Render域名/health`，应返回 `ok:true` 和 `version:5.1.0-optional-account`。
4. 再将五个前端文件上传到 GitHub Pages 根目录。
5. 强制刷新网页（Ctrl+F5），确认首页直接进入，不出现强制登录页。

## 6. 建议验收顺序

### 游客模式

1. 使用无痕窗口打开网页，确认无需注册即可进入。
2. 修改身体信息、推荐对象、疾病细分和个人蛋白目标，刷新页面，确认本地档案恢复。
3. 上传餐食照片并识别，确认结果正常显示并新增一条饮食记录。
4. 刷新页面，确认记录仍在；查看日期筛选、今日营养合计、近7日热量趋势和删除功能。
5. 在 Render/Neon 检查游客识别没有写入 `meals` 表。

### 注册及登录

1. 点击右上角“登录 / 注册”，使用有效邮箱和至少8位密码注册。
2. 注册前先产生几条游客记录，再注册，确认系统询问是否同步。
3. 选择同步，确认个人档案及饮食记录进入云端；换浏览器登录同一账号，确认云端记录可见。
4. 退出登录，确认回到游客模式；本地游客记录不会因退出而被删除。
5. 测试错误密码、重复邮箱、删除记录、刷新恢复及不同账号之间的数据隔离。

## 7. 数据与隐私说明

- 游客数据只保存在当前浏览器。清除浏览器站点数据、使用其他设备或浏览器后，游客数据不会自动迁移。
- 游客照片只用于当前识别请求，不保存原始照片；识别结果在浏览器本地保存。
- 登录用户的识别结果和账户档案保存到 Neon；本版本不保存原始餐食照片。
- 账户密码由后端使用 scrypt 加盐哈希，不保存明文密码；登录令牌保存在 sessionStorage，服务端保存令牌哈希。
- 本版本邮箱不做归属验证，尚未实现密码找回、邮箱验证、账号注销和专业医疗级隐私合规审查。公开推广前建议补充这些能力。
- 游客本地历史最多保留最近500条；云端历史页面读取最近1000条。用户可在历史页面逐条删除。
- 营养估算及疾病饮食提示仅用于健康教育和日常参考，不构成诊断或个体化医疗处方。

## 8. 本地检查

运行：

```bash
npm install
npm run check
```

注意：语法检查不等于已完成真实 Render、Neon 和阿里云百炼端到端联调。正式替换线上代码前，请先备份并按第6节逐项验收。
