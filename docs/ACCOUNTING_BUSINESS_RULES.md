# Accounting Business Rules

- Debits and credits use integer minor currency units.
- Every posted entry requires at least two lines and equal total debits and credits.
- A journal line may contain one positive side only; negative and zero lines are invalid.
- Only active posting leaf accounts may receive direct entries.
- Draft entries may be edited or deleted; posted entries are immutable.
- Corrections use reversal entries.
- Only posted lines enter ledgers and reports.
- Posting is atomic and prohibited in locked or closed periods.
- Customer and supplier postings require the assigned control account relationship.
- Posted journal history is retained and is never replaced by editable balances.
