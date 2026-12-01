-- POSTCHECK (LECTURE SEULE) après la migration L08 — MUSIC-LAUNCH-09. N'appelle pas la RPC (elle écrit).
-- psql -X -t -A -v ON_ERROR_STOP=1 -f postcheck-limite-debit.sql. Verdict : toutes les lignes « |t ».
-- Dernière ligne : empreinte des fonctions Music hors L08 — doit être IDENTIQUE à celle du precheck.
begin transaction read only;
with f as (select p.oid, p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.oid = to_regprocedure('public.music_limite_debit_verifier(text,integer,integer)'))
select * from (values
  ('Tables music_limite_debit et music_limite_debit_sel présentes, RLS active',
     (select count(*) = 2 from pg_class where oid in (to_regclass('public.music_limite_debit'), to_regclass('public.music_limite_debit_sel')) and relrowsecurity)),
  ('Sel : exactement une ligne', (select count(*) = 1 from public.music_limite_debit_sel)),
  ('Fonction music_limite_debit_verifier(text,integer,integer) présente, SECURITY DEFINER, search_path fixé',
     exists (select 1 from f where prosecdef and array_to_string(proconfig, ',') like '%search_path=public, pg_temp%')),
  ('Exécution : service_role oui ; anon, authenticated, PUBLIC non',
     has_function_privilege('service_role', 'public.music_limite_debit_verifier(text,integer,integer)', 'EXECUTE')
     and not has_function_privilege('anon', 'public.music_limite_debit_verifier(text,integer,integer)', 'EXECUTE')
     and not has_function_privilege('authenticated', 'public.music_limite_debit_verifier(text,integer,integer)', 'EXECUTE')
     and exists (select 1 from f join pg_proc p on p.oid = f.oid where p.proacl is not null
                 and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('Aucun droit direct de anon, authenticated, service_role sur les tables et la séquence L08',
     not exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
                 and table_name in ('music_limite_debit', 'music_limite_debit_sel') and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC'))
     and not has_sequence_privilege('service_role', 'public.music_limite_debit_id_seq', 'USAGE')
     and not has_sequence_privilege('anon', 'public.music_limite_debit_id_seq', 'USAGE')),
  ('Aucune adresse en clair (clés = 64 caractères hexadécimaux)', not exists (select 1 from public.music_limite_debit where cle !~ '^[0-9a-f]{64}$'))
) as t(controle, conforme);
select md5(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text)) || '|empreinte_fonctions_music'
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'music_%' and p.proname <> 'music_limite_debit_verifier';
rollback;
