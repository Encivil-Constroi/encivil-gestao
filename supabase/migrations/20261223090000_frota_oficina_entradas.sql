-- Falha rápido em vez de ficar à espera de locks de tráfego em produção.
SET lock_timeout = '5s';

-- ================================================================
-- Frota — entradas e saídas da oficina, dias parados e custo da oficina na obra
--   1. frota_oficina_entradas: cada passagem pela oficina (entrada, motivo, nota, obra de origem, saída).
--      Abre e fecha sozinha quando o estado da viatura passa a/deixa de ser OFICINA (botão, devolução
--      "para oficina" ou site antigo); as manutenções ligam-se à entrada que cobre a data.
--   2. frota_entrar_oficina / frota_atualizar_entrada_oficina / frota_oficina_em_curso / frota_paragens_oficina.
--   3. Custeio da obra: categoria "oficina" = serviço externo + peças das manutenções imputadas à obra
--      (a obra de onde a viatura veio para a oficina ou, sem entrada, a obra da entrega aberta nesse dia).
-- APLICAR: SQL Editor do Supabase Dashboard, depois de 20261222090000 e depois de publicar o site.
-- ================================================================

-- ── 1. Tabela ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.frota_oficina_entradas (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  veiculo_id   uuid        NOT NULL REFERENCES public.comb_veiculos(id),
  entrada      date        NOT NULL,
  saida        date,
  motivo       text,       -- NULL = por indicar (devolução "para oficina", site antigo)
  nota         text,
  obra_id      uuid        REFERENCES public.obras(id) ON DELETE SET NULL,
  devolucao_id uuid        REFERENCES public.veiculo_entregas(id) ON DELETE SET NULL,
  criado_por   uuid        REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  criado_em    timestamptz NOT NULL DEFAULT now(),
  fechado_por  uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  fechado_em   timestamptz,
  CONSTRAINT ck_frota_entrada_motivo CHECK (motivo IS NULL OR motivo IN ('AVARIA', 'REVISAO', 'ACIDENTE', 'OUTRO')),
  CONSTRAINT ck_frota_entrada_nota   CHECK (nota IS NULL OR length(nota) <= 500),
  CONSTRAINT ck_frota_entrada_saida  CHECK (saida IS NULL OR saida >= entrada)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_frota_oficina_aberta ON public.frota_oficina_entradas (veiculo_id) WHERE saida IS NULL;
CREATE INDEX IF NOT EXISTS idx_frota_oficina_entradas_veiculo ON public.frota_oficina_entradas (veiculo_id, entrada);

ALTER TABLE public.frota_oficina_entradas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "frota_oficina_entradas_select" ON public.frota_oficina_entradas;
CREATE POLICY "frota_oficina_entradas_select" ON public.frota_oficina_entradas
  FOR SELECT TO authenticated USING ((SELECT public.auth_role()) <> 'motorista');
-- Escrita só pelos triggers e funções abaixo
REVOKE ALL    ON TABLE public.frota_oficina_entradas FROM PUBLIC, anon, authenticated;
GRANT  SELECT ON TABLE public.frota_oficina_entradas TO authenticated;

ALTER TABLE public.veiculo_manutencoes
  ADD COLUMN IF NOT EXISTS entrada_id uuid REFERENCES public.frota_oficina_entradas(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_veiculo_manutencoes_entrada ON public.veiculo_manutencoes (entrada_id) WHERE entrada_id IS NOT NULL;

-- ── 2. Abrir e fechar com o estado da viatura ──────────────────────────────
CREATE OR REPLACE FUNCTION public._frota_oficina_estado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dev    public.veiculo_entregas%ROWTYPE;
  v_motivo text := NULLIF(current_setting('frota.oficina_motivo', true), '');
  v_nota   text := NULLIF(current_setting('frota.oficina_nota', true), '');
BEGIN
  IF NEW.estado_operacional = 'OFICINA' THEN
    -- A devolução "para oficina" insere a devolução e muda o estado na mesma transação (mesmo now())
    SELECT * INTO v_dev FROM public.veiculo_entregas
     WHERE veiculo_id = NEW.id AND tipo = 'DEVOLUCAO' AND para_oficina AND criado_em = now()
     ORDER BY criado_em DESC LIMIT 1;
    INSERT INTO public.frota_oficina_entradas (veiculo_id, entrada, motivo, nota, obra_id, devolucao_id)
    VALUES (NEW.id, COALESCE(v_dev.data, public._hoje_pt()), v_motivo,
            COALESCE(v_nota, left(NULLIF(btrim(v_dev.observacoes), ''), 500)), v_dev.obra_id, v_dev.id)
    ON CONFLICT (veiculo_id) WHERE saida IS NULL DO NOTHING;
  ELSIF OLD.estado_operacional = 'OFICINA' THEN
    UPDATE public.frota_oficina_entradas
       SET saida = GREATEST(entrada, public._hoje_pt()), fechado_por = auth.uid(), fechado_em = now()
     WHERE veiculo_id = NEW.id AND saida IS NULL;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public._frota_oficina_estado() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_frota_oficina_estado ON public.comb_veiculos;
CREATE TRIGGER trg_frota_oficina_estado
  AFTER UPDATE OF estado_operacional ON public.comb_veiculos
  FOR EACH ROW WHEN (OLD.estado_operacional IS DISTINCT FROM NEW.estado_operacional)
  EXECUTE FUNCTION public._frota_oficina_estado();

-- Cada manutenção fica ligada à passagem pela oficina que cobre a sua data
CREATE OR REPLACE FUNCTION public._frota_manutencao_entrada()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NEW.entrada_id IS NULL THEN
    SELECT id INTO v_id FROM public.frota_oficina_entradas
     WHERE veiculo_id = NEW.veiculo_id AND entrada <= NEW.data AND (saida IS NULL OR saida >= NEW.data)
     ORDER BY entrada DESC, criado_em DESC LIMIT 1;
    NEW.entrada_id := v_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public._frota_manutencao_entrada() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_frota_manutencao_entrada ON public.veiculo_manutencoes;
CREATE TRIGGER trg_frota_manutencao_entrada
  BEFORE INSERT ON public.veiculo_manutencoes
  FOR EACH ROW EXECUTE FUNCTION public._frota_manutencao_entrada();

-- Viaturas que já estão na oficina: a entrada é a última devolução "para oficina" (se for o último movimento)
INSERT INTO public.frota_oficina_entradas (veiculo_id, entrada, nota, obra_id, devolucao_id, criado_por)
SELECT v.id,
       CASE WHEN d.para_oficina THEN d.data ELSE public._hoje_pt() END,
       CASE WHEN d.para_oficina THEN left(NULLIF(btrim(d.observacoes), ''), 500)
            ELSE 'Já estava na oficina antes deste registo.' END,
       CASE WHEN d.para_oficina THEN d.obra_id END,
       CASE WHEN d.para_oficina THEN d.id END,
       NULL
  FROM public.comb_veiculos v
  LEFT JOIN LATERAL (
    SELECT x.* FROM public.veiculo_entregas x WHERE x.veiculo_id = v.id
     ORDER BY x.data DESC, x.criado_em DESC LIMIT 1
  ) d ON true
 WHERE v.estado_operacional = 'OFICINA'
   AND NOT EXISTS (SELECT 1 FROM public.frota_oficina_entradas e WHERE e.veiculo_id = v.id AND e.saida IS NULL);

-- ── 3. Funções para a app ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.frota_entrar_oficina(p_veiculo_id uuid, p_motivo text, p_nota text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_v    public.comb_veiculos%ROWTYPE;
  v_e    public.frota_oficina_entradas%ROWTYPE;
  v_nota text := NULLIF(btrim(COALESCE(p_nota, '')), '');
BEGIN
  IF NOT public.pode_escrever('frota') THEN
    RAISE EXCEPTION 'Sem permissão para pôr viaturas na oficina' USING ERRCODE = '42501';
  END IF;
  IF p_motivo IS NULL OR p_motivo NOT IN ('AVARIA', 'REVISAO', 'ACIDENTE', 'OUTRO') THEN
    RAISE EXCEPTION 'Escolha o motivo da entrada na oficina.' USING ERRCODE = '22023';
  END IF;
  IF length(v_nota) > 500 THEN
    RAISE EXCEPTION 'A nota tem no máximo 500 caracteres.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_v FROM public.comb_veiculos WHERE id = p_veiculo_id AND ativo FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Viatura não encontrada ou arquivada';
  END IF;
  IF v_v.estado_operacional = 'EM_USO' THEN
    RAISE EXCEPTION '"%" está em uso — registe primeiro a devolução', v_v.nome;
  END IF;
  IF v_v.estado_operacional = 'OFICINA' THEN
    RAISE EXCEPTION '"%" já está na oficina', v_v.nome;
  END IF;

  PERFORM set_config('frota.oficina_motivo', p_motivo, true);
  PERFORM set_config('frota.oficina_nota', COALESCE(v_nota, ''), true);
  UPDATE public.comb_veiculos SET estado_operacional = 'OFICINA' WHERE id = p_veiculo_id;
  PERFORM set_config('frota.oficina_motivo', '', true);
  PERFORM set_config('frota.oficina_nota', '', true);

  SELECT * INTO v_e FROM public.frota_oficina_entradas WHERE veiculo_id = p_veiculo_id AND saida IS NULL;
  RETURN jsonb_build_object('id', v_e.id, 'veiculo_id', v_e.veiculo_id, 'entrada', v_e.entrada, 'motivo', v_e.motivo, 'nota', v_e.nota);
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_entrar_oficina(uuid, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_entrar_oficina(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.frota_atualizar_entrada_oficina(p_id uuid, p_motivo text, p_nota text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_e    public.frota_oficina_entradas%ROWTYPE;
  v_nota text := NULLIF(btrim(COALESCE(p_nota, '')), '');
BEGIN
  IF NOT public.pode_escrever('frota') THEN
    RAISE EXCEPTION 'Sem permissão para alterar entradas na oficina' USING ERRCODE = '42501';
  END IF;
  IF p_motivo IS NULL OR p_motivo NOT IN ('AVARIA', 'REVISAO', 'ACIDENTE', 'OUTRO') THEN
    RAISE EXCEPTION 'Escolha o motivo da entrada na oficina.' USING ERRCODE = '22023';
  END IF;
  IF length(v_nota) > 500 THEN
    RAISE EXCEPTION 'A nota tem no máximo 500 caracteres.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.frota_oficina_entradas SET motivo = p_motivo, nota = v_nota WHERE id = p_id RETURNING * INTO v_e;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entrada na oficina não encontrada';
  END IF;
  RETURN jsonb_build_object('id', v_e.id, 'veiculo_id', v_e.veiculo_id, 'entrada', v_e.entrada, 'motivo', v_e.motivo, 'nota', v_e.nota);
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_atualizar_entrada_oficina(uuid, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_atualizar_entrada_oficina(uuid, text, text) TO authenticated;

-- Viaturas na oficina agora: há quantos dias, porquê, de que obra vieram e quantos trabalhos já têm
CREATE OR REPLACE FUNCTION public.frota_oficina_em_curso()
RETURNS TABLE (
  id uuid, veiculo_id uuid, entrada date, motivo text, nota text,
  obra_id uuid, obra_nome text, trabalhos integer, dias integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id, e.veiculo_id, e.entrada, e.motivo, e.nota, e.obra_id, o.nome,
         (SELECT count(*)::int FROM public.veiculo_manutencoes m WHERE m.entrada_id = e.id),
         (public._hoje_pt() - e.entrada)::int
    FROM public.frota_oficina_entradas e
    LEFT JOIN public.obras o ON o.id = e.obra_id
   WHERE public.auth_role() <> 'motorista' AND e.saida IS NULL
   ORDER BY e.entrada, e.id
$$;
REVOKE ALL     ON FUNCTION public.frota_oficina_em_curso() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_oficina_em_curso() TO authenticated;

-- Dias na oficina no período (dias de calendário, contando a entrada e a saída; a aberta conta até hoje)
CREATE OR REPLACE FUNCTION public.frota_paragens_oficina(p_desde date, p_ate date, p_veiculo_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hoje      date := public._hoje_pt();
  v_resultado jsonb;
BEGIN
  IF public.auth_role() IS NULL OR public.auth_role() = 'motorista' THEN
    RAISE EXCEPTION 'Sem permissão para ver a oficina' USING ERRCODE = '42501';
  END IF;
  IF p_desde IS NULL OR p_ate IS NULL OR p_desde > p_ate THEN
    RAISE EXCEPTION 'Período inválido' USING ERRCODE = '22023';
  END IF;

  WITH base AS (
    SELECT e.veiculo_id, e.motivo,
           (LEAST(COALESCE(e.saida, v_hoje), p_ate) - GREATEST(e.entrada, p_desde) + 1) AS dias
      FROM public.frota_oficina_entradas e
     WHERE (p_veiculo_id IS NULL OR e.veiculo_id = p_veiculo_id)
       AND e.entrada <= p_ate AND COALESCE(e.saida, v_hoje) >= p_desde
  ),
  por_viatura AS (
    SELECT b.veiculo_id, v.nome, v.identificacao, count(*)::int AS entradas, SUM(b.dias)::int AS dias
      FROM base b JOIN public.comb_veiculos v ON v.id = b.veiculo_id
     GROUP BY b.veiculo_id, v.nome, v.identificacao
  ),
  por_motivo AS (
    SELECT motivo, count(*)::int AS entradas, SUM(dias)::int AS dias FROM base GROUP BY motivo
  )
  SELECT jsonb_build_object(
    'dias',        (SELECT COALESCE(SUM(dias), 0)::int FROM base),
    'entradas',    (SELECT count(*)::int FROM base),
    'por_viatura', COALESCE((SELECT jsonb_agg(jsonb_build_object('veiculo_id', veiculo_id, 'nome', nome,
                     'identificacao', identificacao, 'entradas', entradas, 'dias', dias)
                     ORDER BY dias DESC, nome, veiculo_id) FROM por_viatura), '[]'::jsonb),
    'por_motivo',  COALESCE((SELECT jsonb_agg(jsonb_build_object('motivo', motivo, 'entradas', entradas, 'dias', dias)
                     ORDER BY dias DESC, motivo NULLS LAST) FROM por_motivo), '[]'::jsonb)
  ) INTO v_resultado;
  RETURN v_resultado;
END;
$$;
REVOKE ALL     ON FUNCTION public.frota_paragens_oficina(date, date, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.frota_paragens_oficina(date, date, uuid) TO authenticated;

-- ── 4. Custo da oficina na obra ─────────────────────────────────────────────
-- Obra a que se imputa uma manutenção: a de onde a viatura veio para a oficina; sem entrada, a da
-- entrega aberta nesse dia. Viatura livre ⇒ NULL (custo geral da frota).
CREATE OR REPLACE FUNCTION public._frota_obra_imputada(p_veiculo_id uuid, p_data date, p_entrada_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT obra_id FROM public.frota_oficina_entradas WHERE id = p_entrada_id),
    (SELECT e.obra_id FROM public.veiculo_entregas e
      WHERE e.veiculo_id = p_veiculo_id AND e.tipo = 'ENTREGA' AND e.data <= p_data
        AND NOT EXISTS (SELECT 1 FROM public.veiculo_entregas d WHERE d.entrega_ref = e.id AND d.data < p_data)
      ORDER BY e.data DESC, e.criado_em DESC LIMIT 1)
  )
$$;
REVOKE ALL ON FUNCTION public._frota_obra_imputada(uuid, date, uuid) FROM PUBLIC, anon, authenticated;

-- Corpo de 20261028120500_checkup_custos_stock.sql + categoria "oficina"
CREATE OR REPLACE FUNCTION public._custos_consolidados_por_obra_impl(
  p_obra_id   uuid,
  p_data_ini  date DEFAULT '2000-01-01'::date,
  p_data_fim  date DEFAULT public._hoje_pt()
) RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_materiais    NUMERIC := 0;
  v_combustivel  NUMERIC := 0;
  v_mao_obra     NUMERIC := 0;
  v_fornecedores NUMERIC := 0;
  v_subempreit   NUMERIC := 0;
  v_oficina      NUMERIC := 0;
BEGIN
  -- Materiais: enviados − devolvidos à obra, ao custo atual, por dia de Lisboa
  SELECT COALESCE(SUM(CASE WHEN m.tipo = 'saida' THEN m.quantidade ELSE -m.quantidade END
                      * COALESCE(p.custo_unitario, 0)), 0)
    INTO v_materiais
    FROM movimentos_stock m
    JOIN produtos p ON p.id = m.produto_id
   WHERE m.obra_id = p_obra_id
     AND (m.tipo = 'saida' OR m.subtipo = 'DEVOLUCAO_OBRA')
     AND (m.created_at AT TIME ZONE 'Europe/Lisbon')::date BETWEEN p_data_ini AND p_data_fim;

  -- Combustível: abastecimentos com obra_id no período
  SELECT COALESCE(SUM(custo_total), 0)
    INTO v_combustivel
    FROM comb_abastecimentos
   WHERE obra_id = p_obra_id
     AND data BETWEEN p_data_ini AND p_data_fim;

  -- Mão de obra: horas efetivas × custo/hora vigente na data (F2)
  SELECT COALESCE(SUM(r.horas_efetivas * COALESCE(c.custo_normal, 0)), 0)
    INTO v_mao_obra
    FROM resumo_assiduidade_dia r
    LEFT JOIN LATERAL (
      SELECT custo_normal
      FROM   custo_hora_colaborador
      WHERE  colaborador_id = r.colaborador_id
        AND  valido_de <= r.data
        AND  (valido_ate IS NULL OR valido_ate >= r.data)
      ORDER  BY valido_de DESC
      LIMIT  1
    ) c ON true
   WHERE r.obra_id = p_obra_id
     AND r.data BETWEEN p_data_ini AND p_data_fim;

  -- Faturas de fornecedor: linhas com destino OBRA ou SERVICO, fatura LANCADA (F6)
  SELECT COALESCE(SUM(l.total_linha), 0)
    INTO v_fornecedores
    FROM linhas_fatura l
    JOIN faturas_fornecedor f ON f.id = l.fatura_id
   WHERE f.obra_id   = p_obra_id
     AND l.destino   IN ('OBRA', 'SERVICO')
     AND f.estado    = 'LANCADA'
     AND COALESCE(f.data_fatura, f.data_recepcao)::date BETWEEN p_data_ini AND p_data_fim;

  -- Subempreiteiros: autos validados da obra no período
  SELECT COALESCE(SUM(am.valor_periodo), 0)
    INTO v_subempreit
    FROM autos_medicao am
    JOIN subempreiteiros s ON s.id = am.subempreiteiro_id
   WHERE s.obra_id       = p_obra_id
     AND am.estado       = 'validado'
     AND am.data_medicao BETWEEN p_data_ini AND p_data_fim;

  -- Oficina: serviço externo + peças das manutenções imputadas à obra (as peças não têm obra no stock)
  SELECT COALESCE(SUM(COALESCE(m.custo, 0)
           + COALESCE((SELECT SUM(p.quantidade * p.custo_unitario) FROM veiculo_manutencao_pecas p WHERE p.manutencao_id = m.id), 0)), 0)
    INTO v_oficina
    FROM veiculo_manutencoes m
   WHERE m.data BETWEEN p_data_ini AND p_data_fim
     AND public._frota_obra_imputada(m.veiculo_id, m.data, m.entrada_id) = p_obra_id;

  RETURN json_build_object(
    'materiais',       v_materiais,
    'combustivel',     v_combustivel,
    'mao_de_obra',     v_mao_obra,
    'fornecedores',    v_fornecedores,
    'subempreiteiros', v_subempreit,
    'oficina',         v_oficina,
    'total',           v_materiais + v_combustivel + v_mao_obra + v_fornecedores + v_subempreit + v_oficina
  );
END;
$$;
REVOKE ALL ON FUNCTION public._custos_consolidados_por_obra_impl(uuid, date, date) FROM PUBLIC, anon, authenticated;

-- ROLLBACK
-- Repor _custos_consolidados_por_obra_impl com o corpo de 20261028120500_checkup_custos_stock.sql (sem "oficina").
-- DROP FUNCTION IF EXISTS public._frota_obra_imputada(uuid, date, uuid);
-- DROP FUNCTION IF EXISTS public.frota_paragens_oficina(date, date, uuid);
-- DROP FUNCTION IF EXISTS public.frota_oficina_em_curso();
-- DROP FUNCTION IF EXISTS public.frota_atualizar_entrada_oficina(uuid, text, text);
-- DROP FUNCTION IF EXISTS public.frota_entrar_oficina(uuid, text, text);
-- DROP TRIGGER IF EXISTS trg_frota_manutencao_entrada ON public.veiculo_manutencoes;
-- DROP TRIGGER IF EXISTS trg_frota_oficina_estado ON public.comb_veiculos;
-- DROP FUNCTION IF EXISTS public._frota_manutencao_entrada();
-- DROP FUNCTION IF EXISTS public._frota_oficina_estado();
-- ALTER TABLE public.veiculo_manutencoes DROP COLUMN IF EXISTS entrada_id;
-- DROP TABLE IF EXISTS public.frota_oficina_entradas;
