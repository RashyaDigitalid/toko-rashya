# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Product Integrity**: Only verified admins (`EndaPrometius@gmail.com` with `email_verified == true` or registered in `admins/{uid}`) may create, delete, or edit product prices, names, descriptions, or media. Guests may ONLY decrement `stock` (and matching `soldCount`) during checkout by a positive integer `1..50` without ever letting `stock < 0`.
2. **Order PII Isolation**: Customer name, phone, and shipping address in `orders/{orderId}` are strictly `isAdmin()`-only for `get`, `list`, `update`, and `delete`. Public buyers can `create` an order only if an atomic `orderStatuses/{orderId}` document (containing zero PII) is created in the same batch/transaction.
3. **Payment State Integrity**: Public order creation MUST start with `paymentStatus == 'pending'`, `orderStatus == 'new'`, `verificationSource == 'none'`, and server `request.time` timestamps. Guests cannot mark an order as `verified` or `completed`.
4. **Path & Field Bounds**: All document IDs are validated via `isValidId()`, all strings enforce `.size()` limits matching `firebase-blueprint.json`, and all `create`/`update` operations enforce exact key allowlists (`hasOnly`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated product creation (`products/p1` create without admin auth) -> `PERMISSION_DENIED`
2. Unverified-email admin spoof (`email == 'EndaPrometius@gmail.com'`, `email_verified == false`) -> `PERMISSION_DENIED`
3. Guest price tampering during checkout (`products/p1` update changing `price` along with `stock`) -> `PERMISSION_DENIED`
4. Guest stock inflation (`products/p1` update increasing `stock`) -> `PERMISSION_DENIED`
5. Guest negative stock (`products/p1` update setting `stock: -1`) -> `PERMISSION_DENIED`
6. Guest order creation with pre-verified payment (`orders/o1` create with `paymentStatus: 'verified'`) -> `PERMISSION_DENIED`
7. Guest order creation with ghost field (`orders/o1` create with extra `isPaid: true`) -> `PERMISSION_DENIED`
8. Guest reading another customer's PII (`orders/o1` get without admin auth) -> `PERMISSION_DENIED`
9. Guest listing all orders (`orders` list without admin auth) -> `PERMISSION_DENIED`
10. Guest listing `orderStatuses` (`orderStatuses` list query) -> `PERMISSION_DENIED`
11. Orphaned order creation without `orderStatuses/{orderId}` in batch -> `PERMISSION_DENIED`
12. Overlong ID poisoning (`products/` + 200-char ID) -> `PERMISSION_DENIED`
