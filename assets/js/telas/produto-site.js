/* ==========================================================================
   Produtos: cadastro com custo manual (moda) ou calculado (impressão 3D)
   e estoque por variação.
   ========================================================================== */
import { htmlEtapaSite, vincularSite, lerSite } from './produto-site.js';
import {
  listarProdutos, salvarProduto, excluirProduto, listarFilamentos, listarInsumos, listarArtesDtf, listarFilmesDtf,
} from '../servicos/repositorio.js';
import {
  TIPOS_LOJA, calcularCustoImpressao, calcularPrecoSugerido, estoqueTotal, arredondar,
  precoKgDoRolo, nomeDoRolo, calcularConsumoFilamento, margemFalhaDaPeca,
  SECAO_POR_TIPO, ordenarSecoes, agruparPorSecao, partesDaVariacao, posicaoTamanho,
} from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarPercentual, formatarNumero, escaparHtml, lerNumero, abrirModal, confirmar,
  mostrarToast, mensagemDeErro, comCarregamento, estadoVazio, estadoCarregando, classeSinal,
} from '../nucleo/interface.js';
import {
  htmlGradeEstoque, htmlCampoCores, lerEstoqueDaGrade, lerCores, vincularGrade,
  htmlCamposInsumos, lerInsumosDoFormulario, custoInsumosSomado, vincularInsumos,
} from './produto-extras.js';
import {
  htmlCartoesTipoPeca, htmlDetalheEstampada, vincularTipoPeca, lerTipoPeca, lerEstampas, custoEstampada,
} from './produto-dtf.js';

const LIMITE_ESTOQUE_BAIXO_PADRAO = 3;
const ROTULOS_TIPO_PECA = { lisa: 'Lisa', estampada: 'Estampada DTF' };
const SUGESTOES_SECAO_ROUPAS = ['Peças lisas', 'Estampadas', 'Acessórios'];
const CATEGORIAS_3D = ['Airsoft', 'Decoração', 'Utilidades', 'Suportes e adaptadores', 'Peças de reposição', 'Chaveiros', 'Presentes', 'Outros'];
const CATEGORIA_NOVA = '__nova';
const ABA_TODOS = '__todos';
let secaoLembrada = ABA_TODOS; // mantém a seção escolhida ao trocar de tela

/* ---------- Lista ---------- */
const ehLisa = (produto) => produto.tipoPeca === 'lisa';

function margemDoProduto(produto) {
  return produto.preco > 0 ? ((produto.preco - produto.custo) / produto.preco) * 100 : 0;
}

function htmlEstoque(produto, limiteBaixo) {
  if (!produto.controlaEstoque) return '<span class="etiqueta">Sob encomenda</span>';
  const total = estoqueTotal(produto);
  const classe = total <= limiteBaixo ? 'etiqueta--alerta' : '';
  return `<span class="etiqueta ${classe}">${total} un.</span>${htmlEstoquePorTamanho(produto.estoque || {}, produto.cores || [])}`;
}

function posicaoCor(ordemCores, cor) {
  const posicao = ordemCores.indexOf(cor);
  return posicao < 0 ? ordemCores.length : posicao;
}

/** Uma linha por tamanho, com as cores lado a lado: "M  Preto 11 · Branco 2". */
function htmlEstoquePorTamanho(estoque, ordemCores) {
  const porTamanho = new Map();
  Object.entries(estoque).filter(([variacao]) => variacao !== 'UN').forEach(([variacao, quantidade]) => {
    const { tamanho, cor } = partesDaVariacao(variacao);
    if (!porTamanho.has(tamanho)) porTamanho.set(tamanho, []);
    porTamanho.get(tamanho).push({ cor, quantidade: Number(quantidade) || 0 });
  });
  if (!porTamanho.size) return '';
  const linhas = [...porTamanho.entries()].sort(([a], [b]) => posicaoTamanho(a) - posicaoTamanho(b)).map(([tamanho, cores]) => {
    const zerado = cores.every((c) => c.quantidade <= 0);
    const itens = cores.sort((a, b) => posicaoCor(ordemCores, a.cor) - posicaoCor(ordemCores, b.cor)).map((c) => `<span class="${c.quantidade > 0 ? '' : 'estoque-tamanho__zero'}">${c.cor ? `${escaparHtml(c.cor)} ` : ''}<strong>${c.quantidade}</strong></span>`).join('');
    return `<li class="estoque-tamanho ${zerado ? 'estoque-tamanho--zerado' : ''}"><b class="estoque-tamanho__rotulo">${escaparHtml(tamanho)}</b><span class="estoque-tamanho__cores">${itens}</span></li>`;
  });
  return `<ul class="detalhe-estoque estoque-por-tamanho">${linhas.join('')}</ul>`;
}

function htmlLinhaProduto(produto, limiteBaixo) {
  const margem = margemDoProduto(produto);
  return `
    <tr class="${produto.ativo === false ? 'linha--inativa' : ''}">
      <td><strong>${escaparHtml(produto.nome)}</strong>
        <small class="sublinha">${[ROTULOS_TIPO_PECA[produto.tipoPeca], produto.sku].filter(Boolean).map(escaparHtml).join(' · ')}</small></td>
      <td class="numero" data-rotulo="Preço">${ehLisa(produto) ? '—' : formatarMoeda(produto.preco)}</td>
      <td class="numero" data-rotulo="Custo">${formatarMoeda(produto.custo)}</td>
      <td class="numero ${ehLisa(produto) ? '' : classeSinal(margem)}" data-rotulo="Margem">${ehLisa(produto) ? '—' : formatarPercentual(margem)}</td>
      <td class="celula-estoque">${htmlEstoque(produto, limiteBaixo)}</td>
      <td class="acoes-linha">
        <button type="button" class="botao-icone" data-editar="${produto.id}" aria-label="Editar ${escaparHtml(produto.nome)}">✎</button>
        <button type="button" class="botao-icone botao-icone--perigo" data-excluir="${produto.id}" aria-label="Excluir ${escaparHtml(produto.nome)}">🗑</button>
      </td>
    </tr>`;
}

function htmlTabela(produtos, limiteBaixo = LIMITE_ESTOQUE_BAIXO_PADRAO) {
  return `
    <div class="tabela-rolagem"><table class="tabela tabela--interativa tabela--produtos">
      <colgroup><col class="col-produto"><col class="col-valor"><col class="col-valor"><col class="col-margem"><col class="col-estoque"><col class="col-acoes"></colgroup>
      <thead><tr><th>Produto</th><th class="numero">Preço</th><th class="numero">Custo</th>
        <th class="numero">Margem</th><th>Estoque</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
      <tbody>${produtos.map((p) => htmlLinhaProduto(p, limiteBaixo)).join('')}</tbody>
    </table></div>`;
}

function htmlSecao([secao, produtos], limiteBaixo) {
  const pecas = produtos.filter((p) => p.controlaEstoque).reduce((soma, p) => soma + estoqueTotal(p), 0);
  return `<section class="cartao secao-produtos">
      <header class="secao-produtos__cabecalho"><h2 class="cartao__titulo">${escaparHtml(secao)}</h2>
        <span class="sublinha">${produtos.length} produto(s) · ${pecas} peça(s) em estoque</span></header>
      ${htmlTabela(produtos, limiteBaixo)}
    </section>`;
}

function htmlAbasSecoes(grupos, total, selecionada) {
  const aba = (chave, rotulo, quantidade) => `<button type="button" class="abas__item" role="tab" data-secao="${escaparHtml(chave)}"
      aria-selected="${chave === selecionada}">${escaparHtml(rotulo)} <span class="abas__contador">${quantidade}</span></button>`;
  return [aba(ABA_TODOS, 'Todos', total), ...grupos.map(([secao, lista]) => aba(secao, secao, lista.length))].join('');
}

/** Lista separada por seção; a aba escolhida mostra só aquela seção. */
function htmlListaPorSecao(produtos, selecionada, limiteBaixo, textoVazio = 'Nenhum produto encontrado.') {
  if (!produtos.length) return `<section class="cartao">${estadoVazio(textoVazio)}</section>`;
  const grupos = agruparPorSecao(produtos);
  const visiveis = selecionada === ABA_TODOS ? grupos : grupos.filter(([secao]) => secao === selecionada);
  return visiveis.map((grupo) => htmlSecao(grupo, limiteBaixo)).join('');
}

/* ---------- Formulário ---------- */
function htmlSeletorFilamento(rolos, selecionado) {
  const opcoes = rolos.filter((r) => r.ativo !== false || r.id === selecionado)
    .map((r) => `<option value="${r.id}" ${r.id === selecionado ? 'selected' : ''}>${escaparHtml(nomeDoRolo(r))} — ${formatarMoeda(precoKgDoRolo(r))}/kg</option>`).join('');
  return `
    <label class="campo campo--largo"><span class="campo__rotulo">Filamento usado</span>
      <select class="campo__entrada" name="filamentoId"><option value="">— Não descontar de nenhum rolo —</option>${opcoes}</select>
      <small class="campo__ajuda">Cada venda desconta deste rolo as gramas da peça + a margem de falha.</small></label>`;
}

function htmlCamposCusto3d(produto, config, rolos) {
  const dados = produto.impressao || {};
  return `
    <fieldset class="grupo">
      <legend class="grupo__titulo">Cálculo de custo da impressão</legend>
      <div class="grade-campos grade-campos--3">
        ${htmlSeletorFilamento(rolos, dados.filamentoId)}
        <label class="campo"><span class="campo__rotulo">Filamento (g)</span>
          <input class="campo__entrada" type="number" min="0" step="0.1" name="gramas" value="${dados.gramas ?? ''}" required></label>
        <label class="campo"><span class="campo__rotulo">Tempo de impressão (h)</span>
          <input class="campo__entrada" type="number" min="0" step="0.05" name="horas" value="${dados.horas ?? ''}" required></label>
        <label class="campo"><span class="campo__rotulo">R$/kg do filamento</span>
          <input class="campo__entrada" type="number" min="0" step="0.01" name="precoKgFilamento" value="${dados.precoKgFilamento ?? ''}" placeholder="${config.impressao.precoKgFilamento}"></label>
        <label class="campo"><span class="campo__rotulo">Margem de falha (%)</span>
          <input class="campo__entrada" type="number" min="0" max="100" step="0.5" name="margemFalhaPct" value="${dados.margemFalhaPct ?? ''}" placeholder="Padrão: ${config.impressao.margemFalhaPct}%">
          <small class="campo__ajuda">Vazio = padrão da loja.</small></label>
        <label class="campo"><span class="campo__rotulo">Embalagem (R$)</span>
          <input class="campo__entrada" type="number" min="0" step="0.01" name="embalagem" value="${dados.embalagem ?? ''}"></label>
        <label class="campo"><span class="campo__rotulo">Extras: pintura, ímã… (R$)</span>
          <input class="campo__entrada" type="number" min="0" step="0.01" name="extras" value="${dados.extras ?? ''}"></label>
        <label class="campo"><span class="campo__rotulo">Markup</span>
          <input class="campo__entrada" type="number" min="1" step="0.1" name="markup" value="${dados.markup ?? config.impressao.markupPadrao}"></label>
      </div>
      <div class="detalhe-custo" id="detalhe-custo"></div>
    </fieldset>`;
}

function htmlCampoCustoManual(produto) {
  return `
    <label class="campo"><span class="campo__rotulo">Custo da peça (R$)</span>
      <input class="campo__entrada" type="number" min="0" step="0.01" name="custo" value="${produto.custoBase ?? produto.custo ?? ''}" required>
      <small class="campo__ajuda">Peça + estampa/confecção. Sacola, tag e etiqueta entram em "Insumos".</small></label>`;
}

function htmlCamposEstoque(produto, tamanhos, permitirCores, produtos = []) {
  return `
    <fieldset class="grupo">
      <legend class="grupo__titulo">Estoque</legend>
      <label class="interruptor"><input type="checkbox" name="controlaEstoque" ${produto.controlaEstoque !== false ? 'checked' : ''}>
        <span>Controlar estoque (desmarque para itens sob encomenda)</span></label>
      ${permitirCores ? htmlCampoCores(produto, produtos) : ''}
      <div class="grade-estoque-area" id="campos-estoque">${htmlGradeEstoque(tamanhos, produto.cores || [], produto.estoque || {})}</div>
    </fieldset>`;
}

/* ---------- Cadastro em etapas (moda) ---------- */
const ETAPAS_MODA = ['Tipo', 'Dados', 'Custo', 'Estoque', 'Site'];
const ETAPA_DADOS = 1;

function htmlEtapa(indice, conteudo) {
  return `<section class="etapa" data-etapa="${indice}" ${indice ? 'hidden' : ''}>${conteudo}</section>`;
}

function htmlFormularioModa(produto, loja, recursos) {
  const { insumos } = recursos;
  const editando = Boolean(produto.id);
  return `
    <form class="formulario formulario--etapas" id="formulario-produto" novalidate data-editando="${editando}" data-salvar-desde="3">
      ${htmlIndicadorEtapas(ETAPAS_MODA)}
      ${htmlEtapa(0, `<p class="etapa__pergunta">Que tipo de peça é?</p>${htmlCartoesTipoPeca(produto)}`)}
      ${htmlEtapa(1, `
        <div class="grade-campos grade-campos--2">
          <label class="campo campo--largo"><span class="campo__rotulo">Nome do produto</span>
            <input class="campo__entrada" name="nome" maxlength="120" value="${escaparHtml(produto.nome || '')}" placeholder="Ex.: Camiseta Oversized Lua" required></label>
          <label class="campo" data-exceto-tipo="lisa"><span class="campo__rotulo">Preço de venda (R$)</span>
            <input class="campo__entrada" type="number" min="0" step="0.01" name="preco" value="${produto.preco ?? ''}" required></label>
          <label class="campo"><span class="campo__rotulo">Seção</span>
            <input class="campo__entrada" name="categoria" maxlength="60" list="lista-categorias" value="${escaparHtml(produto.categoria || SECAO_POR_TIPO[produto.tipoPeca] || '')}" placeholder="Ex.: Blusas, Acessórios"></label>
          <label class="campo"><span class="campo__rotulo">Código / SKU <small>(opcional)</small></span>
            <input class="campo__entrada" name="sku" maxlength="40" value="${escaparHtml(produto.sku || '')}"></label>
        </div>`)}
      ${htmlEtapa(2, `
        ${htmlDetalheEstampada(produto, recursos)}
        ${htmlCampoCustoManual(produto)}
        <div class="previa-lucro" id="previa-lucro"></div>
        <details class="mais-opcoes"><summary>Insumos <small>sacola, tag, etiqueta — opcional</small></summary>
          <div class="mais-opcoes__corpo">${htmlCamposInsumos(produto, insumos)}</div></details>`)}
      ${htmlEtapa(3, `
        ${htmlCamposEstoque(produto, loja.config.variacoes, true, recursos.produtos)}
        <label class="interruptor" data-exceto-tipo="lisa"><input type="checkbox" name="ativo" ${produto.ativo !== false ? 'checked' : ''}><span>Produto ativo (aparece na tela de venda)</span></label>`)}
      ${htmlEtapa(4, htmlEtapaSite(produto))}
      ${htmlAcoesEtapas()}
    </form>`;
}

/** Navegação entre etapas: valida a etapa atual antes de avançar. */
function vincularEtapas(formulario) {
  const etapas = [...formulario.querySelectorAll('[data-etapa]')];
  const editando = formulario.dataset.editando === 'true';
  let atual = 0;
  // Pode salvar a partir desta etapa (as seguintes são opcionais, como a do site).
  const salvarDesde = formulario.dataset.salvarDesde === undefined ? etapas.length - 1 : Number(formulario.dataset.salvarDesde);
  const etapaValida = (indice) => {
    const invalido = [...etapas[indice].querySelectorAll('input, select')].find((campo) => !campo.closest('[hidden]') && !campo.checkValidity());
    invalido?.reportValidity();
    return !invalido;
  };
  const irPara = (indice) => {
    atual = Math.max(0, Math.min(indice, etapas.length - 1));
    etapas.forEach((etapa, i) => { etapa.hidden = i !== atual; });
    formulario.querySelectorAll('[data-ir-etapa]').forEach((passo, i) => {
      passo.classList.toggle('etapas__passo--atual', i === atual);
      passo.classList.toggle('etapas__passo--feito', i < atual);
    });
    const ultima = atual === etapas.length - 1;
    formulario.querySelector('[data-voltar]').hidden = atual === 0;
    formulario.querySelector('[data-proximo]').hidden = ultima;
    formulario.querySelector('[data-salvar]').hidden = atual < salvarDesde && !editando;
  };
  formulario.addEventListener('click', (evento) => {
    const passo = evento.target.closest('[data-ir-etapa]');
    if (passo && (Number(passo.dataset.irEtapa) <= atual || editando || etapaValida(atual))) irPara(Number(passo.dataset.irEtapa));
    if (evento.target.closest('[data-voltar]')) irPara(atual - 1);
    if (evento.target.closest('[data-proximo]') && etapaValida(atual)) irPara(atual + 1);
  });
  // Escolher o tipo já avança (um toque a menos).
  formulario.addEventListener('change', (evento) => {
    if (evento.target.name === 'tipoPeca' && atual === 0 && !editando) irPara(ETAPA_DADOS);
  });
  const inicial = formulario.dataset.etapaInicial === undefined ? ETAPA_DADOS : Number(formulario.dataset.etapaInicial);
  irPara(editando ? inicial : 0);
  return {
    /** Antes de salvar: se algum campo de outra etapa estiver inválido, vai até ele. */
    validarTudo() {
      const indice = etapas.findIndex((_, i) => [...etapas[i].querySelectorAll('input, select')].some((c) => !c.closest('[hidden]') && !c.checkValidity()));
      if (indice < 0) return true;
      irPara(indice);
      etapaValida(indice);
      return false;
    },
  };
}

const ETAPAS_3D = ['Dados', 'Impressão', 'Preço', 'Estoque', 'Site'];

function htmlIndicadorEtapas(nomes) {
  return `<ol class="etapas">${nomes.map((nome, i) => `<li><button type="button" class="etapas__passo" data-ir-etapa="${i}"><span>${i + 1}</span>${nome}</button></li>`).join('')}</ol>`;
}

function htmlAcoesEtapas() {
  return `
      <div class="modal__acoes etapas__acoes">
        <button type="button" class="botao botao--fantasma" data-cancelar>Cancelar</button>
        <button type="button" class="botao botao--fantasma" data-voltar>‹ Voltar</button>
        <button type="button" class="botao botao--secundario" data-proximo>Próximo ›</button>
        <button type="submit" class="botao botao--primario" data-salvar>Salvar produto</button>
      </div>`;
}

/** Categoria do produto 3D: escolhe numa lista (fixas + já usadas) ou cria uma nova. */
function htmlCampoCategoria3d(produto, recursos) {
  const atual = (produto.categoria || '').trim();
  const usadas = (recursos?.produtos || []).map((p) => (p.categoria || '').trim()).filter(Boolean);
  const opcoes = [...new Set([...CATEGORIAS_3D, ...usadas, atual].filter(Boolean))];
  const itens = opcoes.map((c) => `<option value="${escaparHtml(c)}"${c === atual ? ' selected' : ''}>${escaparHtml(c)}</option>`).join('');
  return `<label class="campo"><span class="campo__rotulo">Categoria</span>
            <select class="campo__entrada" name="categoria" data-categoria-select>
              <option value=""${atual ? '' : ' selected'}>Selecione…</option>${itens}
              <option value="${CATEGORIA_NOVA}">+ Nova categoria…</option>
            </select>
            <input class="campo__entrada" name="categoriaNova" maxlength="60" placeholder="Nome da nova categoria" hidden></label>`;
}

/** Mostra o campo de texto só quando "Nova categoria" estiver escolhida. */
function vincularCategoriaNova(formulario) {
  const seletor = formulario.querySelector('[data-categoria-select]');
  const novo = formulario.elements.categoriaNova;
  if (!seletor || !novo) return;
  seletor.addEventListener('change', () => {
    novo.hidden = seletor.value !== CATEGORIA_NOVA;
    if (!novo.hidden) novo.focus();
  });
}

/** Lê a categoria: a escolhida na lista ou, se for nova, o texto digitado. */
function lerCategoria(campos) {
  const valor = campos.categoria.value.trim();
  return valor === CATEGORIA_NOVA ? (campos.categoriaNova?.value.trim() || '') : valor;
}

function htmlFormulario3d(produto, loja, recursos) {
  const { rolos, insumos } = recursos;
  return `
    <form class="formulario formulario--etapas" id="formulario-produto" novalidate data-editando="${Boolean(produto.id)}" data-etapa-inicial="0" data-salvar-desde="3">
      ${htmlIndicadorEtapas(ETAPAS_3D)}
      ${htmlEtapa(0, `
        <div class="grade-campos grade-campos--2">
          <label class="campo campo--largo"><span class="campo__rotulo">Nome do produto</span>
            <input class="campo__entrada" name="nome" maxlength="120" value="${escaparHtml(produto.nome || '')}" placeholder="Ex.: Vaso geométrico" required></label>
          ${htmlCampoCategoria3d(produto, recursos)}
          <label class="campo"><span class="campo__rotulo">Código / SKU <small>(opcional)</small></span>
            <input class="campo__entrada" name="sku" maxlength="40" value="${escaparHtml(produto.sku || '')}"></label>
        </div>`)}
      ${htmlEtapa(1, htmlCamposCusto3d(produto, loja.config, rolos))}
      ${htmlEtapa(2, `
        <label class="campo"><span class="campo__rotulo">Preço de venda (R$)</span>
          <input class="campo__entrada" type="number" min="0" step="0.01" name="preco" value="${produto.preco ?? ''}" required></label>
        <div class="detalhe-custo" data-sugestao-preco></div>
        <div class="previa-lucro" id="previa-lucro"></div>
        <details class="mais-opcoes"><summary>Insumos <small>caixa, ímã, argola — opcional</small></summary>
          <div class="mais-opcoes__corpo">${htmlCamposInsumos(produto, insumos)}</div></details>`)}
      ${htmlEtapa(3, `
        ${htmlCamposEstoque(produto, loja.config.variacoes, false)}
        <label class="interruptor"><input type="checkbox" name="ativo" ${produto.ativo !== false ? 'checked' : ''}><span>Produto ativo (aparece na tela de venda)</span></label>`)}
      ${htmlEtapa(4, htmlEtapaSite(produto, false))}
      ${htmlAcoesEtapas()}
    </form>`;
}

function htmlFormulario(produto, loja, recursos) {
  return loja.tipo === TIPOS_LOJA.IMPRESSAO_3D ? htmlFormulario3d(produto, loja, recursos) : htmlFormularioModa(produto, loja, recursos);
}

function lerPeca(formulario) {
  const campos = formulario.elements;
  return {
    gramas: lerNumero(campos.gramas), horas: lerNumero(campos.horas),
    precoKgFilamento: lerNumero(campos.precoKgFilamento), embalagem: lerNumero(campos.embalagem),
    extras: lerNumero(campos.extras), markup: lerNumero(campos.markup),
    filamentoId: campos.filamentoId?.value || null,
    margemFalhaPct: lerMargemPropria(campos.margemFalhaPct),
  };
}

function lerMargemPropria(campo) {
  return !campo || campo.value.trim() === '' ? null : lerNumero(campo);
}

function custoAtual(formulario, loja) {
  if (loja.tipo !== TIPOS_LOJA.IMPRESSAO_3D) return { total: lerNumero(formulario.elements.custo) };
  return calcularCustoImpressao(lerPeca(formulario), loja.config.impressao);
}

function htmlDetalheCusto3d(custo, sugerido, consumoG) {
  const partes = [['Filamento', custo.filamento], ['Energia', custo.energia], ['Desgaste', custo.desgaste],
    ['Margem de falha', custo.falha], ['Mão de obra', custo.maoDeObra], ['Embalagem', custo.embalagem], ['Extras', custo.extras]]
    .filter(([, valor]) => valor > 0)
    .map(([rotulo, valor]) => `<span>${rotulo} <strong>${formatarMoeda(valor)}</strong></span>`).join('');
  return `
    <div class="detalhe-custo__partes">${partes || '<span>Preencha gramas e horas.</span>'}</div>
    ${consumoG ? `<div class="detalhe-custo__consumo">Desconta do rolo <strong>${formatarNumero(consumoG)} g</strong> por peça (com ${formatarNumero(custo.margemFalhaPct)}% de falha)</div>` : ''}
    <div class="detalhe-custo__total">Custo <strong>${formatarMoeda(custo.total)}</strong>
      <button type="button" class="botao-link" data-usar-sugerido="${sugerido}">Usar preço sugerido ${formatarMoeda(sugerido)}</button></div>`;
}

function atualizarPrevia(formulario, loja, insumos) {
  const custo = custoAtual(formulario, loja);
  const insumosNoCusto = custoInsumosSomado(formulario, insumos);
  const preco = lerNumero(formulario.elements.preco);
  const lucro = preco - custo.total - insumosNoCusto.somado;
  const margem = preco > 0 ? (lucro / preco) * 100 : 0;
  if (loja.tipo === TIPOS_LOJA.IMPRESSAO_3D) {
    const sugerido = calcularPrecoSugerido(custo.total, lerNumero(formulario.elements.markup));
    const consumoG = formulario.elements.filamentoId.value && calcularConsumoFilamento(lerNumero(formulario.elements.gramas), 1, margemFalhaDaPeca(lerPeca(formulario), loja.config.impressao));
    formulario.querySelector('#detalhe-custo').innerHTML = htmlDetalheCusto3d(custo, sugerido, consumoG);
    const sugestao = formulario.querySelector('[data-sugestao-preco]');
    if (sugestao) {
      sugestao.innerHTML = `<div class="detalhe-custo__total">Custo <strong>${formatarMoeda(custo.total)}</strong>
        <button type="button" class="botao-link" data-usar-sugerido="${sugerido}">Usar sugerido ${formatarMoeda(sugerido)}</button></div>`;
    }
  }
  formulario.querySelector('#previa-lucro').innerHTML = `
    Lucro por unidade <strong class="${classeSinal(lucro)}">${formatarMoeda(lucro)}</strong>
    <span>margem ${formatarPercentual(margem)}</span>
    <small>${insumosNoCusto.somado ? `custo ${formatarMoeda(custo.total + insumosNoCusto.somado)} com insumos · ` : ''}antes de taxas, frete e despesas</small>`;
}

function lerDadosDtf(formulario, loja, recursos) {
  const tipoPeca = lerTipoPeca(formulario);
  const estampada = custoEstampada(formulario, recursos, loja.config.dtf);
  return {
    tipoPeca,
    baseId: estampada ? formulario.elements.baseId?.value || null : null,
    estampas: estampada ? lerEstampas(formulario) : [],
    custoEstampa: estampada ? estampada.estampas : 0,
  };
}

function lerProduto(formulario, loja, produtoOriginal, recursosDtf) {
  const { insumos } = recursosDtf;
  const campos = formulario.elements;
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  const custo = custoAtual(formulario, loja);
  const insumosNoCusto = custoInsumosSomado(formulario, insumos);
  const produto = {
    id: produtoOriginal.id,
    nome: campos.nome.value.trim(),
    categoria: lerCategoria(campos),
    sku: campos.sku.value.trim(),
    preco: arredondar(lerNumero(campos.preco)),
    custoBase: arredondar(custo.total),
    custoInsumos: insumosNoCusto.custo,
    somarInsumosNoCusto: insumosNoCusto.somar,
    custo: arredondar(custo.total + insumosNoCusto.somado),
    insumos: lerInsumosDoFormulario(formulario),
    cores: lerCores(formulario),
    controlaEstoque: campos.controlaEstoque.checked,
    estoque: lerEstoqueDaGrade(formulario),
    ativo: campos.ativo.checked,
  };
  if (eh3d) Object.assign(produto, { impressao: { ...lerPeca(formulario), custoDetalhado: custo } }, lerSite(formulario));
  else Object.assign(produto, lerDadosDtf(formulario, loja, recursosDtf), lerSite(formulario));
  return produto;
}

function vincularFilamento(formulario, rolos) {
  formulario.elements.filamentoId?.addEventListener('change', (evento) => {
    const rolo = rolos.find((r) => r.id === evento.target.value);
    formulario.elements.precoKgFilamento.value = rolo ? precoKgDoRolo(rolo) : '';
  });
}

/** Trocou Lisa/Estampada e a seção ainda é a automática (ou vazia)? Acompanha o tipo. */
function vincularSecaoAoTipo(formulario) {
  const automaticas = ['', ...Object.values(SECAO_POR_TIPO)];
  formulario.addEventListener('change', (evento) => {
    if (evento.target.name !== 'tipoPeca') return;
    const campo = formulario.elements.categoria;
    if (automaticas.includes(campo.value.trim())) campo.value = SECAO_POR_TIPO[evento.target.value] || '';
  });
}

function abrirFormulario(produto, contexto, aoSalvar, recursos) {
  const { modal, fechar } = abrirModal({
    titulo: produto.id ? 'Editar produto' : 'Novo produto',
    largura: 'grande',
    conteudo: htmlFormulario(produto, contexto.loja, recursos),
  });
  const formulario = modal.querySelector('#formulario-produto');
  const { insumos } = recursos;
  const previa = () => atualizarPrevia(formulario, contexto.loja, insumos);
  vincularFilamento(formulario, recursos.rolos);
  vincularGrade(formulario, contexto.loja.config.variacoes, produto.estoque || {});
  vincularInsumos(formulario, insumos, previa);
  vincularTipoPeca(formulario, recursos, contexto.loja.config.dtf, previa);
  const camposEstoque = formulario.querySelector('#campos-estoque');
  const sincronizarEstoque = () => camposEstoque.classList.toggle('desativado', !formulario.elements.controlaEstoque.checked);

  formulario.addEventListener('input', () => { previa(); sincronizarEstoque(); });
  vincularSecaoAoTipo(formulario);
  vincularCategoriaNova(formulario);
  vincularSite(formulario, contexto.loja.id);
  formulario.addEventListener('click', (evento) => {
    const sugerido = evento.target.closest('[data-usar-sugerido]');
    if (!sugerido) return;
    formulario.elements.preco.value = sugerido.dataset.usarSugerido;
    previa();
  });
  formulario.querySelector('[data-cancelar]').addEventListener('click', fechar);
  const etapas = formulario.classList.contains('formulario--etapas') ? vincularEtapas(formulario) : null;
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (etapas ? !etapas.validarTudo() : !formulario.reportValidity()) return;
    try {
      await comCarregamento(evento.submitter, () => salvarProduto(contexto.loja.id, lerProduto(formulario, contexto.loja, produto, recursos)));
      mostrarToast('Produto salvo.');
      fechar();
      aoSalvar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  previa();
  sincronizarEstoque();
}

/* ---------- Montagem ---------- */
/** Produtos: tudo menos lisas (na Linové). Blusas lisas: só as lisas, na aba própria. */
const MODOS_LISTA = Object.freeze({
  produtos: { filtro: (p) => !ehLisa(p), textoNovo: '＋ Novo produto', produtoNovo: () => ({}), vazio: 'Nenhum produto encontrado.' },
  lisas: {
    filtro: ehLisa, textoNovo: '＋ Nova blusa lisa', produtoNovo: () => ({ tipoPeca: 'lisa' }),
    vazio: 'Nenhuma blusa lisa cadastrada. Toque em "Nova blusa lisa" — elas são a base que você estampa no DTF.',
  },
});

function htmlResumoLisas(lisas) {
  if (!lisas.length) return '';
  const pecas = lisas.reduce((soma, p) => soma + Math.max(estoqueTotal(p), 0), 0);
  const valor = lisas.reduce((soma, p) => soma + Math.max(estoqueTotal(p), 0) * (Number(p.custo) || 0), 0);
  return `<div class="totais-rapidos"><span>Modelos <strong>${lisas.length}</strong></span>
    <span>Peças lisas em estoque <strong>${pecas}</strong></span><span>Valor parado (custo) <strong>${formatarMoeda(valor)}</strong></span>
    <a class="botao botao--fantasma botao--pequeno" href="#dtf">Estampar (DTF) →</a></div>`;
}

function filtrar(produtos, termo) {
  const busca = termo.trim().toLowerCase();
  if (!busca) return produtos;
  return produtos.filter((p) => `${p.nome} ${p.categoria} ${p.sku}`.toLowerCase().includes(busca));
}

export function montar(container, contexto) {
  const ehRoupas = contexto.loja.tipo === TIPOS_LOJA.ROUPAS;
  return montarLista(container, contexto, ehRoupas ? MODOS_LISTA.produtos : { ...MODOS_LISTA.produtos, filtro: () => true });
}

export function montarLisas(container, contexto) {
  return montarLista(container, contexto, MODOS_LISTA.lisas);
}

async function montarLista(container, contexto, modo) {
  container.innerHTML = `
    <div class="barra-acoes">
      <input class="campo__entrada campo__entrada--busca" type="search" id="busca-produto" placeholder="Buscar produto, seção ou código…" aria-label="Buscar produto">
      <button type="button" class="botao botao--primario" id="botao-novo-produto">${modo.textoNovo}</button>
    </div>
    ${modo === MODOS_LISTA.lisas ? '<section class="cartao" id="resumo-lisas" hidden></section>' : ''}
    <div class="abas abas--rolagem" role="tablist" aria-label="Seções de produtos" id="abas-secoes"></div>
    <div class="pilha" id="lista-produtos"><section class="cartao">${estadoCarregando()}</section></div>
    <datalist id="lista-categorias"></datalist>`;
  const lista = container.querySelector('#lista-produtos');
  const busca = container.querySelector('#busca-produto');
  let produtos = [];
  let recursos = { rolos: [], insumos: [], artes: [], filmes: [], produtos: [] };

  const abas = container.querySelector('#abas-secoes');
  const resumoLisas = container.querySelector('#resumo-lisas');
  const renderizar = () => {
    const doModo = produtos.filter(modo.filtro);
    if (resumoLisas) { resumoLisas.innerHTML = htmlResumoLisas(doModo); resumoLisas.hidden = !doModo.length; }
    const filtrados = filtrar(doModo, busca.value);
    const grupos = agruparPorSecao(filtrados);
    if (secaoLembrada !== ABA_TODOS && !grupos.some(([secao]) => secao === secaoLembrada)) secaoLembrada = ABA_TODOS;
    abas.innerHTML = htmlAbasSecoes(grupos, filtrados.length, secaoLembrada);
    abas.hidden = grupos.length < 2;
    lista.innerHTML = htmlListaPorSecao(filtrados, secaoLembrada, contexto.loja.config.gestao?.estoqueMinimo, doModo.length ? 'Nenhum produto encontrado.' : modo.vazio);
  };
  abas.addEventListener('click', (evento) => {
    const aba = evento.target.closest('[data-secao]');
    if (!aba) return;
    secaoLembrada = aba.dataset.secao;
    renderizar();
  });
  async function recarregar() {
    try {
      const eh3d = contexto.loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
      const [lista, rolos, insumos, artes, filmes] = await Promise.all([
        listarProdutos(contexto.loja.id), eh3d ? listarFilamentos(contexto.loja.id) : [], listarInsumos(contexto.loja.id),
        eh3d ? [] : listarArtesDtf(contexto.loja.id), eh3d ? [] : listarFilmesDtf(contexto.loja.id),
      ]);
      produtos = lista;
      recursos = { rolos, insumos, artes, filmes, produtos: lista };
      if (!contexto.estaAtiva()) return;
      const sugestoes = eh3d ? [] : SUGESTOES_SECAO_ROUPAS;
      const categorias = ordenarSecoes(new Set([...sugestoes, ...produtos.map((p) => p.categoria?.trim()).filter(Boolean)]));
      container.querySelector('#lista-categorias').innerHTML = categorias.map((c) => `<option value="${escaparHtml(c)}">`).join('');
      renderizar();
    } catch (erro) {
      lista.innerHTML = `<section class="cartao">${estadoVazio(mensagemDeErro(erro))}</section>`;
    }
  }

  busca.addEventListener('input', renderizar);
  container.querySelector('#botao-novo-produto').addEventListener('click', () => abrirFormulario(modo.produtoNovo(), contexto, recarregar, recursos));
  lista.addEventListener('click', async (evento) => {
    const editar = evento.target.closest('[data-editar]');
    const excluir = evento.target.closest('[data-excluir]');
    if (editar) abrirFormulario(produtos.find((p) => p.id === editar.dataset.editar), contexto, recarregar, recursos);
    if (!excluir) return;
    const produto = produtos.find((p) => p.id === excluir.dataset.excluir);
    if (!(await confirmar(`Excluir "${produto.nome}"? As vendas antigas continuam registradas.`, 'Excluir'))) return;
    try {
      await excluirProduto(contexto.loja.id, produto.id);
      mostrarToast('Produto excluído.');
      recarregar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  await recarregar();
}
