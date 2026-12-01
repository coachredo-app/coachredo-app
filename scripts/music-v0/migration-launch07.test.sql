-- Tests MUSIC-LAUNCH-07 (règle centrale M1, barrière d'encaissement) — base JETABLE uniquement, exécutés en tant que propriétaire.
-- Préconditions (run-db-test-wave-cgv.sh) : migration appliquée, barrière dans son état par défaut, commandes historiques banc.hist.
-- Appel et vérification toujours en instructions distinctes (instantané SQL).
create temp table r (n serial, nom text, ok boolean);
create or replace function pg_temp.t(nom text, ok boolean) returns void language sql as $$ insert into r (nom, ok) values (nom, coalesce(ok, false)) $$;
create or replace function pg_temp.e(j json) returns text language sql as $$ select j->>'error' $$;
create or replace function pg_temp.h(x text) returns text language sql as $$ select encode(sha256(convert_to(x, 'UTF8')), 'hex') $$;
create or replace function pg_temp.cmd() returns text language sql as $$
  select (public.music_creer_commande(gen_random_uuid(), 'Test', 'test@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, 'cgv-music-v0-2026-10'))->>'reference' $$;
create or replace function pg_temp.o(ref text) returns public.music_orders language sql as $$ select * from public.music_orders where reference = ref $$;

-- ── Barrière fermée par défaut ──
select pg_temp.t('barrière : fermée par défaut (music_lancement, ligne unique)', (select count(*) = 1 and bool_and(not encaissement_reel_ouvert) from public.music_lancement));
do $$ declare c text := pg_temp.cmd(); j json; s json; begin
  j := public.music_confirmer_paiement(c, 'T_FERME_0001', pg_temp.h('l07a'));
  perform pg_temp.t('1. paiement réel, barrière fermée → ENCAISSEMENT_FERME', pg_temp.e(j) = 'ENCAISSEMENT_FERME');
  perform pg_temp.t('1. la commande reste EN_ATTENTE_PAIEMENT, sans référence ni paiement', (pg_temp.o(c)).statut = 'EN_ATTENTE_PAIEMENT' and (pg_temp.o(c)).ref_wave is null and (pg_temp.o(c)).paiement_nature is null);
  j := public.music_confirmer_paiement(p_reference => c, p_ref_wave => 'T_FERME_0001', p_empreinte => pg_temp.h('l07b'));
  perform pg_temp.t('2. ancien Terminal (3 paramètres nommés, sans p_simulation) → ENCAISSEMENT_FERME', pg_temp.e(j) = 'ENCAISSEMENT_FERME');
  s := public.music_admin_brief_suivi(c);
  perform pg_temp.t('suivi : encaissement_ouvert = false, vente_reelle = false', (s->>'encaissement_ouvert')::boolean = false and (s->>'vente_reelle')::boolean = false);
  -- 2. Contournement par SQL direct (propriétaire) : le déclencheur refuse un paiement réel barrière fermée.
  begin
    update public.music_orders set statut = 'PAYÉE', paye_le = now(), ref_wave = 'T_DIRECT_0001', paiement_nature = 'reel' where reference = c;
    perform pg_temp.t('2. SQL direct posant un paiement réel, barrière fermée', false);
  exception when others then
    perform pg_temp.t('2. SQL direct posant un paiement réel, barrière fermée → refusé (ENCAISSEMENT_FERME)', sqlerrm like 'ENCAISSEMENT_FERME%');
  end;
  -- M1 : une commande commerciale ne passe pas PAYÉE sans paiement réel (même par SQL direct).
  begin
    update public.music_orders set statut = 'PAYÉE', paye_le = now() where reference = c;
    perform pg_temp.t('M1. commande commerciale PAYÉE sans paiement réel (SQL direct)', false);
  exception when check_violation then
    perform pg_temp.t('M1. commande commerciale PAYÉE sans paiement réel (SQL direct) → refusé (contrainte M1)', true);
  end;
  perform pg_temp.t('M1. après les deux tentatives, commande intacte', (pg_temp.o(c)).statut = 'EN_ATTENTE_PAIEMENT' and (pg_temp.o(c)).paye_le is null);
end $$;

-- ── Rôles API : aucune bascule possible ──
do $$ declare r1 boolean := false; r2 boolean := false; begin
  -- Résultats mémorisés puis enregistrés après « reset role » (service_role n'écrit pas la table de résultats).
  set local role service_role;
  begin perform public.music_encaissement_basculer(true, 'tentative service_role');
  exception when insufficient_privilege then r1 := true; end;
  begin update public.music_lancement set encaissement_reel_ouvert = true;
  exception when insufficient_privilege then r2 := true; end;
  reset role;
  perform pg_temp.t('2. service_role : bascule refusée (permission)', r1);
  perform pg_temp.t('2. service_role : écriture directe de la barrière refusée', r2);
end $$;
select pg_temp.t('2. barrière toujours fermée après les tentatives', (select not encaissement_reel_ouvert from public.music_lancement));
select pg_temp.t('2. anon / authenticated / service_role : aucune exécution de bascule ni de lecture de barrière', not exists (
  select 1 from pg_roles r, (values ('public.music_encaissement_basculer(boolean,text)'), ('public.music_encaissement_ouvert()')) f(sig)
   where r.rolname in ('anon', 'authenticated', 'service_role') and has_function_privilege(r.rolname, f.sig, 'EXECUTE')));

-- ── 3 et 4. Recette fictive complète, barrière fermée ──
do $$ declare c text := pg_temp.cmd(); a text := pg_temp.cmd(); j json; s json; begin
  perform public.music_marquer_recette(c, 'Recette LAUNCH-07');
  j := public.music_confirmer_paiement(c, 'E2E-SIMULATION-L07-01', pg_temp.h('l07c'), true);
  perform pg_temp.t('3. recette : confirmation simulée acceptée barrière fermée (PAYÉE)', (pg_temp.o(c)).statut = 'PAYÉE' and (pg_temp.o(c)).paiement_nature = 'simule');
  perform pg_temp.t('3. recette PAYÉE : vente_reelle = false (règle M1)', (pg_temp.o(c)).vente_reelle = false);
  j := public.music_questionnaire_envoyer(pg_temp.h('l07c'), '{}'::jsonb, 'v0-test');
  perform pg_temp.t('3. recette : parcours questionnaire complet (QUESTIONNAIRE_REÇU), toujours vente_reelle = false', j->>'error' is null and (pg_temp.o(c)).statut = 'QUESTIONNAIRE_REÇU' and not (pg_temp.o(c)).vente_reelle);
  s := public.music_admin_brief_suivi(c);
  perform pg_temp.t('4. suivi d''une recette : vente_reelle = false (aucune livraison commerciale, aucun remboursement)', (s->>'vente_reelle')::boolean = false and s->>'nature' = 'recette');
  -- 4. Une recette ne devient jamais une vente : SQL direct posant paiement réel (barrière fermée puis contrainte).
  begin
    update public.music_orders set paiement_nature = 'reel', ref_wave = 'T_RECETTE_0001' where reference = c;
    perform pg_temp.t('4. recette requalifiée en vente par SQL direct', false);
  exception when others then perform pg_temp.t('4. recette requalifiée en vente par SQL direct → refusé', true); end;
  -- 4. Annulation d'une recette PAYÉE : possible, sans remboursement (vente_reelle reste fausse).
  perform public.music_marquer_recette(a, 'Recette LAUNCH-07 annulation');
  perform public.music_confirmer_paiement(a, 'E2E-SIMULATION-L07-02', pg_temp.h('l07d'), true);
  j := public.music_annuler_commande(a, 'Fin de recette');
  perform pg_temp.t('4. recette PAYÉE annulée : ANNULÉE, vente_reelle = false (aucun remboursement dû)', j->>'error' is null and (pg_temp.o(a)).statut = 'ANNULÉE' and not (pg_temp.o(a)).vente_reelle);
  -- 4. Statut de livraison posé sur une recette par SQL direct : vente_reelle reste fausse (aucune livraison commerciale).
  update public.music_orders set statut = 'LIVRÉE' where reference = c;
  perform pg_temp.t('4. recette LIVRÉE (fictive) : vente_reelle = false', (pg_temp.o(c)).statut = 'LIVRÉE' and not (pg_temp.o(c)).vente_reelle);
end $$;

-- ── 6. Commandes historiques ──
select pg_temp.t('6. historique : vente_reelle = false pour toutes les commandes antérieures (paiement_nature nul = non qualifié)',
  (select bool_and(not vente_reelle) from public.music_orders where reference in (select ref from banc.hist)));
do $$ declare j json; h3 text := (select ref from banc.hist order by ref offset 2 limit 1); begin
  j := public.music_questionnaire_envoyer(pg_temp.h('h3'), '{}'::jsonb, 'v0-test');
  perform pg_temp.t('6. historique commerciale payée avant migration : parcours poursuivi (QUESTIONNAIRE_REÇU), exemptée de M1', j->>'error' is null and (pg_temp.o(h3)).statut = 'QUESTIONNAIRE_REÇU');
  perform pg_temp.t('6. historique : aucune preuve CGV exigée ni ajoutée', (pg_temp.o(h3)).cgv_version is null);
end $$;

-- ── 8. Ouverture, vente réelle, fermeture ──
do $$ declare c text := pg_temp.cmd(); d text := pg_temp.cmd(); rec text := pg_temp.cmd(); j json; n0 int := (select count(*) from public.music_lancement_journal); begin
  begin perform public.music_encaissement_basculer(true, '  '); perform pg_temp.t('8. bascule sans décision', false);
  exception when others then perform pg_temp.t('8. bascule sans référence de décision → refusée', true); end;
  perform public.music_encaissement_basculer(true, 'Banc : décision fictive QG APP');
  perform pg_temp.t('8. ouverture : barrière ouverte, journal « ouverture » avec décision et auteur',
    (select encaissement_reel_ouvert from public.music_lancement) and (select count(*) from public.music_lancement_journal) = n0 + 1
    and (select action = 'ouverture' and decision = 'Banc : décision fictive QG APP' and par = current_user from public.music_lancement_journal order by id desc limit 1));
  j := public.music_confirmer_paiement(c, 'T_OUVERT_0001', pg_temp.h('l07e'));
  perform pg_temp.t('8. barrière ouverte : paiement réel accepté, vente_reelle = true', j->>'error' is null and (pg_temp.o(c)).vente_reelle);
  perform public.music_marquer_recette(rec, 'Recette pendant ouverture');
  j := public.music_confirmer_paiement(rec, 'T_OUVERT_0002', pg_temp.h('l07f'));
  perform pg_temp.t('8. barrière ouverte : paiement réel sur une recette toujours refusé (COMMANDE_DE_RECETTE)', pg_temp.e(j) = 'COMMANDE_DE_RECETTE');
  begin update public.music_orders set paiement_nature = 'reel', ref_wave = 'T_OUVERT_0003', statut = 'PAYÉE', paye_le = now() where reference = rec;
    perform pg_temp.t('8. barrière ouverte : recette passée en réel par SQL direct', false);
  exception when check_violation then perform pg_temp.t('8. barrière ouverte : recette passée en réel par SQL direct → refusé (cohérence)', true); end;
  perform public.music_encaissement_basculer(false, 'Banc : retour à l''état fermé');
  j := public.music_confirmer_paiement(d, 'T_FERME_0002', pg_temp.h('l07g'));
  perform pg_temp.t('8. fermeture : paiement réel de nouveau refusé (ENCAISSEMENT_FERME), journal « fermeture »',
    pg_temp.e(j) = 'ENCAISSEMENT_FERME' and (select action from public.music_lancement_journal order by id desc limit 1) = 'fermeture');
  j := public.music_questionnaire_envoyer(pg_temp.h('l07e'), '{}'::jsonb, 'v0-test');
  perform pg_temp.t('8. fermeture : une vente déjà confirmée poursuit son parcours (QUESTIONNAIRE_REÇU), vente_reelle conservée',
    j->>'error' is null and (pg_temp.o(c)).statut = 'QUESTIONNAIRE_REÇU' and (pg_temp.o(c)).vente_reelle);
end $$;

-- ── Intégrité des objets de barrière ──
do $$ begin
  begin update public.music_lancement_journal set decision = 'x'; perform pg_temp.t('journal de barrière : UPDATE', false);
  exception when others then perform pg_temp.t('journal de barrière : UPDATE refusé (immuable)', true); end;
  begin delete from public.music_lancement_journal; perform pg_temp.t('journal de barrière : DELETE', false);
  exception when others then perform pg_temp.t('journal de barrière : DELETE refusé (immuable)', true); end;
  begin insert into public.music_lancement default values; perform pg_temp.t('barrière : seconde ligne', false);
  exception when others then perform pg_temp.t('barrière : seconde ligne refusée', true); end;
  begin delete from public.music_lancement; perform pg_temp.t('barrière : suppression de la ligne', false);
  exception when others then perform pg_temp.t('barrière : suppression de la ligne refusée', true); end;
end $$;
select pg_temp.t('fin des tests : barrière refermée', (select not encaissement_reel_ouvert from public.music_lancement));

select case when ok then 'PASS  ' else 'ÉCHEC ' end || nom from r order by n;
select 'BILAN L07 ' || count(*) filter (where ok) || ' PASS / ' || count(*) filter (where not ok) || ' ÉCHEC sur ' || count(*) from r;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'au moins un test L07 en échec'; end if; end $$;
