# Financial domain rules

This document records the calculation and integrity rules enforced by the financial domain.

## Money and rounding

- USD is represented in integer cents for arithmetic; KHR is represented in whole riel.
- A document line is calculated as quantity × unit price, then rounded once to the currency's smallest unit. The displayed line amount and subtotal use that same rounded value.
- Subtotal is the sum of rounded line amounts. Percentage discounts are constrained to 0–100 and rounded once, half-up, in minor units. Total is subtotal less discount and cannot be negative.
- Invalid, negative, or non-finite line quantities/prices are rejected by the document calculation layer; they are not silently converted to zero.
- Cross-currency payment allocation uses the payment's recorded historical exchange rate and rounds the converted allocation to the invoice currency's minor unit.
- Paid USD display and expense/category roll-ups are accumulated in integer USD cents to avoid binary floating-point drift.
- The current document model has no VAT/tax field. No tax is silently added. Tax/VAT support must be introduced as an explicit document field and calculation rule before it is shown as payable.

## Payment and invoice rules

- Payments may only reference an existing document whose kind is Invoice.
- A newly recorded payment must have a unique, non-empty ID and a finite amount greater than zero.
- The converted payment allocation must be positive and must not exceed the invoice's outstanding balance at the currency's minor-unit precision. Overpayments are rejected; no implicit credit balance is created.
- Payment edits are evaluated after excluding the existing payment allocation, then checked against the remaining invoice balance.
- Payment totals are derived from payment records. Invoice status remains derived: Draft before sending with no payment; Paid when the full positive total is settled; Overdue when unpaid/partially paid past due; Partial when some amount is paid; otherwise Sent.
- A payment creates/updates one linked Studio Income record. Deletion/restoration must keep the mirror synchronized and financial aggregators must exclude linked mirrors to prevent double counting.
- Quotations, agreements, and delivery notes are not payment requests. Quotation response is Pending/Accepted/Declined; accepted quotations may be converted to a fresh, unsent invoice without copying payments or paid status.

## Expenses and roll-ups

- Expense currency and historical FX snapshot are retained per record. USD roll-ups convert each record using its stored USD snapshot (or its recorded rate fallback), round each converted record to cents, then sum integer cents.
- Studio and Personal expenses remain separate. Project-linked expenses contribute to project cost totals; unlinked expenses remain account-level operating costs.
- Category totals use the record category, with blank legacy categories grouped as Other.
- Expense records with negative amounts or invalid currency/FX values must not enter the financial ledger. Orphaned project references must be rejected at the write boundary.

## Edge cases verified/tightened in this phase

- Fractional quantities and unit prices that produce half-cent values.
- Multiple rounded line items versus rounding only the aggregate.
- 0%, 100%, and out-of-range discounts.
- USD↔KHR payment allocation using historical FX.
- Zero/negative/non-finite payment values.
- Duplicate payment IDs / duplicate allocation IDs.
- Exact-balance settlement versus one-minor-unit overpayment.
- Partial payment, full payment, and overdue balance derivation.
- Payment edit validation after removing the original allocation.
- Linked Studio Income mirror synchronization and double-count protection.

## Remaining model limitations

- VAT/tax is not currently represented in the commercial document schema, so tax calculations cannot be verified as an existing feature.
- Expenses are stored as major-unit compatibility records with a historical USD snapshot; database transaction rows are minor-unit based. New expense write boundaries should validate and stamp snapshots before persistence.
- Legacy imported data may contain blank optional project IDs or categories. Validation must distinguish a genuinely absent optional relationship from a non-empty dangling ID; do not silently rewrite historical financial records.


## Phase 2 — Expense and workflow integrity

- All current expense creation/edit entry points (Studio, Personal, Dashboard, legacy Finance, Quick Add, AI-confirmed Quick Add, receipt scan/manual save, and recurring expense posting) route through `saveExpense`.
- Expense writes require a non-empty ID, positive finite amount, USD or KHR currency, a valid calendar date, a positive finite supplied FX rate, and a category valid for the selected account.
- USD expense amounts are normalized to cents; KHR expense amounts are normalized to whole riel. Values that round down to zero or whose minor-unit representation exceeds JavaScript's safe integer range are rejected.
- Expense project links are optional. A non-empty project ID must resolve to an existing project and is allowed only for Studio expenses. Personal expenses cannot be attached to Studio projects.
- Editing an existing expense replaces the same ID rather than creating a second row. Historical FX is preserved when currency and amount are unchanged; changing the amount/currency refreshes the snapshot unless a new valid rate is supplied.
- Legacy import remains a separate compatibility path: it normalizes invalid amounts to zero and stamps missing FX instead of deleting historical rows. It does not silently reassign legacy project references or categories. New writes are held to the strict rules above.
- Invoice Paid status and remaining balances are now compared/subtracted in integer minor units. Cross-currency payment recording and editing convert integer minor units directly using the payment's FX snapshot.
- Document and payment FX snapshots must be finite and positive at write time; invalid supplied rates are rejected rather than silently replaced with the current rate.
- A quotation cannot be accepted or declined until sent. Once accepted or declined, its response is terminal and cannot be reversed through document editing. A sent document cannot be reverted to Draft, and document kind cannot be changed in place; use the document conversion flow to create a linked new document.
- Accepted quotations remain distinct from invoices and do not create a receivable until converted to an Invoice. Agreement and Delivery Note records remain non-payment documents.

## Phase 2 regression cases added

- USD cent and KHR whole-riel normalization, including FX snapshot stamping.
- Reject zero, negative, non-finite, invalid-currency, invalid-date, invalid-FX, invalid-category, and out-of-range expense inputs.
- Reject dangling project references and Personal-to-Studio project links.
- Preserve historical FX on unchanged expense edits and prevent duplicate IDs on update.
- Exact minor-unit Partial/Paid boundary.
- Reject acceptance/decline on unsent quotations, reverse terminal quotation responses, sent-to-draft rollback, and in-place document-kind changes.


## Phase 3 — Read-only reconciliation

- `reconcileFinancialLedger(db)` audits the canonical ledger snapshot and returns structured issues, severity counts, and record totals. It is read-only: it never edits, deletes, or silently repairs historical records.
- The audit checks duplicate IDs within each record type, duplicate commercial document numbers, missing client/project/invoice references, payments attached to non-invoice documents, invalid payment/income/expense dates or money snapshots, and invoice overpayments.
- Every invoice payment must have exactly one linked Studio Income mirror. The audit detects missing, duplicate, orphaned, and mismatched mirrors using the explicit `linkedPaymentId` field or the legacy `sinc-pay-<paymentId>` ID convention.
- Project links on documents, Studio Income, and Studio expenses are checked against the current project collection. Personal expenses cannot be attributed to Studio projects.
- Receivables are reported in integer USD minor units and derived from sent invoices only; quotations and unsent invoices are excluded.
- Warnings (such as a historical missing client or reused document number) are distinguished from integrity errors. The report does not assume that every legacy warning can safely be repaired automatically.
- Payment-to-income mirror comparison also verifies the project attribution and historical exchange-rate snapshot, in addition to invoice, date, currency, and amount. A mismatch is reported for manual review; the audit never rewrites either record.
- The Supabase push proxy rejects a snapshot whose embedded `schemaVersion` conflicts with the sync envelope version before making an upstream database request. Legacy callers that omit the embedded version remain compatible; the canonical repository snapshot continues to be versioned by the existing migration/adapter contract.

### Supabase persistence boundary

- The app's current cloud-sync write path persists the canonical `rv_ledger_snapshots.snapshot` JSON document. The relational `rv_documents`, `rv_payments`, and `rv_transactions` tables in the initial migration are not the write boundary used by this snapshot adapter.
- Therefore this phase does not add foreign keys or triggers to those shadow/relational tables: doing so would not protect the actual snapshot write path and could create a false sense of database enforcement.
- Database-level financial constraints require a deliberate migration from snapshot persistence to normalized transactional writes (or a validated RPC that atomically validates and stores the full snapshot). No live Supabase data is modified by this audit.


## Phase 4 — Project profitability reconciliation

- `calculateProjectProfitability(db)` is a read-only project roll-up. It reports quoted value, sent-invoice value, cash received from payment records, outstanding receivables, Studio expenses attributed to the project, invoiced contribution, and cash contribution.
- Accepted quotations converted to invoices (identified through an invoice's `sourceId`) are excluded from accepted-quotation totals to avoid double-counting the same scope. If no accepted quotation remains, the legacy `Project.quote` field is treated as a USD estimate; this is a compatibility assumption, not a currency-tagged quote record.
- Only sent invoices contribute to invoiced revenue. Payment records are the sole source for received cash; linked Studio Income mirrors are not added, so the same payment cannot be counted twice.
- Only Studio expenses with an explicit project ID are assigned to project costs. Personal expenses and unlinked Studio operating expenses are excluded from project margin and reported separately as unattributed costs.
- All values are shown as integer USD cents after conversion using each record's stored FX/USD snapshot where available. Project contribution is invoiced revenue less attributed costs; cash contribution is collected payments less attributed costs. These are management roll-ups, not audited accounting statements.
- The helper and panel do not mutate records or write to Supabase. Invalid or inconsistent source records should be reviewed through the Financial Reconciliation audit before relying on the roll-up.


## Phase 5 — Expense attribution review

- Unlinked Studio expenses remain general overhead unless a person explicitly assigns them to a project.
- The attribution review identifies unlinked Studio expenses and orphaned project references. It suggests a project only when the expense description/vendor contains an unambiguous exact project code or project name; it never assigns projects automatically.
- Suggested matches are review hints, not proof that a cost belongs to a project. Open the expense editor to confirm or choose a different project, or leave it as General Studio Overhead.
- An expense linked to a deleted/missing project is shown as an orphan. The editor exposes the unavailable existing link so the user can explicitly replace it or clear it.
- Personal expenses are excluded. No historical records are changed by opening the review panel.
