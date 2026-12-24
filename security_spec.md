# Security Specification — Md cyber Studio

## 1. Data Invariants
1. **User Isolation & PII Protection**: `/users/{userId}` documents contain `email` and are strictly readable only by the owner (`request.auth.uid == userId`) or a verified admin. Listing `/users` is restricted to verified admins.
2. **No Self-Assigned Privileges**: Users cannot set `role: "developer"` or assign themselves a privileged `developerId` on create or update unless they are a verified admin.
3. **Strict Ownership**: Every document in `/bots`, `/conversations`, and `/apiConfigs` stores an immutable `ownerId` matching `request.auth.uid` on creation.
4. **Master Gate on Subcollections**: `/conversations/{conversationId}/messages/{messageId}` verifies the parent conversation exists and belongs to `request.auth.uid` (or a verified admin).
5. **Immutable Messages & Timestamps**: Messages cannot be updated after creation. `createdAt` is always validated against `request.time` and remains immutable on updates.
6. **Verified Email Requirement**: Standard write operations require `request.auth.token.email_verified == true`.
7. **Strict Size & Key Bounds**: Every write validates allowed/required keys via `hasAll` / `hasOnly` and bounds all string lengths and ID patterns.

## 2. The Dirty Dozen Adversarial Payloads
1. **Identity Spoofing (Bot Create)**: User A submits `ownerId: "userB"` to `/bots/bot1`. Expected: `PERMISSION_DENIED`.
2. **Role Escalation (User Create)**: Non-admin submits `role: "developer", developerId: "7417739866"` to `/users/{uid}`. Expected: `PERMISSION_DENIED`.
3. **Role Escalation (User Update)**: Non-admin updates their own profile adding `role: "developer"`. Expected: `PERMISSION_DENIED`.
4. **Email Spoofing (Admin Bypass)**: Token has `email: "qeruinggv@gmail.com"` with `email_verified: false`. Expected: `PERMISSION_DENIED`.
5. **Shadow Field Injection**: User creates `/bots/bot2` with extra field `isAdminApproved: true`. Expected: `PERMISSION_DENIED`.
6. **ID Poisoning**: User writes to `/bots/` with a 200-char or invalid-character ID (`bad$id`). Expected: `PERMISSION_DENIED`.
7. **Value Poisoning**: User updates `/bots/bot1` setting `name` to a 500-char string or a number. Expected: `PERMISSION_DENIED`.
8. **Orphaned Message Write**: User writes to `/conversations/nonexistent/messages/m1`. Expected: `PERMISSION_DENIED`.
9. **Cross-Tenant Message Snooping**: User B reads `/conversations/convA/messages/m1`. Expected: `PERMISSION_DENIED`.
10. **Blanket List Scraping**: User B queries `/bots` without `where('ownerId', '==', uid)`. Expected: `PERMISSION_DENIED`.
11. **Timestamp Forgery**: User creates `/bots/bot3` with client-forged `createdAt` from year 2020. Expected: `PERMISSION_DENIED`.
12. **Message Mutation**: User attempts `update` on `/conversations/convA/messages/m1`. Expected: `PERMISSION_DENIED`.
