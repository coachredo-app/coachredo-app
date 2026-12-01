#!/usr/bin/env bash
# Banc de la migration candidate NNN_music_v0_wave_cgv_recette (MUSIC-LAUNCH-04) sur PostgreSQL JETABLE et local.
# Socket Unix uniquement (listen_addresses=''), aucune connexion à Supabase, aucun Docker.
# Lit les migrations 020, 021, 022, 029 et le stub du dépôt en LECTURE SEULE.
# Usage : run-db-test-wave-cgv.sh <racine coachredo-app> <dossier C2 coachredo-app> <dossier de travail neuf>
set -euo pipefail
REPO="$1"; C2="$2"; TMP="$3"
PGBIN="${PGBIN:-/Applications/Postgres.app/Contents/Versions/latest/bin}"
PORT="${PORT:-54391}"
mkdir "$TMP"
trap '"$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true' EXIT
"$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
"$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
P=("$PGBIN/psql" -h "$TMP" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1)
M="$REPO/supabase/migrations"; MIG="$C2/supabase/migrations/NNN_music_v0_wave_cgv_recette.sql"; PROD="$C2/scripts/music-v0/production"
echo "PostgreSQL : $("$PGBIN/postgres" --version)"
ROLES_CREES=0
base() {
  "${P[@]}" -c "create database $1" postgres
  # Les rôles sont globaux au serveur : le stub complet pour la première base, sans « create role » ensuite.
  if [ "$ROLES_CREES" = 0 ]; then "${P[@]}" -d "$1" -f "$REPO/scripts/music-v0/supabase-stub.sql" >/dev/null; ROLES_CREES=1
  else grep -v '^create role' "$REPO/scripts/music-v0/supabase-stub.sql" | "${P[@]}" -d "$1" >/dev/null; fi
  for f in "$M/020_music_v0_commandes.sql" "$M/021_music_v0_questionnaire.sql" "$M/022_music_v0_brief.sql" "$M/029_music_brief_recit_narratif.sql"; do "${P[@]}" -d "$1" -f "$f" >/dev/null; done
}
q() { "${P[@]}" -d "$1" -t -A -c "$2"; }
cree() { q "$1" "select (public.music_creer_commande(gen_random_uuid(), 'Test', 'test@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null))->>'reference'"; }
h() { printf '%s' "$1" | shasum -a 256 | cut -d' ' -f1; }
verdict() { local f; f=$(printf '%s\n' "$2" | grep -c '|f$' || true); local t; t=$(printf '%s\n' "$2" | grep -c '|t$' || true); echo "$1 : $t conforme(s), $f non conforme(s)"; [ "$f" = 0 ] && [ "$t" -gt 0 ]; }

echo "── 1. Base « c2 » : 020→029 puis commandes historiques fictives (avant migration)"
base c2
H1=$(cree c2); H2=$(cree c2); H3=$(cree c2); H4=$(cree c2); H5=$(cree c2)
q c2 "select public.music_confirmer_paiement('$H1', 'E2E-SIMULATION-SANS-PAIEMENT', '$(h h1)')" >/dev/null
q c2 "select public.music_confirmer_paiement('$H2', 'E2E-SIMULATION-SANS-PAIEMENT', '$(h h2)')" >/dev/null
q c2 "select public.music_confirmer_paiement('$H3', 'T_HISTO_0001', '$(h h3)')" >/dev/null
q c2 "select public.music_confirmer_paiement('$H4', null, '$(h h4)')" >/dev/null
echo "   historiques : $H1 $H2 (simulations E2E), $H3 (réelle), $H4 (payée sans référence), $H5 (en attente)"
q c2 "create schema banc; create table banc.hist(ref text); insert into banc.hist values ('$H1'),('$H2'),('$H3'),('$H4'),('$H5');
      create table banc.empreinte as select md5(string_agg(reference || statut || coalesce(ref_wave, '∅'), ',' order by reference)) empreinte from public.music_orders where reference in (select ref from banc.hist);" >/dev/null

echo "── 2. Precheck (lecture seule)"
PRE=$("${P[@]}" -d c2 -t -A -f "$PROD/precheck-wave-cgv.sql"); verdict "   precheck" "$(printf '%s\n' "$PRE" | head -9)"
E_PRE=$(printf '%s\n' "$PRE" | grep -E '^[0-9a-f]{32}\|' | cut -d'|' -f1)

echo "── 3. Migration (une transaction)"
"${P[@]}" -d c2 -1 -f "$MIG" >/dev/null && echo "   migration appliquée"

echo "── 4. Postcheck (lecture seule)"
POST=$("${P[@]}" -d c2 -t -A -f "$PROD/postcheck-wave-cgv.sql"); verdict "   postcheck" "$(printf '%s\n' "$POST" | head -15)"
E_POST=$(printf '%s\n' "$POST" | grep -E '^[0-9a-f]{32}\|' | cut -d'|' -f1)
[ -n "$E_PRE" ] && [ "$E_PRE" = "$E_POST" ] && echo "PASS  empreinte de l'état identique avant / après migration" || { echo "ÉCHEC empreinte de l'état"; exit 1; }

echo "── 5. Tests fonctionnels C2 (barrière d'encaissement OUVERTE pour ces tests uniquement)"
q c2 "select public.music_encaissement_basculer(true, 'banc : tests C2')" >/dev/null
"${P[@]}" -d c2 -t -A -f "$C2/scripts/music-v0/migration-wave-cgv.test.sql"

echo "── 6. Concurrence : 10 commandes, même référence Wave, confirmations simultanées"
REFS=(); for i in $(seq 1 10); do REFS+=("$(cree c2)"); done
for i in $(seq 0 9); do q c2 "select coalesce((public.music_confirmer_paiement('${REFS[$i]}', 'T_CONCURRENCE_01', '$(h conc$i)'))->>'error', 'OK')" >> "$TMP/conc" & done; wait
OK=$(grep -c '^OK$' "$TMP/conc" || true); DEJA=$(grep -c '^REF_WAVE_DEJA_UTILISEE$' "$TMP/conc" || true)
[ "$OK" = 1 ] && [ "$DEJA" = 9 ] && echo "PASS  concurrence : 1 confirmation acceptée, 9 REF_WAVE_DEJA_UTILISEE" || { echo "ÉCHEC concurrence : $OK OK, $DEJA refus"; exit 1; }
N=$(q c2 "select count(*) from public.music_orders where public.music_ref_wave_cle(ref_wave) = 'TCONCURRENCE01'"); [ "$N" = 1 ] && echo "PASS  concurrence : une seule commande porte la référence" || { echo "ÉCHEC concurrence : $N commandes"; exit 1; }

echo "── 6b. Barrière d'encaissement : fermeture après les tests C2, puis tests adverses LAUNCH-07"
q c2 "select public.music_encaissement_basculer(false, 'banc : fin des tests C2')" >/dev/null
F=$(cree c2); V=$(q c2 "select coalesce((public.music_confirmer_paiement('$F', 'T_APRES_FERMETURE', '$(h af)'))->>'error', 'OK')")
[ "$V" = "ENCAISSEMENT_FERME" ] && echo "PASS  barrière refermée : paiement réel refusé (ENCAISSEMENT_FERME)" || { echo "ÉCHEC barrière refermée : $V"; exit 1; }
"${P[@]}" -d c2 -t -A -f "$C2/scripts/music-v0/migration-launch07.test.sql"

echo "── 6c. Barrière CGV E6 (script séparé)"
A=$(cree c2); [[ "$A" =~ ^CRM-[0-9]{5}$ ]] && echo "PASS  E6 inactive : création sans CGV acceptée (compatibilité de l'API actuelle)" || { echo "ÉCHEC avant E6"; exit 1; }
"${P[@]}" -d c2 -f "$PROD/activer-barriere-cgv.sql" >/dev/null && echo "   E6 activée"
V=$(q c2 "select coalesce((public.music_creer_commande(gen_random_uuid(), 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null))->>'error', 'OK')")
[ "$V" = "DONNEES_INVALIDES" ] && echo "PASS  E6 : création à 9 paramètres (sans CGV) refusée → DONNEES_INVALIDES" || { echo "ÉCHEC E6 sans CGV : $V"; exit 1; }
V=$(q c2 "select coalesce((public.music_creer_commande(gen_random_uuid(), 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, null))->>'error', 'OK')")
[ "$V" = "DONNEES_INVALIDES" ] && echo "PASS  E6 : création avec p_cgv_version nul refusée" || { echo "ÉCHEC E6 cgv nul : $V"; exit 1; }
V=$(q c2 "select coalesce((public.music_creer_commande(gen_random_uuid(), 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, '   '))->>'error', 'OK')")
[ "$V" = "DONNEES_INVALIDES" ] && echo "PASS  E6 : création avec version CGV vide refusée" || { echo "ÉCHEC E6 cgv vide : $V"; exit 1; }
V=$(q c2 "select (public.music_creer_commande(gen_random_uuid(), 'Test', 't@exemple.invalid', '+221700000000', 'Mon père', null, 'Fictif', 'Hommage', null, 'cgv-music-v0-2026-10'))->>'reference'")
[[ "$V" =~ ^CRM-[0-9]{5}$ ]] && [ "$(q c2 "select cgv_acceptee_le is not null from public.music_orders where reference = '$V'")" = t ] && echo "PASS  E6 : création avec CGV acceptée, version et horodatage serveur enregistrés" || { echo "ÉCHEC E6 avec CGV"; exit 1; }
V=$(q c2 "select coalesce((public.music_annuler_commande('$A', 'banc E6'))->>'error', 'OK')")
[ "$V" = "OK" ] && echo "PASS  E6 : commande antérieure sans CGV toujours modifiable (annulation)" || { echo "ÉCHEC E6 historique : $V"; exit 1; }
V=$(q c2 "select coalesce((public.music_questionnaire_envoyer('$(h h4)', '{}'::jsonb, 'v0-test'))->>'error', 'OK')")
[ "$V" = "OK" ] && echo "PASS  E6 : commande historique payée sans CGV : parcours poursuivi (questionnaire)" || { echo "ÉCHEC E6 historique questionnaire : $V"; exit 1; }
if "${P[@]}" -d c2 -f "$PROD/activer-barriere-cgv.sql" >/dev/null 2>&1; then echo "ÉCHEC E6 activée deux fois"; exit 1; else echo "PASS  E6 : seconde activation refusée (STOP)"; fi
"${P[@]}" -d c2 -f "$PROD/desactiver-barriere-cgv.sql" >/dev/null
B=$(cree c2); [[ "$B" =~ ^CRM-[0-9]{5}$ ]] && echo "PASS  E6 désactivée : retour à l'état antérieur (création sans CGV acceptée)" || { echo "ÉCHEC désactivation E6"; exit 1; }
"${P[@]}" -d c2 -f "$PROD/activer-barriere-cgv.sql" >/dev/null && echo "   E6 réactivée (pour le test du rollback)"
VB=$("${P[@]}" -d c2 -t -A -f "$PROD/verifier-barrieres.sql")
printf '%s\n' "$VB" | grep -q '^encaissement_reel_ouvert|false$' && printf '%s\n' "$VB" | grep -q '^service_role_peut_basculer|false$' && printf '%s\n' "$VB" | grep -q '^service_role_ecrit_music_lancement|false$' \
  && printf '%s\n' "$VB" | grep -q '^barriere_cgv_E6|CHECK' && echo "PASS  verifier-barrieres.sql : encaissement fermé, aucun droit de bascule pour service_role, E6 active" || { echo "ÉCHEC vérification des barrières"; printf '%s\n' "$VB"; exit 1; }

echo "── 7. Classement des recettes historiques (script séparé)"
"${P[@]}" -d c2 -f "$PROD/classer-recettes-historiques.sql" >/dev/null 2>&1
R=$(q c2 "select string_agg(reference || ':' || nature || ':' || statut, ' ' order by reference) from public.music_orders where reference in ('CRM-00005', 'CRM-00006')")
J=$(q c2 "select count(*) from public.music_recette_journal where operation = 'classement_historique'")
[ "$R" = "CRM-00005:recette:PAYÉE CRM-00006:recette:PAYÉE" ] && [ "$J" = 2 ] && echo "PASS  CRM-00005 et CRM-00006 classées en recette, statuts inchangés, 2 lignes de journal" || { echo "ÉCHEC classement : $R / $J"; exit 1; }
"${P[@]}" -d c2 -f "$PROD/classer-recettes-historiques.sql" >/dev/null 2>&1
J2=$(q c2 "select count(*) from public.music_recette_journal where operation = 'classement_historique'"); [ "$J2" = 2 ] && echo "PASS  classement rejoué : aucun effet supplémentaire" || { echo "ÉCHEC rejeu du classement"; exit 1; }

echo "── 8. Rollback"
"${P[@]}" -d c2 -f "$PROD/rollback-wave-cgv.sql" >/dev/null
S=$(q c2 "select string_agg(p.oid::regprocedure::text, ' ' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('music_confirmer_paiement', 'music_creer_commande', 'music_marquer_recette')")
[ "$S" = "music_confirmer_paiement(text,text,text) music_creer_commande(uuid,text,text,text,text,text,text,text,date)" ] && echo "PASS  rollback : signatures 020 restaurées, music_marquer_recette retirée" || { echo "ÉCHEC rollback : $S"; exit 1; }
X=$(cree c2); V=$(q c2 "select coalesce((public.music_confirmer_paiement('$X', null, '$(h rb)'))->>'statut', 'ERR')")
[ "$V" = "PAYÉE" ] && echo "PASS  rollback : comportement 020 rétabli (confirmation sans référence de nouveau acceptée)" || { echo "ÉCHEC rollback comportement"; exit 1; }
C=$(q c2 "select count(*) from information_schema.columns where table_name = 'music_orders' and column_name in ('nature', 'paiement_nature', 'cgv_version', 'cgv_acceptee_le')")
[ "$C" = 4 ] && [ "$(q c2 "select to_regclass('public.music_orders_ref_wave_cle_unique') is null")" = t ] && echo "PASS  rollback : données conservées (4 colonnes, journal), index retiré" || { echo "ÉCHEC rollback données"; exit 1; }
K=$(q c2 "select (select count(*) from pg_trigger where tgname = 'music_orders_barriere_encaissement') || '/' || (select count(*) from pg_constraint where conname in ('music_orders_vente_reelle_requise', 'music_orders_cgv_obligatoire')) || '/' || (to_regclass('public.music_lancement_journal') is not null)")
[ "$K" = "0/0/true" ] && echo "PASS  rollback LAUNCH-07 : déclencheur, contrainte M1 et E6 retirés ; journal de barrière conservé" || { echo "ÉCHEC rollback LAUNCH-07 : $K"; exit 1; }

echo "── 9. Doublon préexistant : precheck non conforme et migration refusée en bloc"
base doublon
D1=$(cree doublon); D2=$(cree doublon)
q doublon "select public.music_confirmer_paiement('$D1', 'T_ABC_123', '$(h d1)')" >/dev/null
q doublon "select public.music_confirmer_paiement('$D2', 't-abc 123', '$(h d2)')" >/dev/null
PRE2=$("${P[@]}" -d doublon -t -A -f "$PROD/precheck-wave-cgv.sql")
printf '%s\n' "$PRE2" | grep -q 'Aucun doublon de référence Wave normalisée (hors E2E-SIMULATION-)|f' && echo "PASS  precheck : doublon détecté (non conforme)" || { echo "ÉCHEC precheck doublon"; exit 1; }
if "${P[@]}" -d doublon -1 -f "$MIG" >/dev/null 2>&1; then echo "ÉCHEC migration acceptée malgré le doublon"; exit 1; fi
[ "$(q doublon "select count(*) from information_schema.columns where table_name = 'music_orders' and column_name = 'nature'")" = 0 ] && [ "$(q doublon "select count(*) from pg_proc where proname = 'music_marquer_recette'")" = 0 ] && echo "PASS  migration refusée en bloc : aucun objet créé (transaction annulée)" || { echo "ÉCHEC annulation incomplète"; exit 1; }

echo "BANC TERMINÉ — toutes les étapes PASS"
