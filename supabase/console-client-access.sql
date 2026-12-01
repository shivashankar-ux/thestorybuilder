-- Story Builder Console: what a client login can see and change.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-client-logins.sql.
-- It doesn't change or delete any data or existing rules, and it is safe to run again.
--   * Clients get their dashboard without private notes, fees or team details.
--   * The only changes they can make to their content are Approve and Request changes. These now save properly.

begin;

-- 1. The client's own dashboard, with only the fields it needs.
create or replace function public.console_client_home()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'client', (
      select jsonb_build_object('id', c.id, 'name', c.name, 'contact', c.contact, 'service', c.service, 'months', c.months,
        'start_date', c.start_date, 'end_date', c.end_date, 'end_custom', c.end_custom, 'status', c.status, 'created_at', c.created_at)
      from public.clients c where c.id::text = public.console_doc_client()),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'client_id', i.client_id, 'title', i.title, 'type', i.type, 'stage', i.stage,
        'rev', i.rev, 'sent_at', i.sent_at, 'shoot_date', i.shoot_date, 'views', i.views, 'likes', i.likes, 'saves', i.saves, 'note', i.note) order by i.id)
      from public.content_items i where i.client_id::text = public.console_doc_client()), '[]'::jsonb))
$$;

-- 2. Approve or Request changes. The item and the activity are saved together, or neither is.
--    p_stage is the stage the client saw, so an old screen can't approve something newer.
create or replace function public.console_client_reply(p_item text, p_stage text, p_action text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_client text := public.console_doc_client();
  v_note text := btrim(coalesce(p_note, ''), E' \t\r\n');
  v_item public.content_items;
  v_kind text;
  v_next text;
begin
  if v_client is null then
    raise exception 'Only clients can reply here.' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('approve', 'changes') then
    raise exception 'Choose Approve or Request changes.';
  end if;
  if p_action = 'changes' and v_note = '' then
    raise exception 'Tell us what to change.';
  end if;
  if length(v_note) > 2000 then
    raise exception 'That note is too long. Keep it under 2,000 characters.';
  end if;

  select * into v_item from public.content_items i where i.id::text = p_item and i.client_id::text = v_client for update;
  if not found then
    raise exception 'This item is no longer available.';
  end if;
  if v_item.stage::text is distinct from p_stage or v_item.stage::text not in ('script_sent', 'edit_sent') then
    raise exception 'This has already been updated. Reload to see the latest.';
  end if;

  v_kind := case when p_stage = 'script_sent' then 'draft' else 'edit' end;
  v_next := case when p_action = 'approve' then case when v_kind = 'draft' then 'script_approved' else 'edit_approved' end
    else case when v_kind = 'draft' then 'script_drafted' else 'editing' end end;

  update public.content_items i
    set stage = r.stage,
      rev = coalesce(i.rev, 0) + case when p_action = 'changes' and v_kind = 'edit' then 1 else 0 end,
      note = case when p_action = 'changes' then v_note else i.note end
    from jsonb_populate_record(null::public.content_items, jsonb_build_object('stage', v_next)) r
    where i.id = v_item.id
    returning i.* into v_item;

  insert into public.activity_log (id, who, text, client_id, client_visible, created_at)
    select r.id, r.who, r.text, r.client_id, true, now()
    from jsonb_populate_record(null::public.activity_log, jsonb_build_object('id', gen_random_uuid(), 'who', 'client:' || v_client,
      'text', case when p_action = 'approve' then 'approved the ' else 'requested changes on the ' end || v_kind || ': ' || v_item.title,
      'client_id', v_client)) r;

  return jsonb_build_object('stage', v_item.stage, 'rev', v_item.rev, 'note', v_item.note);
end $$;

revoke all on function public.console_client_home(), public.console_client_reply(text, text, text, text) from public, anon, authenticated;
grant execute on function public.console_client_home(), public.console_client_reply(text, text, text, text) to authenticated;

-- 3. Only admins and managers can use these two tables directly. Clients use the functions above.
--    These work on top of the existing rules, which still apply.
drop policy if exists "Console staff only" on public.clients;
create policy "Console staff only" on public.clients as restrictive for all
  using ((select public.console_doc_role()) in ('admin', 'manager'))
  with check ((select public.console_doc_role()) in ('admin', 'manager'));
drop policy if exists "Console staff only" on public.content_items;
create policy "Console staff only" on public.content_items as restrictive for all
  using ((select public.console_doc_role()) in ('admin', 'manager'))
  with check ((select public.console_doc_role()) in ('admin', 'manager'));

-- 4. Make the two older helper functions always use the real tables. What they do stays the same.
alter function public.my_role() set search_path = public, pg_temp;
alter function public.my_client_id() set search_path = public, pg_temp;

commit;

-- 5. Make the changes available to the app straight away.
notify pgrst, 'reload schema';

-- 6. Check the result. Every row should say OK. If one says CHECK, choose Export, then Copy as Markdown, and send it.
select * from (
  select 1 as n, 'clients can''t use the tables directly' as item,
    case when count(*) = 2 then 'OK' else 'CHECK: rules missing' end as result
  from pg_policies where schemaname = 'public' and policyname = 'Console staff only' and permissive = 'RESTRICTIVE' and cmd = 'ALL'
    and tablename in ('clients', 'content_items')
  union all
  select 2, 'dashboard and approvals are ready',
    case when has_function_privilege('authenticated', 'public.console_client_home()', 'execute')
      and has_function_privilege('authenticated', 'public.console_client_reply(text, text, text, text)', 'execute')
      and not has_function_privilege('anon', 'public.console_client_home()', 'execute')
      and not has_function_privilege('anon', 'public.console_client_reply(text, text, text, text)', 'execute') then 'OK' else 'CHECK: permissions' end
  union all
  select 3, 'only client logins are linked to a client',
    case when count(*) = 0 then 'OK' else 'CHECK: ' || count(*) || ' to fix' end
  from public.profiles p where p.client_id is not null and p.role::text is distinct from 'client'
  union all
  select 4, 'every table is protected', coalesce('CHECK: ' || string_agg(c.relname, ', ' order by c.relname), 'OK')
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'f') and not c.relrowsecurity
    and (has_table_privilege('authenticated', c.oid, 'select, insert, update, delete') or has_table_privilege('anon', c.oid, 'select, insert, update, delete'))
  union all
  select 5, 'no open views', coalesce('CHECK: ' || string_agg(c.relname, ', ' order by c.relname), 'OK')
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
    and (c.relkind = 'm' or not coalesce(c.reloptions && array['security_invoker=true', 'security_invoker=on', 'security_invoker=1'], false))
    and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('anon', c.oid, 'select'))
  union all
  select 6, 'no unknown access rules',
    coalesce('CHECK: ' || string_agg(schemaname || '.' || tablename || ' / ' || policyname || ' (' || cmd || ') using: ' || coalesce(qual, '-') || ' check: ' || coalesce(with_check, '-'), ' || ' order by tablename, policyname), 'OK')
  from pg_policies
  where schemaname in ('public', 'storage') and policyname !~ '^(Console|Docs|Documents) '
    and not (schemaname = 'public' and (tablename || '/' || policyname) in ('activity_log/activity_select', 'activity_log/activity_write',
      'clients/clients_select', 'clients/clients_write', 'content_items/content_select', 'content_items/content_update_client',
      'content_items/content_write_staff', 'invoices/invoices_select', 'invoices/invoices_write', 'leads/leads_all',
      'people/people_select', 'people/people_write', 'profiles/profiles_self'))
  union all
  select 7, 'no unknown functions with extra access',
    coalesce('CHECK: ' || string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ', ' order by p.proname), 'OK')
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prosecdef
    and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
    and p.proname not like 'console\_%' and p.proname not in ('my_role', 'my_client_id')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
  union all
  select 8, 'nothing else runs when approvals are saved',
    coalesce('CHECK: ' || string_agg(t.tgrelid::regclass || ' / ' || t.tgname, ', ' order by t.tgname), 'OK')
  from pg_trigger t
  where t.tgrelid in ('public.content_items'::regclass, 'public.activity_log'::regclass) and not t.tgisinternal
) checks
order by n;
