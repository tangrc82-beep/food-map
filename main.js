import { createApp, reactive, computed, watch, onMounted, nextTick } from 'vue';

// ============================================================
// 菜系定义（emoji + 颜色）
// ============================================================
// 注意：keywords 是数组——高德 PlaceSearch 不支持 | OR 语法，要分别请求再合并
const CATEGORIES = [
  { id: 'huoguo',     name: '火锅',   emoji: '🍲', color: '#E74C3C', keywords: ['火锅'] },
  { id: 'chuancai',   name: '川菜',   emoji: '🌶', color: '#C0392B', keywords: ['川菜'] },
  { id: 'yuecai',     name: '粤菜',   emoji: '🦐', color: '#27AE60', keywords: ['粤菜', '茶餐厅'] },
  { id: 'jiangzhe',   name: '江浙',   emoji: '🐟', color: '#16A085', keywords: ['江浙菜', '本帮菜'] },
  { id: 'xican',      name: '西餐',   emoji: '🥩', color: '#8E44AD', keywords: ['西餐', '牛排', '披萨'] },
  { id: 'riliao',     name: '日料',   emoji: '🍣', color: '#2980B9', keywords: ['日本料理', '寿司'] },
  { id: 'hancan',     name: '韩餐',   emoji: '🍱', color: '#D35400', keywords: ['韩国料理', '韩餐'] },
  { id: 'dongnanya',  name: '东南亚', emoji: '🍜', color: '#F39C12', keywords: ['东南亚菜', '泰国菜', '越南菜'] },
  { id: 'shaokao',    name: '烧烤',   emoji: '🍢', color: '#7F8C8D', keywords: ['烧烤'] },
  { id: 'mianshi',    name: '面食',   emoji: '🍝', color: '#E67E22', keywords: ['面馆', '拉面'] },
  { id: 'xiaochi',    name: '小吃',   emoji: '🥟', color: '#34495E', keywords: ['小吃', '快餐'] },
  { id: 'zaocan',     name: '早餐',   emoji: '🥐', color: '#95A5A6', keywords: ['早餐', '包子'] },
  { id: 'tianpin',    name: '甜品',   emoji: '🍰', color: '#FF6F91', keywords: ['甜品', '蛋糕', '冰淇淋'] },
  { id: 'kafei',      name: '咖啡',   emoji: '☕', color: '#6F4E37', keywords: ['咖啡'] },
  { id: 'qita',       name: '其他',   emoji: '🍽', color: '#95A5A6', keywords: ['餐厅'] },
];

// ============================================================
// localStorage 抽象
// ============================================================
const LS = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, val) { localStorage.setItem(key, JSON.stringify(val)); },
  remove(key) { localStorage.removeItem(key); },
};

// ============================================================
// 分享链接编码（不带照片，避免 URL 过长）
// ============================================================
function base64UrlEncode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeSharePlace(p) {
  const shared = {
    id: p.id,
    name: p.name,
    address: p.address || '',
    lng: p.lng,
    lat: p.lat,
    category: p.category || 'qita',
    price: p.price || null,
    rating: p.rating ?? 4,
    recommendDishes: p.recommendDishes || [],
    notes: p.notes || '',
    visited: !!p.visited,
    lastVisit: p.lastVisit || null,
    createdAt: p.createdAt || new Date().toISOString(),
    updatedAt: p.updatedAt || new Date().toISOString(),
  };
  return base64UrlEncode(JSON.stringify(shared));
}

function decodeSharePlace(payload) {
  const p = JSON.parse(base64UrlDecode(payload));
  if (!p || !p.name || !Number.isFinite(+p.lng) || !Number.isFinite(+p.lat)) {
    throw new Error('分享数据格式错误');
  }
  return {
    ...p,
    id: p.id || uuid(),
    lng: +p.lng,
    lat: +p.lat,
    photos: [],
  };
}

// ============================================================
// UUID v4 生成
// ============================================================
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// ============================================================
// Haversine 距离（km）
// ============================================================
function distance(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

// ============================================================
// 高德 POI 搜索 - 附近真实餐厅
// ============================================================
// 单关键字搜索（高德 PlaceSearch.searchNearBy 不支持 OR 语法）
function searchNearbyPOI(keyword, centerLngLat, radius = 3000) {
  return new Promise(resolve => {
    if (!window.AMap) return resolve([]);
    AMap.plugin('AMap.PlaceSearch', () => {
      // 不传 type，让 keyword 单独生效（type+keyword 取交集会过滤过严）
      const search = new AMap.PlaceSearch({
        pageSize: 25,
        pageIndex: 1,
        extensions: 'all',
      });
      search.searchNearBy(keyword, centerLngLat, radius, (status, result) => {
        console.debug('[POI]', keyword, '@', centerLngLat, 'r=', radius, '→', status, result?.poiList?.pois?.length ?? 0);
        if (status === 'complete' && result.poiList?.pois) {
          resolve(result.poiList.pois);
        } else {
          resolve([]);
        }
      });
    });
  });
}

// 多关键字并发搜索，结果去重
async function searchNearbyPOIs(keywords, centerLngLat, radius) {
  const results = await Promise.all(
    keywords.map(kw => searchNearbyPOI(kw, centerLngLat, radius))
  );
  const merged = [];
  const seen = new Set();
  for (const pois of results) {
    for (const p of pois) {
      if (!p.id || seen.has(p.id)) continue;
      seen.add(p.id);
      merged.push(p);
    }
  }
  return merged;
}

function poiToDiscoverItem(poi, userPos) {
  const lng = +poi.location.lng;
  const lat = +poi.location.lat;
  const biz = poi.biz_ext || {};
  return {
    poiId: poi.id,
    name: poi.name,
    address: poi.address || '',
    lng, lat,
    rating: biz.rating ? parseFloat(biz.rating) : null,
    cost: biz.cost ? parseFloat(biz.cost) : null,
    tel: poi.tel || '',
    type: poi.type || '',
    distance: userPos ? distance(userPos.lat, userPos.lng, lat, lng) : null,
  };
}

// 跳转外部 APP 搜索
function dianpingSearchUrl(keyword) {
  return `https://m.dianping.com/searchshop?keyword=${encodeURIComponent(keyword)}`;
}
function meituanSearchUrl(keyword) {
  return `https://www.meituan.com/s/${encodeURIComponent(keyword)}/`;
}

// ============================================================
// 高德 SDK 动态加载
// ============================================================
function loadAMap(key, security) {
  return new Promise((resolve, reject) => {
    if (window.AMap) return resolve(window.AMap);
    if (security) {
      window._AMapSecurityConfig = { securityJsCode: security };
    }
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${key}&plugin=AMap.Geocoder,AMap.Geolocation,AMap.MarkerCluster,AMap.PlaceSearch,AMap.CitySearch`;
    script.onload = () => resolve(window.AMap);
    script.onerror = () => reject(new Error('高德 SDK 加载失败，检查 key 是否有效'));
    document.head.appendChild(script);
  });
}

// ============================================================
// 照片压缩到 Base64 (< 200KB)
// ============================================================
function compressImage(file, maxKB = 200) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        const maxSide = 1200;
        if (width > maxSide || height > maxSide) {
          const scale = maxSide / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        let q = 0.85;
        let data = canvas.toDataURL('image/jpeg', q);
        while (data.length > maxKB * 1024 * 1.37 && q > 0.3) {
          q -= 0.1;
          data = canvas.toDataURL('image/jpeg', q);
        }
        resolve(data);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ============================================================
// GitHub API 读写
// ============================================================
async function ghGet(owner, repo, path, branch, token) {
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
  if (res.status === 404) return { sha: null, content: null };
  if (!res.ok) throw new Error(`GitHub GET 失败：${res.status} ${await res.text()}`);
  const json = await res.json();
  const content = decodeURIComponent(escape(atob(json.content.replace(/\n/g, ''))));
  return { sha: json.sha, content };
}

async function ghPut(owner, repo, path, branch, token, content, sha, message) {
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
  const body = {
    message: message || `Update ${path}`,
    content: btoa(unescape(encodeURIComponent(content))),
    branch,
  };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub PUT 失败：${res.status} ${await res.text()}`);
  return await res.json();
}

// ============================================================
// 大众点评粘贴文本解析（基于常见格式启发式）
// ============================================================
function parseDianpingText(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const results = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 启发：店名通常较短且不含数字开头；地址多含"路/街/号"
    if (/[路街道巷号]/.test(line) && line.length < 80) {
      // 把前一行视作店名候选
      const name = lines[i - 1];
      if (name && name.length < 30 && !/^\d/.test(name)) {
        results.push({ name, address: line, _selected: true });
      }
    }
  }
  // 去重
  const seen = new Set();
  return results.filter(r => {
    const k = r.name + r.address;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ============================================================
// Vue 应用
// ============================================================
const App = {
  setup() {
    // ---- 配置 ----
    const amapKey = reactive({ v: LS.get('amap_key', '') });
    const amapSecurity = reactive({ v: LS.get('amap_security', '') });
    const keyInput = reactive({ v: '' });
    const securityInput = reactive({ v: '' });

    // ---- 数据 ----
    const places = reactive(LS.get('places', []));
    const search = reactive({ v: '' });
    const activeCategories = reactive(LS.get('active_cats', []));
    const minRating = reactive({ v: 0 });
    const visitFilter = reactive({ v: 'all' });

    // ---- UI 状态 ----
    const showForm = reactive({ v: false });
    const editingPlace = reactive({ v: null });
    const activePlace = reactive({ v: null });
    const showSettings = reactive({ v: false });
    const showNearby = reactive({ v: false });
    const showStats = reactive({ v: false });
    const showImportDianping = reactive({ v: false });
    const zoomPhoto = reactive({ v: null });
    const toast = reactive({ v: null });
    const nearbyRadius = reactive({ v: 3 });
    const nearbySort = reactive({ v: 'distance' });
    const showPoiResults = reactive({ v: false });

    // ---- 表单 ----
    const form = reactive({
      name: '', address: '', lng: 0, lat: 0,
      category: 'huoguo', price: null, rating: 4,
      dishesStr: '', notes: '', visited: false, lastVisit: '',
      photos: [],
    });

    // ---- 大众点评 ----
    const dianpingText = reactive({ v: '' });
    const dianpingParsed = reactive([]);

    // ---- POI 发现 ----
    const discoverResults = reactive([]);     // 高德 POI 搜索结果（标准化后）
    const discoverLoading = reactive({ v: false });
    const discoverActivePoi = reactive({ v: null }); // 当前点击的 POI（弹卡片）
    const discoverRadius = reactive({ v: LS.get('discover_radius', 3) }); // km
    const lastDiscoverKey = reactive({ v: '' }); // 缓存键 防重复搜索

    // ---- 位置校准 ----
    const calibrating = reactive({ v: false }); // 是否处于校准模式
    const manualLocation = reactive({ v: LS.get('manual_location', null) });
    const locationSource = reactive({ v: '' }); // 'manual' | 'gps' | 'wifi' | 'ip' | ''

    // ---- GitHub ----
    const ghOwner = reactive({ v: LS.get('gh_owner', '') });
    const ghRepo = reactive({ v: LS.get('gh_repo', 'food-map') });
    const ghBranch = reactive({ v: LS.get('gh_branch', 'main') });
    const ghToken = reactive({ v: LS.get('gh_token', '') });
    const ghStatus = reactive({ v: '' });

    // ---- 密码 ----
    const accessPassword = reactive({ v: LS.get('access_password', '') });

    // ---- 地图状态 ----
    let map = null;
    let markers = [];
    let poiMarkers = []; // POI 发现的标记
    let cluster = null;
    let userLocation = null;

    // ============================================================
    // 工具
    // ============================================================
    function showToast(msg, type = 'info') {
      toast.v = { msg, type };
      setTimeout(() => { toast.v = null; }, 2500);
    }
    function getCat(id) { return CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length-1]; }

    function updateTopbarHeight() {
      const topbar = document.querySelector('.topbar');
      if (!topbar) return;
      document.body.style.setProperty('--topbar-height', `${Math.ceil(topbar.getBoundingClientRect().height)}px`);
      if (map) map.resize();
    }

    // ============================================================
    // 数据持久化
    // ============================================================
    function persistPlaces() {
      LS.set('places', places);
    }

    async function fetchPlacesJson() {
      const res = await fetch('./data/places.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(`读取默认数据失败：${res.status}`);
      const data = await res.json();
      const arr = data.places || data;
      return Array.isArray(arr) ? arr : [];
    }

    function placeUpdatedAt(p) {
      const t = Date.parse(p?.updatedAt || p?.createdAt || '');
      return Number.isFinite(t) ? t : 0;
    }

    function samePlaceKey(p) {
      return `${(p.name || '').trim().toLowerCase()}|${(p.address || '').trim().toLowerCase()}`;
    }

    function mergePlacesIntoLocal(incoming) {
      const stats = { added: 0, updated: 0, skipped: 0, changed: false };
      if (!Array.isArray(incoming)) return stats;

      incoming.forEach(raw => {
        if (!raw || !raw.name || !Number.isFinite(+raw.lng) || !Number.isFinite(+raw.lat)) {
          stats.skipped++;
          return;
        }
        const p = {
          ...raw,
          id: raw.id || uuid(),
          lng: +raw.lng,
          lat: +raw.lat,
          category: raw.category || 'qita',
          rating: raw.rating ?? 4,
          recommendDishes: raw.recommendDishes || [],
          photos: raw.photos || [],
        };
        const byId = places.findIndex(x => x.id === p.id);
        if (byId >= 0) {
          if (placeUpdatedAt(p) > placeUpdatedAt(places[byId])) {
            places.splice(byId, 1, { ...places[byId], ...p });
            stats.updated++;
            stats.changed = true;
          } else {
            stats.skipped++;
          }
          return;
        }

        const key = samePlaceKey(p);
        const duplicate = places.find(x => samePlaceKey(x) === key);
        if (duplicate) {
          stats.skipped++;
          return;
        }

        places.push(p);
        stats.added++;
        stats.changed = true;
      });

      return stats;
    }

    async function loadDefaultPlaces() {
      if (places.length) return { added: 0, updated: 0, skipped: 0, changed: false };
      try {
        const defaults = await fetchPlacesJson();
        const stats = mergePlacesIntoLocal(defaults);
        if (stats.changed) persistPlaces();
        return stats;
      } catch (e) {
        console.warn('默认数据加载失败:', e);
        return { added: 0, updated: 0, skipped: 0, changed: false };
      }
    }

    // ============================================================
    // 筛选后的店铺
    // ============================================================
    const filteredPlaces = computed(() => {
      const kw = search.v.trim().toLowerCase();
      return places.filter(p => {
        if (kw) {
          const hay = [p.name, p.address, ...(p.recommendDishes || [])].join('|').toLowerCase();
          if (!hay.includes(kw)) return false;
        }
        if (activeCategories.length && !activeCategories.includes(p.category)) return false;
        if (p.rating < minRating.v) return false;
        if (visitFilter.v === 'visited' && !p.visited) return false;
        if (visitFilter.v === 'unvisited' && p.visited) return false;
        return true;
      });
    });

    // ============================================================
    // 附近列表
    // ============================================================
    const nearbyList = computed(() => {
      if (!userLocation) return [];
      const list = places.map(p => ({
        ...p,
        _distance: distance(userLocation.lat, userLocation.lng, p.lat, p.lng),
      })).filter(p => p._distance <= nearbyRadius.v);
      if (nearbySort.v === 'rating') list.sort((a, b) => b.rating - a.rating);
      else list.sort((a, b) => a._distance - b._distance);
      return list;
    });

    // POI 发现的附近列表（按当前菜系 + 距离）
    const discoverNearbyList = computed(() => {
      if (!discoverResults.length) return [];
      const list = [...discoverResults];
      if (nearbySort.v === 'rating') {
        list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
      } else {
        list.sort((a, b) => (a.distance || 0) - (b.distance || 0));
      }
      return list.filter(p => !p.distance || p.distance <= nearbyRadius.v);
    });

    const discoverPanelList = computed(() => discoverResults.slice(0, 30));

    // ============================================================
    // 统计
    // ============================================================
    const visitedCount = computed(() => places.filter(p => p.visited).length);
    const thisYearCount = computed(() => {
      const y = new Date().getFullYear().toString();
      return places.filter(p => p.createdAt && p.createdAt.startsWith(y)).length;
    });
    const catStats = computed(() => {
      const total = places.length || 1;
      return CATEGORIES.map(c => {
        const count = places.filter(p => p.category === c.id).length;
        return { ...c, count, percent: Math.round(count / total * 100) };
      }).filter(c => c.count > 0).sort((a, b) => b.count - a.count);
    });
    const topRated = computed(() =>
      [...places].sort((a, b) => b.rating - a.rating).slice(0, 5)
    );
    const unvisitedList = computed(() => places.filter(p => !p.visited));
    const storageSize = computed(() => Math.round(JSON.stringify(places).length / 1024));

    // ============================================================
    // 地图渲染
    // ============================================================
    function renderMarkers() {
      if (!map) return;
      markers.forEach(m => m.setMap(null));
      if (cluster) cluster.clearMarkers();
      markers = [];

      filteredPlaces.value.forEach(p => {
        const cat = getCat(p.category);
        const marker = new AMap.Marker({
          position: [p.lng, p.lat],
          content: `<div class="map-marker ${p.visited ? '' : 'unvisited'}" style="background:${cat.color}">${cat.emoji}</div>`,
          offset: new AMap.Pixel(-18, -36),
          anchor: 'bottom-center',
          extData: p.id,
        });
        marker.on('click', () => {
          activePlace.v = p;
        });
        markers.push(marker);
      });

      if (markers.length > 30) {
        cluster = new AMap.MarkerCluster(map, markers, { gridSize: 80 });
      } else {
        markers.forEach(m => m.setMap(map));
      }
    }

    // ============================================================
    // 渲染 POI 发现的标记（虚线 + 半透明，区别于个人收藏）
    // ============================================================
    function renderPoiMarkers() {
      if (!map) return;
      poiMarkers.forEach(m => m.setMap(null));
      poiMarkers = [];
      // 当前激活的菜系颜色（取最后一个）
      const activeCat = activeCategories.length
        ? getCat(activeCategories[activeCategories.length - 1])
        : getCat('qita');
      discoverResults.forEach(poi => {
        // 如果已在个人收藏中（同店名+地址），跳过
        const exists = places.find(p =>
          p.name === poi.name && (p.address || '').includes((poi.address || '').slice(0, 6))
        );
        if (exists) return;
        const m = new AMap.Marker({
          position: [poi.lng, poi.lat],
          content: `<div class="map-marker poi-marker" style="border-color:${activeCat.color}; color:${activeCat.color}">${activeCat.emoji}</div>`,
          offset: new AMap.Pixel(-18, -36),
          anchor: 'bottom-center',
        });
        m.on('click', () => { discoverActivePoi.v = poi; });
        m.setMap(map);
        poiMarkers.push(m);
      });
    }

    // ============================================================
    // 触发附近 POI 搜索（基于当前激活菜系 + 地图中心）
    // ============================================================
    async function searchDiscover() {
      if (!map || !window.AMap || !activeCategories.length) {
        discoverResults.splice(0, discoverResults.length);
        renderPoiMarkers();
        return;
      }
      // 搜索中心：以用户看到的【地图视野中心】为准（直觉一致）
      // 拖动地图后再点 chip，就会以新视野中心搜索
      const mapCenter = map.getCenter();
      const center = [+mapCenter.lng, +mapCenter.lat];
      const radiusM = discoverRadius.v * 1000;
      // 收集所有激活菜系的所有关键字（数组，不用 |）
      const allKeywords = [];
      activeCategories.forEach(id => {
        const kws = getCat(id).keywords || [];
        kws.forEach(k => { if (!allKeywords.includes(k)) allKeywords.push(k); });
      });
      if (!allKeywords.length) return;
      // 缓存键（同样请求不重复发）
      const key = `${allKeywords.join(',')}|${center[0].toFixed(3)},${center[1].toFixed(3)}|${radiusM}`;
      if (key === lastDiscoverKey.v) return;
      lastDiscoverKey.v = key;
      discoverLoading.v = true;
      try {
        const pois = await searchNearbyPOIs(allKeywords, center, radiusM);
        // 用地图中心计算距离（用户视角）
        const refPos = { lat: center[1], lng: center[0] };
        const items = pois.map(p => poiToDiscoverItem(p, refPos))
                          .sort((a, b) => (a.distance || 0) - (b.distance || 0));
        discoverResults.splice(0, discoverResults.length, ...items);
        renderPoiMarkers();
        if (items.length) {
          showPoiResults.v = true;
          showToast(`找到附近 ${items.length} 家「${allKeywords.join('/')}」`);
        } else {
          showPoiResults.v = false;
          showToast(`附近 ${discoverRadius.v}km 内没找到「${allKeywords.join('/')}」，试试加大半径`, 'error');
        }
      } catch (e) {
        console.error('POI 搜索异常:', e);
        showToast('附近搜索失败：' + e.message, 'error');
      } finally {
        discoverLoading.v = false;
      }
    }

    // 拖地图后节流自动重搜（已激活菜系时）
    let mapMoveTimer = null;
    function onMapMoveEnd() {
      if (!activeCategories.length || calibrating.v) return;
      clearTimeout(mapMoveTimer);
      mapMoveTimer = setTimeout(() => {
        lastDiscoverKey.v = ''; // 强制刷新
        searchDiscover();
      }, 700);
    }

    // ============================================================
    // 把 POI 一键加入我的收藏
    // ============================================================
    function addPoiAsPlace(poi, category) {
      const now = new Date().toISOString();
      places.push({
        id: uuid(),
        name: poi.name,
        address: poi.address,
        lng: poi.lng, lat: poi.lat,
        category: category || activeCategories[0] || 'qita',
        price: poi.cost || null,
        rating: poi.rating || 4,
        recommendDishes: [],
        notes: `来自高德 POI · ${poi.type || ''}${poi.tel ? ' · ☎ ' + poi.tel : ''}`,
        visited: false,
        lastVisit: null,
        photos: [],
        createdAt: now, updatedAt: now,
      });
      persistPlaces();
      renderMarkers();
      renderPoiMarkers(); // 重新渲染会去掉已收藏的 POI
      showToast(`✓ 已收藏「${poi.name}」`);
      discoverActivePoi.v = null;
    }

    function focusDiscoverPoi(poi) {
      if (!map) return;
      map.setCenter([poi.lng, poi.lat]);
      map.setZoom(17);
      discoverActivePoi.v = poi;
      showPoiResults.v = false;
    }

    // ============================================================
    // 初始化地图
    // ============================================================
    async function initMap() {
      try {
        await loadAMap(amapKey.v, amapSecurity.v);
        await nextTick();
        updateTopbarHeight();
        map = new AMap.Map('map-container', {
          zoom: 13,
          center: [116.4074, 39.9042],
          viewMode: '2D',
          mapStyle: 'amap://styles/normal',
        });

        // 长按加店
        let longPressTimer = null;
        let longPressLngLat = null;
        map.on('touchstart', (e) => {
          longPressLngLat = e.lnglat;
          longPressTimer = setTimeout(() => {
            openFormForAdd(longPressLngLat.lng, longPressLngLat.lat);
          }, 600);
        });
        map.on('touchend', () => clearTimeout(longPressTimer));
        map.on('touchmove', () => clearTimeout(longPressTimer));
        map.on('rightclick', (e) => {
          openFormForAdd(e.lnglat.lng, e.lnglat.lat);
        });
        // PC 上长按支持
        let pcTimer = null;
        map.on('mousedown', (e) => {
          pcTimer = setTimeout(() => {
            openFormForAdd(e.lnglat.lng, e.lnglat.lat);
          }, 600);
        });
        map.on('mouseup', () => clearTimeout(pcTimer));
        map.on('dragstart', () => clearTimeout(pcTimer));

        // 拖动/缩放后自动重新搜索 POI（如果有激活菜系）
        map.on('moveend', onMapMoveEnd);
        map.on('zoomend', onMapMoveEnd);

        renderMarkers();
        locateMe();

        // URL 深链接
        await handleDeepLink();
      } catch (e) {
        showToast('地图加载失败：' + e.message, 'error');
      }
    }

    async function handleDeepLink() {
      const params = new URLSearchParams(location.search);
      const id = params.get('id');
      const sharedPayload = params.get('place');
      const center = params.get('center');
      const cat = params.get('category');
      if (cat && !activeCategories.includes(cat)) activeCategories.push(cat);
      if (sharedPayload) {
        try {
          const sharedPlace = decodeSharePlace(sharedPayload);
          const stats = mergePlacesIntoLocal([sharedPlace]);
          if (stats.changed) {
            persistPlaces();
            renderMarkers();
          }
        } catch (e) {
          showToast('分享数据解析失败：' + e.message, 'error');
        }
      }
      if (id) {
        let p = places.find(p => p.id === id);
        if (!p) {
          try {
            const stats = mergePlacesIntoLocal(await fetchPlacesJson());
            if (stats.changed) {
              persistPlaces();
              renderMarkers();
              p = places.find(p => p.id === id);
            }
          } catch (e) {
            console.warn('分享链接默认数据兜底失败:', e);
          }
        }
        if (p) {
          focusPlace(p);
        } else {
          showToast('未找到分享的店铺，请先从 GitHub 拉取或导入同一份数据', 'error');
        }
      } else if (center) {
        const [lng, lat] = center.split(',').map(Number);
        if (map) map.setCenter([lng, lat]);
      }
      // 清掉 URL 参数
      if (id || sharedPayload || center || cat) history.replaceState({}, '', location.pathname);
    }

    // 高德定位实例（懒加载，单例）
    let amapGeolocation = null;
    function getAMapGeolocation() {
      if (amapGeolocation || !window.AMap) return amapGeolocation;
      amapGeolocation = new AMap.Geolocation({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
        convert: true,         // 自动转换坐标到 GCJ-02（高德坐标系）
        showButton: false,     // 我们用自己的 FAB
        noIpLocate: 0,         // 允许 IP 定位作为兜底
        noGeoLocation: 0,      // 允许浏览器原生定位
        GeoLocationFirst: true,// 优先用浏览器定位，比 IP 准
      });
      map.addControl(amapGeolocation);
      return amapGeolocation;
    }

    function locateMe() {
      if (!map) return;
      // 优先级 1：手动校准过的位置
      if (manualLocation.v) {
        userLocation = manualLocation.v;
        locationSource.v = 'manual';
        map.setCenter([manualLocation.v.lng, manualLocation.v.lat]);
        map.setZoom(15);
        showToast('📌 已使用手动校准位置（点 📌 重新校准）');
        return;
      }
      // 优先级 2：高德自动定位
      const geo = getAMapGeolocation();
      if (!geo) { showToast('地图未就绪', 'error'); return; }
      showToast('定位中...');
      geo.getCurrentPosition((status, result) => {
        if (status === 'complete' && result.position) {
          const { lng, lat } = result.position;
          userLocation = { lat, lng };
          map.setCenter([lng, lat]);
          map.setZoom(15);
          const accuracy = result.accuracy ? Math.round(result.accuracy) : 0;
          const lt = result.location_type || '';
          // 判断定位来源精度
          if (lt === 'ip' || accuracy > 3000) {
            locationSource.v = 'ip';
            showToast(`⚠ IP 定位（精度差 ~${accuracy}m）。建议点 📌 手动校准`, 'error');
          } else if (accuracy < 100) {
            locationSource.v = 'gps';
            showToast(`✓ GPS 定位 ±${accuracy}m`);
          } else {
            locationSource.v = 'wifi';
            showToast(`✓ Wi-Fi 定位 ±${accuracy}m。偏差大可点 📌 校准`);
          }
        } else {
          // 浏览器定位失败 → 兜底 IP 城市定位
          console.warn('高德定位失败:', result);
          const msg = result?.message || result?.info || '未知错误';
          AMap.plugin('AMap.CitySearch', () => {
            const cs = new AMap.CitySearch();
            cs.getLocalCity((s, r) => {
              if (s === 'complete' && r.rectangle) {
                const parts = r.rectangle.split(';');
                const [lng1, lat1] = parts[0].split(',').map(Number);
                const [lng2, lat2] = parts[1].split(',').map(Number);
                const cLng = (lng1 + lng2) / 2;
                const cLat = (lat1 + lat2) / 2;
                userLocation = { lat: cLat, lng: cLng };
                locationSource.v = 'ip';
                map.setCenter([cLng, cLat]);
                map.setZoom(11);
                showToast(`⚠ 仅获取到 ${r.city} 级别位置。请点 📌 手动校准到准确位置`, 'error');
              } else {
                showToast(`定位失败：${msg}。请点 📌 手动设置位置`, 'error');
              }
            });
          });
        }
      });
    }

    // 校准模式
    function startCalibrate() {
      if (!map) return;
      calibrating.v = true;
      // 起点：如果已有 userLocation，从那里开始；否则用地图当前中心
      if (userLocation) {
        map.setCenter([userLocation.lng, userLocation.lat]);
        map.setZoom(17); // 放大方便精调
      }
    }
    function confirmCalibrate() {
      if (!map) return;
      const center = map.getCenter();
      const loc = { lng: +center.lng, lat: +center.lat };
      userLocation = loc;
      manualLocation.v = loc;
      locationSource.v = 'manual';
      LS.set('manual_location', loc);
      calibrating.v = false;
      showToast('✓ 已设为我的位置，附近搜索基于此点');
      // 刷新 POI 搜索基准
      lastDiscoverKey.v = '';
      if (activeCategories.length) searchDiscover();
    }
    function cancelCalibrate() {
      calibrating.v = false;
      showToast('已取消校准');
    }
    function clearManualLocation() {
      manualLocation.v = null;
      locationSource.v = '';
      LS.remove('manual_location');
      showToast('已清除手动位置，重新自动定位中...');
      locateMe();
    }

    function focusPlace(p) {
      if (!map) return;
      map.setCenter([p.lng, p.lat]);
      map.setZoom(16);
      activePlace.v = p;
    }

    // ============================================================
    // 表单
    // ============================================================
    async function openFormForAdd(lng, lat) {
      Object.assign(form, {
        name: '', address: '', lng, lat,
        category: 'huoguo', price: null, rating: 4,
        dishesStr: '', notes: '', visited: false, lastVisit: '',
        photos: [],
      });
      editingPlace.v = null;
      showForm.v = true;
      // 逆地理编码自动填地址
      try {
        const geocoder = new AMap.Geocoder();
        geocoder.getAddress([lng, lat], (status, result) => {
          if (status === 'complete' && result.regeocode) {
            form.address = result.regeocode.formattedAddress;
          }
        });
      } catch {}
    }

    function editPlace(p) {
      Object.assign(form, {
        name: p.name, address: p.address, lng: p.lng, lat: p.lat,
        category: p.category, price: p.price, rating: p.rating,
        dishesStr: (p.recommendDishes || []).join(', '),
        notes: p.notes || '', visited: p.visited, lastVisit: p.lastVisit || '',
        photos: [...(p.photos || [])],
      });
      editingPlace.v = p;
      activePlace.v = null;
      showForm.v = true;
    }

    function closeForm() {
      showForm.v = false;
      editingPlace.v = null;
    }

    async function onPhotoUpload(e) {
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        try {
          const data = await compressImage(file);
          form.photos.push(data);
        } catch (err) {
          showToast('图片压缩失败：' + err.message, 'error');
        }
      }
      e.target.value = '';
    }

    function savePlace() {
      if (!form.name) return;
      const dishes = form.dishesStr.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
      const now = new Date().toISOString();
      if (editingPlace.v) {
        // 编辑
        Object.assign(editingPlace.v, {
          name: form.name, address: form.address,
          lng: form.lng, lat: form.lat,
          category: form.category, price: form.price, rating: form.rating,
          recommendDishes: dishes, notes: form.notes,
          visited: form.visited, lastVisit: form.lastVisit || null,
          photos: [...form.photos],
          updatedAt: now,
        });
        showToast('已更新');
      } else {
        // 新增
        places.push({
          id: uuid(),
          name: form.name, address: form.address,
          lng: form.lng, lat: form.lat,
          category: form.category, price: form.price, rating: form.rating,
          recommendDishes: dishes, notes: form.notes,
          visited: form.visited, lastVisit: form.lastVisit || null,
          photos: [...form.photos],
          createdAt: now, updatedAt: now,
        });
        showToast('已添加');
      }
      persistPlaces();
      renderMarkers();
      closeForm();
    }

    function deletePlace() {
      if (!editingPlace.v) return;
      if (!confirm(`确认删除「${editingPlace.v.name}」？此操作不可恢复。`)) return;
      const idx = places.findIndex(p => p.id === editingPlace.v.id);
      if (idx >= 0) places.splice(idx, 1);
      persistPlaces();
      renderMarkers();
      showToast('已删除');
      closeForm();
    }

    // ============================================================
    // 筛选
    // ============================================================
    function toggleCategory(id) {
      const i = activeCategories.indexOf(id);
      if (i >= 0) activeCategories.splice(i, 1);
      else activeCategories.push(id);
      LS.set('active_cats', activeCategories);
      nextTick(updateTopbarHeight);
      // 触发附近 POI 搜索（基于新激活的菜系）
      lastDiscoverKey.v = ''; // 重置缓存
      searchDiscover();
    }

    // ============================================================
    // 导航 / 分享
    // ============================================================
    function navigateTo(p) {
      const url = `https://uri.amap.com/marker?position=${p.lng},${p.lat}&name=${encodeURIComponent(p.name)}&src=foodmap`;
      window.open(url, '_blank');
    }
    async function sharePlace(p) {
      const params = new URLSearchParams({ id: p.id, place: encodeSharePlace(p) });
      const url = `${location.origin}${location.pathname}?${params.toString()}`;
      if (navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(url);
          showToast('分享链接已复制');
          return;
        } catch (e) {
          console.warn('复制分享链接失败:', e);
        }
      }
      prompt('复制分享链接：', url);
    }

    // ============================================================
    // 大众点评导入
    // ============================================================
    function parseDianping() {
      dianpingParsed.splice(0, dianpingParsed.length);
      const parsed = parseDianpingText(dianpingText.v);
      parsed.forEach(p => dianpingParsed.push(p));
      if (!parsed.length) showToast('未解析到店铺，请检查粘贴内容', 'error');
    }

    async function confirmImportDianping() {
      const selected = dianpingParsed.filter(p => p._selected);
      if (!selected.length) return;
      const search = new AMap.PlaceSearch({ city: '全国' });
      let imported = 0;
      for (const p of selected) {
        try {
          await new Promise(resolve => {
            search.search(p.name + ' ' + p.address, (status, result) => {
              if (status === 'complete' && result.poiList?.pois?.length) {
                const poi = result.poiList.pois[0];
                const exists = places.find(x => x.name === p.name && x.address === poi.address);
                if (!exists) {
                  const now = new Date().toISOString();
                  places.push({
                    id: uuid(),
                    name: p.name, address: poi.address || p.address,
                    lng: poi.location.lng, lat: poi.location.lat,
                    category: 'qita', price: null, rating: 4,
                    recommendDishes: [], notes: '从大众点评导入',
                    visited: false, lastVisit: null, photos: [],
                    createdAt: now, updatedAt: now,
                  });
                  imported++;
                }
              }
              resolve();
            });
          });
          await new Promise(r => setTimeout(r, 300));
        } catch {}
      }
      persistPlaces();
      renderMarkers();
      showToast(`导入完成，新增 ${imported} 家`);
      showImportDianping.v = false;
      dianpingText.v = '';
      dianpingParsed.splice(0, dianpingParsed.length);
    }

    // ============================================================
    // GitHub 同步
    // ============================================================
    async function pullFromGitHub() {
      if (!ghOwner.v || !ghRepo.v || !ghToken.v) {
        showToast('请先填好 owner/repo/token', 'error'); return;
      }
      ghStatus.v = '正在从 GitHub 拉取...';
      try {
        const { content } = await ghGet(ghOwner.v, ghRepo.v, 'data/places.json', ghBranch.v, ghToken.v);
        if (!content) { ghStatus.v = '远端无数据'; return; }
        const data = JSON.parse(content);
        const remote = data.places || data;
        if (confirm(`远端有 ${remote.length} 家店，本地有 ${places.length} 家。合并到本地？同一 id 保留更新时间较新的版本。`)) {
          const stats = mergePlacesIntoLocal(remote);
          persistPlaces();
          renderMarkers();
          ghStatus.v = `✓ 已合并：新增 ${stats.added}，更新 ${stats.updated}，跳过 ${stats.skipped}`;
          showToast('已从 GitHub 合并');
        } else {
          ghStatus.v = '已取消';
        }
      } catch (e) {
        ghStatus.v = '失败：' + e.message;
        showToast(e.message, 'error');
      }
    }

    async function pushToGitHub() {
      if (!ghOwner.v || !ghRepo.v || !ghToken.v) {
        showToast('请先填好 owner/repo/token', 'error'); return;
      }
      ghStatus.v = '正在推到 GitHub...';
      try {
        LS.set('gh_owner', ghOwner.v);
        LS.set('gh_repo', ghRepo.v);
        LS.set('gh_branch', ghBranch.v);
        LS.set('gh_token', ghToken.v);

        const { sha } = await ghGet(ghOwner.v, ghRepo.v, 'data/places.json', ghBranch.v, ghToken.v);
        const data = {
          version: 1,
          updatedAt: new Date().toISOString(),
          places,
        };
        await ghPut(ghOwner.v, ghRepo.v, 'data/places.json', ghBranch.v, ghToken.v,
          JSON.stringify(data, null, 2), sha, `Update places.json (${places.length} 家店)`);
        ghStatus.v = `✓ 已推送 ${places.length} 家店`;
        showToast('已推送到 GitHub');
      } catch (e) {
        ghStatus.v = '失败：' + e.message;
        showToast(e.message, 'error');
      }
    }

    // ============================================================
    // 导入/导出 JSON
    // ============================================================
    function exportJSON() {
      const data = { version: 1, updatedAt: new Date().toISOString(), places };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `food-map-${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
    function importJSON(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const data = JSON.parse(ev.target.result);
          const arr = data.places || data;
          if (!Array.isArray(arr)) throw new Error('格式错误');
          if (confirm(`导入 ${arr.length} 家店？将覆盖本地数据。`)) {
            places.splice(0, places.length, ...arr);
            persistPlaces();
            renderMarkers();
            showToast('已导入');
          }
        } catch (err) {
          showToast('JSON 解析失败：' + err.message, 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    }

    function clearAll() {
      if (!confirm('确认清空所有店铺？此操作不可恢复！')) return;
      if (!confirm('再次确认：真的要全部删除吗？')) return;
      places.splice(0, places.length);
      persistPlaces();
      renderMarkers();
      showToast('已清空');
    }

    function saveAccessPassword() {
      LS.set('access_password', accessPassword.v);
      showToast(accessPassword.v ? '已设置密码（下次打开生效）' : '已关闭密码');
    }

    // ============================================================
    // 保存 key
    // ============================================================
    function saveKey() {
      LS.set('amap_key', keyInput.v.trim());
      if (securityInput.v.trim()) LS.set('amap_security', securityInput.v.trim());
      amapKey.v = keyInput.v.trim();
      amapSecurity.v = securityInput.v.trim();
      nextTick(() => initMap());
    }

    // ============================================================
    // 监听 - 数据变化自动刷新地图
    // ============================================================
    watch([filteredPlaces], () => { renderMarkers(); }, { deep: true });
    watch(() => amapKey.v, (v) => LS.set('amap_key', v));
    watch(() => amapSecurity.v, (v) => LS.set('amap_security', v));
    watch(() => activeCategories.length, () => nextTick(updateTopbarHeight));
    watch(() => discoverLoading.v, () => nextTick(updateTopbarHeight));
    watch(() => discoverResults.length, () => nextTick(updateTopbarHeight));
    watch(() => discoverRadius.v, (v) => {
      LS.set('discover_radius', v);
      lastDiscoverKey.v = '';
      searchDiscover();
    });

    // ============================================================
    // 启动
    // ============================================================
    onMounted(async () => {
      // 密码门
      const pwd = LS.get('access_password', '');
      if (pwd) {
        const input = prompt('请输入访问密码：');
        if (input !== pwd) {
          document.body.innerHTML = '<div style="padding:40px;text-align:center;font-family:system-ui">密码错误</div>';
          return;
        }
      }
      // Service Worker（PWA）
      if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
      await loadDefaultPlaces();
      await nextTick();
      updateTopbarHeight();
      window.addEventListener('resize', updateTopbarHeight);
      // 如果有 key，直接初始化
      if (amapKey.v) {
        await initMap();
      }
    });

    return {
      // 配置
      amapKey: computed({ get: () => amapKey.v, set: v => amapKey.v = v }),
      amapSecurity: computed({ get: () => amapSecurity.v, set: v => amapSecurity.v = v }),
      keyInput: computed({ get: () => keyInput.v, set: v => keyInput.v = v }),
      securityInput: computed({ get: () => securityInput.v, set: v => securityInput.v = v }),
      saveKey,
      // 数据
      places, categories: CATEGORIES,
      search: computed({ get: () => search.v, set: v => search.v = v }),
      activeCategories, minRating: computed({ get: () => minRating.v, set: v => minRating.v = v }),
      visitFilter: computed({ get: () => visitFilter.v, set: v => visitFilter.v = v }),
      toggleCategory,
      filteredPlaces, getCat,
      // UI
      showForm: computed({ get: () => showForm.v, set: v => showForm.v = v }),
      editingPlace: computed(() => editingPlace.v),
      activePlace: computed({ get: () => activePlace.v, set: v => activePlace.v = v }),
      showSettings: computed({ get: () => showSettings.v, set: v => showSettings.v = v }),
      showNearby: computed({ get: () => showNearby.v, set: v => showNearby.v = v }),
      showStats: computed({ get: () => showStats.v, set: v => showStats.v = v }),
      showImportDianping: computed({ get: () => showImportDianping.v, set: v => showImportDianping.v = v }),
      zoomPhoto: computed({ get: () => zoomPhoto.v, set: v => zoomPhoto.v = v }),
      toast: computed(() => toast.v),
      nearbyRadius: computed({ get: () => nearbyRadius.v, set: v => nearbyRadius.v = v }),
      nearbySort: computed({ get: () => nearbySort.v, set: v => nearbySort.v = v }),
      // 表单
      form, onPhotoUpload, savePlace, deletePlace, closeForm,
      openFormForAdd, editPlace,
      // 地图操作
      locateMe, focusPlace,
      // 位置校准
      calibrating: computed(() => calibrating.v),
      manualLocation: computed(() => manualLocation.v),
      locationSource: computed(() => locationSource.v),
      startCalibrate, confirmCalibrate, cancelCalibrate, clearManualLocation,
      // 列表
      nearbyList, discoverNearbyList,
      // 导航/分享
      navigateTo, sharePlace,
      // POI 发现
      discoverResults,
      discoverPanelList,
      discoverLoading: computed(() => discoverLoading.v),
      discoverActivePoi: computed({ get: () => discoverActivePoi.v, set: v => discoverActivePoi.v = v }),
      discoverRadius: computed({ get: () => discoverRadius.v, set: v => discoverRadius.v = v }),
      showPoiResults: computed({ get: () => showPoiResults.v, set: v => showPoiResults.v = v }),
      addPoiAsPlace, searchDiscover, focusDiscoverPoi,
      dianpingUrl: (kw) => dianpingSearchUrl(kw),
      meituanUrl: (kw) => meituanSearchUrl(kw),
      // 大众点评
      dianpingText: computed({ get: () => dianpingText.v, set: v => dianpingText.v = v }),
      dianpingParsed,
      parseDianping, confirmImportDianping,
      // GitHub
      ghOwner: computed({ get: () => ghOwner.v, set: v => ghOwner.v = v }),
      ghRepo: computed({ get: () => ghRepo.v, set: v => ghRepo.v = v }),
      ghBranch: computed({ get: () => ghBranch.v, set: v => ghBranch.v = v }),
      ghToken: computed({ get: () => ghToken.v, set: v => ghToken.v = v }),
      ghStatus: computed(() => ghStatus.v),
      pullFromGitHub, pushToGitHub,
      // 数据管理
      exportJSON, importJSON, clearAll,
      accessPassword: computed({ get: () => accessPassword.v, set: v => accessPassword.v = v }),
      saveAccessPassword,
      // 统计
      visitedCount, thisYearCount, catStats, topRated, unvisitedList, storageSize,
    };
  },
};

createApp(App).mount('#app');
