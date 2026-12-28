-- Run once as postgres, only after YOU created the internal login in the
-- Supabase Dashboard. Stop if the login was already present. See supabase/README.md.
begin;

do $preflight$
begin
    -- PL/pgSQL resolves many column references only on first use. Catch drift
    -- before changing any grants, without reading or changing content.
    perform key, value from public.settings where false;
    perform id, company, year, role_vi, role_en, sort_order from public.experience_items where false;
    perform id, title_en, icon_class, desc_vi, desc_en, sort_order from public.skill_items where false;
    perform id, type, url, file_path, sort_order, category, experience_id from public.album_items where false;
    if not exists (
        select 1 from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = 'public.settings'::regclass and a.attname = 'key'
          and i.indisunique and i.indisvalid and i.indimmediate and i.indnkeyatts = 1 and i.indpred is null
    ) then
        raise exception 'Expected a unique settings.key for saving the portfolio';
    end if;
    if exists (
        select 1 from pg_attribute
        where attrelid in ('public.experience_items'::regclass, 'public.skill_items'::regclass, 'public.album_items'::regclass)
          and attname = 'id' and atttypid not in ('int2'::regtype, 'int4'::regtype, 'int8'::regtype)
    ) then
        raise exception 'Expected integer identifiers in portfolio content tables';
    end if;
    if not exists (select 1 from storage.buckets where id = 'media' and public) then
        raise exception 'Expected the existing public media bucket. Review Storage before continuing';
    end if;
    -- Do not change Storage grants or turn on RLS for unrelated buckets here.
    if exists (
        select 1 from pg_class
        where oid in ('storage.objects'::regclass, 'storage.buckets'::regclass)
          and not relrowsecurity
    ) then
        raise exception 'Expected Supabase Storage RLS to be enabled';
    end if;
end
$preflight$;

-- A second installation must not silently replace the original owner.
create schema portfolio_private;
revoke all on schema portfolio_private from public, anon, authenticated;
grant usage on schema portfolio_private to authenticated;

create table portfolio_private.owner (
    singleton boolean primary key default true check (singleton),
    user_id uuid not null references auth.users(id) on delete cascade
);
alter table portfolio_private.owner enable row level security;
revoke all on table portfolio_private.owner from public, anon, authenticated;

-- Resolve the dashboard-created password identity once. Future requests only
-- use its immutable ID. Creating another user with the same email grants nothing.
do $bind$
declare
    login_id uuid;
begin
    select id into strict login_id
    from auth.users
    where lower(email) = 'admin@portfolio-ngoc.vercel.app'
      and email_confirmed_at is not null and nullif(encrypted_password, '') is not null
      and deleted_at is null and not coalesce(is_anonymous, false)
      and (banned_until is null or banned_until <= now());
    insert into portfolio_private.owner (user_id) values (login_id);
exception
    when no_data_found or too_many_rows then
        raise exception 'Expected exactly one active, confirmed portfolio password login created by the owner in Supabase Auth';
end
$bind$;

-- Only this non-exposed, zero-argument helper reads Auth and the owner row.
create function portfolio_private.is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $function$
    select exists (
        select 1
        from portfolio_private.owner o join auth.users u on u.id = o.user_id
        where o.user_id = auth.uid() and u.email_confirmed_at is not null
          and u.deleted_at is null and not coalesce(u.is_anonymous, false)
          and (u.banned_until is null or u.banned_until <= now())
    );
$function$;
revoke all on function portfolio_private.is_owner() from public, anon, authenticated;
grant execute on function portfolio_private.is_owner() to authenticated;

create function public.is_portfolio_owner()
returns boolean
language sql stable security invoker set search_path = ''
as $function$
    select portfolio_private.is_owner();
$function$;
revoke all on function public.is_portfolio_owner() from public, anon, authenticated;
grant execute on function public.is_portfolio_owner() to authenticated;

-- Existing skills retain their fallback translation until edited.
alter table public.skill_items add column if not exists title_vi text;

do $tables$
declare
    relation_name text;
    sequence_name regclass;
begin
    foreach relation_name in array array['settings', 'experience_items', 'skill_items', 'album_items'] loop
        execute format('alter table public.%I enable row level security', relation_name);
        execute format('revoke all on public.%I from public, anon, authenticated', relation_name);
        execute format('grant select on public.%I to anon, authenticated', relation_name);
        execute format('grant insert, update, delete on public.%I to authenticated', relation_name);

        -- Only sequences owned by these tables. Settings may use key as sole PK.
        for sequence_name in
            select pg_get_serial_sequence(format('public.%I', relation_name), attname)::regclass
            from pg_attribute
            where attrelid = format('public.%I', relation_name)::regclass
              and attnum > 0 and not attisdropped
        loop
            if sequence_name is not null then
                execute format('revoke all on sequence %s from public, anon, authenticated', sequence_name);
                execute format('grant usage on sequence %s to authenticated', sequence_name);
            end if;
        end loop;

        execute format('create policy portfolio_read on public.%I for select to anon, authenticated using (true)', relation_name);
        execute format('create policy portfolio_owner on public.%I for all to authenticated
            using ((select public.is_portfolio_owner())) with check ((select public.is_portfolio_owner()))', relation_name);

        -- Restrictive policies are ANDed with all existing permissive policies.
        -- Anonymous calls have no grants and cannot execute the owner RPC.
        execute format('create policy portfolio_limit_insert on public.%I as restrictive for insert
            to anon, authenticated with check ((select public.is_portfolio_owner()))', relation_name);
        execute format('create policy portfolio_limit_update on public.%I as restrictive for update
            to anon, authenticated using ((select public.is_portfolio_owner()))
            with check ((select public.is_portfolio_owner()))', relation_name);
        execute format('create policy portfolio_limit_delete on public.%I as restrictive for delete
            to anon, authenticated using ((select public.is_portfolio_owner()))', relation_name);
    end loop;
end
$tables$;

-- Restrict even legacy read-all policies to keys consumed by the public page.
-- For an ALL policy, WITH CHECK defaults to the same USING expression.
create policy portfolio_setting_keys on public.settings as restrictive for all
to anon, authenticated using (key in (
    'intro_vi', 'intro_en', 'hero_subtitle', 'hero_image_url', 'contact_phone',
    'contact_email', 'contact_fb', 'cv_url', 'cv_eyeplus', 'cv_vfc'
));

-- No other bucket gains a permissive policy. Reading public URLs is unchanged.
create policy portfolio_media_owner on storage.objects for all to authenticated
    using (bucket_id = 'media' and (select public.is_portfolio_owner()))
    with check (bucket_id = 'media' and (select public.is_portfolio_owner()));

-- UPDATE must check both old and new bucket IDs, including cross-bucket moves.
-- Do not invoke the owner RPC for anon, even on unrelated buckets.
do $storage$
declare
    rule record;
begin
    for rule in
        select * from (values
            ('storage.objects', 'anon', 'bucket_id <> ''media'''),
            ('storage.objects', 'authenticated', 'bucket_id <> ''media'' or (select public.is_portfolio_owner())'),
            ('storage.buckets', 'anon', 'id <> ''media'' and name <> ''media'''),
            ('storage.buckets', 'authenticated', 'id <> ''media'' and name <> ''media''')
        ) as rules(target, api_role, guard)
    loop
        execute format('create policy portfolio_insert_%s on %s as restrictive for insert to %I
            with check (%s)', rule.api_role, rule.target, rule.api_role, rule.guard);
        execute format('create policy portfolio_update_%s on %s as restrictive for update to %I
            using (%s) with check (%s)', rule.api_role, rule.target, rule.api_role, rule.guard, rule.guard);
        execute format('create policy portfolio_delete_%s on %s as restrictive for delete to %I
            using (%s)', rule.api_role, rule.target, rule.api_role, rule.guard);
    end loop;
end
$storage$;

-- Each RPC is one transaction. Serialize writers on these small portfolio
-- tables, including new rows, while still allowing public reads.
create function public.save_portfolio_settings(p_changes jsonb)
returns boolean language plpgsql security invoker set search_path = ''
as $settings$
declare
    item jsonb;
    current_value text;
    with_timestamp boolean;
begin
    if not public.is_portfolio_owner() then raise insufficient_privilege; end if;
    if jsonb_typeof(p_changes) is distinct from 'array' then raise invalid_parameter_value; end if;
    if exists (select 1 from jsonb_array_elements(p_changes) group by value->'key' having count(*) > 1)
        then raise invalid_parameter_value; end if;
    lock table public.settings in share row exclusive mode;
    select exists (select 1 from pg_attribute where attrelid = 'public.settings'::regclass
        and attname = 'updated_at' and not attisdropped) into with_timestamp;
    for item in select value from jsonb_array_elements(p_changes) loop
        if jsonb_typeof(item) <> 'object' or not (item ?& array['key','previous','value'])
            or item - array['key','previous','value'] <> '{}'
            or jsonb_typeof(item->'key') <> 'string' or jsonb_typeof(item->'value') <> 'string'
            or jsonb_typeof(item->'previous') not in ('string','null')
            then raise invalid_parameter_value; end if;

        select value into current_value from public.settings where key = item->>'key';
        if current_value is distinct from item->>'previous' then
            raise sqlstate 'PT409' using message = 'Portfolio settings changed';
        end if;
        if current_value is not distinct from item->>'value' then continue; end if;
        if with_timestamp then
            insert into public.settings (key,value,updated_at) values (item->>'key', item->>'value', now())
            on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
        else
            insert into public.settings (key,value) values (item->>'key', item->>'value')
            on conflict (key) do update set value = excluded.value;
        end if;
        if not found then raise sqlstate 'PT409' using message = 'Portfolio settings not saved'; end if;
    end loop;
    return true;
end
$settings$;

create function public.reorder_portfolio_items(p_table text, p_before jsonb, p_ids jsonb)
returns boolean language plpgsql security invoker set search_path = ''
as $reorder$
declare
    snapshot_sql text;
    current_rows jsonb;
    expected_rows jsonb;
    offset_by integer;
begin
    if not public.is_portfolio_owner() then raise insufficient_privilege; end if;
    if p_table is null or p_table not in ('experience_items','skill_items','album_items')
        or jsonb_typeof(p_before) is distinct from 'array' or jsonb_typeof(p_ids) is distinct from 'array'
        then raise invalid_parameter_value; end if;

    execute format('lock table public.%I in share row exclusive mode', p_table);
    snapshot_sql := format('select coalesce(jsonb_agg(jsonb_build_object(''id'', id, ''sort_order'', sort_order)
        order by id), ''[]'') from public.%I %s', p_table,
        case when p_table = 'album_items' then 'where type is distinct from ''text_link''' else '' end);
    execute snapshot_sql into current_rows;
    if current_rows <> (select coalesce(jsonb_agg(value order by value->'id'), '[]') from jsonb_array_elements(p_before))
        or (select jsonb_agg(value->'id' order by value->'id') from jsonb_array_elements(current_rows))
            is distinct from (select jsonb_agg(value order by value) from jsonb_array_elements(p_ids))
        then raise sqlstate 'PT409' using message = 'Portfolio order changed'; end if;

    -- One-based experience positions cannot be confused with the initial seed order.
    offset_by := case when p_table = 'experience_items' then 0 else 1 end;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'sort_order', pos - offset_by) order by id), '[]')
        into expected_rows from jsonb_array_elements(p_ids) with ordinality as items(id, pos);
    execute format('update public.%I as t set sort_order = x.sort_order
        from jsonb_to_recordset($1) as x(id numeric, sort_order integer)
        where t.id = x.id and t.sort_order is distinct from x.sort_order', p_table) using expected_rows;
    execute snapshot_sql into current_rows;
    if current_rows <> expected_rows then raise sqlstate 'PT409' using message = 'Portfolio order not saved'; end if;
    return true;
end
$reorder$;

-- Cascading foreign keys can delete rows that an existing SELECT policy hides
-- from the editor. Check for any remaining children under the same write lock.
-- Only the owner can get a positive result. No rows or paths are returned.
create function portfolio_private.experience_detached(p_id bigint)
returns boolean language sql volatile security definer set search_path = ''
as $detached$
    select portfolio_private.is_owner() and not exists (
        select 1 from public.album_items where experience_id = p_id
    );
$detached$;
revoke all on function portfolio_private.experience_detached(bigint) from public, anon, authenticated;
grant execute on function portfolio_private.experience_detached(bigint) to authenticated;

create function public.save_portfolio_experience(
    p_action text, p_original jsonb, p_links jsonb, p_changes jsonb, p_next_links jsonb
)
returns boolean language plpgsql security invoker set search_path = ''
as $experience$
declare
    fields constant text[] := array['company','year','role_vi','role_en'];
    link_fields constant text[] := array['id','url','file_path','sort_order'];
    parent_id public.experience_items.id%type;
    remaining jsonb;
    link jsonb;
    previous_link jsonb;
    matched integer;
    affected integer;
begin
    if not public.is_portfolio_owner() then raise insufficient_privilege; end if;
    if p_action is null or p_action not in ('save','delete')
        or jsonb_typeof(p_links) is distinct from 'array' or jsonb_typeof(p_next_links) is distinct from 'array'
        or jsonb_typeof(p_changes) is distinct from 'object'
        then raise invalid_parameter_value; end if;
    if p_changes - fields <> '{}' or exists (select 1 from jsonb_each(p_changes) where jsonb_typeof(value) <> 'string')
        or (p_action = 'delete' and (p_changes <> '{}' or p_next_links <> '[]'))
        then raise invalid_parameter_value; end if;

    lock table public.experience_items, public.album_items in share row exclusive mode;
    if p_original is null or p_original = 'null' then
        if p_action <> 'save' or not (p_changes ?& fields) or p_links <> '[]' then raise invalid_parameter_value; end if;
        insert into public.experience_items (company, year, role_vi, role_en, sort_order)
        select p_changes->>'company', p_changes->>'year', p_changes->>'role_vi', p_changes->>'role_en',
            coalesce(max(sort_order), -1) + 1 from public.experience_items
        returning id into strict parent_id;
        remaining := '[]';
    else
        select id into parent_id from public.experience_items
        where jsonb_build_object('id',id,'company',company,'year',year,'role_vi',role_vi,'role_en',role_en) = p_original;
        if not found then raise sqlstate 'PT409' using message = 'Experience changed'; end if;
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'url', url, 'file_path', file_path,
            'sort_order', sort_order) order by sort_order, id), '[]') into remaining
        from public.album_items where experience_id = parent_id and type = 'text_link';
        if p_links <> remaining then raise sqlstate 'PT409' using message = 'Project links changed'; end if;
        if (p_original || p_changes) <> p_original then
            update public.experience_items set company = coalesce(p_changes->>'company', company),
                year = coalesce(p_changes->>'year', year), role_vi = coalesce(p_changes->>'role_vi', role_vi),
                role_en = coalesce(p_changes->>'role_en', role_en) where id = parent_id;
            if not found then raise sqlstate 'PT409' using message = 'Experience not saved'; end if;
        end if;
    end if;

    -- Consume each retained ID exactly once. Anything left is a confirmed removal.
    for link in select value from jsonb_array_elements(p_next_links) loop
        if jsonb_typeof(link) <> 'object' or not (link ?& link_fields) or link - link_fields <> '{}'
            or jsonb_typeof(link->'id') not in ('number','null') or jsonb_typeof(link->'url') <> 'string'
            or jsonb_typeof(link->'file_path') not in ('string','null')
            or jsonb_typeof(link->'sort_order') not in ('number','null')
            then raise invalid_parameter_value; end if;
        if link->'id' = 'null' then
            insert into public.album_items (experience_id, type, category, url, file_path, sort_order)
            values (parent_id, 'text_link', 'all', link->>'url', link->>'file_path', (link->>'sort_order')::integer);
        else
            select (pos-1)::integer into matched from jsonb_array_elements(remaining) with ordinality as old(item,pos)
                where item->'id' = link->'id';
            if not found then raise sqlstate 'PT409' using message = 'Invalid or repeated project link'; end if;
            previous_link := remaining->matched;
            remaining := remaining - matched;
            if previous_link = link then continue; end if;
            update public.album_items set url = link->>'url', file_path = link->>'file_path',
                sort_order = (link->>'sort_order')::integer
            where experience_id = parent_id and type = 'text_link' and to_jsonb(id) = link->'id';
        end if;
        if not found then raise sqlstate 'PT409' using message = 'Project link not saved'; end if;
    end loop;
    if remaining <> '[]' then
        delete from public.album_items where experience_id = parent_id and type = 'text_link'
            and to_jsonb(id) in (select value->'id' from jsonb_array_elements(remaining));
        get diagnostics affected = row_count;
        if affected <> jsonb_array_length(remaining) then raise sqlstate 'PT409' using message = 'Project links not removed'; end if;
    end if;
    if p_action = 'delete' then
        update public.album_items set experience_id = null where experience_id = parent_id and type is distinct from 'text_link';
        if not portfolio_private.experience_detached(parent_id)
            then raise sqlstate 'PT409' using message = 'Album still linked'; end if;
        -- main.js experienceOrder presents the five original rows in a different
        -- order. Once one is gone, preserve the displayed order for the others.
        -- Only match the exact initial snapshot, never a manually saved order.
        if parent_id between 7 and 11 and (
            select array_agg(id::bigint order by sort_order, id) = array[7,8,9,10,11]::bigint[]
               and array_agg(sort_order::integer order by sort_order, id) = array[0,1,2,3,4]
            from (select id, sort_order from public.experience_items order by sort_order, id limit 5) initial
        ) then
            update public.experience_items
            set sort_order = array_position(array[11,8,7,9,10]::bigint[], id::bigint) - 1
            where id between 7 and 11 and id <> parent_id;
            get diagnostics affected = row_count;
            if affected <> 4 then raise sqlstate 'PT409' using message = 'Experience order changed'; end if;
        end if;
        delete from public.experience_items where id = parent_id;
        if not found then raise sqlstate 'PT409' using message = 'Experience not removed'; end if;
    end if;
    return true;
end
$experience$;

revoke all on function public.save_portfolio_settings(jsonb),
    public.reorder_portfolio_items(text,jsonb,jsonb),
    public.save_portfolio_experience(text,jsonb,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_portfolio_settings(jsonb),
    public.reorder_portfolio_items(text,jsonb,jsonb),
    public.save_portfolio_experience(text,jsonb,jsonb,jsonb,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
