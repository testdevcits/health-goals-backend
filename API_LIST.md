# Developer API Guide

Base URL (local, default port): **`http://localhost:8000/api/v1`**

Server URL: `http://localhost:8000`
Health check: `GET http://localhost:8000/api/health`

`PORT` change hone par URL mein port bhi change karein. Deployed backend ka domain is guide mein assume nahi kiya gaya hai. Android emulator se local backend ke liye `http://10.0.2.2:8000/api/v1` use karein; physical phone par reachable computer LAN IP use karein.

Neeche har endpoint ka path Base URL ke baad add hoga. Example: `/auth/login` ka full URL `http://localhost:8000/api/v1/auth/login` hai.

## Headers aur access

JSON body wale requests mein:

```http
Content-Type: application/json
```

Protected APIs mein OTP verification se mila access token bhejein:

```http
Authorization: Bearer <accessToken>
```

Public = token nahi chahiye. User = logged-in active user. Admin = logged-in user jiska email backend ke `ADMIN_EMAILS` allowlist mein hai. Sirf body mein `admin: true` bhejne se admin permission nahi milti.

## 1. Authentication

| Method | Path | Access | Kaam / input |
|---|---|---|---|
| POST | `/auth/register` | Public | Account registration OTP shuru karein. Body: `name`, `email`, `password` (8–72 characters), optional `companyCode` and `goal`. Account OTP verify hone par banta hai. |
| POST | `/auth/login` | Public | Password check ke baad OTP challenge. Body: `identifier` (email ya public User ID), `password`. `email` aur `userId` aliases bhi supported hain. |
| POST | `/auth/verify-otp` | Public | Body: `challengeId`, `otp`. Successful verification par user aur tokens milte hain. |
| POST | `/auth/password/forgot` | Public | Body: `email`. Account ho to 6-digit password reset code bhejta hai. |
| POST | `/auth/password/reset` | Public | Body: `challengeId`, `otp`, `password` (8–72 characters). Password update karke existing sessions revoke karta hai. |
| POST | `/auth/google` | Public | Body: verified Google `idToken`. Backend token verify karke existing account sign in karta hai ya naya user account banata hai. Requires `GOOGLE_CLIENT_ID`. |
| POST | `/auth/refresh` | Public | Body: `refreshToken`. Naya access token aur rotated refresh token deta hai. |
| POST | `/auth/logout` | User | Session revoke karein; body required nahi. |
| GET | `/auth/me` | User | Current user profile including saved contact `phone` for the signed-in user only. |
| PATCH | `/auth/me` | User | Profile fields update karein: optional `name`, `goal`, `heightCm` (50–300), `weightKg` (20–500), `birthDate` (`DD/MM/YYYY`), `phone` (10–15 digits). Contact phone encrypted at rest; email read-only hai. |
| PATCH | `/auth/me/goals` | User | Daily health goal save karein. Body: `metricType` (`steps`, `sleep`, `heart_rate`, `stress`) aur numeric `targetValue`. |
| POST | `/auth/me/device` | User | Current account ke profile mein phone metadata save/update karein. Body: `deviceIdentifier`, `manufacturer`, `brand`, `model`, `platform`, `osVersion`, `appVersion`. Hardware serial/IMEI na bhejein. |

Login/register HTTP `202` par `data.challengeId` dete hain, token nahi. Login response mein `maskedEmail` bhi milta hai. Uske baad verify request karein:

```json
{"challengeId":"<challengeId>","otp":"123456"}
```

OTP hamesha random six-digit code hota hai aur SMTP se registered email par bheja jata hai; fixed development code nahi hai. OTP 5 minutes valid hai, maximum 5 attempts; resend ke liye 60 seconds baad initial login/register request repeat karein. Purana code invalidate hota hai.

Verification response ke `data.accessToken` aur `data.refreshToken` save karein. Session fixed 1 hour ka hai; access token maximum 15 minutes ka. Refresh session deadline extend nahi karta. Refresh response ke dono naye tokens replace karein; same refresh token dobara use na karein. `sessionExpiresAt` aur `accessTokenExpiresAt` epoch milliseconds mein hain. Session expire hone par dobara login + OTP karein.

Login example:

```json
{"identifier":"user@example.com","password":"password123"}
```

Registration example:

```json
{"name":"Test User","email":"user@example.com","password":"password123"}
```

## 2. Devices — 3 APIs (User)

| Method | Path | Kaam / input |
|---|---|---|
| GET | `/devices` | User ke devices ki list. |
| POST | `/devices` | Device register karein. Required: `deviceType`, `deviceIdentifier`. Optional: `manufacturer`, `model`, `platform` (default `android`). |
| DELETE | `/devices/:id` | Apna device remove karein; `:id` device ka internal ID hai. |

```json
{"deviceType":"phone","deviceIdentifier":"android-device-001","manufacturer":"Samsung","model":"Galaxy","platform":"android"}
```

## 3. Health data — 8 APIs (User)

| Method | Path | Kaam / input |
|---|---|---|
| POST | `/health/records` | Ek health record save/update karein. Neeche payload dekhein. New record `201`, duplicate `200`. |
| POST | `/health/sync` | Batch upload: `{"records":[...]}`; 1–100 records per request. Optional `includeRecords:false` returns counts only to reduce response size. |
| GET | `/health/sync` | Apne synced records fetch karein; same paginated filters/output as `GET /health/records` (`metricType`, `from`, `to`, `page`, `limit`). Bearer token required. |
| POST | `/health/steps/daily` | Compact Health Connect daily total: `{"date":"YYYY-MM-DD","steps":6420,"dataOrigin":"...","recordingMethod":"automatic","deviceId":"..."}`. Replaces that origin's total for the day; safe to retry. |
| GET | `/health/records` | Apne records; optional `metricType`. Is endpoint par pagination/date filters implemented nahi hain; paginated list ke liye `/activity/records` use karein. |
| GET | `/health/history` | Daily aggregated metric history; `metricType`, `from=YYYY-MM-DD`, `to=YYYY-MM-DD` required. |
| GET | `/health/trends` | Date-complete daily metric series; `metricType`, `from=YYYY-MM-DD`, `to=YYYY-MM-DD` required. Missing dates return `value: null`; timezone is Asia/Kolkata. |
| GET | `/health/summary` | Health metrics ka summary. |
| GET | `/health/dashboard` | Dashboard ke liye combined data. |

### Issue check and GET support — 13 November 2026

`GET https://health-goals-backend.vercel.app/api/v1/health/sync` initially returned `records must be a non-empty array` because only POST sync was registered. GET is now supported on the same path and returns the authenticated user's records using the same filters and paginated response as `GET /health/records`. POST remains the upload method and requires `Authorization: Bearer <accessToken>`, `Content-Type: application/json`, and a non-empty `records` array. Deployment is a separate step; this code change must be deployed before the hosted URL supports GET.

Example read request: `curl -H "Authorization: Bearer <accessToken>" "https://health-goals-backend.vercel.app/api/v1/health/sync?page=1&limit=100"`.

```bash
curl -X POST https://health-goals-backend.vercel.app/api/v1/health/sync \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <accessToken>" \
  -d '{"records":[{"metricType":"steps","value":4000,"unit":"count","recordedAt":"2026-11-13T09:30:00+05:30","source":"health_connect","sourceRecordId":"steps-stable-id-001"}]}'
```

Record ke required fields: `metricType`, `value`, `unit`, `recordedAt`, `source`, `sourceRecordId`. Optional fields mein `deviceId`, `sourceVersion`, `startTime`, `endTime`, `dataOrigin`, `recordingMethod`, `activityType`, `metadata`, `deleted` shamil hain. `deviceId` diya ho to woh logged-in user ka hona chahiye.

```json
{
  "metricType":"steps",
  "value":4000,
  "unit":"count",
  "recordedAt":"2026-10-20T09:30:00+05:30",
  "startTime":"2026-10-20T09:30:00+05:30",
  "endTime":"2026-10-20T10:30:00+05:30",
  "source":"health_connect",
  "sourceRecordId":"steps-stable-id-001",
  "sourceVersion":1,
  "dataOrigin":"com.example.tracker",
  "recordingMethod":"automatic"
}
```

Supported metrics: `steps`, `workout`, `meditation`, `water_checkin`, `sleep_checkin`, `running`, `walking`, `heart_rate`, `sleep`, `oxygen_saturation`, `weight`, `blood_pressure`, `calories`, `distance`, `active_minutes`.

`/health/sync` identifies each record by `(userId, source, sourceRecordId)`. Re-sending the same record with the same or lower `sourceVersion` is a duplicate; a higher version updates that existing record, and the response counts it under `updated` rather than `created`. The backend preserves historical synced Health Connect records; `pruned` remains zero. The API does not currently provide a Health Connect change-token endpoint.

`POST /health/steps/daily` accepts one JSON object, not a `records` array. Required fields: `date` (Asia/Kolkata `YYYY-MM-DD`), integer `steps` (0–200000), and `dataOrigin`; optional `recordingMethod` (`automatic` or `active`) and registered `deviceId`. It stores one daily steps record per user, date, and origin. Repeating the call replaces that origin's previous daily total, rather than adding it, and queues normal daily settlement. Android must call this endpoint explicitly to use the compact format; `/health/sync` continues to accept detailed records. This backend cannot aggregate Health Connect data until the device sends the daily total; Android owns Health Connect reads and sync scheduling.

To reduce traffic for detailed metrics, Android should persist the last successful sync watermark and request/send only records modified after it, retaining stable `sourceRecordId` and `sourceVersion` for corrections. The backend deduplicates/revises records by those fields but does not currently provide a Health Connect change-token endpoint.

The sync response includes `total`, `created`, `updated`, `duplicates`, `pruned`, `rewards`, and `records`.

Coins ke liye steps mein valid interval, origin aur automatic/active recording metadata chahiye. Workout/meditation mein interval timestamps bhejein; workout mein `activityType` bhi. Habits ke liye `value: 1`, `unit: "checkin"` use karein. Interval ko IST midnight par split karein.

Same user + source + sourceRecordId ki same/older version duplicate hai. Correction ke liye higher `sourceVersion` bhejein. Source record invalidate karne ke liye higher version ke saath `deleted: true` aur original required fields bhejein. Batch partially save ho sakta hai; same IDs/versions ke saath retry karein.

Sync se instant coins credit nahi hote. IST day complete hone ke baad worker settlement karta hai; late data ka additional entitlement baad mein credit ho sakta hai. Android client contract and ingestion details: [Android API and Flow guide](../android/docs/ANDROID_API_AND_FLOW.md). Current rule versions ke liye admin `/admin/coin-rules` dekhein.

## 4. Activity / daily coins — 4 APIs (User)

| Method | Path | Kaam / query |
|---|---|---|
| GET | `/activity/today` | Aaj ka progress, entitlement, credited/pending coins aur saved rules. Optional `day=YYYY-MM-DD` se doosra IST day. |
| GET | `/activity/history` | Daily settlement history; `page`, `limit`. |
| GET | `/activity/records` | Paginated apne raw records; `page`, `limit`, `q`, `from`, `to`, `metricType`. |
| GET | `/activity/transactions` | Paginated coin ledger; `page`, `limit`. |

Example: `/activity/records?page=1&limit=20&metricType=steps&from=2026-10-01&to=2026-10-20`.

## 5. Wallet, rewards aur redemptions — 6 APIs (User)

| Method | Path | Kaam |
|---|---|---|
| GET | `/wallet` | Wallet balance, transactions aur `dailyActivity`. Embedded transactions maximum 100; older ledger ke liye `/activity/transactions`. |
| GET | `/rewards` | Available reward catalogue. |
| GET | `/rewards/competitions` | Active/completed reward-rule competitions, leaderboard and `myProgress`; ranked by score descending, then stable participant ID ascending for ties, so ranks are unique. |
| GET | `/rewards/leaderboard-tickets` | Signed-in user's monthly ticket rewards and image; group ticket is visible to the GL only. |
| POST | `/rewards/:id/redeem` | Reward redeem karein; wallet points transactionally deduct hote hain aur partner ka ek unused voucher code milta hai. Body required nahi. |
| GET | `/redemptions` | Apni redemption history. |
| GET | `/redemptions/:id` | Ek apni redemption ki details. |

## 6. Groups aur challenges (User)

| Method | Path | Kaam |
|---|---|---|
| GET | `/community/groups` | Apne groups list karein. |
| GET | `/community/groups/discover` | Public groups list karein. |
| POST | `/community/groups` | Group banayein: `name`, optional `description`, `emoji`, `private`. Creator GL hota hai; group cap fixed 10 members. Ek user ek waqt mein sirf ek active group ka member ho sakta hai. |
| GET | `/community/groups/:id` | Group details; private group sirf members ke liye. |
| GET | `/community/users/search?q=...` | Active users ko name/public ID se dhoondein (max 10 results). |
| POST | `/community/groups/:id/join` | Public group join karein; private groups mein GL invite karta hai. Membership ka `joinedAt` save hota hai; pehle ke records group totals mein nahi gine jaate. |
| POST | `/community/groups/:id/members` | GL kisi active user ko add karein. Body: `{ "publicId": "USR-..." }`. User ko pehle apna current group chhodna hoga. |
| PATCH | `/community/groups/:id` | GL group name/image update karein. Body mein `name` (3–50 chars) and/or `image` (JPEG/PNG/WebP base64 data URI, <4.5 MB) bhejein; `image: null` image remove karta hai. Response group mein `imageUrl` aata hai. |
| POST | `/community/groups/:id/leave` | Group chhodein. GL leave kare to oldest member GL banega. |
| GET | `/community/groups/:id/activity?day=YYYY-MM-DD` | Daily group totals/member activity; each member ke `joinedAt` se pehle ke records exclude hote hain. |
| GET | `/community/groups/leaderboard?day=YYYY-MM-DD` | Public groups ka daily steps leaderboard. |
| GET | `/community/groups/:id/leaderboard` | Group ke members ka 7-day steps leaderboard; membership start se pehle ke records exclude hote hain. Har member mein `profileImageUrl` aata hai (photo na ho to empty string); UI image missing ya load fail hone par `initials`/`color` use kare. |
| GET/POST | `/community/groups/:id/messages` | Joined members ka chat history/send; send body `message`. |
| Socket.IO | `group:join` | Auth token ke saath joined group room join karein; payload `{ groupId }`. |
| Socket.IO | `group:send` | Payload `{ groupId, message }`; saved message group members ko `group:message` event mein milta hai. |
| GET/POST | `/community/groups/:id/challenges` | Group challenges list/create; signed-in member ka progress group membership start ke baad ke eligible records se banta hai. |
| POST | `/community/groups/:id/challenges/:challengeId/join` | Group member joins a specific challenge in that same group; rejects foreign-group challenges and closed date windows. |
| GET | `/community/challenges` | Published admin-managed challenges (joinable/current or already joined) and active legacy community challenges; returns the signed-in user's progress. Android filters categories locally by `metricType`; no `category` query is accepted. |
| POST | `/community/challenges` | Challenge banayein: `title`, `metricType`, `targetValue`, `endsAt`, optional `description`, `startsAt`, `rewardPoints`. |
| POST | `/community/challenges/:id/join` | Challenge join karein. |
| GET | `/community/badges` | Synced health activity se earned badges aur progress. |

## 7. Admin (Admin only)

Yahan `:id` user ka **internal `id`** hai; `USR-...` wala permanent `publicId` login/display ke liye hai.

| Method | Path | Kaam / input |
|---|---|---|
| GET | `/admin/overview` | User/record/device counts aur recent records. |
| GET | `/admin/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD` | Full admin only. IST date-wise registrations, health record volume, reward redemptions aur totals. Date filters optional. |
| GET | `/admin/audit-logs?page=1&limit=20&userId=...&action=...&from=YYYY-MM-DD&to=YYYY-MM-DD` | Full admin only. Paginated audit history; filters optional. |
| PATCH | `/admin/administrators/:id/permissions` | Full admin only. Body: `{"permissions":["users:read","records:read","devices:read","challenges:read","activity:import","data:export"]}`. Empty list revokes all sub-admin access. |
| GET | `/admin/users` | Paginated users; `page`, `limit`, `q`, `from`, `to`, `status`. |
| GET | `/admin/records` | Paginated records; `page`, `limit`, `q`, `from`, `to`, `userId`, `metricType`. |
| GET | `/admin/devices` | Paginated devices; `page`, `limit`, `q`, `from`, `to`, `userId`, `status`, `platform`, `model`. |
| GET | `/admin/rewards` | Paginated reward catalogue including inactive/out-of-stock entries; `page`, `limit`. |
| GET | `/admin/redemptions` | Paginated redemption history with user and reward details; `page`, `limit`. |
| POST | `/admin/rewards` | Reward create karein: `title`, `pointsRequired`, optional `description`, `provider` (partner), `terms`, `status`, `startAt`, `endAt`. |
| PATCH | `/admin/rewards/:id` | Reward details, stock, ya active state update karein. |
| POST | `/admin/rewards/:id/vouchers` | Partner vouchers import karein: `{"codes":["CODE-1","CODE-2"],"expiresAt":"2030-12-31"}`; expiry optional, 1–500 codes, one-use assignment. Codes encrypted at rest. |
| GET | `/admin/rewards/:id/vouchers` | Sirf available voucher count deta hai; codes expose nahi karta. |
| GET | `/admin/ticket-rewards/leaderboard?month=YYYY-MM&audience=INDIVIDUAL|GROUP` | Completed month ke step rankings; group score current members ke totals ka sum hai. |
| GET | `/admin/ticket-rewards/claims?month=YYYY-MM` | Monthly ticket claim history; consent state, winner snapshot, delivery status. |
| POST | `/admin/ticket-rewards/claims` | First-place monthly winner ka claim banayein: `{"month":"2026-10","audience":"INDIVIDUAL","winnerId":"<id>"}`. |
| POST | `/admin/ticket-rewards/claims/:id/consent` | User ki permission record karein: `{"confirmed":true,"method":"PHONE"}`. Winner profile ka phone auto-use hota hai; optional `phone` override kar sakte hain. Phone encrypted at rest hai. |
| POST | `/admin/ticket-rewards/claims/:id/send` | Consent ke baad ticket issue karein: `ticketDate` (`YYYY-MM-DD`), `ticketNumber`, `image`, optional `ticketCount`/`bookingReference`. Image email hoti hai aur encrypted form mein user app mein dekhne ke liye save hoti hai. |
| GET | `/admin/users/:id` | Profile, wallet, record/device counts aur `canChangeStatus`. |
| PATCH | `/admin/users/:id/status` | Body: `{"status":"ACTIVE"}` ya `{"status":"SUSPENDED"}`. Self/admin accounts ka status yahan change nahi hota. Status change existing sessions revoke karta hai. |
| POST | `/admin/users/bulk-status` | Full admin only. Body `{"ids":["<internal-user-id>"],"status":"SUSPENDED"}`; 1–100 IDs. Response includes per-ID success/error so partial results can be handled. Admin accounts are skipped. |
| PATCH | `/admin/devices/:id/status` | Full admin only. Body `{"status":"ACTIVE"}` or `{"status":"REMOVED"}`; status change is audited. |
| GET | `/admin/users/:id/steps` | Date-wise reported/counted steps; `page`, `limit`, `from`, `to`. |
| GET | `/admin/users/:id/daily` | User ke daily coins/progress; optional `day=YYYY-MM-DD`. |
| GET | `/admin/users/:id/settlements` | Daily settlement breakdown; `page`, `limit`, `from`, `to`. |
| GET | `/admin/users/:id/transactions` | User coin ledger; `page`, `limit`. |
| POST | `/admin/users/:id/activities` | Audited manual entry; body neeche. Coins normal settlement se milte hain. |
| GET | `/admin/coin-rules` | Current/latest/baseline coin rules aur version history; `page`, `limit`. |
| POST | `/admin/coin-rules` | New rule version schedule karein; `baseVersion`, `note`, complete `rules` object. |
| GET | `/admin/settlements/status` | Worker enabled state, timezone, batch/concurrency aur state counts. |
| GET | `/admin/settlements/queue?page=1&limit=20&state=RETRY` | Full admin only. Pending/retrying/processing user-day settlements with attempt count and next attempt time. `state` optional. |
| POST | `/admin/settlements/:id/retry` | Full admin only. Queue a retry immediately for a pending/retrying/processing settlement. No body. |

`/admin/coin-rules` ke GET aur POST alag APIs hain.

Manual activity example:

```json
{
  "entryId":"admin-water-20261020-001",
  "metricType":"water_checkin",
  "value":1,
  "day":"2026-10-20",
  "note":"Verified user check-in"
}
```

`entryId` 16–80 letters/digits/hyphens ka unique ID ho; retries mein same ID rakhein. `note` required, maximum 500 characters. Supported types: `steps`, `workout`, `meditation`, `water_checkin`, `sleep_checkin`. Steps/workout/meditation ke liye `startTime`, `endTime` required; workout ke liye supported `activityType` bhi. Start selected IST day se match hona chahiye. Manual steps coins nahi earn karte.

Coin-rule save mein pehle GET response ka `data.latest.version` lein aur `baseVersion` bhejein:

```json
{
  "baseVersion":"<data.latest.version>",
  "note":"Update daily incentive settings",
  "rules":{
    "dailyCap":20,
    "stepsPerTier":2000,
    "stepTierCoins":2,
    "stepMaxCoins":8,
    "workoutMinutes":20,
    "workoutCoins":5,
    "meditationMinutes":5,
    "meditationCoins":2,
    "waterCheckinCoins":1,
    "sleepCheckinCoins":2
  }
}
```

Numbers example hain; current settings GET se load karein. Accepted version next IST midnight se effective hota hai. Stale `baseVersion` par `409`: reload karke changes review karein. Existing user/day rule snapshots preserve hote hain.

## Pagination, dates aur responses

Paginated APIs default `page=1`, `limit=20`; allowed `limit` 1–100. Lists generally `data.items`, `total`, `page`, `limit` deti hain; `totalPages` sirf un responses par use karein jahan present ho. Device/reward/redemption aur legacy health lists par pagination assume na karein.

Raw/admin record lists ke `from`/`to` inclusive UTC dates hain. Daily coins, step history aur settlement day filters Asia/Kolkata calendar dates hain. Activity timestamps ISO 8601 timezone offset ke saath bhejein.

Success envelope:

```json
{"success":true,"message":"...","data":{}}
```

Error envelope:

```json
{"success":false,"error":{"code":"API_ERROR","message":"...","details":null}}
```

Common statuses: `200` success, `201` created, `202` OTP challenge, `400` invalid input, `401` invalid/expired authentication, `403` access denied, `404` missing resource, `409` conflict, `429` rate limit, `503` unavailable service (for example live OTP email configuration).

## Suggested app integration order

1. Register/login → verify OTP → save tokens and expiry times.
2. `/auth/me` se session/profile fetch karein; refresh expiry se pehle token rotate karein.
3. Device register karein → Android se data read karke `/health/sync` bhejein.
4. Dashboard aur `/activity/today` se progress/pending coins dikhayein.
5. `/wallet`, activity history aur ledger se credited coins dikhayein.
6. Rewards catalogue → redeem → redemption history.
7. Admin screens mein allowlisted session se admin APIs call karein.

Source: current backend route/controller/service implementation. The versioned API count includes monthly challenge and notification endpoints below; the legacy count above predates them. This guide documents code; live server connectivity is not verified here.

## Monthly challenges and notifications

- Admin: `GET/POST /api/v1/admin/challenges`, `PATCH/DELETE /api/v1/admin/challenges/:id`, `POST /api/v1/admin/challenges/:id/publish`, `PATCH /api/v1/admin/challenges/:id/status`, and `POST /api/v1/admin/challenges/:id/finalize`. Delete permanently removes any unfinalized challenge and its related notifications, including participant entries; finalized challenges cannot be deleted. Challenge writes require full-admin access.
- User: `GET /api/v1/community/challenges`, `GET /api/v1/community/challenges/:id`, and `POST /api/v1/community/challenges/:id/join`.
- User notifications: `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, and `PATCH /api/v1/notifications/read-all`.
- Challenge metrics: `STEPS`, `WORKOUT_MINUTES`, `ACTIVE_MINUTES`; month uses `YYYY-MM` and Asia/Kolkata boundaries. Winners are top N or every participant meeting target. Ties share rank, winner points use idempotent wallet transactions, and final records are saved on completion.
- `/api/cron/challenges` finalizes challenges whose month has ended. Protect it with `Authorization: Bearer $CRON_SECRET`; Vercel Hobby invokes it once daily at 18:45 UTC (00:15 Asia/Kolkata). A challenge's final result can therefore take up to about 24 hours after month end; an admin can call the finalize endpoint after the challenge ends for immediate processing.
# Partner integration

- Admin: `GET/POST /api/v1/admin/partners`; `PATCH /api/v1/admin/partners/:id` manages partner records and approval status.
- Admin: `POST /api/v1/admin/partners/:id/keys` with `{ "environment": "test" | "live" }` issues an `HK-test-...` or `HK-live-...` key. The raw key is returned once. `DELETE /api/v1/admin/partners/:id/keys/:keyId` revokes it.
- Partner: `POST /api/v1/partner/coupons` with `X-Partner-Key: HK-test-...` or `HK-live-...` and `{ "title", "description", "terms", "code", "expiresAt" }` submits a coupon for admin review. Partner keys only work while the partner is active.
- Admin: `GET /api/v1/admin/partner-coupons` lists submissions and `PATCH /api/v1/admin/partner-coupons/:id` with `{ "status": "APPROVED" | "REJECTED" }` records review.

Partner keys are stored as SHA-256 hashes; coupon codes are encrypted using `VOUCHER_ENCRYPTION_KEY`. Keep that secret stable and configure it in each backend environment. Test submissions remain marked `test`; approving a submission does not automatically publish it as a user reward. Select the approved partner in Rewards and manage redemption inventory there.

## Discover module

Base: `/api/v1`. All endpoints require the existing OTP-verified bearer token. Admin endpoints use the existing full-admin policy (`ADMIN` role or configured `ADMIN_EMAILS`); regular users and sub-admins cannot manage Discover. Discover clubs use their own collections and never change `/community/groups` memberships.

### Mobile routes

| Method | Route | Behavior |
|---|---|---|
| GET | `/discover/home?city=Delhi&goal=general_fitness` | `{ programs, publicGroups, quickHabits }`, up to 10 of each |
| GET | `/discover/programs?level=Beginner&goalTag=general_fitness&page=1&limit=20` | Published programs and per-user enrollment |
| GET | `/discover/programs/:id` | Program details, enrollment and daily task statuses |
| POST | `/discover/programs/:id/start` | `{ "startDate": "YYYY-MM-DD" }` or `{}`; 201 first enrollment, 200 on retry |
| POST | `/discover/programs/:id/days/:dayNumber/complete` | Verify activity, complete day and award bonus atomically |
| GET | `/discover/habits` | Active habits with `completedToday` |
| POST | `/discover/habits/:id/complete` | At most one completion/reward per user, habit and IST date |
| GET | `/discover/clubs?category=city&city=Delhi&goalTag=walking&q=walkers&page=1&limit=20` | Active public clubs, membership and rolling seven-day steps average per member |
| POST | `/discover/clubs/:id/join` | `{}`; idempotent join with atomic capacity enforcement |
| POST | `/discover/clubs/:id/leave` | `{}`; idempotent leave, also allowed for archived/suspended clubs |

List responses consistently use `data: { items: [...], pagination: { page, limit, total, hasMore } }`. Page starts at 1; limit defaults to 20 and cannot exceed 100. Archived entities are excluded. Club detail rows include `imageUrl` when set, `memberCount`, `isJoined`, `isFeatured`, and `weeklyStepsAvg`.

### Admin routes

| Method | Route | Behavior |
|---|---|---|
| GET / POST | `/admin/discover/programs` | Paginated inventory / create program |
| PATCH / DELETE | `/admin/discover/programs/:id` | Edit or publish/unpublish / soft archive |
| PUT | `/admin/discover/programs/:id/days` | Replace tasks with `{ "days": [...] }` |
| GET / POST | `/admin/discover/habits` | Paginated inventory / create habit |
| PATCH / DELETE | `/admin/discover/habits/:id` | Edit / soft archive |
| GET / POST | `/admin/discover/clubs` | Paginated inventory / create official club |
| PATCH / DELETE | `/admin/discover/clubs/:id` | Edit, feature, activate or suspend / soft archive |
| GET | `/admin/discover/analytics` | Enrollments, habit completions today, club join events over 7 days, lifetime bonus coins and caps |
| GET / PATCH | `/admin/discover/settings` | Read / change `dailyUserCap` and `dailyGlobalCap` |

Program list supports `status=all|published|draft`, level, goalTag and pagination; inventory includes `enrollmentsCount`, `totalEnrollments`, `activeEnrollments`, `completionRate` (0–100), and `coinsDistributed`. Habit inventory includes `completionsToday`. Admin changes are audited in persistent MongoDB mode. Deletes retain enrollment, completion, membership, analytics and wallet history.

### Create program

```json
{
  "slug": "two-day-walking",
  "emoji": "🚶",
  "title": "Two-Day Walking Starter",
  "subtitle": "Build consistency",
  "description": "A short walking program",
  "buttonText": "Start Program",
  "color": "#10B981",
  "durationDays": 2,
  "dailyMinutes": 20,
  "dailyLabel": "20m",
  "level": "Beginner",
  "goalTag": "general_fitness",
  "included": ["Daily targets", "Verified activity"],
  "isPublished": true,
  "sortOrder": 1,
  "days": [
    { "dayNumber": 1, "title": "Walk 5,000 steps", "verificationType": "health_connect", "metricType": "steps", "targetValue": 5000, "unit": "steps", "rewardCoins": 15 },
    { "dayNumber": 2, "title": "Walk 6,000 steps", "verificationType": "health_connect", "metricType": "steps", "targetValue": 6000, "unit": "steps", "rewardCoins": 20 }
  ]
}
```

Duration is 1–90 days. Drafts can have an incomplete task list; days must be unique and consecutive from 1. Publishing requires exactly `durationDays` tasks. `rewardCoinsTotal` is derived from tasks. Levels: `Easy`, `Beginner`, `Intermediate`, `All levels`. Slugs are unique and retained after archive. Create returns the entity directly in `data`, including `id` and `totalEnrollments: 0`.

Enrollment snapshots task targets, rewards and duration. Later admin edits apply to new enrollments; existing enrollments retain their snapshot. Enrollment can start only today in Asia/Kolkata. Day N is scheduled for start date + N − 1; only the scheduled task for today is available. Completed tasks remain `COMPLETED`, future/missed tasks are `LOCKED`. Missed days cannot be backdated. `currentDay` follows elapsed calendar days; `completedDays` counts actual completions. Program completion requires all snapshot tasks completed. Archiving/unpublishing stops new enrollment and new completions; previously successful completion retries remain idempotent.

### Create quick habit

```json
{
  "emoji": "💧",
  "title": "Daily Hydration",
  "subtitle": "Drink water throughout the day",
  "tag": "Daily",
  "durationMinutes": 5,
  "verificationType": "manual_check",
  "metricType": "hydration_liters",
  "targetValue": 2.5,
  "unit": "liters",
  "rewardCoins": 10,
  "goalTags": ["general_fitness"],
  "isActive": true,
  "sortOrder": 1
}
```

Verification types: `health_connect`, `health_connect_workout`, `manual_check`. Task/habit metrics and Discover units: `steps → steps`, `active_minutes → minutes`, `distance → km`, `workout → minutes`, `sleep → minutes`, `hydration_liters → liters`. Incoming `count`, `min`, `mins` aliases normalize to Discover units. Existing health storage units remain unchanged. Hydration is manual-only and does not add a new `/health/sync` metric. Manual checks are self-attestation, not sensor verification. `health_connect_workout` checks workout interval minutes and supports only workout/active_minutes tasks.

### Create club

```json
{
  "name": "Delhi Morning Walkers",
  "description": "Daily walking accountability",
  "category": "city",
  "city": "Delhi",
  "goalTag": "walking",
  "imageUrl": "https://example.com/walkers.png",
  "isFeatured": true,
  "maxMembers": 500,
  "isActive": true,
  "status": "ACTIVE"
}
```

Categories: `city` (city required), `goal`. Status: `ACTIVE`, `SUSPENDED`. Capacity is 1–100,000 and cannot be reduced below current membership. Joins, leaves and capacity changes serialize through the club document. Repeating a join does not increment count or create another join analytics event.

### Complete a day or habit

```json
{
  "activityDate": "YYYY-MM-DD",
  "source": "health_connect",
  "observedValue": 6000,
  "unit": "steps",
  "healthRecordIds": ["SYNCED_RECORD_ID"],
  "idempotencyKey": "mobile-generated-retry-key"
}
```

Use today's IST date, on/after account registration. Sync records through `/health/sync` first. Backend ignores `observedValue` as evidence and totals this user's live, nondeleted Health Connect records for the task metric/date. Optional nonempty `healthRecordIds` constrain the evidence and every supplied record must match. Cross-user, wrong metric/date or deleted IDs are rejected. A workout verification uses synced interval duration. No health evidence is required for a `manual_check` task; `source: "manual_check"` is accepted.

Wallet credits use the existing `type: "BONUS"` and `referenceType: "DISCOVER_PROGRAM" | "DISCOVER_HABIT"`, visible through `/wallet` and `/activity/transactions`. The server derives ledger idempotency keys from user/entity/day, so changing a client key cannot mint another award. Successful retries return `duplicate: true`, `coinsCredited: 0`, and current wallet balance. These bonuses are separate from the existing midnight activity settlement.

Defaults: **200 Discover bonus coins per user per IST day**, **100,000 globally per IST day**. Set either cap to 0 to block positive awards at that scope. Completion, enrollment progression, budget reservation and wallet credit commit together in one MongoDB transaction. Hitting a cap returns 409 and leaves the task uncompleted; it can be retried after a cap increase. MongoDB Atlas/replica set is required as with existing wallet settlement. Completions below a new cap are not reversed. Zero-coin tasks can still complete.

MongoDB creates the `discover_*` collections/indexes during normal backend startup. Existing database cleanup includes Discover collections; no data is seeded or erased by deployment. Run `npm test` for API coverage. To run transaction/rollback integration tests, set `DISCOVER_TEST_MONGO_URI` to an explicitly designated test replica set. The test allocates and removes its own random `discover_test_*` database, independently of the URI's database path.


### Discover admin panel and starter catalog — 1 December 2026

Full administrators now have a **Discover Management** sidebar section with:

- `/admin/discover/programs`: create/edit programs, build daily tasks, publish/unpublish and archive; review enrollment/completion/coins.
- `/admin/discover/habits`: create/edit habits, verification, units, rewards, goal tags and active visibility; review completions today.
- `/admin/discover/clubs`: create/edit clubs, capacity, city/goal, active/suspended status, feature toggle and archive.
- `/admin/discover/analytics`: KPI cards and editable daily user/global Discover coin caps.

These are frontend routes. JSON API requests use the existing `/api/v1` prefix.

The **Add starter catalog** button calls `POST /admin/discover/starter-content` with `{}` after confirmation. It creates missing content with stable IDs: 3 published programs, 3 active habits and 2 public clubs. Existing starter entries, including edited or archived ones, are preserved. It does not create users, activity, memberships or wallet credits. Response:

```json
{
  "success": true,
  "message": "Discover starter content ready",
  "data": {
    "created": { "programs": 3, "habits": 3, "clubs": 2 },
    "skipped": { "programs": 0, "habits": 0, "clubs": 0 }
  }
}
```

On repeated calls `created` is zero and existing entries are counted in `skipped`. Full admin access and the admin write limiter apply. CLI alternative from `backend`: `npm run db:seed:discover` previews; `npm run db:seed:discover -- --execute` creates missing content in the configured database. Production additionally requires `--allow-production`.

A mobile home request without city/goal filters shows published/active catalog entries. Explicit city and goal filters can produce smaller or empty sections. Admin-created drafts remain absent until published. Deploy **both** backend and frontend changes to use the screens and starter endpoint on the hosted app.

## Community milestone posts — 1 December 2026

These endpoints require an existing OTP-verified bearer token. Feed posts are persisted in `communityfeedposts` independently of group chat; `/community/groups/:id/messages` remains the chat API. Existing chat messages are not converted to public posts.

| Method | Route | Description |
| --- | --- | --- |
| POST | `/community/feed` | Publish a public post by default; `visibility: group` requires a group |
| GET | `/community/feed?page=1&limit=50` | Public posts only, newest first |
| POST | `/community/groups/:id/feed` | Publish to this group; defaults to `visibility: group` |
| GET | `/community/groups/:id/feed?page=1&limit=50` | Member-only group feed, including public posts associated with that group |
| GET / POST | `/community/groups/:id/posts` | Alias for the group feed endpoints |
| GET | `/community/feed?groupId=:id` | Member-only group feed using a query selector |

Create request:

```json
{
  "message": "Reached my daily step goal!",
  "emoji": "🎉",
  "groupId": "<groupId>",
  "visibility": "public",
  "activity": { "type": "steps", "value": 10000, "unit": "steps" },
  "media": [{ "type": "image", "url": "https://example.com/milestone.jpg" }]
}
```

Only `message` is required (trimmed, 1–1,000 characters). Emoji is optional, at most 16 Unicode code points. Supplied `groupId` must exist and the author must be a current member, even for public posts. For group-scoped routes the URL controls group association; a conflicting body groupId is rejected. Private groups only allow `visibility: group`. Group posts never appear in the global public feed. Group archive hides associated posts from global feed; leaving a group revokes access to its feed.

Optional activity supports `steps` → `steps`, `workout` → `mins`, `distance` → `km`, `calories` → `kcal`, with a positive numeric value up to 100,000,000. Steps must be integers. `count`, `min`, `minutes` aliases normalize appropriately. These are user-shared snapshots; they do not verify activity or award wallet points.

Media accepts at most 3 images. JPEG, PNG and WebP base64 data URIs must have valid encoding, matching file signatures and at most 1.5 MiB decoded data per image (4.5 MiB total). Data URIs upload through the existing Cloudinary configuration and persist only the returned HTTPS URL. Upload failure does not save a partial post; Cloudinary errors can return 502/503. HTTPS URLs are accepted without credentials and up to 2,048 characters; explicit unsupported extensions such as SVG/video are rejected. Remote URL contents are not downloaded or MIME-inspected by this API. The overall JSON limit is 7 MiB.

Create returns **201**:

```json
{
  "success": true,
  "message": "Feed post created",
  "data": {
    "post": {
      "id": "<postId>",
      "userId": "<userId>",
      "authorName": "Kamlesh Gurjar",
      "initials": "KG",
      "color": "#4F46E5",
      "groupId": "<groupId>",
      "message": "Reached my daily step goal!",
      "emoji": "🎉",
      "visibility": "public",
      "activity": { "type": "steps", "value": 10000, "unit": "steps" },
      "media": [{ "type": "image", "url": "https://example.com/milestone.jpg" }],
      "createdAt": "2026-12-01T05:40:00.000Z"
    }
  }
}
```

The author name/initials/color are derived on the server. Responses also include legacy Android aliases `name`, `time`, `group`, `kudos: 0`, `comments: 0`. No kudos/comment actions are introduced by this change. List response data is `{ posts: [...], pagination: { page, limit, hasMore, nextPage } }`; default limit is 50, maximum 100. Sorting uses `createdAt` descending with ID descending for ties. Optional fields return `groupId: null`, `activity: null`, `media: []`, `emoji: ""` when absent. List messages are `Community feed fetched` and `Group feed fetched`.

Errors: 400 `VALIDATION_ERROR` for invalid message, activity, visibility, media, malformed/oversized JSON or pagination; 401 `UNAUTHENTICATED`; 403 `FORBIDDEN` for missing group membership; 404 `NOT_FOUND` for missing/archived groups; 429 for the dedicated feed posting limiter (10 posts per user per minute outside dev mode). Successful post creation is followed by a list refresh; POST retries can create another post because this API does not accept an idempotency key.
