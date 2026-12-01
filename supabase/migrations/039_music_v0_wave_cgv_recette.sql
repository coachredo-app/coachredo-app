-- ============================================================
-- Music V0 — Wave (référence obligatoire, unicité), CGV, séparation recette / commerce
-- CANDIDAT MUSIC-LAUNCH-04, complété MUSIC-LAUNCH-07 (règle centrale M1 « vente_reelle », barrière d'encaissement
-- FERMÉE par défaut) — NON APPLIQUÉ. Numéro « NNN » à attribuer par le QG APP 5.
-- La barrière CGV E6 est un script SÉPARÉ (production/activer-barriere-cgv.sql), à activer après le déploiement de l'API.
-- ============================================================
-- Prérequis : 020, 021, 022, 029 appliquées ; 030 NON appliquée ;
-- scripts/music-v0/production/precheck-wave-cgv.sql conforme (aucun doublon de référence Wave).
-- Application : une seule transaction (BEGIN … COMMIT), comme 020 à 022. Échec = rollback complet, aucun effet.
--
-- Ce que fait la migration (additive, compatible avec les commandes historiques et les appels actuels) :
--  1. music_orders : nature (commerciale | recette), paiement_nature (reel | simule), cgv_version, cgv_acceptee_le.
--     Lignes existantes : nature = 'commerciale', paiement_nature = null, CGV null — AUCUNE valeur existante modifiée.
--     Le classement de CRM-00005 / CRM-00006 en recette est un script SÉPARÉ, sur GO (classer-recettes-historiques.sql).
--  2. Unicité Wave transactionnelle : index unique sur la clé normalisée music_ref_wave_cle(ref_wave),
--     hors références E2E-SIMULATION-… (simulations historiques comprises).
--  3. music_confirmer_paiement(p_reference, p_ref_wave, p_empreinte, p_simulation default false) :
--     référence obligatoire, simulation et réel séparés en base, verrou de ligne et statut inchangés,
--     REF_WAVE_DEJA_UTILISEE en cas de réutilisation (y compris concurrente). Les appels à 3 paramètres nommés
--     (Terminal actuel) restent valides : p_simulation = false.
--  4. music_creer_commande(…, p_cgv_version default null) : version des CGV et horodatage serveur enregistrés ;
--     l'obligation est portée par l'API (étape 3 du déploiement). Appel actuel à 9 paramètres : inchangé.
--  5. music_marquer_recette(p_reference, p_motif) : seule voie pour déclarer une commande de recette
--     (EN_ATTENTE_PAIEMENT, jamais payée), irréversible, journalisée.
--  6. music_recette_journal : trace immuable des opérations de recette.
--  7. music_admin_brief_suivi : ajoute nature, paiement_nature, ref_wave_cle, cgv_version, cgv_acceptee_le (clés JSON additionnelles).
-- Aucun privilège direct sur les tables (RLS sans policy ; revoke y compris service_role), comme 020.

-- ── 1. Colonnes et contraintes ──────────────────────────────
alter table public.music_orders
  add column nature           text not null default 'commerciale',
  add column paiement_nature  text null,
  add column cgv_version      text null,
  add column cgv_acceptee_le  timestamptz null;

alter table public.music_orders
  add constraint music_orders_nature check (nature in ('commerciale', 'recette')),
  add constraint music_orders_paiement_nature check (paiement_nature is null or paiement_nature in ('reel', 'simule')),
  add constraint music_orders_paiement_coherent check (
    paiement_nature is null
    or (paiement_nature = 'reel'   and nature = 'commerciale' and ref_wave is not null and ref_wave !~* '^E2E-SIMULATION-')
    or (paiement_nature = 'simule' and nature = 'recette'     and ref_wave ~* '^E2E-SIMULATION-.+')
  ),
  add constraint music_orders_cgv_coherent check ((cgv_version is null) = (cgv_acceptee_le is null)),
  add constraint music_orders_cgv_format check (cgv_version is null or cgv_version ~ '^cgv-music-v[0-9]+-[0-9]{4}-[0-9]{2}$');

comment on column public.music_orders.nature is 'commerciale (défaut) ou recette (music_marquer_recette uniquement) ; une recette n''est jamais du chiffre d''affaires ni une livraison réelle.';
comment on column public.music_orders.paiement_nature is 'reel ou simule, posé à la confirmation ; null pour les commandes antérieures à cette migration.';

-- ── 1 bis. Règle centrale M1 (MUSIC-LAUNCH-07) : vente réelle ──
-- Seule qualification d'une vente réelle : nature commerciale ET paiement réel. Valeurs nulles (historique) = faux.
-- Tout traitement commercial (chiffre d'affaires, livraison commerciale, remboursement) doit lire cette colonne.
alter table public.music_orders
  add column vente_reelle boolean generated always as (coalesce(nature = 'commerciale' and paiement_nature = 'reel', false)) stored;
comment on column public.music_orders.vente_reelle is 'Règle centrale M1 : vrai si et seulement si nature = commerciale et paiement_nature = reel. Une recette (même PAYÉE) est toujours fausse.';

-- Une commande COMMERCIALE ne peut dépasser EN_ATTENTE_PAIEMENT (hors ANNULÉE) que par un paiement réel ;
-- exception : les commandes payées avant cette migration (historique, horodatage figé ici).
do $$ begin
  execute format(
    'alter table public.music_orders add constraint music_orders_vente_reelle_requise check ('
    -- Expression jamais NULL : un CHECK évalué à NULL est ACCEPTÉ (défaut trouvé par le banc LAUNCH-07, corrigé).
    || 'nature <> %L or statut in (%L, %L) or paiement_nature is not distinct from %L or coalesce(paye_le < %L::timestamptz, false))',
    'commerciale', 'EN_ATTENTE_PAIEMENT', 'ANNULÉE', 'reel', now());
end $$;

-- ── 1 ter. Barrière d'encaissement (MUSIC-LAUNCH-07) : FERMÉE par défaut ──
create table public.music_lancement (
  id                        boolean primary key default true check (id),
  encaissement_reel_ouvert  boolean not null default false,
  migration_appliquee_le    timestamptz not null default now(),
  modifie_le                timestamptz not null default now()
);
insert into public.music_lancement default values;
comment on table public.music_lancement is 'Ligne unique. encaissement_reel_ouvert = false : toute confirmation de paiement réel est refusée par la base. Bascule uniquement par music_encaissement_basculer, exécutable par une session d''administration de la base (aucun rôle API, ni service_role).';

create table public.music_lancement_journal (
  id        bigint generated always as identity primary key,
  action    text not null check (action in ('ouverture', 'fermeture')),
  decision  text not null check (length(btrim(decision)) between 3 and 200),
  par       text not null default current_user,
  cree_le   timestamptz not null default now()
);

alter table public.music_lancement enable row level security;
alter table public.music_lancement_journal enable row level security;
revoke all on table public.music_lancement, public.music_lancement_journal from public, anon, authenticated, service_role;
revoke all on sequence public.music_lancement_journal_id_seq from public, anon, authenticated, service_role;

create or replace function public.music_journal_immuable()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception '% est immuable (% refusé)', tg_table_name, tg_op;
end;
$$;
create trigger music_lancement_journal_immuable
  before update or delete on public.music_lancement_journal
  for each row execute function public.music_journal_immuable();
create or replace function public.music_lancement_ligne_unique()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'music_lancement : ligne unique (% refusé)', tg_op;
end;
$$;
create trigger music_lancement_ligne_unique
  before insert or delete on public.music_lancement
  for each row execute function public.music_lancement_ligne_unique();

-- État de la barrière (lecture), utilisé par la confirmation, le déclencheur et le suivi.
create or replace function public.music_encaissement_ouvert()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select encaissement_reel_ouvert from public.music_lancement where id), false)
$$;

-- Bascule : SECURITY INVOKER, donc soumise aux privilèges de l'appelant sur music_lancement (aucun pour les rôles API).
create or replace function public.music_encaissement_basculer(p_ouvrir boolean, p_decision text)
returns json language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_ouvrir is null or nullif(btrim(p_decision), '') is null then
    raise exception 'music_encaissement_basculer : ouverture (true/false) et référence de décision obligatoires';
  end if;
  update public.music_lancement set encaissement_reel_ouvert = p_ouvrir, modifie_le = now() where id;
  insert into public.music_lancement_journal (action, decision) values (case when p_ouvrir then 'ouverture' else 'fermeture' end, btrim(p_decision));
  return json_build_object('encaissement_reel_ouvert', p_ouvrir);
end;
$$;

-- Défense en profondeur : aucun chemin (RPC, SQL direct, ancienne fonction) ne peut poser un paiement réel barrière fermée.
create or replace function public.music_orders_barriere_encaissement()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.paiement_nature = 'reel'
     and (tg_op = 'INSERT' or old.paiement_nature is distinct from 'reel')
     and not public.music_encaissement_ouvert() then
    raise exception 'ENCAISSEMENT_FERME : confirmation de paiement réel refusée (barrière fermée)';
  end if;
  return new;
end;
$$;
create trigger music_orders_barriere_encaissement
  before insert or update of paiement_nature on public.music_orders
  for each row execute function public.music_orders_barriere_encaissement();

-- ── 2. Clé normalisée et unicité Wave ───────────────────────
create or replace function public.music_ref_wave_cle(p text)
returns text
language sql
immutable
strict
set search_path = pg_catalog
as $$ select upper(regexp_replace(btrim(p), '[[:space:]._-]', '', 'g')) $$;

create unique index music_orders_ref_wave_cle_unique
  on public.music_orders (public.music_ref_wave_cle(ref_wave))
  where ref_wave is not null and ref_wave !~* '^E2E-SIMULATION-';

-- ── 3. Journal des opérations de recette (immuable) ─────────
create table public.music_recette_journal (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.music_orders(id) on delete restrict,
  operation  text not null check (operation in ('marquage_recette', 'confirmation_simulee', 'classement_historique')),
  detail     text null check (detail is null or length(detail) <= 200),
  cree_le    timestamptz not null default now()
);
alter table public.music_recette_journal enable row level security;
revoke all on table public.music_recette_journal from public, anon, authenticated, service_role;
revoke all on sequence public.music_recette_journal_id_seq from public, anon, authenticated, service_role;

create or replace function public.music_recette_journal_immuable()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'music_recette_journal est immuable (% refusé)', tg_op;
end;
$$;
create trigger music_recette_journal_immuable
  before update or delete on public.music_recette_journal
  for each row execute function public.music_recette_journal_immuable();

-- ── 4. Déclarer une commande de recette ─────────────────────
create or replace function public.music_marquer_recette(p_reference text, p_motif text)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_motif text := nullif(btrim(p_motif), '');
begin
  if v_motif is null or length(v_motif) > 200 then
    return json_build_object('error', 'MOTIF_OBLIGATOIRE');
  end if;
  select o.id, o.reference, o.statut, o.nature, o.paye_le, o.ref_wave into v_order
    from public.music_orders o where o.reference = p_reference for update;
  if not found then
    return json_build_object('error', 'COMMANDE_INTROUVABLE');
  end if;
  if v_order.nature = 'recette' then
    return json_build_object('error', 'DEJA_RECETTE');
  end if;
  if v_order.statut <> 'EN_ATTENTE_PAIEMENT' or v_order.paye_le is not null or v_order.ref_wave is not null then
    return json_build_object('error', 'STATUT_INCOMPATIBLE', 'statut', v_order.statut);
  end if;
  update public.music_orders set nature = 'recette', maj_le = now() where id = v_order.id;
  insert into public.music_recette_journal (order_id, operation, detail) values (v_order.id, 'marquage_recette', v_motif);
  return json_build_object('reference', v_order.reference, 'nature', 'recette');
end;
$$;

-- ── 5. Confirmation de paiement (remplace la version 020) ───
drop function public.music_confirmer_paiement(text, text, text);
create function public.music_confirmer_paiement(
  p_reference   text,
  p_ref_wave    text,
  p_empreinte   text,
  p_simulation  boolean default false
)
returns json
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order      record;
  v_expire     timestamptz;
  v_ref        text := nullif(btrim(p_ref_wave), '');
  v_simulation boolean := coalesce(p_simulation, false);
  v_contrainte text;
begin
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then
    return json_build_object('error', 'EMPREINTE_INVALIDE');
  end if;
  if v_ref is null then
    return json_build_object('error', 'REF_WAVE_OBLIGATOIRE');
  end if;
  if length(v_ref) < 4 or length(v_ref) > 120 or v_ref ~ '[[:cntrl:]]' then
    return json_build_object('error', 'REF_WAVE_INVALIDE');
  end if;
  if v_simulation and v_ref !~* '^E2E-SIMULATION-.+' then
    return json_build_object('error', 'REF_SIMULATION_INVALIDE');
  end if;
  if not v_simulation and v_ref ~* '^E2E-|SIMULATION' then
    return json_build_object('error', 'REF_SIMULATION_INTERDITE');
  end if;

  select o.id, o.reference, o.statut, o.nature into v_order
    from public.music_orders o
   where o.reference = p_reference
   for update;
  if not found then
    return json_build_object('error', 'COMMANDE_INTROUVABLE');
  end if;
  if v_order.statut <> 'EN_ATTENTE_PAIEMENT' then
    return json_build_object('error', 'STATUT_INCOMPATIBLE', 'statut', v_order.statut);
  end if;
  if v_simulation and v_order.nature <> 'recette' then
    return json_build_object('error', 'COMMANDE_NON_RECETTE');
  end if;
  if not v_simulation and v_order.nature <> 'commerciale' then
    return json_build_object('error', 'COMMANDE_DE_RECETTE');
  end if;
  -- Barrière d'encaissement (MUSIC-LAUNCH-07) : aucun paiement réel tant qu'elle est fermée.
  if not v_simulation and not public.music_encaissement_ouvert() then
    return json_build_object('error', 'ENCAISSEMENT_FERME');
  end if;

  v_expire := now() + interval '60 days';
  begin
    update public.music_orders
       set statut = 'PAYÉE',
           paye_le = now(),
           ref_wave = v_ref,
           paiement_nature = case when v_simulation then 'simule' else 'reel' end,
           jeton_questionnaire_hash = p_empreinte,
           jeton_questionnaire_expire_le = v_expire,
           maj_le = now()
     where id = v_order.id;
  exception when unique_violation then
    get stacked diagnostics v_contrainte = constraint_name;
    if v_contrainte = 'music_orders_ref_wave_cle_unique' then
      return json_build_object('error', 'REF_WAVE_DEJA_UTILISEE');
    end if;
    return json_build_object('error', 'EMPREINTE_DEJA_UTILISEE');
  end;

  if v_simulation then
    insert into public.music_recette_journal (order_id, operation, detail)
    values (v_order.id, 'confirmation_simulee', left(v_ref, 120));
  end if;

  return json_build_object('reference', v_order.reference, 'statut', 'PAYÉE', 'expire_le', v_expire,
                           'paiement_nature', case when v_simulation then 'simule' else 'reel' end);
end;
$$;

-- ── 6. Création de commande (remplace la version 020) ───────
drop function public.music_creer_commande(uuid, text, text, text, text, text, text, text, date);
create function public.music_creer_commande(
  p_cle_idempotence      uuid,
  p_prenom               text,
  p_email                text,
  p_whatsapp             text,
  p_relation             text,
  p_relation_autre       text,
  p_beneficiaire_prenom  text,
  p_occasion             text,
  p_date_souhaitee       date,
  p_cgv_version          text default null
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

  if p_date_souhaitee is not null and p_date_souhaitee < current_date - 1 then
    return json_build_object('error', 'DATE_PASSEE');
  end if;

  begin
    insert into public.music_orders (cle_idempotence, relation, relation_autre,
                                     beneficiaire_prenom, occasion, date_souhaitee,
                                     cgv_version, cgv_acceptee_le)
    values (p_cle_idempotence, p_relation, nullif(p_relation_autre, ''),
            p_beneficiaire_prenom, p_occasion, p_date_souhaitee,
            nullif(btrim(p_cgv_version), ''), case when nullif(btrim(p_cgv_version), '') is null then null else now() end)
    returning id, reference into v_order_id, v_reference;

    insert into public.music_order_contacts (order_id, prenom, email, whatsapp)
    values (v_order_id, p_prenom, lower(p_email), p_whatsapp);
  exception
    when unique_violation then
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

-- ── 7. Suivi administratif (remplace la version 022, clés additionnelles) ──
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
  select o.id, o.reference, o.statut, o.paye_le, o.nature, o.paiement_nature, o.ref_wave, o.cgv_version, o.cgv_acceptee_le, o.vente_reelle
    into v_order from public.music_orders o where o.reference = p_reference;
  if not found then
    return json_build_object('error', 'COMMANDE_INTROUVABLE');
  end if;
  select b.* into v_brief from public.music_briefs b where b.order_id = v_order.id;
  return json_build_object(
    'reference', v_order.reference,
    'statut', v_order.statut,
    'paye_le', v_order.paye_le,
    'nature', v_order.nature,
    'paiement_nature', v_order.paiement_nature,
    'vente_reelle', v_order.vente_reelle,
    'encaissement_ouvert', public.music_encaissement_ouvert(),
    'ref_wave_cle', public.music_ref_wave_cle(v_order.ref_wave),
    'cgv_version', v_order.cgv_version,
    'cgv_acceptee_le', v_order.cgv_acceptee_le,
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

-- ── 8. Privilèges (exécution par service_role uniquement) ───
revoke all on function public.music_ref_wave_cle(text) from public, anon, authenticated;
revoke all on function public.music_recette_journal_immuable() from public, anon, authenticated, service_role;
revoke all on function public.music_marquer_recette(text, text) from public, anon, authenticated;
revoke all on function public.music_confirmer_paiement(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.music_creer_commande(uuid, text, text, text, text, text, text, text, date, text) from public, anon, authenticated;
revoke all on function public.music_admin_brief_suivi(text) from public, anon, authenticated;
revoke all on function public.music_journal_immuable() from public, anon, authenticated, service_role;
revoke all on function public.music_lancement_ligne_unique() from public, anon, authenticated, service_role;
revoke all on function public.music_encaissement_ouvert() from public, anon, authenticated, service_role;
revoke all on function public.music_encaissement_basculer(boolean, text) from public, anon, authenticated, service_role;
revoke all on function public.music_orders_barriere_encaissement() from public, anon, authenticated, service_role;
grant execute on function public.music_ref_wave_cle(text) to service_role;
grant execute on function public.music_marquer_recette(text, text) to service_role;
grant execute on function public.music_confirmer_paiement(text, text, text, boolean) to service_role;
grant execute on function public.music_creer_commande(uuid, text, text, text, text, text, text, text, date, text) to service_role;
grant execute on function public.music_admin_brief_suivi(text) to service_role;
