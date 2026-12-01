-- ROLLBACK de la migration L08 — MUSIC-LAUNCH-09. Sur GO explicite uniquement.
-- PRÉALABLE OBLIGATOIRE : l'API sans L08 est de nouveau en service (sinon toute création répond 503).
-- Retire la RPC et les deux tables L08 ; aucune table ni fonction Music existante touchée ; aucune commande affectée.
-- Ensuite : precheck-limite-debit.sql redevient conforme et son empreinte égale celle d'avant la migration.
begin;
drop function public.music_limite_debit_verifier(text, integer, integer);
drop table public.music_limite_debit;
drop table public.music_limite_debit_sel;
notify pgrst, 'reload schema';
commit;
