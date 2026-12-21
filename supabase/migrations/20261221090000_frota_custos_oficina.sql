-- Falha rápido em vez de ficar à espera de locks de tráfego em produção.
SET lock_timeout = '5s';

-- ================================================================
-- Frota — custos da oficina (plano docs/plans/2026-12-18-oficina-e-custos.md, 21/12)
--   frota_custos_oficina(desde, ate): total das manutenções no período (limites incluídos),
--   por viatura e por tipo do catálogo (trabalho avulso = "Outros trabalhos"), e quantas
--   intervenções não têm custo indicado. Agrega no servidor: uma linha, sem o corte de
--   1000 linhas do PostgREST. Leitura: as mesmas pessoas que veem o histórico (todos menos
--   o motorista). Só leitura; não muda tabelas nem policies.
-- APLICAR: SQL Editor do Supabase Dashboard, depois de publicar o site (o site sem esta
-- função esconde o bloco de custos e continua a funcionar).
-- ================================================================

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

  WITH m AS (
    SELECT m.veiculo_id, m.item_id, m.custo
      FROM public.veiculo_manutencoes m
     WHERE m.data BETWEEN p_desde AND p_ate
  ),
  por_viatura AS (
    SELECT m.veiculo_id, v.nome, v.identificacao,
           COALESCE(SUM(m.custo), 0) AS total, count(*)::int AS intervencoes
      FROM m JOIN public.comb_veiculos v ON v.id = m.veiculo_id
     GROUP BY m.veiculo_id, v.nome, v.identificacao
  ),
  por_tipo AS (
    SELECT m.item_id, COALESCE(i.rotulo, 'Outros trabalhos') AS rotulo,
           COALESCE(SUM(m.custo), 0) AS total, count(*)::int AS intervencoes
      FROM m LEFT JOIN public.frota_itens_catalogo i ON i.id = m.item_id
     GROUP BY m.item_id, i.rotulo
  )
  SELECT jsonb_build_object(
    'total',        (SELECT COALESCE(SUM(custo), 0) FROM m),
    'intervencoes', (SELECT count(*)::int FROM m),
    'sem_custo',    (SELECT count(*)::int FROM m WHERE custo IS NULL),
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

-- O filtro por data percorre o índice (data) em vez da tabela toda.
CREATE INDEX IF NOT EXISTS idx_manutencoes_data ON public.veiculo_manutencoes (data);

-- ROLLBACK
-- DROP FUNCTION IF EXISTS public.frota_custos_oficina(date, date);
-- DROP INDEX IF EXISTS public.idx_manutencoes_data;
