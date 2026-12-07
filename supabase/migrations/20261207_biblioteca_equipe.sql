-- Biblioteca da equipe (07/12/2026, Ana): a gestão libera peças aprovadas da Evah Agência e cada pessoa da equipe
-- usa no próprio WhatsApp (status, clientes, respostas) pelo app Evah Atendimento. A Evah não posta nada sozinha.
create table if not exists agencia_estudio.equipe_conteudos (
  id uuid primary key default gen_random_uuid(),
  unidade text not null,
  criativo_id uuid,
  campanha_id uuid,
  campanha text,
  tipo text not null check (tipo in ('status', 'clientes', 'resposta')),
  canal text,
  titulo text,
  imagem_path text,
  texto_lead text,
  texto_casa text,
  ativo boolean not null default true,
  liberado_por uuid,
  liberado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (unidade, criativo_id)
);
create index if not exists equipe_conteudos_unidade on agencia_estudio.equipe_conteudos (unidade, ativo, liberado_em desc);

create table if not exists agencia_estudio.equipe_uso (
  id bigserial primary key,
  conteudo_id uuid not null references agencia_estudio.equipe_conteudos (id) on delete cascade,
  unidade text not null,
  usuario_id uuid not null,
  usuario_nome text,
  acao text not null check (acao in ('enviou', 'copiou', 'salvou', 'postei')),
  versao text check (versao in ('lead', 'casa')),
  em timestamptz not null default now()
);
create index if not exists equipe_uso_conteudo on agencia_estudio.equipe_uso (conteudo_id, em desc);
create index if not exists equipe_uso_unidade_dia on agencia_estudio.equipe_uso (unidade, em desc);

alter table agencia_estudio.equipe_conteudos enable row level security;
alter table agencia_estudio.equipe_uso enable row level security;
