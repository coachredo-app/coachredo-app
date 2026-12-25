-- ============================================================
-- Migration 041 — B1 : défense en profondeur AAL2/not_after (Music Admin)
-- ============================================================
-- Corps fonctionnel et ACL STRICTEMENT IDENTIQUES à la proposition déjà auditée et
-- qualifiée (PROPOSITION_SQL_B1_session_aal2.sql, empreinte SHA-256 :
-- 7fd61ba2274a47e94bc2d34d506217b0915ee8cf2d1cbce35fe17cc508263ac4). AUCUNE
-- modification de la logique SQL — seule la discipline opérationnelle d'exécution
-- change (transaction explicite, CREATE sans OR REPLACE, rechargement PostgREST).
-- À exécuter uniquement après 00_precheck_041 (Bloc A, et Bloc B si nécessaire)
-- entièrement conforme.
--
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
--
-- search_path verrouillé (`pg_catalog, auth`) — toute référence est par ailleurs déjà
-- qualifiée par son schéma, en défense supplémentaire contre une substitution d'objet.
--
-- CREATE FUNCTION SANS « OR REPLACE » : si une fonction de ce nom est apparue depuis
-- le précheck (race condition), l'instruction échoue avec une erreur explicite au lieu
-- d'écraser silencieusement un objet existant — toute la transaction est alors annulée
-- automatiquement (atomicité), rien n'est appliqué à moitié.

begin;
set local statement_timeout = '5s';
set local lock_timeout = '1s';

create function public.music_admin_session_aal2()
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

-- ACL explicite : l'ACL PAR DÉFAUT du schéma public (confirmée réelle K4-a1, 02K-R1)
-- accorde EXECUTE à anon ET service_role sur toute fonction nouvellement créée — un
-- simple REVOKE FROM PUBLIC ne les retire PAS. Sans les deux lignes explicites
-- ci-dessous, service_role (et anon) garderaient EXECUTE malgré le REVOKE FROM PUBLIC
-- — vérifié et reproduit sur banc local (T-B1-10bis).
revoke all on function public.music_admin_session_aal2() from public;
revoke all on function public.music_admin_session_aal2() from anon;
revoke all on function public.music_admin_session_aal2() from service_role;
grant execute on function public.music_admin_session_aal2() to authenticated;

-- Rechargement du cache de schéma PostgREST — sans cela, la fonction pourrait rester
-- invisible aux appels RPC jusqu'au prochain rechargement naturel.
notify pgrst, 'reload schema';

commit;
