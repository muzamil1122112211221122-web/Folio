# Folio Firestore Security Specification

## 1. Data Invariants
1. **Handle Ownership & Uniqueness**: Every `/handles/{handle}` document ID must match `^[a-z0-9_]{3,24}$`, contain zero PII (no email), and belong to `request.auth.uid` on creation/update.
2. **PII Isolation**: `/users/{userId}` stores the verified user email and is strictly readable/writable only by `request.auth.uid == userId`. Listing `/users` is denied.
3. **Bookmark Ownership**: `/users/{userId}/savedArticles/{articleId}` is strictly bound to `request.auth.uid == userId` for all reads and writes.
4. **1:1 Chat Membership & Deterministic ID**: `/chats/{chatId}` has `chatId == uidA + "_" + uidB` where `uidA < uidB` and `participantUids == [uidA, uidB]`. Only `uidA` or `uidB` can read, create, or update the thread.
5. **Chat Message Master Gate & Atomicity**: Creating a message at `/chats/{chatId}/messages/{messageId}` requires verified participant membership on `/chats/{chatId}` (checked via `getAfter` so initial thread creation + first message commit atomically), exact `senderUid == request.auth.uid`, and immutable `createdAt == request.time`.

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read on `/users/{uid}`**: `request.auth == null` -> Denied.
2. **Cross-user PII read on `/users/{otherUid}`**: `request.auth.uid != otherUid` -> Denied.
3. **Shadow field injection on `/handles/{handle}`**: payload adds `isAdmin: true` -> Denied by `keys().hasOnly(...)`.
4. **Invalid handle format on `/handles/{handle}`**: handle contains uppercase/spaces (`"Bad Handle!"`) -> Denied by regex `^[a-z0-9_]{3,24}$`.
5. **Handle hijacking**: creating `/handles/taken` with `uid != request.auth.uid` -> Denied by identity check.
6. **Spoofed timestamp on `/users/{uid}/savedArticles/{id}`**: `savedAt` set to past client Date instead of `request.time` -> Denied.
7. **Unverified email write**: `request.auth.token.email_verified == false` creating a handle or message -> Denied.
8. **Cross-user bookmark write**: `request.auth.uid` attempts to write `/users/{otherUid}/savedArticles/{id}` -> Denied.
9. **Unauthorized chat list without membership**: querying `/chats` without matching `request.auth.uid in resource.data.participantUids` -> Denied.
10. **Chat spoofing**: creating `/chats/{chatId}` where `request.auth.uid` is neither `uidA` nor `uidB` -> Denied.
11. **Message impersonation**: creating `/chats/{chatId}/messages/{msgId}` with `senderUid != request.auth.uid` -> Denied.
12. **Resource exhaustion / oversized payload**: sending a chat message with `text.size() > 2000` or `articleId.size() > 128` -> Denied.
