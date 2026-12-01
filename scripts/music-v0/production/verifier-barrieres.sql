-- VÉRIFICATION (LECTURE SEULE) des barrières MUSIC-LAUNCH-07 : encaissement, CGV E6, règle M1. Aucune donnée personnelle.
begin transaction read only;
select 'encaissement_reel_ouvert' as controle, encaissement_reel_ouvert::text as valeur from public.music_lancement
union all select 'derniere_bascule', coalesce((select action || ' — ' || decision || ' — ' || cree_le from public.music_lancement_journal order by id desc limit 1), 'aucune')
union all select 'barriere_cgv_E6', coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'music_orders_cgv_obligatoire'), 'INACTIVE')
union all select 'declencheur_barriere_encaissement', (exists (select 1 from pg_trigger where tgname = 'music_orders_barriere_encaissement' and tgenabled <> 'D'))::text
union all select 'contrainte_M1_vente_reelle_requise', (exists (select 1 from pg_constraint where conname = 'music_orders_vente_reelle_requise' and convalidated))::text
union all select 'service_role_peut_basculer', has_function_privilege('service_role', 'public.music_encaissement_basculer(boolean,text)', 'EXECUTE')::text
union all select 'service_role_ecrit_music_lancement', has_table_privilege('service_role', 'public.music_lancement', 'UPDATE')::text
union all select 'ventes_reelles', count(*)::text from public.music_orders where vente_reelle
union all select 'recettes', count(*)::text from public.music_orders where nature = 'recette'
union all select 'commerciales_payees_historiques_non_qualifiees', count(*)::text from public.music_orders
   where nature = 'commerciale' and paiement_nature is null and statut not in ('EN_ATTENTE_PAIEMENT', 'ANNULÉE');
rollback;
