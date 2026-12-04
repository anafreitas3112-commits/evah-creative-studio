-- Fase 3: campos menores do app que não têm coluna própria (ex.: últimos ajustes pedidos),
-- para que nada se perca ao sair do navegador.
alter table agencia_estudio.campanhas add column if not exists extras jsonb not null default '{}';
alter table agencia_estudio.criativos add column if not exists extras jsonb not null default '{}';
