/* ==========================================================================
   Gestão › Visão geral: alertas, metas do mês e indicadores.
   ========================================================================== */
import { salvarDadosLoja } from '../../servicos/repositorio.js';
import {
  intervaloDoPeriodo, montarRelatorio, resumirVendas, variacaoPercentual, progressoMeta, projecaoDoMes,
  produtosMaisLucrativos, montarAlertas, arredondar,
} from '../../nucleo/calculos.js';
import { formatarMoeda, formatarPercentual, escaparHtml, lerNumero, classeSinal, estadoVazio } from '../../nucleo/interface.js';
import { abrirFormularioModal, htmlAcoesFormulario, htmlBarraProgresso, animarBarras, htmlIndicador } from './comum.js';

const DIAS_RANKING = 90;
const MESES_TENDENCIA = 6;
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const ICONES_ALERTA = { critico: '!', aviso: '▲', info: 'i' };
const ROTULOS_ABA = { estoque: 'Ver estoque', financeiro: 'Ver contas', reposicao: 'Ver reposição', visao: '' };

/* ---------- Cálculo ---------- */
function vendasEntre(vendas, inicio, fim) {
  return vendas.filter((v) => v.data >= inicio && v.data < fim);
}

/** Compara com o mesmo pedaço do mês passado (dia 1 até o dia de hoje). */
function periodoEquivalenteAnterior(hoje) {
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
  const ultimoDia = new Date(hoje.getFullYear(), hoje.getMonth(), 0).getDate();
  const fim = new Date(hoje.getFullYear(), hoje.getMonth() - 1, Math.min(hoje.getDate(), ultimoDia), hoje.getHours(), hoje.getMinutes());
  return { inicio, fim };
}

function calcularIndicadores(dados) {
  const { hoje, vendas, despesas } = dados;
  const { inicio, fim } = intervaloDoPeriodo('mes', hoje);
  const relatorio = montarRelatorio(vendasEntre(vendas, inicio, fim), despesas, 'mes', inicio, fim);
  const anterior = periodoEquivalenteAnterior(hoje);
  const resumoAnterior = resumirVendas(vendasEntre(vendas, anterior.inicio, anterior.fim));
  const projecaoFaturamento = projecaoDoMes(relatorio.faturamento, hoje);
  return {
    relatorio,
    projecaoFaturamento,
    projecaoLucro: arredondar(projecaoDoMes(relatorio.lucroBruto, hoje) - relatorio.despesas.total),
    variacaoFaturamento: variacaoPercentual(relatorio.faturamento, resumoAnterior.faturamento),
    variacaoLucro: variacaoPercentual(relatorio.lucroBruto, resumoAnterior.lucroBruto),
    variacaoTicket: variacaoPercentual(relatorio.ticketMedio, resumoAnterior.ticketMedio),
    variacaoVendas: variacaoPercentual(relatorio.quantidade, resumoAnterior.quantidade),
    maisLucrativos: produtosMaisLucrativos(vendasEntre(vendas, new Date(hoje.getTime() - DIAS_RANKING * MS_POR_DIA), fim)),
    tendencia: calcularTendencia(dados),
  };
}

function calcularTendencia({ hoje, vendas, despesas }) {
  return Array.from({ length: MESES_TENDENCIA }, (_, i) => {
    const referencia = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const { inicio, fim } = intervaloDoPeriodo('mes', referencia);
    return { referencia, ...montarRelatorio(vendasEntre(vendas, inicio, fim), despesas, 'mes', inicio, fim) };
  });
}

/* ---------- Render ---------- */
function htmlVariacao(valor) {
  if (valor === null) return '<span class="variacao variacao--neutra">sem base no mês passado</span>';
  const sobe = valor >= 0;
  return `<span class="variacao ${sobe ? 'variacao--sobe' : 'variacao--desce'}">${sobe ? '▲' : '▼'} ${formatarPercentual(Math.abs(valor))} vs mês passado</span>`;
}

function htmlAlertas(alertas) {
  const corpo = alertas.length
    ? `<ul class="alertas">${alertas.map((a) => `
        <li class="alerta alerta--${a.nivel}">
          <span class="alerta__icone" aria-hidden="true">${ICONES_ALERTA[a.nivel]}</span>
          <div class="alerta__texto"><strong>${escaparHtml(a.titulo)}</strong><small>${escaparHtml(a.detalhe)}</small></div>
          ${ROTULOS_ABA[a.aba] ? `<button type="button" class="botao-link" data-ir-aba="${a.aba}">${ROTULOS_ABA[a.aba]}</button>` : ''}
        </li>`).join('')}</ul>`
    : '<p class="tudo-certo"><span aria-hidden="true">✓</span> Tudo em ordem: nenhuma conta vencendo e nada acabando no estoque.</p>';
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Alertas</h2>
        ${alertas.length ? `<span class="etiqueta ${alertas.some((a) => a.nivel === 'critico') ? 'etiqueta--perigo' : 'etiqueta--alerta'}">${alertas.length}</span>` : ''}</div>
      ${corpo}
    </section>`;
}

function htmlMeta({ titulo, atual, meta, projecao, hoje }) {
  if (!(meta > 0)) {
    return `<article class="meta meta--vazia"><span class="meta__titulo">${titulo}</span>
      <button type="button" class="botao botao--fantasma botao--pequeno" data-definir-metas>Definir meta</button></article>`;
  }
  const progresso = progressoMeta(atual, meta);
  const diasRestantes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate() - hoje.getDate() + 1;
  const falta = Math.max(meta - atual, 0);
  const batida = atual >= meta;
  const detalhe = batida
    ? 'Meta batida! 🎉'
    : `Faltam ${formatarMoeda(falta)} · ${formatarMoeda(falta / diasRestantes)}/dia nos ${diasRestantes} dias restantes`;
  return `
    <article class="meta ${batida ? 'meta--batida' : ''}">
      <div class="meta__topo"><span class="meta__titulo">${titulo}</span><strong>${formatarPercentual(progresso)}</strong></div>
      <div class="meta__valores"><strong class="${classeSinal(atual)}">${formatarMoeda(atual)}</strong><span>de ${formatarMoeda(meta)}</span></div>
      ${htmlBarraProgresso(progresso, batida ? 'progresso--batido' : '')}
      <small class="meta__detalhe">${detalhe}</small>
      <small class="meta__detalhe">Projeção do mês no ritmo atual: <strong>${formatarMoeda(projecao)}</strong></small>
    </article>`;
}

function htmlMetas(indicadores, gestao, hoje) {
  const { relatorio } = indicadores;
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Metas de ${hoje.toLocaleDateString('pt-BR', { month: 'long' })}</h2>
        <button type="button" class="botao botao--fantasma botao--pequeno" data-definir-metas>⚙ Metas e avisos</button></div>
      <div class="metas">
        ${htmlMeta({ titulo: 'Faturamento', atual: relatorio.faturamento, meta: gestao.metaFaturamentoMensal, projecao: indicadores.projecaoFaturamento, hoje })}
        ${htmlMeta({ titulo: 'Lucro líquido', atual: relatorio.lucroLiquido, meta: gestao.metaLucroMensal, projecao: indicadores.projecaoLucro, hoje })}
      </div>
    </section>`;
}

function htmlIndicadores({ relatorio, ...ind }) {
  return `
    <section class="indicadores indicadores--quatro">
      ${htmlIndicador({ rotulo: 'Faturamento no mês', valor: formatarMoeda(relatorio.faturamento), detalhe: htmlVariacao(ind.variacaoFaturamento), modificador: 'indicador--destaque' })}
      ${htmlIndicador({ rotulo: 'Lucro líquido no mês', valor: `<span class="${classeSinal(relatorio.lucroLiquido)}">${formatarMoeda(relatorio.lucroLiquido)}</span>`, detalhe: `Margem ${formatarPercentual(relatorio.margemLiquida)} · despesas ${formatarMoeda(relatorio.despesas.total)}` })}
      ${htmlIndicador({ rotulo: 'Ticket médio', valor: formatarMoeda(relatorio.ticketMedio), detalhe: htmlVariacao(ind.variacaoTicket) })}
      ${htmlIndicador({ rotulo: 'Vendas no mês', valor: String(relatorio.quantidade), detalhe: htmlVariacao(ind.variacaoVendas) })}
    </section>`;
}

function htmlMaisLucrativos(produtos) {
  const corpo = produtos.length
    ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Produto</th><th class="numero">Vendidos</th><th class="numero">Lucro</th><th class="numero">Margem</th></tr></thead><tbody>
        ${produtos.map((p, i) => `<tr><td><span class="posicao">${i + 1}</span> ${escaparHtml(p.nome)}</td><td class="numero">${p.quantidade}</td>
          <td class="numero ${classeSinal(p.lucro)}">${formatarMoeda(p.lucro)}</td><td class="numero">${formatarPercentual(p.margem)}</td></tr>`).join('')}
      </tbody></table></div>`
    : estadoVazio('Sem vendas nos últimos 90 dias.');
  return `<section class="cartao"><h2 class="cartao__titulo">Produtos que mais dão lucro <small class="sublinha">últimos ${DIAS_RANKING} dias · lucro por item, antes de taxas e frete</small></h2>${corpo}</section>`;
}

function htmlTendencia(meses) {
  const linhas = meses.map((m) => `
    <tr><td class="sem-quebra">${m.referencia.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })}</td>
      <td class="numero">${m.quantidade}</td><td class="numero">${formatarMoeda(m.faturamento)}</td>
      <td class="numero ${classeSinal(m.lucroLiquido)}">${formatarMoeda(m.lucroLiquido)}</td><td class="numero">${formatarPercentual(m.margemLiquida)}</td></tr>`).join('');
  return `
    <section class="cartao"><h2 class="cartao__titulo">Últimos ${MESES_TENDENCIA} meses</h2>
      <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Mês</th><th class="numero">Vendas</th><th class="numero">Faturamento</th><th class="numero">Lucro líquido</th><th class="numero">Margem</th></tr></thead>
      <tbody>${linhas}</tbody></table></div></section>`;
}

/* ---------- Metas ---------- */
function htmlFormularioMetas(gestao) {
  const campo = (nome, rotulo, ajuda, passo = '0.01') => `
    <label class="campo"><span class="campo__rotulo">${rotulo}</span>
      <input class="campo__entrada" type="number" min="0" step="${passo}" name="${nome}" value="${gestao[nome] || ''}" placeholder="0">
      <small class="campo__ajuda">${ajuda}</small></label>`;
  return `
    <form class="formulario" novalidate>
      <div class="grade-campos grade-campos--2">
        ${campo('metaFaturamentoMensal', 'Meta de faturamento (R$/mês)', 'Deixe 0 para não usar.')}
        ${campo('metaLucroMensal', 'Meta de lucro líquido (R$/mês)', 'Já descontando taxas, custos e despesas.')}
        ${campo('estoqueMinimo', 'Avisar estoque de produto com até (un.)', 'Vale para os produtos que controlam estoque.', '1')}
        ${campo('diasAvisoConta', 'Avisar contas com quantos dias antes', 'Contas vencidas sempre aparecem.', '1')}
        ${campo('estoqueIdeal', 'Estoque ideal por variação (un.)', 'A reposição sugere completar até aqui.', '1')}
      </div>
      ${htmlAcoesFormulario('Salvar metas')}
    </form>`;
}

function abrirFormularioMetas(contexto, recarregar) {
  const atual = contexto.loja.config.gestao;
  abrirFormularioModal({
    titulo: 'Metas e avisos',
    html: htmlFormularioMetas(atual),
    mensagemSucesso: 'Metas salvas.',
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      const gestao = {
        metaFaturamentoMensal: lerNumero(c.metaFaturamentoMensal), metaLucroMensal: lerNumero(c.metaLucroMensal),
        estoqueMinimo: Math.trunc(lerNumero(c.estoqueMinimo)), diasAvisoConta: Math.trunc(lerNumero(c.diasAvisoConta)),
        estoqueIdeal: Math.max(Math.trunc(lerNumero(c.estoqueIdeal)), 1),
      };
      await salvarDadosLoja(contexto.loja.id, { 'config.gestao': gestao });
      const config = { ...contexto.loja.config, gestao };
      contexto.atualizarLoja({ config });
      contexto.loja = { ...contexto.loja, config };
      recarregar();
    },
  });
}

/* ---------- Montagem ---------- */
export function renderizar(painel, { contexto, dados, recarregar, irPara }) {
  const gestao = contexto.loja.config.gestao;
  const indicadores = calcularIndicadores(dados);
  const alertas = montarAlertas({ ...dados, gestao, hoje: dados.hoje, indicadores });
  painel.innerHTML = `
    ${htmlAlertas(alertas)}
    ${htmlIndicadores(indicadores)}
    ${htmlMetas(indicadores, gestao, dados.hoje)}
    <div class="grade-gestao">${htmlMaisLucrativos(indicadores.maisLucrativos)}${htmlTendencia(indicadores.tendencia)}</div>`;
  animarBarras(painel);
  painel.addEventListener('click', (evento) => {
    const aba = evento.target.closest('[data-ir-aba]');
    if (aba) irPara(aba.dataset.irAba);
    if (evento.target.closest('[data-definir-metas]')) abrirFormularioMetas(contexto, recarregar);
  });
}
