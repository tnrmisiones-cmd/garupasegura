# Security Specification — Garupá Segura

## 1. Data Invariants
1. **Anonimato vecinal absoluto**: Ninguna colección (`reports_exact`, `reports_public`, `report_status`, `panic_alerts`, `heatmap_aggregates`, `gender_rollups`) almacena `reporterUid`, nombre, correo, teléfono, DNI o dirección IP.
2. **Aislamiento de reportes exactos y acoso**: `reports_exact` solo es legible por roles verificados (`moderador`, `seguridad`, `municipio`, `admin`). `reports_public` prohíbe explícitamente la categoría `'acoso'`.
3. **Moderación obligatoria**: Todo reporte público en `reports_public` requiere `verifiedByModerator == true` y solo puede ser creado/actualizado por `moderador` o `admin`.
4. **Roles privados verificados**: Ningún usuario puede auto-asignarse un rol en `/roles/{uid}`; solo `admin` (o el administrador inicial `t.n.r.misiones@gmail.com` con `email_verified == true`) puede escribir en `/roles/{uid}`.
5. **PII y Comercio aislado**: `commerce_requests` contiene el correo del solicitante y solo es legible por el propio `applicantUid` o personal autorizado (`admin`, `municipio`, `moderador`).
6. **Integridad temporal**: `createdAt` y `updatedAt` se validan con `request.time`; campos inmutables (`createdAt`, `trackingCode`, `creatorUid`, `applicantUid`) no pueden mutarse tras creación.
7. **Límites volumétricos**: Todo string y array tiene límite explícito `.size()`; `photoDataUrl` está acotado a `350000` bytes.
8. **Consulta puntual sin scraping**: `report_status/{trackingCode}` y `accompany_sessions/{sessionId}` permiten `get` por ID exacto y prohíben `list`.

## 2. The "Dirty Dozen" Payloads (Blocked with PERMISSION_DENIED)
1. **Shadow Field Injection on `reports_exact`**: `{ ...validReport, isVerified: true, reporterIp: "1.2.3.4" }` -> Blocked by `keys().hasOnly(...)`.
2. **Self-Assigned Admin Role**: `roles/{myUid}` create/update `{ role: "admin" }` by non-admin -> Blocked by `isAdmin()`.
3. **Email Spoofing Admin Bypass**: Token with `email: "t.n.r.misiones@gmail.com"` and `email_verified: false` -> Blocked by `request.auth.token.email_verified == true`.
4. **Public Harassment Leak**: `reports_public/{id}` create with `category: "acoso"` -> Blocked by `data.category in ['robo', 'alumbrado', 'zona_insegura', 'otro']`.
5. **Unverified Public Report**: `reports_public/{id}` create by anonymous neighbor -> Blocked by `isModerator() || isAdmin()`.
6. **Exact Report Read by Visitor/Foro**: `reports_exact/{id}` `get` or `list` by unauthenticated or `foro` role -> Blocked by `isStaffExactReader()`.
7. **Panic Alert Enumeration by Public**: `panic_alerts` `list` by anonymous user -> Blocked by `isSecurity() || isModerator() || isAdmin()`.
8. **Panic Alert Cancel Token Spoof**: `panic_alerts/{id}` update `status: 'cancelada'` with mismatched `cancelTokenHash` -> Blocked.
9. **Commerce Request Hijack**: `commerce_requests/{id}` `get` by another user (`applicantUid != request.auth.uid`) -> Blocked.
10. **Accompany Session Scraping**: `accompany_sessions` `list` by any user -> Blocked (`allow list: if false`).
11. **Oversized ID Poisoning**: `reports_exact/AAAA...200chars` -> Blocked by `isValidId(reportId)`.
12. **Audit Log Tampering**: `audit_logs/{id}` `update` or `delete` even by admin -> Blocked (`allow update, delete: if false`).
