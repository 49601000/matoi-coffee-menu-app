# SPECIFICATION — メニュー表示 Web アプリ（モック）

Status: モック仕様確定（本番データ連携は未実装）

## Purpose
注文させるのではなく、商品を写真・動画で見てもらうためのメニュー表示 Web アプリ。
GAS の Web アプリとして公開し、QR コードからスマホで開く想定。

## Intended users and environment
- Intended user: 店舗の来客（閲覧者）／店側（写真・メニューの差し替え担当）
- Runtime / platform: Google Apps Script（HtmlService）＋ スマホブラウザ
- Data source(s): モックは `src/Code.gs` 内のサンプルデータ。本番はスプレッドシート＋Google Drive
- Source of truth: 本番ではスプレッドシート（商品情報）と Drive フォルダ（写真・動画）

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

### 本番（移行先）
スプレッドシート `menu` シートの列:

| 列 | 内容 |
|---|---|
| id | 商品 ID（例: drink-latte） |
| category | drink / food |
| name | 商品名 |
| price | 価格（円） |
| description | 一言説明 |
| folderName | Drive の商品フォルダ名（id と同名が基本） |
| sortOrder | 並び順 |
| visible | 公開フラグ（TRUE のものだけ表示） |

Drive 構成:
```
メニュー写真（ルートフォルダ）
 ├─ drink-latte/  01.jpg, 02.jpg, 03.jpg, movie.mp4
 ├─ drink-iced-coffee/ …
 └─ food-napolitan/ …
```
- フォルダ内の画像を名前順に並べたものが photos になる（枚数制限なし）
- 写真の差し替え = ファイルの入れ替えだけ。シート・コードは触らない
- 動画はフォルダ内の video/* ファイルを全部 videos として扱う（本数制限なし、名前順）

## Operation model（確定）
- 運営はほぼ運営者 1 人。データのアップロード・更新は低頻度
- 閲覧者は不特定多数の他人（Google ログインなしで閲覧できること）
- よって「更新の即時反映」より「閲覧の速さ」を優先する設計にする

## Performance design（閲覧主体・低頻度更新前提）
1. **データを HTML に埋め込む**: `doGet()` がメニュー JSON をテンプレートに注入して返す。
   フロントは `google.script.run` の往復なしで即描画（埋め込みが無い環境では従来どおり取得）
2. **ScriptCache（最大 6 時間）**: 組み立て済み JSON をキャッシュし、閲覧リクエストでは
   シート読込も Drive 走査も原則しない。低頻度更新なので 6 時間キャッシュでも実害は小さい
3. **手動リフレッシュ**: 写真・シートを更新したら運営者が `refreshMenuCache()` を実行して即反映
   （シートのカスタムメニュー「メニュー管理」からも実行可）。閲覧者側からキャッシュを
   壊せる入口は置かない（Drive 走査の誘発＝クォータ攻撃を避ける）
4. **画像は Google CDN 直配信**: ファイル ID から `drive.google.com/thumbnail?id=...&sz=`
   で URL を組み立てる。一覧は `sz=w400` の小さいサムネイル＋ `loading="lazy"`、
   詳細は `sz=w1200`。GAS が画像実体を中継しない（遅い・クォータを食うため）
5. **動画は Drive プレビューの埋め込み**（`file/d/<id>/preview` を iframe、遅延読み込み）

## Production migration notes
1. `Code.gs` の `CONFIG.SPREADSHEET_ID` / `CONFIG.DRIVE_ROOT_FOLDER_ID` に実 ID を入れる
2. `buildMenuData_()` の中身を `getMenuDataFromSources_()`（実装済み）に置き換える：
   シート読み取り → visible 判定 → 商品ごとに Drive フォルダ走査 → photos / videos を組み立て
   （シート列から videoFileName 列は廃止。動画はフォルダ内の video/* を全部拾う＝本数も任意）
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
