-- Phase 6: the contract state machine is enforced by the database as well as
-- the API (docs/roadmap Phase 6, docs/09 §2.1, packages/types lifecycle).
-- The trigger is the authority; service-level assertTransition is the friendly
-- 409. Illegal pairs raise assert_contract_transition (check_violation).
create or replace function private.assert_contract_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
       (old.status = 'draft'     and new.status = 'in_review')
    or (old.status = 'in_review' and new.status in ('approved', 'rejected'))
    or (old.status = 'approved'  and new.status = 'active')
    or (old.status = 'active'    and new.status in ('suspended', 'terminated', 'expired', 'renewed'))
    or (old.status = 'suspended' and new.status = 'active')
  ) then
    raise exception 'assert_contract_transition: illegal contract transition % -> %',
      old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists contracts_assert_transition on public.contracts;

create trigger contracts_assert_transition
  before update of status on public.contracts
  for each row
  when (old.status is distinct from new.status)
  execute function private.assert_contract_transition();

grant execute on function private.assert_contract_transition() to authenticated, service_role;

-- Down: drop trigger contracts_assert_transition on public.contracts;
--       drop function private.assert_contract_transition();
--       (does not restore any status changes made while the trigger was active)
