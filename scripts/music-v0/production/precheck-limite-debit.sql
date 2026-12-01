-- PRECHECK (LECTURE SEULE) avant la migration L08 (040_music_v0_limite_debit_commandes) — MUSIC-LAUNCH-09.
-- psql -X -t -A -v ON_ERROR_STOP=1 -f precheck-limite-debit.sql. Verdict : toutes les lignes « |t » ; une seule « |f » = STOP.
-- Dernière ligne : empreinte des fonctions Music existantes (à comparer avec le postcheck).
begin transaction read only;
select * from (values
  ('PostgreSQL >= 13 (gen_random_uuid, sha256, hashtextextended natifs)', current_setting('server_version_num')::int >= 130000),
  ('Rôles anon, authenticated, service_role présents', (select count(*) = 3 from pg_roles where rolname in ('anon', 'authenticated', 'service_role'))),
  ('Table music_orders présente (schéma Music V0)', to_regclass('public.music_orders') is not null),
  ('Objets L08 absents (tables, séquence, fonction)', to_regclass('public.music_limite_debit') is null and to_regclass('public.music_limite_debit_sel') is null
     and to_regclass('public.music_limite_debit_id_seq') is null and not exists (select 1 from pg_proc where proname = 'music_limite_debit_verifier')),
  ('Fonction de création présente (music_creer_commande)', exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'music_creer_commande'))
) as t(controle, conforme);
select md5(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text)) || '|empreinte_fonctions_music'
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'music_%' and p.proname <> 'music_limite_debit_verifier';
rollback;
