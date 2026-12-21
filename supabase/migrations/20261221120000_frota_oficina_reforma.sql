-- Falha rápido em vez de ficar à espera de locks de tráfego em produção.
SET lock_timeout = '5s';

-- ================================================================
-- Frota — reforma da oficina (docs/superpowers/specs/2026-12-21-oficina-custos-design.md)
--   Cada euro da oficina passa a ter uma origem que se confere:
--   1. frota_oficinas: lista de oficinas (acaba o texto livre); "Oficina própria" interna
--      (o mecânico é fixo: sem custo-hora). Os nomes antigos entram na lista.
--   2. veiculo_manutencoes: oficina_id, fatura_numero, fatura_foto_path (foto no bucket frota-docs).
--   3. Peças do armazém: frota_registar_passagem dá saída de stock (subtipo VIATURA, sem obra)
--      pelo núcleo _registar_movimento_stock (lock, sem negativo, histórico) e guarda o custo do
--      artigo em veiculo_manutencao_pecas. Tudo numa transação: falhou uma peça, nada fica gravado.
--   4. Faturas: destino VIATURA com a viatura (linhas_fatura.veiculo_id). Não entra nos custos da
--      obra; aparece na Frota como conferência.
--   5. frota_custos_oficina = serviço externo + peças; frota_historico_manutencoes traz custo_pecas.
-- APLICAR: SQL Editor do Supabase Dashboard, depois de 20261221090000 e depois de publicar o site
-- (o site sem esta migration mantém o formulário antigo).
-- ================================================================

-- ── 1. Oficinas ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.frota_oficinas (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  nome       text        NOT NULL,
  interna    boolean     NOT NULL DEFAULT false,
  ativo      boolean     NOT NULL DEFAULT true,
  criado_por uuid        REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  criado_em  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_frota_oficina_nome CHECK (length(btrim(nome)) BETWEEN 2 AND 120)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_frota_oficinas_nome ON public.frota_oficinas (lower(btrim(nome)));

ALTER TABLE public.frota_oficinas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "frota_oficinas_select" ON public.frota_oficinas;
CREATE POLICY "frota_oficinas_select" ON public.frota_oficinas
  FOR SELECT TO authenticated USING ((SELECT public.auth_role()) <> 'motorista');
DROP POLICY IF EXISTS "frota_oficinas_insert" ON public.frota_oficinas;
CREATE POLICY "frota_oficinas_insert" ON public.frota_oficinas
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.pode_escrever('frota')) AND NOT interna);
DROP POLICY IF EXISTS "frota_oficinas_update" ON public.frota_oficinas;
CREATE POLICY "frota_oficinas_update" ON public.frota_oficinas
  FOR UPDATE TO authenticated USING ((SELECT public.pode_escrever('frota')))
  WITH CHECK ((SELECT public.pode_escrever('frota')));
GRANT SELECT, INSERT, UPDATE ON TABLE public.frota_oficinas TO authenticated;

INSERT INTO public.frota_oficinas (nome, interna, criado_por)
SELECT 'Oficina própria', true, NULL
 WHERE NOT EXISTS (SELECT 1 FROM public.frota_oficinas WHERE interna);

-- ── 2. Manutenções: oficina da lista e fatura ───────────────────────────────
ALTER TABLE public.veiculo_manutencoes
  ADD COLUMN IF NOT EXISTS oficina_id       uuid REFERENCES public.frota_oficinas(id),
  ADD COLUMN IF NOT EXISTS fatura_numero    text,
  ADD COLUMN IF NOT EXISTS fatura_foto_path text;

-- Nomes antigos (texto livre) entram na lista, agrupados sem olhar a maiúsculas/espaços
INSERT INTO public.frota_oficinas (nome, criado_por)
SELECT min(btrim(oficina)), NULL
  FROM public.veiculo_manutencoes
 WHERE length(btrim(COALESCE(oficina, ''))) >= 2
 GROUP BY lower(btrim(oficina))
ON CONFLICT DO NOTHING;

UPDATE public.veiculo_manutencoes m
   SET oficina_id = o.id
  FROM public.frota_oficinas o
 WHERE m.oficina_id IS NULL
   AND lower(btrim(m.oficina)) = lower(btrim(o.nome));

-- Foto da fatura no mesmo bucket e com a mesma regra das fotos do seguro/IPO
CREATE OR REPLACE FUNCTION public.foto_frota_doc_valida(p_nome text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (public.pode_escrever('frota') OR public.pode_escrever('combustivel'))
     AND p_nome ~ '^viaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(seguro_|ipo_|fatura_)[0-9]{1,16}\.(jpg|png|webp|heic|heif)$'
$$;
REVOKE ALL     ON FUNCTION public.foto_frota_doc_valida(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.foto_frota_doc_valida(text) TO authenticated;

-- ── 3. Peças do armazém ─────────────────────────────────────────────────────
ALTER TABLE public.movimentos_stock DROP CONSTRAINT IF EXISTS ck_mov_subtipo;
ALTER TABLE public.movimentos_stock ADD CONSTRAINT ck_mov_subtipo CHECK (
  subtipo IS NULL
  OR (tipo = 'entrada' AND subtipo IN ('COMPRA', 'DEVOLUCAO_OBRA', 'PROPRIO_ENCIVIL', 'ACERTO'))
  OR (tipo = 'saida'   AND subtipo IN ('OBRA', 'VENDA', 'QUEBRA', 'VIATURA'))
  OR (tipo = 'ajuste'  AND subtipo = 'INVENTARIO')
) NOT VALID;
ALTER TABLE public.movimentos_stock VALIDATE CONSTRAINT ck_mov_subtipo;

CREATE TABLE IF NOT EXISTS public.veiculo_manutencao_pecas (
  id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  manutencao_id  uuid          NOT NULL REFERENCES public.veiculo_manutencoes(id),
  veiculo_id     uuid          NOT NULL REFERENCES public.comb_veiculos(id),
  produto_id     uuid          NOT NULL REFERENCES public.produtos(id),
  quantidade     numeric(12,3) NOT NULL CHECK (quantidade > 0),
  custo_unitario numeric(12,4) NOT NULL CHECK (custo_unitario >= 0),  -- custo do artigo no momento da saída
  movimento_id   uuid          REFERENCES public.movimentos_stock(id),
  criado_por     uuid          REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  criado_em      timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_manutencao_pecas_manutencao ON public.veiculo_manutencao_pecas (manutencao_id);
CREATE INDEX IF NOT EXISTS idx_manutencao_pecas_veiculo    ON public.veiculo_manutencao_pecas (veiculo_id);

ALTER TABLE public.veiculo_manutencao_pecas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "frota_pecas_select" ON public.veiculo_manutencao_pecas;
CREATE POLICY "frota_pecas_select" ON public.veiculo_manutencao_pecas
  FOR SELECT TO authenticated USING ((SELECT public.auth_role()) <> 'motorista');
-- Escrita só por frota_registar_passagem (a saída de stock e a peça vão juntas)
REVOKE ALL    ON TABLE public.veiculo_manutencao_pecas FROM anon, authenticated;
GRANT  SELECT ON TABLE public.veiculo_manutencao_pecas TO authenticated;

-- Artigos que o mecânico pode tirar (o mecânico não lê o armazém inteiro)
CREATE OR REPLACE FUNCTION public.frota_pecas_disponiveis()
RETURNS TABLE (id uuid, codigo text, nome text, unidade text, stock_atual numeric, custo_unitario numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.pode_escrever('frota') THEN
    RAISE EXCEPTION 'Sem permissão para tirar peças do armazém' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT p.id, p.codigo::text, p.nome::text, p.unidade::text, p.stock_atual::numeric, COALESCE(p.custo_unitario, 0)::numeric
      FROM public.produtos p
     WHERE p.ativo AND p.stock_atual > 0
     ORDER BY p.nome, p.id;
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_pecas_disponiveis() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_pecas_disponiveis() TO authenticated;

-- ── 4. Passagem pela oficina numa só transação ──────────────────────────────
-- p_linhas: [{item_id?, descricao?, custo?, atualiza?, proxima_data?}] (uma manutenção por linha)
-- p_pecas:  [{produto_id, quantidade}] (ficam na 1.ª linha)
CREATE OR REPLACE FUNCTION public.frota_registar_passagem(
  p_veiculo_id       uuid,
  p_data             date,
  p_km               numeric,
  p_oficina_id       uuid,
  p_fatura_numero    text,
  p_fatura_foto_path text,
  p_observacoes      text,
  p_linhas           jsonb,
  p_pecas            jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_veiculo  public.comb_veiculos%ROWTYPE;
  v_oficina  public.frota_oficinas%ROWTYPE;
  v_linha    jsonb;
  v_peca     jsonb;
  v_ids      uuid[] := '{}';
  v_id       uuid;
  v_qtd      numeric;
  v_produto  public.produtos%ROWTYPE;
  v_mov      public.movimentos_stock%ROWTYPE;
  v_destino  text;
BEGIN
  IF NOT public.pode_escrever('frota') THEN
    RAISE EXCEPTION 'Sem permissão para registar manutenções' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_veiculo FROM public.comb_veiculos WHERE id = p_veiculo_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Viatura não encontrada';
  END IF;
  IF jsonb_typeof(p_linhas) IS DISTINCT FROM 'array' OR jsonb_array_length(p_linhas) = 0 THEN
    RAISE EXCEPTION 'Escolha pelo menos um trabalho';
  END IF;
  IF p_oficina_id IS NOT NULL THEN
    SELECT * INTO v_oficina FROM public.frota_oficinas WHERE id = p_oficina_id AND ativo;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Oficina não encontrada';
    END IF;
  END IF;
  IF p_fatura_foto_path IS NOT NULL AND p_fatura_foto_path !~ (
       '^viaturas/' || p_veiculo_id::text || '/fatura_[0-9]{1,16}\.(jpg|png|webp|heic|heif)$') THEN
    RAISE EXCEPTION 'Foto da fatura inválida para esta viatura';
  END IF;

  FOR v_linha IN SELECT value FROM jsonb_array_elements(p_linhas) AS t(value) LOOP
    v_id := public.registar_manutencao(
      p_veiculo_id,
      NULLIF(v_linha ->> 'item_id', '')::uuid,
      v_linha ->> 'descricao',
      p_data,
      p_km,
      NULLIF(v_linha ->> 'custo', '')::numeric,
      v_oficina.nome,
      p_observacoes,
      COALESCE((v_linha ->> 'atualiza')::boolean, false),
      NULLIF(v_linha ->> 'proxima_data', '')::date
    );
    UPDATE public.veiculo_manutencoes
       SET oficina_id = p_oficina_id,
           fatura_numero = NULLIF(btrim(p_fatura_numero), ''),
           fatura_foto_path = p_fatura_foto_path
     WHERE id = v_id;
    v_ids := v_ids || v_id;
  END LOOP;

  v_destino := 'Viatura ' || COALESCE(NULLIF(btrim(v_veiculo.identificacao), ''), v_veiculo.nome);
  FOR v_peca IN SELECT value FROM jsonb_array_elements(COALESCE(p_pecas, '[]'::jsonb)) AS t(value) LOOP
    v_qtd := NULLIF(v_peca ->> 'quantidade', '')::numeric;
    IF v_qtd IS NULL OR v_qtd <= 0 THEN
      RAISE EXCEPTION 'Quantidade inválida';
    END IF;
    SELECT * INTO v_produto FROM public.produtos WHERE id = (v_peca ->> 'produto_id')::uuid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Artigo não encontrado';
    END IF;
    v_mov := public._registar_movimento_stock(
      v_produto.id, 'saida', v_qtd, public._nome_utilizador(auth.uid()), v_destino,
      'Manutenção de ' || to_char(p_data, 'DD/MM/YYYY'), NULL, 'VIATURA', NULL, NULL, NULL, NULL, NULL
    );
    INSERT INTO public.veiculo_manutencao_pecas (manutencao_id, veiculo_id, produto_id, quantidade, custo_unitario, movimento_id)
    VALUES (v_ids[1], p_veiculo_id, v_produto.id, v_qtd, COALESCE(v_produto.custo_unitario, 0), v_mov.id);
  END LOOP;

  RETURN jsonb_build_object('ids', to_jsonb(v_ids));
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_registar_passagem(uuid, date, numeric, uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_registar_passagem(uuid, date, numeric, uuid, text, text, text, jsonb, jsonb) TO authenticated;

-- Corrigir oficina e fatura de uma manutenção já gravada (fica nas correções, como editar_manutencao)
CREATE OR REPLACE FUNCTION public.frota_editar_oficina_fatura(
  p_id uuid, p_oficina_id uuid, p_fatura_numero text, p_fatura_foto_path text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_antes   public.veiculo_manutencoes%ROWTYPE;
  v_oficina public.frota_oficinas%ROWTYPE;
BEGIN
  IF NOT public.pode_escrever('frota') THEN
    RAISE EXCEPTION 'Sem permissão para corrigir manutenções' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_antes FROM public.veiculo_manutencoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manutenção não encontrada';
  END IF;
  IF p_oficina_id IS NOT NULL THEN
    SELECT * INTO v_oficina FROM public.frota_oficinas WHERE id = p_oficina_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Oficina não encontrada';
    END IF;
  END IF;
  IF p_fatura_foto_path IS NOT NULL AND p_fatura_foto_path !~ (
       '^viaturas/' || v_antes.veiculo_id::text || '/fatura_[0-9]{1,16}\.(jpg|png|webp|heic|heif)$') THEN
    RAISE EXCEPTION 'Foto da fatura inválida para esta viatura';
  END IF;
  IF v_antes.oficina_id IS NOT DISTINCT FROM p_oficina_id
     AND v_antes.fatura_numero IS NOT DISTINCT FROM NULLIF(btrim(p_fatura_numero), '')
     AND v_antes.fatura_foto_path IS NOT DISTINCT FROM p_fatura_foto_path THEN
    RETURN;
  END IF;

  UPDATE public.veiculo_manutencoes
     SET oficina_id = p_oficina_id,
         oficina = CASE WHEN p_oficina_id IS NULL THEN NULL ELSE v_oficina.nome END,
         fatura_numero = NULLIF(btrim(p_fatura_numero), ''),
         fatura_foto_path = p_fatura_foto_path
   WHERE id = p_id;

  INSERT INTO public.veiculo_manutencao_edicoes (manutencao_id, antes, depois)
  VALUES (p_id,
    jsonb_build_object('oficina', v_antes.oficina, 'fatura_numero', v_antes.fatura_numero, 'fatura_foto_path', v_antes.fatura_foto_path),
    jsonb_build_object('oficina', CASE WHEN p_oficina_id IS NULL THEN NULL ELSE v_oficina.nome END,
                       'fatura_numero', NULLIF(btrim(p_fatura_numero), ''), 'fatura_foto_path', p_fatura_foto_path));
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_editar_oficina_fatura(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_editar_oficina_fatura(uuid, uuid, text, text) TO authenticated;

-- ── 5. Faturas: destino VIATURA ─────────────────────────────────────────────
ALTER TABLE public.linhas_fatura ADD COLUMN IF NOT EXISTS veiculo_id uuid REFERENCES public.comb_veiculos(id);
CREATE INDEX IF NOT EXISTS idx_linhas_fatura_veiculo ON public.linhas_fatura (veiculo_id) WHERE veiculo_id IS NOT NULL;

ALTER TABLE public.linhas_fatura DROP CONSTRAINT IF EXISTS linhas_fatura_destino_check;
ALTER TABLE public.linhas_fatura DROP CONSTRAINT IF EXISTS ck_linhas_fatura_destino;
ALTER TABLE public.linhas_fatura ADD CONSTRAINT ck_linhas_fatura_destino
  CHECK (destino IN ('ARMAZEM', 'OBRA', 'SERVICO', 'VIATURA', 'DESCONHECIDO'));
-- A extração pode trazer VIATURA de uma regra aprendida, ainda sem viatura: quem classifica escolhe-a
ALTER TABLE public.linhas_fatura DROP CONSTRAINT IF EXISTS ck_linhas_fatura_veiculo;
ALTER TABLE public.linhas_fatura ADD CONSTRAINT ck_linhas_fatura_veiculo
  CHECK (destino = 'VIATURA' OR veiculo_id IS NULL);

ALTER TABLE public.regras_classificacao DROP CONSTRAINT IF EXISTS regras_classificacao_destino_check;
ALTER TABLE public.regras_classificacao DROP CONSTRAINT IF EXISTS ck_regras_classificacao_destino;
ALTER TABLE public.regras_classificacao ADD CONSTRAINT ck_regras_classificacao_destino
  CHECK (destino IN ('ARMAZEM', 'OBRA', 'SERVICO', 'VIATURA', 'DESCONHECIDO'));

-- Igual a 20261028120400, mais a viatura das linhas VIATURA
CREATE OR REPLACE FUNCTION public._classificar_e_aprender_impl(
  p_fatura_id uuid,
  p_linhas    jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item           jsonb;
  v_fatura         public.faturas_fornecedor%ROWTYPE;
  v_descricao_norm text;
  v_destino        text;
  v_artigo_id      uuid;
  v_veiculo_id     uuid;
  v_confianca      numeric;
BEGIN
  SELECT * INTO v_fatura
  FROM   public.faturas_fornecedor
  WHERE  id = p_fatura_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fatura % não encontrada', p_fatura_id;
  END IF;
  IF v_fatura.estado NOT IN ('EXTRAIDA', 'CLASSIFICADA') THEN
    RAISE EXCEPTION 'A fatura está no estado % e já não pode ser classificada.', v_fatura.estado;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_linhas) AS t(value)
  LOOP
    v_destino    := v_item ->> 'destino';
    v_artigo_id  := NULLIF(v_item ->> 'artigo_id', '')::uuid;
    v_veiculo_id := CASE WHEN v_destino = 'VIATURA' THEN NULLIF(v_item ->> 'veiculo_id', '')::uuid END;
    v_confianca  := (v_item ->> 'confianca')::numeric;
    v_descricao_norm := NULL;

    IF v_destino = 'VIATURA' AND v_veiculo_id IS NULL THEN
      RAISE EXCEPTION 'Escolha a viatura das linhas com destino Viatura.';
    END IF;

    UPDATE public.linhas_fatura
    SET    destino    = v_destino,
           artigo_id  = v_artigo_id,
           veiculo_id = v_veiculo_id,
           confianca  = v_confianca
    WHERE  id = (v_item ->> 'id')::uuid
      AND  fatura_id = p_fatura_id
    RETURNING descricao_norm INTO v_descricao_norm;

    IF FOUND AND v_descricao_norm IS NOT NULL AND v_destino <> 'DESCONHECIDO' THEN
      INSERT INTO public.regras_classificacao
        (fornecedor, descricao_norm, destino, artigo_id, confianca, total_usos)
      VALUES (v_fatura.fornecedor, v_descricao_norm, v_destino, v_artigo_id,
              LEAST(0.99, COALESCE(v_confianca, 0.85)), 1)
      ON CONFLICT (fornecedor, descricao_norm) DO UPDATE SET
        destino    = EXCLUDED.destino,
        artigo_id  = EXCLUDED.artigo_id,
        confianca  = LEAST(0.99,
          (regras_classificacao.confianca * regras_classificacao.total_usos + EXCLUDED.confianca)
          / (regras_classificacao.total_usos + 1)),
        total_usos = regras_classificacao.total_usos + 1,
        updated_at = now();
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM public.linhas_fatura WHERE fatura_id = p_fatura_id AND destino = 'VIATURA' AND veiculo_id IS NULL) THEN
    RAISE EXCEPTION 'Escolha a viatura das linhas com destino Viatura.';
  END IF;

  UPDATE public.faturas_fornecedor
  SET    estado          = 'CLASSIFICADA',
         classificado_em = now(),
         updated_at      = now()
  WHERE  id = p_fatura_id;
END;
$$;
REVOKE ALL ON FUNCTION public._classificar_e_aprender_impl(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ── 6. Custos: serviço externo + peças; conferência com as faturas ──────────
CREATE OR REPLACE FUNCTION public.frota_custos_oficina(p_desde date, p_ate date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_resultado jsonb;
BEGIN
  IF public.auth_role() IS NULL OR public.auth_role() = 'motorista' THEN
    RAISE EXCEPTION 'Sem permissão para ver os custos da frota' USING ERRCODE = '42501';
  END IF;
  IF p_desde IS NULL OR p_ate IS NULL OR p_desde > p_ate THEN
    RAISE EXCEPTION 'Período inválido' USING ERRCODE = '22023';
  END IF;

  WITH pecas AS (
    SELECT p.manutencao_id, SUM(p.quantidade * p.custo_unitario) AS valor
      FROM public.veiculo_manutencao_pecas p
      JOIN public.veiculo_manutencoes m ON m.id = p.manutencao_id
     WHERE m.data BETWEEN p_desde AND p_ate
     GROUP BY p.manutencao_id
  ),
  m AS (
    SELECT m.veiculo_id, m.item_id, m.custo AS externo, COALESCE(pc.valor, 0) AS pecas,
           COALESCE(m.custo, 0) + COALESCE(pc.valor, 0) AS custo,
           (m.custo IS NULL AND pc.valor IS NULL AND COALESCE(o.interna, false) = false) AS sem_custo
      FROM public.veiculo_manutencoes m
      LEFT JOIN pecas pc ON pc.manutencao_id = m.id
      LEFT JOIN public.frota_oficinas o ON o.id = m.oficina_id
     WHERE m.data BETWEEN p_desde AND p_ate
  ),
  por_viatura AS (
    SELECT m.veiculo_id, v.nome, v.identificacao, SUM(m.custo) AS total, count(*)::int AS intervencoes
      FROM m JOIN public.comb_veiculos v ON v.id = m.veiculo_id
     GROUP BY m.veiculo_id, v.nome, v.identificacao
  ),
  por_tipo AS (
    SELECT m.item_id, COALESCE(i.rotulo, 'Outros trabalhos') AS rotulo, SUM(m.custo) AS total, count(*)::int AS intervencoes
      FROM m LEFT JOIN public.frota_itens_catalogo i ON i.id = m.item_id
     GROUP BY m.item_id, i.rotulo
  )
  SELECT jsonb_build_object(
    'total',        (SELECT COALESCE(SUM(custo), 0) FROM m),
    'externo',      (SELECT COALESCE(SUM(externo), 0) FROM m),
    'pecas',        (SELECT COALESCE(SUM(pecas), 0) FROM m),
    'intervencoes', (SELECT count(*)::int FROM m),
    'sem_custo',    (SELECT count(*)::int FROM m WHERE sem_custo),
    'faturas_viatura', (SELECT COALESCE(SUM(l.total_linha), 0)
                          FROM public.linhas_fatura l JOIN public.faturas_fornecedor f ON f.id = l.fatura_id
                         WHERE l.destino = 'VIATURA'
                           AND COALESCE(f.data_fatura, f.data_recepcao::date) BETWEEN p_desde AND p_ate),
    'por_viatura',  COALESCE((SELECT jsonb_agg(jsonb_build_object(
                      'veiculo_id', veiculo_id, 'nome', nome, 'identificacao', identificacao,
                      'total', total, 'intervencoes', intervencoes)
                      ORDER BY total DESC, identificacao, veiculo_id) FROM por_viatura), '[]'::jsonb),
    'por_tipo',     COALESCE((SELECT jsonb_agg(jsonb_build_object(
                      'item_id', item_id, 'rotulo', rotulo, 'total', total, 'intervencoes', intervencoes)
                      ORDER BY total DESC, rotulo) FROM por_tipo), '[]'::jsonb)
  ) INTO v_resultado;

  RETURN v_resultado;
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_custos_oficina(date, date) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_custos_oficina(date, date) TO authenticated;

-- Histórico com o custo das peças de cada linha (o tipo de retorno muda: DROP + CREATE)
DROP FUNCTION IF EXISTS public.frota_historico_manutencoes(uuid, date, date, integer);
CREATE FUNCTION public.frota_historico_manutencoes(
  p_veiculo_id uuid DEFAULT NULL, p_desde date DEFAULT NULL, p_ate date DEFAULT NULL, p_limite integer DEFAULT 500
) RETURNS TABLE (
  id uuid, veiculo_id uuid, veiculo_nome text, identificacao text, unidade_contador text,
  item_id uuid, item_rotulo text, descricao text, data date, km_na_altura numeric, custo numeric,
  oficina text, observacoes text, condutor_nome text,
  registado_por text, registado_em timestamptz, editado_por text, editado_em timestamptz,
  custo_pecas numeric, fatura_numero text, fatura_foto_path text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.veiculo_id, v.nome, v.identificacao, v.unidade_contador,
         m.item_id, i.rotulo, m.descricao, m.data, m.km_na_altura, m.custo,
         m.oficina, m.observacoes, c.nome,
         public._nome_utilizador(m.criado_por), m.criado_em,
         CASE WHEN m.editado_em IS NOT NULL THEN public._nome_utilizador(m.editado_por) END, m.editado_em,
         COALESCE((SELECT SUM(p.quantidade * p.custo_unitario) FROM public.veiculo_manutencao_pecas p WHERE p.manutencao_id = m.id), 0),
         m.fatura_numero, m.fatura_foto_path
    FROM public.veiculo_manutencoes m
    JOIN public.comb_veiculos v ON v.id = m.veiculo_id
    LEFT JOIN public.frota_itens_catalogo i ON i.id = m.item_id
    LEFT JOIN public.colaboradores c ON c.id = m.condutor_id
   WHERE public.auth_role() <> 'motorista'
     AND (p_veiculo_id IS NULL OR m.veiculo_id = p_veiculo_id)
     AND (p_desde IS NULL OR m.data >= p_desde)
     AND (p_ate   IS NULL OR m.data <= p_ate)
   ORDER BY m.data DESC, m.criado_em DESC
   LIMIT LEAST(GREATEST(COALESCE(p_limite, 500), 1), 2000)
$$;
REVOKE ALL     ON FUNCTION public.frota_historico_manutencoes(uuid, date, date, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_historico_manutencoes(uuid, date, date, integer) TO authenticated;

-- ROLLBACK
-- (as saídas de stock VIATURA já feitas ficam no histórico: movimentos_stock nunca se apaga;
--  para voltar atrás é preciso primeiro corrigir esses movimentos com entradas de acerto)
-- DROP FUNCTION IF EXISTS public.frota_registar_passagem(uuid, date, numeric, uuid, text, text, text, jsonb, jsonb);
-- DROP FUNCTION IF EXISTS public.frota_editar_oficina_fatura(uuid, uuid, text, text);
-- DROP FUNCTION IF EXISTS public.frota_pecas_disponiveis();
-- DROP TABLE IF EXISTS public.veiculo_manutencao_pecas;
-- ALTER TABLE public.veiculo_manutencoes DROP COLUMN IF EXISTS oficina_id, DROP COLUMN IF EXISTS fatura_numero,
--   DROP COLUMN IF EXISTS fatura_foto_path;
-- DROP TABLE IF EXISTS public.frota_oficinas;
-- ALTER TABLE public.linhas_fatura DROP CONSTRAINT IF EXISTS ck_linhas_fatura_veiculo;
-- ALTER TABLE public.linhas_fatura DROP COLUMN IF EXISTS veiculo_id;
-- ALTER TABLE public.linhas_fatura DROP CONSTRAINT IF EXISTS ck_linhas_fatura_destino;
-- ALTER TABLE public.linhas_fatura ADD CONSTRAINT linhas_fatura_destino_check CHECK (destino IN ('ARMAZEM','OBRA','SERVICO','DESCONHECIDO'));
-- ALTER TABLE public.regras_classificacao DROP CONSTRAINT IF EXISTS ck_regras_classificacao_destino;
-- ALTER TABLE public.regras_classificacao ADD CONSTRAINT regras_classificacao_destino_check CHECK (destino IN ('ARMAZEM','OBRA','SERVICO','DESCONHECIDO'));
-- ALTER TABLE public.movimentos_stock DROP CONSTRAINT IF EXISTS ck_mov_subtipo;
-- ALTER TABLE public.movimentos_stock ADD CONSTRAINT ck_mov_subtipo CHECK (subtipo IS NULL
--   OR (tipo = 'entrada' AND subtipo IN ('COMPRA','DEVOLUCAO_OBRA','PROPRIO_ENCIVIL','ACERTO'))
--   OR (tipo = 'saida' AND subtipo IN ('OBRA','VENDA','QUEBRA')) OR (tipo = 'ajuste' AND subtipo = 'INVENTARIO'));
-- Repor _classificar_e_aprender_impl, frota_custos_oficina, frota_historico_manutencoes e foto_frota_doc_valida
-- com as definições de 20261028120400, 20261221090000 e 20261002000000.
