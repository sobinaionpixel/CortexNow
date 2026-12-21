ALTER TABLE proforma_items
  ADD engagement_id CHAR(36) NULL,
  ADD billing_key VARCHAR(90) NULL,
  ADD tax_rate DECIMAL(5,2) NULL,
  ADD sac_code VARCHAR(10) NULL,
  ADD UNIQUE INDEX proforma_items_billing_key_key (billing_key),
  ADD CONSTRAINT proforma_items_engagement_id_fkey
    FOREIGN KEY (engagement_id) REFERENCES product_engagements(id) ON DELETE RESTRICT ON UPDATE CASCADE;
