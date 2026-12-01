-- Story Builder Console: documents, phases D2 to D5
-- (invoice and receipt numbers, signed copies, and rules that protect saved documents).
-- Run in the SQL editor of the CONSOLE Supabase project, after console-documents.sql.
-- It only adds things. Existing data is not changed, and it is safe to run again.

begin;

do $$
begin
  if to_regclass('public.generated_documents') is null or to_regprocedure('public.console_doc_role()') is null then
    raise exception 'Run console-documents.sql first. Nothing was changed.';
  end if;
end $$;

-- 1. New columns.
alter table public.clients add column if not exists address text;

-- invoice_id copies the type of invoices.id. Deleting a Finance invoice keeps its document.
do $$
declare
  invoices_t text;
begin
  select format_type(atttypid, atttypmod) into invoices_t
    from pg_attribute where attrelid = 'public.invoices'::regclass and attname = 'id';
  execute format('alter table public.generated_documents
    add column if not exists invoice_id %s references public.invoices(id) on delete set null', invoices_t);
end $$;

alter table public.generated_documents
  add column if not exists billing boolean not null default false,
  add column if not exists doc_no text,
  add column if not exists signed_path text,
  add column if not exists signed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists generated_documents_no_idx
  on public.generated_documents (doc_no) where doc_no is not null;
create unique index if not exists generated_documents_invoice_idx
  on public.generated_documents (invoice_id) where invoice_id is not null;

-- 2. Numbers. The counter means a number is never used twice, even if the newest invoice is deleted.
create table if not exists public.console_doc_counters (
  kind text not null check (kind in ('INV', 'RCT')),
  year int not null,
  last int not null default 0,
  primary key (kind, year)
);
alter table public.console_doc_counters enable row level security;
revoke all on public.console_doc_counters from anon, authenticated;

create or replace function public.console_doc_next(p_kind text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_year int := to_char(now() at time zone 'Asia/Kolkata', 'YYYY')::int;
  v_prefix text := p_kind || '-' || v_year || '-';
  v_last int;
begin
  insert into public.console_doc_counters (kind, year) values (p_kind, v_year) on conflict do nothing;
  -- Two people saving together take turns here, so they can't get the same number.
  select c.last into v_last from public.console_doc_counters c
    where c.kind = p_kind and c.year = v_year for update;
  if p_kind = 'INV' then
    v_last := greatest(v_last, coalesce((select max(case when i.invoice_no::text ~ ('^' || v_prefix || '[0-9]{1,8}$')
      then substr(i.invoice_no::text, length(v_prefix) + 1)::int end) from public.invoices i), 0));
  end if;
  v_last := greatest(v_last, coalesce((select max(case when d.doc_no ~ ('^' || v_prefix || '[0-9]{1,8}$')
    then substr(d.doc_no, length(v_prefix) + 1)::int end) from public.generated_documents d), 0)) + 1;
  update public.console_doc_counters c set last = v_last where c.kind = p_kind and c.year = v_year;
  return v_prefix || lpad(v_last::text, greatest(3, length(v_last::text)), '0');
end $$;

-- Creates a Finance invoice and returns its number. Trying again with the same id never makes a second one.
create or replace function public.console_create_invoice(p_id text, p_client text, p_amount numeric, p_due timestamptz)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_no text;
begin
  if public.console_doc_role() is distinct from 'admin' then
    raise exception 'Only admins can create invoices.' using errcode = '42501';
  end if;
  if p_id is null or p_client is null or p_due is null or p_amount is null or p_amount <= 0 or p_amount >= 1e10 then
    raise exception 'The invoice needs a client, a due date and an amount above 0.';
  end if;
  select i.invoice_no into v_no from public.invoices i where i.id::text = p_id;
  if found then return v_no; end if;
  v_no := public.console_doc_next('INV');
  insert into public.invoices (id, client_id, invoice_no, amount, due_date, paid)
    select r.id, r.client_id, r.invoice_no, r.amount, r.due_date, r.paid
    from jsonb_populate_record(null::public.invoices, jsonb_build_object('id', p_id, 'client_id', p_client,
      'invoice_no', v_no, 'amount', p_amount, 'due_date', p_due, 'paid', false)) r;
  return v_no;
end $$;

-- 3. Rules checked on every save, whoever is saving.
create or replace function public.console_doc_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_groups text[];
  v_billing_save boolean := coalesce(current_setting('console.billing_save', true), '') = '1';
  v_changed boolean;
begin
  if tg_op = 'DELETE' then
    if old.status = 'signed' then raise exception 'Signed documents can''t be deleted.'; end if;
    return old;
  end if;

  new.updated_at := clock_timestamp();

  if tg_op = 'INSERT' then
    select t.field_groups into v_groups from public.document_templates t where t.key = new.template_key;
    if not found then raise exception 'That template no longer exists.'; end if;
    new.billing := v_groups && array['invoice', 'receipt'];
    if new.billing and not v_billing_save then
      raise exception 'Invoices and receipts can only be saved from the Documents page.' using errcode = '42501';
    end if;
    if new.status <> 'draft' or new.signed_path is not null then raise exception 'New documents start as drafts.'; end if;
    return new;
  end if;

  v_changed := (new.title, new.data, new.html) is distinct from (old.title, old.data, old.html)
    or new.client_id is distinct from old.client_id;

  if old.status = 'signed' then
    if v_changed or (new.status = 'signed' and new.signed_path is distinct from old.signed_path) then
      raise exception 'This document is signed, so it can''t be changed. Make a copy instead.';
    end if;
    if new.status <> 'signed' then
      if auth.uid() is not null and public.console_doc_role() is distinct from 'admin' then
        raise exception 'Only an admin can undo a signed document.' using errcode = '42501';
      end if;
      new.signed_path := null;
      new.signed_at := null;
    end if;
  elsif new.status = 'signed' then
    if v_changed then raise exception 'Save your changes before marking the document as signed.'; end if;
    if new.signed_path is null or split_part(new.signed_path, '/', 1) <> 'signed'
      or split_part(new.signed_path, '/', 2) <> old.id::text
      or not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = new.signed_path) then
      raise exception 'Upload the signed copy first.';
    end if;
    new.signed_at := now();
  else
    new.signed_path := null;
    new.signed_at := null;
  end if;

  if v_changed then
    if old.billing and not v_billing_save then
      raise exception 'Invoices and receipts can only be saved from the Documents page.' using errcode = '42501';
    end if;
    -- The client must not see edits until the document is shared again.
    new.shared_with_client := false;
    if old.status = 'sent' then new.status := 'draft'; end if;
  end if;
  return new;
end $$;

drop trigger if exists generated_documents_guard on public.generated_documents;
create trigger generated_documents_guard before insert or update or delete on public.generated_documents
  for each row execute function public.console_doc_guard();

-- Clients with signed documents can't be deleted.
create or replace function public.console_keep_signed()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.generated_documents d where d.client_id = old.id and d.status = 'signed') then
    raise exception 'This client has signed documents, so they can''t be deleted. Mark them Completed instead.';
  end if;
  return old;
end $$;
drop trigger if exists clients_keep_signed on public.clients;
create trigger clients_keep_signed before delete on public.clients
  for each row execute function public.console_keep_signed();

-- 4. Save an invoice or receipt. For an invoice, the number, the Finance invoice and the document
--    are saved together, or none of them are.
create or replace function public.console_save_billing(p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  c_blank constant text := '[Number set when saved]';
  v_doc public.generated_documents%rowtype;
  v_inv public.invoices%rowtype;
  v_exists boolean;
  v_groups text[];
  v_invoice boolean;
  v_data jsonb := p->'data';
  v_html text := p->>'html';
  v_title text := p->>'title';
  v_no text;
  v_inv_id text := p->>'invoice_id';
  v_sub numeric;
  v_total numeric;
  v_due timestamptz;
begin
  if public.console_doc_role() is distinct from 'admin' then
    raise exception 'Only admins can save invoices and receipts.' using errcode = '42501';
  end if;
  if p->>'id' is null or p->>'client_id' is null or v_html is null or v_title is null or jsonb_typeof(v_data) <> 'object' then
    raise exception 'Choose a saved client first.';
  end if;

  select * into v_doc from public.generated_documents d where d.id = (p->>'id')::uuid for update;
  v_exists := found;
  if v_exists then
    if not v_doc.billing or v_doc.template_key <> p->>'template_key' then raise exception 'That is a different kind of document.'; end if;
    if v_doc.status = 'signed' then raise exception 'This document is signed, so it can''t be changed. Make a copy instead.'; end if;
    if v_doc.client_id::text <> p->>'client_id' then raise exception 'The client can''t be changed after the number is set.'; end if;
    -- No date means the first save may have worked but the reply was lost. Only its creator can try again.
    if (p->>'updated_at' is null and v_doc.created_by is distinct from auth.uid())
      or (p->>'updated_at' is not null and v_doc.updated_at is distinct from (p->>'updated_at')::timestamptz) then
      raise exception 'Someone else changed this document. Open it again to see the latest version.';
    end if;
  end if;

  select t.field_groups into v_groups from public.document_templates t where t.key = p->>'template_key';
  if not found and not v_exists then raise exception 'That template no longer exists.'; end if;
  v_invoice := case when v_exists then v_doc.doc_no like 'INV-%' or v_doc.invoice_id is not null else 'invoice' = any (v_groups) end;

  if v_invoice then
    select round(coalesce(sum(coalesce(nullif(i->>'q', '')::numeric, 0) * coalesce(nullif(i->>'r', '')::numeric, 0)), 0), 2)
      into v_sub from jsonb_array_elements(coalesce(v_data->'items', '[]')) i;
    v_total := v_sub + case when (v_data->>'gst_on')::boolean
      then round(v_sub * coalesce(nullif(v_data->>'gst_rate', '')::numeric, 0) / 100, 2) else 0 end;
    if nullif(v_data->>'inv_due', '') is null then raise exception 'Choose a due date.'; end if;
    -- The invoice is due until the end of that day in India.
    v_due := ((v_data->>'inv_due')::date + time '23:59:59') at time zone 'Asia/Kolkata';
  else
    v_total := coalesce(nullif(v_data->>'rcpt_amount', '')::numeric, 0);
  end if;
  if v_total <= 0 then raise exception 'Enter an amount above 0.'; end if;
  -- Finance must match the total printed on the paper.
  if abs(v_total - coalesce((p->>'total')::numeric, -1)) > 0.01 then
    raise exception 'The total does not match the paper. Use Refresh from fields, then save again.';
  end if;
  v_total := (p->>'total')::numeric;

  if v_exists then
    v_no := v_doc.doc_no;
    if v_invoice then
      select * into v_inv from public.invoices i where i.id = v_doc.invoice_id for update;
      if not found then raise exception 'The Finance invoice was deleted, so this document can''t be changed. Make a new invoice.'; end if;
    end if;
  elsif v_invoice and v_inv_id is not null then
    select * into v_inv from public.invoices i where i.id::text = v_inv_id for update;
    if not found or v_inv.client_id::text <> p->>'client_id' then raise exception 'That invoice was not found for this client.'; end if;
    if exists (select 1 from public.generated_documents d where d.invoice_id = v_inv.id) then
      raise exception 'This invoice already has a document.';
    end if;
    v_no := v_inv.invoice_no;
  elsif v_invoice then
    v_inv_id := gen_random_uuid()::text;
    v_no := public.console_create_invoice(v_inv_id, p->>'client_id', v_total, v_due);
    select * into v_inv from public.invoices i where i.id::text = v_inv_id;
  else
    v_no := public.console_doc_next('RCT');
  end if;

  if v_invoice then
    if v_inv.paid and v_inv.amount <> v_total then
      raise exception 'This invoice is already paid, so its total can''t change.';
    end if;
    update public.invoices i set amount = v_total,
      due_date = case when v_inv.paid then i.due_date else
        (select r.due_date from jsonb_populate_record(null::public.invoices, jsonb_build_object('due_date', v_due)) r) end
      where i.id = v_inv.id;
  end if;

  v_html := replace(v_html, c_blank, v_no);
  v_title := replace(v_title, c_blank, v_no);
  v_data := v_data || jsonb_build_object(case when v_invoice then 'inv_no' else 'rcpt_no' end, v_no);
  if position(v_no in v_html) = 0 then
    raise exception 'The number is missing from the paper. Use Refresh from fields, then save again.';
  end if;

  perform set_config('console.billing_save', '1', true);
  if v_exists then
    update public.generated_documents d set title = v_title, data = v_data, html = v_html
      where d.id = v_doc.id returning * into v_doc;
  else
    insert into public.generated_documents (id, template_key, client_id, title, data, html, doc_no, invoice_id)
      select r.id, r.template_key, r.client_id, v_title, v_data, v_html, v_no, v_inv.id
      from jsonb_populate_record(null::public.generated_documents,
        jsonb_build_object('id', p->>'id', 'template_key', p->>'template_key', 'client_id', p->>'client_id')) r
      returning * into v_doc;
  end if;
  perform set_config('console.billing_save', '', true);

  return jsonb_build_object('id', v_doc.id, 'title', v_doc.title, 'html', v_doc.html, 'status', v_doc.status,
    'shared_with_client', v_doc.shared_with_client, 'doc_no', v_doc.doc_no, 'invoice_id', v_doc.invoice_id,
    'updated_at', v_doc.updated_at, 'invoice_amount', case when v_invoice then v_total end,
    'invoice_due', case when v_invoice then v_due end);
end $$;

-- Can the caller open this document's signed copy?
create or replace function public.console_doc_can_open(p_id text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.generated_documents d where d.id::text = p_id
    and (public.console_doc_role() = 'admin' or (public.console_doc_role() = 'manager' and not d.billing)))
$$;

revoke all on function public.console_doc_next(text), public.console_doc_guard(), public.console_keep_signed(),
  public.console_create_invoice(text, text, numeric, timestamptz), public.console_save_billing(jsonb),
  public.console_doc_can_open(text) from public, anon, authenticated;
grant execute on function public.console_create_invoice(text, text, numeric, timestamptz),
  public.console_save_billing(jsonb) to authenticated;
grant execute on function public.console_doc_can_open(text) to anon, authenticated;

-- 5. Access rules. Managers can't see or change invoices and receipts.
grant update (signed_path) on public.generated_documents to authenticated;

drop policy if exists "Docs managers no billing" on public.generated_documents;
create policy "Docs managers no billing" on public.generated_documents
  as restrictive for all to authenticated
  using (not billing or (select public.console_doc_role()) <> 'manager')
  with check (not billing or (select public.console_doc_role()) <> 'manager');

-- Signed copies follow the same rules as their document. They can't be replaced or deleted from the app.
drop policy if exists "Docs signed copies follow document" on storage.objects;
create policy "Docs signed copies follow document" on storage.objects
  as restrictive for all to public
  using (bucket_id is distinct from 'documents' or split_part(name, '/', 1) <> 'signed'
    or public.console_doc_can_open(split_part(name, '/', 2)))
  with check (bucket_id is distinct from 'documents' or split_part(name, '/', 1) <> 'signed'
    or public.console_doc_can_open(split_part(name, '/', 2)));
drop policy if exists "Docs staff upload signed copies" on storage.objects;
create policy "Docs staff upload signed copies" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and split_part(name, '/', 1) = 'signed'
    and public.console_doc_can_open(split_part(name, '/', 2)));

update storage.buckets set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] where id = 'documents';

commit;

-- 6. Make the changes available to the app straight away.
notify pgrst, 'reload schema';

-- 7. Check the result: all five rows should say OK.
select * from (
  select 1 as n, 'new document columns' as item,
    case when count(*) = 6 then 'OK' else 'PROBLEM' end as result
  from pg_attribute where attrelid = 'public.generated_documents'::regclass and not attisdropped
    and attname in ('invoice_id', 'billing', 'doc_no', 'signed_path', 'signed_at', 'updated_at')
  union all
  select 2, 'protection for saved documents and clients', case when count(*) = 2 then 'OK' else 'PROBLEM' end
  from pg_trigger where tgname in ('generated_documents_guard', 'clients_keep_signed') and tgenabled = 'O'
  union all
  select 3, 'access rules', case when count(*) = 3 then 'OK' else 'PROBLEM' end
  from pg_policies where policyname like 'Docs %'
  union all
  select 4, 'number counter is private',
    case when relrowsecurity and not has_table_privilege('authenticated', oid, 'select') then 'OK' else 'PROBLEM' end
  from pg_class where oid = 'public.console_doc_counters'::regclass
  union all
  select 5, 'documents bucket is private',
    case when exists (select 1 from storage.buckets where id = 'documents' and not public) then 'OK' else 'PROBLEM' end
) checks
order by n;
