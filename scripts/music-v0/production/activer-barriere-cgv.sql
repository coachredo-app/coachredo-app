-- E6 — ACTIVATION de la barrière CGV (MUSIC-LAUNCH-07). Sur GO, APRÈS le déploiement de l'API C2 et de la landing C2.
-- Effet : toute commande COMMERCIALE créée après l'activation doit porter une version de CGV (sinon check_violation,
-- traduite en DONNEES_INVALIDES par music_creer_commande). Commandes antérieures : inchangées, y compris à leurs mises à jour.
begin;
do $$ begin
  if to_regclass('public.music_lancement') is null then raise exception 'migration NNN absente : STOP'; end if;
  if exists (select 1 from pg_constraint where conname = 'music_orders_cgv_obligatoire') then raise exception 'barrière CGV déjà active : STOP'; end if;
  execute format('alter table public.music_orders add constraint music_orders_cgv_obligatoire check (nature <> %L or cgv_version is not null or cree_le < %L::timestamptz)',
                 'commerciale', now());
end $$;
select conname, pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'music_orders_cgv_obligatoire';
commit;
