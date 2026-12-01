-- Classement des commandes de test historiques en « recette » — CANDIDAT MUSIC-LAUNCH-04. Sur GO DISTINCT, après la migration.
-- Ne touche QUE CRM-00005 et CRM-00006, et seulement si leur référence Wave commence par E2E-SIMULATION-
-- (sinon : arrêt sans effet). Statuts, dates et références inchangés ; paiement_nature reste nul (historique).
-- Trace : une ligne « classement_historique » par commande dans music_recette_journal.
begin;
do $$
declare r record; n int := 0;
begin
  for r in select id, reference, ref_wave, nature from public.music_orders
            where reference in ('CRM-00005', 'CRM-00006') order by reference for update loop
    if r.ref_wave is null or r.ref_wave !~* '^E2E-SIMULATION-' then
      raise exception '% : référence Wave non conforme à une simulation — STOP, aucun classement', r.reference;
    end if;
    if r.nature = 'commerciale' then
      update public.music_orders set nature = 'recette', maj_le = now() where id = r.id;
      insert into public.music_recette_journal (order_id, operation, detail)
      values (r.id, 'classement_historique', 'E2E historique (D-064 ; état pilote §3)');
      n := n + 1;
    end if;
  end loop;
  raise notice '% commande(s) classée(s) en recette', n;
end $$;
commit;
