/* ==========================================================================
   Site: edita o que aparece no site da loja sem mexer em código.
   - vitrine/{loja}/config/site   → contatos, Pix, parcelas e aviso do topo (todas as lojas); na moda, também WhatsApp por região, frete grátis e a faixa de benefícios
   - vitrine/{loja}/config/textos → textos do início, materiais, cores e perguntas (impressão 3D); na moda, textos do início, da identidade e da chamada final
   - vitrine/{loja}/config/fotos  → fotos dos materiais (impressão 3D), reduzidas no navegador
   Produtos e pedidos continuam nas telas Produtos e Pedidos do site.
   ========================================================================== */
import { lerConfigVitrine, salvarConfigVitrine, DOCUMENTOS_CONFIG_SITE } from '../servicos/vitrine.js';
import { TIPOS_LOJA } from '../nucleo/calculos.js';
import { comprimirFoto, PROPORCOES_FOTO, LADOS_FOTO, ajusteFotoSeguro } from './produto-site.js';
import { escaparHtml, lerNumero, mostrarToast, mensagemDeErro, comCarregamento, estadoCarregando } from '../nucleo/interface.js';

/* ---------- Constantes ---------- */
const MAX_PERGUNTAS = 12;
const MAX_CORES = 8;
const LADO_FOTO_MATERIAL = 640;
const COR_PADRAO_NOVA = '#888888';
const PADRAO_HEX = /^#[0-9a-f]{6}$/i;
const PADRAO_INSTAGRAM = /^https:\/\//;

/* Textos que o site já traz de fábrica: aparecem preenchidos para você só ajustar. */
const PADRAO_TEXTOS = Object.freeze({
  heroSelo: 'Impressão 3D · Airsoft · Modelagem',
  heroLinha1: 'Sua ideia',
  heroLinha2: 'impressa em 3D',
  heroSubtitulo: 'Peças **sob medida**, **pronta entrega** e uma linha para **airsoft**. A gente modela, imprime e acerta o encaixe com você.',
  coresNota: 'Preto, vermelho, azul e laranja por enquanto',
  cores: [
    { nome: 'Preto', hex: '#14161d' }, { nome: 'Vermelho', hex: '#ff1f3d' },
    { nome: 'Azul', hex: '#2f7bff' }, { nome: 'Laranja', hex: '#ff8a1f' },
  ],
  materiais: [
    { slug: 'pla', nome: 'PLA+', tag: 'Uso geral', texto: 'O mais fácil de trabalhar: acabamento liso e encaixe preciso.', bom: 'suportes, decoração, chaveiros e peças de uso leve.', evite: 'sol forte, carro fechado ou peças que levam pancada.' },
    { slug: 'petg', nome: 'PETG', tag: 'Dia a dia', texto: 'Aguenta pancada, umidade e um pouco de calor. É o que mais indicamos.', bom: 'acessórios, suportes de campo e peças que vão para a rua.', evite: 'calor extremo e peças que precisam dobrar.' },
    { slug: 'tpu', nome: 'TPU', tag: 'Flexível', texto: 'Emborrachado: dobra, amortece e volta ao lugar.', bom: 'protetores, grips, vedações e amortecedores.', evite: 'peças rígidas que precisam de encaixe firme.' },
    { slug: 'abs', nome: 'ABS / ASA', tag: 'Resistente', texto: 'Segura calor e sol sem amolecer. Para peça técnica e exposta.', bom: 'peças expostas ao sol, calor e uso pesado.', evite: 'peças bem pequenas e cheias de detalhe fino.' },
  ],
  faq: [
    { p: 'Quanto tempo leva para ficar pronto?', r: 'Depende do tamanho e da quantidade. Peças pequenas costumam sair em poucos dias; o prazo exato vem junto com o orçamento.' },
    { p: 'Como sei se a peça vai encaixar?', r: 'Mande uma foto e as medidas do local onde ela encaixa, ou a peça original. Para airsoft, informe o modelo e a marca da réplica. A gente confirma o encaixe antes de imprimir.' },
    { p: 'Preciso ter o arquivo 3D?', r: 'Não. Se você tiver o arquivo (STL, 3MF ou OBJ), ótimo. Se não tiver, mande foto, desenho ou medidas que a gente modela a peça.' },
    { p: 'Como é calculado o valor?', r: 'Considera o tamanho, o material, o tempo de impressão e o acabamento. Você recebe o valor antes de qualquer coisa ser impressa.' },
    { p: 'Vocês enviam para outros estados?', r: 'Sim. A entrega (retirada ou envio) é combinada pelo WhatsApp junto com o pedido ou orçamento.' },
    { p: 'Quais formas de pagamento?', r: 'Pix, dinheiro, débito, crédito à vista e crédito parcelado.' },
    { p: 'A peça aguenta o uso?', r: 'Aguenta bem quando o material certo é escolhido. PETG e ABS/ASA são os mais indicados para campo, calor e sol. Conta como vai usar que a gente indica.' },
    { p: 'Vocês fazem peças de armas reais?', r: 'Não. No airsoft, trabalhamos somente com acessórios e peças para réplicas. Não produzimos peças de armas reais nem itens ilegais.' },
  ],
});

/* Textos da moda: iguais aos que o site da Linové já traz de fábrica. */
const PADRAO_TEXTOS_MODA = Object.freeze({
  heroLinha1: 'Vista sua',
  heroLinha2: 'identidade',
  heroSubtitulo: 'Moda. Atitude. Identidade. Expresse sua essência com camisetas oversized que unem streetwear, Y2K e dark aesthetic.',
  identidadeLinha1: 'Estilo não tem',
  identidadeLinha2: 'regras.',
  identidadeTexto: 'A LINOVÉ é uma marca independente de moda urbana que combina referências streetwear, Y2K e dark aesthetic para criar peças com personalidade. Transformamos roupas em formas de expressão, unindo atitude, autenticidade e identidade visual. Cada pessoa tem sua própria maneira de se expressar — e a LINOVÉ existe para acompanhar essa liberdade.',
  ctaLinha1: 'Entra pra lista.',
  ctaLinha2: 'Próximos drops em primeira mão.',
});
const PADRAO_BENEFICIOS = Object.freeze([
  { titulo: 'Envio para todo o Brasil', sub: 'Frete grátis acima de R$ 299' },
  { titulo: 'Parcele em até 3x', sub: 'Sem juros no cartão' },
  { titulo: '5% off no Pix', sub: 'Pagamento à vista' },
  { titulo: 'Primeira troca grátis', sub: 'Em até 7 dias' },
]);
const WHATSAPP_PADRAO_NORTE_NORDESTE = '5585999802312';
const WHATSAPP_PADRAO_DEMAIS = '5511961569828';
const FRETE_GRATIS_PADRAO = 299;

/* ---------- Estado da tela ---------- */
function mesclarTextos(salvos) {
  const base = PADRAO_TEXTOS;
  const materiais = base.materiais.map((m) => ({ ...m, ...((salvos.materiais || []).find((x) => x && x.slug === m.slug) || {}) }));
  return {
    ...base, ...Object.fromEntries(Object.entries(salvos).filter(([chave]) => chave in base && chave !== 'materiais')),
    materiais,
  };
}

function mesclarTextosModa(salvos) {
  return { ...PADRAO_TEXTOS_MODA, ...Object.fromEntries(Object.entries(salvos).filter(([chave, v]) => chave in PADRAO_TEXTOS_MODA && typeof v === 'string' && v.trim())) };
}

/* ---------- HTML ---------- */
const campoTexto = (nome, rotulo, valor, { max = 120, ajuda = '', area = false } = {}) => `
  <label class="campo"><span class="campo__rotulo">${rotulo}</span>
    ${area
    ? `<textarea class="campo__entrada campo__entrada--area" name="${nome}" rows="${max > 300 ? 6 : 3}" maxlength="${max}">${escaparHtml(valor)}</textarea>`
    : `<input class="campo__entrada" name="${nome}" maxlength="${max}" value="${escaparHtml(valor)}">`}
    ${ajuda ? `<small class="campo__ajuda">${ajuda}</small>` : ''}</label>`;

function htmlContato(site) {
  const aviso = site.aviso || {};
  return `
    <form class="cartao formulario" data-secao="contato" novalidate>
      <h2 class="cartao__titulo">Contato e vendas</h2>
      <div class="grade-campos grade-campos--2">
        ${campoTexto('whatsapp', 'WhatsApp (com 55 e DDD)', site.whatsapp || '', { max: 20, ajuda: 'Só números. Ex.: 5585999999999' })}
        ${campoTexto('instagram', 'Instagram (link completo)', site.instagram || '', { max: 120, ajuda: 'Ex.: https://instagram.com/seuperfil' })}
        ${campoTexto('email', 'E-mail', site.email || '', { max: 80 })}
        <label class="campo"><span class="campo__rotulo">Parcelas mostradas nos cards</span>
          <input class="campo__entrada" type="number" min="0" max="12" step="1" name="parcelas" value="${Number(site.parcelas ?? 3)}"><small class="campo__ajuda">0 = não mostra</small></label>
        <label class="campo"><span class="campo__rotulo">Desconto no Pix (%)</span>
          <input class="campo__entrada" type="number" min="0" max="50" step="0.5" name="descontoPix" value="${Number(site.descontoPix || 0)}"></label>
      </div>
      <h3 class="cartao__subtitulo">Aviso no topo do site</h3>
      <label class="interruptor"><input type="checkbox" name="avisoAtivo" ${aviso.ativo ? 'checked' : ''}><span>Mostrar aviso</span></label>
      ${campoTexto('avisoTexto', 'Texto do aviso', aviso.texto || '', { max: 160, ajuda: 'Ex.: Frete grátis acima de R$ 150 · Promoção até domingo' })}
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar contato e vendas</button></div>
    </form>`;
}

function htmlContatoModa(site) {
  const aviso = site.aviso || {};
  const gratis = site.freteGratisAcima === undefined ? FRETE_GRATIS_PADRAO : Number(site.freteGratisAcima) || 0;
  return `
    <form class="cartao formulario" data-secao="contato" novalidate>
      <h2 class="cartao__titulo">Contato e vendas</h2>
      <div class="grade-campos grade-campos--2">
        ${campoTexto('whatsappNorteNordeste', 'WhatsApp Norte e Nordeste (com 55 e DDD)', site.whatsappNorteNordeste || WHATSAPP_PADRAO_NORTE_NORDESTE, { max: 20, ajuda: 'Só números. Ex.: 5585999999999' })}
        ${campoTexto('whatsappDemais', 'WhatsApp demais regiões (com 55 e DDD)', site.whatsappDemais || WHATSAPP_PADRAO_DEMAIS, { max: 20, ajuda: 'Só números. Ex.: 5511999999999' })}
        <label class="campo"><span class="campo__rotulo">Parcelas no cartão (máx.)</span>
          <input class="campo__entrada" type="number" min="1" max="12" step="1" name="parcelas" value="${Math.max(1, Number(site.parcelas ?? 3))}"></label>
        <label class="campo"><span class="campo__rotulo">Desconto no Pix (%)</span>
          <input class="campo__entrada" type="number" min="0" max="50" step="0.5" name="descontoPix" value="${Number(site.descontoPix ?? 5)}"></label>
        <label class="campo"><span class="campo__rotulo">Frete grátis acima de (R$)</span>
          <input class="campo__entrada" type="number" min="0" max="10000" step="1" name="freteGratisAcima" value="${gratis}"><small class="campo__ajuda">0 = sem frete grátis</small></label>
      </div>
      <h3 class="cartao__subtitulo">Aviso no topo do site</h3>
      <label class="interruptor"><input type="checkbox" name="avisoAtivo" ${aviso.ativo ? 'checked' : ''}><span>Mostrar aviso</span></label>
      ${campoTexto('avisoTexto', 'Texto do aviso', aviso.texto || '', { max: 160, ajuda: 'Ex.: Frete grátis neste fim de semana' })}
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar contato e vendas</button></div>
    </form>`;
}

function htmlFotosProdutos(site) {
  const { proporcao, lado } = ajusteFotoSeguro(site);
  const proporcoes = Object.entries(PROPORCOES_FOTO)
    .map(([chave, { rotulo }]) => `<option value="${chave}" ${chave === proporcao ? 'selected' : ''}>${rotulo}</option>`).join('');
  const lados = LADOS_FOTO
    .map((px) => `<option value="${px}" ${px === lado ? 'selected' : ''}>${px} px${px === 720 ? ' (padrão)' : ''}</option>`).join('');
  return `
    <form class="cartao formulario" data-secao="fotos-produtos" novalidate>
      <h2 class="cartao__titulo">Fotos dos produtos</h2>
      <div class="grade-campos grade-campos--2">
        <label class="campo"><span class="campo__rotulo">Formato da foto</span>
          <select class="campo__entrada" name="fotoProporcao">${proporcoes}</select>
          <small class="campo__ajuda">É o formato do quadro no site. A foto é cortada no centro.</small></label>
        <label class="campo"><span class="campo__rotulo">Tamanho máximo (lado maior)</span>
          <select class="campo__entrada" name="fotoLado">${lados}</select>
          <small class="campo__ajuda">Maior = mais nítida, porém mais pesada.</small></label>
      </div>
      <p class="nota">O formato aparece no site para todos os produtos. O corte e o tamanho valem para as próximas fotos que você enviar; para refazer uma foto antiga, abra o produto e escolha a foto de novo.</p>
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar fotos dos produtos</button></div>
    </form>`;
}

function lerFotosProdutos(formulario) {
  const { proporcao, lado } = ajusteFotoSeguro({ fotoProporcao: formulario.elements.fotoProporcao.value, fotoLado: formulario.elements.fotoLado.value });
  return { fotoProporcao: proporcao, fotoLado: lado };
}

function htmlBeneficios(site) {
  const salvos = Array.isArray(site.beneficios) ? site.beneficios : [];
  const linhas = PADRAO_BENEFICIOS.map((padrao, i) => {
    const item = { ...padrao, ...(salvos[i] || {}) };
    return `<fieldset class="material-adm">
      <legend>Benefício ${i + 1}</legend>
      <div class="grade-campos grade-campos--2">
        ${campoTexto(`beneficio${i}.titulo`, 'Título', item.titulo, { max: 40 })}
        ${campoTexto(`beneficio${i}.sub`, 'Frase de apoio', item.sub, { max: 50 })}
      </div></fieldset>`;
  }).join('');
  return `
    <form class="cartao formulario" data-secao="beneficios" novalidate>
      <h2 class="cartao__titulo">Faixa de benefícios</h2>
      <p class="nota">Os quatro destaques que aparecem logo abaixo do início do site.</p>
      <div class="grade-materiais-adm">${linhas}</div>
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar benefícios</button></div>
    </form>`;
}

function htmlInicioModa(textos) {
  return `
    <form class="cartao formulario" data-secao="inicio-moda" novalidate>
      <h2 class="cartao__titulo">Textos do início</h2>
      <div class="grade-campos grade-campos--2">
        ${campoTexto('heroLinha1', 'Título — começo', textos.heroLinha1, { max: 30 })}
        ${campoTexto('heroLinha2', 'Título — palavra em destaque', textos.heroLinha2, { max: 30, ajuda: 'O ponto final é colocado sozinho.' })}
      </div>
      ${campoTexto('heroSubtitulo', 'Frase de apoio', textos.heroSubtitulo, { max: 240, area: true })}
      <h3 class="cartao__subtitulo">Nossa identidade</h3>
      <div class="grade-campos grade-campos--2">
        ${campoTexto('identidadeLinha1', 'Título — linha 1', textos.identidadeLinha1, { max: 30 })}
        ${campoTexto('identidadeLinha2', 'Título — linha 2', textos.identidadeLinha2, { max: 30 })}
      </div>
      ${campoTexto('identidadeTexto', 'Texto', textos.identidadeTexto, { max: 600, area: true })}
      <h3 class="cartao__subtitulo">Chamada para a lista</h3>
      <div class="grade-campos grade-campos--2">
        ${campoTexto('ctaLinha1', 'Título — linha 1', textos.ctaLinha1, { max: 40 })}
        ${campoTexto('ctaLinha2', 'Título — linha 2', textos.ctaLinha2, { max: 50 })}
      </div>
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar textos do início</button></div>
    </form>`;
}

function htmlInicio(textos) {
  return `
    <form class="cartao formulario" data-secao="inicio" novalidate>
      <h2 class="cartao__titulo">Textos do início</h2>
      <div class="grade-campos grade-campos--2">
        ${campoTexto('heroSelo', 'Selo acima do título', textos.heroSelo, { max: 60 })}
        <span></span>
        ${campoTexto('heroLinha1', 'Título — linha 1', textos.heroLinha1, { max: 30 })}
        ${campoTexto('heroLinha2', 'Título — linha 2 (colorida)', textos.heroLinha2, { max: 30 })}
      </div>
      ${campoTexto('heroSubtitulo', 'Frase de apoio', textos.heroSubtitulo, { max: 240, area: true, ajuda: 'Use **duas estrelas** para deixar uma parte em negrito.' })}
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar textos do início</button></div>
    </form>`;
}

function htmlMaterial(material, foto) {
  return `
    <fieldset class="material-adm" data-material="${material.slug}">
      <legend>${escaparHtml(material.nome)}</legend>
      <div class="foto-site">
        <img class="foto-site__previa" data-previa-material src="${escaparHtml(foto || '')}" alt="" ${foto ? '' : 'hidden'}>
        <div class="pilha pilha--curta">
          <label class="botao botao--secundario foto-site__botao">📷 ${foto ? 'Trocar foto' : 'Escolher foto'}<input type="file" accept="image/*" data-foto-material hidden></label>
          <button type="button" class="botao botao--fantasma" data-remover-material ${foto ? '' : 'hidden'}>Remover foto</button>
        </div>
      </div>
      <div class="grade-campos grade-campos--2">
        ${campoTexto(`${material.slug}.nome`, 'Nome', material.nome, { max: 20 })}
        ${campoTexto(`${material.slug}.tag`, 'Etiqueta', material.tag, { max: 20 })}
      </div>
      ${campoTexto(`${material.slug}.texto`, 'Descrição', material.texto, { max: 140 })}
      ${campoTexto(`${material.slug}.bom`, 'Vai bem em', material.bom, { max: 120 })}
      ${campoTexto(`${material.slug}.evite`, 'Evite em', material.evite, { max: 120 })}
    </fieldset>`;
}

function htmlLinhaCor(cor) {
  return `<div class="linha-edicao" data-cor>
    <input class="campo__entrada" data-campo="nome" maxlength="20" value="${escaparHtml(cor.nome)}" placeholder="Nome da cor" aria-label="Nome da cor">
    <input type="color" class="campo__cor" data-campo="hex" value="${PADRAO_HEX.test(cor.hex) ? cor.hex : COR_PADRAO_NOVA}" aria-label="Cor">
    <button type="button" class="botao-icone botao-icone--perigo" data-remover-linha aria-label="Remover cor">✕</button></div>`;
}

function htmlMateriais(textos, fotos) {
  return `
    <form class="cartao formulario" data-secao="materiais" novalidate>
      <h2 class="cartao__titulo">Materiais, cores e fotos</h2>
      <p class="nota">Fotos são reduzidas automaticamente. Sem foto, o site usa a ilustração do carretel.</p>
      <div class="grade-materiais-adm">${textos.materiais.map((m) => htmlMaterial(m, fotos[m.slug])).join('')}</div>
      <h3 class="cartao__subtitulo">Cores disponíveis</h3>
      <div class="pilha pilha--curta" id="lista-cores">${textos.cores.map(htmlLinhaCor).join('')}</div>
      <button type="button" class="botao botao--secundario" id="adicionar-cor">+ Adicionar cor</button>
      ${campoTexto('coresNota', 'Frase ao lado das cores', textos.coresNota, { max: 100 })}
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar materiais e cores</button></div>
    </form>`;
}

function htmlLinhaPergunta(item) {
  return `<div class="linha-edicao linha-edicao--faq" data-pergunta>
    <div class="pilha pilha--curta">
      <input class="campo__entrada" data-campo="p" maxlength="120" value="${escaparHtml(item.p)}" placeholder="Pergunta" aria-label="Pergunta">
      <textarea class="campo__entrada campo__entrada--area" data-campo="r" rows="2" maxlength="400" placeholder="Resposta" aria-label="Resposta">${escaparHtml(item.r)}</textarea>
    </div>
    <div class="linha-edicao__acoes">
      <button type="button" class="botao-icone" data-subir aria-label="Subir">↑</button>
      <button type="button" class="botao-icone" data-descer aria-label="Descer">↓</button>
      <button type="button" class="botao-icone botao-icone--perigo" data-remover-linha aria-label="Remover pergunta">✕</button>
    </div></div>`;
}

function htmlFaq(textos) {
  return `
    <form class="cartao formulario" data-secao="faq" novalidate>
      <h2 class="cartao__titulo">Perguntas frequentes</h2>
      <div class="pilha" id="lista-faq">${textos.faq.map(htmlLinhaPergunta).join('')}</div>
      <button type="button" class="botao botao--secundario" id="adicionar-pergunta">+ Adicionar pergunta</button>
      <div class="barra-salvar"><button type="submit" class="botao botao--primario">Salvar perguntas</button></div>
    </form>`;
}

/* ---------- Leitura dos formulários ---------- */
const valor = (formulario, nome) => formulario.elements[nome].value.trim();

/** Só números; se vier sem o 55 do Brasil (DDD + número), coloca na frente para o link do WhatsApp funcionar. */
function normalizarWhatsapp(texto) {
  const digitos = String(texto || '').replace(/\D/g, '');
  return digitos && digitos.length <= 11 ? `55${digitos}` : digitos;
}

function lerContato(formulario) {
  const instagram = valor(formulario, 'instagram');
  return {
    whatsapp: normalizarWhatsapp(valor(formulario, 'whatsapp')),
    instagram: PADRAO_INSTAGRAM.test(instagram) ? instagram : '',
    email: valor(formulario, 'email'),
    parcelas: Math.max(0, Math.min(12, Math.round(lerNumero(formulario.elements.parcelas)))),
    descontoPix: Math.max(0, Math.min(50, lerNumero(formulario.elements.descontoPix))),
    aviso: { ativo: formulario.elements.avisoAtivo.checked, texto: valor(formulario, 'avisoTexto') },
  };
}

function lerContatoModa(formulario) {
  const numero = (nome) => normalizarWhatsapp(valor(formulario, nome));
  return {
    whatsappNorteNordeste: numero('whatsappNorteNordeste'),
    whatsappDemais: numero('whatsappDemais'),
    parcelas: Math.max(1, Math.min(12, Math.round(lerNumero(formulario.elements.parcelas)))),
    descontoPix: Math.max(0, Math.min(50, lerNumero(formulario.elements.descontoPix))),
    freteGratisAcima: Math.max(0, Math.min(10000, lerNumero(formulario.elements.freteGratisAcima))),
    aviso: { ativo: formulario.elements.avisoAtivo.checked, texto: valor(formulario, 'avisoTexto') },
  };
}

function lerBeneficios(formulario) {
  const beneficios = PADRAO_BENEFICIOS.map((_, i) => ({ titulo: valor(formulario, `beneficio${i}.titulo`), sub: valor(formulario, `beneficio${i}.sub`) }));
  if (beneficios.some((b) => !b.titulo)) throw new Error('Cada benefício precisa de um título.');
  return { beneficios };
}

function lerInicioModa(formulario) {
  return Object.fromEntries(Object.keys(PADRAO_TEXTOS_MODA).map((chave) => [chave, valor(formulario, chave)]));
}

function lerInicio(formulario) {
  return Object.fromEntries(['heroSelo', 'heroLinha1', 'heroLinha2', 'heroSubtitulo'].map((chave) => [chave, valor(formulario, chave)]));
}

function lerMateriais(formulario) {
  return {
    materiais: PADRAO_TEXTOS.materiais.map(({ slug }) => ({
      slug, nome: valor(formulario, `${slug}.nome`), tag: valor(formulario, `${slug}.tag`), texto: valor(formulario, `${slug}.texto`),
      bom: valor(formulario, `${slug}.bom`), evite: valor(formulario, `${slug}.evite`),
    })),
    cores: [...formulario.querySelectorAll('[data-cor]')].map((linha) => ({
      nome: linha.querySelector('[data-campo="nome"]').value.trim(), hex: linha.querySelector('[data-campo="hex"]').value,
    })).filter((cor) => cor.nome && PADRAO_HEX.test(cor.hex)).slice(0, MAX_CORES),
    coresNota: valor(formulario, 'coresNota'),
  };
}

function lerFaq(formulario) {
  return {
    faq: [...formulario.querySelectorAll('[data-pergunta]')].map((linha) => ({
      p: linha.querySelector('[data-campo="p"]').value.trim(), r: linha.querySelector('[data-campo="r"]').value.trim(),
    })).filter((item) => item.p && item.r).slice(0, MAX_PERGUNTAS),
  };
}

/* ---------- Comportamentos ---------- */
function vincularFotos(formulario, fotos) {
  formulario.addEventListener('change', async (evento) => {
    const campo = evento.target.closest('[data-foto-material]');
    if (!campo || !campo.files[0]) return;
    const caixa = campo.closest('[data-material]');
    try {
      fotos[caixa.dataset.material] = await comprimirFoto(campo.files[0], LADO_FOTO_MATERIAL);
      mostrarPrevia(caixa, fotos[caixa.dataset.material]);
    } catch (erro) {
      mostrarToast('Não consegui ler essa imagem.', 'erro');
    }
  });
  formulario.addEventListener('click', (evento) => {
    const remover = evento.target.closest('[data-remover-material]');
    if (!remover) return;
    const caixa = remover.closest('[data-material]');
    fotos[caixa.dataset.material] = '';
    mostrarPrevia(caixa, '');
  });
}

function mostrarPrevia(caixa, dados) {
  const previa = caixa.querySelector('[data-previa-material]');
  previa.src = dados;
  previa.hidden = !dados;
  caixa.querySelector('[data-remover-material]').hidden = !dados;
}

function vincularListas(container) {
  const cores = container.querySelector('#lista-cores');
  const faq = container.querySelector('#lista-faq');
  container.querySelector('#adicionar-cor')?.addEventListener('click', () => {
    if (cores.children.length >= MAX_CORES) { mostrarToast(`Máximo de ${MAX_CORES} cores.`, 'aviso'); return; }
    cores.insertAdjacentHTML('beforeend', htmlLinhaCor({ nome: '', hex: COR_PADRAO_NOVA }));
    cores.lastElementChild.querySelector('input').focus();
  });
  container.querySelector('#adicionar-pergunta')?.addEventListener('click', () => {
    if (faq.children.length >= MAX_PERGUNTAS) { mostrarToast(`Máximo de ${MAX_PERGUNTAS} perguntas.`, 'aviso'); return; }
    faq.insertAdjacentHTML('beforeend', htmlLinhaPergunta({ p: '', r: '' }));
    faq.lastElementChild.querySelector('input').focus();
  });
  container.addEventListener('click', (evento) => {
    const linha = evento.target.closest('[data-cor], [data-pergunta]');
    if (!linha) return;
    if (evento.target.closest('[data-remover-linha]')) linha.remove();
    if (evento.target.closest('[data-subir]') && linha.previousElementSibling) linha.parentNode.insertBefore(linha, linha.previousElementSibling);
    if (evento.target.closest('[data-descer]') && linha.nextElementSibling) linha.parentNode.insertBefore(linha.nextElementSibling, linha);
  });
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  const loja = contexto.loja;
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  container.innerHTML = estadoCarregando();
  let site; let textos; let fotos;
  try {
    [site, textos, fotos] = await Promise.all([
      lerConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.SITE),
      lerConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.TEXTOS),
      eh3d ? lerConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.FOTOS) : {},
    ]);
  } catch (erro) {
    container.innerHTML = `<p class="nota">${escaparHtml(mensagemDeErro(erro))}</p>`;
    return;
  }
  if (!contexto.estaAtiva()) return;
  textos = eh3d ? mesclarTextos(textos) : mesclarTextosModa(textos);
  fotos = { ...fotos };

  container.innerHTML = `
    <p class="barra-acoes__texto">O que você muda aqui aparece no site na hora. Produtos ficam em <a href="#produtos">Produtos</a> e pedidos em <a href="#pedidos-site">Pedidos do site</a>.</p>
    <div class="pilha site-adm">
      ${eh3d
    ? htmlContato(site) + htmlFotosProdutos(site) + htmlInicio(textos) + htmlMateriais(textos, fotos) + htmlFaq(textos)
    : htmlContatoModa(site) + htmlFotosProdutos(site) + htmlBeneficios(site) + htmlInicioModa(textos)}
    </div>`;
  vincularListas(container);
  const formularioMateriais = container.querySelector('[data-secao="materiais"]');
  if (formularioMateriais) vincularFotos(formularioMateriais, fotos);

  const SECOES = {
    contato: (f) => salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.SITE, eh3d ? lerContato(f) : lerContatoModa(f)),
    'fotos-produtos': (f) => salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.SITE, lerFotosProdutos(f)),
    beneficios: (f) => salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.SITE, lerBeneficios(f)),
    'inicio-moda': (f) => salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.TEXTOS, lerInicioModa(f)),
    inicio: (f) => salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.TEXTOS, lerInicio(f)),
    materiais: (f) => Promise.all([
      salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.TEXTOS, lerMateriais(f)),
      salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.FOTOS, fotos),
    ]),
    faq: (f) => salvarConfigVitrine(loja.id, DOCUMENTOS_CONFIG_SITE.TEXTOS, lerFaq(f)),
  };
  container.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const formulario = evento.target.closest('[data-secao]');
    if (!formulario) return;
    try {
      await comCarregamento(evento.submitter, () => SECOES[formulario.dataset.secao](formulario));
      mostrarToast('Salvo. O site já mostra a mudança.');
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
}
