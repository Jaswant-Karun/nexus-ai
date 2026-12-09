# Authentication, RBAC & Token Lifecycle

## Public Web Auth Endpoints (`apps/web/app/api/auth/*`)

| Endpoint | Method | Purpose | Notes |
| :--- | :--- | :--- | :--- |
| `/api/auth/register` | `POST` | Register organization & `ADMIN` user | bcrypt (12 rounds), blocks joining existing orgs (`409`), sends verification email if mail configured |
| `/api/auth/login` | `POST` | Authenticate with email/password | Rate-limited, 5-failure 15m lockout, sets `HttpOnly` `nexus_token` (15m) & `nexus_refresh` (30d), triggers OTP challenge if `twoFactorEnabled` |
| `/api/auth/refresh` | `POST` | Rotate refresh token (`UserSession`) | Accepts `refreshToken` body or `nexus_refresh` cookie |
| `/api/auth/logout` | `POST` | Revoke session (`allSessions?: boolean`) | Clears auth cookies and records `LOGOUT` audit event |
| `/api/auth/me` | `GET` | Validate current JWT/API token/session | Supports auto-refresh via `nexus_refresh` cookie |
| `/api/auth/forgot-password` | `POST` | Send single-use 15m reset link | Fail-closed (`503`) if email transport not configured |
| `/api/auth/reset-password` | `POST` | Redeem reset token & rotate password | Revokes all active `UserSession` records |
| `/api/auth/verify-email` | `GET`/`POST` | Verify email token or resend (`action: "resend"`) | Returns `503` on resend if mail transport not configured |
| `/api/auth/otp/request` | `POST` | Send 6-digit 2FA OTP (10m expiry) | Accepts 2FA `challengeToken` or active session |
| `/api/auth/otp/verify` | `POST` | Verify OTP (max 5 attempts) | Completes login challenge or enables `twoFactorEnabled` |

## Authenticated Authorization & API Tokens

- **Token Management (`/api/tokens`):**
  - `GET`: List non-revoked tokens in org (never returns secret).
  - `POST`: Create `nx_live_*` token stored as SHA-256 `tokenHash` with `scopes` and `expiresAt`. Secret returned once.
  - `DELETE ?id=...`: Revokes token immediately (`revokedAt`).
- **Organization Invitations (`/api/org/invitations` & `/accept`):**
  - `GET`/`POST`/`DELETE` restricted to `ADMIN`/`SYSTEM`.
- **Admin & Training Protection:**
  - `/api/admin/*`, `/api/nexus-agent/test`: Restricted to `ADMIN`/`SYSTEM`.
  - `/api/nexus-agent/export-training-data`: Restricted to `ADMIN`/`SYSTEM` or API token with `training:export` scope.
