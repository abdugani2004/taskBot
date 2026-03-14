# TeleHelper Bot

TeleHelper Bot is a NestJS Telegram bot focused on one clear role: Telegram group moderation and admin assistance. It runs with Telegraf long-polling, stores state in PostgreSQL through TypeORM, and uses `node-cron` for reminders and digest jobs.

## Stack

- NestJS `11.1.6`
- Telegraf `4.16.3`
- TypeORM `0.3.26`
- PostgreSQL via `pg`
- node-cron `4.2.1`
- class-validator / class-transformer

Versions above are based on current npm package metadata for `@nestjs/core`, `@nestjs/typeorm`, `telegraf`, `typeorm`, and `node-cron` as of March 12, 2026.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env` from `.env.example` and fill in values:

```env
BOT_TOKEN=your_telegram_bot_token
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/telehelper
```

3. Start PostgreSQL and ensure the database from `DATABASE_URL` exists.

4. Run the bot in development:

```bash
npm run start:dev
```

5. Build for production:

```bash
npm run build
npm run start
```

## Product Identity

TeleHelper Bot is a Telegram Group Moderation + Admin Assistant Bot.

## Commands

- `/start` - explain what the bot does
- `/help` - show command list
- `/report` - reply to a message and send a report to the admin log chat
- `/watch [keyword]` - subscribe to a keyword in the current chat
- `/unwatch [keyword]` - remove a keyword subscription
- `/mywatches` - list your active keyword subscriptions
- `/find [query]` - search archived files by name or type
- `/files [type]` - list archived files by type
- `/files recent` - show the latest 10 archived files
- `/schedule HH:MM YYYY-MM-DD [message]` - create a one-time scheduled message
- `/remind [Xm|Xh|Xd] [message]` - create a relative reminder
- `/schedules` - list pending schedules
- `/cancel [id]` - cancel a pending schedule
- `/settings` - show current group moderation settings
- `/setwarnlimit [n]` - change warn limit before mute
- `/setmutetime [minutes]` - set automatic mute duration
- `/togglelinks` - enable or disable link filtering
- `/setlogchat [chat_id]` - set the admin log chat
- `/addbadword [word] [delete|warn|mute]` - add a banned word rule
- `/removebadword [word]` - remove a banned word rule
- `/badwords` - list banned words

## Features

### Moderation

- Tracks message rate per user per chat in memory.
- Uses a safer action ladder: `warn -> mute -> kick`.
- Deletes link-like messages when links are disabled.
- Supports per-group banned words with `delete`, `warn`, or `mute` actions.
- Sends math captcha challenges to new members and removes them if they fail within 60 seconds.

### Admin Assistant

- Sends moderation events to a configured log chat.
- Lets users report messages with `/report`.
- Stores per-group moderation settings in PostgreSQL.
- Schedules reminders and one-time admin announcements.

### Monitoring and Utility

- Supports keyword watches with private notifications.
- Collects `!muhim` messages and sends a daily digest at `09:00`.
- Archives documents, photos, videos, and audio from groups and channels.
- Supports file search and recent file listing.

## Scope

- `Private chat`: onboarding and personal keyword notifications
- `Group / supergroup`: moderation, reports, reminders, keyword watch, file archive
- `Channel`: post monitoring, `!muhim` digest, file archive

## Notes

- The bot uses long-polling only. No webhook setup is included.
- TypeORM is configured with `synchronize: true` for fast local setup. Change that for production.
- Database operations and Telegram actions are wrapped with logger-backed error handling inside the services.
