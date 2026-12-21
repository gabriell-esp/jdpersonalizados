import React, { useEffect, useState } from 'react';

/** As mesmas de imagens.ts, no servidor da loja. */
type Largura = 160 | 320 | 640 | 960 | 1600;

type Props = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet' | 'sizes'> & {
  src: string;
  /** Tamanhos oferecidos ao navegador, do menor para o maior. */
  larguras: Largura[];
  /** Quanto a imagem ocupa na tela. Sem isto certo o navegador baixa a errada. */
  sizes: string;
};

const daParaReduzir = (src: string) =>
  /\.(png|jpe?g|webp)$/i.test(src) && (/^\/uploads\/(products|vitrine)\//i.test(src) || src.startsWith('https://'));

/**
 * Foto da loja: WebP no tamanho da tela, com o arquivo original de reserva.
 *
 * Navegador sem WebP ignora o <source> e usa o <img>. Se a versao reduzida
 * falhar, o <source> sai e o <img> assume - o <picture> sozinho nao faz isso.
 *
 * O `contents` tira o <picture> do layout: a imagem continua medindo pela
 * caixa de fora, que e quem reserva o espaco e evita a pagina pular.
 */
export const Imagem = ({ src, larguras, sizes, onError, loading = 'lazy', ...resto }: Props) => {
  const [falhou, setFalhou] = useState(false);
  useEffect(() => setFalhou(false), [src]);

  const reduzir = !falhou && daParaReduzir(src);

  return (
    <picture className="contents">
      {reduzir && (
        <source
          type="image/webp"
          srcSet={larguras.map((l) => `/img/${l}?src=${encodeURIComponent(src)} ${l}w`).join(', ')}
          sizes={sizes}
        />
      )}
      {/* loading antes de src: o React aplica na ordem, e o Safari comeca a
          baixar assim que ve o src. */}
      <img
        loading={loading}
        decoding="async"
        {...resto}
        src={src}
        onError={(evento) => {
          if (reduzir) setFalhou(true);
          else onError?.(evento);
        }}
      />
    </picture>
  );
};
