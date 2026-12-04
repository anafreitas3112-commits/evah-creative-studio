-- Fase 3 do Evah Agência: os dados do app saem do navegador e passam a ficar no banco.
-- Schema próprio (agencia_estudio), separado do "agencia" da Evah Marketing.
-- Tudo é separado por unidade (contas.unidades). Só as Edge Functions leem e gravam
-- (conexão direta); anon/authenticated não têm acesso e o schema não é exposto na API REST.
-- Imagens ficam no espaço de arquivos privado "agencia-estudio"; no banco, só o caminho.

create schema if not exists agencia_estudio;
revoke all on schema agencia_estudio from anon, authenticated;
comment on schema agencia_estudio is 'Evah Agência: campanhas, criativos, produção, uso da IA, perfil da empresa e contas Meta por unidade.';

-- Atualiza "atualizado_em" sozinho.
create or replace function agencia_estudio.tocar() returns trigger language plpgsql set search_path = '' as $$
begin new.atualizado_em := now(); return new; end $$;

-- ---------------------------------------------------------------- perfil da empresa
-- O que já vem preenchido numa campanha nova da unidade.
create table if not exists agencia_estudio.perfil_empresa (
  unidade           text primary key references contas.unidades(slug),
  empresa           text not null,
  identidade_visual text not null default '',
  objetivo          text not null default 'Recomendar',
  divulgacao        text not null default 'Orgânico e pago',
  atualizado_em     timestamptz not null default now(),
  atualizado_por    uuid references auth.users(id) on delete set null
);
insert into agencia_estudio.perfil_empresa (unidade, empresa, identidade_visual, objetivo, divulgacao)
select 'indaiatuba', 'Emagrecentro Indaiatuba',
       'Fotografia natural, design clean e sofisticado. Acolhedor, profissional e confiável.', 'Recomendar', 'Orgânico e pago'
where exists (select 1 from contas.unidades where slug = 'indaiatuba')
on conflict (unidade) do nothing;

-- ---------------------------------------------------------------- contas Meta
-- Conta de anúncios da unidade e de onde vem o token:
--   origem 'evah'    -> token do cofre da Evah (dash.get_meta_token), pela unidade Evah em evah_unidade
--   origem 'propria' -> token num segredo próprio do Agência no cofre (nome em segredo)
create table if not exists agencia_estudio.meta_contas (
  id            bigint generated always as identity primary key,
  unidade       text not null references contas.unidades(slug),
  conta_id      text not null check (conta_id ~ '^[0-9]{5,20}$'),
  nome          text,
  origem        text not null check (origem in ('evah','propria')),
  evah_unidade  text,
  segredo       text,
  principal     boolean not null default false,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (unidade, conta_id),
  check ((origem = 'evah') = (evah_unidade is not null)),
  check ((origem = 'propria') = (segredo is not null))
);
create unique index if not exists meta_contas_principal_idx on agencia_estudio.meta_contas (unidade) where principal;
insert into agencia_estudio.meta_contas (unidade, conta_id, nome, origem, evah_unidade, principal)
select 'indaiatuba', '425016453817246', '[ON] INDAIATUBA | CA 7246 | PIX', 'evah', 'indaiatuba', true
where exists (select 1 from contas.unidades where slug = 'indaiatuba')
on conflict (unidade, conta_id) do nothing;

-- ---------------------------------------------------------------- campanhas
create table if not exists agencia_estudio.campanhas (
  id                  uuid primary key default gen_random_uuid(),
  unidade             text not null references contas.unidades(slug),
  nome                text,
  status              text not null default 'rascunho'
                      check (status in ('rascunho','em_revisao','estrategia_aprovada','em_producao','concluida','arquivada')),
  arquivada           boolean not null default false,
  -- solicitação (briefing)
  pedido              text not null default '',
  empresa             text not null default '',
  objetivo            text not null default '',
  divulgacao          text not null default '',
  identidade_visual   text not null default '',
  fatos               text not null default '',
  canais              text[] not null default '{}',
  referencia_foto     text,                       -- caminho no espaço de arquivos
  -- estratégia
  pesquisa            jsonb,                      -- {text, sources:[{url,title}]}
  plano               jsonb,                      -- nome, objetivo, público, conceito, oferta, período, perguntas, tarefas
  perguntas_respondidas boolean not null default false,
  estrategia_aprovada boolean not null default false,
  quantidades         jsonb not null default '{}',  -- quantos criativos de cada canal/formato
  multiformato        jsonb,                      -- configuração do lote: {count, targets}
  midia               jsonb,                      -- plano de mídia Meta
  versao              integer not null default 1, -- evita que uma gravação antiga apague uma nova
  criado_por          uuid references auth.users(id) on delete set null,
  criado_em           timestamptz not null default now(),
  atualizado_por      uuid references auth.users(id) on delete set null,
  atualizado_em       timestamptz not null default now()
);
create index if not exists campanhas_unidade_idx on agencia_estudio.campanhas (unidade, atualizado_em desc);

-- Um canal por linha, como saiu da estratégia.
create table if not exists agencia_estudio.campanha_canais (
  campanha_id uuid not null references agencia_estudio.campanhas(id) on delete cascade,
  ordem       smallint not null default 0,
  canal       text not null,
  abordagem   text not null default '',
  formatos    text[] not null default '{}',
  kpi         text not null default '',
  primary key (campanha_id, canal)
);

-- ---------------------------------------------------------------- criativos
create table if not exists agencia_estudio.criativos (
  id                  uuid primary key default gen_random_uuid(),
  campanha_id         uuid not null references agencia_estudio.campanhas(id) on delete cascade,
  unidade             text not null references contas.unidades(slug),
  ordem               integer not null default 0,
  canal               text not null,
  formato             text not null,
  titulo              text not null default '',
  subtitulo           text not null default '',
  cta                 text not null default '',
  copy                text not null default '',   -- legenda / texto da publicação / roteiro / anúncio Google
  visual              text not null default '',   -- descrição usada para gerar a foto
  observacoes         text not null default '',
  layout              jsonb,                      -- estilo e cores da arte
  foto                text,                       -- caminho da foto no espaço de arquivos
  conceito_id         uuid,                       -- lote multiformato
  conceito_numero     integer,
  mestre_multiformato boolean not null default false,
  aprovado            boolean not null default false,
  revisao             jsonb,                      -- nota, erros graves, melhorias, resumo
  refinamento         jsonb,                      -- relatório do último refinamento
  erro                text,
  versao              integer not null default 1,
  criado_por          uuid references auth.users(id) on delete set null,
  criado_em           timestamptz not null default now(),
  atualizado_por      uuid references auth.users(id) on delete set null,
  atualizado_em       timestamptz not null default now()
);
create index if not exists criativos_campanha_idx on agencia_estudio.criativos (campanha_id, ordem);

-- Versões anteriores de cada criativo (a função guarda no máximo 4 e apaga a foto das que saem).
create table if not exists agencia_estudio.criativos_versoes (
  id          bigint generated always as identity primary key,
  criativo_id uuid not null references agencia_estudio.criativos(id) on delete cascade,
  versao      integer not null,
  dados       jsonb not null,                     -- título, subtítulo, CTA, copy, layout, revisão… daquela versão
  foto        text,
  criado_por  uuid references auth.users(id) on delete set null,
  criado_em   timestamptz not null default now(),
  unique (criativo_id, versao)
);

-- ---------------------------------------------------------------- produção
-- Fila de geração e lotes multiformato, para retomar de onde parou.
create table if not exists agencia_estudio.producao (
  id            uuid primary key default gen_random_uuid(),
  campanha_id   uuid not null references agencia_estudio.campanhas(id) on delete cascade,
  tipo          text not null check (tipo in ('criativo','conceito')),
  ordem         integer not null default 0,
  canal         text,
  formato       text,
  conceito_numero integer,
  alvos         jsonb,                            -- conceito: formatos de destino e o estado de cada adaptação
  estado        text not null default 'aguardando' check (estado in ('aguardando','gerando','pronto','falhou')),
  erro          text,
  criativo_id   uuid references agencia_estudio.criativos(id) on delete set null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists producao_campanha_idx on agencia_estudio.producao (campanha_id, ordem);

-- ---------------------------------------------------------------- uso da IA
create table if not exists agencia_estudio.uso_ia (
  id             bigint generated always as identity primary key,
  em             timestamptz not null default now(),
  unidade        text references contas.unidades(slug),
  user_id        uuid references auth.users(id) on delete set null,
  campanha_id    uuid references agencia_estudio.campanhas(id) on delete set null,
  acao           text not null,                   -- plan, creative, design, audit, reference, image, research, refine_copy
  modelo         text,
  sucesso        boolean not null,
  erro           text,
  duracao_ms     integer,
  tokens_entrada integer,
  tokens_saida   integer,
  imagens        integer,
  custo_usd      numeric(12,6)                    -- estimado
);
create index if not exists uso_ia_unidade_idx on agencia_estudio.uso_ia (unidade, em desc);

-- ---------------------------------------------------------------- gatilhos e acesso
do $$ declare t text; begin
  foreach t in array array['perfil_empresa','meta_contas','campanhas','criativos','producao'] loop
    execute format('drop trigger if exists tocar on agencia_estudio.%I', t);
    execute format('create trigger tocar before update on agencia_estudio.%I for each row execute function agencia_estudio.tocar()', t);
  end loop;
end $$;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'agencia_estudio' loop
    execute format('alter table agencia_estudio.%I enable row level security', t);
    execute format('revoke all on agencia_estudio.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on function agencia_estudio.tocar() from public, anon, authenticated;

-- ---------------------------------------------------------------- espaço de arquivos
-- Privado, sem regras de acesso: só as Edge Functions (service role) leem e gravam,
-- e entregam as imagens à página por links temporários.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agencia-estudio', 'agencia-estudio', false, 10485760, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;
