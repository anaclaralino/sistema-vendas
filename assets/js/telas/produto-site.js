/* ==========================================================================
   Etapa "Site" do cadastro (Linové): foto, mostrar no site, preço antigo,
   destaque e novidade. A foto é reduzida no navegador antes de salvar.
   ========================================================================== */
import { escaparHtml } from '../nucleo/interface.js';
import { lerConfigVitrine, DOCUMENTOS_CONFIG_SITE } from '../servicos/vitrine.js';

const LADO_MAXIMO_FOTO = 720;
const QUALIDADE_FOTO = 0.78;

/* Proporções que o dono pode escolher (largura:altura). "auto" = não corta, mantém a foto como veio. */
export const PROPORCOES_FOTO = Object.freeze({
  auto: { rotulo: 'Original (sem cortar)' },
  '1:1': { rotulo: 'Quadrada (1:1)', razao: 1 },
  '4:5': { rotulo: 'Retrato (4:5)', razao: 4 / 5 },
  '3:4': { rotulo: 'Retrato alto (3:4)', razao: 3 / 4 },
  '4:3': { rotulo: 'Paisagem (4:3)', razao: 4 / 3 },
  '16:9': { rotulo: 'Panorâmica (16:9)', razao: 16 / 9 },
});
export const LADOS_FOTO = Object.freeze([600, 720, 900, 1080]);
export const PROPORCAO_PADRAO = 'auto';

/** Aceita só valores conhecidos; qualquer outra coisa volta ao padrão. */
export function ajusteFotoSeguro(config = {}) {
  const proporcao = Object.hasOwn(PROPORCOES_FOTO, config.fotoProporcao) ? config.fotoProporcao : PROPORCAO_PADRAO;
  const lado = LADOS_FOTO.includes(Number(config.fotoLado)) ? Number(config.fotoLado) : LADO_MAXIMO_FOTO;
  return { proporcao, lado };
}

export function htmlEtapaSite(produto, ehModa = true) {
  return `
    ${ehModa ? '<p class="nota" data-so-tipo="lisa">Peça lisa não vai para o site — só as estampadas e as normais.</p>' : ''}
    <div class="pilha pilha--curta" ${ehModa ? 'data-exceto-tipo="lisa"' : ''}>
      <label class="interruptor"><input type="checkbox" name="noSite" ${produto.noSite ? 'checked' : ''}><span>Mostrar no site</span></label>
      <div class="foto-site">
        <img class="foto-site__previa" data-previa-foto src="${escaparHtml(produto.imagem || '')}" alt="" ${produto.imagem ? '' : 'hidden'}>
        <div class="pilha pilha--curta">
          <label class="botao botao--secundario foto-site__botao">📷 ${produto.imagem ? 'Trocar foto' : 'Escolher foto'}
            <input type="file" accept="image/*" data-campo-foto hidden></label>
          <button type="button" class="botao botao--fantasma" data-remover-foto ${produto.imagem ? '' : 'hidden'}>Remover foto</button>
        </div>
        <input type="hidden" name="imagem" value="${escaparHtml(produto.imagem || '')}">
      </div>
      <div class="grade-campos grade-campos--2">
        <label class="campo"><span class="campo__rotulo">Preço antigo (R$) <small>— aparece riscado</small></span>
          <input class="campo__entrada" type="number" min="0" step="0.01" name="precoAntigo" value="${produto.precoAntigo || ''}"></label>
      </div>
      <label class="interruptor"><input type="checkbox" name="destaque" ${produto.destaque ? 'checked' : ''}><span>Destaque (aparece primeiro)</span></label>
      <label class="interruptor"><input type="checkbox" name="novo" ${produto.novo ? 'checked' : ''}><span>Selo "Novo"</span></label>
      <p class="nota">${ehModa ? 'No site só aparecem os tamanhos/cores com estoque. Esgotou tudo? O produto some sozinho.' : 'No site só aparecem peças com estoque. Esgotou? O produto some sozinho. Sem controle de estoque (sob encomenda), ele fica sempre visível.'}</p>
    </div>`;
}

function lerArquivo(arquivo) {
  return new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(leitor.result);
    leitor.onerror = rejeitar;
    leitor.readAsDataURL(arquivo);
  });
}

function carregarImagem(origem) {
  return new Promise((resolver, rejeitar) => {
    const imagem = new Image();
    imagem.onload = () => resolver(imagem);
    imagem.onerror = rejeitar;
    imagem.src = origem;
  });
}

/** Área da foto original que vira a foto final: corte centralizado na proporção pedida. */
function areaDeCorte(imagem, proporcao) {
  const razao = (PROPORCOES_FOTO[proporcao] || {}).razao;
  if (!razao) return { x: 0, y: 0, largura: imagem.width, altura: imagem.height };
  const largura = Math.min(imagem.width, imagem.height * razao);
  const altura = largura / razao;
  return { x: (imagem.width - largura) / 2, y: (imagem.height - altura) / 2, largura, altura };
}

/** Corta na proporção escolhida, reduz para o lado maior caber em `ladoMaximo` e salva em JPEG — cabe folgado no Firestore. */
export async function comprimirFoto(arquivo, ladoMaximo = LADO_MAXIMO_FOTO, proporcao = PROPORCAO_PADRAO) {
  const imagem = await carregarImagem(await lerArquivo(arquivo));
  const corte = areaDeCorte(imagem, proporcao);
  const escala = Math.min(1, ladoMaximo / Math.max(corte.largura, corte.altura));
  const tela = document.createElement('canvas');
  tela.width = Math.max(1, Math.round(corte.largura * escala));
  tela.height = Math.max(1, Math.round(corte.altura * escala));
  tela.getContext('2d').drawImage(imagem, corte.x, corte.y, corte.largura, corte.altura, 0, 0, tela.width, tela.height);
  return tela.toDataURL('image/jpeg', QUALIDADE_FOTO);
}

async function lerAjusteDaLoja(lojaId) {
  try {
    return ajusteFotoSeguro(await lerConfigVitrine(lojaId, DOCUMENTOS_CONFIG_SITE.SITE));
  } catch (erro) {
    return ajusteFotoSeguro();
  }
}

function mostrarFoto(formulario, dados) {
  formulario.elements.imagem.value = dados;
  const previa = formulario.querySelector('[data-previa-foto]');
  previa.src = dados;
  previa.hidden = !dados;
  formulario.querySelector('[data-remover-foto]').hidden = !dados;
}

export function vincularSite(formulario, lojaId) {
  const campo = formulario.querySelector('[data-campo-foto]');
  if (!campo) return;
  campo.addEventListener('change', async () => {
    const [arquivo] = campo.files;
    if (!arquivo) return;
    try {
      const { lado, proporcao } = await lerAjusteDaLoja(lojaId);
      mostrarFoto(formulario, await comprimirFoto(arquivo, lado, proporcao));
      formulario.elements.noSite.checked = true;
    } catch (erro) {
      mostrarFoto(formulario, '');
    }
  });
  formulario.querySelector('[data-remover-foto]').addEventListener('click', () => mostrarFoto(formulario, ''));
}

export function lerSite(formulario) {
  const campos = formulario.elements;
  if (!campos.noSite) return {};
  return {
    noSite: campos.noSite.checked,
    imagem: campos.imagem.value,
    precoAntigo: Number(campos.precoAntigo.value) || 0,
    destaque: campos.destaque.checked,
    novo: campos.novo.checked,
  };
}
