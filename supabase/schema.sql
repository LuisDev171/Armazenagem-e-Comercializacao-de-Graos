-- Armazenagem e Comercialização de Grãos | esquema do banco (Supabase / Postgres)
-- Como usar: Supabase > SQL Editor > cole tudo > Run.
-- Cada propriedade é isolada: ninguém enxerga dados de outra propriedade (RLS).

create table if not exists public.propriedades (
  id uuid primary key default gen_random_uuid(),
  nome text not null default 'Minha propriedade',
  criado_em timestamptz not null default now()
);

create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  nome text not null default '',
  role text not null default 'dono' check (role in ('dono','gerente','campo')),
  criado_em timestamptz not null default now()
);

create table if not exists public.locais (
  id uuid primary key,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  nome text not null,
  tipo text not null default 'Armazém' check (tipo in ('Silo','Armazém','Silo bolsa','Armazém de terceiros')),
  capacidade numeric(14,2) not null default 0 check (capacidade >= 0),
  ativo boolean not null default true,
  obs text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

-- O estoque de cada local e cultura NÃO é gravado: o app calcula (entradas − vendas − perdas) a partir destes movimentos.
create table if not exists public.movimentos (
  id uuid primary key,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  local_id uuid not null references public.locais(id),
  tipo text not null check (tipo in ('entrada','venda','perda')),
  data date not null,
  cultura text not null,
  sacas numeric(14,2) not null check (sacas > 0),
  umidade numeric(4,1) not null default 0 check (umidade >= 0 and umidade <= 40),
  preco numeric(12,2) not null default 0 check (preco >= 0),
  comprador text not null default '',
  doc text not null default '',
  descricao text not null default '',
  obs text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists locais_sync on public.locais (propriedade_id, updated_at);
create index if not exists movimentos_sync on public.movimentos (propriedade_id, updated_at);
create index if not exists movimentos_local on public.movimentos (local_id, data);

-- Funções auxiliares (security definer evita recursão nas políticas)
create or replace function public.minha_propriedade() returns uuid
language sql stable security definer set search_path = public as
$$ select propriedade_id from public.perfis where id = auth.uid() $$;

create or replace function public.meu_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.perfis where id = auth.uid() $$;

-- updated_at sempre vem do servidor (resolve relógio errado no celular)
create or replace function public.carimbo() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists locais_carimbo on public.locais;
create trigger locais_carimbo before insert or update on public.locais for each row execute function public.carimbo();
drop trigger if exists movimentos_carimbo on public.movimentos;
create trigger movimentos_carimbo before insert or update on public.movimentos for each row execute function public.carimbo();

-- Novo usuário: cria a propriedade dele (dono) ou entra numa existente se foi convidado.
-- Convite: ao criar o usuário no painel, preencha "User Metadata" com
--   {"propriedade_id":"<uuid>","role":"campo","nome":"João"}
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as
$$
declare pid uuid; r text; n text;
begin
  n := coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1));
  if (new.raw_user_meta_data->>'propriedade_id') is not null then
    pid := (new.raw_user_meta_data->>'propriedade_id')::uuid;
    r := coalesce(new.raw_user_meta_data->>'role','campo');
    if r not in ('gerente','campo') then r := 'campo'; end if;   -- convite nunca cria dono
    if not exists (select 1 from public.propriedades where id = pid) then
      raise exception 'propriedade do convite não existe';
    end if;
  else
    insert into public.propriedades (nome) values ('Propriedade de ' || n) returning id into pid;
    r := 'dono';
  end if;
  insert into public.perfis (id, propriedade_id, nome, role) values (new.id, pid, n, r);
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users for each row execute function public.novo_usuario();

-- RLS
alter table public.propriedades enable row level security;
alter table public.perfis enable row level security;
alter table public.locais enable row level security;
alter table public.movimentos enable row level security;

drop policy if exists prop_ler on public.propriedades;
create policy prop_ler on public.propriedades for select using (id = public.minha_propriedade());
drop policy if exists prop_editar on public.propriedades;
create policy prop_editar on public.propriedades for update using (id = public.minha_propriedade() and public.meu_role() = 'dono');

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select using (propriedade_id = public.minha_propriedade());

drop policy if exists lc_ler on public.locais;
create policy lc_ler on public.locais for select using (propriedade_id = public.minha_propriedade());
-- Só dono e gerente cadastram e editam os locais de armazenagem.
drop policy if exists lc_inserir on public.locais;
create policy lc_inserir on public.locais for insert with check (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'));
drop policy if exists lc_editar on public.locais;
create policy lc_editar on public.locais for update using (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'))
  with check (propriedade_id = public.minha_propriedade());

drop policy if exists mv_ler on public.movimentos;
create policy mv_ler on public.movimentos for select using (propriedade_id = public.minha_propriedade());
-- O perfil campo (recebimento) lança só entrada de grão, sem preço. Vendas e perdas são do dono e do gerente.
drop policy if exists mv_inserir on public.movimentos;
create policy mv_inserir on public.movimentos for insert with check (
  propriedade_id = public.minha_propriedade()
  and (public.meu_role() in ('dono','gerente') or (public.meu_role() = 'campo' and tipo = 'entrada' and preco = 0)));
drop policy if exists mv_editar on public.movimentos;
create policy mv_editar on public.movimentos for update using (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'))
  with check (propriedade_id = public.minha_propriedade());

-- Nunca apagamos de verdade: a exclusão é "deleted = true", para sincronizar com os aparelhos.
-- Sem política de DELETE = ninguém consegue apagar linhas pela API.
