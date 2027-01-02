# テストベクタ（JSON）

入力ロジックの正解データ。TypeScript 以外の実装（Kotlin など）でも、この 2 ファイルだけで `test/engine.test.ts` と同じテストを書ける。

1. `layout.json`: 配置の全データ（`src/layout.ts` の `ROWS` ほか）
1. `strokes.json`: 1 ストロークごとの入力座標と、期待する結果

どちらも `bun run test` が `src/` と突き合わせる。中身がずれたら CI が失敗する。

## 書き直し方 {#update}

1. `test/engine.test.ts` のテストを足す・直す。`drive()` で動かしたストロークは、すべて `strokes.json` に入る
1. `bun run vectors` で 2 ファイルを書き直す（テストが 1 件でも落ちていると書き直さない）
1. 差分を見て、意図どおりの変化だけかを確かめてからコミットする

手で編集しない。`format` を上げる変更（項目の意味が変わる）をしたら、このファイルも直す。

## layout.json {#layout}

```json
{
  "format": 1,
  "geometry": { "HR": 31, "H": 53.69…, "HX": 46.5, "HY": 26.84…, "OFF": { "u": [0, -53.69…], … }, "DIRS": ["u", "d", "ul", "ur", "dl", "dr"] },
  "hint": { "daku": "゛", "handaku": "゜", "small": "小" },
  "defaultConfig": { "th": 26, "cancel": 48 },
  "rows": { "a": { "base": { … }, "small": { … } }, … }
}
```

1. `geometry`: 六角形の大きさ `HR`（中心から頂点まで, px）と、各方向の隣のセルまでのずれ `OFF`（`HR` のとき, px。y は下向きが正）
1. `hint`: シフトHEXと、乗るまで伏せてあるセルに出す記号
1. `defaultConfig`: 判定距離の既定値。意味は下の `config` と同じ
1. `rows`: 行ごとの配置。形は `src/layout.ts` の `Row` / `Layer` / `Entry` 型と同じ
    1. `open: true` の行（`hash`）は、指を置いた時点から、中心のまわりのセルすべての `sub` を出す（ふつうは乗ったセルの `sub` だけ）
    1. `Entry` は文字列、`{ c, lab?, hint?, solo?, sub?, hex? }`、`{ shift, outer? }` のどれか。各項目の意味は `src/layout.ts` の型のコメントを参照
    1. `sub` / `hex` のキーは方向。`"d.dr"` のように `.` でつなぐと、その順に複数マス先

## strokes.json {#strokes}

```json
{
  "format": 1,
  "cases": [
    {
      "id": "sa:ul>sh:u",
      "row": "sa",
      "keys": ["ul", "sh:u"],
      "steps": 8,
      "config": { "th": 26, "cancel": 48, "hr": 31 },
      "center": [0, 0],
      "points": [[0, 0], [-5.8125, -3.355…], …],
      "expect": {
        "char": "じ",
        "cancel": false,
        "sel": { "key": "sh:u", "ch": "じ", "lab": "じ", "kind": "shift", "shiftType": "daku" },
        "cells": [{ "key": "c", "ch": "ざ", "lab": "ざ", "kind": "center" }, …]
      }
    }
  ]
}
```

### 入力 {#input}

1. `id`: ケースの名前。`<row>:<keys を > でつないだもの>`。タップだけなら `<row>:tap`。`hr` や `steps` が既定と違えば後ろに付く
1. `row`: `layout.json` の `rows` のキー
1. `config`: 判定の設定値（`src/engine.ts` の `Config`）
    1. `hr`: 六角形の大きさ（px）。セルの位置は `OFF × hr / HR`
    1. `th`: 中心の不感帯の半径。指が中心からこれより近ければ、中心に乗ったとみなす
    1. `cancel`: 選ばれたセルからこれ以上離れて指を離すと、何も入力しない
    1. `th` と `cancel` は `HR` のときの距離。実際の判定には `× hr / HR` した値を使う
1. `center`: キーの中心（ストロークの始点）の座標
1. `points`: 指の座標の列 `[x, y]`。先頭が指を置いた点。これを 1 点ずつ順に判定へ渡す（`compute(state, x, y, config)`）。座標は倍精度の値をそのまま書いてあるので、丸めずに読む
1. `keys` / `steps`: `points` の作り方（読むだけの情報。再現には `points` を使う）
    1. `keys` は通る点の列。`"c"` は中心、`"sh:u"` / `"sh:d"` は上下のシフトHEX、`"ul.u"` のような `.` つなぎは中心からその順に `OFF` を足した位置
    1. 前の点から次の点まで `steps` 等分した点を順に置く（始点は含めず終点は含める）
1. `note`: `keys` で表せないケースだけにある、`points` の作り方の説明

### 期待する結果 {#expect}

最後の点を判定したときの結果。

`expect` に `cancel` しか無いケースは、最後の点が 2 つのセルからちょうど同じ距離にある。どちらが近いかは実行環境の丸めで変わる（Windows と Linux でも違う）ので、`cancel` だけを比べる。

1. `char`: 指を離したときに入力する文字
1. `cancel`: `true` なら指を離しても何も入力しない（このとき `char` は使わない）
1. `sel`: 選ばれているセル
1. `cells`: そのとき見えているセルすべて。`key` の順に並べてある
    1. `key`: セルの場所。書き方は `keys` と同じで、位置は `center` から `OFF` を足した点
    1. `ch`: そのセルで入力する文字
    1. `lab`: 画面に出す文字。乗るまで伏せてあるセルは `hint` の記号になる
    1. `kind`: `center` / `base`（中心のまわり 1 マス）/ `shift`（シフトHEXと半濁点HEX）/ `sub`（その先）
    1. `shiftType`: `kind` が `shift` のときだけ。`daku` / `handaku` / `small`

## 移植先でのテストの書き方 {#port}

1. `layout.json` を読んで配置を作る
1. `strokes.json` の各ケースについて、`row` の配置と `center` で状態を作り、`points` を順に判定へ渡す
1. 最後の結果を `expect` と比べる。`cells` は `key` で並べてから比べる。`expect` に `cancel` しか無ければ `cancel` だけ比べる

`test/vectors.test.ts` が TypeScript で同じことをしている。
