-- Tests de la migration NNN_music_v0_wave_cgv_recette (CANDIDAT MUSIC-LAUNCH-04) — base JETABLE uniquement.
-- Données fictives. Les commandes « historiques » H1 à H4 sont créées AVANT la migration par run-db-test-wave-cgv.sh.
create temp table r (n serial, nom text, ok boolean);
create or replace function pg_temp.t(nom text, ok boolean) returns void language sql as $$ insert into r (nom, ok) values (nom, coalesce(ok, false)) $$;
create or replace function pg_temp.e(j json) returns text language sql as $$ select j->>'error' $$;
create or replace function pg_temp.h(x text) returns text language sql as $$ select encode(sha256(convert_to(x, 'UTF8')), 'hex') $$;
create or replace function pg_temp.cmd(cgv text default null) returns text language sql as $$
  select (public.music_creer_commande(gen_random_uuid(), 'Test', 'test@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, cgv))->>'reference' $$;

-- ── Historique préservé ──
select pg_temp.t('historique : commandes antérieures toutes « commerciale », paiement_nature et CGV nuls',
  (select count(*) = (select count(*) from banc.hist) and bool_and(nature = 'commerciale' and paiement_nature is null and cgv_version is null and cgv_acceptee_le is null)
     from public.music_orders where reference in (select ref from banc.hist)));
select pg_temp.t('historique : statuts et références Wave inchangés (empreinte)',
  (select md5(string_agg(reference || statut || coalesce(ref_wave, '∅'), ',' order by reference)) from public.music_orders
    where reference in (select ref from banc.hist)) = (select empreinte from banc.empreinte));

-- ── CGV ──
-- Appel et vérification en DEUX instructions : une sous-requête de la même instruction ne voit pas la ligne écrite par la fonction.
do $$ declare v text; begin
  v := (public.music_creer_commande(p_cle_idempotence => gen_random_uuid(), p_prenom => 'Test', p_email => 't@exemple.invalid',
       p_whatsapp => '+221700000000', p_relation => 'Mon père', p_relation_autre => null, p_beneficiaire_prenom => 'Fictif',
       p_occasion => 'Hommage', p_date_souhaitee => null))->>'reference';
  perform pg_temp.t('création : appel à 9 paramètres nommés (API actuelle) toujours accepté, CGV nulles',
    v ~ '^CRM-[0-9]{5}$' and (select cgv_version is null and cgv_acceptee_le is null from public.music_orders where reference = v));
end $$;
do $$ declare v text := pg_temp.cmd('cgv-music-v0-2026-10'); begin
  perform pg_temp.t('création avec CGV : version enregistrée, horodatage serveur (≤ 5 s)',
    (select cgv_version = 'cgv-music-v0-2026-10' and cgv_acceptee_le between now() - interval '5 seconds' and clock_timestamp() from public.music_orders where reference = v));
end $$;
select pg_temp.t('création : version CGV de format invalide refusée (DONNEES_INVALIDES), aucune commande',
  pg_temp.e(public.music_creer_commande(gen_random_uuid(), 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, 'n''importe quoi')) = 'DONNEES_INVALIDES');
do $$ declare k uuid := gen_random_uuid(); a json; b json; begin
  a := public.music_creer_commande(k, 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, 'cgv-music-v0-2026-10');
  b := public.music_creer_commande(k, 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, null);
  perform pg_temp.t('création idempotente : même clé → même référence ; acceptation initiale conservée',
    a->>'reference' = b->>'reference' and (b->>'existante')::boolean
    and (select cgv_version = 'cgv-music-v0-2026-10' from public.music_orders where reference = a->>'reference'));
end $$;

-- ── Confirmation : référence obligatoire, séparation, unicité ──
do $$ declare c text := pg_temp.cmd(); x text := pg_temp.cmd(); j json; begin
  perform pg_temp.t('confirmer sans référence → REF_WAVE_OBLIGATOIRE', pg_temp.e(public.music_confirmer_paiement(c, null, pg_temp.h('a'))) = 'REF_WAVE_OBLIGATOIRE');
  perform pg_temp.t('confirmer avec référence vide → REF_WAVE_OBLIGATOIRE', pg_temp.e(public.music_confirmer_paiement(c, '   ', pg_temp.h('a'))) = 'REF_WAVE_OBLIGATOIRE');
  perform pg_temp.t('référence de 3 caractères → REF_WAVE_INVALIDE', pg_temp.e(public.music_confirmer_paiement(c, 'T_1', pg_temp.h('a'))) = 'REF_WAVE_INVALIDE');
  perform pg_temp.t('référence avec caractère de contrôle → REF_WAVE_INVALIDE', pg_temp.e(public.music_confirmer_paiement(c, 'T_AB' || chr(7) || 'CD', pg_temp.h('a'))) = 'REF_WAVE_INVALIDE');
  perform pg_temp.t('paiement réel avec référence E2E-SIMULATION- → REF_SIMULATION_INTERDITE', pg_temp.e(public.music_confirmer_paiement(c, 'E2E-SIMULATION-X', pg_temp.h('a'))) = 'REF_SIMULATION_INTERDITE');
  perform pg_temp.t('simulation sur commande commerciale → COMMANDE_NON_RECETTE', pg_temp.e(public.music_confirmer_paiement(c, 'E2E-SIMULATION-X', pg_temp.h('a'), true)) = 'COMMANDE_NON_RECETTE');
  perform pg_temp.t('simulation avec référence réelle → REF_SIMULATION_INVALIDE', pg_temp.e(public.music_confirmer_paiement(c, 'T_ABCD1234', pg_temp.h('a'), true)) = 'REF_SIMULATION_INVALIDE');
  perform pg_temp.t('aucun refus ci-dessus n''a modifié la commande', (select statut = 'EN_ATTENTE_PAIEMENT' and ref_wave is null and paiement_nature is null from public.music_orders where reference = c));
  j := public.music_confirmer_paiement(c, '  T_ABCD1234  ', pg_temp.h('a'));
  perform pg_temp.t('paiement réel valide : PAYÉE, paiement_nature reel, référence enregistrée',
    j->>'paiement_nature' = 'reel'
    and (select statut = 'PAYÉE' and paiement_nature = 'reel' and ref_wave = 'T_ABCD1234' from public.music_orders where reference = c));
  perform pg_temp.t('confirmation répétée → STATUT_INCOMPATIBLE, aucun changement (idempotence)',
    pg_temp.e(public.music_confirmer_paiement(c, 'T_ABCD1234', pg_temp.h('b'))) = 'STATUT_INCOMPATIBLE'
    and (select jeton_questionnaire_hash = pg_temp.h('a') from public.music_orders where reference = c));
  perform pg_temp.t('même référence sur une autre commande → REF_WAVE_DEJA_UTILISEE', pg_temp.e(public.music_confirmer_paiement(x, 'T_ABCD1234', pg_temp.h('c'))) = 'REF_WAVE_DEJA_UTILISEE');
  perform pg_temp.t('même référence, casse et séparateurs différents → REF_WAVE_DEJA_UTILISEE', pg_temp.e(public.music_confirmer_paiement(x, 't-abcd 1234', pg_temp.h('c'))) = 'REF_WAVE_DEJA_UTILISEE');
  perform pg_temp.t('référence d''une commande historique réutilisée → REF_WAVE_DEJA_UTILISEE', pg_temp.e(public.music_confirmer_paiement(x, 'T_HISTO_0001', pg_temp.h('c'))) = 'REF_WAVE_DEJA_UTILISEE');
  perform pg_temp.t('la commande refusée reste EN_ATTENTE_PAIEMENT, sans référence', (select statut = 'EN_ATTENTE_PAIEMENT' and ref_wave is null from public.music_orders where reference = x));
  perform pg_temp.t('empreinte déjà utilisée → EMPREINTE_DEJA_UTILISEE (distinguée de la référence)', pg_temp.e(public.music_confirmer_paiement(x, 'T_AUTRE_9999', pg_temp.h('a'))) = 'EMPREINTE_DEJA_UTILISEE');
  perform pg_temp.t('appel à 3 paramètres nommés (Terminal C1) : paiement réel accepté', (public.music_confirmer_paiement(p_reference => x, p_ref_wave => 'T_AUTRE_9999', p_empreinte => pg_temp.h('d')))->>'statut' = 'PAYÉE');
end $$;

-- ── Recette ──
do $$ declare c text := pg_temp.cmd(); p text := pg_temp.cmd(); n0 int := (select count(*) from public.music_recette_journal); j json; begin
  perform pg_temp.t('marquer recette sans motif → MOTIF_OBLIGATOIRE', pg_temp.e(public.music_marquer_recette(c, '  ')) = 'MOTIF_OBLIGATOIRE');
  j := public.music_marquer_recette(c, 'Recette MUSIC-LAUNCH fictive');
  perform pg_temp.t('marquer recette : nature recette, journal « marquage_recette »',
    j->>'nature' = 'recette' and (select nature = 'recette' from public.music_orders where reference = c)
    and (select count(*) = 1 from public.music_recette_journal jr join public.music_orders o on o.id = jr.order_id where o.reference = c and jr.operation = 'marquage_recette'));
  perform pg_temp.t('marquer deux fois → DEJA_RECETTE', pg_temp.e(public.music_marquer_recette(c, 'x')) = 'DEJA_RECETTE');
  perform public.music_confirmer_paiement(p, 'T_PAYEE_5555', pg_temp.h('p'));
  perform pg_temp.t('marquer une commande payée → STATUT_INCOMPATIBLE (une vente ne devient jamais une recette)', pg_temp.e(public.music_marquer_recette(p, 'x')) = 'STATUT_INCOMPATIBLE');
  perform pg_temp.t('paiement réel sur commande de recette → COMMANDE_DE_RECETTE', pg_temp.e(public.music_confirmer_paiement(c, 'T_REEL_7777', pg_temp.h('e'))) = 'COMMANDE_DE_RECETTE');
  j := public.music_confirmer_paiement(c, 'E2E-SIMULATION-RECETTE-01', pg_temp.h('f'), true);
  perform pg_temp.t('confirmation simulée : PAYÉE, paiement_nature simule, journal « confirmation_simulee »',
    j->>'paiement_nature' = 'simule'
    and (select statut = 'PAYÉE' and paiement_nature = 'simule' from public.music_orders where reference = c)
    and (select count(*) from public.music_recette_journal) = n0 + 2);
  j := public.music_questionnaire_envoyer(pg_temp.h('f'), '{}'::jsonb, 'v0-test');
  perform pg_temp.t('le parcours questionnaire reste disponible après confirmation simulée',
    j->>'error' is null and (select statut = 'QUESTIONNAIRE_REÇU' from public.music_orders where reference = c));
end $$;
do $$ begin
  begin update public.music_recette_journal set detail = 'x'; perform pg_temp.t('journal : UPDATE refusé', false);
  exception when others then perform pg_temp.t('journal : UPDATE refusé (immuable)', true); end;
  begin delete from public.music_recette_journal; perform pg_temp.t('journal : DELETE refusé', false);
  exception when others then perform pg_temp.t('journal : DELETE refusé (immuable)', true); end;
end $$;
select pg_temp.t('contrainte : un paiement « reel » ne peut pas porter une référence de simulation (défense en profondeur)',
  (select count(*) = 0 from public.music_orders where paiement_nature = 'reel' and ref_wave ~* '^E2E-SIMULATION-'));
do $$ begin
  begin update public.music_orders set paiement_nature = 'reel' where ref_wave ~* '^E2E-SIMULATION-' and paiement_nature = 'simule';
    perform pg_temp.t('contrainte de cohérence : simulation requalifiée en réel par SQL direct', false);
  exception when check_violation then perform pg_temp.t('contrainte de cohérence : requalifier une simulation en paiement réel est refusé (check)', true); end;
end $$;

-- ── Suivi administratif ──
select pg_temp.t('suivi : expose nature, paiement_nature, ref_wave_cle, CGV',
  (select (s->>'nature') = 'commerciale' and (s->>'paiement_nature') = 'reel' and (s->>'ref_wave_cle') = 'TABCD1234'
     from (select public.music_admin_brief_suivi(reference) s from public.music_orders where ref_wave = 'T_ABCD1234') z));

-- ── Privilèges ──
select pg_temp.t('anon / authenticated : aucune exécution des fonctions modifiées ou nouvelles', not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, (values ('anon'), ('authenticated')) v(role)
   where n.nspname = 'public' and p.proname in ('music_confirmer_paiement', 'music_creer_commande', 'music_marquer_recette', 'music_ref_wave_cle', 'music_admin_brief_suivi')
     and has_function_privilege(v.role, p.oid, 'EXECUTE')));
select pg_temp.t('service_role : exécute les 5 fonctions exposées', (
  select count(*) = 5 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('music_confirmer_paiement', 'music_creer_commande', 'music_marquer_recette', 'music_ref_wave_cle', 'music_admin_brief_suivi')
     and has_function_privilege('service_role', p.oid, 'EXECUTE')));
select pg_temp.t('aucun privilège direct sur music_orders ni music_recette_journal (anon, authenticated, service_role)', not exists (
  select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name in ('music_orders', 'music_recette_journal')
     and grantee in ('anon', 'authenticated', 'service_role')));
select pg_temp.t('anciennes signatures supprimées (aucune surcharge ambiguë)', not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
     and p.oid::regprocedure::text in ('music_confirmer_paiement(text,text,text)', 'music_creer_commande(uuid,text,text,text,text,text,text,text,date)')));

select case when ok then 'PASS  ' else 'ÉCHEC ' end || nom from r order by n;
select 'BILAN ' || count(*) filter (where ok) || ' PASS / ' || count(*) filter (where not ok) || ' ÉCHEC sur ' || count(*) from r;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'au moins un test en échec'; end if; end $$;
