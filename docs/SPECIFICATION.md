# SPECIFICATION — メニュー表示 Web アプリ（モック）

Status: モック仕様確定（本番データ連携は未実装）

## Purpose
注文させるのではなく、商品を写真・動画で見てもらうためのメニュー表示 Web アプリ。
GAS の Web アプリとして公開し、QR コードからスマホで開く想定。

## Intended users and environment
- Intended user: 店舗の来客（閲覧者）／店側（写真・メニューの差し替え担当）
- Runtime / platform: Google Apps Script（HtmlService）＋ スマホブラウザ
- Data source(s): モックは `src/Code.gs` 内のサンプルデータ。本番は Google Drive のみ（シートは使わない）
- Source of truth: Drive フォルダ「マトイコーヒー-menu-app」（ID: `1HUsX2x6ZbuGjgL7K-vAR31Ni3KDoVsc5`）の入れ子構造そのもの

## Required behavior

### 画面遷移
```
トップ（カテゴリ選択）
 ├─ ドリンク → ドリンク一覧 → 商品ページ
 └─ フード   → フード一覧   → 商品ページ
```
- 一覧・商品ページの導線はカテゴリごとに独立（フードはフード一覧を経由する）
- 全画面に「もどる」ボタン：詳細→一覧、一覧→トップへ戻る。トップでは無効
- 全画面にパンくず：トップ ＞ カテゴリ ＞ 商品名（タップで移動可）

### トップ
- ドリンク／フードの大きなカテゴリボタン（品数表示付き）

### 商品一覧
- 商品ごとにサムネイル 1 枚・名前・価格・一言説明・写真枚数を表示
- タップで商品ページへ

### 商品ページ
- 写真ギャラリー：複数枚を矢印ボタン／サムネイル／スワイプ／←→キーで切替、カウンタ（n / 全枚数）とキャプション表示
- 動画枠：モックでは静止画＋注記。本番では Drive 動画を差し込む
- 店側用「写真を差し替える」パネル（モックのデモ機能）：
  端末の写真で「今の写真を差し替え」「写真を追加」「元に戻す」ができる。保存はしない（その場のプレビューのみ）
- 注文・カート・決済の機能は置かない

### 言語切り替え（JP/EN）
- ヘッダーのボタンで JP / EN を切り替える（選択は端末に保存）
- 切り替え対象: カテゴリ名・品名・一言・価格以外の UI 文言すべて
- 文言データは商品ごとに `{ ja: {name, desc}, en: {name, desc} }` の形で持つ

## Data handling and recoverability
- モックは閲覧のみ。ユーザーデータの収集・保存はしない
- 写真差し替えデモは端末内（Data URL）だけで処理し、外部送信しない。リロード／リセットで元に戻る（可逆）

## Data model

### モック（Code.gs の SAMPLE_MENU）
```js
{
  categories: [ { id, name, emoji, tagline } ],
  items: [ {
    id, category,          // category は categories[].id
    name, price,            // price は円・数値
    description,
    photos: [ { url, caption } ],  // 1 商品 = 複数枚
    videoNote               // 動画枠の注記（本番では video の URL/ファイル ID に置換）
  } ]
}
```

### 本番（移行先）— Drive の入れ子構造（確定）
データ置き場: Drive フォルダ「マトイコーヒー-menu-app」
（ https://drive.google.com/drive/folders/1HUsX2x6ZbuGjgL7K-vAR31Ni3KDoVsc5 ）

```
マトイコーヒー-menu-app/            ← ルート（CONFIG.DRIVE_ROOT_FOLDER_ID 設定済み）
 ├─ drink/                          ← カテゴリ（作成済み）
 │   ├─ MATOIブレンド/              ← 商品フォルダ = 1 商品
 │   │    写真・動画ファイル（名前は無視、mimeType で判定）
 │   └─ カフェラテ/ …
 └─ food/                           ← カテゴリ（作成済み）
     ├─ 米粉パン/ …
     └─ クッキー/ …
```

- 商品フォルダ名が商品のキー。商品 ID はフォルダ ID（Drive 内で一意）
- 文言（品名・値段・一言）はルート直下の設定ファイル **`menu-text.json` の 1 ファイルで管理**する
  （作成済み、ID: `1jvF0gh9J_qDs7sclaB4nQrJVR7wrX6FW`）。キーは商品フォルダ名で、
  `{ price, ja: {name, desc}, en: {name, desc} }` を持つ。設定に無い商品はフォルダ名のみで表示
- フォルダ内の画像は全部 photos、動画は全部 videos（本数任意）。**ファイル名は無視する**：種別は mimeType で判定し、並びは作成日時 → ファイル ID で決定的に決める
- 価格・説明は設定ファイル側が正。無ければ価格なし・説明なしで表示する
- 写真の差し替え・追加・削除 = フォルダ内のファイル操作だけ。コードは触らない
- 中身の出典: ドリンクは note 記事（ https://note.com/matoicoffee/n/nbbac35ac0c7d ）の
  メニュー一覧、フードはマトイコーヒーの Google ビジネスプロフィールを参照する

## Operation model（確定）
- 運営はほぼ運営者 1 人。データのアップロード・更新は低頻度
- 閲覧者は不特定多数の他人（Google ログインなしで閲覧できること）
- よって「更新の即時反映」より「閲覧の速さ」を優先する設計にする

## Performance design（閲覧主体・低頻度更新前提）
1. **データを HTML に埋め込む**: `doGet()` がメニュー JSON をテンプレートに注入して返す。
   フロントは `google.script.run` の往復なしで即描画（埋め込みが無い環境では従来どおり取得）
2. **ScriptCache（最大 6 時間）**: 組み立て済み JSON をキャッシュし、閲覧リクエストでは
   Drive 走査も原則しない。低頻度更新なので 6 時間キャッシュでも実害は小さい
3. **手動リフレッシュ**: **Drive 側を更新したら**、運営者が `refreshMenuCache()`（内部で `buildMenuData_()` を再実行）を叩いて即反映。閲覧者側からキャッシュを
   壊せる入口は置かない（Drive 走査の誘発＝クォータ攻撃を避ける）
4. **画像は Google CDN 直配信**: ファイル ID から `drive.google.com/thumbnail?id=...&sz=`
   で URL を組み立てる。一覧は `sz=w400` の小さいサムネイル＋ `loading="lazy"`、
   詳細は `sz=w1200`。GAS が画像実体を中継しない（遅い・クォータを食うため）
5. **動画は Drive プレビューの埋め込み**（`file/d/<id>/preview` を iframe、遅延読み込み）

## Production migration notes
1. ~~`CONFIG` への実 ID 設定~~ 完了: ルートフォルダ ID は設定済み
2. `buildMenuData_()` の中身を `getMenuDataFromSources_()`（実装済み）に置き換える：
   ルート → drink/food フォルダ → 商品フォルダを走査し、テキストファイルがあれば読み、
   photos / videos を組み立てる（画像・動画とも本数任意）
3. 写真・動画フォルダは「リンクを知っている全員が閲覧可」で共有する
   （閲覧者は他人であり、画像は CDN から直接配信されるため）。新規ファイルはフォルダ共有を継承
4. デプロイは executeAs = USER_DEPLOYING / access = ANYONE の Web アプリとして公開し、
   URL を QR コード化する（`appsscript.json` 設定済み）
5. 初回はエディタから `refreshMenuCache()` を 1 回実行してキャッシュを温める

## Out of scope
- 注文・カート・決済・在庫管理
- 写真のサーバー保存（差し替えデモは端末内のみ）
- 多言語対応（モック時点）

## Acceptance
- トップ→カテゴリ→一覧→商品ページ→戻る、がスマホで一通り操作できる
- 商品ページで写真を複数枚切り替えて見られる
- 差し替えデモで写真の差し替え・追加・リセットができる
