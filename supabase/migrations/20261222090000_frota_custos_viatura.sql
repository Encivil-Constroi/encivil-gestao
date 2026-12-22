-- Falha rápido em vez de ficar à espera de locks de tráfego em produção.
SET lock_timeout = '5s';

-- ================================================================
-- Frota — custos por viatura e gestão das oficinas
--   1. frota_atualizar_oficina: renomear e desativar oficinas (só por esta função; a "Oficina própria"
--      não se desativa nem deixa de ser interna). Acaba o UPDATE direto na tabela.
--   2. frota_historico_manutencoes: mostra o nome atual da oficina e diz se é a oficina própria
--      (o trabalho do mecânico fixo não tem custo: a UI deixa de o mostrar como "custo em falta").
--   3. frota_custo_viatura: num período, oficina (serviço externo + peças) + combustível, as leituras
--      de início e fim (para o custo por km/hora) e as faturas classificadas para a viatura.
-- APLICAR: SQL Editor do Supabase Dashboard, depois de 20261221120000 e depois de publicar o site
-- (o site sem esta migration mostra só os custos da oficina na ficha, como antes).
-- ================================================================

-- ── 1. Oficinas: alterar só pela função ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.frota_atualizar_oficina(p_id uuid, p_nome text, p_ativo boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ofi  public.frota_oficinas%ROWTYPE;
  v_nome text := btrim(COALESCE(p_nome, ''));
BEGIN
  IF NOT public.pode_escrever('frota') THEN
    RAISE EXCEPTION 'Sem permissão para alterar oficinas' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_ofi FROM public.frota_oficinas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Oficina não encontrada';
  END IF;
  IF length(v_nome) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Indique o nome da oficina (2 a 120 caracteres).' USING ERRCODE = '22023';
  END IF;
  IF v_ofi.interna AND NOT COALESCE(p_ativo, true) THEN
    RAISE EXCEPTION 'A oficina própria não pode ser desativada.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.frota_oficinas
     SET nome = v_nome, ativo = COALESCE(p_ativo, ativo)
   WHERE id = p_id
  RETURNING * INTO v_ofi;

  RETURN jsonb_build_object('id', v_ofi.id, 'nome', v_ofi.nome, 'interna', v_ofi.interna, 'ativo', v_ofi.ativo);
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_atualizar_oficina(uuid, text, boolean) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_atualizar_oficina(uuid, text, boolean) TO authenticated;

-- Sem UPDATE direto: impedia-se que alguém tornasse "interna" uma oficina externa (custos escondidos)
DROP POLICY IF EXISTS "frota_oficinas_update" ON public.frota_oficinas;
REVOKE UPDATE ON TABLE public.frota_oficinas FROM authenticated;

-- ── 2. Histórico: nome atual da oficina e se é a própria ────────────────────
DROP FUNCTION IF EXISTS public.frota_historico_manutencoes(uuid, date, date, integer);
CREATE FUNCTION public.frota_historico_manutencoes(
  p_veiculo_id uuid DEFAULT NULL, p_desde date DEFAULT NULL, p_ate date DEFAULT NULL, p_limite integer DEFAULT 500
) RETURNS TABLE (
  id uuid, veiculo_id uuid, veiculo_nome text, identificacao text, unidade_contador text,
  item_id uuid, item_rotulo text, descricao text, data date, km_na_altura numeric, custo numeric,
  oficina text, observacoes text, condutor_nome text,
  registado_por text, registado_em timestamptz, editado_por text, editado_em timestamptz,
  custo_pecas numeric, fatura_numero text, fatura_foto_path text, oficina_interna boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.veiculo_id, v.nome, v.identificacao, v.unidade_contador,
         m.item_id, i.rotulo, m.descricao, m.data, m.km_na_altura, m.custo,
         COALESCE(o.nome, m.oficina), m.observacoes, c.nome,
         public._nome_utilizador(m.criado_por), m.criado_em,
         CASE WHEN m.editado_em IS NOT NULL THEN public._nome_utilizador(m.editado_por) END, m.editado_em,
         COALESCE((SELECT SUM(p.quantidade * p.custo_unitario) FROM public.veiculo_manutencao_pecas p WHERE p.manutencao_id = m.id), 0),
         m.fatura_numero, m.fatura_foto_path, COALESCE(o.interna, false)
    FROM public.veiculo_manutencoes m
    JOIN public.comb_veiculos v ON v.id = m.veiculo_id
    LEFT JOIN public.frota_itens_catalogo i ON i.id = m.item_id
    LEFT JOIN public.colaboradores c ON c.id = m.condutor_id
    LEFT JOIN public.frota_oficinas o ON o.id = m.oficina_id
   WHERE public.auth_role() <> 'motorista'
     AND (p_veiculo_id IS NULL OR m.veiculo_id = p_veiculo_id)
     AND (p_desde IS NULL OR m.data >= p_desde)
     AND (p_ate   IS NULL OR m.data <= p_ate)
   ORDER BY m.data DESC, m.criado_em DESC
   LIMIT LEAST(GREATEST(COALESCE(p_limite, 500), 1), 2000)
$$;
REVOKE ALL     ON FUNCTION public.frota_historico_manutencoes(uuid, date, date, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_historico_manutencoes(uuid, date, date, integer) TO authenticated;

-- ── 3. Custo de uma viatura num período ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.frota_custo_viatura(p_veiculo_id uuid, p_desde date, p_ate date)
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

  WITH leituras AS (
    SELECT data, contador AS valor FROM public.comb_abastecimentos WHERE veiculo_id = p_veiculo_id AND contador IS NOT NULL
    UNION ALL SELECT data, km_na_altura FROM public.veiculo_manutencoes WHERE veiculo_id = p_veiculo_id AND km_na_altura IS NOT NULL
    UNION ALL SELECT data, km_na_altura FROM public.veiculo_checklists  WHERE veiculo_id = p_veiculo_id AND km_na_altura IS NOT NULL
    UNION ALL SELECT data, km           FROM public.veiculo_entregas    WHERE veiculo_id = p_veiculo_id
    UNION ALL SELECT (created_at AT TIME ZONE 'Europe/Lisbon')::date, km_registo
                FROM public.comb_veiculos WHERE id = p_veiculo_id AND km_registo IS NOT NULL
  ),
  manut AS (
    SELECT m.custo,
           (SELECT SUM(p.quantidade * p.custo_unitario) FROM public.veiculo_manutencao_pecas p WHERE p.manutencao_id = m.id) AS pecas
      FROM public.veiculo_manutencoes m
     WHERE m.veiculo_id = p_veiculo_id AND m.data BETWEEN p_desde AND p_ate
  ),
  comb AS (
    SELECT custo_total, litros FROM public.comb_abastecimentos
     WHERE veiculo_id = p_veiculo_id AND data BETWEEN p_desde AND p_ate
  ),
  faturas AS (
    SELECT f.id, f.fornecedor, f.numero_fatura, COALESCE(f.data_fatura, f.data_recepcao) AS data, SUM(l.total_linha) AS total
      FROM public.linhas_fatura l JOIN public.faturas_fornecedor f ON f.id = l.fatura_id
     WHERE l.destino = 'VIATURA' AND l.veiculo_id = p_veiculo_id
       AND COALESCE(f.data_fatura, f.data_recepcao) BETWEEN p_desde AND p_ate
     GROUP BY f.id, f.fornecedor, f.numero_fatura, COALESCE(f.data_fatura, f.data_recepcao)
  )
  SELECT jsonb_build_object(
    'oficina_externo', (SELECT COALESCE(SUM(custo), 0) FROM manut),
    'oficina_pecas',   (SELECT COALESCE(SUM(pecas), 0) FROM manut),
    'intervencoes',    (SELECT count(*)::int FROM manut),
    'combustivel',     (SELECT COALESCE(SUM(custo_total), 0) FROM comb),
    'litros',          (SELECT COALESCE(SUM(litros), 0) FROM comb),
    'abastecimentos',  (SELECT count(*)::int FROM comb),
    -- Leituras só sobem: a do início é a maior antes do período (ou a 1.ª dentro dele)
    'leitura_inicio',  COALESCE((SELECT MAX(valor) FROM leituras WHERE data < p_desde),
                                (SELECT MIN(valor) FROM leituras WHERE data BETWEEN p_desde AND p_ate)),
    'leitura_fim',     (SELECT MAX(valor) FROM leituras WHERE data <= p_ate),
    'unidade',         (SELECT unidade_contador FROM public.comb_veiculos WHERE id = p_veiculo_id),
    'faturas',         COALESCE((SELECT jsonb_agg(jsonb_build_object(
                         'fatura_id', id, 'fornecedor', fornecedor, 'numero', numero_fatura, 'data', data, 'total', total)
                         ORDER BY data DESC, id) FROM faturas), '[]'::jsonb)
  ) INTO v_resultado;

  RETURN v_resultado;
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_custo_viatura(uuid, date, date) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_custo_viatura(uuid, date, date) TO authenticated;

CREATE INDEX IF NOT EXISTS idx_comb_abastecimentos_veiculo_data ON public.comb_abastecimentos (veiculo_id, data);

-- ROLLBACK
-- DROP FUNCTION IF EXISTS public.frota_custo_viatura(uuid, date, date);
-- DROP FUNCTION IF EXISTS public.frota_atualizar_oficina(uuid, text, boolean);
-- DROP INDEX IF EXISTS public.idx_comb_abastecimentos_veiculo_data;
-- GRANT UPDATE ON TABLE public.frota_oficinas TO authenticated;
-- CREATE POLICY "frota_oficinas_update" ON public.frota_oficinas FOR UPDATE TO authenticated
--   USING ((SELECT public.pode_escrever('frota'))) WITH CHECK ((SELECT public.pode_escrever('frota')));
-- Repor frota_historico_manutencoes com a definição de 20261221120000 (DROP + CREATE, sem oficina_interna).
