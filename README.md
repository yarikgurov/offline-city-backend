# OFFLINE CITY — Backend

Node.js + Express API-сервер для игры «Офлайн-город».

## Запуск

```bash
npm install
npm start
```

Сервер поднимется на `http://localhost:3000`.

## API

| Метод | Маршрут | Описание |
|---|---|---|
| GET | `/api/state?playerId=` | Состояние игрока |
| POST | `/api/action` | Отправить действие в смене |
| GET | `/api/events?shift=` | Данные события по номеру смены |
| GET | `/api/clues?playerId=` | Собранные улики |
| POST | `/api/reset` | Сбросить прогресс |

## База данных

JSON-файлы в `data/`:
- `events.json` — смены с разными механиками
- `clues.json` — улики
- `gameState.json` — шаблон состояния

## Стэк

Node.js 18+, Express 4, CORS. Хранилище: in-memory (при рестарте сбрасывается).
