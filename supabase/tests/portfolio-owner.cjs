// This uses only in-memory PostgreSQL, never a project URL.
const assert = require('node:assert/strict');
const test = require('node:test');
const { PGlite } = require('@electric-sql/pglite');
const { schema, owner, guest, login, migration, samples } = require('./fixture.cjs');
const unverified = '30000000-0000-4000-8000-000000000003';

test('public reads, one verified owner and existing permissive policies', async t => {
    const db = new PGlite();
    t.after(() => db.close());
    const run = sql => db.exec(sql);
    const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const denied = sql => assert.rejects(run(sql), { code: '42501' });
    const unchanged = async sql => assert.equal((await db.query(sql + ' returning *')).rows.length, 0);
    const visit = async uid => {
        await run('reset role');
        await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
        await run(uid ? 'set role authenticated' : 'set role anon');
    };
    await run(schema);
    await db.query('update auth.users set id = $1, email_confirmed_at = null where id = $2', [unverified, owner]);

    await t.test('invalid, missing or ambiguous password login rolls back the entire migration', async () => {
        for (const change of [
            'select 1',
            "update auth.users set email_confirmed_at=now(), encrypted_password='' where email=$1",
            "update auth.users set encrypted_password='fixture', is_anonymous=true where email=$1",
            "update auth.users set is_anonymous=false, banned_until=now()+interval '1 day' where email=$1",
            "update auth.users set banned_until=null, deleted_at=now() where email=$1",
            "delete from auth.users where email=$1",
            `insert into auth.users (id,email,encrypted_password,email_confirmed_at)
                values ('${owner}', $1,'fixture',now()), ('${unverified}', $1,'fixture',now())`
        ]) {
            await db.query(change, change.includes('$1') ? [login] : []);
            await assert.rejects(run(migration), /owner/i);
            await run('rollback');
            assert.equal(await scalar("select to_regnamespace('portfolio_private')"), null);
            assert.equal(await scalar("select has_table_privilege('anon','public.settings','UPDATE')"), true);
        }
    });
    await db.query('delete from auth.users where id = $1', [unverified]);
    await t.test('incompatible tables stop setup before changing content or permissions', async () => {
        for (const [change, restore, pattern] of [
            ['alter table settings drop constraint settings_key_key',
             'alter table settings add unique(key)', /unique settings.key/],
            ['alter table album_items rename column file_path to legacy_path',
             'alter table album_items rename column legacy_path to file_path', /file_path/],
            ['alter table skill_items alter column id type text using id::text',
             'alter table skill_items alter column id type integer using id::integer', /integer identifiers/]
        ]) {
            await run(change);
            await assert.rejects(run(migration), pattern);
            await run('rollback');
            assert.equal(await scalar("select to_regnamespace('portfolio_private')"), null);
            assert.equal(await scalar("select has_table_privilege('anon','public.settings','UPDATE')"), true);
            assert.equal(await scalar("select value from public.settings where key='cv_url'"), 'first');
            await run(restore);
        }
    });
    await t.test('Storage preflight leaves unrelated buckets and their RLS untouched', async () => {
        for (const [change, restore, pattern] of [
            ["update storage.buckets set public = false where id = 'media'",
             "update storage.buckets set public = true where id = 'media'", /public media bucket/],
            ['alter table storage.objects disable row level security',
             'alter table storage.objects enable row level security', /Storage RLS/]
        ]) {
            await run(change);
            await assert.rejects(run(migration), pattern);
            await run('rollback');
            assert.equal(await scalar("select to_regnamespace('portfolio_private')"), null);
            await run(restore);
        }
    });
    await run(migration);
    await t.test('no automatic transfer and no deletion of existing policies or data', async () => {
        await db.query('update auth.users set email = null where id = $1', [owner]);
        await db.query('update auth.users set email = $1 where id = $2', [login, guest]);
        await assert.rejects(run(migration), /already exists/);
        await run('rollback');
        assert.equal(await scalar('select user_id from portfolio_private.owner'), owner);
        assert.equal(await scalar("select count(*)::int from pg_policies where policyname = 'legacy_write'"), 6);
        assert.equal(await scalar("select value from settings where key = 'unrelated'"), 'private');
    });

    for (const uid of [null, guest]) {
        await t.test(`${uid ? 'non-owner' : 'anon'} can read public content only`, async () => {
            await visit(uid);
            if (uid) assert.equal(await scalar('select public.is_portfolio_owner()'), false);
            else await denied('select public.is_portfolio_owner()');
            await denied('select * from portfolio_private.owner');
            await denied("select public.save_portfolio_settings('[]')");
            await denied("select public.save_portfolio_experience('save',null,'[]','{}','[]')");
            await denied("select public.reorder_portfolio_items('skill_items','[]','[]')");
            assert.equal(await scalar('select count(*)::int from settings'), 1);
            for (const [table, field] of Object.entries(samples)) {
                assert.equal(await scalar(`select ${field} from ${table}`), 'first');
                await denied(`insert into ${table} (${field}) values ('new')`);
                await (uid ? unchanged : denied)(`update ${table} set ${field} = 'changed'`);
                await (uid ? unchanged : denied)(`delete from ${table}`);
                await denied(`truncate ${table}`);
            }
            await denied("insert into storage.objects values ('media', 'extra')");
            await unchanged("update storage.objects set name = 'renamed' where bucket_id = 'media'");
            await unchanged("delete from storage.objects where bucket_id = 'media'");
            await denied("update storage.objects set bucket_id = 'media' where bucket_id = 'other'");
            await unchanged("update storage.buckets set public = false where id = 'media'");
            // Only the old policy for a separate application allows these operations.
            await run("insert into storage.objects values ('other', 'allowed')");
            assert.equal(await scalar("delete from storage.objects where name = 'allowed' returning bucket_id"), 'other');
        });
    }

    await t.test('owner writes content and media, cannot transfer ownership or modify bucket settings', async () => {
        await visit(owner);
        assert.equal(await scalar('select public.is_portfolio_owner()'), true);
        await denied(`update portfolio_private.owner set user_id = '${guest}'`);
        await denied("insert into settings (key,value) values ('unrelated_key', 'bad')");
        await denied("update settings set key = 'unrelated_key' where key = 'cv_url'");
        await unchanged("update settings set value = 'changed' where key = 'unrelated'");
        await run(`insert into settings (key,value) values ('cv_url','updated'), ('cv_eyeplus','ok'), ('cv_vfc','ok')
            on conflict (key) do update set value = excluded.value returning key`);
        assert.equal(await scalar("select value from settings where key = 'cv_url'"), 'updated');
        assert.equal(await scalar('select title_vi from skill_items'), null);
        await run("update skill_items set title_vi = 'Kỹ năng'");
        for (const [table, field] of Object.entries(samples)) {
            if (table === 'settings') continue;
            await run(`insert into ${table} (${field}) values ('new')`);
            assert.equal(await scalar(`update ${table} set ${field} = 'done' where ${field} = 'new' returning ${field}`), 'done');
            assert.equal(await scalar(`delete from ${table} where ${field} = 'done' returning ${field}`), 'done');
        }
        await run("insert into storage.objects values ('media', 'new.pdf')");
        assert.equal(await scalar("delete from storage.objects where name = 'cv.pdf' returning bucket_id"), 'media');
        await unchanged("delete from storage.buckets where id = 'media'");
        await visit(null);
        assert.equal(await scalar('select count(*)::int from settings'), 3);
    });
    const stale = promise => assert.rejects(promise, { code: 'PT409' });
    const invalid = promise => assert.rejects(promise, { code: '22023' });
    const settings = changes => scalar('select public.save_portfolio_settings($1)', [changes]);
    const reorder = (table, before, ids) => scalar('select public.reorder_portfolio_items($1,$2,$3)', [table, before, ids]);
    const save = (before, links, changes, next, action = 'save') =>
        scalar('select public.save_portfolio_experience($1,$2,$3,$4,$5)', [action, before, links, changes, next]);
    const parent = () => scalar("select to_jsonb(e) - 'sort_order' from experience_items e where id = 1");
    const links = () => scalar(`select coalesce(jsonb_agg(l order by sort_order, id), '[]') from (
        select id, url, file_path, sort_order from album_items where experience_id = 1 and type = 'text_link'
    ) l`);
    const first = { id: null, url: 'https://example.org/a', file_path: null, sort_order: null };
    const second = { ...first, url: 'https://example.org/b', file_path: '{"title":"B"}', sort_order: 2 };
    const company = { company: 'New', year: '2026', role_vi: 'VJ', role_en: '' };

    await t.test('settings support both schemas and a stale last key rolls back every earlier change', async () => {
        await visit(owner);
        const phone = { key: 'contact_phone', value: 'new', previous: null };
        const cv = { key: 'cv_url', value: 'new', previous: 'updated' };
        await stale(settings([phone, { ...cv, previous: 'stale' }]));
        assert.equal(await scalar("select count(*)::int from settings where key='contact_phone'"), 0);
        await invalid(settings([phone, phone]));
        await invalid(settings([{ key: 'contact_phone', value: 'new' }]));
        await assert.rejects(settings([{ ...phone, key: 'unrelated' }]), { code: '42501' });
        assert.equal(await settings([phone, cv]), true);
        await run('reset role; alter table settings add column updated_at timestamptz');
        await visit(owner);
        await run("insert into settings (key,value) values ('contact_email',null)");
        assert.equal(await settings([{ ...phone, previous: 'new', value: 'next' },
            { key: 'contact_email', previous: null, value: 'owner@example.invalid' }]), true);
        assert.equal(await scalar("select updated_at is not null from settings where key='contact_phone'"), true);
        assert.equal(await scalar("select value from settings where key='contact_email'"), 'owner@example.invalid');
        assert.equal(await scalar("select value from settings where key='cv_url'"), 'new');
    });

    await t.test('experience creation and updates preserve raw nulls, categories and unchanged links', async () => {
        await visit(owner);
        assert.equal(await save(null, [], company, [first]), true);
        assert.equal(await scalar("select sort_order from experience_items where company='New'"), 4);
        assert.equal(await save(await parent(), [], { year: '2025' }, [first, second]), true);
        const before = await parent(), items = await links();
        assert.equal(before.year, '2025');
        assert.equal(before.role_en, null);
        assert.equal(items.length, 2);
        assert.equal(items[0].url, second.url);
        await run("update album_items set category = 'custom' where experience_id=1 and type='text_link'");
        const snapshot = () => scalar("select xmin::text from album_items where url='https://example.org/a' and experience_id=1");
        const xmin = await snapshot();
        assert.equal(await save(before, items, {}, [{ ...items[0], file_path: 'updated' }, items[1]]), true);
        assert.equal(await snapshot(), xmin);
        assert.equal(await scalar("select category from album_items where file_path='updated'"), 'custom');
        await stale(save(before, items, { company: 'stale' }, items));
        const current = await links();
        await stale(save({ ...before, year: '' }, current, {}, current));
        await stale(save(before, current.slice(1), {}, current));
        await stale(save(before, [...current].reverse(), {}, current));
        await stale(save(before, current, {}, [current[0], current[0]]));
        await stale(save(before, current, {}, [{ ...first, id: 1 }]));
        await invalid(save(before, current, { sort_order: '0' }, current));
        await invalid(save(before, current, {}, [{ ...first, id: '1' }]));
        await invalid(save(null, [], {}, []));
        await invalid(save(null, [], {}, [], 'delete'));
        assert.deepEqual(await parent(), before);
        assert.deepEqual(await links(), current);
    });

    await t.test('a moved link cannot be reclaimed or removed using an older snapshot', async () => {
        const before = await parent(), items = await links();
        await db.query('update album_items set experience_id = (select max(id) from experience_items) where id=$1', [items[0].id]);
        await stale(save(before, items, {}, items));
        await stale(save(before, items, {}, [], 'delete'));
        assert.deepEqual(await links(), items.slice(1));
        await db.query('update album_items set experience_id=1 where id=$1', [items[0].id]);
    });

    await t.test('a failed last link rolls back the parent, prior updates and inserts', async () => {
        await run(`reset role; alter table album_items add constraint fail_link check (url <> 'https://example.org/fail')`);
        await visit(owner);
        const before = await parent(), items = await links();
        const fail = { ...first, url: 'https://example.org/fail' };
        await assert.rejects(save(before, items, { company: 'wrong' }, [{ ...items[0], file_path: 'wrong' }, first, fail]), { code: '23514' });
        await assert.rejects(save(null, [], { ...company, company: 'wrong' }, [first, fail]), { code: '23514' });
        assert.deepEqual(await parent(), before);
        assert.deepEqual(await links(), items);
        assert.equal(await scalar("select count(*)::int from experience_items where company='wrong'"), 0);
        assert.equal(await save(before, items, {}, [items[1]]), true);
        assert.deepEqual(await links(), [items[1]]);
    });

    await t.test('exact ID permutations, null sort positions, separate media order and rollback on a skipped row', async () => {
        await visit(owner);
        await run("insert into album_items (url,type,sort_order,experience_id) values ('other',null,2,1)");
        await run("insert into skill_items (title_en,sort_order) values ('other',0)");
        const order = table => scalar(`select jsonb_agg(jsonb_build_object('id',id,'sort_order',sort_order) order by id)
            from ${table} ${table === 'album_items' ? "where type is distinct from 'text_link'" : ''}`);
        const saved = await links();
        for (const table of ['album_items','experience_items','skill_items']) {
            const initial = await order(table);
            const ids = initial.map(item => item.id).reverse();
            const start = table === 'experience_items' ? 1 : 0;
            await stale(reorder(table, initial, [ids[0], ids[0]]));
            await stale(reorder(table, initial, [ids[0], saved[0].id + 1000]));
            await stale(reorder(table, initial.slice(1), ids.slice(1)));
            assert.equal(await reorder(table, [...initial].reverse(), ids), true);
            await stale(reorder(table, initial, ids));
            assert.deepEqual(await order(table), ids.map((id, i) => ({ id, sort_order: start + i })).reverse());
        }
        assert.deepEqual(await links(), saved);
        await invalid(reorder('settings', [], []));
        await run(`reset role; create policy block_one on skill_items as restrictive for update using (id <> 1)`);
        await visit(owner);
        const before = await order('skill_items');
        await stale(reorder('skill_items', before, before.map(row => row.id)));
        assert.deepEqual(await order('skill_items'), before);
    });

    await t.test('an old restrictive read policy cannot cause a hidden album item to cascade on delete', async () => {
        await run(`reset role;
            create policy legacy_media on album_items as restrictive for select to authenticated
            using (type = 'text_link')`);
        await visit(owner);
        const before = await parent(), items = await links();
        assert.equal(await scalar('select count(*)::int from album_items where experience_id=1'), items.length);
        await stale(save(before, items, {}, [], 'delete'));
        await run('reset role; drop policy legacy_media on album_items');
        assert.deepEqual(await parent(), before);
        assert.deepEqual(await links(), items);
        assert.equal(await scalar('select count(*)::int from album_items where experience_id=1'), items.length + 2);
    });

    await t.test('blocked deletion restores links and media, successful deletion retains every non-link', async () => {
        await run('reset role; create policy block_parent on experience_items as restrictive for delete using (false)');
        await visit(owner);
        const before = await parent(), items = await links();
        await stale(save(before, [], {}, [], 'delete'));
        await stale(save(before, items, {}, [], 'delete'));
        assert.deepEqual(await parent(), before);
        assert.deepEqual(await links(), items);
        assert.equal(await scalar('select count(*)::int from album_items where experience_id=1'), items.length + 2);
        await run('reset role; drop policy block_parent on experience_items');
        await visit(owner);
        assert.equal(await save(before, items, {}, [], 'delete'), true);
        assert.equal(await scalar('select count(*)::int from experience_items where id=1'), 0);
        assert.equal(await scalar("select count(*)::int from album_items where type='text_link'"), 1);
        assert.equal(await scalar('select count(*)::int from album_items where experience_id is null'), 2);
    });
    await t.test('deleting a seed card preserves the visible order without overriding a manual order', async () => {
        for (const manual of [false, true]) {
            await run(`begin;
                reset role;
                delete from public.experience_items;
                insert into public.experience_items(id, company, sort_order) overriding system value
                select id, 'Sample ' || id, id - 7 from generate_series(7,12) id`);
            try {
                await visit(owner);
                if (manual) {
                    const before = await scalar("select jsonb_agg(jsonb_build_object('id',id,'sort_order',sort_order)) from experience_items");
                    await reorder('experience_items', before, [7, 8, 9, 10, 11, 12]);
                }
                const original = await scalar("select to_jsonb(e) - 'sort_order' from experience_items e where id = 7");
                await save(original, [], {}, [], 'delete');
                const order = await scalar('select jsonb_agg(id order by sort_order, id) from experience_items');
                assert.deepEqual(order, manual ? [8, 9, 10, 11, 12] : [11, 8, 9, 10, 12]);
            } finally { await run('rollback'); }
        }
    });

    await t.test('account suspension overrides an existing session', async () => {
        await run(`reset role; update auth.users set banned_until = now() + interval '1 day' where id = '${owner}'`);
        await visit(owner);
        assert.equal(await scalar('select public.is_portfolio_owner()'), false);
        await unchanged("update settings set value = 'changed'");
    });
    await t.test('deleting the original login revokes access without assigning a new owner', async () => {
        await run(`reset role; delete from auth.users where id = '${owner}'`);
        assert.equal(await scalar('select count(*)::int from portfolio_private.owner'), 0);
        for (const uid of [owner, guest]) {
            await visit(uid);
            assert.equal(await scalar('select public.is_portfolio_owner()'), false);
            await denied("insert into storage.objects values ('media', 'extra')");
        }
    });
});
