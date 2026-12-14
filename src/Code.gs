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
* ルート / drink|food / 商品フォルダ / 写真・動画（+任意で meta.txt）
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
//   ルート / drink / 商品フォルダ / 写真・動画 (+任意でテキストファイル)
//   ルート / food  / 商品フォルダ / 写真・動画 (+任意でテキストファイル)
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
*    ├─ drink/  商品フォルダ/  01.jpg, 02.jpg, movie.mp4, テキストファイル(任意)
*    └─ food/   商品フォルダ/  …
*
* - カテゴリフォルダ名は drink / food（ドリンク / フード でも可）
* - 商品フォルダが 1 商品。表示名はフォルダ名そのまま
* - ファイル名は無視する。種別は mimeType で判定し、並びは
*   作成日時 → ファイル ID で決定的に決める（ID で一意に取得）
* - フォルダ内の画像は全部 photos、動画は全部 videos（本数任意）
* - テキストファイル（任意、中身が key=value 形式）で上書きできる:
*     name=カフェラテ
*     price=650
*     description=説明文
* - 写真・動画フォルダは「リンクを知っている全員が閲覧可」で共有する
*   （画像は Google CDN の thumbnail から直配信するため）
*/
function getMenuDataFromSources_() {
var root = DriveApp.getFolderById(CONFIG.DRIVE_ROOT_FOLDER_ID);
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
items.push(buildItemFromFolder_(folder, catId, idx));
});
}
return { categories: SAMPLE_MENU.categories, items: items };
}

function buildItemFromFolder_(folder, catId, idx) {
// 商品 ID はフォルダ ID（Drive 内で一意）。名前やファイル名には依存しない。
var item = {
id: folder.getId(),
category: catId,
name: folder.getName(),
price: null,
description: '',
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
if (mime === 'text/plain') {
// テキストファイルは名前でなく中身でメタデータとして読む（key=value）。
// name= / price= / description= があれば表示名などを上書きする。
var text = file.getBlob().getDataAsString('UTF-8');
text.split(/\r?\n/).forEach(function(line) {
var m = line.match(/^\s*(name|price|description)\s*=\s*(.+)\s*$/);
if (!m) return;
if (m[1] === 'price') item.price = Number(m[2]) || null;
else item[m[1]] = m[2];
});
} else if (mime.indexOf('image/') === 0) {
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
      "name": "ドリンク",
      "emoji": "🥤",
      "tagline": "写真で見るドリンクメニュー"
    },
    {
      "id": "food",
      "name": "フード",
      "emoji": "🍽️",
      "tagline": "写真で見るフードメニュー"
    }
  ],
  "items": [
    {
      "id": "drink-matoi-blend",
      "category": "drink",
      "name": "MATOIブレンド",
      "price": 650,
      "description": "ハンドドリップで淹れる、当店のブレンド。(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "drink-ethiopia",
      "category": "drink",
      "name": "エチオピア シダモ",
      "price": 700,
      "description": "(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "drink-guatemala",
      "category": "drink",
      "name": "グアテマラ",
      "price": 700,
      "description": "(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "drink-decaf",
      "category": "drink",
      "name": "デカフェ",
      "price": 700,
      "description": "(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "drink-latte",
      "category": "drink",
      "name": "カフェラテ",
      "price": 650,
      "description": "(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "drink-oat-latte",
      "category": "drink",
      "name": "オーツミルクラテ",
      "price": 700,
      "description": "(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "drink-americano",
      "category": "drink",
      "name": "アメリカーノ",
      "price": 550,
      "description": "(HOT/ICE)",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "food-scone",
      "category": "food",
      "name": "スコーン",
      "price": null,
      "description": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "food-pizza-bread",
      "category": "food",
      "name": "米粉のピザパン",
      "price": null,
      "description": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "food-gratin-bread",
      "category": "food",
      "name": "グラタンパン",
      "price": null,
      "description": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "food-cinnamon-apple",
      "category": "food",
      "name": "シナモンアップル米粉パン",
      "price": null,
      "description": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    },
    {
      "id": "food-rice-muffin",
      "category": "food",
      "name": "米粉マフィン",
      "price": null,
      "description": "Google ビジネスプロフィールの提供メニューより。※価格は未確定（モック）",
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
      "videoNote": "動画枠（モック）：本番では Drive の動画を差し込む"
    }
  ]
};
