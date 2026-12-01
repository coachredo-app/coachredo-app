-- OUVERTURE de l'encaissement réel (MUSIC-LAUNCH-07). UNIQUEMENT sur décision explicite écrite du QG APP 5 (et GO commercial QG Music).
-- Session d'administration de la base (aucun rôle API ne le peut). Usage : psql -v decision='<référence de la décision>' -f ouvrir-encaissement.sql
\if :{?decision}
\else
  \echo 'Variable decision obligatoire : STOP'
  \quit
\endif
begin;
select public.music_encaissement_basculer(true, :'decision');
select encaissement_reel_ouvert, modifie_le from public.music_lancement;
commit;
