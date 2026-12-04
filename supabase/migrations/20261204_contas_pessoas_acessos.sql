-- Contas compartilhadas entre os sistemas (Fase 2 do Evah Agência).
-- Uma conta (Supabase Auth) e uma senha por pessoa; as permissões ficam separadas
-- por sistema e unidade em contas.acessos. O Agência é o primeiro sistema a usar;
-- outros (ex.: evah_app) entram depois só com novas linhas em contas.acessos.
--
-- Separado de public.profiles de propósito: quem tem conta aqui não ganha acesso
-- aos dados do sistema antigo (mensagens, leads, integrações).
-- Só as Edge Functions leem e gravam (conexão direta ao banco); anon/authenticated não têm acesso
-- e o schema não é exposto na API REST.

create schema if not exists contas;
revoke all on schema contas from anon, authenticated;

-- Unidades/clientes. Cadastro próprio, independente de public.clinicas, para que
-- um cliente de fora da Evah possa existir aqui sem ser uma clínica Evah.
create table if not exists contas.unidades (
  slug       text primary key check (slug ~ '^[a-z0-9_]+$'),
  nome       text not null,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);
insert into contas.unidades (slug, nome) values ('indaiatuba', 'Emagrecentro Indaiatuba') on conflict (slug) do nothing;

-- Dados da pessoa. Campos novos (telefone, cargo, foto...) podem ser acrescentados aqui.
create table if not exists contas.pessoas (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  nome          text not null,
  email         text not null,
  ativo         boolean not null default true,   -- desligado: bloqueia todos os sistemas
  trocar_senha  boolean not null default true,   -- senha provisória: precisa criar a própria
  criado_em     timestamptz not null default now(),
  criado_por    uuid references auth.users(id) on delete set null,
  atualizado_em timestamptz not null default now(),
  ultimo_acesso timestamptz
);
create unique index if not exists pessoas_email_idx on contas.pessoas (lower(email));

-- O que cada pessoa pode fazer em cada sistema e unidade.
--   rede   -> todas as unidades (unidade vazia); troca de unidade e gerencia todas
--   admin  -> só a unidade indicada; gerencia a equipe dela
--   equipe -> só a unidade indicada; usa o sistema, não gerencia pessoas
create table if not exists contas.acessos (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references contas.pessoas(user_id) on delete cascade,
  sistema       text not null check (sistema ~ '^[a-z_]+$'),
  unidade       text references contas.unidades(slug),
  papel         text not null check (papel in ('rede','admin','equipe')),
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  criado_por    uuid references auth.users(id) on delete set null,
  atualizado_em timestamptz not null default now(),
  check ((papel = 'rede') = (unidade is null))
);
create unique index if not exists acessos_unico_idx on contas.acessos (user_id, sistema, coalesce(unidade, '*'));
create index if not exists acessos_sistema_unidade_idx on contas.acessos (sistema, unidade);

alter table contas.unidades enable row level security;
alter table contas.pessoas enable row level security;
alter table contas.acessos enable row level security;
revoke all on contas.unidades, contas.pessoas, contas.acessos from anon, authenticated;

comment on schema contas is 'Contas compartilhadas entre sistemas: uma senha por pessoa, permissões por sistema/unidade. Gerido pela Edge Function agencia-conta.';

-- Administrador que já usa o Agência hoje (conta existente no Supabase Auth).
insert into contas.pessoas (user_id, nome, email, ativo, trocar_senha)
select u.id, coalesce(p.full_name, u.email), u.email, true, false
from auth.users u join public.profiles p on p.id = u.id
join public.organizations o on o.id = p.organization_id
where o.slug = 'indaiatuba' and p.role = 'admin' and p.active
on conflict (user_id) do nothing;

insert into contas.acessos (user_id, sistema, unidade, papel)
select pe.user_id, 'agencia', 'indaiatuba', 'admin' from contas.pessoas pe
where not exists (select 1 from contas.acessos a where a.user_id = pe.user_id and a.sistema = 'agencia');
