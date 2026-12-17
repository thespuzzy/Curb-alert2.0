---
name: Non-mergeable player saves
description: Why conflicting gameplay snapshots require reload rather than automatic retry or field merging.
---

Never automatically attach a newer revision to a rejected gameplay snapshot.
The first accepted write wins; a conflicting tab must reload the committed save.

**Why:** Gameplay runs locally and includes spending, removal, death penalties
and garage transfers. Max-per-field merging or automatic rebasing could duplicate
assets or restore spent money. Protecting committed progress takes priority over
retaining uncommitted changes from a competing tab.

**How to apply:** Keep syncs, property actions and unload writes on the same
revision policy. Do not implement conflict retries that replace the revision
without obtaining a fresh authoritative snapshot and explicit reconciliation.

For asynchronous two-player transfers, load a fresh session after completion
rather than patching the recipient's live engine and accepting the new revision.

**Why:** The peer can commit while a local response is lost or another tab is
running. Even an accurate inventory patch cannot reconcile pending input
journals or transient gameplay runtime safely.

**How to apply:** Keep trade checkpoints isolated from ordinary saves; after
completion stop the pre-transfer writer and require an authoritative reload.
Already-loaded completion receipts must not force another reload.
