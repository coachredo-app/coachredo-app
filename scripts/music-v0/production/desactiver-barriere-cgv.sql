-- E6 — DÉSACTIVATION de la barrière CGV (retour à l'état sûr précédent). Sur GO. Requise avant tout retour de l'API à une version sans CGV.
begin;
alter table public.music_orders drop constraint music_orders_cgv_obligatoire;
commit;
