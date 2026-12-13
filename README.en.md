<div align="center">

[日本語](./README.md) | **English**

<img src="docs/promo/app-icon-rounded.png" width="96" alt="">

# muse-timeline-todo

**Plan your day on a timeline. Let your agent handle the task entry and upkeep.**

[![Muse Space](https://img.shields.io/badge/Muse-Space-161618?style=for-the-badge)](https://muse.ai/)
[![License: MIT](https://img.shields.io/badge/License-MIT-4cc38a?style=for-the-badge)](./LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle-SQLite-C5F74F?style=flat-square&logo=drizzle&logoColor=black)
![Widget](https://img.shields.io/badge/Home_screen-widget-ffa14d?style=flat-square)

[Install](#install) · [How to use](#how-to-use) · [Features](#features) · [Development](#development)

</div>

https://github.com/user-attachments/assets/684a902c-5161-430c-865d-bb489ffb4797

A timeline-style to-do app that runs as a [Muse](https://muse.ai/) Space.
Planning your day on a timeline works well, but adding tasks, estimating them and keeping up with changed
deadlines is tedious. In this app, your Muse agent takes over that part.

| What your agent does | What you do |
| :-- | :-- |
| Reviews your memory, chats, calendar and mail every morning | Arrange "today's queue" in the order you want to work |
| Adds new deadlines, moves changed ones and marks finished items done | Press **Start**, **Pause** and **Finish** from the top |
| Syncs your Google Calendar events onto the timeline | Ask in chat ("this by tomorrow") and the agent adds it |

> [!NOTE]
> A personal project inspired by the time-management ideas of TaskChute. It is not affiliated with the official TaskChute.
> The app UI is in Japanese and all times are handled in Asia/Tokyo.

## Install

> [!IMPORTANT]
> This Space has its own data and server code, so **you cannot install it just by opening a link.**
> Instead, you ask your Muse to build the same Space from this repository.
> No extra npm packages are needed (the template Muse provides has every dependency).

### 1. Ask your Muse to build the Space

Send this request to your Muse agent as is (use the copy button at the top right).

```text
Create a new TypeScript Space based on https://github.com/Naruto-Takahashi/muse-timeline-todo.
Follow the "Install" section of the README and AGENTS.md: keep the template files as they are and overlay this repository's files on top of them.
When you are done, run the build and the audit (mobile view, widget large / medium), add one test task, check that it can be started, and then report back.
```

<details>
<summary><b>Rules for the agent</b> (covered by "follow the README" in the request; paste them along if you want to be sure)</summary>

<br>

This repository does not include Muse's template files ([NOTICE.md](./NOTICE.md)),
so the files here are overlaid on the template of the Space that your Muse creates.

| | Files |
| :-- | :-- |
| **Overlay** | `client/src/`, `server/src/`, `drizzle/*.sql` (`0002`–`0004`), `icon.webp`, and `targets` / `widgets` in `space.json` |
| **Do not copy** | Documents and dev files such as `AGENTS.md`, `DATA-PLAN.md`, `CONTRIBUTING.md`, `NOTICE.md`, `docs/`, `preview/` (not needed to run) |
| **Keep from the template** | `client/src/main.tsx`, `api.ts`, `spaceTarget.ts`, `globals.d.ts`, `widget-kit/`, `drizzle/0001_initial.sql`, build config and `package.json` |

- **theme.css**: keep the template's `@theme { ... }` block right after `@import`, and replace the rest with this repository's
  content (a comment marks the spot in this repository's file).
- **space.json**: keep `slug`, `platformVersion`, `entry` and `runtime` from the newly created Space.
  You may change `name` (the app name shown by the shell) and `description`.
- **Icon**: `icon.webp` is the icon the shell shows. If placing the file does not apply it,
  ask "set icon.webp as this Space's icon".
- **Journal**: `drizzle/meta/_journal.json` is generated at build time, so you do not need to register migrations by hand.

> [!WARNING]
> `0002_todos_table.sql` drops the `entries` / `entry_details` tables created by the template's `0001_initial.sql` before creating `todos`.
> Before the first build, check your template's `0001_initial.sql`. If those tables are not there, change the statements to `DROP TABLE IF EXISTS` or remove them.
> **Never edit a migration that has already been applied.**

</details>

### 2. Connect Google Calendar (optional)

Your agent reads calendar events during the morning review and syncs them onto the timeline.
If Muse is not yet connected to Google Calendar, you will be asked for permission at the first review.

> [!NOTE]
> Only event titles, locations and times are stored — no descriptions or attendees.
> The app works as a to-do list without the calendar. If you connect it later, press **↻** at the top of the screen to sync right away.

### 3. Set up the morning review

Ask your agent:

```text
Create a scheduled task that runs this Space's refreshTodos action every morning at 7:00 (Japan time).
```

You can confirm it in Muse's list of scheduled tasks, where it should appear as a daily task.
To try it now, press **↻**; it runs the same review on the spot.

### 4. Add the widget to your home screen

Long-press your phone's home screen, add a widget, choose Muse,
and place this Space's **"ToDo"** widget (large or medium recommended).
The widget is read-only; tapping it opens the Space.

### 5. Check that it works

- [ ] Open the Space, add a task and press Start: it shows as running on the timeline
- [ ] Press **↻** and wait a moment: calendar events and deadlines the agent found appear
- [ ] The home-screen widget shows the running task (or the head of the queue)

## How to use

> [!TIP]
> **The usage guide is inside the app.** Open the Space and press **ⓘ** at the top of the screen.
> It explains the tab you are on (Timeline, Tasks, Deadlines or Review).

| Button | Where | What it does |
| :-: | :-- | :-- |
| **ⓘ** | Top of the screen | Opens the usage guide |
| **↻** | Top of the screen | Asks your agent to review now (tidy deadlines and sync the calendar) |
| **Start / Pause / Finish** | The top card and each task's "…" menu | Moves a task forward while recording actual time |
| **Undo** | Right after finishing | Within 8 seconds, puts a finished task back at its place in the queue |

## Features

| | |
| :-- | :-- |
| **Timeline** | Splits the day into time blocks A–H and lays out planned start times from your estimates |
| **Today's queue** | Orders tasks for execution; start, pause and finish the next one in one tap |
| **Estimate vs. actual** | Start / pause / finish build up actual time; the Review tab compares it with your estimates |
| **Deadline vs. placement** | Keeps "due by" separate from "when to do it" on the timeline |
| **Calendar sync** | Mirrors only the fields needed for display from Google Calendar |
| **Home-screen widget** | The task to do now and the rest of today at a glance (large / medium recommended) |

![Widgets on an iPhone home screen (large / medium)](docs/promo/homescreen-widgets.png)

### Categories and time blocks

**Categories** (only categories get color; labels in the app are Japanese)

![Work 仕事](https://img.shields.io/badge/Work-%E4%BB%95%E4%BA%8B-4cc38a?style=flat-square)
![Study 学習](https://img.shields.io/badge/Study-%E5%AD%A6%E7%BF%92-ff6b57?style=flat-square)
![Project プロジェクト](https://img.shields.io/badge/Project-%E3%83%97%E3%83%AD%E3%82%B8%E3%82%A7%E3%82%AF%E3%83%88-5db2f5?style=flat-square)
![Life 生活](https://img.shields.io/badge/Life-%E7%94%9F%E6%B4%BB-ffa14d?style=flat-square)
![Other その他](https://img.shields.io/badge/Other-%E3%81%9D%E3%81%AE%E4%BB%96-b3a6f5?style=flat-square)

**Time blocks** (all times in Asia/Tokyo)

| A | B | C | D | E | F | G | H |
| :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Late night<br>00:00 | Morning<br>06:00 | Forenoon<br>09:00 | Noon<br>12:00 | Afternoon<br>13:00 | Evening<br>17:00 | Night<br>19:00 | Bedtime<br>22:00 |

> [!TIP]
> Change categories and time blocks in `client/src/todo.ts`, and category colors in `client/src/theme.css`.

## Development

> [!CAUTION]
> `@hatch/space-sdk` only resolves inside the Muse environment, so outside Muse `bun install`, type checking and builds do not work as is.
> Type checking, builds and audits run on the Muse side.

- Read **[AGENTS.md](./AGENTS.md)** before touching the code (constraints specific to Spaces and widgets; written in Japanese).
- See [CONTRIBUTING.md](./CONTRIBUTING.md) for the workflow and [DATA-PLAN.md](./DATA-PLAN.md) for design notes.
- To check the look, use [preview/](./preview/README.md), which runs with an SDK stand-in and sample data
  (copy the template files from your own Space).

## License

[MIT License](./LICENSE).
Files derived from Muse's Space template are not included in this repository ([NOTICE.md](./NOTICE.md)).
