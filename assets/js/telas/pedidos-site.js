/* ==========================================================================
   Pedidos do site: o cliente monta o carrinho no site e o pedido cai aqui.
   "Lançar venda" leva o pedido para a Nova venda (baixa o estoque ao registrar).
   ========================================================================== */
import {
  listarPedidosSite, alterarStatusPedidoSite, excluirPedidoSite, sincronizarVitrineCompleta, STATUS_PEDIDO_SITE,
} from '../servicos/vitrine.js';
import { VARIACAO_UNICA } from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarDataHora, escaparHtml, confirmar, mostrarToast, mensagemDeErro,
  estadoVazio, estadoCarregando, comCarregamento,
} from '../nucleo/interface.js';

const CHAVE_PEDIDO_SITE = 'pedidoSitePendente';
const ROTULO_STATUS = { novo: 'Novo', confirmado: 'Virou venda', cancelado: 'Cancelado' };

function htmlItensPedido(pedido) {
  return (pedido.itens || []).map((item) => `
    <li><span>${item.quantidade}× ${escaparHtml(item.nome)}${item.variacao && item.variacao !== VARIACAO_UNICA ? ` <small>(${escaparHtml(item.variacao)})</small>` : ''}</span>
      <span class="numero">${formatarMoeda((Number(item.precoUnitario) || 0) * (Number(item.quantidade) || 0))}</span></li>`).join('');
}

function htmlFretePedido(pedido) {
  const f = pedido.frete;
  if (!f) return '<p class="pedido-site__frete"><small>Frete: a combinar</small></p>';
  const prazo = f.prazo ? ` · ${f.prazo} ${f.prazo === 1 ? 'dia útil' : 'dias úteis'}` : '';
  const cep = f.cep ? ` · CEP ${escaparHtml(f.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2'))}` : '';
  return `<p class="pedido-site__frete" style="margin:0;display:flex;justify-content:space-between"><span>Frete: ${escaparHtml(f.servico || '')}<small>${prazo}${cep}</small></span>
    <strong>${Number(f.valor) === 0 ? 'Grátis' : formatarMoeda(f.valor)}</strong></p>`;
}

function htmlCartaoPedido(pedido) {
  const novo = pedido.status === STATUS_PEDIDO_SITE.NOVO;
  return `
    <article class="cartao pedido-site ${novo ? 'pedido-site--novo' : ''}" data-pedido="${pedido.id}">
      <header class="pedido-site__topo">
        <strong>#${escaparHtml(pedido.codigo || pedido.id.slice(0, 6))}</strong>
        <span class="selo selo--${pedido.status}">${ROTULO_STATUS[pedido.status] || pedido.status}</span>
        <small>${pedido.criadoEm ? formatarDataHora(pedido.criadoEm) : ''}</small>
      </header>
      <p class="pedido-site__cliente">${escaparHtml(pedido.cliente || 'Cliente sem nome')}${pedido.regiao ? ` · ${escaparHtml(pedido.regiao)}` : ''}</p>
      <ul class="pedido-site__itens">${htmlItensPedido(pedido)}</ul>
      ${htmlFretePedido(pedido)}
      <p class="pedido-site__total">Total <strong>${formatarMoeda((Number(pedido.total) || 0) + (pedido.frete ? Number(pedido.frete.valor) || 0 : 0))}</strong></p>
      <div class="pedido-site__acoes">
        ${novo ? `<button type="button" class="botao botao--primario" data-lancar>Lançar venda</button>
          <button type="button" class="botao botao--fantasma" data-cancelar-pedido>Cancelar</button>`
    : '<button type="button" class="botao botao--fantasma botao--pequeno" data-apagar-pedido>Apagar</button>'}
      </div>
    </article>`;
}

function htmlLista(pedidos) {
  const novos = pedidos.filter((p) => p.status === STATUS_PEDIDO_SITE.NOVO);
  const resolvidos = pedidos.filter((p) => p.status !== STATUS_PEDIDO_SITE.NOVO);
  return `
    <h2 class="titulo-secao">Aguardando (${novos.length})</h2>
    ${novos.length ? `<div class="grade-pedidos">${novos.map(htmlCartaoPedido).join('')}</div>` : estadoVazio('Nenhum pedido novo. Quando alguém finalizar no site, aparece aqui.')}
    ${resolvidos.length ? `<details class="mais-opcoes"><summary>Histórico <small>${resolvidos.length} pedido(s)</small></summary>
      <div class="mais-opcoes__corpo grade-pedidos">${resolvidos.map(htmlCartaoPedido).join('')}</div></details>` : ''}`;
}

/** Quantos pedidos novos (para o Início). */
export async function contarPedidosNovos(lojaId) {
  const pedidos = await listarPedidosSite(lojaId);
  return pedidos.filter((p) => p.status === STATUS_PEDIDO_SITE.NOVO).length;
}

export async function montar(container, contexto) {
  container.innerHTML = `
    <div class="barra-acoes">
      <p class="barra-acoes__texto">Pedidos feitos no site. Confira no WhatsApp e lance a venda para baixar o estoque.</p>
      <button type="button" class="botao botao--secundario" id="botao-sincronizar-site">↻ Sincronizar site</button>
    </div>
    <section class="pilha" id="lista-pedidos-site">${estadoCarregando()}</section>`;
  const lista = container.querySelector('#lista-pedidos-site');
  let pedidos = [];

  async function recarregar() {
    try {
      pedidos = await listarPedidosSite(contexto.loja.id);
      if (contexto.estaAtiva()) lista.innerHTML = htmlLista(pedidos);
    } catch (erro) {
      lista.innerHTML = estadoVazio(mensagemDeErro(erro));
    }
  }

  async function executar(acao, mensagem) {
    try {
      await acao();
      mostrarToast(mensagem);
      await recarregar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  }

  lista.addEventListener('click', async (evento) => {
    const cartao = evento.target.closest('[data-pedido]');
    if (!cartao) return;
    const id = cartao.dataset.pedido;
    if (evento.target.closest('[data-lancar]')) {
      sessionStorage.setItem(CHAVE_PEDIDO_SITE, id);
      window.location.hash = '#nova-venda';
    }
    if (evento.target.closest('[data-cancelar-pedido]') && await confirmar('Cancelar este pedido? O estoque não muda.', 'Cancelar pedido')) {
      await executar(() => alterarStatusPedidoSite(contexto.loja.id, id, STATUS_PEDIDO_SITE.CANCELADO), 'Pedido cancelado.');
    }
    if (evento.target.closest('[data-apagar-pedido]') && await confirmar('Apagar este pedido do histórico?', 'Apagar')) {
      await executar(() => excluirPedidoSite(contexto.loja.id, id), 'Pedido apagado.');
    }
  });

  container.querySelector('#botao-sincronizar-site').addEventListener('click', async (evento) => {
    try {
      const total = await comCarregamento(evento.currentTarget, () => sincronizarVitrineCompleta(contexto.loja.id));
      mostrarToast(`Site atualizado: ${total} produto(s) à mostra.`);
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });

  await recarregar();
}
