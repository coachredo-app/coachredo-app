-- POSTCHECK (LECTURE SEULE) après la migration NNN_music_v0_wave_cgv_recette — CANDIDAT MUSIC-LAUNCH-04.
-- Verdict attendu : toutes les lignes « conforme = t », et empreinte_etat IDENTIQUE à celle du precheck.
begin transaction read only;
with
fn as (select p.oid::regprocedure::text as sig, p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'music_%'),
priv as (select r.rolname, has_function_privilege(r.rolname, f.oid, 'EXECUTE') as exe, f.sig
         from fn f cross join pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role'))
select * from (values
  ('Ancienne signature music_confirmer_paiement(text,text,text) supprimée', not exists (select 1 from fn where sig = 'music_confirmer_paiement(text,text,text)')),
  ('Nouvelle signature music_confirmer_paiement(text,text,text,boolean) présente', exists (select 1 from fn where sig = 'music_confirmer_paiement(text,text,text,boolean)')),
  ('Ancienne signature music_creer_commande à 9 paramètres supprimée', not exists (select 1 from fn where sig = 'music_creer_commande(uuid,text,text,text,text,text,text,text,date)')),
  ('Nouvelle signature music_creer_commande à 10 paramètres présente', exists (select 1 from fn where sig = 'music_creer_commande(uuid,text,text,text,text,text,text,text,date,text)')),
  ('music_marquer_recette(text,text) et music_ref_wave_cle(text) présentes',
     exists (select 1 from fn where sig = 'music_marquer_recette(text,text)') and exists (select 1 from fn where sig = 'music_ref_wave_cle(text)')),
  ('Index unique music_orders_ref_wave_cle_unique présent et valide',
     exists (select 1 from pg_index i where i.indexrelid = to_regclass('public.music_orders_ref_wave_cle_unique') and i.indisunique and i.indisvalid)),
  ('Journal music_recette_journal présent, RLS active, déclencheur d''immuabilité présent',
     exists (select 1 from pg_class c where c.oid = to_regclass('public.music_recette_journal') and c.relrowsecurity)
     and exists (select 1 from pg_trigger where tgname = 'music_recette_journal_immuable' and not tgisinternal)),
  ('anon et authenticated : aucune exécution des fonctions Music', not exists (select 1 from priv where rolname in ('anon', 'authenticated') and exe)),
  ('service_role : exécution des 5 fonctions exposées', (select count(*) from priv where rolname = 'service_role' and exe and sig in (
     'music_confirmer_paiement(text,text,text,boolean)', 'music_creer_commande(uuid,text,text,text,text,text,text,text,date,text)',
     'music_marquer_recette(text,text)', 'music_ref_wave_cle(text)', 'music_admin_brief_suivi(text)')) = 5),
  ('Aucun privilège direct sur les tables Music (y compris service_role)', not exists (
     select 1 from information_schema.role_table_grants where table_schema = 'public'
        and table_name in ('music_orders', 'music_order_contacts', 'music_recette_journal') and grantee in ('anon', 'authenticated', 'service_role'))),
  ('LAUNCH-07 : barrière d''encaissement présente et FERMÉE', (select not encaissement_reel_ouvert from public.music_lancement) is true),
  ('LAUNCH-07 : déclencheur de barrière actif et contrainte M1 validée',
     exists (select 1 from pg_trigger where tgname = 'music_orders_barriere_encaissement' and tgenabled <> 'D')
     and exists (select 1 from pg_constraint where conname = 'music_orders_vente_reelle_requise' and convalidated)),
  ('LAUNCH-07 : aucun rôle API ne peut basculer la barrière ni écrire music_lancement',
     not exists (select 1 from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
       and (has_function_privilege(r.rolname, 'public.music_encaissement_basculer(boolean,text)', 'EXECUTE')
            or has_table_privilege(r.rolname, 'public.music_lancement', 'UPDATE')))),
  ('LAUNCH-07 : aucune vente réelle (vente_reelle) parmi les commandes existantes', not exists (select 1 from public.music_orders where vente_reelle)),
  ('Commandes existantes : nature commerciale, paiement_nature et CGV nuls', not exists (
     select 1 from public.music_orders where nature <> 'commerciale' or paiement_nature is not null or cgv_version is not null))
) as t(controle, conforme);
select md5(string_agg(reference || '|' || statut || '|' || coalesce(ref_wave, '∅') || '|' || coalesce(paye_le::text, '∅'), ',' order by reference)) as empreinte_etat,
       count(*) as total from public.music_orders;
rollback;
