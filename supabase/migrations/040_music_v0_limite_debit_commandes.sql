-- ============================================================
-- Music V0 — limitation de débit de POST /api/music/commandes (MUSIC-LAUNCH-08)
-- CANDIDAT — NON APPLIQUÉ. Numéro « NNN » à attribuer par le QG APP 5 (indépendant de C2 / L07).
-- ============================================================
-- Stockage partagé entre toutes les instances Vercel : la base Supabase existante (aucun service, abonnement
-- ni secret nouveau). Fenêtre GLISSANTE exacte : au plus p_limite requêtes acceptées sur les p_fenetre_s dernières
-- secondes pour une même adresse. Atomicité : verrou consultatif de transaction par clé (sérialise les appels
-- concurrents d'une même adresse, quelle que soit l'instance). Les requêtes refusées ne sont pas enregistrées.
-- Confidentialité : l'adresse IP n'est jamais stockée en clair, seulement SHA-256(sel || adresse), sel aléatoire
-- généré dans la base (aucune variable d'environnement). Lignes de plus d'un jour supprimées au fil de l'eau.
-- Aucune table ni fonction Music existante n'est modifiée. Additive : supprimable sans effet sur les commandes.

create table public.music_limite_debit_sel (
  id   boolean primary key default true check (id),
  sel  text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into public.music_limite_debit_sel default values;

create table public.music_limite_debit (
  id     bigint generated always as identity primary key,
  cle    text not null,
  vu_le  timestamptz not null default clock_timestamp()
);
create index music_limite_debit_cle_vu_le on public.music_limite_debit (cle, vu_le);

alter table public.music_limite_debit_sel enable row level security;
alter table public.music_limite_debit enable row level security;
revoke all on table public.music_limite_debit_sel, public.music_limite_debit from public, anon, authenticated, service_role;
revoke all on sequence public.music_limite_debit_id_seq from public, anon, authenticated, service_role;

create or replace function public.music_limite_debit_verifier(p_adresse text, p_limite integer, p_fenetre_s integer)
returns json
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_cle      text;
  v_n        integer;
  v_plus_ancien timestamptz;
  v_maintenant  timestamptz;
begin
  if p_limite is null or p_limite < 1 or p_limite > 1000 or p_fenetre_s is null or p_fenetre_s < 1 or p_fenetre_s > 86400 then
    return json_build_object('error', 'PARAMETRES_INVALIDES');
  end if;
  -- Adresse absente ou illisible : regroupée sous une clé unique (jamais exemptée de limitation).
  v_cle := encode(sha256(convert_to((select sel from public.music_limite_debit_sel where id)
             || coalesce(nullif(left(btrim(p_adresse), 64), ''), 'adresse-inconnue'), 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended('music_limite_debit:' || v_cle, 0));
  v_maintenant := clock_timestamp();
  select count(*), min(vu_le) into v_n, v_plus_ancien
    from public.music_limite_debit
   where cle = v_cle and vu_le > v_maintenant - make_interval(secs => p_fenetre_s);
  if v_n >= p_limite then
    return json_build_object('autorise', false,
      'reessayer_dans', greatest(1, ceil(extract(epoch from (v_plus_ancien + make_interval(secs => p_fenetre_s) - v_maintenant)))::integer));
  end if;
  insert into public.music_limite_debit (cle, vu_le) values (v_cle, v_maintenant);
  -- Nettoyage borné (toutes clés) : lignes de plus d'un jour.
  delete from public.music_limite_debit
   where id in (select id from public.music_limite_debit where vu_le < v_maintenant - interval '1 day' limit 200);
  return json_build_object('autorise', true, 'restant', p_limite - v_n - 1);
end;
$$;

revoke all on function public.music_limite_debit_verifier(text, integer, integer) from public, anon, authenticated;
grant execute on function public.music_limite_debit_verifier(text, integer, integer) to service_role;
