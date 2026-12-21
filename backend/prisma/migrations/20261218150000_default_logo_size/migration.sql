UPDATE settings
SET value = JSON_SET(value, '$.logoWidth', 140),
    updated_at = NOW(3)
WHERE `key` = 'app_settings'
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(value, '$.logoWidth')), '') IN ('', '56');

UPDATE settings
SET value = JSON_SET(value, '$.logoHeight', 140),
    updated_at = NOW(3)
WHERE `key` = 'app_settings'
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(value, '$.logoHeight')), '') IN ('', '56');
