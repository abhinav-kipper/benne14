// The SQL files in supabase/migrations, in order. They are pasted into the Supabase SQL editor by
// hand; from 0004 on each one records itself in the schema_migrations table, and /api/health lists
// any that haven't been run. A unit test keeps this list in step with the folder.
export const MIGRATIONS = [
  '0001_orders',
  '0002_plain_tokens',
  '0003_owner_dashboard',
  '0004_menu_edit_and_migration_log',
  '0005_discount_codes_and_phone',
  '0006_order_integrity',
  '0007_gateway_payments',
  '0008_given_ticks',
  '0009_owner_dishes',
  '0010_owner_sections',
  '0011_owner_extras',
  '0012_system_watch',
  '0013_owner_alerts',
  '0014_tech_page',
  '0015_invoice_numbers',
  '0016_cash_switch',
  '0017_shop_screens',
  '0018_card_switch',
  '0019_stamp_card',
  '0020_open_offer',
  '0021_money',
  '0022_money_items',
  '0023_test_run',
  '0024_whatsapp',
];
