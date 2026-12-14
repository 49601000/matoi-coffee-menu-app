/**
* メニュー表示 Web アプリ（モック） — Google Apps Script
*
* 役割:
* - doGet() で Index.html を HtmlService から配信する
* - getMenuData() でメニューデータをフロントへ返す
*
* 本モックのデータはコード内のサンプルデータ（SAMPLE_MENU）です。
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
APP_TITLE: 'メニュー | MATOI COFFEE（モック）'
};

/**
* Web アプリのエントリポイント。
* デプロイ → ウェブアプリ として公開した URL で呼ばれる。
*/
function doGet() {
// 速度対策: メニューデータを HTML に埋め込んで返す。
// フロントは google.script.run の往復なしで即描画できる。
var template = HtmlService.createTemplateFromFile('Index');
template.menuJson = JSON.stringify(getMenuData()).replace(/</g, '\\u003c');
return template.evaluate()
.setTitle(CONFIG.APP_TITLE)
.addMetaTag('viewport', 'width=device-width, initial-scale=1')
.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
* フロント（Index.html）から google.script.run で呼ばれる。
* モックではサンプルデータをそのまま返す。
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
var CACHE_KEY = 'menu_data_v1';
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
// 実データ（Drive）を使う場合は次の 1 行に置き換える:
// return getMenuDataFromSources_();
return SAMPLE_MENU;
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
* Drive の入れ子構造からデータを組み立てる（本番用・実装済み）。
*
* 構造（閲覧の入れ子そのまま）:
*   ルートフォルダ（CONFIG.DRIVE_ROOT_FOLDER_ID）
*    ├─ drink/  商品フォルダ/  写真・動画ファイル（名前は無視）
*    └─ food/   商品フォルダ/  …
*
* - カテゴリフォルダ名は drink / food（ドリンク / フード でも可）
* - 商品フォルダが 1 商品。表示名はフォルダ名そのまま
* - ファイル名は無視する。種別は mimeType で判定し、並びは
*   作成日時 → ファイル ID で決定的に決める（ID で一意に取得）
* - フォルダ内の画像は全部 photos、動画は全部 videos（本数任意）
* - 文言（品名・値段・一言）はルート直下の設定ファイル 1 本
*   （menu-text.json）で管理する。キーは商品フォルダ名で、
*   JP/EN 両方の name / desc と price を持つ（loadMenuTexts_ 参照）
* - 写真・動画フォルダは「リンクを知っている全員が閲覧可」で共有する
*   （画像は Google CDN の thumbnail から直配信するため）
*/
function getMenuDataFromSources_() {
var root = DriveApp.getFolderById(CONFIG.DRIVE_ROOT_FOLDER_ID);
var texts = loadMenuTexts_(root);
var catNames = { drink: 'drink', 'ドリンク': 'drink', food: 'food', 'フード': 'food' };
var items = [];
var catFolders = root.getFolders();
while (catFolders.hasNext()) {
var catFolder = catFolders.next();
var catId = catNames[catFolder.getName()];
if (!catId) continue;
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
items.push(buildItemFromFolder_(folder, catId, idx, texts));
});
}
return { categories: SAMPLE_MENU.categories, items: items };
}

/**
* 文言は設定ファイル 1 本で管理する（2026-12-14 決定）。
* ルートフォルダ直下にある JSON ファイル（menu-text.json）がそれで、
* 中身は { "items": { "<商品フォルダ名>": { price, ja:{name,desc}, en:{name,desc} } } }。
* ファイル名ではなく mimeType（application/json）で見つける。
* 読めなければ空（フォルダ名のみで表示）として続行する。
*/
function loadMenuTexts_(root) {
try {
var it = root.getFiles();
while (it.hasNext()) {
var f = it.next();
if (f.getMimeType() === 'application/json') {
var parsed = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
return parsed.items || {};
}
}
} catch (e) { /* 設定なしでも動かす */ }
return {};
}

function buildItemFromFolder_(folder, catId, idx, texts) {
// 商品 ID はフォルダ ID（Drive 内で一意）。名前やファイル名には依存しない。
var entry = (texts && texts[folder.getName()]) || {};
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

// ===== サンプルデータ（モック） =====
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
        "ja": "写真で見るドリンクメニュー",
        "en": "Drinks menu in photos"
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
        "ja": "写真で見るフードメニュー",
        "en": "Food menu in photos"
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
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
        "ja": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
        "ja": "動画枠（モック）：本番では Drive の動画を差し込む",
        "en": "Video (mock): a Drive video will be embedded here in production."
      }
    }
  ]
};
