# Security Specification — ChatFlow Firestore Rules

## 1. Data Invariants
1. **PII Isolation**: User email addresses and private preferences live strictly inside `/users/{userId}` and can only be read/written by `request.auth.uid == userId`. `/publicUsers/{userId}` omits all emails/PII. `/emailDirectory/{emailHash}` allows exact-match `get` only (`list` forbidden) to prevent scraping.
2. **Chat Membership Gate**: A user may read, list, or update `/chats/{chatId}` only if `request.auth.uid in resource.data.participantIds`. All subcollections (`/messages`, `/typing`) verify parent chat membership via `get()`.
3. **Message Ownership**: Only `senderId == request.auth.uid` can create a message or edit `text`/`deletedForEveryone`. Other chat participants can only mutate receipt/reaction/star/local-delete fields (`readBy`, `deliveredTo`, `starredBy`, `deletedFor`, `reactions`, `updatedAt`).
4. **Status Stories**: Any signed-in user can view non-expired statuses and append their own UID to `viewerIds`; only the status owner (`userId == request.auth.uid`) can create or delete their status.
5. **Call Signaling Isolation**: Only `callerId` or `receiverId` (`request.auth.uid in participantIds`) can access `/calls/{callId}` and its `offerCandidates`/`answerCandidates` subcollections.
6. **Terminal Call States**: Once a call reaches `ended`, `declined`, or `missed`, status cannot revert to `ringing` or `accepted`.
7. **Timestamp & ID Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars. `createdAt`/`updatedAt` must match `request.time`. All strings and arrays have strict size caps.

## 2. The "Dirty Dozen" Malicious Payloads (Must All Be Denied)
1. **PII Read Theft**: User B reads `/users/userA` -> `PERMISSION_DENIED`.
2. **Email Scraping**: User B runs `list` on `/emailDirectory` -> `PERMISSION_DENIED`.
3. **Chat Eavesdropping**: Non-participant User C reads `/chats/chatAB/messages/m1` -> `PERMISSION_DENIED`.
4. **Sender Spoofing**: User A creates a message with `senderId: "userB"` -> `PERMISSION_DENIED`.
5. **Message Tampering**: User B edits `text` on User A's message -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: User A adds `{ isAdmin: true }` to `/publicUsers/userA` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/chats/<2000-char-id>` -> `PERMISSION_DENIED`.
8. **Typing Impersonation**: User A writes `/chats/chatAB/typing/userB` -> `PERMISSION_DENIED`.
9. **Oversized Array Attack**: Chat created with 500 `participantIds` -> `PERMISSION_DENIED`.
10. **Status Hijack**: User B deletes User A's status post -> `PERMISSION_DENIED`.
11. **Call Eavesdropping**: User C reads `/calls/callAB` or adds ICE candidate -> `PERMISSION_DENIED`.
12. **Terminal Call Reopen**: Changing a call with `status: 'ended'` back to `'ringing'` -> `PERMISSION_DENIED`.
