# Вечный поток

Партнёрский каталог услуг. Статика на Cloudflare Pages, API на Cloudflare Workers,
данные в D1, письма через Resend.

## Как это работает

1. Партнёр открывает `partner.html`, заполняет форму, принимает соглашение.
2. Worker генерирует `id`, шлёт письмо на указанный email.
3. Партнёр сразу видит короткую и полную ссылки с метками `ref=vp&subid=…`.
4. После подтверждения почты сайт появляется в каталоге `index.html`.
5. Клики по короткой ссылке `/go?id=…` пишутся в D1.

## Развёртывание — в первый раз

    npm install -g wrangler
    wrangler login
    wrangler d1 create vechny-potok
    # скопируй database_id в wrangler.toml
    wrangler d1 execute vechny-potok --file=migrations/0001_init.sql --remote
    wrangler secret put RESEND_API_KEY
    wrangler secret put ADMIN_KEY
    # опционально:
    # wrangler secret put TURNSTILE_SECRET
    wrangler deploy
    # скопируй URL воркера в js/api.js → VP.api
    git add . && git commit -m "init" && git push

## Ежедневные команды

| Что | Как |
|-----|-----|
| Локальный фронт | `python -m http.server 8080` |
| Локальный API | `wrangler dev` |
| Деплой API | `wrangler deploy` |
| Деплой фронта | `git push` |
| Логи API | `wrangler tail` |
| Все заявки | `wrangler d1 execute vechny-potok --command="SELECT * FROM partners" --remote` |
| Все клики | `wrangler d1 execute vechny-potok --command="SELECT * FROM clicks" --remote` |

## Переменные окружения

| Имя | Где взять | Обязательно |
|-----|-----------|-------------|
| `RESEND_API_KEY` | resend.com → API Keys | да |
| `ADMIN_KEY` | придумай сам, длинная строка | да |
| `TURNSTILE_SECRET` | Cloudflare → Turnstile | нет |

Правятся в `wrangler.toml`:

| Имя | Что | Пример |
|-----|-----|--------|
| `SITE_ORIGIN` | адрес сайта | `https://vechny-potok.pages.dev` |
| `SITE_NAME` | название в письмах | `Вечный поток` |
| `FROM_EMAIL` | отправитель | `noreply@vechny-potok.ru` |

## API

| Метод | Путь | Назначение |
|-------|------|------------|
| POST | `/api/register` | регистрация партнёра |
| GET  | `/api/verify?token=…` | подтверждение почты |
| GET  | `/api/links?id=…` | ссылки партнёра |
| GET  | `/api/resend?email=…` | повтор письма |
| GET  | `/api/services` | каталог (только verified) |
| GET  | `/go?id=…` | короткая ссылка + лог клика |
| GET  | `/api/admin/stats` | сводка (нужен `X-Admin-Key`) |
| GET  | `/api/admin/partners` | список заявок |
| GET  | `/api/admin/clicks` | последние клики |