/* ==========================================================================
   Configurações da loja: nome, taxas, parâmetros de impressão e variações.
   ========================================================================== */
import { salvarDadosLoja } from '../servicos/repositorio.js';
import { TIPOS_LOJA, calcularTaxaPercentual, idDaBandeira } from '../nucleo/calculos.js';
import { escaparHtml, lerNumero, mostrarToast, mensagemDeErro, comCarregamento, formatarTaxa } from '../nucleo/interface.js';

const CAMPOS_TAXAS = [['dinheiro', 'Dinheiro (%)'], ['pix', 'Pix (%)']];
const COLUNAS_BANDEIRA = [
  ['debito', 'Débito'], ['credito', 'Crédito'], ['parceladoBase', 'Parc. 2x'], ['parceladoPorParcela', '+ por parcela'],
];
const BANDEIRA_NOVA = { id: '', nome: '', debito: 0, credito: 0, parceladoBase: 0, parceladoPorParcela: 0 };

const CAMPOS_IMPRESSAO = [
  ['precoKgFilamento', 'Preço do filamento (R$/kg)'], ['precoKwh', 'Energia (R$/kWh)'],
  ['potenciaW', 'Potência média da impressora (W)'], ['desgastePorHora', 'Desgaste/manutenção (R$/h)'],
  ['margemFalhaPct', 'Margem de falha (%)'], ['maoDeObraPorHora', 'Mão de obra (R$/h de impressão)'],
  ['markupPadrao', 'Markup padrão (×)'],
];

const EXEMPLOS_PARCELAS = [3, 6, 12];
const MAX_BANDEIRAS = 15;

function htmlCampos(grupo, campos, valores) {
  return campos.map(([chave, rotulo]) => `
    <label class="campo"><span class="campo__rotulo">${rotulo}</span>
      <input class="campo__entrada" type="number" min="0" step="0.01" name="${grupo}.${chave}" value="${valores[chave]}"></label>`).join('');
}

function htmlLinhaBandeira(bandeira) {
  return `<tr data-bandeira="${escaparHtml(bandeira.id)}">
    <td><input class="campo__entrada" data-campo="nome" maxlength="30" value="${escaparHtml(bandeira.nome)}" placeholder="Ex.: Visa" aria-label="Nome da bandeira" required></td>
    ${COLUNAS_BANDEIRA.map(([chave, rotulo]) => `<td><input class="campo__entrada campo__entrada--curta" type="number" min="0" step="0.01" data-campo="${chave}" value="${bandeira[chave]}" aria-label="${rotulo} (%)"></td>`).join('')}
    <td><small class="sublinha" data-exemplo></small></td>
    <td class="acoes-linha"><button type="button" class="botao-icone botao-icone--perigo" data-remover-bandeira aria-label="Remover bandeira">✕</button></td>
  </tr>`;
}

function htmlBandeiras(bandeiras) {
  return `<div class="tabela-rolagem"><table class="tabela tabela-bandeiras">
      <thead><tr><th>Bandeira</th>${COLUNAS_BANDEIRA.map(([, r]) => `<th>${r} (%)</th>`).join('')}<th>Parcelado fica</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
      <tbody id="lista-bandeiras">${bandeiras.map(htmlLinhaBandeira).join('')}</tbody></table></div>
    <button type="button" class="botao botao--secundario" id="adicionar-bandeira">+ Adicionar bandeira</button>`;
}

function htmlFormulario(loja) {
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  return `
    <form class="formulario configuracoes" id="formulario-config" novalidate>
      <section class="cartao">
        <h2 class="cartao__titulo">Loja</h2>
        <label class="campo"><span class="campo__rotulo">Nome da loja</span>
          <input class="campo__entrada" name="nome" maxlength="60" value="${escaparHtml(loja.nome)}" required></label>
      </section>

      <section class="cartao">
        <h2 class="cartao__titulo">Taxas da maquininha / pagamento</h2>
        <p class="nota">Use as taxas do seu contrato (Mercado Pago, PagSeguro, InfinitePay, Stone…).</p>
        <div class="grade-campos grade-campos--3">${htmlCampos('taxas', CAMPOS_TAXAS, loja.config.taxas)}</div>
        <h3 class="cartao__subtitulo">Cartão por bandeira</h3>
        <p class="nota">Cada bandeira tem sua %. Na venda você escolhe a bandeira e o sistema usa a taxa dela.</p>
        ${htmlBandeiras(loja.config.taxas.bandeiras || [])}
      </section>

      ${eh3d ? `
      <section class="cartao">
        <h2 class="cartao__titulo">Custos da impressão 3D</h2>
        <p class="nota">Usados para calcular o custo de cada peça: filamento + energia + desgaste + falha + mão de obra.</p>
        <div class="grade-campos grade-campos--3">${htmlCampos('impressao', CAMPOS_IMPRESSAO, loja.config.impressao)}</div>
      </section>` : ''}

      <section class="cartao">
        <h2 class="cartao__titulo">${eh3d ? 'Variações' : 'Tamanhos'}</h2>
        <label class="campo"><span class="campo__rotulo">${eh3d ? 'Variações de estoque (separe por vírgula)' : 'Tamanhos disponíveis (separe por vírgula)'}</span>
          <input class="campo__entrada" name="variacoes" maxlength="200" value="${escaparHtml(loja.config.variacoes.join(', '))}"></label>
        <small class="campo__ajuda">${eh3d ? 'Deixe "UN" para controle simples, ou use cores: Preto, Branco, Azul…' : 'Ex.: PP, P, M, G, GG, XG'}</small>
      </section>

      <div class="barra-salvar"><button type="submit" class="botao botao--primario botao--grande">Salvar configurações</button></div>
    </form>`;
}

function lerGrupo(formulario, grupo, campos) {
  return Object.fromEntries(campos.map(([chave]) => [chave, lerNumero(formulario.elements[`${grupo}.${chave}`])]));
}

function lerVariacoes(texto) {
  const lista = texto.split(',').map((v) => v.trim().toUpperCase()).filter(Boolean);
  return [...new Set(lista)].length ? [...new Set(lista)] : ['UN'];
}

function lerLinhaBandeira(linha) {
  const valor = (campo) => linha.querySelector(`[data-campo="${campo}"]`);
  const nome = valor('nome').value.trim();
  return { id: linha.dataset.bandeira || idDaBandeira(nome), nome, ...Object.fromEntries(COLUNAS_BANDEIRA.map(([c]) => [c, lerNumero(valor(c))])) };
}

/** Ids únicos: bandeira nova com nome repetido ganha sufixo. */
function lerBandeiras(formulario) {
  const usados = new Set();
  return [...formulario.querySelectorAll('[data-bandeira]')].map(lerLinhaBandeira).filter((b) => b.nome).map((b) => {
    let id = b.id;
    for (let n = 2; usados.has(id); n += 1) id = `${b.id}-${n}`;
    usados.add(id);
    return { ...b, id };
  });
}

function lerConfig(formulario, loja) {
  const config = {
    ...loja.config,
    taxas: { ...loja.config.taxas, ...lerGrupo(formulario, 'taxas', CAMPOS_TAXAS), bandeiras: lerBandeiras(formulario) },
    impressao: loja.tipo === TIPOS_LOJA.IMPRESSAO_3D ? lerGrupo(formulario, 'impressao', CAMPOS_IMPRESSAO) : loja.config.impressao,
    variacoes: lerVariacoes(formulario.elements.variacoes.value),
  };
  return { nome: formulario.elements.nome.value.trim(), config };
}

function atualizarExemplosParcelas(formulario) {
  formulario.querySelectorAll('[data-bandeira]').forEach((linha) => {
    const taxas = lerLinhaBandeira(linha);
    linha.querySelector('[data-exemplo]').textContent = EXEMPLOS_PARCELAS
      .map((p) => `${p}x ${formatarTaxa(calcularTaxaPercentual('parcelado', p, taxas))}`).join(' · ');
  });
}

function configurarBandeiras(formulario) {
  const lista = formulario.querySelector('#lista-bandeiras');
  formulario.querySelector('#adicionar-bandeira').addEventListener('click', () => {
    if (lista.children.length >= MAX_BANDEIRAS) { mostrarToast(`Máximo de ${MAX_BANDEIRAS} bandeiras.`, 'aviso'); return; }
    lista.insertAdjacentHTML('beforeend', htmlLinhaBandeira(BANDEIRA_NOVA));
    lista.lastElementChild.querySelector('[data-campo="nome"]').focus();
    atualizarExemplosParcelas(formulario);
  });
  lista.addEventListener('click', (evento) => {
    const remover = evento.target.closest('[data-remover-bandeira]');
    if (remover) remover.closest('[data-bandeira]').remove();
  });
}

export async function montar(container, contexto) {
  container.innerHTML = htmlFormulario(contexto.loja);
  const formulario = container.querySelector('#formulario-config');
  configurarBandeiras(formulario);
  formulario.addEventListener('input', () => atualizarExemplosParcelas(formulario));
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!formulario.reportValidity()) return;
    const dados = lerConfig(formulario, contexto.loja);
    try {
      await comCarregamento(evento.submitter, () => salvarDadosLoja(contexto.loja.id, dados));
      contexto.atualizarLoja(dados);
      mostrarToast('Configurações salvas.');
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  atualizarExemplosParcelas(formulario);
}
