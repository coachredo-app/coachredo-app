-- RÉOUVERTURE de la création de commandes après fermer-commandes.sql — MUSIC-LAUNCH-09. Sur décision du QG APP 5.
-- Rend à service_role (et à lui seul) l'exécution de music_creer_commande et de la RPC de limitation (si présente).
begin;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('music_creer_commande', 'music_limite_debit_verifier') loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
select p.oid::regprocedure as fonction,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('music_creer_commande', 'music_limite_debit_verifier');
notify pgrst, 'reload schema';
commit;
