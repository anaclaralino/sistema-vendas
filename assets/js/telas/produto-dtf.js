/* ==========================================================================
   Cadastro de produto (moda): tipo de peça (pronta, lisa, estampada DTF),
   peça lisa de base e artes aplicadas, com custo calculado.
   ========================================================================== */
import {
  TIPOS_PECA, LOCAIS_ESTAMPA, custoDasEstampas, precoMetroDeReferencia, custoDaArte, arredondar,
} from '../nucleo/calculos.js';
import { escaparHtml, formatarMoeda } from '../nucleo/interface.js';

const ROTULOS_TIPO = {
  [TIPOS_PECA.PRONTA]: 'Pronta',
  [TIPOS_PECA.LISA]: 'Lisa (base)',
  [TIPOS_PECA.ESTAMPADA]: 'Estampada (DTF)',
};

function custoDaLisa(lisa) {
  return Number(lisa?.custoBase ?? lisa?.custo) || 0;
}

function htmlLinhaEstampa(artes, estampa = {}) {
  const opcoesArte = artes.filter((a) => a.ativo !== false || a.id === estampa.arteId)
    .map((a) => `<option value="${a.id}" ${a.id === estampa.arteId ? 'selected' : ''}>${escaparHtml(a.nome)} (${Number(a.porMetro) > 0 ? `${a.porMetro}/m` : `${a.larguraCm}×${a.alturaCm} cm`})</option>`).join('');
  const opcoesLocal = LOCAIS_ESTAMPA.map((l) => `<option ${l === estampa.local ? 'selected' : ''}>${l}</option>`).join('');
  return `
    <div class="linha-insumo linha-estampa">
      <select class="campo__entrada" data-estampa-arte aria-label="Arte">${opcoesArte}</select>
      <select class="campo__entrada" data-estampa-local aria-label="Local">${opcoesLocal}</select>
      <button type="button" class="botao-icone botao-icone--perigo" data-remover-estampa aria-label="Remover arte">✕</button>
    </div>`;
}

const CARTOES_TIPO = [
  { valor: TIPOS_PECA.LISA, icone: '👕', titulo: 'Peça lisa', texto: 'Base pra estampar. Não aparece na venda; baixa quando você estampa.' },
  { valor: TIPOS_PECA.ESTAMPADA, icone: '🎨', titulo: 'Estampada DTF', texto: 'Lisa + arte. O custo sai sozinho.' },
  { valor: TIPOS_PECA.PRONTA, icone: '🧢', titulo: 'Pronta / acessório', texto: 'Boné, bermuda, peça comprada pronta…' },
];

/** Etapa 1 do cadastro: cartões grandes para escolher o tipo. */
export function htmlCartoesTipoPeca(produto) {
  const tipo = produto.tipoPeca || TIPOS_PECA.PRONTA;
  return `<div class="cartoes-tipo" role="radiogroup" aria-label="Tipo de peça">${CARTOES_TIPO.map((c) => `
      <label class="cartao-tipo"><input type="radio" name="tipoPeca" value="${c.valor}" ${c.valor === tipo ? 'checked' : ''}>
        <span class="cartao-tipo__corpo"><span class="cartao-tipo__icone" aria-hidden="true">${c.icone}</span>
          <strong>${c.titulo}</strong><small>${c.texto}</small></span></label>`).join('')}</div>`;
}

/** Peça lisa de base + artes aplicadas (só aparece quando o tipo é estampada). */
export function htmlDetalheEstampada(produto, { produtos = [], artes = [] }) {
  const lisas = produtos.filter((p) => p.tipoPeca === TIPOS_PECA.LISA && p.id !== produto.id);
  const artesAtivas = artes.filter((a) => a.ativo !== false);
  return `
      <div class="pilha pilha--curta" data-so-tipo="${TIPOS_PECA.ESTAMPADA}">
        ${lisas.length
          ? `<label class="campo"><span class="campo__rotulo">Peça lisa usada</span>
              <select class="campo__entrada" name="baseId">${lisas.map((l) => `<option value="${l.id}" ${l.id === produto.baseId ? 'selected' : ''}>${escaparHtml(l.nome)} — ${formatarMoeda(custoDaLisa(l))}</option>`).join('')}</select></label>`
          : '<p class="nota texto-alerta">Cadastre antes a peça lisa (tipo "Peça lisa") para ligar aqui.</p>'}
        <span class="campo__rotulo">Artes aplicadas</span>
        ${artesAtivas.length
          ? `<div class="lista-insumos" id="lista-estampas">${(produto.estampas || []).map((e) => htmlLinhaEstampa(artes, e)).join('')}</div>
             <button type="button" class="botao botao--fantasma botao--pequeno" data-adicionar-estampa>＋ Adicionar arte</button>`
          : '<p class="nota">Cadastre as artes em <a href="#dtf">DTF</a> para calcular o custo da estampa.</p>'}
        <div class="detalhe-custo" data-custo-dtf></div>
      </div>`;
}

export function htmlCamposTipoPeca(produto, { produtos = [], artes = [] }) {
  const tipo = produto.tipoPeca || TIPOS_PECA.PRONTA;
  const lisas = produtos.filter((p) => p.tipoPeca === TIPOS_PECA.LISA && p.id !== produto.id);
  const radios = Object.entries(ROTULOS_TIPO).map(([valor, rotulo]) => `
    <label class="abas__item abas__item--radio"><input type="radio" name="tipoPeca" value="${valor}" ${valor === tipo ? 'checked' : ''}>${rotulo}</label>`).join('');
  const artesAtivas = artes.filter((a) => a.ativo !== false);
  return `
    <fieldset class="grupo">
      <legend class="grupo__titulo">Tipo de peça</legend>
      <div class="abas abas--bloco" role="radiogroup" aria-label="Tipo de peça">${radios}</div>
      <p class="nota" data-so-tipo="${TIPOS_PECA.LISA}">Peça lisa não aparece na tela de venda: é a base que você estampa. O estoque dela baixa quando você usa "Estampar" na tela DTF.</p>
      <div class="pilha pilha--curta" data-so-tipo="${TIPOS_PECA.ESTAMPADA}">
        ${lisas.length
          ? `<label class="campo"><span class="campo__rotulo">Peça lisa usada</span>
              <select class="campo__entrada" name="baseId">${lisas.map((l) => `<option value="${l.id}" ${l.id === produto.baseId ? 'selected' : ''}>${escaparHtml(l.nome)} — ${formatarMoeda(custoDaLisa(l))}</option>`).join('')}</select></label>`
          : '<p class="nota texto-alerta">Cadastre antes a peça lisa (tipo "Lisa") para ligar aqui.</p>'}
        ${artesAtivas.length
          ? `<div class="lista-insumos" id="lista-estampas">${(produto.estampas || []).map((e) => htmlLinhaEstampa(artes, e)).join('')}</div>
             <button type="button" class="botao botao--fantasma botao--pequeno" data-adicionar-estampa>＋ Adicionar arte</button>`
          : '<p class="nota">Cadastre as artes em <a href="#dtf">DTF</a> (tamanho em cm) para calcular o custo da estampa.</p>'}
        <div class="detalhe-custo" data-custo-dtf></div>
      </div>
    </fieldset>`;
}

export function lerTipoPeca(formulario) {
  return formulario.elements.tipoPeca?.value || TIPOS_PECA.PRONTA;
}

export function lerEstampas(formulario) {
  return [...formulario.querySelectorAll('.linha-estampa')].map((linha) => ({
    arteId: linha.querySelector('[data-estampa-arte]').value,
    local: linha.querySelector('[data-estampa-local]').value,
  })).filter((e) => e.arteId);
}

/** Custo da peça estampada: lisa + artes (filme + prensagem). Nulo se não for estampada. */
export function custoEstampada(formulario, recursos, configDtf) {
  if (lerTipoPeca(formulario) !== TIPOS_PECA.ESTAMPADA) return null;
  const lisa = recursos.produtos.find((p) => p.id === formulario.elements.baseId?.value);
  const precoMetro = precoMetroDeReferencia(recursos.filmes, configDtf);
  const estampas = custoDasEstampas(lerEstampas(formulario), recursos.artes, configDtf, precoMetro);
  return { lisa, custoLisa: custoDaLisa(lisa), estampas, total: arredondar(custoDaLisa(lisa) + estampas), precoMetro };
}

function atualizarCustoDtf(formulario, recursos, configDtf) {
  const tipo = lerTipoPeca(formulario);
  formulario.querySelectorAll('[data-so-tipo]').forEach((el) => { el.hidden = el.dataset.soTipo !== tipo; });
  formulario.querySelectorAll('[data-exceto-tipo]').forEach((el) => { el.hidden = el.dataset.excetoTipo === tipo; });
  const preco = formulario.elements.preco;
  if (preco) preco.required = tipo !== TIPOS_PECA.LISA; // lisa não é vendida
  const campoCusto = formulario.elements.custo;
  const custo = custoEstampada(formulario, recursos, configDtf);
  if (campoCusto) {
    campoCusto.readOnly = Boolean(custo);
    if (custo) campoCusto.value = custo.total.toFixed(2);
  }
  const alvo = formulario.querySelector('[data-custo-dtf]');
  if (!alvo || !custo) return;
  const partes = lerEstampas(formulario).map((e) => {
    const arte = recursos.artes.find((a) => a.id === e.arteId);
    return `<span>${escaparHtml(e.local)} <strong>${formatarMoeda(custoDaArte(arte, configDtf, custo.precoMetro))}</strong></span>`;
  }).join('');
  alvo.innerHTML = `
    <div class="detalhe-custo__partes"><span>Lisa <strong>${formatarMoeda(custo.custoLisa)}</strong></span>${partes}</div>
    <div class="detalhe-custo__total">Custo da peça estampada <strong>${formatarMoeda(custo.total)}</strong>
      <small class="sublinha">metro do filme a ${formatarMoeda(custo.precoMetro)}</small></div>`;
}

/** Ao escolher a lisa, copia as cores dela se a estampada ainda não tiver cores. */
function copiarCoresDaLisa(formulario, recursos) {
  const lisa = recursos.produtos.find((p) => p.id === formulario.elements.baseId?.value);
  const campoCores = formulario.elements.cores;
  if (!lisa?.cores?.length || !campoCores || campoCores.value.trim()) return;
  campoCores.value = lisa.cores.join(', ');
  campoCores.dispatchEvent(new Event('input', { bubbles: true }));
}

export function vincularTipoPeca(formulario, recursos, configDtf, aoMudar) {
  if (!formulario.elements.tipoPeca) return;
  const atualizar = () => { atualizarCustoDtf(formulario, recursos, configDtf); aoMudar(); };
  formulario.addEventListener('click', (evento) => {
    const lista = formulario.querySelector('#lista-estampas');
    if (evento.target.closest('[data-adicionar-estampa]') && lista) lista.insertAdjacentHTML('beforeend', htmlLinhaEstampa(recursos.artes));
    evento.target.closest('[data-remover-estampa]')?.closest('.linha-estampa').remove();
    if (evento.target.closest('[data-adicionar-estampa], [data-remover-estampa]')) atualizar();
  });
  formulario.addEventListener('change', (evento) => {
    if (evento.target.name === 'baseId' || evento.target.name === 'tipoPeca') copiarCoresDaLisa(formulario, recursos);
    atualizar();
  });
  atualizarCustoDtf(formulario, recursos, configDtf);
}
