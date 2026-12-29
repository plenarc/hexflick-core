# HEXフリック — `hexflick-core` / `hexflick-web` 切り出し指示書

Claude Code 向けの実装指示書です。既存の単一HTMLプロトタイプ（`hexflick-prototype.html`）から、プラットフォーム非依存の入力ロジックを純粋なTypeScriptライブラリ（`core`）として切り出し、それをブラウザで動かす公開デモ（`web`）に分離します。

---

## 0. 背景と原則

- HEXフリックは、フラットトップ正六角形のハニカム配置による6方向フリック日本語入力の入力方式。
- プロトタイプで操作モデルは確定済み。本タスクは「動く実験HTML」を「テスト可能な本番ロジック + デモUI」に整理すること。
- **core はプラットフォーム非依存**。DOM・window・イベントに一切依存しない純粋関数とデータのみ。将来 Kotlin (Android IME) へ移植する際の「正解」テストベクタも core に置く。
- 変換（かな漢字変換）は core の対象外。core が出力するのは「確定したかな文字列」まで。変換は後段（Mozc等）に委ねる。
- コミュニティ規約: 4スペースインデント、コードコメントは英語、`plenarc` 配下。

---

## 1. 成果物のディレクトリ構成

単一リポジトリ `hexflick-core` に web デモも同梱する（別リポジトリにしない）。

```
hexflick-core/
├── src/
│   ├── geometry.ts      # 六角格子の座標計算（純粋）
│   ├── layout.ts        # 文字テーブル ROWS と型定義
│   ├── engine.ts        # 選択解決エンジン（純粋）: compute / buildCells など
│   └── index.ts         # 公開API re-export
├── test/
│   └── engine.test.ts   # 後述のテストベクタ
├── demo/                # = hexflick-web。coreを読み込むブラウザデモ
│   ├── index.html
│   ├── main.ts          # DOM描画・PointerEvents配線のみ（ロジックは持たない）
│   └── style.css
├── docs/
│   └── hexflick-prototype.html   # 初代プロトタイプをそのまま保存
├── package.json
├── tsconfig.json
├── LICENSE              # Apache-2.0
└── README.md
```

- ビルド: Vite を推奨（TS + デモを最小構成で回せる）。テストは vitest。
- `demo/` は GitHub Pages へデプロイ（`web`の役割）。これが公開デモ兼「先行技術の公開証跡」になる。

---

## 2. ロジック / 描画の境界（重要）

プロトタイプの関数を以下に振り分ける。**core に入るものは DOM を触ってはいけない。**

### core（純粋・移植対象）
- `geometry.ts`: `HR / H / HX / HY`, `OFF`, `DIRS`, `pos()`, `zoneOf()`
- `layout.ts`: `SH`, `Y`, `ROWS`, `HINT`, ヘルパ `isShift / echar / elabel / subOf / layerOf`, および型定義
- `engine.ts`: `curRoot()`, `buildCells()`, `compute()`, および入力状態 `State` の生成 `createState(row)`
- `display.ts`: `DEFAULT_LIFT`, `clampLift()`（HEX を指で隠れない位置へ上にずらして描くための量。判定には使わない。issue #14 で追加）

### 描画・入出力（core に入れない。demo側 `main.ts` に残す）
- `render / commit / backspace`（テキスト出力）
- `addCell / draw`（DOM生成）
- `start / move / end / abort`（PointerEvents ハンドラ）
- スライダー `TH / CANCEL` のUI配線
- キーボードDOM、`pointerdown/move/up/cancel` 配線

**切り出しの肝**: プロトタイプでは `TH` と `CANCEL` がグローバル変数だが、core では純粋性のため `compute` の引数（設定オブジェクト）として渡す。demo側がスライダー値を渡し込む形にする。

---

## 3. core の公開API（TypeScript）

型と関数シグネチャを以下に固定する。実装中身はプロトタイプのロジックを移植すればよい。

```ts
// ---- 方向 ----
export type Dir = 'u' | 'd' | 'ul' | 'ur' | 'dl' | 'dr';

// ---- 文字テーブルのエントリ ----
// 文字列 = その文字 / {c,sub?} = 文字+二段目 / {shift,outer?} = シフトトリガ
// シフトトリガは base の u,d (シフトHEX) か、sub の中 (半濁点HEX)。
// outer = シフトHEXでシフトしている間、そのHEXのすぐ外側に出す半濁点HEXの層(は行: handaku)
// hint = 乗るまで lab(目印) を表示し、乗ると c を表示する / solo = 訪問中は兄弟のセルを隠す(ひ>び で ひゃ などを消す)
export type Entry =
  | string
  | { c: string; lab?: string; hint?: boolean; solo?: boolean; sub?: Partial<Record<Dir, Entry>> }
  | { shift: ShiftType; outer?: ShiftType };
export type ShiftType = 'daku' | 'handaku' | 'small';

export interface Layer { c: string; lab?: string;
  u?: Entry; d?: Entry; ul?: Entry; ur?: Entry; dl?: Entry; dr?: Entry; }
export interface Row { base: Layer; daku?: Layer; handaku?: Layer; small?: Layer; }
export type RowKey =
  'a'|'ka'|'sa'|'ta'|'na'|'ha'|'ma'|'ya'|'ra'|'wa'|'pn'|'space';
export const ROWS: Record<RowKey, Row>;

// ---- 幾何 ----
export const OFF: Record<Dir, [number, number]>;
export function pos(cx: number, cy: number, dir: Dir): { x: number; y: number };

// ---- 設定（旧グローバルを注入可能に）----
export interface Config { th: number; cancel: number; hr?: number }
export const DEFAULT_CONFIG: Config; // { th: 26, cancel: 48 }

// ---- 入力状態（1ストローク＝1 State）----
export interface State {
  row: Row; cx: number; cy: number;
  shift: ShiftType | null; shiftDir: Dir | null;
  rootDir: Dir | null;   // 最後に選んだ base セルの方向(二段目の有無を問わない)。シフトHEXはこの文字を切り替える(け→げ)
  handakuOnHex: boolean; // 半濁点HEXを出す場所。true = 最後に乗ったシフトHEXの外側、false = 最後に乗った文字の外側
  visited: Set<string>;
  lastSel: string | null;
}
export function createState(row: Row, cx: number, cy: number): State;

// ---- セル（描画側が使う中間表現）----
export interface Cell {
  key: string; x: number; y: number;
  ch: string;          // 確定に使う文字
  lab: string;         // 表示ラベル（空白の '␣' 等、ch と別）
  kind: 'center' | 'base' | 'shift' | 'sub';
  dir?: Dir; shiftType?: ShiftType;
}

// ---- 選択解決（唯一の副作用: State を更新する）----
export interface ComputeResult {
  char: string;        // 現時点で確定される文字
  cells: Cell[];       // 描画すべき全セル
  selCell: Cell;       // 選択中のセル
  cancel: boolean;     // セルから離れすぎ = 離すと無入力
}
export function compute(
  state: State, x: number, y: number, cfg?: Config
): ComputeResult;
```

- `compute` は `state` を破壊的に更新する（`shift/rootDir/handakuOnHex/visited/lastSel`）。これはプロトタイプと同じ設計。1ストロークで同一 State を使い回す。純粋性の観点では「State を明示的に受け渡す」ことで DOM 非依存を担保する（グローバル状態を持たない）。
- 描画側は `compute()` の返す `cells` を、y 座標から `clampLift(cells, lift)` の値を引いて描く（指で隠れないよう上にずらす。画面の上端からははみ出さない）。判定は `cells` の座標そのまま、つまり指の位置で行う。`cx,cy` はキー中心のスクリーン座標を demo 側が与える。

---

## 4. 操作モデル（実装の要点。移植時に崩さないこと）

1. **最近傍セル方式**: 角度ではなく、指に最も近いセルを選ぶ。中心・親セルには `CBIAS`(=8px) の距離優遇。
2. **訪問制約**: `sub`（拗音・外来音）は親を実際に踏んだ後（`visited` に親key）だけ出現・選択可。未訪問の子座標で離すとキャンセル。
   - **戻ると消える**: セルに乗ると、そのセルより先の訪問を忘れる。指が親のセルへ戻ると、子を踏んで追加で出したパネルは消え、子にもう一度乗るとまた出る（は>ふ>ふぁ>ふ で ふぃ・ふぇ・ふぉ が消え、もう一度 ふぁ に乗るとまた出る。ぶ / ぷ、う の ヴィ・ヴェ・ヴォ も同じ）。
     - 中心と base セルはすべての訪問の手前にあるので、乗るとそれまでの訪問をすべて忘れる。か>き>中心 で きゃ などが消え、ふ>ふぁ>中心>ふ では ふぁ を踏み直すまで ふぃ などは出ない。
     - 中心の不感帯（`th` の内側）に入ったときも中心に乗ったものとして扱う。実機では指が速く動くと、き から途中のイベント無しで不感帯へ飛び込むことがあるため。
     - シフトHEXに乗っても訪問は忘れない（さ>し>右上HEX>左上 = じょ は従来どおり）。
3. **シフトHEXはトグル**: 中心の上下にある濁点/小のHEX。乗った瞬間だけ `base ⇄ シフト` を切替（エッジ検出 `lastSel` で乗りっぱなし再切替を防ぐ）。すでに別のシフト層にいるときは、そのHEXの層へ直接切り替える。乗っている間は結果文字（じ/し）を表示・確定。乗っていない間は目印（゛゜小）を表示。
   - HEXに乗ったときの文字は、最後に選んだ base セルの文字を切り替えたもの（か>き>上 = ぎ、か>け>上 = げ）。二段目を持たない文字でも同じ。中心を選んだ後なら中心の文字。
   - **半濁点HEX**: は行は上下HEXとも濁点。濁点の文字に乗ると、その外側に半濁点HEX（目印 ゜）が出て、半濁点HEXに乗ると半濁点の層に切り替わる（乗っている間は結果文字を表示）。
     - シフトHEX（ば / べ / び …）: シフトしたHEXのすぐ外側（上HEXなら上、下HEXなら下）。は>上>半濁点HEX = ぱ、は>へ>上HEX(べ)>半濁点HEX = ぺ。
     - べ・ぼ・ぶ: そのセルの外側（右上 / 右下 / 左下）。は>上>べ>半濁点HEX = ぺ、は>上>ぶ>半濁点HEX = ぷ。
     - び: 上下HEX から先に入るルート（は>上HEX(ば)>左上 = び と、その周りの びゃ びゅ びょ）は半濁点HEXを持たない。ぴ は下の「ひ から入る び」から入力する。
     - **出るのは 1 か所だけ**: 最後に乗ったのがシフトHEXならそのすぐ外側、文字のセル（base / sub）ならその文字の外側にだけ出す。すでに通り過ぎた文字の半濁点HEXは消す。半濁点HEXと中心に乗っても、どちらに出すかは変わらない。
       - は>上(ば)>右下(べ): べ の右上にだけ出す。上HEX の上（ぱ）は消える。
       - は>右上(へ)>上HEX(べ)>上: 上HEX の上の半濁点HEX で ぺ。べ（右上の位置）の右上には出さない。
       - は>上(ば)>び: び は半濁点HEXを持たないので、どこにも出ない。
       - は>上>ぶ>ぶぁ: ぶぁ は ぶ の子なので、ぶ の左下の半濁点HEXが残る。
     - 半濁点HEXは半濁点の層でも同じ位置に残る。シフトHEXの外側の半濁点HEXから上下HEXを通って戻ると、トグルで濁点に戻る（は>上>半濁点HEX>中心 = ば）。
   - か/さ/た行（濁点）・あ/や行（小）には半濁点HEXが無く、従来どおり。
4. **ふ の外来音**: ふ に乗ると、ふ の左上に ふぁ だけが出る（ふ の左下には何も出さない）。ふぁ に乗ると、ふぁ の 上=ふぃ・左上=ふぇ・左下=ふぉ が出る（ふぁ を踏まないと出ない）。ぶ / ぷ も同じ形。ふぉ が下HEXの位置から外れるので、ふ>下HEX = ぶ が使える。
   - ふ から ふぃ の方へまっすぐ動かすと、ふぁ を通らず ひ に入ることがある（ひ の拗音になる）。ふぃ は ふぁ を踏んでから上へ動かす。
5. **ひ から入る び・ぴ**（issue #15）: 「は」が中心、「ひ」は は の左上。
   - ![ひ から入る び・ぴ の配置。① は>ひ、② ひ>び、③ び>びゃ、④ び>ぴ の 4 つの状態](img/hi-layout.drawio.svg)
   - ひ に乗ると、今までどおり 左下=ひゃ・左上=ひゅ・上=ひょ が出る。あわせて ひ の右上（上HEX の位置）に び が出る。び は乗るまで目印 ゛ を表示するので、見た目は上HEX のまま（か>く の右下の ぐ と同じ）。
   - び に乗ると、ひゃ・ひゅ・ひょ は消え、び の左上に びゃ、上に ぴ の半濁点HEX（目印 ゜。乗ると ぴ）が出る。
   - び>びゃ: びゃ が中継で、びゃ の左上に びゅ、上に びょ が出る。ぴ の半濁点HEXは消える。
   - び>ぴ: ぴ の左上に ぴゃ、上に ぴゅ、右上に ぴょ が出る（中継なし）。びゃ は消える。
   - 消える動きは 2. の「戻ると消える」と同じで、親へ戻ると元に戻る（ぴ>び で びゃ がまた出て ぴゃ などは消える。び>ひ で ひゃ・ひゅ・ひょ がまた出る）。
   - 実装: 兄弟を隠すセルは `Entry` の `solo: true` で示す。訪問中の `solo` の子があれば、その親の子はその子だけを出す。
   - ひ に乗っている間、上HEX の位置は び のセルになる（同じ座標は bloom を優先）。上下HEX から先に入るルート（は>上HEX(ば)>び と びゃ びゅ びょ）は変わらない。
6. **配置ルール**: `sub` は「中心へ戻る方向」と「隣接文字の方向」を避け外側の空きへ置く。ul コーナーの空きは dl/ul/u の3つ、など。中心セルは dedup で保護（bloom に潰させない）。
7. **最下段制約**: 最下段キー（space/wa/pn）は d/dl/dr フリックが指で隠れて不可。これらの行に下方向エントリを持たせない（レイアウト側の制約。engine 側の特別扱いは不要）。
8. **表示/入力の分離**: `lab`(表示) と `ch`(入力) を分離。全角空白は `ch='　', lab='␣'`、半角は `ch=' ', lab='␣'`。

---

## 5. テストベクタ（移植の正解。`test/engine.test.ts` に実装）

各ケースは「行 → 中継点の方向列」を順に `compute` へ流し（実指のように補間して8ステップ程度）、最終 `char` と `cancel` を検証する。方向オフセットは `OFF` を積み上げて絶対座標にする（親の位置＋子方向）。`A(...)` は複数方向の合成。

### シフトHEXのトグル・先出し抑制
| 操作 | 期待 char | cancel |
|---|---|---|
| さ>し（右上HEXは "゛" 表示のまま、じを先出ししない） | し | false |
| さ>し>右上(HEX) | じ | false |
| さ>し>右上>左下(じの位置) | じ | false |
| さ>し>右上(じ)>右上もう一度 | し | false |
| さ>し>右上>左上 | じょ | false |

### 訪問制約と ○/✗ ケース
| 操作 | 期待 | cancel |
|---|---|---|
| さ>上>左下(じの位置) | じ | false |
| さ>上>左上(じ未訪問=無効座標) | — | **true** |
| さ>し>しゃ(左下) | しゃ | false |
| さ>し>しゅ(左上) | しゅ | false |
| さ>し>しょ(上) | しょ | false |
| さ>上>じ>じゃ | じゃ | false |

### 再シフト（ミッドジェスチャー）
| 操作 | 期待 | cancel |
|---|---|---|
| し>しゃ>し(通過)>右上HEX | じ | false |
| し>しゃ>し>右上HEX>左下 | じゃ | false |

### 濁点/半濁点/小 と戻り
| 操作 | 期待 | cancel |
|---|---|---|
| か>上>中心 | が | false |
| か>上>中心>上(戻し) | か | false |
| は>下>中心 | ば | false |
| あ>上>中心 / あ>下>中心 | ぁ | false |
| は>ふ>ふぁ>ふぇ>中心(戻り) | は | false |

### ふ の外来音
| 操作 | 期待 | cancel |
|---|---|---|
| は>ふ(ふぁ だけが出る)>ふぁ | ふぁ | false |
| は>ふ>ふぁ>上 / 左上 / 左下 | ふぃ / ふぇ / ふぉ | false |
| は>ふ>(ふぁ を通らず ふぃ の位置へ) | ふぃ にならない | — |
| は>ふ>下HEX | ぶ | false |
| は>上>ぶ>ぶぁ>上 / 左上 / 左下 | ぶぃ / ぶぇ / ぶぉ | false |

### 親へ戻ると消える
| 操作 | 期待 | cancel |
|---|---|---|
| は>ふ>ふぁ>ふ（ふぃ・ふぇ・ふぉ が消える） | ふ | false |
| は>上>ぶ>ぶぁ>ぶ / は>上>ぶ>半濁点HEX>ぷぁ>ぷ（その先が消える） | ぶ / ぷ | false |
| は>ふ>ふぁ>ふ>ふぁ>上 / 左上 / 左下（また出る） | ふぃ / ふぇ / ふぉ | false |
| は>ふ>ふぁ>ふ>(ふぁ を通らず ふぃ の位置へ) | ふぃ にならない | — |
| あ>う>うぃ>う（ヴィ が消える）>うぃ>下 | ヴィ | false |
| か/さ/た/な/は/ま/ら>左上>中心（拗音が消える。中心の不感帯へ一気に戻っても同じ） | か/さ/た/な/は/ま/ら | false |
| か>き>きゃ>中心（拗音が消える） | か | false |
| か>き>く（き の拗音が消える） | く | false |
| は>ふ>ふぁ>中心>ふ / は>ふ>ふぁ>ひ>ふ（ふぃ などは出ない） | ふ | false |

### 半濁点HEX
| 操作 | 期待 | cancel |
|---|---|---|
| は>上>半濁点HEX(上) / は>下>半濁点HEX(下) | ぱ | false |
| は>へ>上HEX(べ)>半濁点HEX(上) | ぺ | false |
| は>上>べ>半濁点HEX(右上) | ぺ | false |
| は>上>ぼ>半濁点HEX(右下) | ぽ | false |
| は>上>ぶ>半濁点HEX(左下) | ぷ | false |
| は>ふ>下HEX(ぶ)>半濁点HEX(下) | ぷ | false |
| は>上>べ>半濁点HEX>べ | ぺ | false |
| は>上>半濁点HEX>中心(上HEXを通ってトグル) | ば | false |
| は>上>べ（上HEX の上の半濁点HEXは消え、べ の右上にだけ出る） | べ | false |
| は>へ>上HEX(べ)（べ の右上の半濁点HEXは消え、上HEX の上にだけ出る） | べ | false |
| は>ほ>下HEX(ぼ)>半濁点HEX(下) | ぽ | false |
| は>上>び（半濁点HEXはどこにも出ない） | び | false |
| は>へ>上HEX>半濁点HEX>へ（上HEXを通ってトグル。べ の右上にだけ出る） | べ | false |

### ひ から入る び・ぴ（issue #15）
| 操作 | 期待 | cancel |
|---|---|---|
| は>ひ>左下 / 左上 / 上（今までどおり） | ひゃ / ひゅ / ひょ | false |
| は>ひ>右上（上HEX の位置。乗るまで ゛ 表示） | び | false |
| は>ひ>び（ひゃ・ひゅ・ひょ が消え、びゃ と ぴ の半濁点HEX が出る） | び | false |
| は>ひ>び>左上 | びゃ | false |
| は>ひ>び>びゃ>左上 / 上（ぴ の半濁点HEXは消える） | びゅ / びょ | false |
| は>ひ>び>上（ぴ の半濁点HEX。乗るまで ゜ 表示） | ぴ | false |
| は>ひ>び>ぴ>左上 / 上 / 右上（びゃ は消える） | ぴゃ / ぴゅ / ぴょ | false |
| は>ひ>び>びゃ>び / は>ひ>び>ぴ>び（その先が消え、びゃ と ぴ がまた出る） | び | false |
| は>ひ>び>ひ（ひゃ・ひゅ・ひょ がまた出る） | ひ | false |
| は>ひ>(び を通らず びゃ の位置へ) | びゃ にならない | — |
| は>上HEX(ば)>左上 / >びゃ / >びゅ / >びょ（今までどおり） | び / びゃ / びゅ / びょ | false |

### 子を選んでからシフトHEXへ
| 操作 | 期待 | cancel |
|---|---|---|
| か>き>上 / か>け>上 / か>こ>下 | ぎ / げ / ご | false |
| さ>せ>上 / た>て>上 / は>ほ>下 | ぜ / で / ぼ | false |
| あ>え>上 / や>ゆ>下 | ぇ / ゅ | false |

### 外来音・ネスト
| 操作 | 期待 | cancel |
|---|---|---|
| う>うぉ | うぉ | false |
| う>うぉ>下 | ヴォ | false |
| う>うぃ>下 | ヴィ | false |
| う>うぇ>下 | ヴェ | false |
| う>左上 | ヴァ | false |
| た>濁>づ>左下 | ヅァ | false |
| は>濁>ぶ>ぶぁ | ぶぁ | false |
| は>濁>ぶ>半濁点HEX>ぷぁ | ぷぁ | false |
| て>上 | てぃ | false |
| と>右上 | とぅ | false |

### や 括弧 / わ / 句読点 / 空白
| 操作 | 期待 | cancel |
|---|---|---|
| や>(>左下 | 「 | false |
| や>(>左上 | < | false |
| や>(>上 | 『 | false |
| や>)>右下 | 」 | false |
| や>)>右上 | > | false |
| や>)>上 | 』 | false |
| わ>左上 | を | false |
| わ>上 | ん | false |
| わ>右上 | － | false |
| わ>右上>上 | -(半角) | false |
| 空白(タップ) | 　(全角, lab=␣) | false |
| 空白>上 | (半角スペース, lab=␣) | false |
| 空白>右上 | ・ | false |
| 空白>右上>上 | ･(半角) | false |
| 空白>左上 | ゛ | false |
| 空白>左上>上 | ゜ | false |
| ？(pnの上) | ？ | false |
| ？>上 | ?(半角) | false |
| ！(pnの右上) | ！ | false |
| ！>上 | !(半角) | false |
| 。(pnの左上) | 。 | false |
| タップのみ | (各行の中心文字) | false |

### 静的検査
- `wa` / `pn` / `space` の base に `d` / `dl` / `dr` エントリが**無い**こと。
- 全行×全シフト方向で `compute` が例外を投げず、`cells.length > 0` であること。

> 補足: これらのケースはプロトタイプ開発時のシミュレーションで全て通過済み。移植後も同じ結果になれば挙動が保存されている。

---

## 6. web デモ（`demo/`）の要件

- core を import し、プロトタイプの描画・配線部分（`draw` / `start` / `move` / `end` / `abort` / PointerEvents）だけを持つ薄いUI。
- キーボードレイアウトは 5列×4行（プロトタイプと同一）。最下段は space / wa / pn を含む。
- 調整スライダー（TH / CANCEL）は残す。値を `compute(..., {th, cancel})` に渡す。
- `touch-action: none`、`setPointerCapture` はそのまま。マウスでもタッチでも動くこと。
- 出力欄・パスバーは demo 側の責務。
- GitHub Pages 用に単体ビルドできること。

---

## 7. ライセンス / 表記

- 本リポジトリ（自作コード）: **Apache-2.0**（特許条項付き＝防御目的）。`LICENSE` を置く。
- README に「先行技術（アルテのターンフリック等）が存在するが、六角ハニカム配置・訪問制約・トグルHEX等の設計を公開実装として記録する」旨を明記（先行技術公開＝防御戦略）。
- Mozc は core には含めない（変換は後段）。Android 本体で Mozc を組み込む段階で BSD-3-Clause の著作権表示保持義務が発生する旨だけ README に予告として書いておく。
- プライバシー方針: 「通信しない・広告SDKを積まない」を README に明記。core/web は当然ネットワークを使わない。

---

## 8. やらないこと（スコープ外）

- かな漢字変換（Mozc連携）は別フェーズ。
- Android / Kotlin 実装は別リポジトリ `hexflick-android`（後日）。
- 予測変換・辞書・学習。
- しょ表示の微調整、外来音の標準表記（ぶぁ/ヅァ 等）の要否整理は、Issue化して後回し可。

---

## 9. 最初の一歩（推奨手順）

1. Vite + TS + vitest で空リポジトリ雛形を作る。
2. `docs/hexflick-prototype.html` に既存HTMLをそのままコピー（証跡）。
3. `geometry.ts` → `layout.ts` → `engine.ts` の順に、プロトタイプの該当部分を DOM 非依存で移植。
4. §5 のテストベクタを `test/` に実装し、緑になるまで移植を調整。
5. `demo/main.ts` に描画・配線を移植し、ブラウザで実機確認。
6. README / LICENSE / GitHub Pages 設定。
