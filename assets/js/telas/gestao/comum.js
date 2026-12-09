/* ==========================================================================
   Peças compartilhadas pelas abas da Gestão.
   ========================================================================== */
import { abrirModal, comCarregamento, mostrarToast, mensagemDeErro, confirmar } from '../../nucleo/interface.js';

const PORCENTAGEM_MAXIMA_BARRA = 100;

/** Abre um modal com formulário; `aoEnviar(formulario)` salva e o modal fecha sozinho. */
export function abrirFormularioModal({ titulo, html, aoEnviar, aoAbrir, mensagemSucesso = 'Salvo.' }) {
  const { modal, fechar } = abrirModal({ titulo, conteudo: html });
  const formulario = modal.querySelector('form');
  formulario.querySelector('[data-cancelar]')?.addEventListener('click', fechar);
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!formulario.reportValidity()) return;
    try {
      await comCarregamento(evento.submitter, () => aoEnviar(formulario));
      mostrarToast(mensagemSucesso);
      fechar();
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
  aoAbrir?.(formulario);
  return formulario;
}

export function htmlAcoesFormulario(textoBotao) {
  return `
    <div class="modal__acoes">
      <button type="button" class="botao botao--fantasma" data-cancelar>Cancelar</button>
      <button type="submit" class="botao botao--primario">${textoBotao}</button>
    </div>`;
}

/** Executa uma ação rápida (com confirmação opcional) e recarrega a gestão. */
export async function executarAcao({ acao, recarregar, sucesso, pergunta, textoConfirmar }) {
  if (pergunta && !(await confirmar(pergunta, textoConfirmar))) return;
  try {
    await acao();
    mostrarToast(sucesso);
    recarregar();
  } catch (erro) {
    mostrarToast(mensagemDeErro(erro), 'erro');
  }
}

export function htmlBarraProgresso(porcentagem, modificador = '') {
  const limitada = Math.min(Math.max(Number(porcentagem) || 0, 0), PORCENTAGEM_MAXIMA_BARRA);
  return `
    <div class="progresso ${modificador}" role="progressbar" aria-valuenow="${Math.round(limitada)}" aria-valuemin="0" aria-valuemax="100">
      <span class="progresso__preenchimento" data-largura="${limitada}"></span></div>`;
}

/** Anima as barras depois do primeiro paint (scaleX evita reflow). */
export function animarBarras(elemento) {
  requestAnimationFrame(() => elemento.querySelectorAll('[data-largura]').forEach((barra) => {
    barra.style.setProperty('--escala', Number(barra.dataset.largura) / PORCENTAGEM_MAXIMA_BARRA);
  }));
}

export function htmlIndicador({ rotulo, valor, detalhe = '', modificador = '' }) {
  return `
    <article class="indicador ${modificador}">
      <span class="indicador__rotulo">${rotulo}</span>
      <strong class="indicador__valor">${valor}</strong>
      ${detalhe ? `<span class="indicador__detalhe">${detalhe}</span>` : ''}
    </article>`;
}
