/**
* 運用ツール（Admin）— バックエンド
*
* 役割: 店側の運用者がブラウザから menu-text.json を安全に編集するための係。
* 画面は Admin.html（doGet の ?tool=1 で配信）。
*
* - 認証: 共通パスコード 1 つ。Script Properties の ADMIN_PASSCODE と照合する
*   （未設定なら全リクエストをエラーにし、設定方法を返す）。
*   設定方法: プロジェクトの設定 → スクリプト プロパティに
*   ADMIN_PASSCODE = <決めたパスコード> を追加する。
* - 読み取り: Drive の実フォルダ構成（非表示分も含む全件）と現在設定を返す。
* - 保存: 構造チェック → 旧設定をバックアップ → menu-text.json を書き換え
*   → メニューキャッシュをクリアして即反映。
* - フォルダ作成: カテゴリ／商品フォルダを DriveApp で作る（写真は作らない。
*   写真のアップロードは従来どおり Drive で行う）。
*/

var ADMIN_BACKUP_PREFIX_ = 'menu-text-backup-';
var ADMIN_BACKUP_KEEP_ = 10;

function adminCheckPasscode_(passcode) {
var stored = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSCODE');
if (!stored) {
throw new Error('パスコードが未設定です。プロジェクトの設定 → スクリプト プロパティに ADMIN_PASSCODE を追加してください。');
}
if (String(passcode || '') !== stored) {
throw new Error('パスコードが違います。');
}
}

function adminRoot_() {
return DriveApp.getFolderById(CONFIG.DRIVE_ROOT_FOLDER_ID);
}

/** フォルダ内の写真・動画の本数を数える（表示専用）。 */
function adminCountMedia_(folder) {
var photos = 0, videos = 0;
var it = folder.getFiles();
while (it.hasNext()) {
var mime = it.next().getMimeType();
if (mime.indexOf('image/') === 0) photos++;
else if (mime.indexOf('video/') === 0) videos++;
}
return { photos: photos, videos: videos };
}

/**
* 運用ツール初期表示用: 全カテゴリ・全商品（非表示含む）と現在設定を返す。
* Admin.html から google.script.run で呼ばれる。
*/
function getAdminState(passcode) {
adminCheckPasscode_(passcode);
var root = adminRoot_();
var settings = loadSettings_(root);
var itemTexts = settings.items || {};
var catTexts = settings.categories || {};
var catFolders = [];
var it = root.getFolders();
while (it.hasNext()) {
var f = it.next();
if (f.getName().charAt(0) === '_') continue;
if (f.getName() === 'TOP画像') continue;
catFolders.push(f);
}
catFolders.sort(function(a, b) {
var d = a.getDateCreated().getTime() - b.getDateCreated().getTime();
return d !== 0 ? d : (a.getId() < b.getId() ? -1 : 1);
});
var categories = catFolders.map(function(catFolder, cIdx) {
var folderName = catFolder.getName();
var catId = CATEGORY_ALIASES_[folderName] || folderName;
var def = catTexts[folderName] || catTexts[catId] || {};
var cja = def.ja || {}, cen = def.en || {};
var itemFolders = [];
var iit = catFolder.getFolders();
while (iit.hasNext()) itemFolders.push(iit.next());
itemFolders.sort(function(a, b) {
var d = a.getDateCreated().getTime() - b.getDateCreated().getTime();
return d !== 0 ? d : (a.getId() < b.getId() ? -1 : 1);
});
var items = itemFolders.map(function(folder) {
var entry = itemTexts[folder.getName()] || {};
var ja = entry.ja || {}, en = entry.en || {};
var media = adminCountMedia_(folder);
return {
folderName: folder.getName(),
visible: entry.visible !== false,
price: (entry.price != null ? Number(entry.price) : null),
jaName: ja.name || '', jaDesc: ja.desc || '',
enName: en.name || '', enDesc: en.desc || '',
photos: media.photos, videos: media.videos
};
});
return {
folderName: folderName,
visible: def.visible !== false,
emoji: def.emoji || '',
sort: (def.sort != null ? Number(def.sort) : cIdx),
jaName: cja.name || '', jaTagline: cja.tagline || '',
enName: cen.name || '', enTagline: cen.tagline || '',
items: items
};
});
return { categories: categories, screensaverEnabled: !(settings.screensaver && settings.screensaver.enabled === false), screensaverYoutube: (settings.screensaver && settings.screensaver.youtube) || [] };
}

/** 保存ペイロードの構造チェック。問題があれば例外（＝保存しない）。 */
function adminValidateState_(state) {
if (!state || !Array.isArray(state.categories)) throw new Error('カテゴリのデータ形式が不正です。');
var seenCat = {};
state.categories.forEach(function(c) {
if (!c || typeof c.folderName !== 'string' || !c.folderName) throw new Error('カテゴリ名が空のものがあります。');
if (seenCat[c.folderName]) throw new Error('カテゴリが重複しています: ' + c.folderName);
seenCat[c.folderName] = true;
if (c.sort != null && c.sort !== '' && isNaN(Number(c.sort))) throw new Error('並び順は数値で入力してください: ' + c.folderName);
if (!Array.isArray(c.items)) throw new Error('商品のデータ形式が不正です: ' + c.folderName);
var seenItem = {};
c.items.forEach(function(item) {
if (!item || typeof item.folderName !== 'string' || !item.folderName) throw new Error('商品名が空のものがあります（カテゴリ: ' + c.folderName + '）。');
if (seenItem[item.folderName]) throw new Error('商品が重複しています: ' + item.folderName);
seenItem[item.folderName] = true;
if (item.price != null && item.price !== '' && (isNaN(Number(item.price)) || Number(item.price) < 0)) {
throw new Error('価格は 0 以上の数値で入力してください: ' + item.folderName);
}
});
});
}

/** 旧設定をバックアップファイルとして残し、古い分は世代数まで削除する。 */
function adminBackupSettings_(root, currentContent) {
var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd-HHmmss');
var file = root.createFile(ADMIN_BACKUP_PREFIX_ + stamp + '.json', currentContent, 'application/json');
// 世代管理: prefix 一致ファイルを新しい順に並べ、保持数を超えた分をゴミ箱へ。
var backups = [];
var it = root.getFiles();
while (it.hasNext()) {
var f = it.next();
if (f.getName().indexOf(ADMIN_BACKUP_PREFIX_) === 0) backups.push(f);
}
backups.sort(function(a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
for (var i = ADMIN_BACKUP_KEEP_; i < backups.length; i++) backups[i].setTrashed(true);
return file.getName();
}

/**
* 設定を保存する。Admin.html から呼ばれる。
* payload は getAdminState の戻りと同じ形（categories 配列）。
*/
function saveAdminState(passcode, state) {
adminCheckPasscode_(passcode);
adminValidateState_(state);
var root = adminRoot_();
var settingsFile = findSettingsFile_(root);
if (!settingsFile) throw new Error('menu-text.json が見つかりません。Drive のルートフォルダを確認してください。');
var backupName = adminBackupSettings_(root, settingsFile.getBlob().getDataAsString('UTF-8'));
var categories = {};
var items = {};
state.categories.forEach(function(c) {
categories[c.folderName] = {
visible: c.visible !== false,
emoji: String(c.emoji || ''),
sort: (c.sort == null || c.sort === '' ? null : Number(c.sort)),
ja: { name: String(c.jaName || ''), tagline: String(c.jaTagline || '') },
en: { name: String(c.enName || ''), tagline: String(c.enTagline || '') }
};
(c.items || []).forEach(function(item) {
items[item.folderName] = {
visible: item.visible !== false,
price: (item.price == null || item.price === '' ? null : Number(item.price)),
ja: { name: String(item.jaName || ''), desc: String(item.jaDesc || '') },
en: { name: String(item.enName || ''), desc: String(item.enDesc || '') }
};
});
});
var out = {
version: 2,
note: 'メニューの設定（表示・非表示／文言／値段）はこの1ファイルで管理する。運用ツールから編集すること。キーはフォルダ名。',
categories: categories,
items: items,
screensaver: { enabled: state.screensaverEnabled !== false, youtube: adminCleanYoutubeList_(state.screensaverYoutube) }
};
settingsFile.setContent(JSON.stringify(out, null, 2));
var msg = refreshMenuCache();
return { ok: true, message: '保存しました（バックアップ: ' + backupName + '）。' + msg };
}

/** スクリーンセーバー用 YouTube URL リストの整形（空行除去・最大50件）。 */
function adminCleanYoutubeList_(list) {
if (!list || Object.prototype.toString.call(list) !== '[object Array]') return [];
var out = [];
list.forEach(function(x) {
var s = String(x || '').replace(/^\s+|\s+$/g, '');
if (s) out.push(s);
});
return out.slice(0, 50);
}

/** 商品フォルダを新規作成する（写真は Drive で入れる）。 */
function createItemFolder(passcode, categoryFolderName, newFolderName) {
adminCheckPasscode_(passcode);
var name = String(newFolderName || '').trim();
if (!name || name.indexOf('/') >= 0) throw new Error('商品名を入力してください（ / は使えません）。');
var root = adminRoot_();
var cat = null;
var it = root.getFoldersByName(String(categoryFolderName || ''));
if (it.hasNext()) cat = it.next();
if (!cat) throw new Error('カテゴリが見つかりません: ' + categoryFolderName);
var dup = cat.getFoldersByName(name);
if (dup.hasNext()) throw new Error('同名の商品フォルダが既にあります: ' + name);
cat.createFolder(name);
return { ok: true, message: '商品フォルダを作成しました: ' + name + '（写真は Drive から入れてください）' };
}

/** カテゴリフォルダを新規作成する。 */
function createCategoryFolder(passcode, newFolderName) {
adminCheckPasscode_(passcode);
var name = String(newFolderName || '').trim();
if (!name || name.indexOf('/') >= 0) throw new Error('カテゴリ名を入力してください（ / は使えません）。');
if (name.charAt(0) === '_') throw new Error('カテゴリ名の先頭に _ は使えません（ _ 始まりは管理用フォルダとして除外されます）。');
var root = adminRoot_();
var dup = root.getFoldersByName(name);
if (dup.hasNext()) throw new Error('同名のカテゴリフォルダが既にあります: ' + name);
root.createFolder(name);
return { ok: true, message: 'カテゴリフォルダを作成しました: ' + name };
}
