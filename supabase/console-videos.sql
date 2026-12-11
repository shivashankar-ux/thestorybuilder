-- Story Builder Console: video review and delivery for clients.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-months.sql.
-- It adds 3 columns and updates 2 functions. It doesn't change or delete any data, and it is safe to run again.
--   * Each video gets its own Google Drive link, added by a manager.
--   * A client sees a video only once it is sent to them for review, and can download it only once it is Delivered.
--   * Every change request is kept against its video, so the team knows exactly what to change.
--   * Each reel can also have its Instagram link once it is posted. Clients see it on their dashboard.

begin;

-- 1. The Drive link of each video, and the client's feedback on it.
alter table public.content_items add column if not exists video_link text
  check (video_link ~ '^https://[^\s]+$' and length(video_link) <= 1000);
alter table public.content_items add column if not exists post_link text
  check (post_link ~ '^https://[^\s]+$' and length(post_link) <= 1000);
alter table public.content_items add column if not exists feedback jsonb not null default '[]'::jsonb
  check (jsonb_typeof(feedback) = 'array');

-- 2. The client's dashboard. The link is only included from review onwards.
create or replace function public.console_client_dashboard()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'client', (
      select jsonb_build_object('id', c.id, 'name', c.name, 'contact', c.contact, 'service', c.service, 'months', c.months,
        'start_date', c.start_date, 'end_date', c.end_date, 'end_custom', c.end_custom, 'status', c.status, 'created_at', c.created_at,
        'reels_per_month', c.reels_per_month, 'reel_plan', c.reel_plan)
      from public.clients c where c.id::text = public.console_doc_client()),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'client_id', i.client_id, 'title', i.title, 'type', i.type, 'stage', i.stage,
        'rev', i.rev, 'sent_at', i.sent_at, 'shoot_date', i.shoot_date, 'views', i.views, 'likes', i.likes, 'saves', i.saves,
        'note', i.note, 'month', i.month, 'feedback', i.feedback, 'post_link', i.post_link,
        'video_link', case when i.stage::text in ('edit_sent', 'edit_approved', 'posted') then i.video_link end) order by i.id)
      from public.content_items i where i.client_id::text = public.console_doc_client()), '[]'::jsonb))
$$;
revoke all on function public.console_client_dashboard() from public, anon, authenticated;
grant execute on function public.console_client_dashboard() to authenticated;

-- 3. Approve or Request changes, as before. Each reply is now also kept in the video's feedback.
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
      note = case when p_action = 'changes' then v_note else i.note end,
      feedback = coalesce(i.feedback, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'kind', v_kind,
        'action', p_action, 'text', case when p_action = 'changes' then v_note else '' end, 'round', coalesce(i.rev, 0) + 1))
    from jsonb_populate_record(null::public.content_items, jsonb_build_object('stage', v_next)) r
    where i.id = v_item.id
    returning i.* into v_item;

  insert into public.activity_log (id, who, text, client_id, client_visible, created_at)
    select r.id, r.who, r.text, r.client_id, true, now()
    from jsonb_populate_record(null::public.activity_log, jsonb_build_object('id', gen_random_uuid(), 'who', 'client:' || v_client,
      'text', case when p_action = 'approve' then 'approved the ' else 'requested changes on the ' end || v_kind || ': ' || v_item.title,
      'client_id', v_client)) r;

  return jsonb_build_object('stage', v_item.stage, 'rev', v_item.rev, 'note', v_item.note, 'feedback', v_item.feedback);
end $$;
revoke all on function public.console_client_reply(text, text, text, text) from public, anon, authenticated;
grant execute on function public.console_client_reply(text, text, text, text) to authenticated;

commit;

-- 4. Make the changes available to the app straight away.
notify pgrst, 'reload schema';

-- 5. Check the result. Every row should say OK.
select * from (
  select 1 as n, 'video links, Instagram links and feedback are ready' as item, case when count(*) = 3 then 'OK' else 'CHECK' end as result
  from information_schema.columns
  where table_schema = 'public' and table_name = 'content_items' and column_name in ('video_link', 'feedback', 'post_link')
  union all
  select 2, 'only logged-in users can open the dashboard and reply',
    case when has_function_privilege('authenticated', 'public.console_client_dashboard()', 'execute')
      and has_function_privilege('authenticated', 'public.console_client_reply(text, text, text, text)', 'execute')
      and not has_function_privilege('anon', 'public.console_client_dashboard()', 'execute')
      and not has_function_privilege('anon', 'public.console_client_reply(text, text, text, text)', 'execute') then 'OK' else 'CHECK' end
  union all
  select 3, 'clients still can''t use the tables directly', case when count(*) = 2 then 'OK' else 'CHECK: run console-client-access.sql' end
  from pg_policies where schemaname = 'public' and policyname = 'Console staff only' and permissive = 'RESTRICTIVE'
    and tablename in ('clients', 'content_items')
) checks
order by n;
