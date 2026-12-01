-- MUSIC-LAUNCH-09 — CONTRÔLE (LECTURE SEULE) du numéro de migration disponible. Production, session QG APP 5.
-- psql -X -v ON_ERROR_STOP=1 -f precheck-numero-migration.sql — aucune écriture (transaction en lecture seule).
-- Attendu pour attribuer 039 (C2/L07) et 040 (L08) : aucune version >= 039 dans l'historique, aucun objet des candidats présent.
begin transaction read only;
select to_regclass('supabase_migrations.schema_migrations') is not null as historique_present \gset
\if :historique_present
  \echo '── Historique Supabase : 20 dernières versions enregistrées (version | nom), plus récente en premier'
  select version, coalesce(name, '') as nom from supabase_migrations.schema_migrations order by version desc limit 20;
  select count(*) as versions_prefixe_039_a_049 from supabase_migrations.schema_migrations where version ~ '^0(39|4[0-9])';
\else
  \echo '── Aucun historique supabase_migrations.schema_migrations : migrations appliquées hors CLI ; se fier aux objets ci-dessous.'
\endif
\echo '── Objets des candidats (tous doivent être false avant application)'
select * from (values
  ('C2 : colonne music_orders.nature', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'music_orders' and column_name = 'nature')),
  ('L07 : table music_lancement', to_regclass('public.music_lancement') is not null),
  ('L08 : table music_limite_debit', to_regclass('public.music_limite_debit') is not null),
  ('L08 : fonction music_limite_debit_verifier', exists (select 1 from pg_proc where proname = 'music_limite_debit_verifier')),
  ('030 : table music_refs_wave', to_regclass('public.music_refs_wave') is not null),
  ('038 (MFR) : fonction mfr_lire_statut_analyse', exists (select 1 from pg_proc where proname = 'mfr_lire_statut_analyse'))
) as t(objet, present);
rollback;
