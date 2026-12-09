/* ==========================================================================
   Gestão › Divisão do lucro: separa o lucro líquido do mês em três caixinhas
   (loja, salário e reserva de emergência) e registra as retiradas de verdade.
   ========================================================================== */
import { salvarDadosLoja, salvarMovimentoCaixa, excluirMovimentoCaixa } from '../../servicos/repositorio.js';
import { resumirDivisao, TIPOS_MOVIMENTO_CAIXA, arredondar } from '../../nucleo/calculos.js';
import {
  formatarMoeda, formatarData, escaparHtml, lerNumero, paraInputData, dataDeInput, classeSinal,
} from '../../nucleo/interface.js';
import { abrirFormularioModal, htmlAcoesFormulario, htmlBarraProgresso, animarBarras, executarAcao } from './comum.js';

/* ---------- Constantes ---------- */
const TOTAL_PCT = 100;
const MESES_PARA_TRAS = 11;
const MAXIMO_HISTORICO = 30;
const TIPOS = {
  [TIPOS_MOVIMENTO_CAIXA.SALARIO]: { rotulo: 'Retirada de salário', botao: 'Retirar salário', sinal: '−' },
  [TIPOS_MOVIMENTO_CAIXA.RESERVA]: { rotulo: 'Guardado na reserva', botao: 'Guardar na reserva', sinal: '+' },
  [TIPOS_MOVIMENTO_CAIXA.USO_RESERVA]: { rotulo: 'Usou a reserva', botao: 'Usar reserva', sinal: '−' },
};
let deslocamentoMes = 0;

/* ---------- Cálculo ---------- */
function mesSelecionado(hoje) {
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth() + deslocamentoMes, 1);
  return { inicio, fim: new Date(inicio.getFullYear(), inicio.getMonth() + 1, 1) };
}

function falta(caixinha) {
  return arredondar(Math.max(caixinha.devido - caixinha.feito, 0));
}

/* ---------- Render ---------- */
function htmlNavegacaoMes(inicio) {
  const rotulo = inicio.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return `
    <div class="navegacao-mes">
      <button type="button" class="botao-icone" data-mes-divisao="-1" aria-label="Mês anterior" ${deslocamentoMes <= -MESES_PARA_TRAS ? 'disabled' : ''}>‹</button>
      <strong class="navegacao-mes__rotulo">${escaparHtml(rotulo)}</strong>
      <button type="button" class="botao-icone" data-mes-divisao="1" aria-label="Próximo mês" ${deslocamentoMes >= 0 ? 'disabled' : ''}>›</button>
    </div>`;
}

function htmlLucro(resumo) {
  const negativo = resumo.lucroLiquido <= 0;
  return `
    <section class="cartao divisao__lucro">
      <div><span class="indicador__rotulo">Lucro líquido do mês</span>
        <strong class="divisao__valor ${classeSinal(resumo.lucroLiquido)}">${formatarMoeda(resumo.lucroLiquido)}</strong>
        <small class="indicador__detalhe">Vendas − custos − taxas − despesas</small></div>
      ${negativo ? '<p class="divisao__aviso">Sem lucro neste mês: não tem o que dividir. Se tirar salário, sai do caixa da loja.</p>' : ''}
      <button type="button" class="botao botao--fantasma botao--pequeno" data-ajustar-divisao>⚙ Ajustar porcentagens</button>
    </section>`;
}

function htmlCaixinha({ icone, titulo, pct, devido, feito, rotuloFeito, extra = '', acoes = '' }) {
  const progresso = devido > 0 ? (feito / devido) * 100 : 0;
  return `
    <article class="caixinha">
      <div class="caixinha__topo"><span class="caixinha__icone" aria-hidden="true">${icone}</span>
        <div><strong>${titulo}</strong><small>${pct}% do lucro</small></div></div>
      <div class="caixinha__numeros"><span>Cabe no mês</span><strong>${formatarMoeda(devido)}</strong></div>
      ${feito === null ? '' : `${htmlBarraProgresso(progresso)}
        <div class="caixinha__numeros"><span>${rotuloFeito}</span><strong>${formatarMoeda(feito)}</strong></div>`}
      ${extra}
      ${acoes ? `<div class="caixinha__acoes">${acoes}</div>` : ''}
    </article>`;
}

function htmlBotaoMovimento(tipo, valor, primario = false) {
  return `<button type="button" class="botao ${primario ? 'botao--primario' : 'botao--fantasma'} botao--pequeno" data-movimento="${tipo}" data-valor="${valor}">${TIPOS[tipo].botao}</button>`;
}

function htmlCaixinhas(resumo, divisao) {
  const { loja, salario, reserva } = resumo;
  return `
    <section class="caixinhas">
      ${htmlCaixinha({
        icone: '🏪', titulo: 'Caixa da loja', pct: divisao.lojaPct, devido: loja.devido, feito: null,
        extra: `<div class="caixinha__numeros"><span>Ficou na loja de fato</span><strong class="${classeSinal(loja.real)}">${formatarMoeda(loja.real)}</strong></div>
          <small class="caixinha__nota">Para repor estoque, filme, insumos e investir.</small>`,
      })}
      ${htmlCaixinha({
        icone: '👤', titulo: 'Seu salário', pct: divisao.salarioPct, devido: salario.devido, feito: salario.feito, rotuloFeito: 'Já retirado',
        extra: `<div class="caixinha__numeros"><span>Falta retirar</span><strong>${formatarMoeda(falta(salario))}</strong></div>
          <small class="caixinha__nota">Retirado no ano: ${formatarMoeda(salario.noAno)}</small>`,
        acoes: htmlBotaoMovimento(TIPOS_MOVIMENTO_CAIXA.SALARIO, falta(salario), true),
      })}
      ${htmlCaixinha({
        icone: '🛟', titulo: 'Reserva de emergência', pct: divisao.reservaPct, devido: reserva.devido, feito: reserva.feito, rotuloFeito: 'Guardado no mês',
        extra: `<div class="caixinha__saldo"><span>Saldo da reserva</span><strong>${formatarMoeda(reserva.saldo)}</strong></div>`,
        acoes: `${htmlBotaoMovimento(TIPOS_MOVIMENTO_CAIXA.RESERVA, falta(reserva), true)}${htmlBotaoMovimento(TIPOS_MOVIMENTO_CAIXA.USO_RESERVA, 0)}`,
      })}
    </section>`;
}

function htmlHistorico(movimentos) {
  const lista = movimentos.slice(0, MAXIMO_HISTORICO);
  if (!lista.length) return '<section class="cartao"><h2 class="cartao__titulo">Movimentos</h2><p class="texto-suave">Nenhuma retirada registrada ainda.</p></section>';
  const linhas = lista.map((m) => `
    <tr><td>${formatarData(m.data)}</td><td>${TIPOS[m.tipo]?.rotulo || m.tipo}${m.descricao ? `<small class="sublinha">${escaparHtml(m.descricao)}</small>` : ''}</td>
      <td class="numero">${TIPOS[m.tipo]?.sinal || ''} ${formatarMoeda(m.valor)}</td>
      <td class="acoes-linha"><button type="button" class="botao-icone botao-icone--perigo" data-excluir-movimento="${m.id}" aria-label="Excluir">🗑</button></td></tr>`).join('');
  return `<section class="cartao"><h2 class="cartao__titulo">Movimentos</h2>
    <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Data</th><th>O quê</th><th class="numero">Valor</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
    <tbody>${linhas}</tbody></table></div></section>`;
}

/* ---------- Formulários ---------- */
function abrirAjusteDivisao(contexto, recarregar) {
  const divisao = contexto.loja.config.divisao;
  const campo = (nome, rotulo) => `<label class="campo"><span class="campo__rotulo">${rotulo} (%)</span>
    <input class="campo__entrada" type="number" min="0" max="100" step="1" name="${nome}" value="${divisao[nome]}" required></label>`;
  abrirFormularioModal({
    titulo: 'Divisão do lucro',
    mensagemSucesso: 'Divisão salva.',
    html: `<form class="formulario" novalidate>
      <div class="grade-campos grade-campos--3">${campo('lojaPct', 'Loja')}${campo('salarioPct', 'Salário')}${campo('reservaPct', 'Reserva')}</div>
      <p class="previa-lucro" data-soma></p>${htmlAcoesFormulario('Salvar')}</form>`,
    aoAbrir: (formulario) => {
      const atualizar = () => {
        const soma = ['lojaPct', 'salarioPct', 'reservaPct'].reduce((t, n) => t + lerNumero(formulario.elements[n]), 0);
        formulario.querySelector('[data-soma]').innerHTML = soma === TOTAL_PCT ? 'Soma <strong>100%</strong> ✓' : `<span class="texto-alerta">Soma ${soma}% — precisa dar 100%</span>`;
      };
      formulario.addEventListener('input', atualizar);
      atualizar();
    },
    aoEnviar: async (formulario) => {
      const nova = Object.fromEntries(['lojaPct', 'salarioPct', 'reservaPct'].map((n) => [n, lerNumero(formulario.elements[n])]));
      if (nova.lojaPct + nova.salarioPct + nova.reservaPct !== TOTAL_PCT) throw new Error('As porcentagens precisam somar 100%.');
      await salvarDadosLoja(contexto.loja.id, { 'config.divisao': nova });
      const config = { ...contexto.loja.config, divisao: nova };
      contexto.atualizarLoja({ config });
      contexto.loja = { ...contexto.loja, config };
      recarregar();
    },
  });
}

function dataPadraoDoMovimento(inicio, fim) {
  const hoje = new Date();
  return hoje >= inicio && hoje < fim ? hoje : new Date(fim.getTime() - 1);
}

function abrirMovimento(tipo, valorSugerido, { inicio, fim }, contexto, recarregar, saldoReserva) {
  const uso = tipo === TIPOS_MOVIMENTO_CAIXA.USO_RESERVA;
  abrirFormularioModal({
    titulo: TIPOS[tipo].botao,
    mensagemSucesso: 'Registrado.',
    html: `<form class="formulario" novalidate>
      <div class="grade-campos grade-campos--2">
        <label class="campo"><span class="campo__rotulo">Valor (R$)</span>
          <input class="campo__entrada" type="number" min="0.01" step="0.01" name="valor" value="${valorSugerido > 0 ? valorSugerido : ''}" required></label>
        <label class="campo"><span class="campo__rotulo">Data</span>
          <input class="campo__entrada" type="date" name="data" value="${paraInputData(dataPadraoDoMovimento(inicio, fim))}" required></label>
        <label class="campo campo--largo"><span class="campo__rotulo">${uso ? 'Usou para quê?' : 'Observação'} <small>(opcional)</small></span>
          <input class="campo__entrada" name="descricao" maxlength="80" placeholder="${uso ? 'Ex.: conserto da prensa' : ''}"></label>
      </div>
      ${uso ? `<p class="campo__ajuda">Saldo da reserva: ${formatarMoeda(saldoReserva)}</p>` : ''}
      ${htmlAcoesFormulario('Registrar')}</form>`,
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      const valor = arredondar(lerNumero(c.valor));
      if (!(valor > 0)) throw new Error('Informe o valor.');
      if (uso && valor > saldoReserva) throw new Error(`A reserva só tem ${formatarMoeda(saldoReserva)}.`);
      await salvarMovimentoCaixa(contexto.loja.id, { tipo, valor, data: dataDeInput(c.data.value), descricao: c.descricao.value.trim() });
      recarregar();
    },
  });
}

/* ---------- Montagem ---------- */
export function renderizar(painel, { contexto, dados, recarregar }) {
  let periodo;
  let resumo;
  const desenhar = () => {
    const divisao = contexto.loja.config.divisao;
    periodo = mesSelecionado(dados.hoje);
    resumo = resumirDivisao({ ...dados, movimentos: dados.movimentosCaixa, divisao, ...periodo });
    painel.innerHTML = `
      ${htmlNavegacaoMes(periodo.inicio)}
      ${htmlLucro(resumo)}
      ${htmlCaixinhas(resumo, divisao)}
      ${htmlHistorico(dados.movimentosCaixa)}`;
    animarBarras(painel);
  };
  painel.addEventListener('click', (evento) => {
    const mes = evento.target.closest('[data-mes-divisao]');
    if (mes) {
      deslocamentoMes += Number(mes.dataset.mesDivisao);
      desenhar();
      return;
    }
    if (evento.target.closest('[data-ajustar-divisao]')) abrirAjusteDivisao(contexto, recarregar);
    const movimento = evento.target.closest('[data-movimento]');
    if (movimento) abrirMovimento(movimento.dataset.movimento, Number(movimento.dataset.valor), periodo, contexto, recarregar, resumo.reserva.saldo);
    const excluir = evento.target.closest('[data-excluir-movimento]');
    if (excluir) {
      executarAcao({
        pergunta: 'Excluir este movimento?', textoConfirmar: 'Excluir', sucesso: 'Movimento excluído.',
        acao: () => excluirMovimentoCaixa(contexto.loja.id, excluir.dataset.excluirMovimento), recarregar,
      });
    }
  });
  desenhar();
}
