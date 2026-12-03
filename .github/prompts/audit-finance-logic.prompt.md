---
mode: ask
description: Audit quotation, invoice, payment, and expense logic for bugs and edge cases
---

Review all files in this repository related to quotations, invoices, payments, and expenses. Check for:

1. Floating-point rounding errors in subtotals, discounts, taxes, and remaining balances.
2. Status transition bugs (e.g., draft -> sent -> partially paid -> paid -> overdue).
3. Missing validation (negative amounts, overpayments, duplicate invoice numbers).
4. Client-side vs. database calculation mismatches.

List every issue by file path and line number, ranked by severity, with exact code fixes.
