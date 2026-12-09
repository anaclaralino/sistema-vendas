/* ==========================================================================
   Partes do cadastro de produto: grade de estoque (tamanho × cor)
   e insumos consumidos por peça vendida.
   ========================================================================== */
import { lerListaTexto, chaveVariacao, custoInsumosDoProduto, SEPARADOR_VARIACAO } from '../nucleo/calculos.js';
import { escaparHtml, lerNumero, formatarMoeda } from '../nucleo/interface.js';

const PREFIXO_ESTOQUE = 'estoque:';

/* ---------- Grade de estoque ---------- */
function htmlCampoQuantidade(chave, valor, rotulo) {
  return `<input class="campo__entrada campo__entrada--grade" type="number" step="1" name="${PREFIXO_ESTOQUE}${escaparHtml(chave)}"
    value="${valor ?? 0}" aria-label="${escaparHtml(rotulo)}">`;
}

function htmlGradeSemCor(tamanhos, valores) {
  const campos = tamanhos.map((tamanho) => `
    <label class="campo campo--compacto"><span class="campo__rotulo">${tamanho === 'UN' ? 'Quantidade' : escaparHtml(tamanho)}</span>
      ${htmlCampoQuantidade(tamanho, valores[tamanho], tamanho)}</label>`).join('');
  return `<div class="grade-campos grade-campos--variacoes">${campos}</div>`;
}

function htmlGradeComCor(tamanhos, cores, valores) {
  const cabecalho = tamanhos.map((t) => `<th>${t === 'UN' ? 'Qtd.' : escaparHtml(t)}</th>`).join('');
  const linhas = cores.map((cor) => `
    <tr><th scope="row">${escaparHtml(cor)}</th>
      ${tamanhos.map((t) => { const chave = chaveVariacao(t, cor); return `<td>${htmlCampoQuantidade(chave, valores[chave], `${t} ${cor}`)}</td>`; }).join('')}
      <td class="numero grade-estoque__total" data-total-cor="${escaparHtml(cor)}"></td></tr>`).join('');
  return `
    <div class="tabela-rolagem"><table class="grade-estoque">
      <thead><tr><th>Cor</th>${cabecalho}<th class="numero">Total</th></tr></thead>
      <tbody>${linhas}</tbody></table></div>`;
}

export function htmlGradeEstoque(tamanhos, cores, valores = {}) {
  return cores.length ? htmlGradeComCor(tamanhos, cores, valores) : htmlGradeSemCor(tamanhos, valores);
}

/* ---------- Cores: botões para marcar, com opção de criar cor nova ---------- */
const CORES_INICIAIS = Object.freeze(['Preto', 'Branco']);
const AMOSTRAS_COR = Object.freeze({
  preto: '#111', branco: '#f4f4f4', 'off-white': '#ece6d8', offwhite: '#ece6d8', creme: '#efe3c8', bege: '#d6c3a1',
  cinza: '#8a8a8a', mescla: '#a7a7a7', grafite: '#3d3d3d', vinho: '#6d1a2b', vermelho: '#c62828', rosa: '#e891b0',
  azul: '#2a5bd7', marinho: '#1b2a4a', 'azul marinho': '#1b2a4a', verde: '#2e7d32', 'verde militar': '#4b5320',
  amarelo: '#f2c230', laranja: '#ef7d22', marrom: '#6b4226', roxo: '#6a3fa0', lilás: '#b79ad6',
});

function chaveCor(cor) {
  return cor.trim().toLowerCase();
}

/** Cores do produto primeiro (mantém a grafia salva), depois as iniciais e as já usadas na loja. */
function paletaDeCores(produto, produtos) {
  const paleta = new Map();
  const incluir = (cor) => { if (cor && !paleta.has(chaveCor(cor))) paleta.set(chaveCor(cor), cor.trim()); };
  (produto.cores || []).forEach(incluir);
  CORES_INICIAIS.forEach(incluir);
  produtos.forEach((p) => (p.cores || []).forEach(incluir));
  return [...paleta.values()];
}

function htmlBotaoCor(cor, marcada) {
  const amostra = AMOSTRAS_COR[chaveCor(cor)];
  return `<button type="button" class="cor-chip" data-cor="${escaparHtml(cor)}" aria-pressed="${marcada}">
    <span class="cor-chip__amostra ${amostra ? '' : 'cor-chip__amostra--livre'}" ${amostra ? `style="background:${amostra}"` : ''} aria-hidden="true"></span>${escaparHtml(cor)}</button>`;
}

export function htmlCampoCores(produto, produtos = []) {
  const marcadas = new Set((produto.cores || []).map(chaveCor));
  return `
    <div class="campo" data-cores>
      <span class="campo__rotulo">Cores</span>
      <input type="hidden" name="cores" value="${escaparHtml((produto.cores || []).join(', '))}">
      <div class="cores">
        ${paletaDeCores(produto, produtos).map((cor) => htmlBotaoCor(cor, marcadas.has(chaveCor(cor)))).join('')}
        <button type="button" class="cor-chip cor-chip--nova" data-nova-cor>＋ Cor</button>
      </div>
      <div class="cores__nova" data-caixa-nova-cor hidden>
        <input class="campo__entrada" data-campo-nova-cor maxlength="30" placeholder="Ex.: Vinho, Off-white">
        <button type="button" class="botao botao--secundario" data-adicionar-cor>Adicionar</button>
      </div>
      <small class="campo__ajuda">Toque para marcar. Sem cor marcada, o estoque fica só por tamanho.</small>
    </div>`;
}

function sincronizarCores(campo) {
  const marcadas = [...campo.querySelectorAll('.cor-chip[aria-pressed="true"]')].map((b) => b.dataset.cor);
  const entrada = campo.querySelector('[name=cores]');
  entrada.value = marcadas.join(', ');
  entrada.dispatchEvent(new Event('input', { bubbles: true }));
}

function adicionarCor(campo) {
  const entrada = campo.querySelector('[data-campo-nova-cor]');
  const cor = entrada.value.trim();
  if (!cor) return;
  const existente = [...campo.querySelectorAll('[data-cor]')].find((b) => chaveCor(b.dataset.cor) === chaveCor(cor));
  if (existente) existente.setAttribute('aria-pressed', 'true');
  else campo.querySelector('[data-nova-cor]').insertAdjacentHTML('beforebegin', htmlBotaoCor(cor, true));
  entrada.value = '';
  campo.querySelector('[data-caixa-nova-cor]').hidden = true;
  sincronizarCores(campo);
}

function vincularCores(formulario) {
  const campo = formulario.querySelector('[data-cores]');
  if (!campo) return;
  campo.addEventListener('click', (evento) => {
    const chip = evento.target.closest('[data-cor]');
    if (chip) {
      chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
      sincronizarCores(campo);
    }
    if (evento.target.closest('[data-nova-cor]')) {
      const caixa = campo.querySelector('[data-caixa-nova-cor]');
      caixa.hidden = !caixa.hidden;
      if (!caixa.hidden) caixa.querySelector('input').focus();
    }
    if (evento.target.closest('[data-adicionar-cor]')) adicionarCor(campo);
  });
  campo.querySelector('[data-campo-nova-cor]').addEventListener('keydown', (evento) => {
    if (evento.key !== 'Enter') return;
    evento.preventDefault();
    adicionarCor(campo);
  });
}

export function lerEstoqueDaGrade(formulario) {
  const campos = [...formulario.querySelectorAll(`[name^="${PREFIXO_ESTOQUE}"]`)];
  return Object.fromEntries(campos.map((c) => [c.name.slice(PREFIXO_ESTOQUE.length), Math.trunc(lerNumero(c))]));
}

export function lerCores(formulario) {
  return lerListaTexto(formulario.elements.cores?.value);
}

function atualizarTotaisPorCor(container) {
  container.querySelectorAll('[data-total-cor]').forEach((celula) => {
    const linha = celula.closest('tr');
    celula.textContent = [...linha.querySelectorAll('input')].reduce((t, c) => t + Math.trunc(lerNumero(c)), 0);
  });
}

/**
 * Ao ligar/desligar cores, aproveita o que já existia: sem cor → vai para a 1ª cor;
 * com cor → volta somando as cores de cada tamanho.
 */
function valoresConvertidos(valores, tamanhos, cores) {
  const convertidos = { ...valores };
  tamanhos.forEach((tamanho) => {
    if (cores.length && convertidos[chaveVariacao(tamanho, cores[0])] === undefined && valores[tamanho] !== undefined) {
      convertidos[chaveVariacao(tamanho, cores[0])] = valores[tamanho];
    }
    if (!cores.length && convertidos[tamanho] === undefined) {
      const daGrade = Object.entries(valores).filter(([chave]) => chave.startsWith(`${tamanho}${SEPARADOR_VARIACAO}`));
      if (daGrade.length) convertidos[tamanho] = daGrade.reduce((t, [, q]) => t + q, 0);
    }
  });
  return convertidos;
}

/** Redesenha a grade quando as cores mudam, sem perder o que já foi digitado. */
export function vincularGrade(formulario, tamanhos, estoqueOriginal) {
  const container = formulario.querySelector('#campos-estoque');
  vincularCores(formulario);
  let coresAtuais = lerCores(formulario).join(',');
  formulario.elements.cores?.addEventListener('input', () => {
    const cores = lerCores(formulario);
    if (cores.join(',') === coresAtuais) return;
    coresAtuais = cores.join(',');
    container.innerHTML = htmlGradeEstoque(tamanhos, cores, valoresConvertidos({ ...estoqueOriginal, ...lerEstoqueDaGrade(formulario) }, tamanhos, cores));
    atualizarTotaisPorCor(container);
  });
  container.addEventListener('input', () => atualizarTotaisPorCor(container));
  atualizarTotaisPorCor(container);
}

/* ---------- Insumos por peça ---------- */
function htmlOpcoesInsumo(insumos, selecionado) {
  return insumos.filter((i) => i.ativo !== false || i.id === selecionado)
    .map((i) => `<option value="${i.id}" ${i.id === selecionado ? 'selected' : ''}>${escaparHtml(i.nome)} (${escaparHtml(i.unidade || 'un')})</option>`).join('');
}

function htmlLinhaInsumo(insumos, uso = {}) {
  return `
    <div class="linha-insumo">
      <select class="campo__entrada" data-insumo-id aria-label="Insumo">${htmlOpcoesInsumo(insumos, uso.insumoId)}</select>
      <input class="campo__entrada" type="number" min="0" step="any" data-insumo-quantidade value="${uso.quantidade ?? 1}" aria-label="Quantidade por peça">
      <button type="button" class="botao-icone botao-icone--perigo" data-remover-insumo aria-label="Remover insumo">✕</button>
    </div>`;
}

export function htmlCamposInsumos(produto, insumos) {
  const ativos = insumos.filter((i) => i.ativo !== false);
  if (!ativos.length) {
    return `<fieldset class="grupo"><legend class="grupo__titulo">Insumos por peça vendida</legend>
      <p class="nota">Cadastre sacola, tag, etiqueta, caixa… em <a href="#gestao">Gestão › Estoque</a> e depois ligue aqui: cada venda já desconta sozinha.</p></fieldset>`;
  }
  const usos = produto.insumos || [];
  return `
    <fieldset class="grupo">
      <legend class="grupo__titulo">Insumos por peça vendida</legend>
      <p class="nota">Cada venda desconta estes insumos do estoque (quantidade × peças vendidas).</p>
      <div class="lista-insumos" id="lista-insumos-produto">${usos.map((u) => htmlLinhaInsumo(insumos, u)).join('')}</div>
      <button type="button" class="botao botao--fantasma botao--pequeno" data-adicionar-insumo>＋ Adicionar insumo</button>
      <label class="interruptor"><input type="checkbox" name="somarInsumosNoCusto" ${produto.somarInsumosNoCusto !== false ? 'checked' : ''}>
        <span>Somar os insumos (<strong id="custo-insumos">R$ 0,00</strong> por peça) ao custo do produto</span></label>
    </fieldset>`;
}

export function lerInsumosDoFormulario(formulario) {
  return [...formulario.querySelectorAll('.linha-insumo:not(.linha-estampa)')]
    .map((linha) => ({
      insumoId: linha.querySelector('[data-insumo-id]').value,
      quantidade: lerNumero(linha.querySelector('[data-insumo-quantidade]')),
    }))
    .filter((uso) => uso.insumoId && uso.quantidade > 0);
}

/** Custo dos insumos que entra no custo do produto (0 se o interruptor estiver desligado). */
export function custoInsumosSomado(formulario, insumos) {
  const custo = custoInsumosDoProduto(lerInsumosDoFormulario(formulario), insumos);
  const somar = formulario.elements.somarInsumosNoCusto?.checked;
  return { custo, somar: Boolean(somar), somado: somar ? custo : 0 };
}

export function vincularInsumos(formulario, insumos, aoMudar) {
  const lista = formulario.querySelector('#lista-insumos-produto');
  if (!lista) return;
  const atualizarRotulo = () => {
    formulario.querySelector('#custo-insumos').textContent = formatarMoeda(custoInsumosSomado(formulario, insumos).custo);
  };
  formulario.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-adicionar-insumo]')) lista.insertAdjacentHTML('beforeend', htmlLinhaInsumo(insumos));
    evento.target.closest('[data-remover-insumo]')?.closest('.linha-insumo').remove();
    atualizarRotulo();
    aoMudar();
  });
  formulario.addEventListener('change', () => { atualizarRotulo(); aoMudar(); });
  atualizarRotulo();
}
