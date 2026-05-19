import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync('index.html', 'utf8');
const js = readFileSync('main.js', 'utf8');
const css = readFileSync('style.css', 'utf8');
const sw = readFileSync('sw.js', 'utf8');

assert.match(html, /https:\/\/unpkg\.com\/vue@3\.4\.27\/dist\/vue\.esm-browser\.prod\.js/);
assert.match(sw, /food-map-v2/);
assert.match(sw, /VUE_MODULE_URL/);
assert.doesNotMatch(sw, /hostname\.includes\('unpkg\.com'\)/);
assert.match(sw, /e\.request\.mode === 'navigate'/);

assert.match(js, /async function sharePlace/);
assert.match(js, /function encodeSharePlace/);
assert.match(js, /function decodeSharePlace/);
assert.match(js, /await navigator\.clipboard\.writeText/);
assert.match(js, /catch \(e\)/);
assert.match(js, /showToast\('未找到分享的店铺/);
assert.match(js, /async function loadDefaultPlaces/);
assert.match(js, /async function fetchPlacesJson/);
assert.match(js, /function mergePlacesIntoLocal/);
assert.match(js, /params\.get\('place'\)/);
assert.match(js, /await loadDefaultPlaces\(\)/);
assert.doesNotMatch(js, /places\.splice\(0, places\.length, \.\.\.remote\)/);
assert.match(html, /class="poi-results-panel"/);
assert.match(html, /v-for="p in discoverPanelList"/);
assert.match(js, /showPoiResults/);
assert.match(js, /function focusDiscoverPoi/);
assert.match(js, /discoverPanelList/);
assert.match(css, /\.poi-results-panel/);

assert.match(css, /--topbar-height/);
assert.doesNotMatch(css, /top:\s*130px !important/);
assert.doesNotMatch(css, /padding-top:\s*130px/);

console.log('static checks passed');
