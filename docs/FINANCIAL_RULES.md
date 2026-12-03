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
