/* ==========================================================================
   Relatórios: dia / mês / semestre / ano com lucro bruto e líquido.
   ========================================================================== */
import { listarVendas, listarDespesas, listarFilamentos, listarMovimentosFilamento } from '../servicos/repositorio.js';
import {
  TIPOS_PERIODO, FORMAS_PAGAMENTO, intervaloDoPeriodo, deslocarReferencia, rotuloDoPeriodo,
  montarRelatorio, agruparVendasNoTempo, rankingDeProdutos, totaisPorFormaPagamento,
  TIPOS_LOJA, consumoFilamentoNoPeriodo,
} from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarPercentual, formatarNumero, formatarDataHora, escaparHtml, classeSinal,
  estadoVazio, estadoCarregando, mostrarToast, mensagemDeErro,
} from '../nucleo/interface.js';

const ROTULOS_PERIODO = { dia: 'Dia', mes: 'Mês', semestre: 'Semestre', ano: 'Ano' };
const ALTURA_MINIMA_BARRA_PCT = 2;

const estado = { tipo: 'mes', referencia: new Date() };

/* ---------- Estrutura ---------- */
function htmlEstrutura() {
  const abas = TIPOS_PERIODO.map((tipo) => `
    <button type="button" class="abas__item" role="tab" data-periodo="${tipo}"
            aria-selected="${tipo === estado.tipo}">${ROTULOS_PERIODO[tipo]}</button>`).join('');
  return `
    <div class="barra-periodo">
      <div class="abas" role="tablist" aria-label="Período do relatório">${abas}</div>
      <div class="navegador-periodo">
        <button type="button" class="botao-icone" data-passo="-1" aria-label="Período anterior">‹</button>
        <span class="navegador-periodo__rotulo" id="rotulo-periodo"></span>
        <button type="button" class="botao-icone" data-passo="1" aria-label="Próximo período">›</button>
        <button type="button" class="botao botao--fantasma botao--pequeno" data-hoje>Hoje</button>
      </div>
      <button type="button" class="botao botao--fantasma botao--pequeno" id="botao-exportar">Exportar CSV</button>
    </div>
    <div id="area-relatorio">${estadoCarregando()}</div>`;
}

function htmlIndicador(rotulo, valor, detalhe = '', modificador = '') {
  return `
    <article class="indicador ${modificador}">
      <span class="indicador__rotulo">${rotulo}</span>
      <strong class="indicador__valor">${valor}</strong>
      ${detalhe ? `<span class="indicador__detalhe">${detalhe}</span>` : ''}
    </article>`;
}

function htmlIndicadores(r) {
  return `
    <section class="indicadores">
      ${htmlIndicador('Faturamento', formatarMoeda(r.faturamento), `${r.quantidade} vendas · ${formatarNumero(r.itensVendidos)} itens`)}
      ${htmlIndicador('Lucro bruto', `<span class="${classeSinal(r.lucroBruto)}">${formatarMoeda(r.lucroBruto)}</span>`, 'Vendas − custos, taxas e frete')}
      ${htmlIndicador('Despesas fixas e avulsas', formatarMoeda(r.despesas.total), 'Aluguel, anúncios, contas…')}
      ${htmlIndicador('Lucro líquido', `<span class="${classeSinal(r.lucroLiquido)}">${formatarMoeda(r.lucroLiquido)}</span>`, `Margem de ${formatarPercentual(r.margemLiquida)}`, 'indicador--destaque')}
      ${htmlIndicador('Ticket médio', formatarMoeda(r.ticketMedio))}
      ${htmlIndicador('Custo dos produtos', formatarMoeda(r.custoProdutos))}
    </section>`;
}

/* ---------- Para onde foi o dinheiro ---------- */
function partesDoDinheiro(r) {
  return [
    { rotulo: 'Custo dos produtos', valor: r.custoProdutos, classe: 'fatia--custo' },
    { rotulo: 'Taxas de pagamento', valor: r.taxas, classe: 'fatia--taxa' },
    { rotulo: 'Frete pago pela loja', valor: r.fretesPagos, classe: 'fatia--frete' },
    { rotulo: 'Despesas', valor: r.despesas.total, classe: 'fatia--despesa' },
    { rotulo: 'Lucro líquido', valor: Math.max(r.lucroLiquido, 0), classe: 'fatia--lucro' },
  ];
}

function htmlDistribuicao(r) {
  const partes = partesDoDinheiro(r);
  const base = partes.reduce((t, p) => t + p.valor, 0) || 1;
  const fatias = partes.map((p) => `<span class="fatia ${p.classe}" data-largura="${(p.valor / base) * 100}" title="${p.rotulo}"></span>`).join('');
  const legenda = partes.map((p) => `
    <li class="legenda__item"><span class="legenda__cor ${p.classe}"></span>${p.rotulo}
      <strong>${formatarMoeda(p.valor)}</strong></li>`).join('');
  const extras = `
    <li class="legenda__item legenda__item--info">Descontos concedidos <strong>${formatarMoeda(r.descontos)}</strong></li>
    <li class="legenda__item legenda__item--info">Frete cobrado dos clientes <strong>${formatarMoeda(r.fretesCobrados)}</strong></li>`;
  return `
    <section class="cartao">
      <h2 class="cartao__titulo">Para onde foi o dinheiro</h2>
      <div class="distribuicao">${fatias}</div>
      <ul class="legenda">${legenda}${extras}</ul>
    </section>`;
}

/* ---------- Gráfico de barras ---------- */
function htmlGrafico(baldes) {
  const maximo = Math.max(...baldes.map((b) => Math.max(b.faturamento, b.lucro)), 1);
  const altura = (valor) => (valor > 0 ? Math.max((valor / maximo) * 100, ALTURA_MINIMA_BARRA_PCT) : 0);
  const colunas = baldes.map((b) => `
    <div class="grafico__coluna" title="${escaparHtml(b.rotulo)}: ${formatarMoeda(b.faturamento)} · lucro ${formatarMoeda(b.lucro)}">
      <div class="grafico__barras">
        <span class="grafico__barra grafico__barra--faturamento" data-altura="${altura(b.faturamento)}"></span>
        <span class="grafico__barra grafico__barra--lucro" data-altura="${altura(Math.max(b.lucro, 0))}"></span>
      </div>
      <span class="grafico__rotulo">${escaparHtml(b.rotulo)}</span>
    </div>`).join('');
  return `
    <section class="cartao cartao--largo">
      <div class="cartao__cabecalho">
        <h2 class="cartao__titulo">Evolução no período</h2>
        <div class="legenda legenda--linha">
          <span class="legenda__item"><span class="legenda__cor grafico__barra--faturamento"></span>Faturamento</span>
          <span class="legenda__item"><span class="legenda__cor grafico__barra--lucro"></span>Lucro bruto</span>
        </div>
      </div>
      <div class="grafico grafico--${baldes.length > 12 ? 'denso' : 'normal'}">${colunas}</div>
    </section>`;
}

/* ---------- Tabelas laterais ---------- */
function htmlRanking(produtos) {
  if (!produtos.length) return `<section class="cartao"><h2 class="cartao__titulo">Mais vendidos</h2>${estadoVazio('Nenhuma venda no período.')}</section>`;
  const linhas = produtos.map((p, i) => `
    <tr><td><span class="posicao">${i + 1}</span>${escaparHtml(p.nome)}</td>
      <td class="numero">${formatarNumero(p.quantidade)}</td>
      <td class="numero">${formatarMoeda(p.faturamento)}</td>
      <td class="numero ${classeSinal(p.lucro)}">${formatarMoeda(p.lucro)}</td></tr>`).join('');
  return `
    <section class="cartao">
      <h2 class="cartao__titulo">Mais vendidos</h2>
      <div class="tabela-rolagem"><table class="tabela">
        <thead><tr><th>Produto</th><th class="numero">Qtd</th><th class="numero">Vendido</th><th class="numero">Lucro*</th></tr></thead>
        <tbody>${linhas}</tbody></table></div>
      <p class="nota">* Preço − custo do produto, antes de taxas e despesas.</p>
    </section>`;
}

function htmlFormasEDespesas(totaisForma, porCategoria) {
  const linhasForma = Object.entries(totaisForma).sort((a, b) => b[1] - a[1])
    .map(([forma, valor]) => `<li class="lista-valores__item"><span>${FORMAS_PAGAMENTO[forma] || forma}</span><strong>${formatarMoeda(valor)}</strong></li>`).join('');
  const linhasDespesa = Object.entries(porCategoria).sort((a, b) => b[1] - a[1])
    .map(([cat, valor]) => `<li class="lista-valores__item"><span>${escaparHtml(cat)}</span><strong>${formatarMoeda(valor)}</strong></li>`).join('');
  return `
    <section class="cartao">
      <h2 class="cartao__titulo">Formas de pagamento</h2>
      ${linhasForma ? `<ul class="lista-valores">${linhasForma}</ul>` : estadoVazio('Sem vendas.')}
      <h2 class="cartao__titulo cartao__titulo--espaco">Despesas por categoria</h2>
      ${linhasDespesa ? `<ul class="lista-valores">${linhasDespesa}</ul>` : estadoVazio('Sem despesas no período.')}
    </section>`;
}

/* ---------- Filamento ---------- */
function formatarGramas(gramas) {
  return gramas >= 1000 ? `${formatarNumero(gramas / 1000)} kg` : `${formatarNumero(gramas)} g`;
}

function htmlFilamento(consumo) {
  if (!consumo) return '';
  const linhas = consumo.linhas.map((l) => `
    <tr><td>${escaparHtml(l.nome)}</td><td class="numero">${formatarGramas(l.vendidoG)}</td>
      <td class="numero">${l.perdidoG ? formatarGramas(l.perdidoG) : '—'}</td><td class="numero">${formatarMoeda(l.custo)}</td></tr>`).join('');
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Filamento gasto</h2>
        <strong>${formatarGramas(consumo.totalG)} · ${formatarMoeda(consumo.custo)}</strong></div>
      ${linhas ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Rolo</th><th class="numero">Vendas*</th><th class="numero">Perdas</th><th class="numero">Custo</th></tr></thead><tbody>${linhas}</tbody></table></div>
        <p class="nota">* Já inclui a margem de falha. As perdas registradas à mão aparecem aqui, mas não entram no lucro (a margem de falha já cobre esse custo).</p>`
        : estadoVazio('Nenhum consumo de filamento no período.')}
    </section>`;
}

/* ---------- Render ---------- */
function aplicarDimensoes(area) {
  requestAnimationFrame(() => {
    area.querySelectorAll('[data-largura]').forEach((el) => el.style.setProperty('--largura', `${el.dataset.largura}%`));
    area.querySelectorAll('[data-altura]').forEach((el) => el.style.setProperty('--altura', el.dataset.altura));
  });
}

function renderizarRelatorio(area, dados) {
  const { relatorio, baldes, ranking, totaisForma } = dados;
  area.innerHTML = `
    ${htmlIndicadores(relatorio)}
    <div class="grade-relatorio">
      ${htmlGrafico(baldes)}
      ${htmlDistribuicao(relatorio)}
      ${htmlRanking(ranking)}
      ${htmlFormasEDespesas(totaisForma, relatorio.despesas.porCategoria)}
      ${htmlFilamento(dados.filamento)}
    </div>`;
  aplicarDimensoes(area);
}

async function carregarDados(loja) {
  const { inicio, fim } = intervaloDoPeriodo(estado.tipo, estado.referencia);
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  const [vendas, despesas, rolos, movimentos] = await Promise.all([
    listarVendas(loja.id, inicio, fim), listarDespesas(loja.id),
    eh3d ? listarFilamentos(loja.id) : [], eh3d ? listarMovimentosFilamento(loja.id, inicio, fim) : [],
  ]);
  return {
    filamento: eh3d ? consumoFilamentoNoPeriodo(vendas, movimentos.filter((m) => m.tipo === 'perda'), rolos) : null,
    vendas,
    relatorio: montarRelatorio(vendas, despesas, estado.tipo, inicio, fim),
    baldes: agruparVendasNoTempo(vendas, estado.tipo, inicio),
    ranking: rankingDeProdutos(vendas),
    totaisForma: totaisPorFormaPagamento(vendas),
  };
}

/* ---------- Exportação ---------- */
function linhaCsv(campos) {
  return campos.map((c) => `"${String(c ?? '').replaceAll('"', '""')}"`).join(';');
}

function exportarCsv(vendas) {
  if (!vendas.length) { mostrarToast('Nenhuma venda para exportar.', 'aviso'); return; }
  const cabecalho = linhaCsv(['Data', 'Itens', 'Forma', 'Subtotal', 'Desconto', 'Frete cobrado', 'Frete pago', 'Taxa', 'Custo', 'Total', 'Lucro', 'Cliente']);
  const linhas = vendas.map((v) => linhaCsv([
    formatarDataHora(v.data), v.itens.map((i) => `${i.quantidade}x ${i.nome}`).join(' | '), FORMAS_PAGAMENTO[v.formaPagamento],
    v.resumo.subtotal, v.resumo.desconto, v.resumo.freteCobrado, v.resumo.fretePago, v.resumo.taxaValor,
    v.resumo.custoProdutos, v.resumo.total, v.resumo.lucro, v.cliente,
  ].map((c) => (typeof c === 'number' ? String(c).replace('.', ',') : c))));
  const blob = new Blob([`﻿${[cabecalho, ...linhas].join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `vendas-${estado.tipo}-${rotuloDoPeriodo(estado.tipo, estado.referencia).replaceAll(' ', '-')}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  container.innerHTML = htmlEstrutura();
  const area = container.querySelector('#area-relatorio');
  let vendasAtuais = [];

  async function atualizar() {
    container.querySelector('#rotulo-periodo').textContent = rotuloDoPeriodo(estado.tipo, estado.referencia);
    container.querySelectorAll('[data-periodo]').forEach((aba) => aba.setAttribute('aria-selected', String(aba.dataset.periodo === estado.tipo)));
    area.classList.add('area--atualizando');
    try {
      const dados = await carregarDados(contexto.loja);
      if (!contexto.estaAtiva()) return;
      vendasAtuais = dados.vendas;
      renderizarRelatorio(area, dados);
    } catch (erro) {
      area.innerHTML = estadoVazio(mensagemDeErro(erro));
    } finally {
      area.classList.remove('area--atualizando');
    }
  }

  container.querySelectorAll('[data-periodo]').forEach((aba) => aba.addEventListener('click', () => { estado.tipo = aba.dataset.periodo; atualizar(); }));
  container.querySelectorAll('[data-passo]').forEach((botao) => botao.addEventListener('click', () => {
    estado.referencia = deslocarReferencia(estado.tipo, estado.referencia, Number(botao.dataset.passo));
    atualizar();
  }));
  container.querySelector('[data-hoje]').addEventListener('click', () => { estado.referencia = new Date(); atualizar(); });
  container.querySelector('#botao-exportar').addEventListener('click', () => exportarCsv(vendasAtuais));
  await atualizar();
}
