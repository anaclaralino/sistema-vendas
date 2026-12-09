/* ==========================================================================
   Gestão › Financeiro: contas a pagar e a receber + repasses do cartão.
   ========================================================================== */
import { salvarConta, excluirConta, darBaixaConta, desfazerBaixaConta } from '../../servicos/repositorio.js';
import {
  CATEGORIAS_DESPESA, situacaoDaConta, diasAte, recebiveisDeCartao, resumirContas, arredondar,
} from '../../nucleo/calculos.js';
import {
  formatarMoeda, formatarData, escaparHtml, lerNumero, estadoVazio, paraInputData, dataDeInput, classeSinal,
} from '../../nucleo/interface.js';
import { abrirFormularioModal, htmlAcoesFormulario, htmlIndicador, executarAcao } from './comum.js';

const HORIZONTE_DIAS = 30;
const DIAS_HISTORICO_BAIXAS = 30;
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const ETIQUETAS_SITUACAO = {
  vencida: ['etiqueta--perigo', 'Vencida'],
  vencendo: ['etiqueta--alerta', 'Vence logo'],
  futura: ['', 'Em dia'],
};

/* ---------- Render ---------- */
function htmlResumo(resumo) {
  return `
    <section class="indicadores indicadores--quatro">
      ${htmlIndicador({ rotulo: 'A pagar (pendente)', valor: formatarMoeda(resumo.aPagar), detalhe: `${formatarMoeda(resumo.pagarNoHorizonte)} nos próximos ${HORIZONTE_DIAS} dias` })}
      ${htmlIndicador({ rotulo: 'Vencido', valor: formatarMoeda(resumo.vencido), modificador: resumo.vencido > 0 ? 'indicador--perigo' : '', detalhe: resumo.vencido > 0 ? 'Pague o quanto antes' : 'Nada atrasado' })}
      ${htmlIndicador({ rotulo: 'A receber', valor: formatarMoeda(resumo.aReceber), detalhe: `${formatarMoeda(resumo.receberNoHorizonte)} nos próximos ${HORIZONTE_DIAS} dias` })}
      ${htmlIndicador({ rotulo: `Saldo previsto (${HORIZONTE_DIAS} dias)`, valor: `<span class="${classeSinal(resumo.saldoNoHorizonte)}">${formatarMoeda(resumo.saldoNoHorizonte)}</span>`, detalhe: 'A receber − a pagar no período', modificador: 'indicador--destaque' })}
    </section>`;
}

function htmlQuando(conta, hoje) {
  const dias = diasAte(conta.vencimento, hoje);
  const relativo = dias === 0 ? 'hoje' : dias > 0 ? `em ${dias} dia(s)` : `há ${-dias} dia(s)`;
  return `${formatarData(conta.vencimento)}<small class="sublinha">${relativo}</small>`;
}

function htmlLinhaPendente(conta, hoje, diasAviso) {
  const [classe, rotulo] = ETIQUETAS_SITUACAO[situacaoDaConta(conta, hoje, diasAviso)];
  const acoes = conta.automatica
    ? '<span class="etiqueta">Automático</span>'
    : `<button type="button" class="botao botao--fantasma botao--pequeno" data-acao="baixa" data-id="${conta.id}">✓ ${conta.tipo === 'pagar' ? 'Paguei' : 'Recebi'}</button>
       <button type="button" class="botao-icone" data-acao="editar" data-id="${conta.id}" aria-label="Editar">✎</button>
       <button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir" data-id="${conta.id}" aria-label="Excluir">🗑</button>`;
  const marcas = [conta.categoria, conta.recorrente ? '↻ todo mês' : ''].filter(Boolean).map(escaparHtml).join(' · ');
  return `
    <tr>
      <td><strong>${escaparHtml(conta.descricao)}</strong>${marcas ? `<small class="sublinha">${marcas}</small>` : ''}</td>
      <td>${htmlQuando(conta, hoje)}</td>
      <td>${conta.automatica ? '<span class="etiqueta">Cartão</span>' : `<span class="etiqueta ${classe}">${rotulo}</span>`}</td>
      <td class="numero">${formatarMoeda(conta.valor)}</td>
      <td class="acoes-linha">${acoes}</td>
    </tr>`;
}

function htmlTabelaPendentes(titulo, contas, hoje, diasAviso, vazio, botao) {
  const corpo = contas.length
    ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Conta</th><th>Vencimento</th><th>Situação</th><th class="numero">Valor</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
       <tbody>${contas.map((c) => htmlLinhaPendente(c, hoje, diasAviso)).join('')}</tbody></table></div>`
    : estadoVazio(vazio);
  return `<section class="cartao"><div class="cartao__cabecalho"><h2 class="cartao__titulo">${titulo}</h2>${botao}</div>${corpo}</section>`;
}

function htmlBaixadas(contas, hoje) {
  const limite = new Date(hoje.getTime() - DIAS_HISTORICO_BAIXAS * MS_POR_DIA);
  const recentes = contas.filter((c) => c.pago && c.pagoEm && c.pagoEm >= limite).sort((a, b) => b.pagoEm - a.pagoEm);
  if (!recentes.length) return '';
  const linhas = recentes.map((c) => `
    <tr class="linha--inativa"><td>${escaparHtml(c.descricao)}<small class="sublinha">${c.tipo === 'pagar' ? 'Paga' : 'Recebida'} em ${formatarData(c.pagoEm)}</small></td>
      <td class="numero ${c.tipo === 'pagar' ? 'valor--negativo' : 'valor--positivo'}">${c.tipo === 'pagar' ? '−' : '+'}${formatarMoeda(c.valor)}</td>
      <td class="acoes-linha"><button type="button" class="botao-link" data-acao="desfazer" data-id="${c.id}">Desfazer</button></td></tr>`).join('');
  return `<section class="cartao"><h2 class="cartao__titulo">Baixadas nos últimos ${DIAS_HISTORICO_BAIXAS} dias</h2>
    <div class="tabela-rolagem"><table class="tabela"><tbody>${linhas}</tbody></table></div></section>`;
}

/* ---------- Formulário ---------- */
function htmlFormularioConta(conta) {
  const tipo = conta.tipo || 'pagar';
  const categorias = CATEGORIAS_DESPESA.map((c) => `<option ${c === conta.categoria ? 'selected' : ''}>${c}</option>`).join('');
  return `
    <form class="formulario" novalidate>
      <div class="abas abas--bloco" role="radiogroup" aria-label="Tipo de conta">
        <label class="abas__item abas__item--radio"><input type="radio" name="tipo" value="pagar" ${tipo === 'pagar' ? 'checked' : ''}>A pagar</label>
        <label class="abas__item abas__item--radio"><input type="radio" name="tipo" value="receber" ${tipo === 'receber' ? 'checked' : ''}>A receber</label>
      </div>
      <div class="grade-campos grade-campos--2">
        <label class="campo campo--largo"><span class="campo__rotulo">Descrição</span><input class="campo__entrada" name="descricao" maxlength="100" value="${escaparHtml(conta.descricao || '')}" placeholder="Ex.: Boleto fornecedor, Cliente Maria (fiado)" required></label>
        <label class="campo"><span class="campo__rotulo">Valor (R$)</span><input class="campo__entrada" type="number" min="0.01" step="0.01" name="valor" value="${conta.valor ?? ''}" required></label>
        <label class="campo"><span class="campo__rotulo">Vencimento</span><input class="campo__entrada" type="date" name="vencimento" value="${paraInputData(conta.vencimento || new Date())}" required></label>
        <label class="campo" data-so="pagar"><span class="campo__rotulo">Categoria</span><select class="campo__entrada" name="categoria">${categorias}</select></label>
      </div>
      <label class="interruptor"><input type="checkbox" name="recorrente" ${conta.recorrente ? 'checked' : ''}> Repete todo mês (ao dar baixa, cria a do mês seguinte)</label>
      <div data-so="pagar">
        <label class="interruptor"><input type="checkbox" name="lancarDespesa" ${conta.lancarDespesa ? 'checked' : ''}> Ao pagar, lançar como despesa nos relatórios</label>
        <p class="nota">Deixe desmarcado se ela já está em Despesas fixas ou no custo dos produtos, senão conta duas vezes.</p>
      </div>
      ${htmlAcoesFormulario('Salvar conta')}
    </form>`;
}

function lerConta(formulario, conta) {
  const c = formulario.elements;
  const tipo = c.tipo.value;
  return {
    id: conta.id,
    tipo,
    descricao: c.descricao.value.trim(),
    valor: arredondar(lerNumero(c.valor)),
    vencimento: dataDeInput(c.vencimento.value),
    categoria: tipo === 'pagar' ? c.categoria.value : null,
    recorrente: c.recorrente.checked,
    lancarDespesa: tipo === 'pagar' && c.lancarDespesa.checked,
    pago: Boolean(conta.pago),
    pagoEm: conta.pagoEm || null,
  };
}

function abrirFormularioConta(conta, contexto, recarregar) {
  abrirFormularioModal({
    titulo: conta.id ? 'Editar conta' : 'Nova conta',
    mensagemSucesso: 'Conta salva.',
    html: htmlFormularioConta(conta),
    aoAbrir: (formulario) => {
      const sincronizar = () => formulario.querySelectorAll('[data-so]').forEach((el) => { el.hidden = el.dataset.so !== formulario.elements.tipo.value; });
      formulario.addEventListener('change', sincronizar);
      sincronizar();
    },
    aoEnviar: async (formulario) => {
      await salvarConta(contexto.loja.id, lerConta(formulario, conta));
      recarregar();
    },
  });
}

/* ---------- Montagem ---------- */
function vincularAcoes(painel, { contexto, dados, recarregar }) {
  painel.addEventListener('click', (evento) => {
    const nova = evento.target.closest('[data-nova-conta]');
    if (nova) abrirFormularioConta({ tipo: nova.dataset.novaConta }, contexto, recarregar);
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const conta = dados.contas.find((c) => c.id === botao.dataset.id);
    const lojaId = contexto.loja.id;
    const acoes = {
      editar: () => abrirFormularioConta(conta, contexto, recarregar),
      baixa: () => executarAcao({ acao: () => darBaixaConta(lojaId, conta), recarregar, sucesso: conta.recorrente ? 'Baixa feita. A do próximo mês já foi criada.' : 'Baixa feita.' }),
      desfazer: () => executarAcao({ acao: () => desfazerBaixaConta(lojaId, conta.id), recarregar, sucesso: 'Baixa desfeita.' }),
      excluir: () => executarAcao({
        pergunta: `Excluir a conta "${conta.descricao}"?`, textoConfirmar: 'Excluir', sucesso: 'Conta excluída.',
        acao: () => excluirConta(lojaId, conta.id), recarregar,
      }),
    };
    acoes[botao.dataset.acao]?.();
  });
}

export function renderizar(painel, ctx) {
  const { contexto, dados } = ctx;
  const { hoje, contas, vendas } = dados;
  const diasAviso = contexto.loja.config.gestao.diasAvisoConta;
  const recebiveis = recebiveisDeCartao(vendas, hoje);
  const porVencimento = (a, b) => a.vencimento - b.vencimento;
  const aPagar = contas.filter((c) => !c.pago && c.tipo === 'pagar').sort(porVencimento);
  const aReceber = [...contas.filter((c) => !c.pago && c.tipo === 'receber'), ...recebiveis].sort(porVencimento);
  painel.innerHTML = `
    ${htmlResumo(resumirContas(contas, recebiveis, hoje, HORIZONTE_DIAS))}
    ${htmlTabelaPendentes('A pagar', aPagar, hoje, diasAviso, 'Nenhuma conta a pagar. Cadastre boletos, fornecedores, parcelas…',
      '<button type="button" class="botao botao--primario botao--pequeno" data-nova-conta="pagar">＋ Conta a pagar</button>')}
    ${htmlTabelaPendentes('A receber', aReceber, hoje, diasAviso, 'Nada a receber. Vendas no cartão de crédito aparecem aqui sozinhas.',
      '<button type="button" class="botao botao--fantasma botao--pequeno" data-nova-conta="receber">＋ Conta a receber</button>')}
    <p class="nota">Cartão de crédito: o sistema prevê o repasse em 30 dias (parcelado: uma parcela a cada 30 dias), já sem a taxa da maquininha.</p>
    ${htmlBaixadas(contas, hoje)}`;
  vincularAcoes(painel, ctx);
}
