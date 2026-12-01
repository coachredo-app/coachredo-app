#!/usr/bin/env bash
# Banc de la migration candidate NNN_music_v0_limite_debit_commandes (MUSIC-LAUNCH-08) — PostgreSQL JETABLE, socket local,
# sans Docker ni réseau. Lit 020, 021, 022, 029 et le stub du dépôt en LECTURE SEULE.
# Usage : run-db-test-limite-debit.sh <racine coachredo-app> <dossier L08 coachredo-app> <dossier de travail neuf, chemin court>
set -euo pipefail
REPO="$1"; L08="$2"; TMP="$3"
PGBIN="${PGBIN:-/Applications/Postgres.app/Contents/Versions/latest/bin}"; PORT="${PORT:-54392}"
mkdir "$TMP"
trap '"$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true' EXIT
"$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
"$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
P=("$PGBIN/psql" -h "$TMP" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1 -d l08)
"$PGBIN/psql" -h "$TMP" -p "$PORT" -U postgres -X -q -c "create database l08" postgres
M="$REPO/supabase/migrations"
for f in "$REPO/scripts/music-v0/supabase-stub.sql" "$M/020_music_v0_commandes.sql" "$M/021_music_v0_questionnaire.sql" "$M/022_music_v0_brief.sql" "$M/029_music_brief_recit_narratif.sql"; do "${P[@]}" -f "$f" >/dev/null; done
q() { "${P[@]}" -t -A -c "$1"; }
n=0; e=0; ok() { if [ "${2:-0}" = 1 ]; then n=$((n+1)); echo "PASS  $1"; else e=$((e+1)); echo "ÉCHEC $1 ${3:-}"; fi; }
V="public.music_limite_debit_verifier"
AVANT=$(q "select md5(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid), '' order by 1)) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'music_%'")

"${P[@]}" -1 -f "$L08/supabase/migrations/NNN_music_v0_limite_debit_commandes.sql" >/dev/null && echo "   migration appliquée (une transaction)"
APRES=$(q "select md5(string_agg(p.oid::regprocedure::text || pg_get_functiondef(p.oid), '' order by 1)) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'music_%' and p.proname <> 'music_limite_debit_verifier'")
ok "fonctions Music existantes strictement inchangées (définitions identiques)" $([ "$AVANT" = "$APRES" ] && echo 1)

# 1. Seuil : 5 acceptées puis refus
R=""; for i in 1 2 3 4 5 6; do R="$R$(q "select ($V('203.0.113.10', 5, 600))->>'autorise'")"; done
ok "1. même adresse : 5 requêtes acceptées, la 6e refusée" $([ "$R" = "truetruetruetruetruefalse" ] && echo 1) "($R)"
W=$(q "select ($V('203.0.113.10', 5, 600))->>'reessayer_dans'"); ok "1. refus : délai de nouvel essai entre 1 et 600 s ($W s)" $([ "$W" -ge 1 ] && [ "$W" -le 600 ] && echo 1)
N=$(q "select count(*) from public.music_limite_debit"); ok "1. les requêtes refusées ne sont pas enregistrées (5 lignes)" $([ "$N" = 5 ] && echo 1) "($N)"
ok "1. autre adresse indépendante : acceptée" $([ "$(q "select ($V('203.0.113.11', 5, 600))->>'autorise'")" = true ] && echo 1)
# 2. Concurrence : 20 appels simultanés, même adresse
for i in $(seq 1 20); do q "select ($V('198.51.100.7', 5, 600))->>'autorise'" >> "$TMP/conc" & done; wait
A=$(grep -c '^true$' "$TMP/conc" || true); F=$(grep -c '^false$' "$TMP/conc" || true)
ok "2. 20 appels simultanés (même adresse) : exactement 5 acceptés, 15 refusés" $([ "$A" = 5 ] && [ "$F" = 15 ] && echo 1) "($A / $F)"
# 3. Fenêtre glissante
R=$(q "select string_agg(($V('192.0.2.50', 2, 2))->>'autorise', ',' order by g) from generate_series(1, 3) g")
q "select pg_sleep(2.2)" >/dev/null
R2=$(q "select ($V('192.0.2.50', 2, 2))->>'autorise'")
ok "3. fenêtre de 2 s, limite 2 : accepté, accepté, refusé ; de nouveau accepté après la fenêtre" $([ "$R" = "true,true,false" ] && [ "$R2" = true ] && echo 1) "($R / $R2)"
# 4. Adresse absente ou illisible : jamais exemptée
R=""; for a in "null" "''" "'   '"; do for i in 1 2; do R="$R$(q "select ($V($a, 3, 600))->>'autorise'")"; done; done
ok "4. adresse absente, vide ou blanche : clé commune limitée (3 acceptées sur 6)" $([ "$R" = "truetruetruefalsefalsefalse" ] && echo 1) "($R)"
# 5. Paramètres invalides
ok "5. paramètres invalides refusés (limite 0, fenêtre 0, fenêtre > 1 jour)" $([ "$(q "select (($V('x', 0, 600))->>'error') || (($V('x', 5, 0))->>'error') || (($V('x', 5, 90000))->>'error')")" = "PARAMETRES_INVALIDESPARAMETRES_INVALIDESPARAMETRES_INVALIDES" ] && echo 1)
# 6. Confidentialité et droits
ok "6. aucune adresse IP en clair en base (clés = empreintes hexadécimales de 64 caractères)" $([ "$(q "select count(*) from public.music_limite_debit where cle !~ '^[0-9a-f]{64}$' or cle like '%203.0.113%'")" = 0 ] && echo 1)
G=$(q "select has_function_privilege('anon', '$V(text,integer,integer)', 'EXECUTE')::int + has_function_privilege('authenticated', '$V(text,integer,integer)', 'EXECUTE')::int")
S=$(q "select has_function_privilege('service_role', '$V(text,integer,integer)', 'EXECUTE')")
T=$(q "select count(*) from information_schema.role_table_grants where table_name in ('music_limite_debit', 'music_limite_debit_sel') and grantee in ('anon', 'authenticated', 'service_role')")
ok "6. anon / authenticated : aucune exécution ; service_role : exécution ; aucun droit direct sur les tables (sel compris)" $([ "$G" = 0 ] && [ "$S" = t ] && [ "$T" = 0 ] && echo 1) "($G/$S/$T)"
R=$("${P[@]}" -t -A -c "set role service_role; select ($V('203.0.113.99', 5, 600))->>'autorise';" 2>&1 || true)
ok "6. appel effectif en tant que service_role : accepté (SECURITY DEFINER)" $([ "$R" = true ] && echo 1) "($R)"
# 7. Nettoyage borné
q "insert into public.music_limite_debit (cle, vu_le) select repeat('a', 64), now() - interval '2 days' from generate_series(1, 50)" >/dev/null
q "select $V('203.0.113.200', 5, 600)" >/dev/null
ok "7. lignes de plus d'un jour supprimées au fil des appels" $([ "$(q "select count(*) from public.music_limite_debit where vu_le < now() - interval '1 day'")" = 0 ] && echo 1)
# 8. Sans effet sur les commandes
ok "8. aucune commande créée ni séquence CRM consommée par la limitation" $([ "$(q "select count(*) from public.music_orders")" = 0 ] && echo 1)
# 9. Retrait possible sans effet sur Music
"${P[@]}" -c "begin; drop function public.music_limite_debit_verifier(text, integer, integer); drop table public.music_limite_debit, public.music_limite_debit_sel; rollback;" >/dev/null
ok "9. retrait (rollback) possible : objets indépendants des tables Music" 1
echo "BILAN L08 SQL : $n PASS / $e ÉCHEC"; [ "$e" = 0 ]
