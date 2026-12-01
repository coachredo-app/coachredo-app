-- ROLLBACK de la migration NNN_music_v0_wave_cgv_recette — CANDIDAT MUSIC-LAUNCH-04. Sur GO explicite uniquement.
-- Restaure EXACTEMENT les fonctions de 020 (music_creer_commande, music_confirmer_paiement) et de 022
-- (music_admin_brief_suivi), texte extrait mécaniquement des migrations d'origine, puis retire l'index d'unicité
-- et music_marquer_recette. CONSERVE les données ajoutées depuis (colonnes nature / paiement_nature / CGV,
-- journal de recette) : aucune donnée détruite. Leur suppression est une étape distincte (GO distinct), réservée
-- au cas où aucune commande n'a été créée ni confirmée depuis la migration.
-- Une seule transaction. Ensuite : precheck-wave-cgv.sql doit redevenir conforme sur les signatures 020 / 022.
begin;
-- LAUNCH-07 : retrait des barrières (E6 si active, déclencheur d'encaissement, contrainte M1) ; tables music_lancement*
-- et colonne générée vente_reelle CONSERVÉES (journal des décisions, aucune donnée détruite).
alter table public.music_orders drop constraint if exists music_orders_cgv_obligatoire;
drop trigger music_orders_barriere_encaissement on public.music_orders;
drop function public.music_orders_barriere_encaissement();
alter table public.music_orders drop constraint music_orders_vente_reelle_requise;
drop function public.music_confirmer_paiement(text, text, text, boolean);
drop function public.music_creer_commande(uuid, text, text, text, text, text, text, text, date, text);
drop function public.music_marquer_recette(text, text);
drop index public.music_orders_ref_wave_cle_unique;

-- ── Fonctions d'origine (020) ──
create or replace function public.music_creer_commande(
  p_cle_idempotence      uuid,
  p_prenom               text,
  p_email                text,
  p_whatsapp             text,
  p_relation             text,
  p_relation_autre       text,
  p_beneficiaire_prenom  text,
  p_occasion             text,
  p_date_souhaitee       date
)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id   uuid;
  v_reference  text;
begin
  if p_cle_idempotence is null then
    return json_build_object('error', 'CLE_IDEMPOTENCE_MANQUANTE');
  end if;

  select o.reference into v_reference
    from public.music_orders o
   where o.cle_idempotence = p_cle_idempotence;
  if found then
    return json_build_object('reference', v_reference, 'existante', true);
  end if;

  -- Date passée refusée (tolérance d'un jour pour les fuseaux horaires).
  if p_date_souhaitee is not null and p_date_souhaitee < current_date - 1 then
    return json_build_object('error', 'DATE_PASSEE');
  end if;

  begin
    insert into public.music_orders (cle_idempotence, relation, relation_autre,
                                     beneficiaire_prenom, occasion, date_souhaitee)
    values (p_cle_idempotence, p_relation, nullif(p_relation_autre, ''),
            p_beneficiaire_prenom, p_occasion, p_date_souhaitee)
    returning id, reference into v_order_id, v_reference;

    insert into public.music_order_contacts (order_id, prenom, email, whatsapp)
    values (v_order_id, p_prenom, lower(p_email), p_whatsapp);
  exception
    when unique_violation then
      -- Appel concurrent avec la même clé : renvoyer la commande gagnante.
      select o.reference into v_reference
        from public.music_orders o
       where o.cle_idempotence = p_cle_idempotence;
      if found then
        return json_build_object('reference', v_reference, 'existante', true);
      end if;
      raise;
    when check_violation or not_null_violation then
      return json_build_object('error', 'DONNEES_INVALIDES');
  end;

  return json_build_object('reference', v_reference, 'existante', false);
end;
$$;

create or replace function public.music_confirmer_paiement(
  p_reference  text,
  p_ref_wave   text,
  p_empreinte  text
)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order   record;
  v_expire  timestamptz;
begin
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then
    return json_build_object('error', 'EMPREINTE_INVALIDE');
  end if;

  select o.id, o.reference, o.statut into v_order
    from public.music_orders o
   where o.reference = p_reference
   for update;
  if not found then
    return json_build_object('error', 'COMMANDE_INTROUVABLE');
  end if;
  if v_order.statut <> 'EN_ATTENTE_PAIEMENT' then
    return json_build_object('error', 'STATUT_INCOMPATIBLE', 'statut', v_order.statut);
  end if;

  v_expire := now() + interval '60 days';

  begin
    update public.music_orders
       set statut = 'PAYÉE',
           paye_le = now(),
           ref_wave = nullif(btrim(p_ref_wave), ''),
           jeton_questionnaire_hash = p_empreinte,
           jeton_questionnaire_expire_le = v_expire,
           maj_le = now()
     where id = v_order.id;
  exception when unique_violation then
    return json_build_object('error', 'EMPREINTE_DEJA_UTILISEE');
  end;

  return json_build_object('reference', v_order.reference, 'statut', 'PAYÉE', 'expire_le', v_expire);
end;
$$;

-- ── Fonction d'origine (022) ──
create or replace function public.music_admin_brief_suivi(p_reference text)
returns json
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_brief record;
begin
  select o.id, o.reference, o.statut, o.paye_le into v_order from public.music_orders o where o.reference = p_reference;
  if not found then
    return json_build_object('error', 'COMMANDE_INTROUVABLE');
  end if;
  select b.* into v_brief from public.music_briefs b where b.order_id = v_order.id;
  return json_build_object(
    'reference', v_order.reference,
    'statut', v_order.statut,
    'paye_le', v_order.paye_le,
    'questionnaire_envoye_le', (select q.submitted_at from public.music_questionnaires q where q.order_id = v_order.id),
    'brief', case when v_brief.id is null then null else json_build_object(
      'version', v_brief.version, 'contenu', v_brief.contenu,
      'cree_le', v_brief.created_at, 'maj_le', v_brief.updated_at, 'envoye_le', v_brief.sent_at,
      'correction', v_brief.client_feedback, 'correction_le', v_brief.correction_requested_at,
      'valide_le', v_brief.validated_at, 'version_validee', v_brief.validated_version,
      'consentement_version', v_brief.validation_consent_version) end,
    'versions', coalesce((select json_agg(json_build_object(
        'version', bv.version, 'envoye_le', bv.sent_at, 'correction', bv.client_feedback,
        'correction_le', bv.correction_requested_at, 'valide_le', bv.validated_at) order by bv.version)
      from public.music_brief_versions bv where bv.order_id = v_order.id), '[]'::json)
  );
end;
$$;

-- ── Privilèges d'origine (020, 022) ──
revoke all on function public.music_admin_brief_suivi(text) from public, anon, authenticated;
grant execute on function public.music_admin_brief_suivi(text) to service_role;
revoke all on function public.music_creer_commande(uuid, text, text, text, text, text, text, text, date) from public, anon, authenticated;
revoke all on function public.music_confirmer_paiement(text, text, text) from public, anon, authenticated;
grant execute on function public.music_creer_commande(uuid, text, text, text, text, text, text, text, date) to service_role;
grant execute on function public.music_confirmer_paiement(text, text, text) to service_role;
commit;
