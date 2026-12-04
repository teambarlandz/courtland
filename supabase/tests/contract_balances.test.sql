-- contract_balances.test.sql — Phase 6: the contract_balances view matches a
-- hand-computed balance for a fixture with seven payments incl. a partial one
-- and a late-fee `penalty` row (docs/roadmap Phase 6).
create extension if not exists pgtap;

begin;

select plan(4);

insert into auth.users (id, email, raw_app_meta_data) values
  ('54000000-0000-4000-8000-000000000001', 'cb-tenant@test.local', '{"courtland_roles":["tenant"]}'),
  ('54000000-0000-4000-8000-000000000002', 'cb-landlord@test.local', '{"courtland_roles":["landlord"]}');

insert into public.owners (id, user_id, owner_type, legal_name, kyc_status) values
  ('54000000-0000-4000-8000-000000000011', '54000000-0000-4000-8000-000000000002',
   'individual', 'CB Landlord', 'verified');

insert into public.properties
  (id, owner_id, slug, title, listing_type, property_type, status, address_line1, city, lga, state, price_kobo, published_at)
values
  ('54000000-0000-4000-8000-000000000021', '54000000-0000-4000-8000-000000000011',
   'cb-prop', 'CB Prop', 'rent', 'bungalow', 'published', '1 CB St', 'Lekki', 'Eti-Osa', 'Lagos', 100000000, now());

insert into public.units (id, property_id, code, bedrooms, status, asking_rent_kobo) values
  ('54000000-0000-4000-8000-000000000031', '54000000-0000-4000-8000-000000000021', 'U1', 1, 'vacant', 100000000);

insert into public.contracts
  (id, kind, property_id, unit_id, owner_id, primary_payer_id, status,
   start_date, end_date, total_kobo, outstanding_kobo, rent_kobo, rent_cadence_months, service_charge_kobo, security_deposit_kobo)
values
  ('54000000-0000-4000-8000-000000000041', 'lease',
   '54000000-0000-4000-8000-000000000021', '54000000-0000-4000-8000-000000000031',
   '54000000-0000-4000-8000-000000000011', '54000000-0000-4000-8000-000000000001',
   'active', date '2026-01-01', date '2027-12-31', 750, 225, 100, 12, 0, 0);

-- Seven monthly rent payments incl. one partial + one late-fee penalty row.
insert into public.contract_schedule (contract_id, seq, kind, due_date, amount_kobo, paid_kobo, status) values
  ('54000000-0000-4000-8000-000000000041', 1, 'rent',    date '2026-01-01', 100, 100, 'paid'),
  ('54000000-0000-4000-8000-000000000041', 2, 'rent',    date '2026-02-01', 100, 25,  'partial'),  -- partial: 75 owed
  ('54000000-0000-4000-8000-000000000041', 3, 'rent',    date '2026-03-01', 100, 100, 'paid'),
  ('54000000-0000-4000-8000-000000000041', 4, 'rent',    date '2026-04-01', 100, 100, 'paid'),
  ('54000000-0000-4000-8000-000000000041', 5, 'rent',    date '2026-05-01', 100, 100, 'paid'),
  ('54000000-0000-4000-8000-000000000041', 6, 'rent',    date '2026-06-01', 100, 100, 'paid'),
  ('54000000-0000-4000-8000-000000000041', 7, 'rent',    date '2026-07-01', 100, 0,   'overdue'), -- 100 owed
  ('54000000-0000-4000-8000-000000000041', 8, 'penalty', date '2026-07-05', 50,  0,   'pending');  -- late fee: 50 owed

-- Hand-computed: schedule_outstanding = 75 + 100 + 50 = 225; no ledger rows => total_paid 0.
select is(
  (select schedule_outstanding_kobo::bigint from public.contract_balances where contract_id = '54000000-0000-4000-8000-000000000041'),
  225::bigint,
  'contract_balances.schedule_outstanding_kobo matches the hand-computed balance');

select is(
  (select total_paid_kobo::bigint from public.contract_balances where contract_id = '54000000-0000-4000-8000-000000000041'),
  0::bigint,
  'no succeeded ledger rows => total_paid_kobo = 0');

select is(
  (select outstanding_kobo::bigint from public.contract_balances where contract_id = '54000000-0000-4000-8000-000000000041'),
  225::bigint,
  'contracts.outstanding_kobo is surfaced');

select is(
  (select oldest_overdue_date from public.contract_balances where contract_id = '54000000-0000-4000-8000-000000000041'),
  date '2026-02-01',
  'oldest_overdue_date is the earliest unpaid past-due row');

select * from finish();
rollback;
