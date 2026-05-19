# 🍜 我的美食地图

个人美食地点收藏、记录、分享 —— 纯静态网页，零服务器、零运维。

## 特性

- 🗺 高德地图（中国大陆体验最优）
- 📍 长按地图加店，自动逆地理编码填地址
- 🏷 15 种菜系分类 + 个人评分 + 推荐菜 + 备注
- 📷 照片上传（前端自动压缩到 200KB）
- 🔍 实时搜索 + 菜系/评分/访问状态筛选
- 🧭 "附近吃什么"按距离排序
- 📊 美食统计：覆盖率、菜系分布、Top 评分、未访问清单
- 📋 大众点评收藏批量导入（粘贴文本智能解析）
- 🔗 单店分享链接 `?id=xxx&place=...`（包含轻量店铺信息，不含照片）
- ☁️ GitHub repo 跨设备合并同步（可选）
- 📱 PWA：加桌面、离线可用
- 🌓 暗色模式自适应
- 🔐 访问密码（可选，公开 repo 时建议开启）

## 快速开始

### 1. 申请高德 Key（5 分钟）

1. 访问 https://console.amap.com/dev/key/app 并登录
2. 「应用管理 → 我的应用 → 创建新应用」
3. 添加 Key，**服务平台选 Web 端 (JS API)**
4. 复制生成的 Key + 安全密钥（jscode）

### 2. 本地试用

直接用现代浏览器打开 `index.html` 即可。第一次进入会引导你填高德 Key。

> 注意：本地通过 `file://` 协议打开时，浏览器定位功能 / Service Worker 不可用。
> 推荐用本地 HTTP 服务器：`python3 -m http.server 8000`，然后访问 `http://localhost:8000`。

### 3. 部署到 GitHub Pages（跨设备同步）

```bash
cd ~/Desktop/food-map
git init
git add -A
git commit -m "init food map"
gh repo create food-map --public --source=. --push   # 用 gh CLI
# 或手动：去 github.com 建 repo，git remote add origin xxx，git push
```

然后在 GitHub repo 设置：
- Settings → Pages → Source 选 `main` 分支 / `/` 根目录
- 等几分钟，访问 `https://<你的用户名>.github.io/food-map/`

### 4. 配置 GitHub 同步（让手机和电脑共享数据）

1. 申请 [Fine-grained PAT](https://github.com/settings/personal-access-tokens/new)
   - Repository access: Only select repositories → 选 `food-map`
   - Permissions: Contents → Read and write
2. 网页打开 → 右上角 ⚙ 设置 → GitHub 跨设备同步
3. 填入 owner / repo / branch / token
4. 点「⬆ 推到 GitHub」上传当前数据
5. 在其他设备打开网页，填同样的 token，点「⬇ 从 GitHub 拉取」合并远端数据

## 文件结构

```
food-map/
├── index.html          # 入口（含全部 UI 模板）
├── main.js             # 所有应用逻辑（Vue 3 + 高德 + GitHub 同步）
├── style.css           # 样式（响应式 + 暗色模式）
├── manifest.json       # PWA 清单
├── sw.js               # Service Worker（离线缓存）
├── data/
│   └── places.json     # 数据库（GitHub 同步时写入）
└── docs/
    ├── specs/          # 设计 spec
    └── plans/          # 实施计划
```

## 数据格式

```json
{
  "version": 1,
  "updatedAt": "ISO 时间",
  "places": [
    {
      "id": "uuid",
      "name": "店名",
      "address": "地址",
      "lng": 116.4074,
      "lat": 39.9042,
      "category": "huoguo",
      "price": 120,
      "rating": 4.5,
      "recommendDishes": ["毛肚", "鸭血"],
      "notes": "备注",
      "visited": true,
      "lastVisit": "2026-05-01",
      "photos": ["data:image/jpeg;base64,..."],
      "createdAt": "ISO 时间",
      "updatedAt": "ISO 时间"
    }
  ]
}
```

## 操作要点

| 操作 | 怎么做 |
|------|--------|
| 添加新店 | 在地图上**长按 0.6 秒**（手机）或**右键**（电脑）→ 弹出表单 |
| 查看店铺 | 点击地图标记 |
| 编辑/删除 | 信息卡里有「编辑」按钮 |
| 找附近 | 右下角 🧭 按钮 |
| 导航到店 | 信息卡里「导航」→ 自动调起高德 APP / 网页版 |
| 分享单店 | 信息卡里「分享」→ 链接复制到剪贴板；对方即使没有本地数据，也能打开链接里的基础店铺信息 |
| 备份数据 | 设置 → 数据导入/导出 → 导出 JSON |

## 浏览器要求

- Chrome / Edge / Safari 最新两版
- 移动端：iOS Safari 15+ / 微信内置浏览器
- 不支持 IE

## 隐私

- **PAT 永远只在 localStorage**，不会写入任何 JSON，不会上传任何第三方
- 推荐用 **private repo** 存数据（GitHub 免费账号 private repo 不能用 Pages，但可以本地用 + 手动推送）
- 公开 repo 想加密访问，开启「访问密码」功能

## License

MIT
