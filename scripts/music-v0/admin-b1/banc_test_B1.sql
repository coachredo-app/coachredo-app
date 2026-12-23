-- Banc local B1 — scénarios réels sur PostgreSQL + schéma auth réel (conteneur mav1_db,
-- déjà existant, réutilisé tel quel). Chaque scénario est isolé dans sa propre
-- transaction ANNULÉE (rollback) — aucune donnée préexistante touchée, rien ne persiste.
-- UUID codés en dur (pas d'interpolation psql) pour éviter toute ambiguïté de quoting
-- dans les claims JSON.

-- T-B1-1 : liaison stricte utilisateur/session — session appartient à un AUTRE utilisateur
-- que auth.uid(), malgré aal2 + not_after NULL → DOIT refuser.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001'), ('22222222-2222-4222-8222-000000000002');
insert into auth.sessions (id, user_id, aal) values ('33333333-3333-4333-8333-000000000003', '22222222-2222-4222-8222-000000000002', 'aal2');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"33333333-3333-4333-8333-000000000003","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-1 liaison stricte utilisateur/session : session d''un autre user => refuse' else 'ECHEC T-B1-1' end;
reset role;
rollback;

-- T-B1-2 : AAL1 -> refuse.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal) values ('55555555-5555-4555-8555-000000000005', '11111111-1111-4111-8111-000000000001', 'aal1');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"55555555-5555-4555-8555-000000000005","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-2 session AAL1 => refuse' else 'ECHEC T-B1-2' end;
reset role;
rollback;

-- T-B1-3 : session absente (aucune ligne) -> refuse, sans erreur SQL.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"99999999-9999-4999-8999-000000000009","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-3 session absente (revoquee/deconnectee) => refuse, sans erreur' else 'ECHEC T-B1-3' end;
reset role;
rollback;

-- T-B1-4 : aal NULL -> refuse (refus par defaut).
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal) values ('88888888-8888-4888-8888-000000000008', '11111111-1111-4111-8111-000000000001', null);
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"88888888-8888-4888-8888-000000000008","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-4 aal NULL => refuse (refus par defaut)' else 'ECHEC T-B1-4' end;
reset role;
rollback;

-- T-B1-5 : not_after dans le passe (expire) -> refuse.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal, not_after) values ('66666666-6666-4666-8666-000000000006', '11111111-1111-4111-8111-000000000001', 'aal2', now() - interval '1 minute');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"66666666-6666-4666-8666-000000000006","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-5 not_after expire (passe) => refuse' else 'ECHEC T-B1-5' end;
reset role;
rollback;

-- T-B1-6 : not_after NULL, aal2, bonne liaison -> autorise (tolerance NULL).
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal, not_after) values ('33333333-3333-4333-8333-000000000003', '11111111-1111-4111-8111-000000000001', 'aal2', null);
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"33333333-3333-4333-8333-000000000003","role":"authenticated"}';
select case when public.music_admin_session_aal2() = true then 'PASS  T-B1-6 aal2 + not_after NULL + liaison correcte => autorise' else 'ECHEC T-B1-6' end;
reset role;
rollback;

-- T-B1-7 : not_after dans le futur, aal2, bonne liaison -> autorise.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal, not_after) values ('77777777-7777-4777-8777-000000000007', '11111111-1111-4111-8111-000000000001', 'aal2', now() + interval '1 hour');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"77777777-7777-4777-8777-000000000007","role":"authenticated"}';
select case when public.music_admin_session_aal2() = true then 'PASS  T-B1-7 not_after futur, aal2, liaison correcte => autorise' else 'ECHEC T-B1-7' end;
reset role;
rollback;

-- T-B1-8 : revocation (deconnexion = suppression de la ligne) -> refuse apres coup, comme T-B1-3.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal) values ('33333333-3333-4333-8333-000000000003', '11111111-1111-4111-8111-000000000001', 'aal2');
delete from auth.sessions where id = '33333333-3333-4333-8333-000000000003';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","session_id":"33333333-3333-4333-8333-000000000003","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-8 revocation (ligne supprimee) => refuse' else 'ECHEC T-B1-8' end;
reset role;
rollback;

-- T-B1-9 : droits - anon ne doit PAS pouvoir executer.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
revoke all on function public.music_admin_session_aal2() from public;
revoke all on function public.music_admin_session_aal2() from anon;
revoke all on function public.music_admin_session_aal2() from service_role;
grant execute on function public.music_admin_session_aal2() to authenticated;
select case when has_function_privilege('anon', 'public.music_admin_session_aal2()', 'execute') = false then 'PASS  T-B1-9 anon sans droit EXECUTE' else 'ECHEC T-B1-9' end;
rollback;

-- T-B1-10 : droits - service_role ne doit PAS pouvoir executer (corrige l'ACL par defaut K4-a1).
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
revoke all on function public.music_admin_session_aal2() from public;
revoke all on function public.music_admin_session_aal2() from anon;
revoke all on function public.music_admin_session_aal2() from service_role;
grant execute on function public.music_admin_session_aal2() to authenticated;
select case when has_function_privilege('service_role', 'public.music_admin_session_aal2()', 'execute') = false then 'PASS  T-B1-10 service_role sans droit EXECUTE (correction ACL par defaut appliquee)' else 'ECHEC T-B1-10' end;
rollback;

-- T-B1-10bis : SANS la correction (REVOKE explicite omis), confirme que le probleme K4-a1 est reel.
begin;
create or replace function public.music_admin_session_aal2_sans_correction() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select true; $$;
revoke all on function public.music_admin_session_aal2_sans_correction() from public;
select case when has_function_privilege('service_role', 'public.music_admin_session_aal2_sans_correction()', 'execute') = true then 'PASS  T-B1-10bis confirme le probleme reel : sans REVOKE explicite, service_role garde EXECUTE via l''ACL par defaut' else 'ECHEC T-B1-10bis' end;
rollback;

-- T-B1-11 : droits - authenticated DOIT pouvoir executer.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
revoke all on function public.music_admin_session_aal2() from public;
revoke all on function public.music_admin_session_aal2() from anon;
revoke all on function public.music_admin_session_aal2() from service_role;
grant execute on function public.music_admin_session_aal2() to authenticated;
select case when has_function_privilege('authenticated', 'public.music_admin_session_aal2()', 'execute') = true then 'PASS  T-B1-11 authenticated a le droit EXECUTE' else 'ECHEC T-B1-11' end;
rollback;

-- T-B1-12 : fermeture sure / incoherence - session_id ABSENT du JWT -> refuse sans erreur SQL.
begin;
create or replace function public.music_admin_session_aal2() returns boolean language sql stable security definer set search_path = pg_catalog, auth as $$ select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid() and s.aal = 'aal2' and (s.not_after is null or now() < s.not_after)); $$;
grant execute on function public.music_admin_session_aal2() to authenticated;
insert into auth.users (id) values ('11111111-1111-4111-8111-000000000001');
insert into auth.sessions (id, user_id, aal) values ('33333333-3333-4333-8333-000000000003', '11111111-1111-4111-8111-000000000001', 'aal2');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-4111-8111-000000000001","role":"authenticated"}';
select case when public.music_admin_session_aal2() = false then 'PASS  T-B1-12 claim session_id absent => refuse, sans erreur SQL' else 'ECHEC T-B1-12' end;
reset role;
rollback;

select 'FIN DU BANC B1 -- toutes les transactions annulees (rollback), rien persiste' as etape;
