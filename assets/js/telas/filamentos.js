/* ==========================================================================
   Filamentos (impressão 3D): rolos, quanto resta, perdas e ajustes.
   ========================================================================== */
import {
  listarFilamentos, salvarFilamento, arquivarFilamento, excluirFilamento, registrarPerdaFilamento, ajustarPesoFilamento,
  listarMovimentosFilamento, trocarRolosAcabados,
} from '../servicos/repositorio.js';
import {
  MATERIAIS_FILAMENTO, PESO_ROLO_PADRAO_G, ALERTA_FILAMENTO_PADRAO_G, precoKgDoRolo, custoDeGramas,
  percentualRestante, roloAcabando, nomeDoRolo, resumirEstoqueFilamento, resumirRolosAcabados, papeisDosRolos,
} from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarDataHora, escaparHtml, lerNumero, abrirModal, confirmar, mostrarToast,
  mensagemDeErro, comCarregamento, estadoVazio, estadoCarregando,
} from '../nucleo/interface.js';

const DIAS_HISTORICO = 30;
const ROTULOS_MOVIMENTO = { compra: 'Rolo novo', perda: 'Perda', ajuste: 'Ajuste', troca: 'Troca automática' };

/** Conta o que a troca automática fez (rolo acabou → produtos foram para o rolo novo). */
export function avisarTrocas(resultado) {
  if (!resultado?.trocas.length) return;
  const rolos = [...new Set(resultado.trocas.map((t) => `${nomeDoRolo(t.de)} → ${nomeDoRolo(t.para)}`))];
  mostrarToast(`Rolo acabou: ${resultado.trocas.length} produto(s) passaram para o rolo novo (${rolos.join(', ')}).`);
}

/* ---------- Render ---------- */
/** Quantidade exata em gramas (ex.: 1.534 g), sem arredondar para kg. */
export function formatarGramas(gramas) {
  const valor = Number(gramas) || 0;
  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} g`;
}

function htmlResumo(rolos) {
  const r = resumirEstoqueFilamento(rolos);
  return `
    <section class="indicadores indicadores--tres">
      <article class="indicador"><span class="indicador__rotulo">Filamento em estoque</span><strong class="indicador__valor">${formatarGramas(r.totalG)}</strong></article>
      <article class="indicador"><span class="indicador__rotulo">Valor em estoque</span><strong class="indicador__valor">${formatarMoeda(r.valor)}</strong></article>
      <article class="indicador ${r.acabando ? 'indicador--alerta' : ''}"><span class="indicador__rotulo">Rolos acabando</span><strong class="indicador__valor">${r.acabando}</strong></article>
    </section>`;
}

function htmlEtiquetaRolo(rolo, papel, acabando) {
  if (rolo.ativo === false) return '';
  if (!(Number(rolo.restanteG) > 0)) return '<span class="etiqueta etiqueta--alerta">Acabou</span>';
  if (papel === 'reposicao') return '<span class="etiqueta papel-rolo papel-rolo--reposicao">Vai repor</span>';
  if (acabando && papel === 'uso') return '<span class="etiqueta etiqueta--alerta">Acabando · tem reposição</span>';
  if (acabando) return '<span class="etiqueta etiqueta--alerta">Acabando</span>';
  return papel === 'uso' ? '<span class="etiqueta papel-rolo papel-rolo--uso">Em uso</span>' : '';
}

function htmlRolo(rolo, papel) {
  const pct = percentualRestante(rolo);
  const acabando = roloAcabando(rolo);
  return `
    <article class="rolo ${rolo.ativo === false ? 'rolo--arquivado' : ''} ${acabando ? 'rolo--acabando' : ''}">
      <div class="rolo__topo">
        <div><strong class="rolo__nome">${escaparHtml(nomeDoRolo(rolo))}</strong>
          <small>${formatarMoeda(precoKgDoRolo(rolo))}/kg · rolo de ${formatarGramas(rolo.pesoInicialG)}</small></div>
        ${htmlEtiquetaRolo(rolo, papel, acabando)}
      </div>
      <div class="rolo__barra" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100">
        <span class="rolo__preenchimento" data-largura="${pct}"></span></div>
      <div class="rolo__numeros"><strong>${formatarGramas(rolo.restanteG)}</strong><span>restantes · ${formatarMoeda(custoDeGramas(Math.max(rolo.restanteG, 0), rolo))}</span></div>
      <div class="rolo__acoes">
        ${rolo.ativo === false
          ? `<button type="button" class="botao botao--fantasma botao--pequeno" data-acao="reativar" data-id="${rolo.id}">Reativar</button>
             <button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir" data-id="${rolo.id}" aria-label="Excluir rolo">🗑</button>`
          : `<button type="button" class="botao botao--fantasma botao--pequeno" data-acao="perda" data-id="${rolo.id}">Registrar perda</button>
             <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="pesar" data-id="${rolo.id}">Pesar rolo</button>
             <button type="button" class="botao-icone" data-acao="editar" data-id="${rolo.id}" aria-label="Editar">✎</button>
             <button type="button" class="botao-icone" data-acao="arquivar" data-id="${rolo.id}" aria-label="Arquivar rolo" title="Arquivar">⤓</button>
             <button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir" data-id="${rolo.id}" aria-label="Excluir rolo" title="Excluir">🗑</button>`}
      </div>
    </article>`;
}

function htmlHistorico(movimentos, rolos) {
  if (!movimentos.length) return estadoVazio('Sem perdas ou ajustes nos últimos 30 dias.');
  const nomes = new Map(rolos.map((r) => [r.id, nomeDoRolo(r)]));
  const linhas = movimentos.map((m) => {
    const sinal = m.tipo === 'perda' ? -1 : Math.sign(m.gramas);
    return `
    <tr><td>${formatarDataHora(m.data)}</td><td>${ROTULOS_MOVIMENTO[m.tipo] || m.tipo}</td>
      <td>${escaparHtml(nomes.get(m.filamentoId) || '—')}${m.descricao ? `<small class="sublinha">${escaparHtml(m.descricao)}</small>` : ''}</td>
      <td class="numero ${sinal < 0 ? 'valor--negativo' : 'valor--positivo'}">${m.tipo === 'troca' ? '—' : `${sinal < 0 ? '−' : '+'}${formatarGramas(Math.abs(m.gramas))}`}</td></tr>`;
  }).join('');
  return `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Data</th><th>Tipo</th><th>Rolo</th><th class="numero">Gramas</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
}

const MAXIMO_GRUPOS_COMPACTO = 3;

/** Rolos iguais lado a lado: o em uso antes da reposição. */
function ordenarPorFilamento(rolos) {
  const chave = (r) => `${r.material}|${String(r.cor || '').trim()}`.toLowerCase();
  return [...rolos].sort((a, b) => chave(a).localeCompare(chave(b)) || (Number(a.restanteG) || 0) - (Number(b.restanteG) || 0));
}

function htmlDetalheGrupoAcabado(g) {
  return [
    `${formatarGramas(g.usadoG)} usados`, `${formatarMoeda(g.gasto)} gastos`,
    g.duracaoMediaDias ? `dura ~${g.duracaoMediaDias} dia(s)` : '',
    g.ultimo ? `último acabou em ${g.ultimo.toLocaleDateString('pt-BR')}` : '',
    g.marcas.length ? `marcas: ${g.marcas.map(escaparHtml).join(', ')}` : '',
  ].filter(Boolean).join(' · ');
}

/** "Rolos que acabaram": contagem por material + cor. Compacto = versão do Início. */
export function htmlRolosAcabados(rolos, compacto = false) {
  const r = resumirRolosAcabados(rolos);
  if (!r.total) return compacto ? '' : `<section class="cartao"><h2 class="cartao__titulo">Rolos que acabaram</h2>${estadoVazio('Nenhum rolo acabou ainda.')}</section>`;
  const grupos = compacto ? r.grupos.slice(0, MAXIMO_GRUPOS_COMPACTO) : r.grupos;
  const lista = `<ul class="rolos-acabados">${grupos.map((g) => `
    <li class="rolos-acabados__item"><span class="rolos-acabados__qtd">${g.quantidade}×</span>
      <div><strong>${escaparHtml(g.nome)}</strong><small>${htmlDetalheGrupoAcabado(g)}</small></div></li>`).join('')}</ul>`;
  const titulo = `Já acabaram: <strong>${r.total} rolo(s)</strong> · ${formatarGramas(r.usadoG)} impressos · ${formatarMoeda(r.gasto)} em filamento`;
  if (compacto) return `<div class="rolos-acabados__compacto"><p class="rolos-acabados__titulo">${titulo}</p>${lista}</div>`;
  return `<section class="cartao"><h2 class="cartao__titulo">Rolos que acabaram</h2><p class="rolos-acabados__titulo">${titulo}</p>${lista}</section>`;
}

function renderizar(area, rolos, movimentos) {
  const ativos = rolos.filter((r) => r.ativo !== false);
  const arquivados = rolos.filter((r) => r.ativo === false);
  const papeis = papeisDosRolos(rolos);
  area.innerHTML = `
    ${htmlResumo(rolos)}
    <section class="cartao">
      <h2 class="cartao__titulo">Rolos em uso</h2>
      ${ativos.length ? `<div class="rolos">${ordenarPorFilamento(ativos).map((r) => htmlRolo(r, papeis.get(r.id))).join('')}</div>` : estadoVazio('Cadastre seu primeiro rolo de filamento.')}
    </section>
    <section class="cartao">
      <h2 class="cartao__titulo">Perdas e ajustes (últimos ${DIAS_HISTORICO} dias)</h2>
      <p class="nota">O consumo das vendas é descontado automaticamente: gramas da peça × quantidade + margem de falha. Quando um rolo zera e você tem outro do mesmo material e cor, os produtos passam sozinhos para ele.</p>
      ${htmlHistorico(movimentos, rolos)}
    </section>
    ${htmlRolosAcabados(rolos)}
    ${arquivados.length ? `<section class="cartao"><h2 class="cartao__titulo">Rolos arquivados</h2><div class="rolos">${arquivados.map((r) => htmlRolo(r)).join('')}</div></section>` : ''}`;
  requestAnimationFrame(() => area.querySelectorAll('[data-largura]').forEach((el) => el.style.setProperty('--escala', Number(el.dataset.largura) / 100)));
}

/* ---------- Formulários ---------- */
function htmlFormularioRolo(rolo) {
  const materiais = MATERIAIS_FILAMENTO.map((m) => `<option ${m === rolo.material ? 'selected' : ''}>${m}</option>`).join('');
  const novo = !rolo.id;
  return `
    <form class="formulario" id="formulario-rolo" novalidate>
      <div class="grade-campos grade-campos--3">
        <label class="campo"><span class="campo__rotulo">Material</span><select class="campo__entrada" name="material">${materiais}</select></label>
        <label class="campo"><span class="campo__rotulo">Cor</span><input class="campo__entrada" name="cor" maxlength="40" value="${escaparHtml(rolo.cor || '')}" required></label>
        <label class="campo"><span class="campo__rotulo">Marca</span><input class="campo__entrada" name="marca" maxlength="40" value="${escaparHtml(rolo.marca || '')}"></label>
        <label class="campo"><span class="campo__rotulo">Peso do rolo (g)</span><input class="campo__entrada" type="number" min="1" step="1" name="pesoInicialG" value="${rolo.pesoInicialG ?? PESO_ROLO_PADRAO_G}" required></label>
        <label class="campo"><span class="campo__rotulo">Preço pago no rolo (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="precoRolo" value="${rolo.precoRolo ?? ''}" required></label>
        <label class="campo"><span class="campo__rotulo">Avisar quando restar (g)</span><input class="campo__entrada" type="number" min="0" step="1" name="alertaG" value="${rolo.alertaG ?? ALERTA_FILAMENTO_PADRAO_G}"></label>
        ${novo ? `<label class="campo"><span class="campo__rotulo">Quanto tem agora (g)</span><input class="campo__entrada" type="number" min="0" step="1" name="restanteG" placeholder="Igual ao peso do rolo"></label>` : ''}
      </div>
      <p class="previa-lucro" id="previa-rolo"></p>
      <div class="modal__acoes">
        <button type="button" class="botao botao--fantasma" data-cancelar>Cancelar</button>
        <button type="submit" class="botao botao--primario">Salvar rolo</button>
      </div>
    </form>`;
}

function lerRolo(formulario, rolo) {
  const c = formulario.elements;
  const dados = {
    id: rolo.id, material: c.material.value, cor: c.cor.value.trim(), marca: c.marca.value.trim(),
    pesoInicialG: lerNumero(c.pesoInicialG), precoRolo: lerNumero(c.precoRolo), alertaG: lerNumero(c.alertaG),
  };
  if (!rolo.id) dados.restanteG = c.restanteG.value ? lerNumero(c.restanteG) : dados.pesoInicialG;
  return dados;
}

function abrirFormularioRolo(rolo, contexto, aoSalvar) {
  const { modal, fechar } = abrirModal({ titulo: rolo.id ? 'Editar rolo' : 'Novo rolo de filamento', largura: 'grande', conteudo: htmlFormularioRolo(rolo) });
  const formulario = modal.querySelector('#formulario-rolo');
  const atualizarPrevia = () => {
    const dados = lerRolo(formulario, rolo);
    formulario.querySelector('#previa-rolo').innerHTML = `Custo do filamento: <strong>${formatarMoeda(precoKgDoRolo(dados))}/kg</strong> · <span>${formatarMoeda(precoKgDoRolo(dados) / 1000)} por grama</span>`;
  };
  formulario.addEventListener('input', atualizarPrevia);
  formulario.querySelector('[data-cancelar]').addEventListener('click', fechar);
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!formulario.reportValidity()) return;
    try {
      await comCarregamento(evento.submitter, () => salvarFilamento(contexto.loja.id, lerRolo(formulario, rolo)));
      mostrarToast('Rolo salvo.');
      fechar();
      aoSalvar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  atualizarPrevia();
}

function abrirFormularioPeso({ rolo, titulo, rotulo, ajuda, botao, acao }) {
  const { modal, fechar } = abrirModal({
    titulo, largura: 'pequena',
    conteudo: `
      <form class="formulario" novalidate>
        <p class="modal__texto">${escaparHtml(nomeDoRolo(rolo))} · restam ${formatarGramas(rolo.restanteG)}</p>
        <label class="campo"><span class="campo__rotulo">${rotulo}</span><input class="campo__entrada" type="number" min="0" step="0.1" name="gramas" required autofocus></label>
        ${ajuda === 'motivo' ? '<label class="campo"><span class="campo__rotulo">Motivo</span><input class="campo__entrada" name="motivo" maxlength="80" placeholder="Impressão falhou, teste, purga…"></label>' : `<small class="campo__ajuda">${ajuda}</small>`}
        <div class="modal__acoes"><button type="button" class="botao botao--fantasma" data-cancelar>Cancelar</button><button type="submit" class="botao botao--primario">${botao}</button></div>
      </form>`,
  });
  const formulario = modal.querySelector('form');
  formulario.querySelector('[data-cancelar]').addEventListener('click', fechar);
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!formulario.reportValidity()) return;
    try {
      await comCarregamento(evento.submitter, () => acao(lerNumero(formulario.elements.gramas), formulario.elements.motivo?.value.trim() || ''));
      fechar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  container.innerHTML = `
    <div class="barra-acoes">
      <p class="barra-acoes__texto">Cada venda desconta do rolo as <strong>gramas da peça + margem de falha</strong>.</p>
      <button type="button" class="botao botao--primario" id="botao-novo-rolo">＋ Novo rolo</button>
    </div>
    <div id="area-filamentos" class="pilha">${estadoCarregando()}</div>`;
  const area = container.querySelector('#area-filamentos');
  const lojaId = contexto.loja.id;
  let rolos = [];

  async function recarregar() {
    try {
      avisarTrocas(await trocarRolosAcabados(contexto.loja).catch(() => null));
      const fim = new Date();
      const inicio = new Date(fim.getTime() - DIAS_HISTORICO * 24 * 60 * 60 * 1000);
      const [lista, movimentos] = await Promise.all([listarFilamentos(lojaId), listarMovimentosFilamento(lojaId, inicio, new Date(fim.getTime() + 60000))]);
      rolos = lista;
      if (contexto.estaAtiva()) renderizar(area, rolos, movimentos.filter((m) => m.tipo !== 'compra'));
    } catch (erro) {
      area.innerHTML = estadoVazio(mensagemDeErro(erro));
    }
  }

  const acoes = {
    editar: (rolo) => abrirFormularioRolo(rolo, contexto, recarregar),
    perda: (rolo) => abrirFormularioPeso({
      rolo, titulo: 'Registrar perda', rotulo: 'Gramas perdidas', ajuda: 'motivo', botao: 'Registrar perda',
      acao: async (gramas, motivo) => { await registrarPerdaFilamento(lojaId, rolo.id, gramas, motivo); mostrarToast(`${formatarGramas(gramas)} descontados do rolo.`); recarregar(); },
    }),
    pesar: (rolo) => abrirFormularioPeso({
      rolo, titulo: 'Pesar rolo', rotulo: 'Peso atual do filamento (g)', botao: 'Atualizar peso',
      ajuda: 'Pese o rolo na balança e desconte o peso do carretel vazio (geralmente 150 a 250 g).',
      acao: async (gramas) => { await ajustarPesoFilamento(lojaId, rolo, gramas); mostrarToast('Peso atualizado.'); recarregar(); },
    }),
    arquivar: async (rolo) => {
      if (!(await confirmar(`Arquivar "${nomeDoRolo(rolo)}"? Ele some da lista de rolos em uso, mas o histórico continua.`, 'Arquivar'))) return;
      await arquivarFilamento(lojaId, rolo.id, false); recarregar();
    },
    reativar: async (rolo) => { await arquivarFilamento(lojaId, rolo.id, true); recarregar(); },
    excluir: async (rolo) => {
      if (!(await confirmar(`Excluir "${nomeDoRolo(rolo)}" de vez? O rolo e o histórico dele somem. Se só acabou, prefira arquivar (⤓).`, 'Excluir'))) return;
      try {
        await excluirFilamento(lojaId, rolo.id); mostrarToast('Rolo excluído.'); recarregar();
      } catch (erro) { mostrarToast(mensagemDeErro(erro), 'erro'); }
    },
  };

  container.querySelector('#botao-novo-rolo').addEventListener('click', () => abrirFormularioRolo({}, contexto, recarregar));
  area.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    try {
      await acoes[botao.dataset.acao](rolos.find((r) => r.id === botao.dataset.id));
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  await recarregar();
}
