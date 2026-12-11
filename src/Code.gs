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
* - 本番では getMenuData() の中身を、シート読み取り +
* Drive フォルダ走査に置き換える（getMenuDataFromSources_ 参照）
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
return HtmlService.createHtmlOutputFromFile('Index')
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
// 本番化する場合は次の 1 行に置き換える:
// return getMenuDataFromSources_();
return SAMPLE_MENU;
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
// var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
// var rows = ss.getSheetByName('menu').getDataRange().getValues();
// var root = DriveApp.getFolderById(CONFIG.DRIVE_ROOT_FOLDER_ID);
// …行ごとに Drive フォルダを走査して photos 配列を組み立てる…
throw new Error('本番用スケッチです。モックでは getMenuData() のサンプルデータを使ってください。');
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
