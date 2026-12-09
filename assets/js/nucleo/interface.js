/* ==========================================================================
   Utilitários de interface: formatação, toasts, modais e datas de input.
   ========================================================================== */

const FORMATADOR_MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const FORMATADOR_NUMERO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const DURACAO_TOAST_MS = 3200;
const DURACAO_SAIDA_MS = 260;

/* ---------- Formatação ---------- */
export function formatarMoeda(valor) {
  return FORMATADOR_MOEDA.format(Number(valor) || 0);
}

export function formatarPercentual(valor) {
  return `${FORMATADOR_NUMERO.format(Number(valor) || 0)}%`;
}

const FORMATADOR_TAXA = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Taxas de cartão com 2 casas (4,98%), sem arredondar para 5%. */
export function formatarTaxa(valor) {
  return `${FORMATADOR_TAXA.format(Number(valor) || 0)}%`;
}

export function formatarNumero(valor) {
  return FORMATADOR_NUMERO.format(Number(valor) || 0);
}

export function formatarDataHora(data) {
  return data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatarData(data) {
  return data.toLocaleDateString('pt-BR');
}

export function escaparHtml(texto) {
  return String(texto ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function lerNumero(campo) {
  const valor = parseFloat(String(campo?.value ?? campo ?? '').replace(',', '.'));
  return Number.isFinite(valor) ? valor : 0;
}

export function classeSinal(valor) {
  return Number(valor) < 0 ? 'valor--negativo' : 'valor--positivo';
}

/* ---------- Datas para inputs ---------- */
function doisDigitos(n) {
  return String(n).padStart(2, '0');
}

export function paraInputData(data) {
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}`;
}

export function paraInputDataHora(data) {
  return `${paraInputData(data)}T${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}`;
}

export function paraInputMes(data) {
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}`;
}

export function dataDeInput(texto) {
  if (!texto) return null;
  const [dataParte, horaParte = '00:00'] = texto.split('T');
  const [ano, mes, dia = 1] = dataParte.split('-').map(Number);
  const [hora, minuto] = horaParte.split(':').map(Number);
  return new Date(ano, mes - 1, dia, hora, minuto);
}

/* ---------- Toast ---------- */
function obterAreaToasts() {
  let area = document.getElementById('area-toasts');
  if (!area) {
    area = document.createElement('div');
    area.id = 'area-toasts';
    area.className = 'toasts';
    area.setAttribute('role', 'status');
    area.setAttribute('aria-live', 'polite');
    document.body.append(area);
  }
  return area;
}

export function mostrarToast(mensagem, tipo = 'sucesso') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${tipo}`;
  toast.textContent = mensagem;
  obterAreaToasts().append(toast);
  setTimeout(() => {
    toast.classList.add('toast--saindo');
    setTimeout(() => toast.remove(), DURACAO_SAIDA_MS);
  }, DURACAO_TOAST_MS);
}

export function mensagemDeErro(erro) {
  const codigo = erro?.code || '';
  if (codigo.includes('permission-denied')) return 'Sem permissão para essa ação.';
  if (codigo.includes('unavailable')) return 'Sem conexão com o servidor. Tente de novo.';
  return erro?.message || 'Algo deu errado. Tente de novo.';
}

/* ---------- Modal (dialog nativo) ---------- */
export function abrirModal({ titulo, conteudo, largura = 'media' }) {
  const modal = document.createElement('dialog');
  modal.className = `modal modal--${largura}`;
  modal.innerHTML = `
    <div class="modal__cabecalho">
      <h2 class="modal__titulo">${escaparHtml(titulo)}</h2>
      <button type="button" class="botao-icone" data-fechar aria-label="Fechar">✕</button>
    </div>
    <div class="modal__corpo">${conteudo}</div>`;
  // Já tem um igual aberto: devolve uma cópia solta (fora da página) para o chamador não duplicar nada.
  if (modalAbertoComTitulo(titulo)) return { modal, fechar: () => {} };
  document.body.append(modal);
  const fechar = () => fecharModal(modal);
  modal.querySelector('[data-fechar]').addEventListener('click', fechar);
  modal.addEventListener('cancel', (evento) => { evento.preventDefault(); fechar(); });
  modal.addEventListener('click', (evento) => { if (evento.target === modal) fechar(); });
  modal.showModal();
  modaisAbertos.set(modal, titulo);
  modal.addEventListener('close', () => modaisAbertos.delete(modal), { once: true });
  return { modal, fechar };
}

/* Evita abrir o mesmo modal duas vezes (clique duplo ou ouvinte repetido). */
const modaisAbertos = new Map();

function modalAbertoComTitulo(titulo) {
  return [...modaisAbertos].some(([modal, tituloAberto]) =>
    tituloAberto === titulo && modal.open && !modal.classList.contains('modal--saindo'));
}

function fecharModal(modal) {
  modal.classList.add('modal--saindo');
  setTimeout(() => { modal.close(); modal.remove(); }, DURACAO_SAIDA_MS);
}

export function confirmar(mensagem, textoBotao = 'Confirmar') {
  return new Promise((resolver) => {
    const { modal, fechar } = abrirModal({
      titulo: 'Confirmar',
      largura: 'pequena',
      conteudo: `
        <p class="modal__texto">${escaparHtml(mensagem)}</p>
        <div class="modal__acoes">
          <button type="button" class="botao botao--fantasma" data-resposta="nao">Cancelar</button>
          <button type="button" class="botao botao--perigo" data-resposta="sim">${escaparHtml(textoBotao)}</button>
        </div>`,
    });
    modal.addEventListener('close', () => resolver(false), { once: true });
    modal.querySelectorAll('[data-resposta]').forEach((botao) => botao.addEventListener('click', () => {
      resolver(botao.dataset.resposta === 'sim');
      fechar();
    }));
  });
}

/* ---------- Estados de botão ---------- */
export async function comCarregamento(botao, acao) {
  const textoOriginal = botao.textContent;
  botao.disabled = true;
  botao.textContent = 'Salvando…';
  try {
    return await acao();
  } finally {
    botao.disabled = false;
    botao.textContent = textoOriginal;
  }
}

export function estadoVazio(mensagem) {
  return `<div class="vazio"><span class="vazio__icone" aria-hidden="true">◌</span><p>${escaparHtml(mensagem)}</p></div>`;
}

export function estadoCarregando() {
  return '<div class="carregando" aria-label="Carregando"><span></span><span></span><span></span></div>';
}
