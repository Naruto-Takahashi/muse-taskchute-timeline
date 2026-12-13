<div align="center">

**日本語** | [English](./README.en.md)

<img src="docs/promo/app-icon-rounded.png" width="96" alt="">

# muse-timeline-todo

**タイムラインで管理するタスク管理を、登録と整理だけエージェントに任せる。**

[![Muse Space](https://img.shields.io/badge/Muse-Space-161618?style=for-the-badge)](https://muse.ai/)
[![License: MIT](https://img.shields.io/badge/License-MIT-4cc38a?style=for-the-badge)](./LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle-SQLite-C5F74F?style=flat-square&logo=drizzle&logoColor=black)
![Widget](https://img.shields.io/badge/Home_screen-widget-ffa14d?style=flat-square)

[導入方法](#導入方法) · [使い方](#使い方) · [機能](#機能) · [開発](#開発)

</div>

https://github.com/user-attachments/assets/684a902c-5161-430c-865d-bb489ffb4797

[Muse](https://muse.ai/) の Space として動く、タイムライン型のToDoアプリです。
一日をタイムラインで組み立てる管理方法は強力ですが、タスクを登録し、見積もりを付け、
締切の変更を追いかける手間が続きません。このアプリでは、その部分をあなたの Muse エージェントが引き受けます。

| エージェントがやること | あなたがやること |
| :-- | :-- |
| 毎朝、メモリ・会話・カレンダー・メールを見直す | 「今日のキュー」を実行したい順に並べる |
| 新しい締切の追加・期限の変更・完了を反映する | 上から順に **開始**・**中断**・**完了** を押す |
| Googleカレンダーの予定をタイムラインに同期する | チャットで「明日までにこれ」と頼む（エージェントが追加する） |

> [!NOTE]
> タスクシュート（TaskChute）の時間管理の考え方に着想を得た個人開発です。公式のタスクシュートとは関係ありません。

## 導入方法

> [!IMPORTANT]
> このSpaceはデータとサーバー処理を持つため、**リンクを開くだけでは入りません。**
> あなたの Muse に、このリポジトリをもとに同じSpaceを作ってもらいます。
> 追加の npm パッケージは不要です（Muse が用意する雛形の依存だけで動きます）。

### 1. Space を作ってもらう

Muse のエージェントに、次の依頼文をそのまま送ります（右上のボタンでコピーできます）。

```text
https://github.com/Naruto-Takahashi/muse-timeline-todo をもとに、TypeScript の Space を新しく作って。
README の「導入方法」と AGENTS.md に従い、雛形のファイルはそのまま残して、その上にこのリポジトリのファイルを重ねてください。
作り終えたらビルドと監査（スマホ表示、ウィジェット large / medium）を通し、テスト用のタスクを1件足して「開始」できるか確かめてから報告してください。
```

<details>
<summary><b>エージェントに守ってもらう点</b>（依頼文の「README に従い」で伝わります。気になる場合は一緒に貼ってください）</summary>

<br>

このリポジトリには Muse の雛形ファイルを含めていないので（[NOTICE.md](./NOTICE.md)）、
Muse が新しく作った Space の雛形の上に、このリポジトリのファイルを重ねます。

| | 対象 |
| :-- | :-- |
| **重ねるもの** | `client/src/`・`server/src/`・`drizzle/*.sql`（`0002`〜`0004`）・`icon.webp`、`space.json` の `targets` と `widgets` |
| **重ねないもの** | `AGENTS.md`・`DATA-PLAN.md`・`CONTRIBUTING.md`・`NOTICE.md`・`docs/`・`preview/` などの文書と開発用ファイル（動作には不要） |
| **雛形のまま残すもの** | `client/src/main.tsx`・`api.ts`・`spaceTarget.ts`・`globals.d.ts`・`widget-kit/`、`drizzle/0001_initial.sql`、ビルド設定と `package.json` |

- **theme.css**: 雛形の theme.css にある `@theme { ... }` ブロックを `@import` の直後に残し、
  それ以外をこのリポジトリの内容に置き換える（リポジトリ側の該当位置にコメントがあります）。
- **space.json**: `slug`・`platformVersion`・`entry`・`runtime` は新しく作った Space のものをそのまま使う。
  `name`（シェルに出るアプリ名）と `description` は好みで変えてかまいません。
- **アイコン**: `icon.webp` はシェルが表示するアイコンです。置くだけで反映されない場合は、
  「icon.webp をこのSpaceのアイコンに設定して」と頼みます。
- **journal**: `drizzle/meta/_journal.json` はビルド時に作られるので、手で登録する必要はありません。

> [!WARNING]
> `0002_todos_table.sql` は、雛形の `0001_initial.sql` が作る `entries` / `entry_details` テーブルを消してから `todos` を作ります。
> 初回のビルド前に雛形の `0001_initial.sql` を確かめ、これらのテーブルがなければ `DROP TABLE IF EXISTS` に変えるか該当行を消してください。
> **一度適用したマイグレーションは編集しないでください。**

</details>

### 2. Googleカレンダーをつなぐ（任意）

カレンダーの予定は、エージェントが毎朝の見直しのときに読んでタイムラインへ同期します。
Muse で Googleカレンダーの連携がまだなら、最初の見直しのときに許可を求められるので許可します。

> [!NOTE]
> 保存するのは予定のタイトル・場所・時刻だけで、説明文や参加者は保存しません。
> つながなくてもToDoとしては使えます。あとから連携した場合は、画面上部の **↻** を押すとすぐ同期します。

### 3. 毎朝の見直しを設定する

エージェントに次のように頼みます。

```text
毎朝7時（日本時間）に、このSpaceの refreshTodos アクションを実行する定期タスクを作って。
```

設定できたかは、Muse の日時指定済みタスクの一覧に毎日の予定として載っているかで確かめられます。
すぐ試したいときは **↻** を押すと、同じ見直しがその場で走ります。

### 4. ホーム画面にウィジェットを追加する

スマートフォンのホーム画面を長押しし、ウィジェットの追加から Muse を選び、
このSpaceの **「ToDo」** ウィジェットを置きます（large か medium がおすすめ）。
ウィジェットは表示専用で、タップするとSpaceが開きます。

### 5. 動いているか確かめる

- [ ] Space を開き、タスクを1件追加して「開始」を押すと、タイムラインに実行中として表示される
- [ ] **↻** を押してしばらく待つと、カレンダーの予定やエージェントが見つけた締切が並ぶ
- [ ] ホーム画面のウィジェットに、いま実行中（なければキューの先頭）のタスクが出る

## 使い方

> [!TIP]
> **使い方のガイドはアプリの中にあります。** Space を開いて、画面上部の **ⓘ（使い方）** を押してください。
> 今いるタブ（タイムライン・タスク・締切・レビュー）に合わせた説明が出ます。

| ボタン | 場所 | できること |
| :-: | :-- | :-- |
| **ⓘ** | 画面上部 | 使い方のガイドを開く |
| **↻** | 画面上部 | エージェントに今すぐ見直してもらう（締切の整理とカレンダー同期） |
| **開始 / 中断 / 完了** | 上部のカードと各タスクの「…」 | 実績の時間を記録しながらタスクを進める |
| **取り消す** | 完了した直後 | 8秒以内なら、完了したタスクを元のキュー位置に戻す |

## 機能

| | |
| :-- | :-- |
| **タイムライン** | 一日を A〜H の時間帯に分け、見積もりから開始予定を自動で並べる |
| **今日のキュー** | 実行順に並べ、次のタスクをワンタップで開始・中断・完了 |
| **見積もりと実績** | 開始・中断・完了で実績が積み上がり、レビューで見積もりとの差を確かめる |
| **締切と配置** | 締切（いつまでに）とタイムライン上の配置（いつやるか）を別々に扱う |
| **カレンダー同期** | Googleカレンダーの予定を、表示に必要な項目だけ写す |
| **ホーム画面ウィジェット** | 今やるタスクと今日の続きをひと目で確かめる（large / medium 推奨） |

![iPhone のホーム画面に置いたウィジェット（large / medium）](docs/promo/homescreen-widgets.png)

### 分類と時間帯

**分類**（色が付くのは分類だけです）

![仕事](https://img.shields.io/badge/%E4%BB%95%E4%BA%8B-4cc38a?style=flat-square)
![学習](https://img.shields.io/badge/%E5%AD%A6%E7%BF%92-ff6b57?style=flat-square)
![プロジェクト](https://img.shields.io/badge/%E3%83%97%E3%83%AD%E3%82%B8%E3%82%A7%E3%82%AF%E3%83%88-5db2f5?style=flat-square)
![生活](https://img.shields.io/badge/%E7%94%9F%E6%B4%BB-ffa14d?style=flat-square)
![その他](https://img.shields.io/badge/%E3%81%9D%E3%81%AE%E4%BB%96-b3a6f5?style=flat-square)

**時間帯**（時刻はすべて Asia/Tokyo）

| A | B | C | D | E | F | G | H |
| :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 深夜・早朝<br>00:00 | 朝<br>06:00 | 午前<br>09:00 | 昼<br>12:00 | 午後<br>13:00 | 夕方<br>17:00 | 夜<br>19:00 | 就寝前<br>22:00 |

> [!TIP]
> 分類と時間帯は `client/src/todo.ts`、分類の色は `client/src/theme.css` で変えられます。

## 開発

> [!CAUTION]
> `@hatch/space-sdk` は Muse 環境内でだけ解決できるため、Muse の外では `bun install` / 型チェック / ビルドはそのままでは通りません。
> 型チェック・ビルド・監査は Muse 側で行います。

- コードを触る前に **[AGENTS.md](./AGENTS.md)** を読んでください（Space / ウィジェット独自の制約）。
- 変更の流れは [CONTRIBUTING.md](./CONTRIBUTING.md)、設計の記録は [DATA-PLAN.md](./DATA-PLAN.md)。
- 見た目の確認には、SDK の代用品と仮データで動く [preview/](./preview/README.md) を使えます
  （雛形ファイルを自分の Space からコピーして使います）。

## ライセンス

[MIT License](./LICENSE) です。
Muse の Space 雛形に由来するファイルは、このリポジトリに含めていません（[NOTICE.md](./NOTICE.md)）。
