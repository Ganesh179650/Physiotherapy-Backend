# Apex Physio — Backend

REST API powering the Apex Physiotherapy ecosystem: the patient Android app, the admin Android app, and the website admin panel all share the same clinic content and booking requests through this service.

## Stack

- **Node.js + Express**
- **JSON file persistence** (`data.json`, auto-created on first run) — no database required
- **CORS enabled** for web + Android clients

## API endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Health check |
| `GET` | `/api/state` | Full state: clinic, doctor, services, stats, retentionDays, requests |
| `POST` | `/api/requests` | Create a booking request (patient apps) |
| `PATCH` | `/api/requests/:id` | Update status: `pending` → `accepted` / `declined` / `cancelled` (admin) |
| `DELETE` | `/api/requests/:id` | Delete a request record (admin) |
| `PUT` | `/api/content` | Update clinic / doctor / services / stats / retentionDays (admin) |

### Request object

```json
{
  "id": "req_...",
  "name": "Jane Doe",
  "contact": "jane@email.com",
  "service": "Sports Injury Rehabilitation",
  "date": "2026-12-20",
  "time": "9:30 AM",
  "notes": "...",
  "uid": "device-uuid",
  "status": "pending",
  "createdAt": 1766000000000
}
```

`uid` tags which device created the request — patient apps use it to show only their own bookings in the Visits tab and to filter status-change notifications.

### Slot protection

- `POST /api/requests` returns `409` if the requested slot overlaps an **accepted** booking (duration-aware per service).
- `PATCH` to `accepted` is also guarded — can't accept into an occupied slot.
- Releasing a slot = `PATCH` status to `cancelled` (record stays in history).

### Auto-delete

`PUT /api/content` with `{ "retentionDays": 30 }` purges requests whose appointment ended more than N days ago. `null` = keep forever.

## Local development

```bash
npm install
npm start          # or: node server.js
```

Listens on `PORT` env var or `8787` by default.

## Deploy (Render)

1. Push this repo to GitHub
2. Render → **New + → Web Service** → select repo
3. Build command: `npm install` · Start command: `node server.js`
4. Done — no environment variables required

> Free-tier note: the service sleeps after ~15 min idle (first request is slow), and `data.json` resets on redeploy since the filesystem is ephemeral. For persistent data, attach a Render persistent disk and set `DATA_FILE` accordingly, or migrate to a managed database later.

## Clients

- **Patient app** (`com.apexphysio.patient`) — books requests, views own visits, live-syncs clinic content
- **Admin app** (`com.apexphysio.admin`) — requests inbox (accept/decline/free slot/delete), edits clinic/doctor/services/stats, sets auto-delete retention
- Both poll `GET /api/state` every few seconds, so changes appear live on all devices.
