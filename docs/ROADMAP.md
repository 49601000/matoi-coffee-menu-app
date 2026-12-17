# ROADMAP — メニュー表示 Web アプリ

## 現在地
- モック完成（2026-12-11）: 導線（トップ → ドリンク／フード → 一覧 → 商品ページ）、写真ギャラリー、戻る＋パンくず、写真差し替えデモまで実装済み。データはサンプル固定。
- 文言管理を確定（2026-12-14）: 品名・値段・一言は Drive ルートの設定ファイル `menu-text.json` 1 本で管理し、JP/EN 切り替え式にした（Drive へアップロード済み、商品フォルダ ×12 も作成済み）。
- **本番構成を確定（2026-12-17、旧「本線は GAS」案を置き換え）**:
  GitHub Pages ＝ メニュー画面の配信（器）、GAS ＝ データ返却（JSONP）＋運用ツール、
  Drive ＝ 写真・設定の正本。理由は GAS 配信ではホーム画面アイコンが効かないことと表示速度。
  運用は店側の運用者（イッチではない）が担い、表示・非表示などの管理は GAS の
  運用ツール画面から行う。閲覧者は一般客（店頭利用前提）。
  あわせてカテゴリ動的化（ルート直下フォルダ＝カテゴリ）と `menu-text.json` への
  カテゴリ定義・`visible` 追加を確定。詳細は SPECIFICATION の Architecture／運用ツール節。
- iOS ホーム画面アイコンを実装（2026-12-17）: マトイコーヒーのマグ写真から透過 PNG を
  切り抜き、`apple-touch-icon.png`（180）／1024／512／192 をリポルートへ配置、
  `index.html`／`src/Index.html` にタグ追加済み。
- 写真 0 枚ガードを実装（2026-12-17）: フォールバック画像 `no-picture.png` を
  リポルートへ配置し、写真が無い商品でも一覧・詳細が壊れないようにした。
- Drive 走査の実装（`getMenuDataFromSources_()`、画像・動画とも本数任意）と
  ScriptCache（最大 6 時間）＋手動リフレッシュは実装済み。

## 実装済み（2026-12-17、コミット `887809a`）
- GAS 側の改修: `buildMenuData_()` の実データ切替、カテゴリ動的化と `visible` 反映、
  `doGet` の振り分け化（JSONP データ返却／運用ツール／状態確認 JSON）
- 運用ツール（`src/Admin.gs`／`src/Admin.html`）: 一覧＋表示・非表示トグル、価格・文言編集、
  フォルダ作成、保存時バックアップ（世代 10）＋構造チェック＋キャッシュクリア、
  共通パスコード認証（Script Properties の `ADMIN_PASSCODE`）
- `menu-text.json` の v2 化（categories 節＋visible）と Drive 側への反映（読み戻し検証済み）
- Pages 側の改修: GAS へ JSONP でデータ取得＋端末キャッシュ（localStorage）方式。
  ロジック検証は Node スタブテスト（カテゴリ動的化・表示/非表示・JSONP・保存往復）で実施済み

## 次のステップ（本番化）
1. GAS プロジェクト作成（matoi.optical 側で Drive 所有者と揃える）へ `src/` を取り込み、
   ウェブアプリとしてデプロイ（executeAs = USER_DEPLOYING / access = ANYONE）
2. デプロイ後にやること: Script Properties に `ADMIN_PASSCODE` を設定／
   発行された /exec URL を `src/Index.html` と `index.html` の `GAS_DATA_URL` に入れて push／
   `refreshMenuCache()` を 1 回実行
3. 動作確認: Pages から実データが表示されること、運用ツール（?tool=1）で
   表示・非表示の切り替えが即反映されること
4. 商品フォルダへの実写真の投入、店頭 QR コード設置（Pages の URL）

## 未決定
- 実メニューの商品構成・価格（マトイコーヒー実データの投入タイミング）
- 運用ツールのパスコードの決め方・共有方法（運用者との取り決め）
