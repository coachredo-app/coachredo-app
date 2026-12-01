-- FERMETURE de l'encaissement réel (retour à l'état fermé). Session d'administration. Usage : psql -v decision='<motif>' -f fermer-encaissement.sql
\if :{?decision}
\else
  \echo 'Variable decision obligatoire : STOP'
  \quit
\endif
begin;
select public.music_encaissement_basculer(false, :'decision');
select encaissement_reel_ouvert, modifie_le from public.music_lancement;
commit;
