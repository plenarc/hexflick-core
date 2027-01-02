# hexflick-core

フラットトップ正六角形のハニカム配置による6方向フリック日本語入力方式「HEXフリック」の、プラットフォーム非依存な入力ロジック（`src/`）と、それをブラウザで動かす公開デモ（`demo/`）。

- `src/`: DOM・window・イベントに一切依存しない純粋なTypeScript。
- `vectors/`: 移植の正解テストベクタ (JSON)。Kotlin (Android IME) などほかの言語の実装も、これを読んで同じテストができる。形式は `vectors/README.md`。
- `demo/`: `src/` を読み込むだけの薄いブラウザデモ。GitHub Pages で公開している: https://plenarc.github.io/hexflick-core/
- かな漢字変換は対象外。本ライブラリが出力するのは確定したかな文字列まで。

## 開発

bun のバージョンは `mise.toml` で固定している。
Orca で新しいワークスペースを作ると、`orca.yaml` の setup が `bun install --frozen-lockfile` まで済ませる。

```sh
mise install      # bun を入れる
bun install
bun run dev       # デモを起動
bun run test      # vitest (bun test だと bun 内蔵のテストランナーになる)
bun run typecheck
bun run vectors   # vectors/*.json をテストの結果から書き直す
bun run build     # demo/ を dist/ にビルド
bun run preview   # ビルド結果を確認 (http://localhost:4173/hexflick-core/)
```

## デモの公開

`main` への push で `.github/workflows/deploy.yml` が `bun run build` を実行し、`dist/` を GitHub Pages に公開する。Actions タブから手動でも実行できる。

公開 URL がサブパス `/hexflick-core/` になるため、`vite.config.ts` でビルドとプレビューのときだけ `base` を `/hexflick-core/` にしている（`bun run dev` は `/` のまま）。

## 先行技術について

本方式に類似する既存事例（アルテのターンフリック等）が存在することを認識した上で、六角ハニカム配置・訪問制約・トグルHEX等の設計を公開実装として記録することを目的の一つとしています（先行技術公開）。

## プライバシー

`src/` と `demo/` はネットワーク通信を一切行わず、広告SDKも組み込みません。

## ライセンス

Apache-2.0（`LICENSE` 参照、特許条項付き）。

将来 Android 本体に Mozc（BSD-3-Clause）を組み込む段階では、著作権表示保持義務が発生します。
