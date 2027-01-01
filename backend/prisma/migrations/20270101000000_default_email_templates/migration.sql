-- Starting wording for the invoice, reminder and receipt emails. Data only.
-- Each row is added only if no template with that code exists, so wording that
-- was already saved or edited is left exactly as it is.

INSERT INTO `email_templates` (`id`, `code`, `name`, `description`, `type`, `subject`, `body`, `variables`, `is_active`, `updated_at`)
SELECT UUID(), 'INVOICE_ISSUED', 'Invoice issued', 'Sent with the invoice PDF when an invoice is emailed to the customer.', 'INVOICE',
  'Proforma Invoice {{invoiceNumber}} from {{companyName}}',
  'Dear {{contactName}},

Greetings from {{companyName}}.

We hope you are doing well.

Please find attached the Proforma Invoice for the services/subscription provided by us.

You can conveniently complete your payment using the secure payment link below, where you will find the available payment options, including UPI and bank transfer.

Payment Link: {{payNowUrl}}

For easy identification of your payment, we kindly request you to mention the Proforma Invoice number as the payment reference.
---
If you have any questions or need assistance with the payment process, we would be happy to help. Please feel free to reach out to us.

Thank you for choosing {{companyName}}. We truly value your association and look forward to serving you.

Warm regards,

{{companyName}}
Email: {{companyEmail}}
Phone: {{companyPhone}}',
  JSON_ARRAY('contactName', 'customerName', 'invoiceNumber', 'billingPeriod', 'totalDue', 'dueDate', 'payNowUrl', 'companyName', 'companyEmail', 'companyPhone'),
  true, CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `email_templates` WHERE `code` = 'INVOICE_ISSUED');

INSERT INTO `email_templates` (`id`, `code`, `name`, `description`, `type`, `subject`, `body`, `variables`, `is_active`, `updated_at`)
SELECT UUID(), 'PAYMENT_REMINDER', 'Payment reminder', 'Sent when a reminder is sent for an invoice with a balance due, by hand or for overdue invoices.', 'REMINDER',
  'Payment reminder: Proforma Invoice {{invoiceNumber}}',
  'Dear {{contactName}},

Greetings from {{companyName}}.

We hope you are doing well.

This is a gentle reminder regarding the payment pending against the Proforma Invoice shared earlier.

Whenever convenient, we kindly request you to complete the payment using the secure payment link below.

Payment Link: {{payNowUrl}}

You can use this link to access the available payment options, including UPI and bank transfer.
---
If you have already made the payment, please accept our thanks and kindly disregard this reminder. If your payment is awaiting verification, you may submit the transaction reference through the payment page.

In case you need any assistance or have any questions, please feel free to get in touch with us. We will be glad to help.

Thank you for your attention and continued association with us. We sincerely appreciate your cooperation.

Warm regards,

{{companyName}}
Email: {{companyEmail}}
Phone: {{companyPhone}}',
  JSON_ARRAY('contactName', 'customerName', 'invoiceNumber', 'balanceDue', 'dueDate', 'payNowUrl', 'companyName', 'companyEmail', 'companyPhone'),
  true, CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `email_templates` WHERE `code` = 'PAYMENT_REMINDER');

INSERT INTO `email_templates` (`id`, `code`, `name`, `description`, `type`, `subject`, `body`, `variables`, `is_active`, `updated_at`)
SELECT UUID(), 'PAYMENT_RECEIPT', 'Payment receipt', 'Sent with the receipt PDF once a payment is received and verified.', 'RECEIPT',
  'Payment Receipt {{receiptNumber}} from {{companyName}}',
  'Dear {{contactName}},

Greetings from {{companyName}}.

We are happy to confirm that your payment has been successfully received and verified.

Please find attached your Payment Receipt for your records.
---
Thank you for making the payment. We truly appreciate your trust in our services and are grateful for the opportunity to work with you.

If you have any questions regarding the receipt or need any further assistance, please feel free to contact us. We will be happy to assist you.

Thank you once again for being associated with {{companyName}}. We look forward to continuing our relationship.

Warm regards,

{{companyName}}
Email: {{companyEmail}}
Phone: {{companyPhone}}',
  JSON_ARRAY('contactName', 'customerName', 'receiptNumber', 'invoiceNumber', 'amountReceived', 'companyName', 'companyEmail', 'companyPhone'),
  true, CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `email_templates` WHERE `code` = 'PAYMENT_RECEIPT');
