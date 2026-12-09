/* ==========================================================================
   Histórico de vendas por mês, com detalhe e exclusão (devolve o estoque).
   ========================================================================== */
import { listarVendas, excluirVenda, editarVenda } from '../servicos/repositorio.js';
import { FORMAS_PAGAMENTO, FORMAS_CARTAO, bandeiraDaVenda, VARIACAO_UNICA, resumirVendas, calcularResumoVenda, arredondar } from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarPercentual, formatarDataHora, escaparHtml, abrirModal, confirmar, mostrarToast,
  mensagemDeErro, estadoVazio, estadoCarregando, paraInputMes, classeSinal, lerNumero, paraInputDataHora, dataDeInput, comCarregamento,
} from '../nucleo/interface.js';

const PARCELAS_MINIMAS = 2;
const PARCELAS_MAXIMAS = 12;

/* ---------- Lista ---------- */
function descricaoItens(venda) {
  const primeiro = venda.itens[0];
  const resto = venda.itens.length - 1;
  return `${primeiro.quantidade}× ${escaparHtml(primeiro.nome)}${resto > 0 ? ` <small>+${resto}</small>` : ''}`;
}

function rotuloForma(venda) {
  const forma = FORMAS_PAGAMENTO[venda.formaPagamento] || venda.formaPagamento;
  const base = venda.formaPagamento === 'parcelado' ? `${forma} ${venda.parcelas}x` : forma;
  return venda.bandeiraNome ? `${base} · ${escaparHtml(venda.bandeiraNome)}` : base;
}

function htmlLinhaVenda(venda) {
  return `
    <tr data-venda="${venda.id}" tabindex="0">
      <td>${formatarDataHora(venda.data)}</td>
      <td>${descricaoItens(venda)}${venda.cliente ? `<small class="sublinha">${escaparHtml(venda.cliente)}</small>` : ''}</td>
      <td>${rotuloForma(venda)}</td>
      <td class="numero">${formatarMoeda(venda.resumo.total)}</td>
      <td class="numero ${classeSinal(venda.resumo.lucro)}">${formatarMoeda(venda.resumo.lucro)}</td>
    </tr>`;
}

function htmlTotais(vendas) {
  const r = resumirVendas(vendas);
  return `
    <div class="totais-rapidos">
      <span>${r.quantidade} vendas</span>
      <span>Faturado <strong>${formatarMoeda(r.faturamento)}</strong></span>
      <span>Lucro bruto <strong class="${classeSinal(r.lucroBruto)}">${formatarMoeda(r.lucroBruto)}</strong></span>
    </div>`;
}

function htmlLista(vendas) {
  if (!vendas.length) return estadoVazio('Nenhuma venda neste mês.');
  return `
    ${htmlTotais(vendas)}
    <div class="tabela-rolagem"><table class="tabela tabela--interativa">
      <thead><tr><th>Data</th><th>Itens</th><th>Pagamento</th><th class="numero">Total</th><th class="numero">Lucro</th></tr></thead>
      <tbody>${vendas.map(htmlLinhaVenda).join('')}</tbody>
    </table></div>`;
}

/* ---------- Detalhe ---------- */
function htmlDetalhe(venda) {
  const r = venda.resumo;
  const itens = venda.itens.map((item) => `
    <tr><td>${escaparHtml(item.nome)}${item.variacao && item.variacao !== VARIACAO_UNICA ? ` <small>(${escaparHtml(item.variacao)})</small>` : ''}</td>
      <td class="numero">${item.quantidade}</td><td class="numero">${formatarMoeda(item.precoUnitario)}</td>
      <td class="numero">${formatarMoeda(item.custoUnitario)}</td></tr>`).join('');
  const linha = (rotulo, valor, classe = '') => `<div class="resumo-venda__linha ${classe}"><span>${rotulo}</span><strong>${valor}</strong></div>`;
  return `
    <p class="modal__texto">${formatarDataHora(venda.data)} · ${rotuloForma(venda)}${venda.cliente ? ` · ${escaparHtml(venda.cliente)}` : ''}${venda.criadoPor?.nome ? ` · por ${escaparHtml(venda.criadoPor.nome)}` : ''}</p>
    <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Item</th><th class="numero">Qtd</th><th class="numero">Preço</th><th class="numero">Custo</th></tr></thead><tbody>${itens}</tbody></table></div>
    <div class="resumo-venda">
      ${linha('Subtotal', formatarMoeda(r.subtotal))}
      ${linha('Desconto', `− ${formatarMoeda(r.desconto)}`)}
      ${linha('Frete cobrado', `+ ${formatarMoeda(r.freteCobrado)}`)}
      ${linha('Total recebido', formatarMoeda(r.total), 'resumo-venda__linha--total')}
      ${linha(`Taxa (${formatarPercentual(r.taxaPercentual)})`, `− ${formatarMoeda(r.taxaValor)}`, 'resumo-venda__linha--suave')}
      ${linha('Custo dos produtos', `− ${formatarMoeda(r.custoProdutos)}`, 'resumo-venda__linha--suave')}
      ${linha('Frete pago', `− ${formatarMoeda(r.fretePago)}`, 'resumo-venda__linha--suave')}
      ${linha('Lucro', `<span class="${classeSinal(r.lucro)}">${formatarMoeda(r.lucro)}</span> <small>${formatarPercentual(r.margem)}</small>`, 'resumo-venda__linha--lucro')}
    </div>
    ${venda.observacao ? `<p class="nota">Obs.: ${escaparHtml(venda.observacao)}</p>` : ''}
    <div class="modal__acoes">
      <button type="button" class="botao botao--perigo" data-excluir-venda>Excluir venda</button>
      <button type="button" class="botao botao--primario" data-editar-venda>Editar venda</button>
    </div>`;
}

function abrirDetalhe(venda, contexto, aoExcluir) {
  const { modal, fechar } = abrirModal({ titulo: 'Detalhes da venda', largura: 'media', conteudo: htmlDetalhe(venda) });
  modal.querySelector('[data-editar-venda]')?.addEventListener('click', () => { fechar(); abrirEdicao(venda, contexto, aoExcluir); });
  modal.querySelector('[data-excluir-venda]').addEventListener('click', async () => {
    if (!(await confirmar('Excluir esta venda? O estoque dos produtos será devolvido.', 'Excluir venda'))) return;
    try {
      await excluirVenda(contexto.loja.id, venda);
      mostrarToast('Venda excluída e estoque devolvido.');
      fechar();
      aoExcluir();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
}

/* ---------- Edição ---------- */
function opcoesPagamento(venda) {
  return Object.entries(FORMAS_PAGAMENTO).map(([valor, rotulo]) => `<option value="${valor}" ${valor === venda.formaPagamento ? 'selected' : ''}>${rotulo}</option>`).join('');
}

function opcoesBandeira(venda, bandeiras) {
  const opcoes = bandeiras.map((b) => `<option value="${escaparHtml(b.id)}" ${b.id === venda.bandeira ? 'selected' : ''}>${escaparHtml(b.nome)}</option>`).join('');
  return `<option value="">Sem bandeira (taxa geral)</option>${opcoes}`;
}

function opcoesParcelas(atual) {
  return Array.from({ length: PARCELAS_MAXIMAS - PARCELAS_MINIMAS + 1 }, (_, i) => i + PARCELAS_MINIMAS)
    .map((n) => `<option value="${n}" ${n === Number(atual) ? 'selected' : ''}>${n}x</option>`).join('');
}

function htmlItemEdicao(item, indice) {
  const variacao = item.variacao && item.variacao !== VARIACAO_UNICA ? ` <small>(${escaparHtml(item.variacao)})</small>` : '';
  return `<tr data-item="${indice}"><td>${escaparHtml(item.nome)}${variacao}</td>
    <td><input class="campo__entrada campo__entrada--curta" type="number" min="1" step="1" data-qtd value="${item.quantidade}" aria-label="Quantidade"></td>
    <td><input class="campo__entrada campo__entrada--curta" type="number" min="0" step="0.01" data-preco value="${item.precoUnitario}" aria-label="Preço unitário"></td>
    <td class="acoes-linha"><button type="button" class="botao-icone botao-icone--perigo" data-tirar aria-label="Tirar item">🗑</button></td></tr>`;
}

function htmlEdicao(venda, bandeiras) {
  const desconto = venda.descontoTipo === '%' ? '%' : 'R$';
  return `<form class="formulario" novalidate>
    <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Item</th><th>Qtd</th><th>Preço un.</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
      <tbody>${venda.itens.map(htmlItemEdicao).join('')}</tbody></table></div>
    <div class="grade-campos grade-campos--2">
      <label class="campo"><span class="campo__rotulo">Data e hora</span><input class="campo__entrada" type="datetime-local" name="data" value="${paraInputDataHora(venda.data)}" required></label>
      <label class="campo"><span class="campo__rotulo">Cliente</span><input class="campo__entrada" name="cliente" maxlength="80" value="${escaparHtml(venda.cliente || '')}"></label>
      <label class="campo"><span class="campo__rotulo">Pagamento</span><select class="campo__entrada" name="formaPagamento">${opcoesPagamento(venda)}</select></label>
      <label class="campo" data-campo-bandeira ${FORMAS_CARTAO.includes(venda.formaPagamento) ? '' : 'hidden'}><span class="campo__rotulo">Bandeira</span><select class="campo__entrada" name="bandeira">${opcoesBandeira(venda, bandeiras)}</select></label>
      <label class="campo" data-campo-parcelas ${venda.formaPagamento === 'parcelado' ? '' : 'hidden'}><span class="campo__rotulo">Parcelas</span><select class="campo__entrada" name="parcelas">${opcoesParcelas(venda.parcelas)}</select></label>
      <label class="campo"><span class="campo__rotulo">Desconto (${desconto})</span><input class="campo__entrada" type="number" min="0" step="0.01" name="descontoValor" value="${venda.descontoValor || 0}"></label>
      <label class="campo"><span class="campo__rotulo">Frete cobrado (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="freteCobrado" value="${venda.freteCobrado || 0}"></label>
      <label class="campo"><span class="campo__rotulo">Frete pago (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="fretePago" value="${venda.fretePago || 0}"></label>
      <label class="campo campo--largo"><span class="campo__rotulo">Observação</span><input class="campo__entrada" name="observacao" maxlength="200" value="${escaparHtml(venda.observacao || '')}"></label>
    </div>
    <p class="previa-lucro" data-previa></p>
    <div class="modal__acoes"><button type="button" class="botao botao--fantasma" data-cancelar>Cancelar</button>
      <button type="submit" class="botao botao--primario">Salvar alterações</button></div>
  </form>`;
}

/** Item com nova quantidade/preço; o filamento gasto acompanha a quantidade. */
function itemEditado(original, quantidade, preco) {
  const porPeca = original.quantidade > 0 ? (Number(original.consumoFilamentoG) || 0) / original.quantidade : 0;
  return { ...original, quantidade, precoUnitario: arredondar(preco), consumoFilamentoG: arredondar(porPeca * quantidade) };
}

function bandeiraEscolhida(campos, taxas) {
  const bandeira = FORMAS_CARTAO.includes(campos.formaPagamento.value) ? bandeiraDaVenda(taxas, campos.bandeira.value) : null;
  return { bandeira: bandeira?.id || '', bandeiraNome: bandeira?.nome || '' };
}

function lerEdicao(formulario, venda, taxas) {
  const c = formulario.elements;
  const itens = [...formulario.querySelectorAll('[data-item]')].map((linha) => itemEditado(
    venda.itens[Number(linha.dataset.item)], Math.max(1, Math.round(lerNumero(linha.querySelector('[data-qtd]')))), lerNumero(linha.querySelector('[data-preco]'))));
  const dados = {
    ...venda, itens, cliente: c.cliente.value.trim(), observacao: c.observacao.value.trim(),
    data: dataDeInput(c.data.value) || venda.data, formaPagamento: c.formaPagamento.value,
    parcelas: c.formaPagamento.value === 'parcelado' ? Number(c.parcelas.value) : 1,
    ...bandeiraEscolhida(c, taxas),
    descontoValor: lerNumero(c.descontoValor), freteCobrado: lerNumero(c.freteCobrado), fretePago: lerNumero(c.fretePago),
  };
  return { ...dados, resumo: calcularResumoVenda(dados, taxas) };
}

function abrirEdicao(venda, contexto, aoSalvar) {
  const { modal, fechar } = abrirModal({ titulo: 'Editar venda', largura: 'media', conteudo: htmlEdicao(venda, contexto.loja.config.taxas.bandeiras || []) });
  const formulario = modal.querySelector('form');
  const taxas = contexto.loja.config.taxas;
  const atualizar = () => {
    formulario.querySelector('[data-campo-parcelas]').hidden = formulario.elements.formaPagamento.value !== 'parcelado';
    formulario.querySelector('[data-campo-bandeira]').hidden = !FORMAS_CARTAO.includes(formulario.elements.formaPagamento.value);
    const nova = lerEdicao(formulario, venda, taxas);
    formulario.querySelector('[data-previa]').innerHTML = nova.itens.length
      ? `Total <strong>${formatarMoeda(nova.resumo.total)}</strong> · lucro <strong class="${classeSinal(nova.resumo.lucro)}">${formatarMoeda(nova.resumo.lucro)}</strong>`
      : 'A venda precisa de pelo menos 1 item. Para apagar tudo, use "Excluir venda".';
  };
  formulario.addEventListener('input', atualizar);
  formulario.addEventListener('change', atualizar);
  formulario.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-tirar]')) { evento.target.closest('[data-item]').remove(); atualizar(); }
  });
  formulario.querySelector('[data-cancelar]').addEventListener('click', fechar);
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const nova = lerEdicao(formulario, venda, taxas);
    if (!nova.itens.length || !formulario.reportValidity()) return;
    try {
      await comCarregamento(evento.submitter, () => editarVenda(contexto.loja.id, venda, nova));
      mostrarToast('Venda atualizada. Estoque ajustado.');
      fechar();
      aoSalvar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  atualizar();
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  container.innerHTML = `
    <div class="barra-acoes">
      <label class="campo campo--linha"><span class="campo__rotulo">Mês</span>
        <input class="campo__entrada" type="month" id="filtro-mes" value="${paraInputMes(new Date())}"></label>
      <a class="botao botao--primario" href="#nova-venda">＋ Nova venda</a>
    </div>
    <section class="cartao" id="lista-vendas">${estadoCarregando()}</section>`;
  const lista = container.querySelector('#lista-vendas');
  const filtro = container.querySelector('#filtro-mes');
  let vendas = [];

  async function recarregar() {
    const [ano, mes] = filtro.value.split('-').map(Number);
    if (!ano) return;
    lista.innerHTML = estadoCarregando();
    try {
      vendas = await listarVendas(contexto.loja.id, new Date(ano, mes - 1, 1), new Date(ano, mes, 1));
      if (contexto.estaAtiva()) lista.innerHTML = htmlLista(vendas);
    } catch (erro) {
      lista.innerHTML = estadoVazio(mensagemDeErro(erro));
    }
  }

  const abrir = (alvo) => {
    const linha = alvo.closest('[data-venda]');
    if (linha) abrirDetalhe(vendas.find((v) => v.id === linha.dataset.venda), contexto, recarregar);
  };
  lista.addEventListener('click', (evento) => abrir(evento.target));
  lista.addEventListener('keydown', (evento) => { if (evento.key === 'Enter') abrir(evento.target); });
  filtro.addEventListener('change', recarregar);
  await recarregar();
}
