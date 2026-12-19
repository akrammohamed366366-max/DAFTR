# Security Specification — دفتر التاجر (Merchant Ledger)

## 1. Data Invariants
1. Every shop document must have `ownerId == request.auth.uid` on creation, `members[ownerId] == "owner"`, and `createdAt == request.time`.
2. A user can read or write a shop or any of its subcollections (`products`, `customers`, `suppliers`, `transactions`) ONLY if `request.auth.uid in shop.members`.
3. Only a shop owner (`members[request.auth.uid] == "owner"`) can update shop metadata or the `members` map; `ownerId` and `createdAt` are immutable.
4. Transactions are append-only (`allow update, delete: if false`) to preserve accounting audit integrity.
5. Product prices, costs, quantities, customer/supplier balances, and transaction totals must be non-negative numbers.
6. All string lengths, array sizes (`items.size() <= 100`), and document IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars) are strictly bounded.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/shops/{shopId}/products/{id}`
2. Authenticated non-member read on `/shops/{shopId}`
3. Authenticated non-member `list` on `/shops/{shopId}/customers`
4. Shop creation with `ownerId` spoofed to another user's UID
5. Shop creation with shadow field `isVerified: true`
6. Shop update mutating immutable `ownerId` or `createdAt`
7. Shop update by `staff` member modifying `members` map
8. Product creation with `price: -50` or `quantity: -1`
9. Product creation with 5KB `name` string (Resource Poisoning)
10. Document ID injection with path/junk string > 128 chars
11. Transaction update or delete attempt after creation
12. Transaction creation with `items` exceeding 100 entries or missing `createdAt == request.time`
