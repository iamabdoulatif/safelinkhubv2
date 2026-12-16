-- Flux de paiement du portail déjà baqué dans login.html sur le routeur. Null =
-- jamais re-posé depuis ce correctif → la synchro re-pousse le portail (bouton
-- « Payer » direct, sans code SMS) une fois, puis enregistre la version. Miroir
-- de la migration embarquée 0029_portal_flow_version.
alter table routers add column if not exists portal_flow_version text;
