/**
* メニュー表示 Web アプリ — Google Apps Script（裏方）
*
* 役割（2026-12-17 確定の3層構成。詳細は docs/SPECIFICATION.md）:
* - メニュー画面の配信は GitHub Pages が担う（この GAS は画面を持たない）
* - doGet() の振り分け:
*   - ?data=1（&callback= 付き）→ Drive 走査で組み立てたメニューデータを JSONP で返す
*   - ?tool=1 → 運用ツール（Admin.html）を配信する
*   - パラメータなし → 状態確認用の JSON を返す
* - getMenuData() でメニューデータを組み立てる（実データ＝Drive 走査）
*
* （詳細は docs/SPECIFICATION.md）
* - データは Drive のみで管理する（スプレッドシートは使わない）。
* 構造は閲覧の入れ子そのまま:
* ルート直下の設定ファイル（menu-text.json）1 本で文言を管理し、
* ルート / drink|food / 商品フォルダ / 写真・動画 と組み合わせて表示する
* - 写真の差し替え = Drive フォルダ内のファイルを入れ替えるだけ。
* コードは触らない。反映は refreshMenuCache() の実行
* - 本番では buildMenuData_() の中身を Drive 走査
* （getMenuDataFromSources_ に実装済み）に切り替える
* - 閲覧者は不特定多数（ログインなし）。デプロイは executeAs =
* USER_DEPLOYING / access = ANYONE（appsscript.json 設定済み）。
* 実行は運営者の権限で走るので、閲覧者に Drive の権限は要らない。
* ただし画像は CDN 直配信のため、写真フォルダの共有は
* 「リンクを知っている全員が閲覧可」にしておく。
* - 速度: データは HTML 埋め込み + ScriptCache（最大 6 時間）。
* 反映は運営者が refreshMenuCache() を実行する。
*/

// ===== 設定 =====
var CONFIG = {
// データ置き場（確定）: Drive フォルダ「マトイコーヒー-menu-app」
// 構造は閲覧の入れ子そのまま:
//   ルート / drink / 商品フォルダ / 写真・動画
//   ルート / food  / 商品フォルダ / 写真・動画
//   ルート / menu-text.json （文言の設定ファイル、1 本で全商品分）
// スプレッドシートは使わない（Drive のみで完結させる）。
DRIVE_ROOT_FOLDER_ID: '1HUsX2x6ZbuGjgL7K-vAR31Ni3KDoVsc5',
APP_TITLE: 'メニュー | MATOI COFFEE'
};

/**
* Web アプリのエントリポイント（振り分け）。
* デプロイ → ウェブアプリ として公開した URL で呼ばれる。
* - ?tool=1: 運用ツール画面（Admin.html）
* - ?data=1&callback=fn: メニューデータを JSONP で返す（GitHub Pages から呼ばれる）
* - ?data=1（callback なし）: メニューデータを JSON で返す
* - なし: 状態確認用 JSON
*/
function doGet(e) {
var p = (e && e.parameter) || {};
if (p.tool === '1') {
return HtmlService.createHtmlOutputFromFile('Admin')
.setTitle('運用ツール | MATOI COFFEE')
.addMetaTag('viewport', 'width=device-width, initial-scale=1')
.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
if (p.data === '1') {
var json = JSON.stringify(getMenuData());
var cb = p.callback || '';
if (/^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/.test(cb)) {
return ContentService.createTextOutput(cb + '(' + json + ');')
.setMimeType(ContentService.MimeType.JAVASCRIPT);
}
return ContentService.createTextOutput(json)
.setMimeType(ContentService.MimeType.JSON);
}
var data = getMenuData();
return ContentService.createTextOutput(JSON.stringify({
ok: true, service: 'matoi-coffee-menu', categories: data.categories.length, items: data.items.length
})).setMimeType(ContentService.MimeType.JSON);
}

/**
* フロント（Index.html）から google.script.run で呼ばれる。
* キャッシュ済みのメニューデータ（実データ）を返す。
*
* @return {{categories: Array, items: Array}} メニューデータ
*/
function getMenuData() {
return getMenuDataCached_();
}

// ===== キャッシュ（速度対策の要） =====
// 閲覧者は不特定多数で、リクエストのたびにDrive 走査をすると
// 遅い上に GAS の実行クォータを食う。組み立てた JSON は ScriptCache に
// 入れ、閲覧リクエストでは原則キャッシュだけを読む。
// 運営はほぼ運営者 1 人なので、更新の反映は「手動リフレッシュ」でよい:
// 写真やフォルダを直したら refreshMenuCache() を実行する（任意でシートに
// カスタムメニューを付ける場合は onOpenMenu_ からも呼べる）。
// キャッシュが切れた場合（最大 6 時間）だけ再構築される。
var CACHE_KEY = 'menu_data_v2';
var CACHE_TTL_SEC = 21600; // CacheService の上限 = 6 時間

function getMenuDataCached_() {
var cache = CacheService.getScriptCache();
var hit = cache.get(CACHE_KEY);
if (hit) return JSON.parse(hit);
var data = buildMenuData_();
try { cache.put(CACHE_KEY, JSON.stringify(data), CACHE_TTL_SEC); } catch (e) {
// 100KB 超などで入らない場合はキャッシュなしで返す（動作は継続）
}
return data;
}

function buildMenuData_() {
// 本番（2026-12-17 切替済み）: Drive 走査で組み立てる。
// サンプルに戻す場合は return SAMPLE_MENU; に変える。
return getMenuDataFromSources_();
}

/**
* 運営者用: キャッシュを捨てて即再構築する。
* Apps Script エディタから手動実行する。
* 閲覧者向けの URL パラメータでは叩けない（勝手にキャッシュを壊して
* Drive 走査を誘発する攻撃を避けるため、入口は運営者の実行だけに置く）。
*/
function refreshMenuCache() {
CacheService.getScriptCache().remove(CACHE_KEY);
var data = buildMenuData_();
try { CacheService.getScriptCache().put(CACHE_KEY, JSON.stringify(data), CACHE_TTL_SEC); } catch (e) {}
return 'メニューキャッシュを更新しました（商品 ' + data.items.length + ' 件）';
}

/** スプレッドシートにバインドした場合のカスタムメニュー（任意）。 */
function onOpen() {
try {
SpreadsheetApp.getUi()
.createMenu('メニュー管理')
.addItem('キャッシュを更新（写真・フォルダの変更を反映）', 'refreshMenuCache')
.addToUi();
} catch (e) { /* バインドされていない場合は何もしない */ }
}

/**
* Drive の入れ子構造からデータを組み立てる（本番）。
*
* 構造（閲覧の入れ子そのまま）:
*   ルートフォルダ（CONFIG.DRIVE_ROOT_FOLDER_ID）
*    ├─ <カテゴリフォルダ>/  商品フォルダ/  写真・動画ファイル（名前は無視）
*    └─ …
*
* - カテゴリは動的（2026-12-17 確定）: ルート直下のフォルダはすべてカテゴリ。
*   ただし名前が "_" で始まるフォルダは対象外（予備・作業用）。
*   旧名の互換: ドリンク→drink、フード→food として扱う。
* - カテゴリの表示名・絵文字・タグライン・並び順・表示可否は設定ファイルの
*   categories 節で管理する（キー＝フォルダ名。無ければフォルダ名から自動生成）。
* - 商品フォルダが 1 商品。表示名はフォルダ名そのまま（設定があれば設定優先）。
* - ファイル名は無視する。種別は mimeType で判定し、並びは
*   作成日時 → ファイル ID で決定的に決める（ID で一意に取得）
* - フォルダ内の画像は全部 photos、動画は全部 videos（本数任意）
* - 表示・非表示（2026-12-17 確定）: 設定の visible が false のカテゴリは
*   配下ごと、商品は個別に除外する。設定が無ければ表示（後方互換）。
* - 写真・動画フォルダは「リンクを知っている全員が閲覧可」で共有する
*   （画像は Google CDN の thumbnail から直配信するため）
*/
var CATEGORY_ALIASES_ = { 'ドリンク': 'drink', 'フード': 'food' };

function getMenuDataFromSources_() {
var root = DriveApp.getFolderById(CONFIG.DRIVE_ROOT_FOLDER_ID);
var settings = loadSettings_(root);
var itemTexts = settings.items || {};
var catTexts = settings.categories || {};
var catFolders = [];
var fit0 = root.getFolders();
while (fit0.hasNext()) {
var f0 = fit0.next();
if (f0.getName().charAt(0) === '_') continue;
if (f0.getName() === 'TOP画像') continue;
catFolders.push(f0);
}
catFolders.sort(function(a, b) {
var d = a.getDateCreated().getTime() - b.getDateCreated().getTime();
return d !== 0 ? d : (a.getId() < b.getId() ? -1 : 1);
});
var categories = [];
var items = [];
catFolders.forEach(function(catFolder) {
var folderName = catFolder.getName();
var catId = CATEGORY_ALIASES_[folderName] || folderName;
var def = catTexts[folderName] || catTexts[catId] || {};
if (def.visible === false) return;
var cja = def.ja || {}, cen = def.en || {};
categories.push({
id: catId,
name: { ja: cja.name || folderName, en: cen.name || cja.name || folderName },
emoji: def.emoji || '☕',
tagline: { ja: cja.tagline || '', en: cen.tagline || cja.tagline || '' },
sort: (def.sort != null ? Number(def.sort) : categories.length)
});
var itemFolders = [];
var iit = catFolder.getFolders();
while (iit.hasNext()) itemFolders.push(iit.next());
// ファイル名・フォルダ名の文字列では並べない（名前は無視する方針）。
// 並びは作成日時 → ID の順で決定的に決める。
itemFolders.sort(function(a, b) {
var d = a.getDateCreated().getTime() - b.getDateCreated().getTime();
return d !== 0 ? d : (a.getId() < b.getId() ? -1 : 1);
});
itemFolders.forEach(function(folder, idx) {
var entry = itemTexts[folder.getName()] || {};
if (entry.visible === false) return;
items.push(buildItemFromFolder_(folder, catId, idx, entry));
});
});
categories.sort(function(a, b) { return a.sort - b.sort; });
var saver = buildScreensaver_(root, settings);
return { categories: categories, items: items, screensaver: saver.media, screensaverEnabled: saver.enabled, hero: buildHero_(root) };
}

/**
* トップ画像: ルート直下の「TOP画像」フォルダに入っている最初の画像（入れた順）。
* 無ければ null（Pages 側は同梱の top-hero.jpg を使う）。ショートカットも解決する。
*/
function buildHero_(root) {
var it = root.getFoldersByName('TOP画像');
if (!it.hasNext()) return null;
var folder = it.next();
var files = [];
var fit = folder.getFiles();
while (fit.hasNext()) files.push(fit.next());
files.sort(function(x, y) {
var d = x.getDateCreated().getTime() - y.getDateCreated().getTime();
return d !== 0 ? d : (x.getId() < y.getId() ? -1 : 1);
});
for (var i = 0; i < files.length; i++) {
var mime = files[i].getMimeType();
var fid = files[i].getId();
if (mime === 'application/vnd.google-apps.shortcut') {
try {
var det = files[i].getShortcutDetails();
fid = det.getTargetId();
mime = det.getTargetMimeType() || '';
} catch (e) { continue; }
}
if (mime.indexOf('image/') === 0) return 'https://drive.google.com/thumbnail?id=' + fid + '&sz=w1600';
}
return null;
}

/**
* スクリーンセーバー用メディア: ルート直下の「_screensaver」フォルダの中身。
* 有効/無効は設定ファイルの screensaver.enabled（無ければ有効）。
* 写真は CDN 直リンク、動画はプレビューURLと直接再生URLの両方を返す。
*/
function buildScreensaver_(root, settings) {
var enabled = !(settings.screensaver && settings.screensaver.enabled === false);
var media = [];
var it = root.getFoldersByName('_screensaver');
if (it.hasNext()) {
var folder = it.next();
var files = [];
var fit = folder.getFiles();
while (fit.hasNext()) files.push(fit.next());
files.sort(function(x, y) {
var d = x.getDateCreated().getTime() - y.getDateCreated().getTime();
return d !== 0 ? d : (x.getId() < y.getId() ? -1 : 1);
});
files.forEach(function(file) {
var mime = file.getMimeType();
var fid = file.getId();
if (mime === 'application/vnd.google-apps.shortcut') {
// Drive のショートカットは実体を指す。リンク先の ID・種類で扱う。
try {
var det = file.getShortcutDetails();
fid = det.getTargetId();
mime = det.getTargetMimeType() || '';
} catch (e) { return; }
}
if (mime.indexOf('image/') === 0) {
media.push({ type: 'photo', fileId: fid, url: 'https://drive.google.com/thumbnail?id=' + fid + '&sz=w1600' });
} else if (mime.indexOf('video/') === 0) {
media.push({ type: 'video', fileId: fid, previewUrl: 'https://drive.google.com/file/d/' + fid + '/preview', url: 'https://drive.google.com/uc?export=download&id=' + fid });
}
});
}
var ytList = (settings.screensaver && settings.screensaver.youtube) || [];
if (Object.prototype.toString.call(ytList) === '[object Array]') {
ytList.forEach(function(entry) {
var vid = extractYouTubeId_(entry);
if (vid) media.push({ type: 'youtube', videoId: vid });
});
}
return { enabled: enabled, media: media };
}

/** YouTube の URL（watch / youtu.be / shorts / embed）または動画IDから ID を抽出する。 */
function extractYouTubeId_(entry) {
var s = String(entry || '').replace(/^\s+|\s+$/g, '');
if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
var m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/) || s.match(/youtu\.be\/([A-Za-z0-9_-]{11})/) || s.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/);
return m ? m[1] : '';
}

/**
* 設定ファイル参照: ルート直下の menu-text.json を名前で特定する。
* バックアップ（menu-text-backup-*.json）と取り違えないため名前優先とし、
* 無い場合だけ「backup で始まらない JSON ファイル」にフォールバックする。
*/
function findSettingsFile_(root) {
var byName = root.getFilesByName('menu-text.json');
if (byName.hasNext()) return byName.next();
var it = root.getFiles();
while (it.hasNext()) {
var f = it.next();
if (f.getMimeType() === 'application/json' && f.getName().indexOf('menu-text-backup') !== 0) return f;
}
return null;
}

/**
* 設定はファイル 1 本で管理する（2026-12-14 決定、2026-12-17 v2 拡張）。
* 中身: { version, categories: { "<カテゴリフォルダ名>": { visible, emoji, sort,
*   ja:{name,tagline}, en:{name,tagline} } },
*   items: { "<商品フォルダ名>": { visible, price, ja:{name,desc}, en:{name,desc} } } }
* v1（categories／visible なし）でもそのまま動く（すべて表示・自動生成）。
* 読めなければ空（フォルダ名のみで表示）として続行する。
*/
function loadSettings_(root) {
try {
var f = findSettingsFile_(root);
if (!f) return {};
return JSON.parse(f.getBlob().getDataAsString('UTF-8')) || {};
} catch (e) { /* 設定なしでも動かす */ }
return {};
}

/** 互換用ラッパー（旧名）。items 節だけを返す。 */
function loadMenuTexts_(root) {
return loadSettings_(root).items || {};
}

function buildItemFromFolder_(folder, catId, idx, entry) {
// 商品 ID はフォルダ ID（Drive 内で一意）。名前やファイル名には依存しない。
entry = entry || {};
var ja = entry.ja || {}, en = entry.en || {};
var item = {
id: folder.getId(),
category: catId,
name: { ja: ja.name || folder.getName(), en: en.name || ja.name || folder.getName() },
price: (entry.price != null ? Number(entry.price) : null),
description: { ja: ja.desc || '', en: en.desc || ja.desc || '' },
photos: [], videos: [], sortOrder: idx
};
var files = [];
var fit = folder.getFiles();
while (fit.hasNext()) files.push(fit.next());
// ファイル名は無視する。並びは作成日時 → ファイル ID で決定的に決める。
files.sort(function(x, y) {
var d = x.getDateCreated().getTime() - y.getDateCreated().getTime();
return d !== 0 ? d : (x.getId() < y.getId() ? -1 : 1);
});
files.forEach(function(file) {
var mime = file.getMimeType();
var fid = file.getId();
if (mime.indexOf('image/') === 0) {
item.photos.push({
fileId: fid,
url: 'https://drive.google.com/thumbnail?id=' + fid + '&sz=w1200',
thumb: 'https://drive.google.com/thumbnail?id=' + fid + '&sz=w400',
caption: ''
});
} else if (mime.indexOf('video/') === 0) {
item.videos.push({
fileId: fid,
name: '',
previewUrl: 'https://drive.google.com/file/d/' + fid + '/preview'
});
}
});
return item;
}

// ===== サンプルデータ（フォールバック用） =====
// 写真はプレースホルダ URL。1 商品 = 複数枚が前提。
// 本番では Drive フォルダ内のファイル一覧に置き換わる。
var SAMPLE_MENU = {
  "categories": [
    {
      "id": "drink",
      "name": {
        "ja": "ドリンク",
        "en": "Drinks"
      },
      "emoji": "🥤",
      "tagline": {
        "ja": "商品をタップすると写真が大きく見られます",
        "en": "Tap an item to see larger photos"
      }
    },
    {
      "id": "food",
      "name": {
        "ja": "フード",
        "en": "Food"
      },
      "emoji": "🍽️",
      "tagline": {
        "ja": "商品をタップすると写真が大きく見られます",
        "en": "Tap an item to see larger photos"
      }
    }
  ],
  "items": [
    {
      "id": "drink-matoi-blend",
      "category": "drink",
      "name": {
        "ja": "MATOIブレンド",
        "en": "MATOI Blend"
      },
      "price": 650,
      "description": {
        "ja": "ハンドドリップで淹れる、当店のブレンド。(HOT/ICE)",
        "en": "Our house blend, hand-dripped. (HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/3b2d23/f2e9dc?text=MATOI+Blend+1",
          "caption": "MATOIブレンド（全体）"
        },
        {
          "url": "https://placehold.co/800x600/5a4632/f2e9dc?text=MATOI+Blend+2",
          "caption": "ドリップの様子"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "drink-ethiopia",
      "category": "drink",
      "name": {
        "ja": "エチオピア シダモ",
        "en": "Ethiopia Sidamo"
      },
      "price": 700,
      "description": {
        "ja": "(HOT/ICE)",
        "en": "(HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/7a4a2b/ffffff?text=Ethiopia+1",
          "caption": "エチオピア シダモ（全体）"
        },
        {
          "url": "https://placehold.co/800x600/96613a/ffffff?text=Ethiopia+2",
          "caption": "カップ寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "drink-guatemala",
      "category": "drink",
      "name": {
        "ja": "グアテマラ",
        "en": "Guatemala"
      },
      "price": 700,
      "description": {
        "ja": "(HOT/ICE)",
        "en": "(HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/4a5d3a/ffffff?text=Guatemala+1",
          "caption": "グアテマラ（全体）"
        },
        {
          "url": "https://placehold.co/800x600/5f7a4a/ffffff?text=Guatemala+2",
          "caption": "カップ寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "drink-decaf",
      "category": "drink",
      "name": {
        "ja": "デカフェ",
        "en": "Decaf"
      },
      "price": 700,
      "description": {
        "ja": "(HOT/ICE)",
        "en": "(HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/6b5d4f/ffffff?text=Decaf+1",
          "caption": "デカフェ（全体）"
        },
        {
          "url": "https://placehold.co/800x600/8a7a68/ffffff?text=Decaf+2",
          "caption": "カップ寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "drink-latte",
      "category": "drink",
      "name": {
        "ja": "カフェラテ",
        "en": "Café Latte"
      },
      "price": 650,
      "description": {
        "ja": "(HOT/ICE)",
        "en": "(HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/e8dcc8/5a4632?text=Cafe+Latte+1",
          "caption": "カフェラテ（全体）"
        },
        {
          "url": "https://placehold.co/800x600/d9c7a7/5a4632?text=Cafe+Latte+2",
          "caption": "ラテアート寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "drink-oat-latte",
      "category": "drink",
      "name": {
        "ja": "オーツミルクラテ",
        "en": "Oat Milk Latte"
      },
      "price": 700,
      "description": {
        "ja": "(HOT/ICE)",
        "en": "(HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/d9c7a7/5a4632?text=Oat+Latte+1",
          "caption": "オーツミルクラテ（全体）"
        },
        {
          "url": "https://placehold.co/800x600/cbb489/5a4632?text=Oat+Latte+2",
          "caption": "カップ寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "drink-americano",
      "category": "drink",
      "name": {
        "ja": "アメリカーノ",
        "en": "Americano"
      },
      "price": 550,
      "description": {
        "ja": "(HOT/ICE)",
        "en": "(HOT/ICED)"
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/2f2a26/f2e9dc?text=Americano+1",
          "caption": "アメリカーノ（全体）"
        },
        {
          "url": "https://placehold.co/800x600/453b33/f2e9dc?text=Americano+2",
          "caption": "グラス寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "food-scone",
      "category": "food",
      "name": {
        "ja": "スコーン",
        "en": "Scone"
      },
      "price": null,
      "description": {
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定",
        "en": "From the Google Business Profile menu. Price TBD."
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/e0aa6e/5a4632?text=Scone+1",
          "caption": "スコーン（全体）"
        },
        {
          "url": "https://placehold.co/800x600/c98d4e/5a4632?text=Scone+2",
          "caption": "寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "food-pizza-bread",
      "category": "food",
      "name": {
        "ja": "米粉のピザパン",
        "en": "Rice Flour Pizza Bread"
      },
      "price": null,
      "description": {
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定",
        "en": "From the Google Business Profile menu. Price TBD."
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/c8552e/ffffff?text=Pizza+Bread+1",
          "caption": "米粉のピザパン（全体）"
        },
        {
          "url": "https://placehold.co/800x600/a8431f/ffffff?text=Pizza+Bread+2",
          "caption": "寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "food-gratin-bread",
      "category": "food",
      "name": {
        "ja": "グラタンパン",
        "en": "Gratin Bread"
      },
      "price": null,
      "description": {
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定",
        "en": "From the Google Business Profile menu. Price TBD."
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/f0e0b6/5a4632?text=Gratin+Bread+1",
          "caption": "グラタンパン（全体）"
        },
        {
          "url": "https://placehold.co/800x600/e3cb8f/5a4632?text=Gratin+Bread+2",
          "caption": "断面"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "food-cinnamon-apple",
      "category": "food",
      "name": {
        "ja": "シナモンアップル米粉パン",
        "en": "Cinnamon Apple Rice Flour Bread"
      },
      "price": null,
      "description": {
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定",
        "en": "From the Google Business Profile menu. Price TBD."
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/a8431f/ffffff?text=Cinnamon+Apple+1",
          "caption": "シナモンアップル米粉パン（全体）"
        },
        {
          "url": "https://placehold.co/800x600/c8552e/ffffff?text=Cinnamon+Apple+2",
          "caption": "寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    },
    {
      "id": "food-rice-muffin",
      "category": "food",
      "name": {
        "ja": "米粉マフィン",
        "en": "Rice Flour Muffin"
      },
      "price": null,
      "description": {
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定",
        "en": "From the Google Business Profile menu. Price TBD."
      },
      "photos": [
        {
          "url": "https://placehold.co/800x600/d9c7a7/5a4632?text=Rice+Muffin+1",
          "caption": "米粉マフィン（全体）"
        },
        {
          "url": "https://placehold.co/800x600/cbb489/5a4632?text=Rice+Muffin+2",
          "caption": "寄り"
        }
      ],
      "videoNote": {
        "ja": "動画は準備中です",
        "en": "Video coming soon."
      }
    }
  ]
};
