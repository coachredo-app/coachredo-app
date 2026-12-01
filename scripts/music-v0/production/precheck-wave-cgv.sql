-- PRECHECK (LECTURE SEULE) avant la migration NNN_music_v0_wave_cgv_recette — CANDIDAT MUSIC-LAUNCH-04.
-- À exécuter par le QG APP, avec psql -X -v ON_ERROR_STOP=1. N'affiche ni coordonnée, ni référence Wave en clair.
-- Verdict attendu : toutes les lignes « conforme = t ». Une seule ligne « f » = STOP (ne pas appliquer).
begin transaction read only;
do $$ begin
  if not current_setting('transaction_read_only')::boolean then raise exception 'transaction non en lecture seule : STOP'; end if;
end $$;

with
fn as (select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'music_%'),
cols as (select column_name from information_schema.columns where table_schema = 'public' and table_name = 'music_orders'),
cle as (select upper(regexp_replace(btrim(ref_wave), '[[:space:]._-]', '', 'g')) as k from public.music_orders
        where ref_wave is not null and ref_wave !~* '^E2E-SIMULATION-')
select * from (values
  ('020 : music_creer_commande à 9 paramètres présente', exists (select 1 from fn where sig = 'music_creer_commande(uuid,text,text,text,text,text,text,text,date)')),
  ('020 : music_confirmer_paiement(text,text,text) présente', exists (select 1 from fn where sig = 'music_confirmer_paiement(text,text,text)')),
  ('022 : music_admin_brief_suivi(text) présente', exists (select 1 from fn where sig = 'music_admin_brief_suivi(text)')),
  ('030 absente (aucune fonction music_admin_*_v1, aucune table music_refs_wave)',
     not exists (select 1 from fn where sig like 'music_admin_%_v1(%') and to_regclass('public.music_refs_wave') is null),
  ('Colonnes nature / paiement_nature / cgv_version / cgv_acceptee_le absentes',
     not exists (select 1 from cols where column_name in ('nature', 'paiement_nature', 'cgv_version', 'cgv_acceptee_le'))),
  ('LAUNCH-07 : barrière et règle M1 absentes (music_lancement, vente_reelle)',
     to_regclass('public.music_lancement') is null and not exists (select 1 from cols where column_name = 'vente_reelle')),
  ('Objets nouveaux absents (index, journal, music_marquer_recette, music_ref_wave_cle)',
     to_regclass('public.music_orders_ref_wave_cle_unique') is null and to_regclass('public.music_recette_journal') is null
     and not exists (select 1 from fn where sig like 'music_marquer_recette(%' or sig like 'music_ref_wave_cle(%')),
  ('Aucun doublon de référence Wave normalisée (hors E2E-SIMULATION-)', (select count(*) = count(distinct k) from cle)),
  ('Aucune référence de 1 à 3 caractères ou avec caractère de contrôle (information)', not exists (
     select 1 from public.music_orders where ref_wave is not null and (length(btrim(ref_wave)) < 4 or ref_wave ~ '[[:cntrl:]]')))
) as t(controle, conforme);

-- Information (sans donnée personnelle) : répartition des commandes et des références.
select statut, count(*) as commandes, count(ref_wave) as avec_ref_wave,
       count(*) filter (where ref_wave ~* '^E2E-SIMULATION-') as ref_simulation
  from public.music_orders group by statut order by statut;
-- Empreinte de l'état (à comparer au postcheck : doit être IDENTIQUE).
select md5(string_agg(reference || '|' || statut || '|' || coalesce(ref_wave, '∅') || '|' || coalesce(paye_le::text, '∅'), ',' order by reference)) as empreinte_etat,
       count(*) as total from public.music_orders;
rollback;
