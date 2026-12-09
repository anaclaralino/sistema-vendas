/* ==========================================================================
   Despesas: fixas (mensais recorrentes) e avulsas.
   ========================================================================== */
import { listarDespesas, salvarDespesa, excluirDespesa } from '../servicos/repositorio.js';
import { CATEGORIAS_DESPESA, arredondar } from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarData, escaparHtml, lerNumero, abrirModal, confirmar, mostrarToast, mensagemDeErro,
  comCarregamento, estadoVazio, estadoCarregando, paraInputData, paraInputMes, dataDeInput,
} from '../nucleo/interface.js';

/* ---------- Lista ---------- */
function despesaFixaAtiva(despesa) {
  return !despesa.fim || despesa.fim >= new Date();
}

function htmlLinha(despesa) {
  const periodo = despesa.tipo === 'fixa'
    ? `Desde ${despesa.inicio.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })}${despesa.fim ? ` até ${despesa.fim.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })}` : ''}`
    : formatarData(despesa.data);
  return `
    <tr class="${despesa.tipo === 'fixa' && !despesaFixaAtiva(despesa) ? 'linha--inativa' : ''}">
      <td><strong>${escaparHtml(despesa.descricao)}</strong><small class="sublinha">${escaparHtml(despesa.categoria)}</small></td>
      <td>${periodo}</td>
      <td class="numero">${formatarMoeda(despesa.valor)}${despesa.tipo === 'fixa' ? '<small>/mês</small>' : ''}</td>
      <td class="acoes-linha">
        <button type="button" class="botao-icone" data-editar="${despesa.id}" aria-label="Editar">✎</button>
        <button type="button" class="botao-icone botao-icone--perigo" data-excluir="${despesa.id}" aria-label="Excluir">🗑</button>
      </td>
    </tr>`;
}

function htmlTabela(titulo, despesas, vazio) {
  const corpo = despesas.length
    ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Despesa</th><th>Período</th><th class="numero">Valor</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
       <tbody>${despesas.map(htmlLinha).join('')}</tbody></table></div>`
    : estadoVazio(vazio);
  return `<section class="cartao"><h2 class="cartao__titulo">${titulo}</h2>${corpo}</section>`;
}

function renderizarListas(elemento, despesas) {
  const fixas = despesas.filter((d) => d.tipo === 'fixa').sort((a, b) => b.valor - a.valor);
  const avulsas = despesas.filter((d) => d.tipo !== 'fixa').sort((a, b) => b.data - a.data);
  const totalFixoMensal = fixas.filter(despesaFixaAtiva).reduce((t, d) => t + d.valor, 0);
  elemento.innerHTML = `
    <div class="indicadores indicadores--compacto">
      <article class="indicador"><span class="indicador__rotulo">Custo fixo mensal</span><strong class="indicador__valor">${formatarMoeda(totalFixoMensal)}</strong>
        <span class="indicador__detalhe">Entra automaticamente em todo relatório</span></article>
    </div>
    ${htmlTabela('Despesas fixas (todo mês)', fixas, 'Cadastre aluguel, internet, anúncios…')}
    ${htmlTabela('Despesas avulsas', avulsas, 'Nenhuma despesa avulsa.')}`;
}

/* ---------- Formulário ---------- */
function htmlFormulario(despesa) {
  const tipo = despesa.tipo || 'fixa';
  const categorias = CATEGORIAS_DESPESA.map((c) => `<option ${c === despesa.categoria ? 'selected' : ''}>${c}</option>`).join('');
  return `
    <form class="formulario" id="formulario-despesa" novalidate>
      <div class="abas abas--bloco" role="radiogroup" aria-label="Tipo de despesa">
        <label class="abas__item abas__item--radio"><input type="radio" name="tipo" value="fixa" ${tipo === 'fixa' ? 'checked' : ''}>Fixa mensal</label>
        <label class="abas__item abas__item--radio"><input type="radio" name="tipo" value="avulsa" ${tipo === 'avulsa' ? 'checked' : ''}>Avulsa</label>
      </div>
      <div class="grade-campos grade-campos--2">
        <label class="campo campo--largo"><span class="campo__rotulo">Descrição</span><input class="campo__entrada" name="descricao" maxlength="100" value="${escaparHtml(despesa.descricao || '')}" required></label>
        <label class="campo"><span class="campo__rotulo">Categoria</span><select class="campo__entrada" name="categoria">${categorias}</select></label>
        <label class="campo"><span class="campo__rotulo">Valor (R$)</span><input class="campo__entrada" type="number" min="0.01" step="0.01" name="valor" value="${despesa.valor ?? ''}" required></label>
        <label class="campo" data-so="avulsa"><span class="campo__rotulo">Data</span><input class="campo__entrada" type="date" name="data" value="${paraInputData(despesa.data || new Date())}"></label>
        <label class="campo" data-so="fixa"><span class="campo__rotulo">Começa em</span><input class="campo__entrada" type="month" name="inicio" value="${paraInputMes(despesa.inicio || new Date())}"></label>
        <label class="campo" data-so="fixa"><span class="campo__rotulo">Termina em (opcional)</span><input class="campo__entrada" type="month" name="fim" value="${despesa.fim ? paraInputMes(despesa.fim) : ''}"></label>
      </div>
      <div class="modal__acoes">
        <button type="button" class="botao botao--fantasma" data-cancelar>Cancelar</button>
        <button type="submit" class="botao botao--primario">Salvar despesa</button>
      </div>
    </form>`;
}

function ultimoDiaDoMes(textoMes) {
  const inicio = dataDeInput(textoMes);
  return inicio ? new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0, 23, 59) : null;
}

function lerDespesa(formulario, id) {
  const campos = formulario.elements;
  const tipo = campos.tipo.value;
  return {
    id,
    tipo,
    descricao: campos.descricao.value.trim(),
    categoria: campos.categoria.value,
    valor: arredondar(lerNumero(campos.valor)),
    data: tipo === 'avulsa' ? dataDeInput(campos.data.value) : null,
    inicio: tipo === 'fixa' ? dataDeInput(campos.inicio.value) : null,
    fim: tipo === 'fixa' ? ultimoDiaDoMes(campos.fim.value) : null,
  };
}

function abrirFormulario(despesa, contexto, aoSalvar) {
  const { modal, fechar } = abrirModal({ titulo: despesa.id ? 'Editar despesa' : 'Nova despesa', conteudo: htmlFormulario(despesa) });
  const formulario = modal.querySelector('#formulario-despesa');
  const sincronizarTipo = () => {
    const tipo = formulario.elements.tipo.value;
    formulario.querySelectorAll('[data-so]').forEach((campo) => { campo.hidden = campo.dataset.so !== tipo; });
  };
  formulario.addEventListener('change', sincronizarTipo);
  formulario.querySelector('[data-cancelar]').addEventListener('click', fechar);
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!formulario.reportValidity()) return;
    try {
      await comCarregamento(evento.submitter, () => salvarDespesa(contexto.loja.id, lerDespesa(formulario, despesa.id)));
      mostrarToast('Despesa salva.');
      fechar();
      aoSalvar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  sincronizarTipo();
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  container.innerHTML = `
    <div class="barra-acoes">
      <p class="barra-acoes__texto">As despesas entram no cálculo do <strong>lucro líquido</strong> dos relatórios.</p>
      <button type="button" class="botao botao--primario" id="botao-nova-despesa">＋ Nova despesa</button>
    </div>
    <div id="area-despesas">${estadoCarregando()}</div>`;
  const area = container.querySelector('#area-despesas');
  let despesas = [];

  async function recarregar() {
    try {
      despesas = await listarDespesas(contexto.loja.id);
      if (contexto.estaAtiva()) renderizarListas(area, despesas);
    } catch (erro) {
      area.innerHTML = estadoVazio(mensagemDeErro(erro));
    }
  }

  container.querySelector('#botao-nova-despesa').addEventListener('click', () => abrirFormulario({}, contexto, recarregar));
  area.addEventListener('click', async (evento) => {
    const editar = evento.target.closest('[data-editar]');
    const excluir = evento.target.closest('[data-excluir]');
    if (editar) abrirFormulario(despesas.find((d) => d.id === editar.dataset.editar), contexto, recarregar);
    if (!excluir) return;
    if (!(await confirmar('Excluir esta despesa? Ela sai de todos os relatórios.', 'Excluir'))) return;
    try {
      await excluirDespesa(contexto.loja.id, excluir.dataset.excluir);
      mostrarToast('Despesa excluída.');
      recarregar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  await recarregar();
}
