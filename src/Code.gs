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
* - メニュー本体（名前・価格・説明・並び順・公開フラグ）は
* スプレッドシート 1 枚で管理する
* - 写真・動画は Google Drive の「商品別フォルダ」に置く
* 例: メニュー写真 / drink-latte / 01.jpg, 02.jpg, movie.mp4
* - 写真の差し替え = Drive フォルダ内のファイルを入れ替えるだけ。
* コードもシートも触らない
* - 本番では buildMenuData_() の中身を、シート読み取り +
* Drive フォルダ走査に置き換える（getMenuDataFromSources_ に実装済み）
* - 閲覧者は不特定多数（ログインなし）。デプロイは executeAs =
* USER_DEPLOYING / access = ANYONE（appsscript.json 設定済み）。
* 実行は運営者の権限で走るので、閲覧者に Drive の権限は要らない。
* ただし画像は CDN 直配信のため、写真フォルダの共有は
* 「リンクを知っている全員が閲覧可」にしておく。
* - 速度: データは HTML 埋め込み + ScriptCache（最大 6 時間）。
* 反映は運営者が refreshMenuCache() を実行する。
*/

// ===== 設定（本番化時に実 ID へ差し替える） =====
var CONFIG = {
// 本番: メニュー管理用スプレッドシートの ID（モックでは未使用）
SPREADSHEET_ID: '',
// 本番: 写真・動画を置く Drive ルートフォルダの ID（モックでは未使用）
DRIVE_ROOT_FOLDER_ID: '',
APP_TITLE: 'メニュー | サンプルカフェ（モック）'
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
// 閲覧者は不特定多数で、リクエストのたびにシート読込 + Drive 走査をすると
// 遅い上に GAS の実行クォータを食う。組み立てた JSON は ScriptCache に
// 入れ、閲覧リクエストでは原則キャッシュだけを読む。
// 運営はほぼ運営者 1 人なので、更新の反映は「手動リフレッシュ」でよい:
// 写真やシートを直したら refreshMenuCache() を実行する（シートに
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
// 本番化する場合は次の 1 行に置き換える:
// return getMenuDataFromSources_();
return SAMPLE_MENU;
}

/**
* 運営者用: キャッシュを捨てて即再構築する。
* Apps Script エディタから手動実行するか、シートのカスタムメニューから呼ぶ。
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
.addItem('キャッシュを更新（写真・シートの変更を反映）', 'refreshMenuCache')
.addToUi();
} catch (e) { /* バインドされていない場合は何もしない */ }
}

/**
* シート + Drive からデータを組み立てる想定の置き場。
* モックでは呼ばれない。実装時の流れだけを示す。
*
* シート列（想定）: id | category | name | price | description | folderName | videoFileName | sortOrder | visible
* Drive 構成（想定）: ルートフォルダ配下に folderName と同名のフォルダを作り、
* その中の画像ファイルを名前順に photos とし、動画ファイルがあれば video とする。
*/
function getMenuDataFromSources_() {
var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
var rows = ss.getSheetByName('menu').getDataRange().getValues();
var root = DriveApp.getFolderById(CONFIG.DRIVE_ROOT_FOLDER_ID);

// ルート直下のフォルダを folderName -> Folder に引けるようにしておく
var folderMap = {};
var fit = root.getFolders();
while (fit.hasNext()) { var f = fit.next(); folderMap[f.getName()] = f; }

var items = [];
for (var i = 1; i < rows.length; i++) { // 1 行目はヘッダー
var r = rows[i];
// 列: id | category | name | price | description | folderName | sortOrder | visible
if (r[7] === false || String(r[7]).toLowerCase() === 'false') continue;
var folder = folderMap[String(r[5])];
var photos = [], videos = [];
if (folder) {
var files = [];
var it = folder.getFiles();
while (it.hasNext()) files.push(it.next());
files.sort(function(a, b) { return a.getName() < b.getName() ? -1 : 1; }); // 01_, 02_ の名前順
files.forEach(function(file) {
var mime = file.getMimeType();
var id = file.getId();
if (mime.indexOf('image/') === 0) {
// 閲覧者は全員「知らない他人」なので、画像は Google の CDN
// （thumbnail エンドポイント）から直接配信する。GAS が画像実体を
// 中継すると遅くてクォータも食うため、この形が速度の本線。
// 前提: フォルダ（と配下ファイル）は「リンクを知っている全員が
// 閲覧可」で共有しておくこと。新規ファイルはフォルダの共有を継承する。
photos.push({
fileId: id,
url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1200',
thumb: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w400',
caption: file.getName().replace(/^\d+[_-]/, '').replace(/\.[^.]+$/, '')
});
} else if (mime.indexOf('video/') === 0) {
videos.push({
fileId: id,
name: file.getName(),
previewUrl: 'https://drive.google.com/file/d/' + id + '/preview'
});
}
});
}
items.push({
id: String(r[0]), category: String(r[1]), name: String(r[2]),
price: Number(r[3]), description: String(r[4]),
photos: photos, videos: videos, sortOrder: Number(r[6]) || 0
});
}
items.sort(function(a, b) { return a.sortOrder - b.sortOrder; });
return { categories: SAMPLE_MENU.categories, items: items };
}

// ===== サンプルデータ（モック） =====
// 写真はプレースホルダ URL。1 商品 = 複数枚が前提。
// 本番では Drive フォルダ内のファイル一覧に置き換わる。
var SAMPLE_MENU = {
categories: [
{ id: 'drink', name: 'ドリンク', emoji: '🥤', tagline: '写真で見るドリンクメニュー'},
{ id: 'food', name: 'フード', emoji: '🍽️', tagline: '写真で見るフードメニュー'}
],
items: [
// ---- ドリンク 4 品 ----
{
id: 'drink-latte', category: 'drink',
name: 'カフェラテ', price: 550,
description: 'ミルクの泡の感じまで、写真でどうぞ。',
photos: [
{ url: 'https://placehold.co/800x600/e8dcc8/5a4632?text=Cafe+Latte+1', caption: 'カフェラテ（全体）'},
{ url: 'https://placehold.co/800x600/d9c7a7/5a4632?text=Cafe+Latte+2', caption: 'ラテアート寄り'},
{ url: 'https://placehold.co/800x600/cbb489/5a4632?text=Cafe+Latte+3', caption: 'カップ横から'}
],
videoNote: '動画枠（モック）：本番ではミルクを注ぐ様子などの Drive 動画を差し込む'
},
{
id: 'drink-iced-coffee', category: 'drink',
name: 'アイスコーヒー', price: 450,
description: '氷の透明感とグラスの汗が売り。',
photos: [
{ url: 'https://placehold.co/800x600/2f2a26/f2e9dc?text=Iced+Coffee+1', caption: 'アイスコーヒー（全体）'},
{ url: 'https://placehold.co/800x600/453b33/f2e9dc?text=Iced+Coffee+2', caption: '氷の寄り'}
],
videoNote: '動画枠（モック）：本番では注ぐ様子の Drive 動画を差し込む'
},
{
id: 'drink-matcha-latte', category: 'drink',
name: '抹茶ラテ', price: 600,
description: '緑のグラデーションが写真映えする一杯。',
photos: [
{ url: 'https://placehold.co/800x600/7a9a5b/ffffff?text=Matcha+Latte+1', caption: '抹茶ラテ（全体）'},
{ url: 'https://placehold.co/800x600/5d7f43/ffffff?text=Matcha+Latte+2', caption: '上から'},
{ url: 'https://placehold.co/800x600/93b374/ffffff?text=Matcha+Latte+3', caption: 'グラデーション寄り'}
],
videoNote: '動画枠（モック）：本番では抹茶を点てる様子の Drive 動画を差し込む'
},
{
id: 'drink-lemonade', category: 'drink',
name: '自家製レモネード', price: 500,
description: '輪切りレモン入り。季節で中身が変わります。',
photos: [
{ url: 'https://placehold.co/800x600/f2d06b/5a4632?text=Lemonade+1', caption: 'レモネード（全体）'},
{ url: 'https://placehold.co/800x600/ecc94b/5a4632?text=Lemonade+2', caption: 'レモンの寄り'}
],
videoNote: '動画枠（モック）：本番では炭酸の泡の Drive 動画を差し込む'
},
// ---- フード 5 品 ----
{
id: 'food-napolitan', category: 'food',
name: 'ナポリタン', price: 900,
description: '湯気まで見てほしい、定番の一皿。',
photos: [
{ url: 'https://placehold.co/800x600/c8552e/ffffff?text=Napolitan+1', caption: 'ナポリタン（全体）'},
{ url: 'https://placehold.co/800x600/a8431f/ffffff?text=Napolitan+2', caption: '麺の寄り'},
{ url: 'https://placehold.co/800x600/e07a4a/ffffff?text=Napolitan+3', caption: '粉チーズがけ後'}
],
videoNote: '動画枠（モック）：本番では湯気・チーズをかける様子の Drive 動画を差し込む'
},
{
id: 'food-croissant-sand', category: 'food',
name: 'クロワッサンサンド', price: 750,
description: '断面の層と具材を見せる商品。',
photos: [
{ url: 'https://placehold.co/800x600/e0aa6e/5a4632?text=Croissant+Sand+1', caption: 'クロワッサンサンド（全体）'},
{ url: 'https://placehold.co/800x600/c98d4e/5a4632?text=Croissant+Sand+2', caption: '断面'}
],
videoNote: '動画枠（モック）：本番では焼き上がりの Drive 動画を差し込む'
},
{
id: 'food-curry', category: 'food',
name: 'カレーライス', price: 950,
description: 'ルーの照りと副菜の彩り。',
photos: [
{ url: 'https://placehold.co/800x600/8a5a2b/ffffff?text=Curry+1', caption: 'カレーライス（全体）'},
{ url: 'https://placehold.co/800x600/6f451e/ffffff?text=Curry+2', caption: 'ルーの寄り'},
{ url: 'https://placehold.co/800x600/a9743a/ffffff?text=Curry+3', caption: '副菜側から'}
],
videoNote: '動画枠（モック）：本番ではルーをかける様子の Drive 動画を差し込む'
},
{
id: 'food-cheesecake', category: 'food',
name: 'チーズケーキ', price: 550,
description: '切り分け面のなめらかさを見せる。',
photos: [
{ url: 'https://placehold.co/800x600/f0e0b6/5a4632?text=Cheesecake+1', caption: 'チーズケーキ（全体）'},
{ url: 'https://placehold.co/800x600/e3cb8f/5a4632?text=Cheesecake+2', caption: '断面'}
],
videoNote: '動画枠（モック）：本番ではカットする様子の Drive 動画を差し込む'
},
{
id: 'food-pudding', category: 'food',
name: 'プリン', price: 450,
description: 'カラメルの垂れ具合がポイント。',
photos: [
{ url: 'https://placehold.co/800x600/f7e08a/5a4632?text=Pudding+1', caption: 'プリン（全体）'},
{ url: 'https://placehold.co/800x600/efc95c/5a4632?text=Pudding+2', caption: 'カラメル寄り'},
{ url: 'https://placehold.co/800x600/fbe9a7/5a4632?text=Pudding+3', caption: 'スプーン入れ'}
],
videoNote: '動画枠（モック）：本番では型から出す様子の Drive 動画を差し込む'
}
]
};
