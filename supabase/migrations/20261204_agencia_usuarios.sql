-- Fase 2: cadastro próprio de usuários do Evah Agência.
-- Separado de public.profiles de propósito: quem usa o Agência não ganha acesso
-- aos dados do sistema antigo (mensagens, leads, integrações).
-- Só as Edge Functions (service role) leem e gravam aqui; anon/authenticated não têm acesso.

create table if not exists agencia.usuarios (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  unidade       text not null,
  nome          text not null,
  email         text not null,
  papel         text not null default 'admin' check (papel in ('admin')),
  ativo         boolean not null default true,
  trocar_senha  boolean not null default true,
  criado_em     timestamptz not null default now(),
  criado_por    uuid references auth.users(id) on delete set null,
  atualizado_em timestamptz not null default now(),
  ultimo_acesso timestamptz
);

create index if not exists usuarios_unidade_idx on agencia.usuarios (unidade);

alter table agencia.usuarios enable row level security;
revoke all on agencia.usuarios from anon, authenticated;

comment on table agencia.usuarios is 'Usuários do Evah Agência (login próprio, separado do app Evah e de public.profiles). Gerido pela Edge Function agencia-conta.';

-- Administrador que já usa o Agência hoje (conta existente no Supabase Auth).
insert into agencia.usuarios (user_id, unidade, nome, email, papel, ativo, trocar_senha)
select u.id, 'indaiatuba', coalesce(p.full_name, u.email), u.email, 'admin', true, false
from auth.users u join public.profiles p on p.id = u.id
join public.organizations o on o.id = p.organization_id
where o.slug = 'indaiatuba' and p.role = 'admin' and p.active
on conflict (user_id) do nothing;
