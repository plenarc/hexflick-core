# workflow: hexflick-core

## 設定

| 項目 | 値 |
| --- | --- |
| flow | pr |
| language | ja |
| bump | start-issue |
| bump-file | package.json |
| bump-rule | kind |
| checks | `bun run typecheck` → `bun run test` |
| commit-style | plain |
| implementer | direct |
| after-merge | none |

## メモ

- CI は `.github/workflows/ci.yml`。PR と main への push で `bun install --frozen-lockfile` → `bun run typecheck` → `bun run test` を走らせる。verify-pr は `gh pr checks` でこの結果を見る
- パッケージマネージャは bun。バージョンは `mise.toml` で固定し、`mise install` で入る。PATH に bun が無ければ `mise exec -- bun run ...` で実行する
- `bun test` は bun 内蔵のテストランナーが動き vitest ではないので、checks では必ず `bun run test` と書く
- ブランチ命名の詳細は `.claude/rules/branch-nabing-rules.md` (ファイル名は typo のまま参照されている)
- 以前は start-issue と commit-push の両方でバージョンを上げていた。今後は start-issue の 1 回だけ
