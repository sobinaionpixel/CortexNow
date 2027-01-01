/** GST invoice numbers are at most 16 characters, and that is the width of the column. */
export const MAX_INVOICE_NUMBER = 16;
/** Invoice numbers are PREFIX-YYYY-MM-NNNN: 13 characters follow the prefix. */
export const MAX_INVOICE_PREFIX = MAX_INVOICE_NUMBER - '-YYYY-MM-NNNN'.length;
/** Receipt numbers are PREFIX-YYYY-NNNN in a 40-character column. */
export const MAX_RECEIPT_PREFIX = 40 - '-YYYY-NNNN'.length;
