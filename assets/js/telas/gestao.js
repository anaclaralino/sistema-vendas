/* ==========================================================================
   Gestão: visão geral (alertas, metas, indicadores), estoque e financeiro.
   Carrega tudo uma vez e entrega para a aba ativa.
   ========================================================================== */
import {
  listarProdutos, listarFilamentos, listarInsumos, listarContas, listarDespesas, listarVendas, listarPedidos, listarFilmesDtf, listarMovimentosCaixa,
} from '../servicos/repositorio.js';
import { TIPOS_LOJA } from '../nucleo/calculos.js';
import { estadoCarregando, estadoVazio, mensagemDeErro } from '../nucleo/interface.js';
import * as abaVisaoGeral from './gestao/visao-geral.js';
import * as abaEstoque from './gestao/estoque.js';
import * as abaFinanceiro from './gestao/financeiro.js';
import * as abaReposicao from './gestao/reposicao.js';
import * as abaDivisao from './gestao/divisao.js';

/* Parcelado vai até 12x: 12 meses de vendas cobrem todos os repasses futuros do cartão. */
const MESES_DE_HISTORICO = 12;
const ABAS = {
  visao: { rotulo: 'Visão geral', modulo: abaVisaoGeral },
  estoque: { rotulo: 'Estoque', modulo: abaEstoque },
  reposicao: { rotulo: 'Reposição', modulo: abaReposicao },
  financeiro: { rotulo: 'Financeiro', modulo: abaFinanceiro },
  divisao: { rotulo: 'Divisão do lucro', modulo: abaDivisao },
};
let abaLembrada = 'visao';

async function carregarDados(loja) {
  const hoje = new Date();
  const inicioVendas = new Date(hoje.getFullYear(), hoje.getMonth() - MESES_DE_HISTORICO, 1);
  const fimVendas = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1);
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  const [produtos, rolos, insumos, contas, despesas, vendas, pedidos, filmesDtf, movimentosCaixa] = await Promise.all([
    listarProdutos(loja.id),
    eh3d ? listarFilamentos(loja.id) : [],
    listarInsumos(loja.id),
    listarContas(loja.id),
    listarDespesas(loja.id),
    listarVendas(loja.id, inicioVendas, fimVendas),
    listarPedidos(loja.id),
    eh3d ? [] : listarFilmesDtf(loja.id),
    listarMovimentosCaixa(loja.id),
  ]);
  return { hoje, produtos, rolos, insumos, contas, despesas, vendas, pedidos, filmesDtf, movimentosCaixa };
}

function htmlAbas() {
  return Object.entries(ABAS).map(([chave, { rotulo }]) => `
    <button type="button" class="abas__item" role="tab" data-aba="${chave}" aria-selected="false">${rotulo}</button>`).join('');
}

export async function montar(container, contexto) {
  container.innerHTML = `
    <div class="barra-acoes"><div class="abas" role="tablist" aria-label="Áreas da gestão">${htmlAbas()}</div></div>
    <div id="area-gestao">${estadoCarregando()}</div>`;
  const area = container.querySelector('#area-gestao');
  let dados = null;

  function mostrarAba(nome) {
    abaLembrada = ABAS[nome] ? nome : 'visao';
    container.querySelectorAll('[data-aba]').forEach((botao) => botao.setAttribute('aria-selected', String(botao.dataset.aba === abaLembrada)));
    const painel = document.createElement('div');
    painel.className = 'pilha';
    area.replaceChildren(painel);
    ABAS[abaLembrada].modulo.renderizar(painel, { contexto, dados, recarregar, irPara: mostrarAba });
  }

  async function recarregar() {
    area.classList.add('area--atualizando');
    try {
      dados = await carregarDados(contexto.loja);
      if (contexto.estaAtiva()) mostrarAba(abaLembrada);
    } catch (erro) {
      area.innerHTML = estadoVazio(mensagemDeErro(erro));
    } finally {
      area.classList.remove('area--atualizando');
    }
  }

  container.querySelector('.abas').addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-aba]');
    if (botao && dados) mostrarAba(botao.dataset.aba);
  });
  await recarregar();
}
