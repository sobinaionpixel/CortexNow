ALTER TABLE subscription_plans
  ADD default_payment_schedule JSON NULL AFTER due_days;
