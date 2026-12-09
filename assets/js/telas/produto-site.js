/* ==========================================================================
   Etapa "Site" do cadastro (Linové): foto, mostrar no site, preço antigo,
   destaque e novidade. A foto é reduzida no navegador antes de salvar.
   ========================================================================== */
import { escaparHtml } from '../nucleo/interface.js';

const LADO_MAXIMO_FOTO = 720;
const QUALIDADE_FOTO = 0.78;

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

/** Reduz para no máximo 720px e JPEG — cabe folgado no Firestore. */
export async function comprimirFoto(arquivo, ladoMaximo = LADO_MAXIMO_FOTO) {
  const imagem = await carregarImagem(await lerArquivo(arquivo));
  const escala = Math.min(1, ladoMaximo / Math.max(imagem.width, imagem.height));
  const tela = document.createElement('canvas');
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  tela.getContext('2d').drawImage(imagem, 0, 0, tela.width, tela.height);
  return tela.toDataURL('image/jpeg', QUALIDADE_FOTO);
}

function mostrarFoto(formulario, dados) {
  formulario.elements.imagem.value = dados;
  const previa = formulario.querySelector('[data-previa-foto]');
  previa.src = dados;
  previa.hidden = !dados;
  formulario.querySelector('[data-remover-foto]').hidden = !dados;
}

export function vincularSite(formulario) {
  const campo = formulario.querySelector('[data-campo-foto]');
  if (!campo) return;
  campo.addEventListener('change', async () => {
    const [arquivo] = campo.files;
    if (!arquivo) return;
    try {
      mostrarFoto(formulario, await comprimirFoto(arquivo));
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
