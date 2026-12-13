# NOTICE — このリポジトリに含めていないファイル

このリポジトリの内容は、すべて作者が書いたもので、[MIT License](./LICENSE) で提供します。

Muse で TypeScript の Space を作ると、雛形（テンプレート）のファイルが自動で用意されます。
雛形には再配布の許諾が明記されていないため、**このリポジトリには雛形由来のファイルを含めていません。**
導入時は、あなたの Muse が作った Space の雛形をそのまま使い、その上にこのリポジトリのファイルを重ねます
（手順は [README](./README.md#導入方法)）。

このアプリが前提にしている雛形のファイル（いずれも雛形のまま、変更不要）:

- `client/src/main.tsx` — `./App`・`./Widget`・`./theme.css` を読み込むエントリ
- `client/src/api.ts` / `client/src/spaceTarget.ts` / `client/src/globals.d.ts`
- `client/src/widget-kit/`（ウィジェット用UIキット）
- `client/build.mjs` / `client/index.html`
- `client/tsconfig.json` / `server/tsconfig.json` / `tsconfig.base.json`
- `package.json` / `bun.lock` / `bunfig.toml`（追加の依存はありません）
- `drizzle/0001_initial.sql`（`drizzle/meta/_journal.json` はビルド時に作られる）
- `client/src/theme.css` 冒頭の `@theme { ... }`（文字サイズの尺度）

手元のプレビュー（[preview/](./preview/README.md)）を動かすときも、これらを自分の Space から
コピーして同じ場所に置きます。`.gitignore` に入れてあるので、誤ってコミットされません。
