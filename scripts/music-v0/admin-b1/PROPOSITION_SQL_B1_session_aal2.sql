-- ============================================================
-- B1 — PROPOSITION SQL, NON NUMÉROTÉE (migration 041 non réservée)
-- ============================================================
-- Conception : SECURITY DEFINER (corrige la proposition précédente SECURITY INVOKER,
-- incompatible avec K1-c/K1-d : `authenticated` ne possède aucun droit SELECT sur
-- `auth.sessions`). Propriétaire par défaut = `postgres` (exécutant réel de toute
-- migration, cf. Stratégie B) — `postgres` possède déjà SELECT sur `auth.sessions`
-- (K1-c/K1-g) : AUCUN élargissement de privilège sur `auth.sessions` n'est nécessaire
-- ni introduit par cette proposition.
--
-- Aucun paramètre : impossible de cibler un autre utilisateur que l'appelant. La
-- liaison utilisateur/session est strictement dérivée du JWT de la requête courante
-- (`auth.uid()`, `auth.jwt() ->> 'session_id'`) — jamais d'une valeur transmise par le
-- client. Les DEUX doivent correspondre à la même ligne (défense en profondeur).
--
-- Refus par défaut : `aal = 'aal2'` est une égalité stricte — un `aal` NULL ou `aal1`
-- échoue cette condition et la fonction renvoie `false` (jamais `true` par défaut).
--
-- `not_after` : `s.not_after is null or now() < s.not_after` — NULL signifie « aucune
-- limite posée », donc accès toléré sur ce seul critère (pas un refus, pas une erreur).
-- Cohérent avec K3-a (existe_not_after=false observé sur l'hébergé à ce jour) et avec la
-- conception déjà retenue dans ADMIN_02J_COMPLEMENT_CONCEPTION_LEVEE_RESERVES_B1.md.
--
-- search_path verrouillé (`pg_catalog, auth`) — toute référence est par ailleurs déjà
-- qualifiée par son schéma, en défense supplémentaire contre une substitution d'objet.
--
-- Révocation explicite : EXECUTE retiré de PUBLIC, accordé uniquement à `authenticated`
-- (jamais `anon`, jamais `service_role` qui n'en a pas besoin — l'appel se fait depuis le
-- Server Action sous le jeton de l'admin, pas sous la clé service_role).

create or replace function public.music_admin_session_aal2()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, auth
as $$
  select exists (
    select 1
    from auth.sessions s
    where s.id = (auth.jwt() ->> 'session_id')::uuid
      and s.user_id = auth.uid()
      and s.aal = 'aal2'
      and (s.not_after is null or now() < s.not_after)
  );
$$;

-- Correction du 23/12 : l'ACL PAR DÉFAUT du schéma public (confirmée réelle K4-a1, 02K-R1)
-- accorde EXECUTE à anon ET service_role sur toute fonction nouvellement créée — un simple
-- REVOKE FROM PUBLIC ne les retire PAS (il ne retire que le pseudo-rôle PUBLIC). Sans les
-- deux lignes explicites ci-dessous, service_role (et anon) garderaient EXECUTE sur B1
-- malgré le REVOKE FROM PUBLIC — vérifié et reproduit sur banc local (T-B1-10bis).
revoke all on function public.music_admin_session_aal2() from public;
revoke all on function public.music_admin_session_aal2() from anon;
revoke all on function public.music_admin_session_aal2() from service_role;
grant execute on function public.music_admin_session_aal2() to authenticated;

-- Rien de ce qui précède n'a été exécuté. Proposition documentaire, pour revue
-- indépendante (précondition n°6 du contrat P3 v3.1) puis GO de branchement distinct
-- (précondition n°7) — migration 041 reste NON RÉSERVÉE tant que ce GO n'est pas donné.
