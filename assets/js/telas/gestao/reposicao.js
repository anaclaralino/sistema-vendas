/* ==========================================================================
   Gestão › Reposição: o que repor, pedidos ao fornecedor/produção
   e entrada no estoque quando a mercadoria chega.
   ========================================================================== */
import {
  criarPedido, editarPedido, receberPedido, alterarStatusPedido, excluirPedido,
} from '../../servicos/repositorio.js';
import { sugestaoDeReposicao, totalDoPedido, diasAte, arredondar, partesDaVariacao, posicaoTamanho } from '../../nucleo/calculos.js';
import {
  formatarMoeda, formatarData, escaparHtml, lerNumero, estadoVazio, paraInputData, dataDeInput,
} from '../../nucleo/interface.js';
import { abrirFormularioModal, htmlAcoesFormulario, htmlIndicador, executarAcao } from './comum.js';

const DIAS_PREVISAO_PADRAO = 15;
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const MAXIMO_HISTORICO = 10;
const MAXIMO_ITENS_RESUMO = 4;
const ROTULOS_STATUS = { aberto: 'Aguardando', recebido: 'Recebido', cancelado: 'Cancelado' };

function rotuloVariacao(variacao) {
  return variacao === 'UN' ? '' : variacao;
}

function somarDias(data, dias) {
  return new Date(data.getTime() + dias * MS_POR_DIA);
}

/* ---------- Sugestão ---------- */
/** Produto → tamanho → cores, mantendo o índice original de cada variação. */
function agruparSugestao(sugestao, produtos) {
  const porProduto = new Map();
  sugestao.forEach((item, indice) => {
    const { tamanho, cor } = partesDaVariacao(item.variacao);
    if (!porProduto.has(item.produtoId)) porProduto.set(item.produtoId, { nome: item.nome, tamanhos: new Map() });
    const tamanhos = porProduto.get(item.produtoId).tamanhos;
    if (!tamanhos.has(tamanho)) tamanhos.set(tamanho, []);
    tamanhos.get(tamanho).push({ ...item, cor, indice });
  });
  return [...porProduto.entries()].map(([id, grupo]) => {
    const ordemCores = produtos.find((p) => p.id === id)?.cores || [];
    const posicaoCor = (cor) => (ordemCores.indexOf(cor) + 1 || ordemCores.length + 1);
    const tamanhos = [...grupo.tamanhos.entries()].sort(([a], [b]) => posicaoTamanho(a) - posicaoTamanho(b))
      .map(([tamanho, cores]) => [tamanho, cores.sort((x, y) => posicaoCor(x.cor) - posicaoCor(y.cor))]);
    return { nome: grupo.nome, tamanhos };
  });
}

function htmlCorReposicao(item) {
  return `<div class="reposicao-cor" data-sugestao="${item.indice}">
      <input type="checkbox" data-incluir checked aria-label="Incluir ${escaparHtml(item.cor || item.variacao)}">
      <span class="reposicao-cor__nome">${escaparHtml(item.cor || 'Qtd.')}<small class="${item.atual <= 0 ? 'valor--negativo' : ''}">tem ${item.atual}</small></span>
      <input class="campo__entrada campo__entrada--grade" type="number" min="1" step="1" data-quantidade value="${item.quantidade}" aria-label="Pedir ${escaparHtml(item.variacao)}">
    </div>`;
}

function htmlTamanhoReposicao([tamanho, cores]) {
  return `<tr class="reposicao-tamanho" data-linha>
      <td><input type="checkbox" data-marcar-linha checked aria-label="Marcar tamanho ${escaparHtml(tamanho)}"></td>
      <td><b class="reposicao-tamanho__rotulo">${tamanho === 'UN' ? 'Único' : escaparHtml(tamanho)}</b></td>
      <td><div class="reposicao-cores">${cores.map(htmlCorReposicao).join('')}</div></td>
      <td class="numero"><input class="campo__entrada campo__entrada--preco" type="number" min="0" step="0.01" data-custo value="${cores[0].custoUnitario}" aria-label="Custo unitário"></td>
    </tr>`;
}

function htmlGrupoReposicao(grupo) {
  const itens = grupo.tamanhos.flatMap(([, cores]) => cores);
  const pecas = itens.reduce((t, i) => t + i.quantidade, 0);
  return `<tr class="reposicao-grupo"><td colspan="4"><strong>${escaparHtml(grupo.nome)}</strong>
      <small class="sublinha">${itens.length} variação(ões) · sugestão ${pecas} peça(s)</small></td></tr>
    ${grupo.tamanhos.map(htmlTamanhoReposicao).join('')}`;
}

function htmlSugestao(sugestao, gestao, produtos) {
  const corpo = sugestao.length
    ? `<div class="tabela-rolagem"><table class="tabela tabela--reposicao"><thead><tr>
        <th><input type="checkbox" data-marcar-todos checked aria-label="Marcar todos"></th><th>Tamanho</th><th>Cores · quanto pedir</th>
        <th class="numero">Custo un.</th></tr></thead><tbody>
        ${agruparSugestao(sugestao, produtos).map(htmlGrupoReposicao).join('')}
      </tbody></table></div>
      <div class="barra-acoes"><span class="barra-acoes__texto">Total estimado <strong data-total-sugestao></strong></span>
        <button type="button" class="botao botao--primario" data-pedido-sugestao>Criar pedido com os marcados</button></div>`
    : '<p class="tudo-certo"><span aria-hidden="true">✓</span> Nada para repor agora.</p>';
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">O que repor <small class="sublinha">Variações com até ${gestao.estoqueMinimo} un. (contando o que já está a caminho) · sugestão para completar ${gestao.estoqueIdeal} un. (ajuste em Visão geral › Metas e avisos)</small></h2>
        <button type="button" class="botao botao--fantasma botao--pequeno" data-pedido-manual>＋ Pedido manual</button></div>
      ${corpo}
    </section>`;
}

function lerSugestaoMarcada(painel, sugestao) {
  return [...painel.querySelectorAll('[data-sugestao]')]
    .filter((cor) => cor.querySelector('[data-incluir]').checked)
    .map((cor) => ({
      ...sugestao[Number(cor.dataset.sugestao)],
      quantidade: Math.trunc(lerNumero(cor.querySelector('[data-quantidade]'))),
      custoUnitario: arredondar(lerNumero(cor.closest('[data-linha]').querySelector('[data-custo]'))),
    }))
    .filter((item) => item.quantidade > 0);
}

/** Caixas em cascata: todos → tamanho → cor; e o tamanho reflete suas cores. */
function sincronizarMarcacoes(painel, alvo) {
  if (alvo.matches('[data-marcar-todos]')) {
    painel.querySelectorAll('[data-incluir], [data-marcar-linha]').forEach((caixa) => { caixa.checked = alvo.checked; });
  } else if (alvo.matches('[data-marcar-linha]')) {
    alvo.closest('[data-linha]').querySelectorAll('[data-incluir]').forEach((caixa) => { caixa.checked = alvo.checked; });
  } else if (alvo.matches('[data-incluir]')) {
    const linha = alvo.closest('[data-linha]');
    linha.querySelector('[data-marcar-linha]').checked = [...linha.querySelectorAll('[data-incluir]')].some((c) => c.checked);
  }
  painel.querySelectorAll('[data-sugestao]').forEach((cor) => cor.classList.toggle('reposicao-cor--fora', !cor.querySelector('[data-incluir]').checked));
}

/* ---------- Pedidos ---------- */
function htmlItensResumo(itens) {
  const visiveis = itens.slice(0, MAXIMO_ITENS_RESUMO)
    .map((i) => `${i.quantidade}× ${escaparHtml(i.nome)}${rotuloVariacao(i.variacao) ? ` (${escaparHtml(i.variacao)})` : ''}`).join(' · ');
  const resto = itens.length - MAXIMO_ITENS_RESUMO;
  return resto > 0 ? `${visiveis} · e mais ${resto} item(ns)` : visiveis;
}

function htmlPedidoAberto(pedido, hoje) {
  const atrasado = pedido.previsao && diasAte(pedido.previsao, hoje) < 0;
  const pecas = pedido.itens.reduce((t, i) => t + i.quantidade, 0);
  return `
    <article class="pedido ${atrasado ? 'pedido--atrasado' : ''}">
      <div class="pedido__topo">
        <div><strong class="rolo__nome">${escaparHtml(pedido.fornecedor || 'Sem fornecedor')}</strong>
          <small class="sublinha">Feito em ${formatarData(pedido.criadoEm)}${pedido.previsao ? ` · chega ${formatarData(pedido.previsao)}` : ''}</small></div>
        <span class="etiqueta ${atrasado ? 'etiqueta--perigo' : 'etiqueta--alerta'}">${atrasado ? 'Atrasado' : 'Aguardando'}</span>
      </div>
      <p class="pedido__itens">${htmlItensResumo(pedido.itens)}</p>
      <div class="pedido__rodape">
        <span>${pecas} peça(s) · <strong>${formatarMoeda(pedido.total)}</strong></span>
        <div class="rolo__acoes">
          <button type="button" class="botao botao--primario botao--pequeno" data-acao="receber" data-id="${pedido.id}">✓ Chegou</button>
          <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="editar" data-id="${pedido.id}">Editar</button>
          <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="cancelar" data-id="${pedido.id}">Cancelar</button>
        </div>
      </div>
    </article>`;
}

function htmlHistorico(pedidos) {
  const fechados = pedidos.filter((p) => p.status !== 'aberto').slice(0, MAXIMO_HISTORICO);
  if (!fechados.length) return '';
  const linhas = fechados.map((p) => `
    <tr class="${p.status === 'cancelado' ? 'linha--inativa' : ''}">
      <td>${escaparHtml(p.fornecedor || 'Sem fornecedor')}<small class="sublinha">${htmlItensResumo(p.itensRecebidos || p.itens)}</small></td>
      <td>${ROTULOS_STATUS[p.status]}${p.recebidoEm ? `<small class="sublinha">${formatarData(p.recebidoEm)}</small>` : ''}</td>
      <td class="numero">${formatarMoeda(p.total)}</td>
      <td class="acoes-linha"><button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir" data-id="${p.id}" aria-label="Excluir do histórico">🗑</button></td>
    </tr>`).join('');
  return `<section class="cartao"><h2 class="cartao__titulo">Histórico de pedidos</h2>
    <div class="tabela-rolagem"><table class="tabela"><tbody>${linhas}</tbody></table></div></section>`;
}

/* ---------- Formulário de pedido ---------- */
function htmlOpcoesProduto(produtos, selecionado) {
  return produtos.filter((p) => p.ativo !== false)
    .map((p) => `<option value="${p.id}" ${p.id === selecionado ? 'selected' : ''}>${escaparHtml(p.nome)}</option>`).join('');
}

function htmlOpcoesVariacao(produto, selecionada) {
  return Object.keys(produto?.estoque || { UN: 0 })
    .map((v) => `<option value="${escaparHtml(v)}" ${v === selecionada ? 'selected' : ''}>${v === 'UN' ? 'Único' : escaparHtml(v)}</option>`).join('');
}

function htmlLinhaItem(produtos, item = {}) {
  const produto = produtos.find((p) => p.id === item.produtoId) || produtos.find((p) => p.ativo !== false);
  return `
    <div class="linha-pedido">
      <select class="campo__entrada" data-item-produto aria-label="Produto">${htmlOpcoesProduto(produtos, produto?.id)}</select>
      <select class="campo__entrada" data-item-variacao aria-label="Variação">${htmlOpcoesVariacao(produto, item.variacao)}</select>
      <input class="campo__entrada" type="number" min="1" step="1" data-item-quantidade value="${item.quantidade ?? 1}" placeholder="Qtd." aria-label="Quantidade" title="Quantidade">
      <input class="campo__entrada" type="number" min="0" step="0.01" data-item-custo value="${item.custoUnitario ?? (produto?.custoBase ?? produto?.custo ?? '')}" placeholder="Custo un." aria-label="Custo unitário" title="Custo unitário (R$)">
      <button type="button" class="botao-icone botao-icone--perigo" data-remover-item aria-label="Remover">✕</button>
    </div>`;
}

function lerItensDoPedido(formulario, produtos) {
  return [...formulario.querySelectorAll('.linha-pedido')].map((linha) => {
    const produtoId = linha.querySelector('[data-item-produto]').value;
    return {
      produtoId,
      nome: produtos.find((p) => p.id === produtoId)?.nome || '',
      variacao: linha.querySelector('[data-item-variacao]').value,
      quantidade: Math.trunc(lerNumero(linha.querySelector('[data-item-quantidade]'))),
      custoUnitario: arredondar(lerNumero(linha.querySelector('[data-item-custo]'))),
    };
  }).filter((i) => i.produtoId && i.quantidade > 0);
}

function htmlFormularioPedido(itens, produtos, hoje, pedido = null) {
  const previsao = pedido?.previsao || somarDias(hoje, DIAS_PREVISAO_PADRAO);
  const blocoConta = pedido ? '<p class="nota">Se este pedido tem conta a pagar em aberto, o valor dela é atualizado junto.</p>' : `
      <label class="interruptor"><input type="checkbox" name="gerarConta" checked> Criar conta a pagar deste pedido</label>
      <label class="campo" data-vencimento><span class="campo__rotulo">Vencimento da conta</span><input class="campo__entrada" type="date" name="vencimento" value="${paraInputData(somarDias(hoje, DIAS_PREVISAO_PADRAO))}"></label>
      <p class="nota">A conta não vira despesa: o custo das peças já entra no lucro de cada venda.</p>`;
  return `
    <form class="formulario" novalidate>
      <div class="grade-campos grade-campos--2">
        <label class="campo"><span class="campo__rotulo">Fornecedor / confecção</span><input class="campo__entrada" name="fornecedor" maxlength="80" placeholder="Ex.: Malharia Silva" value="${escaparHtml(pedido?.fornecedor || '')}"></label>
        <label class="campo"><span class="campo__rotulo">Previsão de chegada</span><input class="campo__entrada" type="date" name="previsao" value="${paraInputData(previsao)}"></label>
      </div>
      <div class="cabecalho-pedido" aria-hidden="true"><span>Produto</span><span>Variação</span><span>Qtd.</span><span>Custo un.</span><span></span></div>
      <div class="lista-pedido" id="itens-pedido">${(itens.length ? itens : [{}]).map((i) => htmlLinhaItem(produtos, i)).join('')}</div>
      <button type="button" class="botao botao--fantasma botao--pequeno" data-adicionar-item>＋ Adicionar item</button>
      <p class="previa-lucro" data-total-pedido></p>
      ${blocoConta}
      ${htmlAcoesFormulario(pedido ? 'Salvar pedido' : 'Criar pedido')}
    </form>`;
}

function vincularFormularioPedido(formulario, produtos) {
  const lista = formulario.querySelector('#itens-pedido');
  const atualizar = () => {
    const itens = lerItensDoPedido(formulario, produtos);
    formulario.querySelector('[data-total-pedido]').innerHTML = `Total do pedido <strong>${formatarMoeda(totalDoPedido(itens))}</strong> · ${itens.reduce((t, i) => t + i.quantidade, 0)} peça(s)`;
    const vencimento = formulario.querySelector('[data-vencimento]');
    if (vencimento) vencimento.hidden = !formulario.elements.gerarConta.checked;
  };
  formulario.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-adicionar-item]')) lista.insertAdjacentHTML('beforeend', htmlLinhaItem(produtos));
    evento.target.closest('[data-remover-item]')?.closest('.linha-pedido').remove();
    atualizar();
  });
  formulario.addEventListener('change', (evento) => {
    const seletor = evento.target.closest('[data-item-produto]');
    if (seletor) {
      const produto = produtos.find((p) => p.id === seletor.value);
      const linha = seletor.closest('.linha-pedido');
      linha.querySelector('[data-item-variacao]').innerHTML = htmlOpcoesVariacao(produto);
      linha.querySelector('[data-item-custo]').value = produto?.custoBase ?? produto?.custo ?? '';
    }
    atualizar();
  });
  formulario.addEventListener('input', atualizar);
  atualizar();
}

function abrirNovoPedido(itens, { contexto, dados, recarregar }) {
  const produtos = dados.produtos.filter((p) => p.controlaEstoque);
  if (!produtos.length) return;
  abrirFormularioModal({
    titulo: 'Novo pedido de reposição',
    mensagemSucesso: 'Pedido criado.',
    html: htmlFormularioPedido(itens, produtos, dados.hoje),
    aoAbrir: (formulario) => vincularFormularioPedido(formulario, produtos),
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      const itensPedido = lerItensDoPedido(formulario, produtos);
      if (!itensPedido.length) throw new Error('Adicione pelo menos um item ao pedido.');
      const pedido = { fornecedor: c.fornecedor.value.trim(), previsao: dataDeInput(c.previsao.value), itens: itensPedido };
      await criarPedido(contexto.loja.id, pedido, c.gerarConta.checked ? { vencimento: dataDeInput(c.vencimento.value) || dados.hoje } : null);
      recarregar();
    },
  });
}

function abrirEdicaoPedido(pedido, { contexto, dados, recarregar }) {
  const produtos = dados.produtos.filter((p) => p.controlaEstoque);
  abrirFormularioModal({
    titulo: 'Editar pedido',
    mensagemSucesso: 'Pedido atualizado.',
    html: htmlFormularioPedido(pedido.itens || [], produtos, dados.hoje, pedido),
    aoAbrir: (formulario) => vincularFormularioPedido(formulario, produtos),
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      const itensPedido = lerItensDoPedido(formulario, produtos);
      if (!itensPedido.length) throw new Error('Adicione pelo menos um item ao pedido.');
      await editarPedido(contexto.loja.id, pedido.id, { fornecedor: c.fornecedor.value.trim(), previsao: dataDeInput(c.previsao.value), itens: itensPedido });
      recarregar();
    },
  });
}

function abrirRecebimento(pedido, { contexto, dados, recarregar }) {
  const linhas = pedido.itens.map((item, i) => `
    <tr data-item="${i}"><td><strong>${escaparHtml(item.nome)}</strong>${rotuloVariacao(item.variacao) ? `<small class="sublinha">${escaparHtml(item.variacao)}</small>` : ''}</td>
      <td class="numero">${item.quantidade}</td>
      <td class="numero"><input class="campo__entrada campo__entrada--grade" type="number" min="0" step="1" data-recebido value="${item.quantidade}"></td></tr>`).join('');
  abrirFormularioModal({
    titulo: `Chegou: ${pedido.fornecedor || 'pedido'}`,
    mensagemSucesso: 'Estoque atualizado com o pedido.',
    html: `
      <form class="formulario" novalidate>
        <p class="nota">Confira o que chegou de verdade. A quantidade entra no estoque de cada variação.</p>
        <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Item</th><th class="numero">Pedido</th><th class="numero">Chegou</th></tr></thead><tbody>${linhas}</tbody></table></div>
        <label class="interruptor"><input type="checkbox" name="atualizarCusto" checked> Atualizar o custo dos produtos com o custo deste pedido</label>
        ${htmlAcoesFormulario('Dar entrada no estoque')}
      </form>`,
    aoEnviar: async (formulario) => {
      const itensRecebidos = [...formulario.querySelectorAll('[data-item]')].map((linha) => ({
        ...pedido.itens[Number(linha.dataset.item)], quantidade: Math.trunc(lerNumero(linha.querySelector('[data-recebido]'))),
      }));
      await receberPedido(contexto.loja.id, pedido, {
        itensRecebidos, atualizarCusto: formulario.elements.atualizarCusto.checked, produtos: dados.produtos,
      });
      recarregar();
    },
  });
}

/* ---------- Montagem ---------- */
function atualizarTotalSugestao(painel, sugestao) {
  const alvo = painel.querySelector('[data-total-sugestao]');
  if (alvo) alvo.textContent = formatarMoeda(totalDoPedido(lerSugestaoMarcada(painel, sugestao)));
}

function vincularAcoes(painel, ctx, sugestao) {
  const { contexto, dados, recarregar } = ctx;
  painel.addEventListener('input', () => atualizarTotalSugestao(painel, sugestao));
  painel.addEventListener('change', (evento) => {
    if (evento.target.type !== 'checkbox') return;
    sincronizarMarcacoes(painel, evento.target);
    atualizarTotalSugestao(painel, sugestao);
  });
  painel.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-pedido-sugestao]')) abrirNovoPedido(lerSugestaoMarcada(painel, sugestao), ctx);
    if (evento.target.closest('[data-pedido-manual]')) abrirNovoPedido([], ctx);
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const pedido = dados.pedidos.find((p) => p.id === botao.dataset.id);
    const lojaId = contexto.loja.id;
    const acoes = {
      receber: () => abrirRecebimento(pedido, ctx),
      editar: () => abrirEdicaoPedido(pedido, ctx),
      cancelar: () => executarAcao({
        pergunta: 'Cancelar este pedido? Se criou conta a pagar, exclua-a no Financeiro.', textoConfirmar: 'Cancelar pedido',
        sucesso: 'Pedido cancelado.', acao: () => alterarStatusPedido(lojaId, pedido.id, 'cancelado'), recarregar,
      }),
      excluir: () => executarAcao({
        pergunta: 'Tirar este pedido do histórico? O estoque não muda.', textoConfirmar: 'Excluir',
        sucesso: 'Pedido excluído.', acao: () => excluirPedido(lojaId, pedido.id), recarregar,
      }),
    };
    acoes[botao.dataset.acao]?.();
  });
}

export function renderizar(painel, ctx) {
  const { contexto, dados } = ctx;
  const gestao = contexto.loja.config.gestao;
  const sugestao = sugestaoDeReposicao(dados.produtos, gestao, dados.pedidos);
  const abertos = dados.pedidos.filter((p) => p.status === 'aberto');
  const pecasACaminho = abertos.reduce((t, p) => t + p.itens.reduce((s, i) => s + i.quantidade, 0), 0);
  const semProdutos = !dados.produtos.some((p) => p.controlaEstoque);
  painel.innerHTML = `
    <section class="indicadores indicadores--tres">
      ${htmlIndicador({ rotulo: 'Variações para repor', valor: String(sugestao.length), modificador: sugestao.length ? 'indicador--alerta' : '' })}
      ${htmlIndicador({ rotulo: 'Pedidos em aberto', valor: String(abertos.length), detalhe: `${pecasACaminho} peça(s) a caminho` })}
      ${htmlIndicador({ rotulo: 'Valor a caminho', valor: formatarMoeda(abertos.reduce((t, p) => t + p.total, 0)) })}
    </section>
    ${semProdutos ? estadoVazio('Nenhum produto controla estoque ainda.') : htmlSugestao(sugestao, gestao, dados.produtos)}
    <section class="cartao"><h2 class="cartao__titulo">Pedidos em aberto</h2>
      ${abertos.length ? `<div class="pedidos">${abertos.map((p) => htmlPedidoAberto(p, dados.hoje)).join('')}</div>` : estadoVazio('Nenhum pedido aguardando chegada.')}
    </section>
    ${htmlHistorico(dados.pedidos)}`;
  atualizarTotalSugestao(painel, sugestao);
  vincularAcoes(painel, ctx, sugestao);
}
