-- FERMETURE PRIORITAIRE de la création de commandes (urgence, échec essentiel) — MUSIC-LAUNCH-09. Session QG APP 5.
-- Effet immédiat, sans déploiement : service_role perd l'exécution de toute version de music_creer_commande et de la RPC
-- de limitation (si présente). API avec L08 : 503 SERVICE_TEMPORAIREMENT_INDISPONIBLE ; API sans L08 : 500 ERREUR_SERVEUR.
-- Aucune commande créée, aucune donnée modifiée ; questionnaire, résumé et Terminal (confirmation, suivi) non affectés.
-- Retour : rouvrir-commandes.sql (sur décision).
begin;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('music_creer_commande', 'music_limite_debit_verifier') loop
    execute format('revoke execute on function %s from service_role', f);
    raise notice 'fermé : %', f;
  end loop;
end $$;
select p.oid::regprocedure as fonction, has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('music_creer_commande', 'music_limite_debit_verifier');
notify pgrst, 'reload schema';
commit;
