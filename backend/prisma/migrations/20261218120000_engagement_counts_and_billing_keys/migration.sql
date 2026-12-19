ALTER TABLE subscription_count_changes
  MODIFY subscription_id CHAR(36) NULL,
  ADD engagement_id CHAR(36) NULL,
  ADD INDEX subscription_count_changes_engagement_id_created_at_idx (engagement_id, created_at),
  ADD CONSTRAINT subscription_count_changes_engagement_id_fkey
    FOREIGN KEY (engagement_id) REFERENCES product_engagements(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE proforma_invoices
  ADD billing_key VARCHAR(90) NULL,
  ADD UNIQUE INDEX proforma_invoices_billing_key_key (billing_key);
