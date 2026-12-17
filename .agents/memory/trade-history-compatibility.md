---
name: Trade history compatibility
description: Why legacy trades cannot be reconstructed as timestamped completion receipts.
---

Do not invent completion timestamps or reconstruct overwritten trades when extending trade history.

**Why:** Before private history existed, the game retained only the latest trade record and its invitation creation time, not a completion timestamp or an archive. The invitation time is not proof of when a transfer completed.

**How to apply:** Keep new completion receipts anchored to the successful transfer transaction. Any future legacy import needs a trustworthy completion source; otherwise explain that historical records were not retained rather than presenting fabricated receipts.
