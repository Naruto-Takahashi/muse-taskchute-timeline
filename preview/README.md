# ローカルプレビュー

Muse の SDK を使用せず、既存の画面を仮データで表示します。Node.js と npm が必要です。

このリポジトリには Muse の雛形ファイルを含めていないため、最初に自分の Space から
[NOTICE.md](../NOTICE.md) に挙げたファイル（少なくとも `client/index.html`・`client/src/main.tsx`・
`client/src/api.ts`・`client/src/spaceTarget.ts`・`client/src/widget-kit/`）を同じ場所にコピーしてください。
`.gitignore` に入っているのでコミットされません。

```sh
npm install --prefix preview
npm exec --prefix preview -- vite --config preview/vite.config.mjs
```

アプリは http://127.0.0.1:4173/ を開き、Orca のブラウザでモバイル表示を選びます。ウィジェットは URL の末尾に `#hatch_view=widget&hatch_widget=todo&hatch_size=medium` を付け、ブラウザの表示領域を 360 × 168 に設定します。small は 168 × 168、large は 360 × 360 が目安です。

データは仮のもので、変更はページの再読み込みでリセットされます。SDK、操作、セーフエリア、ウィジェットのホスト環境は簡易的な再現です。実環境のビルドや監査は Muse 側で行ってください。
